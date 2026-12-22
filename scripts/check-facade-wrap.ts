// Self-check for the elevation photo wrap: bun scripts/check-facade-wrap.ts
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { FACADE_PHOTOS } from "../src/scene/facadePhotos";
import { FACADE_SIDES, paintFacadePhoto, planFacadeWrap } from "../src/scene/facadeWrap";

// L-shaped house: 10m wide main block with a 4m wide wing jutting south on the right
const L: Array<[number, number]> = [[0, 0], [10, 0], [10, 9], [6, 9], [6, 5], [0, 5]];
const turn = ([x, z]: [number, number]): [number, number] => {
  const a = 0.5;
  return [x * Math.cos(a) - z * Math.sin(a), x * Math.sin(a) + z * Math.cos(a)];
};

for (const pts of [L, L.map(turn)]) {
  const faces = planFacadeWrap(pts);
  for (let side = 0; side < 4; side++) {
    // Visible faces tile the side exactly once: nothing repeats, nothing is missing
    const seen = faces.filter((f) => f.side === side && f.exposed).sort((p, q) => p.uB - q.uB);
    let u = 0;
    for (const f of seen) {
      assert.ok(Math.abs(f.uB - u) < 1e-6, `${FACADE_SIDES[side]} gap/overlap at ${u}`);
      u = f.uA;
    }
    assert.ok(Math.abs(u - 1) < 1e-6);
  }
  const south = faces.filter((f) => f.side === 2).map((f) => [f.uB, f.uA].map((u) => +u.toFixed(3)));
  assert.deepEqual(south.sort((p, q) => p[0] - q[0]), [[0, 0.6], [0.6, 1]]);
}

// A U-shaped courtyard hides its inner walls from the sides
const U: Array<[number, number]> = [[0, 0], [9, 0], [9, 6], [6, 6], [6, 3], [3, 3], [3, 6], [0, 6]];
assert.equal(planFacadeWrap(U).filter((f) => !f.exposed).length, 2);

// An upper storey keeps its place on the full footprint's span
const upper = planFacadeWrap([[0, 0], [5, 0], [5, 5], [0, 5]], L).find((f) => f.side === 2)!;
assert.ok(Math.abs(upper.uB) < 1e-6 && Math.abs(upper.uA - 0.5) < 1e-6);

// Photo left stays left, foundation row is reached, uncovered columns keep the siding color
const grid = (width: number, height: number, rgb: (x: number) => number[]) => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set([...rgb(i % width), 255], i * 4);
  return { data, width, height };
};
const out = grid(8, 4, () => [100, 100, 100]);
paintFacadePhoto(
  out,
  grid(200, 100, (x) => (x < 100 ? [100, 100, 100] : [200, 200, 200])),
  { file: "", side: "s", siding: [0.25, 0.5], runs: [[[0, 0, 0, 0, 1], [0.75, 1, 0, 1, 1]]] },
  [50, 50, 50],
  new Array(8).fill(4)
);
for (const row of [0, 3]) {
  assert.deepEqual([0, 5, 7].map((x) => out.data[(row * 8 + x) * 4]), [50, 100, 100]);
}

for (const [home, photos] of Object.entries(FACADE_PHOTOS)) {
  for (const p of photos) {
    assert.ok(existsSync(new URL(`../elevations/${p.file}`, import.meta.url)), `${home}: ${p.file}`);
    for (const run of p.runs) {
      run.forEach((s, i) => assert.ok(!i || s[0] > run[i - 1][0], `${home} ${p.side}: stations out of order`));
    }
  }
}
console.log("facade wrap ok");
