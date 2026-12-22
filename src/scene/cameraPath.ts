import * as THREE from "three/webgpu";
import type { DemSampler } from "../types/spatial";
import { TIMELINE_START_YEAR, yearToProgress } from "./timeline";

export interface CameraWaypoint {
  year: number;
  label: string;
  position: [number, number, number];
  target: [number, number, number];
}

/**
 * Continuous chronological drone-flight choreography across Augusta Woods (1984–2026).
 * Every waypoint is anchored to where real GIS construction activity occurs in that year,
 * connected via a C1-continuous non-uniform cubic Hermite spline parameterized over
 * staggered scroll progress so the camera glides smoothly without pausing or snapping.
 */
export const TIMELINE_CAMERA_WAYPOINTS: readonly CameraWaypoint[] = [
  // 1984–1999: Wide sweeping approach over the wooded tract toward the Phase 1 eastern ridge
  {
    year: TIMELINE_START_YEAR,
    label: "Pre-Development Woods Overview",
    position: [85, 330, 515],
    target: [-25, 14, -10],
  },
  {
    year: 1995.5,
    label: "1990s Canopy Sweep Eastward",
    position: [295, 250, 395],
    target: [120, 16, 15],
  },
  {
    year: 1999.25,
    label: "Approaching Phase 1 Clearing",
    position: [435, 175, 255],
    target: [245, 18, 25],
  },

  // 2000–2001: Frasier Rd clearing into Augusta Woods Ct active home builds (4863, 4900, 4882, 4889, 4918, 7482)
  {
    year: 2000.1,
    label: "Augusta Woods Ct First Builds (4863 & 4900)",
    position: [-10, 128, 175],
    target: [-105, 16, 22],
  },
  {
    year: 2001.1,
    label: "Augusta Woods Ct Cul-de-Sac Boom (4882, 4889, 4918)",
    position: [-148, 96, 138],
    target: [-82, 17, 12],
  },
  {
    year: 2001.9,
    label: "Sweeping North Onto Augusta Woods Ter (7482 & 7479)",
    position: [-15, 98, 42],
    target: [-62, 18, -98],
  },

  // 2002–2004: Augusta Woods Terrace & Court multi-stage buildout wave
  {
    year: 2002.8,
    label: "Terrace Cul-de-Sac & Ridge Builds (7475, 7479, 7483, 7566)",
    position: [-115, 108, 30],
    target: [-110, 18, -98],
  },
  {
    year: 2003.6,
    label: "Western Augusta Woods Ter Cluster (7560, 7582, 7601)",
    position: [-335, 98, 22],
    target: [-225, 16, -62],
  },
  {
    year: 2004.5,
    label: "Western Court & Entry Homes (4832, 4907, 7604, 4802, 4858)",
    position: [-290, 96, 135],
    target: [-175, 15, 22],
  },

  // 2005.0–2006.1: Smooth dive along Augusta Woods Ter into a continuous orbiting sweep around 7504
  {
    year: 2005.05,
    label: "Diving In Along Augusta Woods Ter",
    position: [-215, 82, -12],
    target: [-135, 19, -92],
  },
  {
    year: 2005.25,
    label: "7504 Stage 1 · Backhoe & Dump Truck Approach",
    position: [-142, 54, -52],
    target: [-108, 22, -110],
  },
  {
    year: 2005.45,
    label: "7504 Stage 2 · Concrete Mixer Pour (SE View)",
    position: [-68, 42, -88],
    target: [-110, 23, -124],
  },
  {
    year: 2005.65,
    label: "7504 Stage 3 · Open Stick Framing & Trusses (ESE View)",
    position: [-72, 39, -112],
    target: [-114, 26, -128],
  },
  {
    year: 2005.84,
    label: "7504 Stage 4 · Charcoal Roof & Photo Siding (SE Hero View)",
    position: [-92, 37, -86],
    target: [-114, 26, -128],
  },
  {
    year: 2006.04,
    label: "7504 Complete · Sweeping Across South & West Elevations",
    position: [-142, 44, -92],
    target: [-114, 25, -128],
  },

  // 2006–2014: Graceful pull-back & wide cruise across established neighborhood toward NW infill lot
  {
    year: 2007.6,
    label: "Post-Buildout Pull-Back",
    position: [-215, 138, 72],
    target: [-135, 16, -65],
  },
  {
    year: 2011.5,
    label: "Maturing Canopy Westward Glide",
    position: [-365, 162, 18],
    target: [-215, 14, -75],
  },

  // 2014–2015: Smooth push-in & arc around final infill lot (7572 Augusta Woods Ter)
  {
    year: 2014.35,
    label: "7572 Final Infill Approach",
    position: [-382, 84, -18],
    target: [-292, 12, -86],
  },
  {
    year: 2014.85,
    label: "7572 Framing & Roof Sweep",
    position: [-378, 74, -135],
    target: [-292, 12, -86],
  },
  {
    year: 2015.25,
    label: "7572 Completion Pull-Out",
    position: [-345, 92, -185],
    target: [-275, 12, -82],
  },

  // 2016–2026: Grand continuous aerial pull-back & south-facing panorama finale
  {
    year: 2019.0,
    label: "Sweeping South Around Western Woodline",
    position: [-275, 205, 245],
    target: [-75, 16, -25],
  },
  {
    year: 2022.5,
    label: "Rising Panorama Across Augusta Woods",
    position: [-85, 278, 430],
    target: [-35, 16, -15],
  },
  {
    year: 2026.0,
    label: "Present-Day Subdivision Finale",
    position: [95, 315, 485],
    target: [-15, 16, -15],
  },
];

interface SplineKnot {
  u: number;
  pos: THREE.Vector3;
  target: THREE.Vector3;
  posTangent: THREE.Vector3;
  targetTangent: THREE.Vector3;
}

function computeNonUniformTangents(
  us: number[],
  pts: THREE.Vector3[]
): THREE.Vector3[] {
  const n = pts.length;
  const tangents: THREE.Vector3[] = new Array(n);

  for (let i = 0; i < n; i++) {
    if (i === 0) {
      const du = Math.max(1e-5, us[1] - us[0]);
      tangents[i] = pts[1].clone().sub(pts[0]).divideScalar(du);
    } else if (i === n - 1) {
      const du = Math.max(1e-5, us[n - 1] - us[n - 2]);
      tangents[i] = pts[n - 1].clone().sub(pts[n - 2]).divideScalar(du);
    } else {
      const duPrev = Math.max(1e-5, us[i] - us[i - 1]);
      const duNext = Math.max(1e-5, us[i + 1] - us[i]);
      const vPrev = pts[i].clone().sub(pts[i - 1]).divideScalar(duPrev);
      const vNext = pts[i + 1].clone().sub(pts[i]).divideScalar(duNext);

      // Non-uniform Catmull-Rom (3-point Lagrange derivative) for smooth C1 flow without loops
      const wPrev = duNext / (duPrev + duNext);
      const wNext = duPrev / (duPrev + duNext);
      const t = vPrev.multiplyScalar(wPrev).add(vNext.multiplyScalar(wNext));

      // Gentle tangent cap relative to adjacent chords prevents overshoot on rapid dive-ins
      const minSlope = Math.min(
        pts[i].distanceTo(pts[i - 1]) / duPrev,
        pts[i + 1].distanceTo(pts[i]) / duNext
      );
      const maxMag = Math.max(1e-3, minSlope * 2.2);
      if (t.length() > maxMag) {
        t.setLength(maxMag);
      }
      tangents[i] = t;
    }
  }

  return tangents;
}

function evalHermite(
  p0: THREE.Vector3,
  m0: THREE.Vector3,
  p1: THREE.Vector3,
  m1: THREE.Vector3,
  du: number,
  s: number,
  out: THREE.Vector3
): THREE.Vector3 {
  const s2 = s * s;
  const s3 = s2 * s;
  const h00 = 2 * s3 - 3 * s2 + 1;
  const h10 = s3 - 2 * s2 + s;
  const h01 = -2 * s3 + 3 * s2;
  const h11 = s3 - s2;

  out.set(
    h00 * p0.x + h10 * m0.x * du + h01 * p1.x + h11 * m1.x * du,
    h00 * p0.y + h10 * m0.y * du + h01 * p1.y + h11 * m1.y * du,
    h00 * p0.z + h10 * m0.z * du + h01 * p1.z + h11 * m1.z * du
  );
  return out;
}

export interface TimelineCameraSpline {
  evaluate: (
    year: number,
    elapsedSec: number,
    outPos: THREE.Vector3,
    outTarget: THREE.Vector3
  ) => void;
  evaluate7504Orbit: (
    elapsedSec: number,
    buildProgress01: number,
    outPos: THREE.Vector3,
    outTarget: THREE.Vector3
  ) => void;
}

export function createTimelineCameraSpline(
  dem?: DemSampler
): TimelineCameraSpline {
  const us = TIMELINE_CAMERA_WAYPOINTS.map((w) => yearToProgress(w.year));
  const posList = TIMELINE_CAMERA_WAYPOINTS.map(
    (w) => new THREE.Vector3(...w.position)
  );
  const tgtList = TIMELINE_CAMERA_WAYPOINTS.map(
    (w) => new THREE.Vector3(...w.target)
  );

  const posTangents = computeNonUniformTangents(us, posList);
  const tgtTangents = computeNonUniformTangents(us, tgtList);

  const knots: SplineKnot[] = TIMELINE_CAMERA_WAYPOINTS.map((_, i) => ({
    u: us[i],
    pos: posList[i],
    target: tgtList[i],
    posTangent: posTangents[i],
    targetTangent: tgtTangents[i],
  }));

  const tangentDir = new THREE.Vector3();
  const rightVec = new THREE.Vector3();
  const upAxis = new THREE.Vector3(0, 1, 0);

  const clampAboveTerrain = (pos: THREE.Vector3) => {
    if (!dem) return;
    const minGroundY = dem.sampleRelativeY(pos.x, pos.z) + 12;
    if (pos.y < minGroundY) {
      pos.y = minGroundY;
    }
  };

  const evaluate = (
    year: number,
    elapsedSec: number,
    outPos: THREE.Vector3,
    outTarget: THREE.Vector3
  ): void => {
    const u = Math.max(0, Math.min(1, yearToProgress(year)));

    let idx = 0;
    for (let i = 0; i < knots.length - 1; i++) {
      if (u >= knots[i].u) idx = i;
    }
    const k0 = knots[idx];
    const k1 = knots[Math.min(knots.length - 1, idx + 1)];
    const du = Math.max(1e-5, k1.u - k0.u);
    const s = Math.max(0, Math.min(1, (u - k0.u) / du));

    evalHermite(k0.pos, k0.posTangent, k1.pos, k1.posTangent, du, s, outPos);
    evalHermite(
      k0.target,
      k0.targetTangent,
      k1.target,
      k1.targetTangent,
      du,
      s,
      outTarget
    );

    // Subtle organic aerial drone drift so the camera never feels statically frozen even between scroll steps
    tangentDir.copy(outTarget).sub(outPos);
    const dist = tangentDir.length();
    if (dist > 1) {
      tangentDir.divideScalar(dist);
      rightVec.crossVectors(tangentDir, upAxis).normalize();
      const driftScale = Math.min(4.2, dist * 0.032);
      const swayX = Math.sin(elapsedSec * 0.28) * driftScale;
      const swayY = Math.cos(elapsedSec * 0.21) * driftScale * 0.34;
      outPos.addScaledVector(rightVec, swayX);
      outPos.y += swayY;
    }

    clampAboveTerrain(outPos);
  };

  const evaluate7504Orbit = (
    elapsedSec: number,
    buildProgress01: number,
    outPos: THREE.Vector3,
    outTarget: THREE.Vector3
  ): void => {
    // Continuous scenic arc around 7504 Augusta Woods Ter (centroid -114.3, 21.6, -129.9),
    // smoothly driven by BOTH construction progress and gentle live orbital flow
    const cx = -114.0;
    const cy = 25.0;
    const cz = -126.5;

    // Sweeps continuously from ESE -> SE -> S -> SW -> back so South/East/West elevations & driveway stay alive
    const angle =
      0.55 +
      buildProgress01 * 1.45 +
      Math.sin(elapsedSec * 0.16) * 0.58;
    const radius = 56 + Math.cos(elapsedSec * 0.11) * 7.5;
    const height = 40 + Math.sin(elapsedSec * 0.14) * 5.0;

    outPos.set(
      cx + Math.cos(angle) * radius,
      height,
      cz + Math.sin(angle) * radius
    );
    outTarget.set(cx, cy, cz);
    clampAboveTerrain(outPos);
  };

  return { evaluate, evaluate7504Orbit };
}
