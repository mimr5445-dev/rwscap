import { SceneActor, StudioConfig } from '../types/editor';
import { evaluateActorAtTime } from './sceneActors';
import {
  scenePercentToScreenPercent,
  StudioCameraTransform,
} from './studioEngine';
import { formatTimecode } from './time';

/**
 * Renders interactive editor guides (selected actor highlight ring, dashed motion path,
 * waypoint markers, and tap ripple) cleanly on Canvas 2D — shared by BOTH 3D Three.js
 * and 2D Classic modes so touch editing stays razor-sharp!
 */
export function renderStudioEditorGuides(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  actors: SceneActor[],
  currentTime: number,
  config: StudioConfig,
  selectedActorId?: string | null,
  tapRipple?: { x: number; y: number; progress: number } | null,
) {
  const scaleRef = Math.min(w, h) / 600;

  // 1. Dashed motion trail & keyframe dots for the selected actor
  if (selectedActorId) {
    const sel = actors.find((a) => a.id === selectedActorId);
    if (sel && sel.keyframes.length >= 2) {
      ctx.save();
      ctx.beginPath();
      sel.keyframes.forEach((kf, idx) => {
        const px = (kf.x / 100) * w;
        const py = (kf.y / 100) * h;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.strokeStyle = 'rgba(0, 202, 224, 0.82)';
      ctx.lineWidth = Math.max(1.8, 2.4 * scaleRef);
      ctx.setLineDash([7 * scaleRef, 5 * scaleRef]);
      ctx.stroke();
      ctx.setLineDash([]);

      for (const kf of sel.keyframes) {
        const px = (kf.x / 100) * w;
        const py = (kf.y / 100) * h;
        ctx.fillStyle = '#00CAE0';
        ctx.beginPath();
        ctx.arc(px, py, 3.8 * scaleRef, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#09181C';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
      ctx.restore();
    }

    // Selection ring around currently selected visible actor
    if (sel) {
      const pose = evaluateActorAtTime(sel, currentTime, config.motionEase);
      if (pose.visible) {
        const px = (pose.x / 100) * w;
        const py = (pose.y / 100) * h;
        const pulse = 1 + Math.sin(currentTime * 6) * 0.08;
        const r = (sel.kind === 'car' ? 36 : 22) * sel.scale * scaleRef * pulse;
        ctx.save();
        ctx.strokeStyle = '#00CAE0';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.ellipse(px, py + 4 * scaleRef, r, r * 0.56, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  // 2. Tap-to-move destination ripple
  if (tapRipple && tapRipple.progress >= 0 && tapRipple.progress <= 1) {
    const rx = (tapRipple.x / 100) * w;
    const ry = (tapRipple.y / 100) * h;
    ctx.save();
    ctx.strokeStyle = `rgba(0, 202, 224, ${(1 - tapRipple.progress) * 0.95})`;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(rx, ry, (8 + tapRipple.progress * 28) * scaleRef, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

/**
 * Renders atmospheric lighting grades (Sunset / Night headlights glow) AND the selected
 * motion-design Film Style inspired by `mg-styles-15`, `lemo-opuscar`, and `Anatomy Reveal`.
 * Rendered inside `renderCompositeFrame` so exported WebM videos capture every effect!
 */
export function renderStudioAtmosphereAndStyle(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  config: StudioConfig,
  actors: SceneActor[],
  selectedActorId: string | null | undefined,
  currentTime: number,
  explodeFactor: number,
  camera: StudioCameraTransform,
) {
  ctx.save();

  // 1. Lighting Atmosphere Wash (applies smoothly over the desert backdrop + 3D actors)
  if (config.lighting === 'sunset') {
    const grd = ctx.createLinearGradient(0, 0, w, h);
    grd.addColorStop(0, 'rgba(255, 118, 56, 0.24)');
    grd.addColorStop(0.5, 'rgba(255, 168, 92, 0.08)');
    grd.addColorStop(1, 'rgba(78, 32, 86, 0.28)');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, w, h);
  } else if (config.lighting === 'night') {
    const grd = ctx.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, 'rgba(8, 16, 44, 0.56)');
    grd.addColorStop(0.6, 'rgba(12, 22, 54, 0.44)');
    grd.addColorStop(1, 'rgba(5, 10, 26, 0.62)');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, w, h);

    // Subtle glowing warm pools around moving cars' headlights in screen space
    for (const actor of actors) {
      if (actor.kind !== 'car') continue;
      const pose = evaluateActorAtTime(actor, currentTime, config.motionEase);
      if (!pose.visible) continue;
      const screen = scenePercentToScreenPercent(pose.x, pose.y, camera);
      const rad = (pose.angleDeg * Math.PI) / 180;
      const gx = (screen.x / 100) * w + Math.cos(rad) * 34 * camera.zoom;
      const gy = (screen.y / 100) * h + Math.sin(rad) * 26 * camera.zoom;
      const glow = ctx.createRadialGradient(gx, gy, 2, gx, gy, 76 * camera.zoom);
      glow.addColorStop(0, 'rgba(255, 240, 185, 0.34)');
      glow.addColorStop(1, 'rgba(255, 220, 120, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(gx - 85 * camera.zoom, gy - 85 * camera.zoom, 170 * camera.zoom, 170 * camera.zoom);
    }
  }

  // 2. Film & Motion Design Style Overlays
  switch (config.filmStyle) {
    case 'isometric-3d': {
      // Soft diagonal warm desert sunbeams
      const beam = ctx.createLinearGradient(0, 0, w * 0.72, h * 0.68);
      beam.addColorStop(0, 'rgba(255, 232, 186, 0.13)');
      beam.addColorStop(0.45, 'rgba(255, 220, 160, 0.03)');
      beam.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = beam;
      ctx.fillRect(0, 0, w, h);
      break;
    }

    case 'blueprint': {
      // Anatomy Reveal technical engineering overlay: crisp blueprint wash + isometric grid + actor callout lines!
      ctx.fillStyle = 'rgba(8, 34, 52, 0.24)';
      ctx.fillRect(0, 0, w, h);

      const step = Math.max(28, Math.round(Math.min(w, h) / 14));
      ctx.strokeStyle = 'rgba(0, 202, 224, 0.15)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = step; x < w; x += step) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
      }
      for (let y = step; y < h; y += step) {
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
      }
      ctx.stroke();

      // Technical Anatomy Callout Annotations pointing to up to 2 visible actors
      const annotated = actors
        .map((a) => ({ actor: a, pose: evaluateActorAtTime(a, currentTime, config.motionEase) }))
        .filter((x) => x.pose.visible)
        .slice(0, 2);

      for (const { actor, pose } of annotated) {
        const screen = scenePercentToScreenPercent(pose.x, pose.y, camera);
        const ax = (screen.x / 100) * w;
        const ay = (screen.y / 100) * h;
        const dir = ax > w * 0.55 ? -1 : 1;
        const lx = ax + dir * 56;
        const ly = Math.max(42, ay - 46);

        ctx.strokeStyle = 'rgba(0, 226, 255, 0.88)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(ax, ay, 4, 0, Math.PI * 2);
        ctx.moveTo(ax, ay);
        ctx.lineTo(lx, ly);
        ctx.lineTo(lx + dir * 68, ly);
        ctx.stroke();

        ctx.fillStyle = 'rgba(6, 24, 36, 0.82)';
        const boxX = dir > 0 ? lx : lx - 108;
        ctx.fillRect(boxX, ly - 19, 108, 18);
        ctx.fillStyle = '#8CF6FF';
        ctx.font = '600 10.5px ui-monospace, SFMono-Regular, monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        const tag = explodeFactor > 0.05
          ? `ANATOMY ${Math.round(explodeFactor * 100)}%`
          : `${actor.modelId.toUpperCase()} · ${Math.round(actor.scale * 100)}%`;
        ctx.fillText(tag, boxX + 5, ly - 10);
      }
      break;
    }

    case 'cyber-hud': {
      // Inspired by mg-styles-15/22-hud: cyan tracking reticle locked on primary actor + telemetry readouts
      ctx.fillStyle = 'rgba(0, 26, 36, 0.16)';
      ctx.fillRect(0, 0, w, h);

      // Faint CRT scanlines
      ctx.fillStyle = 'rgba(0, 202, 224, 0.04)';
      for (let y = 0; y < h; y += 4) {
        ctx.fillRect(0, y, w, 1);
      }

      // Corner HUD brackets
      const m = 18;
      const len = 24;
      ctx.strokeStyle = 'rgba(0, 232, 255, 0.72)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(m, m + len); ctx.lineTo(m, m); ctx.lineTo(m + len, m);
      ctx.moveTo(w - m - len, m); ctx.lineTo(w - m, m); ctx.lineTo(w - m, m + len);
      ctx.moveTo(m, h - m - len); ctx.lineTo(m, h - m); ctx.lineTo(m + len, h - m);
      ctx.moveTo(w - m - len, h - m); ctx.lineTo(w - m, h - m); ctx.lineTo(w - m, h - m - len);
      ctx.stroke();

      // Target reticle locked onto selected or first visible actor
      const target =
        actors.find((a) => a.id === selectedActorId) ||
        actors.find((a) => evaluateActorAtTime(a, currentTime, config.motionEase).visible);

      if (target) {
        const pose = evaluateActorAtTime(target, currentTime, config.motionEase);
        if (pose.visible) {
          const screen = scenePercentToScreenPercent(pose.x, pose.y, camera);
          const rx = (screen.x / 100) * w;
          const ry = (screen.y / 100) * h;
          const radius = 34 + Math.sin(currentTime * 5) * 3;
          ctx.save();
          ctx.translate(rx, ry);
          ctx.rotate(currentTime * 0.9);
          ctx.strokeStyle = 'rgba(0, 240, 255, 0.85)';
          ctx.lineWidth = 1.6;
          ctx.setLineDash([12, 8]);
          ctx.beginPath();
          ctx.arc(0, 0, radius, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();

          ctx.fillStyle = '#00F0FF';
          ctx.font = '700 10.5px ui-monospace, SFMono-Regular, monospace';
          ctx.textAlign = 'left';
          ctx.fillText(
            `LOCK // ${target.modelId.toUpperCase()}  SPD ${Math.round(pose.speedNorm * 120)} KM/H`,
            m + 8,
            m + 14,
          );
          ctx.fillText(
            `XY ${pose.x.toFixed(1)} , ${pose.y.toFixed(1)}`,
            m + 8,
            m + 28,
          );
        }
      }
      break;
    }

    case 'synthwave': {
      // Inspired by mg-styles-15/10-synthwave: neon twilight wash + retro VHS scanlines
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, 'rgba(84, 18, 128, 0.34)');
      grad.addColorStop(0.52, 'rgba(255, 62, 148, 0.16)');
      grad.addColorStop(1, 'rgba(0, 202, 224, 0.22)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
      const offset = Math.floor(currentTime * 18) % 6;
      for (let y = offset; y < h; y += 6) {
        ctx.fillRect(0, y, w, 1.2);
      }

      // Retro VHS timestamp badge
      ctx.fillStyle = 'rgba(255, 245, 210, 0.82)';
      ctx.font = '700 12px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`PLAY ▶  ${formatTimecode(currentTime)}  80s`, 16, 26);
      break;
    }

    case 'cinema-35mm': {
      // Inspired by lemo-opuscar: warm Kodak halation + anamorphic letterbox + crisp film counter
      const vig = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.28, w / 2, h / 2, Math.max(w, h) * 0.75);
      vig.addColorStop(0, 'rgba(255, 205, 140, 0.04)');
      vig.addColorStop(1, 'rgba(14, 9, 6, 0.42)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);

      // Sleek subtle 2.35:1 anamorphic letterbox bars
      const barH = Math.round(h * 0.065);
      ctx.fillStyle = '#090909';
      ctx.fillRect(0, 0, w, barH);
      ctx.fillRect(0, h - barH, w, barH);

      ctx.fillStyle = 'rgba(240, 224, 195, 0.65)';
      ctx.font = '600 10px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`35MM · ${formatTimecode(currentTime)}`, 14, h - barH / 2 + 3);
      break;
    }

    case 'cel-boil': {
      // Inspired by mg-styles-15/05-cel-boil: kinetic manga/cel speed lines + hand-drawn frame wobble
      const boilTick = Math.floor(currentTime * 10);
      const wobble = Math.sin(boilTick * 3.7) * 1.6;
      ctx.strokeStyle = 'rgba(20, 20, 22, 0.85)';
      ctx.lineWidth = 4;
      ctx.strokeRect(6 + wobble, 6 - wobble, w - 12, h - 12);

      // Kinetic speed streaks behind fast-moving vehicles
      for (const actor of actors) {
        const pose = evaluateActorAtTime(actor, currentTime, config.motionEase);
        if (!pose.visible || !pose.isMoving || pose.speedNorm < 0.22) continue;
        const screen = scenePercentToScreenPercent(pose.x, pose.y, camera);
        const ax = (screen.x / 100) * w;
        const ay = (screen.y / 100) * h;
        const rad = (pose.angleDeg * Math.PI) / 180;
        ctx.strokeStyle = 'rgba(255, 250, 232, 0.72)';
        ctx.lineWidth = 2;
        for (let i = -1; i <= 1; i++) {
          const perpX = -Math.sin(rad) * i * 9;
          const perpY = Math.cos(rad) * i * 9;
          const len = 22 + ((boilTick + i * 7) % 14);
          ctx.beginPath();
          ctx.moveTo(ax - Math.cos(rad) * 18 + perpX, ay - Math.sin(rad) * 18 + perpY);
          ctx.lineTo(ax - Math.cos(rad) * (18 + len) + perpX, ay - Math.sin(rad) * (18 + len) + perpY);
          ctx.stroke();
        }
      }
      break;
    }

    case 'clean':
    default:
      break;
  }

  ctx.restore();
}
