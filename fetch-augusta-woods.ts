import fs from "node:fs";
import path from "node:path";

// Expanded WGS84 Bounding Box (minLon, minLat, maxLon, maxLat)
// Extended west to -82.943200 to encompass all of Augusta Woods 2 and Africa Rd
const LOCKED_BBOX = {
  minLon: -82.943200,
  minLat: 40.148488,
  maxLon: -82.930800,
  maxLat: 40.152260,
} as const;

const CENTER_WGS84 = {
  lon: -82.9370000,
  lat: 40.1503740,
} as const;

const DELCO_MAPSERVER_BASE =
  "https://maps.delco-gis.org/arcgiswebadaptor/rest/services/DelawareCountyData/MapServer";
const DELCO_TRANSFER_REPORT_URL =
  "https://www.co.delaware.oh.us/services/reportservice/transfer.asp";
const USGS_3DEP_EXPORT_URL =
  "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage";

const RAW_DIR = path.resolve("data/raw");
const PROCESSED_DIR = path.resolve("data/processed");

const FEET_TO_METERS = 0.3048006096012192; // US survey foot (EPSG:3734)

// WGS84 ellipsoid meters-per-degree at the locked center latitude
function computeMetersPerDegree(latDeg: number): {
  metersPerDegLon: number;
  metersPerDegLat: number;
} {
  const a = 6378137.0;
  const f = 1 / 298.257223563;
  const e2 = f * (2 - f);
  const phi = (latDeg * Math.PI) / 180;
  const sinPhi = Math.sin(phi);
  const cosPhi = Math.cos(phi);
  const denom = Math.sqrt(1 - e2 * sinPhi * sinPhi);
  const N = a / denom;
  const M = (a * (1 - e2)) / (denom * denom * denom);
  return {
    metersPerDegLon: (Math.PI / 180) * N * cosPhi,
    metersPerDegLat: (Math.PI / 180) * M,
  };
}

const { metersPerDegLon, metersPerDegLat } = computeMetersPerDegree(
  CENTER_WGS84.lat
);

const EXTENT_METERS = {
  widthX: Number(
    ((LOCKED_BBOX.maxLon - LOCKED_BBOX.minLon) * metersPerDegLon).toFixed(2)
  ),
  depthZ: Number(
    ((LOCKED_BBOX.maxLat - LOCKED_BBOX.minLat) * metersPerDegLat).toFixed(2)
  ),
};

interface GeoJsonGeometry {
  type: string;
  coordinates: unknown;
}

interface GeoJsonFeature {
  type: "Feature";
  id?: string | number;
  properties: Record<string, unknown>;
  geometry: GeoJsonGeometry | null;
}

interface GeoJsonFeatureCollection {
  type: "FeatureCollection";
  features: GeoJsonFeature[];
  metadata?: Record<string, unknown>;
}

/**
 * Project WGS84 [lon, lat] into local right-handed Three.js meters:
 *   +X = East, +Y = Elevation, -Z = North
 */
function wgs84ToLocalXZ(lon: number, lat: number): [number, number] {
  const x = (lon - CENTER_WGS84.lon) * metersPerDegLon;
  const z = -(lat - CENTER_WGS84.lat) * metersPerDegLat;
  return [Number(x.toFixed(3)), Number(z.toFixed(3))];
}

function projectCoordinates(coords: unknown): unknown {
  if (!Array.isArray(coords) || coords.length === 0) return coords;
  if (typeof coords[0] === "number" && typeof coords[1] === "number") {
    const [x, z] = wgs84ToLocalXZ(coords[0], coords[1]);
    return coords.length >= 3 && typeof coords[2] === "number"
      ? [x, z, Number(coords[2].toFixed(3))]
      : [x, z];
  }
  return coords.map((child) => projectCoordinates(child));
}

function projectFeatureCollectionToMeters(
  fc: GeoJsonFeatureCollection
): GeoJsonFeatureCollection {
  return {
    type: "FeatureCollection",
    metadata: {
      coordinateConvention: "+X = East, +Y = Elevation, -Z = North (meters)",
      centerWgs84: [CENTER_WGS84.lon, CENTER_WGS84.lat],
      boundsWgs84: [
        LOCKED_BBOX.minLon,
        LOCKED_BBOX.minLat,
        LOCKED_BBOX.maxLon,
        LOCKED_BBOX.maxLat,
      ],
      extentMeters: EXTENT_METERS,
    },
    features: fc.features.map((feat) => ({
      type: "Feature",
      ...(feat.id !== undefined ? { id: feat.id } : {}),
      properties: { ...(feat.properties ?? {}) },
      geometry: feat.geometry
        ? {
            type: feat.geometry.type,
            coordinates: projectCoordinates(feat.geometry.coordinates),
          }
        : null,
    })),
  };
}

function computePolygonCentroidXZ(geometry: GeoJsonGeometry | null): [number, number] {
  if (!geometry || !geometry.coordinates) return [0, 0];

  let sumX = 0;
  let sumZ = 0;
  let count = 0;

  const visit = (node: unknown): void => {
    if (!Array.isArray(node) || node.length === 0) return;
    if (typeof node[0] === "number" && typeof node[1] === "number") {
      sumX += node[0];
      sumZ += node[1];
      count += 1;
      return;
    }
    for (const child of node) {
      visit(child);
    }
  };

  if (geometry.type === "Polygon") {
    const rings = geometry.coordinates as number[][][];
    if (rings[0]) visit(rings[0]);
  } else if (geometry.type === "MultiPolygon") {
    const polys = geometry.coordinates as number[][][][];
    for (const poly of polys) {
      if (poly[0]) visit(poly[0]);
    }
  } else {
    visit(geometry.coordinates);
  }

  if (count === 0) return [0, 0];
  return [Number((sumX / count).toFixed(3)), Number((sumZ / count).toFixed(3))];
}

function bboxString(): string {
  return `${LOCKED_BBOX.minLon},${LOCKED_BBOX.minLat},${LOCKED_BBOX.maxLon},${LOCKED_BBOX.maxLat}`;
}

async function fetchJsonWithRetry(
  url: string,
  label: string,
  timeoutMs = 30000,
  maxAttempts = 3
): Promise<any> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          Accept: "application/json, application/geo+json, */*",
          "User-Agent": "augusta-woods-pipeline/1.0",
        },
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`);
      }
      const text = await res.text();
      if (text.trimStart().startsWith("<")) {
        throw new Error(`Received HTML instead of JSON for ${label}`);
      }
      const parsed = JSON.parse(text);
      if (parsed.error) {
        throw new Error(
          `ArcGIS error (${parsed.error.code}): ${parsed.error.message}`
        );
      }
      return parsed;
    } catch (err) {
      lastError = err;
      console.warn(`        [retry ${attempt}/${maxAttempts}] ${label}: ${String(err)}`);
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 750 * attempt));
      }
    }
  }
  throw new Error(`Failed to fetch ${label}: ${String(lastError)}`);
}

async function fetchArcGisLayerGeoJson(
  layerId: number,
  outFile: string,
  options: { where?: string; useBbox?: boolean } = {}
): Promise<GeoJsonFeatureCollection> {
  const fullPath = path.join(RAW_DIR, outFile);
  if (fs.existsSync(fullPath)) {
    console.log(`[cache] ${outFile} exists, reading from disk.`);
    return JSON.parse(fs.readFileSync(fullPath, "utf8")) as GeoJsonFeatureCollection;
  }

  const params = new URLSearchParams({
    where: options.where ?? "1=1",
    outFields: "*",
    outSR: "4326",
    f: "geojson",
  });

  if (options.useBbox !== false) {
    params.set("geometry", bboxString());
    params.set("geometryType", "esriGeometryEnvelope");
    params.set("inSR", "4326");
    params.set("spatialRel", "esriSpatialRelIntersects");
  }

  const url = `${DELCO_MAPSERVER_BASE}/${layerId}/query?${params.toString()}`;
  console.log(`[fetch] Layer ${layerId} -> ${outFile}`);
  const fc = (await fetchJsonWithRetry(url, outFile)) as GeoJsonFeatureCollection;
  fs.writeFileSync(fullPath, JSON.stringify(fc, null, 2));
  console.log(`        saved ${fc.features?.length ?? 0} features.`);
  return fc;
}

/**
 * Layer 4 (Two-Foot Contours) triggers an HTML error with f=geojson on Delaware
 * County's server, so we fetch ObjectIDs via f=json and request chunks with
 * returnZ=false & returnM=false, converting Esri JSON paths to GeoJSON.
 */
async function fetchContoursLayer(
  outFile: string
): Promise<GeoJsonFeatureCollection> {
  const fullPath = path.join(RAW_DIR, outFile);
  if (fs.existsSync(fullPath)) {
    console.log(`[cache] ${outFile} exists, reading from disk.`);
    return JSON.parse(fs.readFileSync(fullPath, "utf8")) as GeoJsonFeatureCollection;
  }

  console.log(`[fetch] Layer 4 (Two-Foot Contours via ObjectID chunks) -> ${outFile}`);
  const idParams = new URLSearchParams({
    where: "1=1",
    geometry: bboxString(),
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    returnIdsOnly: "true",
    f: "json",
  });

  const idResp = await fetchJsonWithRetry(
    `${DELCO_MAPSERVER_BASE}/4/query?${idParams.toString()}`,
    "contours ObjectIDs",
    120000,
    4
  );
  const objectIds: number[] = Array.isArray(idResp.objectIds)
    ? [...idResp.objectIds].sort((a, b) => a - b)
    : [];
  console.log(`        found ${objectIds.length} contour ObjectIDs.`);

  const cachePath = path.join(RAW_DIR, ".contours_progress.json");
  const fetchedById = new Map<number, any>();
  if (fs.existsSync(cachePath)) {
    try {
      const prev = JSON.parse(fs.readFileSync(cachePath, "utf8")) as any[];
      for (const f of prev) {
        const oid = Number(f?.attributes?.OBJECTID);
        if (Number.isFinite(oid)) fetchedById.set(oid, f);
      }
      console.log(`        resuming with ${fetchedById.size} cached contour features.`);
    } catch {
      // ignore corrupted cache
    }
  }

  const remainingIds = objectIds.filter((id) => !fetchedById.has(id));

  const fetchContourChunk = async (
    ids: number[],
    label: string
  ): Promise<any[]> => {
    const chunkParams = new URLSearchParams({
      objectIds: ids.join(","),
      outFields: "*",
      outSR: "4326",
      geometryPrecision: "6",
      returnGeometry: "true",
      returnZ: "false",
      returnM: "false",
      f: "json",
    });
    const url = `${DELCO_MAPSERVER_BASE}/4/query?${chunkParams.toString()}`;
    try {
      const resp = await fetchJsonWithRetry(url, label, 90000, 3);
      return resp.features ?? [];
    } catch (err) {
      if (ids.length <= 1) throw err;
      const mid = Math.ceil(ids.length / 2);
      console.warn(
        `        splitting slow chunk ${label} (${ids.length} IDs -> ${mid} + ${ids.length - mid})`
      );
      const left = await fetchContourChunk(ids.slice(0, mid), `${label}a`);
      const right = await fetchContourChunk(ids.slice(mid), `${label}b`);
      return [...left, ...right];
    }
  };

  const chunkSize = 40;
  for (let i = 0; i < remainingIds.length; i += chunkSize) {
    const ids = remainingIds.slice(i, i + chunkSize);
    const label = `contours ${fetchedById.size + 1}-${fetchedById.size + ids.length}/${objectIds.length}`;
    const chunkFeats = await fetchContourChunk(ids, label);
    for (const f of chunkFeats) {
      const oid = Number(f?.attributes?.OBJECTID);
      if (Number.isFinite(oid)) fetchedById.set(oid, f);
    }
    fs.writeFileSync(cachePath, JSON.stringify(Array.from(fetchedById.values())));
    console.log(
      `        ${label}: fetched ${chunkFeats.length} (total ${fetchedById.size}/${objectIds.length})`
    );
    await new Promise((r) => setTimeout(r, 400));
  }

  const rawEsriFeatures = Array.from(fetchedById.values()).sort(
    (a, b) => Number(a.attributes?.OBJECTID ?? 0) - Number(b.attributes?.OBJECTID ?? 0)
  );

  const features: GeoJsonFeature[] = [];
  for (const esriFeat of rawEsriFeatures) {
    const paths: number[][][] = esriFeat.geometry?.paths ?? [];
    if (paths.length === 0) continue;
    const props: Record<string, unknown> = { ...(esriFeat.attributes ?? {}) };
    const elevRaw =
      props.CONTOUR ?? props.ELEV ?? props.ELEVATION ?? props.Contour ?? null;
    if (typeof elevRaw === "number") {
      props.elevationFeet = elevRaw;
      props.elevationMeters = Number((elevRaw * FEET_TO_METERS).toFixed(3));
    }

    features.push({
      type: "Feature",
      id: props.OBJECTID as number | undefined,
      properties: props,
      geometry:
        paths.length === 1
          ? { type: "LineString", coordinates: paths[0] }
          : { type: "MultiLineString", coordinates: paths },
    });
  }

  const fc: GeoJsonFeatureCollection = {
    type: "FeatureCollection",
    features,
  };
  fs.writeFileSync(fullPath, JSON.stringify(fc, null, 2));
  if (fs.existsSync(cachePath)) fs.unlinkSync(cachePath);
  console.log(`        saved ${features.length} contour features.`);
  return fc;
}

async function fetchUsgs3DepDem(outFile: string): Promise<{
  path: string;
  width: number;
  height: number;
  bytes: number;
}> {
  const fullPath = path.join(RAW_DIR, outFile);
  // Square-ish ~0.82m/pixel grid matching the 1056.6m x 418.8m expanded bbox
  const width = 1280;
  const height = Math.round((width * EXTENT_METERS.depthZ) / EXTENT_METERS.widthX);

  if (fs.existsSync(fullPath)) {
    const stat = fs.statSync(fullPath);
    if (stat.size > 10000) {
      console.log(`[cache] ${outFile} exists (${stat.size} bytes).`);
      return { path: fullPath, width, height, bytes: stat.size };
    }
  }

  const params = new URLSearchParams({
    bbox: bboxString(),
    bboxSR: "4326",
    imageSR: "4326",
    size: `${width},${height}`,
    format: "tiff",
    pixelType: "F32",
    noDataInterpretation: "esriNoDataMatchAny",
    interpolation: "RSP_BilinearInterpolation",
    f: "image",
  });

  const url = `${USGS_3DEP_EXPORT_URL}?${params.toString()}`;
  console.log(`[fetch] USGS 3DEP Bare-Earth DEM (${width}x${height} F32) -> ${outFile}`);

  const res = await fetch(url, {
    signal: AbortSignal.timeout(60000),
    headers: { "User-Agent": "augusta-woods-pipeline/1.0" },
  });
  if (!res.ok) {
    throw new Error(`USGS 3DEP DEM fetch failed: HTTP ${res.status} ${res.statusText}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 1000 || (buf[0] !== 0x49 && buf[0] !== 0x4d)) {
    const preview = buf.subarray(0, 200).toString("utf8");
    throw new Error(`Unexpected DEM response (not a TIFF): ${preview}`);
  }

  fs.writeFileSync(fullPath, buf);
  console.log(`        saved ${buf.length} bytes.`);
  return { path: fullPath, width, height, bytes: buf.length };
}

/**
 * Lightweight uncompressed Float32 GeoTIFF reader so the pipeline can extract
 * exact min/max elevation stats and a Three.js-ready Float32 binary heightmap
 * even when GDAL is not installed locally.
 */
function parseUncompressedFloat32Tiff(filePath: string): {
  width: number;
  height: number;
  minElevation: number;
  maxElevation: number;
  meanElevation: number;
  data: Float32Array;
} | null {
  const buf = fs.readFileSync(filePath);
  const byteOrder = buf.toString("ascii", 0, 2);
  const le = byteOrder === "II";
  if (!le && byteOrder !== "MM") return null;

  const readU16 = (off: number) => (le ? buf.readUInt16LE(off) : buf.readUInt16BE(off));
  const readU32 = (off: number) => (le ? buf.readUInt32LE(off) : buf.readUInt32BE(off));
  const readF32 = (off: number) => (le ? buf.readFloatLE(off) : buf.readFloatBE(off));

  const magic = readU16(2);
  if (magic !== 42) return null;

  const ifdOffset = readU32(4);
  const numEntries = readU16(ifdOffset);

  const tags = new Map<number, number[]>();
  const typeSizes: Record<number, number> = {
    1: 1,
    2: 1,
    3: 2,
    4: 4,
    5: 8,
    11: 4,
    12: 8,
  };

  for (let i = 0; i < numEntries; i++) {
    const entryOff = ifdOffset + 2 + i * 12;
    const tag = readU16(entryOff);
    const type = readU16(entryOff + 2);
    const count = readU32(entryOff + 4);
    const size = (typeSizes[type] ?? 1) * count;
    const valOff = size <= 4 ? entryOff + 8 : readU32(entryOff + 8);

    const vals: number[] = [];
    if (type === 3) {
      for (let j = 0; j < count; j++) vals.push(readU16(valOff + j * 2));
    } else if (type === 4) {
      for (let j = 0; j < count; j++) vals.push(readU32(valOff + j * 4));
    }
    if (vals.length > 0) tags.set(tag, vals);
  }

  const width = tags.get(256)?.[0] ?? 0;
  const height = tags.get(257)?.[0] ?? 0;
  const bitsPerSample = tags.get(258)?.[0] ?? 0;
  const compression = tags.get(259)?.[0] ?? 1;
  const stripOffsets = tags.get(273) ?? [];
  const stripByteCounts = tags.get(279) ?? [];
  const tileWidth = tags.get(322)?.[0] ?? 0;
  const tileHeight = tags.get(323)?.[0] ?? 0;
  const tileOffsets = tags.get(324) ?? [];
  const tileByteCounts = tags.get(325) ?? [];

  if (width === 0 || height === 0 || bitsPerSample !== 32 || compression !== 1) {
    return null;
  }

  const data = new Float32Array(width * height);

  if (tileWidth > 0 && tileHeight > 0 && tileOffsets.length > 0) {
    const tilesAcross = Math.ceil(width / tileWidth);
    const tilesDown = Math.ceil(height / tileHeight);
    for (let ty = 0; ty < tilesDown; ty++) {
      for (let tx = 0; tx < tilesAcross; tx++) {
        const tileIndex = ty * tilesAcross + tx;
        const offset = tileOffsets[tileIndex];
        const byteCount = tileByteCounts[tileIndex] ?? tileWidth * tileHeight * 4;
        if (offset === undefined || offset + byteCount > buf.length) continue;

        for (let row = 0; row < tileHeight; row++) {
          const dstY = ty * tileHeight + row;
          if (dstY >= height) break;
          for (let col = 0; col < tileWidth; col++) {
            const dstX = tx * tileWidth + col;
            if (dstX >= width) break;
            const srcOff = offset + (row * tileWidth + col) * 4;
            data[dstY * width + dstX] = readF32(srcOff);
          }
        }
      }
    }
  } else if (stripOffsets.length > 0) {
    let idx = 0;
    for (let s = 0; s < stripOffsets.length; s++) {
      const start = stripOffsets[s];
      const byteCount = stripByteCounts[s] ?? 0;
      for (let off = start; off + 4 <= start + byteCount && idx < data.length; off += 4) {
        data[idx++] = readF32(off);
      }
    }
  } else {
    return null;
  }

  let minElevation = Infinity;
  let maxElevation = -Infinity;
  let sum = 0;
  let validCount = 0;

  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    if (Number.isFinite(v) && v > -1000 && v < 10000) {
      if (v < minElevation) minElevation = v;
      if (v > maxElevation) maxElevation = v;
      sum += v;
      validCount++;
    }
  }

  const meanElevation = validCount > 0 ? sum / validCount : 0;
  // Fill any rare nodata pixels with mean elevation
  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    if (!Number.isFinite(v) || v <= -1000 || v >= 10000) {
      data[i] = meanElevation;
    }
  }

  return {
    width,
    height,
    minElevation: Number(minElevation.toFixed(3)),
    maxElevation: Number(maxElevation.toFixed(3)),
    meanElevation: Number(meanElevation.toFixed(3)),
    data,
  };
}

interface ProjectedLayers {
  subdivisions: GeoJsonFeatureCollection;
  parcels: GeoJsonFeatureCollection;
  addresses: GeoJsonFeatureCollection;
  streets: GeoJsonFeatureCollection;
  buildings: GeoJsonFeatureCollection;
  contours: GeoJsonFeatureCollection;
}

function clipContoursToLocalExtent(
  fc: GeoJsonFeatureCollection,
  padMeters = 8
): GeoJsonFeatureCollection {
  const halfX = EXTENT_METERS.widthX / 2 + padMeters;
  const halfZ = EXTENT_METERS.depthZ / 2 + padMeters;
  const inBounds = (pt: number[]) =>
    pt[0] >= -halfX && pt[0] <= halfX && pt[1] >= -halfZ && pt[1] <= halfZ;

  const clipLine = (pts: number[][]): number[][][] => {
    const segments: number[][][] = [];
    let current: number[][] = [];
    for (const pt of pts) {
      if (inBounds(pt)) {
        current.push(pt);
      } else if (current.length >= 2) {
        segments.push(current);
        current = [];
      } else {
        current = [];
      }
    }
    if (current.length >= 2) segments.push(current);
    return segments;
  };

  const clippedFeatures: GeoJsonFeature[] = [];
  for (const feat of fc.features) {
    if (!feat.geometry) continue;
    const rawLines =
      feat.geometry.type === "LineString"
        ? [feat.geometry.coordinates as number[][]]
        : feat.geometry.type === "MultiLineString"
          ? (feat.geometry.coordinates as number[][][])
          : [];
    const kept: number[][][] = [];
    for (const line of rawLines) {
      kept.push(...clipLine(line));
    }
    if (kept.length === 0) continue;
    clippedFeatures.push({
      type: "Feature",
      id: feat.id,
      properties: feat.properties,
      geometry:
        kept.length === 1
          ? { type: "LineString", coordinates: kept[0] }
          : { type: "MultiLineString", coordinates: kept },
    });
  }

  return {
    type: "FeatureCollection",
    metadata: fc.metadata,
    features: clippedFeatures,
  };
}

function buildLocalManifest(
  layers: ProjectedLayers,
  demStats: {
    width: number;
    height: number;
    minElevation: number;
    maxElevation: number;
    meanElevation: number;
  } | null
): Record<string, unknown> {
  const firstParcelProps =
    layers.parcels.features[0]?.properties ?? ({} as Record<string, unknown>);
  const detectedParcelPropertyKeys = Object.keys(firstParcelProps);

  const yearBuiltHistogram: Record<string, number> = {};
  let augustaWoodsLotCount = 0;

  const parcels = layers.parcels.features.map((feat) => {
    const props = feat.properties ?? {};
    const subName = String(props.SUB_NAME ?? "").trim();
    const isAugustaWoods = subName.toUpperCase().startsWith("AUGUSTA WOODS");
    if (isAugustaWoods) augustaWoodsLotCount++;

    const rawYear = Number(props.YRBUILT ?? 0);
    const yearBuilt = Number.isFinite(rawYear) && rawYear >= 1800 ? rawYear : null;
    if (isAugustaWoods) {
      const key = yearBuilt ? String(yearBuilt) : "UNBUILT";
      yearBuiltHistogram[key] = (yearBuiltHistogram[key] ?? 0) + 1;
    }

    const centroidXZ = computePolygonCentroidXZ(feat.geometry);
    const localCoords = (feat.geometry?.coordinates as unknown[]) ?? [];

    return {
      objectId: props.OBJECTID ?? null,
      parcelNo: String(props.PARCEL_NO ?? ""),
      subName,
      isAugustaWoods,
      address: String(props.ADDR1 ?? "").trim(),
      yearBuilt,
      yearRemodeled: Number(props.YRREMOD ?? 0) || null,
      splitDate: props.SPLITDATE ?? null,
      storyHeight: Number(props.STORYHGT ?? 0) || null,
      sqft: Number(props.SQFT ?? 0) || null,
      basement: String(props.BASEMENT ?? "").trim() || null,
      grade: String(props.GRADE ?? "").trim() || null,
      centroidXZ,
      ringVertexCount: Array.isArray(localCoords[0]) ? localCoords[0].length : 0,
    };
  });

  const subdivisions = layers.subdivisions.features.map((feat) => ({
    objectId: feat.properties.OBJECTID ?? null,
    name: String(feat.properties.NAME ?? "").trim(),
    recordedDate: feat.properties.REC_DATE ?? null,
    lotCount: feat.properties.NO_LOTS ?? null,
    platBook: feat.properties.PLATBOOK ?? null,
    platPage: feat.properties.PAGE ?? null,
    centroidXZ: computePolygonCentroidXZ(feat.geometry),
  }));

  const buildings = layers.buildings.features.map((feat) => ({
    objectId: feat.properties.OBJECTID ?? null,
    outlineId: feat.properties.outline_id ?? null,
    areaSqFt: Number(feat.properties.SHAPE_Area ?? 0) || null,
    centroidXZ: computePolygonCentroidXZ(feat.geometry),
  }));

  return {
    project: "augusta-woods",
    generatedAt: new Date().toISOString(),
    boundsWgs84: {
      minLon: LOCKED_BBOX.minLon,
      minLat: LOCKED_BBOX.minLat,
      maxLon: LOCKED_BBOX.maxLon,
      maxLat: LOCKED_BBOX.maxLat,
    },
    centerWgs84: [CENTER_WGS84.lon, CENTER_WGS84.lat],
    extentMeters: EXTENT_METERS,
    coordinateConvention: {
      axes: "+X = East, +Y = Elevation, -Z = North",
      units: "meters",
      sourceCrs: "EPSG:3734 (NAD83 / Ohio North ftUS) -> EPSG:4326 -> Local Tangent",
      metersPerDegLon: Number(metersPerDegLon.toFixed(4)),
      metersPerDegLat: Number(metersPerDegLat.toFixed(4)),
    },
    dem: demStats
      ? {
          source: "USGS 3DEP Bare-Earth DEM (Float32)",
          rawTiff: "data/raw/dem_3dep_f32.tif",
          binaryFloat32: "data/processed/dem_heightmap_f32.bin",
          ...demStats,
          reliefMeters: Number(
            (demStats.maxElevation - demStats.minElevation).toFixed(3)
          ),
        }
      : null,
    summary: {
      counts: {
        subdivisions: layers.subdivisions.features.length,
        parcels: layers.parcels.features.length,
        augustaWoodsParcels: augustaWoodsLotCount,
        addresses: layers.addresses.features.length,
        streets: layers.streets.features.length,
        buildings: layers.buildings.features.length,
        contours2ft: layers.contours.features.length,
      },
      detectedParcelPropertyKeys,
      augustaWoodsYearBuiltHistogram: Object.fromEntries(
        Object.entries(yearBuiltHistogram).sort(([a], [b]) => a.localeCompare(b))
      ),
    },
    subdivisions,
    parcels,
    buildings,
  };
}

function writePdalPipeline(): void {
  // Approximate EPSG:3857 bounds for USGS 3DEP EPT LiDAR clipping
  const lonToMercX = (lon: number) => (lon * 20037508.34) / 180;
  const latToMercY = (lat: number) => {
    const rad = (lat * Math.PI) / 180;
    return (
      (Math.log(Math.tan(Math.PI / 4 + rad / 2)) * 20037508.34) / Math.PI
    );
  };

  const minX = Number(lonToMercX(LOCKED_BBOX.minLon).toFixed(2));
  const maxX = Number(lonToMercX(LOCKED_BBOX.maxLon).toFixed(2));
  const minY = Number(latToMercY(LOCKED_BBOX.minLat).toFixed(2));
  const maxY = Number(latToMercY(LOCKED_BBOX.maxLat).toFixed(2));

  const pipeline = {
    pipeline: [
      {
        type: "readers.ept",
        filename:
          "https://s3-us-west-2.amazonaws.com/usgs-lidar-public/OH_Statewide_Phase2_2021/ept.json",
        bounds: `([${minX}, ${maxX}], [${minY}, ${maxY}])`,
      },
      {
        type: "filters.reprojection",
        out_srs: "EPSG:3734",
      },
      {
        type: "writers.las",
        filename: "data/processed/augusta_woods_lidar_3734.laz",
        compression: "laszip",
      },
      {
        type: "filters.range",
        limits: "Classification[2:2]",
      },
      {
        type: "writers.gdal",
        filename: "data/processed/lidar_ground_dem.tif",
        resolution: 1.0,
        output_type: "mean",
        gdaldriver: "GTiff",
      },
    ],
  };

  fs.writeFileSync(
    path.join(PROCESSED_DIR, "pdal-clip-pipeline.json"),
    JSON.stringify(pipeline, null, 2)
  );
}

function writeHeightmapBuildScript(
  demStats: { minElevation: number; maxElevation: number } | null
): void {
  const minElev = demStats ? demStats.minElevation : 260;
  const maxElev = demStats ? demStats.maxElevation : 290;

  const script = `#!/usr/bin/env bash
set -euo pipefail

# Convert USGS 3DEP Float32 GeoTIFF into a 16-bit PNG displacement heightmap
# for Three.js WebGPU terrain rendering (requires GDAL).
INPUT_TIF="data/raw/dem_3dep_f32.tif"
OUTPUT_PNG="data/processed/heightmap_16bit.png"
OUTPUT_STATS="data/processed/dem_gdal_stats.json"

if ! command -v gdal_translate >/dev/null 2>&1; then
  echo "GDAL not found. Use data/processed/dem_heightmap_f32.bin generated by fetch-augusta-woods.ts instead." >&2
  exit 1
fi

gdalinfo -json -stats "$INPUT_TIF" > "$OUTPUT_STATS"

gdal_translate \\
  -of PNG \\
  -ot UInt16 \\
  -scale ${minElev} ${maxElev} 0 65535 \\
  "$INPUT_TIF" \\
  "$OUTPUT_PNG"

echo "Generated $OUTPUT_PNG (elevation range: ${minElev}m .. ${maxElev}m)"
`;

  const scriptPath = path.join(PROCESSED_DIR, "build-threejs-heightmap.sh");
  fs.writeFileSync(scriptPath, script, { mode: 0o755 });
}

function decodeDelcoReportField(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const plusFixed = raw.replace(/\+/g, " ");
  try {
    return decodeURIComponent(plusFixed).replace(/\s+/g, " ").trim();
  } catch {
    return unescape(plusFixed).replace(/\s+/g, " ").trim();
  }
}

function parseTransferDate(
  orderDateStr: string,
  transferDateStr: string
): { iso: string; year: number; ts: number } | null {
  const od = decodeDelcoReportField(orderDateStr);
  let y: number;
  let m: number;
  let d: number;
  let ts = 0;

  const isoMatch = od.match(
    /^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{2}):(\d{2}):(\d{2}))?/
  );
  if (isoMatch) {
    y = Number(isoMatch[1]);
    m = Number(isoMatch[2]);
    d = Number(isoMatch[3]);
    ts = Date.UTC(
      y,
      m - 1,
      d,
      Number(isoMatch[4] || 0),
      Number(isoMatch[5] || 0),
      Number(isoMatch[6] || 0)
    );
  } else {
    const td = decodeDelcoReportField(transferDateStr);
    const mdMatch = td.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (!mdMatch) return null;
    m = Number(mdMatch[1]);
    d = Number(mdMatch[2]);
    y = Number(mdMatch[3]);
    ts = Date.UTC(y, m - 1, d);
  }

  const startOfYear = Date.UTC(y, 0, 1);
  const startOfNextYear = Date.UTC(y + 1, 0, 1);
  const yearFloat = Number(
    (y + (Date.UTC(y, m - 1, d) - startOfYear) / (startOfNextYear - startOfYear)).toFixed(5)
  );
  const iso = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return { iso, year: yearFloat, ts };
}

async function fetchOwnershipHistory(
  parcels: GeoJsonFeatureCollection
): Promise<void> {
  const outPath = path.join(PROCESSED_DIR, "ownership_history.json");
  if (fs.existsSync(outPath)) {
    console.log("[cache] ownership_history.json exists, keeping existing file.");
    return;
  }

  const parcelNos = [
    ...new Set(
      parcels.features
        .map((f) => String(f.properties.PARCEL_NO ?? "").trim())
        .filter((pn) => pn.length > 0)
    ),
  ].sort();

  console.log(
    `[fetch] Ownership transfer history for ${parcelNos.length} parcels...`
  );

  const results: Record<
    string,
    Array<{
      date: string;
      year: number;
      owner: string;
      type: string;
      amount: number;
    }>
  > = {};
  let cursor = 0;
  let totalTransfers = 0;

  const worker = async (): Promise<void> => {
    while (cursor < parcelNos.length) {
      const pn = parcelNos[cursor++];
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const res = await fetch(DELCO_TRANSFER_REPORT_URL, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: `p=${encodeURIComponent(pn)}`,
            signal: AbortSignal.timeout(15000),
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const txt = (await res.text()).trim();
          if (!txt || txt === "No Information Found") break;
          const parsed = JSON.parse(txt.replace(/[\r\n\t]+/g, " ")) as {
            transfers?: Array<Record<string, unknown>>;
          };
          const rows = Array.isArray(parsed.transfers) ? parsed.transfers : [];
          const normalized = rows
            .map((r) => {
              const dt = parseTransferDate(
                String(r.orderDate ?? ""),
                String(r.mtransferDate ?? "")
              );
              const owner = decodeDelcoReportField(r.ToDeededOwner)
                .replace(/[-\s]+$/, "")
                .trim();
              if (!dt || !owner) return null;
              const type = decodeDelcoReportField(r.mtransferTypeCode);
              const amount =
                Number(
                  decodeDelcoReportField(String(r.msalesAmount ?? "0")).replace(
                    /[^0-9.]/g,
                    ""
                  )
                ) || 0;
              return { date: dt.iso, year: dt.year, owner, type, amount, _ts: dt.ts };
            })
            .filter((x): x is NonNullable<typeof x> => x !== null)
            .sort((a, b) => a._ts - b._ts)
            .map(({ _ts: _ignored, ...rest }) => rest);

          if (normalized.length > 0) {
            results[pn] = normalized;
            totalTransfers += normalized.length;
          }
          break;
        } catch (err) {
          if (attempt === 3) {
            console.warn(`        [warn] ownership transfer fetch failed for ${pn}: ${String(err)}`);
          } else {
            await new Promise((r) => setTimeout(r, 400 * attempt));
          }
        }
      }
    }
  };

  await Promise.all(Array.from({ length: 6 }, () => worker()));

  // Pre-plat deed history from Delaware County Recorder public archives for the two
  // pre-1990 residences whose parcel IDs were created/re-platted in 2000-2001:
  const prePlatRecorderEntries: Record<
    string,
    Array<{
      date: string;
      year: number;
      owner: string;
      type: string;
      amount: number;
    }>
  > = {
    // 7528 Augusta Woods Ter (built 1985; formerly 7711 Africa Rd, parent parcel 317-332-01-013-000)
    "31733203008000": [
      {
        date: "1984-04-16",
        year: 1984.28962,
        owner: "BLOCK FRANCIS E & SUZANNE W",
        type: "Recorder Deed (DB 460/527)",
        amount: 0,
      },
      {
        date: "1997-05-28",
        year: 1997.40274,
        owner: "BLOCK SUZANNE W",
        type: "Recorder Quit-Claim (DB 623/705)",
        amount: 0,
      },
      {
        date: "1999-09-14",
        year: 1999.70137,
        owner: "EDGEMONT DEVELOPMENT COMPANY LTD",
        type: "Recorder Deed (OR 1/345)",
        amount: 625000,
      },
      {
        date: "2000-04-12",
        year: 2000.27869,
        owner: "AUGUSTA LAND CORPORATION",
        type: "Recorder Deed (OR 28/1929)",
        amount: 639600,
      },
      {
        date: "2000-05-31",
        year: 2000.41257,
        owner: "DIAMONDBACK HOMES INC",
        type: "Recorder Deed (OR 35/19)",
        amount: 0,
      },
      {
        date: "2000-08-29",
        year: 2000.65847,
        owner: "AUGUSTA LAND CORPORATION",
        type: "Recorder Deed (OR 47/1187)",
        amount: 0,
      },
    ],
    // 4914 Augusta Woods Ct (built 1988; 5.001-acre tract from Giuseppe A. Pingue)
    "31733201014001": [
      {
        date: "1986-09-05",
        year: 1986.67671,
        owner: "PINGUE GIUSEPPE A",
        type: "Recorder Deed (DB 481/213)",
        amount: 0,
      },
    ],
  };

  for (const [pn, extra] of Object.entries(prePlatRecorderEntries)) {
    const existing = results[pn] ?? [];
    results[pn] = [...extra, ...existing].sort((a, b) => a.year - b.year);
    totalTransfers += extra.length;
  }

  fs.writeFileSync(
    outPath,
    JSON.stringify(
      {
        source:
          "Delaware County, Ohio Auditor (transfer.asp) + Delaware County Recorder (pre-plat deeds)",
        generatedAt: new Date().toISOString(),
        parcelCount: Object.keys(results).length,
        transferCount: totalTransfers,
        parcels: results,
      },
      null,
      2
    )
  );
  console.log(
    `        wrote ownership_history.json (${Object.keys(results).length} parcels, ${totalTransfers} transfers).`
  );
}

async function main(): Promise<void> {
  fs.mkdirSync(RAW_DIR, { recursive: true });
  fs.mkdirSync(PROCESSED_DIR, { recursive: true });

  console.log("=== Augusta Woods GIS & DEM Pipeline ===");
  console.log(
    `Locked WGS84 BBox: ${bboxString()} (~${EXTENT_METERS.widthX}m E-W x ~${EXTENT_METERS.depthZ}m N-S)`
  );
  console.log(
    `Local Center: [${CENTER_WGS84.lon}, ${CENTER_WGS84.lat}] (+X East, +Y Up, -Z North)`
  );

  // 1. Fetch Delaware County MapServer layers
  const subdivisionsRaw = await fetchArcGisLayerGeoJson(9, "subdivisions.geojson", {
    where: "NAME LIKE 'AUGUSTA WOODS%'",
    useBbox: false,
  });
  const parcelsRaw = await fetchArcGisLayerGeoJson(0, "parcels.geojson");
  const addressesRaw = await fetchArcGisLayerGeoJson(1, "addresses.geojson");
  const streetsRaw = await fetchArcGisLayerGeoJson(2, "streets.geojson");
  const buildingsRaw = await fetchArcGisLayerGeoJson(3, "buildings.geojson");
  const contoursRaw = await fetchContoursLayer("contours_2ft.geojson");

  // 2. Fetch USGS 3DEP Bare-Earth DEM
  const demFile = await fetchUsgs3DepDem("dem_3dep_f32.tif");
  const parsedDem = parseUncompressedFloat32Tiff(demFile.path);
  let demStats: {
    width: number;
    height: number;
    minElevation: number;
    maxElevation: number;
    meanElevation: number;
  } | null = null;

  if (parsedDem) {
    demStats = {
      width: parsedDem.width,
      height: parsedDem.height,
      minElevation: parsedDem.minElevation,
      maxElevation: parsedDem.maxElevation,
      meanElevation: parsedDem.meanElevation,
    };
    const binPath = path.join(PROCESSED_DIR, "dem_heightmap_f32.bin");
    fs.writeFileSync(
      binPath,
      Buffer.from(
        parsedDem.data.buffer,
        parsedDem.data.byteOffset,
        parsedDem.data.byteLength
      )
    );
    console.log(
      `[dem] parsed ${parsedDem.width}x${parsedDem.height} Float32 TIFF: min=${parsedDem.minElevation}m max=${parsedDem.maxElevation}m relief=${(parsedDem.maxElevation - parsedDem.minElevation).toFixed(2)}m`
    );
  } else {
    console.warn(
      "[dem] TIFF is compressed or tiled; skipping direct Float32 binary export."
    );
  }

  // 3. Project all layers to local Three.js meter coordinates
  const projected: ProjectedLayers = {
    subdivisions: projectFeatureCollectionToMeters(subdivisionsRaw),
    parcels: projectFeatureCollectionToMeters(parcelsRaw),
    addresses: projectFeatureCollectionToMeters(addressesRaw),
    streets: projectFeatureCollectionToMeters(streetsRaw),
    buildings: projectFeatureCollectionToMeters(buildingsRaw),
    contours: projectFeatureCollectionToMeters(contoursRaw),
  };

  const outputs: Array<[string, GeoJsonFeatureCollection]> = [
    ["subdivisions_meters.geojson", projected.subdivisions],
    ["parcels_meters.geojson", projected.parcels],
    ["addresses_meters.geojson", projected.addresses],
    ["streets_meters.geojson", projected.streets],
    ["buildings_meters.geojson", projected.buildings],
    ["contours_2ft_meters.geojson", projected.contours],
  ];

  for (const [filename, fc] of outputs) {
    // contours_2ft_meters.geojson is ~430MB because county contours extend miles beyond the bbox;
    // avoid rewriting it unnecessarily on offline re-runs if it already exists.
    const outPath = path.join(PROCESSED_DIR, filename);
    if (filename === "contours_2ft_meters.geojson" && fs.existsSync(outPath)) {
      console.log(`[cache] ${filename} exists, keeping existing file.`);
      continue;
    }
    fs.writeFileSync(outPath, JSON.stringify(fc, null, 2));
  }

  const clippedContours = clipContoursToLocalExtent(projected.contours);
  fs.writeFileSync(
    path.join(PROCESSED_DIR, "contours_2ft_clipped_meters.geojson"),
    JSON.stringify(clippedContours)
  );
  console.log(
    `[contours] wrote contours_2ft_clipped_meters.geojson (${clippedContours.features.length} clipped features).`
  );

  // 4. Write local manifest, PDAL pipeline, and GDAL heightmap helper script
  await fetchOwnershipHistory(parcelsRaw);
  const manifest = buildLocalManifest(projected, demStats);
  fs.writeFileSync(
    path.join(PROCESSED_DIR, "subdivision-manifest.json"),
    JSON.stringify(manifest, null, 2)
  );
  writePdalPipeline();
  writeHeightmapBuildScript(demStats);

  console.log("=== Pipeline Complete ===");
  console.log(JSON.stringify(manifest.summary, null, 2));
}

main().catch((err) => {
  console.error("Pipeline error:", err);
  process.exit(1);
});
