// Historical/date regression checks: bun scripts/check-construction-timing.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { formatTimelineDate } from "../src/scene/timeline";
import {
  CONSTRUCTION_HISTORY,
  constructionDateToYear,
  constructionProgressAtYear,
  constructionYearAtProgress,
  formatConstructionEndpoint,
  getConstructionTiming,
  type ConstructionTiming,
} from "../src/data/constructionTiming";

const failures: string[] = [];
let checks = 0;
const check = (name: string, run: () => void) => {
  checks++;
  try { run(); }
  catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
};
const near = (actual: number, expected: number, message: string, tolerance = 1e-9) =>
  assert.ok(Math.abs(actual - expected) < tolerance, `${message}: ${actual} != ${expected}`);
const at = (date: string, timing: ConstructionTiming) =>
  constructionProgressAtYear(constructionDateToYear(date), timing);
const recordAt = (address: string) => {
  const record = CONSTRUCTION_HISTORY.find(r => r.address === address);
  assert.ok(record, `missing historical record for ${address}`);
  return record;
};
const timingAt = (address: string) => getConstructionTiming({ ...recordAt(address), isAugustaWoods: true });

check("Calendar dates retain individual days and Gregorian leap years", () => {
  near(constructionDateToYear("2000-02-29"), 2000 + 59 / 366, "leap day");
  near(constructionDateToYear("2000-03-01"), 2000 + 60 / 366, "day after leap day");
  near(constructionDateToYear("2001-03-01"), 2001 + 59 / 365, "ordinary March 1");
  near(constructionDateToYear("2000-12-31"), 2000 + 365 / 366, "last day is before January 1");
  near(constructionDateToYear("2001-01-01"), 2001, "new calendar year");
  near(constructionDateToYear("2400-02-29"), 2400 + 59 / 366, "400-year leap rule");
  near(constructionDateToYear("2006-10-12") - constructionDateToYear("2006-10-10"),
    2 / 365, "inspection and certificate remain two days apart");
  for (const invalid of ["2001-02-29", "2000-02-30", "1900-02-29", "2100-02-29",
    "2006-13-01", "2006-00-01", "2006-1-01", "2006-01-01T00:00:00Z", "not a date"]) {
    assert.throws(() => constructionDateToYear(invalid), undefined, invalid);
  }
});

check("HUD calendar month agrees with dated evidence at month boundaries", () => {
  for (const [date, month] of [["2000-03-01", "Mar 2000"], ["2001-11-01", "Nov 2001"],
    ["2006-04-01", "Apr 2006"], ["2016-03-01", "Mar 2016"]]) {
    assert.ok(formatTimelineDate(constructionDateToYear(date)).startsWith(month), `${date} must display ${month}`);
  }
});

// Independent GIS inventory: the extra Augusta Woods parcel is the road, not a house.
const parcels = JSON.parse(readFileSync(new URL("../data/processed/parcels_meters.geojson", import.meta.url), "utf8"))
  .features.map((f: { properties: Record<string, unknown> }) => f.properties)
  .filter((p: Record<string, unknown>) => String(p.SUB_NAME).trim().startsWith("AUGUSTA WOODS") && Number(p.YRBUILT) > 0);
check("All 44 residential parcels have one unique history record", () => {
  assert.equal(parcels.length, 44);
  assert.equal(CONSTRUCTION_HISTORY.length, 44);
  assert.equal(new Set(CONSTRUCTION_HISTORY.map(r => r.parcelNo)).size, 44, "duplicate parcel");
  assert.equal(new Set(CONSTRUCTION_HISTORY.map(r => r.address)).size, 44, "duplicate full address");
  assert.deepEqual(CONSTRUCTION_HISTORY.map(r => r.parcelNo).sort(),
    parcels.map((p: Record<string, unknown>) => String(p.PARCEL_NO)).sort());
  for (const parcel of parcels) {
    const record = CONSTRUCTION_HISTORY.find(r => r.parcelNo === String(parcel.PARCEL_NO))!;
    assert.equal(record.address, String(parcel.ADDR1).trim(), record.parcelNo);
    assert.equal(record.yearBuilt, Number(parcel.YRBUILT), record.address);
  }
});

check("7504 follows observed foundation, unfinished site and final authorization", () => {
  const timing = timingAt("7504 AUGUSTA WOODS TER");
  assert.equal(timing.startDate, "2005-12-08", "zoning permit is the start proxy");
  assert.equal(timing.startEstimated, true);
  assert.match(timing.startLabel, /estimate.*permit/i);
  assert.ok(at("2006-01-01", timing) < 1, "Auditor year must not make the house complete on January 1");
  near(at("2006-02-01", timing), 0.36, "explicit foundation inspection, not October 2005 report header");
  near(at("2006-09-20", timing), 0.96, "failed site inspection remains unfinished");
  assert.ok(at("2006-10-10", timing) < 1, "site pass is before the typed final certificate");
  near(at("2006-10-12", timing), 1, "typed final zoning certificate");
  assert.equal(timing.endDate, "2006-10-12");
  assert.equal(timing.endEstimated, false);
  assert.equal(formatConstructionEndpoint(timing, "end"), "Oct 12, 2006");
});

check("7572 cannot be built before its August 2015 house permit", () => {
  const timing = timingAt("7572 AUGUSTA WOODS TER");
  assert.equal(timing.startDate, "2015-08-11");
  assert.ok(at("2014-12-31", timing) < 0, "no 2014 build from synthetic year offsets");
  assert.ok(at("2015-01-01", timing) < 0, "no January completion before August permit");
  assert.ok(at("2015-08-10", timing) < 0, "not yet at chosen permit proxy");
  near(at("2015-08-11", timing), 0, "permit proxy boundary");
  assert.equal(timing.endEstimated, true, "no final house certificate exists in reviewed packet");
  assert.equal(timing.endDate, null, "fence/pool approvals cannot become house finals");
  assert.ok(timing.endYear > constructionDateToYear("2015-08-11"));
  assert.match(timing.endLabel, /estimated/i);
});

check("Temporary approvals retain uncertainty instead of becoming final certificates", () => {
  for (const address of ["7479 AUGUSTA WOODS TER", "4900 AUGUSTA WOODS CT"]) {
    const timing = timingAt(address);
    assert.ok(timing.record!.events.some(e => e.kind === "temporary-compliance"), address);
    assert.equal(timing.endEstimated, true, address);
    assert.equal(timing.endDate, null, address);
    assert.match(timing.endLabel, /estimated/i, address);
    for (const event of timing.record!.events.filter(e => e.kind === "temporary-compliance")) {
      assert.ok(timing.endYear > constructionDateToYear(event.date), `${address}: unfinished temporary approval ${event.date}`);
    }
  }
});

check("Incomplete site correspondence cannot be lost behind annual completion estimates", () => {
  assert.ok(timingAt("4802 AUGUSTA WOODS CT").endYear > constructionDateToYear("2006-03-08"),
    "4802 still needed compliant mailbox after temporary approval");
  assert.ok(timingAt("7483 AUGUSTA WOODS TER").endYear > constructionDateToYear("2004-01-29"),
    "7483 landscaping could not be verified under snow on January 29");
  const timing = timingAt("4832 AUGUSTA WOODS CT");
  assert.ok(timing.endYear > constructionDateToYear("2006-03-08"), "4832 March violation after August T-COC");
  assert.equal(timing.endDate, "2006-04-28", "handwritten mailbox follow-up/pass, not August temporary certificate");
  assert.match(timing.endLabel, /site inspection passed/i, "pass must not be presented as a final certificate");
});

check("Original lot evidence overrides misindexed portal addresses", () => {
  assert.ok(recordAt("7534 FRASIER RD").permits.some(p => p.number === "2000604"));
  assert.ok(!recordAt("7522 FRASIER RD").permits.some(p => p.number === "2000604"));
  assert.ok(recordAt("7582 FRASIER RD").permits.some(p => p.number === "20010004"));
  assert.ok(!recordAt("7582 FRASIER RD").permits.some(p => p.number === "20020061"),
    "misindexed 2002 addition is not the Frasier house's original permit either");
  assert.ok(recordAt("7582 AUGUSTA WOODS TER").permits.some(p => p.number === "20030660"));
  assert.ok(!recordAt("7582 AUGUSTA WOODS TER").permits.some(p => p.number === "20020061"));
});

for (const record of CONSTRUCTION_HISTORY) {
  check(`${record.address}: source chronology and reversible interpolation`, () => {
    const timing = getConstructionTiming({ ...record, isAugustaWoods: true });
    assert.equal(timing.record, record);
    assert.ok(timing.startYear < timing.endYear);
    assert.equal(timing.startEstimated, true, "permits remain proxies, not observed digging dates");
    const knots = timing.anchors;
    near(knots[0].year, timing.startYear, "first date");
    near(knots[0].progress, 0, "first progress");
    near(knots.at(-1)!.year, timing.endYear, "last date");
    near(knots.at(-1)!.progress, 1, "last progress");
    for (let i = 1; i < knots.length; i++) {
      assert.ok(knots[i].year > knots[i - 1].year, "distinct increasing dates");
      assert.ok(knots[i].progress > knots[i - 1].progress, "strictly increasing progress");
    }
    assert.ok(constructionProgressAtYear(timing.startYear - 1 / 366, timing) < 0,
      "scene pre-build visibility guard must receive negative progress before the proxy");
    for (const event of record.events) {
      assert.ok(event.sourceFile.endsWith(".pdf") && event.page >= 1, "event provenance");
      const observedYear = constructionDateToYear(event.date);
      if (["zoning-inspection-failed", "site-incomplete-notice", "site-completion-unverified", "foundation-observed"].includes(event.kind)) {
        assert.ok(timing.endYear > observedYear, `${event.kind} ${event.date} precedes completion`);
        assert.ok(constructionProgressAtYear(observedYear, timing) < 1,
          `${event.kind} ${event.date} cannot already be complete`);
      }
    }
    const hasKnownEndpoint = record.events.some(e =>
      ["zoning-compliance", "building-occupancy", "building-final", "zoning-inspection-passed"].includes(e.kind));
    if (!hasKnownEndpoint) {
      assert.equal(timing.endEstimated, true, "missing endpoint must remain estimated");
      assert.equal(timing.endDate, null, "no invented exact endpoint date");
      assert.match(timing.endLabel, /estimated/i);
    }
    // Sample through each segment and outside the window, then revisit in reverse.
    // These behavioral properties hold for any monotone interpolation implementation.
    const years = Array.from({ length: 259 }, (_, i) =>
      timing.startYear + ((i - 1) / 256) * (timing.endYear - timing.startYear));
    years.push(...knots.map(k => k.year));
    years.sort((a, b) => a - b);
    const forward = years.map(year => constructionProgressAtYear(year, timing));
    forward.forEach((progress, i) => {
      assert.ok(Number.isFinite(progress));
      if (i) assert.ok(progress >= forward[i - 1] - 1e-12, "monotone forward scrub");
      near(constructionYearAtProgress(progress, timing), years[i], "year/progress round trip");
    });
    const backwards = [...years].reverse().map(year => constructionProgressAtYear(year, timing));
    assert.deepEqual(backwards, [...forward].reverse(), "reverse scrub is independent of prior direction");
    for (const progress of [-0.05, 0, 0.14, 0.2, 0.36, 0.56, 0.7, 0.84, 0.96, 0.995, 1, 1.05]) {
      near(constructionProgressAtYear(constructionYearAtProgress(progress, timing), timing), progress,
        "progress/year round trip");
    }
    for (const knot of knots) {
      const epsilon = 1e-9;
      near(constructionProgressAtYear(knot.year, timing), knot.progress, "exact interpolation boundary");
      near(constructionProgressAtYear(knot.year - epsilon, timing), knot.progress, "left continuity", 1e-5);
      near(constructionProgressAtYear(knot.year + epsilon, timing), knot.progress, "right continuity", 1e-5);
    }
  });
}

check("Legacy 1985/1988 houses keep estimated annual timing", () => {
  for (const [address, year] of [["7528 AUGUSTA WOODS TER", 1985], ["4914 AUGUSTA WOODS CT", 1988]] as const) {
    const timing = timingAt(address);
    near(timing.startYear, year - 0.5, address);
    near(timing.endYear, year, address);
    assert.equal(timing.startDate, null);
    assert.equal(timing.endDate, null);
    assert.ok(timing.startEstimated && timing.endEstimated, address);
    assert.match(timing.endLabel, /estimated/i);
  }
});

if (failures.length) {
  console.error(failures.join("\n\n"));
  throw new Error(`${failures.length} of ${checks} construction timing checks failed`);
}
console.log(`construction timing ok: ${CONSTRUCTION_HISTORY.length} properties, ${checks} checks`);
