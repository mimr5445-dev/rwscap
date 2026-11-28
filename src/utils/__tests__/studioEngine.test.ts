import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ADJUSTMENTS,
  DEFAULT_EXPORT_SETTINGS,
  DEFAULT_STUDIO_CONFIG,
  ProjectState,
  StudioConfig,
} from '../../types/editor';
import {
  createActorFromVault,
  evaluateActorAtTime,
  recordActorKeyframe,
} from '../sceneActors';
import {
  AUTO_DIRECTOR_SCENARIOS,
  evaluateGsapEase,
  evaluateStudioCameraAtTime,
  evaluateStudioExplode,
  scenePercentToScreenPercent,
  screenPercentToScenePercent,
  STUDIO_CAMERA_PRESETS,
  STUDIO_EASE_PRESETS,
} from '../studioEngine';
import {
  deserializeProjectJson,
  serializeProjectJson,
} from '../projectStorage';

describe('Next-Gen Studio Engine (GSAP + Three.js Config + Anatomy Reveal)', () => {
  it('evaluates all GSAP easing presets deterministically at boundaries and midpoint', () => {
    for (const preset of STUDIO_EASE_PRESETS) {
      expect(evaluateGsapEase(preset.id, 0)).toBeCloseTo(0, 4);
      expect(evaluateGsapEase(preset.id, 1)).toBeCloseTo(1, 4);
      const mid = evaluateGsapEase(preset.id, 0.5);
      expect(Number.isFinite(mid)).toBe(true);
    }
    // power3.out accelerates early so midpoint progress > linear (0.5)
    expect(evaluateGsapEase('power3.out', 0.5)).toBeGreaterThan(0.75);
    // back.out overshoots 1.0 slightly near t=0.7 before settling cleanly at 1.0
    expect(evaluateGsapEase('back.out', 0.65)).toBeGreaterThan(1.0);
  });

  it('applies GSAP motion easing curves and computes travelDist & speedNorm on actors', () => {
    let car = createActorFromVault('car', 'sport', 0, { x: 10, y: 50 }, 'car-gsap', 0);
    car = recordActorKeyframe(car, 2, 70, 50);

    const linearMid = evaluateActorAtTime(car, 1, 'linear');
    const power3Mid = evaluateActorAtTime(car, 1, 'power3.out');

    expect(linearMid.x).toBeCloseTo(40, 1);
    expect(power3Mid.x).toBeGreaterThan(linearMid.x + 12);
    expect(power3Mid.isMoving).toBe(true);
    expect(power3Mid.travelDist).toBeGreaterThan(30);
    expect(power3Mid.speedNorm).toBeGreaterThan(0.2);
  });

  it('evaluates all 6 GSAP Camera Director presets cleanly without NaN or bounds overflow', () => {
    let car = createActorFromVault('car', 'sedan', 0, { x: 20, y: 40 }, 'cam-car', 0);
    car = recordActorKeyframe(car, 6, 80, 75);

    for (const cam of STUDIO_CAMERA_PRESETS) {
      const cfg: StudioConfig = { ...DEFAULT_STUDIO_CONFIG, cameraPreset: cam.id };
      const tf = evaluateStudioCameraAtTime(cfg, [car], car.id, 3, 12);
      expect(Number.isFinite(tf.zoom)).toBe(true);
      expect(tf.zoom).toBeGreaterThanOrEqual(1);
      expect(Number.isFinite(tf.panX)).toBe(true);
      expect(Number.isFinite(tf.panY)).toBe(true);
      expect(Number.isFinite(tf.orbitYawDeg)).toBe(true);
    }

    // Orbit camera completes a full 360° sweep across duration
    const orbitEnd = evaluateStudioCameraAtTime(
      { ...DEFAULT_STUDIO_CONFIG, cameraPreset: 'orbit' },
      [car],
      car.id,
      12,
      12,
    );
    expect(orbitEnd.orbitYawDeg).toBeCloseTo(360, 1);
  });

  it('inverts screen-to-scene and scene-to-screen camera projections accurately', () => {
    const cam = {
      zoom: 1.35,
      panX: -9.5,
      panY: 6.2,
      tiltDeg: 1.8,
      orbitYawDeg: 12,
      orbitPitchDeg: 4,
      focusX: 60,
      focusY: 45,
    };

    const original = { x: 58, y: 47 };
    const projected = scenePercentToScreenPercent(original.x, original.y, cam);
    const recovered = screenPercentToScenePercent(projected.x, projected.y, cam);

    expect(recovered.x).toBeCloseTo(original.x, 1);
    expect(recovered.y).toBeCloseTo(original.y, 1);
  });

  it('evaluates manual and automatic GSAP Anatomy Reveal explode pulse smoothly', () => {
    const manual = evaluateStudioExplode(
      { ...DEFAULT_STUDIO_CONFIG, explodeAmount: 0.72, autoExplodePulse: false },
      2.5,
      12,
    );
    expect(manual).toBeCloseTo(0.72, 4);

    const pulseCfg: StudioConfig = {
      ...DEFAULT_STUDIO_CONFIG,
      explodeAmount: 0,
      autoExplodePulse: true,
    };
    const restStart = evaluateStudioExplode(pulseCfg, 0.2, 12);
    const peakHold = evaluateStudioExplode(pulseCfg, 3.2, 12);
    const settledEnd = evaluateStudioExplode(pulseCfg, 5.7, 12);

    expect(restStart).toBe(0);
    expect(peakHold).toBeGreaterThanOrEqual(0.95);
    expect(settledEnd).toBe(0);
  });

  it('builds all 4 Auto Director scenarios with valid 3D studio configs and timed actors', () => {
    expect(AUTO_DIRECTOR_SCENARIOS.length).toBe(4);
    for (const sc of AUTO_DIRECTOR_SCENARIOS) {
      const built = sc.build();
      expect(built.studioConfig.engine).toBe('3d');
      expect(built.actors.length).toBeGreaterThanOrEqual(2);
      for (const actor of built.actors) {
        expect(actor.keyframes.length).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('persists and validates studioConfig through projectStorage JSON round-trip', () => {
    const customConfig: StudioConfig = {
      engine: '3d',
      cameraPreset: 'orbit',
      lighting: 'night',
      filmStyle: 'blueprint',
      motionEase: 'back.out',
      explodeAmount: 0.65,
      autoExplodePulse: true,
      particles: false,
    };

    const project: ProjectState = {
      clips: [
        {
          id: 'c1',
          type: 'demo',
          name: 'Demo',
          sourceStart: 0,
          duration: 10,
          maxDuration: 20,
          speed: 1,
          volume: 100,
          demoVariant: 'worldmap',
          thumbnails: [],
        },
      ],
      audioClips: [],
      textItems: [],
      stickers: [],
      overlays: [],
      sceneActors: [createActorFromVault('car', 'police', 0)],
      studioConfig: customConfig,
      mutedMain: false,
      coverTime: 0.4,
      aspectRatio: '3:4',
      background: { mode: 'none', value: '#000000', blurAmount: 18 },
      filter: { id: 'original', intensity: 80 },
      adjustments: { ...DEFAULT_ADJUSTMENTS },
    };

    const raw = serializeProjectJson(project, DEFAULT_EXPORT_SETTINGS);
    const { data, error } = deserializeProjectJson(raw);
    expect(error).toBeNull();
    expect(data?.project.studioConfig).toMatchObject(customConfig);

    // Sanitizes corrupted/invalid studio values back to safe defaults
    const tampered = raw
      .replace('"orbit"', '"hacked-cam"')
      .replace('"explodeAmount": 0.65', '"explodeAmount": 999');
    const recovered = deserializeProjectJson(tampered);
    expect(recovered.error).toBeNull();
    expect(recovered.data?.project.studioConfig?.cameraPreset).toBe(
      DEFAULT_STUDIO_CONFIG.cameraPreset,
    );
    expect(recovered.data?.project.studioConfig?.explodeAmount).toBe(1);
  });
});
