// Download public township files for the subdivision's homes; never requires credentials.
// Run: bun scripts/fetch-construction-records.ts
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve("output/research/construction-records");
const api = "https://publicaccess.co.delaware.oh.us/genoarecords/api";
interface CatalogRecord {
  ID: string;
  Name: string;
  DisplayColumnValues: { Value: string; RawValue: string | null }[];
}
const parcels = (await Bun.file("data/processed/parcels_meters.geojson").json()).features;
const properties = parcels
  .map((f: any) => f.properties)
  .filter((p: any) => String(p.SUB_NAME ?? "").startsWith("AUGUSTA WOODS") && p.YRBUILT >= 1800)
  .map((p: any) => ({
    parcelNo: String(p.PARCEL_NO), address: String(p.ADDR1),
    lot: String(p.LEGAL).split("^")[0].trim(), yearBuilt: Number(p.YRBUILT),
    phase: String(p.SUB_NAME).includes("2") ? 2 : 1,
    files: [] as any[],
  }))
  .sort((a: any, b: any) => a.address.localeCompare(b.address));

await mkdir(root, { recursive: true });
async function request(path: string, body: unknown) {
  const r = await fetch(`${api}/${path}`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body), signal: AbortSignal.timeout(45000),
  });
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r.json();
}
const searches = [
  { label: "subdivision", keyword: 381, value: "*Augusta Woods*" },
  { label: "augusta-address", keyword: 377, value: "*Augusta*" },
  { label: "frasier-address", keyword: 377, value: "*Frasier*" },
];
const catalog = new Map<string, CatalogRecord>();
for (const search of searches) {
  const result = await request("CustomQuery/KeywordSearch", {
    QueryID: 127, Keywords: [{ ID: search.keyword, Value: search.value, KeywordOperator: "=" }], QueryLimit: 1000,
  });
  if (result.Truncated) throw new Error(`${search.label}: truncated catalog`);
  await Bun.write(`${root}/catalog-${search.label}.json`, JSON.stringify(result, null, 2));
  // The portal can issue different opaque download handles for the same indexed record.
  // Deduplicate by the catalog's record description and fields, not its download handle.
  for (const row of result.Data ?? []) catalog.set(JSON.stringify([row.Name, row.DisplayColumnValues.map((c: any) => c.Value)]), row);
  console.log(`${search.label}: ${result.Data?.length ?? 0} records`);
}
function key(address: string): string | null {
  const n = address.match(/^\s*(\d+)/)?.[1];
  if (!n) return null;
  if (/AUGUST/i.test(address)) return `augusta-${n}`;
  if (/FRASIER|FRAISER/i.test(address)) return `frasier-${n}`;
  return null;
}
const byAddress = new Map(properties.map((p: any) => [key(p.address), p]));
const jobs: Array<{ property: any; row: CatalogRecord; file: any }> = [];
const names = new Set<string>();
for (const row of catalog.values()) {
  const v = row.DisplayColumnValues.map(c => c.Value ?? "");
  const property: any = byAddress.get(key(v[2]) ?? "");
  if (!property) continue;
  const stem = `${v[1]}-${property.address.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  let filename = `${stem}.pdf`, suffix = 2;
  while (names.has(filename)) filename = `${stem}-${suffix++}.pdf`;
  names.add(filename);
  const file = {
    filename, absolutePath: `${root}/${filename}`, permitNumber: v[1],
    catalogDecisionDate: v[0] || null, indexedAddress: v[2], indexedType: v[4],
    description: v[5], catalogName: row.Name,
    source: `${api}/Document/${encodeURIComponent(row.ID)}/?ViewerMode=PDF`,
  };
  property.files.push(file);
  jobs.push({ property, row, file });
}
let cursor = 0, completed = 0;
await Promise.all(Array.from({ length: 4 }, async () => {
  while (cursor < jobs.length) {
    const { file } = jobs[cursor++];
    let bytes: Uint8Array;
    const cached = Bun.file(file.absolutePath);
    if (await cached.exists()) bytes = new Uint8Array(await cached.arrayBuffer());
    else {
      const r = await fetch(file.source, { signal: AbortSignal.timeout(45000) });
      if (!r.ok) throw new Error(`${file.filename}: HTTP ${r.status}`);
      bytes = new Uint8Array(await r.arrayBuffer());
    }
    if (new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") throw new Error(`${file.filename}: not a PDF`);
    if (!(await cached.exists())) await Bun.write(file.absolutePath, bytes);
    file.bytes = bytes.length;
    completed++;
    if (completed % 10 === 0 || completed === jobs.length) console.log(`Downloaded ${completed}/${jobs.length}`);
  }
}));
const manifest = { retrievedAt: new Date().toISOString(), sourcePortal: api.replace(/\/api$/, "/"), properties };
await Bun.write(`${root}/manifest.json`, JSON.stringify(manifest, null, 2));
for (let batch = 0; batch < 3; batch++) {
  await Bun.write(`${root}/batch-${batch + 1}.json`, JSON.stringify({ ...manifest, properties: properties.slice(batch * 15, (batch + 1) * 15) }, null, 2));
}
console.log(`${properties.length} properties; ${jobs.length} files; ${properties.filter((p: any) => !p.files.length).length} properties without indexed files.`);
