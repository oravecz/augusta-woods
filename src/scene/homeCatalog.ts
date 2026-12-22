import * as THREE from "three/webgpu";
import {
  COMPASS_VECTORS,
  type CompassDirection,
  type ElevationManifestEntry,
} from "../data/elevationsLoader";
import {
  loadElevationImage,
  type CardinalSide,
} from "./elevationTexturing";

export type WallMaterialStyle =
  | "stucco"
  | "brick"
  | "stone"
  | "lap-siding"
  | "board-batten";

export interface HomeStyleProfile {
  streetNumber: string;
  streetMatch: "AUGUSTA WOODS CT" | "AUGUSTA WOODS TER";
  /** Fractional offset within Auditor yearBuilt so same-year neighbors stagger naturally */
  completionOffsetYears: number;
  wallStyle: WallMaterialStyle;
  wallRgb: [number, number, number];
  /** Lower veneer skirt (stone or brick); also used to clad exposed above-grade foundation walls */
  skirtStyle: "stone" | "brick";
  skirtRgb: [number, number, number];
  skirtHeightFrac: number;
  roofRgb: [number, number, number];
  trimHex: string;
  shutterHex: string | null;
  doorHex: string;
  garageDoorHex: string;
  /** Compass side where front elevation / primary entrance faces */
  frontDir: CompassDirection;
  /** Compass side where garage doors are visible */
  garageDir: CardinalSide;
}

/**
 * Verified architectural profiles for all 22 primary subdivision residences on Augusta Woods Ct
 * and Augusta Woods Ter, derived directly from the 35 supplied `/elevations/` photos
 * and Google Earth aerial inspection (for 4832 Augusta Woods Ct).
 * Note: 4914 Augusta Woods Ct (1988 legacy estate outside the platted subdivision) is intentionally
 * excluded so it renders as a standard non-textured property like Frasier Rd homes.
 */
export const AUGUSTA_WOODS_CT_TER_CATALOG: ReadonlyArray<HomeStyleProfile> = [
  // --- Augusta Woods Ct ---
  {
    streetNumber: "4802",
    streetMatch: "AUGUSTA WOODS CT",
    completionOffsetYears: 0.22,
    wallStyle: "stucco",
    wallRgb: [212, 180, 128],
    skirtStyle: "brick",
    skirtRgb: [138, 86, 68],
    skirtHeightFrac: 0.16,
    roofRgb: [53, 43, 37],
    trimHex: "#f5f1e8",
    shutterHex: "#423732",
    doorHex: "#552822",
    garageDoorHex: "#ebe6dc",
    frontDir: "n",
    garageDir: "n",
  },
  {
    streetNumber: "4832",
    streetMatch: "AUGUSTA WOODS CT",
    completionOffsetYears: 0.15,
    wallStyle: "lap-siding",
    wallRgb: [226, 221, 209],
    skirtStyle: "stone",
    skirtRgb: [176, 166, 150],
    skirtHeightFrac: 0.2,
    roofRgb: [46, 51, 59],
    trimHex: "#f7f5f0",
    shutterHex: "#24282e",
    doorHex: "#2a3138",
    garageDoorHex: "#eeece6",
    frontDir: "n",
    garageDir: "n",
  },
  {
    streetNumber: "4858",
    streetMatch: "AUGUSTA WOODS CT",
    completionOffsetYears: 0.56,
    wallStyle: "stucco",
    wallRgb: [198, 187, 164],
    skirtStyle: "stone",
    skirtRgb: [170, 156, 134],
    skirtHeightFrac: 0.22,
    roofRgb: [35, 38, 43],
    trimHex: "#f0ece2",
    shutterHex: "#20242a",
    doorHex: "#1f2328",
    garageDoorHex: "#e8e4da",
    frontDir: "n",
    garageDir: "e",
  },
  {
    streetNumber: "4863",
    streetMatch: "AUGUSTA WOODS CT",
    completionOffsetYears: 0.1,
    wallStyle: "brick",
    wallRgb: [162, 108, 84],
    skirtStyle: "brick",
    skirtRgb: [148, 96, 74],
    skirtHeightFrac: 0.22,
    roofRgb: [86, 70, 56],
    trimHex: "#f2ece0",
    shutterHex: "#8c7f72",
    doorHex: "#4b2420",
    garageDoorHex: "#d5cbbd",
    frontDir: "s",
    garageDir: "e",
  },
  {
    streetNumber: "4882",
    streetMatch: "AUGUSTA WOODS CT",
    completionOffsetYears: 0.08,
    wallStyle: "brick",
    wallRgb: [132, 78, 66],
    skirtStyle: "brick",
    skirtRgb: [120, 70, 58],
    skirtHeightFrac: 0.25,
    roofRgb: [70, 59, 54],
    trimHex: "#f3efe6",
    shutterHex: "#4d2b2b",
    doorHex: "#3e2020",
    garageDoorHex: "#e6dfd2",
    frontDir: "n",
    garageDir: "w",
  },
  {
    streetNumber: "4889",
    streetMatch: "AUGUSTA WOODS CT",
    completionOffsetYears: 0.34,
    wallStyle: "stone",
    wallRgb: [204, 194, 170],
    skirtStyle: "stone",
    skirtRgb: [188, 177, 152],
    skirtHeightFrac: 0.34,
    roofRgb: [102, 84, 66],
    trimHex: "#ede7d9",
    shutterHex: null,
    doorHex: "#5c4330",
    garageDoorHex: "#e8e2d4",
    frontDir: "s",
    garageDir: "w",
  },
  {
    streetNumber: "4900",
    streetMatch: "AUGUSTA WOODS CT",
    completionOffsetYears: 0.48,
    wallStyle: "stone",
    wallRgb: [168, 160, 145],
    skirtStyle: "stone",
    skirtRgb: [152, 144, 130],
    skirtHeightFrac: 0.36,
    roofRgb: [39, 41, 46],
    trimHex: "#e8e3d6",
    shutterHex: null,
    doorHex: "#dedad2",
    garageDoorHex: "#c9c4ba",
    frontDir: "n",
    garageDir: "n",
  },
  {
    streetNumber: "4907",
    streetMatch: "AUGUSTA WOODS CT",
    completionOffsetYears: 0.46,
    wallStyle: "stucco",
    wallRgb: [198, 188, 166],
    skirtStyle: "stone",
    skirtRgb: [164, 146, 122],
    skirtHeightFrac: 0.36,
    roofRgb: [90, 76, 62],
    trimHex: "#d8ccb8",
    shutterHex: null,
    doorHex: "#4c3526",
    garageDoorHex: "#5e4636",
    frontDir: "sw",
    garageDir: "w",
  },
  {
    streetNumber: "4918",
    streetMatch: "AUGUSTA WOODS CT",
    completionOffsetYears: 0.62,
    wallStyle: "stone",
    wallRgb: [204, 189, 162],
    skirtStyle: "stone",
    skirtRgb: [184, 168, 140],
    skirtHeightFrac: 0.38,
    roofRgb: [89, 73, 59],
    trimHex: "#eee8da",
    shutterHex: null,
    doorHex: "#2a313a",
    garageDoorHex: "#e5dfd2",
    frontDir: "w",
    garageDir: "s",
  },

  // --- Augusta Woods Ter ---
  {
    streetNumber: "7475",
    streetMatch: "AUGUSTA WOODS TER",
    completionOffsetYears: 0.1,
    wallStyle: "stucco",
    wallRgb: [216, 212, 200],
    skirtStyle: "stone",
    skirtRgb: [192, 184, 168],
    skirtHeightFrac: 0.24,
    roofRgb: [94, 82, 68],
    trimHex: "#f2efe7",
    shutterHex: null,
    doorHex: "#3a5672",
    garageDoorHex: "#ece8de",
    frontDir: "sw",
    garageDir: "s",
  },
  {
    streetNumber: "7479",
    streetMatch: "AUGUSTA WOODS TER",
    completionOffsetYears: 0.16,
    wallStyle: "stucco",
    wallRgb: [186, 173, 152],
    skirtStyle: "stone",
    skirtRgb: [164, 152, 134],
    skirtHeightFrac: 0.32,
    roofRgb: [46, 50, 56],
    trimHex: "#ebe6da",
    shutterHex: "#47352c",
    doorHex: "#443026",
    garageDoorHex: "#ddd6c8",
    frontDir: "s",
    garageDir: "e",
  },
  {
    streetNumber: "7482",
    streetMatch: "AUGUSTA WOODS TER",
    completionOffsetYears: 0.84,
    wallStyle: "stucco",
    wallRgb: [208, 198, 176],
    skirtStyle: "stone",
    skirtRgb: [186, 174, 150],
    skirtHeightFrac: 0.22,
    roofRgb: [101, 83, 66],
    trimHex: "#f1ece0",
    shutterHex: "#9e8e78",
    doorHex: "#62282d",
    garageDoorHex: "#e8e2d5",
    frontDir: "s",
    garageDir: "w",
  },
  {
    streetNumber: "7483",
    streetMatch: "AUGUSTA WOODS TER",
    completionOffsetYears: 0.28,
    wallStyle: "stone",
    wallRgb: [166, 154, 136],
    skirtStyle: "stone",
    skirtRgb: [154, 142, 124],
    skirtHeightFrac: 0.32,
    roofRgb: [63, 50, 44],
    trimHex: "#dfd3b9",
    shutterHex: null,
    doorHex: "#9c4330",
    garageDoorHex: "#eae3d4",
    frontDir: "w",
    garageDir: "w",
  },
  {
    streetNumber: "7504",
    streetMatch: "AUGUSTA WOODS TER",
    completionOffsetYears: 0,
    wallStyle: "lap-siding",
    wallRgb: [90, 113, 131],
    skirtStyle: "stone",
    skirtRgb: [185, 167, 141],
    skirtHeightFrac: 0.24,
    roofRgb: [38, 42, 48],
    trimHex: "#f2efe8",
    shutterHex: null,
    doorHex: "#b0ba4a",
    garageDoorHex: "#e8e6e0",
    frontDir: "s",
    garageDir: "e",
  },
  {
    streetNumber: "7528",
    streetMatch: "AUGUSTA WOODS TER",
    completionOffsetYears: 0,
    wallStyle: "lap-siding",
    wallRgb: [168, 156, 138],
    skirtStyle: "stone",
    skirtRgb: [148, 138, 124],
    skirtHeightFrac: 0.28,
    roofRgb: [87, 79, 69],
    trimHex: "#d8ceb8",
    shutterHex: null,
    doorHex: "#483a30",
    garageDoorHex: "#d2c8b6",
    frontDir: "s",
    garageDir: "e",
  },
  {
    streetNumber: "7553",
    streetMatch: "AUGUSTA WOODS TER",
    completionOffsetYears: 0.82,
    wallStyle: "stone",
    wallRgb: [186, 160, 122],
    skirtStyle: "stone",
    skirtRgb: [154, 124, 98],
    skirtHeightFrac: 0.45,
    roofRgb: [74, 63, 53],
    trimHex: "#f0eae0",
    shutterHex: null,
    doorHex: "#eeeae2",
    garageDoorHex: "#e4ddd0",
    frontDir: "w",
    garageDir: "s",
  },
  {
    streetNumber: "7560",
    streetMatch: "AUGUSTA WOODS TER",
    completionOffsetYears: 0.48,
    wallStyle: "stone",
    wallRgb: [188, 174, 154],
    skirtStyle: "stone",
    skirtRgb: [156, 114, 92],
    skirtHeightFrac: 0.42,
    roofRgb: [62, 50, 43],
    trimHex: "#e8e0d2",
    shutterHex: null,
    doorHex: "#b03a2e",
    garageDoorHex: "#e2dad0",
    frontDir: "w",
    garageDir: "s",
  },
  {
    streetNumber: "7566",
    streetMatch: "AUGUSTA WOODS TER",
    completionOffsetYears: 0.62,
    wallStyle: "lap-siding",
    wallRgb: [232, 224, 180],
    skirtStyle: "brick",
    skirtRgb: [152, 82, 66],
    skirtHeightFrac: 0.18,
    roofRgb: [39, 44, 51],
    trimHex: "#f7f6f2",
    shutterHex: "#1c2228",
    doorHex: "#1b2e26",
    garageDoorHex: "#ecebe6",
    frontDir: "ne",
    garageDir: "e",
  },
  {
    streetNumber: "7572",
    streetMatch: "AUGUSTA WOODS TER",
    completionOffsetYears: 0,
    wallStyle: "board-batten",
    wallRgb: [236, 238, 240],
    skirtStyle: "stone",
    skirtRgb: [118, 116, 114],
    skirtHeightFrac: 0.24,
    roofRgb: [44, 51, 60],
    trimHex: "#ffffff",
    shutterHex: null,
    doorHex: "#202832",
    garageDoorHex: "#252930",
    frontDir: "e",
    garageDir: "e",
  },
  {
    streetNumber: "7582",
    streetMatch: "AUGUSTA WOODS TER",
    completionOffsetYears: 0.68,
    wallStyle: "stucco",
    wallRgb: [198, 180, 152],
    skirtStyle: "stone",
    skirtRgb: [176, 164, 146],
    skirtHeightFrac: 0.22,
    roofRgb: [91, 74, 58],
    trimHex: "#e6dcc8",
    shutterHex: null,
    doorHex: "#3b3532",
    garageDoorHex: "#e2d8c8",
    frontDir: "e",
    garageDir: "e",
  },
  {
    streetNumber: "7601",
    streetMatch: "AUGUSTA WOODS TER",
    completionOffsetYears: 0.86,
    wallStyle: "stucco",
    wallRgb: [212, 200, 178],
    skirtStyle: "stone",
    skirtRgb: [176, 162, 138],
    skirtHeightFrac: 0.26,
    roofRgb: [94, 71, 56],
    trimHex: "#f2eee6",
    shutterHex: "#3e302c",
    doorHex: "#f2efe8",
    garageDoorHex: "#ece8df",
    frontDir: "w",
    garageDir: "w",
  },
  {
    streetNumber: "7604",
    streetMatch: "AUGUSTA WOODS TER",
    completionOffsetYears: 0.78,
    wallStyle: "stucco",
    wallRgb: [204, 192, 168],
    skirtStyle: "stone",
    skirtRgb: [174, 160, 138],
    skirtHeightFrac: 0.22,
    roofRgb: [93, 75, 60],
    trimHex: "#eee9dd",
    shutterHex: "#5d6870",
    doorHex: "#3a4046",
    garageDoorHex: "#eae5da",
    frontDir: "se",
    garageDir: "s",
  },
];

export function findHomeStyleProfile(
  streetNumber: string,
  address: string
): HomeStyleProfile | null {
  const upper = address.toUpperCase();
  const isCt = upper.includes("AUGUSTA WOODS CT");
  const isTer = upper.includes("AUGUSTA WOODS TER");
  if (!isCt && !isTer) return null;

  return (
    AUGUSTA_WOODS_CT_TER_CATALOG.find(
      (p) =>
        p.streetNumber === streetNumber &&
        ((isCt && p.streetMatch === "AUGUSTA WOODS CT") ||
          (isTer && p.streetMatch === "AUGUSTA WOODS TER"))
    ) ?? null
  );
}

export interface GeneralizedHomeTextureSet {
  /** Cardinal walls indexed [n, e, s, w] matching BufferGeometry groups 0..3 */
  wallTextures: [
    THREE.CanvasTexture,
    THREE.CanvasTexture,
    THREE.CanvasTexture,
    THREE.CanvasTexture,
  ];
  foundationTexture: THREE.CanvasTexture;
  walkoutFoundationTexture: THREE.CanvasTexture;
  roofShingleTexture: THREE.CanvasTexture;
  dispose: () => void;
}

const CARDINAL_NORMALS: Record<CardinalSide, [number, number]> = {
  n: [0, -1],
  e: [1, 0],
  s: [0, 1],
  w: [-1, 0],
};

function clampByte(n: number): number {
  return Math.max(12, Math.min(248, Math.round(n)));
}

function createMutableTex(
  w: number,
  h: number,
  drawFn: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  repeat = false
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  drawFn(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function paintMasonryBand(
  ctx: CanvasRenderingContext2D,
  w: number,
  yTop: number,
  yBottom: number,
  style: "stone" | "brick",
  rgb: [number, number, number]
): void {
  const [r, g, b] = rgb;
  ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
  ctx.fillRect(0, yTop, w, yBottom - yTop);

  const courseH = style === "brick" ? 7 : 12;
  let rowIdx = 0;
  for (let y = yTop; y < yBottom; y += courseH) {
    let x = (rowIdx % 2) * (style === "brick" ? -11 : -18);
    while (x < w) {
      const bw =
        style === "brick"
          ? 20
          : 24 + ((Math.abs(x) * 13 + rowIdx * 29) % 30);
      const jitter = (((Math.abs(x) * 7 + rowIdx * 19) % 23) - 11) * (style === "brick" ? 1.2 : 1.5);
      ctx.fillStyle = `rgb(${clampByte(r + jitter)}, ${clampByte(g + jitter * 0.9)}, ${clampByte(b + jitter * 0.8)})`;
      ctx.fillRect(x + 1, y + 1, bw - 2, courseH - 1.5);
      x += bw;
    }
    ctx.fillStyle = "rgba(35, 28, 22, 0.2)";
    ctx.fillRect(0, y + courseH - 1, w, 1);
    rowIdx++;
  }
}

function paintWallSurface(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  profile: HomeStyleProfile
): void {
  const [r, g, b] = profile.wallRgb;
  ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
  ctx.fillRect(0, 0, w, h);

  if (profile.wallStyle === "lap-siding") {
    const plankH = 7;
    for (let y = 0; y < h; y += plankH) {
      ctx.fillStyle = "rgba(18, 24, 30, 0.12)";
      ctx.fillRect(0, y + plankH - 1, w, 1.5);
      ctx.fillStyle = "rgba(255, 255, 255, 0.06)";
      ctx.fillRect(0, y, w, 1);
    }
  } else if (profile.wallStyle === "board-batten") {
    const stepX = 14;
    for (let x = 0; x < w; x += stepX) {
      ctx.fillStyle = "rgba(20, 26, 34, 0.11)";
      ctx.fillRect(x, 0, 2, h);
      ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
      ctx.fillRect(x + 2, 0, 1.5, h);
    }
  } else if (profile.wallStyle === "brick" || profile.wallStyle === "stone") {
    paintMasonryBand(ctx, w, 0, h, profile.wallStyle, profile.wallRgb);
  } else {
    // Stucco fine troweled texture
    for (let i = 0; i < 1800; i++) {
      const sx = ((i * 97) % w);
      const sy = ((i * 53 + Math.floor(i / 7) * 19) % h);
      ctx.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.04)" : "rgba(40,32,24,0.045)";
      ctx.fillRect(sx, sy, 3, 2);
    }
  }

  // Lower stone/brick base skirt
  if (profile.skirtHeightFrac > 0.05) {
    const skirtTop = Math.round(h * (1 - profile.skirtHeightFrac));
    paintMasonryBand(ctx, w, skirtTop, h, profile.skirtStyle, profile.skirtRgb);
    ctx.fillStyle = "#ded7c9";
    ctx.fillRect(0, skirtTop - 3, w, 4);
  }

  // Corner boards & eave trim frieze
  ctx.fillStyle = profile.trimHex;
  ctx.fillRect(0, 0, w, 8);
  ctx.fillRect(0, 0, 9, h);
  ctx.fillRect(w - 9, 0, 9, h);
}

function paintArchitecturalWindow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  ww: number,
  wh: number,
  trimHex: string,
  shutterHex: string | null
): void {
  if (shutterHex) {
    const sw = Math.max(9, Math.round(ww * 0.24));
    ctx.fillStyle = shutterHex;
    ctx.fillRect(x - sw - 4, y - 2, sw, wh + 4);
    ctx.fillRect(x + ww + 4, y - 2, sw, wh + 4);
  }

  ctx.fillStyle = trimHex;
  ctx.fillRect(x - 4, y - 4, ww + 8, wh + 8);

  const grad = ctx.createLinearGradient(x, y, x, y + wh);
  grad.addColorStop(0, "#202d38");
  grad.addColorStop(0.55, "#334452");
  grad.addColorStop(1, "#1b252e");
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, ww, wh);

  ctx.fillStyle = "rgba(240, 236, 228, 0.78)";
  ctx.fillRect(x + ww * 0.5 - 1, y, 2, wh);
  ctx.fillRect(x, y + wh * 0.5 - 1, ww, 2);
  ctx.fillStyle = "rgba(240, 236, 228, 0.42)";
  ctx.fillRect(x + ww * 0.25, y, 1, wh);
  ctx.fillRect(x + ww * 0.75, y, 1, wh);
  ctx.fillRect(x, y + wh * 0.25, ww, 1);
  ctx.fillRect(x, y + wh * 0.75, ww, 1);
}

function paintGarageDoorPanel(
  ctx: CanvasRenderingContext2D,
  x: number,
  yTop: number,
  width: number,
  h: number,
  trimHex: string,
  doorHex: string
): void {
  const dh = h - yTop - 2;
  ctx.fillStyle = trimHex;
  ctx.fillRect(x - 5, yTop - 5, width + 10, dh + 5);
  ctx.fillStyle = doorHex;
  ctx.fillRect(x, yTop, width, dh);

  const rows = 4;
  const cols = width > 95 ? 4 : 2;
  const rh = dh / rows;
  const cw = width / cols;
  ctx.strokeStyle = "rgba(70, 76, 84, 0.34)";
  ctx.lineWidth = 1.4;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.strokeRect(x + c * cw + 4, yTop + r * rh + 4, cw - 8, rh - 8);
    }
  }
  // Top garage window lites
  ctx.fillStyle = "#26323d";
  for (let c = 0; c < cols; c++) {
    ctx.fillRect(x + c * cw + 7, yTop + 6, cw - 14, Math.max(7, rh * 0.45));
  }
}

function paintEstimatedFacade(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  profile: HomeStyleProfile,
  stories: number,
  role: "front" | "garage" | "side" | "rear"
): void {
  paintWallSurface(ctx, w, h, profile);

  const rows = stories <= 1 ? [0.42] : [0.27, 0.65];

  if (role === "garage") {
    // 2-car + 1-car garage doors on bottom half + windows on upper story if 2-story
    const gTop = stories <= 1 ? Math.round(h * 0.34) : Math.round(h * 0.5);
    paintGarageDoorPanel(ctx, 42, gTop, 146, h, profile.trimHex, profile.garageDoorHex);
    paintGarageDoorPanel(ctx, 208, gTop, 76, h, profile.trimHex, profile.garageDoorHex);
    if (stories > 1) {
      paintArchitecturalWindow(ctx, 76, 32, 48, 50, profile.trimHex, profile.shutterHex);
      paintArchitecturalWindow(ctx, 214, 32, 48, 50, profile.trimHex, profile.shutterHex);
      paintArchitecturalWindow(ctx, 376, 32, 52, 50, profile.trimHex, profile.shutterHex);
    }
    paintArchitecturalWindow(ctx, 376, gTop + 6, 52, 56, profile.trimHex, profile.shutterHex);
    return;
  }

  if (role === "front") {
    // Front entry door centered + symmetric architectural windows
    const doorW = 46;
    const doorH = stories <= 1 ? 104 : 84;
    const dx = Math.round(w * 0.5 - doorW * 0.5);
    const dy = h - doorH - 2;
    ctx.fillStyle = profile.trimHex;
    ctx.fillRect(dx - 8, dy - 10, doorW + 16, doorH + 10);
    ctx.fillStyle = profile.doorHex;
    ctx.fillRect(dx, dy, doorW, doorH);
    ctx.fillStyle = "#263440";
    ctx.fillRect(dx + 8, dy + 10, doorW - 16, 22);

    const cols = [0.16, 0.33, 0.67, 0.84];
    for (const rowFrac of rows) {
      const winH = stories <= 1 ? 66 : 52;
      const winW = 46;
      const y0 = Math.round(h * rowFrac - winH * 0.5);
      for (const cf of cols) {
        const x0 = Math.round(w * cf - winW * 0.5);
        paintArchitecturalWindow(ctx, x0, y0, winW, winH, profile.trimHex, profile.shutterHex);
      }
      if (stories > 1 && rowFrac < 0.4) {
        paintArchitecturalWindow(ctx, Math.round(w * 0.5 - 26), y0, 52, winH, profile.trimHex, null);
      }
    }
    return;
  }

  // Side or rear facade
  const colFracs = role === "rear" ? [0.16, 0.38, 0.62, 0.84] : [0.22, 0.5, 0.78];
  for (const rowFrac of rows) {
    const winH = stories <= 1 ? 68 : 52;
    const winW = role === "rear" ? 54 : 46;
    const y0 = Math.round(h * rowFrac - winH * 0.5);
    for (const cf of colFracs) {
      const x0 = Math.round(w * cf - winW * 0.5);
      paintArchitecturalWindow(ctx, x0, y0, winW, winH, profile.trimHex, profile.shutterHex);
    }
  }
}

function paintCustomShingleRoof(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  roofRgb: [number, number, number]
): void {
  const [br, bg, bb] = roofRgb;
  ctx.fillStyle = `rgb(${br}, ${bg}, ${bb})`;
  ctx.fillRect(0, 0, w, h);

  const courseH = 16;
  const rows = Math.ceil(h / courseH);
  const tabW = 44;
  const colsPerRow = Math.max(1, Math.round(w / tabW));

  const hash = (a: number, b: number) => {
    const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return n - Math.floor(n);
  };

  for (let row = 0; row < rows; row++) {
    const y = row * courseH;
    const shift = (row % 2) * (tabW * 0.5);
    for (let col = -1; col <= colsPerRow + 1; col++) {
      const x = col * tabW + shift;
      const wrapped = ((col % colsPerRow) + colsPerRow) % colsPerRow;
      const hv = hash(row, wrapped);
      const delta = (hv - 0.5) * 22;
      const r = clampByte(br + delta);
      const g = clampByte(bg + delta * 0.92);
      const b = clampByte(bb + delta * 0.88);
      ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
      ctx.fillRect(x, y, tabW - 1, courseH - 2);

      if (hv > 0.45) {
        ctx.fillStyle = `rgb(${clampByte(r - 9)}, ${clampByte(g - 9)}, ${clampByte(b - 9)})`;
        ctx.fillRect(x + 4, y + 3, tabW * 0.5, courseH - 5);
      }

      ctx.fillStyle = "rgba(8, 10, 14, 0.45)";
      ctx.fillRect(x + tabW - 2, y, 2, courseH);
    }
    ctx.fillStyle = "rgba(8, 10, 14, 0.52)";
    ctx.fillRect(0, y + courseH - 2, w, 2);
  }

  for (let i = 0; i < 1600; i++) {
    const gx = Math.floor(hash(i, 2.3) * w);
    const gy = Math.floor(hash(i, 9.1) * h);
    ctx.fillStyle = hash(i, 5.7) > 0.5 ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.1)";
    ctx.fillRect(gx, gy, 2, 1);
  }
}

/**
 * Strip Delaware County Auditor banners, pillarboxes, sky, and foreground grass lawn,
 * returning normalized [sx, sy, sw, sh] facade crop rectangle.
 */
function detectFacadePhotoCrop(
  img: HTMLImageElement
): { isAuditor: boolean; sx: number; sy: number; sw: number; sh: number } {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  const sampleW = Math.min(200, iw);
  const sampleH = Math.max(1, Math.round((sampleW * ih) / Math.max(1, iw)));

  const c = document.createElement("canvas");
  c.width = sampleW;
  c.height = sampleH;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, sampleW, sampleH);
  const px = ctx.getImageData(0, 0, sampleW, sampleH).data;

  // Detect left/right black pillarboxes (4802_n, 4858_n, 4863_s, 4882_n)
  let leftCol = 0;
  for (let x = 0; x < Math.floor(sampleW * 0.22); x++) {
    let dark = 0;
    for (let y = 0; y < Math.floor(sampleH * 0.85); y += 2) {
      const i = (y * sampleW + x) * 4;
      if (px[i] < 18 && px[i + 1] < 18 && px[i + 2] < 18) dark++;
    }
    if (dark > sampleH * 0.34) leftCol = x + 1;
    else break;
  }
  let rightCol = sampleW - 1;
  for (let x = sampleW - 1; x > Math.floor(sampleW * 0.78); x--) {
    let dark = 0;
    for (let y = 0; y < Math.floor(sampleH * 0.85); y += 2) {
      const i = (y * sampleW + x) * 4;
      if (px[i] < 18 && px[i + 1] < 18 && px[i + 2] < 18) dark++;
    }
    if (dark > sampleH * 0.34) rightCol = x - 1;
    else break;
  }

  // Detect bottom Auditor white/black banner strip
  let bannerRows = 0;
  for (let y = sampleH - 1; y > Math.floor(sampleH * 0.82); y--) {
    let extremeWhite = 0;
    let extremeBlack = 0;
    let total = 0;
    for (let x = leftCol; x <= rightCol; x += 2) {
      const i = (y * sampleW + x) * 4;
      total++;
      if (px[i] > 235 && px[i + 1] > 235 && px[i + 2] > 235) extremeWhite++;
      if (px[i] < 24 && px[i + 1] < 24 && px[i + 2] < 24) extremeBlack++;
    }
    if (total > 0 && (extremeWhite / total > 0.6 || extremeBlack / total > 0.65)) {
      bannerRows++;
    } else if (bannerRows > 3) {
      break;
    }
  }

  const aspect = iw / Math.max(1, ih);
  const isAuditor =
    bannerRows >= 4 || (Math.abs(aspect - 4 / 3) < 0.03 && iw <= 820);

  const contentLeft = leftCol / sampleW;
  const contentRight = (rightCol + 1) / sampleW;
  const contentW = Math.max(0.4, contentRight - contentLeft);
  const usableBottom = (sampleH - (bannerRows >= 4 ? bannerRows + 2 : isAuditor ? Math.round(sampleH * 0.11) : 0)) / sampleH;

  if (isAuditor) {
    // Street-level Auditor facade crop: cleanly trims sky above eaves & lawn below foundation
    return {
      isAuditor: true,
      sx: (contentLeft + contentW * 0.06) * iw,
      sw: contentW * 0.88 * iw,
      sy: usableBottom * 0.25 * ih,
      sh: usableBottom * 0.43 * ih,
    };
  }

  return {
    isAuditor: false,
    sx: (contentLeft + contentW * 0.16) * iw,
    sw: contentW * 0.68 * iw,
    sy: usableBottom * 0.44 * ih,
    sh: usableBottom * 0.42 * ih,
  };
}

/**
 * Create WebGPU-safe pre-allocated texture set for any Augusta Woods Ct / Ter residence.
 * Immediately renders verified architectural finishes on all 4 sides, foundation, and roof,
 * and paints crisp cropped Auditor facade photographs in-place onto matching cardinal sides.
 */
export function createHomeElevationTextures(
  profile: HomeStyleProfile,
  entries: ElevationManifestEntry[],
  stories: number
): GeneralizedHomeTextureSet {
  const sides: CardinalSide[] = ["n", "e", "s", "w"];
  const frontVec = COMPASS_VECTORS[profile.frontDir];

  // Determine front/rear/garage/side role for each cardinal side
  let frontSide: CardinalSide = "s";
  let bestFrontDot = -2;
  for (const s of sides) {
    const [nx, nz] = CARDINAL_NORMALS[s];
    const d = nx * frontVec[0] + nz * frontVec[1];
    if (d > bestFrontDot) {
      bestFrontDot = d;
      frontSide = s;
    }
  }
  const oppositeMap: Record<CardinalSide, CardinalSide> = {
    n: "s",
    s: "n",
    e: "w",
    w: "e",
  };
  const rearSide = oppositeMap[frontSide];

  // Pre-allocate all 4 cardinal wall textures at final 512x256 resolution (WebGPU-safe!)
  const wallTextures = sides.map((side) => {
    const role =
      side === frontSide
        ? "front"
        : side === profile.garageDir
          ? "garage"
          : side === rearSide
            ? "rear"
            : "side";
    return createMutableTex(512, 256, (ctx, w, h) => {
      paintEstimatedFacade(ctx, w, h, profile, stories, role);
    });
  }) as GeneralizedHomeTextureSet["wallTextures"];

  // Foundation cladding textures (stone or brick matching home's lower skirt)
  const paintFoundationSheet = (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    withWalkout: boolean
  ) => {
    paintMasonryBand(ctx, w, 0, h, profile.skirtStyle, profile.skirtRgb);
    // Top water-table sill cap right at FOUNDATION_TOP_Y
    ctx.fillStyle = "#dfd8ca";
    ctx.fillRect(0, 0, w, 7);
    ctx.fillStyle = "rgba(35, 28, 22, 0.25)";
    ctx.fillRect(0, 7, w, 2);
    if (withWalkout) {
      paintArchitecturalWindow(ctx, 74, 48, 66, 76, profile.trimHex, null);
      paintArchitecturalWindow(ctx, 214, 44, 86, 110, profile.trimHex, null);
      paintArchitecturalWindow(ctx, 372, 48, 66, 76, profile.trimHex, null);
    }
  };

  const foundationTexture = createMutableTex(
    512,
    256,
    (ctx, w, h) => paintFoundationSheet(ctx, w, h, false),
    true
  );
  const walkoutFoundationTexture = createMutableTex(
    512,
    256,
    (ctx, w, h) => paintFoundationSheet(ctx, w, h, true),
    false
  );

  // Seamless architectural shingle roof texture tinted to verified roof RGB
  const roofShingleTexture = createMutableTex(
    512,
    512,
    (ctx, w, h) => paintCustomShingleRoof(ctx, w, h, profile.roofRgb),
    true
  );
  roofShingleTexture.repeat.set(2.4, 2.4);

  // Load real elevation photos asynchronously and paint crisp Auditor facade crops in-place
  // onto matching cardinal sides (preferring sharp street-level Auditor photos over blurry oblique meshes)
  if (entries.length > 0) {
    void Promise.all(
      entries.map(async (entry) => ({
        entry,
        img: await loadElevationImage(entry.url),
      }))
    ).then((loaded) => {
      const valid = loaded
        .filter(
          (item): item is { entry: ElevationManifestEntry; img: HTMLImageElement } =>
            item.img !== null
        )
        .map((item) => ({
          ...item,
          crop: detectFacadePhotoCrop(item.img),
          vec: COMPASS_VECTORS[item.entry.direction],
        }));

      // Only apply sharp street-level Auditor photography directly onto wall quads;
      // oblique Google Earth 3D captures have already informed the clean daylight palette above!
      const auditorPhotos = valid.filter((v) => v.crop.isAuditor);
      if (auditorPhotos.length === 0) return;

      for (let sIdx = 0; sIdx < sides.length; sIdx++) {
        const side = sides[sIdx];
        const [nx, nz] = CARDINAL_NORMALS[side];
        let best: (typeof auditorPhotos)[number] | null = null;
        let bestDot = 0.55;
        for (const cand of auditorPhotos) {
          const dot = nx * cand.vec[0] + nz * cand.vec[1];
          if (dot > bestDot) {
            bestDot = dot;
            best = cand;
          }
        }
        if (!best) continue;

        const tex = wallTextures[sIdx];
        const canvas = tex.image as HTMLCanvasElement;
        const ctx = canvas.getContext("2d")!;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(
          best.img,
          best.crop.sx,
          best.crop.sy,
          best.crop.sw,
          best.crop.sh,
          0,
          0,
          canvas.width,
          canvas.height
        );
        // Subtle eave shadow for crisp roof-to-wall transition
        const eaveGrad = ctx.createLinearGradient(0, 0, 0, 14);
        eaveGrad.addColorStop(0, "rgba(16, 20, 24, 0.28)");
        eaveGrad.addColorStop(1, "rgba(16, 20, 24, 0.0)");
        ctx.fillStyle = eaveGrad;
        ctx.fillRect(0, 0, canvas.width, 14);
        tex.needsUpdate = true;
      }
    });
  }

  return {
    wallTextures,
    foundationTexture,
    walkoutFoundationTexture,
    roofShingleTexture,
    dispose: () => {
      for (const t of wallTextures) t.dispose();
      foundationTexture.dispose();
      walkoutFoundationTexture.dispose();
      roofShingleTexture.dispose();
    },
  };
}
