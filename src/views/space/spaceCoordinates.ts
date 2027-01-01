import { Euler, MathUtils, Quaternion, Vector3 } from "three";
import type { SlamAnchor, SpaceVector } from "@/api/v1/experience-space";

// XRUGC's glTF importer reflects X between the Unity and Three.js bases.
// Apply the reflection to *both* sides of each rotation, never to box extents.
export function previewPosition([x, y, z]: SpaceVector) {
  return new Vector3(-x, y, z);
}

function rounded(value: number) {
  return Math.round(value * 10000) / 10000 || 0;
}

export function unityPosition({ x, y, z }: Vector3): SpaceVector {
  return [rounded(-x), rounded(y), rounded(z)];
}

export function previewAnchor([x, y, z, w]: SlamAnchor["rotation"]) {
  return new Quaternion(x, -y, -z, w).normalize();
}

export function previewRotation([x, y, z]: SpaceVector) {
  // Unity Quaternion.Euler applies extrinsic Z, X, Y in that order.
  return new Quaternion().setFromEuler(
    new Euler(
      MathUtils.degToRad(x),
      -MathUtils.degToRad(y),
      -MathUtils.degToRad(z),
      "YXZ"
    )
  );
}

export function unityRotation(rotation: Quaternion): SpaceVector {
  const { x, y, z } = new Euler().setFromQuaternion(rotation, "YXZ");
  return [
    rounded(MathUtils.radToDeg(x)),
    rounded(-MathUtils.radToDeg(y)),
    rounded(-MathUtils.radToDeg(z)),
  ];
}
