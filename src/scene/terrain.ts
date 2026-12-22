import * as THREE from "three/webgpu";
import {
  abs,
  clamp,
  color,
  dot,
  float,
  floor,
  fract,
  fwidth,
  max,
  mix,
  normalWorld,
  positionWorld,
  sin,
  smoothstep,
  step,
  texture,
  uniform,
  uv,
  vec2,
} from "three/tsl";
import { ELEVATION_EXAGGERATION } from "../data/spatialLoader";
import type { SpatialDataset } from "../types/spatial";
import { createPondWater, groundBefore, groundToday, pondReshaped01 } from "./pond";
import { TIMELINE_START_YEAR } from "./timeline";

export interface LotExcavationState {
  id: number;
  pitRingWorldXZ: Array<[number, number]>;
  centerXZ: [number, number];
  pitOpen01: number;
  lotDisturbed01: number;
}

export interface TerrainRig {
  group: THREE.Group;
  updateYear: (year: number) => void;
  setContoursVisible: (visible: boolean) => void;
  setZonesVisible: (visible: boolean) => void;
  setStreetsVisible: (visible: boolean) => void;
  setLotExcavationStates: (states: LotExcavationState[]) => void;
}

/**
 * Dynamic multi-lot excavation cutout & disturbed grading texture spanning all of
 * Augusta Woods Ct and Augusta Woods Ter (x in [-345, 115], z in [-180, 100]) so
 * any number of active builds can open clean terrain basement holes simultaneously.
 */
interface MultiLotExcavationLayer {
  minX: number;
  spanX: number;
  minZ: number;
  spanZ: number;
  texture: THREE.CanvasTexture;
  updateStates: (states: LotExcavationState[]) => void;
}

function createMultiLotExcavationLayer(): MultiLotExcavationLayer {
  const width = 1024;
  const height = 640;
  const minX = -345;
  const spanX = 460; // -345 .. +115
  const minZ = -180;
  const spanZ = 280; // -180 .. +100

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, width, height);

  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;

  const toPxX = (x: number) => ((x - minX) / spanX) * width;
  const toPxY = (z: number) => ((z - minZ) / spanZ) * height;
  const pxPerMeter = width / spanX;

  let lastSignature = "";

  const updateStates = (states: LotExcavationState[]): void => {
    // Build compact quantized state signature so idle frames skip canvas redraw completely
    let sig = "";
    for (let i = 0; i < states.length; i++) {
      const st = states[i];
      if (st.pitOpen01 < 0.02 && st.lotDisturbed01 < 0.02) continue;
      sig += `${st.id}:${Math.round(st.pitOpen01 * 20)},${Math.round(st.lotDisturbed01 * 20)};`;
    }
    if (sig === lastSignature) return;
    lastSignature = sig;

    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, width, height);

    if (sig.length === 0) {
      texture.needsUpdate = true;
      return;
    }

    ctx.globalCompositeOperation = "lighter";

    const tracePoly = (pts: Array<[number, number]>) => {
      if (pts.length < 3) return;
      ctx.beginPath();
      ctx.moveTo(toPxX(pts[0][0]), toPxY(pts[0][1]));
      for (let k = 1; k < pts.length; k++) {
        ctx.lineTo(toPxX(pts[k][0]), toPxY(pts[k][1]));
      }
      ctx.closePath();
    };

    // Pass 1: Green channel = disturbed red-clay lot grading zone around active builds
    for (let i = 0; i < states.length; i++) {
      const st = states[i];
      if (st.lotDisturbed01 < 0.02 || st.pitRingWorldXZ.length < 3) continue;
      const gByte = Math.min(255, Math.round(st.lotDisturbed01 * 255));
      ctx.fillStyle = `rgb(0, ${gByte}, 0)`;
      ctx.strokeStyle = `rgb(0, ${gByte}, 0)`;
      ctx.lineWidth = 10.5 * pxPerMeter;
      ctx.lineJoin = "round";
      tracePoly(st.pitRingWorldXZ);
      ctx.fill();
      ctx.stroke();
    }

    // Pass 2: Red channel = alpha-tested basement pit cutout strictly inside pit walls
    for (let i = 0; i < states.length; i++) {
      const st = states[i];
      if (st.pitOpen01 < 0.02 || st.pitRingWorldXZ.length < 3) continue;
      const rByte = Math.min(255, Math.round(st.pitOpen01 * 255));
      ctx.fillStyle = `rgb(${rByte}, 0, 0)`;
      tracePoly(st.pitRingWorldXZ);
      ctx.fill();
    }

    texture.needsUpdate = true;
  };

  return { minX, spanX, minZ, spanZ, texture, updateStates };
}

function buildTerrainSkirt(
  dem: SpatialDataset["dem"],
  segX: number,
  segZ: number,
  baseY: number
): THREE.Mesh {
  const halfW = dem.widthMeters / 2;
  const halfD = dem.depthMeters / 2;
  const positions: number[] = [];

  const pushQuad = (
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number
  ) => {
    positions.push(
      x0, y0, z0,
      x0, baseY, z0,
      x1, baseY, z1,
      x0, y0, z0,
      x1, baseY, z1,
      x1, y1, z1
    );
  };

  for (let i = 0; i < segX; i++) {
    const t0 = i / segX;
    const t1 = (i + 1) / segX;
    const x0 = (t0 - 0.5) * dem.widthMeters;
    const x1 = (t1 - 0.5) * dem.widthMeters;

    pushQuad(x1, dem.sampleRelativeY(x1, -halfD), -halfD, x0, dem.sampleRelativeY(x0, -halfD), -halfD);
    pushQuad(x0, dem.sampleRelativeY(x0, halfD), halfD, x1, dem.sampleRelativeY(x1, halfD), halfD);
  }

  for (let j = 0; j < segZ; j++) {
    const t0 = j / segZ;
    const t1 = (j + 1) / segZ;
    const z0 = (t0 - 0.5) * dem.depthMeters;
    const z1 = (t1 - 0.5) * dem.depthMeters;

    pushQuad(-halfW, dem.sampleRelativeY(-halfW, z0), z0, -halfW, dem.sampleRelativeY(-halfW, z1), z1);
    pushQuad(halfW, dem.sampleRelativeY(halfW, z1), z1, halfW, dem.sampleRelativeY(halfW, z0), z0);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geom.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    color: 0x161d19,
    roughness: 0.95,
    metalness: 0.05,
  });

  const mesh = new THREE.Mesh(geom, mat);
  mesh.name = "terrain-skirt";
  return mesh;
}

export function createTerrainRig(dataset: SpatialDataset): TerrainRig {
  const { dem, mask } = dataset;
  const isMobile = typeof window !== "undefined" && window.innerWidth < 820;
  const segX = isMobile ? 192 : 300;
  const segZ = Math.round((segX * dem.depthMeters) / dem.widthMeters);

  // Build displaced terrain plane in local meters (+X East, +Y Elevation, -Z North)
  const geometry = new THREE.PlaneGeometry(dem.widthMeters, dem.depthMeters, segX, segZ);
  geometry.rotateX(-Math.PI / 2);

  const posAttr = geometry.attributes.position as THREE.BufferAttribute;
  // Ground around the pond, which changes height when the pond is reshaped
  const pondGround: Array<{ i: number; before: number; today: number }> = [];
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const today = groundToday(dem, x, z);
    const before = groundBefore(dem, x, z);
    posAttr.setY(i, today);
    if (Math.abs(today - before) > 0.01) pondGround.push({ i, before, today });
  }
  posAttr.needsUpdate = true;
  geometry.computeVertexNormals();

  let lastReshaped = 1;
  const reshapePond = (reshaped: number): void => {
    if (reshaped === lastReshaped) return;
    lastReshaped = reshaped;
    for (const { i, before, today } of pondGround) {
      posAttr.setY(i, before + (today - before) * reshaped);
    }
    posAttr.needsUpdate = true;
    geometry.computeVertexNormals();
  };

  // Upload RGBA clearing/subdivision/road mask texture
  const maskTexture = new THREE.DataTexture(
    mask.data,
    mask.width,
    mask.height,
    THREE.RGBAFormat,
    THREE.UnsignedByteType
  );
  maskTexture.flipY = false;
  maskTexture.minFilter = THREE.LinearFilter;
  maskTexture.magFilter = THREE.LinearFilter;
  maskTexture.wrapS = THREE.ClampToEdgeWrapping;
  maskTexture.wrapT = THREE.ClampToEdgeWrapping;
  maskTexture.needsUpdate = true;

  // Upload RGBA surrounding development & Africa Rd topological zone texture
  const zoneTexture = new THREE.DataTexture(
    mask.zoneColorData,
    mask.width,
    mask.height,
    THREE.RGBAFormat,
    THREE.UnsignedByteType
  );
  zoneTexture.flipY = false;
  zoneTexture.minFilter = THREE.LinearFilter;
  zoneTexture.magFilter = THREE.LinearFilter;
  zoneTexture.wrapS = THREE.ClampToEdgeWrapping;
  zoneTexture.wrapT = THREE.ClampToEdgeWrapping;
  zoneTexture.needsUpdate = true;

  // TSL uniforms
  const uYear = uniform(TIMELINE_START_YEAR);
  const uContoursOpacity = uniform(0.55);
  const uZonesOpacity = uniform(0.54);
  const uStreetsOpacity = uniform(1.0);

  const multiLotExcavation = createMultiLotExcavationLayer();

  const maxRelY = Math.max(1, dem.reliefMeters * ELEVATION_EXAGGERATION);
  const twoFootWorldStep = 0.6096012 * ELEVATION_EXAGGERATION;
  const tenFootWorldStep = twoFootWorldStep * 5.0;

  // Flip V to match TIFF row 0 = North (-Z)
  const baseUv = uv();
  const maskUv = vec2(baseUv.x, float(1.0).sub(baseUv.y));
  const maskSample = texture(maskTexture, maskUv);
  const zoneSample = texture(zoneTexture, maskUv);

  const phase1Mask = maskSample.r;
  const phase2Mask = maskSample.g;
  const roadMask = maskSample.b;
  const contextMask = maskSample.a;

  // Normalized height & slope
  const normHeight = clamp(positionWorld.y.div(float(maxRelY)), 0.0, 1.0);
  const slope = clamp(float(1.0).sub(normalWorld.y), 0.0, 1.0);
  const hillshade = mix(float(0.68), float(1.12), smoothstep(float(0.0), float(0.85), normHeight));

  // Temporal phase curves
  const p1Clear = smoothstep(float(1999.3), float(2000.35), uYear);
  const p1Lawn = smoothstep(float(2000.6), float(2003.2), uYear);
  const p2Clear = smoothstep(float(2000.85), float(2001.85), uYear);
  const p2Lawn = smoothstep(float(2002.2), float(2005.2), uYear);
  const ctxDevelop = smoothstep(float(1993.0), float(2002.0), uYear);

  // Palette
  const ravineForest = color(0x213524);
  const uplandWoods = color(0x3a5233);
  const meadowGrass = color(0x5b7041);
  const gradedClay = color(0x9a6d49);
  const lawnGreen = color(0x527a46);
  const contextLawn = color(0x475e43);
  const gravelRoad = color(0x7c7467);
  const pavedRoadDark = color(0x0d0f12);
  const pavedRoadSpeckle = color(0x23272c);
  const contourMinorColor = color(0xd8e8d6);
  const contourMajorColor = color(0xf3c677);

  // Base pre-development surface (ravine -> upland -> meadow)
  const baseElevationTint = mix(ravineForest, uplandWoods, smoothstep(float(0.12), float(0.62), normHeight));
  const preDevColor = mix(baseElevationTint, meadowGrass, smoothstep(float(0.52), float(0.88), normHeight).mul(0.55));
  const slopeShadedPreDev = mix(preDevColor, ravineForest.mul(0.72), smoothstep(float(0.06), float(0.24), slope));

  // Surrounding subdivisions base tint
  const withContext = mix(
    slopeShadedPreDev,
    contextLawn,
    contextMask.mul(ctxDevelop).mul(0.45)
  );

  // Color-coded landowners & development areas; Augusta Woods keeps its tint until it is cleared
  const subRoadActive = max(phase1Mask.mul(p1Clear), phase2Mask.mul(p2Clear));
  const topoZoneTint = zoneSample.rgb.mul(hillshade).mul(
    mix(float(1.0), float(0.75), smoothstep(float(0.08), float(0.28), slope))
  );
  const withDevZones = mix(
    withContext,
    topoZoneTint,
    zoneSample.a.mul(float(1.0).sub(subRoadActive)).mul(uZonesOpacity)
  );

  // Phase 1 clearing -> clay grading -> established turf (hero Augusta Woods)
  const p1Surface = mix(gradedClay, lawnGreen, p1Lawn);
  const withPhase1 = mix(withDevZones, p1Surface, phase1Mask.mul(p1Clear).mul(0.88));

  // Phase 2 clearing -> clay grading -> established turf
  const p2Surface = mix(gradedClay, lawnGreen, p2Lawn);
  const withPhase2Base = mix(withPhase1, p2Surface, phase2Mask.mul(p2Clear).mul(0.88));

  // Dynamic multi-lot construction disturbance & basement cutouts across Augusta Woods Ct & Ter
  const rawExcU = positionWorld.x
    .sub(float(multiLotExcavation.minX))
    .div(float(multiLotExcavation.spanX));
  const rawExcV = positionWorld.z
    .sub(float(multiLotExcavation.minZ))
    .div(float(multiLotExcavation.spanZ));
  const inExcBox = step(float(0.0), rawExcU)
    .mul(step(rawExcU, float(1.0)))
    .mul(step(float(0.0), rawExcV))
    .mul(step(rawExcV, float(1.0)));
  const excSample = texture(
    multiLotExcavation.texture,
    vec2(clamp(rawExcU, 0.0, 1.0), clamp(rawExcV, 0.0, 1.0))
  );
  const disturbedLot = excSample.g.mul(inExcBox);
  const withPhase2 = mix(withPhase2Base, gradedClay.mul(0.86), disturbedLot.mul(0.92));
  const pitCutMaskNode = excSample.r.mul(inExcBox);

  // Full road ROW & cul-de-sac fill with multi-scale black asphalt aggregate texture
  const asphaltMacroCell = floor(positionWorld.xz.mul(0.45));
  const asphaltMacro = fract(
    sin(dot(asphaltMacroCell, vec2(41.7, 289.3))).mul(19341.73)
  );
  const asphaltFineCell = floor(positionWorld.xz.mul(3.6));
  const asphaltFine = fract(
    sin(dot(asphaltFineCell, vec2(127.1, 311.7))).mul(43758.5453)
  );
  const asphaltQuartz = smoothstep(float(0.92), float(0.995), asphaltFine);
  const pavedRoadBase = mix(
    pavedRoadDark,
    pavedRoadSpeckle,
    asphaltFine.mul(0.65).add(asphaltMacro.mul(0.35))
  );
  const pavedRoad = mix(pavedRoadBase, color(0x3a3f46), asphaltQuartz.mul(0.55));

  // Subtle curb/gutter shoulder highlight right along the drawn parcel outline edge
  const curbEdge = smoothstep(float(0.18), float(0.48), roadMask).mul(
    float(1.0).sub(smoothstep(float(0.52), float(0.86), roadMask))
  );
  const pavedRoadWithCurb = mix(pavedRoad, color(0x363b40), curbEdge.mul(0.45));

  const insideAwMask = clamp(phase1Mask.add(phase2Mask), 0.0, 1.0);
  const roadActive = clamp(
    subRoadActive.add(float(1.0).sub(insideAwMask)),
    0.0,
    1.0
  ).mul(float(1.0).sub(smoothstep(float(0.5), float(1.0), zoneSample.a).mul(float(1.0).sub(insideAwMask))));
  // Neighbors' streets stay under their earlier owner's tint until platted, then open as black asphalt;
  // new Augusta Woods roads & cul-de-sacs grade from gravel -> black asphalt in 2000-2001.
  const subRoadPave = smoothstep(float(2000.2), float(2001.6), uYear);
  const roadPaveFactor = mix(float(1.0), subRoadPave, insideAwMask);
  const roadTone = mix(gravelRoad, pavedRoadWithCurb, roadPaveFactor);
  const roadCoverage = smoothstep(float(0.18), float(0.58), roadMask)
    .mul(roadActive)
    .mul(uStreetsOpacity);
  const withRoads = mix(withPhase2, roadTone, roadCoverage);

  // GPU anti-aliased 2-foot & 10-foot elevation contours directly from world Y
  // (attenuated slightly over black asphalt so paved roads & cul-de-sacs stay rich and crisp)
  const contourRoadAtten = mix(float(1.0), float(0.35), roadCoverage);
  const minorPhase = positionWorld.y.div(float(twoFootWorldStep));
  const minorDist = abs(fract(minorPhase.sub(0.5)).sub(0.5)).div(
    max(fwidth(minorPhase), float(0.001))
  );
  const minorLine = float(1.0).sub(smoothstep(float(0.5), float(1.45), minorDist));

  const majorPhase = positionWorld.y.div(float(tenFootWorldStep));
  const majorDist = abs(fract(majorPhase.sub(0.5)).sub(0.5)).div(
    max(fwidth(majorPhase), float(0.001))
  );
  const majorLine = float(1.0).sub(smoothstep(float(0.7), float(1.8), majorDist));

  const withMinorContours = mix(
    withRoads,
    contourMinorColor,
    minorLine.mul(uContoursOpacity).mul(0.32).mul(contourRoadAtten)
  );
  const finalColor = mix(
    withMinorContours,
    contourMajorColor,
    majorLine.mul(uContoursOpacity).mul(0.68).mul(contourRoadAtten)
  );

  const material = new THREE.MeshStandardNodeMaterial({
    roughness: 0.92,
    metalness: 0.02,
  });
  material.colorNode = finalColor;
  material.opacityNode = float(1.0).sub(pitCutMaskNode);
  material.alphaTest = 0.5;

  const terrainMesh = new THREE.Mesh(geometry, material);
  terrainMesh.receiveShadow = true;
  terrainMesh.name = "augusta-woods-terrain";

  const skirt = buildTerrainSkirt(dem, segX, segZ, -10);

  const group = new THREE.Group();
  group.name = "terrain-group";
  group.add(terrainMesh);
  group.add(skirt);
  group.add(createPondWater(dem));

  return {
    group,
    updateYear: (year: number) => {
      uYear.value = year;
      if (mask.paintOwners(year)) zoneTexture.needsUpdate = true;
      reshapePond(pondReshaped01(year));
    },
    setContoursVisible: (visible: boolean) => {
      uContoursOpacity.value = visible ? 0.55 : 0.0;
    },
    setZonesVisible: (visible: boolean) => {
      uZonesOpacity.value = visible ? 0.54 : 0.0;
    },
    setStreetsVisible: (visible: boolean) => {
      uStreetsOpacity.value = visible ? 1.0 : 0.0;
    },
    setLotExcavationStates: (states: LotExcavationState[]) => {
      multiLotExcavation.updateStates(states);
    },
  };
}
