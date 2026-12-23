import * as THREE from "three/webgpu";
import { getConstructionTiming } from "../data/constructionTiming";
import { isOnSharedDrive, SHARED_DRIVES_GRADING } from "../data/sharedDrives";
import { distSqToSegment, primaryResidenceIds } from "../data/spatialLoader";
import type { CanopyRecord, SpatialDataset } from "../types/spatial";
import { buildLotAccessPlan } from "./constructionVehicles";
import { findHomeStyleProfile } from "./homeCatalog";
import { createInstanceBatch } from "./instanceBatch";
import { EXEMPT_LOT, OPEN_FIELDS, developedYear, isInside } from "./landOwners";
import { isPondOrBank } from "./pond";
import { isOnOldDriveOrBarn } from "./preDevelopment";
import { TIMELINE_START_YEAR } from "./timeline";
import { createFoliageTexture, createTreeGeometry } from "./treeGeometry";

/** The county LiDAR survey that measured today's tree heights. */
const SURVEY_YEAR = 2026;

/** Turns the green crowns on the exempt lot pale, to match its ground. */
const EXEMPT_TINT = new THREE.Color(3.4, 1.7, 4.2);

export interface ForestRig {
  group: THREE.Group;
  treeCount: number;
  updateYear: (year: number) => void;
  setVisible: (visible: boolean) => void;
  setZonesVisible: (visible: boolean) => void;
  dispose: () => void;
}

type XZ = [number, number];
type Form = CanopyRecord[7];
type ForestData = Pick<SpatialDataset, "buildings" | "streets" | "dem" | "canopy"> & {
  mask: Pick<SpatialDataset["mask"], "sample">;
};

function within(x: number, z: number, path: XZ[], width: number): boolean {
  for (let i = 1; i < path.length; i++) {
    if (distSqToSegment(x, z, ...path[i - 1], ...path[i]) < width * width) return true;
  }
  return false;
}

function lotClearances({ buildings, streets, dem }: ForestData) {
  const primary = primaryResidenceIds(buildings);
  return buildings.map((b) => {
    const profile = primary.has(b.id) && findHomeStyleProfile(b.streetNumber, b.address);
    const detailed = profile && b.yearBuilt >= 1990;
    const timing = b.isAugustaWoods ? getConstructionTiming(b) : null;
    const finish = timing?.endYear ?? b.yearBuilt;
    const clear = timing?.startYear ?? finish - 1;
    const hero = detailed && b.streetNumber === "7504";
    const access =
      detailed && !hero
        ? buildLotAccessPlan(streets, dem, b.address, b.centroidXZ, b.ring)
        : null;
    const drive = access?.drivewaySpine ?? [];
    const backhoe = access?.backhoeStationXZ ?? null;
    const points = [...b.ring, ...drive, ...(backhoe ? [backhoe] : [])];
    const xs = points.map((p) => p[0]),
      zs = points.map((p) => p[1]);
    return {
      ring: b.ring,
      drive,
      backhoe,
      clear,
      finish,
      hero,
      minX: Math.min(...xs) - 7,
      maxX: Math.max(...xs) + 7,
      minZ: Math.min(...zs) - 7,
      maxZ: Math.max(...zs) + 7,
    };
  });
}

function planTrees(data: ForestData) {
  const lots = lotClearances(data);
  const trees = [];
  for (const [x, z, height06, height, radius, planted, loss, form] of data.canopy) {
    if (isPondOrBank(data.dem, x, z) || isOnOldDriveOrBarn(x, z, planted)) continue;
    if (planted <= 1997 && OPEN_FIELDS.some((ring) => isInside(x, z, ring))) continue;

    const { phase1, phase2, road, exempt } = data.mask.sample(x, z);
    // The model's 2006 cutoff means a stand disappeared by the first laser survey.
    // Only these inferred losses and future roadbeds follow grading. Keep the other crowns.
    let end = loss || Infinity;
    if (loss === 2006 || road > 0.18) {
      const grading = phase1 > 0.5 ? 1999.55 : phase2 > 0.5 ? 2001.05 : developedYear(x, z);
      const alongStreet = (x + 270) / 750;
      end = Math.min(end, grading + THREE.MathUtils.clamp(alongStreet, 0, 1) * 0.38);
      if (grading <= TIMELINE_START_YEAR) continue;
    }

    let start = planted;
    if (isOnSharedDrive(x, z, 1.5)) end = Math.min(end, SHARED_DRIVES_GRADING[0]);
    for (const lot of lots) {
      // 7504 has its own east drive, turnaround and truck staging pad.
      const eastDrive = lot.hero && x >= -108 && x <= -95 && z >= -134 && z <= -82;
      if (!eastDrive && (x < lot.minX || x > lot.maxX || z < lot.minZ || z > lot.maxZ)) continue;
      const drive = eastDrive || within(x, z, lot.drive, 4.5);
      const footprint = isInside(x, z, lot.ring) || within(x, z, lot.ring, 1.8);
      // The excavator works beside the pit, opposite the truck driveway.
      const equipment = lot.backhoe && Math.hypot(x - lot.backhoe[0], z - lot.backhoe[1]) < 3.5;
      if (drive || footprint) end = Math.min(end, lot.clear);
      else if (equipment || within(x, z, lot.ring, 5)) {
        // Planting years are inferred: a January date in the construction year
        // must not make landscaping established inside the equipment work pad.
        // A surviving older tree is stronger evidence than the inferred pad.
        if (loss) end = Math.min(end, lot.clear);
        else if (start >= lot.clear || (equipment && start >= Math.floor(lot.clear))) {
          start = Math.max(start, lot.finish);
        }
      }
    }
    if (end <= start || start >= SURVEY_YEAR) continue;
    // Vary appearance by position only. A change on one parcel cannot recolor the next.
    const seed = Math.sin(x * 71.31 + z * 17.79) * 4713;
    const variation = seed - Math.floor(seed);
    const tint = new THREE.Color().setHSL(
      (form === 2 ? 0.32 : 0.17) + 0.21 * variation,
      0.47,
      0.62 + 0.31 * Math.abs(Math.sin(seed))
    );
    trees.push({
      x,
      y: data.dem.sampleRelativeY(x, z) - 0.12,
      z,
      height06,
      height,
      radius,
      start,
      end,
      form,
      tint,
      exempt: exempt > 0.5,
      angle: seed,
      aspect: 0.84 + 0.28 * variation,
    });
  }
  return trees;
}

type Tree = ReturnType<typeof planTrees>[number];

/** Independent of playback direction. Match each available survey, easing in newly planted saplings. */
function growth(t: Tree, year: number): number {
  if (year < t.start || year >= t.end) return 0;
  const original = t.start === TIMELINE_START_YEAR;
  const duration = t.end - year;
  const clearing = duration < 0.18 ? THREE.MathUtils.smoothstep(duration, 0, 0.18) : 1;
  const planting = original ? 1 : THREE.MathUtils.smoothstep(year - t.start, 0, 0.35);
  const initial = original ? 0.9 : Math.min(0.6, 1.7 / t.height);
  let scale: number;
  if (t.height06 > 0 && t.start < 2006) {
    const mid = t.height06 / t.height;
    scale =
      year <= 2006
        ? THREE.MathUtils.lerp(initial * mid, mid, (year - t.start) / (2006 - t.start))
        : THREE.MathUtils.lerp(mid, 1, (Math.min(year, SURVEY_YEAR) - 2006) / (SURVEY_YEAR - 2006));
  } else {
    scale = THREE.MathUtils.lerp(initial, 1, (Math.min(year, SURVEY_YEAR) - t.start) / (SURVEY_YEAR - t.start));
  }
  return planting * clearing * scale;
}

export function createForestRig(data: ForestData): ForestRig {
  const trees = planTrees(data);
  const group = new THREE.Group();
  group.name = "canopy";
  const foliage = createFoliageTexture();
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: foliage,
    alphaTest: 0.42,
    roughness: 0.95,
  });
  const mobile = typeof window !== "undefined" && window.innerWidth < 820;
  const batches = ([0, 1, 2] as Form[]).map((form) => {
    const members = trees.filter((t) => t.form === form);
    const mesh = createInstanceBatch(createTreeGeometry(form, mobile), material, members.length);
    mesh.castShadow = mesh.receiveShadow = true;
    // A batch spans the entire map and its active members change as the timeline moves.
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(mesh);
    return { mesh, members };
  });

  const transform = new THREE.Object3D();
  let lastYear: number;
  let zonesVisible = true;
  function updateYear(year: number) {
    if (year === lastYear) return;
    lastYear = year;
    const showExempt = zonesVisible && year >= EXEMPT_LOT.from;
    for (const { mesh, members } of batches) {
      let count = 0;
      for (const t of members) {
        const scale = growth(t, year);
        if (scale < 0.001) continue;
        transform.position.set(t.x, t.y, t.z);
        transform.rotation.y = t.angle;
        // Established trees already occupy most of their canopy space at the
        // opening. Let their crown area, rather than diameter, track height.
        const radius = t.radius * (t.start === TIMELINE_START_YEAR ? Math.sqrt(scale) : scale);
        transform.scale.set(radius, t.height * scale, radius * t.aspect);
        transform.updateMatrix();
        mesh.setMatrixAt(count, transform.matrix);
        mesh.setColorAt(count++, showExempt && t.exempt ? EXEMPT_TINT : t.tint);
      }
      mesh.geometry.instanceCount = count;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
  updateYear(TIMELINE_START_YEAR);
  return {
    group,
    treeCount: trees.length,
    updateYear,
    setVisible: (visible) => {
      group.visible = visible;
    },
    setZonesVisible: (visible) => {
      zonesVisible = visible;
      const year = lastYear;
      lastYear = NaN;
      updateYear(year);
    },
    dispose() {
      for (const { mesh } of batches) {
        mesh.geometry.dispose();
        mesh.dispose();
      }
      material.dispose();
      foliage.dispose();
    },
  };
}
