import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import {
  formatConstructionEndpoint,
  getConstructionTiming,
} from "./data/constructionTiming";
import {
  formatLotAcreageForDate,
  resolveOwnerForDate,
} from "./data/propertyOwnership";
import {
  AugustaWoodsApp,
  type LayerToggleKey,
} from "./scene/AugustaWoodsApp";
import type { ActiveBuildSummary } from "./scene/gisLayers";
import { ERA_CHAPTERS } from "./data/milestones";
import { ZONE_SINCE } from "./scene/landOwners";
import {
  formatTimelineDate,
  snapYearToTimelineStep,
  TIMELINE_END_YEAR,
  TIMELINE_START_YEAR,
  TOTAL_TIMELINE_STEPS,
  yearToProgress,
  yearToStepIndexFloat,
  type ConstructionStageSummary,
  type TimelineSegment,
} from "./scene/timeline";
import type { JoinedBuilding } from "./types/spatial";

gsap.registerPlugin(ScrollTrigger);

const PIXELS_PER_SCROLL_STEP = 100;


const canvasRoot = document.getElementById("canvas-root")!;
const mapLabelsRoot = document.getElementById("map-labels-root")!;
const loadingOverlay = document.getElementById("loading-overlay")!;
const loadingStatus = document.getElementById("loading-status")!;
const loadingProgress = document.getElementById("loading-progress")!;

const backendBadge = document.getElementById("backend-badge")!;
const fpsBadge = document.getElementById("fps-badge")!;
const hudCadence = document.getElementById("hud-cadence")!;
const hudYear = document.getElementById("hud-year")!;
const legendZones = document.querySelectorAll<HTMLElement>(".scrubber-legend [data-zone]");
const hudHomes = document.getElementById("hud-homes")!;
const hudRelief = document.getElementById("hud-relief")!;

const yearSlider = document.getElementById("year-slider") as HTMLInputElement;
const orbitToggle = document.getElementById("orbit-toggle") as HTMLButtonElement;
const focus7504Toggle = document.getElementById(
  "focus-7504-toggle"
) as HTMLButtonElement;
const stepPrevBtn = document.getElementById("step-prev") as HTMLButtonElement;
const stepNextBtn = document.getElementById("step-next") as HTMLButtonElement;
const stepPlayBtn = document.getElementById("step-play") as HTMLButtonElement;

const chapterEraEl = document.getElementById("chapter-era")!;
const chapterTitleEl = document.getElementById("chapter-title")!;
const chapterBodyEl = document.getElementById("chapter-body")!;
const pilotBuildPanel = document.getElementById("pilot-build-panel")!;
const pilotBuildTag = document.getElementById("pilot-build-tag")!;
const pilotBuildPct = document.getElementById("pilot-build-pct")!;
const pilotBuildStage = document.getElementById("pilot-build-stage")!;
const pilotBuildFill = document.getElementById("pilot-build-fill")!;

const compassWidget = document.getElementById("compass-widget")!;
const compassDial = document.getElementById("compass-dial")!;
const compassReadout = document.getElementById("compass-readout")!;

const inspectorCard = document.getElementById("inspector-card")!;
const inspSub = document.getElementById("insp-sub")!;
const inspYear = document.getElementById("insp-year")!;
const inspAddr = document.getElementById("insp-addr")!;
const inspOwnerLabel = document.getElementById("insp-owner-label")!;
const inspOwnerSince = document.getElementById("insp-owner-since")!;
const inspOwnerName = document.getElementById("insp-owner-name")!;
const inspAcres = document.getElementById("insp-acres")!;
const inspParcel = document.getElementById("insp-parcel")!;
const inspSqft = document.getElementById("insp-sqft")!;
const inspStories = document.getElementById("insp-stories")!;
const inspBasement = document.getElementById("insp-basement")!;
const inspConstruction = document.getElementById("insp-construction")!;
const inspStartLabel = document.getElementById("insp-start-label")!;
const inspStart = document.getElementById("insp-start")!;
const inspEndLabel = document.getElementById("insp-end-label")!;
const inspEnd = document.getElementById("insp-end")!;

let totalAwHomes = 44;
let userScrubbing = false;
/** Where code last put the scrollbar, so its own scroll events are not taken for user input */
let syncedScrollY = NaN;
let activeEraIndex = -1;
let isPlaying = false;
let focus7504Active = false;
let currentTimelineYear = TIMELINE_START_YEAR;
let hoveredBuilding: JoinedBuilding | null = null;

const CARDINALS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

function formatCanvasUpBearing(bearingRad: number): {
  deg: number;
  cardinal: string;
} {
  const rawDeg = ((bearingRad * 180) / Math.PI + 360) % 360;
  const idx = Math.round(rawDeg / 45) % 8;
  return { deg: rawDeg, cardinal: CARDINALS[idx] };
}

function renderInspector(building: JoinedBuilding | null): void {
  hoveredBuilding = building;
  if (!building) {
    inspectorCard.classList.add("is-hidden");
    return;
  }
  const owner = resolveOwnerForDate(building, currentTimelineYear);
  inspSub.textContent = building.subName || "GENOA TWP";
  inspYear.textContent = `Auditor · ${building.yearBuilt}`;
  inspAddr.textContent = building.address || "Unaddressed Structure";
  inspOwnerLabel.textContent = owner.roleLabel;
  inspOwnerSince.textContent = owner.sinceLabel;
  inspOwnerName.textContent = owner.displayName;
  inspOwnerName.classList.toggle("is-unrecorded", !owner.isRecorded);
  inspAcres.textContent = formatLotAcreageForDate(
    building,
    currentTimelineYear
  );
  inspParcel.textContent = building.parcelNo || "—";
  inspSqft.textContent = building.sqft
    ? `${building.sqft.toLocaleString()} sq ft`
    : "—";
  inspStories.textContent = `${building.storyHeight} story`;
  inspBasement.textContent = building.basement || "—";
  inspConstruction.hidden = !building.isAugustaWoods;
  if (building.isAugustaWoods) {
    const timing = getConstructionTiming(building);
    inspStartLabel.textContent = timing.startLabel;
    inspStart.textContent = formatConstructionEndpoint(timing, "start");
    inspStart.classList.toggle("is-estimated", timing.startEstimated);
    inspEndLabel.textContent = timing.endLabel;
    inspEnd.textContent = formatConstructionEndpoint(timing, "end");
    inspEnd.classList.toggle("is-estimated", timing.endEstimated);
  }
  inspectorCard.classList.remove("is-hidden");
}

function updateNarrativeForYear(
  year: number,
  pilotStage: ConstructionStageSummary | null,
  activeBuilds: ActiveBuildSummary[]
): void {
  let idx = 0;
  for (let i = 0; i < ERA_CHAPTERS.length; i++) {
    if (year >= ERA_CHAPTERS[i].minYear) idx = i;
  }
  if (idx !== activeEraIndex) {
    activeEraIndex = idx;
    const ch = ERA_CHAPTERS[idx];
    chapterEraEl.textContent = ch.era;
    chapterTitleEl.textContent = ch.title;
    chapterBodyEl.textContent = ch.body;
    chapterBodyEl.scrollTop = 0;
  }

  const leadBuild = activeBuilds[0] ?? null;
  const showBuildCard =
    Boolean(leadBuild) ||
    Boolean(pilotStage && (pilotStage.active || focus7504Active));

  pilotBuildPanel.classList.toggle("is-hidden", !showBuildCard);
  if (showBuildCard) {
    if (leadBuild) {
      const extraCount = activeBuilds.length - 1;
      const pct = Math.round(leadBuild.stage.progress * 100);
      pilotBuildTag.textContent =
        extraCount > 0
          ? `${leadBuild.address} (+${extraCount} ACTIVE)`
          : `${leadBuild.address} · BUILD`;
      pilotBuildTag.title = `${leadBuild.timing.startLabel}: ${formatConstructionEndpoint(leadBuild.timing, "start")} · ${leadBuild.timing.endLabel}: ${formatConstructionEndpoint(leadBuild.timing, "end")}`;
      pilotBuildPct.textContent = `${pct}%`;
      pilotBuildStage.textContent = leadBuild.stage.stageLabel;
      pilotBuildFill.style.width = `${pct}%`;
    } else if (pilotStage) {
      const pct = Math.round(pilotStage.progress * 100);
      pilotBuildTag.textContent = "7504 AUGUSTA WOODS TER · BUILD";
      pilotBuildTag.title = "";
      pilotBuildPct.textContent = `${pct}%`;
      pilotBuildStage.textContent = pilotStage.stageLabel;
      pilotBuildFill.style.width = `${pct}%`;
    }
  }
}

async function bootstrap(): Promise<void> {
  const track = document.getElementById("scrolly-track")!;
  // Scroll and slider share the record-derived step count and active construction eras.
  track.style.height = `calc(100vh + ${TOTAL_TIMELINE_STEPS * PIXELS_PER_SCROLL_STEP}px)`;
  yearSlider.min = "0";
  yearSlider.max = String(TOTAL_TIMELINE_STEPS);
  yearSlider.step = "any";
  yearSlider.value = "0";

  const app = new AugustaWoodsApp(
    canvasRoot,
    {
      onLoadProgress: (pct, msg) => {
        loadingProgress.style.width = `${pct}%`;
        loadingStatus.textContent = msg;
      },
      onBackendReady: (backendName, dataset) => {
        backendBadge.textContent = backendName;
        totalAwHomes = dataset.augustaWoodsBuiltTotal;
        hudRelief.textContent = `${dataset.dem.reliefMeters.toFixed(1)}m`;
        loadingProgress.style.width = "100%";
        loadingStatus.textContent = "Ready";
        setTimeout(() => loadingOverlay.classList.add("is-hidden"), 250);
      },
      onYearUpdated: (
        year,
        builtCount,
        pilotStage,
        segment: TimelineSegment,
        activeBuilds: ActiveBuildSummary[]
      ) => {
        currentTimelineYear = year;
        hudYear.textContent = formatTimelineDate(year);
        legendZones.forEach((el) => (el.hidden = year < ZONE_SINCE[el.dataset.zone!]));
        hudCadence.textContent = segment.cadenceLabel;
        stepPrevBtn.textContent = `◀ -${segment.shortStepLabel}`;
        stepNextBtn.textContent = `+${segment.shortStepLabel} ▶`;
        hudHomes.textContent = `${builtCount} / ${totalAwHomes}`;
        if (!userScrubbing) {
          yearSlider.value = String(yearToStepIndexFloat(year));
        }
        if (isPlaying) {
          syncScrollToProgress(yearToProgress(app.getTargetYear()));
          if (app.getTargetYear() >= TIMELINE_END_YEAR) stopPlayback();
        }
        // Keep focus while easing backwards into the build from a later date.
        if (focus7504Active && pilotStage?.completed && app.getTargetYear() >= year) {
          focus7504Active = false;
          focus7504Toggle.classList.remove("is-active");
        }
        if (hoveredBuilding) {
          renderInspector(hoveredBuilding);
        }
        updateNarrativeForYear(year, pilotStage, activeBuilds);
      },
      onFpsUpdated: (fps) => {
        fpsBadge.textContent = `${fps} FPS`;
      },
      onBuildingHovered: renderInspector,
      onCompassUpdated: (bearingRad) => {
        const { deg, cardinal } = formatCanvasUpBearing(bearingRad);
        compassDial.style.transform = `rotate(${(-deg).toFixed(1)}deg)`;
        const rounded = Math.round(deg) % 360;
        compassReadout.textContent = `UP: ${cardinal} ${String(rounded).padStart(3, "0")}°`;
      },
    },
    mapLabelsRoot
  );

  try {
    await app.init();
  } catch (err) {
    console.error("Failed to initialize Augusta Woods app:", err);
    loadingStatus.textContent = `Initialization error: ${String(err)}`;
    return;
  }

  (window as unknown as { __augustaApp?: AugustaWoodsApp }).__augustaApp = app;

  const syncScrollToProgress = (progress01: number): void => {
    const maxScroll = Math.max(
      1,
      document.documentElement.scrollHeight - window.innerHeight
    );
    const targetScrollY = Math.round(
      Math.max(0, Math.min(1, progress01)) * maxScroll
    );
    syncedScrollY = targetScrollY;
    window.scrollTo({ top: targetScrollY, behavior: "instant" as ScrollBehavior });
  };

  const setTimelineYear = (year: number, immediate = false): void => {
    const snapped = snapYearToTimelineStep(year);
    app.setYear(snapped, immediate);
    syncScrollToProgress(yearToProgress(snapped));
  };

  const stopPlayback = (): void => {
    isPlaying = false;
    app.setPlaying(false);
    stepPlayBtn.classList.remove("is-playing");
    stepPlayBtn.textContent = "Play";
  };

  const togglePlayback = (): void => {
    if (isPlaying) {
      stopPlayback();
      return;
    }
    if (app.getTargetYear() >= TIMELINE_END_YEAR) return;
    isPlaying = true;
    app.setPlaying(true);
    stepPlayBtn.classList.add("is-playing");
    stepPlayBtn.textContent = "Pause";
  };

  const stepBy = (delta: number): void => {
    stopPlayback();
    syncScrollToProgress(yearToProgress(app.stepTimeline(delta).year));
  };

  ScrollTrigger.create({
    trigger: track,
    start: "top top",
    end: "bottom bottom",
    scrub: false,
    onUpdate: (self) => {
      if (!userScrubbing && !(Math.abs(self.scroll() - syncedScrollY) < 2)) {
        syncedScrollY = NaN;
        if (isPlaying) stopPlayback();
        app.setTimelineProgress(self.progress);
      }
    },
  });
  ScrollTrigger.refresh();
  // Playback moves the scrollbar every frame, so catch the user's own scroll at its source
  for (const type of ["wheel", "touchmove"]) {
    window.addEventListener(
      type,
      () => {
        // In Free Orbit these gestures move the camera, not the timeline
        if (isPlaying && !document.body.classList.contains("is-orbit-mode")) stopPlayback();
      },
      { passive: true }
    );
  }

  yearSlider.addEventListener("pointerdown", () => {
    userScrubbing = true;
    stopPlayback();
  });
  yearSlider.addEventListener("input", () => {
    userScrubbing = true;
    const year = app.setTimelineStep(Number(yearSlider.value), true);
    syncScrollToProgress(yearToProgress(year));
  });
  for (const type of ["change", "pointerup", "pointercancel"]) {
    yearSlider.addEventListener(type, () => {
      userScrubbing = false;
    });
  }

  stepPrevBtn.addEventListener("click", () => {
    stepBy(-1);
  });

  stepNextBtn.addEventListener("click", () => {
    stepBy(1);
  });

  stepPlayBtn.addEventListener("click", togglePlayback);

  window.addEventListener("keydown", (event) => {
    if (
      (event.target instanceof HTMLInputElement && event.target !== yearSlider) ||
      event.target instanceof HTMLTextAreaElement
    ) {
      return;
    }
    if (event.key === "ArrowRight" || event.key === "]") {
      event.preventDefault();
      stepBy(1);
    } else if (event.key === "ArrowLeft" || event.key === "[") {
      event.preventDefault();
      stepBy(-1);
    } else if (event.key === " ") {
      event.preventDefault();
      togglePlayback();
    }
  });

  document
    .querySelectorAll<HTMLButtonElement>(".chip[data-layer]")
    .forEach((btn) => {
      btn.addEventListener("click", () => {
        const layer = btn.dataset.layer as LayerToggleKey;
        const next = !btn.classList.contains("is-active");
        btn.classList.toggle("is-active", next);
        app.setLayerVisibility(layer, next);
      });
    });

  const setOrbitMode = (enabled: boolean): void => {
    orbitToggle.classList.toggle("is-active", enabled);
    document.body.classList.toggle("is-orbit-mode", enabled);
    if (enabled && focus7504Active) {
      focus7504Active = false;
      focus7504Toggle.classList.remove("is-active");
      app.setFocus7504Mode(false);
    }
    app.setOrbitMode(enabled);
  };

  orbitToggle.addEventListener("click", () => {
    setOrbitMode(!orbitToggle.classList.contains("is-active"));
  });

  // Leave Free Orbit if the mobile layout hides the only way to turn it off.
  window.addEventListener("resize", () => {
    if (orbitToggle.classList.contains("is-active") && !orbitToggle.offsetWidth) {
      setOrbitMode(false);
    }
  });

  const jumpTo7504Build = (): void => {
    stopPlayback();
    focus7504Active = true;
    focus7504Toggle.classList.add("is-active");
    setOrbitMode(false);
    // Ride the continuous C1 timeline spline right into 7504's orbiting showcase (never statically locked)
    app.setFocus7504Mode(false);
    setTimelineYear(app.getPilotBuildStartYear(), false);
  };

  focus7504Toggle.addEventListener("click", () => {
    jumpTo7504Build();
  });

  document
    .querySelectorAll<HTMLButtonElement>(".era-jump")
    .forEach((btn) => {
      btn.addEventListener("click", () => {
        stopPlayback();
        const jumpYr = Number(btn.dataset.jumpYear ?? TIMELINE_START_YEAR);
        const isPilotJump = btn.dataset.jumpFocus === "7504";
        if (isPilotJump) {
          jumpTo7504Build();
        } else {
          focus7504Active = false;
          focus7504Toggle.classList.remove("is-active");
          app.setFocus7504Mode(false);
          setTimelineYear(jumpYr, false);
        }
      });
    });

  compassWidget.addEventListener("click", () => {
    app.alignNorthUp();
  });
}

bootstrap();
