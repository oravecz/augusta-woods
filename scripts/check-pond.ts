// Self-check for the pond and the ground heights it sits in: bun scripts/check-pond.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createDemSampler } from "../src/data/spatialLoader";
import {
  POND_1997,
  POND_TODAY,
  groundBefore,
  groundToday,
  pondReshaped01,
  shoreDistance,
  waterLevel,
} from "../src/scene/pond";

const data = (name: string) => readFileSync(new URL(`../data/processed/${name}`, import.meta.url));
const heights = data("dem_heightmap_f32.bin");
const dem = createDemSampler(
  JSON.parse(data("subdivision-manifest.json").toString()),
  new Float32Array(heights.buffer, heights.byteOffset, heights.byteLength / 4)
);
const water = waterLevel(dem);
const grid = Array.from({ length: 60 * 60 }, (_, i) => [-390 + (i % 60) * 2, -165 + Math.floor(i / 60) * 2]);

// The DEM's flat water lines up with the pond in the aerials, which fails if the raster is stretched or shifted
const wet = grid.filter(([x, z]) => shoreDistance(POND_TODAY, x, z) < -4);
const level = wet.filter(([x, z]) => Math.abs(dem.sampleRelativeY(x, z) - water) < 0.2);
assert.ok(wet.length > 400 && level.length / wet.length > 0.95, `${level.length} of ${wet.length} level`);

// Water shows exactly inside the shoreline of the day, apart from low spots right at the edge
for (const [pond, ground] of [[POND_1997, groundBefore], [POND_TODAY, groundToday]] as const) {
  for (const [x, z] of grid) {
    const shore = shoreDistance(pond, x, z);
    if (shore < 0) assert.ok(ground(dem, x, z) < water, `dry inside at ${x},${z}`);
    const underSheet = Math.min(shoreDistance(POND_1997, x, z), shoreDistance(POND_TODAY, x, z)) < 0;
    if (shore > 1 && underSheet) assert.ok(ground(dem, x, z) > water, `wet outside at ${x},${z}`);
  }
}

// Old shape through the 1997 aerial, today's by the 2002 one
assert.equal(pondReshaped01(1984), 0);
assert.equal(pondReshaped01(1997.9), 0);
assert.equal(pondReshaped01(2002), 1);
console.log("pond ok");
