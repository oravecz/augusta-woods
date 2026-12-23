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
import { placeCard, type Spot } from "./cardPlacement";
import { ERA_CHAPTERS } from "./data/milestones";
import {
  formatTimelineDate,
  TIMELINE_END_YEAR,
  TIMELINE_START_YEAR,
  TOTAL_TIMELINE_STEPS,
  yearToProgress,
  yearToStepIndexFloat,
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
const hudHomes = document.getElementById("hud-homes")!;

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
const narrativeDock = document.getElementById("narrative-dock")!;
const milestonePrevBtn = document.getElementById("milestone-prev") as HTMLButtonElement;
const milestoneNextBtn = document.getElementById("milestone-next") as HTMLButtonElement;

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
let navEraIndex = -1;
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

function chapterIndexAt(year: number): number {
  let idx = 0;
  for (let i = 0; i < ERA_CHAPTERS.length; i++) {
    if (year >= ERA_CHAPTERS[i].minYear) idx = i;
  }
  return idx;
}

/** Name the milestones on either side of where the timeline is heading. */
function updateMilestoneNav(targetYear: number): void {
  const idx = chapterIndexAt(targetYear);
  if (idx === navEraIndex) return;
  navEraIndex = idx;
  for (const [btn, name, chapter] of [
    [milestonePrevBtn, "Previous", ERA_CHAPTERS[idx - 1]],
    [milestoneNextBtn, "Next", ERA_CHAPTERS[idx + 1]],
  ] as const) {
    btn.disabled = !chapter;
    btn.querySelector(".milestone-label")!.textContent = chapter?.label ?? "";
    btn.setAttribute("aria-label", `${name} milestone${chapter ? `: ${chapter.label}` : ""}`);
  }
}

function updateNarrativeForYear(year: number): void {
  const idx = chapterIndexAt(year);
  if (idx !== activeEraIndex) {
    activeEraIndex = idx;
    const ch = ERA_CHAPTERS[idx];
    chapterEraEl.textContent = ch.era;
    chapterTitleEl.textContent = ch.title;
    chapterBodyEl.textContent = ch.body;
    chapterBodyEl.scrollTop = 0;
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
        loadingProgress.style.width = "100%";
        loadingStatus.textContent = "Ready";
        setTimeout(() => loadingOverlay.classList.add("is-hidden"), 250);
      },
      onYearUpdated: (
        year,
        builtCount,
        pilotStage,
        segment: TimelineSegment
      ) => {
        currentTimelineYear = year;
        hudYear.textContent = formatTimelineDate(year);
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
        updateNarrativeForYear(year);
        updateMilestoneNav(app.getTargetYear());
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

  const setTimelineYear = (year: number): void => {
    app.setYear(year);
    syncScrollToProgress(yearToProgress(year));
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

  const jumpTo7504Build = (): void => {
    stopPlayback();
    focus7504Active = true;
    focus7504Toggle.classList.add("is-active");
    setOrbitMode(false);
    // Ride the continuous C1 timeline spline right into 7504's orbiting showcase (never statically locked)
    app.setFocus7504Mode(false);
    setTimelineYear(app.getPilotBuildStartYear());
  };

  focus7504Toggle.addEventListener("click", () => {
    jumpTo7504Build();
  });

  const jumpTo = (year: number): void => {
    stopPlayback();
    focus7504Active = false;
    focus7504Toggle.classList.remove("is-active");
    app.setFocus7504Mode(false);
    setTimelineYear(year);
  };

  for (const [btn, delta] of [[milestonePrevBtn, -1], [milestoneNextBtn, 1]] as const) {
    btn.addEventListener("click", () => {
      const chapter = ERA_CHAPTERS[chapterIndexAt(app.getTargetYear()) + delta];
      if (chapter) jumpTo(chapter.minYear);
    });
  }
  document.getElementById("timeline-start")!.addEventListener("click", () => jumpTo(TIMELINE_START_YEAR));
  document.getElementById("timeline-end")!.addEventListener("click", () => jumpTo(TIMELINE_END_YEAR));

  // Keep the milestone card off the map where the view leaves room for it
  const hudPanels = [".hud-top", ".hud-bottom", ".compass-widget", ".inspector-card"]
    .map((selector) => document.querySelector<HTMLElement>(selector)!);
  let cardSpot: Spot | null = null;
  setInterval(() => {
    // Small screens dock the card and hide the timeline bar
    if (!hudPanels[1].offsetHeight) {
      cardSpot = null;
      narrativeDock.style.transform = "";
      return;
    }
    // Hold still under the pointer so its arrows can be clicked repeatedly
    if (narrativeDock.matches(":hover")) return;
    const { offsetLeft: x, offsetTop, offsetWidth: width, offsetHeight: height } = narrativeDock;
    const home = { x, bottom: offsetTop + height };
    cardSpot = placeCard(
      { width, height },
      { left: x, top: x, right: window.innerWidth - x, bottom: window.innerHeight - x },
      hudPanels.map((panel) => panel.getBoundingClientRect()),
      home,
      cardSpot ?? home,
      (px, py) => app.showsMap((px / window.innerWidth) * 2 - 1, 1 - (py / window.innerHeight) * 2)
    );
    narrativeDock.style.transform = `translate(${cardSpot.x - home.x}px, ${cardSpot.bottom - home.bottom}px)`;
  }, 300);

  compassWidget.addEventListener("click", () => {
    app.alignNorthUp();
  });
}

bootstrap();
