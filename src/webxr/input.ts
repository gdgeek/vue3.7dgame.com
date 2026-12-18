import * as T from "three";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Point, World } from "./scene";
import type { Action } from "./lua";
import { collisionStep, hasCollider, localColliderBounds } from "./collision";
import { magneticHint, snapBack } from "./magnet";

export { collisionStep, snapBack };

// WebPreviewBootstrap.HandlePreviewSceneMouseInput compares render-target pixels,
// leaving a deliberate gap between a click and a drag.
const CLICK_PIXELS = 6;
const DRAG_PIXELS = 10;
const XR_START_METRES = 0.005;

function visible(object: T.Object3D) {
  for (let o: T.Object3D | null = object; o; o = o.parent)
    if (!o.visible) return false;
  return true;
}

// WebPreviewPlanarPicking uses the visible media rectangle for a mouse ray,
// retaining other colliders as occluders even if they have no action.
function pick(world: World, ray: T.Raycaster, desktop: boolean) {
  world.root.updateWorldMatrix(true, true);
  let nearest: Point | undefined;
  let distance = ray.far;
  const hit = new T.Vector3(),
    local = new T.Ray(),
    inverse = new T.Matrix4();
  for (const point of world.targets.values()) {
    if (!hasCollider(point) || !visible(point.object)) continue;
    const { object, kind } = point;
    let depth: number;
    if (point.prefabEffect?.touch) {
      // Candy moves inside its group. Its empty space must not block the ray.
      const surface = ray
        .intersectObject(object, true)
        .find((h) => visible(h.object));
      if (!surface) continue;
      depth = surface.distance;
    } else if (
      desktop &&
      (kind === "text" || kind === "picture" || kind === "video")
    ) {
      const plane = object.children.find(
        (o) => o instanceof T.Mesh && o !== point.tooltip && o.visible
      );
      if (!plane) continue;
      const surface = ray.intersectObject(plane, false)[0];
      if (!surface) continue;
      depth = surface.distance;
    } else {
      const box = localColliderBounds(point, world);
      if (!box || box.isEmpty() || !object.matrixWorld.determinant()) continue;
      local
        .copy(ray.ray)
        .applyMatrix4(inverse.copy(object.matrixWorld).invert());
      if (box.containsPoint(local.origin) || !local.intersectBox(box, hit))
        continue;
      depth = hit.applyMatrix4(object.matrixWorld).distanceTo(ray.ray.origin);
    }
    if (depth <= distance) {
      nearest = point;
      distance = depth;
    }
  }
  let action: Action | undefined, movable: Point | undefined;
  for (let o: T.Object3D | null = nearest?.object ?? null; o; o = o.parent) {
    const p = world.targets.get(o);
    if (!p) continue;
    action ??= p.action;
    if (p.movable) movable ??= p;
  }
  const point = movable ?? nearest;
  if (point && (movable || action)) return { point, action };
}

type Grab = {
  owner: Source;
  second?: T.Group;
  point: Point;
  action?: Action;
  moved: boolean;
  hint?: ReturnType<typeof magneticHint>;
  move: () => void;
  cancel: () => void;
};
type Source = number | T.Group;

// AxisRestrictedDraggable's bounds are offsets from the initial local pose.
function setPosition(point: Point, position: T.Vector3) {
  const node = point.object;
  const local = node.parent!.worldToLocal(position);
  for (const axis of ["x", "y", "z"] as const) {
    const range = point.limit?.[axis];
    if (!range?.enable) continue;
    const start = point.dragOrigin?.[axis] ?? 0;
    local[axis] = T.MathUtils.clamp(
      local[axis],
      start + (range.min ?? -9999),
      start + (range.max ?? 9999)
    );
  }
  node.position.copy(local);
}

// Unity's Transform.rotation composes rotations without decomposing a scaled
// world matrix. A non-uniform parent must not introduce a twist on handoff.
function worldRotation(o: T.Object3D, out = new T.Quaternion()) {
  out.identity();
  for (let node: T.Object3D | null = o; node; node = node.parent)
    out.premultiply(node.quaternion);
  return out;
}

export function connectInput(
  world: World,
  renderer: T.WebGLRenderer,
  camera: T.PerspectiveCamera,
  controls: OrbitControls,
  post: (a: Action) => void,
  signal: AbortSignal
) {
  const canvas = renderer.domElement;
  const ray = new T.Raycaster();
  const overlay = new T.Group();
  const grabs = new Map<Source, Grab>();
  const snaps = new Map<Point, (dt: number) => boolean>();
  const collide = collisionStep(world, post);
  function cancelSnap(point: Point) {
    if (snaps.delete(point)) point.release = undefined;
  }
  function end(id: Source, commit = false, click = false) {
    const g = grabs.get(id);
    if (!g) return;
    const { point: p } = g;
    // Both controller keys point to one manipulation and one magnetic hint.
    // Only a normal lastSelectExited commits the gesture. Cancellation (also
    // disconnect or a script disabling movement) always releases both hands.
    grabs.delete(g.owner);
    if (g.second) {
      grabs.delete(g.second);
      const remaining = id === g.owner ? g.second : g.owner;
      g.second = undefined;
      if (
        commit &&
        typeof remaining !== "number" &&
        p.movable &&
        visible(p.object)
      ) {
        g.owner = remaining;
        grabs.set(remaining, g);
        trackOne(g, remaining);
        return;
      }
    }
    p.release = undefined;
    g.hint?.dispose();
    if (typeof id === "number") {
      controls.enabled = !renderer.xr.isPresenting;
      if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    }
    if (!commit || !visible(p.object)) return;
    if (g.moved && p.movable) {
      const snap = snapBack(p, post);
      if (snap) {
        snaps.set(p, snap);
        p.release = () => cancelSnap(p);
      }
    }
    // The click test uses the final distance. A drag can return to its start.
    if (click && g.action) post(g.action);
  }
  function begin(id: Source) {
    const picked = pick(world, ray, typeof id === "number");
    if (!picked || grabs.has(id)) return;
    const p = picked.point;
    cancelSnap(p);
    if (p.release) {
      if (typeof id === "number" || !p.movable) return;
      for (const [first, held] of grabs) {
        if (held.point !== p || typeof first === "number" || held.second)
          continue;
        if (trackTwo(held, first, id)) {
          held.second = id;
          held.action = undefined;
          grabs.set(id, held);
        }
        break;
      }
      return;
    }
    const g: Grab = {
      ...picked,
      owner: id,
      moved: false,
      cancel: () => end(g.owner),
      move: () => {},
    };
    p.release = g.cancel;
    grabs.set(id, g);
    return g;
  }
  function drag(g: Grab) {
    if (g.moved) return;
    g.moved = true;
    g.hint = magneticHint(g.point, world, overlay);
  }
  function cancel() {
    for (const g of grabs.values()) g.cancel();
    for (const p of snaps.keys()) cancelSnap(p);
  }
  const coords = new T.Vector2();
  const pixels = new T.Vector2();
  const start = new T.Vector2();
  function cast(e: PointerEvent) {
    const rect = canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width,
      y = (e.clientY - rect.top) / rect.height;
    pixels.set(x * canvas.width, y * canvas.height);
    camera.updateWorldMatrix(true, false);
    ray.far = camera.far;
    ray.setFromCamera(coords.set(2 * x - 1, 1 - 2 * y), camera);
  }
  const options = { capture: true, signal };
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      if (
        e.altKey ||
        e.button !== 0 ||
        !e.isPrimary ||
        renderer.xr.isPresenting ||
        !controls.enabled
      )
        return;
      cast(e);
      const g = begin(e.pointerId);
      if (!g) return;
      controls.enabled = false;
      canvas.setPointerCapture(e.pointerId);
      start.copy(pixels);
      if (!g.point.movable) return;
      // Use the object's pivot plane, not the hit triangle's depth or ray normal.
      const pivot = g.point.object.getWorldPosition(new T.Vector3());
      const plane = new T.Plane().setFromNormalAndCoplanarPoint(
        camera.getWorldDirection(new T.Vector3()),
        pivot
      );
      const target = new T.Vector3();
      if (!ray.ray.intersectPlane(plane, target)) return;
      const offset = pivot.sub(target);
      g.move = () => {
        if (!g.point.movable || !visible(g.point.object)) return g.cancel();
        if (!g.moved) {
          if (pixels.distanceTo(start) < DRAG_PIXELS) return;
          if (pick(world, ray, true)?.point !== g.point) return g.cancel();
          drag(g);
        }
        if (ray.ray.intersectPlane(plane, target))
          setPosition(g.point, target.add(offset));
      };
    },
    options
  );
  canvas.addEventListener(
    "pointermove",
    (e) => {
      const g = grabs.get(e.pointerId);
      if (!g) return;
      cast(e);
      g.move();
    },
    options
  );
  canvas.addEventListener(
    "pointerup",
    (e) => {
      if (!grabs.has(e.pointerId) || e.button !== 0) return;
      cast(e);
      end(e.pointerId, true, pixels.distanceTo(start) < CLICK_PIXELS);
    },
    options
  );
  const lost = (e: PointerEvent) => end(e.pointerId);
  canvas.addEventListener("pointercancel", lost, options);
  canvas.addEventListener("lostpointercapture", lost, options);
  window.addEventListener("blur", cancel, { signal });
  signal.addEventListener("abort", cancel, { once: true });

  const parentRotation = new T.Quaternion();
  function trackOne(g: Grab, c: T.Group) {
    const o = g.point.object;
    const pivot = o.getWorldPosition(new T.Vector3());
    const grip = c.worldToLocal(pivot.clone());
    const hand = new T.Quaternion(),
      target = new T.Vector3();
    const initial = worldRotation(o);
    const rotation = worldRotation(c).invert().multiply(initial);
    g.move = () => {
      if (!visible(o)) return g.cancel();
      // Keep the initial controller-relative offset, including forward motion.
      c.localToWorld(target.copy(grip));
      worldRotation(c, hand).multiply(rotation);
      if (!g.moved) {
        if (
          target.distanceTo(pivot) < XR_START_METRES &&
          initial.angleTo(hand) < Math.PI / 60
        )
          return;
        if (!g.point.movable) {
          g.action = undefined;
          return;
        }
        drag(g);
      }
      if (!g.point.movable) return g.cancel();
      setPosition(g.point, target);
      o.quaternion
        .copy(hand)
        .premultiply(worldRotation(o.parent!, parentRotation).invert());
    };
  }

  function trackTwo(g: Grab, first: T.Group, second: T.Group) {
    const p = g.point,
      o = p.object;
    const left = first.getWorldPosition(new T.Vector3());
    const right = second.getWorldPosition(new T.Vector3());
    const startDistance = left.distanceTo(right);
    // With coincident controllers there is no usable scale or direction.
    if (startDistance < XR_START_METRES) return false;
    const pivot = o.getWorldPosition(new T.Vector3());
    const scale = o.scale.clone();
    const rotation = worldRotation(o);

    // MRTK ScaleLogic measures controller separation, but RotateLogic and
    // UnifiedMoveLogic operate on the two attach points. For a remote ray,
    // anchor each hand at pivot depth so scaling doesn't push the object away.
    const a = new T.Vector3(0, 0, first.worldToLocal(pivot.clone()).z);
    const b = new T.Vector3(0, 0, second.worldToLocal(pivot.clone()).z);
    const from = first.localToWorld(a.clone());
    const to = second.localToWorld(b.clone());
    const offset = pivot
      .clone()
      .addScaledVector(from, -0.5)
      .addScaledVector(to, -0.5);
    const initial = new T.Vector3().subVectors(to, from);
    // Two rays may converge on the same point. Use the hand axis throughout
    // that gesture instead of normalizing a vanishing attach vector.
    const useHands = initial.length() < XR_START_METRES;
    if (useHands) initial.subVectors(right, left);
    initial.normalize();
    const axis = new T.Vector3(),
      target = new T.Vector3();
    const delta = new T.Quaternion();
    g.move = () => {
      if (!p.movable || !visible(o)) return g.cancel();
      first.getWorldPosition(left);
      second.getWorldPosition(right);
      const distance = left.distanceTo(right);
      if (distance < XR_START_METRES) return;
      const ratio = p.scalable ? distance / startDistance : 1;
      first.localToWorld(from.copy(a));
      second.localToWorld(to.copy(b));
      if (useHands) axis.subVectors(right, left);
      else axis.subVectors(to, from);
      if (axis.length() >= XR_START_METRES)
        delta.setFromUnitVectors(initial, axis.normalize());
      target
        .copy(offset)
        .multiplyScalar(ratio)
        .applyQuaternion(delta)
        .addScaledVector(from, 0.5)
        .addScaledVector(to, 0.5);
      if (!g.moved) {
        if (
          target.distanceTo(pivot) < XR_START_METRES &&
          Math.abs(delta.w) > Math.cos(Math.PI / 120) &&
          (!p.scalable || Math.abs(distance - startDistance) < XR_START_METRES)
        )
          return;
        drag(g);
      }
      if (p.scalable) o.scale.copy(scale).multiplyScalar(ratio);
      o.quaternion
        .copy(delta)
        .multiply(rotation)
        .premultiply(worldRotation(o.parent!, parentRotation).invert());
      setPosition(p, target);
    };
    return true;
  }

  const controllers = [
    renderer.xr.getController(0),
    renderer.xr.getController(1),
  ];
  for (const c of controllers) {
    const press = () => {
      if (grabs.has(c)) return;
      // Commit any pending single-hand pose before a second ray picks it.
      for (const [id, held] of grabs) if (typeof id !== "number") held.move();
      c.updateWorldMatrix(true, false);
      ray.far = camera.far;
      ray.setFromXRController(c);
      const g = begin(c);
      if (g) trackOne(g, c);
    };
    const finish = () => {
      const g = grabs.get(c);
      g?.move();
      end(c, true, !g?.moved);
    };
    const disconnect = () => end(c);
    c.addEventListener("selectstart", press);
    c.addEventListener("selectend", finish);
    c.addEventListener("disconnected", disconnect);
    c.add(
      new T.Line(
        new T.BufferGeometry().setFromPoints([
          new T.Vector3(),
          new T.Vector3(0, 0, -4),
        ]),
        new T.LineBasicMaterial({ color: 0x79e9ff })
      )
    );
    signal.addEventListener(
      "abort",
      () => {
        c.removeEventListener("selectstart", press);
        c.removeEventListener("selectend", finish);
        c.removeEventListener("disconnected", disconnect);
      },
      { once: true }
    );
  }
  return {
    controllers,
    overlay,
    cancel,
    update(dt: number) {
      for (const [id, g] of grabs) {
        if (id === g.second) continue;
        if (!visible(g.point.object)) {
          g.cancel();
          continue;
        }
        if (typeof id !== "number") g.move();
        g.hint?.update();
      }
      collide(dt);
      for (const [point, snap] of snaps)
        if (!visible(point.object) || !point.movable || snap(dt))
          cancelSnap(point);
    },
  };
}
