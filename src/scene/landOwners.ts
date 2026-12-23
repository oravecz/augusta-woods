import { TIMELINE_START_YEAR } from "./timeline";

/*
 * Who owned the land around Augusta Woods before today's neighbors, in scene meters. Sources:
 * - Owners and acreage: county tax maps Genoa_SW_1981 and Genoa_SW_1993, on the same tile service as the aerials
 *   (https://tiles.arcgis.com/tiles/ziXVKVy3BiopMCCU/arcgis/rest/services). Edges follow today's parcels.
 * - Sale dates: Auditor transfer records (fetch-augusta-woods.ts), which also answer for retired parcel numbers.
 * - Plats: https://files.delco-gis.org/plats/<number>.pdf (23101, C1096, C1762, C3262, 200600039424).
 */
type XZ = [number, number];

/** When each neighbor of today took over its land: a plat for subdivisions, a purchase for the rest. */
export const ZONE_SINCE: Record<string, number> = {
  highland_lakes_s1: 1989.907,
  highland_lakes_s2: 1992 + 71 / 366, // Plat C1096 filed March 12, 1992; March 9 was the Auditor transfer
  highland_lakes_e9: 1997.649,
  villas_maple_creek: 2003.926,
  polaris_village: 2006.852,
  westar_polaris: 2005.01,
  ohiohealth_polaris: 2007.312,
  maxtown_glenmore: 1998.022,
  indian_run: TIMELINE_START_YEAR, // platted 1959
};

/*
 * Moss sold to M/I Schottenstein Homes by Deed Book 506 page 34, and the Blocks' 10-acre east end went by Book 507
 * page 284 (both cited on plats 23101 and C1096). The deeds were not seen, so fall 1988 is an estimate: notes on
 * other plats date Volume 503 page 102 to 1988-07-25 and Volume 514 page 161 to 1989-06-13.
 */
export const SCHOTTENSTEIN_BOUGHT = 1988.8;

/** East 10 acres of the Wagner, then Block tract; now part of Highland Lakes South Sec 2. */
export const BLOCK_EAST_END: XZ[] = [[84, -154], [490.5, -132.7], [484, -34], [79, -52]];

// Rings may run past the map edge, to the middle of Africa Rd or slightly onto Augusta Woods; the painter skips those
const MOSS_WEST: XZ[] = [[-474, -245], [-428.6, -181], [-125.9, -164.6], [-111.3, -163.9], [-87, -216.2], [-73.8, -245]];
const MOSS_EAST: XZ[] = [[-73.8, -245], [-87, -216.2], [-111.3, -163.9], [-111, -162.5], [84, -154], [490.5, -132.7], [493, -245]];
const NORTHEAST_WEDGE: XZ[] = [[490.5, -132.7], [531.4, -133.1], [512.5, -195.5], [492.9, -191.7]];
const NORTHEAST: XZ[] = [[492.9, -191.7], [512.5, -195.5], [531.4, -133.1], [560, -131], [560, -245], [493, -245]];
const EAST: XZ[] = [
  [490.5, -132.7], [531.4, -133.1], [560, -131], [560, 230], [466, 230], [466.5, 211.5], [473.1, 118.7], [476.2, 74.5],
  [484, -34],
];
const SOUTH: XZ[] = [
  [-235, 80.3], [-130.4, 86.2], [473.1, 118.7], [466.5, 211.5], [466, 230], [-164, 230], [-169, 202.3], [-185.5, 158.2],
  [-211.5, 113.4],
];
const SOUTHWEST: XZ[] = [
  [-562.6, 60.5], [-237, 80.2], [-211.5, 113.4], [-185.5, 158.2], [-169, 202.3], [-164, 230], [-562.6, 230],
];
const POLARIS_VILLAGE: XZ[] = [
  [-562.6, 60.5], [-237, 80.2], [-211.5, 113.4], [-185.5, 158.2], [-174.7, 182.7], [-198.5, 188.8], [-224.9, 197],
  [-323.3, 199.1], [-428.9, 201.3], [-463, 184.4], [-562.6, 187],
];
const SOUTHWEST_CORNER: XZ[] = [[-323.3, 199.1], [-224.9, 197], [-198.5, 188.8], [-174.7, 182.7], [-164, 230], [-323.3, 230]];
const NORTHWEST: XZ[] = [[-562, -190], [-523, -186.8], [-490, -184.9], [-428.6, -181], [-474, -245], [-562, -245]];
const WEST: XZ[] = [
  [-562, -190], [-523, -186.8], [-520.2, -170.1], [-505.8, -91], [-496.9, -74.6], [-508.7, -27.1], [-544.4, 27.9],
  [-562.6, 60.5],
];

export interface Holding {
  /** Left out where only a sliver is on the map, so a label would sit on the wrong land. */
  label?: string;
  from: number;
  to: number;
  rgb: [number, number, number];
  land: XZ[][];
}

const SCHOTTENSTEIN: [number, number, number] = [88, 112, 158];
const BLOCK_GOLD: [number, number, number] = [232, 184, 92]; // same as the rest of their tract
const PC_INDIAN_RUN = 1988.5; // Deed Book 502 page 581, just before the 1988-07-25 note above

export const HOLDINGS: Holding[] = [
  { label: "Moss land · 62.5 ac", from: TIMELINE_START_YEAR, to: SCHOTTENSTEIN_BOUGHT, rgb: [98, 140, 134], land: [MOSS_WEST, MOSS_EAST] },
  { from: TIMELINE_START_YEAR, to: SCHOTTENSTEIN_BOUGHT, rgb: BLOCK_GOLD, land: [BLOCK_EAST_END] },
  { label: "M/I Schottenstein Homes", from: SCHOTTENSTEIN_BOUGHT, to: ZONE_SINCE.highland_lakes_s1, rgb: SCHOTTENSTEIN, land: [MOSS_WEST, MOSS_EAST, BLOCK_EAST_END] },
  { label: "M/I Schottenstein Homes", from: ZONE_SINCE.highland_lakes_s1, to: ZONE_SINCE.highland_lakes_s2, rgb: SCHOTTENSTEIN, land: [MOSS_EAST, BLOCK_EAST_END] },

  { label: "Memory Gardens · 41.3 ac", from: TIMELINE_START_YEAR, to: PC_INDIAN_RUN, rgb: [136, 128, 116], land: [NORTHEAST, NORTHEAST_WEDGE] },
  { label: "P.C./Indian Run Joint Venture", from: PC_INDIAN_RUN, to: ZONE_SINCE.highland_lakes_s2, rgb: [106, 112, 138], land: [NORTHEAST, NORTHEAST_WEDGE] },
  { label: "P.C./Indian Run Joint Venture", from: ZONE_SINCE.highland_lakes_s2, to: ZONE_SINCE.highland_lakes_e9, rgb: [106, 112, 138], land: [NORTHEAST] },

  { label: "Rosselot land · 94 ac", from: TIMELINE_START_YEAR, to: ZONE_SINCE.maxtown_glenmore, rgb: [164, 112, 92], land: [EAST] },

  { label: "Westervelt land · 79.3 ac", from: TIMELINE_START_YEAR, to: 2005.455, rgb: [112, 124, 156], land: [SOUTH] },
  { label: "NWEP, Ltd.", from: 2005.455, to: ZONE_SINCE.ohiohealth_polaris, rgb: [134, 112, 168], land: [SOUTH] },

  // Harry, then from 1987 George Henderson III; in the name of HGK LLC from 2002
  { label: "Henderson land · 79.1 ac", from: TIMELINE_START_YEAR, to: ZONE_SINCE.westar_polaris, rgb: [148, 112, 130], land: [SOUTHWEST] },
  { label: "CRI Polaris Village", from: ZONE_SINCE.westar_polaris, to: ZONE_SINCE.polaris_village, rgb: [176, 116, 124], land: [POLARIS_VILLAGE] },
  // Westar until Ortho One bought it in December 2019
  { from: ZONE_SINCE.westar_polaris, to: 2019.93, rgb: [123, 132, 181], land: [SOUTHWEST_CORNER] },

  // The Browns' sale date is unknown; the 1993 map is the first to show the Achbachs
  { label: "Brown land · 3.4 ac", from: TIMELINE_START_YEAR, to: 1993, rgb: [140, 134, 98], land: [NORTHWEST] },
  { label: "Achbach land · 12.6 ac", from: 1993, to: 2003.14, rgb: [120, 134, 104], land: [NORTHWEST] },
  { label: "Epcon Maple Creek", from: 2003.14, to: ZONE_SINCE.villas_maple_creek, rgb: [98, 150, 130], land: [NORTHWEST] },
  { from: TIMELINE_START_YEAR, to: ZONE_SINCE.villas_maple_creek, rgb: [120, 134, 104], land: [WEST] }, // Donald Cheek, 1981
];

/**
 * 4914 Augusta Woods Ct, the 5.001 acres Joanna Pingue kept when she sold the rest (May 24, 1996). It is Lot 3867 of
 * the Augusta Woods plat but not under its deed restrictions, so it keeps a color of its own and is never graded.
 */
export const EXEMPT_LOT = {
  parcelNo: "31733201014001",
  from: 1996.393,
  rgb: [214, 210, 196] as [number, number, number],
  labels: [
    { label: "Pingue land · 5 ac", from: 1996.393, to: 2000.279 },
    { label: "Lot 3867", from: 2000.279, to: Infinity }, // plat recorded April 12, 2000
  ],
};

/**
 * Treeless ground on the Henderson and Westervelt land, traced from the county's 1997 aerial (Ortho1997TileService).
 * The USGS Galena map (source in preDevelopment.ts) shows it open too, and condos, parking and ponds cover it today.
 */
export const OPEN_FIELDS: XZ[][] = [
  // Henderson: planted rows and the mowed strip below them, then the corner of another planted field
  [
    [-489, 72], [-417, 76], [-370, 81], [-329, 84], [-317, 88], [-320, 98], [-351, 121], [-371, 143], [-300, 147],
    [-273, 135], [-244, 117], [-218, 117], [-200, 148], [-203, 154], [-236, 162], [-253, 171], [-294, 170],
    [-355, 174], [-417, 170], [-452, 166], [-489, 162], [-528, 160], [-540, 156], [-524, 152], [-509, 142], [-499, 115],
  ],
  [[-540, 189], [-505, 191], [-496, 197], [-493, 215], [-540, 215]],
  // Westervelt: the large field, then a small meadow beside Africa Rd
  [
    [-26, 97], [-14, 98], [-7, 105], [13, 150], [31, 189], [41, 215], [-148, 215], [-145, 185], [-135, 160],
    [-136, 144], [-116, 133], [-96, 121], [-63, 105], [-46, 98],
  ],
  [
    [-186, 103], [-145, 92], [-108, 90], [-101, 101], [-108, 113], [-129, 125], [-151, 131], [-178, 142], [-190, 121],
    [-196, 107],
  ],
];

export function isInside(x: number, z: number, ring: XZ[]): boolean {
  let inside = false;
  ring.forEach(([ax, az], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  });
  return inside;
}

/** When the streets and lots at a spot were laid out. */
export const developedYear = (x: number, z: number): number =>
  Math.max(
    TIMELINE_START_YEAR,
    ...HOLDINGS.filter((h) => h.land.some((ring) => isInside(x, z, ring))).map((h) => h.to)
  );
