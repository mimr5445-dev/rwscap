import rawLibraryData from '../../public/manifest/vehicles-people-library.json';
import {
  ActorKind,
  ActorSoundId,
  ActorSoundProfile,
  CarModelId,
  LibraryAsset,
  PersonModelId,
  PropModelId,
} from '../types/editor';
import { clamp } from './time';

export const ASSET_LIBRARY_STORAGE_KEY = 'rwscap-asset-library-v2';

export interface AssetLibraryState {
  schemaVersion: string;
  vehicles: LibraryAsset[];
  people: LibraryAsset[];
  props: LibraryAsset[];
}

export const ACTOR_SOUND_PROFILES: ActorSoundProfile[] =
  rawLibraryData.sounds as ActorSoundProfile[];

export const DEFAULT_VEHICLES_LIBRARY: LibraryAsset[] =
  rawLibraryData.vehicles as LibraryAsset[];

export const DEFAULT_PEOPLE_LIBRARY: LibraryAsset[] =
  rawLibraryData.people as LibraryAsset[];

export const DEFAULT_PROPS_LIBRARY: LibraryAsset[] =
  (rawLibraryData.props ?? []) as LibraryAsset[];

export function getSoundProfile(soundId: ActorSoundId | undefined): ActorSoundProfile {
  return (
    ACTOR_SOUND_PROFILES.find((s) => s.id === soundId) ||
    ACTOR_SOUND_PROFILES[0]
  );
}

export function getDefaultSoundForModel(
  kind: ActorKind,
  modelId: CarModelId | PersonModelId | PropModelId,
): ActorSoundId {
  if (kind === 'prop') return 'silent';
  const list = kind === 'car' ? DEFAULT_VEHICLES_LIBRARY : DEFAULT_PEOPLE_LIBRARY;
  const hit = list.find((item) => item.modelId === modelId);
  if (hit) return hit.soundId;
  return kind === 'car' ? 'engine_sedan' : 'person_footsteps';
}

export function getDefaultAssetLibrary(): AssetLibraryState {
  return {
    schemaVersion: rawLibraryData.schemaVersion || '1.0.0',
    vehicles: DEFAULT_VEHICLES_LIBRARY.map((v) => ({ ...v })),
    people: DEFAULT_PEOPLE_LIBRARY.map((p) => ({ ...p })),
    props: DEFAULT_PROPS_LIBRARY.map((pr) => ({ ...pr })),
  };
}

const VALID_CAR_MODELS = new Set<CarModelId>([
  'sedan', 'pickup', 'suv', 'truck', 'van', 'sport', 'police', 'moto',
]);
const VALID_PERSON_MODELS = new Set<PersonModelId>([
  'traveler', 'attendant', 'driver', 'explorer', 'photographer', 'biker',
]);
const VALID_PROP_MODELS = new Set<PropModelId>([
  'house_dark', 'townhouse_dark', 'villa_dark', 'street_lamp', 'iso_tree', 'park_bench', 'trash_bin', 'custom_prop',
]);
const VALID_SOUNDS = new Set<ActorSoundId>(ACTOR_SOUND_PROFILES.map((s) => s.id));

function sanitizeHexColor(input: unknown, fallback: string): string {
  if (typeof input === 'string' && /^#[0-9a-fA-F]{6}$/.test(input.trim())) {
    return input.trim().toUpperCase();
  }
  return fallback;
}

function sanitizeSpriteUrl(url: unknown): string | undefined {
  if (typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  if (
    trimmed.startsWith('/assets/') ||
    trimmed.startsWith('/scenes/') ||
    trimmed.startsWith('data:image/')
  ) {
    return trimmed;
  }
  return undefined;
}

function sanitizeAsset(raw: unknown, expectedKind: ActorKind): LibraryAsset | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<LibraryAsset>;
  const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 48) : '';
  if (!name) return null;

  const modelId: CarModelId | PersonModelId | PropModelId =
    expectedKind === 'car'
      ? VALID_CAR_MODELS.has(obj.modelId as CarModelId)
        ? (obj.modelId as CarModelId)
        : 'sedan'
      : expectedKind === 'person'
        ? VALID_PERSON_MODELS.has(obj.modelId as PersonModelId)
          ? (obj.modelId as PersonModelId)
          : 'traveler'
        : VALID_PROP_MODELS.has(obj.modelId as PropModelId)
          ? (obj.modelId as PropModelId)
          : 'house_dark';

  const soundId: ActorSoundId =
    obj.soundId && VALID_SOUNDS.has(obj.soundId)
      ? obj.soundId
      : getDefaultSoundForModel(expectedKind, modelId);

  const minSpd = expectedKind === 'car' ? 4 : expectedKind === 'person' ? 1.5 : 0;
  const maxSpd = expectedKind === 'car' ? 18 : expectedKind === 'person' ? 6 : 6;
  const fallbackSpd = expectedKind === 'car' ? 8.5 : expectedKind === 'person' ? 2.8 : 0;

  // Fallback sprite URL for known built-in prop models
  const defaultPropSprite =
    expectedKind === 'prop'
      ? DEFAULT_PROPS_LIBRARY.find((p) => p.modelId === modelId)?.spriteUrl
      : undefined;

  return {
    id:
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim().slice(0, 64)
        : `custom-${expectedKind}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    kind: expectedKind,
    modelId,
    name,
    subtitle:
      typeof obj.subtitle === 'string' && obj.subtitle.trim()
        ? obj.subtitle.trim().slice(0, 60)
        : expectedKind === 'car'
          ? 'آلية مخصصة'
          : expectedKind === 'person'
            ? 'شخصية مخصصة'
            : 'عنصر مبنى/مشهد مخصص',
    primaryColor: sanitizeHexColor(
      obj.primaryColor,
      expectedKind === 'car' ? '#CBBBA2' : expectedKind === 'person' ? '#4C828C' : '#34353C',
    ),
    accentColor: sanitizeHexColor(obj.accentColor, '#5E564E'),
    defaultScale: clamp(
      typeof obj.defaultScale === 'number' && Number.isFinite(obj.defaultScale)
        ? obj.defaultScale
        : 1,
      0.5,
      1.8,
    ),
    defaultSpeed: clamp(
      typeof obj.defaultSpeed === 'number' && Number.isFinite(obj.defaultSpeed)
        ? obj.defaultSpeed
        : fallbackSpd,
      minSpd,
      maxSpd,
    ),
    soundId,
    customSoundUrl:
      typeof obj.customSoundUrl === 'string' && !obj.customSoundUrl.startsWith('blob:')
        ? obj.customSoundUrl
        : undefined,
    spriteUrl: sanitizeSpriteUrl(obj.spriteUrl) ?? defaultPropSprite,
    builtIn: Boolean(obj.builtIn),
  };
}

export interface CreateAssetInput {
  kind: ActorKind;
  name: string;
  subtitle?: string;
  modelId: CarModelId | PersonModelId | PropModelId;
  primaryColor: string;
  accentColor: string;
  defaultScale?: number;
  defaultSpeed?: number;
  soundId?: ActorSoundId;
  customSoundUrl?: string;
  spriteUrl?: string;
}

/** Creates a validated new vehicle, person, or isometric prop asset and prepends it to the library */
export function createLibraryAsset(
  library: AssetLibraryState,
  input: CreateAssetInput,
): { library: AssetLibraryState; asset: LibraryAsset | null; error: string | null } {
  const trimmed = input.name.trim();
  if (!trimmed) {
    return { library, asset: null, error: 'أدخل اسماً للأصل قبل الحفظ' };
  }

  const sanitized = sanitizeAsset(
    {
      ...input,
      id: `custom-${input.kind}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: trimmed,
      builtIn: false,
    },
    input.kind,
  );
  if (!sanitized) {
    return { library, asset: null, error: 'بيانات الأصل غير صالحة' };
  }

  const next: AssetLibraryState =
    input.kind === 'car'
      ? { ...library, vehicles: [sanitized, ...library.vehicles] }
      : input.kind === 'person'
        ? { ...library, people: [sanitized, ...library.people] }
        : { ...library, props: [sanitized, ...library.props] };

  return { library: next, asset: sanitized, error: null };
}

/** Deletes an asset (custom or built-in) by id across vehicles, people, and props */
export function deleteLibraryAsset(
  library: AssetLibraryState,
  assetId: string,
): { library: AssetLibraryState; removed: LibraryAsset | null } {
  const vehicleHit = library.vehicles.find((v) => v.id === assetId) || null;
  if (vehicleHit) {
    return {
      library: { ...library, vehicles: library.vehicles.filter((v) => v.id !== assetId) },
      removed: vehicleHit,
    };
  }
  const personHit = library.people.find((p) => p.id === assetId) || null;
  if (personHit) {
    return {
      library: { ...library, people: library.people.filter((p) => p.id !== assetId) },
      removed: personHit,
    };
  }
  const propHit = library.props.find((pr) => pr.id === assetId) || null;
  if (propHit) {
    return {
      library: { ...library, props: library.props.filter((pr) => pr.id !== assetId) },
      removed: propHit,
    };
  }
  return { library, removed: null };
}

export function exportAssetLibraryJson(library: AssetLibraryState): string {
  return JSON.stringify(
    {
      schemaVersion: library.schemaVersion || '1.0.0',
      libraryId: rawLibraryData.libraryId,
      updatedAt: new Date().toISOString().slice(0, 10),
      sceneStyleReference: rawLibraryData.sceneStyleReference,
      sounds: ACTOR_SOUND_PROFILES,
      vehicles: library.vehicles,
      people: library.people,
      props: library.props,
    },
    null,
    2,
  );
}

export function importAssetLibraryJson(raw: string): {
  library: AssetLibraryState | null;
  error: string | null;
} {
  if (!raw || raw.length > 4_000_000) {
    return { library: null, error: 'ملف الأصول فارغ أو كبير جداً' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { library: null, error: 'تنسيق ملف الأصول غير سليم (JSON)' };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { library: null, error: 'بنية ملف الأصول غير صالحة' };
  }

  const obj = parsed as {
    vehicles?: unknown[];
    people?: unknown[];
    props?: unknown[];
    schemaVersion?: string;
  };
  const vehicles = Array.isArray(obj.vehicles)
    ? obj.vehicles
        .slice(0, 60)
        .map((v) => sanitizeAsset(v, 'car'))
        .filter((v): v is LibraryAsset => v !== null)
    : [];
  const people = Array.isArray(obj.people)
    ? obj.people
        .slice(0, 60)
        .map((p) => sanitizeAsset(p, 'person'))
        .filter((p): p is LibraryAsset => p !== null)
    : [];
  const props = Array.isArray(obj.props)
    ? obj.props
        .slice(0, 60)
        .map((pr) => sanitizeAsset(pr, 'prop'))
        .filter((pr): pr is LibraryAsset => pr !== null)
    : DEFAULT_PROPS_LIBRARY.map((pr) => ({ ...pr }));

  if (vehicles.length === 0 && people.length === 0 && props.length === 0) {
    return { library: null, error: 'الملف لا يحتوي على أي آليات أو أشخاص أو عناصر صالحة' };
  }

  return {
    library: {
      schemaVersion: typeof obj.schemaVersion === 'string' ? obj.schemaVersion : '1.0.0',
      vehicles,
      people,
      props,
    },
    error: null,
  };
}

export function loadAssetLibraryFromStorage(): AssetLibraryState {
  if (typeof window === 'undefined' || !window.localStorage) {
    return getDefaultAssetLibrary();
  }
  try {
    const raw = window.localStorage.getItem(ASSET_LIBRARY_STORAGE_KEY);
    if (!raw) return getDefaultAssetLibrary();
    const { library } = importAssetLibraryJson(raw);
    return library ?? getDefaultAssetLibrary();
  } catch {
    return getDefaultAssetLibrary();
  }
}

export function saveAssetLibraryToStorage(library: AssetLibraryState): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    window.localStorage.setItem(ASSET_LIBRARY_STORAGE_KEY, exportAssetLibraryJson(library));
    return true;
  } catch {
    return false;
  }
}

export const DESERT_EDITORIAL_SWATCHES = [
  '#CBBBA2', // original highway sedan beige
  '#9AA89B', // desert sage pickup
  '#B79B82', // sandstone SUV
  '#DDD6C8', // cargo truck cream
  '#8FA3B3', // muted sky van
  '#C4535E', // rural red sedan (night farm & chapel)
  '#283546', // tactical convoy dark navy SUV
  '#E3E6E8', // minimalist white convoy sedan
  '#D64736', // tactical crimson agent
  '#34353C', // dark isometric architecture
];
