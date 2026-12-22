import * as THREE from "three/webgpu";
import type { SpatialDataset } from "../types/spatial";
import { OPEN_FIELDS, developedYear, isInside } from "./landOwners";
import { isPondOrBank } from "./pond";
import { isOnOldDriveOrBarn } from "./preDevelopment";
import { TIMELINE_START_YEAR } from "./timeline";

interface TreeSlot {
  x: number;
  y: number;
  z: number;
  baseScale: number;
  yaw: number;
  clearYear: number | null; // null = survives to 2026 (ravine & perimeter woods)
  crownTint: THREE.Color;
}

export interface ForestRig {
  group: THREE.Group;
  treeCount: number;
  updateYear: (year: number) => void;
  setVisible: (visible: boolean) => void;
}

// Deterministic Mulberry32 PRNG so tree layout is repeatable across visual checks
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createForestRig(dataset: SpatialDataset): ForestRig {
  const { dem, mask, buildings } = dataset;
  const rng = createRng(43082);
  const isMobile = typeof window !== "undefined" && window.innerWidth < 820;
  const candidateAttempts = isMobile ? 2200 : 3800;

  const halfW = dem.widthMeters / 2 - 6;
  const halfD = dem.depthMeters / 2 - 6;

  // Quick building exclusion circles + driveway approach corridors on Augusta Woods Ct & Ter
  const buildingPads = buildings.map((b) => ({
    x: b.centroidXZ[0],
    z: b.centroidXZ[1],
    rSq: b.isAugustaWoods ? 18.5 * 18.5 : 15 * 15,
    yearBuilt: b.yearBuilt,
    isCtTer:
      b.isAugustaWoods &&
      (b.address.toUpperCase().includes("AUGUSTA WOODS CT") ||
        b.address.toUpperCase().includes("AUGUSTA WOODS TER")),
  }));

  // Collect AW Ct & Ter street points so we can clear driveway corridors from house pad to road
  const awRoadPts: Array<[number, number]> = [];
  for (const feat of dataset.streets.features) {
    if (!feat.geometry) continue;
    const name = String(
      feat.properties.LSN ?? feat.properties.STR_NAME ?? ""
    ).toUpperCase();
    if (!name.includes("AUGUSTA WOODS")) continue;
    const lines =
      feat.geometry.type === "LineString"
        ? [feat.geometry.coordinates as Array<[number, number]>]
        : feat.geometry.type === "MultiLineString"
          ? (feat.geometry.coordinates as Array<Array<[number, number]>>)
          : [];
    for (const line of lines) {
      for (const pt of line) awRoadPts.push(pt);
    }
  }

  const drivewayCorridors: Array<{
    ax: number;
    az: number;
    bx: number;
    bz: number;
    clearYear: number;
  }> = [];
  for (const bp of buildingPads) {
    if (!bp.isCtTer || awRoadPts.length === 0) continue;
    let bestPt = awRoadPts[0];
    let bestD2 = Infinity;
    for (let k = 0; k < awRoadPts.length; k++) {
      const dx = awRoadPts[k][0] - bp.x;
      const dz = awRoadPts[k][1] - bp.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestPt = awRoadPts[k];
      }
    }
    if (bestD2 < 140 * 140) {
      drivewayCorridors.push({
        ax: bp.x,
        az: bp.z,
        bx: bestPt[0],
        bz: bestPt[1],
        clearYear: bp.yearBuilt - 1.15,
      });
    }
  }

  const palette = [
    new THREE.Color(0x2d4e2a),
    new THREE.Color(0x3a5f32),
    new THREE.Color(0x476b37),
    new THREE.Color(0x284326),
    new THREE.Color(0x52733d),
  ];

  const slots: TreeSlot[] = [];

  for (let i = 0; i < candidateAttempts; i++) {
    const x = (rng() * 2 - 1) * halfW;
    const z = (rng() * 2 - 1) * halfD;
    const m = mask.sample(x, z);

    // Avoid spawning directly inside existing road corridors
    if (m.road > 0.32 && m.phase1 < 0.2 && m.phase2 < 0.2) continue;

    // Higher canopy density in lower ravine slopes & unplatted woodlots
    const absElev = dem.sampleAbsoluteElevation(x, z);
    const normElev = (absElev - dem.minElevation) / Math.max(1, dem.reliefMeters);
    const ravineBonus = normElev < 0.45 ? 0.92 : 0.62;
    if (rng() > ravineBonus) continue;

    // Determine clearing timestamp
    let clearYear: number | null = null;

    if (m.phase1 > 0.5) {
      // Phase 1 lots cleared in 1999.6 - 2000.3 (keep ~18% backyard perimeter trees)
      if (m.road > 0.25 || rng() < 0.82) {
        clearYear = 1999.5 + rng() * 0.85;
      }
    } else if (m.phase2 > 0.5) {
      // Phase 2 wooded ridge cleared in 2001.0 - 2001.9 (keep ~28% mature woods along ravine edge)
      if (m.road > 0.25 || rng() < 0.72) {
        clearYear = 2001.0 + rng() * 0.95;
      }
    } else if (m.context > 0.5) {
      // Neighbors' land is cleared as it is developed; Indian Run's was, long before the timeline starts
      if (rng() < 0.65) {
        const developed = developedYear(x, z);
        const spread = rng();
        clearYear = developed > TIMELINE_START_YEAR ? developed - 0.3 + spread * 1.5 : developed - 0.5;
      }
    }

    // Any tree overlapping a future building pad clears right before excavation
    for (let b = 0; b < buildingPads.length; b++) {
      const bp = buildingPads[b];
      const dx = x - bp.x;
      const dz = z - bp.z;
      if (dx * dx + dz * dz < bp.rSq) {
        const padClear = bp.yearBuilt - 1.1;
        clearYear = clearYear === null ? padClear : Math.min(clearYear, padClear);
        break;
      }
    }

    // Keep 7504 Augusta Woods Ter's East driveway & construction staging corridor clear
    if (x >= -108 && x <= -95 && z >= -134 && z <= -82) {
      const driveClear = 2005.0;
      clearYear = clearYear === null ? driveClear : Math.min(clearYear, driveClear);
    }

    // Clear trees along any Augusta Woods Ct / Ter lot driveway corridor before build starts
    for (let c = 0; c < drivewayCorridors.length; c++) {
      const seg = drivewayCorridors[c];
      const vx = seg.bx - seg.ax;
      const vz = seg.bz - seg.az;
      const l2 = vx * vx + vz * vz;
      if (l2 < 1) continue;
      const t = Math.max(0, Math.min(1, ((x - seg.ax) * vx + (z - seg.az) * vz) / l2));
      const dx = x - (seg.ax + t * vx);
      const dz = z - (seg.az + t * vz);
      if (dx * dx + dz * dz < 6.2 * 6.2) {
        clearYear =
          clearYear === null ? seg.clearYear : Math.min(clearYear, seg.clearYear);
        break;
      }
    }

    // Don't spawn trees already cleared before the timeline starts
    if (clearYear !== null && clearYear < TIMELINE_START_YEAR - 0.5) continue;

    const y = dem.sampleRelativeY(x, z);
    const slot: TreeSlot = {
      x,
      y,
      z,
      baseScale: 0.78 + rng() * 0.72,
      yaw: rng() * Math.PI * 2,
      clearYear,
      crownTint: palette[Math.floor(rng() * palette.length)].clone(),
    };
    // Tested after the rng draws, so skipping one tree leaves every other tree where it was
    const isOpen = OPEN_FIELDS.some((field) => isInside(x, z, field));
    if (!isOpen && !isOnOldDriveOrBarn(x, z) && !isPondOrBank(dem, x, z)) slots.push(slot);
  }

  const count = slots.length;

  // Low-poly stylized Ohio hardwood trunk + faceted crown (2 draw calls total!)
  const trunkGeom = new THREE.CylinderGeometry(0.32, 0.52, 4.4, 5);
  trunkGeom.translate(0, 2.2, 0);
  const trunkMat = new THREE.MeshStandardMaterial({
    color: 0x4d3a2c,
    roughness: 0.95,
  });

  const crownGeom = new THREE.DodecahedronGeometry(3.4, 0);
  crownGeom.scale(1.05, 1.18, 1.05);
  crownGeom.translate(0, 6.2, 0);
  const crownMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.02,
  });

  const trunkMesh = new THREE.InstancedMesh(trunkGeom, trunkMat, count);
  const crownMesh = new THREE.InstancedMesh(crownGeom, crownMat, count);
  crownMesh.castShadow = true;
  crownMesh.receiveShadow = true;
  trunkMesh.receiveShadow = true;

  for (let i = 0; i < count; i++) {
    crownMesh.setColorAt(i, slots[i].crownTint);
  }
  if (crownMesh.instanceColor) {
    crownMesh.instanceColor.needsUpdate = true;
  }

  const group = new THREE.Group();
  group.name = "hardwood-canopy";
  group.add(trunkMesh, crownMesh);

  const dummy = new THREE.Object3D();

  const updateYear = (year: number): void => {
    const maturity = 1.0 + Math.max(0, Math.min(1, (year - 1990) / 36)) * 0.14;

    for (let i = 0; i < count; i++) {
      const slot = slots[i];
      let scaleFactor = slot.baseScale * maturity;

      if (slot.clearYear !== null) {
        const dt = year - slot.clearYear;
        if (dt >= 0.45) {
          scaleFactor = 0;
        } else if (dt > 0) {
          const t = 1 - dt / 0.45;
          scaleFactor *= t * t;
        }
      }

      dummy.position.set(slot.x, slot.y - 0.15, slot.z);
      dummy.rotation.set(0, slot.yaw, 0);
      dummy.scale.setScalar(scaleFactor);
      dummy.updateMatrix();
      trunkMesh.setMatrixAt(i, dummy.matrix);
      crownMesh.setMatrixAt(i, dummy.matrix);
    }

    trunkMesh.instanceMatrix.needsUpdate = true;
    crownMesh.instanceMatrix.needsUpdate = true;
  };

  updateYear(TIMELINE_START_YEAR);

  return {
    group,
    treeCount: count,
    updateYear,
    setVisible: (visible: boolean) => {
      group.visible = visible;
    },
  };
}
