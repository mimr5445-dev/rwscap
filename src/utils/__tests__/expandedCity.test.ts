import { describe, expect, it } from 'vitest';
import {
  buildExpandedCityActors,
  createExpandedCityProjectState,
  EXPANDED_CITY_DURATION_SEC,
} from '../expandedCityScenario';
import {
  constrainPersonToWalkway,
  constrainVehicleToRoad,
  getExpandedCityRoundaboutNormRadius,
  isPointOnDrivableRoad,
} from '../roadPhysics';
import { evaluateActorAtTime } from '../sceneActors';
import {
  buildStoryboardBeats,
  instantiateProductionTemplate,
  runVideoDirectorAudit,
} from '../productionManifest';
import { evaluateStudioCameraAtTime } from '../studioEngine';
import { detectSceneBackdropId, SCENE_CATALOG } from '../sceneCatalog';

describe('Expanded Wide City 2-Minute (120s) Organized Scenario', () => {
  it('registers expanded-city scene #6 in SCENE_CATALOG with 4:3 geometry', () => {
    const scene = SCENE_CATALOG.find((s) => s.id === 'expanded-city');
    expect(scene).toBeDefined();
    expect(scene?.aspectRatio).toBe('4:3');
    expect(scene?.imageUrl).toBe('/scenes/expanded-city.jpg');
    expect(detectSceneBackdropId('/scenes/expanded-city.jpg')).toBe('expanded-city');
  });

  it('builds an exact 120.0-second 6-act project with 10 organized vehicles, 6 pedestrians, titles & 2-min music', () => {
    const project = createExpandedCityProjectState();
    const totalDuration = project.clips.reduce((acc, c) => acc + c.duration, 0);

    expect(totalDuration).toBe(EXPANDED_CITY_DURATION_SEC);
    expect(totalDuration).toBe(120);
    expect(project.clips.length).toBe(6);
    expect(project.aspectRatio).toBe('4:3');

    const actors = project.sceneActors ?? [];
    const vehicles = actors.filter((a) => a.kind === 'car');
    const people = actors.filter((a) => a.kind === 'person');
    expect(vehicles.length).toBe(10);
    expect(people.length).toBe(6);

    expect(project.textItems.length).toBe(6);
    expect(project.audioClips.length).toBe(2);
    const audioSpan = project.audioClips.reduce((acc, a) => acc + a.duration, 0);
    expect(audioSpan).toBe(120);
  });

  it('keeps ALL 10 vehicles 100% inside drivable asphalt and outside the roundabout monument across ALL 120 seconds', () => {
    const actors = buildExpandedCityActors();
    const vehicles = actors.filter((a) => a.kind === 'car');
    const violations: string[] = [];

    for (const car of vehicles) {
      for (let t = car.appearTime; t <= EXPANDED_CITY_DURATION_SEC; t += 0.5) {
        const pose = evaluateActorAtTime(car, t, 'power2.inOut', '4:3');
        if (!pose.visible) continue;
        const onRoad = isPointOnDrivableRoad(pose.x, pose.y, 'expanded-city');
        const rRb = getExpandedCityRoundaboutNormRadius(pose.x, pose.y);
        if (!onRoad || rRb < 0.48) {
          violations.push(
            `${car.id} @ t=${t.toFixed(1)}s -> (${pose.x.toFixed(2)}, ${pose.y.toFixed(2)}), rRb=${rRb.toFixed(2)}`,
          );
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('keeps ALL 6 pedestrians strictly outside the Central Park water basin and live roundabout across ALL 120 seconds', () => {
    const actors = buildExpandedCityActors();
    const people = actors.filter((a) => a.kind === 'person');
    const violations: string[] = [];

    for (const person of people) {
      for (let t = 0; t <= EXPANDED_CITY_DURATION_SEC; t += 0.5) {
        const pose = evaluateActorAtTime(person, t, 'power2.inOut', '4:3');
        if (!pose.visible) continue;
        const rParkPool = Math.hypot((pose.x - 50) / 2.2, (pose.y - 38) / 1.45);
        const rRb = getExpandedCityRoundaboutNormRadius(pose.x, pose.y);
        if (rParkPool < 1.0 || rRb < 1.02) {
          violations.push(
            `${person.id} @ t=${t.toFixed(1)}s -> (${pose.x.toFixed(2)}, ${pose.y.toFixed(2)})`,
          );
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('maintains active vehicle and pedestrian choreography across all 6 acts (00:00 -> 02:00)', () => {
    const actors = buildExpandedCityActors();
    const checkpoints = [5, 25, 45, 65, 85, 105, 118];

    for (const t of checkpoints) {
      let movingCars = 0;
      let movingPeople = 0;
      for (const a of actors) {
        const pose = evaluateActorAtTime(a, t, 'power2.inOut', '4:3');
        if (!pose.visible || !pose.isMoving) continue;
        if (a.kind === 'car') movingCars++;
        if (a.kind === 'person') movingPeople++;
      }
      expect(movingCars).toBeGreaterThanOrEqual(8);
      expect(movingPeople).toBeGreaterThanOrEqual(4);
    }
  });

  it('enforces road & walkway constraints cleanly on manual taps for expanded-city', () => {
    // Tapping right on the Central Roundabout fountain island must snap onto drivable roundabout asphalt
    const snappedCar = constrainVehicleToRoad(50, 50, 'se', 'expanded-city');
    expect(snappedCar.clamped).toBe(true);
    expect(isPointOnDrivableRoad(snappedCar.x, snappedCar.y, 'expanded-city')).toBe(true);

    // Tapping a pedestrian inside the Central Park fountain basin must push onto the dry park walkway
    const snappedPerson = constrainPersonToWalkway(50, 38, 'expanded-city');
    expect(snappedPerson.clamped).toBe(true);
    expect(Math.hypot((snappedPerson.x - 50) / 2.2, (snappedPerson.y - 38) / 1.45)).toBeGreaterThanOrEqual(1);
  });

  it('animates the 6-act GSAP city-tour camera smoothly from 0s to 120s and ends on full 1.0x panorama', () => {
    const project = createExpandedCityProjectState();
    const actors = project.sceneActors ?? [];

    let prev = evaluateStudioCameraAtTime(project.studioConfig, actors, null, 0, 120);
    for (let t = 2; t <= 120; t += 2) {
      const cur = evaluateStudioCameraAtTime(project.studioConfig, actors, null, t, 120);
      expect(cur.zoom).toBeGreaterThanOrEqual(1.0);
      expect(cur.zoom).toBeLessThanOrEqual(1.36);
      expect(Math.abs(cur.zoom - prev.zoom)).toBeLessThan(0.12);
      prev = cur;
    }

    const finale = evaluateStudioCameraAtTime(project.studioConfig, actors, null, 120, 120);
    expect(finale.zoom).toBeCloseTo(1.0, 2);
  });

  it('passes Video Director QA audit with 0 Critical/High defects and generates 6 Storyboard beats', () => {
    const { spec, projectSlice } = instantiateProductionTemplate('expanded-city-2min');
    expect(spec.id).toBe('expanded-city-2min');

    const fullProject = {
      ...createExpandedCityProjectState(),
      ...projectSlice,
    };

    const report = runVideoDirectorAudit(fullProject);
    const blocking = report.findings.filter(
      (f) => f.severity === 'Critical' || f.severity === 'High',
    );
    expect(blocking).toEqual([]);

    const beats = buildStoryboardBeats(fullProject);
    expect(beats.length).toBe(6);
    expect(beats[0].movingActorsCount).toBeGreaterThanOrEqual(8);
    expect(beats[5].time).toBeGreaterThan(105);
  });
});
