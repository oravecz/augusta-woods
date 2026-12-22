// Self-check for the neighbors' earlier owners and the Africa Rd edge: bun scripts/check-land-owners.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { classifyParcelZone, trimToRoadside } from "../src/data/spatialLoader";
import { BLOCK_EAST_END, HOLDINGS, OPEN_FIELDS, ZONE_SINCE, developedYear, isInside } from "../src/scene/landOwners";
import { TIMELINE_START_YEAR } from "../src/scene/timeline";

type XZ = [number, number];
const load = (name: string) =>
  JSON.parse(readFileSync(new URL(`../data/processed/${name}_meters.geojson`, import.meta.url), "utf8"));
const outer = (f: any): XZ[][] =>
  f.geometry.type === "Polygon" ? [f.geometry.coordinates[0]] : f.geometry.coordinates.map((p: any) => p[0]);

// Each neighbor's land has exactly one earlier owner on every date until the neighbor takes over, then none
const parcels = load("parcels").features;
const zoneAt = (x: number, z: number) => {
  const parcel = parcels.find((f: any) => outer(f).some((ring) => isInside(x, z, ring)));
  return parcel ? classifyParcelZone(parcel.properties) : null;
};
const checked = new Set<string>();
for (let x = -526; x <= 526; x += 4) {
  for (let z = -207; z <= 207; z += 4) {
    const zone = zoneAt(x, z);
    if (!zone || zone.startsWith("augusta_woods")) continue;
    const owners = (year: number) =>
      HOLDINGS.filter((h) => year >= h.from && year < h.to && h.land.some((ring) => isInside(x, z, ring))).length;
    // Ortho One's corner was Westar's before it joined the OhioHealth zone
    const since = zone === "ohiohealth_polaris" && x < -190 && z > 185 ? 2019.93 : ZONE_SINCE[zone];
    // Within 3 m of a boundary the traced edge and the parcel can disagree
    if ([[-3, 0], [3, 0], [0, -3], [0, 3]].some(([dx, dz]) => zoneAt(x + dx, z + dz) !== zone)) continue;
    for (const year of [1984, 1988.6, 1989, 1991, 1995, 2000, 2004, 2005.2, 2006, 2008, 2020, 2026]) {
      assert.equal(owners(year), year < since ? 1 : 0, `${zone} at ${x},${z} in ${year}`);
    }
    checked.add(zone);
  }
}
assert.deepEqual([...checked].sort(), Object.keys(ZONE_SINCE).sort());

// The Blocks' east end stays theirs until the 1988 sale, and its streets wait for the 1992 plat
assert.equal(developedYear(285, -95), ZONE_SINCE.highland_lakes_s2);
assert.ok(HOLDINGS.filter((h) => h.land.includes(BLOCK_EAST_END)).every((h) => h.to <= 1992.2));
assert.equal(developedYear(0, 0), TIMELINE_START_YEAR);

// The open fields stay on the Henderson and Westervelt land, so no other owner loses trees
const farmland = HOLDINGS.filter((h) => /^(Henderson|Westervelt)/.test(h.label ?? "")).flatMap((h) => h.land);
assert.ok(OPEN_FIELDS.flat().every(([x, z]) => farmland.some((ring) => isInside(x, z, ring))), "field leaves its owner's land");

// Augusta Woods' west edge continues the line of Augusta Woods 2's, instead of reaching the middle of Africa Rd
const subdivisions = load("subdivisions");
const corners = (name: string) => outer(subdivisions.features.find((f: any) => f.properties.NAME.trim() === name))[0];
const before = { two: corners("AUGUSTA WOODS 2").length, one: corners("AUGUSTA WOODS").length };
trimToRoadside(subdivisions, load("streets"));
assert.equal(corners("AUGUSTA WOODS").length, before.one - 2);
assert.equal(corners("AUGUSTA WOODS 2").length, before.two);
const [[ax, az], [bx, bz]] = [[-328.1, -62.5], [-274.7, 8.8]];
const offLine = ([x, z]: XZ) => ((bx - ax) * (z - az) - (bz - az) * (x - ax)) / Math.hypot(bx - ax, bz - az);
assert.ok(corners("AUGUSTA WOODS").every((p) => offLine(p) < 2 && offLine(p) > -1000), "crosses the roadside line");

console.log("land owners ok");
