// bun scripts/check-canopy.ts
import assert from "node:assert/strict";
import { constructionYearAtProgress, getConstructionTiming } from "../src/data/constructionTiming";
import { existsSync, readFileSync } from "node:fs";
import type * as THREE from "three/webgpu";
import type { CanopyRecord, GeoJsonFeatureCollection, ParcelProperties } from "../src/types/spatial";
import {
  createDemSampler,
  distSqToSegment,
  extractOuterRings,
  joinBuildingsWithParcelsAndAddresses,
  primaryResidenceIds,
  trimToRoadside,
} from "../src/data/spatialLoader";
import { buildLotAccessPlan } from "../src/scene/constructionVehicles";
import { createForestRig } from "../src/scene/forest";
import { findHomeStyleProfile } from "../src/scene/homeCatalog";
import { isInside, OPEN_FIELDS } from "../src/scene/landOwners";
import { isPondOrBank } from "../src/scene/pond";
import { isOnOldDriveOrBarn } from "../src/scene/preDevelopment";
import { isOnSharedDrive } from "../src/data/sharedDrives";

const path = (file: string) => new URL(`../data/processed/${file}`, import.meta.url);
const load = (file: string) => JSON.parse(readFileSync(path(file), "utf8"));
assert.ok(existsSync(path("canopy.json")), "missing aerial and LiDAR crown estimates");
const crowns: CanopyRecord[] = load("canopy.json");
const heights = readFileSync(path("dem_heightmap_f32.bin"));
const dem = createDemSampler(
  load("subdivision-manifest.json"),
  new Float32Array(heights.buffer, heights.byteOffset, heights.length / 4)
);
const parcels: GeoJsonFeatureCollection<ParcelProperties> = load("parcels_meters.geojson");
const streets = load("streets_meters.geojson");
const sites = joinBuildingsWithParcelsAndAddresses(
  load("buildings_meters.geojson"),
  parcels,
  load("addresses_meters.geojson"),
  dem,
  {}
);
const lot = (address: string) => {
  const parcel = parcels.features.find((p) => p.properties.ADDR1 === address);
  assert.ok(parcel, address);
  return extractOuterRings(parcel.geometry)[0];
};

for (const row of crowns) {
  assert.equal(row.length, 8);
  assert.ok(row.every(Number.isFinite));
  const [x, z, old, height, radius, start, end, form] = row;
  assert.ok(Math.abs(x) < 528.28 && Math.abs(z) < 209.415);
  assert.ok(height >= 3 && height <= 40 && old >= 0 && old <= 40);
  assert.ok(radius >= 1 && radius <= 10);
  assert.ok(start >= 1984 && start < 2026 && (!end || end > start));
  assert.ok([0, 1, 2].includes(form));
}

// The 1980s photo shows the lawn east of the pond, a gap between the lanes,
// woods south of the old lane and a narrow northern belt.
const inBox = (rows: number[][], x0: number, z0: number, x1: number, z1: number) =>
  rows.filter(([x, z]) => x >= x0 && x < x1 && z >= z0 && z < z1);
const early = crowns.filter((t) => t[5] === 1984);
assert.ok(inBox(early, -285, -140, -115, -80).length < 28, "west lawn should have scattered trees");
assert.ok(inBox(early, -218, -49, -162, 2).length < 6, "gap between the lanes");
assert.ok(inBox(early, -120, -50, -10, 9).length > 45, "missing wooded block");
assert.ok(inBox(early, -290, -167, -150, -145).length > 15, "missing north tree belt");
assert.ok(inBox(early, 237, 10, 415, 70).length > 65, "Frasier lots still wooded");
const now = crowns.filter((t) => !t[6]);
const onLot = (address: string) => {
  const ring = lot(address);
  return now.filter(([x, z]) => isInside(x, z, ring));
};
const mature = onLot("4914 AUGUSTA WOODS CT").filter((t) => t[5] === 1984 && t[2] > 15 && t[3] > 20);
assert.ok(mature.length > 40, "the wooded estate survives both construction phases");
assert.ok(
  onLot("7504 AUGUSTA WOODS TER").some((t) => t[3] > 16),
  "mature trees behind 7504"
);
assert.ok(
  now.some((t) => t[7] === 2),
  "evergreen silhouettes"
);
assert.ok(
  now.some((t) => t[5] > 2017),
  "recent landscaping"
);
assert.ok(
  crowns.some((t) => t[6] > 2006 && t[6] < 2026),
  "losses after buildout"
);

// Exercise actual instance transforms, including backward scrubs. This Bun
// approximation of the canvas mask omits antialiasing and private condo drives.
const subdivisions: GeoJsonFeatureCollection = load("subdivisions_meters.geojson");
trimToRoadside(subdivisions, streets);
const phases = subdivisions.features.map((f) => ({
  name: String(f.properties.NAME).trim(),
  rings: extractOuterRings(f.geometry),
}));
const lots = parcels.features.flatMap((f) => extractOuterRings(f.geometry));
const sample = (x: number, z: number) => {
  const phase = phases.find((p) => p.rings.some((r) => isInside(x, z, r)))?.name;
  return {
    phase1: +(phase === "AUGUSTA WOODS"),
    phase2: +(phase === "AUGUSTA WOODS 2"),
    context: +!phase,
    road: +!lots.some((r) => isInside(x, z, r)),
    exempt: +isInside(x, z, lot("4914 AUGUSTA WOODS CT")),
  };
};
const rig = createForestRig({ dem, canopy: crowns, streets, buildings: sites, mask: { sample } });
function snapshot(year: number) {
  rig.updateYear(year);
  const live = new Map<string, number>();
  for (const mesh of rig.group.children as THREE.InstancedMesh<THREE.InstancedBufferGeometry>[]) {
    assert.ok(mesh.geometry.instanceCount <= mesh.count);
    assert.ok(mesh.count <= 256 || mesh.count > 1000, "avoid oversized WebGL2 matrix blocks");
    const a = mesh.instanceMatrix.array;
    for (let i = 0; i < mesh.geometry.instanceCount * 16; i += 16) {
      const x = a[i + 12],
        z = a[i + 14],
        h = a[i + 5];
      assert.ok(h > 0 && Number.isFinite(h));
      const key = [x, z].join();
      assert.ok(!live.has(key), "overlapping tree generations at " + key);
      live.set(key, h);
    }
  }
  return live;
}
const first = snapshot(1984);
const before = snapshot(1997);
const mid = snapshot(2006);
const last = snapshot(2026);
assert.ok(
  [...last.keys()].some((k) => !mid.has(k)),
  "fresh trees must appear after construction"
);
assert.ok(
  [...first.keys()].some((k) => !mid.has(k)),
  "roads and houses clear some old trees"
);
assert.ok(
  [...mid.keys()].some((k) => !last.has(k)),
  "later tree losses"
);
assert.ok(
  [...last.values()].some((h) => h > 25),
  "tall canopy should rise above the rooftops"
);
// Check the actual rendered stand sizes and survey heights, including the old
// woods immediately south of the lane, after applying all site exclusions.
const positions = (trees: Map<string, number>) => [...trees.keys()].map((k) => k.split(",").map(Number));
for (const trees of [first, before]) {
  const points = positions(trees);
  assert.ok(inBox(points, -285, -140, -115, -80).length < 65);
  assert.ok(inBox(points, -120, -50, -10, 9).length > 45);
}
let survivors = 0;
for (const [x, z, h06, h26] of mature) {
  const key = [x, z].join();
  if (!last.has(key)) continue;
  assert.ok(first.has(key));
  assert.ok(Math.abs(mid.get(key)! - h06) < 0.001);
  assert.ok(Math.abs(last.get(key)! - h26) < 0.001);
  survivors++;
}
assert.ok(survivors > 30, "4914 should retain its tall trees");
assert.ok(
  onLot("7572 AUGUSTA WOODS TER").some((row) => {
    const key = [row[0], row[1]].join();
    return row[5] >= 2015 && last.has(key) && !mid.has(key);
  }),
  "7572 landscaping should grow in"
);

// From the 1996 sale on, 4914's crowns, and only its, take the color of a lot outside the deed restrictions
const exemptRing = lot("4914 AUGUSTA WOODS CT");
const pale = (year: number) => {
  rig.updateYear(year);
  let count = 0;
  for (const mesh of rig.group.children as THREE.InstancedMesh<THREE.InstancedBufferGeometry>[]) {
    for (let i = 0; i < mesh.geometry.instanceCount; i++) {
      const [x, z] = [mesh.instanceMatrix.array[i * 16 + 12], mesh.instanceMatrix.array[i * 16 + 14]];
      const isPale = mesh.instanceColor!.array[i * 3] > 1;
      if (!isPale) continue;
      assert.ok(isInside(x, z, exemptRing), `crown color at ${x},${z}`);
      count++;
    }
  }
  return count;
};
assert.equal(pale(1996), 0);
assert.equal(pale(2026), [...last.keys()].filter((k) => isInside(...(k.split(",").map(Number) as [number, number]), exemptRing)).length);
rig.setZonesVisible(false);
assert.equal(pale(2026), 0, "Dev Zones off hides the color");
rig.setZonesVisible(true);

// During excavation, leave enough room for the articulated backhoe and the trucks.
// At 4858, inferred Jan-2005 planting predates its estimated April start. The
// tree is outside the footprint/driveway but inside the real backhoe work pad.
const stagingHome = sites.find((b) => b.address === "4858 AUGUSTA WOODS CT")!;
assert.ok(stagingHome);
const stagingTiming = getConstructionTiming(stagingHome);
const stagingTrees = snapshot(constructionYearAtProgress(0.07, stagingTiming));
assert.ok(!stagingTrees.has("-152,42"), "4858 backhoe work pad must defer the same-year inferred planting");
assert.ok(stagingTrees.has("-157,35"), "nearby tree outside the equipment envelope survives");
assert.ok(snapshot(stagingTiming.endYear + 0.4).has("-152,42"), "4858 work-pad landscaping returns after construction");
assert.ok(last.has("-152,42"), "retain the observed present-day canopy");

// This older survivor lies beside 4907's inferred staging position, outside
// the footprint and drive. Equipment placement must not erase survey evidence.
const survivorHome = sites.find((b) => b.address === "4907 AUGUSTA WOODS CT")!;
assert.ok(survivorHome);
assert.ok(first.has("-70,-23"), "4907 mature tree exists before development");
assert.ok(
  snapshot(constructionYearAtProgress(0.07, getConstructionTiming(survivorHome))).has("-70,-23"),
  "4907 mature survivor stays beside the inferred work pad"
);
assert.ok(last.has("-70,-23"), "4907 mature survivor remains in the present-day canopy");

const primary = primaryResidenceIds(sites);
for (const b of sites) {
  if (!primary.has(b.id) || b.yearBuilt < 1990) continue;
  const profile = findHomeStyleProfile(b.streetNumber, b.address);
  if (!profile) continue;
  const digging = positions(snapshot(constructionYearAtProgress(0.07, getConstructionTiming(b))));
  if (b.streetNumber === "7504") {
    assert.equal(inBox(digging, -108, -134, -94, -81).length, 0, "7504 work drive");
    continue;
  }
  const {
    drivewaySpine,
    backhoeStationXZ: [bx, bz],
  } = buildLotAccessPlan(streets, dem, b.address, b.centroidXZ, b.ring);
  for (const [x, z] of digging) {
    assert.ok(Math.hypot(x - bx, z - bz) > 3, "backhoe at " + b.address);
    for (let i = 1; i < drivewaySpine.length; i++) {
      assert.ok(
        distSqToSegment(x, z, ...drivewaySpine[i - 1], ...drivewaySpine[i]) >= 4 ** 2,
        "drive at " + b.address
      );
    }
  }
}
assert.deepEqual(snapshot(1984), first);
assert.deepEqual(snapshot(2026), last);
for (const [key] of first) {
  const [x, z] = key.split(",").map(Number);
  assert.ok(!OPEN_FIELDS.some((r) => isInside(x, z, r)), key);
  assert.ok(!isOnOldDriveOrBarn(x, z), key);
  assert.ok(!isPondOrBank(dem, x, z), key);
}
for (const [key] of last) {
  const [x, z] = key.split(",").map(Number);
  assert.ok(!isOnSharedDrive(x, z, 1.5), "tree on a common-access drive at " + key);
  assert.ok(!sites.some((s) => isInside(x, z, s.ring)), "tree inside building at " + key);
  assert.ok(!isPondOrBank(dem, x, z) && !sample(x, z).road, "tree on water or road at " + key);
  assert.ok(!(x >= -106 && x <= -98 && z >= -125 && z <= -85), "7504 work drive at " + key);
}
rig.setVisible(false);
assert.ok(!rig.group.visible);
rig.setVisible(true);
assert.ok(rig.group.visible);
rig.dispose();
console.log(`Canopy ok · 1984 ${first.size} · 2006 ${mid.size} · 2026 ${last.size}`);
