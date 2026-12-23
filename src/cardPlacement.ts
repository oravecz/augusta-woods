export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Bottom-left corner of the card, in CSS pixels. */
export interface Spot {
  x: number;
  bottom: number;
}

const CELL = 24;
/** Clear space wanted around the card. At least one cell, or the map could slip between samples. */
const MARGIN = 24;
/** A new spot must beat the current one by this much, so the card moves rarely. */
const MIN_GAIN = 0.03;

/**
 * Find the spot where the card hides the least of the map. Stays put unless another spot is clearly
 * better, and leans toward `home`, the side the camera framing leaves free, when it must cover something.
 */
export function placeCard(
  size: { width: number; height: number },
  area: Rect,
  keepOut: Rect[],
  home: Spot,
  current: Spot,
  showsMap: (x: number, y: number) => boolean
): Spot {
  const cols = Math.ceil(area.right / CELL) + 1;
  const rows = Math.ceil(area.bottom / CELL) + 1;
  const map = Array.from({ length: cols * rows }, (_, i) => showsMap((i % cols) * CELL, Math.floor(i / cols) * CELL));
  const diagonal = Math.hypot(area.right - area.left, area.bottom - area.top);

  const cost = ({ x, bottom }: Spot): number => {
    const left = x - MARGIN, right = x + size.width + MARGIN;
    const top = bottom - size.height - MARGIN, low = bottom + MARGIN;
    let covered = 0, total = 0;
    for (let row = Math.max(0, Math.ceil(top / CELL)); row < rows && row * CELL <= low; row++) {
      for (let col = Math.max(0, Math.ceil(left / CELL)); col < cols && col * CELL <= right; col++) {
        total++;
        if (map[row * cols + col]) covered++;
      }
    }
    const overlap = covered / Math.max(1, total);
    const distance = Math.hypot(x - home.x, bottom - home.bottom) / diagonal;
    return overlap + distance * (0.05 + overlap * 0.5);
  };
  const allowed = ({ x, bottom }: Spot): boolean =>
    x >= area.left && x + size.width <= area.right && bottom - size.height >= area.top && bottom <= area.bottom &&
    !keepOut.some((r) => x < r.right + MARGIN && x + size.width > r.left - MARGIN &&
      bottom - size.height < r.bottom + MARGIN && bottom > r.top - MARGIN);

  let best = home, bestCost = cost(home);
  for (let x = area.left; x + size.width <= area.right; x += CELL) {
    for (let bottom = area.bottom; bottom - size.height >= area.top; bottom -= CELL) {
      const spot = { x, bottom };
      if (!allowed(spot)) continue;
      const c = cost(spot);
      if (c < bestCost) [best, bestCost] = [spot, c];
    }
  }
  return allowed(current) && cost(current) - bestCost < MIN_GAIN ? current : best;
}
