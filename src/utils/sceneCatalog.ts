import {
  AspectRatioId,
  SceneBackdropId,
  StudioFilmStyleId,
  StudioLightingId,
} from '../types/editor';

export interface SceneBackdropPreset {
  id: SceneBackdropId;
  name: string;
  subtitle: string;
  imageUrl: string;
  /** Optional clean-road version without baked-in static car */
  cleanImageUrl?: string;
  aspectRatio: AspectRatioId;
  recommendedLighting: StudioLightingId;
  recommendedFilmStyle: StudioFilmStyleId;
  /** Recommended scale multiplier for vehicles so they match the scene's camera altitude */
  recommendedVehicleScale: number;
  /** Recommended scale multiplier for people on this scene */
  recommendedPersonScale: number;
  /** Human-readable road discipline note */
  roadSummary: string;
}

export const SCENE_CATALOG: SceneBackdropPreset[] = [
  {
    id: 'desert-station',
    name: 'محطة وقود الصحراء',
    subtitle: 'طريق سريع مزدوج وساحة مضخات (3:4)',
    imageUrl: '/scenes/desert-station.jpg',
    cleanImageUrl: '/scenes/desert-station-clean.jpg',
    aspectRatio: '3:4',
    recommendedLighting: 'noon',
    recommendedFilmStyle: 'isometric-3d',
    recommendedVehicleScale: 1.0,
    recommendedPersonScale: 1.0,
    roadSummary: 'مسار ذهاب وإياب بزاوية 32.7° + ساحة مضخات محمية من الرصيف',
  },
  {
    id: 'night-farm',
    name: 'مزرعة الليل الإيزومترية',
    subtitle: 'طريق ريفي ليلي ومزرعة بمصابيح (3:4)',
    imageUrl: '/scenes/night-farm.jpg',
    aspectRatio: '3:4',
    recommendedLighting: 'night',
    recommendedFilmStyle: 'isometric-3d',
    recommendedVehicleScale: 0.64,
    recommendedPersonScale: 0.68,
    roadSummary: 'طريق ريفي مائل بزاوية 32° + ممر المزرعة مع مصابيح ليلية',
  },
  {
    id: 'country-chapel',
    name: 'تقاطع الكنيسة والسهول',
    subtitle: 'تقاطع طرق 4 اتجاهات وساحة وقوف (3:4)',
    imageUrl: '/scenes/country-chapel.jpg',
    aspectRatio: '3:4',
    recommendedLighting: 'noon',
    recommendedFilmStyle: 'isometric-3d',
    recommendedVehicleScale: 0.64,
    recommendedPersonScale: 0.68,
    roadSummary: 'تقاطع طريقين متعامدين + ساحة وقوف جانبية بدون دخول الحقول',
  },
  {
    id: 'smart-campus-3d',
    name: 'المجمّع الذكي 3D HUD',
    subtitle: 'توأم رقمي ثلاثي الأبعاد بإضاءة تقنية (4:3)',
    imageUrl: '/scenes/smart-campus-3d.jpg',
    aspectRatio: '4:3',
    recommendedLighting: 'night',
    recommendedFilmStyle: 'cyber-hud',
    recommendedVehicleScale: 0.72,
    recommendedPersonScale: 0.74,
    roadSummary: 'جادة المجمّع الأمامية والطريق المحيطي بأسلوب HUD ثلاثي الأبعاد',
  },
  {
    id: 'highway-convoy',
    name: 'موكب الطريق السريع التكتيكي',
    subtitle: 'مسارات سريعة إيزومترية متعددة (4:3)',
    imageUrl: '/scenes/highway-convoy.jpg',
    aspectRatio: '4:3',
    recommendedLighting: 'noon',
    recommendedFilmStyle: 'clean',
    recommendedVehicleScale: 1.05,
    recommendedPersonScale: 0.92,
    roadSummary: 'مسارات طريق سريع متوازية مائلة لنمط الموكب التكتيكي',
  },
  {
    id: 'expanded-city',
    name: 'المدينة الواسعة المنظّمة (01:00)',
    subtitle: '6 جادات + دوار مركزي + 18 حيّاً بحركة متواصلة دقيقة كاملة بلا توقف (4:3)',
    imageUrl: '/scenes/expanded-city.jpg',
    aspectRatio: '4:3',
    recommendedLighting: 'noon',
    recommendedFilmStyle: 'isometric-3d',
    recommendedVehicleScale: 0.56,
    recommendedPersonScale: 0.68,
    roadSummary: 'شبكة 3×3 إيزومترية بـ 6 جادات رئيسية + دوار مركزي + أرصفة وحديقة مشاة لسير متواصل بلا توقف لمدة دقيقة',
  },
];

export function getScenePreset(id: SceneBackdropId): SceneBackdropPreset {
  return SCENE_CATALOG.find((s) => s.id === id) ?? SCENE_CATALOG[0];
}

export function detectSceneBackdropId(srcUrl?: string): SceneBackdropId {
  if (!srcUrl) return 'desert-station';
  if (srcUrl.includes('expanded-city')) return 'expanded-city';
  if (srcUrl.includes('night-farm')) return 'night-farm';
  if (srcUrl.includes('country-chapel')) return 'country-chapel';
  if (srcUrl.includes('smart-campus-3d')) return 'smart-campus-3d';
  if (srcUrl.includes('highway-convoy')) return 'highway-convoy';
  return 'desert-station';
}
