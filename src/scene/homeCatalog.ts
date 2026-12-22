import * as THREE from "three/webgpu";
import type { ElevationManifestEntry } from "../data/elevationsLoader";
import { loadElevationImage } from "./elevationTexturing";
import { FACADE_PHOTOS } from "./facadePhotos";
import { FACADE_SIDES, paintFacadePhoto, type FacadeFace } from "./facadeWrap";

export interface HomeStyleProfile {
  streetNumber: string;
  streetMatch: "AUGUSTA WOODS CT" | "AUGUSTA WOODS TER";
  /** Fractional offset within Auditor yearBuilt so same-year neighbors stagger naturally */
  completionOffsetYears: number;
  /** Predominant siding color, sampled from the home's elevation photo */
  wallRgb: [number, number, number];
  roofRgb: [number, number, number];
  trimHex: string;
}

/**
 * Verified architectural profiles for all 22 primary subdivision residences on Augusta Woods Ct
 * and Augusta Woods Ter, derived directly from the 35 supplied `/elevations/` photos.
 * Note: 4914 Augusta Woods Ct (1988 legacy estate outside the platted subdivision) is intentionally
 * excluded so it renders as a standard non-textured property like Frasier Rd homes.
 */
export const AUGUSTA_WOODS_CT_TER_CATALOG: ReadonlyArray<HomeStyleProfile> = [
  // --- Augusta Woods Ct ---
  {
    streetNumber: "4802",
    streetMatch: "AUGUSTA WOODS CT",
    completionOffsetYears: 0.22,
    wallRgb: [192, 183, 166],
    roofRgb: [84, 72, 66],
    trimHex: "#d8ccbb",
  },
  {
    streetNumber: "4832",
    streetMatch: "AUGUSTA WOODS CT",
    completionOffsetYears: 0.15,
    wallRgb: [207, 179, 129],
    roofRgb: [53, 43, 37],
    trimHex: "#f5f1e8",
  },
  {
    streetNumber: "4858",
    streetMatch: "AUGUSTA WOODS CT",
    completionOffsetYears: 0.56,
    wallRgb: [195, 187, 170],
    roofRgb: [35, 38, 43],
    trimHex: "#f0ece2",
  },
  {
    streetNumber: "4863",
    streetMatch: "AUGUSTA WOODS CT",
    completionOffsetYears: 0.1,
    wallRgb: [189, 158, 133],
    roofRgb: [86, 70, 56],
    trimHex: "#f2ece0",
  },
  {
    streetNumber: "4882",
    streetMatch: "AUGUSTA WOODS CT",
    completionOffsetYears: 0.08,
    wallRgb: [114, 85, 79],
    roofRgb: [70, 59, 54],
    trimHex: "#f3efe6",
  },
  {
    streetNumber: "4889",
    streetMatch: "AUGUSTA WOODS CT",
    completionOffsetYears: 0.34,
    wallRgb: [211, 201, 174],
    roofRgb: [102, 84, 66],
    trimHex: "#ede7d9",
  },
  {
    streetNumber: "4900",
    streetMatch: "AUGUSTA WOODS CT",
    completionOffsetYears: 0.48,
    wallRgb: [144, 142, 141],
    roofRgb: [39, 41, 46],
    trimHex: "#e8e3d6",
  },
  {
    streetNumber: "4907",
    streetMatch: "AUGUSTA WOODS CT",
    completionOffsetYears: 0.46,
    wallRgb: [200, 187, 167],
    roofRgb: [90, 76, 62],
    trimHex: "#d8ccb8",
  },
  {
    streetNumber: "4918",
    streetMatch: "AUGUSTA WOODS CT",
    completionOffsetYears: 0.62,
    wallRgb: [214, 187, 149],
    roofRgb: [89, 73, 59],
    trimHex: "#eee8da",
  },

  // --- Augusta Woods Ter ---
  {
    streetNumber: "7475",
    streetMatch: "AUGUSTA WOODS TER",
    completionOffsetYears: 0.1,
    wallRgb: [212, 212, 212],
    roofRgb: [94, 82, 68],
    trimHex: "#f2efe7",
  },
  {
    streetNumber: "7479",
    streetMatch: "AUGUSTA WOODS TER",
    completionOffsetYears: 0.16,
    wallRgb: [184, 172, 161],
    roofRgb: [46, 50, 56],
    trimHex: "#ebe6da",
  },
  {
    streetNumber: "7482",
    streetMatch: "AUGUSTA WOODS TER",
    completionOffsetYears: 0.84,
    wallRgb: [214, 202, 186],
    roofRgb: [101, 83, 66],
    trimHex: "#f1ece0",
  },
  {
    streetNumber: "7483",
    streetMatch: "AUGUSTA WOODS TER",
    completionOffsetYears: 0.28,
    wallRgb: [169, 151, 144],
    roofRgb: [63, 50, 44],
    trimHex: "#dfd3b9",
  },
  {
    streetNumber: "7504",
    streetMatch: "AUGUSTA WOODS TER",
    completionOffsetYears: 0,
    wallRgb: [112, 122, 126],
    roofRgb: [38, 42, 48],
    trimHex: "#f2efe8",
  },
  {
    streetNumber: "7528",
    streetMatch: "AUGUSTA WOODS TER",
    completionOffsetYears: 0,
    wallRgb: [167, 156, 139],
    roofRgb: [87, 79, 69],
    trimHex: "#d8ceb8",
  },
  {
    streetNumber: "7553",
    streetMatch: "AUGUSTA WOODS TER",
    completionOffsetYears: 0.82,
    wallRgb: [198, 155, 116],
    roofRgb: [74, 63, 53],
    trimHex: "#f0eae0",
  },
  {
    streetNumber: "7560",
    streetMatch: "AUGUSTA WOODS TER",
    completionOffsetYears: 0.48,
    wallRgb: [189, 171, 165],
    roofRgb: [62, 50, 43],
    trimHex: "#e8e0d2",
  },
  {
    streetNumber: "7566",
    streetMatch: "AUGUSTA WOODS TER",
    completionOffsetYears: 0.62,
    wallRgb: [223, 224, 201],
    roofRgb: [39, 44, 51],
    trimHex: "#f7f6f2",
  },
  {
    streetNumber: "7572",
    streetMatch: "AUGUSTA WOODS TER",
    completionOffsetYears: 0,
    wallRgb: [226, 229, 231],
    roofRgb: [44, 51, 60],
    trimHex: "#ffffff",
  },
  {
    streetNumber: "7582",
    streetMatch: "AUGUSTA WOODS TER",
    completionOffsetYears: 0.68,
    wallRgb: [163, 150, 144],
    roofRgb: [91, 74, 58],
    trimHex: "#e6dcc8",
  },
  {
    streetNumber: "7601",
    streetMatch: "AUGUSTA WOODS TER",
    completionOffsetYears: 0.86,
    wallRgb: [217, 199, 173],
    roofRgb: [94, 71, 56],
    trimHex: "#f2eee6",
  },
  {
    streetNumber: "7604",
    streetMatch: "AUGUSTA WOODS TER",
    completionOffsetYears: 0.78,
    wallRgb: [163, 152, 142],
    roofRgb: [93, 75, 60],
    trimHex: "#eee9dd",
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

export interface HomeElevationMaterials {
  /** Indexed [n, e, s, w, plain siding], matching buildFacadeBandGeometry groups */
  wallMaterials: THREE.MeshStandardMaterial[];
  roofShingleTexture: THREE.CanvasTexture;
  dispose: () => void;
}

const PLAIN_SIDING = 4;
const FACADE_W = 1024;
const FACADE_H = 320;

/** Vertical extent and terrain contact of a home's walls, in the same local space as its faces. */
export interface FacadeHeights {
  eaveY: number;
  /** Lowest grade touching the walls; each elevation canvas spans bottomY..eaveY */
  bottomY: number;
  gradeAt: (x: number, z: number) => number;
}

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
 * Wall band between y0 and y1. UVs are the face's place on the whole-side elevation, from lowest
 * grade to eave, so storeys, wings and foundation all sample one continuous image.
 */
export function buildFacadeBandGeometry(
  faces: ReadonlyArray<FacadeFace>,
  y0: number,
  y1: number | ((face: FacadeFace) => number),
  heights: FacadeHeights
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const geom = new THREE.BufferGeometry();
  const vAt = (y: number) =>
    (y - heights.bottomY) / (heights.eaveY - heights.bottomY);

  for (let group = 0; group <= PLAIN_SIDING; group++) {
    const start = positions.length / 3;
    for (const face of faces) {
      if ((face.exposed ? face.side : PLAIN_SIDING) !== group) continue;
      const top = typeof y1 === "number" ? y1 : y1(face);
      const [ax, az] = face.a;
      const [bx, bz] = face.b;
      const len = Math.hypot(bx - ax, bz - az);
      positions.push(
        bx, y0, bz, ax, y0, az, ax, top, az,
        bx, y0, bz, ax, top, az, bx, top, bz
      );
      for (let k = 0; k < 6; k++) normals.push((bz - az) / len, 0, (ax - bx) / len);
      const [v0, v1] = [vAt(y0), vAt(top)];
      uvs.push(
        face.uB, v0, face.uA, v0, face.uA, v1,
        face.uB, v0, face.uA, v1, face.uB, v1
      );
    }
    const count = positions.length / 3 - start;
    if (count > 0) geom.addGroup(start, count, group);
  }

  geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  return geom;
}

/** Canvas row where the visible face in each column meets the terrain. */
function computeGroundRows(
  faces: ReadonlyArray<FacadeFace>,
  side: number,
  { eaveY, bottomY, gradeAt }: FacadeHeights
): Float32Array {
  const rows = new Float32Array(FACADE_W);
  const visible = faces.filter((f) => f.side === side && f.exposed);
  for (let col = 0; col < FACADE_W; col++) {
    const u = (col + 0.5) / FACADE_W;
    // Steep corner faces leave hairline gaps; use whichever visible face is nearest
    let best = visible[0];
    let bestGap = Infinity;
    for (const f of visible) {
      const gap = Math.max(f.uB - u, u - f.uA, 0);
      if (gap < bestGap) [best, bestGap] = [f, gap];
    }
    const t = Math.max(0, Math.min(1, (best.uA - u) / (best.uA - best.uB)));
    const grade = gradeAt(
      best.a[0] + (best.b[0] - best.a[0]) * t,
      best.a[1] + (best.b[1] - best.a[1]) * t
    );
    rows[col] = ((eaveY - grade) / (eaveY - bottomY)) * FACADE_H;
  }
  return rows;
}

/**
 * Create wall materials + roof texture for an Augusta Woods Ct / Ter residence. Each side with a
 * registered photo gets one elevation canvas (allocated at final size for WebGPU, then painted
 * in place once the photo loads); every other side is the predominant siding color.
 */
export function createHomeElevationMaterials(
  profile: HomeStyleProfile,
  entries: ElevationManifestEntry[],
  faces: ReadonlyArray<FacadeFace>,
  heights: FacadeHeights
): HomeElevationMaterials {
  const [r, g, b] = profile.wallRgb;
  const photos = FACADE_PHOTOS[profile.streetNumber] ?? [];
  const textures: THREE.Texture[] = [];
  const plain = new THREE.MeshStandardMaterial({
    color: new THREE.Color(`rgb(${r}, ${g}, ${b})`),
    roughness: 0.78,
    metalness: 0.02,
  });

  const wallMaterials = FACADE_SIDES.map((side, sideIdx) => {
    const sidePhotos = photos.filter((p) => p.side === side);
    if (sidePhotos.length === 0) return plain;

    const tex = createMutableTex(FACADE_W, FACADE_H, (ctx, w, h) => {
      ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
      ctx.fillRect(0, 0, w, h);
    });
    textures.push(tex);

    void Promise.all(
      sidePhotos.map((p) => {
        const entry = entries.find((e) => e.file === p.file);
        return entry ? loadElevationImage(entry.url) : null;
      })
    ).then((images) => {
      const ctx = (tex.image as HTMLCanvasElement).getContext("2d")!;
      const elevation = ctx.getImageData(0, 0, FACADE_W, FACADE_H);
      const groundRows = computeGroundRows(faces, sideIdx, heights);
      images.forEach((img, i) => {
        if (!img) return;
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const photoCtx = canvas.getContext("2d", { willReadFrequently: true })!;
        photoCtx.drawImage(img, 0, 0);
        paintFacadePhoto(
          elevation,
          photoCtx.getImageData(0, 0, canvas.width, canvas.height),
          sidePhotos[i],
          profile.wallRgb,
          groundRows
        );
      });
      ctx.putImageData(elevation, 0, 0);
      tex.needsUpdate = true;
    });

    return new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.78,
      metalness: 0.02,
    });
  });
  wallMaterials.push(plain);

  // Seamless architectural shingle roof texture tinted to verified roof RGB
  const roofShingleTexture = createMutableTex(
    512,
    512,
    (ctx, w, h) => paintCustomShingleRoof(ctx, w, h, profile.roofRgb),
    true
  );
  roofShingleTexture.repeat.set(2.4, 2.4);
  textures.push(roofShingleTexture);

  return {
    wallMaterials,
    roofShingleTexture,
    dispose: () => {
      for (const tex of textures) tex.dispose();
    },
  };
}
