import { Box3, Vector3, type Object3D } from "three";
import { VOXLoader, VOXMesh } from "@/assets/js/voxel/VOXLoader.js";

export function getVoxelBounds(mesh: Object3D) {
  const bounds = new Box3().setFromObject(mesh);
  return {
    size: bounds.getSize(new Vector3()),
    center: bounds.getCenter(new Vector3()),
  };
}

export function readVoxelFileInfo(buffer: ArrayBuffer) {
  const chunk = new VOXLoader().parse(buffer)?.[0];
  if (
    !chunk ||
    !("data" in chunk) ||
    !(chunk.data instanceof Uint8Array) ||
    chunk.data.length === 0
  ) {
    throw new Error("VOX file contains no voxels");
  }

  // Individual VOX coordinates are stored as bytes. Validate the volume
  // dimensions before VOXMesh allocates storage from the file's header.
  const { x, y, z } = chunk.size;
  if ([x, y, z].some((value) => value < 1 || value > 256)) {
    throw new Error("VOX file has invalid volume dimensions");
  }

  const mesh = new VOXMesh(chunk);
  try {
    const { size, center } = getVoxelBounds(mesh);
    if (size.x <= 0 || size.y <= 0 || size.z <= 0) {
      throw new Error("VOX file has empty mesh bounds");
    }
    return { count: chunk.data.length / 4, size, center };
  } finally {
    mesh.geometry.dispose();
    const materials = Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material];
    materials.forEach((material) => material.dispose());
  }
}
