import type { JoinedBuilding, OwnershipTransfer } from "../types/spatial";
import { SCHOTTENSTEIN_BOUGHT } from "../scene/landOwners";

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

const UPPERCASE_TOKENS = new Set([
  "LLC",
  "LLP",
  "LP",
  "HOA",
  "NA",
  "USA",
  "OH",
  "II",
  "III",
  "IV",
  "M/I",
  "KP",
  "ETAL",
]);

const SPECIAL_CASE_TOKENS: Record<string, string> = {
  INC: "Inc.",
  LTD: "Ltd.",
  CORP: "Corp.",
  CO: "Co.",
  JR: "Jr.",
  SR: "Sr.",
  AND: "and",
  OF: "of",
  THE: "the",
  COTRUSTEE: "Co-Trustee",
  COTRUSTEES: "Co-Trustees",
};

const ENTITY_HINT_RE =
  /\b(LLC|LLP|LP|LTD|INC|CORP|CORPORATION|COMPANY|HOMES|BUILDERS|CONSTRUCTION|DEVELOPMENT|PROPERTIES|RELOCATION|REALTY|ENTERPRISES|GROUP|ASSOCIATES|PARTNERS|BANK|MORTGAGE|HOLDINGS|LAND|INVESTMENTS)\b/i;

function titleCaseToken(token: string, index: number): string {
  if (!token) return token;
  if (token === "&") return "&";

  const upper = token.toUpperCase();
  if (UPPERCASE_TOKENS.has(upper)) return upper;
  if (upper in SPECIAL_CASE_TOKENS) {
    // Keep leading "The"/"Of"/"And" capitalized if first word
    const mapped = SPECIAL_CASE_TOKENS[upper];
    if (index === 0 && mapped[0] === mapped[0].toLowerCase()) {
      return `${mapped[0].toUpperCase()}${mapped.slice(1)}`;
    }
    return mapped;
  }

  // Handle slash or hyphen compound names (e.g. M/I, Farley-Cabungcal)
  if (token.includes("/")) {
    return token.split("/").map((part, idx) => titleCaseToken(part, idx)).join("/");
  }
  if (token.includes("-")) {
    return token.split("-").map((part, idx) => titleCaseToken(part, idx)).join("-");
  }
  if (token.includes("'")) {
    return token
      .split("'")
      .map((part, idx) =>
        idx === 0 && part.length === 1
          ? part.toUpperCase()
          : titleCaseToken(part, idx)
      )
      .join("'");
  }

  // Scottish/Irish Mc* surnames (e.g., McKnight, McConaha, McCollum)
  if (/^MC[A-Z]{3,}$/.test(upper)) {
    return `Mc${upper[2]}${upper.slice(3).toLowerCase()}`;
  }

  // Single middle initial
  if (upper.length === 1) return upper;

  return `${upper[0]}${upper.slice(1).toLowerCase()}`;
}

/**
 * Format an official Delaware County Auditor ALL-CAPS owner string into clean,
 * readable mixed case while preserving original deed word order and entity acronyms.
 */
export function formatOwnerName(raw: string): string {
  const cleaned = raw
    .replace(/\s*@\s*\(?\d+\)?\s*$/g, "")
    .replace(/\bCO\s+TRUSTEES\b/gi, "COTRUSTEES")
    .replace(/\bCO\s+TRUSTEE\b/gi, "COTRUSTEE")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return "—";

  return cleaned
    .split(" ")
    .map((token, idx) => titleCaseToken(token, idx))
    .join(" ");
}

/**
 * Format an ISO YYYY-MM-DD transfer date into concise "Mon YYYY".
 */
export function formatIsoMonthYear(isoDate: string): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})/);
  if (!m) return isoDate;
  const monthIdx = Math.max(0, Math.min(11, Number(m[2]) - 1));
  return `${MONTH_ABBR[monthIdx]} ${m[1]}`;
}

/**
 * Format the timeline fractional year into a concise "Mon YYYY" label for the popup.
 */
export function formatTimelineMonthYear(year: number): string {
  const wholeYear = Math.floor(year);
  const frac = Math.max(0, year - wholeYear);
  const monthIdx = Math.min(11, Math.floor(frac * 12));
  return `${MONTH_ABBR[monthIdx]} ${wholeYear}`;
}

export interface ResolvedOwnerForDate {
  displayName: string;
  roleLabel: string;
  sinceLabel: string;
  isRecorded: boolean;
  transfer: OwnershipTransfer | null;
}

/**
 * Resolve the official homeowner/owner of record for a building at the active
 * timeline date using chronological Delaware County Auditor deed transfers.
 */
export function resolveOwnerForDate(
  building: JoinedBuilding,
  timelineYear: number
): ResolvedOwnerForDate {
  const asOfLabel = formatTimelineMonthYear(timelineYear);
  const history = building.ownershipHistory;

  if (history.length > 0) {
    let matched: OwnershipTransfer | null = null;
    for (let i = 0; i < history.length; i++) {
      if (history[i].year <= timelineYear + 1e-5) {
        matched = history[i];
      } else {
        break;
      }
    }

    if (matched) {
      const isEntity = ENTITY_HINT_RE.test(matched.owner);
      return {
        displayName: formatOwnerName(matched.owner),
        roleLabel: isEntity
          ? `Owner of Record · ${asOfLabel}`
          : `Homeowner · ${asOfLabel}`,
        sinceLabel: `Since ${formatIsoMonthYear(matched.date)}`,
        isRecorded: true,
        transfer: matched,
      };
    }

    const earliest = history[0];
    return {
      displayName: "Not on record",
      roleLabel: `Homeowner · ${asOfLabel}`,
      sinceLabel: `Records start ${formatIsoMonthYear(earliest.date)}`,
      isRecorded: false,
      transfer: null,
    };
  }

  if (building.currentOwner) {
    const isEntity = ENTITY_HINT_RE.test(building.currentOwner);
    return {
      displayName: formatOwnerName(building.currentOwner),
      roleLabel: isEntity
        ? `Owner of Record · ${asOfLabel}`
        : `Homeowner · ${asOfLabel}`,
      sinceLabel: "Current Auditor record",
      isRecorded: true,
      transfer: null,
    };
  }

  return {
    displayName: "—",
    roleLabel: `Homeowner · ${asOfLabel}`,
    sinceLabel: "",
    isRecorded: false,
    transfer: null,
  };
}

/**
 * Format lot acreage cleanly for the property hover popup.
 */
export function formatLotAcreage(
  lotAcres: number | null,
  source: "deeded" | "gis" | null
): string {
  if (lotAcres === null || !Number.isFinite(lotAcres) || lotAcres <= 0) {
    return "—";
  }
  if (source === "deeded") {
    const formatted = lotAcres.toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 3,
    });
    return `${formatted} ac`;
  }
  return `${lotAcres.toFixed(2)} ac`;
}

/**
 * Tract sizes before platting, by parcel; the Auditor's parcel data only has today's lots.
 */
const PRE_PLAT_ACRES: Record<string, Array<{ until: number; acres: number }>> = {
  // 7528, Blocks: 49.9 ac bought in 1984 (DB 460/527) less the Pingue tract; 24.90 on the 1981 tax map.
  // The east end went to M/I Schottenstein Homes for Highland Lakes; see SCHOTTENSTEIN_BOUGHT for its date.
  "31733203008000": [
    { until: SCHOTTENSTEIN_BOUGHT, acres: 24.9 },
    { until: 2001.65479, acres: 15.184 },
  ],
  // 4914, Pingues: 24.952 ac until 19.973 ac was sold in 1996 (DB 605/124), then the 5.001 ac kept
  "31733201014001": [
    { until: 1996.39344, acres: 24.952 },
    { until: 2000.27869, acres: 5.001 },
  ],
};

/**
 * Format the acreage that went with a home at the active timeline date.
 */
export function formatLotAcreageForDate(
  building: JoinedBuilding,
  timelineYear: number
): string {
  const tract = PRE_PLAT_ACRES[building.parcelNo]?.find(
    (t) => timelineYear < t.until
  );
  return tract
    ? formatLotAcreage(tract.acres, "deeded")
    : formatLotAcreage(building.lotAcres, building.lotAcresSource);
}
