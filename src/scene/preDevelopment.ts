import * as THREE from "three/webgpu";
import type { DemSampler } from "../types/spatial";
import { SCHOTTENSTEIN_BOUGHT } from "./landOwners";

/*
 * Driveways and barns that stood here before Augusta Woods Ct and Ter, traced in scene meters from
 * the Delaware County Auditor 1997 aerial:
 * https://tiles.arcgis.com/tiles/ziXVKVy3BiopMCCU/arcgis/rest/services/Ortho1997TileService/MapServer
 * Trees hide much of the Pingue loop in 1997, so it is finished from the 2002 and 2010 aerials.
 */
type XZ = [number, number];
/** Years [start, end] over which something is taken away; null = still there today. */
type Removal = [number, number] | null;

export interface OldDrive {
  path: XZ[];
  halfWidth: number;
  color: number;
  built: number;
  removed: Removal;
}

export interface OldBarn {
  corner: XZ;
  /** Gable-end wall as a vector from `corner`; the ridge runs 90° clockwise from it on the map. */
  across: XZ;
  length: number;
  /** Roofline from eave to eave: [fraction of the gable end, height above grade in meters]. */
  roofline: Array<[number, number]>;
  built: number;
  removed: [number, number];
}

/*
 * Who owned each of the two tracts, shown on the map until its Augusta Woods label takes over. In 1984 they were
 * as drawn on the county's 1981 tax map: Forrest Wagner 24.90 ac (north) and James A. Rumbaugh 25.00 ac (south).
 * The southern tract is today's Augusta Woods. The northern one is Augusta Woods 2 plus BLOCK_EAST_END.
 */
export const FARM_LABELS = {
  augusta_woods_1: [
    { from: 1984, label: "Rumbaugh land · 25 ac" },
    { from: 1984.29, label: "Block land · 25 ac" },
    { from: 1986.677, label: "Pingue land · 25 ac" },
    { from: 1996.393, label: "Edgemont Development · 20 ac" },
  ],
  augusta_woods_2: [
    { from: 1984, label: "Wagner land · 24.9 ac" },
    { from: 1984.29, label: "Block land · 24.9 ac" },
    { from: SCHOTTENSTEIN_BOUGHT, label: "Block land · 15.2 ac" },
    { from: 1999.701, label: "Edgemont Development · 15.2 ac" },
    { from: 2000.279, label: "Augusta Land Corp. · 15.2 ac" },
  ],
};

const LIGHT_GRAVEL = 0xb9b1a0;
const WORN_ASPHALT = 0x77756f;

/*
 * The USGS Galena map revised from 1980 photos shows no lane, barns or houses here, so each driveway
 * arrives with the house it serves (Auditor YRBUILT). The barns' own dates are unknown; they stood by 1997.
 * https://prd-tnm.s3.amazonaws.com/StagedProducts/Maps/HistoricalTopo/PDF/OH/24000/OH_Galena_225137_1964_24000_geo.pdf
 */
const BLOCK_HOUSE_BUILT = 1985;
const PINGUE_HOUSE_BUILT = 1988;
// The lane was the only way in to 7528 until Augusta Woods Ter was graded in 2001
export const LANE_REMOVED: [number, number] = [2001.05, 2001.6];
// 7482, on barn 1's site, breaks ground at 2001.09
const BARNS_REMOVED: [number, number] = [2000.85, 2001.05];
const PINGUE_LOOP_START: XZ = [-70, 25.4];

export const OLD_DRIVES = {
  blockLane: {
    path: [
      [-334, -54.5], [-320, -64], [-310, -69.1], [-300, -71.7], [-290, -71.7], [-280, -69.3],
      [-270, -65.9], [-262, -62.5], [-252, -59.7], [-240, -60], [-230, -62.9], [-220, -65],
      [-210, -66], [-200, -66.9], [-190, -67.6], [-180, -68.8], [-170, -72.1], [-160, -76],
      [-150, -78], [-140, -79.3], [-130, -79.7], [-120, -79.4], [-110, -78.2], [-100, -77.8],
      [-80, -79], [-48, -79],
    ],
    halfWidth: 1.9,
    color: LIGHT_GRAVEL,
    built: BLOCK_HOUSE_BUILT,
    removed: LANE_REMOVED,
  },
  /*
   * Second way in from Africa Rd, south of the first. Well worn in an undated aerial that shows 4914 (built 1988),
   * mostly grown over in the 1997 aerial, gone in 2002. When it opened and fell out of use are guesses.
   */
  blockSecondEntrance: {
    path: [
      [-306.9, -21.3], [-302.1, -26.7], [-297.4, -31.4], [-292.6, -36.8], [-287.9, -42.1], [-280.7, -45.7],
      [-271.2, -48.6], [-261.7, -52.8], [-252, -59.7],
    ],
    halfWidth: 1.9,
    color: LIGHT_GRAVEL,
    built: BLOCK_HOUSE_BUILT,
    removed: [1990, 1998],
  },
  blockHouseBranch: {
    path: [
      [-86, -79], [-89, -85.4], [-93.3, -94.6], [-98.4, -100.5], [-104.3, -105.5], [-108, -109.7],
      [-112, -114], [-118.6, -115.2], [-131, -115.6], [-141, -112],
    ],
    halfWidth: 1.9,
    color: LIGHT_GRAVEL,
    built: BLOCK_HOUSE_BUILT,
    removed: LANE_REMOVED,
  },
  blockBarnYard: {
    path: [[-92, -80], [-75, -80.5], [-56, -84]],
    halfWidth: 5,
    color: LIGHT_GRAVEL,
    built: BLOCK_HOUSE_BUILT,
    removed: LANE_REMOVED,
  },
  // Lies under today's Augusta Woods Ct
  pingueStraight: {
    path: [
      [-270.5, 33.5], [-259.7, 28], [-251, 24], [-240, 20.5], [-228, 18.3], [-220, 18.1], [-200, 18.7],
      [-160, 19.6], [-120, 21], [-100, 23], [-80, 25.2], PINGUE_LOOP_START,
    ],
    halfWidth: 1.9,
    color: LIGHT_GRAVEL,
    built: PINGUE_HOUSE_BUILT,
    removed: [1999.6, 2000.3],
  },
  // Still 4914's driveway
  pingueLoop: {
    path: [
      PINGUE_LOOP_START, [-60.2, 28.3], [-49, 29.2], [-38, 30.3], [-27, 30.6], [-20, 28.5],
      [-14.5, 23], [-7.6, 14], [-1.4, 7], [4.8, 4.3], [11.8, 5.7], [17.3, 12], [20, 20.2],
      [21.2, 31.3], [20.8, 42.4], [18, 52], [13.2, 59.7], [8.3, 65.2], [6.9, 70.8], [10.4, 77],
      [17.3, 81.2], [28.4, 82.5], [42, 83.7], [57.5, 85.3], [70, 86],
    ],
    halfWidth: 1.9,
    color: WORN_ASPHALT,
    built: PINGUE_HOUSE_BUILT,
    removed: null,
  },
} satisfies Record<string, OldDrive>;

// Footprints are measured; heights and wall color are guesses, since the aerial shows only roofs
export const OLD_BARNS: OldBarn[] = [
  {
    corner: [-97, -127],
    across: [10.3, -8.8],
    length: 20.7,
    roofline: [[0, 4.2], [0.5, 6.6], [1, 4.2]],
    built: BLOCK_HOUSE_BUILT,
    removed: BARNS_REMOVED,
  },
  {
    corner: [-68.6, -102.3],
    across: [12.9, -4.1],
    length: 15.7,
    // Off-center ridge with a lean-to along the east side
    roofline: [[0, 3.6], [0.28, 5.2], [0.58, 3.7], [1, 2.6]],
    built: BLOCK_HOUSE_BUILT,
    removed: BARNS_REMOVED,
  },
];

/** 0 before it is built, rising to 1 over the half year up to `built`, then back to 0 across its removal years. */
export function standing01(year: number, built: number, removed: Removal): number {
  const risen = Math.max(0, Math.min(1, (year - built) / 0.5 + 1));
  if (!removed) return risen;
  return risen * (1 - Math.max(0, Math.min(1, (year - removed[0]) / (removed[1] - removed[0]))));
}

/** A later planting can occupy a lane or barn site after removal. */
export function isOnOldDriveOrBarn(x: number, z: number, planted = -Infinity): boolean {
  for (const { path, halfWidth, removed } of Object.values(OLD_DRIVES)) {
    if (removed && planted >= removed[1]) continue;
    for (let i = 0; i < path.length - 1; i++) {
      const [ax, az] = path[i];
      const vx = path[i + 1][0] - ax;
      const vz = path[i + 1][1] - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)));
      if (Math.hypot(x - ax - t * vx, z - az - t * vz) < halfWidth + 4.3) return true;
    }
  }
  return OLD_BARNS.some(({ corner, across, length, removed }) => {
    if (planted >= removed[1]) return false;
    const width = Math.hypot(...across);
    const [ux, uz] = [across[0] / width, across[1] / width];
    const dx = x - corner[0];
    const dz = z - corner[1];
    const s = dx * ux + dz * uz;
    const t = dz * ux - dx * uz;
    return s > -4 && s < width + 4 && t > -4 && t < length + 4;
  });
}

// Zero-size bevel: three 0.175 leaves extruded ends open when bevelEnabled is false
const CAPPED_ENDS = { bevelEnabled: true, bevelSegments: 1, bevelThickness: 0, bevelSize: 0 };

export function createOldBarn(barn: OldBarn, dem: DemSampler): THREE.Group {
  const { corner, across, length, roofline } = barn;
  const width = Math.hypot(...across);
  const [ux, uz] = [across[0] / width, across[1] / width];
  const grades = [[0, 0], [width, 0], [0, length], [width, length]].map(([s, t]) =>
    dem.sampleRelativeY(corner[0] + s * ux - t * uz, corner[1] + s * uz + t * ux)
  );
  const grade = grades.reduce((a, b) => a + b) / 4;
  const footing = Math.min(...grades) - grade - 0.3;

  const top = roofline.map(([f, h]) => new THREE.Vector2(f * width, h));
  const walls = new THREE.Mesh(
    new THREE.ExtrudeGeometry(
      new THREE.Shape([new THREE.Vector2(0, footing), ...top, new THREE.Vector2(width, footing)]),
      { depth: length, ...CAPPED_ENDS }
    ),
    new THREE.MeshStandardMaterial({ color: 0x8c7f6e, roughness: 0.95 })
  );

  const eaves = top.map((p, i) => {
    const overhang = i === 0 ? -0.4 : i === top.length - 1 ? 0.4 : 0;
    return new THREE.Vector2(p.x + overhang, p.y);
  });
  const roof = new THREE.Mesh(
    new THREE.ExtrudeGeometry(
      new THREE.Shape([...eaves, ...eaves.map((p) => new THREE.Vector2(p.x, p.y + 0.22)).reverse()]),
      { depth: length + 0.8, ...CAPPED_ENDS }
    ),
    new THREE.MeshStandardMaterial({ color: 0xc3c6c4, roughness: 0.6, metalness: 0.15 })
  );
  roof.position.z = -0.4;

  const group = new THREE.Group();
  group.name = "old-barn";
  group.position.set(corner[0], grade, corner[1]);
  group.rotation.y = Math.atan2(-uz, ux);
  group.add(walls, roof);
  for (const mesh of [walls, roof]) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
  }
  return group;
}
