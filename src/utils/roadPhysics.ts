import { ActorKind, AspectRatioId, SceneActor, SceneBackdropId } from '../types/editor';
import { clamp } from './time';

/**
 * Exact pixel-calibrated road, lane, fuel-apron & sidewalk geometry for
 * `public/scenes/desert-station.jpg` (`736×981`, aspect `3:4`).
 *
 * Measured directly from full-resolution asphalt edges:
 *   x = 61.14% -> top curb 71.46%, center 75.79%, bot curb 80.12%
 *   x = 86.96% -> top curb 83.59%, center 88.08%, bot curb 92.56%
 *
 * Highway centerline equation in canvas-% coordinates:
 *   y_center(x) = 46.69 + 0.476 * x
 */
export const HIGHWAY_INTERCEPT_Y = 46.69;
export const HIGHWAY_SLOPE = 0.476;

/** Exact half-width of visible grey asphalt in % of canvas height */
export const HIGHWAY_ASPHALT_HALF_Y = 4.25;

/**
 * Safe vehicle-center half-band inside the highway so tires NEVER touch or climb
 * onto either the lower or upper sidewalk/curb (`الرصيف`).
 */
export const HIGHWAY_SAFE_VEHICLE_HALF_Y = 2.15;

/** Two-way highway lane offsets relative to centerline */
export const LANE_SE_OFFSET_Y = 1.12; // lower lane heading down-right (SE →) — matches original static car!
export const LANE_NW_OFFSET_Y = -1.12; // upper lane heading up-left (NW ←)

export interface Point2D {
  x: number;
  y: number;
}

/**
 * Curved paved gas station forecourt apron branching cleanly off the upper highway curb
 * between x ≈ 15% and x ≈ 57% (verified against `/tmp/station_apron_zoom.png`).
 * Vehicles may smoothly drive in/out through this polygon while respecting the surrounding
 * raised sidewalk (`الرصيف`) and fuel-pump islands.
 */
export const STATION_APRON_POLYGON: Point2D[] = [
  { x: 16, y: 52.0 },
  { x: 25, y: 50.2 },
  { x: 34, y: 49.6 },
  { x: 44, y: 49.6 },
  { x: 52.5, y: 50.8 },
  { x: 56.5, y: 53.5 },
  { x: 54.0, y: 58.2 },
  { x: 49.8, y: 63.0 },
  { x: 54.5, y: 69.8 },
  { x: 48.0, y: 69.5 },
  { x: 15.0, y: 54.0 },
];

/** Solid fuel-pump concrete islands & canopy pillars (keep-out obstacles for vehicles) */
export const FUEL_PUMP_OBSTACLES: Array<{ cx: number; cy: number; rx: number; ry: number }> = [
  { cx: 34.8, cy: 52.7, rx: 2.3, ry: 1.7 },
  { cx: 45.4, cy: 50.8, rx: 2.3, ry: 1.6 },
];

/** Solid gas station convenience store building footprint (keep-out for both cars & people) */
export const STORE_BUILDING_OBSTACLE = {
  minX: 46.5,
  maxX: 64.5,
  minY: 40.0,
  maxY: 49.2,
};

/** Exact Y centerline of the main desert highway at normalized horizontal coordinate `x` (0..100) */
export function getHighwayCenterY(x: number): number {
  return HIGHWAY_INTERCEPT_Y + HIGHWAY_SLOPE * x;
}

/** Upper & lower curb Y coordinates at `x` (0..100) */
export function getHighwayCurbs(x: number): {
  topCurbY: number;
  bottomCurbY: number;
  safeTopY: number;
  safeBottomY: number;
  laneNwY: number;
  laneSeY: number;
} {
  const c = getHighwayCenterY(x);
  return {
    topCurbY: c - HIGHWAY_ASPHALT_HALF_Y,
    bottomCurbY: c + HIGHWAY_ASPHALT_HALF_Y,
    safeTopY: c - HIGHWAY_SAFE_VEHICLE_HALF_Y,
    safeBottomY: c + HIGHWAY_SAFE_VEHICLE_HALF_Y,
    laneNwY: c + LANE_NW_OFFSET_Y,
    laneSeY: c + LANE_SE_OFFSET_Y,
  };
}

/** Classic ray-casting point-in-polygon check */
export function isPointInPolygon(px: number, py: number, poly: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersects =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

/** Closest point on segment AB to P */
function closestPointOnSegment(p: Point2D, a: Point2D, b: Point2D): Point2D {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 1e-9) return { x: a.x, y: a.y };
  const t = clamp(((p.x - a.x) * abx + (p.y - a.y) * aby) / lenSq, 0, 1);
  return { x: a.x + abx * t, y: a.y + aby * t };
}

function isInsideFuelIsland(x: number, y: number): boolean {
  return FUEL_PUMP_OBSTACLES.some((obs) => {
    const nx = (x - obs.cx) / obs.rx;
    const ny = (y - obs.cy) / obs.ry;
    return nx * nx + ny * ny < 1;
  });
}

function pushOutOfFuelIslands(x: number, y: number): Point2D {
  let cx = x;
  let cy = y;
  for (const obs of FUEL_PUMP_OBSTACLES) {
    const dx = cx - obs.cx;
    const dy = cy - obs.cy;
    const nx = dx / obs.rx;
    const ny = dy / obs.ry;
    const d2 = nx * nx + ny * ny;
    if (d2 < 1) {
      // Push smoothly downward toward the open refueling lane beside the pump
      const dist = Math.max(0.05, Math.sqrt(d2));
      const scale = 1.08 / dist;
      cx = obs.cx + (dx === 0 ? 0.4 : dx) * scale;
      cy = obs.cy + (dy === 0 ? obs.ry * 1.15 : dy) * scale;
    }
  }
  return { x: cx, y: cy };
}

// =========================================================================
// MULTI-SCENE PIXEL-CALIBRATED ROAD PROFILES (Night Farm, Country Chapel,
// Smart Campus 3D, Highway Convoy)
// =========================================================================

/** Night Farm (`night-farm.jpg`, 736x981): diagonal road + farm driveway */
export function getNightFarmRoadCenterY(x: number): number {
  return 32.02 + 0.4681 * x;
}
const NIGHT_FARM_DRIVEWAY: Point2D[] = [
  { x: 40, y: 50.8 },
  { x: 48, y: 47.6 },
  { x: 56, y: 44.0 },
];

/** Country Chapel (`country-chapel.jpg`, 736x981): 4-way crossroads + chapel parking */
export function getChapelRoadAY(x: number): number {
  return 56.62 + 0.3602 * x; // NW <-> SE main road
}
export function getChapelRoadBY(x: number): number {
  return 100.75 - 0.4352 * x; // SW <-> NE crossroad intersecting Road A at (55.5, 76.6)
}
const CHAPEL_PARKING_POLYGON: Point2D[] = [
  { x: 33, y: 61.8 },
  { x: 45, y: 60.2 },
  { x: 54, y: 64.0 },
  { x: 50, y: 67.5 },
  { x: 35, y: 65.5 },
];

/** Smart Campus 3D (`smart-campus-3d.jpg`, 736x552): lower campus boulevard + right perimeter avenue */
function getSmartCampusRoadAY(x: number): number {
  return 85.2 - 0.19 * x; // foreground avenue SW -> E
}
function getSmartCampusRoadBY(x: number): number {
  return 36.5 + 0.48 * x; // right perimeter avenue
}

/** Highway Convoy (`highway-convoy.jpg`, 736x521): 5 parallel isometric highway lanes at slope -0.46 */
export const CONVOY_LANE_INTERCEPTS = [28, 46, 64, 82, 100];
export const CONVOY_ROAD_SLOPE = -0.46;

/**
 * Expanded Wide City (`expanded-city.jpg`, 1440×1080, 4:3):
 * Exact 3×3 isometric metropolis grid with 6 interconnected boulevards (`slope = ±2/3`)
 * plus a central monument roundabout at `(50, 50)`.
 */
export const EXPANDED_CITY_SLOPE = 2 / 3;
export const EXPANDED_CITY_ROADS: ReadonlyArray<{
  id: 'A1' | 'A2' | 'A3' | 'B1' | 'B2' | 'B3';
  slope: number;
  intercept: number;
  minX: number;
  maxX: number;
  name: string;
}> = [
  { id: 'A1', slope: EXPANDED_CITY_SLOPE, intercept: 50 / 3, minX: 3, maxX: 97, name: 'الجادة الرئيسية الكبرى' },
  { id: 'A2', slope: EXPANDED_CITY_SLOPE, intercept: -22 / 3, minX: 14, maxX: 97, name: 'جادة الأبراج الشمالية' },
  { id: 'A3', slope: EXPANDED_CITY_SLOPE, intercept: 122 / 3, minX: 3, maxX: 86, name: 'جادة الحديقة الجنوبية' },
  { id: 'B1', slope: -EXPANDED_CITY_SLOPE, intercept: 250 / 3, minX: 3, maxX: 97, name: 'جادة الشرق والغرب المركزية' },
  { id: 'B2', slope: -EXPANDED_CITY_SLOPE, intercept: 178 / 3, minX: 3, maxX: 86, name: 'جادة المحطة والسوق' },
  { id: 'B3', slope: -EXPANDED_CITY_SLOPE, intercept: 322 / 3, minX: 14, maxX: 97, name: 'جادة الحي المالي' },
];

export function getExpandedCityRoundaboutNormRadius(x: number, y: number): number {
  return Math.hypot((x - 50) / 6.94, (y - 50) / 4.63);
}

function projectToLineSegmentX(
  x: number,
  y: number,
  slope: number,
  intercept: number,
  minX: number,
  maxX: number,
): Point2D {
  const denom = 1 + slope * slope;
  const px = clamp((x + slope * (y - intercept)) / denom, minX, maxX);
  const py = clamp(slope * px + intercept, 6, 94);
  return { x: Number(px.toFixed(2)), y: Number(py.toFixed(2)) };
}

/** Returns true iff `(x, y)` is strictly on drivable asphalt for the active scene and NOT on sidewalks/fields/buildings */
export function isPointOnDrivableRoad(
  x: number,
  y: number,
  sceneId: SceneBackdropId = 'desert-station',
): boolean {
  if (sceneId === 'night-farm') {
    if (x < 4 || x > 96 || y < 28 || y > 86) return false;
    const roadY = getNightFarmRoadCenterY(x);
    if (Math.abs(y - roadY) <= 1.65) return true;
    // Farm driveway segments
    for (let i = 0; i < NIGHT_FARM_DRIVEWAY.length - 1; i++) {
      const proj = closestPointOnSegment({ x, y }, NIGHT_FARM_DRIVEWAY[i], NIGHT_FARM_DRIVEWAY[i + 1]);
      if (Math.hypot(x - proj.x, y - proj.y) <= 1.8) return true;
    }
    return false;
  }

  if (sceneId === 'country-chapel') {
    if (x < 4 || x > 96 || y < 52 || y > 96) return false;
    if (Math.abs(y - getChapelRoadAY(x)) <= 1.75) return true;
    if (x >= 16 && x <= 96 && Math.abs(y - getChapelRoadBY(x)) <= 1.85) return true;
    if (isPointInPolygon(x, y, CHAPEL_PARKING_POLYGON)) return true;
    return false;
  }

  if (sceneId === 'smart-campus-3d') {
    if (x < 12 || x > 92 || y < 50 || y > 88) return false;
    if (x >= 16 && x <= 90 && Math.abs(y - getSmartCampusRoadAY(x)) <= 2.8) return true;
    if (x >= 56 && x <= 90 && Math.abs(y - getSmartCampusRoadBY(x)) <= 2.8) return true;
    return false;
  }

  if (sceneId === 'highway-convoy') {
    if (x < 4 || x > 96 || y < 6 || y > 94) return false;
    return CONVOY_LANE_INTERCEPTS.some(
      (b) => Math.abs(y - (b + CONVOY_ROAD_SLOPE * x)) <= 3.6,
    );
  }

  if (sceneId === 'expanded-city') {
    if (x < 2.5 || x > 97.5 || y < 3 || y > 97) return false;
    // Never enter the raised central fountain monument island at (50, 50)
    const rRb = getExpandedCityRoundaboutNormRadius(x, y);
    if (rRb < 0.48) return false;
    // Smoothly drivable around the central roundabout asphalt ring
    if (rRb <= 1.03) return true;
    // Or strictly inside any of the 6 calibrated boulevards
    return EXPANDED_CITY_ROADS.some(
      (rd) => x >= rd.minX && x <= rd.maxX && Math.abs(y - (rd.intercept + rd.slope * x)) <= 2.45,
    );
  }

  // Default: Desert Station (`desert-station.jpg`)
  if (x < 3 || x > 97 || y < 35 || y > 96) return false;
  if (isInsideFuelIsland(x, y)) return false;

  const curbs = getHighwayCurbs(x);
  if (y >= curbs.safeTopY && y <= curbs.safeBottomY) {
    return true;
  }

  if (isPointInPolygon(x, y, STATION_APRON_POLYGON)) {
    return true;
  }

  return false;
}

export type RoadZoneId = 'highway-se' | 'highway-nw' | 'station-apron';

export interface ConstrainedRoadResult {
  x: number;
  y: number;
  /** True when the requested point hit a sidewalk/curb/sand and was projected back onto legal asphalt */
  clamped: boolean;
  zone: RoadZoneId;
}

/**
 * Projects any tap/drag target for a vehicle strictly inside the legal asphalt road or
 * driveway for the active scene — GUARANTEEING vehicles NEVER climb onto sidewalks (`الرصيف`),
 * desert sand, farm fields, fuel pump pillars, or buildings!
 */
export function constrainVehicleToRoad(
  rawX: number,
  rawY: number,
  preferredDirection?: 'se' | 'nw',
  sceneId: SceneBackdropId = 'desert-station',
): ConstrainedRoadResult {
  if (sceneId === 'night-farm') {
    const x = clamp(rawX, 5, 95);
    const y = clamp(rawY, 30, 84);
    if (isPointOnDrivableRoad(x, y, 'night-farm')) {
      const onDriveway = Math.abs(y - getNightFarmRoadCenterY(x)) > 1.65;
      return {
        x: Number(x.toFixed(2)),
        y: Number(y.toFixed(2)),
        clamped: false,
        zone: onDriveway ? 'station-apron' : preferredDirection === 'nw' ? 'highway-nw' : 'highway-se',
      };
    }
    const roadProj = projectToLineSegmentX(x, y, 0.4681, 32.02, 6, 94);
    const laneOffset = preferredDirection === 'nw' ? -0.45 : 0.45;
    const roadPt = { x: roadProj.x, y: Number((roadProj.y + laneOffset).toFixed(2)) };
    let bestPt = roadPt;
    let bestDist = Math.hypot(x - roadPt.x, y - roadPt.y);
    let zone: RoadZoneId = preferredDirection === 'nw' ? 'highway-nw' : 'highway-se';

    for (let i = 0; i < NIGHT_FARM_DRIVEWAY.length - 1; i++) {
      const cand = closestPointOnSegment({ x, y }, NIGHT_FARM_DRIVEWAY[i], NIGHT_FARM_DRIVEWAY[i + 1]);
      const d = Math.hypot(x - cand.x, y - cand.y);
      if (d < bestDist) {
        bestDist = d;
        bestPt = { x: Number(cand.x.toFixed(2)), y: Number(cand.y.toFixed(2)) };
        zone = 'station-apron';
      }
    }
    return { x: bestPt.x, y: bestPt.y, clamped: true, zone };
  }

  if (sceneId === 'country-chapel') {
    const x = clamp(rawX, 5, 95);
    const y = clamp(rawY, 54, 95);
    if (isPointOnDrivableRoad(x, y, 'country-chapel')) {
      const inPark = isPointInPolygon(x, y, CHAPEL_PARKING_POLYGON);
      return {
        x: Number(x.toFixed(2)),
        y: Number(y.toFixed(2)),
        clamped: false,
        zone: inPark ? 'station-apron' : preferredDirection === 'nw' ? 'highway-nw' : 'highway-se',
      };
    }
    const pA = projectToLineSegmentX(x, y, 0.3602, 56.62, 6, 94);
    const pB = projectToLineSegmentX(x, y, -0.4352, 100.75, 18, 94);
    const dA = Math.hypot(x - pA.x, y - pA.y);
    const dB = Math.hypot(x - pB.x, y - pB.y);
    let best = dA <= dB ? pA : pB;
    let bestD = Math.min(dA, dB);
    let zone: RoadZoneId = dA <= dB ? 'highway-se' : 'highway-nw';

    // Also allow chapel parking bay if user tapped right inside the church yard
    const parkPt = { x: 43, y: 63.6 };
    const dPark = Math.hypot(x - parkPt.x, y - parkPt.y);
    if (dPark < bestD && y < getChapelRoadAY(x) - 3) {
      best = parkPt;
      zone = 'station-apron';
    }
    return { x: best.x, y: best.y, clamped: true, zone };
  }

  if (sceneId === 'smart-campus-3d') {
    const x = clamp(rawX, 14, 90);
    const y = clamp(rawY, 52, 86);
    if (isPointOnDrivableRoad(x, y, 'smart-campus-3d')) {
      return { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)), clamped: false, zone: 'highway-se' };
    }
    const pA = projectToLineSegmentX(x, y, -0.19, 85.2, 18, 88);
    const pB = projectToLineSegmentX(x, y, 0.48, 36.5, 58, 88);
    const best = Math.hypot(x - pA.x, y - pA.y) <= Math.hypot(x - pB.x, y - pB.y) ? pA : pB;
    return { x: best.x, y: best.y, clamped: true, zone: 'highway-se' };
  }

  if (sceneId === 'highway-convoy') {
    const x = clamp(rawX, 6, 94);
    const y = clamp(rawY, 8, 92);
    let bestPt: Point2D = { x, y };
    let bestDist = Infinity;
    for (const b of CONVOY_LANE_INTERCEPTS) {
      const cand = projectToLineSegmentX(x, y, CONVOY_ROAD_SLOPE, b, 6, 94);
      const d = Math.hypot(x - cand.x, y - cand.y);
      if (d < bestDist) {
        bestDist = d;
        bestPt = cand;
      }
    }
    return {
      x: bestPt.x,
      y: bestPt.y,
      clamped: bestDist > 3.6,
      zone: 'highway-se',
    };
  }

  if (sceneId === 'expanded-city') {
    const x = clamp(rawX, 4, 96);
    const y = clamp(rawY, 5, 95);
    const rRb = getExpandedCityRoundaboutNormRadius(x, y);
    // If inside central monument island, push smoothly out onto the roundabout asphalt ring
    if (rRb < 0.48) {
      const ang = Math.atan2((y - 50) / 4.63, (x - 50) / 6.94);
      const rx = Number((50 + Math.cos(ang) * 5.0).toFixed(2));
      const ry = Number((50 + Math.sin(ang) * 3.33).toFixed(2));
      return { x: rx, y: ry, clamped: true, zone: 'station-apron' };
    }
    if (isPointOnDrivableRoad(x, y, 'expanded-city')) {
      return {
        x: Number(x.toFixed(2)),
        y: Number(y.toFixed(2)),
        clamped: false,
        zone: rRb <= 1.03 ? 'station-apron' : preferredDirection === 'nw' ? 'highway-nw' : 'highway-se',
      };
    }
    // Project to the nearest of the 6 boulevards and place cleanly in directional lane
    let bestPt: Point2D = { x: 50, y: 53.3 };
    let bestDist = Infinity;
    let bestZone: RoadZoneId = preferredDirection === 'nw' ? 'highway-nw' : 'highway-se';
    for (const rd of EXPANDED_CITY_ROADS) {
      const cand = projectToLineSegmentX(x, y, rd.slope, rd.intercept, rd.minX + 1, rd.maxX - 1);
      const laneShift = preferredDirection === 'nw' ? -0.95 : 0.95;
      const shiftedY = clamp(cand.y + laneShift, 5, 95);
      // Skip points landing inside the central monument island
      if (getExpandedCityRoundaboutNormRadius(cand.x, shiftedY) < 0.48) continue;
      const d = Math.hypot(x - cand.x, y - shiftedY);
      if (d < bestDist) {
        bestDist = d;
        bestPt = { x: Number(cand.x.toFixed(2)), y: Number(shiftedY.toFixed(2)) };
        bestZone = rd.slope > 0 ? 'highway-se' : 'highway-nw';
      }
    }
    return { x: bestPt.x, y: bestPt.y, clamped: true, zone: bestZone };
  }

  // Default: Desert Station (`desert-station.jpg`)
  const x = clamp(rawX, 5, 95);
  const y = clamp(rawY, 36, 95);

  // 1. Check if already cleanly on the highway safe lane band
  const curbs = getHighwayCurbs(x);
  if (y >= curbs.safeTopY && y <= curbs.safeBottomY && !isInsideFuelIsland(x, y)) {
    const isLower = y >= getHighwayCenterY(x);
    return {
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2)),
      clamped: false,
      zone: isLower ? 'highway-se' : 'highway-nw',
    };
  }

  // 2. Check if cleanly inside the curved gas-station fuel apron
  if (isPointInPolygon(x, y, STATION_APRON_POLYGON)) {
    const pushed = pushOutOfFuelIslands(x, y);
    const wasPushed = Math.hypot(pushed.x - x, pushed.y - y) > 0.05;
    const fx = Number(clamp(pushed.x, 15, 58).toFixed(2));
    const fy = Number(clamp(pushed.y, 49.5, 70).toFixed(2));
    if (isPointOnDrivableRoad(fx, fy)) {
      return { x: fx, y: fy, clamped: wasPushed, zone: 'station-apron' };
    }
    return { x: 40, y: 56.2, clamped: true, zone: 'station-apron' };
  }

  // 3. Otherwise the point hit the sidewalk/curb/sand/building! Project to nearest legal road or apron point.
  // Candidate A: perpendicular projection onto highway centerline, then nudged into safe lane inside the curb!
  // Line: y = m*x + b -> perpendicular closest point on highway axis:
  const m = HIGHWAY_SLOPE;
  const b = HIGHWAY_INTERCEPT_Y;
  const projX = clamp((x + m * (y - b)) / (1 + m * m), 6, 94);
  const projCurbs = getHighwayCurbs(projX);
  let hwyY: number;
  let hwyZone: RoadZoneId;
  if (preferredDirection === 'se') {
    hwyY = projCurbs.laneSeY;
    hwyZone = 'highway-se';
  } else if (preferredDirection === 'nw') {
    hwyY = projCurbs.laneNwY;
    hwyZone = 'highway-nw';
  } else if (y >= getHighwayCenterY(projX)) {
    // Tapped below the highway (lower curb/sidewalk) -> snap neatly into lower SE lane!
    hwyY = projCurbs.laneSeY;
    hwyZone = 'highway-se';
  } else {
    // Tapped above the highway -> snap neatly into upper NW lane!
    hwyY = projCurbs.laneNwY;
    hwyZone = 'highway-nw';
  }
  const distHwy = Math.hypot(x - projX, y - hwyY);

  // Candidate B: closest interior point on the curved station apron (only if user tapped near station upper area)
  let bestApron: Point2D = { x: 42, y: 55.5 };
  let distApron = Infinity;
  if (x >= 14 && x <= 68 && y <= getHighwayCenterY(x) - 1) {
    const p: Point2D = { x, y };
    for (let i = 0; i < STATION_APRON_POLYGON.length; i++) {
      const a = STATION_APRON_POLYGON[i];
      const bPt = STATION_APRON_POLYGON[(i + 1) % STATION_APRON_POLYGON.length];
      const cand = closestPointOnSegment(p, a, bPt);
      const d = Math.hypot(cand.x - x, cand.y - y);
      if (d < distApron) {
        distApron = d;
        // Pull 0.9% inward toward apron centroid (42, 56) so tires stay clear of the station sidewalk curb!
        const toCenterX = 42 - cand.x;
        const toCenterY = 56 - cand.y;
        const clen = Math.max(1, Math.hypot(toCenterX, toCenterY));
        bestApron = pushOutOfFuelIslands(
          cand.x + (toCenterX / clen) * 0.9,
          cand.y + (toCenterY / clen) * 0.9,
        );
      }
    }
  }

  if (distApron < distHwy && y < getHighwayCenterY(x) - 3) {
    const ax = Number(clamp(bestApron.x, 16, 56).toFixed(2));
    const ay = Number(clamp(bestApron.y, 50.2, 68.5).toFixed(2));
    if (isPointOnDrivableRoad(ax, ay)) {
      return { x: ax, y: ay, clamped: true, zone: 'station-apron' };
    }
    // Guaranteed clean apron bay beside fuel canopy if edge nudge grazed a pump pillar
    return { x: 40, y: 56.2, clamped: true, zone: 'station-apron' };
  }

  return {
    x: Number(projX.toFixed(2)),
    y: Number(clamp(hwyY, 45, 94.5).toFixed(2)),
    clamped: true,
    zone: hwyZone,
  };
}

/**
 * Constrains a person so they walk naturally on sidewalks, station plaza, or safe station apron
 * while NEVER passing through solid store building walls or standing in active fast lanes outside the station.
 */
export function constrainPersonToWalkway(
  rawX: number,
  rawY: number,
  sceneId: SceneBackdropId = 'desert-station',
): {
  x: number;
  y: number;
  clamped: boolean;
} {
  if (sceneId === 'expanded-city') {
    let x = clamp(rawX, 6, 94);
    let y = clamp(rawY, 8, 92);
    let clamped = false;
    // Keep pedestrians out of the Central Park water fountain basin at (50, 38)
    const rParkPool = Math.hypot((x - 50) / 2.2, (y - 38) / 1.45);
    if (rParkPool < 1) {
      const ang = Math.atan2((y - 38) / 1.45, (x - 50) / 2.2);
      x = 50 + Math.cos(ang) * 2.6;
      y = 38 + Math.sin(ang) * 1.75;
      clamped = true;
    }
    // Keep pedestrians out of the Central Roundabout fountain & live traffic ring (50, 50)
    if (getExpandedCityRoundaboutNormRadius(x, y) < 1.05) {
      x = 50;
      y = 43.2; // Safe South Central Park plaza terrace!
      clamped = true;
    }
    return { x: Number(clamp(x, 6, 94).toFixed(2)), y: Number(clamp(y, 8, 92).toFixed(2)), clamped };
  }

  if (sceneId !== 'desert-station') {
    const x = clamp(rawX, 6, 94);
    const y = clamp(rawY, 10, 94);
    return { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)), clamped: false };
  }

  let x = clamp(rawX, 6, 94);
  let y = clamp(rawY, 34, 94);
  let clamped = false;

  // Keep people out of the solid convenience store building footprint
  const sb = STORE_BUILDING_OBSTACLE;
  if (x >= sb.minX && x <= sb.maxX && y >= sb.minY && y <= sb.maxY) {
    // Push cleanly onto the storefront concrete sidewalk right in front of the store door!
    y = sb.maxY + 1.4;
    clamped = true;
  }

  // Keep people out of the solid fuel pump pillars
  if (isInsideFuelIsland(x, y)) {
    const pushed = pushOutOfFuelIslands(x, y);
    x = pushed.x;
    y = pushed.y;
    clamped = true;
  }

  // If tapped directly onto active open highway asphalt (away from the station plaza),
  // gently snap the pedestrian to the nearest roadside sidewalk shoulder (`الرصيف`)!
  const curbs = getHighwayCurbs(x);
  if (y > curbs.topCurbY + 0.5 && y < curbs.bottomCurbY - 0.5 && (x < 24 || x > 56)) {
    const mid = getHighwayCenterY(x);
    y = y >= mid ? curbs.bottomCurbY + 1.3 : curbs.topCurbY - 1.3;
    clamped = true;
  }

  return {
    x: Number(clamp(x, 6, 94).toFixed(2)),
    y: Number(clamp(y, 34, 95).toFixed(2)),
    clamped,
  };
}

/**
 * Converts a movement vector `(dxPct, dyPct)` in canvas-% coordinates into TRUE visual screen angle
 * (degrees) accounting for aspect ratio!
 * On `3:4` Desert Station canvas, highway slope `dy%/dx% = 0.476` yields `atan2(0.476*4, 1*3) = +32.4°`,
 * matching the EXACT angle of the road lines and the original background car!
 */
export function computeScreenHeadingDeg(
  dxPct: number,
  dyPct: number,
  aspectRatio: AspectRatioId = '3:4',
): number {
  const aspectWH =
    aspectRatio === '3:4'
      ? 3 / 4
      : aspectRatio === '9:16'
        ? 9 / 16
        : aspectRatio === '1:1'
          ? 1
          : aspectRatio === '4:3'
            ? 4 / 3
            : aspectRatio === '2.35:1'
              ? 2.35
              : 16 / 9;
  const vx = dxPct * aspectWH;
  const vy = dyPct;
  return (Math.atan2(vy, vx) * 180) / Math.PI;
}

/** True aspect-corrected distance so highway diagonal speed feels constant and physical */
export function computeVisualDistance(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  aspectRatio: AspectRatioId = '3:4',
): number {
  const aspectWH = aspectRatio === '3:4' ? 0.75 : aspectRatio === '9:16' ? 0.5625 : 1;
  return Math.hypot((bx - ax) * aspectWH, by - ay);
}

/** Shortest-arc angular interpolation (degrees) so vehicles turn corners smoothly without snapping */
export function lerpAngleDeg(fromDeg: number, toDeg: number, t: number): number {
  let diff = ((toDeg - fromDeg + 540) % 360) - 180;
  if (diff < -180) diff += 360;
  return fromDeg + diff * clamp(t, 0, 1);
}

/**
 * Builds a natural, curb-safe route of waypoints from `start` to `target`:
 * - Highway-to-Highway: snaps into the right-hand directional lane (`SE →` or `NW ←`) so cars
 *   travel cleanly along the road line without crossing curbs!
 * - Highway ↔ Station Apron: inserts a smooth driveway curve turn-in / merge waypoint so vehicles
 *   never cut straight across the raised station sidewalk!
 */
export function buildNaturalRoadRoute(
  start: Point2D,
  rawTarget: Point2D,
  kind: ActorKind,
  sceneId: SceneBackdropId = 'desert-station',
): { points: Point2D[]; clamped: boolean; zoneLabel: string } {
  if (kind === 'prop') {
    const px = Number(clamp(rawTarget.x, 5, 95).toFixed(2));
    const py = Number(clamp(rawTarget.y, 8, 94).toFixed(2));
    return {
      points: [{ x: px, y: py }],
      clamped: false,
      zoneLabel: 'موضع العنصر في المشهد',
    };
  }

  if (kind === 'person') {
    const safeTarget = constrainPersonToWalkway(rawTarget.x, rawTarget.y, sceneId);
    return {
      points: [{ x: safeTarget.x, y: safeTarget.y }],
      clamped: safeTarget.clamped,
      zoneLabel: describeRoadZone(safeTarget.x, safeTarget.y, 'person', sceneId),
    };
  }

  const movingRight = rawTarget.x >= start.x;
  const startInfo = constrainVehicleToRoad(start.x, start.y, undefined, sceneId);
  const targetInfo = constrainVehicleToRoad(
    rawTarget.x,
    rawTarget.y,
    movingRight ? 'se' : 'nw',
    sceneId,
  );

  // Non-desert scenes use their own calibrated road/crossroads geometry
  if (sceneId !== 'desert-station') {
    const pts: Point2D[] = [];
    // Country chapel 4-way crossroads: if switching between Road A and Crossroad B, route smoothly through intersection (55.5, 76.6)!
    if (sceneId === 'country-chapel' && startInfo.zone !== targetInfo.zone && startInfo.zone !== 'station-apron' && targetInfo.zone !== 'station-apron') {
      const ix = { x: 55.5, y: 76.6 };
      if (Math.hypot(ix.x - start.x, ix.y - start.y) > 4 && Math.hypot(ix.x - targetInfo.x, ix.y - targetInfo.y) > 4) {
        pts.push(ix);
      }
    }
    // Night farm driveway turn-in at (41, 51.2)
    if (sceneId === 'night-farm' && startInfo.zone !== targetInfo.zone) {
      const entry = { x: 41, y: 51.2 };
      if (Math.hypot(entry.x - start.x, entry.y - start.y) > 4) {
        pts.push(entry);
      }
    }
    pts.push({ x: targetInfo.x, y: targetInfo.y });
    return {
      points: pts,
      clamped: targetInfo.clamped,
      zoneLabel: describeRoadZone(targetInfo.x, targetInfo.y, 'car', sceneId),
    };
  }

  const waypoints: Point2D[] = [];

  // Highway -> Station Apron: graceful curved turn-in matching a real car's turning radius!
  if (startInfo.zone !== 'station-apron' && targetInfo.zone === 'station-apron') {
    if (start.x < 36) {
      // Approach along SE lane to driveway mouth, then arc gently up into the fuel bay
      const mouthX = clamp(Math.max(start.x + 8, 24), 22, 30);
      const mouthY = Number(getHighwayCurbs(mouthX).laneSeY.toFixed(2));
      if (Math.hypot(mouthX - start.x, mouthY - start.y) > 5) {
        waypoints.push({ x: Number(mouthX.toFixed(2)), y: mouthY });
      }
      waypoints.push({ x: 33.5, y: 57.8 });
    } else {
      // Approaching from right/east side: curve cleanly through east driveway mouth
      waypoints.push({ x: 51.0, y: 63.4 });
      waypoints.push({ x: 47.5, y: 57.6 });
    }
    waypoints.push({ x: targetInfo.x, y: targetInfo.y });
  }
  // Station Apron -> Highway: roll smoothly forward through the paved driveway exit & merge into lane!
  else if (startInfo.zone === 'station-apron' && targetInfo.zone !== 'station-apron') {
    if (targetInfo.x >= 44) {
      waypoints.push({ x: 49.0, y: 61.8 });
      const mergeX = clamp(Math.min(targetInfo.x - 6, 58), 53, 62);
      const mergeY = Number(getHighwayCurbs(mergeX).laneSeY.toFixed(2));
      if (Math.hypot(targetInfo.x - mergeX, targetInfo.y - mergeY) > 5) {
        waypoints.push({ x: Number(mergeX.toFixed(2)), y: mergeY });
      }
    } else {
      waypoints.push({ x: 27.5, y: 56.2 });
    }
    waypoints.push({ x: targetInfo.x, y: targetInfo.y });
  }
  // Highway -> Highway: align strictly to the directional lane centerline!
  else if (startInfo.zone !== 'station-apron' && targetInfo.zone !== 'station-apron') {
    const laneY = movingRight
      ? getHighwayCurbs(targetInfo.x).laneSeY
      : getHighwayCurbs(targetInfo.x).laneNwY;
    waypoints.push({
      x: targetInfo.x,
      y: Number(laneY.toFixed(2)),
    });
  } else {
    // Apron -> Apron
    waypoints.push({ x: targetInfo.x, y: targetInfo.y });
  }

  return {
    points: waypoints,
    clamped: targetInfo.clamped,
    zoneLabel: describeRoadZone(targetInfo.x, targetInfo.y, 'car', sceneId),
  };
}

export function describeRoadZone(
  x: number,
  y: number,
  kind: ActorKind,
  sceneId: SceneBackdropId = 'desert-station',
): string {
  if (kind === 'prop') return 'موقع مبنى/عنصر في المشهد';
  if (sceneId === 'night-farm') {
    return y < getNightFarmRoadCenterY(x) - 2 ? 'ممر المزرعة الليلية' : 'طريق المزرعة الريفي';
  }
  if (sceneId === 'country-chapel') {
    if (isPointInPolygon(x, y, CHAPEL_PARKING_POLYGON)) return 'ساحة وقوف الكنيسة';
    if (Math.abs(x - 55.5) < 6 && Math.abs(y - 76.6) < 6) return 'تقاطع الطرق الأربعة';
    return 'الطريق الريفي';
  }
  if (sceneId === 'smart-campus-3d') return 'جادة المجمّع الذكي 3D';
  if (sceneId === 'highway-convoy') return 'مسار موكب الطريق السريع';
  if (sceneId === 'expanded-city') {
    if (getExpandedCityRoundaboutNormRadius(x, y) <= 1.05) return 'الدوار المركزي والنصب الحضري';
    if (Math.hypot((x - 50) / 10, (y - 38) / 7) <= 1) return 'الحديقة المركزية وممشى المشاة';
    if (Math.hypot((x - 68) / 10, (y - 50) / 7) <= 1) return 'الحي المالي والأبراج الحديثة';
    if (Math.hypot((x - 32) / 10, (y - 50) / 7) <= 1) return 'حي المحطة والسوق القديم';
    if (Math.hypot((x - 50) / 10, (y - 62) / 7) <= 1) return 'الحي السكني والساحات';
    if (kind === 'person') return 'رصيف وممشى المدينة الواسعة';
    return 'شبكة جادات المدينة الواسعة';
  }

  if (x >= 31 && x <= 53 && y >= 49 && y <= 59) return 'ساحة مضخات الوقود';
  if (x >= 46 && x <= 68 && y >= 39 && y <= 53) return 'رصيف متجر المحطة';
  if (x >= 16 && x <= 30 && y >= 36 && y <= 52) return 'مدخل لوحة المحطة';
  const curbs = getHighwayCurbs(x);
  if (y >= curbs.topCurbY - 1 && y <= curbs.bottomCurbY + 1) {
    if (kind === 'person') return 'رصيف الطريق السريع';
    return y >= getHighwayCenterY(x) ? 'المسار السفلي (الطريق السريع)' : 'المسار العلوي (الطريق السريع)';
  }
  return kind === 'person' ? 'رصيف المحطة' : 'الطريق السريع';
}

/** Curated default spawn coordinates calibrated for every scene & asset kind */
export function getDefaultSpawnForScene(
  kind: ActorKind,
  index: number,
  sceneId: SceneBackdropId = 'desert-station',
): Point2D {
  if (kind === 'prop') {
    const propSpots: Record<SceneBackdropId, Point2D[]> = {
      'desert-station': [
        { x: 22, y: 34 },
        { x: 74, y: 48 },
        { x: 18, y: 72 },
        { x: 64, y: 66 },
      ],
      'night-farm': [
        { x: 70, y: 52 },
        { x: 26, y: 56 },
        { x: 32, y: 38 },
        { x: 76, y: 74 },
      ],
      'country-chapel': [
        { x: 26, y: 48 },
        { x: 74, y: 50 },
        { x: 30, y: 80 },
        { x: 72, y: 76 },
      ],
      'smart-campus-3d': [
        { x: 26, y: 64 },
        { x: 74, y: 64 },
        { x: 48, y: 74 },
        { x: 60, y: 48 },
      ],
      'highway-convoy': [
        { x: 18, y: 24 },
        { x: 80, y: 74 },
        { x: 24, y: 76 },
        { x: 78, y: 24 },
      ],
      'expanded-city': [
        { x: 50, y: 38 },
        { x: 68, y: 50 },
        { x: 32, y: 50 },
        { x: 50, y: 62 },
      ],
    };
    const arr = propSpots[sceneId];
    return arr[index % arr.length];
  }

  if (sceneId === 'expanded-city') {
    if (kind === 'car') {
      const spots: Point2D[] = [
        { x: 32, y: 38 },
        { x: 68, y: 38 },
        { x: 68, y: 62 },
        { x: 32, y: 62 },
        { x: 50, y: 26 },
        { x: 50, y: 74 },
      ];
      return spots[index % spots.length];
    }
    const p: Point2D[] = [
      { x: 46.5, y: 38.0 },
      { x: 53.5, y: 38.0 },
      { x: 32.0, y: 45.2 },
      { x: 68.0, y: 54.8 },
      { x: 50.0, y: 57.5 },
    ];
    return p[index % p.length];
  }

  if (sceneId === 'night-farm') {
    if (kind === 'car') {
      const xs = [18, 74, 48, 30];
      const sx = xs[index % xs.length];
      return { x: sx, y: Number(getNightFarmRoadCenterY(sx).toFixed(2)) };
    }
    const p = [
      { x: 52, y: 44 },
      { x: 45, y: 46 },
      { x: 58, y: 46 },
    ];
    return p[index % p.length];
  }

  if (sceneId === 'country-chapel') {
    if (kind === 'car') {
      const spots: Point2D[] = [
        { x: 18, y: Number(getChapelRoadAY(18).toFixed(2)) },
        { x: 80, y: Number(getChapelRoadBY(80).toFixed(2)) },
        { x: 43, y: 63.6 },
        { x: 78, y: Number(getChapelRoadAY(78).toFixed(2)) },
      ];
      return spots[index % spots.length];
    }
    const p = [
      { x: 55, y: 62 },
      { x: 48, y: 60 },
      { x: 62, y: 65 },
    ];
    return p[index % p.length];
  }

  if (sceneId === 'smart-campus-3d') {
    if (kind === 'car') {
      const xs = [26, 68, 46, 80];
      const sx = xs[index % xs.length];
      return { x: sx, y: Number(getSmartCampusRoadAY(sx).toFixed(2)) };
    }
    return { x: 44 + (index % 3) * 8, y: 66 };
  }

  if (sceneId === 'highway-convoy') {
    if (kind === 'car') {
      const spots: Point2D[] = [
        { x: 28, y: Number((64 + CONVOY_ROAD_SLOPE * 28).toFixed(2)) },
        { x: 54, y: Number((64 + CONVOY_ROAD_SLOPE * 54).toFixed(2)) },
        { x: 34, y: Number((82 + CONVOY_ROAD_SLOPE * 34).toFixed(2)) },
        { x: 62, y: Number((46 + CONVOY_ROAD_SLOPE * 62).toFixed(2)) },
      ];
      return spots[index % spots.length];
    }
    const p = [
      { x: 42, y: 54 },
      { x: 58, y: 42 },
      { x: 26, y: 66 },
    ];
    return p[index % p.length];
  }

  // Default: Desert Station
  if (kind === 'car') {
    const se = (x: number) => Number(getHighwayCurbs(x).laneSeY.toFixed(2));
    const nw = (x: number) => Number(getHighwayCurbs(x).laneNwY.toFixed(2));
    const spots: Point2D[] = [
      { x: 14, y: se(14) },
      { x: 82, y: nw(82) },
      { x: 40, y: 56.2 },
      { x: 24, y: se(24) },
    ];
    return spots[index % spots.length];
  }
  const spots: Point2D[] = [
    { x: 56, y: 50.8 },
    { x: 47, y: 53.6 },
    { x: 60, y: 52.6 },
    { x: 30, y: 46.5 },
  ];
  return spots[index % spots.length];
}

/**
 * Evaluates real-time vehicle-to-vehicle traffic spacing along the same highway lane.
 * Returns a map of `actorId -> { yieldFactor (0..1), isYielding: boolean }` so trailing cars
 * smoothly brake and keep realistic following distance instead of colliding through the car ahead!
 */
export function computeTrafficYieldMap(
  poses: Array<{ actor: SceneActor; x: number; y: number; angleDeg: number; isMoving: boolean }>,
): Map<string, { yieldFactor: number; isYielding: boolean }> {
  const result = new Map<string, { yieldFactor: number; isYielding: boolean }>();
  const cars = poses.filter((p) => p.actor.kind === 'car');

  for (const a of cars) {
    let minYield = 1;
    let yielding = false;
    const radA = (a.angleDeg * Math.PI) / 180;
    const fx = Math.cos(radA);
    const fy = Math.sin(radA);

    for (const b of cars) {
      if (a.actor.id === b.actor.id) continue;
      // Check if heading roughly the same direction (within 45°)
      let angDiff = Math.abs(((a.angleDeg - b.angleDeg + 540) % 360) - 180);
      if (angDiff > 180) angDiff = 360 - angDiff;
      if (angDiff > 45) continue;

      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const forwardDist = dx * fx + dy * fy;
      const lateralDist = Math.abs(-dx * fy + dy * fx);

      // Car B is directly ahead in the same lane within safe following gap (~11% canvas)
      if (forwardDist > 1.5 && forwardDist < 12.0 && lateralDist < 3.4) {
        const factor = clamp((forwardDist - 5.2) / 6.8, 0.08, 1);
        if (factor < minYield) {
          minYield = factor;
          yielding = factor < 0.85;
        }
      }
    }

    result.set(a.actor.id, { yieldFactor: minYield, isYielding: yielding });
  }

  return result;
}
