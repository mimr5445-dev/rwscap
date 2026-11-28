import * as THREE from 'three';
import {
  AspectRatioId,
  CarModelId,
  PersonModelId,
  SceneActor,
  StudioConfig,
  StudioLightingId,
} from '../types/editor';
import { computeTrafficYieldMap } from './roadPhysics';
import { evaluateActorAtTime } from './sceneActors';
import { StudioCameraTransform } from './studioEngine';

interface ExplodablePart {
  object: THREE.Object3D;
  restPos: THREE.Vector3;
  explodeOffset: THREE.Vector3;
}

interface CarRigMeta {
  wheels: THREE.Object3D[];
  headlightCones: THREE.Mesh[];
  headlightBulbs: THREE.Mesh[];
  taillightBulbs: THREE.Mesh[];
  policeRed?: THREE.Mesh;
  policeBlue?: THREE.Mesh;
}

interface PersonRigMeta {
  leftLeg: THREE.Object3D;
  rightLeg: THREE.Object3D;
  leftArm: THREE.Object3D;
  rightArm: THREE.Object3D;
  bodyBob: THREE.Object3D;
}

interface ActorRig {
  signature: string;
  root: THREE.Group;
  tiltGroup: THREE.Group;
  yawGroup: THREE.Group;
  shadowPivot: THREE.Group;
  shadowGroup: THREE.Group;
  parts: ExplodablePart[];
  carMeta?: CarRigMeta;
  personMeta?: PersonRigMeta;
}

function registerPart(
  parts: ExplodablePart[],
  object: THREE.Object3D,
  explodeX: number,
  explodeY: number,
  explodeZ: number,
) {
  parts.push({
    object,
    restPos: object.position.clone(),
    explodeOffset: new THREE.Vector3(explodeX, explodeY, explodeZ),
  });
}

/**
 * Matte architectural shading matching the desert gas station illustration
 * (high roughness, minimal metallic gloss, crisp warm-neutral tones).
 */
function makeArchitecturalMat(
  color: string | number,
  roughness = 0.88,
  metalness = 0.04,
  emissive?: number,
  emissiveIntensity = 0,
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    emissive: emissive ?? 0x000000,
    emissiveIntensity,
  });
}

/** Wheel with charcoal rubber tire + flush cream-white hubcap (#EDE7DF) matching the original static car! */
function buildWheelMesh(radius: number, width: number): THREE.Group {
  const wheel = new THREE.Group();
  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 18);
  tireGeo.rotateX(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, makeArchitecturalMat(0x332f2b, 0.92, 0.02));
  wheel.add(tire);

  const rimGeo = new THREE.CylinderGeometry(radius * 0.56, radius * 0.56, width * 1.03, 16);
  rimGeo.rotateX(Math.PI / 2);
  const rim = new THREE.Mesh(rimGeo, makeArchitecturalMat(0xede7df, 0.72, 0.05));
  wheel.add(rim);

  // Subtle recessed lug center + thin rolling marker (strictly flush with hubcap!)
  const hubGeo = new THREE.CylinderGeometry(radius * 0.18, radius * 0.18, width * 1.05, 10);
  hubGeo.rotateX(Math.PI / 2);
  const hub = new THREE.Mesh(hubGeo, makeArchitecturalMat(0x6b645c, 0.84, 0.05));
  wheel.add(hub);
  return wheel;
}

/**
 * Builds a sleek rounded-rectangle ground shadow centered at (0, 0, 0).
 * Its directional sun offset lives on `rig.shadowPivot` in fixed world-ground space
 * so turning vehicles never rotate the sun direction!
 */
function buildDirectionalShadowMesh(len: number, wid: number): THREE.Group {
  const shadowGroup = new THREE.Group();
  const w = len * 1.06;
  const d = wid * 1.14;
  const r = Math.min(w, d) * 0.28;
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2 + r, -d / 2);
  shape.lineTo(w / 2 - r, -d / 2);
  shape.quadraticCurveTo(w / 2, -d / 2, w / 2, -d / 2 + r);
  shape.lineTo(w / 2, d / 2 - r);
  shape.quadraticCurveTo(w / 2, d / 2, w / 2 - r, d / 2);
  shape.lineTo(-w / 2 + r, d / 2);
  shape.quadraticCurveTo(-w / 2, d / 2, -w / 2, d / 2 - r);
  shape.lineTo(-w / 2, -d / 2 + r);
  shape.quadraticCurveTo(-w / 2, -d / 2, -w / 2 + r, -d / 2);

  const shadowGeo = new THREE.ShapeGeometry(shape, 8);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x2a2622,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
  });
  const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  shadowMesh.position.set(0, 0.015, 0);
  shadowGroup.add(shadowMesh);
  return shadowGroup;
}

/**
 * Builds an automotive trapezoid greenhouse with authentic sloped front & rear windshields
 * extruded across `width`, avoiding stiff boxy double-cubes during turns.
 */
function buildSlopedCabinGeometry(
  baseLen: number,
  height: number,
  width: number,
  frontRake: number,
  rearRake: number,
): THREE.BufferGeometry {
  const halfBase = baseLen / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-halfBase, 0);
  shape.lineTo(halfBase, 0);
  shape.lineTo(halfBase - frontRake, height);
  shape.lineTo(-halfBase + rearRake, height);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: false,
    steps: 1,
  });
  geo.translate(0, 0, -width / 2);
  return geo;
}

function buildCar3DRig(
  modelId: CarModelId,
  primaryColor: string,
  accentColor: string,
): { group: THREE.Group; shadowGroup: THREE.Group; parts: ExplodablePart[]; carMeta: CarRigMeta } {
  const group = new THREE.Group();
  const parts: ExplodablePart[] = [];
  const wheels: THREE.Object3D[] = [];
  const headlightCones: THREE.Mesh[] = [];
  const headlightBulbs: THREE.Mesh[] = [];
  const taillightBulbs: THREE.Mesh[] = [];
  let policeRed: THREE.Mesh | undefined;
  let policeBlue: THREE.Mesh | undefined;

  const bodyMat = makeArchitecturalMat(primaryColor, 0.88, 0.04);
  const accentMat = makeArchitecturalMat(accentColor, 0.86, 0.05);
  // Pale sky-grey side glass + muted cool slate front glass matching the original highway sedan!
  const glassSideMat = makeArchitecturalMat(0xdce2e6, 0.65, 0.08);
  const glassFrontMat = makeArchitecturalMat(0x9ca6ad, 0.62, 0.08);
  const bumperMat = makeArchitecturalMat(0x45403b, 0.9, 0.05);
  const headlightMat = makeArchitecturalMat(0xfff4ce, 0.4, 0.05, 0xffe8a0, 0.55);
  const taillightMat = makeArchitecturalMat(0xa9463e, 0.45, 0.05, 0xff2b2b, 0.25);
  const coneMat = new THREE.MeshBasicMaterial({
    color: 0xfff1c2,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  if (modelId === 'moto') {
    const shadowGroup = buildDirectionalShadowMesh(2.4, 0.9);

    const frame = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.52, 0.44), bodyMat);
    frame.position.set(0, 0.88, 0);
    group.add(frame);
    registerPart(parts, frame, 0, 0.7, 0);

    const tank = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.45, 0.58), bodyMat);
    tank.position.set(0.32, 1.3, 0);
    group.add(tank);
    registerPart(parts, tank, 0.3, 1.5, 0);

    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.26, 0.5), accentMat);
    seat.position.set(-0.52, 1.18, 0);
    group.add(seat);
    registerPart(parts, seat, -0.5, 1.4, 0);

    const frontWheel = buildWheelMesh(0.52, 0.28);
    frontWheel.position.set(1.12, 0.52, 0);
    group.add(frontWheel);
    wheels.push(frontWheel);
    registerPart(parts, frontWheel, 1.3, -0.25, 0);

    const rearWheel = buildWheelMesh(0.52, 0.32);
    rearWheel.position.set(-1.05, 0.52, 0);
    group.add(rearWheel);
    wheels.push(rearWheel);
    registerPart(parts, rearWheel, -1.3, -0.25, 0);

    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 10), headlightMat);
    lamp.position.set(1.18, 1.32, 0);
    group.add(lamp);
    headlightBulbs.push(lamp);
    registerPart(parts, lamp, 1.4, 1.2, 0);

    const coneGeo = new THREE.ConeGeometry(0.85, 3.8, 14, 1, true);
    coneGeo.rotateZ(Math.PI / 2);
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.set(3.05, 1.1, 0);
    group.add(cone);
    headlightCones.push(cone);

    return { group, shadowGroup, parts, carMeta: { wheels, headlightCones, headlightBulbs, taillightBulbs } };
  }

  const isSport = modelId === 'sport';
  const isVan = modelId === 'van';
  const isPickup = modelId === 'pickup';
  const isSuv = modelId === 'suv';
  const isTruck = modelId === 'truck';
  const isPolice = modelId === 'police';

  const bodyLen = isTruck
    ? 5.2
    : isVan || isPickup
      ? 4.45
      : isSuv
        ? 4.35
        : isSport
          ? 4.2
          : 4.12;
  const bodyH = isTruck ? 0.86 : isVan ? 1.08 : isSuv ? 0.98 : isSport ? 0.7 : 0.84;
  const bodyW = isTruck ? 2.08 : isVan || isSuv ? 1.96 : 1.86;

  const shadowGroup = buildDirectionalShadowMesh(bodyLen, bodyW);

  // 1. Lower Chassis Base
  const chassis = new THREE.Mesh(
    new THREE.BoxGeometry(bodyLen * 0.94, 0.28, bodyW * 0.9),
    bumperMat,
  );
  chassis.position.set(0, 0.44, 0);
  group.add(chassis);
  registerPart(parts, chassis, 0, -0.5, 0);

  // 2. Main Architectural Body Shell
  const body = new THREE.Mesh(new THREE.BoxGeometry(bodyLen, bodyH, bodyW), bodyMat);
  body.position.set(0, 0.56 + bodyH / 2, 0);
  group.add(body);
  registerPart(parts, body, 0, 0.42, 0);

  // 3. Model-Specific Upper Greenhouse / Cargo Box
  if (isTruck) {
    // Tall Cargo Box Container
    const cargo = new THREE.Mesh(
      new THREE.BoxGeometry(bodyLen * 0.66, 1.68, bodyW * 0.98),
      bodyMat,
    );
    cargo.position.set(-bodyLen * 0.16, 0.56 + bodyH + 0.84, 0);
    group.add(cargo);
    registerPart(parts, cargo, -0.6, 1.85, 0);

    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(bodyLen * 0.665, 0.26, bodyW * 1.01),
      accentMat,
    );
    stripe.position.set(-bodyLen * 0.16, 0.56 + bodyH + 0.72, 0);
    group.add(stripe);
    registerPart(parts, stripe, -0.6, 1.5, 0);

    // Cab-Over Front Cabin
    const cab = new THREE.Mesh(
      new THREE.BoxGeometry(bodyLen * 0.27, 1.15, bodyW * 0.9),
      accentMat,
    );
    cab.position.set(bodyLen * 0.35, 0.56 + bodyH + 0.57, 0);
    group.add(cab);
    registerPart(parts, cab, 1.1, 1.45, 0);

    const cabWindshield = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.56, bodyW * 0.82),
      glassFrontMat,
    );
    cabWindshield.position.set(bodyLen * 0.485, 0.56 + bodyH + 0.74, 0);
    group.add(cabWindshield);
    registerPart(parts, cabWindshield, 1.5, 1.7, 0);
  } else {
    const cabinLen = isVan
      ? bodyLen * 0.84
      : isSuv
        ? bodyLen * 0.68
        : isPickup
          ? bodyLen * 0.38
          : isSport
            ? bodyLen * 0.45
            : bodyLen * 0.52;
    const cabinH = isVan ? 0.92 : isSuv ? 0.82 : isSport ? 0.54 : 0.68;
    const cabinX = isVan
      ? -0.14
      : isSuv
        ? -0.35
        : isPickup
          ? 0.36
          : isSport
            ? -0.25
            : -0.12;

    // Sleek sloped-windshield cabin silhouette (matches real automotive rake during turns!)
    const frontRake = isVan ? 0.32 : isSuv ? 0.36 : isPickup ? 0.34 : isSport ? 0.56 : 0.44;
    const rearRake = isVan ? 0.16 : isSuv ? 0.18 : isPickup ? 0.14 : isSport ? 0.48 : 0.34;
    const cabinGeo = buildSlopedCabinGeometry(
      cabinLen,
      cabinH,
      bodyW * 0.84,
      frontRake,
      rearRake,
    );
    // ExtrudeGeometry uses material index 0 for front/back Z caps (side windows!) and 1 for sides (windshield/roof)
    const cabinGlass = new THREE.Mesh(cabinGeo, [glassSideMat, glassFrontMat]);
    cabinGlass.position.set(cabinX, 0.56 + bodyH - 0.03, 0);
    group.add(cabinGlass);
    registerPart(parts, cabinGlass, 0, 1.6, 0);

    const roofLen = Math.max(0.7, cabinLen - frontRake - rearRake + 0.06);
    const roofShiftX = (rearRake - frontRake) * 0.5;
    const roofCap = new THREE.Mesh(
      new THREE.BoxGeometry(roofLen, 0.12, bodyW * 0.85),
      isVan || isPolice ? accentMat : bodyMat,
    );
    roofCap.position.set(cabinX + roofShiftX, 0.56 + bodyH + cabinH + 0.01, 0);
    group.add(roofCap);
    registerPart(parts, roofCap, 0, 2.45, 0);

    if (isSport) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, bodyW * 0.94), accentMat);
      wing.position.set(-bodyLen * 0.44, 0.56 + bodyH + 0.3, 0);
      group.add(wing);
      registerPart(parts, wing, -1.3, 1.9, 0);
    } else if (isPickup) {
      const bedFloor = new THREE.Mesh(
        new THREE.BoxGeometry(bodyLen * 0.44, 0.16, bodyW * 0.82),
        bumperMat,
      );
      bedFloor.position.set(-bodyLen * 0.25, 0.56 + bodyH - 0.06, 0);
      group.add(bedFloor);
      registerPart(parts, bedFloor, -1.2, 1.1, 0);

      const cargoBox = new THREE.Mesh(
        new THREE.BoxGeometry(0.85, 0.5, 1.1),
        makeArchitecturalMat(0xc59e72, 0.9, 0.02),
      );
      cargoBox.position.set(-bodyLen * 0.26, 0.56 + bodyH + 0.24, 0);
      group.add(cargoBox);
      registerPart(parts, cargoBox, -1.3, 2.0, 0);
    } else if (isVan || isSuv) {
      const rack = new THREE.Mesh(new THREE.BoxGeometry(isVan ? 2.1 : 1.75, 0.18, 1.15), accentMat);
      rack.position.set(isSuv ? -0.35 : -0.2, 0.56 + bodyH + cabinH + 0.18, 0);
      group.add(rack);
      registerPart(parts, rack, -0.2, 3.0, 0);
    } else if (isPolice) {
      const barBase = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 1.12), bumperMat);
      barBase.position.set(cabinX, 0.56 + bodyH + cabinH + 0.14, 0);
      group.add(barBase);
      registerPart(parts, barBase, 0, 2.9, 0);

      policeRed = new THREE.Mesh(
        new THREE.BoxGeometry(0.26, 0.16, 0.44),
        makeArchitecturalMat(0xff3b47, 0.35, 0.05, 0xff1e33, 1.3),
      );
      policeRed.position.set(cabinX, 0.56 + bodyH + cabinH + 0.23, -0.3);
      group.add(policeRed);
      registerPart(parts, policeRed, 0, 3.25, -0.6);

      policeBlue = new THREE.Mesh(
        new THREE.BoxGeometry(0.26, 0.16, 0.44),
        makeArchitecturalMat(0x2896ff, 0.35, 0.05, 0x1a8cff, 1.3),
      );
      policeBlue.position.set(cabinX, 0.56 + bodyH + cabinH + 0.23, 0.3);
      group.add(policeBlue);
      registerPart(parts, policeBlue, 0, 3.25, 0.6);
    }
  }

  // 4. Headlights, Taillights (brake-reactive!) & Night Volumetric Cones
  for (const side of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.2, 0.32), headlightMat.clone());
    hl.position.set(bodyLen / 2 + 0.04, 0.56 + bodyH * 0.45, side * (bodyW * 0.34));
    group.add(hl);
    headlightBulbs.push(hl);
    registerPart(parts, hl, 1.6, 0.6, side * 0.5);

    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.2, 0.34), taillightMat.clone());
    tl.position.set(-bodyLen / 2 - 0.04, 0.56 + bodyH * 0.46, side * (bodyW * 0.34));
    group.add(tl);
    taillightBulbs.push(tl);
    registerPart(parts, tl, -1.6, 0.6, side * 0.5);

    const coneGeo = new THREE.ConeGeometry(0.9, 4.2, 16, 1, true);
    coneGeo.rotateZ(Math.PI / 2);
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.set(bodyLen / 2 + 2.1, 0.56 + bodyH * 0.34, side * (bodyW * 0.34));
    group.add(cone);
    headlightCones.push(cone);
  }

  // 5. Spinning 3D Wheels with Cream Hubcaps
  const wheelRadius = isTruck ? 0.52 : isPickup || isSuv ? 0.48 : 0.44;
  const wheelZ = bodyW * 0.49;
  const wheelXs = isTruck
    ? [-bodyLen * 0.36, -bodyLen * 0.16, bodyLen * 0.34]
    : [-bodyLen * 0.31, bodyLen * 0.31];

  for (const wx of wheelXs) {
    for (const wz of [wheelZ, -wheelZ]) {
      const wMesh = buildWheelMesh(wheelRadius, 0.32);
      wMesh.position.set(wx, wheelRadius, wz);
      group.add(wMesh);
      wheels.push(wMesh);
      registerPart(parts, wMesh, wx > 0 ? 0.7 : -0.7, -0.35, wz > 0 ? 1.1 : -1.1);
    }
  }

  return {
    group,
    shadowGroup,
    parts,
    carMeta: { wheels, headlightCones, headlightBulbs, taillightBulbs, policeRed, policeBlue },
  };
}

function buildPerson3DRig(
  modelId: PersonModelId,
  primaryColor: string,
  accentColor: string,
): { group: THREE.Group; shadowGroup: THREE.Group; parts: ExplodablePart[]; personMeta: PersonRigMeta } {
  const group = new THREE.Group();
  const parts: ExplodablePart[] = [];

  const primaryMat = makeArchitecturalMat(primaryColor, 0.88, 0.03);
  const accentMat = makeArchitecturalMat(accentColor, 0.9, 0.03);
  const skinMat = makeArchitecturalMat(0xe7c2a2, 0.88, 0.02);
  const darkMat = makeArchitecturalMat(0x36322e, 0.85, 0.05);

  const shadowGroup = buildDirectionalShadowMesh(1.2, 0.78);

  const bodyBob = new THREE.Group();
  group.add(bodyBob);

  const leftLeg = new THREE.Group();
  leftLeg.position.set(0, 1.05, -0.2);
  const legMeshL = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.0, 0.3), accentMat);
  legMeshL.position.set(0, -0.5, 0);
  leftLeg.add(legMeshL);
  bodyBob.add(leftLeg);
  registerPart(parts, leftLeg, -0.25, -0.45, -0.6);

  const rightLeg = new THREE.Group();
  rightLeg.position.set(0, 1.05, 0.2);
  const legMeshR = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.0, 0.3), accentMat);
  legMeshR.position.set(0, -0.5, 0);
  rightLeg.add(legMeshR);
  bodyBob.add(rightLeg);
  registerPart(parts, rightLeg, 0.25, -0.45, 0.6);

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.52, 1.02, 0.8), primaryMat);
  torso.position.set(0, 1.54, 0);
  bodyBob.add(torso);
  registerPart(parts, torso, 0, 0.5, 0);

  const leftArm = new THREE.Group();
  leftArm.position.set(0, 1.94, -0.52);
  const armMeshL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.84, 0.24), primaryMat);
  armMeshL.position.set(0, -0.36, 0);
  leftArm.add(armMeshL);
  bodyBob.add(leftArm);
  registerPart(parts, leftArm, 0, 0.75, -1.0);

  const rightArm = new THREE.Group();
  rightArm.position.set(0, 1.94, 0.52);
  const armMeshR = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.84, 0.24), primaryMat);
  armMeshR.position.set(0, -0.36, 0);
  rightArm.add(armMeshR);

  if (modelId === 'traveler') {
    const suitcase = new THREE.Mesh(
      new THREE.BoxGeometry(0.52, 0.44, 0.24),
      makeArchitecturalMat(0x8f6449, 0.88, 0.04),
    );
    suitcase.position.set(0.05, -0.86, 0.14);
    rightArm.add(suitcase);
  }
  bodyBob.add(rightArm);
  registerPart(parts, rightArm, 0, 0.75, 1.0);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 2.38, 0);
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.36, 16, 14),
    modelId === 'biker' ? primaryMat : skinMat,
  );
  headGroup.add(head);

  if (modelId === 'explorer') {
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.66, 0.08, 16), accentMat);
    brim.position.set(0, 0.22, 0);
    headGroup.add(brim);
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.39, 0.26, 16), accentMat);
    crown.position.set(0, 0.35, 0);
    headGroup.add(crown);
  } else if (modelId === 'attendant') {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.38, 0.18, 14), makeArchitecturalMat(0xd57367, 0.88, 0.02));
    cap.position.set(0, 0.25, 0);
    headGroup.add(cap);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.06, 0.5), darkMat);
    visor.position.set(0.26, 0.17, 0);
    headGroup.add(visor);
  } else if (modelId === 'biker') {
    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.25, 0.2, 0.56),
      makeArchitecturalMat(0x00cae0, 0.3, 0.3),
    );
    visor.position.set(0.26, 0.04, 0);
    headGroup.add(visor);
  } else if (modelId === 'photographer') {
    const cameraBody = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.26, 0.44), darkMat);
    cameraBody.position.set(0.42, -0.56, 0);
    headGroup.add(cameraBody);
  }

  bodyBob.add(headGroup);
  registerPart(parts, headGroup, 0, 1.8, 0);

  return {
    group,
    shadowGroup,
    parts,
    personMeta: { leftLeg, rightLeg, leftArm, rightArm, bodyBob },
  };
}

function disposeObjectTree(obj: THREE.Object3D) {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    if (mesh.material) {
      if (Array.isArray(mesh.material)) {
        mesh.material.forEach((m) => m.dispose());
      } else {
        mesh.material.dispose();
      }
    }
  });
}

const PARTICLE_COUNT = 64;

/**
 * Offscreen Three.js WebGL Studio Renderer calibrated to match the exact orthographic
 * isometric architectural style, lane scale, matte desert sunlight, and hard charcoal
 * directional ground shadow of `public/scenes/desert-station.jpg`.
 */
class ThreeStudioRenderer {
  private initialized = false;
  private available = true;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.OrthographicCamera | null = null;
  private hemiLight: THREE.HemisphereLight | null = null;
  private sunLight: THREE.DirectionalLight | null = null;
  private rimLight: THREE.DirectionalLight | null = null;
  private particlesMesh: THREE.Points | null = null;
  private particlePositions: Float32Array | null = null;
  private rigs = new Map<string, ActorRig>();
  private lastW = 0;
  private lastH = 0;

  private ensureInit(w: number, h: number): boolean {
    if (!this.available) return false;
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      this.available = false;
      return false;
    }

    if (!this.initialized) {
      try {
        const canvas = document.createElement('canvas');
        const renderer = new THREE.WebGLRenderer({
          canvas,
          alpha: true,
          antialias: true,
          preserveDrawingBuffer: true,
          powerPreference: 'high-performance',
        });
        renderer.setPixelRatio(1);
        renderer.setClearColor(0x000000, 0);
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.02;

        const scene = new THREE.Scene();
        const camera = new THREE.OrthographicCamera(-50, 50, 50, -50, -200, 200);
        camera.position.set(0, 0, 80);
        camera.lookAt(0, 0, 0);

        // Upper-left warm sunlit desert light matching the building & original sedan shading!
        const hemiLight = new THREE.HemisphereLight(0xfef7ea, 0x998773, 1.45);
        scene.add(hemiLight);

        const sunLight = new THREE.DirectionalLight(0xfff4e0, 1.75);
        sunLight.position.set(-48, 52, 58); // Sun from upper-left!
        scene.add(sunLight);

        const rimLight = new THREE.DirectionalLight(0xd8e8f2, 0.4);
        rimLight.position.set(35, -18, 30);
        scene.add(rimLight);

        const pGeo = new THREE.BufferGeometry();
        const pPos = new Float32Array(PARTICLE_COUNT * 3);
        pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
        const pMat = new THREE.PointsMaterial({
          color: 0xf7dfc0,
          size: 1.15,
          transparent: true,
          opacity: 0.16,
          depthWrite: false,
        });
        const particlesMesh = new THREE.Points(pGeo, pMat);
        scene.add(particlesMesh);

        this.renderer = renderer;
        this.scene = scene;
        this.camera = camera;
        this.hemiLight = hemiLight;
        this.sunLight = sunLight;
        this.rimLight = rimLight;
        this.particlesMesh = particlesMesh;
        this.particlePositions = pPos;
        this.initialized = true;
      } catch {
        this.available = false;
        return false;
      }
    }

    if (this.renderer && this.camera && (this.lastW !== w || this.lastH !== h)) {
      this.renderer.setSize(w, h, false);
      const aspect = Math.max(0.25, w / Math.max(1, h));
      this.camera.left = -50;
      this.camera.right = 50;
      this.camera.top = 50 / aspect;
      this.camera.bottom = -50 / aspect;
      this.camera.updateProjectionMatrix();
      this.lastW = w;
      this.lastH = h;
    }

    return true;
  }

  private applyLighting(lighting: StudioLightingId) {
    if (!this.hemiLight || !this.sunLight || !this.rimLight || !this.particlesMesh) return;
    const pMat = this.particlesMesh.material as THREE.PointsMaterial;

    if (lighting === 'sunset') {
      this.hemiLight.color.setHex(0xffbe8a);
      this.hemiLight.groundColor.setHex(0x523142);
      this.hemiLight.intensity = 1.25;
      this.sunLight.color.setHex(0xff8a4c);
      this.sunLight.intensity = 2.05;
      this.sunLight.position.set(-55, 24, 42);
      this.rimLight.color.setHex(0x8864ff);
      this.rimLight.intensity = 0.7;
      pMat.color.setHex(0xffc98b);
      pMat.opacity = 0.22;
    } else if (lighting === 'night') {
      this.hemiLight.color.setHex(0x4b6ea8);
      this.hemiLight.groundColor.setHex(0x0b1020);
      this.hemiLight.intensity = 0.85;
      this.sunLight.color.setHex(0x8ab8ff);
      this.sunLight.intensity = 0.9;
      this.sunLight.position.set(-22, 46, 54);
      this.rimLight.color.setHex(0x00cae0);
      this.rimLight.intensity = 1.15;
      pMat.color.setHex(0x7aeaff);
      pMat.opacity = 0.2;
    } else {
      // Exact matte desert architectural daylight (upper-left sun matching desert-station.jpg!)
      this.hemiLight.color.setHex(0xfef7ea);
      this.hemiLight.groundColor.setHex(0x998773);
      this.hemiLight.intensity = 1.48;
      this.sunLight.color.setHex(0xfff4e0);
      this.sunLight.intensity = 1.72;
      this.sunLight.position.set(-48, 52, 58);
      this.rimLight.color.setHex(0xd8e8f2);
      this.rimLight.intensity = 0.38;
      pMat.color.setHex(0xf8e2c4);
      pMat.opacity = 0.14;
    }
  }

  private getOrBuildRig(actor: SceneActor): ActorRig {
    const signature = `${actor.kind}:${actor.modelId}:${actor.primaryColor}:${actor.accentColor}`;
    const existing = this.rigs.get(actor.id);
    if (existing && existing.signature === signature) {
      return existing;
    }

    if (existing && this.scene) {
      this.scene.remove(existing.root);
      disposeObjectTree(existing.root);
      this.rigs.delete(actor.id);
    }

    const root = new THREE.Group();
    const tiltGroup = new THREE.Group();
    const shadowPivot = new THREE.Group();
    // Fixed world-space directional sun offset (upper-left sun -> shadow falls right / upper-right)
    // Stays locked to world sun regardless of vehicle yaw!
    shadowPivot.position.set(0.62, 0.015, -0.44);
    const yawGroup = new THREE.Group();
    root.add(tiltGroup);
    tiltGroup.add(shadowPivot);
    tiltGroup.add(yawGroup);

    let rig: ActorRig;
    if (actor.kind === 'car') {
      const built = buildCar3DRig(
        actor.modelId as CarModelId,
        actor.primaryColor,
        actor.accentColor,
      );
      yawGroup.add(built.group);
      shadowPivot.add(built.shadowGroup);
      rig = {
        signature,
        root,
        tiltGroup,
        yawGroup,
        shadowPivot,
        shadowGroup: built.shadowGroup,
        parts: built.parts,
        carMeta: built.carMeta,
      };
    } else {
      const built = buildPerson3DRig(
        actor.modelId as PersonModelId,
        actor.primaryColor,
        actor.accentColor,
      );
      yawGroup.add(built.group);
      shadowPivot.add(built.shadowGroup);
      rig = {
        signature,
        root,
        tiltGroup,
        yawGroup,
        shadowPivot,
        shadowGroup: built.shadowGroup,
        parts: built.parts,
        personMeta: built.personMeta,
      };
    }

    this.scene?.add(root);
    this.rigs.set(actor.id, rig);
    return rig;
  }

  public renderOntoCanvas(
    targetCtx: CanvasRenderingContext2D,
    w: number,
    h: number,
    actors: SceneActor[],
    time: number,
    config: StudioConfig,
    cameraTransform: StudioCameraTransform,
    explodeFactor: number,
    aspectRatio: AspectRatioId = '3:4',
  ): boolean {
    if (!this.ensureInit(w, h) || !this.renderer || !this.scene || !this.camera) {
      return false;
    }

    this.applyLighting(config.lighting);

    const aspect = Math.max(0.25, w / Math.max(1, h));
    // Skip transparent-PNG architectural props in Three.js (rendered crisply on Canvas 2D)
    const threeActors = actors.filter((a) => a.kind !== 'prop');
    const activeIds = new Set(threeActors.map((a) => a.id));

    for (const [id, rig] of this.rigs.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(rig.root);
        disposeObjectTree(rig.root);
        this.rigs.delete(id);
      }
    }

    // Evaluate poses & traffic spacing map first
    const evaluated = threeActors.map((actor) => ({
      actor,
      pose: evaluateActorAtTime(actor, time, config.motionEase, aspectRatio),
    }));
    const yieldMap = computeTrafficYieldMap(
      evaluated
        .filter((e) => e.pose.visible)
        .map((e) => ({
          actor: e.actor,
          x: e.pose.x,
          y: e.pose.y,
          angleDeg: e.pose.angleDeg,
          isMoving: e.pose.isMoving,
        })),
    );

    const dustSources: Array<{ x: number; y: number; angleRad: number; speedNorm: number }> = [];

    for (const { actor, pose } of evaluated) {
      const rig = this.getOrBuildRig(actor);
      rig.root.visible = pose.visible;
      if (!pose.visible) continue;

      const worldX = pose.x - 50;
      const worldY = -(pose.y - 50) / aspect;
      const depthZ = (pose.y - 50) * 0.28;
      rig.root.position.set(worldX, worldY, depthZ);

      // Calibrated to exact single-lane scale of the original static desert sedan (~7.4% width)!
      const depthPerspective = 0.92 + (pose.y / 100) * 0.16;
      const baseUnit = actor.kind === 'car' ? 1.72 : 1.48;
      const s = baseUnit * actor.scale * depthPerspective;
      rig.root.scale.set(s, s, s);

      // Exact ~35.5° isometric orthographic elevation matching the gas station artwork!
      // Only allow subtle orbit pitch/yaw during explicit 3D Anatomy inspection so cars NEVER spin off flat painted roads!
      const inspectOrbitBlend = explodeFactor > 0.05 ? 1 : 0;
      const pitchRad =
        ((35.5 + cameraTransform.orbitPitchDeg * inspectOrbitBlend) * Math.PI) / 180;
      rig.tiltGroup.rotation.set(pitchRad, 0, 0);

      // Map screen-space road angle smoothly into 3D ground yaw so wheels strictly track the smooth road tangent!
      const screenRad = (pose.angleDeg * Math.PI) / 180;
      const groundYawRad = Math.atan2(Math.sin(screenRad) / Math.sin(pitchRad), Math.cos(screenRad));
      const yawRad =
        -groundYawRad + ((cameraTransform.orbitYawDeg * inspectOrbitBlend) * Math.PI) / 180;
      rig.yawGroup.rotation.set(0, yawRad, 0);
      // Shadow footprint rotates with the car, while its world sun offset on shadowPivot remains fixed!
      rig.shadowGroup.rotation.set(0, yawRad, 0);

      for (const p of rig.parts) {
        p.object.position.copy(p.restPos).addScaledVector(p.explodeOffset, explodeFactor);
      }

      const traffic = yieldMap.get(actor.id);
      const isBraking = pose.isBraking || Boolean(traffic?.isYielding);

      if (rig.carMeta) {
        // True physical wheel circumference rotation locked to asphalt travel distance
        const wheelSpin = -pose.travelDist * 1.15;
        for (const wheel of rig.carMeta.wheels) {
          wheel.rotation.z = wheelSpin;
        }
        const nightIntensity =
          config.lighting === 'night' ? 0.34 : config.lighting === 'sunset' ? 0.12 : 0;
        for (const cone of rig.carMeta.headlightCones) {
          const mat = cone.material as THREE.MeshBasicMaterial;
          mat.opacity = nightIntensity;
          cone.visible = nightIntensity > 0.01;
        }
        for (const bulb of rig.carMeta.headlightBulbs) {
          const mat = bulb.material as THREE.MeshStandardMaterial;
          mat.emissiveIntensity = config.lighting === 'night' ? 2.2 : 0.45;
        }
        for (const tBulb of rig.carMeta.taillightBulbs) {
          const mat = tBulb.material as THREE.MeshStandardMaterial;
          mat.emissiveIntensity = isBraking ? 2.6 : 0.25;
        }
        if (rig.carMeta.policeRed && rig.carMeta.policeBlue) {
          const flash = Math.floor(time * 6) % 2 === 0;
          (rig.carMeta.policeRed.material as THREE.MeshStandardMaterial).emissiveIntensity = flash ? 2.8 : 0.2;
          (rig.carMeta.policeBlue.material as THREE.MeshStandardMaterial).emissiveIntensity = flash ? 0.2 : 2.8;
        }

        if (pose.isMoving && pose.speedNorm > 0.4) {
          dustSources.push({
            x: worldX,
            y: worldY,
            angleRad: (pose.angleDeg * Math.PI) / 180,
            speedNorm: pose.speedNorm,
          });
        }
      }

      if (rig.personMeta) {
        const swing = pose.isMoving ? Math.sin(pose.walkPhase) * 0.38 : 0;
        rig.personMeta.leftLeg.rotation.z = swing;
        rig.personMeta.rightLeg.rotation.z = -swing;
        rig.personMeta.leftArm.rotation.z = -swing * 0.72;
        rig.personMeta.rightArm.rotation.z = swing * 0.72;
        rig.personMeta.bodyBob.position.y = pose.isMoving
          ? Math.abs(Math.sin(pose.walkPhase)) * 0.055
          : 0;
      }
    }

    if (this.particlesMesh && this.particlePositions) {
      this.particlesMesh.visible = config.particles;
      if (config.particles) {
        const arr = this.particlePositions;
        const halfH = 50 / aspect;
        for (let i = 0; i < PARTICLE_COUNT; i++) {
          const idx = i * 3;
          if (dustSources.length > 0 && i < 16) {
            const src = dustSources[i % dustSources.length];
            const life = (time * 1.15 + i * 0.23) % 1;
            const backDist = 3.0 + life * 4.5 * Math.max(0.3, src.speedNorm);
            const sideDrift = Math.sin(i * 4.3 + life * 3.0) * 0.35 * life;
            arr[idx] = src.x - Math.cos(src.angleRad) * backDist + sideDrift;
            arr[idx + 1] = src.y + Math.sin(src.angleRad) * backDist + life * 0.45;
            arr[idx + 2] = -18;
          } else {
            const seed = i * 19.37;
            const px = ((((Math.sin(seed) * 0.5 + 0.5) * 100 + time * (0.85 + (i % 5) * 0.2)) % 106) - 53);
            const py = Math.cos(seed * 1.3 + time * 0.22) * (halfH * 0.86);
            arr[idx] = px;
            arr[idx + 1] = py;
            arr[idx + 2] = -24;
          }
        }
        (this.particlesMesh.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      }
    }

    this.renderer.render(this.scene, this.camera);
    targetCtx.drawImage(this.renderer.domElement, 0, 0, w, h);
    return true;
  }
}

export const threeStudioRenderer = new ThreeStudioRenderer();
