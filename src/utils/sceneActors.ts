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
  /** Visual screen-space heading angle in degrees (+32.7° = down-right along desert highway on 3:4) */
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

interface SmoothCurveSample {
  x: number;
  y: number;
  arc: number;
  segIdx: number;
}

/**
 * Evaluates a single segment of a Centripetal Catmull-Rom spline (alpha = 0.5) using the
 * Barry-Goldman algorithm. Mathematically guaranteed to never overshoot, self-intersect,
 * or form sharp cusps even on unevenly spaced waypoints.
 */
function evalCentripetalSegment(
  p0: { x: number; y: number },
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  p3: { x: number; y: number },
  u: number,
): { x: number; y: number } {
  const distAlpha = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    Math.pow(Math.max(1e-4, Math.hypot(b.x - a.x, b.y - a.y)), 0.5);

  const t0 = 0;
  const t1 = t0 + distAlpha(p0, p1);
  const t2 = t1 + distAlpha(p1, p2);
  const t3 = t2 + distAlpha(p2, p3);
  const t = t1 + clamp(u, 0, 1) * (t2 - t1);

  const lerpPt = (
    a: { x: number; y: number },
    b: { x: number; y: number },
    ta: number,
    tb: number,
  ) => {
    const denom = Math.max(1e-5, tb - ta);
    const w = (t - ta) / denom;
    return {
      x: a.x + (b.x - a.x) * w,
      y: a.y + (b.y - a.y) * w,
    };
  };

  const a1 = lerpPt(p0, p1, t0, t1);
  const a2 = lerpPt(p1, p2, t1, t2);
  const a3 = lerpPt(p2, p3, t2, t3);
  const b1 = lerpPt(a1, a2, t0, t2);
  const b2 = lerpPt(a2, a3, t1, t3);
  return lerpPt(b1, b2, t1, t2);
}

interface RunCurveData {
  samples: SmoothCurveSample[];
  /** Exact cumulative arc-length at each keyframe vertex of the run (0 .. totalArc) */
  knotArcs: number[];
}

/**
 * Builds a dense cumulative arc-length table for a contiguous motion run of keyframes
 * using Centripetal Catmull-Rom interpolation (or exact straight line for 2-point runs),
 * recording exact arc-lengths at each keyframe knot so time interpolation hits every
 * user keyframe accurately while staying C1-smooth across corners.
 */
function buildRunCurveSamples(
  points: ActorKeyframe[],
  runStartKfIdx: number,
  aspectRatio: AspectRatioId,
  samplesPerSeg = 28,
): RunCurveData {
  const m = points.length - 1;
  if (m <= 0) {
    return {
      samples: [{ x: points[0].x, y: points[0].y, arc: 0, segIdx: runStartKfIdx }],
      knotArcs: [0],
    };
  }

  const samples: SmoothCurveSample[] = [];
  const knotArcs: number[] = [0];
  let accumArc = 0;

  for (let seg = 0; seg < m; seg++) {
    const p1 = points[seg];
    const p2 = points[seg + 1];
    const p0 =
      seg > 0
        ? points[seg - 1]
        : { x: 2 * p1.x - p2.x, y: 2 * p1.y - p2.y };
    const p3 =
      seg + 2 <= m
        ? points[seg + 2]
        : { x: 2 * p2.x - p1.x, y: 2 * p2.y - p1.y };

    const steps = m === 1 ? 16 : samplesPerSeg;
    const startStep = seg === 0 ? 0 : 1;

    for (let s = startStep; s <= steps; s++) {
      const u = s / steps;
      const pt =
        m === 1
          ? { x: p1.x + (p2.x - p1.x) * u, y: p1.y + (p2.y - p1.y) * u }
          : evalCentripetalSegment(p0, p1, p2, p3, u);

      if (samples.length > 0) {
        const prev = samples[samples.length - 1];
        accumArc += computeVisualDistance(prev.x, prev.y, pt.x, pt.y, aspectRatio);
      }

      samples.push({
        x: pt.x,
        y: pt.y,
        arc: accumArc,
        segIdx: runStartKfIdx + seg,
      });
    }
    knotArcs.push(accumArc);
  }

  return { samples, knotArcs };
}

/**
 * Fritsch-Carlson Monotone Cubic Hermite arc-length evaluator S(t) with zero-velocity
 * start & end (smooth pull-off and smooth braking) and strictly C1-continuous speed
 * across every intermediate keyframe knot. Guarantees S(T_k) === S_k with zero overshoot!
 */
function evalMonotoneHermiteArc(
  times: number[],
  arcs: number[],
  time: number,
): { arc: number; vel: number } {
  const n = times.length;
  if (n <= 1 || time <= times[0]) return { arc: arcs[0] ?? 0, vel: 0 };
  if (time >= times[n - 1]) return { arc: arcs[n - 1] ?? 0, vel: 0 };

  const m = n - 1;
  const h: number[] = [];
  const d: number[] = [];
  for (let i = 0; i < m; i++) {
    const dt = Math.max(1e-4, times[i + 1] - times[i]);
    h.push(dt);
    d.push((arcs[i + 1] - arcs[i]) / dt);
  }

  // Smooth C1 slopes at each knot: 0 at start/end stops, weighted harmonic mean at interior knots
  const slopes = new Array<number>(n).fill(0);
  for (let i = 1; i < m; i++) {
    if (d[i - 1] > 1e-5 && d[i] > 1e-5) {
      const w1 = 2 * h[i] + h[i - 1];
      const w2 = h[i] + 2 * h[i - 1];
      slopes[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
    } else {
      slopes[i] = 0;
    }
  }

  // Clamp slopes per Fritsch-Carlson monotonicity bound (alpha^2 + beta^2 <= 9)
  for (let i = 0; i < m; i++) {
    if (d[i] <= 1e-5) {
      slopes[i] = 0;
      slopes[i + 1] = 0;
    } else {
      const alpha = slopes[i] / d[i];
      const beta = slopes[i + 1] / d[i];
      const mag = Math.hypot(alpha, beta);
      if (mag > 3) {
        const tau = 3 / mag;
        slopes[i] = tau * alpha * d[i];
        slopes[i + 1] = tau * beta * d[i];
      }
    }
  }

  // Locate active time interval
  let seg = 0;
  while (seg < m - 1 && time > times[seg + 1]) {
    seg++;
  }

  const dt = h[seg];
  const u = clamp((time - times[seg]) / dt, 0, 1);
  const u2 = u * u;
  const u3 = u2 * u;

  const h00 = 2 * u3 - 3 * u2 + 1;
  const h10 = u3 - 2 * u2 + u;
  const h01 = -2 * u3 + 3 * u2;
  const h11 = u3 - u2;

  const arc =
    h00 * arcs[seg] +
    h10 * dt * slopes[seg] +
    h01 * arcs[seg + 1] +
    h11 * dt * slopes[seg + 1];

  // Exact analytical first derivative dS/dt
  const dh00 = 6 * u2 - 6 * u;
  const dh10 = 3 * u2 - 4 * u + 1;
  const dh01 = -6 * u2 + 6 * u;
  const dh11 = 3 * u2 - 2 * u;
  const vel =
    (dh00 * arcs[seg] +
      dh10 * dt * slopes[seg] +
      dh01 * arcs[seg + 1] +
      dh11 * dt * slopes[seg + 1]) /
    dt;

  return {
    arc: clamp(arc, arcs[seg], arcs[seg + 1]),
    vel: Math.max(0, vel),
  };
}

/** Binary-searches a precomputed arc-length table for exact smooth coordinates at `targetArc`. */
function sampleCurveAtArc(
  samples: SmoothCurveSample[],
  targetArc: number,
): SmoothCurveSample {
  if (samples.length === 1 || targetArc <= 0) return samples[0];
  const last = samples[samples.length - 1];
  if (targetArc >= last.arc) return last;

  let lo = 0;
  let hi = samples.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].arc <= targetArc) lo = mid;
    else hi = mid;
  }

  const a = samples[lo];
  const b = samples[hi];
  const span = Math.max(1e-5, b.arc - a.arc);
  const w = clamp((targetArc - a.arc) / span, 0, 1);
  return {
    x: a.x + (b.x - a.x) * w,
    y: a.y + (b.y - a.y) * w,
    arc: targetArc,
    segIdx: a.segIdx,
  };
}

interface MotionRun {
  startIdx: number;
  endIdx: number;
  isPause: boolean;
}

/** Splits sorted keyframes into contiguous moving runs separated by stationary pauses. */
function splitKeyframesIntoRuns(kfs: ActorKeyframe[]): MotionRun[] {
  const runs: MotionRun[] = [];
  let i = 0;
  while (i < kfs.length - 1) {
    const moving = Math.hypot(kfs[i + 1].x - kfs[i].x, kfs[i + 1].y - kfs[i].y) > 0.35;
    const startIdx = i;
    while (
      i < kfs.length - 1 &&
      (Math.hypot(kfs[i + 1].x - kfs[i].x, kfs[i + 1].y - kfs[i].y) > 0.35) === moving
    ) {
      i++;
    }
    runs.push({ startIdx, endIdx: i, isPause: !moving });
  }
  return runs;
}

/**
 * Returns dense smooth curve points for an actor's full planned trajectory so path guides
 * visually match the exact curved road path the actor drives along.
 */
export function sampleActorSmoothPath(
  actor: SceneActor,
  aspectRatio: AspectRatioId = '3:4',
): Array<{ x: number; y: number }> {
  const kfs = actor.keyframes;
  if (!kfs || kfs.length === 0) return [];
  if (kfs.length === 1) return [{ x: kfs[0].x, y: kfs[0].y }];

  const runs = splitKeyframesIntoRuns(kfs);
  const out: Array<{ x: number; y: number }> = [];
  for (const run of runs) {
    if (run.isPause) {
      if (out.length === 0) out.push({ x: kfs[run.startIdx].x, y: kfs[run.startIdx].y });
      continue;
    }
    const pts = kfs.slice(run.startIdx, run.endIdx + 1);
    const { samples } = buildRunCurveSamples(pts, run.startIdx, aspectRatio, 16);
    for (let j = 0; j < samples.length; j++) {
      if (out.length > 0 && j === 0) continue;
      out.push({ x: samples[j].x, y: samples[j].y });
    }
  }
  return out;
}

/**
 * Evaluates an actor's smooth Centripetal Catmull-Rom trajectory, exact tangent heading
 * (zero crab-walking, zero angle snaps), C1-continuous Fritsch-Carlson Hermite speed
 * passing accurately through every timed keyframe, and synced walk stride.
 */
export function evaluateActorAtTime(
  actor: SceneActor,
  time: number,
  motionEase?: StudioEaseId,
  aspectRatio: AspectRatioId = '3:4',
): EvaluatedActorPose {
  const kfs = actor.keyframes;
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

  if (kfs.length === 1) {
    return {
      visible: true,
      x: kfs[0].x,
      y: kfs[0].y,
      angleDeg: defaultAngle,
      isMoving: false,
      isBraking: false,
      walkPhase: 0,
      travelDist: 0,
      speedNorm: 0,
      currentSegmentIndex: 0,
    };
  }

  const runs = splitKeyframesIntoRuns(kfs);

  // Helper to compute exact tangent heading on a curve at arc-length `arc`
  const tangentAtArc = (samples: SmoothCurveSample[], arc: number, fallback: number): number => {
    const total = samples[samples.length - 1].arc;
    if (total <= 0.1) return fallback;
    const ds = Math.min(0.55, total * 0.05);
    const pBack = sampleCurveAtArc(samples, Math.max(0, arc - ds));
    const pFwd = sampleCurveAtArc(samples, Math.min(total, arc + ds));
    const dx = pFwd.x - pBack.x;
    const dy = pFwd.y - pBack.y;
    if (Math.hypot(dx, dy) < 1e-4) return fallback;
    return computeScreenHeadingDeg(dx, dy, aspectRatio);
  };

  // Pre-build curve samples for every moving run so pauses & start/end inherit exact tangents
  const runCurves = runs.map((run) => {
    if (run.isPause) return null;
    const pts = kfs.slice(run.startIdx, run.endIdx + 1);
    return buildRunCurveSamples(pts, run.startIdx, aspectRatio, 28);
  });

  // Before first keyframe: parked cleanly pointing down the initial curve tangent
  if (time <= kfs[0].time) {
    let startAngle = defaultAngle;
    for (let r = 0; r < runs.length; r++) {
      const curveData = runCurves[r];
      if (curveData && curveData.samples[curveData.samples.length - 1].arc > 0.1) {
        startAngle = tangentAtArc(curveData.samples, 0, defaultAngle);
        break;
      }
    }
    return {
      visible: true,
      x: kfs[0].x,
      y: kfs[0].y,
      angleDeg: startAngle,
      isMoving: false,
      isBraking: false,
      walkPhase: 0,
      travelDist: 0,
      speedNorm: 0,
      currentSegmentIndex: 0,
    };
  }

  let cumulativeDist = 0;
  let lastHeading = defaultAngle;

  for (let r = 0; r < runs.length; r++) {
    const run = runs[r];
    const startKf = kfs[run.startIdx];
    const endKf = kfs[run.endIdx];
    const curveData = runCurves[r];

    if (run.isPause || !curveData) {
      // If we haven't moved yet, align cleanly to the upcoming first moving run
      if (cumulativeDist === 0) {
        for (let nr = r + 1; nr < runs.length; nr++) {
          const nc = runCurves[nr];
          if (nc && nc.samples[nc.samples.length - 1].arc > 0.1) {
            lastHeading = tangentAtArc(nc.samples, 0, lastHeading);
            break;
          }
        }
      }

      if (time <= endKf.time) {
        return {
          visible: true,
          x: startKf.x,
          y: startKf.y,
          angleDeg: lastHeading,
          isMoving: false,
          isBraking: false,
          walkPhase: 0,
          travelDist: cumulativeDist,
          speedNorm: 0,
          currentSegmentIndex: run.startIdx,
        };
      }
      continue;
    }

    const { samples: curve, knotArcs } = curveData;
    const totalRunArc = curve[curve.length - 1].arc;
    const runEndHeading = tangentAtArc(curve, totalRunArc, lastHeading);

    if (time <= endKf.time) {
      const runDur = Math.max(0.001, endKf.time - startKf.time);
      const segCount = run.endIdx - run.startIdx;
      const avgSegDur = runDur / Math.max(1, segCount);
      const isLiveRecorded = segCount >= 4 && avgSegDur < 0.32;

      let targetArc: number;
      let instantPctPerSec: number;
      let isBraking = false;
      let runProgress = clamp((time - startKf.time) / runDur, 0, 1);

      if (isLiveRecorded) {
        // Dense touch-recorded drag: preserve user's exact live timing along the smoothed spline
        let segIdx = run.startIdx;
        while (segIdx < run.endIdx - 1 && time > kfs[segIdx + 1].time) {
          segIdx++;
        }
        const a = kfs[segIdx];
        const b = kfs[segIdx + 1];
        const segDur = Math.max(0.001, b.time - a.time);
        const segFrac = clamp((time - a.time) / segDur, 0, 1);
        const localSeg = segIdx - run.startIdx;
        const arcA = knotArcs[localSeg];
        const arcB = knotArcs[localSeg + 1];
        targetArc = arcA + (arcB - arcA) * segFrac;
        instantPctPerSec = Math.abs(arcB - arcA) / segDur;
        runProgress = totalRunArc > 0.01 ? targetArc / totalRunArc : 0;
      } else if (motionEase && motionEase !== 'power2.inOut') {
        const eased = clamp(evaluateGsapEase(motionEase, runProgress), 0, 1.08);
        const eps = 0.015;
        const eased2 = clamp(evaluateGsapEase(motionEase, clamp(runProgress + eps, 0, 1)), 0, 1.08);
        const velFactor = Math.abs(eased2 - eased) / eps;
        targetArc = clamp(eased, 0, 1) * totalRunArc;
        instantPctPerSec = (totalRunArc / runDur) * velFactor;
        isBraking = actor.kind === 'car' && runProgress >= 0.82 && runDur >= 0.8;
      } else {
        // Monotone C1 Cubic Hermite through every exact timed keyframe knot:
        // Zero-velocity start -> smooth C1 momentum through corners -> gentle braking into stop!
        const knotTimes = kfs.slice(run.startIdx, run.endIdx + 1).map((k) => k.time);
        const res = evalMonotoneHermiteArc(knotTimes, knotArcs, time);
        targetArc = res.arc;
        instantPctPerSec = res.vel;
        const avgVel = totalRunArc / runDur;
        isBraking =
          actor.kind === 'car' &&
          runDur >= 0.7 &&
          runProgress >= 0.78 &&
          runProgress < 0.995 &&
          res.vel < avgVel * 0.95;
      }

      const sample = sampleCurveAtArc(curve, targetArc);
      const isMoving = totalRunArc > 0.3 && runProgress > 0.002 && runProgress < 0.998;
      let heading = tangentAtArc(curve, targetArc, lastHeading);

      // Gentle steering lead-in ONLY if coming directly out of a parked pause with a slight heading difference
      if (cumulativeDist > 0 && runProgress < 0.14 && totalRunArc > 1) {
        const leadT = easeInOutCubic(runProgress / 0.14);
        heading = lerpAngleDeg(lastHeading, heading, leadT);
      }

      const movedDist = cumulativeDist + targetArc;
      const refMax = actor.kind === 'car' ? 14 : 4.2;
      const speedNorm = isMoving ? clamp(instantPctPerSec / refMax, 0.06, 1) : 0;

      return {
        visible: true,
        x: sample.x,
        y: sample.y,
        angleDeg: heading,
        isMoving,
        isBraking,
        // Synced human gait cadence (~2.4 rad per % canvas distance -> matches real stride length!)
        walkPhase: movedDist * 2.4,
        travelDist: movedDist,
        speedNorm,
        currentSegmentIndex: sample.segIdx,
      };
    }

    cumulativeDist += totalRunArc;
    lastHeading = runEndHeading;
  }

  const last = kfs[kfs.length - 1];
  return {
    visible: true,
    x: last.x,
    y: last.y,
    angleDeg: lastHeading,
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
