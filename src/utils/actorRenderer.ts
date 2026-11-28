import {
  ActorKind,
  AspectRatioId,
  CarModelId,
  PersonModelId,
  SceneActor,
  SceneBackdropId,
  StudioEaseId,
} from '../types/editor';
import {
  computeTrafficYieldMap,
  CONVOY_LANE_INTERCEPTS,
  CONVOY_ROAD_SLOPE,
  getChapelRoadAY,
  getChapelRoadBY,
  getHighwayCurbs,
  getNightFarmRoadCenterY,
  STATION_APRON_POLYGON,
} from './roadPhysics';
import { evaluateActorAtTime, getVaultEntry, sampleActorSmoothPath } from './sceneActors';

// Cached transparent PNG image loader for placed isometric buildings & street props
const propImageCache = new Map<string, HTMLImageElement>();

export function getOrLoadPropSprite(spriteUrl?: string): HTMLImageElement | null {
  if (!spriteUrl || typeof Image === 'undefined') return null;
  let img = propImageCache.get(spriteUrl);
  if (!img) {
    img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = spriteUrl;
    propImageCache.set(spriteUrl, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

export function drawPropSpriteActor(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  unit: number,
  actor: SceneActor,
) {
  const img = getOrLoadPropSprite(actor.spriteUrl);
  if (img) {
    // Scale proportionally to natural pixel size (houses ~110px wide, lamps/trees ~42px wide at 600px ref)
    const drawW = img.naturalWidth * 0.72 * unit;
    const drawH = img.naturalHeight * 0.72 * unit;
    ctx.save();
    ctx.drawImage(img, cx - drawW / 2, cy - drawH * 0.78, drawW, drawH);
    ctx.restore();
    return;
  }

  // Fallback architectural block while PNG is loading
  const w = 40 * unit;
  const h = 34 * unit;
  ctx.save();
  ctx.fillStyle = actor.primaryColor || '#34353C';
  ctx.strokeStyle = actor.accentColor || '#FFFFFF';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(cx - w / 2, cy - h, w, h, 4);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

/** Renders ONLY placed building/prop actors on Canvas 2D (used alongside 3D Three.js mode!) */
export function renderPropActors2D(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  actors: SceneActor[],
  currentTime: number,
  options?: ActorRenderOptions,
) {
  const props = actors.filter((a) => a.kind === 'prop');
  if (props.length === 0) return;

  const showGuides = Boolean(options?.showGuides);
  const selectedId = options?.selectedActorId ?? null;
  const aspectRatio = options?.aspectRatio ?? '3:4';

  const evaluated = props
    .map((actor) => ({
      actor,
      pose: evaluateActorAtTime(actor, currentTime, options?.motionEase, aspectRatio),
    }))
    .filter((entry) => entry.pose.visible)
    .sort((a, b) => a.pose.y - b.pose.y);

  for (const { actor, pose } of evaluated) {
    const cx = (pose.x / 100) * w;
    const cy = (pose.y / 100) * h;
    const isSelected = showGuides && actor.id === selectedId;
    const unit = (Math.min(w, h) / 600) * actor.scale;

    if (isSelected) {
      drawSelectionRing(ctx, cx, cy, 30 * unit, currentTime);
    }
    drawPropSpriteActor(ctx, cx, cy, unit, actor);
    if (isSelected) {
      drawActorBadge(ctx, cx, cy - 42 * unit, actor.name, w / 600);
    }
  }
}

export interface ActorRenderOptions {
  /** Show interactive motion path guides & selection halos (false during final video export) */
  showGuides?: boolean;
  selectedActorId?: string | null;
  /** Optional tap ripple animation when user taps a destination on the scene */
  tapRipple?: { x: number; y: number; progress: number } | null;
  /** Optional GSAP motion easing curve used when evaluating keyframes */
  motionEase?: StudioEaseId;
  /** Aspect ratio for true isometric road heading alignment */
  aspectRatio?: AspectRatioId;
  /** Draw subtle road lane & curb boundary indicators in edit preview */
  showRoadGuides?: boolean;
  /** Active scene backdrop id for multi-scene road guide alignment */
  sceneId?: SceneBackdropId;
}

/** Shifts a hex color's luminance cleanly for matte architectural isometric 3-face shading */
function shadeHex(hex: string, factor: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const r = Math.min(255, Math.max(0, Math.round(parseInt(clean.slice(0, 2), 16) * factor)));
  const g = Math.min(255, Math.max(0, Math.round(parseInt(clean.slice(2, 4), 16) * factor)));
  const b = Math.min(255, Math.max(0, Math.round(parseInt(clean.slice(4, 6), 16) * factor)));
  return `rgb(${r}, ${g}, ${b})`;
}

interface Vec3 {
  x: number; // local forward (+front)
  y: number; // local left-right (+right)
  z: number; // local vertical (+up)
}

/**
 * Projects local 3D vehicle coordinates into exact orthonormal orthographic isometric screen
 * coordinates matching the desert gas station artwork (~35.5° elevation, true cos(pitch) vertical scale).
 */
function makeIsoProjector(cx: number, cy: number, screenAngleDeg: number, scale: number) {
  const rad = (screenAngleDeg * Math.PI) / 180;
  // Exact 35.5° isometric elevation (orthonormal screen-Y & depth axes!)
  const pitchRad = (35.5 * Math.PI) / 180;
  const sinIso = Math.sin(pitchRad); // ≈ 0.5807
  const cosIso = Math.cos(pitchRad); // ≈ 0.8141
  const worldYaw = Math.atan2(Math.sin(rad) / sinIso, Math.cos(rad));
  const cosY = Math.cos(worldYaw);
  const sinY = Math.sin(worldYaw);

  const project = (x: number, y: number, z: number): [number, number] => {
    const wx = x * cosY - y * sinY;
    const wy = x * sinY + y * cosY;
    return [cx + wx * scale, cy + wy * sinIso * scale - z * cosIso * scale];
  };

  // True depth toward viewer (larger = closer to camera, exact orthogonal complement of screen Y)
  const depth = (x: number, y: number, z: number): number => {
    const wy = x * sinY + y * cosY;
    return wy * cosIso + z * sinIso;
  };

  // Exact fixed world-space sun ray (upper-left -> right / slightly down-right, never rotates with vehicle!)
  const projectShadow = (x: number, y: number, z: number): [number, number] => {
    const [gx, gy] = project(x, y, 0);
    return [gx + z * 0.92 * scale, gy + z * 0.16 * scale];
  };

  // Exact orthonormal backface test: camera looks from (0, +cosIso, +sinIso) toward origin.
  // Mathematically guarantees at most ONE of Front/Rear and ONE of Left/Right is EVER visible!
  const isFaceVisible = (nx: number, ny: number, nz: number): boolean => {
    const wny = nx * sinY + ny * cosY;
    return wny * cosIso + nz * sinIso > 0.001;
  };

  return { project, depth, projectShadow, isFaceVisible, worldYaw, cosY, sinY, sinIso, cosIso };
}

interface IsoBoxSpec {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
  topColor: string;
  sideColor: string;
  frontColor: string;
  rearColor?: string;
  /** Optional sloped top corners (taper cabin roof like the original desert sedan!) */
  topInsetFront?: number;
  topInsetRear?: number;
  topInsetSide?: number;
  strokeColor?: string;
}

function drawIsoBox(
  ctx: CanvasRenderingContext2D,
  iso: ReturnType<typeof makeIsoProjector>,
  box: IsoBoxSpec,
) {
  const tiF = box.topInsetFront ?? 0;
  const tiR = box.topInsetRear ?? 0;
  const tiS = box.topInsetSide ?? 0;

  // 8 vertices: bottom (b0..b3) and top (t0..t3)
  const b0: Vec3 = { x: box.x0, y: box.y0, z: box.z0 }; // rear-left
  const b1: Vec3 = { x: box.x1, y: box.y0, z: box.z0 }; // front-left
  const b2: Vec3 = { x: box.x1, y: box.y1, z: box.z0 }; // front-right
  const b3: Vec3 = { x: box.x0, y: box.y1, z: box.z0 }; // rear-right

  const t0: Vec3 = { x: box.x0 + tiR, y: box.y0 + tiS, z: box.z1 };
  const t1: Vec3 = { x: box.x1 - tiF, y: box.y0 + tiS, z: box.z1 };
  const t2: Vec3 = { x: box.x1 - tiF, y: box.y1 - tiS, z: box.z1 };
  const t3: Vec3 = { x: box.x0 + tiR, y: box.y1 - tiS, z: box.z1 };

  // True geometric outward normals (incorporating exact windshield slope when inset > 0!)
  const dz = Math.max(0.01, box.z1 - box.z0);
  const fLen = Math.hypot(dz, tiF);
  const rLen = Math.hypot(dz, tiR);
  const sLen = Math.hypot(dz, tiS);

  const faces: Array<{ verts: Vec3[]; normal: [number, number, number]; color: string; isTop?: boolean }> = [
    // Front (+X, sloped if topInsetFront > 0)
    { verts: [b1, b2, t2, t1], normal: [dz / fLen, 0, tiF / fLen], color: box.frontColor },
    // Rear (-X, sloped if topInsetRear > 0)
    { verts: [b3, b0, t0, t3], normal: [-dz / rLen, 0, tiR / rLen], color: box.rearColor ?? box.frontColor },
    // Right side (+Y)
    { verts: [b2, b3, t3, t2], normal: [0, dz / sLen, tiS / sLen], color: box.sideColor },
    // Left side (-Y)
    { verts: [b0, b1, t1, t0], normal: [0, -dz / sLen, tiS / sLen], color: shadeHex(box.sideColor, 0.92) },
    // Top (+Z)
    { verts: [t0, t1, t2, t3], normal: [0, 0, 1], color: box.topColor, isTop: true },
  ];

  // Filter strictly visible faces and sort strictly back-to-front by true viewer depth
  const visibleFaces = faces
    .filter((face) => iso.isFaceVisible(face.normal[0], face.normal[1], face.normal[2]))
    .map((face) => {
      const cx = (face.verts[0].x + face.verts[1].x + face.verts[2].x + face.verts[3].x) * 0.25;
      const cy = (face.verts[0].y + face.verts[1].y + face.verts[2].y + face.verts[3].y) * 0.25;
      const cz = (face.verts[0].z + face.verts[1].z + face.verts[2].z + face.verts[3].z) * 0.25;
      return { face, sortDepth: iso.depth(cx, cy, cz) + (face.isTop ? 1000 : 0) };
    })
    .sort((a, b) => a.sortDepth - b.sortDepth);

  const stroke = box.strokeColor ?? 'rgba(54, 48, 43, 0.36)';
  for (const { face } of visibleFaces) {
    ctx.beginPath();
    face.verts.forEach((v, idx) => {
      const [sx, sy] = iso.project(v.x, v.y, v.z);
      if (idx === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    });
    ctx.closePath();
    ctx.fillStyle = face.color;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 0.72;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
}

/** Draws the hard flat dark-charcoal ground shadow cast along the illustration's sun vector */
function drawIsoGroundShadow(
  ctx: CanvasRenderingContext2D,
  iso: ReturnType<typeof makeIsoProjector>,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  height: number,
) {
  const basePts: Array<[number, number]> = [
    iso.project(x0, y0, 0),
    iso.project(x1, y0, 0),
    iso.project(x1, y1, 0),
    iso.project(x0, y1, 0),
  ];
  const castPts: Array<[number, number]> = [
    iso.projectShadow(x0, y0, height),
    iso.projectShadow(x1, y0, height),
    iso.projectShadow(x1, y1, height),
    iso.projectShadow(x0, y1, height),
  ];

  // Compute convex hull of ground footprint + sun-cast roof silhouette for a razor-sharp architectural shadow
  const pts = [...basePts, ...castPts];
  pts.sort((a, b) => (a[0] === b[0] ? a[1] - b[1] : a[0] - b[0]));
  const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

  const lower: Array<[number, number]> = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: Array<[number, number]> = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  const hull = lower.slice(0, -1).concat(upper.slice(0, -1));
  if (hull.length < 3) return;

  ctx.save();
  ctx.beginPath();
  hull.forEach(([px, py], i) => {
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.closePath();
  ctx.fillStyle = 'rgba(46, 42, 38, 0.56)';
  ctx.fill();
  ctx.restore();
}

/** Draws crisp isometric wheels with dark charcoal tires and cream-white hubcaps (matching the original car!) */
function drawIsoWheels(
  ctx: CanvasRenderingContext2D,
  iso: ReturnType<typeof makeIsoProjector>,
  wheelXs: number[],
  halfW: number,
  radius: number,
  scale: number,
  travelDist: number,
) {
  // Determine which side (+Y or -Y) faces the viewer
  const visibleSideY = iso.isFaceVisible(0, 1, 0) ? halfW + 0.15 : -(halfW + 0.15);
  // True foreshortened wheel ellipse matching vehicle heading so wheels NEVER skew sideways during turns
  const sideForeshorten = Math.max(0.38, Math.abs(iso.cosY));
  const rx = Math.max(1.5, radius * sideForeshorten * 0.88 * scale);
  const ry = Math.max(2.0, radius * iso.cosIso * 1.04 * scale);
  const tilt = Math.atan2(iso.sinY * iso.sinIso, iso.cosY) * 0.25;
  const spin = travelDist * 0.9;

  for (const wx of wheelXs) {
    const [sx, sy] = iso.project(wx, visibleSideY, radius * 0.82);
    ctx.save();
    ctx.translate(sx, sy);

    // Outer dark charcoal tire
    ctx.fillStyle = '#36322E';
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, tilt, 0, Math.PI * 2);
    ctx.fill();

    // Crisp cream-white hubcap matching the original static desert sedan!
    ctx.fillStyle = '#EDE7DF';
    ctx.beginPath();
    ctx.ellipse(0, 0, rx * 0.56, ry * 0.56, tilt, 0, Math.PI * 2);
    ctx.fill();

    // Subtle rotating lug mark so wheel motion reads naturally when moving
    ctx.strokeStyle = '#7E776E';
    ctx.lineWidth = Math.max(0.6, 0.55 * scale);
    ctx.beginPath();
    ctx.moveTo(Math.cos(spin) * rx * 0.34, Math.sin(spin) * ry * 0.34);
    ctx.lineTo(-Math.cos(spin) * rx * 0.34, -Math.sin(spin) * ry * 0.34);
    ctx.stroke();

    ctx.restore();
  }
}

/** Draws subtle road lane centerlines & curb boundaries during editor preview (never exported) */
export function drawRoadPhysicsGuides(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  sceneId: SceneBackdropId = 'desert-station',
) {
  ctx.save();
  ctx.strokeStyle = 'rgba(0, 202, 224, 0.28)';
  ctx.lineWidth = 1.25 * (w / 600);
  ctx.setLineDash([7 * (w / 600), 7 * (w / 600)]);

  if (sceneId === 'night-farm') {
    ctx.beginPath();
    ctx.moveTo(0.04 * w, getNightFarmRoadCenterY(4) * 0.01 * h);
    ctx.lineTo(0.96 * w, getNightFarmRoadCenterY(96) * 0.01 * h);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (sceneId === 'country-chapel') {
    ctx.beginPath();
    ctx.moveTo(0.04 * w, getChapelRoadAY(4) * 0.01 * h);
    ctx.lineTo(0.96 * w, getChapelRoadAY(96) * 0.01 * h);
    ctx.moveTo(0.16 * w, getChapelRoadBY(16) * 0.01 * h);
    ctx.lineTo(0.96 * w, getChapelRoadBY(96) * 0.01 * h);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (sceneId === 'smart-campus-3d') {
    ctx.beginPath();
    ctx.moveTo(0.18 * w, (85.2 - 0.19 * 18) * 0.01 * h);
    ctx.lineTo(0.88 * w, (85.2 - 0.19 * 88) * 0.01 * h);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (sceneId === 'highway-convoy') {
    ctx.beginPath();
    for (const b of CONVOY_LANE_INTERCEPTS) {
      const y1 = b + CONVOY_ROAD_SLOPE * 6;
      const y2 = b + CONVOY_ROAD_SLOPE * 94;
      ctx.moveTo(0.06 * w, y1 * 0.01 * h);
      ctx.lineTo(0.94 * w, y2 * 0.01 * h);
    }
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Default: Desert Station highway & curved apron
  ctx.beginPath();
  ctx.moveTo(0.03 * w, (getHighwayCurbs(3).laneSeY + getHighwayCurbs(3).laneNwY) * 0.5 * 0.01 * h);
  ctx.lineTo(0.97 * w, (getHighwayCurbs(97).laneSeY + getHighwayCurbs(97).laneNwY) * 0.5 * 0.01 * h);
  ctx.stroke();

  // Lower curb keep-out border highlight
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(255, 196, 102, 0.22)';
  ctx.lineWidth = 1.1 * (w / 600);
  ctx.beginPath();
  ctx.moveTo(0.03 * w, getHighwayCurbs(3).safeBottomY * 0.01 * h);
  ctx.lineTo(0.97 * w, getHighwayCurbs(97).safeBottomY * 0.01 * h);
  ctx.stroke();

  // Gas station curved apron drivable outline
  ctx.strokeStyle = 'rgba(0, 202, 224, 0.2)';
  ctx.beginPath();
  STATION_APRON_POLYGON.forEach((pt, idx) => {
    const px = (pt.x / 100) * w;
    const py = (pt.y / 100) * h;
    if (idx === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

/**
 * Renders all Scene Studio actors (cars, characters & placed isometric props) sorted naturally by Y-depth.
 */
export function renderSceneActors(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  actors: SceneActor[],
  currentTime: number,
  options?: ActorRenderOptions,
) {
  if (!actors || actors.length === 0) return;

  const showGuides = Boolean(options?.showGuides);
  const selectedId = options?.selectedActorId ?? null;
  const aspectRatio = options?.aspectRatio ?? '3:4';

  if (showGuides && options?.showRoadGuides) {
    drawRoadPhysicsGuides(ctx, w, h, options?.sceneId ?? 'desert-station');
  }

  // 1. Draw motion path trajectories first (underneath actors) in editor preview mode
  if (showGuides) {
    for (const actor of actors) {
      if (actor.keyframes.length < 2) continue;
      drawActorMotionPath(ctx, w, h, actor, actor.id === selectedId);
    }

    if (options?.tapRipple) {
      const { x, y, progress } = options.tapRipple;
      const rx = (x / 100) * w;
      const ry = (y / 100) * h;
      const radius = (8 + progress * 24) * (w / 600);
      ctx.save();
      ctx.strokeStyle = `rgba(0, 202, 224, ${Math.max(0, 1 - progress)})`;
      ctx.lineWidth = 2.2 * (w / 600);
      ctx.beginPath();
      ctx.arc(rx, ry, radius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = `rgba(0, 202, 224, ${Math.max(0, 0.7 - progress * 0.7)})`;
      ctx.beginPath();
      ctx.arc(rx, ry, 4 * (w / 600), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // 2. Evaluate all visible actors, apply vehicle-to-vehicle traffic yielding & depth-sort by Y
  const evaluated = actors
    .map((actor) => ({
      actor,
      pose: evaluateActorAtTime(actor, currentTime, options?.motionEase, aspectRatio),
    }))
    .filter((entry) => entry.pose.visible)
    .sort((a, b) => a.pose.y - b.pose.y);

  const yieldMap = computeTrafficYieldMap(
    evaluated.map((e) => ({
      actor: e.actor,
      x: e.pose.x,
      y: e.pose.y,
      angleDeg: e.pose.angleDeg,
      isMoving: e.pose.isMoving,
    })),
  );

  // 3. Render each actor matching exact desert-station scale & architectural lighting
  for (const { actor, pose } of evaluated) {
    const cx = (pose.x / 100) * w;
    const cy = (pose.y / 100) * h;
    const isSelected = showGuides && actor.id === selectedId;
    const depthPerspective = 0.92 + (pose.y / 100) * 0.16;
    const unit = (Math.min(w, h) / 600) * actor.scale * depthPerspective;
    const traffic = yieldMap.get(actor.id);
    const isBraking = pose.isBraking || Boolean(traffic?.isYielding);

    if (isSelected) {
      drawSelectionRing(
        ctx,
        cx,
        cy,
        actor.kind === 'car' ? 24 * unit : actor.kind === 'prop' ? 30 * unit : 13 * unit,
        currentTime,
      );
    }

    if (actor.kind === 'prop') {
      drawPropSpriteActor(ctx, cx, cy, unit, actor);
    } else if (actor.kind === 'car') {
      drawIsometricArchitecturalCar(
        ctx,
        cx,
        cy,
        unit,
        actor.modelId as CarModelId,
        actor.primaryColor,
        actor.accentColor,
        pose.angleDeg,
        pose.isMoving,
        isBraking,
        pose.travelDist,
        currentTime,
      );
    } else {
      drawIsometricPerson(
        ctx,
        cx,
        cy,
        unit,
        actor.modelId as PersonModelId,
        actor.primaryColor,
        actor.accentColor,
        pose.angleDeg,
        pose.isMoving,
        pose.walkPhase,
      );
    }

    if (isSelected) {
      drawActorBadge(
        ctx,
        cx,
        cy - (actor.kind === 'car' ? 22 : actor.kind === 'prop' ? 42 : 28) * unit,
        actor.name,
        w / 600,
      );
    }
  }
}

function drawActorMotionPath(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  actor: SceneActor,
  isSelected: boolean,
) {
  const kfs = actor.keyframes;
  const scale = w / 600;
  const smoothPts = sampleActorSmoothPath(actor);

  ctx.save();
  ctx.beginPath();
  smoothPts.forEach((pt, idx) => {
    const px = (pt.x / 100) * w;
    const py = (pt.y / 100) * h;
    if (idx === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });

  ctx.strokeStyle = isSelected ? 'rgba(0, 202, 224, 0.92)' : 'rgba(255, 255, 255, 0.3)';
  ctx.lineWidth = (isSelected ? 2.2 : 1.3) * scale;
  ctx.setLineDash([6 * scale, 4.5 * scale]);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.setLineDash([]);

  if (isSelected) {
    const stride = kfs.length > 14 ? Math.ceil(kfs.length / 10) : 1;
    for (let i = 0; i < kfs.length; i += stride) {
      const kf = kfs[i];
      const px = (kf.x / 100) * w;
      const py = (kf.y / 100) * h;

      ctx.fillStyle = i === 0 ? '#FFFFFF' : '#00CAE0';
      ctx.strokeStyle = '#0A1A1E';
      ctx.lineWidth = 1.4 * scale;
      ctx.beginPath();
      ctx.arc(px, py, (i === kfs.length - 1 ? 4.4 : 3.2) * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      if (i + stride < kfs.length) {
        const next = kfs[i + stride];
        const nx = (next.x / 100) * w;
        const ny = (next.y / 100) * h;
        if (Math.hypot(nx - px, ny - py) > 28 * scale) {
          const mx = (px + nx) / 2;
          const my = (py + ny) / 2;
          const ang = Math.atan2(ny - py, nx - px);
          ctx.save();
          ctx.translate(mx, my);
          ctx.rotate(ang);
          ctx.fillStyle = '#00CAE0';
          ctx.beginPath();
          ctx.moveTo(4.5 * scale, 0);
          ctx.lineTo(-3.5 * scale, -3.5 * scale);
          ctx.lineTo(-3.5 * scale, 3.5 * scale);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      }
    }
  }

  ctx.restore();
}

function drawSelectionRing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  time: number,
) {
  const pulse = 1 + Math.sin(time * 4) * 0.05;
  ctx.save();
  ctx.strokeStyle = '#00CAE0';
  ctx.lineWidth = 1.8;
  ctx.setLineDash([4.5, 3.5]);
  ctx.beginPath();
  ctx.ellipse(cx, cy + radius * 0.1, radius * pulse, radius * 0.54 * pulse, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

function drawActorBadge(
  ctx: CanvasRenderingContext2D,
  cx: number,
  topY: number,
  label: string,
  scale: number,
) {
  ctx.save();
  const fontSize = Math.max(9.5, Math.round(10.5 * scale));
  ctx.font = `600 ${fontSize}px "IBM Plex Sans Arabic", sans-serif`;
  const padX = 6.5 * scale;
  const w = ctx.measureText(label).width + padX * 2;
  const h = fontSize + 6.5 * scale;
  const x = cx - w / 2;
  const y = topY - h;

  ctx.fillStyle = 'rgba(14, 18, 22, 0.85)';
  ctx.strokeStyle = 'rgba(0, 202, 224, 0.85)';
  ctx.lineWidth = 1.1 * scale;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 5.5 * scale);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, cx, y + h / 2);
  ctx.restore();
}

/**
 * Draws TRUE orthographic isometric architectural vehicles matching the EXACT aesthetic,
 * proportions, pale side windows, cream hubcaps & sharp flat directional charcoal shadow
 * of the original highway car in `public/scenes/desert-station.jpg`!
 */
export function drawIsometricArchitecturalCar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  unit: number,
  modelId: CarModelId,
  primary: string,
  accent: string,
  angleDeg: number,
  isMoving: boolean,
  isBraking: boolean,
  travelDist: number,
  time: number,
) {
  // Subtle micro suspension feel (NOT cartoonish bounce!)
  const settle = isMoving ? Math.sin(travelDist * 1.4) * 0.25 * unit : 0;
  // Base scale calibrated so sedan total length ≈ 42px on 600x800 (matching the original 55px car on 736x981!)
  const isoScale = 1.58 * unit;
  const iso = makeIsoProjector(cx, cy + settle, angleDeg, isoScale);

  const topCol = primary;
  const sideCol = shadeHex(primary, 0.87);
  const frontCol = shadeHex(primary, 0.74);
  const rearCol = shadeHex(primary, 0.78);
  const glassSide = '#DCE2E6'; // Exact pale sky-grey side glass of original car!
  const glassFront = '#9CA6AD'; // Exact muted dusty-slate front windshield of original car!

  if (modelId === 'moto') {
    drawIsoGroundShadow(ctx, iso, -9, 9, -3.2, 3.2, 7.5);
    drawIsoWheels(ctx, iso, [-6.5, 6.5], 1.2, 2.3, isoScale, travelDist);
    // Bike chassis
    drawIsoBox(ctx, iso, {
      x0: -7.5, x1: 7.5, y0: -2.0, y1: 2.0, z0: 1.8, z1: 4.8,
      topColor: topCol, sideColor: sideCol, frontColor: frontCol,
    });
    // Rider torso & helmet
    drawIsoBox(ctx, iso, {
      x0: -3.2, x1: 1.8, y0: -2.2, y1: 2.2, z0: 4.8, z1: 9.2,
      topColor: accent, sideColor: shadeHex(accent, 0.86), frontColor: shadeHex(accent, 0.75),
    });
    const [hx, hy] = iso.project(-0.4, 0, 10.8);
    ctx.fillStyle = '#EFEBE3';
    ctx.strokeStyle = 'rgba(48,43,39,0.5)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(hx, hy, 2.5 * isoScale, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    return;
  }

  // Exact proportions per vehicle archetype (all fitting cleanly inside 1 highway lane!)
  const halfL =
    modelId === 'truck'
      ? 16.5
      : modelId === 'van' || modelId === 'pickup'
        ? 14.2
        : modelId === 'suv'
          ? 13.8
          : modelId === 'sport'
            ? 13.4
            : 13.2; // sedan & police exact sibling length of original car
  const halfW =
    modelId === 'truck' ? 5.8 : modelId === 'van' || modelId === 'suv' ? 5.4 : 5.1;
  const bodyH =
    modelId === 'truck' ? 4.4 : modelId === 'sport' ? 3.5 : modelId === 'suv' ? 4.8 : 4.2;
  const roofTopZ =
    modelId === 'truck'
      ? 11.4
      : modelId === 'van'
        ? 9.2
        : modelId === 'suv'
          ? 8.8
          : modelId === 'sport'
            ? 6.6
            : 7.6;

  // 1. Sharp flat dark-charcoal ground shadow matching the desert station artwork
  drawIsoGroundShadow(ctx, iso, -halfL, halfL, -halfW, halfW, roofTopZ * 0.88);

  // 2. Lower body shell
  drawIsoBox(ctx, iso, {
    x0: -halfL,
    x1: halfL,
    y0: -halfW,
    y1: halfW,
    z0: 1.5,
    z1: 1.5 + bodyH,
    topColor: topCol,
    sideColor: sideCol,
    frontColor: frontCol,
    rearColor: rearCol,
  });

  // 3. Archetype-specific upper cabin / cargo / roof details (sorted strictly back-to-front by viewer depth!)
  if (modelId === 'truck') {
    const drawCargo = () => {
      drawIsoBox(ctx, iso, {
        x0: -halfL + 0.4,
        x1: 5.5,
        y0: -halfW + 0.2,
        y1: halfW - 0.2,
        z0: 1.5 + bodyH,
        z1: roofTopZ,
        topColor: topCol,
        sideColor: shadeHex(topCol, 0.88),
        frontColor: shadeHex(topCol, 0.78),
      });
      drawIsoBox(ctx, iso, {
        x0: -halfL + 0.3,
        x1: 5.6,
        y0: -halfW,
        y1: halfW + 0.08,
        z0: 6.4,
        z1: 7.6,
        topColor: accent,
        sideColor: accent,
        frontColor: shadeHex(accent, 0.85),
      });
    };
    const drawCab = () => {
      drawIsoBox(ctx, iso, {
        x0: 6.2,
        x1: halfL - 0.3,
        y0: -halfW + 0.4,
        y1: halfW - 0.4,
        z0: 1.5 + bodyH,
        z1: 9.6,
        topColor: accent,
        sideColor: glassSide,
        frontColor: glassFront,
        topInsetFront: 0.9,
        topInsetSide: 0.3,
      });
      drawIsoBox(ctx, iso, {
        x0: 6.4,
        x1: halfL - 1.1,
        y0: -halfW + 0.7,
        y1: halfW - 0.7,
        z0: 9.4,
        z1: 10.0,
        topColor: accent,
        sideColor: shadeHex(accent, 0.86),
        frontColor: shadeHex(accent, 0.78),
      });
    };
    if (iso.depth(-5, 0, 8) <= iso.depth(11, 0, 8)) {
      drawCargo();
      drawCab();
    } else {
      drawCab();
      drawCargo();
    }
  } else if (modelId === 'pickup') {
    const drawBed = () => {
      drawIsoBox(ctx, iso, {
        x0: -halfL + 1.0,
        x1: -1.5,
        y0: -halfW + 0.9,
        y1: halfW - 0.9,
        z0: 1.5 + bodyH - 0.2,
        z1: 1.5 + bodyH + 0.35,
        topColor: '#504C47',
        sideColor: '#3E3B37',
        frontColor: '#3E3B37',
      });
      drawIsoBox(ctx, iso, {
        x0: -halfL + 2.8,
        x1: -6.2,
        y0: -2.6,
        y1: 2.6,
        z0: 1.5 + bodyH + 0.2,
        z1: 1.5 + bodyH + 2.3,
        topColor: '#C59E72',
        sideColor: '#A6835C',
        frontColor: '#8B6D4C',
      });
    };
    const drawCabin = () => {
      drawIsoBox(ctx, iso, {
        x0: -1.2,
        x1: 7.4,
        y0: -halfW + 0.55,
        y1: halfW - 0.55,
        z0: 1.5 + bodyH,
        z1: 8.1,
        topColor: topCol,
        sideColor: glassSide,
        frontColor: glassFront,
        topInsetFront: 1.8,
        topInsetRear: 0.5,
        topInsetSide: 0.45,
      });
    };
    if (iso.depth(-8, 0, 7) <= iso.depth(3, 0, 7)) {
      drawBed();
      drawCabin();
    } else {
      drawCabin();
      drawBed();
    }
  } else if (modelId === 'van') {
    // Full-length camper van greenhouse + two-tone roof cap
    drawIsoBox(ctx, iso, {
      x0: -halfL + 0.9,
      x1: halfL - 1.2,
      y0: -halfW + 0.45,
      y1: halfW - 0.45,
      z0: 1.5 + bodyH,
      z1: roofTopZ - 0.7,
      topColor: accent,
      sideColor: glassSide,
      frontColor: glassFront,
      topInsetFront: 1.5,
      topInsetRear: 0.6,
      topInsetSide: 0.35,
    });
    drawIsoBox(ctx, iso, {
      x0: -halfL + 1.5,
      x1: halfL - 2.6,
      y0: -halfW + 0.8,
      y1: halfW - 0.8,
      z0: roofTopZ - 0.7,
      z1: roofTopZ,
      topColor: accent,
      sideColor: shadeHex(accent, 0.88),
      frontColor: shadeHex(accent, 0.8),
    });
  } else if (modelId === 'suv') {
    // Tall boxy 4x4 SUV cabin extending to rear
    drawIsoBox(ctx, iso, {
      x0: -halfL + 1.2,
      x1: 6.2,
      y0: -halfW + 0.5,
      y1: halfW - 0.5,
      z0: 1.5 + bodyH,
      z1: roofTopZ,
      topColor: topCol,
      sideColor: glassSide,
      frontColor: glassFront,
      topInsetFront: 1.9,
      topInsetRear: 0.7,
      topInsetSide: 0.4,
    });
    // Subtle roof rail rack
    drawIsoBox(ctx, iso, {
      x0: -halfL + 2.8,
      x1: 3.4,
      y0: -3.2,
      y1: 3.2,
      z0: roofTopZ,
      z1: roofTopZ + 0.6,
      topColor: accent,
      sideColor: shadeHex(accent, 0.85),
      frontColor: shadeHex(accent, 0.75),
    });
  } else {
    // Classic Sedan / Sport Coupe / Police Patrol — matching the exact original desert sedan geometry!
    const cabBack = modelId === 'sport' ? -7.6 : -7.4;
    const cabFront = modelId === 'sport' ? 5.6 : 6.0;
    drawIsoBox(ctx, iso, {
      x0: cabBack,
      x1: cabFront,
      y0: -halfW + 0.55,
      y1: halfW - 0.55,
      z0: 1.5 + bodyH,
      z1: roofTopZ,
      topColor: modelId === 'police' ? accent : topCol,
      sideColor: glassSide,
      frontColor: glassFront,
      rearColor: '#AAB2B8',
      topInsetFront: 2.2,
      topInsetRear: 1.6,
      topInsetSide: 0.45,
    });

    if (modelId === 'sport') {
      // Sleek rear wing
      drawIsoBox(ctx, iso, {
        x0: -halfL + 0.5,
        x1: -halfL + 2.4,
        y0: -halfW + 0.4,
        y1: halfW - 0.4,
        z0: 1.5 + bodyH + 0.9,
        z1: 1.5 + bodyH + 1.5,
        topColor: accent,
        sideColor: shadeHex(accent, 0.85),
        frontColor: shadeHex(accent, 0.75),
      });
    } else if (modelId === 'police') {
      // Compact red/blue desert patrol roof lightbar
      const flash = Math.floor(time * 6) % 2 === 0;
      drawIsoBox(ctx, iso, {
        x0: -1.8, x1: 0.6, y0: -2.6, y1: 0, z0: roofTopZ, z1: roofTopZ + 1.0,
        topColor: flash ? '#3AD8FF' : '#266C85',
        sideColor: flash ? '#22BBE6' : '#1E5568',
        frontColor: flash ? '#5CE4FF' : '#266C85',
      });
      drawIsoBox(ctx, iso, {
        x0: -1.8, x1: 0.6, y0: 0, y1: 2.6, z0: roofTopZ, z1: roofTopZ + 1.0,
        topColor: !flash ? '#FF5252' : '#852D2D',
        sideColor: !flash ? '#E03B3B' : '#6A2222',
        frontColor: !flash ? '#FF6B6B' : '#852D2D',
      });
    }
  }

  // 4. Crisp isometric wheels with dark tires & cream-white hubcaps (exact signature of original car!)
  const wheelXs =
    modelId === 'truck'
      ? [-halfL + 4.2, -halfL + 8.0, halfL - 3.6]
      : [-halfL + 3.8, halfL - 3.8];
  drawIsoWheels(ctx, iso, wheelXs, halfW, modelId === 'truck' ? 2.4 : 2.1, isoScale, travelDist);

  // 5. Subtle architectural headlights & realistic red brake lights when slowing/yielding!
  for (const side of [-1, 1]) {
    const [hx, hy] = iso.project(halfL + 0.1, side * (halfW - 1.4), 2.9);
    ctx.fillStyle = isMoving ? '#FFF4CE' : '#EAE3CF';
    ctx.beginPath();
    ctx.arc(hx, hy, 1.05 * isoScale, 0, Math.PI * 2);
    ctx.fill();

    const [tx, ty] = iso.project(-halfL - 0.1, side * (halfW - 1.4), 3.0);
    ctx.fillStyle = isBraking ? '#FF3B30' : '#A9463E';
    ctx.beginPath();
    ctx.arc(tx, ty, (isBraking ? 1.35 : 0.95) * isoScale, 0, Math.PI * 2);
    ctx.fill();
    if (isBraking) {
      ctx.fillStyle = 'rgba(255, 59, 48, 0.32)';
      ctx.beginPath();
      ctx.arc(tx, ty, 3.2 * isoScale, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/**
 * Draws minimalist architectural isometric pedestrians calibrated to the desert gas station scale
 * (human height ≈ 1.75m relative to the 1.45m tall sedan, casting the exact same flat dark shadow!).
 */
export function drawIsometricPerson(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  unit: number,
  modelId: PersonModelId,
  primary: string,
  accent: string,
  angleDeg: number,
  isMoving: boolean,
  walkPhase: number,
) {
  const facingLeft = Math.cos((angleDeg * Math.PI) / 180) < 0;
  const stride = isMoving ? Math.sin(walkPhase) : 0;
  const bob = isMoving ? Math.abs(Math.cos(walkPhase)) * 1.1 * unit : 0;
  const s = 0.78 * unit; // True architectural scale relative to the cars & station door!

  ctx.save();
  ctx.translate(cx, cy);

  // Exact matching flat dark charcoal architectural shadow cast right / slightly down-right!
  ctx.save();
  ctx.fillStyle = 'rgba(46, 42, 38, 0.68)';
  ctx.beginPath();
  ctx.moveTo(-2.5 * s, 0.5 * s);
  ctx.lineTo(2.5 * s, -0.5 * s);
  ctx.lineTo(22 * s, 4.2 * s);
  ctx.lineTo(17 * s, 6.0 * s);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  ctx.scale(facingLeft ? -1 : 1, 1);

  // Legs with calm natural human stride
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2.8 * s;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-1.4 * s, -9 * s - bob);
  ctx.lineTo((-1.4 + stride * 4.2) * s, 0);
  ctx.moveTo(1.4 * s, -9 * s - bob);
  ctx.lineTo((1.4 - stride * 4.2) * s, 0);
  ctx.stroke();

  // Back arm
  ctx.strokeStyle = shadeHex(primary, 0.85);
  ctx.lineWidth = 2.2 * s;
  ctx.beginPath();
  ctx.moveTo(0, -18 * s - bob);
  ctx.lineTo((-stride * 4 - 2.4) * s, -11.5 * s - bob);
  ctx.stroke();

  // Torso jacket (matte architectural palette)
  ctx.fillStyle = primary;
  ctx.strokeStyle = 'rgba(46, 42, 38, 0.45)';
  ctx.lineWidth = 0.8 * s;
  ctx.beginPath();
  ctx.roundRect(-4.4 * s, -20.5 * s - bob, 8.8 * s, 12.2 * s, 3.2 * s);
  ctx.fill();
  ctx.stroke();

  // Front arm + prop
  const handX = (stride * 4 + 3.2) * s;
  const handY = -11 * s - bob;
  ctx.strokeStyle = primary;
  ctx.lineWidth = 2.2 * s;
  ctx.beginPath();
  ctx.moveTo(1.2 * s, -18 * s - bob);
  ctx.lineTo(handX, handY);
  ctx.stroke();

  if (modelId === 'traveler') {
    ctx.fillStyle = '#8F6449';
    ctx.beginPath();
    ctx.roundRect(handX - 1.5 * s, handY, 6.2 * s, 8 * s, 1.5 * s);
    ctx.fill();
  } else if (modelId === 'photographer') {
    ctx.fillStyle = '#2A2D32';
    ctx.fillRect(3.2 * s, -17 * s - bob, 4.8 * s, 3.4 * s);
  }

  // Head
  ctx.fillStyle = modelId === 'biker' ? '#363A42' : '#E7C2A2';
  ctx.beginPath();
  ctx.arc(0, -24.5 * s - bob, 4.0 * s, 0, Math.PI * 2);
  ctx.fill();

  // Headwear
  if (modelId === 'explorer') {
    ctx.fillStyle = '#755C40';
    ctx.beginPath();
    ctx.ellipse(0, -27 * s - bob, 6.8 * s, 1.8 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, -27.8 * s - bob, 3.4 * s, Math.PI, 0);
    ctx.fill();
  } else if (modelId === 'attendant') {
    ctx.fillStyle = '#D57367';
    ctx.beginPath();
    ctx.arc(0, -26.4 * s - bob, 4.1 * s, Math.PI, 0);
    ctx.fill();
    ctx.fillRect(0, -26.8 * s - bob, 5.2 * s, 1.4 * s);
  } else if (modelId === 'biker') {
    ctx.fillStyle = '#00CAE0';
    ctx.fillRect(0.8 * s, -25.8 * s - bob, 3.2 * s, 1.8 * s);
  } else {
    ctx.fillStyle = '#38302B';
    ctx.beginPath();
    ctx.arc(-0.4 * s, -26 * s - bob, 3.8 * s, Math.PI * 0.9, Math.PI * 2.05);
    ctx.fill();
  }

  ctx.restore();
}

const previewCache = new Map<string, string>();

/**
 * Generates a cached crisp isometric preview data URL for ANY built-in or user-created
 * asset in the Vehicles & People Library UI!
 */
export function getVaultActorPreviewUrl(
  kind: ActorKind,
  modelId: CarModelId | PersonModelId,
  customPrimaryColor?: string,
  customAccentColor?: string,
): string {
  const entry = getVaultEntry(kind, modelId);
  const primary = customPrimaryColor || entry.primaryColor;
  const accent = customAccentColor || entry.accentColor;
  const key = `${kind}:${modelId}:${primary}:${accent}`;
  const cached = previewCache.get(key);
  if (cached) return cached;
  if (typeof document === 'undefined') return '';

  const canvas = document.createElement('canvas');
  canvas.width = 132;
  canvas.height = 88;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Subtle desert highway diagonal band behind the vehicle thumbnail so it immediately reads in context
  ctx.fillStyle = 'rgba(172, 166, 160, 0.2)';
  ctx.beginPath();
  ctx.moveTo(0, 34);
  ctx.lineTo(132, 74);
  ctx.lineTo(132, 88);
  ctx.lineTo(0, 56);
  ctx.closePath();
  ctx.fill();

  if (kind === 'car') {
    drawIsometricArchitecturalCar(
      ctx,
      62,
      54,
      1.32,
      modelId as CarModelId,
      primary,
      accent,
      32.4,
      false,
      false,
      0,
      0,
    );
  } else {
    drawIsometricPerson(
      ctx,
      62,
      70,
      1.95,
      modelId as PersonModelId,
      primary,
      accent,
      20,
      true,
      0.8,
    );
  }

  const url = canvas.toDataURL('image/png');
  previewCache.set(key, url);
  return url;
}
