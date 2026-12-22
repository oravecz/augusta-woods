import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import {
  formatLotAcreage,
  resolveOwnerForDate,
} from "./data/propertyOwnership";
import {
  AugustaWoodsApp,
  type LayerToggleKey,
} from "./scene/AugustaWoodsApp";
import type { ActiveBuildSummary } from "./scene/gisLayers";
import {
  formatTimelineDate,
  snapYearToTimelineStep,
  stepIndexToProgress,
  TOTAL_TIMELINE_STEPS,
  yearToProgress,
  yearToStepIndex,
  type ConstructionStageSummary,
  type TimelineSegment,
} from "./scene/timeline";
import type { JoinedBuilding } from "./types/spatial";

gsap.registerPlugin(ScrollTrigger);

const PIXELS_PER_SCROLL_STEP = 100;

interface EraChapter {
  minYear: number;
  era: string;
  title: string;
  body: string;
  meta: string;
}

const ERA_CHAPTERS: EraChapter[] = [
  {
    minYear: 1990,
    era: "1990 · Pre-Development",
    title: "Hardwood Woods & Ravine",
    body: "Before subdivision plats were recorded, this 1,057m × 419m tract spanning Africa Road eastward to Frasier Road was dominated by central Ohio hardwood canopy stepping 24.5m down toward the northern ravine.",
    meta: "Quiet stretches cruise at ~6 mos/step, then automatically slow to 2 weeks/step during home construction periods.",
  },
  {
    minYear: 1999.5,
    era: "2000 · Phase 1 Plat (C2-351)",
    title: "Land Clearing & Frasier Rd Grading",
    body: "On April 12, 2000, Delaware County recorded the 32-lot Augusta Woods plat. Earthmoving crews cleared the eastern upland ridge, cut Frasier Rd and Augusta Woods Ct, and broke ground on the first residences.",
    meta: "Real Delaware County Auditor timestamps drive lot clearing, road paving, and home buildout.",
  },
  {
    minYear: 2001.0,
    era: "2001 · Phase 2 Plat (C2-586)",
    title: "Peak Construction Boom",
    body: "Fourteen homes rose in 2001 alone as Augusta Woods 2 (recorded August 28, 2001) extended the subdivision westward along Augusta Woods Terrace overlooking the wooded slope.",
    meta: "USGS 3DEP bare-earth elevation (250.6m–275.1m NAVD88) anchors every lot pad, basement cut, and street crown.",
  },
  {
    minYear: 2002.5,
    era: "2002–2005 · Terrace Buildout",
    title: "Cul-de-Sacs & Canopy Edge",
    body: "Seventeen residences filled in Augusta Woods Terrace and the western cul-de-sac loops while red-clay grading transitioned into established turf and perimeter woodland buffers.",
    meta: "Continue scrolling 2 weeks at a time into Spring 2005 to watch 7504 Augusta Woods Ter break ground.",
  },
  {
    minYear: 2005.2,
    era: "2005–2006 · 7504 Augusta Woods Pilot",
    title: "9-Month Multi-Step Home Build",
    body: "Watch 7504 Augusta Woods Ter progress across 9 months: backhoe basement excavation with dump truck dirt haul, concrete mixer basement pour, open stick-framed walls & roof trusses, and elevation-photo siding & shingles.",
    meta: "Trucks animate in and out along Africa Rd → Augusta Woods Ct → Augusta Woods Ter as each 2-week step advances.",
  },
  {
    minYear: 2006.15,
    era: "2006–2015 · Established Neighborhood",
    title: "Maturing Canopy & Final Infill",
    body: "7504 Augusta Woods Ter stands complete with its slate-blue siding, stone veneer, portico balcony, and side-entry garage. In 2015 the final lot at 7572 Augusta Woods Ter completed the western woodline.",
    meta: "Use Free Orbit to inspect 7504's elevation textures up close from South, Southeast, and West angles.",
  },
  {
    minYear: 2020.0,
    era: "2026 · Present Day",
    title: "Explore Augusta Woods",
    body: "Hover any residence to inspect its Delaware County Auditor metadata, step 2 weeks at a time with the scroll wheel or arrow keys, or click Free Orbit to fly freely across the 3D terrain.",
    meta: "Coordinate grid: right-handed meters centered at -82.9370000, 40.1503740 (+X East · +Y Elevation · -Z North).",
  },
];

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
const chapterMetaEl = document.getElementById("chapter-meta")!;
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

let totalAwHomes = 44;
let userScrubbing = false;
let syncingScroll = false;
let activeEraIndex = -1;
let playIntervalId: number | null = null;
let focus7504Active = false;
let currentTimelineYear = 1990;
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
  inspYear.textContent = String(building.yearBuilt);
  inspAddr.textContent = building.address || "Unaddressed Structure";
  inspOwnerLabel.textContent = owner.roleLabel;
  inspOwnerSince.textContent = owner.sinceLabel;
  inspOwnerName.textContent = owner.displayName;
  inspOwnerName.classList.toggle("is-unrecorded", !owner.isRecorded);
  inspAcres.textContent = formatLotAcreage(
    building.lotAcres,
    building.lotAcresSource
  );
  inspParcel.textContent = building.parcelNo || "—";
  inspSqft.textContent = building.sqft
    ? `${building.sqft.toLocaleString()} sq ft`
    : "—";
  inspStories.textContent = `${building.storyHeight} story`;
  inspBasement.textContent = building.basement || "—";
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
    chapterMetaEl.textContent = ch.meta;
  }

  const leadBuild = activeBuilds[0] ?? null;
  const showBuildCard =
    Boolean(leadBuild) ||
    (Boolean(pilotStage) &&
      (focus7504Active || (year >= 2005.15 && year <= 2006.25)));

  pilotBuildPanel.classList.toggle("is-hidden", !showBuildCard);
  if (showBuildCard) {
    if (leadBuild) {
      const extraCount = activeBuilds.length - 1;
      const pct = Math.round(leadBuild.stage.progress * 100);
      pilotBuildTag.textContent =
        extraCount > 0
          ? `${leadBuild.address} (+${extraCount} ACTIVE)`
          : `${leadBuild.address} · 9-MO BUILD`;
      pilotBuildPct.textContent = `${pct}%`;
      pilotBuildStage.textContent = leadBuild.stage.stageLabel;
      pilotBuildFill.style.width = `${pct}%`;
    } else if (pilotStage) {
      const pct = Math.round(pilotStage.progress * 100);
      pilotBuildTag.textContent = "7504 AUGUSTA WOODS TER · 9-MO BUILD";
      pilotBuildPct.textContent = `${pct}%`;
      pilotBuildStage.textContent = pilotStage.stageLabel;
      pilotBuildFill.style.width = `${pct}%`;
    }
  }
}

async function bootstrap(): Promise<void> {
  const track = document.getElementById("scrolly-track")!;
  // Staggered scroll track: 262 steps (~6 mos/step in quiet eras, exact 2 wks/step during home build periods)
  track.style.height = `calc(100vh + ${TOTAL_TIMELINE_STEPS * PIXELS_PER_SCROLL_STEP}px)`;
  yearSlider.min = "0";
  yearSlider.max = String(TOTAL_TIMELINE_STEPS);
  yearSlider.step = "1";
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
        hudCadence.textContent = segment.cadenceLabel;
        stepPrevBtn.textContent = `◀ -${segment.shortStepLabel}`;
        stepNextBtn.textContent = `+${segment.shortStepLabel} ▶`;
        hudHomes.textContent = `${builtCount} / ${totalAwHomes}`;
        if (!userScrubbing) {
          yearSlider.value = String(yearToStepIndex(year));
        }
        const inPilotWindow = year >= 2005.1 && year <= 2006.3;
        if (focus7504Active && !inPilotWindow) {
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
    syncingScroll = true;
    window.scrollTo({ top: targetScrollY, behavior: "instant" as ScrollBehavior });
    requestAnimationFrame(() => {
      syncingScroll = false;
    });
  };

  const setTimelineYear = (year: number, immediate = false): void => {
    const snapped = snapYearToTimelineStep(year);
    app.setYear(snapped, immediate);
    yearSlider.value = String(yearToStepIndex(snapped));
    syncScrollToProgress(yearToProgress(snapped));
  };

  const stopPlayback = (): void => {
    if (playIntervalId !== null) {
      window.clearInterval(playIntervalId);
      playIntervalId = null;
    }
    stepPlayBtn.classList.remove("is-playing");
    stepPlayBtn.textContent = "Play";
  };

  const togglePlayback = (): void => {
    if (playIntervalId !== null) {
      stopPlayback();
      return;
    }
    stepPlayBtn.classList.add("is-playing");
    stepPlayBtn.textContent = "Pause";
    // Advance 1 staggered step every 1.05s (~6 mos in quiet eras, 2 wks during house builds)
    playIntervalId = window.setInterval(() => {
      const { stepIndex } = app.stepTimeline(1);
      yearSlider.value = String(stepIndex);
      syncScrollToProgress(stepIndexToProgress(stepIndex));
      if (stepIndex >= TOTAL_TIMELINE_STEPS) {
        stopPlayback();
      }
    }, 1050);
  };

  ScrollTrigger.create({
    trigger: track,
    start: "top top",
    end: "bottom bottom",
    scrub: false,
    onUpdate: (self) => {
      if (!userScrubbing && !syncingScroll) {
        if (playIntervalId !== null) stopPlayback();
        app.setTimelineProgress(self.progress);
      }
    },
  });
  ScrollTrigger.refresh();

  yearSlider.addEventListener("pointerdown", () => {
    userScrubbing = true;
    stopPlayback();
  });
  yearSlider.addEventListener("input", () => {
    userScrubbing = true;
    const step = Number(yearSlider.value);
    app.setTimelineStep(step, false);
    syncScrollToProgress(stepIndexToProgress(step));
  });
  yearSlider.addEventListener("change", () => {
    userScrubbing = false;
  });

  stepPrevBtn.addEventListener("click", () => {
    stopPlayback();
    const { stepIndex } = app.stepTimeline(-1);
    yearSlider.value = String(stepIndex);
    syncScrollToProgress(stepIndexToProgress(stepIndex));
  });

  stepNextBtn.addEventListener("click", () => {
    stopPlayback();
    const { stepIndex } = app.stepTimeline(1);
    yearSlider.value = String(stepIndex);
    syncScrollToProgress(stepIndexToProgress(stepIndex));
  });

  stepPlayBtn.addEventListener("click", togglePlayback);

  window.addEventListener("keydown", (event) => {
    if (
      event.target instanceof HTMLInputElement ||
      event.target instanceof HTMLTextAreaElement
    ) {
      return;
    }
    if (event.key === "ArrowRight" || event.key === "]") {
      event.preventDefault();
      stopPlayback();
      const { stepIndex } = app.stepTimeline(1);
      yearSlider.value = String(stepIndex);
      syncScrollToProgress(stepIndexToProgress(stepIndex));
    } else if (event.key === "ArrowLeft" || event.key === "[") {
      event.preventDefault();
      stopPlayback();
      const { stepIndex } = app.stepTimeline(-1);
      yearSlider.value = String(stepIndex);
      syncScrollToProgress(stepIndexToProgress(stepIndex));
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

  const jumpTo7504Build = (): void => {
    stopPlayback();
    focus7504Active = true;
    focus7504Toggle.classList.add("is-active");
    if (orbitToggle.classList.contains("is-active")) {
      orbitToggle.classList.remove("is-active");
      document.body.classList.remove("is-orbit-mode");
      app.setOrbitMode(false);
    }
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
        const jumpYr = Number(btn.dataset.jumpYear ?? "1990");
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

  orbitToggle.addEventListener("click", () => {
    const next = !orbitToggle.classList.contains("is-active");
    orbitToggle.classList.toggle("is-active", next);
    document.body.classList.toggle("is-orbit-mode", next);
    if (next && focus7504Active) {
      focus7504Active = false;
      focus7504Toggle.classList.remove("is-active");
      app.setFocus7504Mode(false);
    }
    app.setOrbitMode(next);
  });

  compassWidget.addEventListener("click", () => {
    app.alignNorthUp();
  });
}

bootstrap();
