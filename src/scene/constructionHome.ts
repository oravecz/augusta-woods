import * as THREE from "three/webgpu";
import type { ElevationManifestEntry } from "../data/elevationsLoader";
import type { JoinedBuilding, SpatialDataset } from "../types/spatial";
import type { ConstructionFleetPool } from "./constructionFleet";
import { buildLotAccessPlan, type LotAccessPlan } from "./constructionVehicles";
import { normalizeFootprintRing } from "./elevationTexturing";
import {
  createHomeElevationTextures,
  type HomeStyleProfile,
} from "./homeCatalog";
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

export interface NeighborhoodHomeUpdateResult {
  isBuilt: boolean;
  excavation: LotExcavationState;
  stage: ConstructionStageSummary;
  address: string;
}

export interface NeighborhoodHomeRig {
  building: JoinedBuilding;
  effectiveYearBuilt: number;
  isLegacyPre1990: boolean;
  access: LotAccessPlan | null;
  group: THREE.Group;
  pickables: THREE.Object3D[];
  update: (
    year: number,
    elapsedSec: number,
    fleet?: ConstructionFleetPool
  ) => NeighborhoodHomeUpdateResult;
  updateCameraBearing: (bearingRad: number) => void;
  setRoofNumbersVisible: (visible: boolean) => void;
  setHighlighted: (highlighted: boolean) => void;
  dispose: () => void;
}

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

function pointInPoly2D(
  x: number,
  z: number,
  pts: Array<[number, number]>
): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0];
    const zi = pts[i][1];
    const xj = pts[j][0];
    const zj = pts[j][1];
    if (
      zi > z !== zj > z &&
      x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi
    ) {
      inside = !inside;
    }
  }
  return inside;
}

function distToPolyBoundary(
  x: number,
  z: number,
  pts: Array<[number, number]>
): number {
  let minD2 = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[(i + 1) % pts.length];
    const vx = bx - ax;
    const vz = bz - az;
    const l2 = vx * vx + vz * vz;
    const t =
      l2 > 1e-8 ? Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / l2)) : 0;
    const dx = x - (ax + t * vx);
    const dz = z - (az + t * vz);
    const d2 = dx * dx + dz * dz;
    if (d2 < minD2) minD2 = d2;
  }
  return Math.sqrt(minD2);
}

/**
 * Cleanly simplify collinear/tiny micro-segments on a positive-area polygon ring.
 */
function cleanPolygonRing(
  pts: Array<[number, number]>
): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[(i - 1 + pts.length) % pts.length];
    const curr = pts[i];
    const next = pts[(i + 1) % pts.length];
    const d1 = Math.hypot(curr[0] - prev[0], curr[1] - prev[1]);
    const d2 = Math.hypot(next[0] - curr[0], next[1] - curr[1]);
    if (d1 < 0.08) continue;
    const u1x = (curr[0] - prev[0]) / d1;
    const u1z = (curr[1] - prev[1]) / d1;
    const u2x = (next[0] - curr[0]) / Math.max(1e-5, d2);
    const u2z = (next[1] - curr[1]) / Math.max(1e-5, d2);
    // Drop near-collinear redundant vertices
    if (u1x * u2x + u1z * u2z > 0.9992 && d1 < 3.0 && d2 < 3.0) continue;
    out.push(curr);
  }
  return out.length >= 3 ? out : pts;
}

/**
 * Compute an exact mitered inward (+d) or outward (-d) polygon offset for an area2 > 0 ring.
 * Clamps extreme acute miters so complex concave GIS polygons never spike.
 */
export function offsetPolygonRing(
  pts: Array<[number, number]>,
  inwardDist: number
): Array<[number, number]> {
  const n = pts.length;
  if (n < 3 || Math.abs(inwardDist) < 1e-5) return pts.map((p) => [p[0], p[1]]);

  // Precompute inward unit normals for each edge (for area2 > 0, outward is (dz, -dx) -> inward is (-dz, dx))
  const edgeInNormals: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[(i + 1) % n];
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz) || 1;
    edgeInNormals.push([-dz / len, dx / len]);
  }

  const maxMiter = Math.abs(inwardDist) * 2.1;
  const out: Array<[number, number]> = [];

  for (let i = 0; i < n; i++) {
    const [px, pz] = pts[i];
    const [n1x, n1z] = edgeInNormals[(i - 1 + n) % n];
    const [n2x, n2z] = edgeInNormals[i];

    // Solve line intersection: dot(X - P, n1) = d, dot(X - P, n2) = d
    const det = n1x * n2z - n1z * n2x;
    let ox: number;
    let oz: number;

    if (Math.abs(det) > 0.08) {
      ox = (inwardDist * (n2z - n1z)) / det;
      oz = (inwardDist * (n1x - n2x)) / det;
      const mag = Math.hypot(ox, oz);
      if (mag > maxMiter) {
        ox = (ox / mag) * maxMiter;
        oz = (oz / mag) * maxMiter;
      }
    } else {
      const bx = n1x + n2x;
      const bz = n1z + n2z;
      const bLen = Math.hypot(bx, bz) || 1;
      ox = (bx / bLen) * inwardDist;
      oz = (bz / bLen) * inwardDist;
    }

    out.push([px + ox, pz + oz]);
  }

  return out;
}

/**
 * Build a single flush, mitered hollow perimeter wall mesh (outer face, inner face, and top cap)
 * with ZERO protruding corner boxes.
 */
function buildHollowWallRingGeometry(
  outerPts: Array<[number, number]>,
  innerPts: Array<[number, number]>,
  yBottom: number,
  yTop: number
): THREE.BufferGeometry {
  const n = outerPts.length;
  const positions: number[] = [];

  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const [oAx, oAz] = outerPts[i];
    const [oBx, oBz] = outerPts[j];
    const [iAx, iAz] = innerPts[i];
    const [iBx, iBz] = innerPts[j];

    // Outer wall face (CCW outward: B_bot -> A_bot -> A_top, B_bot -> A_top -> B_top)
    positions.push(
      oBx, yBottom, oBz,
      oAx, yBottom, oAz,
      oAx, yTop, oAz,
      oBx, yBottom, oBz,
      oAx, yTop, oAz,
      oBx, yTop, oBz
    );

    // Inner wall face (CCW inward: A_bot -> B_bot -> B_top, A_bot -> B_top -> A_top)
    positions.push(
      iAx, yBottom, iAz,
      iBx, yBottom, iBz,
      iBx, yTop, iBz,
      iAx, yBottom, iAz,
      iBx, yTop, iBz,
      iAx, yTop, iAz
    );

    // Top cap face (facing +Y)
    positions.push(
      oBx, yTop, oBz,
      oAx, yTop, oAz,
      iAx, yTop, iAz,
      oBx, yTop, oBz,
      iAx, yTop, iAz,
      iBx, yTop, iBz
    );
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geom.computeVertexNormals();
  return geom;
}

/**
 * Build an outward-facing perimeter band (yBottom -> yTop) grouped into 4 cardinal
 * material slots [0=N, 1=E, 2=S, 3=W] with viewer left-to-right UVs.
 */
function buildCardinalWallBandGeometry(
  pts: Array<[number, number]>,
  yBottom: number,
  yTop: number,
  vBottom = 0,
  vTop = 1
): THREE.BufferGeometry {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const spanX = Math.max(1, maxX - minX);
  const spanZ = Math.max(1, maxZ - minZ);

  const buckets: Array<{ positions: number[]; normals: number[]; uvs: number[] }> =
    [0, 1, 2, 3].map(() => ({ positions: [], normals: [], uvs: [] }));

  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[(i + 1) % pts.length];
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 1e-4) continue;

    // Outward normal for area2 > 0 ring
    const nx = dz / len;
    const nz = -dx / len;

    let gIdx: number;
    let uA: number;
    let uB: number;
    if (Math.abs(nz) >= Math.abs(nx)) {
      if (nz < 0) {
        gIdx = 0; // North (-Z)
        uA = (maxX - ax) / spanX;
        uB = (maxX - bx) / spanX;
      } else {
        gIdx = 2; // South (+Z)
        uA = (ax - minX) / spanX;
        uB = (bx - minX) / spanX;
      }
    } else if (nx > 0) {
      gIdx = 1; // East (+X)
      uA = (maxZ - az) / spanZ;
      uB = (maxZ - bz) / spanZ;
    } else {
      gIdx = 3; // West (-X)
      uA = (az - minZ) / spanZ;
      uB = (bz - minZ) / spanZ;
    }

    const bucket = buckets[gIdx];
    bucket.positions.push(
      bx, yBottom, bz,
      ax, yBottom, az,
      ax, yTop, az,
      bx, yBottom, bz,
      ax, yTop, az,
      bx, yTop, bz
    );
    for (let k = 0; k < 6; k++) bucket.normals.push(nx, 0, nz);
    bucket.uvs.push(
      uB, vBottom,
      uA, vBottom,
      uA, vTop,
      uB, vBottom,
      uA, vTop,
      uB, vTop
    );
  }

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const geom = new THREE.BufferGeometry();

  let startVert = 0;
  for (let g = 0; g < 4; g++) {
    const b = buckets[g];
    const count = b.positions.length / 3;
    positions.push(...b.positions);
    normals.push(...b.normals);
    uvs.push(...b.uvs);
    geom.addGroup(startVert, count, g);
    startVert += count;
  }

  geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  return geom;
}

/**
 * Build flush coplanar above-grade foundation cladding directly along `pts`
 * (0.00m step with exterior siding above, covering poured concrete down into terrain grade).
 * Group 0 = standard stone/brick foundation wrap, Group 1 = tall walkout basement wall (> 1.15m exposed).
 */
function buildFlushFoundationCladdingGeometry(
  pts: Array<[number, number]>,
  dem: SpatialDataset["dem"],
  cx: number,
  cz: number,
  baseY: number,
  yBottom: number,
  yTop: number
): THREE.BufferGeometry {
  const std = { positions: [] as number[], normals: [] as number[], uvs: [] as number[] };
  const walk = { positions: [] as number[], normals: [] as number[], uvs: [] as number[] };

  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[(i + 1) % pts.length];
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 0.08) continue;

    const nx = dz / len;
    const nz = -dx / len;
    const midGradeY =
      dem.sampleRelativeY(cx + (ax + bx) * 0.5, cz + (az + bz) * 0.5) - baseY;
    const exposedH = yTop - midGradeY;
    const useWalkout = exposedH > 1.25 && len > 4.2;

    const bucket = useWalkout ? walk : std;
    const uMax = useWalkout ? 1.0 : len / 5.2;

    bucket.positions.push(
      bx, yBottom, bz,
      ax, yBottom, az,
      ax, yTop, az,
      bx, yBottom, bz,
      ax, yTop, az,
      bx, yTop, bz
    );
    for (let k = 0; k < 6; k++) bucket.normals.push(nx, 0, nz);
    bucket.uvs.push(0, 0, uMax, 0, uMax, 1, 0, 0, uMax, 1, 0, 1);
  }

  const positions = [...std.positions, ...walk.positions];
  const normals = [...std.normals, ...walk.normals];
  const uvs = [...std.uvs, ...walk.uvs];
  const geom = new THREE.BufferGeometry();
  const stdCount = std.positions.length / 3;
  const walkCount = walk.positions.length / 3;
  geom.addGroup(0, stdCount, 0);
  geom.addGroup(stdCount, walkCount, 1);
  geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  return geom;
}

/**
 * Simple Bowyer-Watson 2D Delaunay triangulation over point array `[x, z]`
 * used to build exact multi-wing pitched hipped roofs over any GIS footprint polygon.
 */
function delaunayTriangulate2D(
  points: Array<[number, number]>
): Array<[number, number, number]> {
  const n = points.length;
  if (n < 3) return [];

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of points) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const dMax = Math.max(maxX - minX, maxZ - minZ, 1) * 8;
  const midX = (minX + maxX) * 0.5;
  const midZ = (minZ + maxZ) * 0.5;

  const allPts: Array<[number, number]> = [
    ...points,
    [midX - dMax, midZ - dMax],
    [midX + dMax, midZ - dMax],
    [midX, midZ + dMax],
  ];

  interface Tri {
    a: number;
    b: number;
    c: number;
    ccx: number;
    ccz: number;
    r2: number;
  }

  const makeTri = (a: number, b: number, c: number): Tri | null => {
    const [ax, az] = allPts[a];
    const [bx, bz] = allPts[b];
    const [cx, cz] = allPts[c];
    const d = 2 * (ax * (bz - cz) + bx * (cz - az) + cx * (az - bz));
    if (Math.abs(d) < 1e-9) return null;
    const a2 = ax * ax + az * az;
    const b2 = bx * bx + bz * bz;
    const c2 = cx * cx + cz * cz;
    const ux = (a2 * (bz - cz) + b2 * (cz - az) + c2 * (az - bz)) / d;
    const uz = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
    const dx = ax - ux;
    const dz = az - uz;
    return { a, b, c, ccx: ux, ccz: uz, r2: dx * dx + dz * dz };
  };

  const superTri = makeTri(n, n + 1, n + 2);
  if (!superTri) return [];
  let triangles: Tri[] = [superTri];

  for (let pi = 0; pi < n; pi++) {
    const [px, pz] = allPts[pi];
    const bad: Tri[] = [];
    const good: Tri[] = [];

    for (let t = 0; t < triangles.length; t++) {
      const tri = triangles[t];
      const dx = px - tri.ccx;
      const dz = pz - tri.ccz;
      if (dx * dx + dz * dz <= tri.r2 + 1e-7) {
        bad.push(tri);
      } else {
        good.push(tri);
      }
    }

    // Collect boundary edges of polygonal hole (edges belonging to exactly 1 bad triangle)
    const edgeCount = new Map<string, [number, number, number]>();
    const addEdge = (u: number, v: number) => {
      const key = u < v ? `${u}:${v}` : `${v}:${u}`;
      const prev = edgeCount.get(key);
      if (prev) prev[2]++;
      else edgeCount.set(key, [u, v, 1]);
    };
    for (const tri of bad) {
      addEdge(tri.a, tri.b);
      addEdge(tri.b, tri.c);
      addEdge(tri.c, tri.a);
    }

    for (const [u, v, cnt] of edgeCount.values()) {
      if (cnt !== 1) continue;
      const nt = makeTri(u, v, pi);
      if (nt) good.push(nt);
    }
    triangles = good;
  }

  const out: Array<[number, number, number]> = [];
  for (const tri of triangles) {
    if (tri.a >= n || tri.b >= n || tri.c >= n) continue;
    out.push([tri.a, tri.b, tri.c]);
  }
  return out;
}

/**
 * Build a watertight, multi-wing pitched hipped roof + matching crisp fascia eave trim
 * directly over ANY concave or convex GIS footprint polygon.
 */
export function buildPolygonHippedRoofGeometry(
  cleanPts: Array<[number, number]>,
  eaveY: number,
  maxPeakHeight: number,
  pitchSlope = 0.56,
  overhang = 0.52
): {
  roofGeom: THREE.BufferGeometry;
  fasciaGeom: THREE.BufferGeometry;
  peakY: number;
} {
  const eavePts = offsetPolygonRing(cleanPts, -overhang);

  // 1. Densify eave boundary every ~1.7m for crisp straight eaves
  const samplePts: Array<[number, number]> = [];
  const sampleHeights: number[] = [];

  for (let i = 0; i < eavePts.length; i++) {
    const [ax, az] = eavePts[i];
    const [bx, bz] = eavePts[(i + 1) % eavePts.length];
    const len = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(1, Math.ceil(len / 1.7));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      samplePts.push([ax + (bx - ax) * t, az + (bz - az) * t]);
      sampleHeights.push(eaveY);
    }
  }

  // 2. Scatter regular interior grid points strictly inside eavePts with exact distance-to-eave pitch
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of eavePts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }

  const gridStep = 1.65;
  let peakY = eaveY + 1.0;

  for (let x = minX + gridStep * 0.5; x < maxX; x += gridStep) {
    for (let z = minZ + gridStep * 0.5; z < maxZ; z += gridStep) {
      if (!pointInPoly2D(x, z, eavePts)) continue;
      const dist = distToPolyBoundary(x, z, eavePts);
      if (dist < 0.72) continue;
      const h = eaveY + Math.min(maxPeakHeight, dist * pitchSlope);
      if (h > peakY) peakY = h;
      // Tiny deterministic jitter prevents co-circular degenerate Delaunay quads
      const jx = Math.sin(x * 13.7 + z * 7.3) * 0.015;
      const jz = Math.cos(x * 9.1 - z * 11.9) * 0.015;
      samplePts.push([x + jx, z + jz]);
      sampleHeights.push(h);
    }
  }

  const tris = delaunayTriangulate2D(samplePts);
  const positions: number[] = [];
  const uvs: number[] = [];

  for (const [ia, ib, ic] of tris) {
    const [ax, az] = samplePts[ia];
    const [bx, bz] = samplePts[ib];
    const [cx, cz] = samplePts[ic];
    // Filter out exterior concave bridge triangles
    const midX = (ax + bx + cx) / 3;
    const midZ = (az + bz + cz) / 3;
    if (!pointInPoly2D(midX, midZ, eavePts)) continue;

    const ay = sampleHeights[ia];
    const by = sampleHeights[ib];
    const cy = sampleHeights[ic];

    // Ensure upward normal (+Y)
    const abx = bx - ax;
    const abz = bz - az;
    const acx = cx - ax;
    const acz = cz - az;
    const ny = abz * acx - abx * acz;

    if (ny >= 0) {
      positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
      uvs.push(ax * 0.14, az * 0.14, bx * 0.14, bz * 0.14, cx * 0.14, cz * 0.14);
    } else {
      positions.push(ax, ay, az, cx, cy, cz, bx, by, bz);
      uvs.push(ax * 0.14, az * 0.14, cx * 0.14, cz * 0.14, bx * 0.14, bz * 0.14);
    }
  }

  const roofGeom = new THREE.BufferGeometry();
  roofGeom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  roofGeom.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  roofGeom.computeVertexNormals();

  // Crisp fascia & soffit eave band wrapping `eavePts`
  const fasciaInner = offsetPolygonRing(eavePts, 0.45);
  const fasciaGeom = buildHollowWallRingGeometry(
    eavePts,
    fasciaInner,
    eaveY - 0.24,
    eaveY + 0.02
  );

  return { roofGeom, fasciaGeom, peakY };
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
  return new THREE.Matrix4().compose(
    mid,
    quat,
    new THREE.Vector3(thicknessX, Math.max(0.01, len), thicknessZ)
  );
}

/**
 * Intersect a horizontal scanline (in principal rotated frame) with a closed 2D polygon,
 * returning sorted [zStart, zEnd] interior chords for floor joists & stick roof trusses.
 */
function intersectPolygonScanlineX(
  poly: Array<[number, number]>,
  xVal: number
): Array<[number, number]> {
  const hits: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const [ax, az] = poly[i];
    const [bx, bz] = poly[(i + 1) % poly.length];
    if ((ax <= xVal && bx > xVal) || (bx <= xVal && ax > xVal)) {
      const t = (xVal - ax) / (bx - ax);
      hits.push(az + t * (bz - az));
    }
  }
  hits.sort((a, b) => a - b);
  const segs: Array<[number, number]> = [];
  for (let i = 0; i + 1 < hits.length; i += 2) {
    if (hits[i + 1] - hits[i] > 1.2) {
      segs.push([hits[i], hits[i + 1]]);
    }
  }
  return segs;
}

function buildLotDrivewayGeometry(
  spineWorldXZ: Array<[number, number]>,
  dem: SpatialDataset["dem"],
  cx: number,
  cz: number,
  baseY: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  let accum = 0;

  for (let i = 0; i < spineWorldXZ.length - 1; i++) {
    const [ax, az] = spineWorldXZ[i];
    const [bx, bz] = spineWorldXZ[i + 1];
    const segLen = Math.hypot(bx - ax, bz - az);
    if (segLen < 0.2) continue;
    const steps = Math.max(2, Math.ceil(segLen / 2.4));
    const dx = (bx - ax) / segLen;
    const dz = (bz - az) / segLen;
    const nx = -dz;
    const nz = dx;
    const wA = i === 0 ? 2.8 : i === spineWorldXZ.length - 2 ? 3.4 : 2.3;
    const wB = i === spineWorldXZ.length - 2 ? 4.0 : 2.4;

    for (let s = 0; s < steps; s++) {
      const t0 = s / steps;
      const t1 = (s + 1) / steps;
      const x0 = ax + (bx - ax) * t0;
      const z0 = az + (bz - az) * t0;
      const x1 = ax + (bx - ax) * t1;
      const z1 = az + (bz - az) * t1;
      const hw0 = wA + (wB - wA) * t0;
      const hw1 = wA + (wB - wA) * t1;

      const lx0 = x0 + nx * hw0;
      const lz0 = z0 + nz * hw0;
      const rx0 = x0 - nx * hw0;
      const rz0 = z0 - nz * hw0;
      const lx1 = x1 + nx * hw1;
      const lz1 = z1 + nz * hw1;
      const rx1 = x1 - nx * hw1;
      const rz1 = z1 - nz * hw1;

      const ly0 = dem.sampleRelativeY(lx0, lz0) - baseY + 0.17;
      const ry0 = dem.sampleRelativeY(rx0, rz0) - baseY + 0.17;
      const ly1 = dem.sampleRelativeY(lx1, lz1) - baseY + 0.17;
      const ry1 = dem.sampleRelativeY(rx1, rz1) - baseY + 0.17;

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

function createHouseRoofBadgeTexture(streetNumber: string): THREE.CanvasTexture {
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

  ctx.fillStyle = "rgba(15, 22, 19, 0.88)";
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = "rgba(232, 184, 92, 0.92)";
  ctx.stroke();

  ctx.font = `700 ${streetNumber.length >= 4 ? 64 : 72}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#fff7e4";
  ctx.fillText(streetNumber, 128, 67);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Create a complete, flush multi-stage 9-month construction & elevation-textured
 * residence rig for any home on Augusta Woods Ct or Augusta Woods Ter.
 */
export function createNeighborhoodHomeRig(
  building: JoinedBuilding,
  profile: HomeStyleProfile,
  elevationEntries: ElevationManifestEntry[],
  dataset: SpatialDataset
): NeighborhoodHomeRig {
  const { dem, streets } = dataset;
  const [cx, cz] = building.centroidXZ;
  const baseY = building.baseElevation;
  const isLegacyPre1990 = building.yearBuilt < 1990;
  const effectiveYearBuilt = isLegacyPre1990
    ? building.yearBuilt
    : building.yearBuilt + profile.completionOffsetYears;

  const normalized = normalizeFootprintRing(building.ring, cx, cz);
  const cleanPts = cleanPolygonRing(normalized);
  const worldRingXZ: Array<[number, number]> = cleanPts.map(([lx, lz]) => [
    cx + lx,
    cz + lz,
  ]);

  // Measure real sloped DEM grade around perimeter so foundation & cladding never float or gap
  let minRimY = Infinity;
  let maxRimY = -Infinity;
  let maxRadius = 6;
  for (const [lx, lz] of cleanPts) {
    const ry = dem.sampleRelativeY(cx + lx, cz + lz) - baseY;
    if (ry < minRimY) minRimY = ry;
    if (ry > maxRimY) maxRimY = ry;
    const rad = Math.hypot(lx, lz);
    if (rad > maxRadius) maxRadius = rad;
  }

  const foundationTopY = maxRimY + 0.28;
  const basementFloorY = minRimY - 2.35;
  const isOneStory = building.storyHeight <= 1;
  const firstFloorH = isOneStory ? 3.85 : 3.2;
  const secondFloorH = isOneStory ? 0 : 2.95;
  const firstTopY = foundationTopY + firstFloorH;
  const eaveY = firstTopY + secondFloorH;
  const maxRoofPeakH = isOneStory ? 3.3 : 3.6;

  // Terrain basement pit cutout polygon (inset 0.35m inside cleanPts in world coords)
  const pitCutoutLocal = offsetPolygonRing(cleanPts, 0.35);
  const pitRingWorldXZ: Array<[number, number]> = pitCutoutLocal.map(([lx, lz]) => [
    cx + lx,
    cz + lz,
  ]);

  const access: LotAccessPlan | null = isLegacyPre1990
    ? null
    : buildLotAccessPlan(streets, dem, building.address, [cx, cz], worldRingXZ);

  const root = new THREE.Group();
  root.name = `aw-home-${building.streetNumber}`;
  root.position.set(cx, baseY, cz);

  const pickables: THREE.Object3D[] = [];
  const textures = createHomeElevationTextures(
    profile,
    elevationEntries,
    building.storyHeight
  );

  // ---------------------------------------------------------------------------
  // 1. Driveway (Gravel during construction -> concrete at finish)
  // ---------------------------------------------------------------------------
  const gravelColor = new THREE.Color(0x7d7263);
  const concreteDriveColor = new THREE.Color(0xd9d3c6);
  const drivewayMat = new THREE.MeshStandardMaterial({
    color: isLegacyPre1990 ? concreteDriveColor.clone() : gravelColor.clone(),
    roughness: 0.94,
    metalness: 0.02,
  });
  let drivewayMesh: THREE.Mesh | null = null;
  if (access && access.drivewaySpine.length >= 2) {
    drivewayMesh = new THREE.Mesh(
      buildLotDrivewayGeometry(access.drivewaySpine, dem, cx, cz, baseY),
      drivewayMat
    );
    drivewayMesh.receiveShadow = true;
    drivewayMesh.visible = false;
    root.add(drivewayMesh);
  }

  // ---------------------------------------------------------------------------
  // 2. Stage 1-3 Construction Meshes (only needed for post-1990 built homes!)
  // ---------------------------------------------------------------------------
  let excavationGroup: THREE.Group | null = null;
  let pitFloorMesh: THREE.Mesh | null = null;
  let formworkGroup: THREE.Group | null = null;
  let foundationGroup: THREE.Group | null = null;
  let foundationMat: THREE.MeshStandardMaterial | null = null;
  let foundationWallsMesh: THREE.Mesh | null = null;
  let footingMesh: THREE.Mesh | null = null;
  let framingGroup: THREE.Group | null = null;
  let sticksInstanced: THREE.InstancedMesh | null = null;
  let osbDeckInstanced: THREE.InstancedMesh | null = null;
  const stickPieces: StickPiece[] = [];
  const osbDeckPieces: StickPiece[] = [];
  let roofSheathingMesh: THREE.Mesh | null = null;

  const wetConcreteColor = new THREE.Color(0x5b6064);
  const curedConcreteColor = new THREE.Color(0xa2a6a8);

  if (!isLegacyPre1990) {
    // 2a. Recessed Basement Excavation Pit
    excavationGroup = new THREE.Group();
    const pitWallPos: number[] = [];
    for (let i = 0; i < cleanPts.length; i++) {
      const [ax, az] = cleanPts[i];
      const [bx, bz] = cleanPts[(i + 1) % cleanPts.length];
      const rimAY = dem.sampleRelativeY(cx + ax, cz + az) - baseY + 0.14;
      const rimBY = dem.sampleRelativeY(cx + bx, cz + bz) - baseY + 0.14;
      pitWallPos.push(
        ax, rimAY, az,
        bx, rimBY, bz,
        bx * 0.96, basementFloorY, bz * 0.96,
        ax, rimAY, az,
        bx * 0.96, basementFloorY, bz * 0.96,
        ax * 0.96, basementFloorY, az * 0.96
      );
    }
    const pitWallGeom = new THREE.BufferGeometry();
    pitWallGeom.setAttribute("position", new THREE.Float32BufferAttribute(pitWallPos, 3));
    pitWallGeom.computeVertexNormals();
    const pitWallsMesh = new THREE.Mesh(
      pitWallGeom,
      new THREE.MeshStandardMaterial({
        color: 0x6f4a2e,
        roughness: 0.98,
        side: THREE.DoubleSide,
      })
    );
    pitWallsMesh.receiveShadow = true;

    const pitShape = new THREE.Shape();
    pitShape.moveTo(cleanPts[0][0], -cleanPts[0][1]);
    for (let i = 1; i < cleanPts.length; i++) {
      pitShape.lineTo(cleanPts[i][0], -cleanPts[i][1]);
    }
    pitShape.closePath();
    const pitFloorGeom = new THREE.ShapeGeometry(pitShape);
    pitFloorGeom.rotateX(-Math.PI / 2);
    pitFloorMesh = new THREE.Mesh(
      pitFloorGeom,
      new THREE.MeshStandardMaterial({ color: 0x5c3c24, roughness: 0.98 })
    );
    pitFloorMesh.receiveShadow = true;

    excavationGroup.add(pitWallsMesh, pitFloorMesh);
    excavationGroup.visible = false;
    root.add(excavationGroup);

    // 2b. Flush Mitered Concrete Wall Formwork & Poured Basement Walls
    const outerConcretePts = offsetPolygonRing(cleanPts, 0.02);
    const innerConcretePts = offsetPolygonRing(cleanPts, 0.34);

    formworkGroup = new THREE.Group();
    const formMat = new THREE.MeshStandardMaterial({ color: 0x876c4a, roughness: 0.88 });
    const outerFormGeom = buildHollowWallRingGeometry(
      offsetPolygonRing(cleanPts, -0.05),
      offsetPolygonRing(cleanPts, 0.01),
      basementFloorY,
      foundationTopY + 0.14
    );
    const innerFormGeom = buildHollowWallRingGeometry(
      offsetPolygonRing(cleanPts, 0.35),
      offsetPolygonRing(cleanPts, 0.41),
      basementFloorY,
      foundationTopY + 0.14
    );
    const outerFormMesh = new THREE.Mesh(outerFormGeom, formMat);
    outerFormMesh.castShadow = true;
    const innerFormMesh = new THREE.Mesh(innerFormGeom, formMat);
    formworkGroup.add(outerFormMesh, innerFormMesh);
    formworkGroup.visible = false;
    root.add(formworkGroup);

    foundationGroup = new THREE.Group();
    foundationMat = new THREE.MeshStandardMaterial({
      color: wetConcreteColor.clone(),
      roughness: 0.9,
      metalness: 0.04,
    });

    const footingPts = offsetPolygonRing(cleanPts, 0.04);
    const footingShape = new THREE.Shape();
    footingShape.moveTo(footingPts[0][0], -footingPts[0][1]);
    for (let i = 1; i < footingPts.length; i++) {
      footingShape.lineTo(footingPts[i][0], -footingPts[i][1]);
    }
    footingShape.closePath();
    footingMesh = new THREE.Mesh(
      new THREE.ExtrudeGeometry(footingShape, {
        depth: 0.22,
        bevelEnabled: false,
      }).rotateX(-Math.PI / 2),
      foundationMat
    );
    footingMesh.position.y = basementFloorY;
    footingMesh.receiveShadow = true;

    foundationWallsMesh = new THREE.Mesh(
      buildHollowWallRingGeometry(
        outerConcretePts,
        innerConcretePts,
        basementFloorY,
        foundationTopY
      ),
      foundationMat
    );
    foundationWallsMesh.castShadow = true;
    foundationWallsMesh.receiveShadow = true;
    foundationWallsMesh.userData.building = building;
    foundationGroup.add(footingMesh, foundationWallsMesh);
    foundationGroup.visible = false;
    root.add(foundationGroup);

    // 2c. True Open Stick-Built Lumber Skeleton (Joists, OSB Deck, Stud Walls & Pitched Trusses!)
    const studRing = offsetPolygonRing(cleanPts, 0.16);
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

    // Determine dominant axis angle (mod 90 deg) for neat parallel joists & roof trusses
    let sx = 0;
    let sz = 0;
    for (let i = 0; i < studRing.length; i++) {
      const [ax, az] = studRing[i];
      const [bx, bz] = studRing[(i + 1) % studRing.length];
      const dx = bx - ax;
      const dz = bz - az;
      const l2 = dx * dx + dz * dz;
      const a4 = Math.atan2(dz, dx) * 4;
      sx += Math.cos(a4) * l2;
      sz += Math.sin(a4) * l2;
    }
    const domAng = Math.atan2(sz, sx) / 4;
    const cosD = Math.cos(domAng);
    const sinD = Math.sin(domAng);
    const toLocalD = (x: number, z: number): [number, number] => [
      x * cosD + z * sinD,
      -x * sinD + z * cosD,
    ];
    const fromLocalD = (lx: number, lz: number): [number, number] => [
      lx * cosD - lz * sinD,
      lx * sinD + lz * cosD,
    ];

    const rotStudRing = studRing.map(([x, z]) => toLocalD(x, z));
    let rMinX = Infinity;
    let rMaxX = -Infinity;
    let rMinZ = Infinity;
    let rMaxZ = -Infinity;
    for (const [rx, rz] of rotStudRing) {
      if (rx < rMinX) rMinX = rx;
      if (rx > rMaxX) rMaxX = rx;
      if (rz < rMinZ) rMinZ = rz;
      if (rz > rMaxZ) rMaxZ = rz;
    }

    const addPolygonFloorDeck = (
      deckY: number,
      joistP0: number,
      joistP1: number,
      deckP0: number,
      deckP1: number
    ) => {
      // Rim joists around perimeter
      for (let i = 0; i < studRing.length; i++) {
        const [ax, az] = studRing[i];
        const [bx, bz] = studRing[(i + 1) % studRing.length];
        if (Math.hypot(bx - ax, bz - az) > 0.25) {
          addStick(ax, deckY - 0.14, az, bx, deckY - 0.14, bz, 0.12, 0.22, joistP0, joistP0 + 0.012);
        }
      }
      // Parallel interior floor joists clipped cleanly to polygon
      const joistStep = 1.15;
      const cols = Math.max(3, Math.floor((rMaxX - rMinX) / joistStep));
      for (let c = 1; c < cols; c++) {
        const frac = c / cols;
        const rx = rMinX + frac * (rMaxX - rMinX);
        const p = joistP0 + (joistP1 - joistP0) * frac;
        const chords = intersectPolygonScanlineX(rotStudRing, rx);
        for (const [z0, z1] of chords) {
          const [ax, az] = fromLocalD(rx, z0);
          const [bx, bz] = fromLocalD(rx, z1);
          addStick(ax, deckY - 0.14, az, bx, deckY - 0.14, bz, 0.08, 0.2, p, p + 0.01);
        }
      }

      // OSB plywood deck panels inside polygon
      const cell = 2.4;
      const deckQuat = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0),
        -domAng
      );
      const validCenters: Array<[number, number]> = [];
      for (let rx = rMinX + cell * 0.5; rx < rMaxX; rx += cell) {
        for (let rz = rMinZ + cell * 0.5; rz < rMaxZ; rz += cell) {
          if (pointInPoly2D(rx, rz, rotStudRing)) {
            validCenters.push(fromLocalD(rx, rz));
          }
        }
      }
      for (let i = 0; i < validCenters.length; i++) {
        const [px, pz] = validCenters[i];
        const frac = i / Math.max(1, validCenters.length);
        osbDeckPieces.push({
          matrix: new THREE.Matrix4().compose(
            new THREE.Vector3(px, deckY, pz),
            deckQuat,
            new THREE.Vector3(cell - 0.08, 0.06, cell - 0.08)
          ),
          appearStart: deckP0 + (deckP1 - deckP0) * frac * 0.85,
          appearEnd: deckP0 + (deckP1 - deckP0) * (frac * 0.85 + 0.15),
        });
      }
    };

    const addPolygonStudWalls = (
      y0: number,
      y1: number,
      pStart: number,
      pEnd: number
    ) => {
      const nEdges = studRing.length;
      const spanP = Math.max(0.01, pEnd - pStart);
      for (let i = 0; i < nEdges; i++) {
        const [ax, az] = studRing[i];
        const [bx, bz] = studRing[(i + 1) % nEdges];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.35) continue;

        const eP0 = pStart + (i / nEdges) * spanP * 0.72;
        const eP1 = eP0 + spanP * 0.28;

        // Bottom sill plate & double top plate
        addStick(ax, y0 + 0.05, az, bx, y0 + 0.05, bz, 0.13, 0.09, eP0, eP0 + 0.008);
        addStick(ax, y1 - 0.07, az, bx, y1 - 0.07, bz, 0.13, 0.12, eP1 - 0.008, eP1);

        // Framed window rough openings along walls >= 3.2m
        const openings: Array<{ t0: number; t1: number }> = [];
        if (len >= 7.5) {
          openings.push({ t0: 0.18, t1: 0.36 }, { t0: 0.62, t1: 0.8 });
        } else if (len >= 3.2) {
          openings.push({ t0: 0.32, t1: 0.68 });
        }

        const sillY = y0 + 0.88;
        const headY = y1 - 0.45;
        const studCount = Math.max(2, Math.round(len / 0.88));
        for (let s = 0; s <= studCount; s++) {
          const t = s / studCount;
          const sxPos = ax + (bx - ax) * t;
          const szPos = az + (bz - az) * t;
          const stP = eP0 + (eP1 - eP0) * (0.12 + 0.72 * t);
          const inOp = openings.some((op) => t > op.t0 + 0.03 && t < op.t1 - 0.03);
          if (inOp) {
            addStick(sxPos, y0 + 0.08, szPos, sxPos, sillY, szPos, 0.1, 0.12, stP, stP + 0.01);
            addStick(sxPos, headY, szPos, sxPos, y1 - 0.1, szPos, 0.1, 0.12, stP, stP + 0.01);
          } else {
            addStick(sxPos, y0 + 0.08, szPos, sxPos, y1 - 0.1, szPos, 0.1, 0.12, stP, stP + 0.01);
          }
        }

        for (const op of openings) {
          const ox0 = ax + (bx - ax) * op.t0;
          const oz0 = az + (bz - az) * op.t0;
          const ox1 = ax + (bx - ax) * op.t1;
          const oz1 = az + (bz - az) * op.t1;
          const opP = (eP0 + eP1) * 0.5;
          addStick(ox0, y0 + 0.08, oz0, ox0, y1 - 0.1, oz0, 0.14, 0.14, opP, opP + 0.012);
          addStick(ox1, y0 + 0.08, oz1, ox1, y1 - 0.1, oz1, 0.14, 0.14, opP, opP + 0.012);
          addStick(ox0, headY, oz0, ox1, headY, oz1, 0.14, 0.2, opP + 0.004, opP + 0.015);
          addStick(ox0, sillY, oz0, ox1, sillY, oz1, 0.12, 0.1, opP + 0.004, opP + 0.015);
        }
      }
    };

    // 1st-floor deck & stud walls
    addPolygonFloorDeck(foundationTopY + 0.04, 0.36, 0.398, 0.392, 0.425);
    addPolygonStudWalls(
      foundationTopY + 0.05,
      firstTopY,
      0.422,
      isOneStory ? 0.59 : 0.51
    );

    // 2nd-floor deck & stud walls for 2-story homes
    if (!isOneStory) {
      addPolygonFloorDeck(firstTopY + 0.04, 0.51, 0.542, 0.538, 0.562);
      addPolygonStudWalls(firstTopY + 0.05, eaveY, 0.562, 0.625);
    }

    // Open pitched stick roof trusses & rafters spanning across the polygon
    const trussStep = 1.45;
    const trussCols = Math.max(4, Math.floor((rMaxX - rMinX) / trussStep));
    const trussP0 = isOneStory ? 0.6 : 0.624;
    const trussP1 = 0.7;

    let prevRidgePt: [number, number, number] | null = null;
    for (let c = 1; c < trussCols; c++) {
      const frac = c / trussCols;
      const rx = rMinX + frac * (rMaxX - rMinX);
      const tp = trussP0 + (trussP1 - trussP0) * frac;
      const chords = intersectPolygonScanlineX(rotStudRing, rx);

      let longestChord: [number, number] | null = null;
      for (const chord of chords) {
        const [z0, z1] = chord;
        const span = z1 - z0;
        if (span < 2.2) continue;
        if (!longestChord || span > longestChord[1] - longestChord[0]) {
          longestChord = chord;
        }

        const midZ = (z0 + z1) * 0.5;
        const [wx0, wz0] = fromLocalD(rx, z0);
        const [wx1, wz1] = fromLocalD(rx, z1);
        const [wmx, wmz] = fromLocalD(rx, midZ);
        const distMid = distToPolyBoundary(wmx, wmz, cleanPts);
        const localPeakY = eaveY + Math.min(maxRoofPeakH - 0.1, Math.max(0.9, distMid * 0.54));

        // Bottom tie chord + sloped left & right rafters + vertical king post + W-webs
        addStick(wx0, eaveY + 0.04, wz0, wx1, eaveY + 0.04, wz1, 0.11, 0.13, tp, tp + 0.01);
        addStick(wx0, eaveY + 0.04, wz0, wmx, localPeakY, wmz, 0.11, 0.14, tp + 0.002, tp + 0.012);
        addStick(wx1, eaveY + 0.04, wz1, wmx, localPeakY, wmz, 0.11, 0.14, tp + 0.002, tp + 0.012);
        addStick(wmx, eaveY + 0.06, wmz, wmx, localPeakY - 0.06, wmz, 0.1, 0.1, tp + 0.004, tp + 0.014);

        const midSlopeY = (eaveY + localPeakY) * 0.5;
        const [q1x, q1z] = fromLocalD(rx, (z0 + midZ) * 0.5);
        const [q2x, q2z] = fromLocalD(rx, (z1 + midZ) * 0.5);
        addStick(wmx, eaveY + 0.06, wmz, q1x, midSlopeY, q1z, 0.08, 0.09, tp + 0.006, tp + 0.015);
        addStick(wmx, eaveY + 0.06, wmz, q2x, midSlopeY, q2z, 0.08, 0.09, tp + 0.006, tp + 0.015);
      }

      if (longestChord) {
        const midZ = (longestChord[0] + longestChord[1]) * 0.5;
        const [wmx, wmz] = fromLocalD(rx, midZ);
        const distMid = distToPolyBoundary(wmx, wmz, cleanPts);
        const localPeakY = eaveY + Math.min(maxRoofPeakH - 0.1, Math.max(0.9, distMid * 0.54));
        if (prevRidgePt && Math.hypot(wmx - prevRidgePt[0], wmz - prevRidgePt[2]) < 4.5) {
          addStick(
            prevRidgePt[0], prevRidgePt[1], prevRidgePt[2],
            wmx, localPeakY, wmz,
            0.14, 0.2,
            tp, tp + 0.012
          );
        }
        prevRidgePt = [wmx, localPeakY, wmz];
      } else {
        prevRidgePt = null;
      }
    }

    const unitStickGeom = new THREE.BoxGeometry(1, 1, 1);
    const pineMat = new THREE.MeshStandardMaterial({ color: 0xdca75c, roughness: 0.86 });
    const osbMat = new THREE.MeshStandardMaterial({ color: 0xc49557, roughness: 0.9 });

    sticksInstanced = new THREE.InstancedMesh(
      unitStickGeom,
      pineMat,
      Math.max(1, stickPieces.length)
    );
    sticksInstanced.castShadow = true;
    sticksInstanced.receiveShadow = true;
    sticksInstanced.userData.building = building;

    osbDeckInstanced = new THREE.InstancedMesh(
      unitStickGeom,
      osbMat,
      Math.max(1, osbDeckPieces.length)
    );
    osbDeckInstanced.receiveShadow = true;

    framingGroup = new THREE.Group();
    framingGroup.add(sticksInstanced, osbDeckInstanced);
    framingGroup.visible = false;
    root.add(framingGroup);
  }

  // ---------------------------------------------------------------------------
  // 3. Stage 4a: Pitched Hipped Polygon Roof + Fascia Trim + OSB Roof Sheathing
  // ---------------------------------------------------------------------------
  const { roofGeom, fasciaGeom, peakY } = buildPolygonHippedRoofGeometry(
    cleanPts,
    eaveY,
    maxRoofPeakH,
    0.56,
    0.52
  );

  if (!isLegacyPre1990) {
    roofSheathingMesh = new THREE.Mesh(
      roofGeom,
      new THREE.MeshStandardMaterial({ color: 0xc89a5c, roughness: 0.92 })
    );
    roofSheathingMesh.position.y = -0.05;
    roofSheathingMesh.castShadow = true;
    roofSheathingMesh.visible = false;
    root.add(roofSheathingMesh);
  }

  const finishedRoofGroup = new THREE.Group();
  const roofShingleMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.roofShingleTexture,
    roughness: 0.88,
    metalness: 0.04,
  });
  const fasciaMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(profile.trimHex),
    roughness: 0.68,
    metalness: 0.02,
  });

  const finishedRoofMesh = new THREE.Mesh(roofGeom, roofShingleMat);
  finishedRoofMesh.castShadow = true;
  finishedRoofMesh.receiveShadow = true;
  finishedRoofMesh.userData.building = building;

  const fasciaMesh = new THREE.Mesh(fasciaGeom, fasciaMat);
  fasciaMesh.castShadow = true;
  fasciaMesh.receiveShadow = true;

  finishedRoofGroup.add(finishedRoofMesh, fasciaMesh);
  finishedRoofGroup.visible = isLegacyPre1990;
  root.add(finishedRoofGroup);
  pickables.push(finishedRoofMesh);

  // ---------------------------------------------------------------------------
  // 4. Stage 4b: Elevation-Photo Exterior Walls + Coplanar Above-Grade Foundation Cladding
  // ---------------------------------------------------------------------------
  const wallMaterials = textures.wallTextures.map(
    (tex) =>
      new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.78,
        metalness: 0.02,
      })
  );

  const foundationCladMaterials = [
    new THREE.MeshStandardMaterial({
      map: textures.foundationTexture,
      roughness: 0.88,
      metalness: 0.02,
    }),
    new THREE.MeshStandardMaterial({
      map: textures.walkoutFoundationTexture,
      roughness: 0.86,
      metalness: 0.02,
    }),
  ];

  const totalWallH = eaveY - foundationTopY;
  const f1Frac = isOneStory ? 1.0 : firstFloorH / totalWallH;

  const sidingFloor1 = new THREE.Mesh(
    buildCardinalWallBandGeometry(cleanPts, foundationTopY, firstTopY, 0, f1Frac),
    wallMaterials
  );
  sidingFloor1.castShadow = true;
  sidingFloor1.receiveShadow = true;
  sidingFloor1.userData.building = building;
  pickables.push(sidingFloor1);

  let sidingFloor2: THREE.Mesh | null = null;
  if (!isOneStory) {
    sidingFloor2 = new THREE.Mesh(
      buildCardinalWallBandGeometry(cleanPts, firstTopY, eaveY, f1Frac, 1.0),
      wallMaterials
    );
    sidingFloor2.castShadow = true;
    sidingFloor2.receiveShadow = true;
    sidingFloor2.userData.building = building;
    pickables.push(sidingFloor2);
  }

  // Coplanar flush above-grade foundation cladding directly beneath sidingFloor1
  const foundationCladdingMesh = new THREE.Mesh(
    buildFlushFoundationCladdingGeometry(
      cleanPts,
      dem,
      cx,
      cz,
      baseY,
      basementFloorY,
      foundationTopY + 0.01
    ),
    foundationCladMaterials
  );
  foundationCladdingMesh.castShadow = true;
  foundationCladdingMesh.receiveShadow = true;
  foundationCladdingMesh.userData.building = building;
  pickables.push(foundationCladdingMesh);

  const finishedExteriorGroup = new THREE.Group();
  finishedExteriorGroup.add(sidingFloor1, foundationCladdingMesh);
  if (sidingFloor2) finishedExteriorGroup.add(sidingFloor2);
  finishedExteriorGroup.visible = isLegacyPre1990;
  root.add(finishedExteriorGroup);

  // Roof street-number badge
  let roofBadgeMesh: THREE.Mesh | null = null;
  let roofBadgeTex: THREE.CanvasTexture | null = null;
  if (building.streetNumber) {
    roofBadgeTex = createHouseRoofBadgeTexture(building.streetNumber);
    const badgeW = Math.max(7.2, Math.min(11.4, maxRadius * 0.72));
    const badgeGeom = new THREE.PlaneGeometry(badgeW, badgeW * 0.5);
    badgeGeom.rotateX(-Math.PI / 2);
    roofBadgeMesh = new THREE.Mesh(
      badgeGeom,
      new THREE.MeshBasicMaterial({
        map: roofBadgeTex,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      })
    );
    roofBadgeMesh.position.set(0, peakY + 0.65, 0);
    roofBadgeMesh.renderOrder = 5;
    roofBadgeMesh.visible = isLegacyPre1990;
    root.add(roofBadgeMesh);
  }

  // Scratch matrices for zero-GC InstancedMesh updates
  const zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  const tempPos = new THREE.Vector3();
  const tempQuat = new THREE.Quaternion();
  const tempScale = new THREE.Vector3();
  const tempMat = new THREE.Matrix4();
  const highlightEmissive = new THREE.Color(0x52340f);
  const zeroEmissive = new THREE.Color(0x000000);

  let showRoofNumbers = true;
  let isHighlighted = false;
  let lastStickProgress = -1;
  const phaseSeed = ((building.id * 1.6180339) % 1) * 6.283;

  const applyHighlight = () => {
    const em = isHighlighted ? highlightEmissive : zeroEmissive;
    for (const m of wallMaterials) m.emissive.copy(em);
    for (const m of foundationCladMaterials) m.emissive.copy(em);
    roofShingleMat.emissive.copy(em);
  };

  const update = (
    year: number,
    elapsedSec: number,
    fleet?: ConstructionFleetPool
  ): NeighborhoodHomeUpdateResult => {
    applyHighlight();

    // Legacy pre-1990 home (7528) stands complete throughout the entire timeline
    if (isLegacyPre1990) {
      root.visible = true;
      finishedRoofGroup.visible = true;
      finishedExteriorGroup.visible = true;
      if (roofBadgeMesh) roofBadgeMesh.visible = showRoofNumbers;
      return {
        isBuilt: true,
        excavation: {
          id: building.id,
          pitRingWorldXZ,
          centerXZ: [cx, cz],
          pitOpen01: 0,
          lotDisturbed01: 0,
        },
        stage: {
          active: false,
          completed: true,
          progress: 1,
          stageIndex: 4,
          stageLabel: "Completed Residence",
        },
        address: building.address,
      };
    }

    const stage = describeNineMonthBuildStage(year, effectiveYearBuilt);
    const buildStart = effectiveYearBuilt - DEFAULT_BUILD_DURATION_YEARS;
    const p = (year - buildStart) / DEFAULT_BUILD_DURATION_YEARS;

    if (p < 0) {
      root.visible = false;
      return {
        isBuilt: false,
        excavation: {
          id: building.id,
          pitRingWorldXZ,
          centerXZ: [cx, cz],
          pitOpen01: 0,
          lotDisturbed01: 0,
        },
        stage,
        address: building.address,
      };
    }

    root.visible = true;

    // Driveway: gravel -> finished concrete
    if (drivewayMesh) {
      drivewayMesh.visible = true;
      const paveT = smooth01(ramp(p, 0.91, 0.99));
      drivewayMat.color.lerpColors(gravelColor, concreteDriveColor, paveT);
    }

    const lotDisturbed01 =
      p < 0.03
        ? ramp(p, 0.0, 0.03)
        : p < 0.92
          ? 1.0
          : 1.0 - ramp(p, 0.92, 1.0);

    const pitOpen01 =
      p < 0.03
        ? ramp(p, 0.005, 0.03)
        : p < 0.38
          ? 1.0
          : 1.0 - ramp(p, 0.38, 0.415);

    // Stage 1: Basement excavation pit
    if (excavationGroup && pitFloorMesh) {
      const pitActive = p >= 0.005 && p < 0.42;
      excavationGroup.visible = pitActive;
      if (pitActive) {
        const digT = smooth01(ramp(p, 0.015, 0.145));
        pitFloorMesh.position.y = 0.05 + (basementFloorY - 0.05) * digT;
      }
    }

    // Stage 1b: Formwork
    if (formworkGroup) {
      const formsVisible = p >= 0.14 && p < 0.355;
      formworkGroup.visible = formsVisible;
      if (formsVisible) {
        const assembleT = smooth01(ramp(p, 0.14, 0.2));
        const stripT = smooth01(ramp(p, 0.31, 0.355));
        const s = Math.max(0.02, assembleT * (1 - stripT));
        formworkGroup.scale.set(1, s, 1);
        formworkGroup.position.y = basementFloorY * (1 - s);
      }
    }

    // Stage 2: Flush mitered poured concrete basement walls
    if (foundationGroup && foundationMat && foundationWallsMesh && footingMesh) {
      const foundVis = p >= 0.2 && p < 0.96; // Once covered by coplanar cladding, hide inner concrete cleanly
      foundationGroup.visible = foundVis;
      if (foundVis) {
        const pourT = smooth01(ramp(p, 0.205, 0.315));
        const cureT = smooth01(ramp(p, 0.31, 0.37));
        foundationMat.color.lerpColors(wetConcreteColor, curedConcreteColor, cureT);
        const fS = Math.max(0.05, ramp(p, 0.2, 0.22));
        footingMesh.scale.set(1, fS, 1);
        const wS = Math.max(0.02, pourT);
        foundationWallsMesh.scale.set(1, wS, 1);
        foundationWallsMesh.position.y = basementFloorY * (1 - wS);
      }
    }

    // Stage 3: Stick-built framing (update InstancedMesh only when progress moves!)
    if (framingGroup && sticksInstanced && osbDeckInstanced) {
      const framingVis = p >= 0.36 && p < 0.97;
      framingGroup.visible = framingVis;
      if (framingVis && Math.abs(p - lastStickProgress) > 0.0015) {
        lastStickProgress = p;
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
    }

    // Stage 4a: OSB Roof Sheathing -> Finished Pitched Shingle Roof
    const osbRoofT = smooth01(ramp(p, 0.7, 0.76));
    const shingleRoofT = smooth01(ramp(p, 0.76, 0.84));
    if (roofSheathingMesh) {
      roofSheathingMesh.visible = osbRoofT > 0.01 && shingleRoofT < 0.98;
      if (roofSheathingMesh.visible) {
        const s = Math.max(0.05, osbRoofT);
        roofSheathingMesh.scale.set(1, s, 1);
        roofSheathingMesh.position.y = eaveY * (1 - s) - 0.05;
      }
    }

    finishedRoofGroup.visible = shingleRoofT > 0.01;
    if (finishedRoofGroup.visible) {
      const s = Math.max(0.05, shingleRoofT);
      finishedRoofMesh.scale.set(1, s, 1);
      finishedRoofMesh.position.y = eaveY * (1 - s);
      fasciaMesh.visible = shingleRoofT > 0.25;
    }

    // Stage 4b: Exterior Photo Siding & Flush Above-Grade Foundation Cladding
    const f1SidingT = smooth01(ramp(p, 0.78, 0.88));
    const f2SidingT = smooth01(ramp(p, 0.86, 0.96));
    finishedExteriorGroup.visible = f1SidingT > 0.01;
    if (finishedExteriorGroup.visible) {
      const cladS = Math.max(0.02, f1SidingT);
      foundationCladdingMesh.scale.set(1, cladS, 1);
      foundationCladdingMesh.position.y = basementFloorY * (1 - cladS);

      sidingFloor1.visible = f1SidingT > 0.01;
      sidingFloor1.scale.set(1, Math.max(0.02, f1SidingT), 1);
      sidingFloor1.position.y = foundationTopY * (1 - f1SidingT);

      if (sidingFloor2) {
        sidingFloor2.visible = f2SidingT > 0.01;
        sidingFloor2.scale.set(1, Math.max(0.02, f2SidingT), 1);
        sidingFloor2.position.y = firstTopY * (1 - f2SidingT);
      }
    }

    if (roofBadgeMesh) {
      roofBadgeMesh.visible = showRoofNumbers && p >= 0.92;
    }

    // Drive pooled construction vehicles & framing crew along real GIS streets while active!
    if (fleet && access && p >= 0 && p < 0.995) {
      const crewDeckLocalY =
        p < 0.52
          ? foundationTopY + 0.08
          : !isOneStory && p < 0.63
            ? firstTopY + 0.08
            : eaveY + 0.25;
      fleet.driveLotVehicles({
        access,
        progress: p,
        elapsedSec,
        phaseSeed,
        houseCenterWorldXZ: [cx, cz],
        crewDeckWorldY: baseY + crewDeckLocalY,
        crewRadius: Math.min(10.5, maxRadius * 0.72),
      });
    }

    return {
      isBuilt: year >= effectiveYearBuilt,
      excavation: {
        id: building.id,
        pitRingWorldXZ,
        centerXZ: [cx, cz],
        pitOpen01,
        lotDisturbed01,
      },
      stage,
      address: building.address,
    };
  };

  return {
    building,
    effectiveYearBuilt,
    isLegacyPre1990,
    access,
    group: root,
    pickables,
    update,
    updateCameraBearing: (bearingRad: number) => {
      if (roofBadgeMesh) roofBadgeMesh.rotation.y = -bearingRad;
    },
    setRoofNumbersVisible: (visible: boolean) => {
      showRoofNumbers = visible;
    },
    setHighlighted: (highlighted: boolean) => {
      isHighlighted = highlighted;
    },
    dispose: () => {
      textures.dispose();
      roofBadgeTex?.dispose();
    },
  };
}
