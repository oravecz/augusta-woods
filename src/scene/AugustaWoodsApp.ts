import * as THREE from "three/webgpu";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { loadSpatialDataset } from "../data/spatialLoader";
import { constructionProgressAtYear, getConstructionTiming, timingForAddress } from "../data/constructionTiming";
import type { JoinedBuilding, SpatialDataset } from "../types/spatial";
import {
  createTimelineCameraSpline,
  TIMELINE_CAMERA_WAYPOINTS,
  type TimelineCameraSpline,
} from "./cameraPath";
import { dampCameraVector, type CameraViewport } from "./cameraFraming";
import { createForestRig, type ForestRig } from "./forest";
import {
  createGisLayersRig,
  type GisLayersRig,
} from "./gisLayers";
import {
  createLabelsOverlayRig,
  type LabelsOverlayRig,
} from "./labelsOverlay";
import { createSaleBlipsRig, type SaleBlipsRig } from "./saleBlips";
import { createTerrainRig, type TerrainRig } from "./terrain";
import {
  clampStepIndex,
  clampYear,
  getSegmentForYear,
  progressToStaggeredYear,
  snapYearToTimelineStep,
  stepIndexToYear,
  PLAYBACK_SECONDS_PER_STEP,
  TIMELINE_START_YEAR,
  yearToStepIndex,
  yearToStepIndexFloat,
  type ConstructionStageSummary,
  type TimelineSegment,
} from "./timeline";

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
  onYearUpdated?: (
    year: number,
    augustaWoodsBuiltCount: number,
    pilotStage: ConstructionStageSummary | null,
    segment: TimelineSegment
  ) => void;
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
  private saleBlips: SaleBlipsRig | null = null;
  private cameraSpline!: TimelineCameraSpline;

  private targetYear = TIMELINE_START_YEAR;
  private displayYear = TIMELINE_START_YEAR;
  private isPlaying = false;
  private lastAppliedYear = -1;
  private isOrbitMode = false;
  private isFocus7504Mode = false;

  private desiredCamPos = new THREE.Vector3(
    ...TIMELINE_CAMERA_WAYPOINTS[0].position
  );
  private desiredCamTarget = new THREE.Vector3(
    ...TIMELINE_CAMERA_WAYPOINTS[0].target
  );
  private activeCamTarget = new THREE.Vector3(
    ...TIMELINE_CAMERA_WAYPOINTS[0].target
  );
  private camForward = new THREE.Vector3();
  private cameraVelocity = new THREE.Vector3();
  private cameraTargetVelocity = new THREE.Vector3();
  private cameraViewport: CameraViewport = { aspect: 16 / 9 };
  private lastReportedBearing = Number.NaN;

  private raycaster = new THREE.Raycaster();
  /** Tiles of ground and treetops, for telling the map from the black around it */
  private mapTiles: THREE.Box3[] = [];
  private pointerNdc = new THREE.Vector2(-10, -10);
  private pointerDirty = false;
  private hoveredBuildingId: number | null = null;

  private rafFrames = 0;
  private fpsClock = performance.now();
  private lastFrameTime = performance.now();
  private elapsedSec = 0;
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

    this.camera = new THREE.PerspectiveCamera(42, width / height, 1, 6000);
    this.updateCameraViewport(width, height);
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
    // About one shadow-map texel (0.57m); less self-shadows sunlit walls in stripes
    sun.shadow.normalBias = 0.6;
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight(0x88b4c9, 0.45);
    rim.position.set(-280, 160, -240);
    this.scene.add(rim);

    this.terrainRig = createTerrainRig(dataset);
    this.gisRig = createGisLayersRig(dataset);
    this.forestRig = createForestRig(dataset);
    const { widthMeters, depthMeters, sampleRelativeY } = dataset.dem;
    const tileX = widthMeters / 12, tileZ = depthMeters / 5;
    for (let i = 0; i < 12; i++) for (let j = 0; j < 5; j++) {
      const box = new THREE.Box3();
      for (const u of [0, 0.5, 1]) for (const v of [0, 0.5, 1]) {
        const x = (i + u) * tileX - widthMeters / 2, z = (j + v) * tileZ - depthMeters / 2;
        const ground = sampleRelativeY(x, z);
        box.expandByPoint(new THREE.Vector3(x, ground, z)).expandByPoint(new THREE.Vector3(x, ground + 12, z));
      }
      this.mapTiles.push(box);
    }
    this.cameraSpline = createTimelineCameraSpline(dataset.dem, dataset.buildings);
    this.cameraSpline.evaluate(this.displayYear, 0, this.desiredCamPos, this.desiredCamTarget, this.cameraViewport);
    this.camera.position.copy(this.desiredCamPos);
    this.activeCamTarget.copy(this.desiredCamTarget);
    this.camera.lookAt(this.activeCamTarget);

    this.scene.add(this.terrainRig.group);
    this.scene.add(this.gisRig.group);
    this.scene.add(this.forestRig.group);

    if (this.labelsContainer) {
      this.labelsRig = createLabelsOverlayRig(this.labelsContainer, dataset);
      this.saleBlips = createSaleBlipsRig(this.labelsContainer, dataset.buildings);
    }

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.maxPolarAngle = Math.PI * 0.47;
    this.controls.minDistance = 16;
    this.controls.maxDistance = 1150;
    this.controls.target.copy(this.activeCamTarget);
    this.setOrbitMode(false);

    this.bindEvents();
    this.applyYear(TIMELINE_START_YEAR);
    this.callbacks.onBackendReady?.(backendName, dataset);

    this.lastFrameTime = performance.now();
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
    this.updateCameraViewport(width, height);
    this.renderer.setSize(width, height);
  };

  private updateCameraViewport(width: number, height: number): void {
    this.cameraViewport = { aspect: width / height, width, verticalFov: 42,
      compact: window.matchMedia("(max-width: 768px), (max-width: 980px) and (max-height: 540px), (hover: none) and (pointer: coarse)").matches };
  }

  private handlePointerMove = (event: PointerEvent): void => {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.pointerDirty = true;
  };

  private updateCameraGoalForFrame(): void {
    if (this.isOrbitMode || !this.cameraSpline) return;
    if (this.isFocus7504Mode) {
      const timing = this.gisRig?.pilotBuilding
        ? getConstructionTiming(this.gisRig.pilotBuilding) : timingForAddress("7504 AUGUSTA WOODS TER", 2006);
      const p = Math.max(0, Math.min(1, constructionProgressAtYear(this.displayYear, timing)));
      this.cameraSpline.evaluate7504Orbit(
        this.elapsedSec,
        p,
        this.desiredCamPos,
        this.desiredCamTarget
      );
      return;
    }

    // Continuous C1 drone flight driven frame-by-frame by smooth displayYear
    this.cameraSpline.evaluate(
      this.displayYear,
      this.elapsedSec,
      this.desiredCamPos,
      this.desiredCamTarget,
      this.cameraViewport
    );
  }

  /**
   * Map scroll progress [0..1] onto the staggered timeline schedule:
   * ~6 months/step in quiet eras and exact 2 weeks/step during home build periods.
   */
  setTimelineProgress(progress01: number): void {
    this.setYear(progressToStaggeredYear(progress01));
  }

  setTimelineStep(stepIndex: number, immediate = false): number {
    const year = stepIndexToYear(stepIndex);
    this.setYear(year, immediate);
    return year;
  }

  setYear(year: number, immediate = false): void {
    const clamped = clampYear(year);
    this.targetYear = clamped;
    if (immediate) {
      this.displayYear = clamped;
    }
  }

  stepTimeline(deltaSteps: number): { stepIndex: number; year: number } {
    const nextStep = clampStepIndex(
      yearToStepIndex(this.targetYear) + deltaSteps
    );
    const nextYear = stepIndexToYear(nextStep);
    this.setYear(nextYear, false);
    return { stepIndex: nextStep, year: nextYear };
  }

  setPlaying(playing: boolean): void {
    this.isPlaying = playing;
  }

  getTargetYear(): number {
    return this.targetYear;
  }

  getPilotBuildStartYear(): number {
    const timing = this.gisRig?.pilotBuilding
      ? getConstructionTiming(this.gisRig.pilotBuilding) : timingForAddress("7504 AUGUSTA WOODS TER", 2006);
    return snapYearToTimelineStep(timing.startYear);
  }

  setOrbitMode(enabled: boolean): void {
    this.isOrbitMode = enabled;
    this.controls.enabled = enabled;
    // OrbitControls sets touch-action: none even when disabled. Let swipes scroll the story.
    this.renderer.domElement.style.touchAction = enabled ? "none" : "auto";
    if (enabled) {
      this.isFocus7504Mode = false;
      this.controls.target.copy(this.activeCamTarget);
      this.controls.update();
    }
  }

  setFocus7504Mode(enabled: boolean): void {
    this.isFocus7504Mode = enabled;
    if (enabled && this.isOrbitMode && this.cameraSpline) {
      this.cameraSpline.evaluate7504Orbit(
        this.elapsedSec,
        0,
        this.desiredCamPos,
        this.desiredCamTarget
      );
      this.camera.position.copy(this.desiredCamPos);
      this.controls.target.copy(this.desiredCamTarget);
      this.activeCamTarget.copy(this.desiredCamTarget);
      this.controls.update();
    }
  }

  /** Whether a screen point (-1..1 each way, y up) shows the map rather than the black around it. */
  showsMap(x: number, y: number): boolean {
    this.raycaster.setFromCamera(new THREE.Vector2(x, y), this.camera);
    return this.mapTiles.some((tile) => this.raycaster.ray.intersectsBox(tile));
  }

  alignNorthUp(): void {
    if (!this.isOrbitMode) return;
    const offset = this.camera.position.clone().sub(this.controls.target);
    const horizDist = Math.hypot(offset.x, offset.z);
    // Position camera directly South (+Z) of target so North (-Z) points UP on canvas
    this.camera.position.set(
      this.controls.target.x,
      this.controls.target.y + offset.y,
      this.controls.target.z + Math.max(24, horizDist)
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
    const res = this.gisRig.updateYear(year, this.elapsedSec);
    this.terrainRig.setLotExcavationStates(res.excavationStates);
    this.forestRig.updateYear(year);
    this.lastAppliedYear = year;
    if (this.hoveredBuildingId !== null) {
      this.pointerDirty = true;
    }
    this.callbacks.onYearUpdated?.(
      year,
      res.augustaWoodsBuiltCount,
      res.pilotStage,
      getSegmentForYear(year)
    );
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

    const now = performance.now();
    const dt = Math.min(0.1, Math.max(0.001, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;
    this.elapsedSec += dt;

    // Playback moves the target at a constant pace; displayYear trails it without ever settling
    if (this.isPlaying) {
      this.targetYear = stepIndexToYear(
        yearToStepIndexFloat(this.targetYear) + dt / PLAYBACK_SECONDS_PER_STEP
      );
    }

    // Ease in steps rather than years, which change pace ~13x where quiet and build eras meet
    if (this.displayYear !== this.targetYear) {
      const step = yearToStepIndexFloat(this.displayYear);
      const diff = yearToStepIndexFloat(this.targetYear) - step;
      const rate = Math.abs(diff) <= 4 ? 7.0 : 9.5;
      this.displayYear =
        Math.abs(diff) < 0.01
          ? this.targetYear
          : stepIndexToYear(step + diff * (1 - Math.exp(-rate * dt)));
    }

    // Always apply the final date, so a stop exactly on a milestone opens its card
    const arrived = this.displayYear === this.targetYear && this.displayYear !== this.lastAppliedYear;
    if (arrived || Math.abs(this.displayYear - this.lastAppliedYear) > 0.0005) {
      this.applyYear(this.displayYear);
    } else if (getSegmentForYear(this.displayYear).isBuildPeriod) {
      // Keep active construction vehicles, backhoes, mixers & framing crews smoothly animated
      const live = this.gisRig.updateLiveBuilds(this.displayYear, this.elapsedSec);
      this.terrainRig.setLotExcavationStates(live.excavationStates);
    }

    if (this.isOrbitMode) {
      this.controls.update();
      this.activeCamTarget.copy(this.controls.target);
    } else {
      this.updateCameraGoalForFrame();
      dampCameraVector(this.camera.position, this.cameraVelocity, this.desiredCamPos, dt);
      dampCameraVector(this.activeCamTarget, this.cameraTargetVelocity, this.desiredCamTarget, dt);
      this.camera.lookAt(this.activeCamTarget);
    }

    // Thin the haze on wide shots so the framed area never fades out.
    (this.scene.fog as THREE.FogExp2).density = Math.min(0.00072, 0.55 / this.camera.position.distanceTo(this.activeCamTarget));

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
      this.labelsRig.update(this.camera, w, h, this.displayYear);
      this.saleBlips?.update(this.camera, w, h, this.displayYear);
    }

    this.rafFrames++;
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
    this.gisRig?.dispose();
    this.forestRig?.dispose();
    this.labelsRig?.dispose();
    this.renderer?.setAnimationLoop(null);
    this.renderer?.dispose();
  }
}
