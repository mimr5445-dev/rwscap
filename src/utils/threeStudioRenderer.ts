import * as THREE from 'three';
import {
  CarModelId,
  PersonModelId,
  SceneActor,
  StudioConfig,
  StudioLightingId,
} from '../types/editor';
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

function makeStandardMat(
  color: string | number,
  roughness = 0.42,
  metalness = 0.22,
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

function buildWheelMesh(radius: number, width: number): THREE.Group {
  const wheel = new THREE.Group();
  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 16);
  tireGeo.rotateX(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, makeStandardMat(0x1f2226, 0.85, 0.08));
  wheel.add(tire);

  const rimGeo = new THREE.CylinderGeometry(radius * 0.56, radius * 0.56, width * 1.06, 12);
  rimGeo.rotateX(Math.PI / 2);
  const rim = new THREE.Mesh(rimGeo, makeStandardMat(0xd4dce3, 0.28, 0.72));
  wheel.add(rim);

  // Subtle spoke bar so wheel rotation is visibly crisp in 3D!
  const spokeGeo = new THREE.BoxGeometry(radius * 0.95, radius * 0.18, width * 1.12);
  const spoke = new THREE.Mesh(spokeGeo, makeStandardMat(0x525a63, 0.35, 0.6));
  wheel.add(spoke);
  return wheel;
}

function buildCar3DRig(
  modelId: CarModelId,
  primaryColor: string,
  accentColor: string,
): { group: THREE.Group; parts: ExplodablePart[]; carMeta: CarRigMeta } {
  const group = new THREE.Group();
  const parts: ExplodablePart[] = [];
  const wheels: THREE.Object3D[] = [];
  const headlightCones: THREE.Mesh[] = [];
  const headlightBulbs: THREE.Mesh[] = [];
  let policeRed: THREE.Mesh | undefined;
  let policeBlue: THREE.Mesh | undefined;

  const bodyMat = makeStandardMat(primaryColor, 0.34, 0.28);
  const accentMat = makeStandardMat(accentColor, 0.52, 0.25);
  const glassMat = makeStandardMat(0x1f2e3b, 0.14, 0.65);
  const bumperMat = makeStandardMat(0x2d3238, 0.62, 0.35);
  const headlightMat = makeStandardMat(0xfff5d4, 0.2, 0.1, 0xffeaa0, 0.65);
  const taillightMat = makeStandardMat(0xe54646, 0.25, 0.1, 0xff2b2b, 0.7);
  const coneMat = new THREE.MeshBasicMaterial({
    color: 0xfff1c2,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  // Ground contact shadow ellipse
  const shadowGeo = new THREE.CircleGeometry(modelId === 'moto' ? 1.55 : 2.35, 24);
  shadowGeo.rotateX(-Math.PI / 2);
  shadowGeo.scale(1.15, 1, modelId === 'moto' ? 0.5 : 0.68);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x120d08,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.position.set(0, 0.02, 0);
  group.add(shadow);

  if (modelId === 'moto') {
    // Desert Motorcycle 3D multi-part rig
    const frame = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.55, 0.45), bodyMat);
    frame.position.set(0, 0.95, 0);
    group.add(frame);
    registerPart(parts, frame, 0, 0.7, 0);

    const tank = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.48, 0.62), bodyMat);
    tank.position.set(0.35, 1.38, 0);
    group.add(tank);
    registerPart(parts, tank, 0.3, 1.65, 0);

    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.28, 0.52), accentMat);
    seat.position.set(-0.55, 1.24, 0);
    group.add(seat);
    registerPart(parts, seat, -0.5, 1.5, 0);

    const fork = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.15, 0.52), bumperMat);
    fork.position.set(1.02, 1.18, 0);
    fork.rotation.z = 0.28;
    group.add(fork);
    registerPart(parts, fork, 1.2, 1.0, 0);

    const handlebar = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.25, 10), bumperMat);
    handlebar.rotation.x = Math.PI / 2;
    handlebar.position.set(0.88, 1.72, 0);
    group.add(handlebar);
    registerPart(parts, handlebar, 0.9, 2.2, 0);

    const frontWheel = buildWheelMesh(0.56, 0.3);
    frontWheel.position.set(1.22, 0.56, 0);
    group.add(frontWheel);
    wheels.push(frontWheel);
    registerPart(parts, frontWheel, 1.4, -0.25, 0);

    const rearWheel = buildWheelMesh(0.56, 0.34);
    rearWheel.position.set(-1.12, 0.56, 0);
    group.add(rearWheel);
    wheels.push(rearWheel);
    registerPart(parts, rearWheel, -1.4, -0.25, 0);

    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 10), headlightMat);
    lamp.position.set(1.28, 1.42, 0);
    group.add(lamp);
    headlightBulbs.push(lamp);
    registerPart(parts, lamp, 1.6, 1.3, 0);

    const coneGeo = new THREE.ConeGeometry(0.95, 4.2, 16, 1, true);
    coneGeo.rotateZ(Math.PI / 2);
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.set(3.35, 1.18, 0);
    group.add(cone);
    headlightCones.push(cone);

    return { group, parts, carMeta: { wheels, headlightCones, headlightBulbs } };
  }

  // Standard 4-wheel vehicles with distinct silhouettes & Anatomy Reveal sub-assemblies
  const isSport = modelId === 'sport';
  const isVan = modelId === 'van';
  const isPickup = modelId === 'pickup';
  const isPolice = modelId === 'police';

  const bodyLen = isVan ? 4.35 : isPickup ? 4.45 : isSport ? 4.25 : 4.1;
  const bodyH = isVan ? 1.15 : isSport ? 0.72 : 0.88;
  const bodyW = isVan ? 2.02 : 1.9;

  // 1. Lower Chassis Base (Anatomy foundation)
  const chassis = new THREE.Mesh(
    new THREE.BoxGeometry(bodyLen * 0.94, 0.32, bodyW * 0.92),
    bumperMat,
  );
  chassis.position.set(0, 0.48, 0);
  group.add(chassis);
  registerPart(parts, chassis, 0, -0.55, 0);

  // 2. Main Sculpted Body Shell
  const body = new THREE.Mesh(new THREE.BoxGeometry(bodyLen, bodyH, bodyW), bodyMat);
  body.position.set(0, 0.6 + bodyH / 2, 0);
  group.add(body);
  registerPart(parts, body, 0, 0.45, 0);

  // Front Hood / Bumper accent
  const hood = new THREE.Mesh(
    new THREE.BoxGeometry(bodyLen * 0.32, bodyH * 0.42, bodyW * 0.96),
    bodyMat,
  );
  hood.position.set(bodyLen * 0.34, 0.64 + bodyH * 0.72, 0);
  group.add(hood);
  registerPart(parts, hood, 1.35, 1.1, 0);

  // 3. Cabin & Greenhouse (Model-specific)
  const cabinLen = isVan ? bodyLen * 0.82 : isPickup ? bodyLen * 0.38 : isSport ? bodyLen * 0.46 : bodyLen * 0.52;
  const cabinH = isVan ? 0.95 : isSport ? 0.58 : 0.72;
  const cabinX = isVan ? -0.15 : isPickup ? 0.35 : isSport ? -0.25 : -0.1;

  const cabinGlass = new THREE.Mesh(
    new THREE.BoxGeometry(cabinLen, cabinH, bodyW * 0.84),
    glassMat,
  );
  cabinGlass.position.set(cabinX, 0.6 + bodyH + cabinH / 2 - 0.04, 0);
  group.add(cabinGlass);
  registerPart(parts, cabinGlass, 0, 1.65, 0);

  const roofCap = new THREE.Mesh(
    new THREE.BoxGeometry(cabinLen * 0.92, 0.16, bodyW * 0.86),
    isVan || isPolice ? accentMat : bodyMat,
  );
  roofCap.position.set(cabinX, 0.6 + bodyH + cabinH + 0.03, 0);
  group.add(roofCap);
  registerPart(parts, roofCap, 0, 2.55, 0);

  // 4. Model-Specific Hero Details
  if (isSport) {
    // Rear aerodynamic GT spoiler + racing stripe
    const wing = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.12, bodyW * 0.95), accentMat);
    wing.position.set(-bodyLen * 0.45, 0.6 + bodyH + 0.34, 0);
    group.add(wing);
    registerPart(parts, wing, -1.4, 2.0, 0);

    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(bodyLen * 0.96, 0.05, 0.32),
      accentMat,
    );
    stripe.position.set(0, 0.6 + bodyH + 0.03, 0);
    group.add(stripe);
    registerPart(parts, stripe, 0.4, 1.4, 0);
  } else if (isPickup) {
    // Open Cargo Bed + Rollbar
    const bedFloor = new THREE.Mesh(
      new THREE.BoxGeometry(bodyLen * 0.44, 0.18, bodyW * 0.82),
      accentMat,
    );
    bedFloor.position.set(-bodyLen * 0.25, 0.6 + bodyH - 0.08, 0);
    group.add(bedFloor);
    registerPart(parts, bedFloor, -1.25, 1.15, 0);

    const cargoBox = new THREE.Mesh(
      new THREE.BoxGeometry(0.85, 0.52, 1.15),
      makeStandardMat(0xc59a62, 0.72, 0.05),
    );
    cargoBox.position.set(-bodyLen * 0.26, 0.6 + bodyH + 0.24, 0);
    group.add(cargoBox);
    registerPart(parts, cargoBox, -1.35, 2.1, 0);
  } else if (isVan) {
    // Camper roof rack + surfboard / gear box
    const rack = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.24, 1.2), bumperMat);
    rack.position.set(-0.2, 0.6 + bodyH + cabinH + 0.24, 0);
    group.add(rack);
    registerPart(parts, rack, -0.2, 3.2, 0);
  } else if (isPolice) {
    // Animated Police Red & Blue Strobe Lightbar
    const barBase = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 1.18), bumperMat);
    barBase.position.set(cabinX, 0.6 + bodyH + cabinH + 0.16, 0);
    group.add(barBase);
    registerPart(parts, barBase, 0, 3.1, 0);

    policeRed = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.18, 0.46),
      makeStandardMat(0xff2a3c, 0.15, 0.1, 0xff1e33, 1.4),
    );
    policeRed.position.set(cabinX, 0.6 + bodyH + cabinH + 0.26, -0.32);
    group.add(policeRed);
    registerPart(parts, policeRed, 0, 3.45, -0.65);

    policeBlue = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.18, 0.46),
      makeStandardMat(0x2088ff, 0.15, 0.1, 0x1a8cff, 1.4),
    );
    policeBlue.position.set(cabinX, 0.6 + bodyH + cabinH + 0.26, 0.32);
    group.add(policeBlue);
    registerPart(parts, policeBlue, 0, 3.45, 0.65);
  }

  // 5. Headlights, Taillights & Volumetric Night Cones
  for (const side of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.22, 0.34), headlightMat);
    hl.position.set(bodyLen / 2 + 0.04, 0.6 + bodyH * 0.46, side * (bodyW * 0.34));
    group.add(hl);
    headlightBulbs.push(hl);
    registerPart(parts, hl, 1.7, 0.65, side * 0.55);

    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.2, 0.36), taillightMat);
    tl.position.set(-bodyLen / 2 - 0.04, 0.6 + bodyH * 0.48, side * (bodyW * 0.34));
    group.add(tl);
    registerPart(parts, tl, -1.7, 0.65, side * 0.55);

    const coneGeo = new THREE.ConeGeometry(0.95, 4.4, 16, 1, true);
    coneGeo.rotateZ(Math.PI / 2);
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.set(bodyLen / 2 + 2.2, 0.6 + bodyH * 0.35, side * (bodyW * 0.34));
    group.add(cone);
    headlightCones.push(cone);
  }

  // 6. 4 Spinning 3D Wheels
  const wheelRadius = isPickup ? 0.52 : isSport ? 0.44 : 0.46;
  const wheelX = bodyLen * 0.31;
  const wheelZ = bodyW * 0.49;
  const wheelCoords: Array<[number, number]> = [
    [wheelX, wheelZ],
    [wheelX, -wheelZ],
    [-wheelX, wheelZ],
    [-wheelX, -wheelZ],
  ];
  for (const [wx, wz] of wheelCoords) {
    const wMesh = buildWheelMesh(wheelRadius, 0.34);
    wMesh.position.set(wx, wheelRadius, wz);
    group.add(wMesh);
    wheels.push(wMesh);
    registerPart(parts, wMesh, wx > 0 ? 0.75 : -0.75, -0.35, wz > 0 ? 1.15 : -1.15);
  }

  return {
    group,
    parts,
    carMeta: { wheels, headlightCones, headlightBulbs, policeRed, policeBlue },
  };
}

function buildPerson3DRig(
  modelId: PersonModelId,
  primaryColor: string,
  accentColor: string,
): { group: THREE.Group; parts: ExplodablePart[]; personMeta: PersonRigMeta } {
  const group = new THREE.Group();
  const parts: ExplodablePart[] = [];

  const primaryMat = makeStandardMat(primaryColor, 0.55, 0.12);
  const accentMat = makeStandardMat(accentColor, 0.6, 0.14);
  const skinMat = makeStandardMat(0xecc29c, 0.62, 0.05);
  const darkMat = makeStandardMat(0x262a30, 0.5, 0.25);

  // Soft elliptical ground shadow
  const shadowGeo = new THREE.CircleGeometry(0.82, 20);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadow = new THREE.Mesh(
    shadowGeo,
    new THREE.MeshBasicMaterial({
      color: 0x120d08,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    }),
  );
  shadow.position.set(0, 0.02, 0);
  group.add(shadow);

  const bodyBob = new THREE.Group();
  group.add(bodyBob);

  // Articulated Legs
  const leftLeg = new THREE.Group();
  leftLeg.position.set(0, 1.05, -0.22);
  const legMeshL = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.02, 0.32), accentMat);
  legMeshL.position.set(0, -0.5, 0);
  leftLeg.add(legMeshL);
  bodyBob.add(leftLeg);
  registerPart(parts, leftLeg, -0.25, -0.45, -0.65);

  const rightLeg = new THREE.Group();
  rightLeg.position.set(0, 1.05, 0.22);
  const legMeshR = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.02, 0.32), accentMat);
  legMeshR.position.set(0, -0.5, 0);
  rightLeg.add(legMeshR);
  bodyBob.add(rightLeg);
  registerPart(parts, rightLeg, 0.25, -0.45, 0.65);

  // Torso
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.54, 1.05, 0.84), primaryMat);
  torso.position.set(0, 1.56, 0);
  bodyBob.add(torso);
  registerPart(parts, torso, 0, 0.55, 0);

  // Articulated Arms
  const leftArm = new THREE.Group();
  leftArm.position.set(0, 1.98, -0.54);
  const armMeshL = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.88, 0.26), primaryMat);
  armMeshL.position.set(0, -0.38, 0);
  leftArm.add(armMeshL);
  bodyBob.add(leftArm);
  registerPart(parts, leftArm, 0, 0.8, -1.05);

  const rightArm = new THREE.Group();
  rightArm.position.set(0, 1.98, 0.54);
  const armMeshR = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.88, 0.26), primaryMat);
  armMeshR.position.set(0, -0.38, 0);
  rightArm.add(armMeshR);

  // Suitcase on traveler's right hand
  if (modelId === 'traveler') {
    const suitcase = new THREE.Mesh(
      new THREE.BoxGeometry(0.55, 0.45, 0.26),
      makeStandardMat(0x9a643b, 0.5, 0.2),
    );
    suitcase.position.set(0.05, -0.88, 0.14);
    rightArm.add(suitcase);
  }
  bodyBob.add(rightArm);
  registerPart(parts, rightArm, 0, 0.8, 1.05);

  // Head + Character Props
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 2.42, 0);
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.38, 16, 14),
    modelId === 'biker' ? primaryMat : skinMat,
  );
  headGroup.add(head);

  if (modelId === 'explorer') {
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.68, 0.08, 16), accentMat);
    brim.position.set(0, 0.22, 0);
    headGroup.add(brim);
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.4, 0.28, 16), accentMat);
    crown.position.set(0, 0.36, 0);
    headGroup.add(crown);
  } else if (modelId === 'attendant') {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.39, 0.4, 0.18, 14), primaryMat);
    cap.position.set(0, 0.26, 0);
    headGroup.add(cap);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.06, 0.54), darkMat);
    visor.position.set(0.28, 0.18, 0);
    headGroup.add(visor);
  } else if (modelId === 'biker') {
    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.26, 0.22, 0.58),
      makeStandardMat(0x00cae0, 0.12, 0.85),
    );
    visor.position.set(0.28, 0.04, 0);
    headGroup.add(visor);
  } else if (modelId === 'photographer') {
    const cameraBody = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.28, 0.48), darkMat);
    cameraBody.position.set(0.45, -0.58, 0);
    headGroup.add(cameraBody);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.28, 12), accentMat);
    lens.rotation.z = Math.PI / 2;
    lens.position.set(0.68, -0.58, 0);
    headGroup.add(lens);
  }

  bodyBob.add(headGroup);
  registerPart(parts, headGroup, 0, 1.85, 0);

  return {
    group,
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

const PARTICLE_COUNT = 72;

/**
 * Offscreen Three.js WebGL Studio Renderer.
 * Renders real 3D multi-part vehicles, articulated people, dynamic lighting, Anatomy Reveal
 * exploded parts & desert particles onto a transparent canvas composited cleanly into
 * `renderCompositeFrame` (so live preview AND WebM video export capture identical 3D frames).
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
        renderer.toneMappingExposure = 1.08;

        const scene = new THREE.Scene();
        const camera = new THREE.OrthographicCamera(-50, 50, 50, -50, -200, 200);
        camera.position.set(0, 0, 80);
        camera.lookAt(0, 0, 0);

        const hemiLight = new THREE.HemisphereLight(0xfff6e5, 0x8d6e53, 1.35);
        scene.add(hemiLight);

        const sunLight = new THREE.DirectionalLight(0xfff1d6, 1.9);
        sunLight.position.set(36, 48, 60);
        scene.add(sunLight);

        const rimLight = new THREE.DirectionalLight(0x93d8ff, 0.65);
        rimLight.position.set(-45, -20, 35);
        scene.add(rimLight);

        // Pooled 3D atmospheric desert motes + kinetic dust
        const pGeo = new THREE.BufferGeometry();
        const pPos = new Float32Array(PARTICLE_COUNT * 3);
        pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
        const pMat = new THREE.PointsMaterial({
          color: 0xf7dfc0,
          size: 2.8,
          transparent: true,
          opacity: 0.55,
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
      this.hemiLight.color.setHex(0xffb47d);
      this.hemiLight.groundColor.setHex(0x4b2a3c);
      this.hemiLight.intensity = 1.25;
      this.sunLight.color.setHex(0xff8442);
      this.sunLight.intensity = 2.25;
      this.sunLight.position.set(-48, 22, 42);
      this.rimLight.color.setHex(0x8864ff);
      this.rimLight.intensity = 0.85;
      pMat.color.setHex(0xffc98b);
      pMat.opacity = 0.62;
    } else if (lighting === 'night') {
      this.hemiLight.color.setHex(0x4b6ea8);
      this.hemiLight.groundColor.setHex(0x0b1020);
      this.hemiLight.intensity = 0.85;
      this.sunLight.color.setHex(0x8ab8ff);
      this.sunLight.intensity = 0.95;
      this.sunLight.position.set(18, 45, 55);
      this.rimLight.color.setHex(0x00cae0);
      this.rimLight.intensity = 1.25;
      pMat.color.setHex(0x7aeaff);
      pMat.opacity = 0.5;
    } else {
      // noon crisp desert light
      this.hemiLight.color.setHex(0xfff8eb);
      this.hemiLight.groundColor.setHex(0xa88a68);
      this.hemiLight.intensity = 1.4;
      this.sunLight.color.setHex(0xfff1d6);
      this.sunLight.intensity = 1.95;
      this.sunLight.position.set(36, 48, 60);
      this.rimLight.color.setHex(0xbbe4ff);
      this.rimLight.intensity = 0.6;
      pMat.color.setHex(0xf8e2c4);
      pMat.opacity = 0.45;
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
    const yawGroup = new THREE.Group();
    root.add(tiltGroup);
    tiltGroup.add(yawGroup);

    let rig: ActorRig;
    if (actor.kind === 'car') {
      const built = buildCar3DRig(
        actor.modelId as CarModelId,
        actor.primaryColor,
        actor.accentColor,
      );
      yawGroup.add(built.group);
      rig = {
        signature,
        root,
        tiltGroup,
        yawGroup,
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
      rig = {
        signature,
        root,
        tiltGroup,
        yawGroup,
        parts: built.parts,
        personMeta: built.personMeta,
      };
    }

    this.scene?.add(root);
    this.rigs.set(actor.id, rig);
    return rig;
  }

  /**
   * Renders all visible 3D actors & particles into the internal WebGL canvas and composites
   * it onto `targetCtx`. Returns `false` if WebGL is unavailable so caller falls back to 2D.
   */
  public renderOntoCanvas(
    targetCtx: CanvasRenderingContext2D,
    w: number,
    h: number,
    actors: SceneActor[],
    time: number,
    config: StudioConfig,
    cameraTransform: StudioCameraTransform,
    explodeFactor: number,
  ): boolean {
    if (!this.ensureInit(w, h) || !this.renderer || !this.scene || !this.camera) {
      return false;
    }

    this.applyLighting(config.lighting);

    const aspect = Math.max(0.25, w / Math.max(1, h));
    const activeIds = new Set(actors.map((a) => a.id));

    // Prune rigs for deleted actors cleanly
    for (const [id, rig] of this.rigs.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(rig.root);
        disposeObjectTree(rig.root);
        this.rigs.delete(id);
      }
    }

    // Track moving cars for kinetic 3D desert dust particles
    const dustSources: Array<{ x: number; y: number; angleRad: number; speedNorm: number }> = [];

    for (const actor of actors) {
      const rig = this.getOrBuildRig(actor);
      const pose = evaluateActorAtTime(actor, time, config.motionEase);
      rig.root.visible = pose.visible;
      if (!pose.visible) continue;

      // Exact 1:1 orthographic mapping to scene coordinates (0..100%)
      const worldX = pose.x - 50;
      const worldY = -(pose.y - 50) / aspect;
      // Depth layering by screen Y so foreground actors cleanly occlude background actors
      const depthZ = (pose.y - 50) * 0.28;
      rig.root.position.set(worldX, worldY, depthZ);

      // Depth-aware natural desert perspective scale (slightly larger nearer the bottom)
      const depthPerspective = 0.8 + (pose.y / 100) * 0.36;
      const baseUnit = actor.kind === 'car' ? 2.55 : 2.1;
      const s = baseUnit * actor.scale * depthPerspective;
      rig.root.scale.set(s, s, s);

      // Isometric elevation tilt + orbital pitch/yaw from GSAP camera rig
      const pitchRad = ((38 + cameraTransform.orbitPitchDeg) * Math.PI) / 180;
      rig.tiltGroup.rotation.set(pitchRad, 0, 0);
      const yawRad = ((-pose.angleDeg + cameraTransform.orbitYawDeg) * Math.PI) / 180;
      rig.yawGroup.rotation.set(0, yawRad, 0);

      // Apply Anatomy Reveal exploded part offsets cleanly
      for (const p of rig.parts) {
        p.object.position.copy(p.restPos).addScaledVector(p.explodeOffset, explodeFactor);
      }

      // Animate Car 3D Wheels, Night Headlights & Police Strobe Lightbar
      if (rig.carMeta) {
        const wheelSpin = -pose.travelDist * 0.42;
        for (const wheel of rig.carMeta.wheels) {
          wheel.rotation.z = wheelSpin;
        }
        const nightIntensity = config.lighting === 'night' ? 0.34 : config.lighting === 'sunset' ? 0.14 : 0;
        for (const cone of rig.carMeta.headlightCones) {
          const mat = cone.material as THREE.MeshBasicMaterial;
          mat.opacity = nightIntensity;
          cone.visible = nightIntensity > 0.01;
        }
        for (const bulb of rig.carMeta.headlightBulbs) {
          const mat = bulb.material as THREE.MeshStandardMaterial;
          mat.emissiveIntensity = config.lighting === 'night' ? 2.4 : 0.7;
        }
        if (rig.carMeta.policeRed && rig.carMeta.policeBlue) {
          const flash = Math.floor(time * 7) % 2 === 0;
          (rig.carMeta.policeRed.material as THREE.MeshStandardMaterial).emissiveIntensity = flash ? 3.0 : 0.25;
          (rig.carMeta.policeBlue.material as THREE.MeshStandardMaterial).emissiveIntensity = flash ? 0.25 : 3.0;
        }

        if (pose.isMoving) {
          dustSources.push({
            x: worldX,
            y: worldY,
            angleRad: (pose.angleDeg * Math.PI) / 180,
            speedNorm: pose.speedNorm,
          });
        }
      }

      // Animate Articulated 3D Person Walking Limbs
      if (rig.personMeta) {
        const swing = pose.isMoving ? Math.sin(pose.walkPhase * 1.4) * 0.65 : 0;
        rig.personMeta.leftLeg.rotation.z = swing;
        rig.personMeta.rightLeg.rotation.z = -swing;
        rig.personMeta.leftArm.rotation.z = -swing * 0.75;
        rig.personMeta.rightArm.rotation.z = swing * 0.75;
        rig.personMeta.bodyBob.position.y = pose.isMoving ? Math.abs(Math.sin(pose.walkPhase * 1.4)) * 0.14 : 0;
      }
    }

    // Update 3D ambient desert motes + moving vehicle dust trails
    if (this.particlesMesh && this.particlePositions) {
      this.particlesMesh.visible = config.particles;
      if (config.particles) {
        const arr = this.particlePositions;
        const halfH = 50 / aspect;
        for (let i = 0; i < PARTICLE_COUNT; i++) {
          const idx = i * 3;
          if (dustSources.length > 0 && i < 28) {
            const src = dustSources[i % dustSources.length];
            const life = ((time * 2.1 + i * 0.23) % 1);
            const backDist = 3.5 + life * 11 * Math.max(0.4, src.speedNorm);
            const jitter = Math.sin(i * 12.7 + time * 4) * 1.4 * life;
            arr[idx] = src.x - Math.cos(src.angleRad) * backDist + jitter;
            arr[idx + 1] = src.y + Math.sin(src.angleRad) * backDist * 0.55 + life * 1.8;
            arr[idx + 2] = 6 + life * 4;
          } else {
            // Ambient sunlit desert dust motes drifting lazily across the frame
            const seed = i * 19.37;
            const px = ((((Math.sin(seed) * 0.5 + 0.5) * 100 + time * (1.8 + (i % 5) * 0.45)) % 106) - 53);
            const py = Math.cos(seed * 1.3 + time * 0.35) * (halfH * 0.86);
            arr[idx] = px;
            arr[idx + 1] = py;
            arr[idx + 2] = 22;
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
