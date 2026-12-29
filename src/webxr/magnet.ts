import * as T from "three";
import { clone as cloneRig } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { Point, World } from "./scene";
import type { Action } from "./lua";

const RANGE = Math.fround(0.2);
const DURATION = 0.03;

// The parking pose is a sibling of the live point in Unity. Keep the unparented
// template out of picking, contact tests and the bounding box used to frame the scene.
function inRange(object: T.Object3D, target: T.Object3D, goal: T.Matrix4) {
  if (!object.parent) return false;
  object.updateWorldMatrix(true, false);
  target.updateMatrix();
  goal.multiplyMatrices(object.parent.matrixWorld, target.matrix);
  const a = object.matrixWorld.elements,
    b = goal.elements;
  return (
    Math.fround(Math.hypot(a[12] - b[12], a[13] - b[13], a[14] - b[14])) < RANGE
  );
}

// Decomposing a world matrix under non-uniform scale can skew its rotation.
// Unity's Transform.rotation is the product of the rotations up the hierarchy.
function parentRotation(parent: T.Object3D, out: T.Quaternion) {
  out.identity();
  for (let p: T.Object3D | null = parent; p; p = p.parent)
    out.premultiply(p.quaternion);
  return out;
}

// TransformUtility.setGlobalScale measures lossyScale with localScale = one
// after applying the rotation. That basis can change even with a static parent.
function unitScale(parent: T.Object3D, local: T.Quaternion) {
  const basis = new T.Matrix4()
    .makeRotationFromQuaternion(local)
    .premultiply(parent.matrixWorld);
  return new T.Vector3().setFromMatrixScale(basis);
}

export function snapBack(point: Point, post: (a: Action) => void) {
  const { object, magnet } = point;
  const parent = object.parent;
  if (!magnet || !parent) return;
  const { target, action } = magnet;
  const goal = new T.Matrix4();
  if (!inRange(object, target, goal)) return;

  // Magnetic.appeal passes two world-space snapshots to TweenTransformData.
  const root = parentRotation(parent, new T.Quaternion());
  const from = object.getWorldPosition(new T.Vector3());
  const to = new T.Vector3().setFromMatrixPosition(goal);
  const a = root.clone().multiply(object.quaternion);
  const b = root.clone().multiply(target.quaternion);
  const sign = a.dot(b) < 0 ? -1 : 1;
  const startScale = unitScale(parent, object.quaternion).multiply(
    object.scale
  );
  const endScale = unitScale(parent, target.quaternion).multiply(target.scale);
  let elapsed = 0;
  return (delta: number) => {
    if (elapsed >= DURATION || !object.parent) return true;
    elapsed += Math.max(delta, 0);
    const t = Math.min(1, elapsed / DURATION);
    const current = object.parent;
    current.updateWorldMatrix(true, false);
    if (current.matrixWorld.determinant() === 0) return true;
    current.worldToLocal(object.position.lerpVectors(from, to, t));
    // Quaternion.Lerp normalizes the shortest linear interpolation.
    object.quaternion
      .set(
        a.x * (1 - t) + b.x * sign * t,
        a.y * (1 - t) + b.y * sign * t,
        a.z * (1 - t) + b.z * sign * t,
        a.w * (1 - t) + b.w * sign * t
      )
      .normalize()
      .premultiply(parentRotation(current, root).invert());
    const basis = unitScale(current, object.quaternion);
    object.scale.lerpVectors(startScale, endScale, t);
    for (const axis of ["x", "y", "z"] as const)
      object.scale[axis] = basis[axis] ? object.scale[axis] / basis[axis] : 0;
    if (t < 1) return false;
    if (action) post(action);
    return true;
  };
}

export function magneticHint(point: Point, world: World, overlay: T.Group) {
  const { object, magnet } = point;
  if (!magnet || !object.parent) return;
  const ghost = new T.Group();
  ghost.matrixAutoUpdate = false;
  const flat = ["text", "picture", "video"].includes(point.kind);
  const glass = new T.MeshBasicMaterial({
    color: flat ? 0xffffff : 0x8be6ff,
    transparent: true,
    opacity: flat ? 0.6 : 0.35,
    side: T.DoubleSide,
    depthWrite: false,
  });
  // Each point owns a visual root, separate from its child points and tooltip.
  // Only imported models can have a skin. Never clone a VOXMesh constructor,
  // which would attempt to parse the voxel file again.
  for (const asset of object.children) {
    if (world.targets.has(asset) || asset === point.tooltip) continue;
    let copy: T.Object3D;
    if (point.kind === "polygen") copy = cloneRig(asset);
    else if (asset instanceof T.Mesh) {
      if (flat && asset.material instanceof T.MeshBasicMaterial)
        glass.map = asset.material.map;
      copy = new T.Mesh(asset.geometry, glass).copy(asset, false);
    } else continue;
    copy.traverse((child) => {
      if (child instanceof T.Mesh) child.material = glass;
      if (child instanceof T.Light) child.visible = false;
    });
    ghost.add(copy);
  }
  let disposed = false;
  const update = () => {
    if (disposed) return;
    ghost.visible = inRange(object, magnet.target, ghost.matrix);
    ghost.matrixWorldNeedsUpdate = true;
  };
  overlay.add(ghost);
  update();
  return {
    update,
    dispose() {
      if (disposed) return;
      disposed = true;
      ghost.removeFromParent();
      // Geometry and textures remain owned by the live point.
      ghost.traverse((child) => {
        if (child instanceof T.SkinnedMesh) child.skeleton.dispose();
        if (child instanceof T.InstancedMesh) child.dispose();
      });
      glass.dispose();
    },
  };
}
