// Offline projection and playback audit with real GIS/DEM: bun scripts/check-milestone-camera.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "three/webgpu";
import { constructionDateToYear, getConstructionTiming } from "../src/data/constructionTiming";
import { ERA_CHAPTERS } from "../src/data/milestones";
import { createDemSampler, extractOuterRings, joinBuildingsWithParcelsAndAddresses } from "../src/data/spatialLoader";
import { MILESTONE_FOCUS_STEPS, MILESTONE_REGION_BOUNDS, dampCameraVector, type CameraViewport } from "../src/scene/cameraFraming";
import { createTimelineCameraSpline } from "../src/scene/cameraPath";
import { PLAYBACK_SECONDS_PER_STEP, TIMELINE_END_YEAR, TOTAL_TIMELINE_STEPS, stepIndexToYear, yearToStepIndexFloat } from "../src/scene/timeline";
import type { GeoJsonFeatureCollection, ParcelProperties } from "../src/types/spatial";

const load = (file: string) => JSON.parse(readFileSync(new URL(`../data/processed/${file}`, import.meta.url), "utf8"));
const heights = readFileSync(new URL("../data/processed/dem_heightmap_f32.bin", import.meta.url));
const dem = createDemSampler(load("subdivision-manifest.json"), new Float32Array(heights.buffer, heights.byteOffset, heights.length / 4));
const parcels: GeoJsonFeatureCollection<ParcelProperties> = load("parcels_meters.geojson");
const buildings = joinBuildingsWithParcelsAndAddresses(load("buildings_meters.geojson"),
  parcels, load("addresses_meters.geojson"), dem, {});
const spline = createTimelineCameraSpline(dem, buildings);
const homes = buildings.filter(b => b.isAugustaWoods).map(b => ({ b, timing: getConstructionTiming(b) }));
assert.equal(new Set(homes.map(h => h.b.parcelNo)).size, 44, "Camera covers all residential parcels, including Frasier Road");
assert.equal(new Set(ERA_CHAPTERS.map(ch => ch.id)).size, ERA_CHAPTERS.length);
for (let i = 1; i < ERA_CHAPTERS.length; i++) assert.ok(ERA_CHAPTERS[i].minYear > ERA_CHAPTERS[i - 1].minYear);
const chapter = (id: string) => ERA_CHAPTERS.find(ch => ch.id === id)!;
assert.equal(chapter("highland-plat").minYear, constructionDateToYear("1992-03-12"));
assert.equal(chapter("first-frasier-permits").minYear, constructionDateToYear("2000-05-19"));
assert.equal(chapter("lot-3871-permit").minYear, constructionDateToYear("2000-06-23"));
assert.equal(chapter("last-infill-permit").minYear, constructionDateToYear("2015-08-11"));
assert.ok(!ERA_CHAPTERS.some(ch => /first.*(?:break ground|groundbreaking)/i.test(ch.title + ch.body)), "No unsupported first-groundbreaking claim");
assert.ok(!chapter("first-court-home-sale"), "4900 was not the first new home sold to a family");
for (const { title, label } of ERA_CHAPTERS) {
  assert.ok(label && label.length <= 21, `Label must fit beside its arrow: ${label}`);
  assert.doesNotMatch(title, /Augusta Woods(?! (?:II )?(?:HOA|plat)| Court| Terrace)/, `Say plat or HOA: ${title}`);
}
const last = ERA_CHAPTERS.at(-1)!;
assert.equal(last.id, "future-hoa");
assert.ok(last.minYear < TIMELINE_END_YEAR, "The future card is up on the last frame");

const viewports = [
  { name: "desktop", width: 1440, height: 900, compact: false },
  { name: "laptop", width: 1024, height: 768, compact: false },
  { name: "portrait", width: 390, height: 844, compact: true },
  { name: "landscape", width: 844, height: 390, compact: true },
];
const position = new THREE.Vector3(), target = new THREE.Vector3();
const camera = new THREE.PerspectiveCamera(42, 1, 1, 6000);
const project = (point: THREE.Vector3) => point.clone().project(camera);
const inView = (p: THREE.Vector3) => p.x >= -0.98 && p.x <= 0.98 && p.y >= -0.98 && p.y <= 0.98 && p.z >= -1 && p.z <= 1;
const aim = (pos: THREE.Vector3, tgt: THREE.Vector3) => {
  camera.position.copy(pos); camera.lookAt(tgt); camera.updateMatrixWorld(true);
};
const homePoints = new Map(homes.map(({ b }) => [b.id, b.ring.flatMap(([x, z]) => [
  new THREE.Vector3(x, b.baseElevation, z),
  new THREE.Vector3(x, b.baseElevation + Math.max(9, b.storyHeight * 3.2 + 5), z),
])]));
const active = (year: number) => homes.filter(h => year > h.timing.startYear && year < h.timing.endYear);
const focusPoints = (id: string) => {
  const ch = chapter(id), selected = homes.filter(h => ch.focus.addresses?.includes(h.b.address));
  if (selected.length) return selected.flatMap(h => homePoints.get(h.b.id)!);
  const [x0, z0, x1, z1] = MILESTONE_REGION_BOUNDS[ch.focus.region];
  return [new THREE.Vector3(x0, dem.sampleRelativeY(x0, z0), z0),
    new THREE.Vector3(x1, dem.sampleRelativeY(x1, z0), z0),
    new THREE.Vector3(x1, dem.sampleRelativeY(x1, z1), z1),
    new THREE.Vector3(x0, dem.sampleRelativeY(x0, z1), z1)];
};
const focusCenter = (id: string) => {
  const points = focusPoints(id);
  return points.reduce((v, p) => v.add(p), new THREE.Vector3()).divideScalar(points.length);
};
// 7553 was still vacant. Check the actual lot at grade, independently of the card's focus setting.
const lot7553 = parcels.features.find(({ properties }) => properties.ADDR1 === "7553 AUGUSTA WOODS TER");
assert.ok(lot7553);
const boundary7553 = extractOuterRings(lot7553.geometry).flat().map(([x, z]) =>
  new THREE.Vector3(x, dem.sampleRelativeY(x, z), z));
assert.ok(boundary7553.length > 0);
const saleStep = yearToStepIndexFloat(chapter("last-phase2-lot").minYear);
const metrics: Array<Record<string, string | number>> = [];
let projectionChecks = 0;
for (const viewport of viewports) {
  const options: CameraViewport = { aspect: viewport.width / viewport.height, width: viewport.width, compact: viewport.compact };
  camera.aspect = options.aspect; camera.updateProjectionMatrix();
  // A milestone may crowd distant sites out while it opens; most work must stay in view.
  let shown = 0, underway = 0;
  for (let step = 0; step <= TOTAL_TIMELINE_STEPS; step += 0.25) {
    const year = stepIndexToYear(step);
    spline.evaluate(year, step * PLAYBACK_SECONDS_PER_STEP, position, target, options);
    aim(position, target);
    const sites = active(year), visible = sites.filter(home => homePoints.get(home.b.id)!.every(p => inView(project(p)))).length;
    projectionChecks += sites.length;
    shown += visible; underway += sites.length;
    // Haze density in AugustaWoodsApp is min(0.00072, 0.55 / distance); past this, homes are specks.
    assert.ok(position.distanceTo(target) < 2200, `${viewport.name}: too far to read at ${year}`);
  }
  assert.ok(shown / underway > 0.78, `${viewport.name}: only ${shown / underway} of active homes in view`);
  for (let offset = 0; offset <= MILESTONE_FOCUS_STEPS; offset += 0.25) {
    spline.evaluate(stepIndexToYear(saleStep + offset), 47, position, target, options);
    aim(position, target);
    const lot = boundary7553.map(project);
    assert.ok(lot.every(inView), `${viewport.name}: 7553 lot clipped at +${offset} steps`);
    const center = new THREE.Box3().setFromPoints(lot).getCenter(new THREE.Vector3());
    assert.ok(Math.abs(center.x) < 0.4 && Math.abs(center.y) < 0.4, `${viewport.name}: 7553 off center`);
  }
  // Exercise every arrow in both directions, writing into the same vectors the flight starts from.
  for (const [i, from] of ERA_CHAPTERS.entries()) for (const to of [ERA_CHAPTERS[i - 1], ERA_CHAPTERS[i + 1]]) {
    if (!to) continue;
    const route = `${viewport.name}: ${from.id} to ${to.id}`;
    spline.evaluate(from.minYear, 0, position, target, options);
    const flight = spline.createMilestoneFlight(from.minYear, to.minYear, 0, position, target);
    const neighborhood = from.focus.region === "neighborhood" && to.focus.region === "neighborhood"
      ? focusPoints(from.id) : null;
    const crossesMap = [from.id, to.id].includes("last-phase2-lot") && [from.id, to.id].includes("frasier-buildout");
    for (let frame = 0; frame <= 60; frame++) {
      const { year, cardYear } = flight(frame / 60, position, target, options);
      if (frame === 15) assert.equal(cardYear, null, `${route} changed cards before leaving`);
      if (frame === 45) assert.equal(cardYear, to.minYear, `${route} kept the old card too long`);
      if (frame === 60) assert.equal(year, to.minYear, `${route} missed the date`);
      if (neighborhood) {
        aim(position, target);
        assert.ok(neighborhood.every(p => inView(project(p))), `${route} lost the neighborhood during the jump`);
      }
      if (crossesMap && frame === 30) {
        aim(position, target);
        assert.ok([...boundary7553, ...focusPoints("frasier-buildout")].every(p => inView(project(p))),
          `${route} should show both sales as the card changes`);
      }
    }
    const endPos = position.clone(), endTarget = target.clone();
    spline.evaluate(to.minYear, 1, position, target, options);
    assert.ok(position.equals(endPos) && target.equals(endTarget), `${route} missed the destination view`);
  }
  // Each card must open on its actual parcel/region, before the next card takes over.
  for (const [i, ch] of ERA_CHAPTERS.entries()) {
    const start = yearToStepIndexFloat(ch.minYear);
    const next = i + 1 < ERA_CHAPTERS.length ? yearToStepIndexFloat(ERA_CHAPTERS[i + 1].minYear) : TOTAL_TIMELINE_STEPS;
    for (const offset of [0, 0.5, 1, 2, 3].filter(offset => start + offset < next && start + offset <= TOTAL_TIMELINE_STEPS)) {
      spline.evaluate(stepIndexToYear(start + offset), 47, position, target, options);
      aim(position, target);
      assert.ok(inView(project(focusCenter(ch.id))), `${viewport.name}: ${ch.id} focus lost at +${offset} steps`);
      // Cards within a step of each other share a passing view, so only their center is held.
      const crowded = i > 0 && start - yearToStepIndexFloat(ERA_CHAPTERS[i - 1].minYear) < 1;
      if (offset === 0 && !crowded) for (const point of focusPoints(ch.id)) {
        assert.ok(inView(project(point)), `${viewport.name}: ${ch.id} region clipped on introduction`);
      }
    }
  }
  let worstYawRate = 0, worstPitchRate = 0, worstZoomRate = 0, worstRelativePanRate = 0;
  let visible = 0, total = 0, minClearance = Infinity;
  const peaks: Record<string, string> = {};
  // Run the actual follower in both playback directions, including milestone entries.
  for (const direction of [1, -1]) {
    const pos = new THREE.Vector3(), tgt = new THREE.Vector3(), posVelocity = new THREE.Vector3(), tgtVelocity = new THREE.Vector3();
    const first = direction > 0 ? 0 : TOTAL_TIMELINE_STEPS;
    spline.evaluate(stepIndexToYear(first), 0, pos, tgt, options);
    let previousYaw = 0, previousPitch = 0, previousDistance = 0;
    const dt = 1 / 60, duration = TOTAL_TIMELINE_STEPS * PLAYBACK_SECONDS_PER_STEP;
    const previousPosition = pos.clone();
    for (let time = 0; time <= duration; time += dt) {
      const step = direction > 0 ? time / PLAYBACK_SECONDS_PER_STEP : TOTAL_TIMELINE_STEPS - time / PLAYBACK_SECONDS_PER_STEP;
      const year = stepIndexToYear(step);
      spline.evaluate(year, time, position, target, options);
      dampCameraVector(pos, posVelocity, position, dt);
      dampCameraVector(tgt, tgtVelocity, target, dt);
      aim(pos, tgt);
      const forward = tgt.clone().sub(pos).normalize(), yaw = Math.atan2(forward.x, -forward.z), pitch = Math.asin(forward.y);
      const distance = pos.distanceTo(tgt);
      if (time > 0) {
        const yawRate = Math.abs(Math.atan2(Math.sin(yaw - previousYaw), Math.cos(yaw - previousYaw))) / dt;
        const zoomRate = Math.abs(Math.log(distance / previousDistance)) / dt;
        if (yawRate > worstYawRate) peaks.yaw = `${year} step ${step} direction ${direction}`;
        if (zoomRate > worstZoomRate) peaks.zoom = `${year} step ${step} direction ${direction}`;
        if (pos.distanceTo(previousPosition) / (dt * distance) > worstRelativePanRate) peaks.pan = `${year} step ${step} direction ${direction}`;
        worstYawRate = Math.max(worstYawRate, yawRate);
        worstPitchRate = Math.max(worstPitchRate, Math.abs(pitch - previousPitch) / dt);
        worstZoomRate = Math.max(worstZoomRate, Math.abs(Math.log(distance / previousDistance)) / dt);
        worstRelativePanRate = Math.max(worstRelativePanRate, pos.distanceTo(previousPosition) / (dt * distance));
      }
      minClearance = Math.min(minClearance, pos.y - dem.sampleRelativeY(pos.x, pos.z));
      previousYaw = yaw; previousPitch = pitch; previousDistance = distance; previousPosition.copy(pos);
      // Check physical home corners, rather than only target centroids.
      if (Math.round(time / dt) % 6 === 0) for (const home of active(year)) for (const point of homePoints.get(home.b.id)!) {
        total++; if (inView(project(point))) visible++;
      }
    }
  }
  const degrees = THREE.MathUtils.radToDeg;
  assert.ok(degrees(worstYawRate) < 16, `${viewport.name}: turns at ${degrees(worstYawRate)} degrees/s`);
  assert.ok(degrees(worstPitchRate) < 8, `${viewport.name}: tilts at ${degrees(worstPitchRate)} degrees/s`);
  assert.ok(worstZoomRate < 0.5, `${viewport.name}: zooms at ${worstZoomRate}/s`);
  assert.ok(worstRelativePanRate < 0.8, `${viewport.name}: pans at ${worstRelativePanRate} of the view/s`);
  metrics.push({ viewport: viewport.name, activeHomesInView: shown / underway, activeCornerVisibility: visible / total, minClearance,
    worstYawDegreesPerSecond: THREE.MathUtils.radToDeg(worstYawRate),
    worstPitchDegreesPerSecond: THREE.MathUtils.radToDeg(worstPitchRate),
    worstZoomLogRate: worstZoomRate, worstRelativePanRate, peaks: JSON.stringify(peaks) });
}
console.log(JSON.stringify({ milestones: ERA_CHAPTERS.length, projectionChecks, metrics }, null, 2));
