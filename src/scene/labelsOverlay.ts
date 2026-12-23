import * as THREE from "three/webgpu";
import type {
  DevelopmentZone,
  SpatialDataset,
  StreetLabelAnchor,
} from "../types/spatial";
import { FARM_LABELS } from "./preDevelopment";
import { SHARED_DRIVES, SHARED_DRIVES_RECORDED } from "../data/sharedDrives";

interface ProjectedItem {
  el: HTMLDivElement;
  worldPos: THREE.Vector3;
  kind: "zone" | "street";
  isAugustaWoods: boolean;
  isAfricaRd?: boolean;
  startYear: number;
  endYear: number;
}

export interface LabelsOverlayRig {
  update: (
    camera: THREE.PerspectiveCamera,
    viewportWidth: number,
    viewportHeight: number,
    year: number
  ) => void;
  setDevZonesVisible: (visible: boolean) => void;
  setStreetLabelsVisible: (visible: boolean) => void;
  setContextVisible: (visible: boolean) => void;
  dispose: () => void;
}

export function createLabelsOverlayRig(
  container: HTMLElement,
  dataset: SpatialDataset
): LabelsOverlayRig {
  const items: ProjectedItem[] = [];
  const projVec = new THREE.Vector3();

  let showDevZones = true;
  let showStreetLabels = true;
  let showContext = true;

  const createZoneEl = (zone: DevelopmentZone): HTMLDivElement => {
    const el = document.createElement("div");
    el.className = zone.isAugustaWoods
      ? "map-label map-label-zone map-label-zone-hero"
      : zone.isCorridor
        ? "map-label map-label-zone map-label-zone-corridor"
        : "map-label map-label-zone";
    const swatch = document.createElement("span");
    swatch.className = "map-label-swatch";
    swatch.style.backgroundColor = zone.colorHex;
    const text = document.createElement("span");
    text.textContent = zone.label;
    el.append(swatch, text);
    el.style.borderColor = `${zone.colorHex}88`;
    return el;
  };

  const createStreetEl = (street: StreetLabelAnchor): HTMLDivElement => {
    const el = document.createElement("div");
    el.className = street.isAfricaRd
      ? "map-label map-label-street map-label-street-africa"
      : street.isAugustaWoods
        ? "map-label map-label-street map-label-street-aw"
        : "map-label map-label-street";
    el.textContent = street.name;
    return el;
  };

  const addZone = (zone: DevelopmentZone, startYear: number, endYear: number): void => {
    const el = createZoneEl(zone);
    container.appendChild(el);
    items.push({
      el,
      worldPos: new THREE.Vector3(
        zone.centroidXZ[0],
        zone.elevationY + (zone.isAugustaWoods ? 14 : 9),
        zone.centroidXZ[1]
      ),
      kind: "zone",
      isAugustaWoods: zone.isAugustaWoods,
      isAfricaRd: Boolean(zone.isCorridor),
      startYear,
      endYear,
    });
  };

  for (const zone of dataset.developmentZones) {
    if (zone.id === "augusta_woods_1" || zone.id === "augusta_woods_2") {
      const phaseStart = zone.id === "augusta_woods_1" ? 1999.5 : 2001.0;
      FARM_LABELS[zone.id].forEach(({ from, label }, i, farm) =>
        addZone({ ...zone, label }, from, farm[i + 1]?.from ?? phaseStart)
      );
      addZone(zone, phaseStart, Infinity);
    } else {
      addZone(zone, zone.startYear, zone.endYear);
    }
  }

  const sharedDriveLabels: StreetLabelAnchor[] = SHARED_DRIVES.map(drive => ({
    id: drive.id,
    name: drive.name,
    posXZ: drive.labelXZ,
    elevationY: dataset.dem.sampleRelativeY(...drive.labelXZ),
    isAugustaWoods: true,
    isAfricaRd: false,
    startYear: SHARED_DRIVES_RECORDED,
  }));
  for (const street of [...dataset.streetLabels, ...sharedDriveLabels]) {
    const el = createStreetEl(street);
    container.appendChild(el);
    items.push({
      el,
      worldPos: new THREE.Vector3(
        street.posXZ[0],
        street.elevationY + 3.8,
        street.posXZ[1]
      ),
      kind: "street",
      isAugustaWoods: street.isAugustaWoods,
      isAfricaRd: street.isAfricaRd,
      startYear: street.startYear,
      endYear: Infinity,
    });
  }

  const update = (
    camera: THREE.PerspectiveCamera,
    viewportWidth: number,
    viewportHeight: number,
    year: number
  ): void => {
    for (let i = 0; i < items.length; i++) {
      const item = items[i];

      const enabledByLayer =
        item.kind === "zone"
          ? showDevZones &&
            (item.isAugustaWoods || item.isAfricaRd || showContext)
          : showStreetLabels &&
            (item.isAugustaWoods || item.isAfricaRd || showContext);

      if (!enabledByLayer || year < item.startYear || year >= item.endYear) {
        item.el.style.display = "none";
        continue;
      }

      projVec.copy(item.worldPos).project(camera);

      if (
        projVec.z > 1 ||
        projVec.z < -1 ||
        projVec.x < -1.08 ||
        projVec.x > 1.08 ||
        projVec.y < -1.08 ||
        projVec.y > 1.08
      ) {
        item.el.style.display = "none";
        continue;
      }

      const sx = (projVec.x * 0.5 + 0.5) * viewportWidth;
      const sy = (-projVec.y * 0.5 + 0.5) * viewportHeight;

      item.el.style.display = "inline-flex";
      item.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
    }
  };

  return {
    update,
    setDevZonesVisible: (visible) => {
      showDevZones = visible;
    },
    setStreetLabelsVisible: (visible) => {
      showStreetLabels = visible;
    },
    setContextVisible: (visible) => {
      showContext = visible;
    },
    dispose: () => {
      for (const item of items) item.el.remove();
    },
  };
}
