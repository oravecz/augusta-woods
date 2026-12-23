// Record-driven timeline and camera self-check: bun scripts/check-construction-camera.ts
import assert from "node:assert/strict";
import * as THREE from "three/webgpu";
import {
  CONSTRUCTION_HISTORY,
  constructionProgressAtYear,
  constructionYearAtProgress,
  getConstructionTiming,
  timingForAddress,
  type ConstructionTiming,
} from "../src/data/constructionTiming";
import {
  TIMELINE_CAMERA_WAYPOINTS,
  createTimelineCameraSpline,
} from "../src/scene/cameraPath";
import {
  TIMELINE_END_YEAR,
  TIMELINE_SEGMENTS,
  TIMELINE_START_YEAR,
  TOTAL_TIMELINE_STEPS,
  getSegmentForStep,
  getSegmentForYear,
  progressToStaggeredYear,
  snapYearToTimelineStep,
  stepIndexToYear,
  yearToProgress,
  yearToStepIndexFloat,
} from "../src/scene/timeline";
import type { DemSampler } from "../src/types/spatial";

const near = (actual: number, expected: number, tolerance: number, message: string) =>
  assert.ok(Math.abs(actual - expected) < tolerance, `${message}: ${actual} vs ${expected}`);
const biweek = 1 / 26;
assert.ok(CONSTRUCTION_HISTORY.length > 0, "Construction records must be populated");
assert.equal(TIMELINE_SEGMENTS[0].startYear, TIMELINE_START_YEAR);
assert.equal(TIMELINE_SEGMENTS.at(-1)!.endYear, TIMELINE_END_YEAR);
assert.equal(TIMELINE_SEGMENTS.at(-1)!.endStep, TOTAL_TIMELINE_STEPS);

for (const [i, segment] of TIMELINE_SEGMENTS.entries()) {
  assert.ok(segment.endYear > segment.startYear, `${segment.id}: positive duration`);
  assert.ok(Number.isInteger(segment.steps) && segment.steps > 0, `${segment.id}: whole steps`);
  assert.equal(segment.endStep - segment.startStep, segment.steps);
  if (i > 0) {
    assert.equal(segment.startYear, TIMELINE_SEGMENTS[i - 1].endYear, "No year gaps or overlaps");
    assert.equal(segment.startStep, TIMELINE_SEGMENTS[i - 1].endStep, "No step gaps or overlaps");
  }
  const cadence = (segment.endYear - segment.startYear) / segment.steps;
  if (segment.isBuildPeriod) {
    near(cadence, biweek, 1e-10, `${segment.id}: exact two-week cadence`);
  } else {
    assert.ok(cadence > 0.45 && cadence < 0.55, `${segment.id}: approximately six months`);
  }
  for (const fraction of [0.01, 0.25, 0.5, 0.99]) {
    const step = segment.startStep + fraction * segment.steps;
    assert.equal(getSegmentForStep(step).id, segment.id);
    assert.equal(getSegmentForYear(stepIndexToYear(step)).id, segment.id);
  }
}

// Cover each nonlegacy residence's full animation window, including estimated
// endpoints. Tight outward padding catches an accidentally stale, oversized era.
const coveredWindows = new Map<string, ConstructionTiming[]>();
for (const record of CONSTRUCTION_HISTORY.filter(record => record.yearBuilt >= 1990)) {
  const timing = getConstructionTiming({ ...record, isAugustaWoods: true });
  const segment = TIMELINE_SEGMENTS.find(segment => segment.isBuildPeriod
    && segment.startYear <= timing.startYear && segment.endYear >= timing.endYear);
  assert.ok(segment, `${record.address}: complete window must have two-week scrubbing`);
  const windows = coveredWindows.get(segment.id) ?? [];
  windows.push(timing);
  coveredWindows.set(segment.id, windows);
}
for (const segment of TIMELINE_SEGMENTS.filter(segment => segment.isBuildPeriod)) {
  const windows = coveredWindows.get(segment.id);
  assert.ok(windows?.length, `${segment.id}: active era contains residences`);
  const earliest = Math.min(...windows.map(timing => timing.startYear));
  const latest = Math.max(...windows.map(timing => timing.endYear));
  assert.ok(earliest - segment.startYear < biweek + 1e-10, `${segment.id}: begins just before activity`);
  assert.ok(segment.endYear - latest < biweek + 1e-10, `${segment.id}: ends just after activity`);
}

let maxStepRoundTripError = 0;
for (let i = 0; i <= 20_000; i++) {
  const progress = i / 20_000;
  const step = progress * TOTAL_TIMELINE_STEPS;
  maxStepRoundTripError = Math.max(maxStepRoundTripError,
    Math.abs(yearToStepIndexFloat(stepIndexToYear(step)) - step));
  const year = TIMELINE_START_YEAR + (TIMELINE_END_YEAR - TIMELINE_START_YEAR) * progress;
  near(progressToStaggeredYear(yearToProgress(year)), year, 1e-9, "Year/progress round trip");
  near(yearToProgress(progressToStaggeredYear(progress)), progress, 1e-10, "Progress/year round trip");
  const snapped = snapYearToTimelineStep(year);
  near(snapYearToTimelineStep(snapped), snapped, 1e-10, "Step snapping is stable");
}
assert.ok(maxStepRoundTripError < 1e-9, "Step/year round trip");
for (const segment of TIMELINE_SEGMENTS.slice(0, -1)) {
  for (const offset of [-1e-7, 0, 1e-7]) {
    const year = segment.endYear + offset;
    near(stepIndexToYear(yearToStepIndexFloat(year)), year, 1e-10, "Boundary round trip");
  }
  assert.equal(getSegmentForYear(segment.endYear).id, getSegmentForStep(segment.endStep).id,
    "Year and slider cadence change at the same boundary");
}
assert.equal(stepIndexToYear(-1), TIMELINE_START_YEAR);
assert.equal(stepIndexToYear(TOTAL_TIMELINE_STEPS + 1), TIMELINE_END_YEAR);
assert.equal(yearToProgress(TIMELINE_START_YEAR - 1), 0);
assert.equal(yearToProgress(TIMELINE_END_YEAR + 1), 1);

const hero = timingForAddress("7504 AUGUSTA WOODS TER", 2006);
const infill = timingForAddress("7572 AUGUSTA WOODS TER", 2015);
// Independent reviewed dates protect the previously truncated hero/infill eras.
assert.equal(hero.endDate, "2006-10-12");
assert.equal(infill.startDate, "2015-08-11");
assert.equal(infill.endEstimated, true, "No original 7572 completion record has been recovered");

for (let i = 1; i < TIMELINE_CAMERA_WAYPOINTS.length; i++) {
  const previous = TIMELINE_CAMERA_WAYPOINTS[i - 1];
  const current = TIMELINE_CAMERA_WAYPOINTS[i];
  assert.ok(current.year > previous.year, `Strict camera chronology: ${current.label}`);
  assert.notDeepEqual(current.position, previous.position, `No static camera leg: ${current.label}`);
}
function checkStageWaypoints(prefix: string, timing: ConstructionTiming, progresses: number[]) {
  const waypoints = TIMELINE_CAMERA_WAYPOINTS.filter(waypoint => waypoint.label.startsWith(prefix));
  assert.equal(waypoints.length, progresses.length, `${prefix}: all stage waypoints present`);
  for (const [i, progress] of progresses.entries()) {
    near(waypoints[i].year, constructionYearAtProgress(progress, timing), 1e-10,
      `${prefix}: inverse progress anchor`);
    near(constructionProgressAtYear(waypoints[i].year, timing), progress, 1e-10,
      `${prefix}: camera and house stage match`);
  }
}
checkStageWaypoints("7504 ", hero, [0.05, 0.25, 0.53, 0.82, 1]);
checkStageWaypoints("7572 ", infill, [0.05, 0.55, 1]);

const ground = (x: number, z: number) => 125 + 20 * Math.sin(x / 90) * Math.cos(z / 110);
const dem: DemSampler = {
  width: 2, height: 2, widthMeters: 1000, depthMeters: 500,
  minElevation: 105, maxElevation: 145, reliefMeters: 40,
  data: new Float32Array(4),
  sampleRelativeY: ground,
  sampleAbsoluteElevation: ground,
};
const spline = createTimelineCameraSpline();
const terrainSpline = createTimelineCameraSpline(dem);
const position = new THREE.Vector3(), target = new THREE.Vector3();
let minimumClearance = Infinity;
for (let i = 0; i <= 2_000; i++) {
  const progress = i / 2_000;
  const year = progressToStaggeredYear(progress);
  spline.evaluate(year, 123, position, target);
  assert.ok([...position.toArray(), ...target.toArray()].every(Number.isFinite), "Finite spline output");
  terrainSpline.evaluate(year, 123, position, target);
  minimumClearance = Math.min(minimumClearance, position.y - ground(position.x, position.z));
  terrainSpline.evaluate7504Orbit(123, progress, position, target);
  minimumClearance = Math.min(minimumClearance, position.y - ground(position.x, position.z));
}
assert.ok(minimumClearance >= 12 - 1e-9, "Both camera modes clear varying terrain by at least 12m");

// Sample in scroll progress, the spline's parameter. Terrain clamping is excluded
// here because contact with the clearance envelope can introduce its own corner.
const sampleSpline = (progress: number) => {
  const position = new THREE.Vector3(), target = new THREE.Vector3();
  spline.evaluate(progressToStaggeredYear(progress), 0, position, target);
  return [position, target] as const;
};
let worstDerivativeMismatch = 0;
for (const waypoint of TIMELINE_CAMERA_WAYPOINTS.slice(1, -1)) {
  const u = yearToProgress(waypoint.year), h = 1e-7;
  const before = sampleSpline(u - h), beforeHalf = sampleSpline(u - h / 2);
  const at = sampleSpline(u);
  const afterHalf = sampleSpline(u + h / 2), after = sampleSpline(u + h);
  for (const component of [0, 1] as const) {
    // Second-order one-sided estimates avoid mistaking curvature for a corner
    // when a target's actual derivative is almost zero at a waypoint.
    const leftFull = at[component].clone().sub(before[component]).divideScalar(h);
    const rightFull = after[component].clone().sub(at[component]).divideScalar(h);
    const left = at[component].clone().sub(beforeHalf[component]).divideScalar(h / 2)
      .multiplyScalar(2).sub(leftFull);
    const right = afterHalf[component].clone().sub(at[component]).divideScalar(h / 2)
      .multiplyScalar(2).sub(rightFull);
    const mismatch = left.distanceTo(right) / Math.max(1, left.length(), right.length());
    worstDerivativeMismatch = Math.max(worstDerivativeMismatch, mismatch);
    assert.ok(mismatch < 0.005, `C1 continuity at ${waypoint.label}: ${mismatch}`);
  }
}

console.log("construction camera ok", {
  coveredResidences: [...coveredWindows.values()].reduce((count, windows) => count + windows.length, 0),
  totalSteps: TOTAL_TIMELINE_STEPS,
  waypoints: TIMELINE_CAMERA_WAYPOINTS.length,
  maxStepRoundTripError,
  worstDerivativeMismatch,
  minimumClearance,
});
