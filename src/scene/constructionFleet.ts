import * as THREE from "three/webgpu";
import type { DemSampler } from "../types/spatial";
import {
  createBackhoeRig,
  createConcreteTruckRig,
  createDumpTruckRig,
  createFinishVanRig,
  createFramingCrewRig,
  createLumberTruckRig,
  type BackhoeRig,
  type ConcreteTruckRig,
  type DumpTruckRig,
  type FinishVanRig,
  type FramingCrewRig,
  type LotAccessPlan,
  type LumberTruckRig,
} from "./constructionVehicles";

export interface ActiveLotVehicleRequest {
  access: LotAccessPlan;
  progress: number;
  elapsedSec: number;
  phaseSeed: number;
  houseCenterWorldXZ: [number, number];
  crewDeckWorldY: number;
  crewRadius: number;
}

export interface ConstructionFleetPool {
  group: THREE.Group;
  beginFrame: () => void;
  driveLotVehicles: (req: ActiveLotVehicleRequest) => void;
  endFrame: () => void;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smooth01(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

function ramp(value: number, start: number, end: number): number {
  if (end <= start) return value >= end ? 1 : 0;
  return clamp01((value - start) / (end - start));
}

function sampleRoundTrip(
  u: number,
  arriveEnd: number,
  departStart: number,
  parkDist: number
): {
  dist: number;
  reverse: boolean;
  state: "arriving" | "parked" | "departing";
  stateT: number;
} {
  if (u < arriveEnd) {
    const k = clamp01(u / arriveEnd);
    const eased = 1 - Math.pow(1 - k, 1.65);
    return { dist: parkDist * eased, reverse: false, state: "arriving", stateT: k };
  }
  if (u < departStart) {
    const k = clamp01((u - arriveEnd) / Math.max(1e-4, departStart - arriveEnd));
    return { dist: parkDist, reverse: true, state: "parked", stateT: k };
  }
  const k = clamp01((u - departStart) / Math.max(1e-4, 1 - departStart));
  const eased = Math.pow(k, 1.55);
  return {
    dist: parkDist * (1 - eased),
    reverse: true,
    state: "departing",
    stateT: k,
  };
}

/**
 * Shared pooled construction fleet (backhoes, dump trucks, concrete mixers,
 * lumber flatbeds, contractor vans, and framing crews) dynamically assigned to
 * whichever Augusta Woods Ct & Ter lots are actively under construction at the
 * current timeline date so dozens of homes animate smoothly at 60 FPS.
 */
export function createConstructionFleetPool(
  dem: DemSampler,
  poolSize = 6
): ConstructionFleetPool {
  const group = new THREE.Group();
  group.name = "shared-construction-fleet";

  const backhoes: BackhoeRig[] = [];
  const dumpTrucks: DumpTruckRig[] = [];
  const concreteTrucks: ConcreteTruckRig[] = [];
  const lumberTrucks: LumberTruckRig[] = [];
  const finishVans: FinishVanRig[] = [];
  const crews: FramingCrewRig[] = [];

  for (let i = 0; i < poolSize; i++) {
    const bh = createBackhoeRig();
    const dt = createDumpTruckRig();
    const ct = createConcreteTruckRig();
    const lt = createLumberTruckRig();
    const fv = createFinishVanRig();
    const cr = createFramingCrewRig(4);

    bh.group.visible = false;
    dt.group.visible = false;
    ct.group.visible = false;
    lt.group.visible = false;
    fv.group.visible = false;

    group.add(bh.group, dt.group, ct.group, lt.group, fv.group, cr.group);
    backhoes.push(bh);
    dumpTrucks.push(dt);
    concreteTrucks.push(ct);
    lumberTrucks.push(lt);
    finishVans.push(fv);
    crews.push(cr);
  }

  let usedBh = 0;
  let usedDt = 0;
  let usedCt = 0;
  let usedLt = 0;
  let usedFv = 0;
  let usedCr = 0;

  const beginFrame = (): void => {
    usedBh = 0;
    usedDt = 0;
    usedCt = 0;
    usedLt = 0;
    usedFv = 0;
    usedCr = 0;
  };

  const endFrame = (): void => {
    for (let i = usedBh; i < poolSize; i++) backhoes[i].group.visible = false;
    for (let i = usedDt; i < poolSize; i++) dumpTrucks[i].group.visible = false;
    for (let i = usedCt; i < poolSize; i++) concreteTrucks[i].group.visible = false;
    for (let i = usedLt; i < poolSize; i++) lumberTrucks[i].group.visible = false;
    for (let i = usedFv; i < poolSize; i++) finishVans[i].group.visible = false;
    for (let i = usedCr; i < poolSize; i++) crews[i].update(0, [], 0);
  };

  const driveLotVehicles = (req: ActiveLotVehicleRequest): void => {
    const {
      access,
      progress: p,
      elapsedSec,
      phaseSeed,
      houseCenterWorldXZ,
      crewDeckWorldY,
      crewRadius,
    } = req;
    if (p < 0 || p >= 0.995) return;

    const { path, parkDist } = access;

    // Stage 1: Backhoe (p: 0.00 -> 0.20)
    if (p >= 0 && p < 0.2 && usedBh < poolSize) {
      const bh = backhoes[usedBh++];
      bh.group.visible = true;
      if (p < 0.025) {
        const arriveT = smooth01(ramp(p, 0.0, 0.025));
        const d = Math.max(0, parkDist - 60) + 60 * arriveT;
        bh.setTransportPose(path.samplePose(d, false));
      } else if (p < 0.165) {
        const [bx, bz] = access.backhoeStationXZ;
        const by = dem.sampleRelativeY(bx, bz);
        bh.group.position.set(bx, by + 0.04, bz);
        const digCycle = (elapsedSec * 0.23 + phaseSeed + p * 16) % 1;
        bh.setDigCycle(digCycle, access.backhoeBaseYaw, access.backhoeSlewRad);
      } else {
        const exitT = smooth01(ramp(p, 0.165, 0.2));
        const d = Math.max(0, parkDist - 75 * exitT);
        bh.setTransportPose(path.samplePose(d, true));
      }
    }

    // Stage 1: Dump Truck dirt haul (p: 0.015 -> 0.165)
    if (p >= 0.015 && p < 0.165 && usedDt < poolSize) {
      const dt = dumpTrucks[usedDt++];
      dt.group.visible = true;
      const haulU = (elapsedSec / 12.0 + phaseSeed * 0.37 + (p - 0.015) * 14) % 1;
      const trip = sampleRoundTrip(haulU, 0.34, 0.66, parkDist);
      dt.setPose(path.samplePose(trip.dist, trip.reverse), trip.dist);
      if (trip.state === "arriving") dt.setDirtFill(0);
      else if (trip.state === "parked") dt.setDirtFill(smooth01(trip.stateT));
      else dt.setDirtFill(1.0);
    }

    // Stage 2: Concrete Mixer Truck pouring basement walls (p: 0.20 -> 0.335)
    if (p >= 0.2 && p < 0.335 && usedCt < poolSize) {
      const ct = concreteTrucks[usedCt++];
      ct.group.visible = true;
      const mixerU = (elapsedSec / 12.8 + phaseSeed * 0.53 + (p - 0.2) * 12) % 1;
      const trip = sampleRoundTrip(mixerU, 0.3, 0.72, Math.max(6, parkDist - 1.5));
      const pose = path.samplePose(trip.dist, trip.reverse);
      ct.setPose(pose, trip.dist);

      const pouring = trip.state === "parked";
      // Aim rear (-Z) chute toward the house center relative to parked truck heading
      const toHouseYaw = Math.atan2(
        houseCenterWorldXZ[0] - pose.x,
        houseCenterWorldXZ[1] - pose.z
      );
      const rearWorldYaw = pose.yaw + Math.PI;
      let chuteAngle = toHouseYaw - rearWorldYaw;
      while (chuteAngle > Math.PI) chuteAngle -= Math.PI * 2;
      while (chuteAngle < -Math.PI) chuteAngle += Math.PI * 2;
      chuteAngle = Math.max(-1.45, Math.min(1.45, chuteAngle));

      ct.updateMixer(
        elapsedSec * (pouring ? 3.8 : 1.5),
        pouring ? chuteAngle + Math.sin(elapsedSec * 1.4 + phaseSeed) * 0.22 : 0,
        pouring
      );
    }

    // Stage 3a: Lumber Delivery Flatbed Truck (p: 0.355 -> 0.44)
    if (p >= 0.355 && p < 0.44 && usedLt < poolSize) {
      const lt = lumberTrucks[usedLt++];
      lt.group.visible = true;
      const k = ramp(p, 0.355, 0.44);
      const trip = sampleRoundTrip(k, 0.32, 0.66, Math.max(6, parkDist - 2.0));
      lt.setPose(path.samplePose(trip.dist, trip.reverse), trip.dist);
      lt.setCargoVisible(
        trip.state === "arriving" || (trip.state === "parked" && trip.stateT < 0.55)
      );
    }

    // Stage 4: Roofing & Siding Contractor Work Van (p: 0.70 -> 0.99)
    if (p >= 0.7 && p < 0.99 && usedFv < poolSize) {
      const fv = finishVans[usedFv++];
      fv.group.visible = true;
      const vanPark = Math.max(6, parkDist - 3.0);
      let vanDist = vanPark;
      let reverse = true;
      if (p < 0.735) {
        vanDist = vanPark * smooth01(ramp(p, 0.7, 0.735));
        reverse = false;
      } else if (p >= 0.83 && p < 0.865) {
        const trip = sampleRoundTrip(ramp(p, 0.83, 0.865), 0.48, 0.52, vanPark);
        vanDist = trip.dist;
        reverse = trip.reverse;
      } else if (p >= 0.945) {
        vanDist = vanPark * (1 - smooth01(ramp(p, 0.945, 0.99)));
        reverse = true;
      }
      fv.setPose(path.samplePose(vanDist, reverse), vanDist);
    }

    // Stage 3 & 4: Framing & Finish Crew (p: 0.37 -> 0.95)
    if (p >= 0.37 && p < 0.95 && usedCr < poolSize) {
      const crew = crews[usedCr++];
      const [hx, hz] = houseCenterWorldXZ;
      const r = Math.max(2.6, crewRadius * (p >= 0.84 ? 1.15 : 0.68));
      const positions: Array<[number, number, number, number]> = [];
      for (let w = 0; w < 4; w++) {
        const ang = phaseSeed + w * (Math.PI * 0.5) + 0.45;
        const wx = hx + Math.cos(ang) * r;
        const wz = hz + Math.sin(ang) * r;
        const wy =
          p >= 0.84 ? dem.sampleRelativeY(wx, wz) : crewDeckWorldY;
        positions.push([wx, wy, wz, ang + Math.PI]);
      }
      crew.update(elapsedSec + phaseSeed, positions, 4);
    }
  };

  return { group, beginFrame, driveLotVehicles, endFrame };
}
