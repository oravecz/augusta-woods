import * as THREE from "three/webgpu";
import { getConstructionTiming } from "../data/constructionTiming";
import { ERA_CHAPTERS, type MilestoneRegion } from "../data/milestones";
import type { DemSampler, JoinedBuilding } from "../types/spatial";
import { yearToStepIndexFloat } from "./timeline";

export interface CameraViewport {
  aspect: number;
  /** CSS pixels, to keep subjects clear of the fixed-width narrative dock. */
  width?: number;
  verticalFov?: number;
  compact?: boolean;
}

export const MILESTONE_FOCUS_STEPS = 3;
// Scene-meter bounds from the county plats and the former Block/Pingue tracts.
// Highland Lakes' earliest Saint Andrews houses lie north of the scene extent;
// frame the visible part of that section rather than unrelated Ainsley houses.
export const MILESTONE_REGION_BOUNDS: Record<MilestoneRegion, readonly [number, number, number, number]> = {
  tracts: [-415, -180, 490, 119],
  "south-tract": [-291, -65, 484, 119],
  "block-east": [79, -154, 491, -34],
  "highland-s2": [84, -209, 531, -34],
  phase1: [-291, -65, 484, 119],
  phase2: [-415, -180, 85, 13],
  court: [-235, -65, 5, 85],
  frasier: [115, -52, 480, 110],
  neighborhood: [-415, -180, 484, 119],
  "court-terrace": [-415, -180, 85, 85],
};

const ease = (p: number) => {
  const t = THREE.MathUtils.clamp(p, 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
};
const smoothMax = (a: number, b: number, softness: number) =>
  Math.max(a, b) + softness * Math.log1p(Math.exp(-Math.abs(a - b) / softness));

interface Subject {
  center: THREE.Vector3;
  points: THREE.Vector3[];
}

function boxSubject(bounds: readonly [number, number, number, number], ground: (x: number, z: number) => number,
  height = 12): Subject {
  const [x0, z0, x1, z1] = bounds;
  const center = new THREE.Vector3((x0 + x1) / 2, 0, (z0 + z1) / 2);
  center.y = ground(center.x, center.z) + height / 2;
  const points: THREE.Vector3[] = [];
  for (const x of [x0, x1]) for (const z of [z0, z1]) {
    const y = ground(x, z);
    points.push(new THREE.Vector3(x, y, z), new THREE.Vector3(x, y + height, z));
  }
  return { center, points };
}

/** Screen-safe framing is continuous in scroll steps, including entry/exit of a
 * construction window. No frame depends on the direction of the previous scrub. */
export function createCameraFraming(dem?: DemSampler, buildings: readonly JoinedBuilding[] = []) {
  const ground = (x: number, z: number) => dem?.sampleRelativeY(x, z) ?? 12;
  const byAddress = new Map<string, JoinedBuilding>();
  const area = (b: JoinedBuilding) => Math.abs(b.ring.reduce((sum, [x, z], i) => {
    const next = b.ring[(i + 1) % b.ring.length];
    return sum + x * next[1] - next[0] * z;
  }, 0));
  for (const b of buildings) {
    const previous = byAddress.get(b.address);
    if (!previous || area(b) > area(previous)) byAddress.set(b.address, b);
  }
  const homes = [...byAddress.values()].map(b => {
    const xs = b.ring.map(p => p[0]), zs = b.ring.map(p => p[1]);
    // Include the excavation edge, crew and driveway approach, not just the roof.
    const subject = boxSubject([Math.min(...xs) - 8, Math.min(...zs) - 8,
      Math.max(...xs) + 8, Math.max(...zs) + 8], () => b.baseElevation,
    Math.max(9, b.storyHeight * 3.2 + 5));
    const timing = getConstructionTiming(b);
    return { ...subject, building: b, start: yearToStepIndexFloat(timing.startYear),
      end: yearToStepIndexFloat(timing.endYear) };
  });
  const activity = homes.filter(home => home.building.isAugustaWoods);
  const milestoneSteps = ERA_CHAPTERS.map(ch => yearToStepIndexFloat(ch.minYear));
  const leads = milestoneSteps.map((step, i) => i ? Math.min(6, (step - milestoneSteps[i - 1]) * 0.55) : 0);
  const milestones = ERA_CHAPTERS.map((ch, i) => {
    const selected = homes.filter(home => ch.focus.addresses?.includes(home.building.address));
    let subject: Subject;
    if (selected.length) {
      const points = selected.flatMap(home => home.points);
      subject = { points, center: selected.reduce((v, home) => v.add(home.center), new THREE.Vector3())
        .divideScalar(selected.length) };
    } else subject = boxSubject(MILESTONE_REGION_BOUNDS[ch.focus.region], ground);
    const start = milestoneSteps[i], next = milestoneSteps[i + 1] ?? Infinity;
    // Path smoothing trails by about a step, so settle on the area just before its card opens.
    const hold = ch.focus.holdSteps ?? MILESTONE_FOCUS_STEPS;
    return { ...subject, start, yields: selected.length ? 1 : 0.35, lead: leads[i], settled: start - Math.min(1.5, leads[i] / 3),
      releaseStart: Math.min(start + hold, next - (leads[i + 1] ?? 0)),
      releaseEnd: Math.min(start + hold + 3, next) };
  });
  const subjects: Subject[] = [...activity, ...milestones];
  const weights = new Float64Array(subjects.length);
  const direction = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3();
  const center = new THREE.Vector3(), delta = new THREE.Vector3();
  const worldUp = new THREE.Vector3(0, 1, 0);

  return (year: number, viewport: CameraViewport, position: THREE.Vector3, target: THREE.Vector3) => {
    const step = yearToStepIndexFloat(year);
    const baseDistance = position.distanceTo(target);
    direction.copy(position).sub(target).normalize();
    right.crossVectors(worldUp, direction).normalize();
    up.crossVectors(direction, right).normalize();

    let unfocused = 1, construction = 1;
    for (const [i, milestone] of milestones.entries()) {
      const enter = milestone.lead ? ease((step - milestone.start + milestone.lead) / (milestone.lead - milestone.start + milestone.settled))
        : +(step >= milestone.start);
      const release = ease((step - milestone.releaseStart) / Math.max(1e-8, milestone.releaseEnd - milestone.releaseStart));
      weights[activity.length + i] = enter * (1 - release);
      unfocused *= 1 - weights[activity.length + i];
      construction *= 1 - milestone.yields * weights[activity.length + i];
    }
    // A milestone about particular homes takes the whole frame as it opens; one about a
    // wider area still leaves room for the homes under construction.
    for (const [i, home] of activity.entries()) {
      weights[i] = construction * ease((step - home.start + 4) / 4) * (1 - ease((step - home.end) / 3));
    }
    let total = 0, idle = 1, peak = 0;
    center.set(0, 0, 0);
    for (const [i, subject] of subjects.entries()) {
      center.addScaledVector(subject.center, weights[i]);
      total += weights[i];
      idle *= 1 - weights[i];
      peak += weights[i] ** 8;
    }
    if (total < 1e-6) return;
    peak **= 1 / 8;
    target.lerp(center.divideScalar(total), 1 - idle);

    const tanY = Math.tan(THREE.MathUtils.degToRad(viewport.verticalFov ?? 42) / 2);
    const tanX = tanY * viewport.aspect;
    // Leave the desktop narrative dock (395px) to the left, or the compact card below.
    const [left, rightEdge, bottom, top] = viewport.compact ? [-0.8, 0.8, -0.46, 0.82]
      : [840 / (viewport.width ?? 1440) - 1, 0.9, -0.68, 0.74];
    // Each screen edge is a plane through the camera, so the closest fit needs only the
    // outermost subject point against each edge. Weights shrink a subject toward the center.
    const slopes = [rightEdge * tanX, left * tanX, top * tanY, bottom * tanY];
    const edges = slopes.map((slope, edge) => {
      const sign = edge % 2 ? -1 : 1, axis = edge < 2 ? right : up;
      let extent = -Infinity;
      for (const [i, subject] of subjects.entries()) if (weights[i] > 1e-6) for (const point of subject.points) {
        delta.copy(point).sub(target);
        extent = Math.max(extent, sign * (delta.dot(axis) + slope * delta.dot(direction)) * weights[i] / peak);
      }
      return THREE.MathUtils.lerp(slope * baseDistance, sign * extent, 1 - idle);
    });
    const fit = Math.max((edges[0] - edges[1]) / (slopes[0] - slopes[1]), (edges[2] - edges[3]) / (slopes[2] - slopes[3]));
    // A single-home milestone keeps some of its surroundings in frame.
    const distance = smoothMax(fit * 1.12, baseDistance * (1 + 0.8 * (1 - construction)), 6);
    target.addScaledVector(right, (edges[0] + edges[1] - (slopes[0] + slopes[1]) * distance) / 2)
      .addScaledVector(up, (edges[2] + edges[3] - (slopes[2] + slopes[3]) * distance) / 2);
    position.copy(target).addScaledVector(direction, distance);
  };
}

/** Analytic critically damped follower: position and velocity stay continuous
 * across play, scrubbing, focus changes and variable render frame durations. */
export function dampCameraVector(current: THREE.Vector3, velocity: THREE.Vector3,
  goal: THREE.Vector3, dt: number, frequency = 9): void {
  const decay = Math.exp(-frequency * dt);
  for (const axis of ["x", "y", "z"] as const) {
    const offset = current[axis] - goal[axis];
    const motion = (velocity[axis] + frequency * offset) * dt;
    velocity[axis] = (velocity[axis] - frequency * motion) * decay;
    current[axis] = goal[axis] + (offset + motion) * decay;
  }
}
