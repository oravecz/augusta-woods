import * as THREE from "three/webgpu";
import {
  COMPASS_VECTORS,
  type ElevationManifestEntry,
} from "../data/elevationsLoader";

export type CardinalSide = "n" | "e" | "s" | "w";

const CARDINAL_NORMALS: Record<CardinalSide, [number, number]> = {
  n: [0, -1],
  e: [1, 0],
  s: [0, 1],
  w: [-1, 0],
};

export interface ElevationMaterialSet {
  /** Indexed in order [n, e, s, w] matching BufferGeometry groups 0..3 */
  wallMaterials: [
    THREE.MeshStandardMaterial,
    THREE.MeshStandardMaterial,
    THREE.MeshStandardMaterial,
    THREE.MeshStandardMaterial,
  ];
  roofMaterial: THREE.MeshStandardMaterial;
  dispose: () => void;
}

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

/**
 * Build an extruded unit-height (y in [0, 1]) exterior wall mesh grouped by cardinal
 * facing (0=N, 1=E, 2=S, 3=W) with clean normalized facade UVs per side so real
 * elevation photographs map naturally across the entire house elevation.
 */
export function buildDirectionalWallsGeometry(
  ring: Array<[number, number]>,
  cx: number,
  cz: number
): THREE.BufferGeometry {
  const pts = normalizeFootprintRing(ring, cx, cz);
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const spanX = Math.max(1, maxX - minX);
  const spanZ = Math.max(1, maxZ - minZ);

  const buckets: Array<{
    positions: number[];
    normals: number[];
    uvs: number[];
  }> = [0, 1, 2, 3].map(() => ({ positions: [], normals: [], uvs: [] }));

  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[(i + 1) % pts.length];
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 1e-4) continue;

    // Outward normal for area2 > 0 ring in (+X East, +Z South)
    const nx = dz / len;
    const nz = -dx / len;

    // Classify into cardinal bucket: 0=N, 1=E, 2=S, 3=W
    let groupIdx: number;
    let uA: number;
    let uB: number;
    if (Math.abs(nz) >= Math.abs(nx)) {
      if (nz < 0) {
        // North (-Z): viewer looks South; left = East (maxX), right = West (minX)
        groupIdx = 0;
        uA = (maxX - ax) / spanX;
        uB = (maxX - bx) / spanX;
      } else {
        // South (+Z): viewer looks North; left = West (minX), right = East (maxX)
        groupIdx = 2;
        uA = (ax - minX) / spanX;
        uB = (bx - minX) / spanX;
      }
    } else if (nx > 0) {
      // East (+X): viewer looks West; left = South (maxZ), right = North (minZ)
      groupIdx = 1;
      uA = (maxZ - az) / spanZ;
      uB = (maxZ - bz) / spanZ;
    } else {
      // West (-X): viewer looks East; left = North (minZ), right = South (maxZ)
      groupIdx = 3;
      uA = (az - minZ) / spanZ;
      uB = (bz - minZ) / spanZ;
    }

    const bucket = buckets[groupIdx];
    // Outward CCW triangles: (B0, A0, A1) and (B0, A1, B1)
    bucket.positions.push(
      bx, 0, bz,
      ax, 0, az,
      ax, 1, az,
      bx, 0, bz,
      ax, 1, az,
      bx, 1, bz
    );
    for (let k = 0; k < 6; k++) {
      bucket.normals.push(nx, 0, nz);
    }
    bucket.uvs.push(
      uB, 0,
      uA, 0,
      uA, 1,
      uB, 0,
      uA, 1,
      uB, 1
    );
  }

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const geom = new THREE.BufferGeometry();

  let startVertex = 0;
  for (let g = 0; g < 4; g++) {
    const b = buckets[g];
    const vertCount = b.positions.length / 3;
    positions.push(...b.positions);
    normals.push(...b.normals);
    uvs.push(...b.uvs);
    geom.addGroup(startVertex, vertCount, g);
    startVertex += vertCount;
  }

  geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  return geom;
}

interface ImageCropAnalysis {
  isAuditorPhoto: boolean;
  contentLeft: number;
  contentRight: number;
  contentTop: number;
  contentBottom: number;
  wallColor: [number, number, number];
  roofColor: [number, number, number];
}

function analyzeElevationImage(img: HTMLImageElement): ImageCropAnalysis {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const sampleW = Math.min(240, w);
  const sampleH = Math.max(1, Math.round((sampleW * h) / Math.max(1, w)));

  const canvas = document.createElement("canvas");
  canvas.width = sampleW;
  canvas.height = sampleH;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, sampleW, sampleH);
  const px = ctx.getImageData(0, 0, sampleW, sampleH).data;

  // Detect left/right black pillarboxes (e.g. 4802_n.jpg)
  let leftCol = 0;
  for (let x = 0; x < Math.floor(sampleW * 0.2); x++) {
    let darkCount = 0;
    for (let y = 0; y < Math.floor(sampleH * 0.85); y += 2) {
      const i = (y * sampleW + x) * 4;
      if (px[i] < 18 && px[i + 1] < 18 && px[i + 2] < 18) darkCount++;
    }
    if (darkCount > sampleH * 0.35) leftCol = x + 1;
    else break;
  }

  let rightCol = sampleW - 1;
  for (let x = sampleW - 1; x > Math.floor(sampleW * 0.8); x--) {
    let darkCount = 0;
    for (let y = 0; y < Math.floor(sampleH * 0.85); y += 2) {
      const i = (y * sampleW + x) * 4;
      if (px[i] < 18 && px[i + 1] < 18 && px[i + 2] < 18) darkCount++;
    }
    if (darkCount > sampleH * 0.35) rightCol = x - 1;
    else break;
  }

  // Detect Delaware County Auditor white or black parcel-number banner at bottom
  let bannerRows = 0;
  for (let y = sampleH - 1; y > Math.floor(sampleH * 0.82); y--) {
    let extremeWhite = 0;
    let extremeBlack = 0;
    let total = 0;
    for (let x = leftCol; x <= rightCol; x += 2) {
      const i = (y * sampleW + x) * 4;
      const r = px[i];
      const g = px[i + 1];
      const b = px[i + 2];
      total++;
      if (r > 235 && g > 235 && b > 235) extremeWhite++;
      if (r < 24 && g < 24 && b < 24) extremeBlack++;
    }
    if (total > 0 && (extremeWhite / total > 0.62 || extremeBlack / total > 0.68)) {
      bannerRows++;
    } else if (bannerRows > 3) {
      break;
    }
  }

  const aspect = w / Math.max(1, h);
  const isAuditorPhoto =
    bannerRows >= 5 || (Math.abs(aspect - 4 / 3) < 0.03 && w <= 820);

  const trimBottomPx = bannerRows >= 4 ? bannerRows + 2 : isAuditorPhoto ? Math.round(sampleH * 0.11) : 0;
  const usableBottom = sampleH - trimBottomPx;

  // Sample average wall color from middle facade band & roof color from upper center band
  const sampleBandColor = (
    x0Frac: number,
    x1Frac: number,
    y0Frac: number,
    y1Frac: number,
    rejectSkyGreen: boolean
  ): [number, number, number] => {
    const x0 = Math.max(leftCol, Math.floor(leftCol + (rightCol - leftCol) * x0Frac));
    const x1 = Math.min(rightCol, Math.floor(leftCol + (rightCol - leftCol) * x1Frac));
    const y0 = Math.floor(usableBottom * y0Frac);
    const y1 = Math.floor(usableBottom * y1Frac);
    let sr = 0;
    let sg = 0;
    let sb = 0;
    let cnt = 0;
    for (let y = y0; y < y1; y += 2) {
      for (let x = x0; x < x1; x += 2) {
        const i = (y * sampleW + x) * 4;
        const r = px[i];
        const g = px[i + 1];
        const b = px[i + 2];
        if (rejectSkyGreen) {
          // Reject bright blue sky and saturated green foliage/grass
          if (b > 175 && b > r + 35 && b > g + 10) continue;
          if (g > r + 18 && g > b + 18) continue;
        }
        sr += r;
        sg += g;
        sb += b;
        cnt++;
      }
    }
    if (cnt < 8) return [175, 165, 150];
    return [Math.round(sr / cnt), Math.round(sg / cnt), Math.round(sb / cnt)];
  };

  const wallColor = isAuditorPhoto
    ? sampleBandColor(0.18, 0.82, 0.32, 0.62, true)
    : sampleBandColor(0.25, 0.78, 0.52, 0.82, true);

  const roofColor = isAuditorPhoto
    ? sampleBandColor(0.24, 0.76, 0.10, 0.28, true)
    : sampleBandColor(0.25, 0.75, 0.18, 0.48, true);

  return {
    isAuditorPhoto,
    contentLeft: leftCol / sampleW,
    contentRight: (rightCol + 1) / sampleW,
    contentTop: 0,
    contentBottom: usableBottom / sampleH,
    wallColor,
    roofColor,
  };
}

export interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Create a clean facade CanvasTexture from a loaded elevation photo, stripping
 * Auditor banners, pillarboxes, sky, and foreground lawn.
 */
export function buildCroppedFacadeTexture(
  img: HTMLImageElement,
  analysis: ImageCropAnalysis,
  explicitCrop?: CropRect
): THREE.CanvasTexture {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;

  let sx: number;
  let sy: number;
  let sw: number;
  let sh: number;

  if (explicitCrop) {
    sx = explicitCrop.x * iw;
    sy = explicitCrop.y * ih;
    sw = explicitCrop.w * iw;
    sh = explicitCrop.h * ih;
  } else {
    const cW = analysis.contentRight - analysis.contentLeft;
    const cH = analysis.contentBottom - analysis.contentTop;
    if (analysis.isAuditorPhoto) {
      // House wall facade sits cleanly between eaves (~21% down) and foundation (~69% down)
      sx = (analysis.contentLeft + cW * 0.05) * iw;
      sw = cW * 0.9 * iw;
      sy = (analysis.contentTop + cH * 0.21) * ih;
      sh = cH * 0.48 * ih;
    } else {
      // Oblique aerial 3D rendering: lower-middle elevation body
      sx = (analysis.contentLeft + cW * 0.14) * iw;
      sw = cW * 0.72 * iw;
      sy = (analysis.contentTop + cH * 0.42) * ih;
      sh = cH * 0.46 * ih;
    }
  }

  const outW = 512;
  const outH = 256;
  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);

  // Subtle top eave shadow line & foundation base trim for clean grounding
  const eaveGrad = ctx.createLinearGradient(0, 0, 0, 14);
  eaveGrad.addColorStop(0, "rgba(18, 22, 24, 0.32)");
  eaveGrad.addColorStop(1, "rgba(18, 22, 24, 0.0)");
  ctx.fillStyle = eaveGrad;
  ctx.fillRect(0, 0, outW, 14);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Synthesize a harmonized siding + window facade texture derived from a house's
 * own supplied elevation photos for sides without a direct photograph (e.g. rear walls).
 */
export function buildHarmonizedSidingTexture(
  wallRgb: [number, number, number],
  options: {
    stoneBase?: boolean;
    windowCols?: number;
    stories?: number;
    trimHex?: string;
  } = {}
): THREE.CanvasTexture {
  const {
    stoneBase = true,
    windowCols = 4,
    stories = 2,
    trimHex = "#f1eee6",
  } = options;
  const w = 512;
  const h = 256;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;

  const [r, g, b] = wallRgb;
  ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
  ctx.fillRect(0, 0, w, h);

  // Horizontal lap-siding planks
  const plankH = 7;
  for (let y = 0; y < h; y += plankH) {
    ctx.fillStyle = "rgba(0, 0, 0, 0.09)";
    ctx.fillRect(0, y + plankH - 1, w, 1.5);
    ctx.fillStyle = "rgba(255, 255, 255, 0.05)";
    ctx.fillRect(0, y, w, 1);
  }

  // Optional warm natural stone veneer skirt along bottom 26%
  if (stoneBase) {
    const skirtTop = Math.round(h * 0.74);
    ctx.fillStyle = "#b8a78f";
    ctx.fillRect(0, skirtTop, w, h - skirtTop);
    const tones = ["#c8b89f", "#a99780", "#968570", "#d1c3ac", "#8b7c68"];
    let rowIdx = 0;
    for (let y = skirtTop; y < h; y += 9) {
      let x = (rowIdx % 2) * -14;
      while (x < w) {
        const bw = 20 + ((x * 13 + rowIdx * 29) % 24);
        ctx.fillStyle = tones[Math.abs(x + rowIdx * 7) % tones.length];
        ctx.fillRect(x + 1, y + 1, bw - 2, 7);
        x += bw;
      }
      rowIdx++;
    }
    // Stone water-table sill cap
    ctx.fillStyle = "#d9d2c4";
    ctx.fillRect(0, skirtTop - 3, w, 4);
  }

  // White corner trim boards & top frieze
  ctx.fillStyle = trimHex;
  ctx.fillRect(0, 0, 10, h);
  ctx.fillRect(w - 10, 0, 10, h);
  ctx.fillRect(0, 0, w, 8);

  // Multi-pane framed residential windows
  const rows = stories <= 1 ? [0.42] : [0.27, 0.62];
  for (const rowFrac of rows) {
    const winH = stories <= 1 ? 74 : 56;
    const winW = 46;
    const cy = Math.round(h * rowFrac);
    for (let c = 0; c < windowCols; c++) {
      const cx = Math.round(((c + 0.5) / windowCols) * (w - 60) + 30);
      const x0 = cx - Math.floor(winW / 2);
      const y0 = cy - Math.floor(winH / 2);

      // Outer white casing
      ctx.fillStyle = trimHex;
      ctx.fillRect(x0 - 4, y0 - 4, winW + 8, winH + 8);

      // Dark tinted architectural window glass
      const glassGrad = ctx.createLinearGradient(x0, y0, x0, y0 + winH);
      glassGrad.addColorStop(0, "#24303a");
      glassGrad.addColorStop(0.55, "#364652");
      glassGrad.addColorStop(1, "#1e272e");
      ctx.fillStyle = glassGrad;
      ctx.fillRect(x0, y0, winW, winH);

      // Muntin grids
      ctx.fillStyle = "rgba(236, 232, 224, 0.78)";
      ctx.fillRect(x0 + winW * 0.5 - 1, y0, 2, winH);
      ctx.fillRect(x0, y0 + winH * 0.5 - 1, winW, 2);
      ctx.fillStyle = "rgba(236, 232, 224, 0.42)";
      ctx.fillRect(x0 + winW * 0.25, y0, 1, winH);
      ctx.fillRect(x0 + winW * 0.75, y0, 1, winH);
      ctx.fillRect(x0, y0 + winH * 0.25, winW, 1);
      ctx.fillRect(x0, y0 + winH * 0.75, winW, 1);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Synthesize an architectural shingle roof texture tinted to match the roof color
 * extracted from the home's elevation photographs.
 */
export function buildRoofShingleTexture(
  roofRgb: [number, number, number]
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;

  const [r, g, b] = roofRgb;
  ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
  ctx.fillRect(0, 0, size, size);

  const rowH = 16;
  for (let row = 0; row < size / rowH; row++) {
    const y = row * rowH;
    const offset = (row % 2) * 18;
    for (let x = -offset; x < size; x += 36) {
      const shade = ((row * 31 + x * 17) % 19) - 9;
      const sr = Math.max(18, Math.min(240, r + shade));
      const sg = Math.max(18, Math.min(240, g + shade));
      const sb = Math.max(18, Math.min(240, b + shade));
      ctx.fillStyle = `rgb(${sr}, ${sg}, ${sb})`;
      ctx.fillRect(x, y, 35, rowH - 2);
      ctx.fillStyle = "rgba(0, 0, 0, 0.26)";
      ctx.fillRect(x, y + rowH - 2, 36, 2);
      ctx.fillStyle = "rgba(0, 0, 0, 0.14)";
      ctx.fillRect(x + 35, y, 1, rowH);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3.5, 3.5);
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Create a 4-side material set (N, E, S, W) + roof material for any house that has
 * supplied elevation images in `/elevations/`. Loads asynchronously and updates
 * materials in-place as soon as photos decode.
 */
export function createElevationMaterialSet(
  entries: ElevationManifestEntry[],
  fallbackWallColor: THREE.Color,
  fallbackRoofColor: number,
  stories: number
): ElevationMaterialSet {
  const createdTextures: THREE.Texture[] = [];

  const wallMaterials = (["n", "e", "s", "w"] as CardinalSide[]).map(
    () =>
      new THREE.MeshStandardMaterial({
        color: fallbackWallColor.clone(),
        roughness: 0.78,
        metalness: 0.03,
      })
  ) as ElevationMaterialSet["wallMaterials"];

  const roofMaterial = new THREE.MeshStandardMaterial({
    color: fallbackRoofColor,
    roughness: 0.86,
    metalness: 0.04,
  });

  // Load all supplied elevation images for this home in parallel
  void Promise.all(
    entries.map(async (entry) => ({
      entry,
      img: await loadElevationImage(entry.url),
    }))
  ).then((decoded) => {
    const valid = decoded.filter(
      (d): d is { entry: ElevationManifestEntry; img: HTMLImageElement } =>
        d.img !== null
    );
    if (valid.length === 0) return;

    const analyzed = valid.map(({ entry, img }) => ({
      entry,
      img,
      analysis: analyzeElevationImage(img),
      vec: COMPASS_VECTORS[entry.direction],
    }));

    // Prefer Auditor street-level photo for true daylight color calibration
    const primary =
      analyzed.find((a) => a.analysis.isAuditorPhoto) ?? analyzed[0];

    const harmonizedSideTex = buildHarmonizedSidingTexture(
      primary.analysis.wallColor,
      { stoneBase: true, stories }
    );
    createdTextures.push(harmonizedSideTex);

    const roofTex = buildRoofShingleTexture(primary.analysis.roofColor);
    createdTextures.push(roofTex);
    roofMaterial.color.setHex(0xffffff);
    roofMaterial.map = roofTex;
    roofMaterial.needsUpdate = true;

    const facadeTexCache = new Map<string, THREE.CanvasTexture>();
    const getFacadeTex = (item: (typeof analyzed)[number]): THREE.CanvasTexture => {
      let tex = facadeTexCache.get(item.entry.file);
      if (!tex) {
        tex = buildCroppedFacadeTexture(item.img, item.analysis);
        facadeTexCache.set(item.entry.file, tex);
        createdTextures.push(tex);
      }
      return tex;
    };

    const sides: CardinalSide[] = ["n", "e", "s", "w"];
    for (let sIdx = 0; sIdx < sides.length; sIdx++) {
      const side = sides[sIdx];
      const [nx, nz] = CARDINAL_NORMALS[side];

      // Pick the elevation image whose compass direction aligns best with this wall normal
      let best: (typeof analyzed)[number] | null = null;
      let bestScore = -2;
      for (const cand of analyzed) {
        const dot = nx * cand.vec[0] + nz * cand.vec[1];
        // Slightly prefer crisp street-level Auditor photos over oblique aerials at equal alignment
        const score = dot + (cand.analysis.isAuditorPhoto ? 0.08 : 0);
        if (score > bestScore) {
          bestScore = score;
          best = cand;
        }
      }

      const mat = wallMaterials[sIdx];
      if (best && bestScore >= 0.55) {
        mat.map = getFacadeTex(best);
      } else {
        mat.map = harmonizedSideTex;
      }
      mat.color.setHex(0xffffff);
      mat.needsUpdate = true;
    }
  });

  return {
    wallMaterials,
    roofMaterial,
    dispose: () => {
      for (const t of createdTextures) t.dispose();
      for (const m of wallMaterials) m.dispose();
      roofMaterial.dispose();
    },
  };
}

/**
 * Specialized high-precision elevation textures for 7504 Augusta Woods Ter derived
 * from `/elevations/7504_s.jpg`, `/elevations/7504_se.jpg`, and `/elevations/7504_w.jpg`.
 *
 * IMPORTANT (WebGPU): Every CanvasTexture is allocated at its final pixel dimensions
 * upfront and updated in-place on the same HTMLCanvasElement so GPU texture sizes never
 * change across frames.
 */
export interface Hero7504Textures {
  southMainTex: THREE.CanvasTexture;
  southUpperRightTex: THREE.CanvasTexture;
  southGarageTex: THREE.CanvasTexture;
  garageReturnTex: THREE.CanvasTexture;
  eastGarageTex: THREE.CanvasTexture;
  westFacadeTex: THREE.CanvasTexture;
  northRearTex: THREE.CanvasTexture;
  foundationStoneTex: THREE.CanvasTexture;
  walkoutRearFoundationTex: THREE.CanvasTexture;
  roofShingleTex: THREE.CanvasTexture;
  ready: Promise<void>;
  dispose: () => void;
}

function createMutableCanvasTexture(
  w: number,
  h: number,
  initialDraw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  repeat = false
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  initialDraw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function repaintCanvasTexture(
  tex: THREE.CanvasTexture,
  drawFn: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
): void {
  const canvas = tex.image as HTMLCanvasElement;
  const ctx = canvas.getContext("2d")!;
  drawFn(ctx, canvas.width, canvas.height);
  tex.needsUpdate = true;
}

/**
 * Draw crisp horizontal slate-blue lap siding + optional warm stone veneer skirt
 * matching the daylight color palette of 7504_s.jpg.
 */
function paintSlateBlueSidingBase(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  options: { stoneHeightFrac?: number; trimWidth?: number } = {}
): void {
  const { stoneHeightFrac = 0.24, trimWidth = 9 } = options;

  // Slate blue-gray siding base sampled from sunlit 7504_s.jpg
  ctx.fillStyle = "#5a7183";
  ctx.fillRect(0, 0, w, h);

  // Horizontal lap siding planks with subtle shadow lines
  const plankH = Math.max(5, Math.round(h / 36));
  for (let y = 0; y < h; y += plankH) {
    ctx.fillStyle = "rgba(18, 28, 36, 0.14)";
    ctx.fillRect(0, y + plankH - 1, w, 1.5);
    ctx.fillStyle = "rgba(255, 255, 255, 0.05)";
    ctx.fillRect(0, y, w, 1);
  }

  // Natural tan/buff stone veneer skirt matching 7504_s.jpg
  if (stoneHeightFrac > 0) {
    const skirtTop = Math.round(h * (1 - stoneHeightFrac));
    ctx.fillStyle = "#b9a78d";
    ctx.fillRect(0, skirtTop, w, h - skirtTop);
    const tones = ["#cabaa1", "#ae9c84", "#988770", "#d4c5ae", "#8d7d68"];
    let rowIdx = 0;
    for (let y = skirtTop; y < h; y += 9) {
      let x = (rowIdx % 2) * -14;
      while (x < w) {
        const bw = 20 + ((Math.abs(x) * 13 + rowIdx * 29) % 24);
        ctx.fillStyle = tones[Math.abs(x + rowIdx * 7) % tones.length];
        ctx.fillRect(x + 1, y + 1, bw - 2, 7);
        x += bw;
      }
      rowIdx++;
    }
    // Stone water-table sill cap
    ctx.fillStyle = "#dcd5c8";
    ctx.fillRect(0, skirtTop - 3, w, 4);
  }

  // Crisp white corner boards & top fascia frieze
  if (trimWidth > 0) {
    ctx.fillStyle = "#f2efe8";
    ctx.fillRect(0, 0, w, trimWidth);
    ctx.fillRect(0, 0, trimWidth, h);
    ctx.fillRect(w - trimWidth, 0, trimWidth, h);
  }
}

function paintMultiPaneWindow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  ww: number,
  wh: number,
  doubleWide = false
): void {
  // White exterior window casing
  ctx.fillStyle = "#f4f2ec";
  ctx.fillRect(x - 5, y - 5, ww + 10, wh + 10);

  // Subtle recessed dark window glass
  const glassGrad = ctx.createLinearGradient(x, y, x, y + wh);
  glassGrad.addColorStop(0, "#212e38");
  glassGrad.addColorStop(0.55, "#324350");
  glassGrad.addColorStop(1, "#1c262e");
  ctx.fillStyle = glassGrad;
  ctx.fillRect(x, y, ww, wh);

  // Center mullion (thicker for paired windows)
  ctx.fillStyle = "#f0ede6";
  ctx.fillRect(x + ww * 0.5 - (doubleWide ? 2.5 : 1), y, doubleWide ? 5 : 2, wh);
  ctx.fillRect(x, y + wh * 0.5 - 1, ww, 2);

  // Fine grille muntins
  ctx.fillStyle = "rgba(238, 234, 226, 0.45)";
  const cols = doubleWide ? 6 : 4;
  for (let c = 1; c < cols; c++) {
    ctx.fillRect(x + (ww * c) / cols, y, 1, wh);
  }
  for (let r = 1; r < 4; r++) {
    ctx.fillRect(x, y + (wh * r) / 4, ww, 1);
  }
}

/**
 * Seamless dark charcoal / slate-black architectural shingle roof texture with
 * dimensional staggered shingle tabs and fine asphalt mineral grain (no cropped photo
 * trim or repeating artifacts).
 */
function paintDarkCharcoalRoofShingles(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number
): void {
  ctx.fillStyle = "#262a30";
  ctx.fillRect(0, 0, w, h);

  const courseH = 16;
  const rows = Math.ceil(h / courseH);
  const tabPalette = [
    [35, 39, 45],
    [41, 45, 52],
    [48, 52, 60],
    [31, 35, 40],
    [53, 58, 66],
    [38, 42, 48],
  ];

  // Deterministic pseudo-random helper for tileable shingle variation
  const hash = (a: number, b: number) => {
    const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453123;
    return n - Math.floor(n);
  };

  for (let row = 0; row < rows; row++) {
    const y = row * courseH;
    const shift = (row % 2) * 24;
    const tabW = 48;
    for (let col = -1; col <= Math.ceil(w / tabW) + 1; col++) {
      const x = col * tabW + shift;
      const wrappedCol = ((col % Math.round(w / tabW)) + Math.round(w / tabW)) % Math.round(w / tabW);
      const hVal = hash(row, wrappedCol);
      const [r, g, b] = tabPalette[Math.floor(hVal * tabPalette.length)];

      // Main shingle tab body
      ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
      ctx.fillRect(x, y, tabW - 1, courseH - 2);

      // Dimensional double-layer architectural shadow tab
      if (hVal > 0.42) {
        ctx.fillStyle = `rgb(${Math.max(18, r - 7)}, ${Math.max(20, g - 7)}, ${Math.max(24, b - 7)})`;
        ctx.fillRect(x + 4, y + 3, tabW * 0.52, courseH - 5);
      }

      // Vertical tab cutout slot
      ctx.fillStyle = "rgba(10, 12, 16, 0.55)";
      ctx.fillRect(x + tabW - 2, y, 2, courseH);
    }

    // Horizontal course shadow edge
    ctx.fillStyle = "rgba(8, 10, 14, 0.62)";
    ctx.fillRect(0, y + courseH - 2, w, 2);
    ctx.fillStyle = "rgba(255, 255, 255, 0.04)";
    ctx.fillRect(0, y, w, 1);
  }

  // Fine asphalt mineral granule speckle across the entire roof sheet
  for (let i = 0; i < 3600; i++) {
    const gx = Math.floor(hash(i, 1.3) * w);
    const gy = Math.floor(hash(i, 7.9) * h);
    const bright = hash(i, 3.7) > 0.5;
    ctx.fillStyle = bright
      ? "rgba(195, 205, 218, 0.06)"
      : "rgba(6, 8, 12, 0.12)";
    ctx.fillRect(gx, gy, 2, 1);
  }
}

export function create7504ElevationTextures(): Hero7504Textures {
  // 1. South main facade (512x320) — initialized at final resolution, then populated from 7504_s.jpg
  const southMainTex = createMutableCanvasTexture(512, 320, (ctx, w, h) => {
    paintSlateBlueSidingBase(ctx, w, h, { stoneHeightFrac: 0.46 });
    paintMultiPaneWindow(ctx, 48, 36, 72, 84, true);
    paintMultiPaneWindow(ctx, 48, 182, 72, 92, true);
    paintMultiPaneWindow(ctx, 216, 36, 84, 96, true);
    paintMultiPaneWindow(ctx, 376, 36, 76, 84, true);
  });

  // 2. South upper-right 2nd-floor extension behind garage roof (256x160)
  const southUpperRightTex = createMutableCanvasTexture(256, 160, (ctx, w, h) => {
    paintSlateBlueSidingBase(ctx, w, h, { stoneHeightFrac: 0, trimWidth: 7 });
    paintMultiPaneWindow(ctx, 88, 36, 76, 78, true);
  });

  // 3. South projecting garage wing (512x256) — populated directly from 7504_s.jpg right wing
  const southGarageTex = createMutableCanvasTexture(512, 256, (ctx, w, h) => {
    paintSlateBlueSidingBase(ctx, w, h, { stoneHeightFrac: 0.22 });
    paintMultiPaneWindow(ctx, 74, 58, 134, 114, true);
    paintMultiPaneWindow(ctx, 304, 58, 134, 114, true);
  });

  // 4. West return wall of projecting front garage wing (256x256)
  const garageReturnTex = createMutableCanvasTexture(256, 256, (ctx, w, h) => {
    paintSlateBlueSidingBase(ctx, w, h, { stoneHeightFrac: 0.22 });
  });

  // 5. East elevation (512x256): single + double white side-entry garage doors, service door,
  // blue-gray lap siding & rear windows matching 7504_se.jpg in balanced daylight lighting
  const eastGarageTex = createMutableCanvasTexture(512, 256, (ctx, w, h) => {
    paintSlateBlueSidingBase(ctx, w, h, { stoneHeightFrac: 0.16 });

    const drawGarageDoor = (x: number, width: number) => {
      const top = Math.round(h * 0.42);
      const dh = h - top - 2;
      // White trim surround
      ctx.fillStyle = "#f4f2ec";
      ctx.fillRect(x - 5, top - 5, width + 10, dh + 5);
      // Warm white carriage door panels
      ctx.fillStyle = "#e8e6e0";
      ctx.fillRect(x, top, width, dh);
      const rows = 4;
      const cols = width > 100 ? 4 : 2;
      const rh = dh / rows;
      const cw = width / cols;
      ctx.strokeStyle = "rgba(84, 92, 100, 0.36)";
      ctx.lineWidth = 1.5;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          ctx.strokeRect(x + c * cw + 5, top + r * rh + 4, cw - 10, rh - 8);
        }
      }
      // Carriage lantern sconce
      ctx.fillStyle = "#1f2328";
      ctx.fillRect(x - 10, top + 14, 4, 11);
    };

    // Left (South garage wing): single bay + double bay matching 7504_se.jpg
    drawGarageDoor(22, 74);
    drawGarageDoor(114, 142);

    // Side entry service door (visible right of garage doors in 7504_se.jpg)
    ctx.fillStyle = "#f4f2ec";
    ctx.fillRect(284, Math.round(h * 0.54), 28, Math.round(h * 0.44));
    ctx.fillStyle = "#25333d";
    ctx.fillRect(291, Math.round(h * 0.59), 14, 20);

    // Rear East 2nd-floor & 1st-floor windows
    paintMultiPaneWindow(ctx, 356, 36, 48, 56, false);
    paintMultiPaneWindow(ctx, 430, 36, 48, 56, false);
    paintMultiPaneWindow(ctx, 356, 140, 48, 58, false);
    paintMultiPaneWindow(ctx, 430, 140, 48, 58, false);
  });

  // 6. West elevation (512x256): daylight-matched blue-gray lap siding, stone skirt, white trim,
  // and window arrangement matching 7504_w.jpg without heavy tree shadows
  const westFacadeTex = createMutableCanvasTexture(512, 256, (ctx, w, h) => {
    paintSlateBlueSidingBase(ctx, w, h, { stoneHeightFrac: 0.22 });
    paintMultiPaneWindow(ctx, 76, 38, 54, 58, false);
    paintMultiPaneWindow(ctx, 224, 38, 64, 58, true);
    paintMultiPaneWindow(ctx, 382, 38, 54, 58, false);
    paintMultiPaneWindow(ctx, 76, 134, 54, 58, false);
    paintMultiPaneWindow(ctx, 382, 134, 54, 58, false);
  });

  // 7. North rear elevation (512x256): harmonized blue-gray siding, stone base & windows
  const northRearTex = createMutableCanvasTexture(512, 256, (ctx, w, h) => {
    paintSlateBlueSidingBase(ctx, w, h, { stoneHeightFrac: 0.24 });
    paintMultiPaneWindow(ctx, 56, 36, 62, 58, true);
    paintMultiPaneWindow(ctx, 182, 36, 62, 58, true);
    paintMultiPaneWindow(ctx, 304, 36, 62, 58, true);
    paintMultiPaneWindow(ctx, 412, 36, 48, 58, false);
    paintMultiPaneWindow(ctx, 56, 132, 62, 62, true);
    paintMultiPaneWindow(ctx, 206, 128, 96, 86, true); // rear patio doors
    paintMultiPaneWindow(ctx, 386, 132, 68, 62, true);
  });

  // 8. Continuous cultured stone veneer foundation wrap (512x256, horizontally tileable)
  // Matches the warm buff/tan stone base of 7504_s.jpg to clad all exposed above-grade foundation walls
  const paintStoneVeneerSheet = (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    withWalkoutWindows: boolean
  ) => {
    ctx.fillStyle = "#b5a38a";
    ctx.fillRect(0, 0, w, h);

    const tones = [
      "#c9b9a1",
      "#b6a48c",
      "#a29078",
      "#d3c5ae",
      "#94836d",
      "#beb098",
      "#8c7c68",
    ];
    const courseH = 14;
    let rowIdx = 0;
    for (let y = 0; y < h; y += courseH) {
      let x = (rowIdx % 2) * -18;
      while (x < w) {
        const bw = 28 + ((Math.abs(x) * 17 + rowIdx * 31) % 34);
        ctx.fillStyle = tones[Math.abs(x * 3 + rowIdx * 11) % tones.length];
        ctx.fillRect(x + 1, y + 1, bw - 2, courseH - 2);
        // Subtle mortar shadow & highlight per ashlar stone block
        ctx.fillStyle = "rgba(42, 36, 28, 0.22)";
        ctx.fillRect(x, y + courseH - 1, bw, 1);
        ctx.fillStyle = "rgba(255, 250, 240, 0.1)";
        ctx.fillRect(x + 1, y + 1, bw - 2, 1.5);
        x += bw;
      }
      rowIdx++;
    }

    // Top limestone water-table sill cap right where foundation meets 1st-floor siding
    ctx.fillStyle = "#dfd8cb";
    ctx.fillRect(0, 0, w, 7);
    ctx.fillStyle = "rgba(40, 34, 26, 0.28)";
    ctx.fillRect(0, 7, w, 2);

    // Optional walkout lower-level windows along the tall exposed North rear foundation wall
    if (withWalkoutWindows) {
      paintMultiPaneWindow(ctx, 64, 46, 72, 82, true);
      paintMultiPaneWindow(ctx, 214, 44, 92, 118, true); // walkout patio slider
      paintMultiPaneWindow(ctx, 376, 46, 72, 82, true);
    }
  };

  const foundationStoneTex = createMutableCanvasTexture(
    512,
    256,
    (ctx, w, h) => paintStoneVeneerSheet(ctx, w, h, false),
    true
  );

  const walkoutRearFoundationTex = createMutableCanvasTexture(
    512,
    256,
    (ctx, w, h) => paintStoneVeneerSheet(ctx, w, h, true),
    false
  );

  // 9. Dark charcoal / slate-black architectural shingle roof texture (512x512, seamless tile)
  const roofShingleTex = createMutableCanvasTexture(
    512,
    512,
    paintDarkCharcoalRoofShingles,
    true
  );
  roofShingleTex.repeat.set(2.4, 2.4);

  // Load 7504_s.jpg and apply crisp direct facade crops onto South main & South garage wing
  const ready = loadElevationImage("/elevations/7504_s.jpg").then((imgS) => {
    if (!imgS) return;
    const iw = imgS.naturalWidth;
    const ih = imgS.naturalHeight;

    // 1. South main 2-story block + stone left wall + portico + lime-green door + French balcony doors
    // Exact crop of 7504_s.jpg left elevation (excluding sky, lawn, and bottom Auditor banner)
    repaintCanvasTexture(southMainTex, (ctx, w, h) => {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(
        imgS,
        iw * 0.036,
        ih * 0.212,
        iw * 0.405,
        ih * 0.418,
        0,
        0,
        w,
        h
      );
      // Subtle top eave shadow for crisp grounding under white fascia
      const eaveGrad = ctx.createLinearGradient(0, 0, 0, 12);
      eaveGrad.addColorStop(0, "rgba(14, 18, 22, 0.28)");
      eaveGrad.addColorStop(1, "rgba(14, 18, 22, 0.0)");
      ctx.fillStyle = eaveGrad;
      ctx.fillRect(0, 0, w, 12);
    });

    // 2. South projecting front garage wing (two wide white-trimmed windows + stone base skirt)
    repaintCanvasTexture(southGarageTex, (ctx, w, h) => {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(
        imgS,
        iw * 0.416,
        ih * 0.318,
        iw * 0.432,
        ih * 0.312,
        0,
        0,
        w,
        h
      );
      const eaveGrad = ctx.createLinearGradient(0, 0, 0, 10);
      eaveGrad.addColorStop(0, "rgba(14, 18, 22, 0.28)");
      eaveGrad.addColorStop(1, "rgba(14, 18, 22, 0.0)");
      ctx.fillStyle = eaveGrad;
      ctx.fillRect(0, 0, w, 10);
    });
  });

  return {
    southMainTex,
    southUpperRightTex,
    southGarageTex,
    garageReturnTex,
    eastGarageTex,
    westFacadeTex,
    northRearTex,
    foundationStoneTex,
    walkoutRearFoundationTex,
    roofShingleTex,
    ready,
    dispose: () => {
      southMainTex.dispose();
      southUpperRightTex.dispose();
      southGarageTex.dispose();
      garageReturnTex.dispose();
      eastGarageTex.dispose();
      westFacadeTex.dispose();
      northRearTex.dispose();
      foundationStoneTex.dispose();
      walkoutRearFoundationTex.dispose();
      roofShingleTex.dispose();
    },
  };
}
