import * as THREE from "three/webgpu";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { CanopyRecord } from "../types/spatial";

/** Shared, tileable clusters of leaves. Mipmaps close the small gaps at drone altitude. */
export function createFoliageTexture() {
  const size = 128;
  const pixels = new Uint8Array(size * size * 4);
  const noise = (x: number, y: number) => {
    const value = Math.sin(129.71 * x + 259.17 * y) * 17312;
    return value - Math.floor(value);
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const cluster = noise(x >> 2, y >> 2);
      const leaf = noise(x, y);
      const value = 0.45 * cluster + 0.55 * leaf;
      const tone = Math.round(95 + 160 * value);
      pixels.set([tone, tone, tone, value > 0.22 ? 255 : 0], (y * size + x) * 4);
    }
  }
  pixels.set([255, 255, 255, 255], 0);
  const map = new THREE.DataTexture(pixels, size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

/**
 * Unit-height trees with a unit crown radius. Open-grown trees branch near the
 * ground, forest trees have longer clear trunks, and conifers have layered boughs.
 * Bark and foliage share a vertex-colored mesh so each form costs one draw call.
 */
export function createTreeGeometry(form: CanopyRecord[7], mobile: boolean) {
  const pieces: THREE.BufferGeometry[] = [];
  const forest = form === 1;
  const conifer = form === 2;

  function paint(g: THREE.BufferGeometry, hex: number, leaf: boolean) {
    const pos = g.getAttribute("position");
    const base = new THREE.Color(hex);
    const colors = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const light = leaf ? 0.58 + 0.83 * y : 0.9;
      colors.setXYZ(i, base.r * light, base.g * light, base.b * light);
    }
    const uv = g.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) {
      // Pin bark to one opaque texel.
      if (!leaf) uv.setXY(i, 0.5 / 128, 0.5 / 128);
      else uv.setXY(i, uv.getX(i) * 2, uv.getY(i));
    }
    g.setAttribute("color", colors);
    pieces.push(g);
  }

  function limb(start: THREE.Vector3, tip: THREE.Vector3, width: number) {
    const axis = tip.clone().sub(start);
    const g = new THREE.CylinderGeometry(width * 0.35, width, axis.length(), 5, 1, true);
    g.applyQuaternion(
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize())
    );
    g.translate((start.x + tip.x) / 2, (start.y + tip.y) / 2, (start.z + tip.z) / 2);
    paint(g.toNonIndexed(), 0x74553b, false);
  }

  limb(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.84, 0), forest ? 0.063 : 0.078);
  if (conifer) {
    const levels = mobile ? 4 : 6;
    for (let i = 0; i < levels; i++) {
      const t = i / (levels - 1);
      const g = new THREE.ConeGeometry(1 - 0.72 * t, 0.36 - 0.1 * t, mobile ? 7 : 12);
      g.rotateY(i * 2.4);
      g.translate(0, 0.31 + 0.56 * t, 0);
      const pos = g.getAttribute("position");
      for (let j = 0; j < pos.count; j++) {
        const a = Math.atan2(pos.getZ(j), pos.getX(j));
        const ripple = Math.cos(5 * a + i) * 0.12;
        if (Math.hypot(pos.getX(j), pos.getZ(j)) > 0.01) {
          pos.setXYZ(j, pos.getX(j) * (1 + ripple), pos.getY(j) + ripple * 0.17, pos.getZ(j) * (1 + ripple));
        }
      }
      g.computeVertexNormals();
      paint(g.toNonIndexed(), i % 2 ? 0x35644d : 0x406e4d, true);
    }
  } else {
    // Overlapping, uneven lobes catch the sunlight individually. Shared positions
    // receive the same displacement so the irregular faces stay joined.
    const lobe = (center: THREE.Vector3, radius: number, tall: number, tint: number, phase: number) => {
      const g = new THREE.IcosahedronGeometry(1, mobile ? 0 : 1);
      const p = g.getAttribute("position");
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i),
          y = p.getY(i),
          z = p.getZ(i);
        const s = 1 + 0.115 * Math.sin(47 * x + 83 * y + 13 * z + phase);
        p.setXYZ(i, s * x, s * y, s * z);
      }
      g.rotateY(phase);
      g.scale(radius, tall, radius * 0.95);
      g.translate(center.x, center.y, center.z);
      const normals = g.getAttribute("normal").clone();
      g.computeVertexNormals();
      const n = g.getAttribute("normal");
      const soft = new THREE.Vector3();
      for (let i = 0; i < n.count; i++) {
        soft.fromBufferAttribute(normals, i).multiplyScalar(2);
        soft.x += n.getX(i);
        soft.y += n.getY(i);
        soft.z += n.getZ(i);
        soft.normalize();
        n.setXYZ(i, soft.x, soft.y, soft.z);
      }
      paint(g, tint, true);
    };
    lobe(new THREE.Vector3(0, 0.78, 0), 0.74, 0.22, forest ? 0x729951 : 0x8eae63, 1);
    const count = mobile ? 4 : 6;
    const shades = forest ? [0x507d44, 0x6b9354, 0x49794b] : [0x749850, 0x8eab5c, 0x5e904b];
    for (let i = 0; i < count; i++) {
      const a = (i * 2 * Math.PI) / count + 0.14 * Math.sin(i * 5);
      const y = (forest ? 0.67 : 0.56) + 0.078 * Math.cos(i * 2.5);
      const tip = new THREE.Vector3(0.52 * Math.cos(a), y, 0.52 * Math.sin(a));
      limb(new THREE.Vector3(0, y - 0.34, 0), tip, 0.033);
      lobe(tip, 0.54 + 0.07 * Math.sin(i * 7), forest ? 0.195 : 0.24, shades[i % 3], a);
    }
  }
  const geometry = mergeGeometries(pieces);
  geometry.computeBoundingBox();
  geometry.scale(1, 1 / geometry.boundingBox!.max.y, 1);
  return geometry;
}
