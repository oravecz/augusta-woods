// Self-check for where the milestone card goes: bun scripts/check-card-placement.ts
import assert from "node:assert/strict";
import { placeCard, type Spot } from "../src/cardPlacement";

const size = { width: 375, height: 230 };
const area = { left: 20, top: 20, right: 1420, bottom: 880 };
const bar = { left: 350, top: 820, right: 1090, bottom: 886 };
const home = { x: 20, bottom: 620 };
const place = (showsMap: (x: number, y: number) => boolean, current: Spot = home) =>
  placeCard(size, area, [bar], home, current, showsMap);

// Nothing in the way, or the map everywhere: home
assert.deepEqual(place(() => false), home);
assert.deepEqual(place(() => true), home);
assert.deepEqual(place(() => true, { x: 700, bottom: 780 }), home);

// Map across the top: drops below it, clear of the timeline bar, and then stays
const top = (_x: number, y: number) => y < 500;
const below = place(top);
assert.ok(below.bottom - size.height > 500 && below.bottom <= area.bottom);
assert.ok(below.x + size.width < bar.left || below.bottom < bar.top);
assert.deepEqual(place(top, below), below);

// Map on the left half: moves right. A slight change in the map does not move it again
const right = place((x) => x < 800);
assert.ok(right.x > 800);
assert.deepEqual(place((x) => x < 790, right), right);

// A spot left outside a shrunken window is abandoned
assert.deepEqual(place(() => false, { x: 1900, bottom: 700 }), home);

console.log("card placement ok");
