import { describe, expect, it } from 'vitest';
import rawLibrary from '../../../public/manifest/vehicles-people-library.json';
import {
  ACTOR_SOUND_PROFILES,
  createLibraryAsset,
  deleteLibraryAsset,
  exportAssetLibraryJson,
  getDefaultAssetLibrary,
  importAssetLibraryJson,
} from '../assetLibrary';
import { instantiateProductionTemplate } from '../productionManifest';
import {
  buildNaturalRoadRoute,
  computeScreenHeadingDeg,
  computeTrafficYieldMap,
  constrainPersonToWalkway,
  constrainVehicleToRoad,
  getHighwayCurbs,
  isPointOnDrivableRoad,
  STORE_BUILDING_OBSTACLE,
} from '../roadPhysics';
import {
  addActorTapWaypoint,
  createActorFromLibraryAsset,
  createActorFromVault,
  evaluateActorAtTime,
} from '../sceneActors';
import { AUTO_DIRECTOR_SCENARIOS } from '../studioEngine';

describe('Vehicles, People & Paired Sounds Library (CRUD + JSON Catalog)', () => {
  it('loads valid public/manifest/vehicles-people-library.json with paired sounds & natural speeds', () => {
    expect(rawLibrary.schemaVersion).toBe('1.0.0');
    expect(rawLibrary.vehicles.length).toBeGreaterThanOrEqual(8);
    expect(rawLibrary.people.length).toBeGreaterThanOrEqual(6);

    const soundIds = new Set(ACTOR_SOUND_PROFILES.map((s) => s.id));
    for (const v of rawLibrary.vehicles) {
      expect(soundIds.has(v.soundId as typeof ACTOR_SOUND_PROFILES[number]['id'])).toBe(true);
      // Natural vehicle speed (not flying icon)
      expect(v.defaultSpeed).toBeGreaterThanOrEqual(5);
      expect(v.defaultSpeed).toBeLessThanOrEqual(13);
    }
    for (const p of rawLibrary.people) {
      expect(soundIds.has(p.soundId as typeof ACTOR_SOUND_PROFILES[number]['id'])).toBe(true);
      // Natural calm walking speed
      expect(p.defaultSpeed).toBeGreaterThanOrEqual(2);
      expect(p.defaultSpeed).toBeLessThanOrEqual(4);
    }
  });

  it('creates custom vehicles/people, deletes assets, and round-trips through JSON cleanly', () => {
    const base = getDefaultAssetLibrary();
    const initialCarCount = base.vehicles.length;

    const created = createLibraryAsset(base, {
      kind: 'car',
      name: 'صهريج وقود صحراوي',
      subtitle: 'شاحنة تزويد مخصصة',
      modelId: 'truck',
      primaryColor: '#D6B88E',
      accentColor: '#A94D42',
      defaultSpeed: 6.2,
      defaultScale: 1.15,
      soundId: 'engine_truck',
    });

    expect(created.error).toBeNull();
    expect(created.asset).not.toBeNull();
    expect(created.library.vehicles.length).toBe(initialCarCount + 1);
    expect(created.asset?.soundId).toBe('engine_truck');

    // Spawning the newly created custom asset preserves its color, speed & sound
    const spawned = createActorFromLibraryAsset(created.asset!, 0);
    expect(spawned.name).toBe('صهريج وقود صحراوي');
    expect(spawned.soundId).toBe('engine_truck');
    expect(isPointOnDrivableRoad(spawned.keyframes[0].x, spawned.keyframes[0].y)).toBe(true);

    // Export -> Import round-trip
    const json = exportAssetLibraryJson(created.library);
    const imported = importAssetLibraryJson(json);
    expect(imported.error).toBeNull();
    expect(imported.library?.vehicles.some((v) => v.name === 'صهريج وقود صحراوي')).toBe(true);

    // Delete newly created custom asset cleanly
    const afterDelete = deleteLibraryAsset(created.library, created.asset!.id);
    expect(afterDelete.removed?.id).toBe(created.asset!.id);
    expect(afterDelete.library.vehicles.length).toBe(initialCarCount);
  });
});

describe('Desert Station Road, Lane, Curb & Natural Motion Physics', () => {
  it('strictly prevents vehicles from ever climbing onto lower or upper sidewalks/curbs', () => {
    // Taps far below highway (lower sidewalk/desert) and above highway (upper sidewalk/building/sky)
    const illegalSidewalkPoints: Array<[number, number]> = [
      [20, 78],
      [50, 88],
      [75, 96],
      [15, 28],
      [55, 38],
      [85, 62],
      [34.8, 52.7], // directly on left fuel pump island
    ];

    for (const [tx, ty] of illegalSidewalkPoints) {
      const constrained = constrainVehicleToRoad(tx, ty);
      expect(constrained.clamped).toBe(true);
      expect(isPointOnDrivableRoad(constrained.x, constrained.y)).toBe(true);
    }
  });

  it('keeps pedestrians outside the solid store building footprint and open fast highway lanes', () => {
    const insideStore = constrainPersonToWalkway(55, 44);
    expect(insideStore.clamped).toBe(true);
    expect(insideStore.y).toBeGreaterThan(STORE_BUILDING_OBSTACLE.maxY);

    const openHighway = constrainPersonToWalkway(80, getHighwayCurbs(80).laneSeY);
    expect(openHighway.clamped).toBe(true);
    // Snapped cleanly onto roadside sidewalk outside asphalt curb
    expect(openHighway.y).toBeGreaterThan(getHighwayCurbs(80).bottomCurbY);
  });

  it('aligns highway vehicles to the exact ~32.4 deg isometric street angle matching the original static car', () => {
    const angle = computeScreenHeadingDeg(10, 4.76, '3:4');
    expect(angle).toBeGreaterThan(31.5);
    expect(angle).toBeLessThan(33.5);
  });

  it('routes vehicles smoothly with natural travel duration and curved station driveway entry', () => {
    const se10 = getHighwayCurbs(10).laneSeY;
    const sedan = createActorFromVault('car', 'sedan', 0, { x: 10, y: se10 });

    // Tap across the highway onto the lower sidewalk -> clamped into SE lane, natural calm travel time (>= 5.5s)
    const trip = addActorTapWaypoint(sedan, 0, 84, 93, 18, true);
    expect(trip.clampedToRoad).toBe(true);
    expect(trip.arrivalTime).toBeGreaterThanOrEqual(5.5);
    const dest = trip.actor.keyframes[trip.actor.keyframes.length - 1];
    expect(isPointOnDrivableRoad(dest.x, dest.y)).toBe(true);

    // Braking activates smoothly near end of stop-to-stop segment
    const nearEndPose = evaluateActorAtTime(trip.actor, trip.arrivalTime * 0.85);
    expect(nearEndPose.isBraking).toBe(true);

    // Highway -> Station Apron automatically adds curved driveway intermediate point
    const turnIn = buildNaturalRoadRoute({ x: 12, y: getHighwayCurbs(12).laneSeY }, { x: 40, y: 56.2 }, 'car');
    expect(turnIn.points.length).toBe(2);
    for (const pt of turnIn.points) {
      expect(isPointOnDrivableRoad(pt.x, pt.y)).toBe(true);
    }
  });

  it('triggers vehicle-to-vehicle lane yielding when a trailing car approaches a leading car', () => {
    const se = (x: number) => getHighwayCurbs(x).laneSeY;
    const lead = createActorFromVault('car', 'sedan', 0, { x: 48, y: se(48) }, 'car-lead');
    const tail = createActorFromVault('car', 'pickup', 0, { x: 41, y: se(41) }, 'car-tail');

    const yieldMap = computeTrafficYieldMap([
      { actor: lead, x: 48, y: se(48), angleDeg: 32.4, isMoving: true },
      { actor: tail, x: 41, y: se(41), angleDeg: 32.4, isMoving: true },
    ]);

    expect(yieldMap.get('car-tail')?.isYielding).toBe(true);
    expect(yieldMap.get('car-lead')?.isYielding).toBe(false);
  });

  it('keeps all vehicles across Auto Director scenarios & Reference Scene strictly on drivable asphalt', () => {
    for (const sc of AUTO_DIRECTOR_SCENARIOS) {
      const built = sc.build();
      for (const actor of built.actors) {
        if (actor.kind !== 'car') continue;
        for (const kf of actor.keyframes) {
          expect(
            isPointOnDrivableRoad(kf.x, kf.y),
            `Scenario ${sc.id} car ${actor.id} keyframe (${kf.x}, ${kf.y}) left road!`,
          ).toBe(true);
        }
      }
    }

    const ref = instantiateProductionTemplate('desert-station-reference');
    for (const actor of ref.projectSlice.sceneActors ?? []) {
      if (actor.kind !== 'car') continue;
      for (const kf of actor.keyframes) {
        expect(isPointOnDrivableRoad(kf.x, kf.y)).toBe(true);
      }
    }
  });
});
