import * as THREE from "three/webgpu";
import { sharedDriveApproach, sharedDriveForAddress } from "../data/sharedDrives";
import type {
  DemSampler,
  GeoJsonFeatureCollection,
  StreetProperties,
} from "../types/spatial";

export interface PathPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

/**
 * Arc-length parameterized polyline path draped over the USGS 3DEP DEM so
 * construction trucks follow real streets and driveways with natural steering & slope pitch.
 */
export class TerrainRoadPath {
  readonly points: Array<[number, number]>;
  readonly cumLen: number[];
  readonly totalLength: number;
  private dem: DemSampler;

  constructor(rawPoints: Array<[number, number]>, dem: DemSampler) {
    this.dem = dem;
    // Densify long straight segments & deduplicate very close points for smooth tangents
    const pts: Array<[number, number]> = [];
    for (let i = 0; i < rawPoints.length; i++) {
      const p = rawPoints[i];
      if (pts.length === 0) {
        pts.push([p[0], p[1]]);
        continue;
      }
      const prev = pts[pts.length - 1];
      const d = Math.hypot(p[0] - prev[0], p[1] - prev[1]);
      if (d < 0.25) continue;
      if (d > 6.0) {
        const steps = Math.ceil(d / 4.0);
        for (let s = 1; s <= steps; s++) {
          const t = s / steps;
          pts.push([
            prev[0] + (p[0] - prev[0]) * t,
            prev[1] + (p[1] - prev[1]) * t,
          ]);
        }
      } else {
        pts.push([p[0], p[1]]);
      }
    }
    this.points = pts;
    this.cumLen = [0];
    let total = 0;
    for (let i = 1; i < pts.length; i++) {
      total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      this.cumLen.push(total);
    }
    this.totalLength = Math.max(0.01, total);
  }

  samplePositionXZ(distMeters: number): [number, number] {
    const d = Math.max(0, Math.min(this.totalLength, distMeters));
    let lo = 0;
    let hi = this.cumLen.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (this.cumLen[mid] <= d) lo = mid;
      else hi = mid;
    }
    const segLen = Math.max(1e-5, this.cumLen[hi] - this.cumLen[lo]);
    const t = (d - this.cumLen[lo]) / segLen;
    const a = this.points[lo];
    const b = this.points[hi];
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }

  samplePose(distMeters: number, reverseHeading = false): PathPose {
    const d = Math.max(0, Math.min(this.totalLength, distMeters));
    const [x, z] = this.samplePositionXZ(d);
    const look = 2.6;
    const [xA, zA] = this.samplePositionXZ(Math.max(0, d - look));
    const [xB, zB] = this.samplePositionXZ(Math.min(this.totalLength, d + look));

    let dx = xB - xA;
    let dz = zB - zA;
    if (reverseHeading) {
      dx = -dx;
      dz = -dz;
    }
    const horiz = Math.hypot(dx, dz) || 1;
    const fwdX = dx / horiz;
    const fwdZ = dz / horiz;

    const y = this.dem.sampleRelativeY(x, z);
    const yAhead = this.dem.sampleRelativeY(x + fwdX * 2.2, z + fwdZ * 2.2);
    const yBehind = this.dem.sampleRelativeY(x - fwdX * 2.2, z - fwdZ * 2.2);
    const pitch = Math.atan2(-(yAhead - yBehind), 4.4);
    const yaw = Math.atan2(fwdX, fwdZ);

    return { x, y, z, yaw, pitch };
  }
}

function extractStreetLines(
  streets: GeoJsonFeatureCollection<StreetProperties>,
  matcher: (name: string) => boolean
): Array<Array<[number, number]>> {
  const out: Array<Array<[number, number]>> = [];
  for (const f of streets.features) {
    if (!f.geometry) continue;
    const name = String(
      f.properties.LSN ?? f.properties.STR_NAME ?? ""
    ).toUpperCase();
    if (!matcher(name)) continue;
    if (f.geometry.type === "LineString") {
      out.push(f.geometry.coordinates as Array<[number, number]>);
    } else if (f.geometry.type === "MultiLineString") {
      out.push(...(f.geometry.coordinates as Array<Array<[number, number]>>));
    }
  }
  return out;
}

/**
 * Build the real GIS road-to-driveway path for 7504 Augusta Woods Ter:
 * Africa Rd -> Augusta Woods Ct -> Augusta Woods Ter -> 7504 curved East driveway -> work pad.
 */
export function build7504AccessPath(
  streets: GeoJsonFeatureCollection<StreetProperties>,
  dem: DemSampler
): TerrainRoadPath {
  const waypoints: Array<[number, number]> = [];

  // 1. Entry along Africa Rd approaching Augusta Woods Ct
  waypoints.push([-235.2, 80.3], [-254.0, 56.0], [-271.5, 32.8]);

  // 2. Augusta Woods Ct from Africa Rd (-271.5, 32.8) to Augusta Woods Ter (-229.1, 18.8)
  const ctLines = extractStreetLines(streets, (n) =>
    n.includes("AUGUSTA WOODS CT")
  );
  const ctEntry = ctLines.find((line) => {
    const a = line[0];
    const b = line[line.length - 1];
    return (
      Math.hypot(a[0] - -271.5, a[1] - 32.8) < 12 ||
      Math.hypot(b[0] - -271.5, b[1] - 32.8) < 12
    );
  });
  if (ctEntry && ctEntry.length >= 2) {
    const ordered =
      Math.hypot(ctEntry[0][0] - -271.5, ctEntry[0][1] - 32.8) <
      Math.hypot(ctEntry[ctEntry.length - 1][0] - -271.5, ctEntry[ctEntry.length - 1][1] - 32.8)
        ? ctEntry
        : [...ctEntry].reverse();
    waypoints.push(...ordered);
  } else {
    waypoints.push([-247.0, 19.7], [-229.1, 18.8]);
  }

  // 3. Augusta Woods Ter from Augusta Woods Ct junction to 7504 driveway apron (~(-103, -80.8))
  const terLines = extractStreetLines(streets, (n) =>
    n.includes("AUGUSTA WOODS TER")
  );
  if (terLines[0] && terLines[0].length >= 2) {
    const line = terLines[0];
    const ordered =
      Math.hypot(line[0][0] - -229.1, line[0][1] - 18.8) <
      Math.hypot(line[line.length - 1][0] - -229.1, line[line.length - 1][1] - 18.8)
        ? line
        : [...line].reverse();
    for (const pt of ordered) {
      waypoints.push(pt);
      // Stop along Augusta Woods Ter right before turning North into 7504's SE driveway cut
      if (pt[0] > -104.5 && pt[1] < -76.0) {
        break;
      }
    }
  } else {
    waypoints.push([-206.0, -68.7], [-170.7, -79.5], [-123.7, -77.5], [-104.0, -80.2]);
  }

  // 4. Sweeping turn North up 7504's East driveway into the work zone beside the East garage/pit
  waypoints.push(
    [-101.8, -87.5],
    [-101.0, -96.5],
    [-100.8, -106.5],
    [-101.2, -116.5],
    [-102.0, -124.2]
  );

  return new TerrainRoadPath(waypoints, dem);
}

export interface LotAccessPlan {
  path: TerrainRoadPath;
  drivewaySpine: Array<[number, number]>;
  backhoeStationXZ: [number, number];
  backhoeBaseYaw: number;
  backhoeSlewRad: number;
  parkDist: number;
  streetAnchorXZ: [number, number];
}

function orientPolylineFrom(
  line: Array<[number, number]>,
  startRef: [number, number]
): Array<[number, number]> {
  if (line.length < 2) return line;
  const dStart = Math.hypot(line[0][0] - startRef[0], line[0][1] - startRef[1]);
  const dEnd = Math.hypot(
    line[line.length - 1][0] - startRef[0],
    line[line.length - 1][1] - startRef[1]
  );
  return dStart <= dEnd ? line : [...line].reverse();
}

function densifyPolyline(
  pts: Array<[number, number]>,
  maxSegLen = 4.0
): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 0; i < pts.length; i++) {
    if (i === 0) {
      out.push(pts[0]);
      continue;
    }
    const prev = pts[i - 1];
    const curr = pts[i];
    const d = Math.hypot(curr[0] - prev[0], curr[1] - prev[1]);
    if (d > maxSegLen) {
      const steps = Math.ceil(d / maxSegLen);
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        out.push([
          prev[0] + (curr[0] - prev[0]) * t,
          prev[1] + (curr[1] - prev[1]) * t,
        ]);
      }
    } else if (d > 0.2) {
      out.push(curr);
    }
  }
  return out;
}

/**
 * Automatically build a real GIS road-to-driveway access path for any home on
 * Augusta Woods Ct or Augusta Woods Ter:
 * Africa Rd -> Augusta Woods Ct -> [Augusta Woods Ter] -> lot driveway -> work pad.
 */
export function buildLotAccessPlan(
  streets: GeoJsonFeatureCollection<StreetProperties>,
  dem: DemSampler,
  address: string,
  centroidXZ: [number, number],
  ringWorldXZ: Array<[number, number]>
): LotAccessPlan {
  const upperAddr = address.toUpperCase();
  const isTer = upperAddr.includes("TER");
  const sharedDrive = sharedDriveForAddress(address);
  const [cx, cz] = centroidXZ;

  const waypoints: Array<[number, number]> = [
    [-235.2, 80.3],
    [-254.0, 56.0],
    [-271.5, 32.8],
  ];

  // 1. Augusta Woods Ct stem from Africa Rd (-271.5, 32.8) to AW Ter junction (-229.1, 18.8)
  const ctLines = extractStreetLines(streets, (n) =>
    n.includes("AUGUSTA WOODS CT")
  );
  const ctStemRaw = ctLines.find((line) => {
    const a = line[0];
    const b = line[line.length - 1];
    return (
      Math.hypot(a[0] - -271.5, a[1] - 32.8) < 12 ||
      Math.hypot(b[0] - -271.5, b[1] - 32.8) < 12
    );
  });
  if (ctStemRaw) {
    waypoints.push(...orientPolylineFrom(ctStemRaw, [-271.5, 32.8]));
  } else {
    waypoints.push([-247.0, 19.7], [-229.1, 18.8]);
  }

  // 2. Branch street centerline (Augusta Woods Ter or Augusta Woods Ct east of junction)
  let branchPts: Array<[number, number]> = [];
  if (isTer) {
    const terLines = extractStreetLines(streets, (n) =>
      n.includes("AUGUSTA WOODS TER")
    );
    if (terLines[0]) {
      branchPts = densifyPolyline(
        orientPolylineFrom(terLines[0], [-229.1, 18.8]),
        4.0
      );
    }
  } else {
    const ctEastRaw = ctLines.find((line) => line !== ctStemRaw);
    if (ctEastRaw) {
      branchPts = densifyPolyline(
        orientPolylineFrom(ctEastRaw, [-229.1, 18.8]),
        4.0
      );
    }
  }

  // Shared-drive homes enter at the recorded common approach, then follow its track.
  const [routeX, routeZ] = sharedDrive?.path[0] ?? centroidXZ;
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < branchPts.length; i++) {
    const d = Math.hypot(branchPts[i][0] - routeX, branchPts[i][1] - routeZ);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }

  for (let i = 0; i <= bestIdx && i < branchPts.length; i++) {
    waypoints.push(branchPts[i]);
  }

  let streetPt: [number, number] =
    branchPts[bestIdx] ?? waypoints[waypoints.length - 1];
  if (sharedDrive) {
    const approach = sharedDriveApproach(sharedDrive, centroidXZ);
    waypoints.push(...approach);
    streetPt = approach[approach.length - 1];
  }

  // Direction vector from house centroid -> nearest street point
  const toStX = streetPt[0] - cx;
  const toStZ = streetPt[1] - cz;
  const toStLen = Math.hypot(toStX, toStZ) || 1;
  const dirX = toStX / toStLen;
  const dirZ = toStZ / toStLen;
  // Lateral perpendicular vector (for offsetting driveway alongside front/side edge cleanly)
  const perpX = -dirZ;
  const perpZ = dirX;

  // Measure house radius along dir so parking pad stays cleanly outside the house footprint!
  let maxProj = 9.0;
  for (let i = 0; i < ringWorldXZ.length; i++) {
    const proj =
      (ringWorldXZ[i][0] - cx) * dirX + (ringWorldXZ[i][1] - cz) * dirZ;
    if (proj > maxProj) maxProj = proj;
  }

  // Place truck parking pad 5.5m outside the street-facing house edge, slightly offset laterally
  const padDistFromCenter = Math.min(toStLen - 5.0, maxProj + 5.6);
  const sideOffset = 3.2;
  const padX = cx + dirX * Math.max(8.5, padDistFromCenter) + perpX * sideOffset;
  const padZ = cz + dirZ * Math.max(8.5, padDistFromCenter) + perpZ * sideOffset;

  // Smooth curved driveway spine from street apron to house work pad
  const curbInset = sharedDrive ? sharedDrive.halfWidth * 0.6 : 4.5;
  const curbX = streetPt[0] - dirX * curbInset + perpX * (sideOffset * 0.35);
  const curbZ = streetPt[1] - dirZ * curbInset + perpZ * (sideOffset * 0.35);
  const midX = (curbX + padX) * 0.5 + perpX * (sideOffset * 0.3);
  const midZ = (curbZ + padZ) * 0.5 + perpZ * (sideOffset * 0.3);

  const drivewaySpine: Array<[number, number]> = [
    [streetPt[0], streetPt[1]],
    [curbX, curbZ],
    [midX, midZ],
    [padX, padZ],
  ];

  waypoints.push([curbX, curbZ], [midX, midZ], [padX, padZ]);
  const path = new TerrainRoadPath(waypoints, dem);

  // Place backhoe beside the pit rim (opposite lateral offset from truck pad), facing into pit,
  // slewing cleanly toward the parked dump truck!
  const bhDist = Math.max(8.0, maxProj + 2.4);
  const bhX = cx + dirX * bhDist - perpX * 2.4;
  const bhZ = cz + dirZ * bhDist - perpZ * 2.4;
  const toPitYaw = Math.atan2(cx - bhX, cz - bhZ);
  const toTruckYaw = Math.atan2(padX - bhX, padZ - bhZ);
  let slewRad = toTruckYaw - toPitYaw;
  while (slewRad > Math.PI) slewRad -= Math.PI * 2;
  while (slewRad < -Math.PI) slewRad += Math.PI * 2;

  return {
    path,
    drivewaySpine,
    backhoeStationXZ: [bhX, bhZ],
    backhoeBaseYaw: toPitYaw,
    backhoeSlewRad: slewRad,
    parkDist: Math.max(10, path.totalLength - 3.5),
    streetAnchorXZ: streetPt,
  };
}

/**
 * Helper to apply road pose (position, heading, slope pitch) and roll wheels.
 */
export function applyVehiclePose(
  group: THREE.Group,
  wheels: THREE.Object3D[],
  pose: PathPose,
  travelDistMeters: number,
  wheelRadius = 0.52,
  yOffset = 0.05
): void {
  group.position.set(pose.x, pose.y + yOffset, pose.z);
  group.rotation.order = "YXZ";
  group.rotation.set(pose.pitch, pose.yaw, 0);
  const wheelAngle = travelDistMeters / Math.max(0.1, wheelRadius);
  for (let i = 0; i < wheels.length; i++) {
    wheels[i].rotation.x = wheelAngle;
  }
}

function createWheel(radius: number, width: number): THREE.Group {
  const wheelGroup = new THREE.Group();
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x1d2023,
    roughness: 0.92,
    metalness: 0.05,
  });
  const hubMat = new THREE.MeshStandardMaterial({
    color: 0xb8c0c7,
    roughness: 0.45,
    metalness: 0.55,
  });
  const tireGeom = new THREE.CylinderGeometry(radius, radius, width, 12);
  tireGeom.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeom, tireMat);
  tire.castShadow = true;

  const hubGeom = new THREE.CylinderGeometry(radius * 0.52, radius * 0.52, width + 0.04, 8);
  hubGeom.rotateZ(Math.PI / 2);
  const hub = new THREE.Mesh(hubGeom, hubMat);

  // Subtle lug spoke bar so wheel rotation is readable up close
  const lug = new THREE.Mesh(
    new THREE.BoxGeometry(width + 0.06, radius * 0.72, radius * 0.16),
    new THREE.MeshStandardMaterial({ color: 0x3b4046, roughness: 0.7 })
  );

  wheelGroup.add(tire, hub, lug);
  return wheelGroup;
}

function createSpiralDrumTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#f0f2f4";
  ctx.fillRect(0, 0, c.width, c.height);

  // Diagonal orange & navy safety stripes that visibly corkscrew as drum turns
  ctx.fillStyle = "#e66b1f";
  for (let x = -128; x < 384; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 22, 0);
    ctx.lineTo(x + 110, 128);
    ctx.lineTo(x + 88, 128);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = "#2b4d70";
  for (let x = -96; x < 384; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 8, 0);
    ctx.lineTo(x + 96, 128);
    ctx.lineTo(x + 88, 128);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

export interface BackhoeRig {
  group: THREE.Group;
  setDigCycle: (cycle01: number, baseYawRad: number, slewRad?: number) => void;
  setTransportPose: (pose: PathPose) => void;
}

export function createBackhoeRig(): BackhoeRig {
  const group = new THREE.Group();
  group.name = "backhoe-excavator";

  const yellowMat = new THREE.MeshStandardMaterial({
    color: 0xe6a718,
    roughness: 0.48,
    metalness: 0.22,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x262a2e,
    roughness: 0.78,
    metalness: 0.35,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x1d2b36,
    roughness: 0.18,
    metalness: 0.4,
  });
  const dirtMat = new THREE.MeshStandardMaterial({
    color: 0x7b5336,
    roughness: 0.96,
  });

  // Undercarriage & twin crawler tracks
  const trackGeom = new THREE.BoxGeometry(0.68, 0.78, 3.8);
  const leftTrack = new THREE.Mesh(trackGeom, darkMetalMat);
  leftTrack.position.set(-1.12, 0.39, 0);
  leftTrack.castShadow = true;
  const rightTrack = new THREE.Mesh(trackGeom, darkMetalMat);
  rightTrack.position.set(1.12, 0.39, 0);
  rightTrack.castShadow = true;

  const carbody = new THREE.Mesh(
    new THREE.BoxGeometry(1.75, 0.45, 2.3),
    darkMetalMat
  );
  carbody.position.set(0, 0.65, 0);
  group.add(leftTrack, rightTrack, carbody);

  // Rotating upper house/turret
  const turret = new THREE.Group();
  turret.position.set(0, 0.92, 0);
  group.add(turret);

  const deck = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.95, 3.3), yellowMat);
  deck.position.set(0, 0.55, -0.35);
  deck.castShadow = true;

  const counterweight = new THREE.Mesh(
    new THREE.BoxGeometry(2.38, 1.05, 0.85),
    darkMetalMat
  );
  counterweight.position.set(0, 0.58, -1.85);
  counterweight.castShadow = true;

  // Operator glass cab on left side
  const cabFrame = new THREE.Mesh(new THREE.BoxGeometry(1.05, 1.45, 1.55), yellowMat);
  cabFrame.position.set(-0.56, 1.55, 0.32);
  cabFrame.castShadow = true;
  const cabGlass = new THREE.Mesh(new THREE.BoxGeometry(1.09, 1.05, 1.32), glassMat);
  cabGlass.position.set(-0.56, 1.62, 0.38);

  const beacon = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.13, 0.22, 8),
    new THREE.MeshStandardMaterial({
      color: 0xffaa22,
      emissive: 0xff7a00,
      emissiveIntensity: 0.75,
    })
  );
  beacon.position.set(-0.56, 2.38, 0.1);

  const exhaust = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.08, 1.0, 8),
    darkMetalMat
  );
  exhaust.position.set(0.65, 1.4, -1.1);

  turret.add(deck, counterweight, cabFrame, cabGlass, beacon, exhaust);

  // Articulated digging boom -> stick -> toothed bucket
  const boomPivot = new THREE.Group();
  boomPivot.position.set(0.45, 0.95, 1.05);
  turret.add(boomPivot);

  const boomMesh = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.52, 4.3), yellowMat);
  boomMesh.position.set(0, 0.2, 2.05);
  boomMesh.castShadow = true;
  boomPivot.add(boomMesh);

  const stickPivot = new THREE.Group();
  stickPivot.position.set(0, 0.15, 4.15);
  boomPivot.add(stickPivot);

  const stickMesh = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.38, 3.2), yellowMat);
  stickMesh.position.set(0, 0, 1.55);
  stickMesh.castShadow = true;
  stickPivot.add(stickMesh);

  const bucketPivot = new THREE.Group();
  bucketPivot.position.set(0, 0, 3.15);
  stickPivot.add(bucketPivot);

  const bucketBack = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.85, 0.95), darkMetalMat);
  bucketBack.position.set(0, -0.32, 0.42);
  bucketBack.castShadow = true;
  bucketPivot.add(bucketBack);

  // Dirt scoop lump inside bucket
  const bucketDirt = new THREE.Mesh(new THREE.DodecahedronGeometry(0.56, 0), dirtMat);
  bucketDirt.scale.set(1.05, 0.78, 0.95);
  bucketDirt.position.set(0, -0.18, 0.55);
  bucketPivot.add(bucketDirt);

  const setDigCycle = (
    cycle01: number,
    baseYawRad: number,
    slewRad = -2.18
  ): void => {
    const t = ((cycle01 % 1) + 1) % 1;
    group.rotation.order = "YXZ";
    group.rotation.set(0, baseYawRad, 0);

    // 0.00..0.28: reach down into basement pit
    // 0.28..0.44: curl bucket & scoop dirt
    // 0.44..0.68: lift boom & slew turret toward waiting dump truck
    // 0.68..0.82: uncurl bucket to dump dirt into truck bed
    // 0.82..1.00: slew back over excavation pit
    let slew = 0;
    let boomPitch = -0.35; // negative rotates +Z tip UP
    let stickPitch = 1.1;  // positive bends stick DOWN
    let bucketPitch = 0.5;
    let hasDirt = false;

    if (t < 0.28) {
      const k = t / 0.28;
      slew = 0;
      boomPitch = -0.52 + 0.82 * k; // lowers into pit
      stickPitch = 0.65 + 0.42 * k;
      bucketPitch = -0.35 + 0.35 * k;
      hasDirt = false;
    } else if (t < 0.44) {
      const k = (t - 0.28) / 0.16;
      slew = 0;
      boomPitch = 0.3 - 0.55 * k;
      stickPitch = 1.07 + 0.48 * k; // pulls toward cab
      bucketPitch = 0.0 + 1.15 * k; // curls closed
      hasDirt = k > 0.35;
    } else if (t < 0.68) {
      const k = (t - 0.44) / 0.24;
      const ease = k * k * (3 - 2 * k);
      slew = slewRad * ease; // swings cleanly toward East driveway dump truck
      boomPitch = -0.25 - 0.42 * ease; // lifts clear over dump bed
      stickPitch = 1.55 - 0.68 * ease;
      bucketPitch = 1.15;
      hasDirt = true;
    } else if (t < 0.82) {
      const k = (t - 0.68) / 0.14;
      slew = slewRad;
      boomPitch = -0.67 + 0.12 * k;
      stickPitch = 0.87 - 0.28 * k;
      bucketPitch = 1.15 - 1.45 * k; // opens bucket & dumps dirt
      hasDirt = k < 0.45;
    } else {
      const k = (t - 0.82) / 0.18;
      const ease = k * k * (3 - 2 * k);
      slew = slewRad * (1 - ease);
      boomPitch = -0.55 + 0.03 * ease;
      stickPitch = 0.59 + 0.06 * ease;
      bucketPitch = -0.3 - 0.05 * ease;
      hasDirt = false;
    }

    turret.rotation.y = slew;
    boomPivot.rotation.x = boomPitch;
    stickPivot.rotation.x = stickPitch;
    bucketPivot.rotation.x = bucketPitch;
    bucketDirt.visible = hasDirt;
  };

  const setTransportPose = (pose: PathPose): void => {
    group.position.set(pose.x, pose.y + 0.04, pose.z);
    group.rotation.order = "YXZ";
    group.rotation.set(pose.pitch, pose.yaw, 0);
    turret.rotation.y = 0;
    boomPivot.rotation.x = -0.62;
    stickPivot.rotation.x = 1.78;
    bucketPivot.rotation.x = 0.7;
    bucketDirt.visible = false;
  };

  return { group, setDigCycle, setTransportPose };
}

export interface DumpTruckRig {
  group: THREE.Group;
  wheels: THREE.Object3D[];
  setDirtFill: (fill01: number) => void;
  setPose: (pose: PathPose, travelDistMeters: number) => void;
}

export function createDumpTruckRig(): DumpTruckRig {
  const group = new THREE.Group();
  group.name = "excavation-dump-truck";

  const cabMat = new THREE.MeshStandardMaterial({
    color: 0xc94a28,
    roughness: 0.45,
    metalness: 0.18,
  });
  const bedMat = new THREE.MeshStandardMaterial({
    color: 0x565d63,
    roughness: 0.65,
    metalness: 0.42,
  });
  const chassisMat = new THREE.MeshStandardMaterial({
    color: 0x22262a,
    roughness: 0.85,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x1e2c36,
    roughness: 0.18,
    metalness: 0.45,
  });
  const dirtMat = new THREE.MeshStandardMaterial({
    color: 0x7e5538,
    roughness: 0.96,
  });

  // Steel frame rails
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.42, 7.6), chassisMat);
  chassis.position.set(0, 0.82, 0);
  chassis.castShadow = true;

  // Cab & hood (facing +Z)
  const cab = new THREE.Mesh(new THREE.BoxGeometry(2.32, 1.85, 1.95), cabMat);
  cab.position.set(0, 1.92, 2.05);
  cab.castShadow = true;

  const hood = new THREE.Mesh(new THREE.BoxGeometry(2.12, 1.15, 1.5), cabMat);
  hood.position.set(0, 1.58, 3.55);
  hood.castShadow = true;

  const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.82, 0.08), glassMat);
  windshield.position.set(0, 2.26, 3.04);

  const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.42, 0.36, 0.3), chassisMat);
  bumper.position.set(0, 0.88, 4.35);

  // Open-top steel dump bed (floor + 4 walls so dirt pile inside is clearly visible)
  const bedGroup = new THREE.Group();
  bedGroup.position.set(0, 1.06, -1.55);

  const bedFloor = new THREE.Mesh(new THREE.BoxGeometry(2.42, 0.18, 4.75), bedMat);
  bedFloor.position.set(0, 0.09, 0);
  const bedLeft = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.32, 4.75), bedMat);
  bedLeft.position.set(-1.14, 0.72, 0);
  bedLeft.castShadow = true;
  const bedRight = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.32, 4.75), bedMat);
  bedRight.position.set(1.14, 0.72, 0);
  bedRight.castShadow = true;
  const bedFront = new THREE.Mesh(new THREE.BoxGeometry(2.42, 1.55, 0.16), bedMat);
  bedFront.position.set(0, 0.84, 2.3);
  const bedTail = new THREE.Mesh(new THREE.BoxGeometry(2.42, 1.25, 0.16), bedMat);
  bedTail.position.set(0, 0.68, -2.3);

  // Sculpted excavated dirt mound inside dump bed
  const dirtLoad = new THREE.Mesh(new THREE.DodecahedronGeometry(1.15, 1), dirtMat);
  dirtLoad.scale.set(0.92, 0.62, 1.85);
  dirtLoad.position.set(0, 1.02, 0);
  dirtLoad.castShadow = true;
  dirtLoad.visible = false;

  bedGroup.add(bedFloor, bedLeft, bedRight, bedFront, bedTail, dirtLoad);

  const wheels: THREE.Object3D[] = [];
  const axleZ = [3.1, -1.25, -2.65];
  for (const z of axleZ) {
    const wl = createWheel(0.55, 0.38);
    wl.position.set(-1.18, 0.55, z);
    const wr = createWheel(0.55, 0.38);
    wr.position.set(1.18, 0.55, z);
    wheels.push(wl, wr);
    group.add(wl, wr);
  }

  group.add(chassis, cab, hood, windshield, bumper, bedGroup);

  return {
    group,
    wheels,
    setDirtFill: (fill01: number) => {
      const f = Math.max(0, Math.min(1, fill01));
      dirtLoad.visible = f > 0.04;
      dirtLoad.scale.set(0.92, 0.18 + 0.54 * f, 1.72 + 0.2 * f);
      dirtLoad.position.y = 0.42 + 0.66 * f;
    },
    setPose: (pose, dist) => applyVehiclePose(group, wheels, pose, dist, 0.55, 0.04),
  };
}

export interface ConcreteTruckRig {
  group: THREE.Group;
  wheels: THREE.Object3D[];
  updateMixer: (spinAngleRad: number, chuteSwivelRad: number, pouring: boolean) => void;
  setPose: (pose: PathPose, travelDistMeters: number) => void;
}

export function createConcreteTruckRig(): ConcreteTruckRig {
  const group = new THREE.Group();
  group.name = "concrete-mixer-truck";

  const cabMat = new THREE.MeshStandardMaterial({
    color: 0xf0f3f5,
    roughness: 0.4,
    metalness: 0.12,
  });
  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0xe66b1f,
    roughness: 0.48,
  });
  const chassisMat = new THREE.MeshStandardMaterial({
    color: 0x262a2e,
    roughness: 0.82,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x1d2b36,
    roughness: 0.18,
    metalness: 0.45,
  });
  const drumMat = new THREE.MeshStandardMaterial({
    map: createSpiralDrumTexture(),
    roughness: 0.45,
    metalness: 0.15,
  });

  const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.42, 8.2), chassisMat);
  chassis.position.set(0, 0.82, 0);
  chassis.castShadow = true;

  // Cab (+Z forward)
  const cab = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.88, 1.95), cabMat);
  cab.position.set(0, 1.92, 2.35);
  cab.castShadow = true;

  const cabStripe = new THREE.Mesh(new THREE.BoxGeometry(2.34, 0.28, 1.97), stripeMat);
  cabStripe.position.set(0, 1.56, 2.35);

  const hood = new THREE.Mesh(new THREE.BoxGeometry(2.05, 1.1, 1.4), cabMat);
  hood.position.set(0, 1.55, 3.75);
  hood.castShadow = true;

  const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.82, 0.08), glassMat);
  windshield.position.set(0, 2.26, 3.33);

  // Tilted rotating concrete mixer drum (high end at rear -Z, narrow nose toward cab +Z)
  const drumMount = new THREE.Group();
  drumMount.position.set(0, 2.35, -1.25);
  drumMount.rotation.x = -0.22; // tilted upward toward rear discharge hopper

  const drumSpinner = new THREE.Group();
  const drumCenter = new THREE.Mesh(
    new THREE.CylinderGeometry(1.12, 1.24, 2.65, 18),
    drumMat
  );
  drumCenter.rotation.x = Math.PI / 2;
  drumCenter.castShadow = true;

  const drumFrontCone = new THREE.Mesh(
    new THREE.CylinderGeometry(0.62, 1.12, 1.35, 18),
    drumMat
  );
  drumFrontCone.rotation.x = Math.PI / 2;
  drumFrontCone.position.z = 2.0;

  const drumRearCone = new THREE.Mesh(
    new THREE.CylinderGeometry(1.24, 0.72, 1.25, 18),
    drumMat
  );
  drumRearCone.rotation.x = Math.PI / 2;
  drumRearCone.position.z = -1.95;

  drumSpinner.add(drumCenter, drumFrontCone, drumRearCone);
  drumMount.add(drumSpinner);

  // Rear discharge hopper & swiveling concrete pour chute
  const hopper = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.95, 0.85), stripeMat);
  hopper.position.set(0, 2.65, -3.72);

  const chutePivot = new THREE.Group();
  chutePivot.position.set(0, 2.25, -3.95);
  const chuteTrough = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.22, 3.1),
    chassisMat
  );
  chuteTrough.position.set(0, -0.45, -1.45);
  chuteTrough.rotation.x = -0.32;
  chuteTrough.castShadow = true;

  const pourStream = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.24, 2.6, 8),
    new THREE.MeshStandardMaterial({
      color: 0x8b9094,
      roughness: 0.75,
    })
  );
  pourStream.position.set(0, -1.95, -2.75);
  pourStream.visible = false;
  chutePivot.add(chuteTrough, pourStream);

  const wheels: THREE.Object3D[] = [];
  for (const z of [3.35, -1.3, -2.7]) {
    const wl = createWheel(0.55, 0.38);
    wl.position.set(-1.18, 0.55, z);
    const wr = createWheel(0.55, 0.38);
    wr.position.set(1.18, 0.55, z);
    wheels.push(wl, wr);
    group.add(wl, wr);
  }

  group.add(chassis, cab, cabStripe, hood, windshield, drumMount, hopper, chutePivot);

  return {
    group,
    wheels,
    updateMixer: (spinAngleRad, chuteSwivelRad, pouring) => {
      drumSpinner.rotation.z = spinAngleRad;
      chutePivot.rotation.y = chuteSwivelRad;
      pourStream.visible = pouring;
    },
    setPose: (pose, dist) => applyVehiclePose(group, wheels, pose, dist, 0.55, 0.04),
  };
}

export interface LumberTruckRig {
  group: THREE.Group;
  wheels: THREE.Object3D[];
  setCargoVisible: (visible: boolean) => void;
  setPose: (pose: PathPose, travelDistMeters: number) => void;
}

export function createLumberTruckRig(): LumberTruckRig {
  const group = new THREE.Group();
  group.name = "lumber-delivery-flatbed";

  const cabMat = new THREE.MeshStandardMaterial({
    color: 0x2c5c8a,
    roughness: 0.45,
    metalness: 0.18,
  });
  const deckMat = new THREE.MeshStandardMaterial({
    color: 0x454a4f,
    roughness: 0.8,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0xd9a55b,
    roughness: 0.85,
  });
  const strapMat = new THREE.MeshStandardMaterial({
    color: 0xe6a718,
    roughness: 0.6,
  });

  const deck = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.3, 8.6), deckMat);
  deck.position.set(0, 0.92, -0.3);
  deck.castShadow = true;

  const cab = new THREE.Mesh(new THREE.BoxGeometry(2.26, 1.82, 2.05), cabMat);
  cab.position.set(0, 1.92, 2.85);
  cab.castShadow = true;

  const windshield = new THREE.Mesh(
    new THREE.BoxGeometry(1.98, 0.78, 0.08),
    new THREE.MeshStandardMaterial({ color: 0x1d2b36, roughness: 0.2 })
  );
  windshield.position.set(0, 2.25, 3.88);

  // Bundled framing timber stacks strapped to flatbed
  const cargo = new THREE.Group();
  const stackA = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.15, 5.4), woodMat);
  stackA.position.set(-0.56, 1.65, -1.4);
  stackA.castShadow = true;
  const stackB = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.92, 5.4), woodMat);
  stackB.position.set(0.56, 1.54, -1.4);
  stackB.castShadow = true;
  const strap1 = new THREE.Mesh(new THREE.BoxGeometry(2.22, 1.22, 0.14), strapMat);
  strap1.position.set(0, 1.66, -0.1);
  const strap2 = new THREE.Mesh(new THREE.BoxGeometry(2.22, 1.22, 0.14), strapMat);
  strap2.position.set(0, 1.66, -2.8);
  cargo.add(stackA, stackB, strap1, strap2);

  const wheels: THREE.Object3D[] = [];
  for (const z of [3.0, -1.65, -3.0]) {
    const wl = createWheel(0.52, 0.36);
    wl.position.set(-1.14, 0.52, z);
    const wr = createWheel(0.52, 0.36);
    wr.position.set(1.14, 0.52, z);
    wheels.push(wl, wr);
    group.add(wl, wr);
  }

  group.add(deck, cab, windshield, cargo);

  return {
    group,
    wheels,
    setCargoVisible: (visible) => {
      cargo.visible = visible;
    },
    setPose: (pose, dist) => applyVehiclePose(group, wheels, pose, dist, 0.52, 0.04),
  };
}

export interface FinishVanRig {
  group: THREE.Group;
  wheels: THREE.Object3D[];
  setPose: (pose: PathPose, travelDistMeters: number) => void;
}

export function createFinishVanRig(): FinishVanRig {
  const group = new THREE.Group();
  group.name = "contractor-work-van";

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xf1f4f6,
    roughness: 0.42,
    metalness: 0.12,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: 0x3b7a68,
    roughness: 0.5,
  });
  const rackMat = new THREE.MeshStandardMaterial({
    color: 0xbac4cc,
    roughness: 0.4,
    metalness: 0.65,
  });

  const body = new THREE.Mesh(new THREE.BoxGeometry(2.05, 1.72, 5.2), bodyMat);
  body.position.set(0, 1.38, -0.15);
  body.castShadow = true;

  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.96, 1.15), bodyMat);
  hood.position.set(0, 1.04, 2.8);
  hood.castShadow = true;

  const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.09, 0.24, 5.1), accentMat);
  stripe.position.set(0, 1.12, -0.15);

  const windshield = new THREE.Mesh(
    new THREE.BoxGeometry(1.82, 0.72, 0.08),
    new THREE.MeshStandardMaterial({ color: 0x1d2b36, roughness: 0.2 })
  );
  windshield.position.set(0, 1.78, 2.46);

  // Roof ladder rack & aluminum ladder
  const ladderLeft = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 4.6), rackMat);
  ladderLeft.position.set(-0.35, 2.38, -0.1);
  const ladderRight = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 4.6), rackMat);
  ladderRight.position.set(0.35, 2.38, -0.1);

  const wheels: THREE.Object3D[] = [];
  for (const z of [2.15, -1.65]) {
    const wl = createWheel(0.42, 0.28);
    wl.position.set(-1.02, 0.42, z);
    const wr = createWheel(0.42, 0.28);
    wr.position.set(1.02, 0.42, z);
    wheels.push(wl, wr);
    group.add(wl, wr);
  }

  group.add(body, hood, stripe, windshield, ladderLeft, ladderRight);

  return {
    group,
    wheels,
    setPose: (pose, dist) => applyVehiclePose(group, wheels, pose, dist, 0.42, 0.04),
  };
}

export interface FramingCrewRig {
  group: THREE.Group;
  update: (
    timeSec: number,
    positions: Array<[number, number, number, number]>,
    visibleCount: number
  ) => void;
}

export function createFramingCrewRig(workerCount = 5): FramingCrewRig {
  const group = new THREE.Group();
  group.name = "construction-crew";

  const vestMat = new THREE.MeshStandardMaterial({
    color: 0xd9ef29,
    roughness: 0.65,
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: 0x2c425e,
    roughness: 0.88,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xe3b996,
    roughness: 0.78,
  });
  const hatColors = [0xf2b705, 0xf2f4f7, 0xf2b705, 0xe86c1f, 0xf2b705];

  const workers: Array<{ root: THREE.Group; rightArm: THREE.Mesh; leftArm: THREE.Mesh }> = [];

  for (let i = 0; i < workerCount; i++) {
    const root = new THREE.Group();

    const legs = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.82, 0.28), pantsMat);
    legs.position.y = 0.41;
    legs.castShadow = true;

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.68, 0.3), vestMat);
    torso.position.y = 1.14;
    torso.castShadow = true;

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), skinMat);
    head.position.y = 1.66;

    const hat = new THREE.Mesh(
      new THREE.CylinderGeometry(0.2, 0.24, 0.14, 10),
      new THREE.MeshStandardMaterial({ color: hatColors[i % hatColors.length], roughness: 0.45 })
    );
    hat.position.y = 1.79;

    const armGeom = new THREE.BoxGeometry(0.14, 0.56, 0.14);
    armGeom.translate(0, -0.22, 0);
    const leftArm = new THREE.Mesh(armGeom, vestMat);
    leftArm.position.set(-0.34, 1.4, 0);
    const rightArm = new THREE.Mesh(armGeom, vestMat);
    rightArm.position.set(0.34, 1.4, 0);

    root.add(legs, torso, head, hat, leftArm, rightArm);
    root.visible = false;
    group.add(root);
    workers.push({ root, rightArm, leftArm });
  }

  return {
    group,
    update: (timeSec, positions, visibleCount) => {
      for (let i = 0; i < workers.length; i++) {
        const w = workers[i];
        if (i >= visibleCount || i >= positions.length) {
          w.root.visible = false;
          continue;
        }
        const [x, y, z, yaw] = positions[i];
        w.root.visible = true;
        w.root.position.set(x, y, z);
        w.root.rotation.y = yaw + Math.sin(timeSec * 1.4 + i * 1.7) * 0.22;
        // Subtle hammering / framing arm swing
        w.rightArm.rotation.x = -0.75 + Math.sin(timeSec * 6.5 + i * 2.1) * 0.52;
        w.leftArm.rotation.x = -0.45 + Math.cos(timeSec * 3.2 + i) * 0.25;
      }
    },
  };
}
