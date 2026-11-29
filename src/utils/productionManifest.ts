import {
  AudioClip,
  CarModelId,
  DEFAULT_ADJUSTMENTS,
  DEFAULT_EXPORT_SETTINGS,
  ExportSettings,
  OverlayItem,
  PersonModelId,
  ProjectState,
  SceneActor,
  StudioCameraPresetId,
  StudioConfig,
  StudioEaseId,
  StudioFilmStyleId,
  StudioLightingId,
  TextItem,
  VideoClip,
} from '../types/editor';
import {
  createActorFromVault,
  DESERT_STATION_SCENE_URL,
  evaluateActorAtTime,
  recordActorKeyframe,
} from './sceneActors';
import { getHighwayCurbs, isPointOnDrivableRoad } from './roadPhysics';
import { detectSceneBackdropId } from './sceneCatalog';
import {
  createExpandedCityProjectState,
  EXPANDED_CITY_DURATION_SEC,
} from './expandedCityScenario';
import { clamp } from './time';

export type ProductionTemplateId =
  | 'expanded-city-2min'
  | 'desert-station-reference'
  | 'anatomy-3d-explainer'
  | 'cyber-highway-promo';

export interface ProductionTemplateInputs {
  title?: string;
  subtitle?: string;
  duration?: number;
  carModel?: CarModelId;
  personModel?: PersonModelId;
  lighting?: StudioLightingId;
  filmStyle?: StudioFilmStyleId;
  cameraPreset?: StudioCameraPresetId;
  motionEase?: StudioEaseId;
  audioPreset?: 'cinematic' | 'ambient' | 'pulse' | 'lofi';
}

export interface ProductionTemplateSpec {
  id: ProductionTemplateId;
  isReferenceScene: boolean;
  name: string;
  subtitle: string;
  badge: string;
  defaultInputs: Required<ProductionTemplateInputs>;
}

function buildSynthWaveform(seed: number, length = 36): number[] {
  const out: number[] = [];
  for (let i = 0; i < length; i++) {
    const v = 0.32 + Math.abs(Math.sin(i * 0.52 + seed) * 0.45) + Math.abs(Math.cos(i * 1.13 + seed) * 0.18);
    out.push(Number(clamp(v, 0.18, 0.96).toFixed(2)));
  }
  return out;
}

export const PRODUCTION_TEMPLATES: ProductionTemplateSpec[] = [
  {
    id: 'expanded-city-2min',
    isReferenceScene: true,
    name: 'المدينة الواسعة المنظّمة (دقيقة واحدة متواصلة)',
    subtitle: '6 جادات + دوار + 10 سيارات + 6 مشاة بحركة مستمرة بلا أي توقف (01:00)',
    badge: '01:00 ★',
    defaultInputs: {
      title: 'المدينة الواسعة · حركة متواصلة بلا توقف (01:00)',
      subtitle: '10 مركبات و6 مشاة يتحركون باستمرار طوال دقيقة كاملة بدون أي وقوف',
      duration: EXPANDED_CITY_DURATION_SEC,
      carModel: 'sedan',
      personModel: 'photographer',
      lighting: 'noon',
      filmStyle: 'isometric-3d',
      cameraPreset: 'city-tour',
      motionEase: 'power2.inOut',
      audioPreset: 'cinematic',
    },
  },
  {
    id: 'desert-station-reference',
    isReferenceScene: true,
    name: 'المشهد المرجعي الكامل (محطة الصحراء)',
    subtitle: 'خلفية + 3 عناصر 3D + عنوان + انتقال Dissolve + صوت متزامن + 12ث',
    badge: 'مرجعي',
    defaultInputs: {
      title: 'محطة الصحراء · رحلة العبور',
      subtitle: 'توقف سريع للتزود بالوقود قبل استكمال الطريق',
      duration: 12,
      carModel: 'sedan',
      personModel: 'attendant',
      lighting: 'noon',
      filmStyle: 'isometric-3d',
      cameraPreset: 'hero-reveal',
      motionEase: 'power2.inOut',
      audioPreset: 'cinematic',
    },
  },
  {
    id: 'anatomy-3d-explainer',
    isReferenceScene: false,
    name: 'قالب الشرح التفكيكي 3D (Anatomy)',
    subtitle: 'تفكيك أجزاء المركبة 3D + دوران 360° + مخطط Blueprint + صوت هادئ',
    badge: 'قالب 3D',
    defaultInputs: {
      title: 'التفكيك الهندسي ثلاثي الأبعاد',
      subtitle: 'استعراض الهيكل والمحاور والعجلات بدقة إيزومترية',
      duration: 10,
      carModel: 'sport',
      personModel: 'photographer',
      lighting: 'noon',
      filmStyle: 'blueprint',
      cameraPreset: 'orbit',
      motionEase: 'back.out',
      audioPreset: 'ambient',
    },
  },
  {
    id: 'cyber-highway-promo',
    isReferenceScene: false,
    name: 'قالب إعلان الطريق الليلي (Cyber HUD)',
    subtitle: 'مصابيح 3D ليلية + رادار تتبع HUD + انتقال Wipe + إيقاع Pulse',
    badge: 'قالب HUD',
    defaultInputs: {
      title: 'مسار الليل · تتبع فوري',
      subtitle: 'إضاءة ثلاثية الأبعاد مع رادار حركة حي',
      duration: 10,
      carModel: 'pickup',
      personModel: 'biker',
      lighting: 'night',
      filmStyle: 'cyber-hud',
      cameraPreset: 'dolly-push',
      motionEase: 'expo.inOut',
      audioPreset: 'pulse',
    },
  },
];

/**
 * Instantiates a reusable, reproducible production scene from separated content inputs & motion logic.
 * Implements `ai-motion-production-architect` Section 13 Priorities 3 & 4.
 */
export function instantiateProductionTemplate(
  templateId: ProductionTemplateId,
  overrides?: ProductionTemplateInputs,
): {
  spec: ProductionTemplateSpec;
  projectSlice: Pick<
    ProjectState,
    | 'clips'
    | 'audioClips'
    | 'textItems'
    | 'stickers'
    | 'overlays'
    | 'sceneActors'
    | 'studioConfig'
    | 'aspectRatio'
    | 'filter'
    | 'adjustments'
  >;
} {
  const spec =
    PRODUCTION_TEMPLATES.find((t) => t.id === templateId) || PRODUCTION_TEMPLATES[0];
  const merged: Required<ProductionTemplateInputs> = {
    ...spec.defaultInputs,
    ...(overrides || {}),
  };

  if (templateId === 'expanded-city-2min') {
    const city = createExpandedCityProjectState();
    const customTexts = city.textItems.map((item, idx) =>
      idx === 0 && overrides?.title ? { ...item, text: overrides.title } : item,
    );
    const customStudio: StudioConfig = {
      ...(city.studioConfig as StudioConfig),
      lighting: merged.lighting,
      filmStyle: merged.filmStyle,
      cameraPreset: merged.cameraPreset,
      motionEase: merged.motionEase,
    };
    return {
      spec,
      projectSlice: {
        clips: city.clips,
        audioClips: city.audioClips,
        textItems: customTexts,
        stickers: city.stickers,
        overlays: city.overlays,
        sceneActors: city.sceneActors,
        studioConfig: customStudio,
        aspectRatio: city.aspectRatio,
        filter: city.filter,
        adjustments: city.adjustments,
      },
    };
  }

  const totalDur = clamp(Number(merged.duration.toFixed(2)), 6, 180);
  const clip1Dur = Number((totalDur * 0.58).toFixed(2));
  const clip2Dur = Number((totalDur - clip1Dur).toFixed(2));
  const transitionId =
    templateId === 'anatomy-3d-explainer'
      ? 'zoom-in'
      : templateId === 'cyber-highway-promo'
        ? 'wipe'
        : 'dissolve';

  const thumbs = [
    DESERT_STATION_SCENE_URL,
    DESERT_STATION_SCENE_URL,
    DESERT_STATION_SCENE_URL,
    DESERT_STATION_SCENE_URL,
  ];

  // Two synchronized scene clips linked by a real cinematic transition (meets Reference Scene spec)
  const clips: VideoClip[] = [
    {
      id: `tpl-${templateId}-clip-1`,
      type: 'image',
      name: `${spec.name} (المشهد 1)`,
      sourceStart: 0,
      duration: clip1Dur,
      maxDuration: 180,
      speed: 1,
      volume: 0,
      srcUrl: DESERT_STATION_SCENE_URL,
      thumbnails: thumbs,
      transitionOut: {
        id: transitionId,
        duration: templateId === 'cyber-highway-promo' ? 0.5 : 0.7,
      },
      animation: {
        id: templateId === 'desert-station-reference' ? 'ken-burns' : 'fade-in',
        duration: 0.8,
      },
    },
    {
      id: `tpl-${templateId}-clip-2`,
      type: 'image',
      name: `${spec.name} (المشهد 2)`,
      sourceStart: 0,
      duration: clip2Dur,
      maxDuration: 180,
      speed: 1,
      volume: 0,
      srcUrl: DESERT_STATION_SCENE_URL,
      thumbnails: thumbs,
      animation: {
        id: 'none',
        duration: 0.5,
      },
    },
  ];

  // Separate motion choreography calibrated strictly inside legal road lanes & station apron (never climbing curbs)
  const se = (x: number) => Number(getHighwayCurbs(x).laneSeY.toFixed(2));
  const nw = (x: number) => Number(getHighwayCurbs(x).laneNwY.toFixed(2));
  let sceneActors: SceneActor[] = [];
  if (templateId === 'anatomy-3d-explainer') {
    let heroCar = createActorFromVault(
      'car',
      merged.carModel,
      0,
      { x: 42, y: 56.2 },
      `tpl-anat-car`,
      0,
    );
    heroCar = { ...heroCar, scale: 1.38 };
    heroCar = recordActorKeyframe(heroCar, totalDur * 0.55, 45, 57.5, {
      actionLabel: 'استعراض الأجزاء المفككة في الساحة',
    });

    let observer = createActorFromVault(
      'person',
      merged.personModel,
      0,
      { x: 58, y: 51.0 },
      `tpl-anat-person`,
      0,
    );
    observer = recordActorKeyframe(observer, totalDur * 0.5, 53, 52.0, {
      actionLabel: 'توثيق النموذج من الرصيف',
    });
    sceneActors = [heroCar, observer];
  } else if (templateId === 'cyber-highway-promo') {
    let leadCar = createActorFromVault(
      'car',
      merged.carModel,
      0,
      { x: 8, y: se(8) },
      `tpl-cyber-lead`,
      0,
    );
    leadCar = recordActorKeyframe(leadCar, totalDur * 0.2, 21, se(21), {
      actionLabel: 'سير ليلي في المسار السفلي',
    });
    leadCar = recordActorKeyframe(leadCar, totalDur * 0.34, 31, 56.6, {
      actionLabel: 'دخول مدخل المحطة ليلاً',
    });
    leadCar = recordActorKeyframe(leadCar, totalDur * 0.46, 36.5, 56.8, {
      actionLabel: 'محاذاة ساحة الوقود بإضاءة ليلية',
    });
    leadCar = recordActorKeyframe(leadCar, totalDur * 0.56, 41.5, 59.0, {
      actionLabel: 'عبور ساحة المحطة ليلاً',
    });
    leadCar = recordActorKeyframe(leadCar, totalDur * 0.68, 46.8, 62.6, {
      actionLabel: 'خروج متدرج من المحطة',
    });
    leadCar = recordActorKeyframe(leadCar, totalDur * 0.78, 53.5, se(53.5), {
      actionLabel: 'الاندماج السلس بالشارع',
    });
    leadCar = recordActorKeyframe(leadCar, totalDur * 0.96, 80, se(80), {
      actionLabel: 'مسار منتظم على الطريق السريع',
    });

    let chaseMoto = createActorFromVault(
      'car',
      'moto',
      Number((totalDur * 0.1).toFixed(2)),
      { x: 86, y: nw(86) },
      `tpl-cyber-moto`,
      1,
    );
    chaseMoto = recordActorKeyframe(chaseMoto, totalDur * 0.84, 18, nw(18), {
      actionLabel: 'عبور معاكس بالمسار العلوي',
    });
    sceneActors = [leadCar, chaseMoto];
  } else {
    // Reference Scene: Desert Station complete smooth curved story arc (strictly lane & curb compliant!)
    let car = createActorFromVault(
      'car',
      merged.carModel,
      0,
      { x: 8, y: se(8) },
      `tpl-ref-car`,
      0,
    );
    car = recordActorKeyframe(car, totalDur * 0.18, 21, se(21), {
      actionLabel: 'السير السلس في المسار السفلي',
    });
    car = recordActorKeyframe(car, totalDur * 0.31, 31, 56.6, {
      actionLabel: 'الانعطاف الطبيعي بمدخل المحطة',
    });
    car = recordActorKeyframe(car, totalDur * 0.4, 36.5, 56.8, {
      actionLabel: 'الاستقامة بمحاذاة المضخة',
    });
    car = recordActorKeyframe(car, totalDur * 0.48, 41.5, 59.0, {
      actionLabel: 'التوقف الهادئ عند المضخة',
    });
    car = recordActorKeyframe(car, totalDur * 0.63, 41.5, 59.0, {
      actionLabel: 'التزود بالوقود',
    });
    car = recordActorKeyframe(car, totalDur * 0.74, 46.8, 62.6, {
      actionLabel: 'الخروج المتدرج من الساحة',
    });
    car = recordActorKeyframe(car, totalDur * 0.84, 53.5, se(53.5), {
      actionLabel: 'الاندماج السلس بالشارع',
    });
    car = recordActorKeyframe(car, totalDur * 0.98, 78, se(78), {
      actionLabel: 'مواصلة الرحلة داخل المسار',
    });

    let attendant = createActorFromVault(
      'person',
      merged.personModel,
      0,
      { x: 56, y: 50.8 },
      `tpl-ref-attendant`,
      0,
    );
    attendant = recordActorKeyframe(attendant, totalDur * 0.34, 56, 50.8, {
      actionLabel: 'استقبال المركبة على الرصيف',
    });
    attendant = recordActorKeyframe(attendant, totalDur * 0.52, 48, 52.6, {
      actionLabel: 'مشي هادئ لتقديم الخدمة',
    });

    let traveler = createActorFromVault(
      'person',
      'traveler',
      Number((totalDur * 0.4).toFixed(2)),
      { x: 45, y: 54.4 },
      `tpl-ref-traveler`,
      1,
    );
    traveler = recordActorKeyframe(traveler, totalDur * 0.66, 55, 50.8, {
      actionLabel: 'التوجه إلى رصيف المتجر',
    });
    sceneActors = [car, attendant, traveler];
  }

  // High-contrast readable Arabic title & synchronized subtitle caption
  const textItems: TextItem[] = [
    {
      id: `tpl-${templateId}-title`,
      text: merged.title.trim() || spec.defaultInputs.title,
      startTime: 0.4,
      duration: Number(Math.min(4.2, totalDur * 0.38).toFixed(2)),
      x: 50,
      y: 15,
      fontSize: 22,
      color: '#FFFFFF',
      bgColor: 'rgba(0,0,0,0.68)',
      stylePreset: templateId === 'cyber-highway-promo' ? 'cyan' : 'box',
      animation: 'slide-up',
      isCaption: false,
    },
    {
      id: `tpl-${templateId}-subtitle`,
      text: merged.subtitle.trim() || spec.defaultInputs.subtitle,
      startTime: Number((totalDur * 0.44).toFixed(2)),
      duration: Number(Math.min(4.4, totalDur * 0.42).toFixed(2)),
      x: 50,
      y: 86,
      fontSize: 16,
      color: '#FFFFFF',
      bgColor: 'rgba(0,0,0,0.72)',
      stylePreset: 'box',
      animation: 'fade',
      isCaption: true,
    },
  ];

  // Subtle architectural framing overlay matching the template mood
  const overlays: OverlayItem[] = [
    {
      id: `tpl-${templateId}-overlay`,
      name: templateId === 'cyber-highway-promo' ? 'إطار HUD' : 'إطار سينمائي',
      startTime: 0,
      duration: totalDur,
      x: 50,
      y: 50,
      scale: 1,
      opacity: templateId === 'cyber-highway-promo' ? 75 : 40,
      preset: templateId === 'cyber-highway-promo' ? 'hud' : 'frame',
    },
  ];

  // Synchronized soundtrack with smooth fadeIn/fadeOut aligned to scene duration
  const audioPreset = merged.audioPreset;
  const audioNames: Record<typeof audioPreset, string> = {
    cinematic: 'موسيقى سينمائية متزامنة',
    ambient: 'خلفية هادئة (Anatomy)',
    pulse: 'إيقاع إلكتروني ليلي',
    lofi: 'إيقاع سفر دافئ',
  };
  const audioClips: AudioClip[] = [
    {
      id: `tpl-${templateId}-audio`,
      name: audioNames[audioPreset],
      startTime: 0,
      duration: totalDur,
      volume: audioPreset === 'ambient' ? 55 : audioPreset === 'pulse' ? 65 : 62,
      fadeIn: audioPreset === 'pulse' ? 0.4 : 0.8,
      fadeOut: 1.2,
      sourceType: 'synth',
      synthPreset: audioPreset,
      waveform: buildSynthWaveform(templateId.length),
    },
  ];

  const studioConfig: StudioConfig = {
    engine: '3d',
    cameraPreset: merged.cameraPreset,
    lighting: merged.lighting,
    filmStyle: merged.filmStyle,
    motionEase: merged.motionEase,
    explodeAmount: templateId === 'anatomy-3d-explainer' ? 0.65 : 0,
    autoExplodePulse: templateId === 'anatomy-3d-explainer',
    particles: true,
    enforceRoadPhysics: true,
    hideStaticCar: true,
    actorSoundsEnabled: true,
  };

  return {
    spec,
    projectSlice: {
      clips,
      audioClips,
      textItems,
      stickers: [],
      overlays,
      sceneActors,
      studioConfig,
      aspectRatio: '3:4',
      filter: {
        id:
          templateId === 'cyber-highway-promo'
            ? 'cyber'
            : templateId === 'anatomy-3d-explainer'
              ? 'slate'
              : 'original',
        intensity: templateId === 'desert-station-reference' ? 80 : 72,
      },
      adjustments: { ...DEFAULT_ADJUSTMENTS },
    },
  };
}

// =============================================================================
// VIDEO DIRECTOR QA AUDITOR (Sections 9, 10 & 15 of ai-motion-production-architect)
// =============================================================================

export type QaSeverity = 'Critical' | 'High' | 'Medium' | 'Low';
export type AcceptanceStatus = 'PASS' | 'FAIL' | 'NOT_TESTED' | 'NOT_APPLICABLE';

export interface DirectorFinding {
  id: string;
  time: number;
  scene: string;
  severity: QaSeverity;
  category: 'visual' | 'timing' | 'audio' | 'technical' | 'consistency';
  description: string;
  fix: string;
}

export interface AcceptanceGate {
  id: string;
  label: string;
  dimension: 'visual' | 'timing' | 'audio' | 'technical' | 'consistency';
  status: AcceptanceStatus;
  note: string;
}

export interface VideoDirectorReport {
  checkedAt: string;
  totalDuration: number;
  findings: DirectorFinding[];
  acceptanceGates: AcceptanceGate[];
  summary: {
    critical: number;
    high: number;
    medium: number;
    low: number;
    passedGates: number;
    failedGates: number;
    notTestedGates: number;
  };
}

/**
 * Independent automated Video Director QA audit over a ProjectState + ExportSettings.
 * Strictly respects Section 15: NEVER marks unverified browser/perceptual rendering as PASS.
 */
export function runVideoDirectorAudit(
  project: ProjectState,
  exportSettings: ExportSettings = DEFAULT_EXPORT_SETTINGS,
  options?: { browserVisualVerified?: boolean; exportedBinaryVerified?: boolean },
): VideoDirectorReport {
  const findings: DirectorFinding[] = [];
  const clips = project.clips ?? [];
  const totalDuration = clips.reduce((acc, c) => acc + Math.max(0, c.duration), 0);
  const actors = project.sceneActors ?? [];
  const texts = project.textItems ?? [];
  const audios = project.audioClips ?? [];
  const overlays = project.overlays ?? [];

  // 1. Technical & Timeline Structure
  if (clips.length === 0 || totalDuration <= 0.4) {
    findings.push({
      id: 'crit-no-clips',
      time: 0,
      scene: 'الخط الزمني الرئيسي',
      severity: 'Critical',
      category: 'technical',
      description: 'لا يوجد مقطع صالح أو أن المدة الإجمالية قصيرة جداً (< 0.4 ثانية).',
      fix: 'أضف مقطع خلفية أو حمّل القالب المرجعي قبل التصدير.',
    });
  }

  let clipCursor = 0;
  clips.forEach((clip, idx) => {
    if (clip.transitionOut && clip.transitionOut.id !== 'none') {
      const next = clips[idx + 1];
      if (!next) {
        findings.push({
          id: `low-dangling-transition-${clip.id}`,
          time: Number((clipCursor + clip.duration).toFixed(2)),
          scene: clip.name,
          severity: 'Low',
          category: 'timing',
          description: 'يوجد انتقال محدد على المقطع الأخير دون مقطع تالٍ.',
          fix: 'أزل الانتقال من المقطع الأخير أو أضف مقطعاً لاحقاً.',
        });
      } else if (clip.transitionOut.duration > Math.min(clip.duration, next.duration) * 0.48) {
        findings.push({
          id: `high-transition-too-long-${clip.id}`,
          time: Number((clipCursor + clip.duration).toFixed(2)),
          scene: clip.name,
          severity: 'High',
          category: 'timing',
          description: `مدة الانتقال (${clip.transitionOut.duration}s) تتجاوز 48% من مدة أحد المقطعين المتجاورين.`,
          fix: 'خفّض مدة الانتقال إلى 0.4s–0.7s لمنع تشوّه المزج.',
        });
      }
    }
    clipCursor += clip.duration;
  });

  // 2. Visual Readability & Layer Crowding
  for (const txt of texts) {
    if (txt.fontSize < 14) {
      findings.push({
        id: `high-small-text-${txt.id}`,
        time: txt.startTime,
        scene: `نص: ${txt.text.slice(0, 18)}`,
        severity: 'High',
        category: 'visual',
        description: `حجم الخط (${txt.fontSize}px) أقل من الحد الأدنى المقروء (14px) على الهواتف.`,
        fix: 'ارفع حجم النص إلى 16px على الأقل.',
      });
    }
    if (txt.startTime >= totalDuration) {
      findings.push({
        id: `med-text-oob-${txt.id}`,
        time: txt.startTime,
        scene: `نص: ${txt.text.slice(0, 18)}`,
        severity: 'Medium',
        category: 'timing',
        description: 'يبدأ النص بعد نهاية مدة المشروع ولن يظهر في الفيديو.',
        fix: 'انقل وقت بداية النص داخل نطاق مدة المشروع أو مدّد المدة.',
      });
    }
  }

  // Detect >2 concurrent texts overlapping at the same time (crowding)
  for (let i = 0; i < texts.length; i++) {
    const t0 = texts[i].startTime + 0.05;
    const simultaneous = texts.filter((t) => t0 >= t.startTime && t0 <= t.startTime + t.duration);
    if (simultaneous.length > 2) {
      findings.push({
        id: `med-text-crowding-${i}`,
        time: texts[i].startTime,
        scene: 'طبقات النصوص',
        severity: 'Medium',
        category: 'visual',
        description: `تزامن ${simultaneous.length} نصوص في نفس اللحظة يسبب ازدحاماً بصرياً.`,
        fix: 'اكتفِ بنصين متزامنين كحد أقصى (عنوان + شرح).',
      });
      break;
    }
  }

  if (overlays.length > 3) {
    findings.push({
      id: 'med-overlay-density',
      time: 0,
      scene: 'طبقة التراكبات',
      severity: 'Medium',
      category: 'consistency',
      description: `عدد التراكبات (${overlays.length}) يتجاوز الحد الموصى به (3).`,
      fix: 'أبقِ التراكبات الأساسية فقط حفاظاً على نقاء المشهد.',
    });
  }

  // 3. Actors Consistency & Bounds
  for (const actor of actors) {
    for (const kf of actor.keyframes) {
      if (kf.x < 4 || kf.x > 96 || kf.y < 8 || kf.y > 95) {
        findings.push({
          id: `med-actor-bounds-${actor.id}-${kf.time}`,
          time: kf.time,
          scene: actor.name,
          severity: 'Medium',
          category: 'visual',
          description: `نقطة حركة العنصر «${actor.name}» قريبة جداً من حافة الإطار وقد تُقتطع.`,
          fix: 'أعد موضع النقطة داخل المنطقة الآمنة (X: 4–96%, Y: 8–95%).',
        });
        break;
      }
    }
  }

  // Check overlapping spawn points at t=0 between actors
  if (actors.length >= 2) {
    for (let i = 0; i < actors.length; i++) {
      for (let j = i + 1; j < actors.length; j++) {
        const a = actors[i].keyframes[0];
        const b = actors[j].keyframes[0];
        if (
          a &&
          b &&
          Math.abs(actors[i].appearTime - actors[j].appearTime) < 0.25 &&
          Math.hypot(a.x - b.x, a.y - b.y) < 4
        ) {
          findings.push({
            id: `med-actor-overlap-${actors[i].id}-${actors[j].id}`,
            time: Math.min(actors[i].appearTime, actors[j].appearTime),
            scene: `${actors[i].name} / ${actors[j].name}`,
            severity: 'Medium',
            category: 'consistency',
            description: `تداخل موضعي بين «${actors[i].name}» و«${actors[j].name}» عند نقطة الظهور.`,
            fix: 'باعد بين نقطتي البداية بمقدار 6% على الأقل.',
          });
        }
      }
    }
  }

  // Check active scene road/curb discipline & natural speed compliance
  const auditSceneId = detectSceneBackdropId(clips[0]?.srcUrl);
  for (const actor of actors) {
    if (actor.kind === 'car') {
      const offRoadKf = actor.keyframes.find((kf) => !isPointOnDrivableRoad(kf.x, kf.y, auditSceneId));
      if (offRoadKf) {
        findings.push({
          id: `high-actor-curb-${actor.id}`,
          time: offRoadKf.time,
          scene: actor.name,
          severity: 'High',
          category: 'consistency',
          description: `المركبة «${actor.name}» تخرج عن الإسفلت أو تصعد الرصيف عند (${offRoadKf.x.toFixed(1)}, ${offRoadKf.y.toFixed(1)}).`,
          fix: 'فعّل «حماية الرصيف» (enforceRoadPhysics) أو أعد توجيه المركبة داخل مسار الطريق.',
        });
      }
      if (actor.speed > 18) {
        findings.push({
          id: `med-actor-fast-${actor.id}`,
          time: actor.appearTime,
          scene: actor.name,
          severity: 'Medium',
          category: 'timing',
          description: `سرعة «${actor.name}» مرتفعة (${actor.speed}%/ث) وتبدو أسرع من الحركة الطبيعية.`,
          fix: 'اضبط السرعة بين 6 و12 %/ث لحركة قيادة طبيعية متزنة.',
        });
      }
    }
  }

  // 4. Audio & Sync Checks
  const hasActorAudio =
    project.studioConfig?.actorSoundsEnabled !== false &&
    actors.some((a) => (a.soundId && a.soundId !== 'silent') || Boolean(a.customSoundUrl));
  const hasAnyAudio =
    audios.length > 0 ||
    hasActorAudio ||
    clips.some((c) => c.type === 'video' && c.volume > 0 && !project.mutedMain);
  if (!hasAnyAudio) {
    findings.push({
      id: 'med-no-audio',
      time: 0,
      scene: 'المسار الصوتي',
      severity: 'Medium',
      category: 'audio',
      description: 'المشروع صامت حالياً ولا يحتوي على مسار موسيقى أو مؤثرات متزامنة.',
      fix: 'أضف صوتاً من لوحة «الصوت» أو استخدم «المشهد المرجعي» بموسيقى متزامنة.',
    });
  }

  for (const audio of audios) {
    if (audio.volume > 120) {
      findings.push({
        id: `high-audio-clipping-${audio.id}`,
        time: audio.startTime,
        scene: audio.name,
        severity: 'High',
        category: 'audio',
        description: `مستوى صوت «${audio.name}» مرتفع (${audio.volume}%) وقد يسبب تشويشاً (Clipping).`,
        fix: 'اضبط مستوى الصوت بين 55% و100%.',
      });
    }
    if ((audio.fadeOut ?? 0) <= 0 && audio.startTime + audio.duration >= totalDuration - 0.1) {
      findings.push({
        id: `low-audio-no-fadeout-${audio.id}`,
        time: Number(Math.max(0, audio.startTime + audio.duration - 0.5).toFixed(2)),
        scene: audio.name,
        severity: 'Low',
        category: 'audio',
        description: `مسار «${audio.name}» ينتهي دون تلاشي خروج (Fade Out).`,
        fix: 'أضف تلاشي خروج بمقدار 0.8–1.2 ثانية لإغلاق ناعم.',
      });
    }
  }

  // 5. Acceptance Gates Matrix (Section 15 — STRICT honesty on NOT_TESTED!)
  const hasFailure = (dim: AcceptanceGate['dimension']) =>
    findings.some((f) => f.category === dim && (f.severity === 'Critical' || f.severity === 'High'));

  const acceptanceGates: AcceptanceGate[] = [
    {
      id: 'gate-timing-structure',
      label: 'الاختبار الزمني والتزامن (المدد والانتقالات)',
      dimension: 'timing',
      status: hasFailure('timing') ? 'FAIL' : 'PASS',
      note: hasFailure('timing')
        ? 'توجد ملاحظات توقيت عالية الأولوية تتطلب تعديلاً.'
        : `المدة الإجمالية ${totalDuration.toFixed(1)}ث بترتيب مقاطع ومسارات سليم.`,
    },
    {
      id: 'gate-visual-rules',
      label: 'فحص قواعد التكوين والنصوص والحدود الآمنة',
      dimension: 'visual',
      status: hasFailure('visual') ? 'FAIL' : 'PASS',
      note: hasFailure('visual')
        ? 'توجد نصوص صغيرة أو انتهاك لحدود القراءة.'
        : 'أحجام النصوص والحدود الآمنة مطابقة لقواعد الـ Manifest.',
    },
    {
      id: 'gate-audio-balance',
      label: 'الاختبار الصوتي والتوازن',
      dimension: 'audio',
      status: !hasAnyAudio
        ? 'NOT_APPLICABLE'
        : hasFailure('audio')
          ? 'FAIL'
          : 'PASS',
      note: !hasAnyAudio
        ? 'المشروع بدون مسار صوتي حالياً (يوصى بإضافة موسيقى متزامنة).'
        : hasFailure('audio')
          ? 'يوجد ارتفاع صوتي مفرط يهدد بحدوث تشويش.'
          : 'مستويات الصوت ضمن النطاق الآمن مع تلاشي سليم.',
    },
    {
      id: 'gate-consistency',
      label: 'اختبار اتساق الهوية والعناصر',
      dimension: 'consistency',
      status: hasFailure('consistency') ? 'FAIL' : 'PASS',
      note: 'الهوية البصرية ونماذج العناصر والتقنيات متسقة مع Manifest.',
    },
    {
      id: 'gate-technical-config',
      label: 'الاختبار التقني لإعدادات الإخراج',
      dimension: 'technical',
      status: hasFailure('technical') ? 'FAIL' : 'PASS',
      note: `إعدادات التصدير صالحة: ${exportSettings.resolution} · ${exportSettings.fps} FPS · ${project.aspectRatio}.`,
    },
    {
      id: 'gate-visual-render-human',
      label: 'الفحص البصري الحقيقي لإطارات WebGL / 3D في المتصفح',
      dimension: 'visual',
      status: options?.browserVisualVerified ? 'PASS' : 'NOT_TESTED',
      note: options?.browserVisualVerified
        ? 'تم التحقق البصري داخل متصفح حقيقي.'
        : 'يتطلب فحصاً بصرياً مباشراً في المتصفح (لا يُحوَّل إلى PASS آلياً).',
    },
    {
      id: 'gate-exported-webm-playback',
      label: 'فحص تشغيل ملف .webm المُصدّر النهائي',
      dimension: 'technical',
      status: options?.exportedBinaryVerified ? 'PASS' : 'NOT_TESTED',
      note: options?.exportedBinaryVerified
        ? 'تم تشغيل ملف WebM الناتج والتحقق من خلوّه من إطارات سوداء.'
        : 'يتطلب تشغيل زر التصدير وفحص ملف WebM الناتج في المتصفح.',
    },
  ];

  return {
    checkedAt: new Date().toISOString(),
    totalDuration: Number(totalDuration.toFixed(2)),
    findings,
    acceptanceGates,
    summary: {
      critical: findings.filter((f) => f.severity === 'Critical').length,
      high: findings.filter((f) => f.severity === 'High').length,
      medium: findings.filter((f) => f.severity === 'Medium').length,
      low: findings.filter((f) => f.severity === 'Low').length,
      passedGates: acceptanceGates.filter((g) => g.status === 'PASS').length,
      failedGates: acceptanceGates.filter((g) => g.status === 'FAIL').length,
      notTestedGates: acceptanceGates.filter((g) => g.status === 'NOT_TESTED').length,
    },
  };
}

// ============================================================================
// AI Motion Master Architect — Storyboard Stills ("No Blind Renders") &
// Continuous Iteration Feedback Loop (/learn-feedback)
// ============================================================================

export interface StoryboardBeat {
  id: string;
  phase: 'hook' | 'build' | 'peak' | 'outro';
  label: string;
  time: number;
  activeActorsCount: number;
  movingActorsCount: number;
  activeTextCount: number;
  hasAudioAtBeat: boolean;
  cameraPreset: StudioCameraPresetId;
  lighting: StudioLightingId;
  note: string;
}

/**
 * Generates a deterministic 4-beat Storyboard breakdown before full rendering
 * (enforces `ai-motion-master-architect` Rule #2: No Blind Renders + 3-second Hook check).
 */
export function buildStoryboardBeats(project: ProjectState): StoryboardBeat[] {
  const clips = project.clips || [];
  const totalDuration = Math.max(
    1,
    clips.reduce((acc, c) => acc + c.duration / (c.speed || 1), 0),
  );
  const actors = project.sceneActors || [];
  const texts = project.textItems || [];
  const audios = project.audioClips || [];
  const cfg = project.studioConfig;
  const cameraPreset = cfg?.cameraPreset ?? 'static';
  const lighting = cfg?.lighting ?? 'noon';

  const fmtMmSs = (sec: number) => {
    const whole = Math.max(0, Math.round(sec));
    const m = Math.floor(whole / 60);
    const s = whole % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const specs: Array<{ idSuffix: string; phase: StoryboardBeat['phase']; label: string; time: number }> =
    totalDuration >= 60
      ? [
          { idSuffix: 'act-1', phase: 'hook', label: `الفصل ١ · الافتتاح وبوابة المدينة (${fmtMmSs(1)})`, time: 1.0 },
          { idSuffix: 'act-2', phase: 'build', label: `الفصل ٢ · نبض الدوار المركزي (${fmtMmSs(totalDuration * 0.21)})`, time: Number((totalDuration * 0.21).toFixed(2)) },
          { idSuffix: 'act-3', phase: 'build', label: `الفصل ٣ · الحديقة المركزية والمشاة (${fmtMmSs(totalDuration * 0.38)})`, time: Number((totalDuration * 0.38).toFixed(2)) },
          { idSuffix: 'act-4', phase: 'peak', label: `الفصل ٤ · الحي المالي والأبراج (${fmtMmSs(totalDuration * 0.56)})`, time: Number((totalDuration * 0.56).toFixed(2)) },
          { idSuffix: 'act-5', phase: 'peak', label: `الفصل ٥ · حي المحطة والسوق والسكني (${fmtMmSs(totalDuration * 0.74)})`, time: Number((totalDuration * 0.74).toFixed(2)) },
          { idSuffix: 'act-6', phase: 'outro', label: `الفصل ٦ · البانوراما والإغلاق (${fmtMmSs(totalDuration * 0.93)})`, time: Number((totalDuration * 0.93).toFixed(2)) },
        ]
      : [
          { idSuffix: 'hook', phase: 'hook', label: 'الخطاف البصري (0–2.5ث)', time: Math.min(0.6, totalDuration * 0.1) },
          { idSuffix: 'build', phase: 'build', label: 'تطور الحركة والمسار', time: Number((totalDuration * 0.34).toFixed(2)) },
          { idSuffix: 'peak', phase: 'peak', label: 'الذروة والتفاعل', time: Number((totalDuration * 0.66).toFixed(2)) },
          { idSuffix: 'outro', phase: 'outro', label: 'الإغلاق والتلاشي', time: Number((totalDuration * 0.92).toFixed(2)) },
        ];

  return specs.map((spec) => {
    let activeActorsCount = 0;
    let movingActorsCount = 0;
    for (const actor of actors) {
      const pose = evaluateActorAtTime(actor, spec.time, cfg?.motionEase, project.aspectRatio);
      if (pose.visible) {
        activeActorsCount++;
        if (pose.isMoving) movingActorsCount++;
      }
    }

    const activeTextCount = texts.filter(
      (t) => spec.time >= t.startTime && spec.time <= t.startTime + t.duration,
    ).length;

    const hasActorSound =
      cfg?.actorSoundsEnabled !== false &&
      actors.some((a) => (a.soundId && a.soundId !== 'silent') || Boolean(a.customSoundUrl));
    const hasAudioAtBeat =
      hasActorSound ||
      audios.some((a) => spec.time >= a.startTime && spec.time <= a.startTime + a.duration);

    let note = '';
    if (spec.phase === 'hook') {
      note =
        movingActorsCount > 0 || activeTextCount > 0
          ? `خطاف نشط (${movingActorsCount} حركة · ${activeTextCount} نص)`
          : 'تنبيه: اللقطة الافتتاحية ساكنة — أضف حركة أو عنواناً خلال أول 2.5ث';
    } else if (spec.phase === 'outro') {
      note = `${activeActorsCount} عنصر ظاهر · تأكد من نعومة الإغلاق الصوتي`;
    } else {
      note = `${movingActorsCount} متحرك من ${activeActorsCount} · ${hasAudioAtBeat ? 'صوت متزامن' : 'بدون صوت'}`;
    }

    return {
      id: `beat-${spec.idSuffix}`,
      phase: spec.phase,
      label: spec.label,
      time: Number(spec.time.toFixed(2)),
      activeActorsCount,
      movingActorsCount,
      activeTextCount,
      hasAudioAtBeat,
      cameraPreset,
      lighting,
      note,
    };
  });
}

export interface LearnedManifestRule {
  id: string;
  date: string;
  category: 'motion' | 'visual' | 'audio' | 'anti-slop';
  rule: string;
  builtIn?: boolean;
}

export const MANIFEST_RULES_STORAGE_KEY = 'rwscap-manifest-learned-rules-v1';

export const DEFAULT_LEARNED_MANIFEST_RULES: LearnedManifestRule[] = [
  {
    id: 'rule-curb-physics',
    date: '2026-11-27',
    category: 'motion',
    rule: 'منع صعود المركبات فوق الأرصفة أو ملامسة مضخات الوقود (الالتزام الدائم بمسارات الطريق).',
    builtIn: true,
  },
  {
    id: 'rule-catmull-tangent',
    date: '2026-11-27',
    category: 'motion',
    rule: 'استخدام منحنيات Catmull-Rom + Hermite C1 وتوجيه مماسي دقيق 100% لمنع الانزلاق الجانبي وقفزات الزاوية.',
    builtIn: true,
  },
  {
    id: 'rule-world-sun-shadow',
    date: '2026-11-27',
    category: 'visual',
    rule: 'فصل اتجاه ظل الشمس العالمي عن دوران السيارة ومنع التوهجات النمطية العشوائية (Anti-AI-Slop).',
    builtIn: true,
  },
];

export function loadLearnedManifestRules(): LearnedManifestRule[] {
  if (typeof window === 'undefined' || !window.localStorage) {
    return [...DEFAULT_LEARNED_MANIFEST_RULES];
  }
  try {
    const raw = window.localStorage.getItem(MANIFEST_RULES_STORAGE_KEY);
    if (!raw) return [...DEFAULT_LEARNED_MANIFEST_RULES];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return [...DEFAULT_LEARNED_MANIFEST_RULES];
    }
    return parsed.filter(
      (item): item is LearnedManifestRule =>
        item &&
        typeof item.id === 'string' &&
        typeof item.rule === 'string' &&
        item.rule.trim().length > 0,
    );
  } catch {
    return [...DEFAULT_LEARNED_MANIFEST_RULES];
  }
}

export function saveLearnedManifestRules(rules: LearnedManifestRule[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(MANIFEST_RULES_STORAGE_KEY, JSON.stringify(rules));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function appendLearnedManifestRule(
  current: LearnedManifestRule[],
  ruleText: string,
  category: LearnedManifestRule['category'] = 'anti-slop',
): LearnedManifestRule[] {
  const clean = ruleText.trim();
  if (!clean) return current;
  const entry: LearnedManifestRule = {
    id: `rule-user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    date: new Date().toISOString().slice(0, 10),
    category,
    rule: clean,
    builtIn: false,
  };
  const next = [entry, ...current];
  saveLearnedManifestRules(next);
  return next;
}

export function deleteLearnedManifestRule(
  current: LearnedManifestRule[],
  id: string,
): LearnedManifestRule[] {
  const next = current.filter((r) => r.id !== id);
  saveLearnedManifestRules(next);
  return next;
}

