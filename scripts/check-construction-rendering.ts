// Runtime integration: bun scripts/check-construction-rendering.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "three/webgpu";
import {
  constructionDateToYear,
  constructionYearAtProgress,
  getConstructionTiming,
} from "../src/data/constructionTiming";
import {
  createDemSampler,
  joinBuildingsWithParcelsAndAddresses,
  trimToRoadside,
} from "../src/data/spatialLoader";
import { createGisLayersRig, type GisUpdateResult } from "../src/scene/gisLayers";
import { SHARED_DRIVES, SHARED_DRIVES_GRADING, SHARED_DRIVES_RECORDED,
  sharedDriveApproach } from "../src/data/sharedDrives";
import { buildLotAccessPlan } from "../src/scene/constructionVehicles";
import type { JoinedBuilding, SpatialDataset } from "../src/types/spatial";

// Only texture painting is stubbed. Three.js geometry, GIS joins, terrain sampling,
// construction rigs, fleet animation, visibility and returned states all run normally.
// Empty elevation entries prevent image/network loading; pixels are not under test.
let canvasCount = 0;
const fakeDocument = {
  createElement(tag: string) {
    assert.equal(tag, "canvas", `unexpected DOM dependency: ${tag}`);
    canvasCount++;
    return {
      width: 0,
      height: 0,
      getContext(type: string) {
        assert.equal(type, "2d");
        return {
          fillStyle: "", strokeStyle: "", font: "", textAlign: "", textBaseline: "", lineWidth: 1,
          clearRect() {}, fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {},
          quadraticCurveTo() {}, closePath() {}, fill() {}, stroke() {}, fillText() {},
          getImageData(_x: number, _y: number, width: number, height: number) {
            return { width, height, data: new Uint8ClampedArray(width * height * 4) };
          },
          putImageData() {},
        };
      },
    };
  },
};
Object.defineProperty(globalThis, "document", { configurable: true, value: fakeDocument });
const previousFetch = globalThis.fetch;
globalThis.fetch = (() => { throw new Error("construction rendering check must stay offline"); }) as typeof fetch;

const load = (file: string) => JSON.parse(readFileSync(new URL(`../data/processed/${file}`, import.meta.url), "utf8"));
const manifest = load("subdivision-manifest.json");
const heights = readFileSync(new URL("../data/processed/dem_heightmap_f32.bin", import.meta.url));
const dem = createDemSampler(manifest, new Float32Array(heights.buffer, heights.byteOffset, heights.length / 4));
const parcels = load("parcels_meters.geojson");
const streets = load("streets_meters.geojson");
const subdivisions = load("subdivisions_meters.geojson");
trimToRoadside(subdivisions, streets);
const buildings = joinBuildingsWithParcelsAndAddresses(
  load("buildings_meters.geojson"), parcels, load("addresses_meters.geojson"), dem, {}
);
const dataset: SpatialDataset = {
  manifest, dem, parcels, streets, subdivisions, buildings,
  canopy: [], developmentZones: [], streetLabels: [],
  augustaWoodsBuiltTotal: 44,
  elevations: { entries: [], byStreetNumber: new Map() },
  // GIS layers do not sample the landcover mask. Keep its required shape explicit.
  mask: {
    width: 1, height: 1, data: new Uint8Array(4), zoneColorData: new Uint8Array(4),
    paintOwners: () => false,
    sample: () => ({ phase1: 0, phase2: 0, road: 0, context: 0, exempt: 0 }),
  },
};
const addresses = ["7504 AUGUSTA WOODS TER", "4863 AUGUSTA WOODS CT", "7582 FRASIER RD", "7572 AUGUSTA WOODS TER"];
const homes = addresses.map(address => {
  const matches = buildings.filter(b => b.address === address);
  assert.equal(matches.length, 1, `${address}: fixture needs the actual single residence footprint`);
  assert.ok(matches[0].ring.length > 10, `${address}: retain measured complex GIS footprint`);
  return matches[0];
});
const [pilot, court, frasier, infill] = homes;
const rig = createGisLayersRig({ ...dataset, buildings: homes, augustaWoodsBuiltTotal: 4 });
const fullRig = createGisLayersRig(dataset);
// Drain the empty-photo canvas tasks before running/disposal so failures cannot hide
// in an unawaited asynchronous facade initialization.
await new Promise<void>(resolve => setTimeout(resolve, 0));

const failures: string[] = [];
let checks = 0;
const check = (name: string, run: () => void) => {
  checks++;
  try { run(); }
  catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
};
const at = constructionDateToYear;
const near = (actual: number, expected: number, message: string) =>
  assert.ok(Math.abs(actual - expected) < 1e-8, `${message}: ${actual} != ${expected}`);
const visible = (object: THREE.Object3D): boolean => {
  for (let current: THREE.Object3D | null = object; current; current = current.parent) {
    if (!current.visible) return false;
  }
  return true;
};
const named = (name: string) => {
  const object = rig.group.getObjectByName(name);
  assert.ok(object, `actual rig object ${name}`);
  return object;
};
const pickables = (home: JoinedBuilding) => rig.buildingPickables.filter(object => object.userData.building?.id === home.id);
const visiblePickables = (home: JoinedBuilding) => pickables(home).filter(visible);
const excavation = (state: GisUpdateResult, home: JoinedBuilding) => state.excavationStates.find(e => e.id === home.id);
const snapshot = (year: number) => {
  const state = rig.updateYear(year, 12);
  rig.group.updateMatrixWorld(true);
  return state;
};
const standardMeshes = pickables(frasier) as THREE.Mesh<THREE.ExtrudeGeometry, THREE.MeshStandardMaterial>[];
assert.equal(standardMeshes.length, 2, "Frasier must exercise standard GIS wall/roof meshes");
const [frasierWall, frasierRoof] = standardMeshes;
assert.equal(frasierWall.geometry.type, "ExtrudeGeometry");
const frasierPad = frasierWall.parent!.children[0];
const frasierSiding = frasierWall.material.color.clone();

check("4863 stays hidden until June 23, 2000 and counts only at June 18, 2001 approval", () => {
  let state = snapshot(at("2000-06-22"));
  assert.equal(state.augustaWoodsBuiltCount, 0);
  assert.equal(named("aw-home-4863").visible, false);
  assert.equal(visiblePickables(court).length, 0);
  assert.equal(excavation(state, court), undefined);
  state = snapshot(at("2000-06-24"));
  assert.equal(named("aw-home-4863").visible, true);
  assert.ok(state.activeBuilds.some(b => b.address === court.address));
  assert.equal(state.augustaWoodsBuiltCount, 0);
  state = snapshot(at("2001-06-17"));
  assert.equal(state.augustaWoodsBuiltCount, 0, "Auditor 2000 cannot complete this home early");
  state = snapshot(at("2001-06-18"));
  assert.equal(state.augustaWoodsBuiltCount, 1);
  assert.ok(visiblePickables(court).length > 0);
  assert.ok(!state.activeBuilds.some(b => b.address === court.address));
  assert.equal(excavation(state, court), undefined);
});

check("Frasier pad, walls, roof and count follow its January 5 permit / September 6 approval", () => {
  const timing = getConstructionTiming(frasier);
  assert.equal(timing.startDate, "2001-01-05");
  assert.equal(timing.endDate, "2001-09-06");
  snapshot(at("2001-01-04"));
  assert.equal(visible(frasierPad), false);
  assert.equal(visiblePickables(frasier).length, 0);
  let state = snapshot(at("2001-01-06"));
  assert.equal(state.augustaWoodsBuiltCount, 0);
  assert.equal(visible(frasierPad), true);
  assert.equal(visible(frasierWall), false);
  assert.equal(visible(frasierRoof), false);
  snapshot(constructionYearAtProgress(0.5, timing));
  assert.equal(visible(frasierWall), true);
  assert.equal(visible(frasierRoof), false);
  snapshot(constructionYearAtProgress(0.75, timing));
  assert.equal(visible(frasierRoof), true);
  assert.ok(frasierRoof.scale.y > 0 && frasierRoof.scale.y < 1, "roof rises during roof stage");
  state = snapshot(at("2001-09-05"));
  assert.equal(state.augustaWoodsBuiltCount, 1, "only 4863 is complete before Frasier approval");
  state = snapshot(at("2001-09-06"));
  assert.equal(state.augustaWoodsBuiltCount, 2);
  near(frasierRoof.scale.y, 1, "completed roof scale");
  frasierWall.material.color.toArray().forEach((channel, i) =>
    near(channel, frasierSiding.toArray()[i], "finished predominant siding color"));
});

check("7504 remains unbuilt before December 8, 2005 and incomplete on January 1, 2006", () => {
  let state = snapshot(at("2005-12-07"));
  assert.equal(state.augustaWoodsBuiltCount, 2);
  assert.equal(state.pilotStage?.active, false);
  assert.equal(state.pilotStage?.completed, false);
  assert.equal(visiblePickables(pilot).length, 0);
  assert.equal(named("pilot-7504-vehicles").visible, false);
  assert.equal(excavation(state, pilot), undefined);
  state = snapshot(at("2006-01-01"));
  assert.equal(state.augustaWoodsBuiltCount, 2);
  assert.equal(state.pilotStage?.active, true);
  assert.equal(state.pilotStage?.completed, false);
  assert.ok(state.pilotStage!.progress > 0 && state.pilotStage!.progress < 0.36);
  assert.ok(excavation(state, pilot)!.pitOpen01 > 0);
  assert.equal(visible(named("finished-shingled-roof-7504")), false);
  assert.equal(visible(named("finished-exterior-siding-7504")), false);
});

check("February 1 foundation observation reaches actual visible concrete, with excavation still open", () => {
  const state = snapshot(at("2006-02-01"));
  near(state.pilotStage!.progress, 0.36, "recorded foundation anchor");
  assert.equal(state.augustaWoodsBuiltCount, 2);
  assert.equal(visible(named("poured-concrete-basement")), true);
  assert.equal(visible(named("basement-excavation-pit")), true);
  assert.ok(excavation(state, pilot)!.pitOpen01 > 0.99);
  assert.ok(excavation(state, pilot)!.lotDisturbed01 > 0.99);
  assert.ok(named("poured-concrete-basement").children.some(child => child.visible && child.scale.y > 0.9));
});

check("7504 completed count changes on October 12, not the earlier site inspection", () => {
  let state = snapshot(at("2006-10-10"));
  assert.equal(state.augustaWoodsBuiltCount, 2);
  assert.equal(state.pilotStage?.completed, false);
  state = snapshot(at("2006-10-12"));
  assert.equal(state.augustaWoodsBuiltCount, 3);
  assert.equal(state.pilotStage?.completed, true);
  near(state.pilotStage!.progress, 1, "final certificate anchor");
  assert.equal(visible(named("finished-shingled-roof-7504")), true);
  assert.equal(visible(named("finished-exterior-siding-7504")), true);
  assert.equal(visible(named("basement-excavation-pit")), false);
  assert.equal(excavation(state, pilot), undefined);
});

check("7572 is hidden before its August 2015 permit and completes only at the estimated endpoint", () => {
  const timing = getConstructionTiming(infill);
  assert.equal(timing.startDate, "2015-08-11");
  assert.equal(timing.endEstimated, true);
  for (const date of ["2014-12-31", "2015-01-01", "2015-08-01", "2015-08-10"]) {
    const state = snapshot(at(date));
    assert.equal(state.augustaWoodsBuiltCount, 3, date);
    assert.equal(named("aw-home-7572").visible, false, date);
    assert.equal(visiblePickables(infill).length, 0, date);
    assert.equal(excavation(state, infill), undefined, date);
  }
  let state = snapshot(at("2015-08-12"));
  assert.equal(named("aw-home-7572").visible, true);
  assert.ok(state.activeBuilds.some(b => b.address === infill.address));
  state = snapshot(timing.endYear - 1 / 366);
  assert.equal(state.augustaWoodsBuiltCount, 3);
  state = snapshot(timing.endYear + 1 / 366);
  assert.equal(state.augustaWoodsBuiltCount, 4);
  assert.ok(visiblePickables(infill).length > 0);
  assert.equal(excavation(state, infill), undefined);
});

check("Backward scrubbing restores foundation then clears all four homes, excavation and trucks", () => {
  snapshot(2026);
  const state = snapshot(at("2006-02-01"));
  assert.equal(state.augustaWoodsBuiltCount, 2);
  near(state.pilotStage!.progress, 0.36, "foundation progress after backward scrub");
  assert.equal(visible(named("poured-concrete-basement")), true);
  assert.equal(visible(named("finished-shingled-roof-7504")), false);
  const before = snapshot(at("2000-06-22"));
  assert.equal(before.augustaWoodsBuiltCount, 0);
  assert.equal(before.activeBuilds.length, 0);
  assert.equal(before.excavationStates.length, 0);
  homes.forEach(home => assert.equal(visiblePickables(home).length, 0, home.address));
  assert.equal(visible(frasierPad), false);
  assert.equal(named("pilot-7504-vehicles").visible, false);
  const fleet = named("shared-construction-fleet");
  let visibleFleetMeshes = 0;
  fleet.traverse(object => { if ((object as THREE.Mesh).isMesh && visible(object)) visibleFleetMeshes++; });
  assert.equal(visibleFleetMeshes, 0, "pooled trucks/crews cannot linger from later builds");
  const live = rig.updateLiveBuilds(at("2000-06-22"), 30);
  assert.equal(live.augustaWoodsBuiltCount, 0);
  assert.equal(live.excavationStates.length, 0);
  assert.equal(snapshot(2026).augustaWoodsBuiltCount, 4, "forward scrub restores completion");
});

check("Full GIS inventory counts 44 residential parcels while preserving every measured footprint", () => {
  const residential = new Set(buildings.filter(b => b.isAugustaWoods).map(b => b.parcelNo));
  assert.equal(residential.size, 44);
  const state = fullRig.updateYear(2026, 12);
  assert.equal(state.augustaWoodsBuiltCount, residential.size, "outbuildings must not inflate completed homes");
  const renderedIds = new Set(fullRig.buildingPickables.map(object => object.userData.building?.id));
  for (const building of buildings) assert.ok(renderedIds.has(building.id), `footprint ${building.id} remains rendered`);
  assert.equal(state.excavationStates.length, 0);
  assert.equal(state.activeBuilds.length, 0);
  const beforeSubdivision = fullRig.updateYear(1984, 12);
  assert.equal(beforeSubdivision.augustaWoodsBuiltCount, 0, "full inventory resets before any house existed");
  assert.equal(beforeSubdivision.excavationStates.length, 0);
  assert.equal(fullRig.updateLiveBuilds(1984, 30).augustaWoodsBuiltCount, 0);
  assert.equal(fullRig.updateYear(2026, 12).augustaWoodsBuiltCount, 44, "forward scrub restores unique home count");
  assert.equal(fullRig.updateLiveBuilds(2026, 30).augustaWoodsBuiltCount, 44);
});

check("Private drives follow terrain, their grading window, backward scrubs and Streets visibility", () => {
  const [start, finish] = SHARED_DRIVES_GRADING;
  for (const drive of SHARED_DRIVES) {
    const mesh = named(drive.id) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
    const positions = mesh.geometry.getAttribute("position");
    assert.ok(positions.count > 30, `${drive.id}: terrain-following surface`);
    for (let i = 0; i < positions.count; i++) {
      const x = positions.getX(i), z = positions.getZ(i);
      assert.ok(Math.abs(positions.getY(i) - dem.sampleRelativeY(x, z) - 0.3) < 0.0001,
        `${drive.id}: surface follows the DEM without clipping`);
    }
    snapshot(1984);
    assert.equal(visible(mesh), false);
    snapshot(start);
    assert.equal(visible(mesh), false);
    snapshot((start + finish) / 2);
    near(mesh.material.opacity, 0.5, "estimated grading transition");
    snapshot(SHARED_DRIVES_RECORDED);
    assert.equal(visible(mesh), true);
    near(mesh.material.opacity, 1, "both drives present by plat recording");
    rig.setLayerVisibility("streets", false);
    assert.equal(visible(mesh), false);
    rig.setLayerVisibility("streets", true);
    assert.equal(visible(mesh), true);
    snapshot(2026);
    snapshot(1997);
    assert.equal(visible(mesh), false, "rewinding restores the pre-drive landscape");
  }
});

check("All six common-drive homes route trucks along the shared track before their lot turn", () => {
  for (const drive of SHARED_DRIVES) for (const address of drive.addresses) {
    const home = buildings.find(b => b.address === address);
    assert.ok(home, address);
    const access = buildLotAccessPlan(streets, dem, address, home.centroidXZ, home.ring);
    const approach = sharedDriveApproach(drive, home.centroidXZ);
    let cursor = 0;
    for (const [x, z] of approach) {
      const index = access.path.points.findIndex((p, i) => i >= cursor && Math.hypot(p[0] - x, p[1] - z) < 0.26);
      assert.ok(index >= 0, `${address}: shared approach visited in order`);
      cursor = index;
    }
    assert.deepEqual(access.drivewaySpine[0], approach[approach.length - 1],
      `${address}: individual driveway starts at the shared drive`);
    for (let d = 0; d <= access.path.totalLength; d += 3) {
      const pose = access.path.samplePose(d);
      assert.ok(Object.values(pose).every(Number.isFinite), `${address}: finite terrain pose`);
      near(pose.y, dem.sampleRelativeY(pose.x, pose.z), "truck height follows terrain");
    }
  }
});

rig.dispose();
fullRig.dispose();
globalThis.fetch = previousFetch;
assert.ok(canvasCount > 0, "real texture creation paths ran");
if (failures.length) {
  console.error(failures.join("\n\n"));
  throw new Error(`${failures.length} of ${checks} construction rendering checks failed`);
}
console.log(`Construction rendering ok: ${checks} runtime checks, ${buildings.length} measured footprints, 44 residential parcels`);
