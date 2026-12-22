export const TIMELINE_START_YEAR = 1990;
export const TIMELINE_END_YEAR = 2026;
export const BIWEEKS_PER_YEAR = 26;
export const TWO_WEEKS_YEARS = 1 / BIWEEKS_PER_YEAR; // ~14.05 days (exact 26 steps/year)
export const DEFAULT_BUILD_DURATION_YEARS = 0.75; // 9 months = 39 weeks = 19.5 two-week steps

/**
 * Pilot property for the detailed 4-stage construction routine.
 * Extend this set (or switch to a config registry) once 7504 is approved.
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

/**
 * Staggered scroll-to-time schedule calibrated to actual Augusta Woods build history:
 * - Quiet multi-year stretches (1990–1999, 2006–2014, 2015–2026) cruise at ~6 months/step
 * - Active home construction periods (1999.25–2006.17 main buildout & 2014.15–2015.15 final infill)
 *   slow to exact 2 weeks/step (1/26 year) so every 9-month home build unfolds across ~19.5 steps.
 */
const MAIN_BUILDOUT_START = 1999.25;
const MAIN_BUILDOUT_STEPS = 180; // exact 180 * (1/26) = 6.9231 yrs -> 2006.1731 (covers all 2000-2006 builds + 7504)
const MAIN_BUILDOUT_END = MAIN_BUILDOUT_START + MAIN_BUILDOUT_STEPS * TWO_WEEKS_YEARS;

const INFILL_BUILD_START = 2014.1538461538; // exact 2-week boundary ~late Feb 2014 (covers 7572 built 2015)
const INFILL_BUILD_STEPS = 26; // exact 1.0 year at 2 weeks/step
const INFILL_BUILD_END = INFILL_BUILD_START + INFILL_BUILD_STEPS * TWO_WEEKS_YEARS;

const RAW_SEGMENTS: RawTimelineSegment[] = [
  {
    id: "pre_dev",
    label: "Pre-Development Woods",
    startYear: TIMELINE_START_YEAR,
    endYear: MAIN_BUILDOUT_START,
    steps: 18, // ~6.2 months per scroll step
    isBuildPeriod: false,
    cadenceLabel: "~6 mos/step · Quiet Era",
    shortStepLabel: "6m",
  },
  {
    id: "main_buildout",
    label: "Phase 1 & 2 Home Buildout",
    startYear: MAIN_BUILDOUT_START,
    endYear: MAIN_BUILDOUT_END,
    steps: MAIN_BUILDOUT_STEPS, // exact 2 weeks per scroll step
    isBuildPeriod: true,
    cadenceLabel: "2 wks/step · Home Build",
    shortStepLabel: "2w",
  },
  {
    id: "post_buildout_quiet",
    label: "Established Neighborhood",
    startYear: MAIN_BUILDOUT_END,
    endYear: INFILL_BUILD_START,
    steps: 16, // ~6.0 months per scroll step
    isBuildPeriod: false,
    cadenceLabel: "~6 mos/step · Quiet Era",
    shortStepLabel: "6m",
  },
  {
    id: "final_infill_build",
    label: "Final Lot Infill Build",
    startYear: INFILL_BUILD_START,
    endYear: INFILL_BUILD_END,
    steps: INFILL_BUILD_STEPS, // exact 2 weeks per scroll step
    isBuildPeriod: true,
    cadenceLabel: "2 wks/step · Home Build",
    shortStepLabel: "2w",
  },
  {
    id: "present_maturation",
    label: "Maturing Canopy",
    startYear: INFILL_BUILD_END,
    endYear: TIMELINE_END_YEAR,
    steps: 22, // ~5.9 months per scroll step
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

export const TOTAL_TIMELINE_STEPS = accumStep; // 262 staggered scroll positions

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
  const s = clampStepIndex(stepIndex);
  for (let i = 0; i < TIMELINE_SEGMENTS.length; i++) {
    const seg = TIMELINE_SEGMENTS[i];
    if (s <= seg.endStep) return seg;
  }
  return TIMELINE_SEGMENTS[TIMELINE_SEGMENTS.length - 1];
}

export function getSegmentForYear(year: number): TimelineSegment {
  const y = clampYear(year);
  for (let i = 0; i < TIMELINE_SEGMENTS.length; i++) {
    const seg = TIMELINE_SEGMENTS[i];
    if (y <= seg.endYear + 1e-6) return seg;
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
    if (y <= seg.endYear + 1e-6 || i === TIMELINE_SEGMENTS.length - 1) {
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

export function progressToStepIndex(progress01: number): number {
  const clamped = Math.max(0, Math.min(1, progress01));
  return clampStepIndex(clamped * TOTAL_TIMELINE_STEPS);
}

export function progressToStaggeredYear(progress01: number): number {
  return stepIndexToYear(progressToStepIndex(progress01));
}

export function stepIndexToProgress(stepIndex: number): number {
  return clampStepIndex(stepIndex) / Math.max(1, TOTAL_TIMELINE_STEPS);
}

export function yearToProgress(year: number): number {
  return yearToStepIndexFloat(year) / Math.max(1, TOTAL_TIMELINE_STEPS);
}

export function formatTimelineDate(year: number): string {
  const clamped = clampYear(year);
  const wholeYear = Math.floor(clamped);
  const frac = Math.max(0, clamped - wholeYear);
  const monthIdx = Math.min(11, Math.floor(frac * 12));
  const seg = getSegmentForYear(clamped);
  if (seg.isBuildPeriod) {
    const weekNum = Math.min(52, Math.floor(frac * 52) + 1);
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
