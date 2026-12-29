import * as T from "three";
import { describe, expect, it, vi } from "vitest";
import { magneticHint, snapBack } from "@/webxr/magnet";
import type { Point, World } from "@/webxr/scene";

function fixture(kind = "native") {
  const root = new T.Group(),
    parent = new T.Group(),
    overlay = new T.Group();
  root.add(parent);
  const object = new T.Group();
  parent.add(object);
  const target = object.clone(false);
  const action = { index: "instance", uuid: "moved", parameter: "snap" };
  const point: Point = {
    object,
    kind,
    index: action.index,
    uuid: "source",
    data: {},
    triggers: [],
    magnet: { target, action },
  };
  const world: World = {
    root,
    targets: new Map([[object, point]]),
    instances: new Map(),
    scripts: [],
    resources: new Map(),
  };
  return {
    world,
    overlay,
    root,
    parent,
    object,
    point,
    target,
    action,
    post: vi.fn(),
  };
}

const worldPosition = (obj: T.Object3D) =>
  obj.getWorldPosition(new T.Vector3());
const worldScale = (obj: T.Object3D) => obj.getWorldScale(new T.Vector3());
function near(a: T.Vector3, b: T.Vector3) {
  expect(a.distanceTo(b)).toBeLessThan(1e-6);
}

describe("Magnetic.appeal and TweenTransformData", () => {
  it("tests strict world distance, including rotation and parent scale", () => {
    const { point, parent, object, post } = fixture();
    parent.position.set(-2, 1, 3);
    parent.scale.set(2, 1, 0.5);
    parent.rotation.z = 0.9;
    object.position.x = 0.1;
    expect(snapBack(point, post)).toBeUndefined();
    object.position.x = 0.099;
    expect(snapBack(point, post)).toBeTypeOf("function");
    object.position.set(0, 0, 0.39);
    expect(snapBack(point, post)).toBeTypeOf("function");
    expect(post).not.toHaveBeenCalled();
  });
  it("uses the release-time world poses while the parent moves, turns and scales", () => {
    const { root, point, object, target, parent, post, action } = fixture();
    root.position.set(4, 2, 3);
    root.rotation.set(0.5, -0.1, 0.7);
    parent.position.set(0, 1, -2);
    parent.rotation.y = Math.PI / 2;
    parent.scale.set(1.2, 0.8, 1.4);
    object.position.set(0.7, 0.3, 0.2);
    object.rotation.y = 0.6;
    object.scale.set(0.25, 1, 1.1);
    target.position.set(0.75, 0.4, 0.21);
    target.rotation.set(0.1, 0.8, 0.6);
    target.scale.set(0.6, 0.3, 1.2);
    const anchor = target.clone(false);
    parent.add(anchor);
    const start = worldPosition(object),
      end = worldPosition(anchor);
    const a = worldScale(object),
      b = worldScale(anchor);
    const rotation = root.quaternion
      .clone()
      .multiply(parent.quaternion)
      .multiply(anchor.quaternion);
    const tick = snapBack(point, post)!;
    parent.position.set(2, -3, 4);
    parent.rotation.set(0.8, 0.1, 0.7);
    parent.scale.set(2, 0.6, 3);
    expect(tick(0.015)).toBe(false);
    near(worldPosition(object), start.lerp(end, 0.5));
    near(worldScale(object), a.lerp(b, 0.5));
    expect(post).not.toHaveBeenCalled();
    parent.rotation.y += 0.45;
    expect(tick(0.015)).toBe(true);
    near(worldPosition(object), end);
    near(worldScale(object), b);
    const final = root.quaternion
      .clone()
      .multiply(parent.quaternion)
      .multiply(object.quaternion);
    expect(Math.abs(final.dot(rotation))).toBeCloseTo(1);
    expect(tick(0.1)).toBe(true);
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith(action);
  });
  it("uses normalized linear interpolation on the shortest quaternion arc", () => {
    const { object, point, target, post } = fixture();
    target.rotation.y = Math.PI * 1.25;
    const { w, y } = target.quaternion;
    const q = new T.Quaternion(0, -0.25 * y, 0, 0.75 - 0.25 * w).normalize();
    const tick = snapBack(point, post)!;
    tick(0.0075);
    expect(object.quaternion.dot(q)).toBeCloseTo(1, 7);
    tick(0.1);
    expect(object.quaternion.dot(target.quaternion)).toBeCloseTo(-1, 7);
  });
  it("snaps without a callback and cancels cleanly when detached or zero-scaled", () => {
    const { object, point, parent, post } = fixture();
    point.magnet!.action = undefined;
    object.position.x = 0.18;
    snapBack(point, post)!(0.03);
    expect(object.position.x).toBe(0);
    const detached = snapBack(point, post)!;
    object.removeFromParent();
    expect(detached(0.03)).toBe(true);
    parent.add(object);
    const invalid = snapBack(point, post)!;
    parent.scale.y = 0;
    expect(invalid(0.01)).toBe(true);
    expect(object.position.toArray().every(Number.isFinite)).toBe(true);
    expect(post).not.toHaveBeenCalled();
  });
});

describe("magnet preview", () => {
  it.each(["picture", "text", "video"])(
    "shows %s in its parent's original location only within the snap radius",
    (kind) => {
      const { object, point, target, world, overlay, parent } = fixture(kind);
      const map = new T.Texture();
      const mesh = new T.Mesh(
        new T.PlaneGeometry(),
        new T.MeshBasicMaterial({ map })
      );
      object.add(mesh);
      parent.scale.x = 2;
      target.position.x = 1;
      target.rotation.y = 0.5;
      object.position.x = 0.9;
      const hint = magneticHint(point, world, overlay)!;
      const ghost = overlay.children[0];
      expect(ghost.visible).toBe(false);
      object.position.x = 0.91;
      parent.position.set(0.5, 0.7, 0.8);
      hint.update();
      expect(ghost.visible).toBe(true);
      near(worldPosition(ghost), new T.Vector3(2.5, 0.7, 0.8));
      const visual = ghost.children[0] as T.Mesh<
        T.PlaneGeometry,
        T.MeshBasicMaterial
      >;
      expect(visual.material).toMatchObject({
        transparent: true,
        opacity: 0.6,
        depthWrite: false,
        map,
      });
      expect(visual.material).not.toBe(mesh.material);
      expect(visual.geometry).toBe(mesh.geometry);
      const geometry = vi.spyOn(mesh.geometry, "dispose");
      const material = vi.spyOn(mesh.material, "dispose");
      const texture = vi.spyOn(map, "dispose");
      const glass = vi.spyOn(visual.material, "dispose");
      object.position.x = 0;
      hint.update();
      expect(ghost.visible).toBe(false);
      hint.dispose();
      hint.dispose();
      hint.update();
      expect(overlay.children).toHaveLength(0);
      expect(glass).toHaveBeenCalledTimes(1);
      for (const shared of [geometry, material, texture])
        expect(shared).not.toHaveBeenCalled();
    }
  );
  it("omits nested points and tooltip objects and leaves live model materials untouched", () => {
    const { object, point, world, overlay } = fixture("polygen");
    const asset = new T.Group(),
      child = new T.Group();
    const mesh = new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial());
    asset.add(mesh);
    child.add(mesh.clone());
    point.tooltip = mesh.clone();
    world.targets.set(child, { ...point, object: child, uuid: "child" });
    object.add(asset, child, point.tooltip);
    const hint = magneticHint(point, world, overlay)!;
    const ghost = overlay.children[0];
    expect(ghost.children).toHaveLength(1);
    const copy = ghost.children[0].children[0] as T.Mesh;
    expect(copy.material).toMatchObject({
      transparent: true,
      depthWrite: false,
    });
    expect(mesh.material.transparent).toBe(false);
    expect(world.targets.has(ghost)).toBe(false);
    hint.dispose();
  });
  it("creates no preview for nonmagnetic nodes", () => {
    const { point, world, overlay } = fixture();
    point.magnet = undefined;
    expect(magneticHint(point, world, overlay)).toBeUndefined();
    expect(overlay.children).toHaveLength(0);
  });
});
