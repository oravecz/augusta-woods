import * as THREE from "three/webgpu";

/**
 * Three r175 compiles the matrix buffer using the initial mesh.count. Keep that
 * capacity fixed and use geometry.instanceCount for the number actually drawn.
 * A 16 KiB WebGL2 uniform block only fits 256 matrices. Above that, request
 * Three's vertex attribute path (InstanceNode switches at 1001 matrices).
 */
export function createInstanceBatch(source: THREE.BufferGeometry, material: THREE.Material, count: number) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex(source.index);
  for (const [name, attribute] of Object.entries(source.attributes)) {
    geometry.setAttribute(name, attribute);
  }
  geometry.instanceCount = count;
  const capacity = count > 256 ? Math.max(1001, count) : count;
  return new THREE.InstancedMesh(geometry, material, capacity);
}
