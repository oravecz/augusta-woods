// Self-check for the gold $ shown when a lot or home sells: bun scripts/check-sale-blips.ts
import assert from "node:assert/strict";
import { ERA_CHAPTERS } from "../src/data/milestones";
import { createDemSampler, joinBuildingsWithParcelsAndAddresses } from "../src/data/spatialLoader";
import { crossedSales, planSaleBlips } from "../src/scene/saleBlips";
import { TWO_WEEKS_YEARS } from "../src/scene/timeline";

const file = (name: string) => Bun.file(`data/processed/${name}`);
const dem = createDemSampler(
  await file("subdivision-manifest.json").json(),
  new Float32Array(await file("dem_heightmap_f32.bin").arrayBuffer())
);
const buildings = joinBuildingsWithParcelsAndAddresses(
  await file("buildings_meters.geojson").json(),
  await file("parcels_meters.geojson").json(),
  await file("addresses_meters.geojson").json(),
  dem,
  (await file("ownership_history.json").json()).parcels
);
const sales = planSaleBlips(buildings);

// Totals from the "Augusta Woods property sales" spreadsheet
assert.equal(sales.length, 156);
assert.equal(new Set(sales.map((s) => s.parcelNo)).size, 44);
assert.deepEqual([sales[0].date, sales.at(-1)!.date], ["2000-05-25", "2025-08-05"]);
assert.equal(sales.filter((s) => s.date === "2000-05-25").length, 12);

// 7504: only its 2003 lot sale, above bare ground; 7572 sold as a lot twice, then as a home three times
const dates = (parcelNo: string) => sales.filter((s) => s.parcelNo === parcelNo);
assert.deepEqual(dates("31733203009000").map((s) => [s.date, s.aboveRoof]), [["2003-05-01", false]]);
assert.deepEqual(dates("31733203003000").map((s) => s.aboveRoof), [false, false, true, true, true]);
// The two houses that predate the plats already have roofs
assert.ok([...dates("31733201014001"), ...dates("31733203008000")].every((s) => s.aboveRoof));

// Each sale fires once moving forward, never moving back or on a long jump
const at = dates("31733203009000")[0].year;
const hits = (from: number, to: number) =>
  crossedSales(sales, from, to).filter((s) => s.parcelNo === "31733203009000").length;
assert.equal(hits(at - TWO_WEEKS_YEARS / 2, at), 1);
assert.equal(hits(at, at + TWO_WEEKS_YEARS / 2), 0);
assert.equal(hits(at + TWO_WEEKS_YEARS / 2, at - TWO_WEEKS_YEARS / 2), 0);
assert.equal(hits(at - 2, at + 1), 0);

// On the forward jump, 7553's marker must appear when the camera reaches the vacant lot.
const sale7553 = ERA_CHAPTERS.find(ch => ch.id === "last-phase2-lot")!.minYear;
const approach = sale7553 - TWO_WEEKS_YEARS / 10;
assert.deepEqual(crossedSales(sales, approach, sale7553).map(s => s.parcelNo), ["31733203014000"]);
assert.deepEqual(crossedSales(sales, approach, sale7553, true), [], "Skip sales en route to another card");

console.log("sale blips ok");
