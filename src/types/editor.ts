export type ResolutionId = '480P' | '540P' | '720P' | '1080P' | '2K/4K';

export type AspectRatioId = 'fit' | '16:9' | '9:16' | '1:1' | '4:3' | '3:4' | '2.35:1';

export type FilterId =
  | 'original'
  | 'cinematic'
  | 'noir'
  | 'slate'
  | 'warm'
  | 'retro'
  | 'vivid'
  | 'bw'
  | 'cyber';

export type TransitionId =
  | 'none'
  | 'fade'
  | 'dissolve'
  | 'slide-left'
  | 'slide-up'
  | 'zoom-in'
  | 'wipe';

export type ClipAnimationId =
  | 'none'
  | 'fade-in'
  | 'zoom-in'
  | 'slide-up'
  | 'ken-burns';

export type LayerAnimationId = 'none' | 'fade' | 'pop' | 'slide-up' | 'typewriter';

export type ActiveTool =
  | null
  | 'studio'
  | 'background'
  | 'aspect'
  | 'stickers'
  | 'adjust'
  | 'filters'
  | 'captions'
  | 'overlay'
  | 'text'
  | 'audio'
  | 'edit'
  | 'speed'
  | 'volume'
  | 'transform'
  | 'animation'
  | 'transition';

export type SceneBackdropId =
  | 'desert-station'
  | 'night-farm'
  | 'country-chapel'
  | 'smart-campus-3d'
  | 'highway-convoy'
  | 'expanded-city';

export type ActorKind = 'car' | 'person' | 'prop';

export type CarModelId =
  | 'sedan'
  | 'sport'
  | 'pickup'
  | 'suv'
  | 'truck'
  | 'van'
  | 'police'
  | 'moto';

export type PersonModelId =
  | 'traveler'
  | 'attendant'
  | 'driver'
  | 'explorer'
  | 'photographer'
  | 'biker';

export type PropModelId =
  | 'house_dark'
  | 'townhouse_dark'
  | 'villa_dark'
  | 'street_lamp'
  | 'iso_tree'
  | 'park_bench'
  | 'trash_bin'
  | 'custom_prop';

export type ActorSoundId =
  | 'engine_sedan'
  | 'engine_pickup'
  | 'engine_suv'
  | 'engine_truck'
  | 'engine_van'
  | 'engine_sport'
  | 'siren_police'
  | 'engine_moto'
  | 'person_footsteps'
  | 'person_service'
  | 'person_camera'
  | 'silent';

export interface LibraryAsset {
  id: string;
  kind: ActorKind;
  modelId: CarModelId | PersonModelId | PropModelId;
  name: string;
  subtitle: string;
  primaryColor: string;
  accentColor: string;
  defaultScale: number;
  /** Natural travel speed in canvas-% per second */
  defaultSpeed: number;
  soundId: ActorSoundId;
  /** Optional custom uploaded audio URL or data URI */
  customSoundUrl?: string;
  /** Optional transparent PNG sprite URL (for placed isometric buildings & street props) */
  spriteUrl?: string;
  builtIn?: boolean;
}

export interface ActorSoundProfile {
  id: ActorSoundId;
  name: string;
  category: 'vehicle' | 'person';
  description: string;
  baseFreqHz: number;
  rpmBoostHz: number;
  filterHz: number;
  waveform: OscillatorType;
  gain: number;
}

export type StudioEngineMode = '3d' | '2d';

export type StudioCameraPresetId =
  | 'static'
  | 'follow'
  | 'hero-reveal'
  | 'orbit'
  | 'dolly-push'
  | 'drone'
  | 'city-tour';

export type StudioLightingId = 'noon' | 'sunset' | 'night';

export type StudioFilmStyleId =
  | 'clean'
  | 'isometric-3d'
  | 'blueprint'
  | 'cyber-hud'
  | 'synthwave'
  | 'cinema-35mm'
  | 'cel-boil';

export type StudioEaseId =
  | 'power2.inOut'
  | 'power3.out'
  | 'back.out'
  | 'elastic.out'
  | 'expo.inOut'
  | 'linear';

export interface StudioConfig {
  engine: StudioEngineMode;
  cameraPreset: StudioCameraPresetId;
  lighting: StudioLightingId;
  filmStyle: StudioFilmStyleId;
  motionEase: StudioEaseId;
  /** Manual Anatomy Reveal exploded assembly factor (0..1) */
  explodeAmount: number;
  /** Automatic GSAP-eased Anatomy Reveal explode & snap-back beat */
  autoExplodePulse: boolean;
  /** 3D atmospheric dust & light motes */
  particles: boolean;
  /** Strictly constrain vehicles to asphalt lanes/apron and block climbing sidewalks */
  enforceRoadPhysics?: boolean;
  /** Seamlessly replace the baked-in static background car with clean asphalt */
  hideStaticCar?: boolean;
  /** Automatically synthesize vehicle engine & person footstep sounds during playback/export */
  actorSoundsEnabled?: boolean;
}

export interface ActorKeyframe {
  /** Timeline timestamp in seconds */
  time: number;
  /** Horizontal canvas position percentage (0..100) */
  x: number;
  /** Vertical canvas position percentage (0..100) */
  y: number;
  /** Optional short Arabic label for the action log */
  actionLabel?: string;
}

export interface SceneActor {
  id: string;
  /** Optional link to the asset catalog item (supports custom created assets) */
  assetId?: string;
  kind: ActorKind;
  modelId: CarModelId | PersonModelId | PropModelId;
  name: string;
  primaryColor: string;
  accentColor: string;
  /** Paired vehicle engine or character sound profile */
  soundId?: ActorSoundId;
  /** Optional custom uploaded audio URL */
  customSoundUrl?: string;
  /** Optional transparent PNG sprite URL (for placed isometric buildings & street props) */
  spriteUrl?: string;
  /** Visual scale multiplier (0.5..2.0) */
  scale: number;
  /** Natural auto-travel speed in canvas-% per second when using tap-to-move */
  speed: number;
  /** Timeline timestamp when this actor enters the scene */
  appearTime: number;
  /** Chronologically sorted timed keyframes recording all movements */
  keyframes: ActorKeyframe[];
}

export interface ClipTransform {
  rotation: number; // 0, 90, 180, 270
  flipH: boolean;
  flipV: boolean;
  scale: number; // 0.5..2.0
  opacity: number; // 0..100
  offsetX: number; // -50..50 (% of canvas)
  offsetY: number; // -50..50 (% of canvas)
}

export interface ClipTransition {
  id: TransitionId;
  duration: number; // 0.2..1.5 seconds
}

export interface ClipAnimation {
  id: ClipAnimationId;
  duration: number; // 0.3..2.0 seconds
}

export interface VideoClip {
  id: string;
  type: 'demo' | 'video' | 'image';
  name: string;
  /** Seconds trimmed from the start of the underlying source */
  sourceStart: number;
  /** Effective duration on timeline in seconds */
  duration: number;
  /** Maximum available source duration (for video/demo) */
  maxDuration: number;
  speed: number;
  volume: number; // 0..200
  srcUrl?: string;
  demoVariant?: 'worldmap' | 'radar' | 'horizon';
  thumbnails: string[];
  /** Optional frozen frame data URL (when clip is a freeze-frame snapshot) */
  freezeFrameUrl?: string;
  /** Spatial transform (rotation, flip, scale, opacity, pan) */
  transform?: ClipTransform;
  /** Transition applied INTO the next clip after this clip */
  transitionOut?: ClipTransition;
  /** Entrance / Ken Burns motion animation */
  animation?: ClipAnimation;
}

export interface AudioClip {
  id: string;
  name: string;
  startTime: number;
  duration: number;
  volume: number; // 0..200
  fadeIn?: number; // 0..3s
  fadeOut?: number; // 0..3s
  sourceType: 'file' | 'synth';
  synthPreset?: 'cinematic' | 'ambient' | 'pulse' | 'lofi';
  srcUrl?: string;
  waveform: number[];
}

export interface TextItem {
  id: string;
  text: string;
  startTime: number;
  duration: number;
  x: number; // 0..100 percentage of canvas width
  y: number; // 0..100 percentage of canvas height
  fontSize: number;
  color: string;
  bgColor: string;
  stylePreset: 'clean' | 'box' | 'cyan' | 'outline' | 'gold';
  animation?: LayerAnimationId;
  isCaption?: boolean;
}

export interface StickerItem {
  id: string;
  stickerId: string;
  label: string;
  glyph: string;
  startTime: number;
  duration: number;
  x: number;
  y: number;
  scale: number;
  animation?: Exclude<LayerAnimationId, 'typewriter'>;
}

export interface OverlayItem {
  id: string;
  name: string;
  startTime: number;
  duration: number;
  x: number;
  y: number;
  scale: number;
  opacity: number; // 0..100
  srcUrl?: string;
  preset?: 'hud' | 'rec' | 'grid' | 'frame';
}

export interface Adjustments {
  brightness: number; // -50..50
  contrast: number; // -50..50
  saturation: number; // -50..50
  exposure: number; // -50..50
  sharpen: number; // 0..100
  temperature: number; // -50..50
  vignette: number; // 0..100
}

export interface FilterState {
  id: FilterId;
  intensity: number; // 0..100
}

export interface BackgroundConfig {
  mode: 'none' | 'color' | 'blur' | 'gradient';
  value: string;
  blurAmount: number;
}

export interface ExportSettings {
  resolution: ResolutionId;
  fps: 24 | 25 | 30 | 50 | 60;
  bitrate: 'low' | 'recommended' | 'high';
}

export interface ProjectState {
  clips: VideoClip[];
  audioClips: AudioClip[];
  textItems: TextItem[];
  stickers: StickerItem[];
  overlays: OverlayItem[];
  sceneActors?: SceneActor[];
  studioConfig?: StudioConfig;
  mutedMain: boolean;
  coverTime: number;
  customCoverUrl?: string;
  aspectRatio: AspectRatioId;
  background: BackgroundConfig;
  filter: FilterState;
  adjustments: Adjustments;
}

export const DEFAULT_CLIP_TRANSFORM: ClipTransform = {
  rotation: 0,
  flipH: false,
  flipV: false,
  scale: 1,
  opacity: 100,
  offsetX: 0,
  offsetY: 0,
};

export const DEFAULT_CLIP_TRANSITION: ClipTransition = {
  id: 'none',
  duration: 0.6,
};

export const DEFAULT_CLIP_ANIMATION: ClipAnimation = {
  id: 'none',
  duration: 0.7,
};

export const DEFAULT_ADJUSTMENTS: Adjustments = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  exposure: 0,
  sharpen: 0,
  temperature: 0,
  vignette: 0,
};

export const DEFAULT_STUDIO_CONFIG: StudioConfig = {
  engine: '3d',
  cameraPreset: 'static',
  lighting: 'noon',
  filmStyle: 'isometric-3d',
  motionEase: 'power2.inOut',
  explodeAmount: 0,
  autoExplodePulse: false,
  particles: true,
  enforceRoadPhysics: true,
  hideStaticCar: true,
  actorSoundsEnabled: true,
};

export const DEFAULT_EXPORT_SETTINGS: ExportSettings = {
  resolution: '540P',
  fps: 30,
  bitrate: 'recommended',
};
