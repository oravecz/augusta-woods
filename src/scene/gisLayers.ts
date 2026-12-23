import * as THREE from "three/webgpu";
import {
  constructionProgressAtYear,
  getConstructionTiming,
  type ConstructionTiming,
} from "../data/constructionTiming";
import { getElevationsForBuilding } from "../data/elevationsLoader";
import { SHARED_DRIVES, sharedDriveVisibility } from "../data/sharedDrives";
import { classifyParcelZone, primaryResidenceIds } from "../data/spatialLoader";
import type { JoinedBuilding, SpatialDataset } from "../types/spatial";
import {
  createPilotConstruction7504,
  type PilotConstructionRig,
} from "./construction7504";
import { createConstructionFleetPool } from "./constructionFleet";
import {
  createNeighborhoodHomeRig,
  type NeighborhoodHomeRig,
} from "./constructionHome";
import { findHomeStyleProfile } from "./homeCatalog";
import { ZONE_SINCE } from "./landOwners";
import {
  OLD_BARNS,
  OLD_DRIVES,
  createOldBarn,
  standing01,
  type OldDrive,
} from "./preDevelopment";
import { groundBefore } from "./pond";
import type { LotExcavationState } from "./terrain";
import {
  PILOT_CONSTRUCTION_ADDRESS_MATCH,
  TIMELINE_START_YEAR,
  type ConstructionStageSummary,
} from "./timeline";

interface BuildingVisual {
  data: JoinedBuilding;
  timing: ConstructionTiming | null;
  root: THREE.Group;
  padMesh: THREE.Mesh;
  wallMesh: THREE.Mesh;
  roofMesh: THREE.Mesh;
  roofLabelMesh: THREE.Mesh | null;
  wallMat: THREE.MeshStandardMaterial;
  roofMat: THREE.MeshStandardMaterial;
  targetHeight: number;
  baseColor: THREE.Color;
}

interface StreetVisual {
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  startYear: number;
  paveYear: number;
  isAugustaWoods: boolean;
  isAfricaRd: boolean;
}

export interface ActiveBuildSummary {
  address: string;
  stage: ConstructionStageSummary;
  timing: ConstructionTiming;
}

export interface GisUpdateResult {
  augustaWoodsBuiltCount: number;
  excavationStates: LotExcavationState[];
  activeBuilds: ActiveBuildSummary[];
  pilotStage: ConstructionStageSummary | null;
}

export interface GisLayersRig {
  group: THREE.Group;
  buildingPickables: THREE.Object3D[];
  updateYear: (year: number, elapsedSec?: number) => GisUpdateResult;
  updateLiveBuilds: (year: number, elapsedSec: number) => GisUpdateResult;
  updateCameraBearing: (bearingRad: number) => void;
  setLayerVisibility: (
    layer: "parcels" | "streets" | "context" | "roofNumbers",
    visible: boolean
  ) => void;
  setHighlightedBuilding: (buildingId: number | null) => void;
  dispose: () => void;
}

function extractRings(
  geometry: { type: string; coordinates: unknown } | null
): Array<Array<[number, number]>> {
  if (!geometry || !Array.isArray(geometry.coordinates)) return [];
  if (geometry.type === "Polygon") {
    return (geometry.coordinates as Array<Array<[number, number]>>).slice(0, 1);
  }
  if (geometry.type === "MultiPolygon") {
    return (geometry.coordinates as Array<Array<Array<[number, number]>>>)
      .map((p) => p[0])
      .filter((r): r is Array<[number, number]> => Boolean(r));
  }
  return [];
}

function computeFootprintSpan(ring: Array<[number, number]>): number {
  let minX = Infinity,
    maxX = -Infinity,
    minZ = Infinity,
    maxZ = -Infinity;
  for (const [x, z] of ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return Math.max(4, Math.min(maxX - minX, maxZ - minZ));
}

function createRoofNumberTexture(
  streetNumber: string,
  isAugustaWoods: boolean
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Rounded badge pill rendered flat onto the roof
  const padX = 16;
  const padY = 18;
  const w = canvas.width - padX * 2;
  const h = canvas.height - padY * 2;
  const r = 24;

  ctx.beginPath();
  ctx.moveTo(padX + r, padY);
  ctx.lineTo(padX + w - r, padY);
  ctx.quadraticCurveTo(padX + w, padY, padX + w, padY + r);
  ctx.lineTo(padX + w, padY + h - r);
  ctx.quadraticCurveTo(padX + w, padY + h, padX + w - r, padY + h);
  ctx.lineTo(padX + r, padY + h);
  ctx.quadraticCurveTo(padX, padY + h, padX, padY + h - r);
  ctx.lineTo(padX, padY + r);
  ctx.quadraticCurveTo(padX, padY, padX + r, padY);
  ctx.closePath();

  ctx.fillStyle = isAugustaWoods
    ? "rgba(15, 22, 19, 0.88)"
    : "rgba(24, 31, 30, 0.78)";
  ctx.fill();

  ctx.lineWidth = isAugustaWoods ? 6 : 4;
  ctx.strokeStyle = isAugustaWoods
    ? "rgba(232, 184, 92, 0.92)"
    : "rgba(176, 196, 190, 0.65)";
  ctx.stroke();

  ctx.font = `700 ${streetNumber.length >= 4 ? 64 : 72}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = isAugustaWoods ? "#fff7e4" : "#d8e4df";
  ctx.fillText(streetNumber, canvas.width / 2, canvas.height / 2 + 3);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function buildDrapedLineSegments(
  rings: Array<Array<[number, number]>>,
  dem: SpatialDataset["dem"],
  yOffset: number,
  clipHalfW: number,
  clipHalfD: number
): THREE.BufferGeometry {
  const positions: number[] = [];

  for (const ring of rings) {
    for (let i = 0; i < ring.length - 1; i++) {
      const [x0, z0] = ring[i];
      const [x1, z1] = ring[i + 1];
      if (
        (Math.abs(x0) > clipHalfW && Math.abs(x1) > clipHalfW) ||
        (Math.abs(z0) > clipHalfD && Math.abs(z1) > clipHalfD)
      ) {
        continue;
      }

      const dist = Math.hypot(x1 - x0, z1 - z0);
      const steps = Math.max(1, Math.min(24, Math.ceil(dist / 8)));
      for (let s = 0; s < steps; s++) {
        const t0 = s / steps;
        const t1 = (s + 1) / steps;
        const ax = x0 + (x1 - x0) * t0;
        const az = z0 + (z1 - z0) * t0;
        const bx = x0 + (x1 - x0) * t1;
        const bz = z0 + (z1 - z0) * t1;

        const cx0 = Math.max(-clipHalfW, Math.min(clipHalfW, ax));
        const cz0 = Math.max(-clipHalfD, Math.min(clipHalfD, az));
        const cx1 = Math.max(-clipHalfW, Math.min(clipHalfW, bx));
        const cz1 = Math.max(-clipHalfD, Math.min(clipHalfD, bz));

        positions.push(
          cx0,
          dem.sampleRelativeY(cx0, cz0) + yOffset,
          cz0,
          cx1,
          dem.sampleRelativeY(cx1, cz1) + yOffset,
          cz1
        );
      }
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  return geom;
}

function createAfricaCenterlineTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = "rgba(232, 180, 68, 0.9)";
  ctx.fillRect(size * 0.34, 0, size * 0.12, size);
  ctx.fillRect(size * 0.54, 0, size * 0.12, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function buildStreetRibbonGeometry(
  lines: Array<Array<[number, number]>>,
  dem: SpatialDataset["dem"],
  halfWidth: number,
  clipHalfW: number,
  clipHalfD: number,
  yOffset = 0.26
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const repeatLengthMeters = 10.0;

  for (const rawLine of lines) {
    const pts: Array<[number, number]> = [];
    for (let i = 0; i < rawLine.length - 1; i++) {
      const [x0, z0] = rawLine[i];
      const [x1, z1] = rawLine[i + 1];
      const len = Math.hypot(x1 - x0, z1 - z0);
      const steps = Math.max(1, Math.ceil(len / 5));
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        const x = x0 + (x1 - x0) * t;
        const z = z0 + (z1 - z0) * t;
        if (Math.abs(x) <= clipHalfW && Math.abs(z) <= clipHalfD) {
          pts.push([x, z]);
        }
      }
    }
    const last = rawLine[rawLine.length - 1];
    if (last && Math.abs(last[0]) <= clipHalfW && Math.abs(last[1]) <= clipHalfD) {
      pts.push(last);
    }

    // Neighboring segments share edge points, so bends leave no wedge-shaped gaps
    const edgeOffsetAt = (i: number): [number, number] => {
      const [ax, az] = pts[Math.max(0, i - 1)];
      const [bx, bz] = pts[Math.min(pts.length - 1, i + 1)];
      const len = Math.hypot(bx - ax, bz - az) || 1;
      return [(-(bz - az) / len) * halfWidth, ((bx - ax) / len) * halfWidth];
    };

    let accumDist = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, z0] = pts[i];
      const [x1, z1] = pts[i + 1];
      const len = Math.hypot(x1 - x0, z1 - z0);
      if (len < 0.25 || len > 35) continue;

      const v0 = accumDist / repeatLengthMeters;
      accumDist += len;
      const v1 = accumDist / repeatLengthMeters;

      const [nx0, nz0] = edgeOffsetAt(i);
      const [nx1, nz1] = edgeOffsetAt(i + 1);

      const lx0 = x0 + nx0;
      const lz0 = z0 + nz0;
      const rx0 = x0 - nx0;
      const rz0 = z0 - nz0;
      const lx1 = x1 + nx1;
      const lz1 = z1 + nz1;
      const rx1 = x1 - nx1;
      const rz1 = z1 - nz1;

      const ly0 = dem.sampleRelativeY(lx0, lz0) + yOffset;
      const ry0 = dem.sampleRelativeY(rx0, rz0) + yOffset;
      const ly1 = dem.sampleRelativeY(lx1, lz1) + yOffset;
      const ry1 = dem.sampleRelativeY(rx1, rz1) + yOffset;

      positions.push(
        lx0, ly0, lz0,
        rx1, ry1, rz1,
        rx0, ry0, rz0,
        lx0, ly0, lz0,
        lx1, ly1, lz1,
        rx1, ry1, rz1
      );

      uvs.push(
        0, v0,
        1, v1,
        1, v0,
        0, v0,
        0, v1,
        1, v1
      );

      for (let k = 0; k < 6; k++) normals.push(0, 1, 0);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  return geom;
}

function buildFootprintShape(
  ring: Array<[number, number]>,
  cx: number,
  cz: number
): THREE.Shape | null {
  if (ring.length < 3) return null;
  const shape = new THREE.Shape();
  shape.moveTo(ring[0][0] - cx, -(ring[0][1] - cz));
  for (let i = 1; i < ring.length; i++) {
    shape.lineTo(ring[i][0] - cx, -(ring[i][1] - cz));
  }
  shape.closePath();
  return shape;
}

export function createGisLayersRig(dataset: SpatialDataset): GisLayersRig {
  const { dem, parcels, subdivisions, streets, buildings } = dataset;
  const halfW = dem.widthMeters / 2;
  const halfD = dem.depthMeters / 2;

  const group = new THREE.Group();
  group.name = "gis-layers";

  // 1. Parcel boundaries (Phase 1, Phase 2, and Context)
  const parcelsGroup = new THREE.Group();
  parcelsGroup.name = "parcels-group";
  const phase1Rings: Array<Array<[number, number]>> = [];
  const phase2Rings: Array<Array<[number, number]>> = [];
  // Neighbors' lots, keyed by the year they were laid out
  const contextParcelRings = new Map<number, Array<Array<[number, number]>>>();

  for (const feat of parcels.features) {
    const sub = String(feat.properties.SUB_NAME ?? "").trim().toUpperCase();
    const rings = extractRings(feat.geometry);
    if (sub === "AUGUSTA WOODS") phase1Rings.push(...rings);
    else if (sub.includes("AUGUSTA WOODS 2")) phase2Rings.push(...rings);
    else {
      const since = ZONE_SINCE[classifyParcelZone(feat.properties) ?? ""] ?? TIMELINE_START_YEAR;
      contextParcelRings.set(since, [...(contextParcelRings.get(since) ?? []), ...rings]);
    }
  }

  const phase1ParcelMat = new THREE.LineBasicMaterial({
    color: 0x90e8b4,
    transparent: true,
    opacity: 0.72,
  });
  const phase2ParcelMat = new THREE.LineBasicMaterial({
    color: 0xf4c874,
    transparent: true,
    opacity: 0.78,
  });
  const contextParcelMat = new THREE.LineBasicMaterial({
    color: 0xc8d8d0,
    transparent: true,
    opacity: 0.28,
  });

  const phase1ParcelsLines = new THREE.LineSegments(
    buildDrapedLineSegments(phase1Rings, dem, 0.22, halfW, halfD),
    phase1ParcelMat
  );
  const phase2ParcelsLines = new THREE.LineSegments(
    buildDrapedLineSegments(phase2Rings, dem, 0.22, halfW, halfD),
    phase2ParcelMat
  );
  const contextParcelsLines = [...contextParcelRings].map(([since, rings]) => ({
    since,
    lines: new THREE.LineSegments(
      buildDrapedLineSegments(rings, dem, 0.16, halfW, halfD),
      contextParcelMat
    ),
  }));

  // Subdivision perimeter outline
  const subRings = subdivisions.features.flatMap((f) => extractRings(f.geometry));
  const subBorderLines = new THREE.LineSegments(
    buildDrapedLineSegments(subRings, dem, 0.42, halfW, halfD),
    new THREE.LineBasicMaterial({
      color: 0xffd27d,
      transparent: true,
      opacity: 0.92,
    })
  );

  parcelsGroup.add(
    phase1ParcelsLines,
    phase2ParcelsLines,
    ...contextParcelsLines.map((c) => c.lines),
    subBorderLines
  );
  group.add(parcelsGroup);

  // 2. Street arterial markings (the full black asphalt ROW & cul-de-sac fills are
  // rendered seamlessly into the displaced terrain shader at exact parcel-outline precision,
  // with Africa Road's double-yellow arterial centerline draped cleanly on top).
  const streetsGroup = new THREE.Group();
  streetsGroup.name = "streets-group";
  const streetVisuals: StreetVisual[] = [];

  const africaStripeTex = createAfricaCenterlineTexture();

  for (const feat of streets.features) {
    if (!feat.geometry) continue;
    const name = String(
      feat.properties.LSN ?? feat.properties.STR_NAME ?? ""
    ).toUpperCase();
    const isAfricaRd = name.includes("AFRICA");
    if (!isAfricaRd) continue;

    const lines =
      feat.geometry.type === "LineString"
        ? [feat.geometry.coordinates as Array<[number, number]>]
        : feat.geometry.type === "MultiLineString"
          ? (feat.geometry.coordinates as Array<Array<[number, number]>>)
          : [];

    const geom = buildStreetRibbonGeometry(
      lines,
      dem,
      0.85,
      halfW,
      halfD,
      0.28
    );
    if (geom.attributes.position.count === 0) continue;

    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: africaStripeTex,
      roughness: 0.75,
      metalness: 0.02,
      transparent: true,
      depthWrite: false,
      opacity: 0.92,
    });

    const mesh = new THREE.Mesh(geom, mat);
    mesh.renderOrder = 2;
    streetsGroup.add(mesh);

    streetVisuals.push({
      mesh,
      material: mat,
      // Africa Rd is older than the timeline, so it is never seen being graded or paved
      startYear: TIMELINE_START_YEAR - 1,
      paveYear: TIMELINE_START_YEAR - 1,
      isAugustaWoods: false,
      isAfricaRd: true,
    });
  }

  // Driveways from before the subdivision, smoothed through their traced points
  const oldGround = { ...dem, sampleRelativeY: (x: number, z: number) => groundBefore(dem, x, z) };
  const oldDriveVisuals = Object.values<OldDrive>(OLD_DRIVES).map((drive) => {
    const curve = new THREE.CatmullRomCurve3(
      drive.path.map(([x, z]) => new THREE.Vector3(x, 0, z)),
      false,
      "centripetal"
    );
    const pts = curve
      .getSpacedPoints(Math.ceil(curve.getLength() / 2))
      .map((p): [number, number] => [p.x, p.z]);
    const material = new THREE.MeshStandardMaterial({
      color: drive.color,
      roughness: 0.96,
      transparent: true,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(
      buildStreetRibbonGeometry([pts], oldGround, drive.halfWidth, halfW, halfD, 0.28),
      material
    );
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;
    streetsGroup.add(mesh);
    return { mesh, material, built: drive.built, removed: drive.removed };
  });
  const sharedDriveSurface = new THREE.Color(0xaaa498);
  const sharedDriveVisuals = SHARED_DRIVES.map((drive) => {
    const material = new THREE.MeshStandardMaterial({
      color: 0xaaa498, roughness: 0.96, transparent: true, depthWrite: false,
    });
    const mesh = new THREE.Mesh(
      buildStreetRibbonGeometry([drive.path], dem, drive.halfWidth, halfW, halfD, 0.3), material
    );
    mesh.name = drive.id;
    mesh.receiveShadow = true;
    mesh.renderOrder = 2;
    streetsGroup.add(mesh);
    return { mesh, material };
  });
  group.add(streetsGroup);

  // 3. Buildings + Roof Street Numbers
  const awBuildingsGroup = new THREE.Group();
  awBuildingsGroup.name = "augusta-woods-buildings";
  const contextBuildingsGroup = new THREE.Group();
  contextBuildingsGroup.name = "context-buildings";

  const buildingVisuals: BuildingVisual[] = [];
  const buildingPickables: THREE.Object3D[] = [];
  const roofTextureCache = new Map<string, THREE.CanvasTexture>();
  const disposables: Array<() => void> = [];
  disposables.push(() => {
    for (const { mesh, material } of sharedDriveVisuals) {
      mesh.geometry.dispose();
      material.dispose();
    }
  });
  let pilotRig: PilotConstructionRig | null = null;
  const neighborhoodRigs: NeighborhoodHomeRig[] = [];

  // Shared pooled fleet of backhoes, dump trucks, concrete mixers, lumber trucks, vans & framing crews
  // driving along real GIS streets into every active Augusta Woods Ct & Augusta Woods Ter build site!
  const constructionFleet = createConstructionFleetPool(dem, 6);
  awBuildingsGroup.add(constructionFleet.group);

  const primaryCtTerIds = primaryResidenceIds(buildings);

  const awPalette = [0xe8dac2, 0xdcc9ae, 0xe4d2ba, 0xd4c3ab, 0xebdfcb];
  const framingColor = new THREE.Color(0xd98d3c);
  const highlightEmissive = new THREE.Color(0x52340f);
  const zeroEmissive = new THREE.Color(0x000000);

  const padMatShared = new THREE.MeshStandardMaterial({
    color: 0x62584d,
    roughness: 0.96,
    metalness: 0.02,
  });

  let showRoofNumbers = true;

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const styleProfile = b.isAugustaWoods
      ? findHomeStyleProfile(b.streetNumber, b.address)
      : null;

    // Bespoke hero multi-step construction & elevation-photo rig for 7504 Augusta Woods Ter
    if (
      styleProfile &&
      b.address.toUpperCase().includes(PILOT_CONSTRUCTION_ADDRESS_MATCH) &&
      !pilotRig
    ) {
      pilotRig = createPilotConstruction7504(b, styleProfile, dataset);
      awBuildingsGroup.add(pilotRig.group);
      buildingPickables.push(...pilotRig.pickables);
      disposables.push(() => pilotRig?.dispose());
      continue;
    }

    // Generalized flush multi-stage build + elevation-photo rig for all other
    // primary residences on Augusta Woods Ct & Augusta Woods Ter
    if (styleProfile && primaryCtTerIds.has(b.id)) {
      const homeRig = createNeighborhoodHomeRig(
        b,
        styleProfile,
        getElevationsForBuilding(
          dataset.elevations,
          b.streetNumber,
          b.address,
          b.isAugustaWoods
        ),
        dataset
      );
      awBuildingsGroup.add(homeRig.group);
      buildingPickables.push(...homeRig.pickables);
      neighborhoodRigs.push(homeRig);
      disposables.push(() => homeRig.dispose());
      continue;
    }

    const [cx, cz] = b.centroidXZ;
    const shape = buildFootprintShape(b.ring, cx, cz);
    if (!shape) continue;

    const targetHeight = b.storyHeight <= 1 ? 4.4 : 7.4;

    const padGeom = new THREE.ExtrudeGeometry(shape, {
      depth: 0.65,
      bevelEnabled: false,
    });
    padGeom.rotateX(-Math.PI / 2);
    const padMesh = new THREE.Mesh(padGeom, padMatShared);
    padMesh.position.y = -0.35;
    padMesh.receiveShadow = true;

    // Outbuildings on a photographed home's lot match its siding
    const baseColor = styleProfile
      ? new THREE.Color(`rgb(${styleProfile.wallRgb.join(",")})`)
      : new THREE.Color(b.isAugustaWoods ? awPalette[i % awPalette.length] : 0x6e7874);

    const wallGeom = new THREE.ExtrudeGeometry(shape, {
      depth: 1.0,
      bevelEnabled: false,
    });
    wallGeom.rotateX(-Math.PI / 2);
    const wallMat = new THREE.MeshStandardMaterial({
      color: baseColor.clone(),
      roughness: b.isAugustaWoods ? 0.72 : 0.88,
      metalness: 0.04,
    });
    const roofMat = new THREE.MeshStandardMaterial({
      color: b.isAugustaWoods ? 0x363d44 : 0x454d4a,
      roughness: 0.82,
      metalness: 0.08,
    });
    const wallMesh = new THREE.Mesh(wallGeom, wallMat);

    wallMesh.castShadow = b.isAugustaWoods;
    wallMesh.receiveShadow = true;
    wallMesh.userData.building = b;

    const roofGeom = new THREE.ExtrudeGeometry(shape, {
      depth: 0.55,
      bevelEnabled: true,
      bevelThickness: 0.45,
      bevelSize: 0.35,
      bevelSegments: 1,
    });
    roofGeom.rotateX(-Math.PI / 2);

    const roofMesh = new THREE.Mesh(roofGeom, roofMat);
    roofMesh.castShadow = b.isAugustaWoods;
    roofMesh.receiveShadow = true;
    roofMesh.userData.building = b;

    // Street number decal seated flush on top of the roof
    let roofLabelMesh: THREE.Mesh | null = null;
    if (b.streetNumber) {
      const cacheKey = `${b.isAugustaWoods ? "aw" : "ctx"}:${b.streetNumber}`;
      let tex = roofTextureCache.get(cacheKey);
      if (!tex) {
        tex = createRoofNumberTexture(b.streetNumber, b.isAugustaWoods);
        roofTextureCache.set(cacheKey, tex);
      }

      const span = computeFootprintSpan(b.ring);
      const badgeW = Math.max(6.2, Math.min(b.isAugustaWoods ? 12.2 : 9.8, span * 0.82));
      const badgeH = badgeW * 0.5;
      const badgeGeom = new THREE.PlaneGeometry(badgeW, badgeH);
      badgeGeom.rotateX(-Math.PI / 2);

      const badgeMat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });

      roofLabelMesh = new THREE.Mesh(badgeGeom, badgeMat);
      roofLabelMesh.position.y = targetHeight + 1.15;
      roofLabelMesh.renderOrder = 5;
      roofLabelMesh.userData.building = b;
    }

    const root = new THREE.Group();
    root.position.set(cx, b.baseElevation, cz);
    root.add(padMesh, wallMesh, roofMesh);
    if (roofLabelMesh) root.add(roofLabelMesh);

    if (b.isAugustaWoods) {
      awBuildingsGroup.add(root);
    } else {
      contextBuildingsGroup.add(root);
    }

    buildingPickables.push(wallMesh, roofMesh);
    buildingVisuals.push({
      data: b,
      timing: b.isAugustaWoods && b.yearBuilt >= 1990 ? getConstructionTiming(b) : null,
      root,
      padMesh,
      wallMesh,
      roofMesh,
      roofLabelMesh,
      wallMat,
      roofMat,
      targetHeight,
      baseColor,
    });
  }

  const oldBarnVisuals = OLD_BARNS.map((barn) => {
    const root = createOldBarn(barn, dem);
    awBuildingsGroup.add(root);
    return { root, built: barn.built, removed: barn.removed };
  });

  group.add(awBuildingsGroup, contextBuildingsGroup);

  let highlightedId: number | null = null;
  let showContext = true;
  let lastYear = TIMELINE_START_YEAR;

  // Tint multipliers applied over the black asphalt texture:
  // gravel tint during initial grading -> pure white (un-tinted deep black asphalt) once paved
  const gravelTint = new THREE.Color(0xc8a98a);
  const pavedAsphaltTint = new THREE.Color(0xffffff);

  let lastStandardAwCount = 0;
  const standardBuiltParcels = new Set<string>();
  const homeKey = (building: JoinedBuilding): string =>
    building.parcelNo && building.parcelNo !== "—"
      ? building.parcelNo
      : building.address || String(building.id);

  const evaluateDetailedRigs = (
    year: number,
    elapsedSec: number
  ): {
    detailedBuiltCount: number;
    excavationStates: LotExcavationState[];
    activeBuilds: ActiveBuildSummary[];
    pilotStage: ConstructionStageSummary | null;
  } => {
    let detailedBuiltCount = 0;
    const completedParcels = new Set(standardBuiltParcels);
    const countCompletedHome = (building: JoinedBuilding): void => {
      const key = homeKey(building);
      if (completedParcels.has(key)) return;
      completedParcels.add(key);
      detailedBuiltCount++;
    };
    const excavationStates: LotExcavationState[] = [];
    const activeBuilds: ActiveBuildSummary[] = [];
    let pilotStage: ConstructionStageSummary | null = null;

    constructionFleet.beginFrame();

    if (pilotRig) {
      pilotRig.setHighlighted(pilotRig.building.id === highlightedId);
      const res = pilotRig.update(year, elapsedSec);
      pilotStage = res.stage;
      if (res.isBuilt) countCompletedHome(pilotRig.building);
      if (res.excavation.pitOpen01 > 0.01 || res.excavation.lotDisturbed01 > 0.01) {
        excavationStates.push(res.excavation);
      }
      if (res.stage.active) {
        activeBuilds.push({
          address: pilotRig.building.address,
          stage: res.stage,
          timing: getConstructionTiming(pilotRig.building),
        });
      }
    }

    for (let i = 0; i < neighborhoodRigs.length; i++) {
      const rig = neighborhoodRigs[i];
      rig.setHighlighted(rig.building.id === highlightedId);
      const res = rig.update(year, elapsedSec, constructionFleet);
      if (res.isBuilt) countCompletedHome(rig.building);
      if (res.excavation.pitOpen01 > 0.01 || res.excavation.lotDisturbed01 > 0.01) {
        excavationStates.push(res.excavation);
      }
      if (res.stage.active) {
        activeBuilds.push({
          address: res.address,
          stage: res.stage,
          timing: getConstructionTiming(rig.building),
        });
      }
    }

    constructionFleet.endFrame();

    // Sort active builds so 7504 (if active) or highest-progress site leads the HUD display
    activeBuilds.sort((a, b) => {
      const aPilot = a.address.toUpperCase().includes(PILOT_CONSTRUCTION_ADDRESS_MATCH) ? 1 : 0;
      const bPilot = b.address.toUpperCase().includes(PILOT_CONSTRUCTION_ADDRESS_MATCH) ? 1 : 0;
      if (aPilot !== bPilot) return bPilot - aPilot;
      return b.stage.progress - a.stage.progress;
    });

    return { detailedBuiltCount, excavationStates, activeBuilds, pilotStage };
  };

  const updateYear = (year: number, elapsedSec = 0): GisUpdateResult => {
    lastYear = year;

    const p1Opacity = Math.max(0, Math.min(1, (year - 1999.4) / 0.8));
    const p2Opacity = Math.max(0, Math.min(1, (year - 2000.9) / 0.8));
    phase1ParcelMat.opacity = 0.72 * p1Opacity;
    phase1ParcelsLines.visible = p1Opacity > 0.02;
    phase2ParcelMat.opacity = 0.78 * p2Opacity;
    phase2ParcelsLines.visible = p2Opacity > 0.02;
    subBorderLines.visible = p1Opacity > 0.02;
    for (const c of contextParcelsLines) c.lines.visible = showContext && year >= c.since;

    for (const s of streetVisuals) {
      if (!s.isAugustaWoods && !s.isAfricaRd && !showContext) {
        s.mesh.visible = false;
        continue;
      }
      const gradeT = Math.max(0, Math.min(1, (year - s.startYear) / 0.45));
      if (gradeT <= 0.01) {
        s.mesh.visible = false;
        continue;
      }
      s.mesh.visible = true;
      s.material.opacity = gradeT;
      const paveT = Math.max(0, Math.min(1, (year - s.paveYear) / 0.55));
      s.material.color.lerpColors(gravelTint, pavedAsphaltTint, paveT);
    }

    for (const d of oldDriveVisuals) {
      d.material.opacity = standing01(year, d.built, d.removed);
      d.mesh.visible = d.material.opacity > 0.01;
    }
    for (const d of sharedDriveVisuals) {
      const progress = sharedDriveVisibility(year);
      d.material.opacity = progress;
      d.material.color.set(0x9b7658).lerp(sharedDriveSurface, progress);
      d.mesh.visible = progress > 0.01;
    }
    for (const b of oldBarnVisuals) {
      const standing = standing01(year, b.built, b.removed);
      b.root.visible = standing > 0.01;
      b.root.scale.y = Math.max(0.01, standing);
    }

    standardBuiltParcels.clear();

    for (const bv of buildingVisuals) {
      const { yearBuilt, isAugustaWoods } = bv.data;
      const delta = year - yearBuilt;

      if (bv.timing ? year < bv.timing.startYear : delta < -1.0) {
        bv.root.visible = false;
        continue;
      }

      bv.root.visible = true;
      bv.padMesh.visible = true;

      if (bv.timing) {
        const progress = Math.max(0, Math.min(1, constructionProgressAtYear(year, bv.timing)));
        const frameT = Math.max(0, Math.min(1, (progress - 0.36) / 0.34));
        const roofT = Math.max(0, Math.min(1, (progress - 0.70) / 0.14));
        const finishT = Math.max(0, Math.min(1, (progress - 0.78) / 0.22));
        bv.padMesh.scale.set(1, Math.max(0.1, Math.min(1, progress / 0.36)), 1);
        bv.wallMesh.visible = progress >= 0.36;
        bv.wallMesh.scale.set(1, Math.max(0.25, bv.targetHeight * (1 - Math.pow(1 - frameT, 2))), 1);
        bv.wallMat.color.lerpColors(framingColor, bv.baseColor, finishT);
        bv.roofMesh.visible = progress >= 0.70;
        bv.roofMesh.position.y = bv.targetHeight;
        bv.roofMesh.scale.set(1, Math.max(0.05, roofT), 1);
        if (bv.roofLabelMesh) {
          bv.roofLabelMesh.visible = showRoofNumbers && year >= bv.timing.endYear;
          bv.roofLabelMesh.position.y = bv.targetHeight + 1.15;
        }
        if (year >= bv.timing.endYear) standardBuiltParcels.add(homeKey(bv.data));
      } else if (delta < -0.5) {
        const padT = (delta + 1.0) / 0.5;
        bv.padMesh.scale.set(1, Math.max(0.1, padT), 1);
        bv.wallMesh.visible = false;
        bv.roofMesh.visible = false;
        if (bv.roofLabelMesh) bv.roofLabelMesh.visible = false;
      } else if (delta < 0) {
        const frameT = (delta + 0.5) / 0.5;
        const eased = 1 - Math.pow(1 - frameT, 2);
        bv.padMesh.scale.set(1, 1, 1);
        bv.wallMesh.visible = true;
        bv.wallMesh.scale.set(1, Math.max(0.25, bv.targetHeight * eased), 1);
        bv.wallMat.color.copy(framingColor);
        bv.roofMesh.visible = false;
        if (bv.roofLabelMesh) bv.roofLabelMesh.visible = false;
      } else {
        const finishT = Math.min(1, delta / 0.4);
        bv.padMesh.scale.set(1, 1, 1);
        bv.wallMesh.visible = true;
        bv.wallMesh.scale.set(1, bv.targetHeight, 1);
        bv.wallMat.color.lerpColors(framingColor, bv.baseColor, finishT);
        bv.roofMesh.visible = true;
        bv.roofMesh.position.y = bv.targetHeight;
        bv.roofMesh.scale.set(1, Math.max(0.05, finishT), 1);
        if (bv.roofLabelMesh) {
          bv.roofLabelMesh.visible = showRoofNumbers && finishT > 0.45;
          bv.roofLabelMesh.position.y = bv.targetHeight + 1.15;
        }
        if (isAugustaWoods) standardBuiltParcels.add(homeKey(bv.data));
      }

      const isSelected = bv.data.id === highlightedId;
      bv.wallMat.emissive.copy(isSelected ? highlightEmissive : zeroEmissive);
      bv.roofMat.emissive.copy(isSelected ? highlightEmissive : zeroEmissive);
    }

    lastStandardAwCount = standardBuiltParcels.size;

    const { detailedBuiltCount, excavationStates, activeBuilds, pilotStage } =
      evaluateDetailedRigs(year, elapsedSec);

    return {
      augustaWoodsBuiltCount: lastStandardAwCount + detailedBuiltCount,
      excavationStates,
      activeBuilds,
      pilotStage,
    };
  };

  const updateLiveBuilds = (
    year: number,
    elapsedSec: number
  ): GisUpdateResult => {
    const { detailedBuiltCount, excavationStates, activeBuilds, pilotStage } =
      evaluateDetailedRigs(year, elapsedSec);
    return {
      augustaWoodsBuiltCount: lastStandardAwCount + detailedBuiltCount,
      excavationStates,
      activeBuilds,
      pilotStage,
    };
  };

  let lastBearing = Number.NaN;
  const updateCameraBearing = (bearingRad: number): void => {
    if (Math.abs(bearingRad - lastBearing) < 0.004) return;
    lastBearing = bearingRad;
    // Align roof numbers flat on roof with text-up matching camera's horizontal up vector
    const rotY = -bearingRad;
    for (let i = 0; i < buildingVisuals.length; i++) {
      const lbl = buildingVisuals[i].roofLabelMesh;
      if (lbl) lbl.rotation.y = rotY;
    }
    pilotRig?.updateCameraBearing(bearingRad);
    for (let i = 0; i < neighborhoodRigs.length; i++) {
      neighborhoodRigs[i].updateCameraBearing(bearingRad);
    }
  };

  return {
    group,
    buildingPickables,
    updateYear,
    updateLiveBuilds,
    updateCameraBearing,
    setLayerVisibility: (layer, visible) => {
      if (layer === "parcels") parcelsGroup.visible = visible;
      if (layer === "streets") streetsGroup.visible = visible;
      if (layer === "context") {
        showContext = visible;
        contextBuildingsGroup.visible = visible;
        for (const c of contextParcelsLines) c.lines.visible = visible && lastYear >= c.since;
      }
      if (layer === "roofNumbers") {
        showRoofNumbers = visible;
        pilotRig?.setRoofNumbersVisible(visible);
        for (let i = 0; i < neighborhoodRigs.length; i++) {
          neighborhoodRigs[i].setRoofNumbersVisible(visible);
        }
        updateYear(lastYear);
      }
    },
    setHighlightedBuilding: (buildingId) => {
      highlightedId = buildingId;
    },
    dispose: () => {
      for (const fn of disposables) fn();
    },
  };
}
