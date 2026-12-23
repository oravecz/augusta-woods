// Regenerate the reviewable per-home table from the same timing used by the scene.
import { CONSTRUCTION_HISTORY, formatConstructionEndpoint, getConstructionTiming } from "../src/data/constructionTiming";
import { mkdir } from "node:fs/promises";

const root = "output/research/construction-records";
await mkdir(root, { recursive: true });
await mkdir("docs", { recursive: true });
const code = String.fromCharCode(96);
const rows = CONSTRUCTION_HISTORY.map(record => {
  const timing = getConstructionTiming({ ...record, isAugustaWoods: true });
  const latestTemporary = record.events.filter(e => e.kind === "temporary-compliance").at(-1)?.date ?? "";
  return {
    address: record.address, lot: record.lot, parcel: record.parcelNo, auditor_year: record.yearBuilt,
    start_reference: formatConstructionEndpoint(timing, "start"), start_basis: timing.startLabel,
    start_is_estimate: timing.startEstimated, finish_reference: formatConstructionEndpoint(timing, "end"),
    finish_basis: timing.endLabel, finish_is_estimate: timing.endEstimated,
    permit_date: timing.startDate ?? "", final_reference_date: timing.endDate ?? "", latest_temporary: latestTemporary,
    animation_start_decimal_year: timing.startYear, animation_end_decimal_year: timing.endYear,
    evidence_coverage: record.coverage, source_files: [...new Set([...record.permits, ...record.events].map(e => e.sourceFile))].join("; "),
    notes: record.notes.join("; "),
  };
});
const quote = (value: unknown) => `"${String(value).replaceAll('"', '""')}"`;
await Bun.write(`${root}/chronology-summary.csv`, [Object.keys(rows[0]).map(quote).join(","),
  ...rows.map(row => Object.values(row).map(quote).join(","))].join("\n") + "\n");
const newHomes = rows.filter(row => row.auditor_year >= 1990);
const countPermits = newHomes.filter(row => row.permit_date).length;
const countFinal = newHomes.filter(row => !row.finish_is_estimate).length;
const escape = (text: string) => text.replaceAll("|", "\\|").replaceAll("\n", " ");
const table = rows.map(row => `| ${row.address} | ${row.start_reference} | ${row.finish_reference} | ${row.finish_is_estimate ? "Estimated finish" : row.finish_basis} |`).join("\n");
await Bun.write("docs/construction-history.md", `# Construction dates and evidence

The scene uses one chronology for all **44 residences**: 42 subdivision homes and the two older houses. Original documents were visually reviewed, matched by legal lot and parcel, and compiled into [construction_history.json](../data/processed/construction_history.json).

For the 42 subdivision homes, **${countPermits} have dated permit evidence** and **${countFinal} have a documented final zoning certificate or passed original site inspection**. The other ${42 - countFinal} finishes remain estimates. Permits are start proxies, not observed digging dates. No exact first excavation day was established in this review. The two pre-subdivision homes retain clearly marked annual estimates.

Each record in that file cites its original document's filename, download URL and page. The downloaded packets, their manifest and a summary CSV stay in the untracked ${code}output/research/${code} folder, because the permit files contain residents' contact details. The packet corpus contains 74 original public files, including later files which preserve useful original-era surveys; it does not imply 74 original home permits.

## How the scene uses the evidence

- A legible original house-permit date sets the animation's **start proxy**, labeled as an estimate of construction start. Calendar dates retain actual leap-year/day precision.
- A final zoning certificate sets an endpoint labeled **Zoning compliance approved**. A documented original site pass without a final certificate is labeled **Site inspection passed**. Neither is presented as a verified last day of physical work.
- Explicit foundation observations and later incomplete/passed site inspections anchor continuous progress. Generic foundation-footprint measurements are not automatically treated as proof that framing had not begun. Unobserved intermediate stages remain interpolated estimates.
- Temporary approval is never relabeled as a final certificate. If only temporary/unfinished-site evidence survives, the scene uses an **explicitly estimated two-month site-finish tail** after the last such event. This is a display estimate, not an observed completion or a recorded deadline.
- Without a completion record, a dated permit uses a nine-month estimated window unless later unfinished/foundation evidence requires an extension. With only an Auditor year, the nine-month window is an annual estimate ending near that year's end. The two pre-1990 houses keep their half-year rise and have no truck routine.
- Trucks, excavation, building appearance, tree clearance, completion counts, focus and drone choreography use the same progress. Outbuildings still render, but a parcel counts as one residence.
- Active scroll eras are derived from these windows: main buildout includes 7504's October 12, 2006 approval; infill starts with 7572's August 11, 2015 permit and includes its explicitly estimated 2016 finish. Step count is computed, currently 261.

## Per-home animation references

Every start below is a proxy or estimate. A ${code}c.${code} prefix marks an estimated month/year. The finish basis distinguishes documented approvals from estimates.

| Address | Start reference | Finish reference | Finish basis |
| --- | --- | --- | --- |
${table}

## Corrections and remaining gaps

Original lot descriptions corrected portal-index mistakes: Tempesta permit 2000604 belongs to **7534 Frasier Road, lot 3876**, despite being indexed as 7522; permit 20020061 is a later **Frasier** addition and not the original 7582 Terrace house. Catalog dates in the 2010s for some original 2002 permits were replaced by the actual issuance dates visible on the originals. Fax/receipt dates and temporary-certificate deadlines are not treated as construction observations. Conflicting annotations remain in each record's notes.

For 7504, the model no longer completes on January 1, 2006: it follows the December 8, 2005 permit, February 1, 2006 foundation observation, September 20 unfinished-site inspection, October 10 pass and October 12 zoning certificate. For 7572, construction no longer occurs in 2014 before its August 2015 permit; its final completion record remains unavailable.

To replace the remaining estimates, obtain the county's original building permit/footing/foundation/framing/final inspection histories and occupancy records. No request for them has been sent.

## Reproducing the data

1. Run ${code}bun scripts/fetch-construction-records.ts${code} to retrieve public township catalogs and matching files.
2. Run ${code}uv run --no-project --with pymupdf python scripts/extract-construction-records.py${code} to prepare searchable page text and review images. OCR is only a locator; visually verify dates on originals.
3. Review the property batches using the evidence rules above, preserving missing/ambiguous cases and source pages.
4. Run ${code}bun scripts/build-construction-history.ts${code} to validate identities, dates and source references and generate the offline dataset.
5. Run ${code}bun scripts/report-construction-history.ts${code} to update this table and the CSV.

Validation: ${code}bun scripts/check-construction-timing.ts${code}, ${code}bun scripts/check-construction-camera.ts${code}, ${code}bun scripts/check-construction-rendering.ts${code}, existing canopy/pre-development checks, and ${code}bun run build${code}.

Source: Genoa Township's public zoning records and the Delaware County, Ohio Auditor's parcel/GIS data. Reviewed December 23, 2026. The production build uses the checked-in JSON and needs no record downloads.
`);
console.log(`${rows.length} home windows reported; ${countPermits} permit dates; ${countFinal} documented finish references.`);
