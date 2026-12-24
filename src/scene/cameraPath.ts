import * as THREE from "three/webgpu";
import { constructionYearAtProgress, timingForAddress } from "../data/constructionTiming";
import type { DemSampler, JoinedBuilding } from "../types/spatial";
import { createCameraFraming, type CameraViewport } from "./cameraFraming";
import {
  MAIN_BUILDOUT_END,
  MAIN_BUILDOUT_START,
  TIMELINE_END_YEAR,
  TIMELINE_START_YEAR,
  TOTAL_TIMELINE_STEPS,
  TWO_WEEKS_YEARS,
  stepIndexToYear,
  yearToStepIndexFloat,
  yearToProgress,
} from "./timeline";

export interface CameraWaypoint {
  year: number;
  label: string;
  position: [number, number, number];
  target: [number, number, number];
}

const heroTiming = timingForAddress("7504 AUGUSTA WOODS TER", 2006);
const infillTiming = timingForAddress("7572 AUGUSTA WOODS TER", 2015);
const yearDuringBuild = (address: string, yearBuilt: number, progress: number) =>
  constructionYearAtProgress(progress, timingForAddress(address, yearBuilt));

/**
 * Continuous chronological drone-flight choreography across Augusta Woods (1984–2027).
 * Every waypoint is anchored to where real GIS construction activity occurs in that year,
 * connected via a C1-continuous non-uniform cubic Hermite spline parameterized over
 * staggered scroll progress so the camera glides smoothly without pausing or snapping.
 */
export const TIMELINE_CAMERA_WAYPOINTS: readonly CameraWaypoint[] = [
  // Wide sweeping approach over the wooded tract before the first house permits.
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
    year: MAIN_BUILDOUT_START - TWO_WEEKS_YEARS,
    label: "Approaching Phase 1 Home Construction",
    position: [435, 175, 255],
    target: [245, 18, 25],
  },

  // Representative recorded homes anchor the Court and Terrace buildout sweeps.
  {
    year: yearDuringBuild("4863 AUGUSTA WOODS CT", 2000, 0.5),
    label: "Augusta Woods Ct First Builds (4863 & 4900)",
    position: [-10, 128, 175],
    target: [-105, 16, 22],
  },
  {
    year: yearDuringBuild("4882 AUGUSTA WOODS CT", 2001, 0.5),
    label: "Augusta Woods Ct Cul-de-Sac Boom (4882, 4889, 4918)",
    position: [-148, 96, 138],
    target: [-82, 17, 12],
  },
  {
    year: yearDuringBuild("7482 AUGUSTA WOODS TER", 2001, 0.6),
    label: "Sweeping North Onto Augusta Woods Ter (7482 & 7479)",
    position: [-100, 98, 45],
    target: [-62, 18, -98],
  },

  // Terrace and western Court construction continue through their recorded windows.
  {
    year: yearDuringBuild("7483 AUGUSTA WOODS TER", 2003, 0.5),
    label: "Terrace Cul-de-Sac & Ridge Builds (7475, 7479, 7483, 7566)",
    position: [-174, 108, 13],
    target: [-110, 18, -98],
  },
  {
    year: yearDuringBuild("7601 AUGUSTA WOODS TER", 2003, 0.55),
    label: "Western Augusta Woods Ter Cluster (7560, 7582, 7601)",
    position: [-335, 98, 22],
    target: [-225, 16, -62],
  },
  {
    year: yearDuringBuild("4832 AUGUSTA WOODS CT", 2004, 0.45),
    label: "Western Court & Entry Homes (4832, 4907, 7604, 4802, 4858)",
    position: [-189, 96, 182],
    target: [-175, 15, 22],
  },

  // Dive into 7504's observed foundation and finishing chronology, with interpolated
  // middle stages. The inverse timing map keeps this orbit aligned with the house.
  {
    year: heroTiming.startYear - 3 * TWO_WEEKS_YEARS,
    label: "Diving In Along Augusta Woods Ter",
    position: [-60, 82, -34],
    target: [-114, 26, -128],
  },
  {
    year: constructionYearAtProgress(0.05, heroTiming),
    label: "7504 Stage 1 · Backhoe & Dump Truck Approach",
    position: [-74, 54, -84],
    target: [-114, 26, -128],
  },
  {
    year: constructionYearAtProgress(0.25, heroTiming),
    label: "7504 Stage 2 · Concrete Mixer Pour (SE View)",
    position: [-73, 54, -87],
    target: [-114, 26, -128],
  },
  {
    year: constructionYearAtProgress(0.53, heroTiming),
    label: "7504 Stage 3 · Open Stick Framing & Trusses (ESE View)",
    position: [-83, 50, -78],
    target: [-114, 26, -128],
  },
  {
    year: constructionYearAtProgress(0.82, heroTiming),
    label: "7504 Stage 4 · Charcoal Roof & Photo Siding (SE Hero View)",
    position: [-110, 47, -68],
    target: [-114, 26, -128],
  },
  {
    year: constructionYearAtProgress(1, heroTiming),
    label: "7504 Zoning Compliance · South & West Elevations",
    position: [-134, 51, -72],
    target: [-114, 26, -128],
  },

  // Pull back after main buildout and cruise toward the northwest infill lot.
  {
    year: MAIN_BUILDOUT_END + 2.3,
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

  // Final infill follows the 2015 permit; its finish stays explicitly estimated
  // until a temporary/final original-house completion record becomes available.
  {
    year: constructionYearAtProgress(0.05, infillTiming),
    label: "7572 Final Infill Approach",
    position: [-382, 84, -18],
    target: [-292, 12, -86],
  },
  {
    year: constructionYearAtProgress(0.55, infillTiming),
    label: "7572 Framing & Roof Sweep",
    position: [-390, 74, -86],
    target: [-292, 12, -86],
  },
  {
    year: constructionYearAtProgress(1, infillTiming),
    label: infillTiming.endEstimated
      ? "7572 Estimated Finish Pull-Out"
      : "7572 Zoning Compliance Pull-Out",
    position: [-393, 92, -125],
    target: [-275, 12, -82],
  },

  // 2016–2027: Grand continuous aerial pull-back & south-facing panorama finale
  {
    year: 2019.0,
    label: "Continuing Around the Established Neighborhood",
    position: [-392, 205, 31],
    target: [-75, 16, -25],
  },
  {
    year: 2022.5,
    label: "Rising West-Side Panorama Across Augusta Woods",
    position: [-332, 278, 409],
    target: [-35, 16, -15],
  },
  {
    year: TIMELINE_END_YEAR,
    label: "Present-Day Subdivision Finale",
    position: [95, 315, 485],
    target: [-15, 16, -15],
  },
];

interface SplineKnot {
  u: number;
  orbit: THREE.Vector3;
  target: THREE.Vector3;
  orbitTangent: THREE.Vector3;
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

/** A null cardYear keeps the visible card, including when a second click interrupts the flight. */
export type MilestoneFlight = (
  elapsedSec: number, outPos: THREE.Vector3, outTarget: THREE.Vector3, viewport: CameraViewport
) => { year: number; cardYear: number | null };

export interface TimelineCameraSpline {
  evaluate: (
    year: number,
    elapsedSec: number,
    outPos: THREE.Vector3,
    outTarget: THREE.Vector3,
    viewport?: CameraViewport
  ) => void;
  createMilestoneFlight: (
    fromYear: number, toYear: number, startTime: number, fromPos: THREE.Vector3, fromTarget: THREE.Vector3
  ) => MilestoneFlight;
}

export function createTimelineCameraSpline(
  dem?: DemSampler,
  buildings: readonly JoinedBuilding[] = []
): TimelineCameraSpline {
  const frameSubjects = createCameraFraming(dem, buildings);
  const us = TIMELINE_CAMERA_WAYPOINTS.map((w) => yearToProgress(w.year));
  // Unwrapped bearing, pitch and log distance avoid taking a chord through the
  // subject during a wide turn, which otherwise produces a sharp yaw/zoom spike.
  let previousBearing = 0;
  const orbitList = TIMELINE_CAMERA_WAYPOINTS.map((w, i) => {
    const offset = new THREE.Vector3(...w.position).sub(new THREE.Vector3(...w.target));
    let bearing = Math.atan2(offset.x, offset.z);
    if (i) bearing = previousBearing + Math.atan2(Math.sin(bearing - previousBearing), Math.cos(bearing - previousBearing));
    previousBearing = bearing;
    return new THREE.Vector3(bearing, Math.atan2(offset.y, Math.hypot(offset.x, offset.z)), Math.log(offset.length()));
  });
  const tgtList = TIMELINE_CAMERA_WAYPOINTS.map(
    (w) => new THREE.Vector3(...w.target)
  );

  const orbitTangents = computeNonUniformTangents(us, orbitList);
  const tgtTangents = computeNonUniformTangents(us, tgtList);

  const knots: SplineKnot[] = TIMELINE_CAMERA_WAYPOINTS.map((_, i) => ({
    u: us[i],
    orbit: orbitList[i],
    target: tgtList[i],
    orbitTangent: orbitTangents[i],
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

  const evaluateFramed = (
    year: number,
    outPos: THREE.Vector3,
    outTarget: THREE.Vector3,
    viewport: CameraViewport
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

    evalHermite(k0.orbit, k0.orbitTangent, k1.orbit, k1.orbitTangent, du, s, outPos);
    evalHermite(
      k0.target,
      k0.targetTangent,
      k1.target,
      k1.targetTangent,
      du,
      s,
      outTarget
    );

    const pitch = outPos.y, radius = Math.exp(outPos.z);
    // On an upright phone, look along the neighborhood's long axis from the east, so wide
    // shots fill the height of the screen.
    const bearing = viewport.aspect < 1 ? 1.65 + outPos.x * 0.25 : outPos.x;
    outPos.set(Math.sin(bearing) * Math.cos(pitch), Math.sin(pitch), Math.cos(bearing) * Math.cos(pitch))
      .multiplyScalar(radius).add(outTarget);

    frameSubjects(year, viewport, outPos, outTarget);
  };

  // Averaging the framed path over neighboring scroll steps rounds off every pan, turn
  // and zoom, and depends only on the scroll position, so scrubbing back retraces it.
  const SAMPLES_PER_STEP = 4, SMOOTHING_STEPS = 1.4;
  // Per scroll step: log distance, and target travel as a share of viewing distance.
  const MAX_ZOOM_PER_STEP = 0.24, MAX_PAN_PER_STEP = 0.25;
  const paths = new Map<string, Float64Array>();
  const samplePos = new THREE.Vector3(), sampleTarget = new THREE.Vector3();
  const framedPath = (viewport: CameraViewport): Float64Array => {
    const key = `${viewport.aspect}|${viewport.width}|${viewport.verticalFov}|${viewport.compact}`;
    let path = paths.get(key);
    if (path) return path;
    path = new Float64Array((TOTAL_TIMELINE_STEPS * SAMPLES_PER_STEP + 1) * 6);
    let bearing = 0;
    for (let i = 0; i < path.length / 6; i++) {
      evaluateFramed(stepIndexToYear(i / SAMPLES_PER_STEP), samplePos, sampleTarget, viewport);
      samplePos.sub(sampleTarget);
      const turn = Math.atan2(samplePos.x, samplePos.z) - bearing;
      bearing += Math.atan2(Math.sin(turn), Math.cos(turn));
      path.set([bearing, Math.atan2(samplePos.y, Math.hypot(samplePos.x, samplePos.z)),
        Math.log(samplePos.length()), ...sampleTarget.toArray()], i * 6);
    }
    // Long pans happen from higher up, and zooms are spread over enough steps to stay gentle.
    const count = path.length / 6, zoom = (i: number) => i * 6 + 2;
    const panSpan = 2 * SAMPLES_PER_STEP;
    for (let i = 0; i < count; i++) {
      const a = Math.max(0, i - panSpan) * 6, b = Math.min(count - 1, i + panSpan) * 6;
      const metersPerStep = Math.hypot(path[b + 3] - path[a + 3], path[b + 5] - path[a + 5]) * SAMPLES_PER_STEP * 6 / (b - a);
      path[zoom(i)] = Math.max(path[zoom(i)], Math.log(metersPerStep / MAX_PAN_PER_STEP + 1));
    }
    for (let i = 1; i < count; i++) path[zoom(i)] = Math.max(path[zoom(i)], path[zoom(i - 1)] - MAX_ZOOM_PER_STEP / SAMPLES_PER_STEP);
    for (let i = count - 2; i >= 0; i--) path[zoom(i)] = Math.max(path[zoom(i)], path[zoom(i + 1)] - MAX_ZOOM_PER_STEP / SAMPLES_PER_STEP);
    if (paths.size >= 4) paths.delete(paths.keys().next().value!);
    paths.set(key, path);
    return path;
  };

  const pose = new Float64Array(6);
  const evaluate = (
    year: number,
    elapsedSec: number,
    outPos: THREE.Vector3,
    outTarget: THREE.Vector3,
    viewport: CameraViewport = { aspect: 16 / 9 }
  ): void => {
    const path = framedPath(viewport);
    const at = yearToStepIndexFloat(year) * SAMPLES_PER_STEP, reach = SMOOTHING_STEPS * SAMPLES_PER_STEP;
    let total = 0;
    pose.fill(0);
    for (let i = Math.max(0, Math.ceil(at - 5 * reach)); i <= Math.min(path.length / 6 - 1, at + 5 * reach); i++) {
      const weight = Math.exp(-0.5 * ((i - at) / reach) ** 2);
      total += weight;
      for (let k = 0; k < 6; k++) pose[k] += weight * path[i * 6 + k];
    }
    const [bearing, pitch, logDistance, x, y, z] = pose.map(value => value / total);
    outTarget.set(x, y, z);
    outPos.set(Math.sin(bearing) * Math.cos(pitch), Math.sin(pitch), Math.cos(bearing) * Math.cos(pitch))
      .multiplyScalar(Math.exp(logDistance)).add(outTarget);

    // Subtle live drift preserves the framed subjects while playback is paused.
    tangentDir.copy(outTarget).sub(outPos);
    const dist = tangentDir.length();
    if (dist > 1) {
      tangentDir.divideScalar(dist);
      rightVec.crossVectors(tangentDir, upAxis).normalize();
      const driftScale = Math.min(2.2, dist * 0.012);
      const swayX = Math.sin(elapsedSec * 0.28) * driftScale;
      const swayY = Math.cos(elapsedSec * 0.21) * driftScale * 0.34;
      outPos.addScaledVector(rightVec, swayX);
      outPos.y += swayY;
    }

    clampAboveTerrain(outPos);
  };

  // The arrows can skip years of close-ups between two wide shots. Fly from the
  // visible pose (even mid-jump) to the destination framing in one second.
  const createMilestoneFlight: TimelineCameraSpline["createMilestoneFlight"] =
    (fromYear, toYear, startTime, fromPos, fromTarget) => {
      const fromStep = yearToStepIndexFloat(fromYear), toStep = yearToStepIndexFloat(toYear);
      const origin = fromTarget.clone();
      const start = new THREE.Spherical().setFromVector3(fromPos.clone().sub(origin));
      const orbit = new THREE.Spherical();
      return (elapsedSec, outPos, outTarget, viewport) => {
        const t = THREE.MathUtils.smoothstep(elapsedSec - startTime, 0, 1);
        evaluate(toYear, elapsedSec, outPos, outTarget, viewport);
        if (t === 1) return { year: toYear, cardYear: toYear };

        // Interpolating world positions cuts inside the orbit and zooms in during a turn.
        orbit.setFromVector3(outPos.sub(outTarget));
        const turn = orbit.theta - start.theta;
        orbit.theta = start.theta + t * Math.atan2(Math.sin(turn), Math.cos(turn));
        orbit.phi = THREE.MathUtils.lerp(start.phi, orbit.phi, t);
        // Rise over long pans such as 7553 to Frasier Rd. Two neighborhood
        // views already span the trip, so they need no extra zoom.
        const halfFov = THREE.MathUtils.degToRad(viewport.verticalFov ?? 42) / 2;
        const spanDistance = origin.distanceTo(outTarget) / (2 * Math.tan(halfFov));
        const lift = Math.max(0, spanDistance - Math.max(start.radius, orbit.radius));
        orbit.radius = start.radius * (orbit.radius / start.radius) ** t + 4 * t * (1 - t) * lift;
        outTarget.lerpVectors(origin, outTarget, t);
        outPos.setFromSpherical(orbit).add(outTarget);
        clampAboveTerrain(outPos);
        return {
          year: stepIndexToYear(THREE.MathUtils.lerp(fromStep, toStep, t)),
          cardYear: t < 0.5 ? null : toYear,
        };
      };
    };

  return { evaluate, createMilestoneFlight };
}
