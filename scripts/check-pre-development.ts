// Self-check for the pre-development driveways and barns: bun scripts/check-pre-development.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getConstructionTiming } from "../src/data/constructionTiming";
import { BLOCK_EAST_END, SCHOTTENSTEIN_BOUGHT } from "../src/scene/landOwners";
import {
  FARM_LABELS,
  OLD_BARNS,
  OLD_DRIVES,
  createOldBarn,
  isOnOldDriveOrBarn,
  standing01,
} from "../src/scene/preDevelopment";
import { TIMELINE_START_YEAR } from "../src/scene/timeline";

type XZ = [number, number];
const load = (name: string) =>
  JSON.parse(readFileSync(new URL(`../data/processed/${name}_meters.geojson`, import.meta.url), "utf8")).features;
const nearest = (p: XZ, pts: XZ[]) => Math.min(...pts.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1])));
const inside = ([x, z]: XZ, ring: XZ[]) =>
  ring.reduce((hit, [ax, az], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length];
    return az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax ? !hit : hit;
  }, false);

const parcels = load("parcels");
const lotOf = (address: string) => parcels.find((f: any) => f.properties.ADDR1 === address);
const houseCorners = (address: string): XZ[] =>
  load("buildings")
    .map((f: any) => f.geometry.coordinates[0] as XZ[])
    .filter((r: XZ[]) => inside(r[0], lotOf(address).geometry.coordinates[0]))
    .flat();
const africaRd: XZ[] = load("streets")
  .filter((f: any) => f.properties.LSN === "AFRICA RD")
  .flatMap((f: any) => {
    const line = f.geometry.coordinates as XZ[];
    return line.slice(1).flatMap(([bx, bz], i) => {
      const [ax, az] = line[i];
      return Array.from({ length: 51 }, (_, k): XZ => [ax + ((bx - ax) * k) / 50, az + ((bz - az) * k) / 50]);
    });
  });

const { blockLane, blockSecondEntrance, blockHouseBranch, pingueStraight, pingueLoop } = OLD_DRIVES;
const end = (d: { path: XZ[] }) => d.path[d.path.length - 1];

// Both driveways leave Africa Rd and reach the right house
assert.ok(nearest(blockLane.path[0], africaRd) < 11);
assert.ok(nearest(pingueStraight.path[0], africaRd) < 11);
// The Blocks' second entrance joins their lane, and is only a faint trace by the 1997 aerial
assert.ok(nearest(blockSecondEntrance.path[0], africaRd) < 11);
assert.ok(nearest(end(blockSecondEntrance), blockLane.path) < 1);
const trace1997 = standing01(1997.25, blockSecondEntrance.built, blockSecondEntrance.removed);
assert.ok(trace1997 > 0 && trace1997 < 0.15);
assert.ok(nearest(end(blockHouseBranch), houseCorners("7528 AUGUSTA WOODS TER")) < 8);
assert.ok(nearest(end(pingueLoop), houseCorners("4914 AUGUSTA WOODS CT")) < 8);
assert.deepEqual(end(pingueStraight), pingueLoop.path[0]);

// Bare farmland at the start, everything standing in 1990; only 4914's wooded loop survives to today
for (const item of [...Object.values(OLD_DRIVES), ...OLD_BARNS]) {
  assert.equal(standing01(TIMELINE_START_YEAR, item.built, item.removed), 0);
  assert.equal(standing01(1990, item.built, item.removed), 1);
  assert.equal(standing01(2026, item.built, item.removed), item === pingueLoop ? 1 : 0);
}
// Each driveway arrives with its house
assert.equal(blockLane.built, lotOf("7528 AUGUSTA WOODS TER").properties.YRBUILT);
assert.equal(pingueLoop.built, lotOf("4914 AUGUSTA WOODS CT").properties.YRBUILT);

// Colored areas match the 1981 tax map's 24.90 and 25.00 acres to within 3% (Africa Rd frontage differs)
const acres = (ring: XZ[]) =>
  Math.abs(ring.reduce((sum, [ax, az], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length];
    return sum + ax * bz - bx * az;
  }, 0)) / 2 / 4046.856;
const platAcres = (name: string) =>
  acres(load("subdivisions").find((f: any) => f.properties.NAME.trim() === name).geometry.coordinates[0]);
assert.ok(Math.abs(platAcres("AUGUSTA WOODS") / 25 - 1) < 0.03);
assert.ok(Math.abs((platAcres("AUGUSTA WOODS 2") + acres(BLOCK_EAST_END)) / 24.9 - 1) < 0.03);
// Owner labels cover each farm from the first day, oldest first
for (const farm of Object.values(FARM_LABELS)) {
  assert.equal(farm[0].from, TIMELINE_START_YEAR);
  assert.ok(farm.every((l, i) => i === 0 || l.from > farm[i - 1].from));
}
assert.ok(FARM_LABELS.augusta_woods_2.some((l) => l.from === SCHOTTENSTEIN_BOUGHT));

// Barns are down before the home that replaces barn 1 breaks ground, and the lane outlasts them
const replacementLot = lotOf("7482 AUGUSTA WOODS TER").properties;
const build7482 = getConstructionTiming({ parcelNo: replacementLot.PARCEL_NO,
  address: replacementLot.ADDR1, yearBuilt: replacementLot.YRBUILT, isAugustaWoods: true }).startYear;
for (const barn of OLD_BARNS) assert.equal(standing01(build7482, barn.built, barn.removed), 0);
assert.equal(standing01(OLD_BARNS[0].removed[1], blockLane.built, blockLane.removed), 1);

// Trees keep off the lanes and barns, and only those
assert.ok(isOnOldDriveOrBarn(-300, -71.7));
assert.ok(isOnOldDriveOrBarn(-85, -123.7));
assert.ok(isOnOldDriveOrBarn(21, 36)); // between traced points
assert.ok(!isOnOldDriveOrBarn(-200, -110));
assert.ok(!isOnOldDriveOrBarn(5, 30)); // woods inside the loop

// Both gable ends are solid: 3+ outward-facing triangles at each end of the walls
for (const barn of OLD_BARNS) {
  const { position, normal } = (createOldBarn(barn, { sampleRelativeY: () => 0 } as any).children[0] as any)
    .geometry.attributes;
  const capped = (z: number, facing: number) =>
    Array.from({ length: position.count }, (_, i) => i).filter(
      (i) => Math.abs(position.getZ(i) - z) < 1e-6 && normal.getZ(i) * facing > 0.99
    ).length / 3;
  assert.ok(capped(0, -1) >= 3 && capped(barn.length, 1) >= 3);
}

console.log("pre-development ok");
