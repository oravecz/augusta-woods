import type {
  AddressProperties,
  BuildingProperties,
  DemSampler,
  DevelopmentZone,
  GeoJsonFeatureCollection,
  JoinedBuilding,
  OwnershipHistoryFile,
  OwnershipTransfer,
  ParcelProperties,
  SpatialDataset,
  SpatialMask,
  StreetLabelAnchor,
  StreetProperties,
  SubdivisionManifest,
} from "../types/spatial";
import { EXEMPT_LOT, HOLDINGS, ZONE_SINCE, developedYear } from "../scene/landOwners";
import { TIMELINE_START_YEAR } from "../scene/timeline";
import { loadElevationsManifest } from "./elevationsLoader";

export const ELEVATION_EXAGGERATION = 1.35;

interface ZoneDef {
  id: string;
  label: string;
  colorHex: string;
  rgb: [number, number, number];
  isAugustaWoods: boolean;
  isCorridor?: boolean;
}

const DEVELOPMENT_ZONE_DEFS: Record<string, ZoneDef> = {
  augusta_woods_1: {
    id: "augusta_woods_1",
    label: "Augusta Woods (Phase 1)",
    colorHex: "#5dc98d",
    rgb: [93, 201, 141],
    isAugustaWoods: true,
  },
  augusta_woods_2: {
    id: "augusta_woods_2",
    label: "Augusta Woods 2 (Phase 2)",
    colorHex: "#e8b85c",
    rgb: [232, 184, 92],
    isAugustaWoods: true,
  },
  highland_lakes_s1: {
    id: "highland_lakes_s1",
    label: "Highland Lakes South Sec 1",
    colorHex: "#3a9aa8",
    rgb: [58, 154, 168],
    isAugustaWoods: false,
  },
  highland_lakes_s2: {
    id: "highland_lakes_s2",
    label: "Highland Lakes South Sec 2",
    colorHex: "#4b83c7",
    rgb: [75, 131, 199],
    isAugustaWoods: false,
  },
  highland_lakes_e9: {
    id: "highland_lakes_e9",
    label: "Highland Lakes East Sec 9",
    colorHex: "#7774c9",
    rgb: [119, 116, 201],
    isAugustaWoods: false,
  },
  polaris_village: {
    id: "polaris_village",
    label: "Estates at Polaris Village",
    colorHex: "#c96a7a",
    rgb: [201, 106, 122],
    isAugustaWoods: false,
  },
  indian_run: {
    id: "indian_run",
    label: "Indian Run Estates",
    colorHex: "#d69447",
    rgb: [214, 148, 71],
    isAugustaWoods: false,
  },
  villas_maple_creek: {
    id: "villas_maple_creek",
    label: "Villas at Maple Creek",
    colorHex: "#4fa88f",
    rgb: [79, 168, 143],
    isAugustaWoods: false,
  },
  westar_polaris: {
    id: "westar_polaris",
    label: "Westar / Polaris",
    colorHex: "#7b84b5",
    rgb: [123, 132, 181],
    isAugustaWoods: false,
  },
  ohiohealth_polaris: {
    id: "ohiohealth_polaris",
    label: "OhioHealth / Polaris Pkwy",
    colorHex: "#9a6bc2",
    rgb: [154, 107, 194],
    isAugustaWoods: false,
  },
  maxtown_glenmore: {
    id: "maxtown_glenmore",
    label: "Maxtown / Glenmore",
    colorHex: "#a3a84f",
    rgb: [163, 168, 79],
    isAugustaWoods: false,
  },
  africa_rd_corridor: {
    id: "africa_rd_corridor",
    label: "Africa Rd Corridor",
    colorHex: "#1b1e22",
    rgb: [22, 24, 28],
    isAugustaWoods: false,
    isCorridor: true,
  },
};

export function classifyParcelZone(props: ParcelProperties): string | null {
  const sub = String(props.SUB_NAME ?? "").trim().toUpperCase();
  const owner = String(props.OWNER1 ?? "").trim().toUpperCase();
  const addr = String(props.ADDR1 ?? "").trim().toUpperCase();

  if (sub === "AUGUSTA WOODS") return "augusta_woods_1";
  if (sub.includes("AUGUSTA WOODS 2")) return "augusta_woods_2";
  if (sub === "HIGHLAND LAKES SOUTH SEC 1") return "highland_lakes_s1";
  if (
    sub === "HIGHLAND LAKES SOUTH SEC 2" ||
    owner.includes("HIGHLAND LAKES SOUTH")
  ) {
    return "highland_lakes_s2";
  }
  if (sub === "HIGHLAND LAKES EAST SEC 9") return "highland_lakes_e9";
  if (sub.includes("POLARIS VILLAGE")) return "polaris_village";
  if (sub === "INDIAN RUN ESTATES") return "indian_run";
  if (sub.includes("MAPLE CREEK")) return "villas_maple_creek";
  if (owner.includes("WESTAR")) return "westar_polaris";
  if (
    owner.includes("OHIOHEALTH") ||
    owner.includes("OHIO HEALTH") ||
    owner.includes("ORTHO ONE") ||
    addr.includes("POLARIS")
  ) {
    return "ohiohealth_polaris";
  }
  if (owner.includes("MAXTOWN") || addr.includes("GLENMORE")) {
    return "maxtown_glenmore";
  }
  return null;
}

export function extractOuterRings(
  geometry: { type: string; coordinates: unknown } | null
): Array<Array<[number, number]>> {
  if (!geometry || !Array.isArray(geometry.coordinates)) return [];
  if (geometry.type === "Polygon") {
    const rings = geometry.coordinates as Array<Array<[number, number]>>;
    return rings[0] ? [rings[0]] : [];
  }
  if (geometry.type === "MultiPolygon") {
    const polys = geometry.coordinates as Array<Array<Array<[number, number]>>>;
    return polys
      .map((p) => p[0])
      .filter((r): r is Array<[number, number]> => Boolean(r));
  }
  return [];
}

function pointInRing(
  x: number,
  z: number,
  ring: Array<[number, number]>
): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const zi = ring[i][1];
    const xj = ring[j][0];
    const zj = ring[j][1];
    const intersect =
      zi > z !== zj > z &&
      x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function ringCentroid(ring: Array<[number, number]>): [number, number] {
  if (ring.length === 0) return [0, 0];
  let sx = 0;
  let sz = 0;
  const n =
    ring.length > 1 &&
    ring[0][0] === ring[ring.length - 1][0] &&
    ring[0][1] === ring[ring.length - 1][1]
      ? ring.length - 1
      : ring.length;
  for (let i = 0; i < n; i++) {
    sx += ring[i][0];
    sz += ring[i][1];
  }
  return [sx / Math.max(1, n), sz / Math.max(1, n)];
}

export function distSqToSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const vx = bx - ax;
  const vz = bz - az;
  const wx = px - ax;
  const wz = pz - az;
  const lenSq = vx * vx + vz * vz;
  const t =
    lenSq > 1e-8 ? Math.max(0, Math.min(1, (wx * vx + wz * vz) / lenSq)) : 0;
  const dx = px - (ax + t * vx);
  const dz = pz - (az + t * vz);
  return dx * dx + dz * dz;
}

export function createDemSampler(
  manifest: SubdivisionManifest,
  data: Float32Array
): DemSampler {
  const { width, height, minElevation, maxElevation, reliefMeters } =
    manifest.dem;
  const widthMeters = manifest.extentMeters.widthX;
  const depthMeters = manifest.extentMeters.depthZ;
  // USGS returns pixels that are square in degrees, so the raster runs ~63m past the scene to the north and south
  const { metersPerDegLon, metersPerDegLat } = manifest.coordinateConvention;
  const rasterDepthMeters =
    widthMeters * (height / width) * (metersPerDegLat / metersPerDegLon);

  const sampleAbsoluteElevation = (x: number, z: number): number => {
    const u = Math.max(0, Math.min(1, x / widthMeters + 0.5));
    const v = Math.max(0, Math.min(1, z / rasterDepthMeters + 0.5));

    const fx = u * (width - 1);
    const fy = v * (height - 1);
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const x1 = Math.min(width - 1, x0 + 1);
    const y1 = Math.min(height - 1, y0 + 1);
    const tx = fx - x0;
    const ty = fy - y0;

    const e00 = data[y0 * width + x0];
    const e10 = data[y0 * width + x1];
    const e01 = data[y1 * width + x0];
    const e11 = data[y1 * width + x1];

    const top = e00 + (e10 - e00) * tx;
    const bottom = e01 + (e11 - e01) * tx;
    return top + (bottom - top) * ty;
  };

  const sampleRelativeY = (x: number, z: number): number =>
    (sampleAbsoluteElevation(x, z) - minElevation) * ELEVATION_EXAGGERATION;

  return {
    width,
    height,
    widthMeters,
    depthMeters,
    minElevation,
    maxElevation,
    reliefMeters,
    data,
    sampleRelativeY,
    sampleAbsoluteElevation,
  };
}

/** The Augusta Woods plat runs to the middle of Africa Rd. End it at the roadside, in line with its neighbors. */
export function trimToRoadside(
  subdivisions: GeoJsonFeatureCollection<Record<string, unknown>>,
  streets: GeoJsonFeatureCollection<StreetProperties>
): void {
  const africaRd = streets.features
    .filter((f) => String(f.properties.LSN ?? "").includes("AFRICA"))
    .map((f) => f.geometry!.coordinates as Array<[number, number]>);
  const inRoad = ([x, z]: [number, number]) =>
    africaRd.some((line) =>
      line.slice(1).some(([bx, bz], i) => distSqToSegment(x, z, line[i][0], line[i][1], bx, bz) < 5 * 5)
    );
  for (const feat of subdivisions.features) {
    for (const ring of extractOuterRings(feat.geometry)) {
      ring.splice(0, ring.length, ...ring.filter((p) => !inRoad(p)));
    }
  }
}

function buildSpatialMaskAndZones(
  manifest: SubdivisionManifest,
  dem: DemSampler,
  subdivisions: GeoJsonFeatureCollection<Record<string, unknown>>,
  parcels: GeoJsonFeatureCollection<ParcelProperties>,
  streets: GeoJsonFeatureCollection<StreetProperties>
): { mask: SpatialMask; developmentZones: DevelopmentZone[] } {
  // High-resolution (~1.03m/px) canvas rasterization so road ROW outlines,
  // flared intersections, and circular cul-de-sac bulbs match parcel geometry crisply.
  const width = 1024;
  const height = Math.round(
    (width * manifest.extentMeters.depthZ) / manifest.extentMeters.widthX
  );
  const halfW = manifest.extentMeters.widthX / 2;
  const halfD = manifest.extentMeters.depthZ / 2;

  const toCanvasX = (x: number) => ((x + halfW) / (2 * halfW)) * width;
  const toCanvasY = (z: number) => ((z + halfD) / (2 * halfD)) * height;
  const pxPerMeter = width / manifest.extentMeters.widthX;

  const createCanvas = () => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return { canvas, ctx: canvas.getContext("2d", { willReadFrequently: true })! };
  };

  const traceRing = (
    ctx: CanvasRenderingContext2D,
    ring: Array<[number, number]>
  ) => {
    if (ring.length < 3) return;
    ctx.moveTo(toCanvasX(ring[0][0]), toCanvasY(ring[0][1]));
    for (let i = 1; i < ring.length; i++) {
      ctx.lineTo(toCanvasX(ring[i][0]), toCanvasY(ring[i][1]));
    }
    ctx.closePath();
  };

  // 1. Phase 1 (R) & Phase 2 (G) subdivision footprints
  const phaseLayer = createCanvas();
  phaseLayer.ctx.fillStyle = "#000000";
  phaseLayer.ctx.fillRect(0, 0, width, height);

  for (const feat of subdivisions.features) {
    const name = String(feat.properties.NAME ?? "").trim().toUpperCase();
    const rings = extractOuterRings(feat.geometry);
    if (rings.length === 0) continue;
    phaseLayer.ctx.beginPath();
    for (const r of rings) traceRing(phaseLayer.ctx, r);
    if (name === "AUGUSTA WOODS") {
      phaseLayer.ctx.fillStyle = "rgb(255, 0, 0)";
      phaseLayer.ctx.fill();
    } else if (name.includes("AUGUSTA WOODS 2")) {
      phaseLayer.ctx.fillStyle = "rgb(0, 255, 0)";
      phaseLayer.ctx.fill();
    }
  }

  // Blue marks the exempt lot
  const exemptLot = parcels.features.find((f) => f.properties.PARCEL_NO === EXEMPT_LOT.parcelNo);
  phaseLayer.ctx.beginPath();
  for (const r of extractOuterRings(exemptLot?.geometry ?? null)) traceRing(phaseLayer.ctx, r);
  phaseLayer.ctx.fillStyle = "rgb(255, 0, 255)";
  phaseLayer.ctx.fill();

  // 2. Exact Road Right-of-Way & Cul-de-Sac Mask:
  // Every parcel stops at the exact drawn road & cul-de-sac boundary, so the
  // complement of all parcel polygons IS the exact road & cul-de-sac outline.
  const roadLayer = createCanvas();
  roadLayer.ctx.fillStyle = "#ffffff";
  roadLayer.ctx.fillRect(0, 0, width, height);
  roadLayer.ctx.fillStyle = "#000000";

  for (const feat of parcels.features) {
    const rings = extractOuterRings(feat.geometry);
    if (rings.length === 0) continue;
    roadLayer.ctx.beginPath();
    for (const r of rings) traceRing(roadLayer.ctx, r);
    roadLayer.ctx.fill();
  }

  // Also stroke private condo drives that run inside shared condo parcels
  // (Clear Water Dr, Longbow Ct, western Westgreen Ln) so every named street fills cleanly.
  roadLayer.ctx.strokeStyle = "#ffffff";
  roadLayer.ctx.lineCap = "round";
  roadLayer.ctx.lineJoin = "round";
  for (const feat of streets.features) {
    if (!feat.geometry) continue;
    const name = String(
      feat.properties.LSN ?? feat.properties.STR_NAME ?? ""
    ).toUpperCase();
    const isPrivateDrive =
      name.includes("CLEAR WATER") ||
      name.includes("LONGBOW") ||
      name.includes("WESTGREEN");
    if (!isPrivateDrive) continue;
    const lines =
      feat.geometry.type === "LineString"
        ? [feat.geometry.coordinates as Array<[number, number]>]
        : feat.geometry.type === "MultiLineString"
          ? (feat.geometry.coordinates as Array<Array<[number, number]>>)
          : [];
    roadLayer.ctx.lineWidth = 8.5 * pxPerMeter;
    for (const line of lines) {
      if (line.length < 2) continue;
      roadLayer.ctx.beginPath();
      roadLayer.ctx.moveTo(toCanvasX(line[0][0]), toCanvasY(line[0][1]));
      for (let i = 1; i < line.length; i++) {
        roadLayer.ctx.lineTo(toCanvasX(line[i][0]), toCanvasY(line[i][1]));
      }
      roadLayer.ctx.stroke();
    }
  }

  // 3. Surrounding Development Topological Color Zones (parcel-exact!)
  const zoneLayer = createCanvas();
  zoneLayer.ctx.clearRect(0, 0, width, height);

  const zoneAccum = new Map<
    string,
    { count: number; sumX: number; sumZ: number }
  >();
  const addZoneSample = (zoneId: string, x: number, z: number) => {
    const acc = zoneAccum.get(zoneId) ?? { count: 0, sumX: 0, sumZ: 0 };
    acc.count += 1;
    acc.sumX += x;
    acc.sumZ += z;
    zoneAccum.set(zoneId, acc);
  };

  for (const feat of parcels.features) {
    const zoneId = classifyParcelZone(feat.properties);
    if (!zoneId) continue;
    const def = DEVELOPMENT_ZONE_DEFS[zoneId];
    if (def.isAugustaWoods) continue;
    const rings = extractOuterRings(feat.geometry);
    if (rings.length === 0) continue;
    zoneLayer.ctx.beginPath();
    for (const r of rings) traceRing(zoneLayer.ctx, r);
    zoneLayer.ctx.fillStyle = `rgb(${def.rgb[0]}, ${def.rgb[1]}, ${def.rgb[2]})`;
    zoneLayer.ctx.fill();
  }

  // Track Africa Rd corridor center for the Africa Rd Corridor label
  const africaSegments: Array<[number, number, number, number]> = [];
  for (const feat of streets.features) {
    if (!feat.geometry) continue;
    const name = String(
      feat.properties.LSN ?? feat.properties.STR_NAME ?? ""
    ).toUpperCase();
    if (!name.includes("AFRICA")) continue;
    const lines =
      feat.geometry.type === "LineString"
        ? [feat.geometry.coordinates as Array<[number, number]>]
        : feat.geometry.type === "MultiLineString"
          ? (feat.geometry.coordinates as Array<Array<[number, number]>>)
          : [];
    for (const line of lines) {
      for (let i = 0; i < line.length - 1; i++) {
        africaSegments.push([
          line[i][0],
          line[i][1],
          line[i + 1][0],
          line[i + 1][1],
        ]);
      }
    }
  }

  const phasePx = phaseLayer.ctx.getImageData(0, 0, width, height).data;
  const roadPx = roadLayer.ctx.getImageData(0, 0, width, height).data;
  const zonePx = zoneLayer.ctx.getImageData(0, 0, width, height).data;

  const data = new Uint8Array(width * height * 4);
  const zoneColorData = new Uint8Array(width * height * 4);

  // Build lookup from RGB key -> zoneId for fast centroid sampling
  const rgbToZoneId = new Map<string, string>();
  for (const [id, def] of Object.entries(DEVELOPMENT_ZONE_DEFS)) {
    if (!def.isAugustaWoods && !def.isCorridor) {
      rgbToZoneId.set(`${def.rgb[0]},${def.rgb[1]},${def.rgb[2]}`, id);
    }
  }

  for (let row = 0; row < height; row++) {
    const z = ((row + 0.5) / height - 0.5) * manifest.extentMeters.depthZ;
    for (let col = 0; col < width; col++) {
      const idx = (row * width + col) * 4;
      const p1 = phasePx[idx];
      const p2 = phasePx[idx + 1];
      const road = roadPx[idx];
      const zAlpha = zonePx[idx + 3];

      // Context developed mask (A channel): any surrounding parcel not in road ROW
      const ctx = p1 < 128 && p2 < 128 && zAlpha > 128 && road < 128 ? 255 : 0;

      data[idx] = Math.max(0, p1 - phasePx[idx + 2]);
      data[idx + 1] = p2;
      data[idx + 2] = road;
      data[idx + 3] = ctx;

      // The two tracts, in the colors of the phases they became; future streets were still open land
      const farm =
        p1 > 128
          ? DEVELOPMENT_ZONE_DEFS.augusta_woods_1
          : p2 > 128
            ? DEVELOPMENT_ZONE_DEFS.augusta_woods_2
            : null;
      // Clear zone color inside road ROW so asphalt stays crisp and untinted
      if (farm) {
        zoneColorData.set([...farm.rgb, 255], idx);
      } else if (road > 128) {
        zoneColorData[idx] = 0;
        zoneColorData[idx + 1] = 0;
        zoneColorData[idx + 2] = 0;
        zoneColorData[idx + 3] = 0;
      } else {
        zoneColorData[idx] = zonePx[idx];
        zoneColorData[idx + 1] = zonePx[idx + 1];
        zoneColorData[idx + 2] = zonePx[idx + 2];
        zoneColorData[idx + 3] = zAlpha;
      }

      // Sample every 4th pixel for label centroids
      if ((row & 3) === 0 && (col & 3) === 0) {
        const x = ((col + 0.5) / width - 0.5) * manifest.extentMeters.widthX;
        if (p1 > 128) {
          addZoneSample("augusta_woods_1", x, z);
        } else if (p2 > 128) {
          addZoneSample("augusta_woods_2", x, z);
        } else if (zAlpha > 200 && road < 64) {
          const zId = rgbToZoneId.get(
            `${zonePx[idx]},${zonePx[idx + 1]},${zonePx[idx + 2]}`
          );
          if (zId) addZoneSample(zId, x, z);
        }
        if (road > 128) {
          for (let s = 0; s < africaSegments.length; s++) {
            const seg = africaSegments[s];
            if (distSqToSegment(x, z, seg[0], seg[1], seg[2], seg[3]) < 16 * 16) {
              addZoneSample("africa_rd_corridor", x, z);
              break;
            }
          }
        }
      }
    }
  }

  // Earlier owners, painted over today's zones and future streets but never over Africa Rd or Augusta Woods
  const holdingLayer = createCanvas();
  const holdings = HOLDINGS.map((h) => {
    const { ctx } = holdingLayer;
    ctx.clearRect(0, 0, width, height);
    for (const ring of h.land) {
      ctx.beginPath();
      traceRing(ctx, ring);
      ctx.fill();
    }
    const alpha = ctx.getImageData(0, 0, width, height).data;
    const pixels: number[] = [];
    let sumX = 0;
    let sumZ = 0;
    for (let idx = 0; idx < alpha.length; idx += 4) {
      if (alpha[idx + 3] < 128 || phasePx[idx] > 128 || phasePx[idx + 1] > 128) continue;
      const px = idx / 4;
      const x = (((px % width) + 0.5) / width - 0.5) * manifest.extentMeters.widthX;
      const z = ((Math.floor(px / width) + 0.5) / height - 0.5) * manifest.extentMeters.depthZ;
      const onAfricaRd =
        data[idx + 2] > 128 &&
        africaSegments.some(([ax, az, bx, bz]) => distSqToSegment(x, z, ax, az, bx, bz) < 16 * 16);
      if (onAfricaRd) continue;
      pixels.push(idx);
      sumX += x;
      sumZ += z;
    }
    return { ...h, isAugustaWoods: false, pixels, centroid: [sumX / pixels.length, sumZ / pixels.length] };
  });

  const exemptPixels: number[] = [];
  for (let idx = 0; idx < phasePx.length; idx += 4) if (phasePx[idx + 2] > 128) exemptPixels.push(idx);
  const exemptRing = extractOuterRings(exemptLot?.geometry ?? null)[0] ?? [];
  const middle = (axis: 0 | 1) => {
    const values = exemptRing.map((p) => p[axis]);
    return (Math.min(...values) + Math.max(...values)) / 2;
  };
  for (const label of EXEMPT_LOT.labels) {
    holdings.push({
      ...label, rgb: EXEMPT_LOT.rgb, land: [], isAugustaWoods: true, pixels: exemptPixels, centroid: [middle(0), middle(1)],
    });
  }

  const todayColors = zoneColorData.slice();
  let painted = "";
  const paintOwners = (year: number): boolean => {
    const active = holdings.filter((h) => year >= h.from && year < h.to);
    const key = active.map((h) => holdings.indexOf(h)).join();
    if (key === painted) return false;
    painted = key;
    zoneColorData.set(todayColors);
    for (const { rgb, pixels } of active) {
      for (const idx of pixels) {
        zoneColorData[idx] = rgb[0];
        zoneColorData[idx + 1] = rgb[1];
        zoneColorData[idx + 2] = rgb[2];
        zoneColorData[idx + 3] = 255;
      }
    }
    return true;
  };

  const clampToMap = (x: number, z: number): [number, number] => [
    Number(Math.max(-halfW + 32, Math.min(halfW - 32, x)).toFixed(1)),
    Number(Math.max(-halfD + 18, Math.min(halfD - 18, z)).toFixed(1)),
  ];

  const developmentZones: DevelopmentZone[] = [];
  for (const [i, h] of holdings.entries()) {
    if (!h.label) continue;
    const centroidXZ = clampToMap(h.centroid[0], h.centroid[1]);
    developmentZones.push({
      id: `holding-${i}`,
      label: h.label,
      colorHex: `#${h.rgb.map((c) => c.toString(16).padStart(2, "0")).join("")}`,
      rgb: h.rgb,
      isAugustaWoods: h.isAugustaWoods,
      centroidXZ,
      elevationY: dem.sampleRelativeY(...centroidXZ),
      startYear: h.from,
      endYear: h.to,
    });
  }
  for (const [zoneId, def] of Object.entries(DEVELOPMENT_ZONE_DEFS)) {
    const acc = zoneAccum.get(zoneId);
    if (!acc || acc.count < 6) continue;
    const centroidXZ = clampToMap(acc.sumX / acc.count, acc.sumZ / acc.count);
    developmentZones.push({
      ...def,
      centroidXZ,
      elevationY: dem.sampleRelativeY(...centroidXZ),
      startYear: ZONE_SINCE[zoneId] ?? TIMELINE_START_YEAR,
      endYear: Infinity,
    });
  }

  const sample = (x: number, z: number) => {
    const col = Math.max(
      0,
      Math.min(width - 1, Math.round(((x + halfW) / (2 * halfW)) * (width - 1)))
    );
    const row = Math.max(
      0,
      Math.min(
        height - 1,
        Math.round(((z + halfD) / (2 * halfD)) * (height - 1))
      )
    );
    const idx = (row * width + col) * 4;
    return {
      phase1: phasePx[idx] / 255,
      phase2: data[idx + 1] / 255,
      road: data[idx + 2] / 255,
      context: data[idx + 3] / 255,
      exempt: phasePx[idx + 2] / 255,
    };
  };

  return {
    mask: { width, height, data, zoneColorData, paintOwners, sample },
    developmentZones,
  };
}

function buildStreetLabelAnchors(
  streets: GeoJsonFeatureCollection<StreetProperties>,
  dem: DemSampler
): StreetLabelAnchor[] {
  const halfW = dem.widthMeters / 2 - 14;
  const halfD = dem.depthMeters / 2 - 12;

  const grouped = new Map<string, Array<Array<[number, number]>>>();
  for (const feat of streets.features) {
    if (!feat.geometry) continue;
    const rawName = String(
      feat.properties.LSN ?? feat.properties.STR_NAME ?? ""
    )
      .trim()
      .toUpperCase();
    if (!rawName) continue;

    const lines =
      feat.geometry.type === "LineString"
        ? [feat.geometry.coordinates as Array<[number, number]>]
        : feat.geometry.type === "MultiLineString"
          ? (feat.geometry.coordinates as Array<Array<[number, number]>>)
          : [];

    const existing = grouped.get(rawName) ?? [];
    for (const line of lines) {
      const insidePts = line.filter(
        ([x, z]) => Math.abs(x) <= halfW && Math.abs(z) <= halfD
      );
      if (insidePts.length >= 2) {
        existing.push(insidePts);
      }
    }
    if (existing.length > 0) grouped.set(rawName, existing);
  }

  const anchors: StreetLabelAnchor[] = [];
  for (const [name, segments] of grouped.entries()) {
    // Pick the longest visible segment (or combine into a representative midpoint)
    let bestLine = segments[0];
    let bestLen = -1;
    for (const seg of segments) {
      let len = 0;
      for (let i = 0; i < seg.length - 1; i++) {
        len += Math.hypot(seg[i + 1][0] - seg[i][0], seg[i + 1][1] - seg[i][1]);
      }
      if (len > bestLen) {
        bestLen = len;
        bestLine = seg;
      }
    }

    // Walk halfway along arc length of the longest visible segment
    let totalLen = 0;
    for (let i = 0; i < bestLine.length - 1; i++) {
      totalLen += Math.hypot(
        bestLine[i + 1][0] - bestLine[i][0],
        bestLine[i + 1][1] - bestLine[i][1]
      );
    }
    let midPt: [number, number] = bestLine[Math.floor(bestLine.length / 2)];
    let accum = 0;
    const target = totalLen * 0.5;
    for (let i = 0; i < bestLine.length - 1; i++) {
      const segLen = Math.hypot(
        bestLine[i + 1][0] - bestLine[i][0],
        bestLine[i + 1][1] - bestLine[i][1]
      );
      if (accum + segLen >= target && segLen > 1e-4) {
        const t = (target - accum) / segLen;
        midPt = [
          bestLine[i][0] + (bestLine[i + 1][0] - bestLine[i][0]) * t,
          bestLine[i][1] + (bestLine[i + 1][1] - bestLine[i][1]) * t,
        ];
        break;
      }
      accum += segLen;
    }

    const isAwTerrace = name.includes("AUGUSTA WOODS TER");
    const isAwCourtOrFrasier =
      name.includes("AUGUSTA WOODS CT") || name.includes("FRASIER");
    const isAfricaRd = name.includes("AFRICA");

    anchors.push({
      id: `street-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      name,
      posXZ: [Number(midPt[0].toFixed(1)), Number(midPt[1].toFixed(1))],
      elevationY: dem.sampleRelativeY(midPt[0], midPt[1]),
      isAugustaWoods: isAwTerrace || isAwCourtOrFrasier,
      isAfricaRd,
      startYear: isAwTerrace
        ? 2001.1
        : isAwCourtOrFrasier
          ? 1999.6
          : isAfricaRd
            ? TIMELINE_START_YEAR
            : developedYear(midPt[0], midPt[1]),
    });
  }

  return anchors;
}

function computeRingsAreaMetersSq(
  rings: Array<Array<[number, number]>>
): number {
  let total = 0;
  for (const ring of rings) {
    if (ring.length < 3) continue;
    let area2 = 0;
    for (let i = 0; i < ring.length - 1; i++) {
      area2 += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
    }
    total += Math.abs(area2) * 0.5;
  }
  return total;
}

/** Share primary house selection between the construction and canopy clearance plans. */
export function primaryResidenceIds(buildings: JoinedBuilding[]): Set<number> {
  const primaryCtTerIdByParcel = new Map<string, { id: number; area: number }>();
  for (const b of buildings) {
    if (!b.isAugustaWoods) continue;
    const upper = b.address.toUpperCase();
    if (!upper.includes("AUGUSTA WOODS CT") && !upper.includes("AUGUSTA WOODS TER")) {
      continue;
    }
    const area = computeRingsAreaMetersSq([b.ring]);
    const key = b.parcelNo !== "—" ? b.parcelNo : upper;
    const prev = primaryCtTerIdByParcel.get(key);
    if (!prev || area > prev.area) {
      primaryCtTerIdByParcel.set(key, { id: b.id, area });
    }
  }
  return new Set(
    Array.from(primaryCtTerIdByParcel.values()).map((v) => v.id)
  );
}

export function joinBuildingsWithParcelsAndAddresses(
  buildingsFc: GeoJsonFeatureCollection<BuildingProperties>,
  parcelsFc: GeoJsonFeatureCollection<ParcelProperties>,
  addressesFc: GeoJsonFeatureCollection<AddressProperties>,
  dem: DemSampler,
  ownershipByParcel: Record<string, OwnershipTransfer[]>
): JoinedBuilding[] {
  const parcelIndex = parcelsFc.features
    .map((feat) => {
      const rings = extractOuterRings(feat.geometry);
      if (rings.length === 0) return null;
      let minX = Infinity,
        maxX = -Infinity,
        minZ = Infinity,
        maxZ = -Infinity;
      for (const r of rings) {
        for (const [x, z] of r) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (z < minZ) minZ = z;
          if (z > maxZ) maxZ = z;
        }
      }
      return {
        props: feat.properties,
        rings,
        areaSqMeters: computeRingsAreaMetersSq(rings),
        minX,
        maxX,
        minZ,
        maxZ,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  const addressPoints = addressesFc.features
    .filter((f) => f.geometry?.type === "Point")
    .map((f) => {
      const coords = f.geometry!.coordinates as [number, number];
      return {
        x: coords[0],
        z: coords[1],
        num: String(f.properties.ADDR_NUM ?? "").trim(),
        lsn: String(f.properties.LSN ?? "").trim(),
      };
    })
    .filter((a) => a.num.length > 0);

  const halfW = dem.widthMeters / 2 + 20;
  const halfD = dem.depthMeters / 2 + 20;
  const joined: JoinedBuilding[] = [];

  for (const feat of buildingsFc.features) {
    const rings = extractOuterRings(feat.geometry);
    if (rings.length === 0) continue;
    const ring = rings[0];
    const [cx, cz] = ringCentroid(ring);
    if (Math.abs(cx) > halfW || Math.abs(cz) > halfD) continue;

    let matchedParcel: (typeof parcelIndex)[number] | null = null;
    for (const p of parcelIndex) {
      if (cx < p.minX || cx > p.maxX || cz < p.minZ || cz > p.maxZ) continue;
      if (p.rings.some((r) => pointInRing(cx, cz, r))) {
        matchedParcel = p;
        break;
      }
    }
    const matchedProps = matchedParcel?.props ?? null;

    // Match nearest geocoded address point within 20m for exact house number
    let bestAddr: { num: string; lsn: string } | null = null;
    let bestDistSq = 20 * 20;
    for (let i = 0; i < addressPoints.length; i++) {
      const ap = addressPoints[i];
      const d2 = (ap.x - cx) * (ap.x - cx) + (ap.z - cz) * (ap.z - cz);
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestAddr = ap;
      }
    }

    const subName = String(matchedProps?.SUB_NAME ?? "GENOA TWP").trim();
    const upperSub = subName.toUpperCase();
    const isAugustaWoods = upperSub.startsWith("AUGUSTA WOODS");
    const phase: 0 | 1 | 2 = !isAugustaWoods
      ? 0
      : upperSub.includes("2")
        ? 2
        : 1;

    const rawYear = Number(matchedProps?.YRBUILT ?? 0);
    const yearBuilt =
      Number.isFinite(rawYear) && rawYear >= 1850
        ? rawYear
        : isAugustaWoods
          ? 2001
          : 1996;

    const storyHeight = Number(matchedProps?.STORYHGT ?? 0) || 2;
    const sqft = Number(matchedProps?.SQFT ?? 0) || null;

    // Lot acreage: prefer official Auditor deeded ACRES when > 0; otherwise compute from
    // parcel GIS SHAPE_Area (US survey sq ft / 43560) or projected meter polygon area.
    const rawDeededAcres = Number(matchedProps?.ACRES ?? 0);
    let lotAcres: number | null = null;
    let lotAcresSource: "deeded" | "gis" | null = null;
    if (Number.isFinite(rawDeededAcres) && rawDeededAcres > 0.001) {
      lotAcres = rawDeededAcres;
      lotAcresSource = "deeded";
    } else if (
      matchedProps?.SHAPE_Area &&
      Number.isFinite(matchedProps.SHAPE_Area) &&
      matchedProps.SHAPE_Area > 10
    ) {
      lotAcres = matchedProps.SHAPE_Area / 43560;
      lotAcresSource = "gis";
    } else if (matchedParcel && matchedParcel.areaSqMeters > 1) {
      lotAcres = matchedParcel.areaSqMeters / 4046.8564224;
      lotAcresSource = "gis";
    }

    const parcelNo = String(matchedProps?.PARCEL_NO ?? "—").trim();
    const currentOwner = String(matchedProps?.OWNER1 ?? "")
      .replace(/\s+/g, " ")
      .trim();
    const ownershipHistory = ownershipByParcel[parcelNo] ?? [];

    const parcelAddress = String(matchedProps?.ADDR1 ?? "").trim();
    const fullAddress =
      bestAddr?.lsn || parcelAddress || "Unaddressed Structure";
    const parcelNumMatch = parcelAddress.match(/^(\d+[A-Z]?)/i);
    const streetNumber =
      bestAddr?.num || (parcelNumMatch ? parcelNumMatch[1] : "");

    joined.push({
      id: Number(feat.properties.OBJECTID ?? joined.length + 1),
      ring,
      centroidXZ: [cx, cz],
      baseElevation: dem.sampleRelativeY(cx, cz),
      yearBuilt,
      storyHeight,
      sqft,
      lotAcres,
      lotAcresSource,
      currentOwner,
      ownershipHistory,
      basement: String(matchedProps?.BASEMENT ?? "FULL").trim() || "NONE",
      address: fullAddress,
      streetNumber,
      parcelNo,
      subName: subName || "GENOA TWP",
      isAugustaWoods,
      phase,
    });
  }

  return joined;
}

export async function loadSpatialDataset(
  onProgress?: (pct: number, message: string) => void
): Promise<SpatialDataset> {
  onProgress?.(15, "Loading subdivision manifest & GIS vector layers…");

  const [
    manifest,
    demBuffer,
    canopy,
    subdivisions,
    parcels,
    addresses,
    streets,
    buildingsFc,
    elevations,
    ownershipFile,
  ] = await Promise.all([
    fetch("./data/subdivision-manifest.json").then(
      (r) => r.json() as Promise<SubdivisionManifest>
    ),
    fetch("./data/dem_heightmap_f32.bin").then((r) => r.arrayBuffer()),
    fetch("./data/canopy.json").then((r) => {
      if (!r.ok) throw new Error(`Unable to load canopy estimates (HTTP ${r.status})`);
      return r.json() as Promise<SpatialDataset["canopy"]>;
    }),
    fetch("./data/subdivisions_meters.geojson").then(
      (r) =>
        r.json() as Promise<GeoJsonFeatureCollection<Record<string, unknown>>>
    ),
    fetch("./data/parcels_meters.geojson").then(
      (r) => r.json() as Promise<GeoJsonFeatureCollection<ParcelProperties>>
    ),
    fetch("./data/addresses_meters.geojson").then(
      (r) => r.json() as Promise<GeoJsonFeatureCollection<AddressProperties>>
    ),
    fetch("./data/streets_meters.geojson").then(
      (r) => r.json() as Promise<GeoJsonFeatureCollection<StreetProperties>>
    ),
    fetch("./data/buildings_meters.geojson").then(
      (r) => r.json() as Promise<GeoJsonFeatureCollection<BuildingProperties>>
    ),
    loadElevationsManifest(),
    fetch("./data/ownership_history.json")
      .then((r) => (r.ok ? (r.json() as Promise<OwnershipHistoryFile>) : null))
      .catch(() => null),
  ]);

  onProgress?.(55, "Building USGS 3DEP terrain sampler & development zones…");
  const demFloat32 = new Float32Array(demBuffer);
  const dem = createDemSampler(manifest, demFloat32);
  trimToRoadside(subdivisions, streets);
  const { mask, developmentZones } = buildSpatialMaskAndZones(
    manifest,
    dem,
    subdivisions,
    parcels,
    streets
  );
  const streetLabels = buildStreetLabelAnchors(streets, dem);

  onProgress?.(
    78,
    "Joining Delaware County Auditor parcel & address records to 3D roofs…"
  );
  const buildings = joinBuildingsWithParcelsAndAddresses(
    buildingsFc,
    parcels,
    addresses,
    dem,
    ownershipFile?.parcels ?? {}
  );
  // Count residences by parcel; a detached garage/shed footprint is not another home.
  const augustaWoodsBuiltTotal = new Set(buildings.filter(b => b.isAugustaWoods)
    .map(b => b.parcelNo !== "—" ? b.parcelNo : b.address.toUpperCase())).size;

  onProgress?.(92, "Compiling WebGPU shaders & instanced canopy…");

  return {
    manifest,
    dem,
    canopy,
    mask,
    subdivisions,
    parcels,
    streets,
    buildings,
    developmentZones,
    streetLabels,
    augustaWoodsBuiltTotal,
    elevations,
  };
}
