export type CompassDirection = "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";

export interface ElevationManifestEntry {
  file: string;
  streetNumber: string;
  direction: CompassDirection;
  url: string;
}

export interface ElevationCollection {
  byStreetNumber: Map<string, ElevationManifestEntry[]>;
  entries: ElevationManifestEntry[];
}

const VALID_DIRS = new Set<CompassDirection>([
  "n",
  "ne",
  "e",
  "se",
  "s",
  "sw",
  "w",
  "nw",
]);

export const COMPASS_VECTORS: Record<CompassDirection, [number, number]> = {
  n: [0, -1],
  ne: [Math.SQRT1_2, -Math.SQRT1_2],
  e: [1, 0],
  se: [Math.SQRT1_2, Math.SQRT1_2],
  s: [0, 1],
  sw: [-Math.SQRT1_2, Math.SQRT1_2],
  w: [-1, 0],
  nw: [-Math.SQRT1_2, -Math.SQRT1_2],
};

/**
 * Elevation scope filter: `null` enables all supplied `<street num>_<directional>.jpg`
 * elevation files on Augusta Woods Ct & Augusta Woods Ter.
 */
export const PILOT_ELEVATION_STREET_NUMBERS: ReadonlySet<string> | null = null;

/**
 * Resolve elevation photos for a building.
 * Filename convention: `<street num>_<directional>.jpg` (e.g. `7504_s.jpg`, `7504_se.jpg`, `7504_w.jpg`).
 * Disambiguates duplicate street numbers in Augusta Woods (e.g. 7566 and 7582 exist
 * on both Augusta Woods Ter and Frasier Rd; the supplied elevation photos with
 * parcel IDs 31733203004000 / 31733203002000 belong to Augusta Woods Ter).
 */
export function getElevationsForBuilding(
  elevations: ElevationCollection,
  streetNumber: string,
  address: string,
  isAugustaWoods: boolean
): ElevationManifestEntry[] {
  if (!isAugustaWoods || !streetNumber) return [];
  if (
    PILOT_ELEVATION_STREET_NUMBERS !== null &&
    !PILOT_ELEVATION_STREET_NUMBERS.has(streetNumber)
  ) {
    return [];
  }
  const candidates = elevations.byStreetNumber.get(streetNumber);
  if (!candidates || candidates.length === 0) return [];

  const upperAddr = address.toUpperCase();
  // Currently all supplied photos are for Augusta Woods Ter / Augusta Woods Ct lots;
  // prevent duplicate Frasier Rd street numbers from mistakenly borrowing Augusta Woods Ter photos.
  if (upperAddr.includes("FRASIER")) {
    return [];
  }
  return candidates;
}

export async function loadElevationsManifest(): Promise<ElevationCollection> {
  const byStreetNumber = new Map<string, ElevationManifestEntry[]>();
  const entries: ElevationManifestEntry[] = [];

  try {
    const resp = await fetch("/elevations/manifest.json");
    if (!resp.ok) {
      return { byStreetNumber, entries };
    }
    const payload = (await resp.json()) as {
      entries?: Array<{ file: string; streetNumber: string; direction: string }>;
    };
    for (const raw of payload.entries ?? []) {
      const dir = raw.direction.toLowerCase() as CompassDirection;
      if (!VALID_DIRS.has(dir)) continue;
      const entry: ElevationManifestEntry = {
        file: raw.file,
        streetNumber: String(raw.streetNumber),
        direction: dir,
        url: `/elevations/${encodeURIComponent(raw.file)}`,
      };
      entries.push(entry);
      const list = byStreetNumber.get(entry.streetNumber) ?? [];
      list.push(entry);
      byStreetNumber.set(entry.streetNumber, list);
    }
  } catch (err) {
    console.warn("Could not load elevations manifest:", err);
  }

  return { byStreetNumber, entries };
}
