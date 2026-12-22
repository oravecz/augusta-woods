export type CardinalSide = "n" | "e" | "s" | "w";

const imageLoadCache = new Map<string, Promise<HTMLImageElement | null>>();

export function loadElevationImage(url: string): Promise<HTMLImageElement | null> {
  const existing = imageLoadCache.get(url);
  if (existing) return existing;

  const promise = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
  imageLoadCache.set(url, promise);
  return promise;
}

/**
 * Normalize a 2D XZ polygon ring to positive signed area (so (dz, -dx) is outward normal)
 * and strip duplicate closing vertex.
 */
export function normalizeFootprintRing(
  ring: Array<[number, number]>,
  cx: number,
  cz: number
): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < ring.length; i++) {
    const x = ring[i][0] - cx;
    const z = ring[i][1] - cz;
    if (
      pts.length > 0 &&
      Math.hypot(x - pts[pts.length - 1][0], z - pts[pts.length - 1][1]) < 1e-3
    ) {
      continue;
    }
    pts.push([x, z]);
  }
  if (
    pts.length > 2 &&
    Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) <
      1e-3
  ) {
    pts.pop();
  }
  if (pts.length < 3) return pts;

  let area2 = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[(i + 1) % pts.length];
    area2 += x0 * z1 - x1 * z0;
  }
  if (area2 < 0) {
    pts.reverse();
  }
  return pts;
}
