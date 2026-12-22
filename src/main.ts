import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import {
  AugustaWoodsApp,
  type LayerToggleKey,
} from "./scene/AugustaWoodsApp";
import type { JoinedBuilding } from "./types/spatial";

gsap.registerPlugin(ScrollTrigger);

const canvasRoot = document.getElementById("canvas-root")!;
const mapLabelsRoot = document.getElementById("map-labels-root")!;
const loadingOverlay = document.getElementById("loading-overlay")!;
const loadingStatus = document.getElementById("loading-status")!;
const loadingProgress = document.getElementById("loading-progress")!;

const backendBadge = document.getElementById("backend-badge")!;
const fpsBadge = document.getElementById("fps-badge")!;
const hudYear = document.getElementById("hud-year")!;
const hudHomes = document.getElementById("hud-homes")!;
const hudRelief = document.getElementById("hud-relief")!;

const yearSlider = document.getElementById("year-slider") as HTMLInputElement;
const orbitToggle = document.getElementById("orbit-toggle") as HTMLButtonElement;

const compassWidget = document.getElementById("compass-widget")!;
const compassDial = document.getElementById("compass-dial")!;
const compassReadout = document.getElementById("compass-readout")!;

const inspectorCard = document.getElementById("inspector-card")!;
const inspSub = document.getElementById("insp-sub")!;
const inspYear = document.getElementById("insp-year")!;
const inspAddr = document.getElementById("insp-addr")!;
const inspParcel = document.getElementById("insp-parcel")!;
const inspSqft = document.getElementById("insp-sqft")!;
const inspStories = document.getElementById("insp-stories")!;
const inspBasement = document.getElementById("insp-basement")!;

let totalAwHomes = 44;
let userScrubbing = false;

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
  if (!building) {
    inspectorCard.classList.add("is-hidden");
    return;
  }
  inspSub.textContent = building.subName || "GENOA TWP";
  inspYear.textContent = String(building.yearBuilt);
  inspAddr.textContent = building.address || "Unaddressed Structure";
  inspParcel.textContent = building.parcelNo || "—";
  inspSqft.textContent = building.sqft
    ? `${building.sqft.toLocaleString()} sq ft`
    : "—";
  inspStories.textContent = `${building.storyHeight} story`;
  inspBasement.textContent = building.basement || "—";
  inspectorCard.classList.remove("is-hidden");
}

async function bootstrap(): Promise<void> {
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
      onYearUpdated: (year, builtCount) => {
        hudYear.textContent = String(Math.floor(year));
        hudHomes.textContent = `${builtCount} / ${totalAwHomes}`;
        if (!userScrubbing) {
          yearSlider.value = year.toFixed(2);
        }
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

  const track = document.getElementById("scrolly-track")!;
  const chapters = Array.from(document.querySelectorAll<HTMLElement>(".chapter"));

  ScrollTrigger.create({
    trigger: track,
    start: "top top",
    end: "bottom bottom",
    scrub: 0.4,
    onUpdate: (self) => {
      if (!userScrubbing) {
        app.setTimelineProgress(self.progress);
      }
    },
  });

  chapters.forEach((chapterEl) => {
    ScrollTrigger.create({
      trigger: chapterEl,
      start: "top 58%",
      end: "bottom 42%",
      onToggle: (self) => {
        chapterEl.classList.toggle("is-active", self.isActive);
      },
    });
  });

  yearSlider.addEventListener("pointerdown", () => {
    userScrubbing = true;
  });
  yearSlider.addEventListener("input", () => {
    userScrubbing = true;
    app.setYear(Number(yearSlider.value));
  });
  yearSlider.addEventListener("change", () => {
    userScrubbing = false;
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

  orbitToggle.addEventListener("click", () => {
    const next = !orbitToggle.classList.contains("is-active");
    orbitToggle.classList.toggle("is-active", next);
    document.body.classList.toggle("is-orbit-mode", next);
    app.setOrbitMode(next);
  });

  compassWidget.addEventListener("click", () => {
    app.alignNorthUp();
  });
}

bootstrap();
