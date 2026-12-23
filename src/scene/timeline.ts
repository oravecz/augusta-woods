import {
  CONSTRUCTION_HISTORY,
  FALLBACK_BUILD_DURATION_YEARS,
  getConstructionTiming,
  timingForAddress,
  type ConstructionTiming,
} from "../data/constructionTiming";

export const TIMELINE_START_YEAR = 1984;
export const TIMELINE_END_YEAR = 2027;
export const BIWEEKS_PER_YEAR = 26;
/** Playback pace: one scroll step (2 weeks or ~6 months) per this many seconds */
export const PLAYBACK_SECONDS_PER_STEP = 0.525;
export const TWO_WEEKS_YEARS = 1 / BIWEEKS_PER_YEAR; // ~14.05 days (exact 26 steps/year)
export const DEFAULT_BUILD_DURATION_YEARS = FALLBACK_BUILD_DURATION_YEARS; // Only for homes without dated records

/**
 * Hero address for the detailed camera focus; every home shares the chronology.
 */
export const PILOT_CONSTRUCTION_ADDRESS_MATCH = "7504 AUGUSTA WOODS";

export interface TimelineSegment {
  id: string;
  label: string;
  startYear: number;
  endYear: number;
  steps: number;
  startStep: number;
  endStep: number;
  isBuildPeriod: boolean;
  cadenceLabel: string;
  shortStepLabel: string;
}

interface RawTimelineSegment {
  id: string;
  label: string;
  startYear: number;
  endYear: number;
  steps: number;
  isBuildPeriod: boolean;
  cadenceLabel: string;
  shortStepLabel: string;
}

/** Round outward so every dated or explicitly estimated animation window receives
 * exact 1/26-year steps. Permit-based starts remain animation proxies, not digging dates.
 */
function buildPeriodBounds(timings: readonly ConstructionTiming[]) {
  const firstStart = Math.min(...timings.map(timing => timing.startYear));
  const lastFinish = Math.max(...timings.map(timing => timing.endYear));
  const startYear = TIMELINE_START_YEAR + Math.floor(
    (firstStart - TIMELINE_START_YEAR) * BIWEEKS_PER_YEAR
  ) * TWO_WEEKS_YEARS;
  const steps = Math.max(1, Math.ceil((lastFinish - startYear) * BIWEEKS_PER_YEAR));
  return { startYear, endYear: startYear + steps * TWO_WEEKS_YEARS, steps };
}

const infillTiming = timingForAddress("7572 AUGUSTA WOODS TER", 2015);
const mainBuildoutTimings = CONSTRUCTION_HISTORY
  .filter(record => record.yearBuilt >= 1990 && record.yearBuilt < 2015)
  .map(record => getConstructionTiming({ ...record, isAugustaWoods: true }));
const mainBuildoutBounds = buildPeriodBounds([
  // These representative homes also keep sensible bounds if the history is unavailable.
  timingForAddress("4863 AUGUSTA WOODS CT", 2000),
  timingForAddress("7504 AUGUSTA WOODS TER", 2006),
  ...mainBuildoutTimings,
]);
const infillBounds = buildPeriodBounds([infillTiming]);

export const MAIN_BUILDOUT_START = mainBuildoutBounds.startYear;
export const MAIN_BUILDOUT_END = mainBuildoutBounds.endYear;
export const INFILL_BUILD_START = infillBounds.startYear;
export const INFILL_BUILD_END = infillBounds.endYear;

const quietSteps = (startYear: number, endYear: number) =>
  Math.max(1, Math.round((endYear - startYear) * 2));

/** Active periods follow record-driven construction windows; quiet periods use
 * approximately six months per step. Scroll, slider and playback share this schedule.
 */

const RAW_SEGMENTS: RawTimelineSegment[] = [
  {
    id: "pre_dev",
    label: "Pre-Development Woods",
    startYear: TIMELINE_START_YEAR,
    endYear: MAIN_BUILDOUT_START,
    steps: quietSteps(TIMELINE_START_YEAR, MAIN_BUILDOUT_START),
    isBuildPeriod: false,
    cadenceLabel: "~6 mos/step · Quiet Era",
    shortStepLabel: "6m",
  },
  {
    id: "main_buildout",
    label: "Phase 1 & 2 Home Buildout",
    startYear: MAIN_BUILDOUT_START,
    endYear: MAIN_BUILDOUT_END,
    steps: mainBuildoutBounds.steps,
    isBuildPeriod: true,
    cadenceLabel: "2 wks/step · Home Build",
    shortStepLabel: "2w",
  },
  {
    id: "post_buildout_quiet",
    label: "Established Neighborhood",
    startYear: MAIN_BUILDOUT_END,
    endYear: INFILL_BUILD_START,
    steps: quietSteps(MAIN_BUILDOUT_END, INFILL_BUILD_START),
    isBuildPeriod: false,
    cadenceLabel: "~6 mos/step · Quiet Era",
    shortStepLabel: "6m",
  },
  {
    id: "final_infill_build",
    label: "Final Lot Infill Build",
    startYear: INFILL_BUILD_START,
    endYear: INFILL_BUILD_END,
    steps: infillBounds.steps,
    isBuildPeriod: true,
    cadenceLabel: "2 wks/step · Home Build",
    shortStepLabel: "2w",
  },
  {
    id: "present_maturation",
    label: "Maturing Canopy",
    startYear: INFILL_BUILD_END,
    endYear: TIMELINE_END_YEAR,
    steps: quietSteps(INFILL_BUILD_END, TIMELINE_END_YEAR),
    isBuildPeriod: false,
    cadenceLabel: "~6 mos/step · Quiet Era",
    shortStepLabel: "6m",
  },
];

let accumStep = 0;
export const TIMELINE_SEGMENTS: readonly TimelineSegment[] = RAW_SEGMENTS.map(
  (seg) => {
    const startStep = accumStep;
    const endStep = accumStep + seg.steps;
    accumStep = endStep;
    return { ...seg, startStep, endStep };
  }
);

export const TOTAL_TIMELINE_STEPS = accumStep;

const MONTH_ABBR = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export function clampYear(year: number): number {
  return Math.max(TIMELINE_START_YEAR, Math.min(TIMELINE_END_YEAR, year));
}

export function clampStepIndex(stepIndex: number): number {
  return Math.max(0, Math.min(TOTAL_TIMELINE_STEPS, Math.round(stepIndex)));
}

export function getSegmentForStep(stepIndex: number): TimelineSegment {
  const s = Math.max(0, Math.min(TOTAL_TIMELINE_STEPS, stepIndex));
  for (let i = 0; i < TIMELINE_SEGMENTS.length; i++) {
    const seg = TIMELINE_SEGMENTS[i];
    if (s < seg.endStep) return seg;
  }
  return TIMELINE_SEGMENTS[TIMELINE_SEGMENTS.length - 1];
}

export function getSegmentForYear(year: number): TimelineSegment {
  const y = clampYear(year);
  for (let i = 0; i < TIMELINE_SEGMENTS.length; i++) {
    const seg = TIMELINE_SEGMENTS[i];
    if (y < seg.endYear) return seg;
  }
  return TIMELINE_SEGMENTS[TIMELINE_SEGMENTS.length - 1];
}

export function stepIndexToYear(stepIndex: number): number {
  const clamped = Math.max(0, Math.min(TOTAL_TIMELINE_STEPS, stepIndex));
  for (let i = 0; i < TIMELINE_SEGMENTS.length; i++) {
    const seg = TIMELINE_SEGMENTS[i];
    if (clamped <= seg.endStep) {
      const localT = (clamped - seg.startStep) / Math.max(1, seg.steps);
      return seg.startYear + (seg.endYear - seg.startYear) * localT;
    }
  }
  return TIMELINE_END_YEAR;
}

export function yearToStepIndexFloat(year: number): number {
  const y = clampYear(year);
  for (let i = 0; i < TIMELINE_SEGMENTS.length; i++) {
    const seg = TIMELINE_SEGMENTS[i];
    if (y <= seg.endYear || i === TIMELINE_SEGMENTS.length - 1) {
      const span = Math.max(1e-6, seg.endYear - seg.startYear);
      const localT = Math.max(0, Math.min(1, (y - seg.startYear) / span));
      return seg.startStep + localT * seg.steps;
    }
  }
  return TOTAL_TIMELINE_STEPS;
}

export function yearToStepIndex(year: number): number {
  return clampStepIndex(yearToStepIndexFloat(year));
}

export function snapYearToTimelineStep(year: number): number {
  return stepIndexToYear(yearToStepIndex(year));
}

export function progressToStaggeredYear(progress01: number): number {
  return stepIndexToYear(progress01 * TOTAL_TIMELINE_STEPS);
}

export function yearToProgress(year: number): number {
  return yearToStepIndexFloat(year) / Math.max(1, TOTAL_TIMELINE_STEPS);
}

export function formatTimelineDate(year: number): string {
  const clamped = clampYear(year);
  const wholeYear = Math.floor(clamped);
  const frac = Math.max(0, clamped - wholeYear);
  const start = Date.UTC(wholeYear, 0, 1);
  const time = Math.round(start + frac * (Date.UTC(wholeYear + 1, 0, 1) - start));
  const monthIdx = new Date(time).getUTCMonth();
  const seg = getSegmentForYear(clamped);
  if (seg.isBuildPeriod) {
    const weekNum = Math.min(53, Math.floor((time - start) / (7 * 86400000)) + 1);
    return `${MONTH_ABBR[monthIdx]} ${wholeYear} · Wk ${String(weekNum).padStart(2, "0")}`;
  }
  return `${MONTH_ABBR[monthIdx]} ${wholeYear}`;
}

export interface ConstructionStageSummary {
  active: boolean;
  completed: boolean;
  progress: number;
  stageIndex: 0 | 1 | 2 | 3 | 4; // 0=pre, 1=excavate/form, 2=concrete, 3=stick-frame, 4=roof/siding/done
  stageLabel: string;
}

export function describeNineMonthBuildStage(
  year: number,
  yearBuilt: number
): ConstructionStageSummary {
  const start = yearBuilt - DEFAULT_BUILD_DURATION_YEARS;
  const p = (year - start) / DEFAULT_BUILD_DURATION_YEARS;
  return describeConstructionStage(p);
}

export function describeConstructionStage(p: number): ConstructionStageSummary {
  if (p < 0) {
    return {
      active: false,
      completed: false,
      progress: 0,
      stageIndex: 0,
      stageLabel: "Unbuilt Lot",
    };
  }
  if (p >= 1) {
    return {
      active: false,
      completed: true,
      progress: 1,
      stageIndex: 4,
      stageLabel: "Completed Residence",
    };
  }
  if (p < 0.14) {
    return {
      active: true,
      completed: false,
      progress: p,
      stageIndex: 1,
      stageLabel: "Stage 1 · Backhoe Excavation & Dirt Haul",
    };
  }
  if (p < 0.2) {
    return {
      active: true,
      completed: false,
      progress: p,
      stageIndex: 1,
      stageLabel: "Stage 1 · Basement Wall Formwork",
    };
  }
  if (p < 0.36) {
    return {
      active: true,
      completed: false,
      progress: p,
      stageIndex: 2,
      stageLabel: "Stage 2 · Concrete Truck Basement Pour",
    };
  }
  if (p < 0.56) {
    return {
      active: true,
      completed: false,
      progress: p,
      stageIndex: 3,
      stageLabel: "Stage 3 · Stick Wall & Floor Framing",
    };
  }
  if (p < 0.7) {
    return {
      active: true,
      completed: false,
      progress: p,
      stageIndex: 3,
      stageLabel: "Stage 3 · Stick Roof Trusses & Rafters",
    };
  }
  if (p < 0.84) {
    return {
      active: true,
      completed: false,
      progress: p,
      stageIndex: 4,
      stageLabel: "Stage 4 · Roof Sheathing & Shingles",
    };
  }
  return {
    active: true,
    completed: false,
    progress: p,
    stageIndex: 4,
    stageLabel: "Stage 4 · Exterior Siding & Finish",
  };
}
