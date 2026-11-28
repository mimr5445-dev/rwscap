import {
  ActorKeyframe,
  ActorKind,
  ActorSoundId,
  AspectRatioId,
  CarModelId,
  LibraryAsset,
  PersonModelId,
  PropModelId,
  SceneActor,
  SceneBackdropId,
  StudioEaseId,
} from '../types/editor';
import {
  DEFAULT_PEOPLE_LIBRARY,
  DEFAULT_VEHICLES_LIBRARY,
  getDefaultSoundForModel,
} from './assetLibrary';
import { easeInOutCubic } from './easing';
import {
  buildNaturalRoadRoute,
  computeScreenHeadingDeg,
  computeVisualDistance,
  constrainPersonToWalkway,
  constrainVehicleToRoad,
  describeRoadZone,
  getDefaultSpawnForScene,
  getHighwayCurbs,
  lerpAngleDeg,
} from './roadPhysics';
import { getScenePreset } from './sceneCatalog';
import { evaluateGsapEase } from './studioEngine';
import { clamp } from './time';

export interface VaultEntry<
  T extends CarModelId | PersonModelId | PropModelId = CarModelId | PersonModelId,
> {
  id: string;
  kind: ActorKind;
  modelId: T;
  name: string;
  subtitle: string;
  primaryColor: string;
  accentColor: string;
  defaultScale: number;
  defaultSpeed: number; // natural canvas-% per second
  soundId: ActorSoundId;
  spriteUrl?: string;
}

function uniqueByModelId<T extends CarModelId | PersonModelId>(
  items: LibraryAsset[],
): VaultEntry<T>[] {
  const seen = new Set<string>();
  const out: VaultEntry<T>[] = [];
  for (const item of items) {
    if (seen.has(item.modelId)) continue;
    seen.add(item.modelId);
    out.push({
      id: item.id,
      kind: item.kind,
      modelId: item.modelId as T,
      name: item.name,
      subtitle: item.subtitle,
      primaryColor: item.primaryColor,
      accentColor: item.accentColor,
      defaultScale: item.defaultScale,
      defaultSpeed: item.defaultSpeed,
      soundId: item.soundId,
      spriteUrl: item.spriteUrl,
    });
  }
  return out;
}

export const CAR_VAULT: VaultEntry<CarModelId>[] = uniqueByModelId<CarModelId>(
  DEFAULT_VEHICLES_LIBRARY,
);

export const PERSON_VAULT: VaultEntry<PersonModelId>[] = uniqueByModelId<PersonModelId>(
  DEFAULT_PEOPLE_LIBRARY,
);

export const DESERT_STATION_SCENE_URL = '/scenes/desert-station.jpg';
export const DESERT_STATION_CLEAN_SCENE_URL = '/scenes/desert-station-clean.jpg';

/**
 * Calibrated legal spawn points:
 * - Cars spawn strictly centered inside the lower SE highway lane, upper NW lane, or fuel apron (never on curbs!)
 * - People spawn strictly on the raised station concrete sidewalk/plaza around the store & islands
 */
const CAR_SPAWN_POINTS = [
  { x: 14, y: Number(getHighwayCurbs(14).laneSeY.toFixed(2)) }, // Lower SE highway lane entry
  { x: 72, y: Number(getHighwayCurbs(72).laneSeY.toFixed(2)) }, // Exact original static car spot!
  { x: 84, y: Number(getHighwayCurbs(84).laneNwY.toFixed(2)) }, // Upper NW oncoming highway lane
  { x: 40, y: 56.2 }, // Gas station refueling bay
  { x: 30, y: Number(getHighwayCurbs(30).laneSeY.toFixed(2)) }, // Highway approaching station
];

const PERSON_SPAWN_POINTS = [
  { x: 56, y: 50.8 }, // Concrete sidewalk right in front of convenience store door
  { x: 48, y: 52.2 }, // Station sidewalk beside fuel canopy
  { x: 63, y: 51.4 }, // East corner of station sidewalk
  { x: 38, y: 50.0 }, // Near fuel pump island walkway
  { x: 25, y: 63.5 }, // Lower roadside sidewalk shoulder
];

export function getVaultEntry(kind: ActorKind, modelId: CarModelId | PersonModelId): VaultEntry {
  const list: VaultEntry[] = kind === 'car' ? CAR_VAULT : PERSON_VAULT;
  return list.find((item) => item.modelId === modelId) || list[0];
}

export function createActorFromLibraryAsset(
  asset: LibraryAsset,
  startTime: number,
  spawnPos?: { x: number; y: number },
  customId?: string,
  existingCount = 0,
  enforceRoadPhysics = true,
  sceneId: SceneBackdropId = 'desert-station',
): SceneActor {
  const fallback =
    sceneId === 'desert-station' && asset.kind !== 'prop'
      ? (asset.kind === 'car' ? CAR_SPAWN_POINTS : PERSON_SPAWN_POINTS)[
          existingCount % (asset.kind === 'car' ? CAR_SPAWN_POINTS.length : PERSON_SPAWN_POINTS.length)
        ]
      : getDefaultSpawnForScene(asset.kind, existingCount, sceneId);

  let x = clamp(Number((spawnPos?.x ?? fallback.x).toFixed(2)), 4, 96);
  let y = clamp(Number((spawnPos?.y ?? fallback.y).toFixed(2)), 8, 95);

  if (enforceRoadPhysics && asset.kind !== 'prop') {
    if (asset.kind === 'car') {
      const safe = constrainVehicleToRoad(x, y, undefined, sceneId);
      x = safe.x;
      y = safe.y;
    } else {
      const safe = constrainPersonToWalkway(x, y, sceneId);
      x = safe.x;
      y = safe.y;
    }
  }

  // Auto-adjust vehicle/person scale gently to match camera altitude of non-desert scenes
  const scenePreset = getScenePreset(sceneId);
  const scaleMult =
    asset.kind === 'car'
      ? scenePreset.recommendedVehicleScale
      : asset.kind === 'person'
        ? scenePreset.recommendedPersonScale
        : 1;
  const computedScale = Number(clamp(asset.defaultScale * scaleMult, 0.5, 1.8).toFixed(2));

  const safeStart = Math.max(0, Number(startTime.toFixed(2)));
  return {
    id: customId || `actor-${asset.kind}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    assetId: asset.id,
    kind: asset.kind,
    modelId: asset.modelId,
    name: asset.name,
    primaryColor: asset.primaryColor,
    accentColor: asset.accentColor,
    soundId: asset.soundId ?? getDefaultSoundForModel(asset.kind, asset.modelId),
    customSoundUrl: asset.customSoundUrl,
    spriteUrl: asset.spriteUrl,
    scale: computedScale,
    speed: asset.defaultSpeed,
    appearTime: safeStart,
    keyframes: [{ time: safeStart, x, y, actionLabel: 'ظهور في المشهد' }],
  };
}

export function createActorFromVault(
  kind: ActorKind,
  modelId: CarModelId | PersonModelId,
  startTime: number,
  spawnPos?: { x: number; y: number },
  customId?: string,
  existingCount = 0,
): SceneActor {
  const entry = getVaultEntry(kind, modelId);
  return createActorFromLibraryAsset(
    {
      id: entry.id,
      kind: entry.kind,
      modelId: entry.modelId,
      name: entry.name,
      subtitle: entry.subtitle,
      primaryColor: entry.primaryColor,
      accentColor: entry.accentColor,
      defaultScale: entry.defaultScale,
      defaultSpeed: entry.defaultSpeed,
      soundId: entry.soundId,
      builtIn: true,
    },
    startTime,
    spawnPos,
    customId,
    existingCount,
    false,
  );
}

export interface EvaluatedActorPose {
  visible: boolean;
  x: number;
  y: number;
  /** Visual screen-space heading angle in degrees (+32.4° = down-right along desert highway on 3:4) */
  angleDeg: number;
  isMoving: boolean;
  /** True while gently braking into a stop or yielding behind another vehicle */
  isBraking: boolean;
  walkPhase: number;
  /** Cumulative visual distance moved (used to spin wheels proportionally to real circumference) */
  travelDist: number;
  /** Normalized velocity estimate (0..1) for engine RPM audio, brake lights & subtle dust */
  speedNorm: number;
  currentSegmentIndex: number;
}

/**
 * Evaluates an actor's smooth position, aspect-calibrated street heading, gentle corner steering,
 * braking indicator, walk stride, and GSAP easing at `time`.
 */
export function evaluateActorAtTime(
  actor: SceneActor,
  time: number,
  motionEase?: StudioEaseId,
  aspectRatio: AspectRatioId = '3:4',
): EvaluatedActorPose {
  const kfs = actor.keyframes;
  // Default natural isometric desert highway heading (+32.4° matches the original background car!)
  const defaultAngle = actor.kind === 'car' ? computeScreenHeadingDeg(10, 4.76, aspectRatio) : 20;

  if (!kfs || kfs.length === 0 || time < actor.appearTime - 0.001) {
    return {
      visible: false,
      x: 50,
      y: 50,
      angleDeg: defaultAngle,
      isMoving: false,
      isBraking: false,
      walkPhase: 0,
      travelDist: 0,
      speedNorm: 0,
      currentSegmentIndex: -1,
    };
  }

  if (kfs.length === 1 || time <= kfs[0].time) {
    let angle = defaultAngle;
    for (let j = 1; j < kfs.length; j++) {
      const dx = kfs[j].x - kfs[0].x;
      const dy = kfs[j].y - kfs[0].y;
      if (Math.hypot(dx, dy) > 0.35) {
        angle = computeScreenHeadingDeg(dx, dy, aspectRatio);
        break;
      }
    }
    return {
      visible: true,
      x: kfs[0].x,
      y: kfs[0].y,
      angleDeg: angle,
      isMoving: false,
      isBraking: false,
      walkPhase: 0,
      travelDist: 0,
      speedNorm: 0,
      currentSegmentIndex: 0,
    };
  }

  // Precompute segment headings so steering turns smoothly between consecutive road segments
  const segAngles: number[] = [];
  let runningAngle = defaultAngle;
  for (let i = 0; i < kfs.length - 1; i++) {
    const dx = kfs[i + 1].x - kfs[i].x;
    const dy = kfs[i + 1].y - kfs[i].y;
    if (Math.hypot(dx, dy) > 0.3) {
      runningAngle = computeScreenHeadingDeg(dx, dy, aspectRatio);
    }
    segAngles.push(runningAngle);
  }

  let cumulativeDist = 0;

  for (let i = 0; i < kfs.length - 1; i++) {
    const a = kfs[i];
    const b = kfs[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const segDist = Math.hypot(dx, dy);
    const visDist = computeVisualDistance(a.x, a.y, b.x, b.y, aspectRatio);
    const segAngle = segAngles[i];

    if (time <= b.time) {
      const segDur = Math.max(0.001, b.time - a.time);
      const rawT = clamp((time - a.time) / segDur, 0, 1);

      // Determine whether this segment starts/ends at a stop (for natural acceleration & braking)
      const prevMoves = i > 0 && Math.hypot(kfs[i].x - kfs[i - 1].x, kfs[i].y - kfs[i - 1].y) > 0.4;
      const nextMoves =
        i + 2 < kfs.length &&
        Math.hypot(kfs[i + 2].x - kfs[i + 1].x, kfs[i + 2].y - kfs[i + 1].y) > 0.4;

      // Dense live-drawn segments (<0.45s) stay linear; discrete moves use smooth physical easing
      let eased = rawT;
      if (segDur >= 0.45) {
        if (motionEase && motionEase !== 'power2.inOut') {
          eased = evaluateGsapEase(motionEase, rawT);
        } else if (!prevMoves && !nextMoves) {
          // Stop-to-stop: smooth acceleration + steady cruise + gentle braking
          eased = easeInOutCubic(rawT);
        } else if (!prevMoves && nextMoves) {
          // Starting from rest into continuous motion: ease-in smoothly
          eased = rawT < 0.35 ? (rawT * rawT) / 0.35 * 0.5 + rawT * 0.5 : rawT;
        } else if (prevMoves && !nextMoves) {
          // Cruising into a stop: smooth brake deceleration
          const rem = 1 - rawT;
          eased = 1 - (rem < 0.4 ? (rem * rem) / 0.4 * 0.55 + rem * 0.45 : rem);
        } else {
          // Mid-route highway cruise: keep natural steady momentum!
          eased = rawT;
        }
      }

      const x = a.x + dx * eased;
      const y = a.y + dy * eased;
      const movedDist = cumulativeDist + visDist * clamp(eased, 0, 1.15);
      const isMoving = segDist > 0.3 && rawT > 0.002 && rawT < 0.998;

      // Smooth steering blend entering/exiting turns so vehicles NEVER snap abruptly
      let smoothAngle = segAngle;
      if (i > 0 && rawT < 0.22 && prevMoves) {
        smoothAngle = lerpAngleDeg(segAngles[i - 1], segAngle, 0.5 + (rawT / 0.22) * 0.5);
      } else if (i + 1 < segAngles.length && rawT > 0.78 && nextMoves) {
        smoothAngle = lerpAngleDeg(segAngle, segAngles[i + 1], ((rawT - 0.78) / 0.22) * 0.5);
      }

      // Compute instantaneous speed factor (0..1) using finite difference of easing curve
      const eps = 0.02;
      const t2 = clamp(rawT + eps, 0, 1);
      const e2 =
        segDur >= 0.45 && (!motionEase || motionEase === 'power2.inOut')
          ? !prevMoves && !nextMoves
            ? easeInOutCubic(t2)
            : t2
          : motionEase
            ? evaluateGsapEase(motionEase, t2)
            : t2;
      const slopeFactor = Math.max(0.15, Math.abs(e2 - eased) / Math.max(0.001, t2 - rawT));
      const instantPctPerSec = (visDist / segDur) * slopeFactor;
      const refMax = actor.kind === 'car' ? 14 : 4.2;
      const speedNorm = isMoving ? clamp(instantPctPerSec / refMax, 0.08, 1) : 0;

      // Brake lights illuminate naturally during final deceleration before a stop
      const isBraking =
        actor.kind === 'car' && isMoving && !nextMoves && segDur >= 0.6 && rawT >= 0.74;

      return {
        visible: true,
        x,
        y,
        angleDeg: smoothAngle,
        isMoving,
        isBraking,
        walkPhase: movedDist * 0.85,
        travelDist: movedDist,
        speedNorm,
        currentSegmentIndex: i,
      };
    }

    cumulativeDist += visDist;
  }

  const last = kfs[kfs.length - 1];
  return {
    visible: true,
    x: last.x,
    y: last.y,
    angleDeg: runningAngle,
    isMoving: false,
    isBraking: false,
    walkPhase: 0,
    travelDist: cumulativeDist,
    speedNorm: 0,
    currentSegmentIndex: kfs.length - 1,
  };
}

/** Upserts a timed position keyframe on an actor while keeping keyframes sorted */
export function recordActorKeyframe(
  actor: SceneActor,
  time: number,
  x: number,
  y: number,
  options?: {
    truncateFuture?: boolean;
    actionLabel?: string;
    enforceRoadPhysics?: boolean;
    sceneId?: SceneBackdropId;
  },
): SceneActor {
  const safeT = Math.max(0, Number(time.toFixed(2)));
  let safeX = clamp(Number(x.toFixed(2)), 4, 96);
  let safeY = clamp(Number(y.toFixed(2)), 8, 95);

  if (options?.enforceRoadPhysics && actor.kind !== 'prop') {
    const sid = options.sceneId ?? 'desert-station';
    if (actor.kind === 'car') {
      const constrained = constrainVehicleToRoad(safeX, safeY, undefined, sid);
      safeX = constrained.x;
      safeY = constrained.y;
    } else {
      const constrained = constrainPersonToWalkway(safeX, safeY, sid);
      safeX = constrained.x;
      safeY = constrained.y;
    }
  }

  let next = [...actor.keyframes];
  if (options?.truncateFuture) {
    next = next.filter((k) => k.time <= safeT + 0.04);
  }

  const existingIdx = next.findIndex((k) => Math.abs(k.time - safeT) <= 0.06);
  const entry: ActorKeyframe = {
    time: safeT,
    x: safeX,
    y: safeY,
    actionLabel: options?.actionLabel,
  };

  if (existingIdx >= 0) {
    next[existingIdx] = {
      ...next[existingIdx],
      ...entry,
      actionLabel: entry.actionLabel ?? next[existingIdx].actionLabel,
    };
  } else {
    next.push(entry);
    next.sort((a, b) => a.time - b.time);
  }

  return {
    ...actor,
    appearTime: Math.min(actor.appearTime, next[0]?.time ?? safeT),
    keyframes: next,
  };
}

/** Suggests a natural Arabic zone label for the desert gas station scene */
export function describeDesertStationSpot(x: number, y: number): string {
  return describeRoadZone(x, y, 'car');
}

/**
 * Records a smooth, road-aware, natural-speed tap-to-move route from `fromTime` to `(targetX, targetY)`.
 * - Enforces curb/sidewalk boundaries so vehicles NEVER climb onto sidewalks (`الرصيف`).
 * - Automatically inserts curved station-entry waypoints when turning between highway & gas pumps.
 * - Computes authentic physical duration from real distance / vehicle natural speed (no icon zooming!).
 */
export function addActorTapWaypoint(
  actor: SceneActor,
  fromTime: number,
  targetX: number,
  targetY: number,
  maxDuration: number,
  enforceRoadPhysics = true,
  sceneId: SceneBackdropId = 'desert-station',
): { actor: SceneActor; arrivalTime: number; spotLabel: string; clampedToRoad: boolean } {
  const safeFrom = clamp(Number(fromTime.toFixed(2)), 0, Math.max(0.5, maxDuration - 0.3));
  const startPose = evaluateActorAtTime(actor, safeFrom);

  // Placed buildings & street props reposition instantly at current timestamp rather than driving!
  if (actor.kind === 'prop') {
    const px = clamp(Number(targetX.toFixed(2)), 5, 95);
    const py = clamp(Number(targetY.toFixed(2)), 8, 94);
    const moved = recordActorKeyframe(actor, safeFrom, px, py, {
      truncateFuture: true,
      actionLabel: 'تعديل موقع المبنى/العنصر',
    });
    return {
      actor: moved,
      arrivalTime: safeFrom,
      spotLabel: 'موقع العنصر الجديد',
      clampedToRoad: false,
    };
  }

  let routePoints: Array<{ x: number; y: number }>;
  let clampedToRoad = false;
  let spotLabel: string;

  if (enforceRoadPhysics) {
    const route = buildNaturalRoadRoute(
      { x: startPose.x, y: startPose.y },
      { x: targetX, y: targetY },
      actor.kind,
      sceneId,
    );
    routePoints = route.points;
    clampedToRoad = route.clamped;
    spotLabel = route.zoneLabel;
  } else {
    const sx = clamp(Number(targetX.toFixed(2)), 4, 96);
    const sy = clamp(Number(targetY.toFixed(2)), 8, 95);
    routePoints = [{ x: sx, y: sy }];
    spotLabel = describeRoadZone(sx, sy, actor.kind, sceneId);
  }

  // Compute total visual route length across all segments
  const segDists: number[] = [];
  let prevPt = { x: startPose.x, y: startPose.y };
  let totalDist = 0;
  for (const pt of routePoints) {
    const d = computeVisualDistance(prevPt.x, prevPt.y, pt.x, pt.y, '3:4');
    segDists.push(d);
    totalDist += d;
    prevPt = pt;
  }

  const naturalSpeed = Math.max(1.8, actor.speed);
  // Add gentle acceleration/braking margin (+0.45s) so short moves never jerk abruptly
  const rawTravelSec = totalDist / naturalSpeed + (totalDist > 2 ? 0.45 : 0.25);
  const remaining = Math.max(0.45, maxDuration - safeFrom);
  // Allow natural long road journeys up to 11.5s (capped only by remaining timeline length)
  const travelSec = clamp(
    Number(rawTravelSec.toFixed(2)),
    Math.min(0.85, remaining),
    Math.min(11.5, remaining),
  );
  const arrivalTime = Number(Math.min(maxDuration, safeFrom + travelSec).toFixed(2));

  // Anchor actor at `safeFrom`, truncating conflicting future points
  let updated = recordActorKeyframe(actor, safeFrom, startPose.x, startPose.y, {
    truncateFuture: true,
  });

  // Distribute timestamps proportionally by segment distance for uniform natural cruising speed
  let accumDist = 0;
  for (let i = 0; i < routePoints.length; i++) {
    accumDist += segDists[i];
    const isLast = i === routePoints.length - 1;
    const frac = totalDist > 0.01 ? accumDist / totalDist : 1;
    const tPt = isLast ? arrivalTime : Number((safeFrom + travelSec * frac).toFixed(2));
    updated = recordActorKeyframe(updated, tPt, routePoints[i].x, routePoints[i].y, {
      actionLabel: isLast ? `تحرك إلى ${spotLabel}` : 'انعطاف على المسار',
    });
  }

  return { actor: updated, arrivalTime, spotLabel, clampedToRoad };
}

/** Resets an actor's recorded path to a single stationary keyframe at `keepAtTime` */
export function clearActorPath(actor: SceneActor, keepAtTime: number): SceneActor {
  const pose = evaluateActorAtTime(actor, keepAtTime);
  const safeT = Math.max(0, Number(keepAtTime.toFixed(2)));
  return {
    ...actor,
    appearTime: safeT,
    keyframes: [
      {
        time: safeT,
        x: Number(pose.x.toFixed(2)),
        y: Number(pose.y.toFixed(2)),
        actionLabel: 'موضع ثابت',
      },
    ],
  };
}

export interface RecordedActionEntry {
  id: string;
  actorId: string;
  actorName: string;
  actorKind: ActorKind;
  primaryColor: string;
  fromTime: number;
  toTime: number;
  label: string;
}

/** Builds a chronological log of every recorded movement segment across all scene actors */
export function buildActionTimelineLog(actors: SceneActor[]): RecordedActionEntry[] {
  const entries: RecordedActionEntry[] = [];
  for (const actor of actors) {
    const kfs = actor.keyframes;
    if (kfs.length < 2) continue;

    let segStartIdx = 0;
    for (let i = 1; i < kfs.length; i++) {
      const isLast = i === kfs.length - 1;
      const elapsed = kfs[i].time - kfs[segStartIdx].time;
      const hasExplicitLabel = Boolean(kfs[i].actionLabel);
      if (isLast || hasExplicitLabel || elapsed >= 1.2) {
        const startKf = kfs[segStartIdx];
        const endKf = kfs[i];
        const dist = Math.hypot(endKf.x - startKf.x, endKf.y - startKf.y);
        if (dist > 0.5) {
          entries.push({
            id: `${actor.id}-${startKf.time}-${endKf.time}`,
            actorId: actor.id,
            actorName: actor.name,
            actorKind: actor.kind,
            primaryColor: actor.primaryColor,
            fromTime: startKf.time,
            toTime: endKf.time,
            label:
              endKf.actionLabel ||
              `تحرك إلى ${describeRoadZone(endKf.x, endKf.y, actor.kind)}`,
          });
        }
        segStartIdx = i;
      }
    }
  }
  return entries.sort((a, b) => a.fromTime - b.fromTime);
}
