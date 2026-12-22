import * as THREE from "three/webgpu";
import type { JoinedBuilding, SpatialDataset } from "../types/spatial";
import {
  build7504AccessPath,
  createBackhoeRig,
  createConcreteTruckRig,
  createDumpTruckRig,
  createFinishVanRig,
  createFramingCrewRig,
  createLumberTruckRig,
  type BackhoeRig,
  type ConcreteTruckRig,
  type DumpTruckRig,
  type FinishVanRig,
  type FramingCrewRig,
  type LumberTruckRig,
  type TerrainRoadPath,
} from "./constructionVehicles";
import {
  create7504ElevationTextures,
  type Hero7504Textures,
} from "./elevationTexturing";
import type { LotExcavationState } from "./terrain";
import {
  DEFAULT_BUILD_DURATION_YEARS,
  describeNineMonthBuildStage,
  type ConstructionStageSummary,
} from "./timeline";

interface StickPiece {
  matrix: THREE.Matrix4;
  appearStart: number;
  appearEnd: number;
}

export interface PilotConstructionRig {
  building: JoinedBuilding;
  group: THREE.Group;
  pickables: THREE.Object3D[];
  update: (year: number, elapsedSec: number) => {
    isBuilt: boolean;
    excavation: LotExcavationState;
    stage: ConstructionStageSummary;
  };
  updateCameraBearing: (bearingRad: number) => void;
  setRoofNumbersVisible: (visible: boolean) => void;
  setHighlighted: (highlighted: boolean) => void;
  dispose: () => void;
}

const FOUNDATION_TOP_Y = 0.65;
const BASEMENT_FLOOR_Y = -2.45;
const FIRST_FLOOR_H = 3.25;
const SECOND_FLOOR_H = 3.0;
const GARAGE_WALL_H = 3.65;

const FIRST_TOP_Y = FOUNDATION_TOP_Y + FIRST_FLOOR_H; // 3.90
const SECOND_TOP_Y = FIRST_TOP_Y + SECOND_FLOOR_H; // 6.90
const GARAGE_TOP_Y = FOUNDATION_TOP_Y + GARAGE_WALL_H; // 4.30

// Exact principal-axis massing bounds of 7504's GIS footprint (rotated -0.0455 rad around Y)
// Unified single source of truth shared identically by excavation pit, formwork, poured concrete
// basement walls, stick framing, exterior siding, and above-grade foundation cladding.
const HOUSE_YAW_RAD = -0.0455;

const MAIN_MIN_X = -10.82;
const MAIN_MAX_X = 7.76;
const MAIN_MIN_Z = -8.77;
const MAIN_MAX_Z = 4.43;

const GARAGE_MIN_X = -0.43;
const GARAGE_MAX_X = MAIN_MAX_X; // Flush continuous East wall
const GARAGE_MIN_Z = MAIN_MAX_Z; // Flush L-junction with South main wall
const GARAGE_MAX_Z = 10.26;

const PORTICO_MIN_X = -6.91;
const PORTICO_MAX_X = -3.50;
const PORTICO_MIN_Z = MAIN_MAX_Z;
const PORTICO_MAX_Z = 6.19;

/** Ordered CW (positive XZ signed area) 6-vertex L-shaped footprint perimeter in alignedHouseRoot space */
const HOUSE_PERIMETER_PTS: ReadonlyArray<[number, number]> = [
  [MAIN_MIN_X, MAIN_MIN_Z],     // NW main
  [MAIN_MAX_X, MAIN_MIN_Z],     // NE main
  [GARAGE_MAX_X, GARAGE_MAX_Z], // SE garage
  [GARAGE_MIN_X, GARAGE_MAX_Z], // SW garage
  [GARAGE_MIN_X, MAIN_MAX_Z],   // Inner L-corner
  [MAIN_MIN_X, MAIN_MAX_Z],     // SW main
];

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smooth01(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

function ramp(value: number, start: number, end: number): number {
  if (end <= start) return value >= end ? 1 : 0;
  return clamp01((value - start) / (end - start));
}

function makeStickMatrix(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  thicknessX: number,
  thicknessZ: number
): THREE.Matrix4 {
  const start = new THREE.Vector3(ax, ay, az);
  const end = new THREE.Vector3(bx, by, bz);
  const dir = end.clone().sub(start);
  const len = dir.length();
  const mid = start.clone().add(end).multiplyScalar(0.5);
  const quat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    len > 1e-5 ? dir.normalize() : new THREE.Vector3(0, 1, 0)
  );
  const scale = new THREE.Vector3(thicknessX, Math.max(0.01, len), thicknessZ);
  return new THREE.Matrix4().compose(mid, quat, scale);
}

/**
 * Build a clean hipped roof geometry over an axis-aligned rectangular footprint
 * with overhangs and proper outward normals & tiled roof UVs.
 */
function buildHippedRoofGeometry(
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  eaveY: number,
  peakY: number,
  ridgeAlongX: boolean,
  overhang = 0.55
): THREE.BufferGeometry {
  const x0 = minX - overhang;
  const x1 = maxX + overhang;
  const z0 = minZ - overhang;
  const z1 = maxZ + overhang;
  const w = x1 - x0;
  const d = z1 - z0;
  const cx = (x0 + x1) * 0.5;
  const cz = (z0 + z1) * 0.5;

  const ridgeHalf = ridgeAlongX
    ? Math.max(0.4, (w - d * 0.65) * 0.5)
    : Math.max(0.4, (d - w * 0.65) * 0.5);

  const r0: [number, number, number] = ridgeAlongX
    ? [cx - ridgeHalf, peakY, cz]
    : [cx, peakY, cz - ridgeHalf];
  const r1: [number, number, number] = ridgeAlongX
    ? [cx + ridgeHalf, peakY, cz]
    : [cx, peakY, cz + ridgeHalf];

  const cNW: [number, number, number] = [x0, eaveY, z0];
  const cNE: [number, number, number] = [x1, eaveY, z0];
  const cSE: [number, number, number] = [x1, eaveY, z1];
  const cSW: [number, number, number] = [x0, eaveY, z1];

  const positions: number[] = [];
  const uvs: number[] = [];

  const pushTri = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number]
  ) => {
    // Ensure upward-facing normal (+Y)
    const abx = b[0] - a[0];
    const abz = b[2] - a[2];
    const acx = c[0] - a[0];
    const acz = c[2] - a[2];
    const ny = abz * acx - abx * acz;
    const [p0, p1, p2] = ny >= 0 ? [a, b, c] : [a, c, b];
    positions.push(...p0, ...p1, ...p2);
    // Planar top-down UVs in world meters scaled nicely for shingle tiling
    uvs.push(
      p0[0] * 0.14, p0[2] * 0.14,
      p1[0] * 0.14, p1[2] * 0.14,
      p2[0] * 0.14, p2[2] * 0.14
    );
  };

  if (ridgeAlongX) {
    // North slope (cNW, cNE, r1, r0)
    pushTri(cNW, cNE, r1);
    pushTri(cNW, r1, r0);
    // South slope (cSW, r0, r1, cSE)
    pushTri(cSW, r0, r1);
    pushTri(cSW, r1, cSE);
    // West hip (cNW, r0, cSW)
    pushTri(cNW, r0, cSW);
    // East hip (cNE, cSE, r1)
    pushTri(cNE, cSE, r1);
  } else {
    // West slope (cNW, cSW, r1, r0)
    pushTri(cNW, cSW, r1);
    pushTri(cNW, r1, r0);
    // East slope (cNE, r0, r1, cSE)
    pushTri(cNE, r0, r1);
    pushTri(cNE, r1, cSE);
    // North hip (cNW, r0, cNE)
    pushTri(cNW, r0, cNE);
    // South hip (cSW, cSE, r1)
    pushTri(cSW, cSE, r1);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geom.computeVertexNormals();
  return geom;
}

/**
 * Build an individual upright textured facade panel with outward-facing CCW triangles
 * and viewer left-to-right horizontal UVs.
 */
function buildFacadeQuad(
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  yBottom: number,
  yTop: number,
  outwardNormalXZ: [number, number],
  uLeft = 0,
  uRight = 1,
  vBottom = 0,
  vTop = 1
): THREE.BufferGeometry {
  // Viewer standing outside looking inward (-nx, 0, -nz) with up (0, 1, 0) has:
  // right = forward x up = (-nx, 0, -nz) x (0, 1, 0) = (+nz, 0, -nx)
  const dx = x1 - x0;
  const dz = z1 - z0;
  const rightX = outwardNormalXZ[1];
  const rightZ = -outwardNormalXZ[0];
  const align = dx * rightX + dz * rightZ;

  const lx = align >= 0 ? x0 : x1;
  const lz = align >= 0 ? z0 : z1;
  const rx = align >= 0 ? x1 : x0;
  const rz = align >= 0 ? z1 : z0;

  // Outward CCW winding: (L_bot, R_bot, R_top) and (L_bot, R_top, L_top)
  // Cross((R - L), (0, +H, 0)) = (rightX, 0, rightZ) x (0, H, 0) = (-H*rightZ, 0, H*rightX) = H*(nx, 0, nz)!
  const positions = [
    lx, yBottom, lz,
    rx, yBottom, rz,
    rx, yTop, rz,
    lx, yBottom, lz,
    rx, yTop, rz,
    lx, yTop, lz,
  ];
  const [nx, nz] = outwardNormalXZ;
  const normals = [
    nx, 0, nz,
    nx, 0, nz,
    nx, 0, nz,
    nx, 0, nz,
    nx, 0, nz,
    nx, 0, nz,
  ];
  const uvs = [
    uLeft, vBottom,
    uRight, vBottom,
    uRight, vTop,
    uLeft, vBottom,
    uRight, vTop,
    uLeft, vTop,
  ];

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  return geom;
}

/**
 * Build a ribbon geometry draped onto terrain DEM along 7504's curved driveway.
 */
function buildDrivewayGeometry(
  dem: SpatialDataset["dem"],
  cx: number,
  cz: number,
  baseY: number
): THREE.BufferGeometry {
  // Curved driveway from Augusta Woods Ter apron north up the East side to the garage turnaround
  const spine: Array<[number, number, number]> = [
    // [worldX, worldZ, halfWidth]
    [-102.2, -85.0, 3.0],
    [-101.6, -91.0, 2.5],
    [-101.0, -98.5, 2.3],
    [-100.8, -106.5, 2.3],
    [-101.2, -114.5, 2.5],
    [-102.0, -120.5, 4.2],
    [-102.8, -126.5, 4.6],
    [-103.4, -131.5, 3.8],
  ];

  const positions: number[] = [];
  const uvs: number[] = [];
  let accum = 0;

  for (let i = 0; i < spine.length - 1; i++) {
    const [ax, az, aw] = spine[i];
    const [bx, bz, bw] = spine[i + 1];
    const segLen = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(2, Math.ceil(segLen / 2.2));
    const dx = (bx - ax) / segLen;
    const dz = (bz - az) / segLen;
    const nx = -dz;
    const nz = dx;

    for (let s = 0; s < steps; s++) {
      const t0 = s / steps;
      const t1 = (s + 1) / steps;
      const x0 = ax + (bx - ax) * t0;
      const z0 = az + (bz - az) * t0;
      const w0 = aw + (bw - aw) * t0;
      const x1 = ax + (bx - ax) * t1;
      const z1 = az + (bz - az) * t1;
      const w1 = aw + (bw - aw) * t1;

      const lx0 = x0 + nx * w0;
      const lz0 = z0 + nz * w0;
      const rx0 = x0 - nx * w0;
      const rz0 = z0 - nz * w0;
      const lx1 = x1 + nx * w1;
      const lz1 = z1 + nz * w1;
      const rx1 = x1 - nx * w1;
      const rz1 = z1 - nz * w1;

      const ly0 = dem.sampleRelativeY(lx0, lz0) - baseY + 0.18;
      const ry0 = dem.sampleRelativeY(rx0, rz0) - baseY + 0.18;
      const ly1 = dem.sampleRelativeY(lx1, lz1) - baseY + 0.18;
      const ry1 = dem.sampleRelativeY(rx1, rz1) - baseY + 0.18;

      const v0 = accum * 0.12;
      accum += segLen / steps;
      const v1 = accum * 0.12;

      positions.push(
        lx0 - cx, ly0, lz0 - cz,
        rx0 - cx, ry0, rz0 - cz,
        rx1 - cx, ry1, rz1 - cz,
        lx0 - cx, ly0, lz0 - cz,
        rx1 - cx, ry1, rz1 - cz,
        lx1 - cx, ly1, lz1 - cz
      );
      uvs.push(0, v0, 1, v0, 1, v1, 0, v0, 1, v1, 0, v1);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geom.computeVertexNormals();
  return geom;
}

function createRoofBadgeTexture7504(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, 256, 128);

  const padX = 16;
  const padY = 18;
  const w = 224;
  const h = 92;
  const r = 24;
  ctx.beginPath();
  ctx.moveTo(padX + r, padY);
  ctx.lineTo(padX + w - r, padY);
  ctx.quadraticCurveTo(padX + w, padY, padX + w, padY + r);
  ctx.lineTo(padX + w, padY + h - r);
  ctx.quadraticCurveTo(padX + w, padY + h, padX + w - r, padY + h);
  ctx.lineTo(padX + r, padY + h);
  ctx.quadraticCurveTo(padX, padY + h, padX, padY + h - r);
  ctx.lineTo(padX, padY + r);
  ctx.quadraticCurveTo(padX, padY, padX + r, padY);
  ctx.closePath();

  ctx.fillStyle = "rgba(15, 22, 19, 0.9)";
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = "rgba(232, 184, 92, 0.96)";
  ctx.stroke();

  ctx.font = "700 64px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#fff7e4";
  ctx.fillText("7504", 128, 67);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Create the complete multi-step 9-month construction animation routine and
 * elevation-photo-textured residence for 7504 Augusta Woods Ter.
 */
export function createPilotConstruction7504(
  building: JoinedBuilding,
  dataset: SpatialDataset
): PilotConstructionRig {
  const { dem, streets } = dataset;
  const [cx, cz] = building.centroidXZ;
  const baseY = building.baseElevation;

  // Helper converting alignedHouseRoot (lx, lz) -> world (wx, wz) for accurate DEM lookups
  const cosYaw = Math.cos(HOUSE_YAW_RAD);
  const sinYaw = Math.sin(HOUSE_YAW_RAD);
  const alignedToWorldXZ = (lx: number, lz: number): [number, number] => [
    cx + lx * cosYaw + lz * sinYaw,
    cz - lx * sinYaw + lz * cosYaw,
  ];

  // Terrain basement pit cutout polygon (inset 0.30m inside the flush 6-vertex perimeter)
  const pitRingWorldXZ: Array<[number, number]> = [
    alignedToWorldXZ(MAIN_MIN_X + 0.3, MAIN_MIN_Z + 0.3),
    alignedToWorldXZ(MAIN_MAX_X - 0.3, MAIN_MIN_Z + 0.3),
    alignedToWorldXZ(GARAGE_MAX_X - 0.3, GARAGE_MAX_Z - 0.3),
    alignedToWorldXZ(GARAGE_MIN_X + 0.3, GARAGE_MAX_Z - 0.3),
    alignedToWorldXZ(GARAGE_MIN_X + 0.3, MAIN_MAX_Z - 0.3),
    alignedToWorldXZ(MAIN_MIN_X + 0.3, MAIN_MAX_Z - 0.3),
  ];

  const root = new THREE.Group();
  root.name = "pilot-7504-root";

  // Local house-centered container (at cx, baseY, cz)
  const houseRoot = new THREE.Group();
  houseRoot.position.set(cx, baseY, cz);
  root.add(houseRoot);

  // Principal-axis-aligned sub-container rotated -0.0455 rad to match 7504's exact GIS orientation
  const alignedHouseRoot = new THREE.Group();
  alignedHouseRoot.rotation.y = HOUSE_YAW_RAD;
  houseRoot.add(alignedHouseRoot);

  // World-space vehicle container (trucks travel along GIS road network in world coords)
  const vehiclesRoot = new THREE.Group();
  vehiclesRoot.name = "pilot-7504-vehicles";
  root.add(vehiclesRoot);

  const pickables: THREE.Object3D[] = [];
  const textures: Hero7504Textures = create7504ElevationTextures();
  const accessPath: TerrainRoadPath = build7504AccessPath(streets, dem);

  // ---------------------------------------------------------------------------
  // 1. Driveway (Crushed gravel during construction -> concrete at finish)
  // ---------------------------------------------------------------------------
  const gravelColor = new THREE.Color(0x7d7263);
  const concreteDriveColor = new THREE.Color(0xdad4c6);
  const drivewayMat = new THREE.MeshStandardMaterial({
    color: gravelColor.clone(),
    roughness: 0.94,
    metalness: 0.02,
  });
  const drivewayMesh = new THREE.Mesh(
    buildDrivewayGeometry(dem, cx, cz, baseY),
    drivewayMat
  );
  drivewayMesh.receiveShadow = true;
  drivewayMesh.visible = false;
  houseRoot.add(drivewayMesh);

  // Construction perimeter stakes & staging lumber stack
  const stagingGroup = new THREE.Group();
  const stakeMat = new THREE.MeshStandardMaterial({ color: 0xe86c1f, roughness: 0.7 });
  const stakeGeom = new THREE.BoxGeometry(0.12, 1.15, 0.12);
  const stakeCoords: Array<[number, number]> = [
    [-12.2, 5.4],
    [-12.2, -10.5],
    [9.4, -10.5],
    [9.4, 11.8],
    [-2.0, 11.8],
  ];
  for (const [sx, sz] of stakeCoords) {
    const sy = dem.sampleRelativeY(cx + sx, cz + sz) - baseY;
    const stake = new THREE.Mesh(stakeGeom, stakeMat);
    stake.position.set(sx, sy + 0.52, sz);
    stagingGroup.add(stake);
  }
  houseRoot.add(stagingGroup);

  const stagedLumberMat = new THREE.MeshStandardMaterial({
    color: 0xd9a55b,
    roughness: 0.85,
  });
  const stagedLumberStack = new THREE.Group();
  const lumberBaseY = dem.sampleRelativeY(cx + 11.6, cz + 11.5) - baseY;
  const lBundle1 = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.95, 5.2), stagedLumberMat);
  lBundle1.position.set(11.6, lumberBaseY + 0.48, 11.5);
  lBundle1.castShadow = true;
  const lBundle2 = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.72, 4.6), stagedLumberMat);
  lBundle2.position.set(11.5, lumberBaseY + 1.28, 11.5);
  lBundle2.castShadow = true;
  stagedLumberStack.add(lBundle1, lBundle2);
  stagedLumberStack.visible = false;
  houseRoot.add(stagedLumberStack);

  // ---------------------------------------------------------------------------
  // 2. Stage 1: Basement Excavation Pit & Spoil Dirt Mound (aligned flush to HOUSE_PERIMETER_PTS)
  // ---------------------------------------------------------------------------
  const excavationGroup = new THREE.Group();
  excavationGroup.name = "basement-excavation-pit";

  const pitWallPositions: number[] = [];
  for (let i = 0; i < HOUSE_PERIMETER_PTS.length; i++) {
    const [ax, az] = HOUSE_PERIMETER_PTS[i];
    const [bx, bz] = HOUSE_PERIMETER_PTS[(i + 1) % HOUSE_PERIMETER_PTS.length];
    const [wAx, wAz] = alignedToWorldXZ(ax, az);
    const [wBx, wBz] = alignedToWorldXZ(bx, bz);
    const rimAY = dem.sampleRelativeY(wAx, wAz) - baseY + 0.14;
    const rimBY = dem.sampleRelativeY(wBx, wBz) - baseY + 0.14;
    // Slight inward batter at basement floor so earthen trench walls read naturally
    const inAx = ax * 0.96;
    const inAz = az * 0.96;
    const inBx = bx * 0.96;
    const inBz = bz * 0.96;

    pitWallPositions.push(
      ax, rimAY, az,
      bx, rimBY, bz,
      inBx, BASEMENT_FLOOR_Y, inBz,
      ax, rimAY, az,
      inBx, BASEMENT_FLOOR_Y, inBz,
      inAx, BASEMENT_FLOOR_Y, inAz
    );
  }
  const pitWallGeom = new THREE.BufferGeometry();
  pitWallGeom.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(pitWallPositions, 3)
  );
  pitWallGeom.computeVertexNormals();

  const pitDirtMat = new THREE.MeshStandardMaterial({
    color: 0x6f4a2e,
    roughness: 0.98,
    side: THREE.DoubleSide,
  });
  const pitWallsMesh = new THREE.Mesh(pitWallGeom, pitDirtMat);
  pitWallsMesh.receiveShadow = true;

  // Dynamic digging pit floor (matches exact unified L-shaped basement footprint)
  const pitShape = new THREE.Shape();
  pitShape.moveTo(HOUSE_PERIMETER_PTS[0][0], -HOUSE_PERIMETER_PTS[0][1]);
  for (let i = 1; i < HOUSE_PERIMETER_PTS.length; i++) {
    pitShape.lineTo(HOUSE_PERIMETER_PTS[i][0], -HOUSE_PERIMETER_PTS[i][1]);
  }
  pitShape.closePath();
  const pitFloorGeom = new THREE.ShapeGeometry(pitShape);
  pitFloorGeom.rotateX(-Math.PI / 2);
  const pitFloorMesh = new THREE.Mesh(
    pitFloorGeom,
    new THREE.MeshStandardMaterial({ color: 0x5c3c24, roughness: 0.98 })
  );
  pitFloorMesh.receiveShadow = true;

  // Excavated dirt spoil pile beside the SE corner (grows during dig, shrinks as dump truck hauls)
  const [spoilWX, spoilWZ] = alignedToWorldXZ(9.2, 12.2);
  const spoilBaseY = dem.sampleRelativeY(spoilWX, spoilWZ) - baseY;
  const spoilPile = new THREE.Mesh(
    new THREE.DodecahedronGeometry(2.6, 1),
    new THREE.MeshStandardMaterial({ color: 0x7c5335, roughness: 0.96 })
  );
  spoilPile.position.set(9.2, spoilBaseY + 0.55, 12.2);
  spoilPile.scale.set(1.25, 0.55, 1.05);
  spoilPile.castShadow = true;
  spoilPile.receiveShadow = true;

  excavationGroup.add(pitWallsMesh, pitFloorMesh, spoilPile);
  excavationGroup.visible = false;
  alignedHouseRoot.add(excavationGroup);

  // ---------------------------------------------------------------------------
  // 3. Stage 1b & Stage 2: Flush Concrete Wall Formwork & Poured Basement Walls
  //    Every concrete wall outer face sits 0.02m inside the framed perimeter (zero overhang!),
  //    exact mitered corners, rising cleanly from BASEMENT_FLOOR_Y to exact FOUNDATION_TOP_Y.
  // ---------------------------------------------------------------------------
  const formworkGroup = new THREE.Group();
  formworkGroup.name = "basement-wall-formwork";
  const formMat = new THREE.MeshStandardMaterial({
    color: 0x876c4a,
    roughness: 0.88,
  });
  const braceMat = new THREE.MeshStandardMaterial({
    color: 0x434b52,
    roughness: 0.6,
    metalness: 0.45,
  });

  const foundationGroup = new THREE.Group();
  foundationGroup.name = "poured-concrete-basement";
  const wetConcreteColor = new THREE.Color(0x5b6064);
  const curedConcreteColor = new THREE.Color(0xa2a6a8);
  const foundationMat = new THREE.MeshStandardMaterial({
    color: wetConcreteColor.clone(),
    roughness: 0.9,
    metalness: 0.04,
  });

  // Concrete basement slab footing (inset 0.04m inside perimeter so footing never peeks outside)
  const footingShape = new THREE.Shape();
  const fIn = 0.04;
  footingShape.moveTo(MAIN_MIN_X + fIn, -(MAIN_MIN_Z + fIn));
  footingShape.lineTo(MAIN_MAX_X - fIn, -(MAIN_MIN_Z + fIn));
  footingShape.lineTo(GARAGE_MAX_X - fIn, -(GARAGE_MAX_Z - fIn));
  footingShape.lineTo(GARAGE_MIN_X + fIn, -(GARAGE_MAX_Z - fIn));
  footingShape.lineTo(GARAGE_MIN_X + fIn, -(MAIN_MAX_Z - fIn));
  footingShape.lineTo(MAIN_MIN_X + fIn, -(MAIN_MAX_Z - fIn));
  footingShape.closePath();

  const footingMesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(footingShape, { depth: 0.24, bevelEnabled: false }).rotateX(-Math.PI / 2),
    foundationMat
  );
  footingMesh.position.y = BASEMENT_FLOOR_Y;
  footingMesh.receiveShadow = true;
  foundationGroup.add(footingMesh);

  const wallHeightTotal = FOUNDATION_TOP_Y - BASEMENT_FLOOR_Y; // exact 3.10m -> top sits at exact FOUNDATION_TOP_Y
  const wallThick = 0.32;
  const insetOut = 0.02; // 2cm inside finished exterior siding plane -> flush visually, zero Z-fight
  const innerOff = insetOut + wallThick; // 0.34m

  // 6 exact mitered axis-aligned wall boxes inside alignedHouseRoot (minX, maxX, minZ, maxZ)
  const foundationWallBoxes: Array<[number, number, number, number]> = [
    // North wall
    [MAIN_MIN_X + insetOut, MAIN_MAX_X - insetOut, MAIN_MIN_Z + insetOut, MAIN_MIN_Z + innerOff],
    // East full continuous wall (main + garage)
    [MAIN_MAX_X - innerOff, MAIN_MAX_X - insetOut, MAIN_MIN_Z + innerOff, GARAGE_MAX_Z - insetOut],
    // South garage wall
    [GARAGE_MIN_X + insetOut, MAIN_MAX_X - innerOff, GARAGE_MAX_Z - innerOff, GARAGE_MAX_Z - insetOut],
    // West garage wall
    [GARAGE_MIN_X + insetOut, GARAGE_MIN_X + innerOff, MAIN_MAX_Z - innerOff, GARAGE_MAX_Z - innerOff],
    // South main wall
    [MAIN_MIN_X + innerOff, GARAGE_MIN_X + insetOut, MAIN_MAX_Z - innerOff, MAIN_MAX_Z - insetOut],
    // West main wall
    [MAIN_MIN_X + insetOut, MAIN_MIN_X + innerOff, MAIN_MIN_Z + innerOff, MAIN_MAX_Z - insetOut],
  ];

  const formSegments: THREE.Group[] = [];
  const concreteWallSegments: THREE.Mesh[] = [];

  for (const [x0, x1, z0, z1] of foundationWallBoxes) {
    const bw = Math.max(0.1, x1 - x0);
    const bd = Math.max(0.1, z1 - z0);
    const cxBox = (x0 + x1) * 0.5;
    const czBox = (z0 + z1) * 0.5;

    const cwGeom = new THREE.BoxGeometry(bw, wallHeightTotal, bd);
    cwGeom.translate(0, wallHeightTotal * 0.5, 0);
    const cwMesh = new THREE.Mesh(cwGeom, foundationMat);
    cwMesh.position.set(cxBox, BASEMENT_FLOOR_Y, czBox);
    cwMesh.castShadow = true;
    cwMesh.receiveShadow = true;
    cwMesh.userData.building = building;
    foundationGroup.add(cwMesh);
    concreteWallSegments.push(cwMesh);

    // Matching temporary plywood-and-steel concrete forms bracketing each wall segment
    const isEastWest = bw > bd;
    const segLen = isEastWest ? bw : bd;
    const fSeg = new THREE.Group();
    const formH = wallHeightTotal + 0.16;
    const panelOffset = wallThick * 0.5 + 0.06;

    const panelA = new THREE.Mesh(
      new THREE.BoxGeometry(isEastWest ? segLen : 0.07, formH, isEastWest ? 0.07 : segLen),
      formMat
    );
    panelA.position.set(isEastWest ? 0 : panelOffset, formH * 0.5, isEastWest ? panelOffset : 0);
    panelA.castShadow = true;

    const panelB = new THREE.Mesh(
      new THREE.BoxGeometry(isEastWest ? segLen : 0.07, formH, isEastWest ? 0.07 : segLen),
      formMat
    );
    panelB.position.set(isEastWest ? 0 : -panelOffset, formH * 0.5, isEastWest ? -panelOffset : 0);

    fSeg.add(panelA, panelB);

    const ribCount = Math.max(1, Math.floor(segLen / 2.2));
    for (let r = 0; r < ribCount; r++) {
      const fPos = ((r + 0.5) / ribCount - 0.5) * segLen;
      const rib = new THREE.Mesh(
        new THREE.BoxGeometry(isEastWest ? 0.12 : 0.58, 0.12, isEastWest ? 0.58 : 0.12),
        braceMat
      );
      rib.position.set(isEastWest ? fPos : 0, formH - 0.18, isEastWest ? 0 : fPos);
      fSeg.add(rib);
    }

    fSeg.position.set(cxBox, BASEMENT_FLOOR_Y, czBox);
    formworkGroup.add(fSeg);
    formSegments.push(fSeg);
  }

  formworkGroup.visible = false;
  foundationGroup.visible = false;
  alignedHouseRoot.add(formworkGroup, foundationGroup);

  // ---------------------------------------------------------------------------
  // 4. Stage 3: True Open Stick-Framed Lumber Skeleton (Studs, Joists & Trusses!)
  // ---------------------------------------------------------------------------
  const framingGroup = new THREE.Group();
  framingGroup.name = "stick-framing-skeleton";
  const stickPieces: StickPiece[] = [];
  const osbDeckPieces: StickPiece[] = [];

  const addStick = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    tX: number,
    tZ: number,
    appearStart: number,
    appearEnd: number
  ) => {
    stickPieces.push({
      matrix: makeStickMatrix(ax, ay, az, bx, by, bz, tX, tZ),
      appearStart,
      appearEnd,
    });
  };

  // Helper to stick-frame an open stud wall along (ax,az) -> (bx,bz) from y0 to y1
  const addStudWall = (
    ax: number,
    az: number,
    bx: number,
    bz: number,
    y0: number,
    y1: number,
    pStart: number,
    pEnd: number,
    options: { openings?: Array<{ t0: number; t1: number; sillY: number; headY: number }> } = {}
  ) => {
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.4) return;
    const openings = options.openings ?? [];
    const spanP = Math.max(0.005, pEnd - pStart);

    // Bottom sill plate & double top plate
    addStick(ax, y0 + 0.05, az, bx, y0 + 0.05, bz, 0.13, 0.09, pStart, pStart + spanP * 0.18);
    addStick(ax, y1 - 0.08, az, bx, y1 - 0.08, bz, 0.13, 0.12, pStart + spanP * 0.72, pEnd);

    // Vertical 2x6 studs spaced ~0.78m apart with real open gaps between them
    const studCount = Math.max(2, Math.round(len / 0.78));
    for (let s = 0; s <= studCount; s++) {
      const t = s / studCount;
      const sx = ax + (bx - ax) * t;
      const sz = az + (bz - az) * t;
      const stP = pStart + spanP * (0.1 + 0.65 * t);

      const insideOpening = openings.find((op) => t > op.t0 + 0.02 && t < op.t1 - 0.02);
      if (insideOpening) {
        // Cripple studs below sill and above header only!
        if (insideOpening.sillY > y0 + 0.25) {
          addStick(sx, y0 + 0.08, sz, sx, insideOpening.sillY, sz, 0.1, 0.12, stP, stP + 0.015);
        }
        if (insideOpening.headY < y1 - 0.25) {
          addStick(sx, insideOpening.headY, sz, sx, y1 - 0.12, sz, 0.1, 0.12, stP, stP + 0.015);
        }
      } else {
        // Full-height vertical wall stud
        addStick(sx, y0 + 0.08, sz, sx, y1 - 0.12, sz, 0.1, 0.12, stP, stP + 0.015);
      }
    }

    // Window / door header beams, sills, and king studs
    for (const op of openings) {
      const ox0 = ax + (bx - ax) * op.t0;
      const oz0 = az + (bz - az) * op.t0;
      const ox1 = ax + (bx - ax) * op.t1;
      const oz1 = az + (bz - az) * op.t1;
      const opP = pStart + spanP * (0.35 + 0.35 * ((op.t0 + op.t1) * 0.5));
      // King studs
      addStick(ox0, y0 + 0.08, oz0, ox0, y1 - 0.12, oz0, 0.14, 0.14, opP, opP + 0.015);
      addStick(ox1, y0 + 0.08, oz1, ox1, y1 - 0.12, oz1, 0.14, 0.14, opP, opP + 0.015);
      // Header beam
      addStick(ox0, op.headY, oz0, ox1, op.headY, oz1, 0.15, 0.22, opP + 0.006, opP + 0.02);
      // Window sill (if raised off floor)
      if (op.sillY > y0 + 0.2) {
        addStick(ox0, op.sillY, oz0, ox1, op.sillY, oz1, 0.13, 0.1, opP + 0.006, opP + 0.02);
      }
    }
  };

  // Helper to lay floor joists & OSB subfloor sheets over a rectangular bay
  const addFloorJoistsAndDeck = (
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    deckY: number,
    joistP0: number,
    joistP1: number,
    deckP0: number,
    deckP1: number
  ) => {
    // Rim joists
    addStick(minX, deckY - 0.14, minZ, maxX, deckY - 0.14, minZ, 0.12, 0.24, joistP0, joistP0 + 0.01);
    addStick(minX, deckY - 0.14, maxZ, maxX, deckY - 0.14, maxZ, 0.12, 0.24, joistP0, joistP0 + 0.01);
    addStick(minX, deckY - 0.14, minZ, minX, deckY - 0.14, maxZ, 0.12, 0.24, joistP0, joistP0 + 0.01);
    addStick(maxX, deckY - 0.14, minZ, maxX, deckY - 0.14, maxZ, 0.12, 0.24, joistP0, joistP0 + 0.01);

    // Parallel floor joists spaced ~0.95m
    const count = Math.max(4, Math.round((maxX - minX) / 0.95));
    for (let i = 1; i < count; i++) {
      const t = i / count;
      const x = minX + (maxX - minX) * t;
      const p = joistP0 + (joistP1 - joistP0) * t;
      addStick(x, deckY - 0.14, minZ, x, deckY - 0.14, maxZ, 0.08, 0.22, p, p + 0.01);
    }

    // OSB subfloor plywood panels (~2.4m x 1.2m sheets)
    const cols = Math.max(2, Math.round((maxX - minX) / 2.4));
    const rows = Math.max(2, Math.round((maxZ - minZ) / 2.4));
    const cellW = (maxX - minX) / cols;
    const cellD = (maxZ - minZ) / rows;
    let idx = 0;
    const total = cols * rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const px = minX + (c + 0.5) * cellW;
        const pz = minZ + (r + 0.5) * cellD;
        const mat = new THREE.Matrix4().compose(
          new THREE.Vector3(px, deckY, pz),
          new THREE.Quaternion(),
          new THREE.Vector3(cellW - 0.05, 0.06, cellD - 0.05)
        );
        const frac = idx / Math.max(1, total);
        osbDeckPieces.push({
          matrix: mat,
          appearStart: deckP0 + (deckP1 - deckP0) * frac * 0.85,
          appearEnd: deckP0 + (deckP1 - deckP0) * (frac * 0.85 + 0.15),
        });
        idx++;
      }
    }
  };

  // --- 4a. 1st-Floor Joists & Subfloor Deck (p: 0.36 -> 0.425) ---
  addFloorJoistsAndDeck(
    MAIN_MIN_X + 0.15,
    MAIN_MAX_X - 0.15,
    MAIN_MIN_Z + 0.15,
    MAIN_MAX_Z - 0.15,
    FOUNDATION_TOP_Y + 0.04,
    0.36,
    0.395,
    0.39,
    0.42
  );
  addFloorJoistsAndDeck(
    GARAGE_MIN_X + 0.15,
    GARAGE_MAX_X - 0.15,
    GARAGE_MIN_Z,
    GARAGE_MAX_Z - 0.15,
    FOUNDATION_TOP_Y + 0.04,
    0.375,
    0.40,
    0.405,
    0.425
  );

  // --- 4b. 1st-Floor Open Stick Walls (inset 0.12m inside exterior siding skin so zero Z-fight!) ---
  const inM = 0.14;
  // South main wall (with front entry door opening & window opening matching 7504_s.jpg)
  addStudWall(
    MAIN_MIN_X + inM, MAIN_MAX_Z - inM,
    GARAGE_MIN_X + inM, MAIN_MAX_Z - inM,
    FOUNDATION_TOP_Y + 0.05, FIRST_TOP_Y,
    0.42, 0.445,
    {
      openings: [
        { t0: 0.08, t1: 0.28, sillY: FOUNDATION_TOP_Y + 0.9, headY: FIRST_TOP_Y - 0.45 },
        { t0: 0.44, t1: 0.68, sillY: FOUNDATION_TOP_Y + 0.05, headY: FIRST_TOP_Y - 0.35 },
      ],
    }
  );
  // West main 1st-floor wall
  addStudWall(
    MAIN_MIN_X + inM, MAIN_MIN_Z + inM,
    MAIN_MIN_X + inM, MAIN_MAX_Z - inM,
    FOUNDATION_TOP_Y + 0.05, FIRST_TOP_Y,
    0.435, 0.46,
    {
      openings: [
        { t0: 0.22, t1: 0.38, sillY: FOUNDATION_TOP_Y + 0.95, headY: FIRST_TOP_Y - 0.5 },
        { t0: 0.64, t1: 0.80, sillY: FOUNDATION_TOP_Y + 0.95, headY: FIRST_TOP_Y - 0.5 },
      ],
    }
  );
  // North rear 1st-floor wall
  addStudWall(
    MAIN_MIN_X + inM, MAIN_MIN_Z + inM,
    MAIN_MAX_X - inM, MAIN_MIN_Z + inM,
    FOUNDATION_TOP_Y + 0.05, FIRST_TOP_Y,
    0.45, 0.48,
    {
      openings: [
        { t0: 0.14, t1: 0.30, sillY: FOUNDATION_TOP_Y + 0.9, headY: FIRST_TOP_Y - 0.45 },
        { t0: 0.42, t1: 0.58, sillY: FOUNDATION_TOP_Y + 0.05, headY: FIRST_TOP_Y - 0.45 },
        { t0: 0.72, t1: 0.88, sillY: FOUNDATION_TOP_Y + 0.9, headY: FIRST_TOP_Y - 0.45 },
      ],
    }
  );
  // East main rear wall
  addStudWall(
    MAIN_MAX_X - inM, MAIN_MIN_Z + inM,
    MAIN_MAX_X - inM, MAIN_MAX_Z - inM,
    FOUNDATION_TOP_Y + 0.05, FIRST_TOP_Y,
    0.465, 0.49,
    {
      openings: [
        { t0: 0.2, t1: 0.4, sillY: FOUNDATION_TOP_Y + 0.95, headY: FIRST_TOP_Y - 0.45 },
        { t0: 0.62, t1: 0.78, sillY: FOUNDATION_TOP_Y + 0.05, headY: FIRST_TOP_Y - 0.5 },
      ],
    }
  );
  // Projecting garage wing stick walls (twin front windows + wide side-entry garage door bays!)
  addStudWall(
    GARAGE_MIN_X + inM, GARAGE_MAX_Z - inM,
    GARAGE_MAX_X - inM, GARAGE_MAX_Z - inM,
    FOUNDATION_TOP_Y + 0.05, GARAGE_TOP_Y,
    0.475, 0.50,
    {
      openings: [
        { t0: 0.14, t1: 0.42, sillY: FOUNDATION_TOP_Y + 0.95, headY: GARAGE_TOP_Y - 0.6 },
        { t0: 0.58, t1: 0.86, sillY: FOUNDATION_TOP_Y + 0.95, headY: GARAGE_TOP_Y - 0.6 },
      ],
    }
  );
  addStudWall(
    GARAGE_MIN_X + inM, GARAGE_MIN_Z,
    GARAGE_MIN_X + inM, GARAGE_MAX_Z - inM,
    FOUNDATION_TOP_Y + 0.05, GARAGE_TOP_Y,
    0.48, 0.502
  );
  // East garage wall with wide double+single garage door header openings (matching 7504_se.jpg!)
  addStudWall(
    GARAGE_MAX_X - inM, GARAGE_MIN_Z,
    GARAGE_MAX_X - inM, GARAGE_MAX_Z - inM,
    FOUNDATION_TOP_Y + 0.05, GARAGE_TOP_Y,
    0.485, 0.51,
    {
      openings: [
        { t0: 0.12, t1: 0.56, sillY: FOUNDATION_TOP_Y + 0.05, headY: FOUNDATION_TOP_Y + 2.45 },
        { t0: 0.64, t1: 0.88, sillY: FOUNDATION_TOP_Y + 0.05, headY: FOUNDATION_TOP_Y + 2.45 },
      ],
    }
  );
  // Interior spine load-bearing stud wall
  addStudWall(
    MAIN_MIN_X + 0.5, -2.5,
    MAIN_MAX_X - 0.5, -2.5,
    FOUNDATION_TOP_Y + 0.05, FIRST_TOP_Y,
    0.49, 0.51
  );

  // --- 4c. 2nd-Floor Joists & Subfloor Deck (p: 0.51 -> 0.56) ---
  addFloorJoistsAndDeck(
    MAIN_MIN_X + 0.15,
    MAIN_MAX_X - 0.15,
    MAIN_MIN_Z + 0.15,
    MAIN_MAX_Z - 0.15,
    FIRST_TOP_Y + 0.04,
    0.51,
    0.54,
    0.535,
    0.56
  );

  // --- 4d. 2nd-Floor Open Stick Walls & Portico Framing (p: 0.56 -> 0.625) ---
  addStudWall(
    MAIN_MIN_X + inM, MAIN_MAX_Z - inM,
    MAIN_MAX_X - inM, MAIN_MAX_Z - inM,
    FIRST_TOP_Y + 0.05, SECOND_TOP_Y,
    0.56, 0.585,
    {
      openings: [
        { t0: 0.06, t1: 0.18, sillY: FIRST_TOP_Y + 0.8, headY: SECOND_TOP_Y - 0.45 },
        { t0: 0.24, t1: 0.37, sillY: FIRST_TOP_Y + 0.05, headY: SECOND_TOP_Y - 0.35 },
        { t0: 0.46, t1: 0.60, sillY: FIRST_TOP_Y + 0.8, headY: SECOND_TOP_Y - 0.45 },
      ],
    }
  );
  addStudWall(
    MAIN_MIN_X + inM, MAIN_MIN_Z + inM,
    MAIN_MIN_X + inM, MAIN_MAX_Z - inM,
    FIRST_TOP_Y + 0.05, SECOND_TOP_Y,
    0.575, 0.598,
    {
      openings: [
        { t0: 0.22, t1: 0.38, sillY: FIRST_TOP_Y + 0.8, headY: SECOND_TOP_Y - 0.45 },
        { t0: 0.64, t1: 0.80, sillY: FIRST_TOP_Y + 0.8, headY: SECOND_TOP_Y - 0.45 },
      ],
    }
  );
  addStudWall(
    MAIN_MIN_X + inM, MAIN_MIN_Z + inM,
    MAIN_MAX_X - inM, MAIN_MIN_Z + inM,
    FIRST_TOP_Y + 0.05, SECOND_TOP_Y,
    0.588, 0.612,
    {
      openings: [
        { t0: 0.12, t1: 0.25, sillY: FIRST_TOP_Y + 0.8, headY: SECOND_TOP_Y - 0.45 },
        { t0: 0.38, t1: 0.52, sillY: FIRST_TOP_Y + 0.8, headY: SECOND_TOP_Y - 0.45 },
        { t0: 0.68, t1: 0.82, sillY: FIRST_TOP_Y + 0.8, headY: SECOND_TOP_Y - 0.45 },
      ],
    }
  );
  addStudWall(
    MAIN_MAX_X - inM, MAIN_MIN_Z + inM,
    MAIN_MAX_X - inM, MAIN_MAX_Z - inM,
    FIRST_TOP_Y + 0.05, SECOND_TOP_Y,
    0.60, 0.622,
    {
      openings: [
        { t0: 0.25, t1: 0.42, sillY: FIRST_TOP_Y + 0.8, headY: SECOND_TOP_Y - 0.45 },
        { t0: 0.62, t1: 0.78, sillY: FIRST_TOP_Y + 0.8, headY: SECOND_TOP_Y - 0.45 },
      ],
    }
  );
  // Portico stick columns & balcony header beam
  addStick(PORTICO_MIN_X + 0.2, FOUNDATION_TOP_Y, PORTICO_MAX_Z - 0.15, PORTICO_MIN_X + 0.2, FIRST_TOP_Y, PORTICO_MAX_Z - 0.15, 0.2, 0.2, 0.605, 0.62);
  addStick(PORTICO_MAX_X - 0.2, FOUNDATION_TOP_Y, PORTICO_MAX_Z - 0.15, PORTICO_MAX_X - 0.2, FIRST_TOP_Y, PORTICO_MAX_Z - 0.15, 0.2, 0.2, 0.605, 0.62);
  addStick(PORTICO_MIN_X + 0.15, FIRST_TOP_Y - 0.1, PORTICO_MAX_Z - 0.15, PORTICO_MAX_X - 0.15, FIRST_TOP_Y - 0.1, PORTICO_MAX_Z - 0.15, 0.22, 0.24, 0.61, 0.625);

  // --- 4e. Stick-Framed Roof Trusses, Rafters, Ridge & Dormer Framing (p: 0.62 -> 0.70) ---
  const mainPeakY = SECOND_TOP_Y + 3.4; // 10.30
  const mainMidZ = (MAIN_MIN_Z + MAIN_MAX_Z) * 0.5;
  const mainRidgeX0 = MAIN_MIN_X + 4.3;
  const mainRidgeX1 = MAIN_MAX_X - 4.3;

  // Main ridge beam
  addStick(mainRidgeX0, mainPeakY - 0.1, mainMidZ, mainRidgeX1, mainPeakY - 0.1, mainMidZ, 0.16, 0.22, 0.622, 0.642);
  // 4 corner hip rafters
  addStick(MAIN_MIN_X, SECOND_TOP_Y, MAIN_MIN_Z, mainRidgeX0, mainPeakY - 0.1, mainMidZ, 0.14, 0.18, 0.624, 0.642);
  addStick(MAIN_MIN_X, SECOND_TOP_Y, MAIN_MAX_Z, mainRidgeX0, mainPeakY - 0.1, mainMidZ, 0.14, 0.18, 0.624, 0.642);
  addStick(MAIN_MAX_X, SECOND_TOP_Y, MAIN_MIN_Z, mainRidgeX1, mainPeakY - 0.1, mainMidZ, 0.14, 0.18, 0.658, 0.674);
  addStick(MAIN_MAX_X, SECOND_TOP_Y, MAIN_MAX_Z, mainRidgeX1, mainPeakY - 0.1, mainMidZ, 0.14, 0.18, 0.658, 0.674);

  // Sequential main roof trusses (West -> East) with sloped rafters, bottom tie, king post & W-webs!
  const mainTrussCount = 13;
  for (let i = 0; i < mainTrussCount; i++) {
    const frac = i / (mainTrussCount - 1);
    const tx = MAIN_MIN_X + 1.0 + frac * (MAIN_MAX_X - MAIN_MIN_X - 2.0);
    const tp = 0.625 + frac * 0.045;

    // Taper peak height smoothly inside hipped end zones
    let localPeak = mainPeakY - 0.12;
    if (tx < mainRidgeX0) {
      localPeak =
        SECOND_TOP_Y +
        (mainPeakY - 0.12 - SECOND_TOP_Y) *
          clamp01((tx - MAIN_MIN_X) / Math.max(0.1, mainRidgeX0 - MAIN_MIN_X));
    } else if (tx > mainRidgeX1) {
      localPeak =
        SECOND_TOP_Y +
        (mainPeakY - 0.12 - SECOND_TOP_Y) *
          clamp01((MAIN_MAX_X - tx) / Math.max(0.1, MAIN_MAX_X - mainRidgeX1));
    }

    // Bottom ceiling chord
    addStick(tx, SECOND_TOP_Y + 0.04, MAIN_MIN_Z + 0.15, tx, SECOND_TOP_Y + 0.04, MAIN_MAX_Z - 0.15, 0.11, 0.14, tp, tp + 0.012);
    // North & South sloped rafters
    addStick(tx, SECOND_TOP_Y + 0.04, MAIN_MIN_Z - 0.25, tx, localPeak, mainMidZ, 0.11, 0.15, tp + 0.003, tp + 0.015);
    addStick(tx, SECOND_TOP_Y + 0.04, MAIN_MAX_Z + 0.25, tx, localPeak, mainMidZ, 0.11, 0.15, tp + 0.003, tp + 0.015);
    // Vertical king post & diagonal web struts
    if (localPeak > SECOND_TOP_Y + 0.9) {
      addStick(tx, SECOND_TOP_Y + 0.08, mainMidZ, tx, localPeak - 0.08, mainMidZ, 0.1, 0.1, tp + 0.006, tp + 0.016);
      const midSlopeY = (SECOND_TOP_Y + localPeak) * 0.5;
      addStick(tx, SECOND_TOP_Y + 0.08, mainMidZ, tx, midSlopeY, (MAIN_MIN_Z + mainMidZ) * 0.5, 0.08, 0.09, tp + 0.008, tp + 0.018);
      addStick(tx, SECOND_TOP_Y + 0.08, mainMidZ, tx, midSlopeY, (MAIN_MAX_Z + mainMidZ) * 0.5, 0.08, 0.09, tp + 0.008, tp + 0.018);
    }
  }

  // Front garage wing stick trusses (North -> South) + hip rafters + front dormer frame (p: 0.665 -> 0.70)
  const garPeakY = GARAGE_TOP_Y + 3.1; // 7.40
  const garMidX = (GARAGE_MIN_X + GARAGE_MAX_X) * 0.5;
  const garRidgeZ0 = GARAGE_MIN_Z - 1.5; // ties cleanly back into main roof slope
  const garRidgeZ1 = GARAGE_MAX_Z - 2.6;

  addStick(garMidX, garPeakY - 0.1, garRidgeZ0, garMidX, garPeakY - 0.1, garRidgeZ1, 0.15, 0.2, 0.665, 0.68);
  addStick(GARAGE_MIN_X, GARAGE_TOP_Y, GARAGE_MAX_Z, garMidX, garPeakY - 0.1, garRidgeZ1, 0.13, 0.16, 0.684, 0.698);
  addStick(GARAGE_MAX_X, GARAGE_TOP_Y, GARAGE_MAX_Z, garMidX, garPeakY - 0.1, garRidgeZ1, 0.13, 0.16, 0.684, 0.698);

  const garTrussCount = 7;
  for (let i = 0; i < garTrussCount; i++) {
    const frac = i / (garTrussCount - 1);
    const tz = GARAGE_MIN_Z + 0.4 + frac * (GARAGE_MAX_Z - GARAGE_MIN_Z - 1.2);
    const tp = 0.668 + frac * 0.025;
    let localPeak = garPeakY - 0.12;
    if (tz > garRidgeZ1) {
      localPeak =
        GARAGE_TOP_Y +
        (garPeakY - 0.12 - GARAGE_TOP_Y) *
          clamp01((GARAGE_MAX_Z - tz) / Math.max(0.1, GARAGE_MAX_Z - garRidgeZ1));
    }
    addStick(GARAGE_MIN_X + 0.1, GARAGE_TOP_Y + 0.04, tz, GARAGE_MAX_X - 0.1, GARAGE_TOP_Y + 0.04, tz, 0.11, 0.13, tp, tp + 0.01);
    addStick(GARAGE_MIN_X - 0.2, GARAGE_TOP_Y + 0.04, tz, garMidX, localPeak, tz, 0.11, 0.14, tp + 0.002, tp + 0.012);
    addStick(GARAGE_MAX_X + 0.2, GARAGE_TOP_Y + 0.04, tz, garMidX, localPeak, tz, 0.11, 0.14, tp + 0.002, tp + 0.012);
    if (localPeak > GARAGE_TOP_Y + 0.8) {
      addStick(garMidX, GARAGE_TOP_Y + 0.08, tz, garMidX, localPeak - 0.08, tz, 0.09, 0.09, tp + 0.004, tp + 0.014);
    }
  }

  // Front dormer stick framing on garage roof slope (matches 7504_s.jpg!)
  const dormW = 1.65;
  const dormZ = GARAGE_MAX_Z - 1.55;
  addStick(garMidX - dormW * 0.5, GARAGE_TOP_Y + 0.7, dormZ, garMidX - dormW * 0.5, GARAGE_TOP_Y + 2.35, dormZ, 0.1, 0.1, 0.688, 0.7);
  addStick(garMidX + dormW * 0.5, GARAGE_TOP_Y + 0.7, dormZ, garMidX + dormW * 0.5, GARAGE_TOP_Y + 2.35, dormZ, 0.1, 0.1, 0.688, 0.7);
  addStick(garMidX - dormW * 0.5, GARAGE_TOP_Y + 2.35, dormZ, garMidX + dormW * 0.5, GARAGE_TOP_Y + 2.35, dormZ, 0.12, 0.12, 0.69, 0.7);

  // Create single InstancedMesh for all lumber sticks + single InstancedMesh for OSB deck sheets
  const unitStickGeom = new THREE.BoxGeometry(1, 1, 1);
  const pineLumberMat = new THREE.MeshStandardMaterial({
    color: 0xdca75c,
    roughness: 0.86,
    metalness: 0.02,
  });
  const sticksInstanced = new THREE.InstancedMesh(
    unitStickGeom,
    pineLumberMat,
    stickPieces.length
  );
  sticksInstanced.castShadow = true;
  sticksInstanced.receiveShadow = true;
  sticksInstanced.userData.building = building;

  const osbMat = new THREE.MeshStandardMaterial({
    color: 0xc49557,
    roughness: 0.9,
    metalness: 0.02,
  });
  const osbDeckInstanced = new THREE.InstancedMesh(
    unitStickGeom,
    osbMat,
    osbDeckPieces.length
  );
  osbDeckInstanced.receiveShadow = true;
  osbDeckInstanced.castShadow = true;

  framingGroup.add(sticksInstanced, osbDeckInstanced);
  framingGroup.visible = false;
  alignedHouseRoot.add(framingGroup);

  // ---------------------------------------------------------------------------
  // 5. Stage 4a: Roof Sheathing -> Finished Shingled Hipped Roof & Dormer
  // ---------------------------------------------------------------------------
  const mainRoofGeom = buildHippedRoofGeometry(
    MAIN_MIN_X,
    MAIN_MAX_X,
    MAIN_MIN_Z,
    MAIN_MAX_Z,
    SECOND_TOP_Y - 0.05,
    mainPeakY + 0.12,
    true,
    0.58
  );
  const garageRoofGeom = buildHippedRoofGeometry(
    GARAGE_MIN_X,
    GARAGE_MAX_X,
    GARAGE_MIN_Z - 2.4,
    GARAGE_MAX_Z,
    GARAGE_TOP_Y - 0.05,
    garPeakY + 0.1,
    false,
    0.52
  );

  // OSB roof sheathing layer (appears first over trusses at p: 0.70 -> 0.76)
  const roofSheathingGroup = new THREE.Group();
  const osbRoofMat = new THREE.MeshStandardMaterial({
    color: 0xc99c5e,
    roughness: 0.92,
  });
  const mainOsbRoof = new THREE.Mesh(mainRoofGeom, osbRoofMat);
  mainOsbRoof.position.y = -0.06;
  mainOsbRoof.castShadow = true;
  const garageOsbRoof = new THREE.Mesh(garageRoofGeom, osbRoofMat);
  garageOsbRoof.position.y = -0.06;
  garageOsbRoof.castShadow = true;
  roofSheathingGroup.add(mainOsbRoof, garageOsbRoof);
  roofSheathingGroup.visible = false;
  alignedHouseRoot.add(roofSheathingGroup);

  // Finished dark charcoal architectural shingle roof + white fascia + front arched dormer + vent
  const finishedRoofGroup = new THREE.Group();
  finishedRoofGroup.name = "finished-shingled-roof-7504";
  const roofShingleMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.roofShingleTex,
    roughness: 0.88,
    metalness: 0.05,
  });
  const dormerCapMat = new THREE.MeshStandardMaterial({
    color: 0x2a2e35,
    roughness: 0.88,
    metalness: 0.05,
  });
  const whiteTrimMat = new THREE.MeshStandardMaterial({
    color: 0xf4f2ec,
    roughness: 0.65,
    metalness: 0.02,
  });

  const mainShingleRoof = new THREE.Mesh(mainRoofGeom, roofShingleMat);
  mainShingleRoof.castShadow = true;
  mainShingleRoof.receiveShadow = true;
  mainShingleRoof.userData.building = building;

  const garageShingleRoof = new THREE.Mesh(garageRoofGeom, roofShingleMat);
  garageShingleRoof.castShadow = true;
  garageShingleRoof.receiveShadow = true;
  garageShingleRoof.userData.building = building;

  // White fascia / eave soffit bands matching 7504_s.jpg & 7504_se.jpg
  const mainFascia = new THREE.Mesh(
    new THREE.BoxGeometry(
      MAIN_MAX_X - MAIN_MIN_X + 1.12,
      0.24,
      MAIN_MAX_Z - MAIN_MIN_Z + 1.12
    ),
    whiteTrimMat
  );
  mainFascia.position.set(
    (MAIN_MIN_X + MAIN_MAX_X) * 0.5,
    SECOND_TOP_Y - 0.14,
    (MAIN_MIN_Z + MAIN_MAX_Z) * 0.5
  );
  const garageFascia = new THREE.Mesh(
    new THREE.BoxGeometry(
      GARAGE_MAX_X - GARAGE_MIN_X + 1.0,
      0.24,
      GARAGE_MAX_Z - GARAGE_MIN_Z + 1.0
    ),
    whiteTrimMat
  );
  garageFascia.position.set(
    garMidX,
    GARAGE_TOP_Y - 0.14,
    (GARAGE_MIN_Z + GARAGE_MAX_Z) * 0.5
  );

  // Signature arched front dormer on the projecting garage roof (7504_s.jpg & 7504_se.jpg)
  const dormerGroup = new THREE.Group();
  dormerGroup.position.set(garMidX, GARAGE_TOP_Y + 1.55, dormZ - 0.45);
  const dormerBody = new THREE.Mesh(
    new THREE.BoxGeometry(1.78, 1.75, 2.35),
    whiteTrimMat
  );
  dormerBody.castShadow = true;
  const dormerWin = new THREE.Mesh(
    new THREE.BoxGeometry(1.06, 1.25, 0.08),
    new THREE.MeshStandardMaterial({ color: 0x26323c, roughness: 0.25, metalness: 0.3 })
  );
  dormerWin.position.set(0, -0.05, 1.18);
  const dormerArchRoof = new THREE.Mesh(
    new THREE.CylinderGeometry(0.98, 0.98, 2.65, 14, 1, false, 0, Math.PI),
    dormerCapMat
  );
  dormerArchRoof.rotation.z = Math.PI / 2;
  dormerArchRoof.rotation.y = Math.PI / 2;
  dormerArchRoof.position.set(0, 0.82, 0.05);
  dormerArchRoof.scale.set(1.0, 0.46, 1.0);
  dormerGroup.add(dormerBody, dormerWin, dormerArchRoof);

  // Small arched pediment crown over the 2nd-floor French doors (seen in 7504_s.jpg)
  const balconyPediment = new THREE.Mesh(
    new THREE.CylinderGeometry(1.65, 1.65, 0.55, 14, 1, false, 0, Math.PI),
    whiteTrimMat
  );
  balconyPediment.rotation.z = Math.PI / 2;
  balconyPediment.rotation.y = Math.PI / 2;
  balconyPediment.position.set(
    (PORTICO_MIN_X + PORTICO_MAX_X) * 0.5,
    SECOND_TOP_Y - 0.06,
    MAIN_MAX_Z + 0.22
  );
  balconyPediment.scale.set(1.0, 0.38, 1.0);

  // Metal chimney flue pipe on upper right roof (visible in 7504_s.jpg!)
  const chimneyFlue = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.18, 1.25, 10),
    new THREE.MeshStandardMaterial({ color: 0x9aa2a8, roughness: 0.45, metalness: 0.6 })
  );
  chimneyFlue.position.set(MAIN_MAX_X - 2.6, mainPeakY + 0.15, mainMidZ - 0.5);

  finishedRoofGroup.add(
    mainShingleRoof,
    garageShingleRoof,
    mainFascia,
    garageFascia,
    dormerGroup,
    balconyPediment,
    chimneyFlue
  );
  finishedRoofGroup.visible = false;
  alignedHouseRoot.add(finishedRoofGroup);
  pickables.push(mainShingleRoof, garageShingleRoof);

  // ---------------------------------------------------------------------------
  // 6. Stage 4b: Exterior Elevation-Photo Siding, Stone Veneer & Front Portico
  // ---------------------------------------------------------------------------
  const finishedExteriorGroup = new THREE.Group();
  finishedExteriorGroup.name = "finished-exterior-siding-7504";

  const matSouthMain = new THREE.MeshStandardMaterial({
    map: textures.southMainTex,
    roughness: 0.76,
    metalness: 0.02,
  });
  const matSouthUpperRight = new THREE.MeshStandardMaterial({
    map: textures.southUpperRightTex,
    roughness: 0.76,
    metalness: 0.02,
  });
  const matSouthGarage = new THREE.MeshStandardMaterial({
    map: textures.southGarageTex,
    roughness: 0.76,
    metalness: 0.02,
  });
  const matGarageReturn = new THREE.MeshStandardMaterial({
    map: textures.garageReturnTex,
    roughness: 0.78,
    metalness: 0.02,
  });
  const matEast = new THREE.MeshStandardMaterial({
    map: textures.eastGarageTex,
    roughness: 0.76,
    metalness: 0.03,
  });
  const matWest = new THREE.MeshStandardMaterial({
    map: textures.westFacadeTex,
    roughness: 0.78,
    metalness: 0.02,
  });
  const matNorth = new THREE.MeshStandardMaterial({
    map: textures.northRearTex,
    roughness: 0.78,
    metalness: 0.02,
  });
  const matFoundationStone = new THREE.MeshStandardMaterial({
    map: textures.foundationStoneTex,
    roughness: 0.88,
    metalness: 0.02,
  });
  const matWalkoutRearFoundation = new THREE.MeshStandardMaterial({
    map: textures.walkoutRearFoundationTex,
    roughness: 0.86,
    metalness: 0.02,
  });
  const exteriorWallMaterials = [
    matSouthMain,
    matSouthUpperRight,
    matSouthGarage,
    matGarageReturn,
    matEast,
    matWest,
    matNorth,
    matFoundationStone,
    matWalkoutRearFoundation,
  ];

  // Split exterior walls into 1st-floor and 2nd-floor bands so siding visibly climbs from
  // ground floor up to 2nd floor over the open stick framing during Stage 4!
  const sidingFloor1 = new THREE.Group();
  const sidingFloor2 = new THREE.Group();

  const mainH = SECOND_TOP_Y - FOUNDATION_TOP_Y;
  const f1Frac = FIRST_FLOOR_H / mainH; // ~0.52

  const addExteriorPanel = (
    parent: THREE.Group,
    geom: THREE.BufferGeometry,
    mat: THREE.MeshStandardMaterial
  ) => {
    const mesh = new THREE.Mesh(geom, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.building = building;
    parent.add(mesh);
    pickables.push(mesh);
  };

  // --- First-floor elevation-photo walls (all strictly outward-facing!) ---
  // South main wall facing South (+Z): 7504_s.jpg left facade (stone + portico entrance + lime-green door)
  addExteriorPanel(
    sidingFloor1,
    buildFacadeQuad(MAIN_MIN_X, MAIN_MAX_Z, GARAGE_MIN_X, MAIN_MAX_Z, FOUNDATION_TOP_Y, FIRST_TOP_Y, [0, 1], 0, 1, 0, f1Frac),
    matSouthMain
  );
  // South projecting garage wing facing South (+Z): 7504_s.jpg right wing (twin windows + stone skirt)
  addExteriorPanel(
    sidingFloor1,
    buildFacadeQuad(GARAGE_MIN_X, GARAGE_MAX_Z, GARAGE_MAX_X, GARAGE_MAX_Z, FOUNDATION_TOP_Y, GARAGE_TOP_Y, [0, 1], 0, 1, 0, 1),
    matSouthGarage
  );
  // West return wall of projecting garage wing facing West (-X)
  addExteriorPanel(
    sidingFloor1,
    buildFacadeQuad(GARAGE_MIN_X, GARAGE_MIN_Z, GARAGE_MIN_X, GARAGE_MAX_Z, FOUNDATION_TOP_Y, GARAGE_TOP_Y, [-1, 0], 0, 1, 0, 1),
    matGarageReturn
  );
  // East garage wing wall facing East (+X): side-entry single + double white garage doors (7504_se.jpg)
  addExteriorPanel(
    sidingFloor1,
    buildFacadeQuad(GARAGE_MAX_X, GARAGE_MIN_Z, GARAGE_MAX_X, GARAGE_MAX_Z, FOUNDATION_TOP_Y, GARAGE_TOP_Y, [1, 0], 0, 0.52, 0, 1),
    matEast
  );
  // East main rear wall (1st floor) facing East (+X): service door + rear East windows
  addExteriorPanel(
    sidingFloor1,
    buildFacadeQuad(MAIN_MAX_X, MAIN_MIN_Z, MAIN_MAX_X, MAIN_MAX_Z, FOUNDATION_TOP_Y, FIRST_TOP_Y, [1, 0], 0.52, 1.0, 0, f1Frac),
    matEast
  );
  // West main wall (1st floor) facing West (-X)
  addExteriorPanel(
    sidingFloor1,
    buildFacadeQuad(MAIN_MIN_X, MAIN_MIN_Z, MAIN_MIN_X, MAIN_MAX_Z, FOUNDATION_TOP_Y, FIRST_TOP_Y, [-1, 0], 0, 1, 0, f1Frac),
    matWest
  );
  // North rear wall (1st floor) facing North (-Z)
  addExteriorPanel(
    sidingFloor1,
    buildFacadeQuad(MAIN_MIN_X, MAIN_MIN_Z, MAIN_MAX_X, MAIN_MIN_Z, FOUNDATION_TOP_Y, FIRST_TOP_Y, [0, -1], 0, 1, 0, f1Frac),
    matNorth
  );

  // --- Second-floor elevation-photo walls (all strictly outward-facing!) ---
  // South 2nd-floor main left section aligned vertically right over the 1st-floor main wall & portico
  addExteriorPanel(
    sidingFloor2,
    buildFacadeQuad(MAIN_MIN_X, MAIN_MAX_Z, GARAGE_MIN_X, MAIN_MAX_Z, FIRST_TOP_Y, SECOND_TOP_Y, [0, 1], 0, 1, f1Frac, 1),
    matSouthMain
  );
  // South 2nd-floor right section above/behind the projecting garage wing roof
  addExteriorPanel(
    sidingFloor2,
    buildFacadeQuad(GARAGE_MIN_X, MAIN_MAX_Z, MAIN_MAX_X, MAIN_MAX_Z, FIRST_TOP_Y, SECOND_TOP_Y, [0, 1], 0, 1, 0, 1),
    matSouthUpperRight
  );
  // East main wall 2nd floor facing East (+X)
  addExteriorPanel(
    sidingFloor2,
    buildFacadeQuad(MAIN_MAX_X, MAIN_MIN_Z, MAIN_MAX_X, MAIN_MAX_Z, FIRST_TOP_Y, SECOND_TOP_Y, [1, 0], 0.52, 1.0, f1Frac, 1),
    matEast
  );
  // West main wall 2nd floor facing West (-X)
  addExteriorPanel(
    sidingFloor2,
    buildFacadeQuad(MAIN_MIN_X, MAIN_MIN_Z, MAIN_MIN_X, MAIN_MAX_Z, FIRST_TOP_Y, SECOND_TOP_Y, [-1, 0], 0, 1, f1Frac, 1),
    matWest
  );
  // North rear wall 2nd floor facing North (-Z)
  addExteriorPanel(
    sidingFloor2,
    buildFacadeQuad(MAIN_MIN_X, MAIN_MIN_Z, MAIN_MAX_X, MAIN_MIN_Z, FIRST_TOP_Y, SECOND_TOP_Y, [0, -1], 0, 1, f1Frac, 1),
    matNorth
  );

  // --- 3D Architectural Portico, Balcony & Wrought-Iron Railing (7504_s.jpg) ---
  const porticoGroup = new THREE.Group();
  const porticoCX = (PORTICO_MIN_X + PORTICO_MAX_X) * 0.5;
  const porticoW = PORTICO_MAX_X - PORTICO_MIN_X;
  const porticoD = PORTICO_MAX_Z - PORTICO_MIN_Z;

  // Concrete porch slab & stone-clad base seated cleanly into front grade
  const porchSlab = new THREE.Mesh(
    new THREE.BoxGeometry(porticoW + 0.24, 0.26, porticoD + 0.28),
    new THREE.MeshStandardMaterial({ color: 0xc9c2b6, roughness: 0.9 })
  );
  porchSlab.position.set(porticoCX, FOUNDATION_TOP_Y - 0.05, PORTICO_MIN_Z + porticoD * 0.5);
  porchSlab.receiveShadow = true;

  const porchStoneBase = new THREE.Mesh(
    new THREE.BoxGeometry(porticoW + 0.16, 1.35, porticoD + 0.2),
    matFoundationStone
  );
  porchStoneBase.position.set(porticoCX, FOUNDATION_TOP_Y - 0.84, PORTICO_MIN_Z + porticoD * 0.5);
  porchStoneBase.castShadow = true;
  porchStoneBase.receiveShadow = true;
  porticoGroup.add(porchStoneBase);

  // White portico piers & header entablature
  const pierGeom = new THREE.BoxGeometry(0.42, FIRST_FLOOR_H - 0.4, 0.42);
  const pierL = new THREE.Mesh(pierGeom, whiteTrimMat);
  pierL.position.set(PORTICO_MIN_X + 0.22, FOUNDATION_TOP_Y + (FIRST_FLOOR_H - 0.4) * 0.5, PORTICO_MAX_Z - 0.2);
  pierL.castShadow = true;
  const pierR = new THREE.Mesh(pierGeom, whiteTrimMat);
  pierR.position.set(PORTICO_MAX_X - 0.22, FOUNDATION_TOP_Y + (FIRST_FLOOR_H - 0.4) * 0.5, PORTICO_MAX_Z - 0.2);
  pierR.castShadow = true;

  const porticoHeader = new THREE.Mesh(
    new THREE.BoxGeometry(porticoW + 0.24, 0.62, porticoD + 0.24),
    whiteTrimMat
  );
  porticoHeader.position.set(porticoCX, FIRST_TOP_Y - 0.16, PORTICO_MIN_Z + porticoD * 0.5);
  porticoHeader.castShadow = true;

  // Black wrought-iron upper balcony railing
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x1b1e21,
    roughness: 0.5,
    metalness: 0.6,
  });
  const railH = 0.88;
  const frontTopRail = new THREE.Mesh(new THREE.BoxGeometry(porticoW, 0.06, 0.06), ironMat);
  frontTopRail.position.set(porticoCX, FIRST_TOP_Y + railH, PORTICO_MAX_Z);
  const sideRailL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, porticoD), ironMat);
  sideRailL.position.set(PORTICO_MIN_X, FIRST_TOP_Y + railH, PORTICO_MIN_Z + porticoD * 0.5);
  const sideRailR = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, porticoD), ironMat);
  sideRailR.position.set(PORTICO_MAX_X, FIRST_TOP_Y + railH, PORTICO_MIN_Z + porticoD * 0.5);
  porticoGroup.add(porchSlab, pierL, pierR, porticoHeader, frontTopRail, sideRailL, sideRailR);

  // Vertical iron balusters across front balcony
  const balGeom = new THREE.BoxGeometry(0.04, railH, 0.04);
  for (let b = 0; b <= 10; b++) {
    const bx = PORTICO_MIN_X + (b / 10) * porticoW;
    const bal = new THREE.Mesh(balGeom, ironMat);
    bal.position.set(bx, FIRST_TOP_Y + railH * 0.5, PORTICO_MAX_Z);
    porticoGroup.add(bal);
  }

  sidingFloor2.add(porticoGroup);
  finishedExteriorGroup.add(sidingFloor1, sidingFloor2);
  finishedExteriorGroup.visible = false;
  alignedHouseRoot.add(finishedExteriorGroup);

  // --- Above-grade Foundation Cladding Wrap (100% COPLANAR & FLUSH with the 6 perimeter
  // exterior siding walls — 0.00m step, covering concrete walls from below lowest grade to FOUNDATION_TOP_Y!) ---
  const foundationCladdingGroup = new THREE.Group();
  foundationCladdingGroup.name = "foundation-stone-cladding-7504";

  const addFlushFoundationPanel = (
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    outwardNormalXZ: [number, number],
    mat: THREE.MeshStandardMaterial,
    uRepeat?: number
  ) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const geom = buildFacadeQuad(
      x0,
      z0,
      x1,
      z1,
      BASEMENT_FLOOR_Y,
      FOUNDATION_TOP_Y + 0.01,
      outwardNormalXZ,
      0,
      uRepeat ?? len / 5.5,
      0,
      1
    );
    const mesh = new THREE.Mesh(geom, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.building = building;
    foundationCladdingGroup.add(mesh);
    pickables.push(mesh);
  };

  // Exact same 6 flush perimeter planes as sidingFloor1 & foundationWallBoxes!
  addFlushFoundationPanel(MAIN_MIN_X, MAIN_MAX_Z, GARAGE_MIN_X, MAIN_MAX_Z, [0, 1], matFoundationStone);
  addFlushFoundationPanel(GARAGE_MIN_X, GARAGE_MAX_Z, GARAGE_MAX_X, GARAGE_MAX_Z, [0, 1], matFoundationStone);
  addFlushFoundationPanel(GARAGE_MIN_X, GARAGE_MIN_Z, GARAGE_MIN_X, GARAGE_MAX_Z, [-1, 0], matFoundationStone);
  addFlushFoundationPanel(MAIN_MAX_X, MAIN_MIN_Z, MAIN_MAX_X, GARAGE_MAX_Z, [1, 0], matFoundationStone);
  addFlushFoundationPanel(MAIN_MIN_X, MAIN_MIN_Z, MAIN_MIN_X, MAIN_MAX_Z, [-1, 0], matFoundationStone);
  // North rear tall walkout foundation wall uses stone veneer with walkout basement windows
  addFlushFoundationPanel(MAIN_MIN_X, MAIN_MIN_Z, MAIN_MAX_X, MAIN_MIN_Z, [0, -1], matWalkoutRearFoundation, 1);

  foundationCladdingGroup.visible = false;
  alignedHouseRoot.add(foundationCladdingGroup);

  // Roof address badge ("7504")
  const roofBadgeTex = createRoofBadgeTexture7504();
  const badgeGeom = new THREE.PlaneGeometry(9.6, 4.8);
  badgeGeom.rotateX(-Math.PI / 2);
  const badgeMat = new THREE.MeshBasicMaterial({
    map: roofBadgeTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const roofBadgeMesh = new THREE.Mesh(badgeGeom, badgeMat);
  roofBadgeMesh.position.set(-1.5, mainPeakY + 0.85, mainMidZ);
  roofBadgeMesh.renderOrder = 5;
  roofBadgeMesh.visible = false;
  houseRoot.add(roofBadgeMesh);

  // ---------------------------------------------------------------------------
  // 7. Construction Equipment, Trucks & Framing Crew
  // ---------------------------------------------------------------------------
  const backhoe: BackhoeRig = createBackhoeRig();
  const dumpTruck: DumpTruckRig = createDumpTruckRig();
  const concreteTruck: ConcreteTruckRig = createConcreteTruckRig();
  const lumberTruck: LumberTruckRig = createLumberTruckRig();
  const finishVan: FinishVanRig = createFinishVanRig();
  const framingCrew: FramingCrewRig = createFramingCrewRig(5);

  backhoe.group.visible = false;
  dumpTruck.group.visible = false;
  concreteTruck.group.visible = false;
  lumberTruck.group.visible = false;
  finishVan.group.visible = false;

  vehiclesRoot.add(
    backhoe.group,
    dumpTruck.group,
    concreteTruck.group,
    lumberTruck.group,
    finishVan.group
  );
  houseRoot.add(framingCrew.group);

  // Reusable scratch objects to keep per-frame GC zero
  const zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  const tempPos = new THREE.Vector3();
  const tempQuat = new THREE.Quaternion();
  const tempScale = new THREE.Vector3();
  const tempMat = new THREE.Matrix4();

  const highlightEmissive = new THREE.Color(0x52340f);
  const zeroEmissive = new THREE.Color(0x000000);
  let showRoofNumbers = true;
  let isHighlighted = false;

  // Helper: map a round-trip cycle phase u in [0..1] to path distance & heading
  // Uses a faster cruise speed on Africa Rd / Augusta Woods Ct and slower approach on Augusta Woods Ter / driveway
  const sampleRoundTrip = (
    u: number,
    arriveEnd: number,
    departStart: number,
    parkDist: number
  ): { dist: number; reverse: boolean; state: "arriving" | "parked" | "departing"; stateT: number } => {
    const startDist = 0;
    if (u < arriveEnd) {
      const k = clamp01(u / arriveEnd);
      // Slight ease-out as truck turns into 7504 driveway
      const eased = 1 - Math.pow(1 - k, 1.65);
      return {
        dist: startDist + (parkDist - startDist) * eased,
        reverse: false,
        state: "arriving",
        stateT: k,
      };
    }
    if (u < departStart) {
      const k = clamp01((u - arriveEnd) / Math.max(1e-4, departStart - arriveEnd));
      return {
        dist: parkDist,
        reverse: true, // backed/positioned ready to roll out onto Augusta Woods Ter
        state: "parked",
        stateT: k,
      };
    }
    const k = clamp01((u - departStart) / Math.max(1e-4, 1 - departStart));
    const eased = Math.pow(k, 1.55);
    return {
      dist: parkDist - (parkDist - startDist) * eased,
      reverse: true,
      state: "departing",
      stateT: k,
    };
  };

  const update = (year: number, elapsedSec: number) => {
    const stage = describeNineMonthBuildStage(year, building.yearBuilt);
    const buildStart = building.yearBuilt - DEFAULT_BUILD_DURATION_YEARS;
    const p = (year - buildStart) / DEFAULT_BUILD_DURATION_YEARS;

    // Pre-build: completely hidden
    if (p < 0) {
      houseRoot.visible = false;
      vehiclesRoot.visible = false;
      return {
        isBuilt: false,
        excavation: {
          id: building.id,
          pitRingWorldXZ,
          centerXZ: [cx, cz] as [number, number],
          pitOpen01: 0,
          lotDisturbed01: 0,
        },
        stage,
      };
    }

    houseRoot.visible = true;
    vehiclesRoot.visible = true;

    // 1. Driveway & lot disturbance
    drivewayMesh.visible = true;
    const paveT = smooth01(ramp(p, 0.91, 0.99));
    drivewayMat.color.lerpColors(gravelColor, concreteDriveColor, paveT);
    stagingGroup.visible = p < 0.95;
    stagedLumberStack.visible = p >= 0.39 && p < 0.72;

    const lotDisturbed01 =
      p < 0.03
        ? ramp(p, 0.0, 0.03)
        : p < 0.92
          ? 1.0
          : 1.0 - ramp(p, 0.92, 1.0);

    // 2. Stage 1: Basement excavation pit & terrain cutout
    const pitOpen01 =
      p < 0.03
        ? ramp(p, 0.005, 0.03)
        : p < 0.38
          ? 1.0
          : 1.0 - ramp(p, 0.38, 0.415);

    const pitActive = p >= 0.005 && p < 0.42;
    excavationGroup.visible = pitActive;
    if (pitActive) {
      const digT = smooth01(ramp(p, 0.015, 0.145));
      pitFloorMesh.position.y = 0.05 + (BASEMENT_FLOOR_Y - 0.05) * digT;
      // Spoil pile grows during initial dig, then shrinks as dump truck hauls dirt away
      const spoilGrow = ramp(p, 0.02, 0.07);
      const spoilClear = 1.0 - ramp(p, 0.11, 0.175);
      const spoilScale = Math.max(0.01, spoilGrow * spoilClear);
      spoilPile.visible = spoilScale > 0.05;
      spoilPile.scale.set(1.25 * spoilScale, 0.58 * spoilScale, 1.05 * spoilScale);
    }

    // 3. Stage 1b: Concrete wall formwork (assembles 0.14->0.20, strips 0.31->0.35)
    const formsVisible = p >= 0.14 && p < 0.355;
    formworkGroup.visible = formsVisible;
    if (formsVisible) {
      const assembleT = ramp(p, 0.14, 0.20);
      const stripT = ramp(p, 0.31, 0.355);
      for (let i = 0; i < formSegments.length; i++) {
        const segStart = (i / formSegments.length) * 0.75;
        const segT = smooth01(ramp(assembleT, segStart, segStart + 0.25));
        const seg = formSegments[i];
        seg.visible = segT > 0.02 && stripT < 0.98;
        seg.scale.set(1, Math.max(0.02, segT * (1 - stripT)), 1);
      }
    }

    // 4. Stage 2: Poured concrete basement walls & footing (0.20 -> permanent!)
    const foundationVisible = p >= 0.20;
    foundationGroup.visible = foundationVisible;
    if (foundationVisible) {
      const pourT = ramp(p, 0.205, 0.315);
      const cureT = smooth01(ramp(p, 0.31, 0.37));
      foundationMat.color.lerpColors(wetConcreteColor, curedConcreteColor, cureT);
      footingMesh.scale.set(1, Math.max(0.1, ramp(p, 0.20, 0.22)), 1);

      for (let i = 0; i < concreteWallSegments.length; i++) {
        const segStart = (i / concreteWallSegments.length) * 0.45;
        const segPour = smooth01(ramp(pourT, segStart, segStart + 0.55));
        const wallSeg = concreteWallSegments[i];
        wallSeg.visible = segPour > 0.02;
        wallSeg.scale.set(1, Math.max(0.02, segPour), 1);
      }
    }

    // 5. Stage 3: Open Stick Framing (joists, OSB deck, wall studs & roof trusses)
    const framingVisible = p >= 0.36 && p < 0.97;
    framingGroup.visible = framingVisible;
    if (framingVisible) {
      for (let i = 0; i < stickPieces.length; i++) {
        const sp = stickPieces[i];
        if (p < sp.appearStart) {
          sticksInstanced.setMatrixAt(i, zeroMatrix);
        } else if (p >= sp.appearEnd) {
          sticksInstanced.setMatrixAt(i, sp.matrix);
        } else {
          const s = smooth01(ramp(p, sp.appearStart, sp.appearEnd));
          sp.matrix.decompose(tempPos, tempQuat, tempScale);
          tempScale.multiplyScalar(Math.max(0.05, s));
          tempMat.compose(tempPos, tempQuat, tempScale);
          sticksInstanced.setMatrixAt(i, tempMat);
        }
      }
      sticksInstanced.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < osbDeckPieces.length; i++) {
        const dp = osbDeckPieces[i];
        if (p < dp.appearStart) {
          osbDeckInstanced.setMatrixAt(i, zeroMatrix);
        } else if (p >= dp.appearEnd) {
          osbDeckInstanced.setMatrixAt(i, dp.matrix);
        } else {
          const s = smooth01(ramp(p, dp.appearStart, dp.appearEnd));
          dp.matrix.decompose(tempPos, tempQuat, tempScale);
          tempScale.multiplyScalar(Math.max(0.05, s));
          tempMat.compose(tempPos, tempQuat, tempScale);
          osbDeckInstanced.setMatrixAt(i, tempMat);
        }
      }
      osbDeckInstanced.instanceMatrix.needsUpdate = true;
    }

    // 6. Stage 4a: Roof sheathing -> Finished weathered-shingle hipped roof
    // Anchor roof meshes cleanly to their own eave heights so they never dip below eaves
    const osbRoofT = smooth01(ramp(p, 0.70, 0.76));
    const shingleRoofT = smooth01(ramp(p, 0.76, 0.84));
    roofSheathingGroup.visible = osbRoofT > 0.01 && shingleRoofT < 0.98;
    if (roofSheathingGroup.visible) {
      const s = Math.max(0.05, osbRoofT);
      mainOsbRoof.scale.set(1, s, 1);
      mainOsbRoof.position.y = SECOND_TOP_Y * (1 - s) - 0.06;
      garageOsbRoof.scale.set(1, s, 1);
      garageOsbRoof.position.y = GARAGE_TOP_Y * (1 - s) - 0.06;
    }

    finishedRoofGroup.visible = shingleRoofT > 0.01;
    if (finishedRoofGroup.visible) {
      const s = Math.max(0.05, shingleRoofT);
      mainShingleRoof.scale.set(1, s, 1);
      mainShingleRoof.position.y = SECOND_TOP_Y * (1 - s);
      garageShingleRoof.scale.set(1, s, 1);
      garageShingleRoof.position.y = GARAGE_TOP_Y * (1 - s);
      mainFascia.visible = shingleRoofT > 0.2;
      garageFascia.visible = shingleRoofT > 0.2;
      dormerGroup.visible = shingleRoofT > 0.55;
      balconyPediment.visible = shingleRoofT > 0.65;
      chimneyFlue.visible = shingleRoofT > 0.75;
    }

    // 7. Stage 4b: Exterior elevation-photo siding & above-grade foundation stone cladding
    const f1SidingT = smooth01(ramp(p, 0.78, 0.88));
    const f2SidingT = smooth01(ramp(p, 0.86, 0.96));
    finishedExteriorGroup.visible = f1SidingT > 0.01;
    foundationCladdingGroup.visible = f1SidingT > 0.01;
    if (finishedExteriorGroup.visible) {
      // Stone veneer / walkout foundation cladding climbs upward from basement grade to sill plate
      const fCladS = Math.max(0.02, f1SidingT);
      foundationCladdingGroup.scale.set(1, fCladS, 1);
      foundationCladdingGroup.position.y = BASEMENT_FLOOR_Y * (1 - fCladS);

      sidingFloor1.visible = f1SidingT > 0.01;
      sidingFloor1.position.y = FOUNDATION_TOP_Y * (1 - f1SidingT);
      sidingFloor1.scale.set(1, Math.max(0.02, f1SidingT), 1);

      sidingFloor2.visible = f2SidingT > 0.01;
      sidingFloor2.position.y = FIRST_TOP_Y * (1 - f2SidingT);
      sidingFloor2.scale.set(1, Math.max(0.02, f2SidingT), 1);
      porticoGroup.visible = f2SidingT > 0.5;
    }

    roofBadgeMesh.visible = showRoofNumbers && p >= 0.92;

    // -------------------------------------------------------------------------
    // 8. Animated Vehicles Driving In / Working / Driving Out + Crew
    // -------------------------------------------------------------------------
    const parkDist = accessPath.totalLength - 4.0;
    const backhoeParkDist = accessPath.totalLength - 9.0;

    // 8a. Backhoe / Excavator (p: 0.00 -> 0.20)
    const backhoeActive = p >= 0.0 && p < 0.20;
    backhoe.group.visible = backhoeActive;
    if (backhoeActive) {
      if (p < 0.025) {
        // Tracks in along Augusta Woods Ter & up 7504 driveway
        const arriveT = smooth01(ramp(p, 0.0, 0.025));
        const d = Math.max(0, backhoeParkDist - 70) + 70 * arriveT;
        backhoe.setTransportPose(accessPath.samplePose(d, false));
      } else if (p < 0.165) {
        // Digging station on SE rim facing NW into the basement pit, swinging East onto the dump truck bed
        const bx = cx + 8.6;
        const bz = cz + 11.4;
        const by = dem.sampleRelativeY(bx, bz);
        backhoe.group.position.set(bx, by + 0.04, bz);
        const digCycle = (elapsedSec * 0.24 + p * 18) % 1;
        // Base yaw -2.13 rad (NW into pit); slew -2.18 rad swings cleanly to +1.97 rad (ENE over dump truck bed)
        backhoe.setDigCycle(digCycle, -2.13, -2.18);
      } else {
        // Tracks out down driveway onto Augusta Woods Ter
        const exitT = smooth01(ramp(p, 0.165, 0.20));
        const d = backhoeParkDist - 85 * exitT;
        backhoe.setTransportPose(accessPath.samplePose(Math.max(0, d), true));
      }
    }

    // 8b. Dump Truck hauling excavated dirt away (p: 0.015 -> 0.165)
    const dumpActive = p >= 0.015 && p < 0.165;
    dumpTruck.group.visible = dumpActive;
    if (dumpActive) {
      // Continuous live haul round trips (~11.5s per full drive-in -> fill -> haul-out cycle)
      // plus phase progression tied to timeline p so each 2-week step advances cycles
      const haulU = (elapsedSec / 11.5 + (p - 0.015) * 14) % 1;
      const trip = sampleRoundTrip(haulU, 0.34, 0.66, parkDist);
      const pose = accessPath.samplePose(trip.dist, trip.reverse);
      dumpTruck.setPose(pose, trip.dist);

      if (trip.state === "arriving") {
        dumpTruck.setDirtFill(0);
      } else if (trip.state === "parked") {
        dumpTruck.setDirtFill(smooth01(trip.stateT));
      } else {
        dumpTruck.setDirtFill(1.0); // Hauling excavated dirt away down Augusta Woods Ter!
      }
    }

    // 8c. Concrete Mixer Truck pouring basement walls (p: 0.20 -> 0.335)
    const concreteActive = p >= 0.20 && p < 0.335;
    concreteTruck.group.visible = concreteActive;
    if (concreteActive) {
      const mixerU = (elapsedSec / 12.5 + (p - 0.2) * 12) % 1;
      const trip = sampleRoundTrip(mixerU, 0.3, 0.72, parkDist - 1.5);
      const pose = accessPath.samplePose(trip.dist, trip.reverse);
      concreteTruck.setPose(pose, trip.dist);

      const pouring = trip.state === "parked";
      const drumSpin = elapsedSec * (pouring ? 3.8 : 1.5);
      // Truck parked facing South (+Z); +1.25 rad aims rear (-Z) discharge chute WNW directly into basement forms
      const chuteSwivel = pouring ? 1.25 + Math.sin(elapsedSec * 1.3) * 0.28 : 0;
      concreteTruck.updateMixer(drumSpin, chuteSwivel, pouring);
    }

    // 8d. Lumber Delivery Flatbed Truck (p: 0.355 -> 0.44)
    const lumberActive = p >= 0.355 && p < 0.44;
    lumberTruck.group.visible = lumberActive;
    if (lumberActive) {
      const k = ramp(p, 0.355, 0.44);
      const trip = sampleRoundTrip(k, 0.32, 0.66, parkDist - 2.0);
      const pose = accessPath.samplePose(trip.dist, trip.reverse);
      lumberTruck.setPose(pose, trip.dist);
      lumberTruck.setCargoVisible(trip.state === "arriving" || (trip.state === "parked" && trip.stateT < 0.55));
    }

    // 8e. Roofing & Siding Contractor Work Van (p: 0.70 -> 0.99)
    const vanActive = p >= 0.70 && p < 0.99;
    finishVan.group.visible = vanActive;
    if (vanActive) {
      let vanDist = parkDist - 4.0;
      let reverse = true;
      if (p < 0.735) {
        // Drives in at start of roofing
        const k = smooth01(ramp(p, 0.70, 0.735));
        vanDist = (parkDist - 4.0) * k;
        reverse = false;
      } else if (p >= 0.83 && p < 0.865) {
        // Mid-stage siding supply trip out & back
        const supplyU = ramp(p, 0.83, 0.865);
        const trip = sampleRoundTrip(supplyU, 0.48, 0.52, parkDist - 4.0);
        vanDist = trip.dist;
        reverse = trip.reverse;
      } else if (p >= 0.945) {
        // Drives cleanly off the property as 7504 finishes
        const k = smooth01(ramp(p, 0.945, 0.99));
        vanDist = (parkDist - 4.0) * (1 - k);
        reverse = true;
      }
      const pose = accessPath.samplePose(vanDist, reverse);
      finishVan.setPose(pose, vanDist);
    }

    // 8f. Animated Framing & Finish Crew positions per construction stage
    if (p >= 0.37 && p < 0.52) {
      // Framing 1st-floor deck & stick stud walls
      framingCrew.update(
        elapsedSec,
        [
          [-6.0, FOUNDATION_TOP_Y + 0.08, 2.8, 0.4],
          [2.5, FOUNDATION_TOP_Y + 0.08, 7.6, -0.8],
          [-8.5, FOUNDATION_TOP_Y + 0.08, -6.0, 1.2],
          [5.2, FOUNDATION_TOP_Y + 0.08, -5.8, -2.1],
          [6.8, FOUNDATION_TOP_Y + 0.08, 6.2, 2.5],
        ],
        5
      );
    } else if (p >= 0.52 && p < 0.63) {
      // Framing 2nd-floor deck & stick walls
      framingCrew.update(
        elapsedSec,
        [
          [-7.5, FIRST_TOP_Y + 0.08, 2.2, 0.2],
          [-2.0, FIRST_TOP_Y + 0.08, 2.6, -0.5],
          [4.2, FIRST_TOP_Y + 0.08, -5.5, 2.8],
          [-5.4, FIRST_TOP_Y + 0.08, -6.2, 1.4],
          [5.8, FIRST_TOP_Y + 0.08, 1.8, -1.8],
        ],
        5
      );
    } else if (p >= 0.63 && p < 0.84) {
      // Assembling roof trusses, sheathing & shingling roof
      framingCrew.update(
        elapsedSec,
        [
          [-5.5, SECOND_TOP_Y + 0.3, 1.6, 0.1],
          [1.0, SECOND_TOP_Y + 0.3, -1.2, -1.2],
          [3.6, GARAGE_TOP_Y + 0.4, 7.8, 0.3],
          [-1.5, SECOND_TOP_Y + 0.3, -5.8, 2.7],
        ],
        4
      );
    } else if (p >= 0.84 && p < 0.96) {
      // Installing exterior siding, trim & front portico
      const gFrontY = dem.sampleRelativeY(cx - 5.2, cz + 6.4) - baseY;
      const gEastY = dem.sampleRelativeY(cx + 9.0, cz + 5.0) - baseY;
      const gWestY = dem.sampleRelativeY(cx - 12.0, cz - 1.5) - baseY;
      framingCrew.update(
        elapsedSec,
        [
          [-5.2, gFrontY, 6.8, Math.PI],
          [3.0, gFrontY, 11.4, Math.PI],
          [9.0, gEastY, 5.5, -Math.PI * 0.5],
          [-12.0, gWestY, -1.5, Math.PI * 0.5],
        ],
        4
      );
    } else {
      framingCrew.update(elapsedSec, [], 0);
    }

    // Hover highlight emissive feedback
    const em = isHighlighted ? highlightEmissive : zeroEmissive;
    for (const m of exteriorWallMaterials) m.emissive.copy(em);
    roofShingleMat.emissive.copy(em);

    return {
      isBuilt: year >= building.yearBuilt,
      excavation: {
        id: building.id,
        pitRingWorldXZ,
        centerXZ: [cx, cz] as [number, number],
        pitOpen01,
        lotDisturbed01,
      },
      stage,
    };
  };

  return {
    building,
    group: root,
    pickables,
    update,
    updateCameraBearing: (bearingRad: number) => {
      roofBadgeMesh.rotation.y = -bearingRad;
    },
    setRoofNumbersVisible: (visible: boolean) => {
      showRoofNumbers = visible;
    },
    setHighlighted: (highlighted: boolean) => {
      isHighlighted = highlighted;
    },
    dispose: () => {
      textures.dispose();
      roofBadgeTex.dispose();
    },
  };
}
