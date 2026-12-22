import * as THREE from "three/webgpu";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { loadSpatialDataset } from "../data/spatialLoader";
import type { JoinedBuilding, SpatialDataset } from "../types/spatial";
import { createForestRig, type ForestRig } from "./forest";
import { createGisLayersRig, type GisLayersRig } from "./gisLayers";
import {
  createLabelsOverlayRig,
  type LabelsOverlayRig,
} from "./labelsOverlay";
import { createTerrainRig, type TerrainRig } from "./terrain";

export interface CameraKeyframe {
  year: number;
  position: [number, number, number];
  target: [number, number, number];
}

export const CHAPTER_KEYFRAMES: CameraKeyframe[] = [
  {
    year: 1990,
    position: [40, 345, 520],
    target: [-35, 16, -10],
  },
  {
    year: 2000.4,
    position: [440, 185, 275],
    target: [220, 18, 25],
  },
  {
    year: 2001.7,
    position: [35, 185, 285],
    target: [-110, 14, -45],
  },
  {
    year: 2004.5,
    position: [-435, 165, 225],
    target: [-175, 12, -35],
  },
  {
    year: 2015.3,
    position: [-490, 140, -235],
    target: [-265, 10, -75],
  },
  {
    year: 2026,
    position: [-10, 315, 495],
    target: [-35, 16, -15],
  },
];

export type LayerToggleKey =
  | "parcels"
  | "streets"
  | "contours"
  | "trees"
  | "context"
  | "zones"
  | "streetLabels"
  | "roofNumbers";

export interface AppCallbacks {
  onLoadProgress?: (pct: number, message: string) => void;
  onBackendReady?: (backendName: string, dataset: SpatialDataset) => void;
  onYearUpdated?: (year: number, augustaWoodsBuiltCount: number) => void;
  onFpsUpdated?: (fps: number) => void;
  onBuildingHovered?: (building: JoinedBuilding | null) => void;
  onCompassUpdated?: (bearingRad: number) => void;
}

export class AugustaWoodsApp {
  private container: HTMLElement;
  private labelsContainer: HTMLElement | null;
  private callbacks: AppCallbacks;
  private renderer!: THREE.WebGPURenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private controls!: OrbitControls;

  private terrainRig!: TerrainRig;
  private gisRig!: GisLayersRig;
  private forestRig!: ForestRig;
  private labelsRig: LabelsOverlayRig | null = null;

  private currentYear = 1990;
  private lastAppliedYear = -1;
  private isOrbitMode = false;

  private desiredCamPos = new THREE.Vector3(...CHAPTER_KEYFRAMES[0].position);
  private desiredCamTarget = new THREE.Vector3(...CHAPTER_KEYFRAMES[0].target);
  private activeCamTarget = new THREE.Vector3(...CHAPTER_KEYFRAMES[0].target);
  private camForward = new THREE.Vector3();
  private lastReportedBearing = Number.NaN;

  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2(-10, -10);
  private pointerDirty = false;
  private hoveredBuildingId: number | null = null;

  private rafFrames = 0;
  private fpsClock = performance.now();
  private destroyed = false;

  constructor(
    container: HTMLElement,
    callbacks: AppCallbacks = {},
    labelsContainer: HTMLElement | null = null
  ) {
    this.container = container;
    this.callbacks = callbacks;
    this.labelsContainer = labelsContainer;
  }

  async init(): Promise<void> {
    const dataset = await loadSpatialDataset(this.callbacks.onLoadProgress);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0f1916);
    this.scene.fog = new THREE.FogExp2(0x101c18, 0.00072);

    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;

    this.camera = new THREE.PerspectiveCamera(42, width / height, 1, 2400);
    this.camera.position.copy(this.desiredCamPos);
    this.camera.lookAt(this.activeCamTarget);

    this.renderer = new THREE.WebGPURenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    await this.renderer.init();
    this.container.appendChild(this.renderer.domElement);

    const backendObj = (
      this.renderer as unknown as { backend?: { isWebGPUBackend?: boolean } }
    ).backend;
    const backendName = backendObj?.isWebGPUBackend
      ? "WebGPU"
      : "WebGL2 Fallback";

    const hemi = new THREE.HemisphereLight(0xd7e8ff, 0x263327, 0.95);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff1d8, 2.3);
    sun.position.set(280, 360, 220);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 60;
    sun.shadow.camera.far = 1200;
    sun.shadow.camera.left = -580;
    sun.shadow.camera.right = 580;
    sun.shadow.camera.top = 310;
    sun.shadow.camera.bottom = -310;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight(0x88b4c9, 0.45);
    rim.position.set(-280, 160, -240);
    this.scene.add(rim);

    this.terrainRig = createTerrainRig(dataset);
    this.gisRig = createGisLayersRig(dataset);
    this.forestRig = createForestRig(dataset);

    this.scene.add(this.terrainRig.group);
    this.scene.add(this.gisRig.group);
    this.scene.add(this.forestRig.group);

    if (this.labelsContainer) {
      this.labelsRig = createLabelsOverlayRig(this.labelsContainer, dataset);
    }

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.maxPolarAngle = Math.PI * 0.47;
    this.controls.minDistance = 45;
    this.controls.maxDistance = 1150;
    this.controls.target.copy(this.activeCamTarget);
    this.controls.enabled = false;

    this.bindEvents();
    this.applyYear(1990);
    this.callbacks.onBackendReady?.(backendName, dataset);

    this.renderer.setAnimationLoop(() => this.renderFrame());
  }

  private bindEvents(): void {
    window.addEventListener("resize", this.handleResize);
    window.addEventListener("pointermove", this.handlePointerMove);
  }

  private handleResize = (): void => {
    if (!this.renderer || !this.camera) return;
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  };

  private handlePointerMove = (event: PointerEvent): void => {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.pointerDirty = true;
  };

  setTimelineProgress(progress01: number): void {
    const clamped = Math.max(0, Math.min(1, progress01));
    const maxIndex = CHAPTER_KEYFRAMES.length - 1;
    const scaled = clamped * maxIndex;
    const idx = Math.min(maxIndex - 1, Math.floor(scaled));
    const localT = scaled - idx;
    const easeT = localT * localT * (3 - 2 * localT);

    const a = CHAPTER_KEYFRAMES[idx];
    const b = CHAPTER_KEYFRAMES[idx + 1];

    const year = a.year + (b.year - a.year) * localT;
    this.setYear(year);

    if (!this.isOrbitMode) {
      this.desiredCamPos.set(
        a.position[0] + (b.position[0] - a.position[0]) * easeT,
        a.position[1] + (b.position[1] - a.position[1]) * easeT,
        a.position[2] + (b.position[2] - a.position[2]) * easeT
      );
      this.desiredCamTarget.set(
        a.target[0] + (b.target[0] - a.target[0]) * easeT,
        a.target[1] + (b.target[1] - a.target[1]) * easeT,
        a.target[2] + (b.target[2] - a.target[2]) * easeT
      );
    }
  }

  setYear(year: number): void {
    this.currentYear = Math.max(1990, Math.min(2026, year));
  }

  setOrbitMode(enabled: boolean): void {
    this.isOrbitMode = enabled;
    this.controls.enabled = enabled;
    if (enabled) {
      this.controls.target.copy(this.activeCamTarget);
      this.controls.update();
    }
  }

  alignNorthUp(): void {
    if (!this.isOrbitMode) return;
    const offset = this.camera.position.clone().sub(this.controls.target);
    const horizDist = Math.hypot(offset.x, offset.z);
    // Position camera directly South (+Z) of target so North (-Z) points UP on canvas
    this.camera.position.set(
      this.controls.target.x,
      this.controls.target.y + offset.y,
      this.controls.target.z + Math.max(40, horizDist)
    );
    this.controls.update();
  }

  setLayerVisibility(layer: LayerToggleKey, visible: boolean): void {
    if (layer === "contours") {
      this.terrainRig.setContoursVisible(visible);
    } else if (layer === "zones") {
      this.terrainRig.setZonesVisible(visible);
      this.labelsRig?.setDevZonesVisible(visible);
    } else if (layer === "streetLabels") {
      this.labelsRig?.setStreetLabelsVisible(visible);
    } else if (layer === "trees") {
      this.forestRig.setVisible(visible);
    } else if (layer === "streets") {
      this.terrainRig.setStreetsVisible(visible);
      this.gisRig.setLayerVisibility("streets", visible);
    } else if (layer === "context") {
      this.gisRig.setLayerVisibility("context", visible);
      this.labelsRig?.setContextVisible(visible);
    } else {
      this.gisRig.setLayerVisibility(layer, visible);
    }
  }

  private applyYear(year: number): void {
    this.terrainRig.updateYear(year);
    const { augustaWoodsBuiltCount } = this.gisRig.updateYear(year);
    this.forestRig.updateYear(year);
    this.lastAppliedYear = year;
    this.callbacks.onYearUpdated?.(year, augustaWoodsBuiltCount);
  }

  private updateHoverPick(): void {
    if (!this.pointerDirty) return;
    this.pointerDirty = false;

    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(
      this.gisRig.buildingPickables,
      false
    );
    const firstVisible = hits.find((h) => {
      let node: THREE.Object3D | null = h.object;
      while (node) {
        if (!node.visible) return false;
        node = node.parent;
      }
      return true;
    });

    const building =
      (firstVisible?.object.userData.building as JoinedBuilding | undefined) ??
      null;
    const nextId = building?.id ?? null;

    if (nextId !== this.hoveredBuildingId) {
      this.hoveredBuildingId = nextId;
      this.gisRig.setHighlightedBuilding(nextId);
      this.callbacks.onBuildingHovered?.(building);
    }
  }

  private renderFrame(): void {
    if (this.destroyed) return;

    if (Math.abs(this.currentYear - this.lastAppliedYear) > 0.004) {
      this.applyYear(this.currentYear);
    }

    if (this.isOrbitMode) {
      this.controls.update();
      this.activeCamTarget.copy(this.controls.target);
    } else {
      this.camera.position.lerp(this.desiredCamPos, 0.08);
      this.activeCamTarget.lerp(this.desiredCamTarget, 0.08);
      this.camera.lookAt(this.activeCamTarget);
    }

    // Bearing clockwise from North (-Z) of the direction pointing UP on the canvas
    this.camera.getWorldDirection(this.camForward);
    const horizLen = Math.hypot(this.camForward.x, this.camForward.z);
    if (horizLen > 1e-4) {
      const bearingRad = Math.atan2(this.camForward.x, -this.camForward.z);
      this.gisRig.updateCameraBearing(bearingRad);
      if (
        Number.isNaN(this.lastReportedBearing) ||
        Math.abs(bearingRad - this.lastReportedBearing) > 0.002
      ) {
        this.lastReportedBearing = bearingRad;
        this.callbacks.onCompassUpdated?.(bearingRad);
      }
    }

    this.updateHoverPick();
    this.renderer.render(this.scene, this.camera);

    if (this.labelsRig) {
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      this.labelsRig.update(this.camera, w, h, this.currentYear);
    }

    this.rafFrames++;
    const now = performance.now();
    if (now - this.fpsClock >= 600) {
      const fps = Math.round((this.rafFrames * 1000) / (now - this.fpsClock));
      this.callbacks.onFpsUpdated?.(fps);
      this.rafFrames = 0;
      this.fpsClock = now;
    }
  }

  dispose(): void {
    this.destroyed = true;
    window.removeEventListener("resize", this.handleResize);
    window.removeEventListener("pointermove", this.handlePointerMove);
    this.labelsRig?.dispose();
    this.renderer?.setAnimationLoop(null);
    this.renderer?.dispose();
  }
}
