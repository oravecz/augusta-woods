// Compile visually reviewed original documents into the offline animation dataset.
// Run after the three independent reviews: bun scripts/build-construction-history.ts
const directory = "output/research/construction-records";
const manifest = await Bun.file(`${directory}/manifest.json`).json();
const files = new Map<string, any>(manifest.properties.flatMap((p: any) => p.files).map((f: any) => [f.filename, f]));
const expected = new Map<string, any>(manifest.properties.map((p: any) => [p.parcelNo, p]));
const properties: any[] = [];
const seen = new Set<string>();
function validateDate(value: string) {
  const timestamp = Date.parse(`${value}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(timestamp)
    || new Date(timestamp).toISOString().slice(0, 10) !== value) throw new Error(`Invalid date: ${value}`);
}
function validateSource(item: any) {
  const file = files.get(item.sourceFile);
  if (!file || !Number.isInteger(item.page) || item.page < 1 || item.page > file.pageCount) {
    throw new Error(`Invalid source: ${item.sourceFile} page ${item.page}`);
  }
}
for (let batch = 1; batch <= 3; batch++) {
  const review = await Bun.file(`${directory}/reviews/batch-${batch}.json`).json();
  for (const home of review.properties) {
    const identity = expected.get(home.parcelNo);
    if (!identity || identity.address !== home.address || seen.has(home.parcelNo)) throw new Error(`Invalid identity: ${home.address}`);
    seen.add(home.parcelNo);
    for (const permit of home.permits) {
      if (permit.issuedDate) validateDate(permit.issuedDate);
      validateSource(permit);
    }
    for (const event of home.events) {
      validateDate(event.date);
      validateSource(event);
      // These drawings explicitly describe a foundation-only state. A generic
      // foundation-location measurement of a house footprint is NOT sufficient.
      if (event.kind === "as-built-survey" && (
        (home.address === "4907 AUGUSTA WOODS CT" && event.date === "2004-09-14")
        || (home.address === "7582 AUGUSTA WOODS TER" && event.date === "2003-08-06")
      )) event.kind = "foundation-observed";
      if (event.kind === "other" && event.date === "2006-03-08"
        && ["4802 AUGUSTA WOODS CT", "4832 AUGUSTA WOODS CT"].includes(home.address)) {
        event.kind = "site-incomplete-notice";
      }
      if (event.kind === "other" && home.address === "7483 AUGUSTA WOODS TER"
        && event.date === "2004-01-29" && event.detail.includes("Date of Inspection")) {
        event.kind = "site-completion-unverified";
      }
    }
    const sources = [...new Set<string>([...home.permits, ...home.events].map((e: any) => e.sourceFile))]
      .map(filename => ({ file: filename, url: files.get(filename).source, pages: files.get(filename).pageCount }));
    properties.push({ ...home, sources });
  }
}
if (seen.size !== expected.size) throw new Error(`Coverage incomplete: ${seen.size}/${expected.size}`);
properties.sort((a, b) => a.address.localeCompare(b.address));
const output = {
  schemaVersion: 1,
  sourcePortal: manifest.sourcePortal,
  reviewedAt: "2026-12-23",
  method: "Dates visually reviewed in original township files. Permits are animation start proxies, not observed digging dates. Final zoning/site approvals are named as such. Missing endpoints remain estimates.",
  properties,
};
await Bun.write("data/processed/construction_history.json", JSON.stringify(output, null, 2) + "\n");
const newHomes = properties.filter(p => p.yearBuilt >= 1990);
console.log(JSON.stringify({ properties: properties.length, newHomes: newHomes.length,
  withPermitDates: newHomes.filter(p => p.permits.some((x: any) => x.issuedDate)).length,
  withFinalCertificates: newHomes.filter(p => p.events.some((e: any) => e.kind === "zoning-compliance")).length,
  withTemporaryCertificates: newHomes.filter(p => p.events.some((e: any) => e.kind === "temporary-compliance")).length,
  events: properties.reduce((n, p) => n + p.events.length, 0),
}, null, 2));
