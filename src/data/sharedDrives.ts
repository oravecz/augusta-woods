import { constructionDateToYear } from "./constructionTiming";

type XZ = [number, number];

export interface SharedDrive {
  id: "drive-a" | "drive-b";
  name: string;
  /** Original platted lots, even where a present-day home occupies two lots. */
  lots: number[];
  maintenanceSharePerLot: string;
  addresses: string[];
  /** Pavement/track centerline in scene meters, from the public road inward. */
  path: XZ[];
  halfWidth: number;
  labelXZ: XZ;
  maintenanceRecord: string;
}

/** Recorded on the Augusta Woods II plat, not a claimed physical completion date. */
export const SHARED_DRIVES_RECORDED = constructionDateToYear("2001-08-28");
/** Inferred alongside Terrace grading; both tracks are visible in the spring 2002 aerial. */
export const SHARED_DRIVES_GRADING: readonly [number, number] = [2001.05, 2001.6];

/*
 * Augusta Woods II, sheet 2: private common-access drives, not public streets.
 * https://files.delco-gis.org/plats/C2586.pdf (recorded August 28, 2001)
 * A: OR 119/972, instrument 200100030301; B: OR 119/975, instrument 200100030302.
 * Per-lot maintenance shares confirmed by the owner December 23, 2026:
 * A: 1/4 for each of lots 5604–5607; B: 1/3 for each of lots 5612–5614.
 * The plat establishes the easements and their private maintenance, not a paving date.
 * Narrow track centerlines traced from the county's spring 2002 aerial, checked against
 * the plat; widths are approximate and do not depict the wider legal easements:
 * https://tiles.arcgis.com/tiles/ziXVKVy3BiopMCCU/arcgis/rest/services/Ortho2002TileService/MapServer
 */
export const SHARED_DRIVES: readonly SharedDrive[] = [
  {
    id: "drive-a", name: "Drive A · private",
    lots: [5604, 5605, 5606, 5607],
    maintenanceSharePerLot: "1/4",
    addresses: ["7572 AUGUSTA WOODS TER", "7566 AUGUSTA WOODS TER", "7560 AUGUSTA WOODS TER"],
    path: [[-222, -68], [-231, -80], [-242, -94], [-251, -109], [-258, -127],
      [-264, -145], [-271, -159], [-278, -164]],
    halfWidth: 2,
    labelXZ: [-251, -109],
    maintenanceRecord: "200100030301",
  },
  {
    id: "drive-b", name: "Drive B · private",
    lots: [5612, 5613, 5614],
    maintenanceSharePerLot: "1/3",
    addresses: ["7475 AUGUSTA WOODS TER", "7479 AUGUSTA WOODS TER", "7483 AUGUSTA WOODS TER"],
    path: [[-80, -78], [-67, -76], [-52, -75], [-35, -73.5], [-18, -72.5], [-3, -71.5]],
    halfWidth: 2,
    labelXZ: [-35, -73.5],
    maintenanceRecord: "200100030302",
  },
];

export function sharedDriveForAddress(address: string): SharedDrive | undefined {
  return SHARED_DRIVES.find(d => d.addresses.includes(address.toUpperCase().trim()));
}

/** Follow the shared track to the nearest lot approach before turning toward the home. */
export function sharedDriveApproach(drive: SharedDrive, [x, z]: XZ): XZ[] {
  let best = Infinity, segment = 0;
  let point = drive.path[0];
  for (let i = 1; i < drive.path.length; i++) {
    const [ax, az] = drive.path[i - 1], [bx, bz] = drive.path[i];
    const vx = bx - ax, vz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)));
    const p: XZ = [ax + t * vx, az + t * vz];
    const distance = Math.hypot(x - p[0], z - p[1]);
    if (distance < best) { best = distance; segment = i; point = p; }
  }
  return [...drive.path.slice(0, segment), point];
}

/** Used for timed canopy clearance; historic trees remain until grading reaches the drive. */
export function isOnSharedDrive(x: number, z: number, margin = 0): boolean {
  return SHARED_DRIVES.some(d => {
    const approach = sharedDriveApproach(d, [x, z]);
    const p = approach[approach.length - 1];
    return Math.hypot(x - p[0], z - p[1]) < d.halfWidth + margin;
  });
}

export function sharedDriveVisibility(year: number): number {
  const [start, end] = SHARED_DRIVES_GRADING;
  return Math.max(0, Math.min(1, (year - start) / (end - start)));
}
