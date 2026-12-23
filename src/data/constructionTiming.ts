import history from "../../data/processed/construction_history.json";

export const FALLBACK_BUILD_DURATION_YEARS = 0.75;

export interface ConstructionEvent {
  date: string;
  kind: string;
  sourceFile: string;
  page: number;
  detail: string;
}

export interface ConstructionHistoryRecord {
  parcelNo: string;
  address: string;
  lot: string;
  yearBuilt: number;
  permits: Array<{
    number: string;
    issuedDate: string | null;
    sourceFile: string;
    page: number;
    status: string;
    notes?: string;
  }>;
  events: ConstructionEvent[];
  notes: string[];
  coverage: string;
}

export interface ConstructionTiming {
  startYear: number;
  endYear: number;
  startDate: string | null;
  endDate: string | null;
  startLabel: string;
  endLabel: string;
  startEstimated: boolean;
  endEstimated: boolean;
  record: ConstructionHistoryRecord | null;
  anchors: Array<{ year: number; progress: number }>;
}

interface PropertyIdentity {
  parcelNo?: string;
  address: string;
  yearBuilt: number;
  isAugustaWoods?: boolean;
}

export const CONSTRUCTION_HISTORY = history.properties as ConstructionHistoryRecord[];
const recordsByParcel = new Map(CONSTRUCTION_HISTORY.map(r => [r.parcelNo, r]));
const addressKey = (address: string) => address.toUpperCase().replace(/TERRACE\b/g, "TER")
  .replace(/COURT\b/g, "CT").replace(/ROAD\b/g, "RD").replace(/\s+/g, " ").trim();
const recordsByAddress = new Map(CONSTRUCTION_HISTORY.map(r => [addressKey(r.address), r]));
const cache = new Map<string, ConstructionTiming>();

/** Decimal years use the actual calendar length, including leap years. */
export function constructionDateToYear(iso: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) throw new Error(`Invalid construction date: ${iso}`);
  const ms = Date.parse(`${iso}T00:00:00Z`);
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== iso) {
    throw new Error(`Invalid construction date: ${iso}`);
  }
  const year = Number(iso.slice(0, 4));
  return year + (ms - Date.UTC(year, 0, 1)) / (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1));
}

const eventYear = (event: ConstructionEvent) => constructionDateToYear(event.date);

/**
 * An animation window, with its evidence explicitly identified. A zoning permit is
 * a start proxy, never an asserted first digging date. Unknown endpoints remain estimates.
 */
export function getConstructionTiming(property: PropertyIdentity): ConstructionTiming {
  const key = `${property.parcelNo ?? ""}|${addressKey(property.address)}|${property.yearBuilt}|${property.isAugustaWoods}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const record = recordsByParcel.get(property.parcelNo ?? "")
    ?? recordsByAddress.get(addressKey(property.address)) ?? null;
  const subdivision = property.isAugustaWoods ?? Boolean(record);
  const legacy = property.yearBuilt < 1990;
  const yearEnd = constructionDateToYear(`${property.yearBuilt}-12-31`);
  let endYear = subdivision && !legacy ? yearEnd : property.yearBuilt;
  let startYear = endYear - (legacy ? 0.5 : FALLBACK_BUILD_DURATION_YEARS);
  let startDate: string | null = null;
  let endDate: string | null = null;
  let startLabel = "Estimated start · Auditor year only";
  let endLabel = "Estimated completion · Auditor year only";
  let endEstimated = true;
  const events = (record?.events ?? []).slice().sort((a, b) => a.date.localeCompare(b.date));
  const permits = (record?.permits ?? []).filter(p => p.issuedDate && p.status !== "cancelled")
    .sort((a, b) => a.issuedDate!.localeCompare(b.issuedDate!));
  if (permits[0]?.issuedDate) {
    startDate = permits[0].issuedDate;
    startYear = constructionDateToYear(startDate);
    startLabel = "Start estimate · zoning permit issued";
  }
  const incompleteKinds = ["zoning-inspection-failed", "site-incomplete-notice", "site-completion-unverified"];
  const lastIncomplete = events.filter(e => incompleteKinds.includes(e.kind) && eventYear(e) > startYear).at(-1);
  const foundations = events.filter(e => e.kind === "foundation-observed" && eventYear(e) > startYear);
  const latestUnfinishedYear = Math.max(startYear, lastIncomplete ? eventYear(lastIncomplete) : -Infinity,
    foundations.at(-1) ? eventYear(foundations.at(-1)!) : -Infinity);
  const finals = events.filter(e => ["zoning-compliance", "building-occupancy", "building-final"].includes(e.kind)
    && eventYear(e) > startYear && eventYear(e) >= latestUnfinishedYear);
  // Prefer the township's completed site/occupancy authorization to a temporary approval.
  const final = finals.find(e => e.kind === "zoning-compliance") ?? finals[0]
    ?? events.find(e => e.kind === "zoning-inspection-passed" && eventYear(e) > startYear
      && eventYear(e) >= latestUnfinishedYear);
  if (final) {
    endDate = final.date;
    endYear = eventYear(final);
    endLabel = final.kind === "zoning-compliance" ? "Zoning compliance approved"
      : final.kind === "zoning-inspection-passed" ? "Site inspection passed"
        : final.kind === "building-occupancy" ? "Building occupancy approved" : "Building final approved";
    endEstimated = false;
  } else if (startDate) {
    // A missing final record must not collapse a late-year permit into January 1.
    endYear = startYear + FALLBACK_BUILD_DURATION_YEARS;
    endLabel = "Estimated completion · final record unavailable";
  }
  const temporary = events.filter(e => e.kind === "temporary-compliance" && eventYear(e) > startYear).at(-1);
  if (endEstimated && (temporary || lastIncomplete)) {
    // Preserve unfinished-site evidence. The two-month tail is an explicit animation
    // estimate, not a recorded deadline or a claim that landscaping finished that day.
    endYear = Math.max(temporary ? eventYear(temporary) : -Infinity,
      lastIncomplete ? eventYear(lastIncomplete) : -Infinity) + 1 / 6;
    endLabel = "Estimated site finish · final record unavailable";
  }
  if (endEstimated && foundations.at(-1) && eventYear(foundations.at(-1)!) >= endYear) {
    endYear = eventYear(foundations.at(-1)!) + FALLBACK_BUILD_DURATION_YEARS * 0.64;
  }
  const foundation = events.find(e => e.kind === "foundation-observed" && eventYear(e) < endYear);
  if (!startDate && foundation) {
    // At a minimum, do not put the entire animation after an observed foundation.
    startYear = Math.min(startYear, eventYear(foundation) - 0.2);
    startLabel = "Estimated start · foundation observation";
  }
  if (endYear <= startYear) throw new Error(`Reversed construction window: ${property.address}`);
  const anchors = [{ year: startYear, progress: 0 }];
  if (foundation && eventYear(foundation) > startYear && eventYear(foundation) < endYear) {
    anchors.push({ year: eventYear(foundation), progress: 0.36 });
  }
  const site = [temporary, lastIncomplete].filter((e): e is ConstructionEvent => Boolean(e))
    .filter(e => eventYear(e) > anchors.at(-1)!.year && eventYear(e) < endYear)
    .sort((a, b) => a.date.localeCompare(b.date)).at(-1);
  if (site) anchors.push({ year: eventYear(site), progress: 0.96 });
  const passed = events.find(e => e.kind === "zoning-inspection-passed"
    && eventYear(e) > anchors.at(-1)!.year && eventYear(e) < endYear);
  if (passed) anchors.push({ year: eventYear(passed), progress: 0.995 });
  anchors.push({ year: endYear, progress: 1 });
  const result: ConstructionTiming = {
    startYear, endYear, startDate, endDate, startLabel, endLabel,
    startEstimated: true, endEstimated, record, anchors,
  };
  cache.set(key, result);
  return result;
}

/** Continuous and reversible; observed stage anchors take priority over uniform duration. */
export function constructionProgressAtYear(year: number, timing: ConstructionTiming): number {
  const knots = timing.anchors;
  let left = knots[0], right = knots[1];
  for (let i = 1; i < knots.length; i++) {
    left = knots[i - 1]; right = knots[i];
    if (year <= right.year) break;
  }
  return left.progress + (year - left.year) / (right.year - left.year) * (right.progress - left.progress);
}

export function constructionYearAtProgress(progress: number, timing: ConstructionTiming): number {
  const knots = timing.anchors;
  let left = knots[0], right = knots[1];
  for (let i = 1; i < knots.length; i++) {
    left = knots[i - 1]; right = knots[i];
    if (progress <= right.progress) break;
  }
  return left.year + (progress - left.progress) / (right.progress - left.progress) * (right.year - left.year);
}

export function timingForAddress(address: string, yearBuilt: number): ConstructionTiming {
  return getConstructionTiming({ address, yearBuilt, isAugustaWoods: true });
}

export function formatConstructionEndpoint(timing: ConstructionTiming, endpoint: "start" | "end"): string {
  const iso = endpoint === "start" ? timing.startDate : timing.endDate;
  const year = endpoint === "start" ? timing.startYear : timing.endYear;
  if (iso) return new Intl.DateTimeFormat("en-US", {
    year: "numeric", month: "short", day: "numeric", timeZone: "UTC",
  }).format(new Date(`${iso}T00:00:00Z`));
  const calendarYear = Math.floor(year);
  const date = new Date(Date.UTC(calendarYear, 0, 1) + (year - calendarYear)
    * (Date.UTC(calendarYear + 1, 0, 1) - Date.UTC(calendarYear, 0, 1)));
  return `c. ${new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", timeZone: "UTC" }).format(date)}`;
}
