import { ActorSoundId, AudioClip, SceneActor } from '../types/editor';
import { getDefaultSoundForModel, getSoundProfile } from './assetLibrary';
import { evaluateActorAtTime } from './sceneActors';

export function generateWaveformBars(seed: number, count = 48): number[] {
  const bars: number[] = [];
  for (let i = 0; i < count; i++) {
    const v =
      0.25 +
      0.45 * Math.abs(Math.sin(i * 0.45 + seed * 2.1)) +
      0.25 * Math.abs(Math.cos(i * 1.15 + seed));
    bars.push(Math.min(1, Math.max(0.15, Number(v.toFixed(2)))));
  }
  return bars;
}

/** Computes a lightweight visual level [0..1] for the timeline audio meter */
export function getAudioMeterLevel(
  audioClips: AudioClip[],
  currentTime: number,
  mutedMain: boolean,
  isPlaying: boolean,
  actors?: SceneActor[],
  actorSoundsEnabled = true,
): number {
  if (!isPlaying || mutedMain) return 0;
  let peak = 0;
  for (const clip of audioClips) {
    if (currentTime < clip.startTime || currentTime > clip.startTime + clip.duration) continue;
    const local = currentTime - clip.startTime;
    const fadeIn = clip.fadeIn ?? 0;
    const fadeOut = clip.fadeOut ?? 0;
    let env = 1;
    if (fadeIn > 0 && local < fadeIn) env = Math.min(env, local / fadeIn);
    if (fadeOut > 0 && clip.duration - local < fadeOut) {
      env = Math.min(env, Math.max(0, clip.duration - local) / fadeOut);
    }
    const barIdx = Math.floor((local / Math.max(0.1, clip.duration)) * clip.waveform.length);
    const barVal = clip.waveform[Math.min(clip.waveform.length - 1, Math.max(0, barIdx))] ?? 0.4;
    peak = Math.max(peak, barVal * (clip.volume / 100) * env);
  }

  // Reflect live moving vehicle/person procedural sound energy on the timeline meter too!
  if (actorSoundsEnabled && actors && actors.length > 0) {
    for (const actor of actors) {
      const soundId = actor.soundId ?? getDefaultSoundForModel(actor.kind, actor.modelId);
      if (soundId === 'silent') continue;
      const pose = evaluateActorAtTime(actor, currentTime);
      if (pose.visible && pose.isMoving) {
        peak = Math.max(peak, 0.22 + pose.speedNorm * 0.42);
      }
    }
  }

  return Math.min(1, peak);
}

export interface ActorSoundPlaybackOptions {
  actors?: SceneActor[];
  totalDuration?: number;
  actorSoundsEnabled?: boolean;
}

class TimelineAudioEngine {
  private ctx: AudioContext | null = null;
  private activeNodes: Array<AudioNode> = [];
  private previewNodes: Array<AudioNode> = [];
  private previewAudioEl: HTMLAudioElement | null = null;
  private htmlAudios: Map<string, HTMLAudioElement> = new Map();
  private timerId: number | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  stopSoundPreview() {
    for (const node of this.previewNodes) {
      try {
        if ('stop' in node && typeof (node as OscillatorNode).stop === 'function') {
          (node as OscillatorNode).stop();
        }
        node.disconnect();
      } catch {
        // already stopped
      }
    }
    this.previewNodes = [];
    if (this.previewAudioEl) {
      try {
        this.previewAudioEl.pause();
      } catch {
        // ignore
      }
      this.previewAudioEl = null;
    }
  }

  /**
   * Instant 1.8s Web Audio audition of any vehicle engine or person sound right from the
   * Vehicles & People Asset Library UI!
   */
  previewActorSound(soundId: ActorSoundId, customSoundUrl?: string): boolean {
    this.stopSoundPreview();
    if (soundId === 'silent') return false;

    if (customSoundUrl && typeof window !== 'undefined') {
      try {
        const el = new Audio(customSoundUrl);
        el.volume = 0.75;
        this.previewAudioEl = el;
        el.play().catch(() => {});
        return true;
      } catch {
        // fall through to procedural synthesis
      }
    }

    const ctx = this.ensureContext();
    if (!ctx) return false;

    const now = ctx.currentTime;
    const duration = 1.75;
    this.scheduleProceduralActorSound(
      ctx,
      ctx.destination,
      soundId,
      now,
      now + duration,
      0.85,
      this.previewNodes,
      true,
    );
    return true;
  }

  stopAll() {
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    for (const node of this.activeNodes) {
      try {
        if ('stop' in node && typeof (node as OscillatorNode).stop === 'function') {
          (node as OscillatorNode).stop();
        }
        node.disconnect();
      } catch {
        // already stopped
      }
    }
    this.activeNodes = [];
    this.htmlAudios.forEach((audio) => {
      try {
        audio.pause();
      } catch {
        // ignore
      }
    });
  }

  startPlayback(
    audioClips: AudioClip[],
    startTime: number,
    actorOpts?: ActorSoundPlaybackOptions,
  ) {
    this.stopAll();
    const hasActorSounds = Boolean(
      actorOpts?.actorSoundsEnabled !== false && actorOpts?.actors && actorOpts.actors.length > 0,
    );
    if (audioClips.length === 0 && !hasActorSounds) return;

    const ctx = this.ensureContext();
    for (const clip of audioClips) {
      const end = clip.startTime + clip.duration;
      if (startTime >= end) continue;

      if (clip.sourceType === 'file' && clip.srcUrl) {
        let el = this.htmlAudios.get(clip.id);
        if (!el) {
          el = new Audio(clip.srcUrl);
          this.htmlAudios.set(clip.id, el);
        }
        el.volume = Math.min(1, Math.max(0, clip.volume / 100));
        const offset = Math.max(0, startTime - clip.startTime);
        el.currentTime = offset;
        el.play().catch(() => {});
      } else if (clip.sourceType === 'synth' && ctx) {
        this.scheduleSynthClip(ctx, ctx.destination, clip, startTime, this.activeNodes);
      }
    }

    if (hasActorSounds && ctx && actorOpts?.actors) {
      this.scheduleAllActorMotionSounds(
        ctx,
        ctx.destination,
        actorOpts.actors,
        startTime,
        actorOpts.totalDuration ?? 12,
        this.activeNodes,
      );
    }
  }

  /**
   * Builds a live Web Audio MediaStream containing all timeline audio tracks PLUS
   * synchronized procedural vehicle engines & person footsteps so exported WebM videos
   * include realistic vehicle & character audio!
   */
  createExportAudioStream(
    audioClips: AudioClip[],
    mutedMain: boolean,
    actorOpts?: ActorSoundPlaybackOptions,
  ): { stream: MediaStream | null; stop: () => void } {
    const hasActorSounds = Boolean(
      actorOpts?.actorSoundsEnabled !== false && actorOpts?.actors && actorOpts.actors.length > 0,
    );
    if (mutedMain || (audioClips.length === 0 && !hasActorSounds) || typeof window === 'undefined') {
      return { stream: null, stop: () => {} };
    }
    const AC =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return { stream: null, stop: () => {} };

    try {
      const exportCtx = new AC();
      const dest = exportCtx.createMediaStreamDestination();
      const nodes: AudioNode[] = [];
      const elements: HTMLAudioElement[] = [];

      for (const clip of audioClips) {
        if (clip.sourceType === 'synth') {
          this.scheduleSynthClip(exportCtx, dest, clip, 0, nodes);
        } else if (clip.sourceType === 'file' && clip.srcUrl) {
          const el = new Audio(clip.srcUrl);
          el.crossOrigin = 'anonymous';
          el.volume = Math.min(1, Math.max(0, clip.volume / 100));
          try {
            const srcNode = exportCtx.createMediaElementSource(el);
            srcNode.connect(dest);
            nodes.push(srcNode);
          } catch {
            // fallback if browser blocks media element routing
          }
          el.currentTime = 0;
          el.play().catch(() => {});
          elements.push(el);
        }
      }

      if (hasActorSounds && actorOpts?.actors) {
        this.scheduleAllActorMotionSounds(
          exportCtx,
          dest,
          actorOpts.actors,
          0,
          actorOpts.totalDuration ?? 12,
          nodes,
        );
      }

      const stop = () => {
        for (const n of nodes) {
          try {
            if ('stop' in n && typeof (n as OscillatorNode).stop === 'function') {
              (n as OscillatorNode).stop();
            }
            n.disconnect();
          } catch {
            // ignore
          }
        }
        elements.forEach((el) => {
          try {
            el.pause();
          } catch {
            // ignore
          }
        });
        exportCtx.close().catch(() => {});
      };

      return { stream: dest.stream, stop };
    } catch {
      return { stream: null, stop: () => {} };
    }
  }

  /**
   * Walks every actor's recorded movement intervals and schedules smooth velocity-matched
   * vehicle engine hums, diesel pulses, patrol sirens, or footsteps synchronized to exact keyframes.
   */
  private scheduleAllActorMotionSounds(
    ctx: AudioContext,
    destination: AudioNode,
    actors: SceneActor[],
    timelineStartTime: number,
    totalDuration: number,
    bucket: AudioNode[],
  ) {
    const now = ctx.currentTime;
    // Cap simultaneous procedural actor channels to 4 for clean non-clipping mix
    const activeActors = actors.slice(0, 4);
    const mixScale = activeActors.length > 1 ? 0.65 / Math.sqrt(activeActors.length) : 0.72;

    for (const actor of activeActors) {
      const soundId = actor.soundId ?? getDefaultSoundForModel(actor.kind, actor.modelId);
      if (soundId === 'silent') continue;
      const kfs = actor.keyframes;
      if (!kfs || kfs.length < 2) continue;

      for (let i = 0; i < kfs.length - 1; i++) {
        const a = kfs[i];
        const b = kfs[i + 1];
        const dist = Math.hypot(b.x - a.x, b.y - a.y);
        if (dist < 0.8) continue;

        const segStart = Math.max(a.time, timelineStartTime);
        const segEnd = Math.min(b.time, totalDuration);
        if (segEnd - segStart < 0.12) continue;

        const speedRatio = Math.min(1, Math.max(0.25, (dist / Math.max(0.2, b.time - a.time)) / 12));
        const startAt = now + Math.max(0, segStart - timelineStartTime);
        const endAt = now + Math.max(0.15, segEnd - timelineStartTime);

        this.scheduleProceduralActorSound(
          ctx,
          destination,
          soundId,
          startAt,
          endAt,
          speedRatio * mixScale,
          bucket,
          false,
        );
      }
    }
  }

  private scheduleProceduralActorSound(
    ctx: AudioContext,
    destination: AudioNode,
    soundId: ActorSoundId,
    startAt: number,
    endAt: number,
    intensity: number,
    bucket: AudioNode[],
    isPreview: boolean,
  ) {
    const profile = getSoundProfile(soundId);
    if (!profile || profile.gain <= 0 || endAt <= startAt + 0.05) return;

    const dur = endAt - startAt;
    const peakGain = Math.min(0.24, profile.gain * (isPreview ? 1.15 : intensity));

    if (profile.category === 'person') {
      // Synthesize crisp natural walking footsteps (+ subtle camera/service accent)
      const stepPeriod = soundId === 'person_camera' ? 0.62 : 0.54;
      const master = ctx.createGain();
      master.gain.setValueAtTime(peakGain, startAt);
      master.connect(destination);
      bucket.push(master);

      for (let t = startAt + 0.05; t < endAt - 0.06; t += stepPeriod) {
        const osc = ctx.createOscillator();
        const filt = ctx.createBiquadFilter();
        const env = ctx.createGain();

        osc.type = 'triangle';
        osc.frequency.setValueAtTime(profile.baseFreqHz + ((Math.round(t * 10) % 2) * 28), t);
        osc.frequency.exponentialRampToValueAtTime(52, t + 0.075);

        filt.type = 'bandpass';
        filt.frequency.value = profile.filterHz;
        filt.Q.value = 2.4;

        env.gain.setValueAtTime(0.001, t);
        env.gain.linearRampToValueAtTime(0.9, t + 0.012);
        env.gain.exponentialRampToValueAtTime(0.001, t + 0.085);

        osc.connect(filt);
        filt.connect(env);
        env.connect(master);
        osc.start(t);
        osc.stop(t + 0.095);
        bucket.push(osc, filt, env);
      }

      // Optional signature camera shutter / fuel nozzle click near midpoint of preview
      if (soundId === 'person_camera' || soundId === 'person_service') {
        const clickT = startAt + Math.min(0.75, dur * 0.5);
        const clickOsc = ctx.createOscillator();
        const clickEnv = ctx.createGain();
        clickOsc.type = 'square';
        clickOsc.frequency.setValueAtTime(soundId === 'person_camera' ? 1450 : 620, clickT);
        clickOsc.frequency.exponentialRampToValueAtTime(220, clickT + 0.045);
        clickEnv.gain.setValueAtTime(0.001, clickT);
        clickEnv.gain.linearRampToValueAtTime(0.45, clickT + 0.006);
        clickEnv.gain.exponentialRampToValueAtTime(0.001, clickT + 0.055);
        clickOsc.connect(clickEnv);
        clickEnv.connect(master);
        clickOsc.start(clickT);
        clickOsc.stop(clickT + 0.065);
        bucket.push(clickOsc, clickEnv);
      }
      return;
    }

    // Vehicle Engine Synthesis: Dual-harmonic filtered motor + RPM acceleration/deceleration curve
    const master = ctx.createGain();
    const fadeIn = Math.min(0.28, dur * 0.22);
    const fadeOut = Math.min(0.35, dur * 0.25);
    master.gain.setValueAtTime(0.001, startAt);
    master.gain.linearRampToValueAtTime(peakGain, startAt + fadeIn);
    master.gain.setValueAtTime(peakGain, Math.max(startAt + fadeIn, endAt - fadeOut));
    master.gain.linearRampToValueAtTime(0.001, endAt);

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(profile.filterHz * 0.78, startAt);
    lowpass.frequency.linearRampToValueAtTime(profile.filterHz * 1.22, startAt + dur * 0.42);
    lowpass.frequency.linearRampToValueAtTime(profile.filterHz * 0.8, endAt);
    lowpass.Q.value = soundId === 'engine_sport' ? 3.2 : 1.6;

    lowpass.connect(master);
    master.connect(destination);
    bucket.push(lowpass, master);

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const g1 = ctx.createGain();
    const g2 = ctx.createGain();

    osc1.type = profile.waveform;
    osc2.type = 'triangle';
    g1.gain.value = 0.62;
    g2.gain.value = 0.38;

    const baseF = profile.baseFreqHz;
    const cruiseF = baseF + profile.rpmBoostHz * (isPreview ? 0.95 : Math.min(1, intensity + 0.2));

    // Realistic smooth throttle-up -> steady highway cruise -> gentle deceleration
    osc1.frequency.setValueAtTime(baseF, startAt);
    osc1.frequency.linearRampToValueAtTime(cruiseF, startAt + Math.min(0.75, dur * 0.35));
    osc1.frequency.setValueAtTime(cruiseF, Math.max(startAt + 0.4, endAt - Math.min(0.7, dur * 0.28)));
    osc1.frequency.linearRampToValueAtTime(baseF * 0.92, endAt);

    osc2.frequency.setValueAtTime(baseF * 1.98, startAt);
    osc2.frequency.linearRampToValueAtTime(cruiseF * 2.02, startAt + Math.min(0.75, dur * 0.35));
    osc2.frequency.linearRampToValueAtTime(baseF * 1.85, endAt);

    // Subtle diesel chug LFO for heavy trucks & pickups
    if (soundId === 'engine_truck' || soundId === 'engine_pickup' || soundId === 'engine_moto') {
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.type = 'sine';
      lfo.frequency.value = soundId === 'engine_truck' ? 11.5 : soundId === 'engine_moto' ? 18 : 14;
      lfoGain.gain.value = soundId === 'engine_truck' ? 0.22 : 0.12;
      lfo.connect(lfoGain);
      lfoGain.connect(g1.gain);
      lfo.start(startAt);
      lfo.stop(endAt + 0.04);
      bucket.push(lfo, lfoGain);
    }

    osc1.connect(g1);
    osc2.connect(g2);
    g1.connect(lowpass);
    g2.connect(lowpass);

    osc1.start(startAt);
    osc2.start(startAt);
    osc1.stop(endAt + 0.05);
    osc2.stop(endAt + 0.05);
    bucket.push(osc1, osc2, g1, g2);

    // Subtle patrol dual-tone siren layer for police vehicles
    if (soundId === 'siren_police') {
      const sirenOsc = ctx.createOscillator();
      const sirenLfo = ctx.createOscillator();
      const sirenLfoDepth = ctx.createGain();
      const sirenGain = ctx.createGain();

      sirenOsc.type = 'sine';
      sirenOsc.frequency.value = 720;
      sirenLfo.type = 'sine';
      sirenLfo.frequency.value = 1.6;
      sirenLfoDepth.gain.value = 170;
      sirenGain.gain.value = peakGain * 0.28;

      sirenLfo.connect(sirenLfoDepth);
      sirenLfoDepth.connect(sirenOsc.frequency);
      sirenOsc.connect(sirenGain);
      sirenGain.connect(destination);

      sirenOsc.start(startAt);
      sirenLfo.start(startAt);
      sirenOsc.stop(endAt + 0.04);
      sirenLfo.stop(endAt + 0.04);
      bucket.push(sirenOsc, sirenLfo, sirenLfoDepth, sirenGain);
    }
  }

  private scheduleSynthClip(
    ctx: AudioContext,
    destination: AudioNode,
    clip: AudioClip,
    timelineStartTime: number,
    bucket: AudioNode[],
  ) {
    const preset = clip.synthPreset || 'cinematic';
    const gainLevel = clip.volume / 100;
    const peakGain = Math.min(0.28, Math.max(0.02, gainLevel * 0.14));

    const now = ctx.currentTime;
    const delay = Math.max(0, clip.startTime - timelineStartTime);
    const offsetInClip = Math.max(0, timelineStartTime - clip.startTime);
    const remaining = Math.max(0.1, clip.duration - offsetInClip);
    const startAt = now + delay;
    const endAt = startAt + remaining;

    const fadeIn = Math.min(clip.fadeIn ?? 0, remaining * 0.45);
    const fadeOut = Math.min(clip.fadeOut ?? 0, remaining * 0.45);

    const master = ctx.createGain();
    if (fadeIn > 0 && offsetInClip < fadeIn) {
      master.gain.setValueAtTime(0.001, startAt);
      master.gain.linearRampToValueAtTime(peakGain, startAt + (fadeIn - offsetInClip));
    } else {
      master.gain.setValueAtTime(peakGain, startAt);
    }

    if (fadeOut > 0) {
      const fadeOutStart = Math.max(startAt, endAt - fadeOut);
      master.gain.setValueAtTime(peakGain, fadeOutStart);
      master.gain.linearRampToValueAtTime(0.001, endAt);
    }

    master.connect(destination);
    bucket.push(master);

    const freqs =
      preset === 'cinematic'
        ? [110, 164.81, 220]
        : preset === 'ambient'
          ? [130.81, 196, 261.63]
          : preset === 'lofi'
            ? [146.83, 220, 293.66]
            : [98, 146.83, 196];

    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const oscGain = ctx.createGain();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.value = f;
      filter.type = 'lowpass';
      filter.frequency.value = preset === 'pulse' ? 620 : 440;
      oscGain.gain.value = idx === 0 ? 0.55 : 0.28;

      osc.connect(filter);
      filter.connect(oscGain);
      oscGain.connect(master);
      osc.start(startAt);
      osc.stop(endAt + 0.05);
      bucket.push(osc, filter, oscGain);
    });
  }
}

export const audioEngine = new TimelineAudioEngine();
