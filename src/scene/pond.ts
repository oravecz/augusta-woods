import * as THREE from "three/webgpu";
import type { DemSampler } from "../types/spatial";
import { LANE_REMOVED } from "./preDevelopment";

/*
 * The pond by Africa Rd, traced in scene meters from the Delaware County Auditor aerials (service root:
 * https://tiles.arcgis.com/tiles/ziXVKVy3BiopMCCU/arcgis/rest/services). Ortho1997TileService still shows
 * the wide pond of the 1980s; Ortho2002TileService and every later year through 2026 show today's shape.
 */
type XZ = [number, number];

export const POND_1997: XZ[] = [
  [-365.5, -127.4], [-365.1, -132.3], [-362.4, -136.5], [-357.3, -139.5], [-350, -141.4], [-340.9, -142.3],
  [-330, -141.7], [-319.1, -141], [-310.4, -141.4], [-308.9, -138.6], [-307.8, -130.5], [-304.9, -120.5],
  [-300.9, -110.5], [-296.9, -101.4], [-294, -94.1], [-294.5, -89.5], [-298.2, -85.9], [-304.5, -81.9],
  [-310.9, -76.8], [-317.3, -72.8], [-322.7, -71.4], [-327.3, -73.2], [-330.9, -77.7], [-336.4, -84.1],
  [-342.7, -90.5], [-349.1, -96.8], [-354.5, -103.2], [-360, -111.4], [-363.6, -119.5],
];
export const POND_TODAY: XZ[] = [
  [-364.5, -125], [-363.1, -135], [-357.3, -145], [-350, -150.5], [-342.7, -151.9], [-335.5, -150.5],
  [-329.1, -146.8], [-323.6, -141.4], [-320, -132.3], [-316.4, -121.4], [-313.6, -109.5], [-310, -99.5],
  [-304.5, -91.4], [-298.2, -84.1], [-294.5, -77.7], [-294.2, -70.5], [-297.3, -65], [-302.7, -61],
  [-310, -59.5], [-317.3, -60.8], [-322.7, -65], [-328.2, -73.2], [-335.5, -82.3], [-342.7, -91.4],
  [-350, -100.5], [-357.3, -110.5], [-362.4, -118.6],
];

/** Rise of the shore per meter; a guess, since no survey of the old banks is known. */
const BANK_SLOPE = 0.34;

/** Meters to the shoreline: negative in the water, positive on land. */
export function shoreDistance(pond: XZ[], x: number, z: number): number {
  let nearest = Infinity;
  let inside = false;
  pond.forEach(([ax, az], i) => {
    const [bx, bz] = pond[(i + 1) % pond.length];
    const [vx, vz] = [bx - ax, bz - az];
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)));
    nearest = Math.min(nearest, Math.hypot(x - ax - t * vx, z - az - t * vz));
    if (az > z !== bz > z && x < (vx * (z - az)) / vz + ax) inside = !inside;
  });
  return inside ? -nearest : nearest;
}

/** The DEM records the pond's own surface, so any point well inside it gives the water level. */
export const waterLevel = (dem: DemSampler): number => dem.sampleRelativeY(-335, -112);

const bed = (water: number, shore: number): number => water + Math.max(-1.5, BANK_SLOPE * shore);

export function groundToday(dem: DemSampler, x: number, z: number): number {
  const shore = shoreDistance(POND_TODAY, x, z);
  return shore < 0 ? bed(waterLevel(dem), shore) : dem.sampleRelativeY(x, z);
}

/** The ground before the pond was reshaped: the DEM without the later fill, and with today's ends not yet dug. */
export function groundBefore(dem: DemSampler, x: number, z: number): number {
  const water = waterLevel(dem);
  const shore = shoreDistance(POND_1997, x, z);
  if (shore < 0) return bed(water, shore);
  const unfilled = Math.min(dem.sampleRelativeY(x, z), water + BANK_SLOPE * shore);
  const undug = water + Math.min(1.6, 0.14 * shore);
  const nearTodaysPond = Math.max(0, Math.min(1, 1 - shoreDistance(POND_TODAY, x, z) / 6));
  return unfilled + Math.max(0, undug - unfilled) * nearTodaysPond;
}

/** 0 for the old pond, 1 for today's. Most likely reshaped with the Augusta Woods Ter grading. */
export const pondReshaped01 = (year: number): number =>
  Math.max(0, Math.min(1, (year - LANE_REMOVED[0]) / (LANE_REMOVED[1] - LANE_REMOVED[0])));

/** Water and the banks around it stay clear of trees, as in the 1980s, 1997 and later aerials. */
export function isPondOrBank(dem: DemSampler, x: number, z: number): boolean {
  return (
    shoreDistance(POND_1997, x, z) < 3 ||
    shoreDistance(POND_TODAY, x, z) < 3 ||
    Math.abs(groundBefore(dem, x, z) - dem.sampleRelativeY(x, z)) > 0.3
  );
}

/** One flat sheet over both outlines; the ground rising through it draws whichever shore applies. */
export function createPondWater(dem: DemSampler): THREE.Mesh {
  const shapes = [POND_1997, POND_TODAY].map(
    (pond) => new THREE.Shape(pond.map(([x, z]) => new THREE.Vector2(x, -z)))
  );
  const geometry = new THREE.ShapeGeometry(shapes);
  geometry.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({ color: 0x2f5a66, roughness: 0.25, metalness: 0.1 })
  );
  mesh.name = "pond";
  mesh.position.y = waterLevel(dem);
  mesh.receiveShadow = true;
  return mesh;
}
