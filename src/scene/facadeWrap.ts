import type { CardinalSide } from "./elevationTexturing";

export const FACADE_SIDES: readonly CardinalSide[] = ["n", "e", "s", "w"];

/** One wall face, positioned on the continuous elevation of the whole side it belongs to. */
export interface FacadeFace {
  /** Index into FACADE_SIDES */
  side: number;
  a: [number, number];
  b: [number, number];
  /** 0..1 position of `a` / `b` across the full side, left-to-right as seen from outside */
  uA: number;
  uB: number;
  /** False when another part of the house stands in front of this face, so no photo of the side shows it */
  exposed: boolean;
}

/** Dominant wall direction of a footprint in (-45deg, 45deg], measured from +X. */
export function principalAngle(pts: ReadonlyArray<[number, number]>): number {
  let sx = 0;
  let sz = 0;
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[(i + 1) % pts.length];
    const l2 = (bx - ax) ** 2 + (bz - az) ** 2;
    const a4 = Math.atan2(bz - az, bx - ax) * 4;
    sx += Math.cos(a4) * l2;
    sz += Math.sin(a4) * l2;
  }
  return Math.atan2(sz, sx) / 4;
}

/**
 * Project every face of a positive-area footprint ring onto the four sides of the house's own
 * axes. Jutting and recessed faces share one 0..1 span per side, so a single photo wraps across
 * all of them. Faces are split where a nearer part of the house starts or stops hiding them.
 * Pass `frame` when `pts` is only an upper storey, so it shares the span of the full footprint.
 */
export function planFacadeWrap(
  pts: ReadonlyArray<[number, number]>,
  frame: ReadonlyArray<[number, number]> = pts
): FacadeFace[] {
  const ang = principalAngle(frame);
  const cos = Math.cos(ang);
  const sin = Math.sin(ang);
  const faces: FacadeFace[] = [];

  for (let side = 0; side < 4; side++) {
    // Per side: h runs left-to-right for an outside viewer, d is depth toward that viewer
    const project = ([x, z]: [number, number]): [number, number] => {
      const rx = x * cos + z * sin;
      const rz = -x * sin + z * cos;
      if (side === 0) return [-rx, -rz];
      if (side === 1) return [-rz, rx];
      if (side === 2) return [rx, rz];
      return [rz, -rx];
    };
    const view = pts.map(project);
    const hs = frame.map((p) => project(p)[0]);
    const hMin = Math.min(...hs);
    const span = Math.max(...hs) - hMin;

    for (let i = 0; i < pts.length; i++) {
      const j = (i + 1) % pts.length;
      const [ha, da] = view[i];
      const [hb, db] = view[j];
      // Edges run right-to-left for a viewer facing them; keep those within 45deg of this side
      const run = ha - hb;
      if (run <= 1e-4 || run < Math.abs(db - da)) continue;

      const cuts = [0, 1];
      for (const h of hs) {
        const t = (ha - h) / run;
        if (t > 1e-3 && t < 1 - 1e-3) cuts.push(t);
      }
      cuts.sort((p, q) => p - q);

      for (let c = 0; c + 1 < cuts.length; c++) {
        const [t0, t1] = [cuts[c], cuts[c + 1]];
        if (t1 - t0 < 1e-6) continue;
        const tm = (t0 + t1) / 2;
        const hm = ha - run * tm;
        const dm = da + (db - da) * tm;
        const hidden = view.some(([h0, d0], k) => {
          const [h1, d1] = view[(k + 1) % view.length];
          if (k === i || h0 > hm === h1 > hm) return false;
          return d0 + ((d1 - d0) * (hm - h0)) / (h1 - h0) > dm + 1e-3;
        });
        const at = (t: number): [number, number] => [
          pts[i][0] + (pts[j][0] - pts[i][0]) * t,
          pts[i][1] + (pts[j][1] - pts[i][1]) * t,
        ];
        faces.push({
          side,
          a: at(t0),
          b: at(t1),
          uA: (ha - run * t0 - hMin) / span,
          uB: (ha - run * t1 - hMin) / span,
          exposed: !hidden,
        });
      }
    }
  }
  return faces;
}

/**
 * One vertical line on the house located in a photo: position across the side, then the image
 * points (0..1 of width/height) where that line meets the main eave and the ground.
 */
export type FacadeStation = [
  u: number,
  eaveX: number,
  eaveY: number,
  groundX: number,
  groundY: number,
];

export interface FacadePhoto {
  file: string;
  side: CardinalSide;
  /** Continuous runs of stations; anything between or outside the runs keeps the siding color */
  runs: FacadeStation[][];
  /** Upper outline of real wall in the photo; roof and sky above it are replaced by siding */
  wallTop?: Array<[number, number]>;
  /** A patch of plain siding, used to match this photo's exposure to the home's siding color */
  siding: [number, number];
  /** Shift hue only on pixels as saturated as the siding, so white doors and trim stay white */
  recolorSidingOnly?: boolean;
}

export interface PixelGrid {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** Interpolate rows sorted by their first column; null outside their range. */
function interpolateRows(rows: number[][], key: number): number[] | null {
  for (let i = 0; i + 1 < rows.length; i++) {
    const [p, q] = [rows[i], rows[i + 1]];
    if (key < p[0] || key > q[0] || q[0] === p[0]) continue;
    const t = (key - p[0]) / (q[0] - p[0]);
    return p.map((v, k) => v + (q[k] - v) * t);
  }
  return null;
}

/**
 * Straighten one photo onto the elevation canvas of its side. `groundRow[x]` is the canvas row
 * where the visible face at column x meets the terrain, or -1 when no face is visible there.
 */
export function paintFacadePhoto(
  out: PixelGrid,
  photo: PixelGrid,
  spec: FacadePhoto,
  sidingRgb: [number, number, number],
  groundRow: ArrayLike<number>
): void {
  const at = (x: number, y: number, c: number): number => {
    const px = Math.max(0, Math.min(photo.width - 1.001, x * photo.width - 0.5));
    const py = Math.max(0, Math.min(photo.height - 1.001, y * photo.height - 0.5));
    const x0 = Math.floor(px);
    const y0 = Math.floor(py);
    const fx = px - x0;
    const fy = py - y0;
    const i = (y0 * photo.width + x0) * 4 + c;
    const row = photo.width * 4;
    const top = photo.data[i] * (1 - fx) + photo.data[i + 4] * fx;
    const bottom = photo.data[i + row] * (1 - fx) + photo.data[i + row + 4] * fx;
    return top * (1 - fy) + bottom * fy;
  };

  const patch = [0, 1, 2].map((c) => {
    const samples: number[] = [];
    for (let j = -5; j <= 5; j++) {
      for (let i = -5; i <= 5; i++) {
        samples.push(at(spec.siding[0] + i * 0.002, spec.siding[1] + j * 0.0025, c));
      }
    }
    return samples.sort((p, q) => p - q)[60];
  });
  const mean = (rgb: number[]) => (rgb[0] + rgb[1] + rgb[2]) / 3;
  const exposure = mean(sidingRgb) / mean(patch);
  const gain = patch.map((p, c) => sidingRgb[c] / p);
  const saturation = (rgb: number[]) => 1 - Math.min(...rgb) / Math.max(...rgb, 1);
  const patchSaturation = Math.max(saturation(patch), 0.01);

  for (let col = 0; col < out.width; col++) {
    const ground = groundRow[col];
    if (ground <= 0) continue;
    const u = (col + 0.5) / out.width;
    let station: number[] | null = null;
    for (const run of spec.runs) station ??= interpolateRows(run, u);
    if (!station) continue;
    const [, ex, ey, gx, gy] = station;

    for (let row = 0; row < Math.min(out.height, ground); row++) {
      const t = (row + 0.5) / ground;
      const x = ex + (gx - ex) * t;
      const y = ey + (gy - ey) * t;
      const top = spec.wallTop && interpolateRows(spec.wallTop, x);
      if (top && y < top[1]) continue;
      const o = (row * out.width + col) * 4;
      const rgb = [at(x, y, 0), at(x, y, 1), at(x, y, 2)];
      const shift = spec.recolorSidingOnly
        ? Math.min(1, saturation(rgb) / patchSaturation)
        : 1;
      for (let c = 0; c < 3; c++) {
        out.data[o + c] = rgb[c] * (exposure + (gain[c] - exposure) * shift);
      }
    }
  }
}
