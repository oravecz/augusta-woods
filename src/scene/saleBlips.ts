import * as THREE from "three/webgpu";
import { constructionDateToYear, constructionProgressAtYear, getConstructionTiming } from "../data/constructionTiming";
import type { JoinedBuilding } from "../types/spatial";
import { yearToStepIndexFloat } from "./timeline";

/** First sale of a platted lot. Earlier priced transfers are the developer buying whole tracts. */
const FIRST_LOT_SALE = "2000-05-25";
/** Meters above grade where the $ starts: clear of a finished roof, or just over an empty lot. */
const ROOF_START = 12;
const LAND_START = 2;
/** A frame that moves further than this is a jump along the timeline, not time passing. */
const MAX_STEPS_PER_FRAME = 1.5;

export interface SaleBlip {
  parcelNo: string;
  date: string;
  year: number;
  aboveRoof: boolean;
  position: THREE.Vector3;
}

const footprintArea = ({ ring }: JoinedBuilding): number =>
  Math.abs(THREE.ShapeUtils.area(ring.map(([x, z]) => new THREE.Vector2(x, z))));

/** Every priced transfer of an Augusta Woods lot, placed over the lot's main house. */
export function planSaleBlips(buildings: JoinedBuilding[]): SaleBlip[] {
  const homes = new Map<string, JoinedBuilding>();
  for (const b of buildings) {
    const prev = homes.get(b.parcelNo);
    if (b.isAugustaWoods && (!prev || footprintArea(b) > footprintArea(prev))) homes.set(b.parcelNo, b);
  }
  return [...homes.values()]
    .flatMap((b) =>
      b.ownershipHistory
        .filter((t) => t.amount > 0 && t.date >= FIRST_LOT_SALE)
        .map(({ date }) => {
          // The stored fractional year is rounded and can fall just after a card's exact date.
          const year = constructionDateToYear(date);
          // Roof trusses are up at 0.7 of the build
          const aboveRoof = constructionProgressAtYear(year, getConstructionTiming(b)) >= 0.7;
          const [x, z] = b.centroidXZ;
          const y = b.baseElevation + (aboveRoof ? ROOF_START : LAND_START);
          return { parcelNo: b.parcelNo, date, year, aboveRoof, position: new THREE.Vector3(x, y, z) };
        })
    )
    .sort((a, b) => a.year - b.year);
}

/** Sales passed while time runs forward from one frame to the next. */
export function crossedSales(sales: SaleBlip[], fromYear: number, toYear: number, inTransit = false): SaleBlip[] {
  if (inTransit || toYear <= fromYear) return [];
  if (yearToStepIndexFloat(toYear) - yearToStepIndexFloat(fromYear) > MAX_STEPS_PER_FRAME) return [];
  return sales.filter((s) => s.year > fromYear && s.year <= toYear);
}

export interface SaleBlipsRig {
  update: (camera: THREE.PerspectiveCamera, width: number, height: number, year: number, inTransit: boolean) => void;
}

/** Pops a small gold $ over each lot or home as the timeline passes its sale. */
export function createSaleBlipsRig(container: HTMLElement, buildings: JoinedBuilding[]): SaleBlipsRig {
  const sales = planSaleBlips(buildings);
  const live = new Map<HTMLDivElement, THREE.Vector3>();
  const projected = new THREE.Vector3();
  let lastYear = Infinity;

  return {
    update: (camera, width, height, year, inTransit) => {
      for (const sale of crossedSales(sales, lastYear, year, inTransit)) {
        const el = document.createElement("div");
        el.className = "sale-blip";
        const icon = document.createElement("span");
        icon.textContent = "$";
        el.append(icon);
        // CSS runs the rise, growth and fade
        icon.addEventListener("animationend", () => {
          el.remove();
          live.delete(el);
        });
        container.append(el);
        live.set(el, sale.position);
      }
      lastYear = year;

      for (const [el, position] of live) {
        projected.copy(position).project(camera);
        el.style.visibility = Math.abs(projected.z) <= 1 ? "" : "hidden";
        const x = (projected.x * 0.5 + 0.5) * width;
        const y = (-projected.y * 0.5 + 0.5) * height;
        el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      }
    },
  };
}
