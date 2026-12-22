// Self-check for the two families' acreage before platting: bun scripts/check-lot-acreage.ts
import assert from "node:assert/strict";
import { formatLotAcreageForDate } from "../src/data/propertyOwnership";
import type { JoinedBuilding } from "../src/types/spatial";

const lot = (parcelNo: string, lotAcres: number, lotAcresSource: "deeded" | "gis") =>
  ({ parcelNo, lotAcres, lotAcresSource }) as JoinedBuilding;
const block = lot("31733203008000", 1.578, "deeded");
const pingue = lot("31733201014001", 5.093, "gis");
const neighbor = lot("31733203013000", 1.913, "deeded");

// In 1988 the two tracts add up to the 49.9 acres the Blocks bought in 1984
const acres = (b: JoinedBuilding, year: number) => parseFloat(formatLotAcreageForDate(b, year));
assert.ok(Math.abs(acres(block, 1988) + acres(pingue, 1988) - 49.9) < 0.1);

assert.equal(formatLotAcreageForDate(block, 1990), "15.184 ac"); // east 10 acres sold in fall 1988
assert.equal(formatLotAcreageForDate(pingue, 1997), "5.001 ac");

// Once platted, and for every other home, the Auditor's lot size stands
assert.equal(formatLotAcreageForDate(block, 2026), "1.578 ac");
assert.equal(formatLotAcreageForDate(pingue, 2026), "5.09 ac");
assert.equal(formatLotAcreageForDate(neighbor, 1990), "1.913 ac");

console.log("lot acreage ok");
