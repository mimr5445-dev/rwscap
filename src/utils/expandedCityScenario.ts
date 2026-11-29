import {
  ActorKeyframe,
  AudioClip,
  DEFAULT_ADJUSTMENTS,
  DEFAULT_CLIP_ANIMATION,
  DEFAULT_CLIP_TRANSFORM,
  ProjectState,
  SceneActor,
  StudioConfig,
  TextItem,
  VideoClip,
} from '../types/editor';
import { getExpandedCityRoundaboutNormRadius } from './roadPhysics';
import { clamp } from './time';

export const EXPANDED_CITY_DURATION_SEC = 120;

interface GridNode {
  x: number;
  y: number;
  /** Optional hold duration in seconds at this node (e.g. unloading / photography pause) */
  holdSec?: number;
}

/**
 * Exact 3×3 Isometric Metropolis Intersection & Gateway Coordinates
 * calibrated 1:1 with `public/scenes/expanded-city.jpg` (`1440×1080`, `4:3`).
 */
const N = {
  // 8 Ring & Downtown Crossroad Intersections
  NORTH_ARCH: { x: 50, y: 26 },
  NE_TOWER: { x: 68, y: 38 },
  EAST_GATE: { x: 86, y: 50 },
  SE_PLAZA: { x: 68, y: 62 },
  SOUTH_PLAZA: { x: 50, y: 74 },
  SW_MARKET: { x: 32, y: 62 },
  WEST_GATE: { x: 14, y: 50 },
  NW_STATION: { x: 32, y: 38 },

  // Outer Boulevard Gateways (strictly inside [4..96, 8..95] safe QA bounds & exact on 6 boulevards!)
  A1_NW_ENTRY: { x: 8, y: 22 },
  A1_SE_EXIT: { x: 92, y: 78 },
  B1_SW_ENTRY: { x: 8, y: 78 },
  B1_NE_EXIT: { x: 92, y: 22 },
  A2_NW_ENTRY: { x: 24.5, y: 9.0 },
  A2_SE_EXIT: { x: 94.5, y: 55.67 },
  A3_NW_ENTRY: { x: 5.5, y: 44.33 },
  A3_SE_EXIT: { x: 77.0, y: 92.0 },
  B2_SW_ENTRY: { x: 5.5, y: 55.67 },
  B2_NE_EXIT: { x: 75.5, y: 9.0 },
  B3_SW_ENTRY: { x: 23.0, y: 92.0 },
  B3_NE_EXIT: { x: 94.5, y: 44.33 },

  // Central Roundabout (50, 50) safe counter-clockwise orbital ring nodes (r = 5.05, 3.37)
  RB_NW: { x: 46.2, y: 47.5 },
  RB_W: { x: 44.9, y: 50.0 },
  RB_SW: { x: 46.2, y: 52.5 },
  RB_S: { x: 50.0, y: 53.4 },
  RB_SE: { x: 53.8, y: 52.5 },
  RB_E: { x: 55.1, y: 50.0 },
  RB_NE: { x: 53.8, y: 47.5 },
  RB_N: { x: 50.0, y: 46.6 },
} as const;

/**
 * Generates mathematically lane-locked keyframes along an ordered road polyline.
 * - Inserts corner-stabilizer points (`14%` & `86%` along each block) plus midpoints
 *   so the Centripetal Catmull-Rom spline NEVER overshoots onto sidewalks or curbs!
 * - Offsets straight segments cleanly into the right-hand lane (`±0.72%` vertical offset)
 *   while keeping roundabout curves cleanly centered on the orbital asphalt ring.
 * - Distributes timestamps proportionally by visual arc length (`4:3` aspect corrected)
 *   so vehicles glide at calm, natural, rock-steady urban speeds throughout all 120 seconds.
 */
function buildLaneLockedKeyframes(
  nodes: GridNode[],
  startTime: number,
  endTime: number,
  laneOffset = 0.72,
): ActorKeyframe[] {
  if (nodes.length < 2) {
    return [{ time: startTime, x: nodes[0]?.x ?? 50, y: nodes[0]?.y ?? 50 }];
  }

  const dense: GridNode[] = [];
  for (let i = 0; i < nodes.length - 1; i++) {
    const a = nodes[i];
    const b = nodes[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 0.01) continue;

    const isRoundaboutSeg =
      getExpandedCityRoundaboutNormRadius(a.x, a.y) <= 1.05 ||
      getExpandedCityRoundaboutNormRadius(b.x, b.y) <= 1.05;
    const shift = isRoundaboutSeg ? 0 : laneOffset;
    const yShift = Math.abs(dx) > 0.5 ? (dx > 0 ? shift : -shift) : 0;

    const pushPt = (t: number, holdSec?: number) => {
      const px = clamp(a.x + dx * t, 4.5, 95.5);
      const py = clamp(a.y + dy * t + yShift, 8.2, 94.2);
      const last = dense[dense.length - 1];
      if (last && Math.hypot(px - last.x, py - last.y) < 0.45 && !holdSec) return;
      dense.push({ x: Number(px.toFixed(2)), y: Number(py.toFixed(2)), holdSec });
    };

    if (i === 0) pushPt(0, a.holdSec);

    if (len > 9) {
      pushPt(0.14);
      pushPt(0.5);
      pushPt(0.86);
    } else if (len > 4.5) {
      pushPt(0.5);
    }
    pushPt(1, b.holdSec);
  }

  const aspectWH = 4 / 3;
  let totalDist = 0;
  let totalHold = 0;
  const segDists: number[] = [0];
  for (let i = 1; i < dense.length; i++) {
    const d = Math.hypot((dense[i].x - dense[i - 1].x) * aspectWH, dense[i].y - dense[i - 1].y);
    totalDist += d;
    segDists.push(d);
  }
  for (const pt of dense) {
    if (pt.holdSec && pt.holdSec > 0) totalHold += pt.holdSec;
  }

  const moveBudget = Math.max(1, endTime - startTime - totalHold);
  const keyframes: ActorKeyframe[] = [];
  let cursorTime = startTime;

  for (let i = 0; i < dense.length; i++) {
    if (i > 0 && totalDist > 0) {
      cursorTime += (segDists[i] / totalDist) * moveBudget;
    }
    const tRound = Number(clamp(cursorTime, startTime, endTime).toFixed(2));
    keyframes.push({ time: tRound, x: dense[i].x, y: dense[i].y });

    if (dense[i].holdSec && dense[i].holdSec! > 0) {
      cursorTime = Math.min(endTime, cursorTime + dense[i].holdSec!);
      const tHold = Number(cursorTime.toFixed(2));
      if (tHold > tRound + 0.05) {
        keyframes.push({
          time: tHold,
          x: dense[i].x,
          y: dense[i].y,
          actionLabel: 'توقف منظّم ومؤقت',
        });
      }
    }
  }

  return keyframes;
}

/**
 * Generates smooth pedestrian walkway keyframes along parks, terraces, and block sidewalks.
 */
function buildWalkwayKeyframes(
  nodes: GridNode[],
  startTime: number,
  endTime: number,
): ActorKeyframe[] {
  const aspectWH = 4 / 3;
  let totalDist = 0;
  let totalHold = 0;
  const segDists: number[] = [0];
  for (let i = 1; i < nodes.length; i++) {
    const d = Math.hypot((nodes[i].x - nodes[i - 1].x) * aspectWH, nodes[i].y - nodes[i - 1].y);
    totalDist += d;
    segDists.push(d);
  }
  for (const pt of nodes) {
    if (pt.holdSec && pt.holdSec > 0) totalHold += pt.holdSec;
  }

  const moveBudget = Math.max(1, endTime - startTime - totalHold);
  const keyframes: ActorKeyframe[] = [];
  let cursorTime = startTime;

  for (let i = 0; i < nodes.length; i++) {
    if (i > 0 && totalDist > 0) {
      cursorTime += (segDists[i] / totalDist) * moveBudget;
    }
    const tNow = Number(clamp(cursorTime, startTime, endTime).toFixed(2));
    keyframes.push({
      time: tNow,
      x: Number(nodes[i].x.toFixed(2)),
      y: Number(nodes[i].y.toFixed(2)),
    });

    if (nodes[i].holdSec && nodes[i].holdSec! > 0) {
      cursorTime = Math.min(endTime, cursorTime + nodes[i].holdSec!);
      const tHold = Number(cursorTime.toFixed(2));
      if (tHold > tNow + 0.05) {
        keyframes.push({
          time: tHold,
          x: Number(nodes[i].x.toFixed(2)),
          y: Number(nodes[i].y.toFixed(2)),
          actionLabel: 'وقفة تأمل على الممشى',
        });
      }
    }
  }

  return keyframes;
}

/** Builds a smooth procedural waveform array for synth audio clip rendering on the timeline */
function buildCalmWaveform(length: number, seedOffset: number): number[] {
  return Array.from({ length }, (_, i) => {
    const t = (i + seedOffset) / length;
    const val = 0.34 + 0.24 * Math.sin(t * Math.PI * 10) + 0.14 * Math.cos(t * Math.PI * 23);
    return Number(clamp(val, 0.14, 0.88).toFixed(2));
  });
}

export const EXPANDED_CITY_STUDIO_CONFIG: StudioConfig = {
  engine: '3d',
  cameraPreset: 'city-tour',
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

/**
 * Builds the complete organized cast of **16 living actors (10 vehicles + 6 pedestrians)**
 * choreographed smoothly across the full **2-minute (120.0s)** wide-city simulation!
 */
export function buildExpandedCityActors(): SceneActor[] {
  // 1. Desert Sedan — Full Counter-Clockwise Grand Ring Road Tour (2 continuous laps, 0 -> 120s)
  const ringCCW: GridNode[] = [
    N.NORTH_ARCH,
    N.NW_STATION,
    N.WEST_GATE,
    N.SW_MARKET,
    N.SOUTH_PLAZA,
    N.SE_PLAZA,
    N.EAST_GATE,
    N.NE_TOWER,
    N.NORTH_ARCH,
    N.NW_STATION,
    N.WEST_GATE,
    N.SW_MARKET,
    N.SOUTH_PLAZA,
    N.SE_PLAZA,
    N.EAST_GATE,
    N.NE_TOWER,
    N.NORTH_ARCH,
  ];

  // 2. Crimson Sedan — Grand Boulevard B1 (SW <-> NE) with graceful Central Roundabout orbit!
  const b1RoundaboutLoop: GridNode[] = [
    N.B1_SW_ENTRY,
    N.SW_MARKET,
    N.RB_SW,
    N.RB_S,
    N.RB_SE,
    N.RB_E,
    N.RB_NE,
    N.NE_TOWER,
    N.B1_NE_EXIT,
    N.NE_TOWER,
    N.RB_NE,
    N.RB_N,
    N.RB_NW,
    N.RB_W,
    N.RB_SW,
    N.SW_MARKET,
    N.B1_SW_ENTRY,
    N.SW_MARKET,
    N.RB_SW,
    N.RB_S,
    N.RB_SE,
    N.RB_E,
    N.RB_NE,
    N.NE_TOWER,
    N.B1_NE_EXIT,
  ];

  // 3. Silver Pickup — Grand Boulevard A1 (NW -> Roundabout -> SE -> East Loop -> NW)
  const a1GrandCruise: GridNode[] = [
    N.A1_NW_ENTRY,
    N.NW_STATION,
    N.RB_NW,
    N.RB_W,
    N.RB_SW,
    N.RB_S,
    N.RB_SE,
    N.SE_PLAZA,
    N.A1_SE_EXIT,
    N.SE_PLAZA,
    N.EAST_GATE,
    N.NE_TOWER,
    N.NORTH_ARCH,
    N.NW_STATION,
    N.RB_NW,
    N.RB_W,
    N.RB_SW,
    N.RB_S,
    N.RB_SE,
    N.SE_PLAZA,
    N.A1_SE_EXIT,
  ];

  // 4. City Police Cruiser — Downtown Patrol Weaving Through All 4 Core Districts & Roundabout
  const policePatrol: GridNode[] = [
    N.SE_PLAZA,
    N.EAST_GATE,
    N.NE_TOWER,
    N.RB_NE,
    N.RB_N,
    N.RB_NW,
    N.NW_STATION,
    N.WEST_GATE,
    N.SW_MARKET,
    N.RB_SW,
    N.RB_S,
    N.RB_SE,
    N.SE_PLAZA,
    N.SOUTH_PLAZA,
    N.SW_MARKET,
    N.WEST_GATE,
    N.NW_STATION,
    N.NORTH_ARCH,
    N.NE_TOWER,
    N.EAST_GATE,
    N.SE_PLAZA,
  ];

  // 5. Commercial Delivery Van — Northern Tech & Financial Towers Circuit (A2 -> B3 -> A3 -> B2)
  const vanCommercial: GridNode[] = [
    N.A2_NW_ENTRY,
    N.NORTH_ARCH,
    N.NE_TOWER,
    N.EAST_GATE,
    N.SE_PLAZA,
    N.SOUTH_PLAZA,
    N.SW_MARKET,
    N.WEST_GATE,
    { ...N.NW_STATION, holdSec: 3.5 },
    N.NORTH_ARCH,
    N.NE_TOWER,
    N.EAST_GATE,
    N.SE_PLAZA,
    N.SOUTH_PLAZA,
    N.SW_MARKET,
    N.WEST_GATE,
    N.NW_STATION,
    N.NORTH_ARCH,
  ];

  // 6. Heavy Logistics Truck — Clockwise Outer Supply Ring with Scheduled 4s Station Unload
  const truckLogistics: GridNode[] = [
    N.WEST_GATE,
    N.NW_STATION,
    N.NORTH_ARCH,
    N.NE_TOWER,
    N.EAST_GATE,
    N.SE_PLAZA,
    N.SOUTH_PLAZA,
    N.SW_MARKET,
    { ...N.WEST_GATE, holdSec: 4.0 },
    N.NW_STATION,
    N.NORTH_ARCH,
    N.NE_TOWER,
    N.EAST_GATE,
    N.SE_PLAZA,
    N.SOUTH_PLAZA,
  ];

  // 7. Sport Coupe — Southern Boulevard A3 & East Skyline B3 Express Loop
  const sportExpress: GridNode[] = [
    N.A3_NW_ENTRY,
    N.WEST_GATE,
    N.SW_MARKET,
    N.SOUTH_PLAZA,
    N.A3_SE_EXIT,
    N.SOUTH_PLAZA,
    N.SE_PLAZA,
    N.EAST_GATE,
    N.B3_NE_EXIT,
    N.EAST_GATE,
    N.NE_TOWER,
    N.NORTH_ARCH,
    N.NW_STATION,
    N.WEST_GATE,
    N.SW_MARKET,
    N.SOUTH_PLAZA,
    N.SE_PLAZA,
    N.EAST_GATE,
  ];

  // 8. White Commuter Sedan — Western Civic Ave B2 & Central Park North Shuttle
  const whiteCommuter: GridNode[] = [
    N.B2_SW_ENTRY,
    N.WEST_GATE,
    N.NW_STATION,
    N.NORTH_ARCH,
    N.B2_NE_EXIT,
    N.NORTH_ARCH,
    N.NE_TOWER,
    N.RB_NE,
    N.RB_N,
    N.RB_NW,
    N.NW_STATION,
    N.WEST_GATE,
    N.B2_SW_ENTRY,
    N.WEST_GATE,
    N.NW_STATION,
    N.NORTH_ARCH,
    N.B2_NE_EXIT,
  ];

  // 9. Executive SUV — Financial Towers & Northern Skyline Corridor
  const suvFinancial: GridNode[] = [
    N.B3_SW_ENTRY,
    N.SOUTH_PLAZA,
    N.SE_PLAZA,
    N.EAST_GATE,
    N.B3_NE_EXIT,
    N.EAST_GATE,
    N.NE_TOWER,
    N.A2_NW_ENTRY,
    N.NORTH_ARCH,
    N.NE_TOWER,
    N.EAST_GATE,
    N.SE_PLAZA,
    N.SOUTH_PLAZA,
    N.B3_SW_ENTRY,
  ];

  // 10. Agile Delivery Motorcycle — Inner Core Figure-8 Connecting Park, Market & Towers
  const motoCourier: GridNode[] = [
    N.NW_STATION,
    N.NORTH_ARCH,
    N.NE_TOWER,
    N.RB_NE,
    N.RB_E,
    N.RB_SE,
    N.SE_PLAZA,
    N.SOUTH_PLAZA,
    N.SW_MARKET,
    N.RB_SW,
    N.RB_W,
    N.RB_NW,
    N.NW_STATION,
    N.NORTH_ARCH,
    N.NE_TOWER,
    N.EAST_GATE,
    N.SE_PLAZA,
    N.RB_SE,
    N.RB_S,
    N.RB_SW,
    N.SW_MARKET,
    N.WEST_GATE,
    N.NW_STATION,
  ];

  const vehicles: SceneActor[] = [
    {
      id: 'city-sedan-ring',
      kind: 'car',
      modelId: 'sedan',
      name: 'سيدان صحراوية · الدائري المركزي',
      primaryColor: '#4A7FA7',
      accentColor: '#CFE4F2',
      scale: 0.56,
      speed: 7.2,
      appearTime: 0,
      soundId: 'engine_sedan',
      keyframes: buildLaneLockedKeyframes(ringCCW, 0, EXPANDED_CITY_DURATION_SEC, 0.72),
    },
    {
      id: 'city-crimson-b1',
      kind: 'car',
      modelId: 'sedan',
      name: 'سيدان قرمزية · جادة الدوار المركزية',
      primaryColor: '#C84B4B',
      accentColor: '#F3D2D2',
      scale: 0.56,
      speed: 7.4,
      appearTime: 0,
      soundId: 'engine_sedan',
      keyframes: buildLaneLockedKeyframes(b1RoundaboutLoop, 0, EXPANDED_CITY_DURATION_SEC, 0.75),
    },
    {
      id: 'city-pickup-a1',
      kind: 'car',
      modelId: 'pickup',
      name: 'بيك أب · الجادة الكبرى NW↔SE',
      primaryColor: '#5B7065',
      accentColor: '#D6DFD8',
      scale: 0.58,
      speed: 7.0,
      appearTime: 0,
      soundId: 'engine_pickup',
      keyframes: buildLaneLockedKeyframes(a1GrandCruise, 0, EXPANDED_CITY_DURATION_SEC, 0.75),
    },
    {
      id: 'city-police-patrol',
      kind: 'car',
      modelId: 'police',
      name: 'دورية شرطة المدينة · جولة الأحياء',
      primaryColor: '#1E293B',
      accentColor: '#38BDF8',
      scale: 0.56,
      speed: 7.5,
      appearTime: 0,
      soundId: 'siren_police',
      keyframes: buildLaneLockedKeyframes(policePatrol, 0, EXPANDED_CITY_DURATION_SEC, 0.7),
    },
    {
      id: 'city-van-commercial',
      kind: 'car',
      modelId: 'van',
      name: 'فان توصيل حضري · الحي التجاري',
      primaryColor: '#E8ECEF',
      accentColor: '#D97706',
      scale: 0.58,
      speed: 6.8,
      appearTime: 1.5,
      soundId: 'engine_van',
      keyframes: buildLaneLockedKeyframes(vanCommercial, 1.5, EXPANDED_CITY_DURATION_SEC, 0.74),
    },
    {
      id: 'city-truck-logistics',
      kind: 'car',
      modelId: 'truck',
      name: 'شاحنة إمداد · طريق الإمداد الدائري',
      primaryColor: '#B45309',
      accentColor: '#FDE68A',
      scale: 0.62,
      speed: 6.2,
      appearTime: 0,
      soundId: 'engine_truck',
      keyframes: buildLaneLockedKeyframes(truckLogistics, 0, EXPANDED_CITY_DURATION_SEC, 0.74),
    },
    {
      id: 'city-sport-boulevard',
      kind: 'car',
      modelId: 'sport',
      name: 'كوبيه رياضية · البوليفارد الجنوبي',
      primaryColor: '#D97706',
      accentColor: '#FEF3C7',
      scale: 0.54,
      speed: 8.2,
      appearTime: 2.0,
      soundId: 'engine_sport',
      keyframes: buildLaneLockedKeyframes(sportExpress, 2.0, EXPANDED_CITY_DURATION_SEC, 0.74),
    },
    {
      id: 'city-white-commuter',
      kind: 'car',
      modelId: 'sedan',
      name: 'سيدان بيضاء · الجادة الغربية',
      primaryColor: '#F1F5F9',
      accentColor: '#64748B',
      scale: 0.55,
      speed: 7.0,
      appearTime: 0.5,
      soundId: 'engine_sedan',
      keyframes: buildLaneLockedKeyframes(whiteCommuter, 0.5, EXPANDED_CITY_DURATION_SEC, 0.72),
    },
    {
      id: 'city-executive-suv',
      kind: 'car',
      modelId: 'suv',
      name: 'دفع رباعي · محور الأبراج المالية',
      primaryColor: '#374151',
      accentColor: '#9CA3AF',
      scale: 0.58,
      speed: 7.1,
      appearTime: 3.0,
      soundId: 'engine_suv',
      keyframes: buildLaneLockedKeyframes(suvFinancial, 3.0, EXPANDED_CITY_DURATION_SEC, 0.74),
    },
    {
      id: 'city-moto-courier',
      kind: 'car',
      modelId: 'moto',
      name: 'دراجة توصيل سريعة · وسط المدينة',
      primaryColor: '#0EA5E9',
      accentColor: '#E0F2FE',
      scale: 0.52,
      speed: 8.0,
      appearTime: 1.0,
      soundId: 'engine_moto',
      keyframes: buildLaneLockedKeyframes(motoCourier, 1.0, EXPANDED_CITY_DURATION_SEC, 0.68),
    },
  ];

  // =========================================================================
  // 6 ORGANIZED WALKING PEDESTRIANS (Central Park, Market, Towers, Courtyard)
  // Strictly on tiled park walkways & raised block sidewalks — NEVER in traffic!
  // =========================================================================

  const parkLoop1: GridNode[] = [
    { x: 44.6, y: 38.0 },
    { x: 50.0, y: 34.2 },
    { x: 55.4, y: 38.0, holdSec: 3.0 },
    { x: 50.0, y: 41.8 },
    { x: 44.6, y: 38.0 },
    { x: 50.0, y: 34.2, holdSec: 3.0 },
    { x: 55.4, y: 38.0 },
    { x: 50.0, y: 41.8 },
    { x: 44.6, y: 38.0 },
  ];

  const parkLoop2: GridNode[] = [
    { x: 55.2, y: 38.2 },
    { x: 50.0, y: 41.6, holdSec: 4.5 },
    { x: 44.8, y: 38.0 },
    { x: 50.0, y: 34.4, holdSec: 5.0 },
    { x: 55.2, y: 38.2 },
    { x: 50.0, y: 41.6, holdSec: 4.5 },
    { x: 44.8, y: 38.0 },
    { x: 50.0, y: 34.4 },
    { x: 55.2, y: 38.2 },
  ];

  const marketSidewalk: GridNode[] = [
    { x: 26.8, y: 50.0 },
    { x: 32.0, y: 46.4, holdSec: 3.5 },
    { x: 37.2, y: 50.0 },
    { x: 32.0, y: 53.6, holdSec: 3.0 },
    { x: 26.8, y: 50.0 },
    { x: 32.0, y: 46.4 },
    { x: 37.2, y: 50.0, holdSec: 3.0 },
    { x: 32.0, y: 53.6 },
    { x: 26.8, y: 50.0 },
  ];

  const towersSidewalk: GridNode[] = [
    { x: 62.6, y: 50.0 },
    { x: 68.0, y: 53.6 },
    { x: 73.4, y: 50.0, holdSec: 4.0 },
    { x: 68.0, y: 46.4 },
    { x: 62.6, y: 50.0, holdSec: 3.0 },
    { x: 68.0, y: 53.6 },
    { x: 73.4, y: 50.0 },
    { x: 68.0, y: 46.4, holdSec: 3.0 },
    { x: 62.6, y: 50.0 },
  ];

  const courtyardSidewalk: GridNode[] = [
    { x: 44.8, y: 62.0 },
    { x: 50.0, y: 65.6 },
    { x: 55.2, y: 62.0, holdSec: 3.5 },
    { x: 50.0, y: 58.4 },
    { x: 44.8, y: 62.0 },
    { x: 50.0, y: 65.6, holdSec: 3.5 },
    { x: 55.2, y: 62.0 },
    { x: 50.0, y: 58.4 },
    { x: 44.8, y: 62.0 },
  ];

  const culturalSidewalk: GridNode[] = [
    { x: 26.8, y: 26.0 },
    { x: 32.0, y: 29.5 },
    { x: 37.2, y: 26.0, holdSec: 3.5 },
    { x: 32.0, y: 22.5 },
    { x: 26.8, y: 26.0 },
    { x: 32.0, y: 29.5, holdSec: 3.5 },
    { x: 37.2, y: 26.0 },
    { x: 32.0, y: 22.5 },
    { x: 26.8, y: 26.0 },
  ];

  const people: SceneActor[] = [
    {
      id: 'city-walker-park-1',
      kind: 'person',
      modelId: 'explorer',
      name: 'متنزّه الحديقة المركزية',
      primaryColor: '#2563EB',
      accentColor: '#FDE68A',
      scale: 0.68,
      speed: 2.8,
      appearTime: 0,
      soundId: 'person_footsteps',
      keyframes: buildWalkwayKeyframes(parkLoop1, 0, EXPANDED_CITY_DURATION_SEC),
    },
    {
      id: 'city-walker-park-2',
      kind: 'person',
      modelId: 'photographer',
      name: 'مصوّر المدينة · الحديقة المركزية',
      primaryColor: '#0F766E',
      accentColor: '#F59E0B',
      scale: 0.7,
      speed: 2.6,
      appearTime: 0,
      soundId: 'person_camera',
      keyframes: buildWalkwayKeyframes(parkLoop2, 0, EXPANDED_CITY_DURATION_SEC),
    },
    {
      id: 'city-walker-market',
      kind: 'person',
      modelId: 'attendant',
      name: 'منسّق السوق والمحطة',
      primaryColor: '#D97706',
      accentColor: '#FEF3C7',
      scale: 0.68,
      speed: 2.7,
      appearTime: 0,
      soundId: 'person_service',
      keyframes: buildWalkwayKeyframes(marketSidewalk, 0, EXPANDED_CITY_DURATION_SEC),
    },
    {
      id: 'city-walker-towers',
      kind: 'person',
      modelId: 'traveler',
      name: 'مسافر الحي المالي والأبراج',
      primaryColor: '#4F46E5',
      accentColor: '#E0E7FF',
      scale: 0.68,
      speed: 2.7,
      appearTime: 0,
      soundId: 'person_footsteps',
      keyframes: buildWalkwayKeyframes(towersSidewalk, 0, EXPANDED_CITY_DURATION_SEC),
    },
    {
      id: 'city-walker-courtyard',
      kind: 'person',
      modelId: 'driver',
      name: 'ساكن الحي السكني',
      primaryColor: '#DC2626',
      accentColor: '#FEE2E2',
      scale: 0.68,
      speed: 2.7,
      appearTime: 0,
      soundId: 'person_footsteps',
      keyframes: buildWalkwayKeyframes(courtyardSidewalk, 0, EXPANDED_CITY_DURATION_SEC),
    },
    {
      id: 'city-walker-cultural',
      kind: 'person',
      modelId: 'biker',
      name: 'دليـل الحي الثقافي',
      primaryColor: '#0284C7',
      accentColor: '#BAE6FD',
      scale: 0.68,
      speed: 2.7,
      appearTime: 0,
      soundId: 'person_service',
      keyframes: buildWalkwayKeyframes(culturalSidewalk, 0, EXPANDED_CITY_DURATION_SEC),
    },
  ];

  return [...vehicles, ...people];
}

/** Builds the 6 synchronized 20-second Act Clips (`120.0s` total) for the Expanded City */
export function buildExpandedCityClips(prefix = 'city-act'): VideoClip[] {
  const actNames = [
    'الفصل ١ · شروق المدينة وبوابة الجادات',
    'الفصل ٢ · نبض الدوار المركزي',
    'الفصل ٣ · الحديقة المركزية وممشى المشاة',
    'الفصل ٤ · الحي المالي والأبراج الحديثة',
    'الفصل ٥ · حي المحطة والحي السكني',
    'الفصل ٦ · البانوراما المتكاملة (02:00)',
  ];

  return actNames.map((name, idx) => ({
    id: `${prefix}-${idx + 1}`,
    type: 'image',
    name,
    sourceStart: 0,
    duration: 20,
    maxDuration: 180,
    speed: 1,
    volume: 100,
    srcUrl: '/scenes/expanded-city.jpg',
    thumbnails: ['/scenes/expanded-city.jpg', '/scenes/expanded-city.jpg', '/scenes/expanded-city.jpg'],
    transform: { ...DEFAULT_CLIP_TRANSFORM },
    transitionOut: idx < actNames.length - 1 ? { id: 'dissolve', duration: 0.8 } : { id: 'none', duration: 0.6 },
    animation: { ...DEFAULT_CLIP_ANIMATION },
  }));
}

/** Builds 6 Arabic chapter titles synced cleanly to each 20-second Act */
export function buildExpandedCityTextItems(prefix = 'city-title'): TextItem[] {
  const titles: Array<{ text: string; startTime: number; duration: number; y: number }> = [
    { text: 'المدينة الواسعة · حركة مرورية ومشاة منظّمة (02:00)', startTime: 0.8, duration: 7.5, y: 88 },
    { text: 'الفصل ٢ · انسيابية الدوار المركزي بلا تصادم', startTime: 21.0, duration: 7.0, y: 88 },
    { text: 'الفصل ٣ · الحديقة المركزية وممرات المشاة الهادئة', startTime: 41.0, duration: 7.0, y: 88 },
    { text: 'الفصل ٤ · الحي المالي والأبراج الحديثة', startTime: 61.0, duration: 7.0, y: 88 },
    { text: 'الفصل ٥ · حي المحطة والسوق والحي السكني', startTime: 81.0, duration: 7.0, y: 88 },
    { text: 'بانوراما المدينة المتكاملة · 10 مركبات و6 مشاة بتناغم كامل', startTime: 101.0, duration: 15.0, y: 88 },
  ];

  return titles.map((item, idx) => ({
    id: `${prefix}-${idx + 1}`,
    text: item.text,
    startTime: item.startTime,
    duration: item.duration,
    x: 50,
    y: item.y,
    fontSize: idx === 0 ? 22 : 20,
    color: '#ffffff',
    bgColor: 'rgba(15,23,42,0.76)',
    stylePreset: 'box',
    animation: 'slide-up',
  }));
}

/** Builds a seamless 2-minute (`0..120s`) musical underscore with smooth mid-point crossfade & closing fade-out */
export function buildExpandedCityAudioClips(prefix = 'city-bgm'): AudioClip[] {
  return [
    {
      id: `${prefix}-part1`,
      name: 'صباح المدينة الهادئ (00:00 → 01:00)',
      startTime: 0,
      duration: 60,
      volume: 42,
      fadeIn: 1.5,
      fadeOut: 2.0,
      sourceType: 'synth',
      synthPreset: 'ambient',
      waveform: buildCalmWaveform(48, 0),
    },
    {
      id: `${prefix}-part2`,
      name: 'نبض المدينة السينمائي (01:00 → 02:00)',
      startTime: 60,
      duration: 60,
      volume: 44,
      fadeIn: 2.0,
      fadeOut: 3.0,
      sourceType: 'synth',
      synthPreset: 'cinematic',
      waveform: buildCalmWaveform(48, 17),
    },
  ];
}

/** Constructs a ready-to-play 2-Minute (`120.0s`) Wide-City `ProjectState` */
export function createExpandedCityProjectState(): ProjectState {
  return {
    clips: buildExpandedCityClips(),
    audioClips: buildExpandedCityAudioClips(),
    textItems: buildExpandedCityTextItems(),
    stickers: [],
    overlays: [],
    sceneActors: buildExpandedCityActors(),
    studioConfig: { ...EXPANDED_CITY_STUDIO_CONFIG },
    mutedMain: false,
    coverTime: 12,
    aspectRatio: '4:3',
    background: { mode: 'color', value: '#111622', blurAmount: 0 },
    filter: { id: 'original', intensity: 100 },
    adjustments: { ...DEFAULT_ADJUSTMENTS, contrast: 3, saturation: 5, temperature: 4, vignette: 6 },
  };
}
