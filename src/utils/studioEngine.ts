import gsap from 'gsap';
import {
  DEFAULT_STUDIO_CONFIG,
  FilterId,
  SceneActor,
  StudioCameraPresetId,
  StudioConfig,
  StudioEaseId,
  StudioFilmStyleId,
  StudioLightingId,
} from '../types/editor';
import {
  createActorFromVault,
  evaluateActorAtTime,
  recordActorKeyframe,
} from './sceneActors';
import { clamp } from './time';

export interface StudioCameraTransform {
  /** Scale multiplier around scene center (1 = full view) */
  zoom: number;
  /** Horizontal camera offset in canvas-% (positive shifts scene right) */
  panX: number;
  /** Vertical camera offset in canvas-% (positive shifts scene down) */
  panY: number;
  /** Subtle Dutch/cinema roll in degrees */
  tiltDeg: number;
  /** Extra 3D orbital yaw rotation applied inside Three.js stage (degrees) */
  orbitYawDeg: number;
  /** Extra 3D pitch offset applied inside Three.js stage (degrees) */
  orbitPitchDeg: number;
  /** Scene focus point in % (used by HUD & follow camera) */
  focusX: number;
  focusY: number;
}

const EASE_CACHE = new Map<StudioEaseId, (progress: number) => number>();

function resolveGsapEaseString(easeId: StudioEaseId): string {
  switch (easeId) {
    case 'power3.out':
      return 'power3.out';
    case 'back.out':
      return 'back.out(1.45)';
    case 'elastic.out':
      return 'elastic.out(1, 0.58)';
    case 'expo.inOut':
      return 'expo.inOut';
    case 'linear':
      return 'none';
    case 'power2.inOut':
    default:
      return 'power2.inOut';
  }
}

/** Deterministic GSAP easing evaluator (`gsap.parseEase`) — identical across preview, scrub & WebM export */
export function evaluateGsapEase(easeId: StudioEaseId | undefined, rawT: number): number {
  const t = clamp(rawT, 0, 1);
  const key: StudioEaseId = easeId ?? 'power2.inOut';
  let fn = EASE_CACHE.get(key);
  if (!fn) {
    const parsed = gsap.parseEase(resolveGsapEaseString(key));
    fn = typeof parsed === 'function' ? parsed : (v: number) => v;
    EASE_CACHE.set(key, fn);
  }
  const value = fn(t);
  return Number.isFinite(value) ? value : t;
}

/**
 * Evaluates Anatomy Reveal explode factor (0..1) at `time`.
 * Combines manual `explodeAmount` with optional automatic GSAP explode-and-snap-back choreography.
 */
export function evaluateStudioExplode(
  config: StudioConfig | undefined,
  time: number,
  totalDuration: number,
): number {
  const cfg = config ?? DEFAULT_STUDIO_CONFIG;
  const manual = clamp(cfg.explodeAmount, 0, 1);
  if (!cfg.autoExplodePulse) return manual;

  const cycleLen = clamp(Math.min(totalDuration, 6), 3, 6);
  const phase = ((time % cycleLen) + cycleLen) % cycleLen / cycleLen;
  // Beat inspired by Anatomy Reveal: rest (0..0.15) -> spring explode (0.15..0.42) -> inspect hold (0.42..0.68) -> snap back (0.68..0.88) -> hero hold
  let pulse = 0;
  if (phase < 0.15) {
    pulse = 0;
  } else if (phase < 0.42) {
    const u = (phase - 0.15) / 0.27;
    pulse = clamp(evaluateGsapEase('back.out', u), 0, 1.08);
  } else if (phase < 0.68) {
    pulse = 1;
  } else if (phase < 0.88) {
    const u = (phase - 0.68) / 0.2;
    pulse = 1 - clamp(evaluateGsapEase('power3.out', u), 0, 1);
  } else {
    pulse = 0;
  }

  return clamp(Math.max(manual, pulse), 0, 1.08);
}

/**
 * Deterministic GSAP-driven Cinematic Camera Director (inspired by video-shotcraft & huashu-motion).
 */
export function evaluateStudioCameraAtTime(
  config: StudioConfig | undefined,
  actors: SceneActor[],
  selectedActorId: string | null | undefined,
  time: number,
  totalDuration: number,
): StudioCameraTransform {
  const cfg = config ?? DEFAULT_STUDIO_CONFIG;
  const safeDur = Math.max(1, totalDuration);
  const normT = clamp(time / safeDur, 0, 1);

  const identity: StudioCameraTransform = {
    zoom: 1,
    panX: 0,
    panY: 0,
    tiltDeg: 0,
    orbitYawDeg: 0,
    orbitPitchDeg: 0,
    focusX: 50,
    focusY: 50,
  };

  if (cfg.cameraPreset === 'static') {
    return identity;
  }

  // Pick focus actor (selected actor first, otherwise first visible actor)
  const targetActor =
    actors.find((a) => a.id === selectedActorId) ||
    actors.find((a) => evaluateActorAtTime(a, time, cfg.motionEase).visible) ||
    actors[0] ||
    null;

  const targetPose = targetActor
    ? evaluateActorAtTime(targetActor, time, cfg.motionEase)
    : null;
  const focusX = targetPose && targetPose.visible ? targetPose.x : 50;
  const focusY = targetPose && targetPose.visible ? targetPose.y : 52;

  switch (cfg.cameraPreset) {
    case 'follow': {
      // Smooth follow-cam locked gently onto the active actor while keeping background framed cleanly
      const zoom = 1.32;
      const maxPan = ((zoom - 1) / (2 * zoom)) * 100 * 0.92;
      const panX = clamp((50 - focusX) * 0.68, -maxPan, maxPan);
      const panY = clamp((50 - focusY) * 0.68, -maxPan, maxPan);
      return {
        zoom,
        panX,
        panY,
        tiltDeg: clamp((focusX - 50) * 0.04, -1.8, 1.8),
        orbitYawDeg: clamp((focusX - 50) * 0.22, -10, 10),
        orbitPitchDeg: 3,
        focusX,
        focusY,
      };
    }

    case 'hero-reveal': {
      // huashu-motion launch film reveal: crane-in from wide shot to hero close-up using GSAP power3.out
      const intro = evaluateGsapEase('power3.out', clamp(time / Math.min(3.2, safeDur * 0.45), 0, 1));
      const drift = Math.sin(normT * Math.PI * 2) * 1.6;
      const zoom = 1 + 0.16 * intro;
      const maxPan = ((zoom - 1) / (2 * zoom)) * 100 * 0.85;
      const panX = clamp((50 - focusX) * 0.32 * intro + drift * 0.4, -maxPan, maxPan);
      const panY = clamp((50 - focusY) * 0.28 * intro, -maxPan, maxPan);
      return {
        zoom,
        panX,
        panY,
        tiltDeg: (1 - intro) * -1.4,
        orbitYawDeg: (1 - intro) * -16 + Math.sin(normT * Math.PI) * 8,
        orbitPitchDeg: (1 - intro) * 8,
        focusX,
        focusY,
      };
    }

    case 'orbit': {
      // Anatomy Reveal 360° 3D turntable inspection around active models
      const zoom = 1.18 + Math.sin(normT * Math.PI) * 0.08;
      const orbitYawDeg = normT * 360;
      const orbitPitchDeg = Math.sin(normT * Math.PI * 2) * 8;
      const maxPan = ((zoom - 1) / (2 * zoom)) * 100 * 0.8;
      const panX = clamp((50 - focusX) * 0.45, -maxPan, maxPan);
      const panY = clamp((50 - focusY) * 0.45, -maxPan, maxPan);
      return {
        zoom,
        panX,
        panY,
        tiltDeg: Math.sin(normT * Math.PI * 2) * 0.8,
        orbitYawDeg,
        orbitPitchDeg,
        focusX,
        focusY,
      };
    }

    case 'dolly-push': {
      // video-shotcraft dramatic dolly push-in & smooth breathe-back via GSAP expo.inOut
      const half = normT < 0.6 ? normT / 0.6 : 1 - (normT - 0.6) / 0.4;
      const push = evaluateGsapEase('expo.inOut', clamp(half, 0, 1));
      const zoom = 1 + 0.34 * push;
      const maxPan = ((zoom - 1) / (2 * zoom)) * 100 * 0.88;
      const panX = clamp((50 - focusX) * 0.55 * push, -maxPan, maxPan);
      const panY = clamp((50 - focusY) * 0.55 * push, -maxPan, maxPan);
      return {
        zoom,
        panX,
        panY,
        tiltDeg: push * 1.1,
        orbitYawDeg: push * 14,
        orbitPitchDeg: push * -5,
        focusX,
        focusY,
      };
    }

    case 'drone': {
      // Sweeping aerial drone pass across the desert gas station highway
      const sweep = evaluateGsapEase('power2.inOut', normT);
      const zoom = 1.24 + Math.sin(normT * Math.PI) * 0.1;
      const maxPan = ((zoom - 1) / (2 * zoom)) * 100 * 0.9;
      const panX = clamp((0.5 - sweep) * 24, -maxPan, maxPan);
      const panY = clamp(Math.sin(sweep * Math.PI) * -9 + 3, -maxPan, maxPan);
      return {
        zoom,
        panX,
        panY,
        tiltDeg: (sweep - 0.5) * 3.2,
        orbitYawDeg: (sweep - 0.5) * 32,
        orbitPitchDeg: 10 - Math.sin(sweep * Math.PI) * 6,
        focusX,
        focusY,
      };
    }

    default:
      return identity;
  }
}

/**
 * Converts a screen tap/pointer coordinate (0..100%) back into scene coordinate (0..100%),
 * inverting the active GSAP camera zoom/pan/tilt so direct touch steering stays pixel-exact!
 */
export function screenPercentToScenePercent(
  screenX: number,
  screenY: number,
  camera: StudioCameraTransform,
): { x: number; y: number } {
  const dx = screenX - 50;
  const dy = screenY - 50;
  const rad = (-camera.tiltDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rx = dx * cos - dy * sin;
  const ry = dx * sin + dy * cos;
  const safeZoom = Math.max(0.25, camera.zoom);
  const sceneX = rx / safeZoom - camera.panX + 50;
  const sceneY = ry / safeZoom - camera.panY + 50;
  return {
    x: clamp(Number(sceneX.toFixed(2)), 4, 96),
    y: clamp(Number(sceneY.toFixed(2)), 8, 95),
  };
}

/** Forward projects a scene coordinate (0..100%) into screen space (0..100%) */
export function scenePercentToScreenPercent(
  sceneX: number,
  sceneY: number,
  camera: StudioCameraTransform,
): { x: number; y: number } {
  const sx = (sceneX - 50 + camera.panX) * camera.zoom;
  const sy = (sceneY - 50 + camera.panY) * camera.zoom;
  const rad = (camera.tiltDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: Number((sx * cos - sy * sin + 50).toFixed(2)),
    y: Number((sx * sin + sy * cos + 50).toFixed(2)),
  };
}

export const STUDIO_CAMERA_PRESETS: Array<{
  id: StudioCameraPresetId;
  label: string;
  badge: string;
}> = [
  { id: 'static', label: 'كاميرا ثابتة', badge: 'تحرير' },
  { id: 'follow', label: 'تتبع العنصر', badge: 'GSAP' },
  { id: 'hero-reveal', label: 'افتتاحية سينمائية', badge: 'إطلاق' },
  { id: 'orbit', label: 'دوران 360°', badge: '3D' },
  { id: 'dolly-push', label: 'دولي زوم', badge: 'لقطة' },
  { id: 'drone', label: 'طيران درون', badge: 'جوي' },
];

export const STUDIO_LIGHTING_PRESETS: Array<{
  id: StudioLightingId;
  label: string;
  swatch: string;
}> = [
  { id: 'noon', label: 'نهار مشمس', swatch: 'linear-gradient(135deg,#f8d89c,#e8aa63)' },
  { id: 'sunset', label: 'غروب ذهبي', swatch: 'linear-gradient(135deg,#ff7f45,#6c3556)' },
  { id: 'night', label: 'ليل بأضواء 3D', swatch: 'linear-gradient(135deg,#1d2e57,#070b18)' },
];

export const STUDIO_FILM_STYLES: Array<{
  id: StudioFilmStyleId;
  label: string;
  sourceSkill: string;
  swatch: string;
}> = [
  { id: 'isometric-3d', label: 'إيزومتري 3D', sourceSkill: 'Three.js', swatch: 'linear-gradient(135deg,#d8a464,#5c4738)' },
  { id: 'clean', label: 'نقي أصلي', sourceSkill: 'Studio', swatch: 'linear-gradient(135deg,#3b4046,#1f2226)' },
  { id: 'blueprint', label: 'مخطط تفكيكي', sourceSkill: 'Anatomy', swatch: 'linear-gradient(135deg,#00cae0,#0c2838)' },
  { id: 'cyber-hud', label: 'رادار HUD', sourceSkill: 'mg-styles', swatch: 'linear-gradient(135deg,#00f0ff,#09202b)' },
  { id: 'synthwave', label: 'سينثويف 80s', sourceSkill: 'mg-styles', swatch: 'linear-gradient(135deg,#ff4796,#3d1766)' },
  { id: 'cinema-35mm', label: 'فيلم 35mm', sourceSkill: 'Opuscar', swatch: 'linear-gradient(135deg,#b07b4f,#1c1612)' },
  { id: 'cel-boil', label: 'خطوط حركة', sourceSkill: 'mg-styles', swatch: 'linear-gradient(135deg,#ffd447,#2d2a24)' },
];

export const STUDIO_EASE_PRESETS: Array<{
  id: StudioEaseId;
  label: string;
  curveNote: string;
}> = [
  { id: 'power2.inOut', label: 'ناعم طبيعي', curveNote: 'power2' },
  { id: 'power3.out', label: 'انطلاقة سريعة', curveNote: 'power3' },
  { id: 'expo.inOut', label: 'سينمائي درامي', curveNote: 'expo' },
  { id: 'back.out', label: 'ارتداد مرن', curveNote: 'back' },
  { id: 'elastic.out', label: 'نابض حيوي', curveNote: 'elastic' },
  { id: 'linear', label: 'ثابت خطي', curveNote: 'linear' },
];

export type AutoDirectorScenarioId =
  | 'desert-chase'
  | 'anatomy-showcase'
  | 'station-story'
  | 'cyber-night';

export interface AutoDirectorScenario {
  id: AutoDirectorScenarioId;
  title: string;
  subtitle: string;
  badge: string;
  build: () => {
    studioConfig: StudioConfig;
    actors: SceneActor[];
    filterId: FilterId;
  };
}

export const AUTO_DIRECTOR_SCENARIOS: AutoDirectorScenario[] = [
  {
    id: 'desert-chase',
    title: 'مطاردة الطريق الصحراوي',
    subtitle: 'كوبيه + دورية بأضواء 3D + تتبع GSAP',
    badge: 'Shotcraft',
    build: () => {
      let sport = createActorFromVault('car', 'sport', 0, { x: 8, y: 50 }, 'dir-chase-sport', 0);
      sport = recordActorKeyframe(sport, 3.2, 46, 67, { actionLabel: 'تجاوز سريع أمام المحطة' });
      sport = recordActorKeyframe(sport, 6.8, 88, 89, { actionLabel: 'انطلاقة نحو الأفق' });

      let police = createActorFromVault('car', 'police', 0.4, { x: 6, y: 49 }, 'dir-chase-police', 1);
      police = recordActorKeyframe(police, 3.8, 41, 65, { actionLabel: 'ملاحقة بأضواء الطوارئ' });
      police = recordActorKeyframe(police, 7.6, 82, 86, { actionLabel: 'إغلاق المسار' });

      let attendant = createActorFromVault('person', 'attendant', 0, { x: 54, y: 48 }, 'dir-chase-watch', 0);
      attendant = recordActorKeyframe(attendant, 3.5, 48, 53, { actionLabel: 'مراقبة المطاردة' });

      return {
        studioConfig: {
          engine: '3d',
          cameraPreset: 'follow',
          lighting: 'sunset',
          filmStyle: 'cinema-35mm',
          motionEase: 'expo.inOut',
          explodeAmount: 0,
          autoExplodePulse: false,
          particles: true,
        },
        actors: [sport, police, attendant],
        filterId: 'warm',
      };
    },
  },
  {
    id: 'anatomy-showcase',
    title: 'عرض تشريحي 3D (Anatomy)',
    subtitle: 'تفكيك أجزاء المركبة 3D + دوران 360° + مخطط',
    badge: 'Anatomy',
    build: () => {
      let heroCar = createActorFromVault('car', 'sport', 0, { x: 46, y: 60 }, 'dir-anat-car', 0);
      heroCar = { ...heroCar, scale: 1.45 };
      heroCar = recordActorKeyframe(heroCar, 6.0, 50, 62, { actionLabel: 'عرض تفكيكي للأجزاء' });

      let explorer = createActorFromVault('person', 'photographer', 0, { x: 62, y: 55 }, 'dir-anat-photo', 0);
      explorer = recordActorKeyframe(explorer, 4.5, 58, 58, { actionLabel: 'توثيق النموذج' });

      return {
        studioConfig: {
          engine: '3d',
          cameraPreset: 'orbit',
          lighting: 'noon',
          filmStyle: 'blueprint',
          motionEase: 'back.out',
          explodeAmount: 0.65,
          autoExplodePulse: true,
          particles: true,
        },
        actors: [heroCar, explorer],
        filterId: 'slate',
      };
    },
  },
  {
    id: 'cyber-night',
    title: 'قيادة ليلية HUD + سايبر',
    subtitle: 'إضاءة ليلية ومصابيح أمامية 3D + رادار تتبع',
    badge: 'MG-15',
    build: () => {
      let pickup = createActorFromVault('car', 'pickup', 0, { x: 12, y: 52 }, 'dir-cyber-pickup', 0);
      pickup = recordActorKeyframe(pickup, 3.0, 44, 53, { actionLabel: 'دخول ساحة الوقود ليلاً' });
      pickup = recordActorKeyframe(pickup, 6.5, 78, 83, { actionLabel: 'مغادرة الطريق السريع' });

      let moto = createActorFromVault('car', 'moto', 0.8, { x: 84, y: 86 }, 'dir-cyber-moto', 1);
      moto = recordActorKeyframe(moto, 4.5, 36, 62, { actionLabel: 'عبور معاكس سريع' });

      return {
        studioConfig: {
          engine: '3d',
          cameraPreset: 'dolly-push',
          lighting: 'night',
          filmStyle: 'cyber-hud',
          motionEase: 'power3.out',
          explodeAmount: 0,
          autoExplodePulse: false,
          particles: true,
        },
        actors: [pickup, moto],
        filterId: 'cyber',
      };
    },
  },
  {
    id: 'station-story',
    title: 'قصة محطة الصحراء',
    subtitle: 'وصول سيدان للتزود بالوقود + افتتاحية درون',
    badge: 'Huashu',
    build: () => {
      let sedan = createActorFromVault('car', 'sedan', 0, { x: 14, y: 53 }, 'dir-story-sedan', 0);
      sedan = recordActorKeyframe(sedan, 2.2, 37, 63, { actionLabel: 'الانعطاف للمحطة' });
      sedan = recordActorKeyframe(sedan, 4.2, 43, 52, { actionLabel: 'التوقف عند المضخة' });
      sedan = recordActorKeyframe(sedan, 7.5, 43, 52, { actionLabel: 'تعبئة الوقود' });
      sedan = recordActorKeyframe(sedan, 10.5, 80, 84, { actionLabel: 'استكمال الرحلة' });

      let attendant = createActorFromVault('person', 'attendant', 0, { x: 58, y: 47 }, 'dir-story-att', 0);
      attendant = recordActorKeyframe(attendant, 3.4, 58, 47, { actionLabel: 'انتظار الوصول' });
      attendant = recordActorKeyframe(attendant, 5.2, 48, 52, { actionLabel: 'خدمة السيارة' });

      let traveler = createActorFromVault('person', 'traveler', 4.3, { x: 42, y: 55 }, 'dir-story-trav', 1);
      traveler = recordActorKeyframe(traveler, 6.8, 56, 48, { actionLabel: 'الذهاب إلى المتجر' });

      return {
        studioConfig: {
          engine: '3d',
          cameraPreset: 'hero-reveal',
          lighting: 'noon',
          filmStyle: 'isometric-3d',
          motionEase: 'power2.inOut',
          explodeAmount: 0,
          autoExplodePulse: false,
          particles: true,
        },
        actors: [sedan, attendant, traveler],
        filterId: 'original',
      };
    },
  },
];
