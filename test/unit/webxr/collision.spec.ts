import { BoxGeometry, Group, Mesh, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import {
  collisionStep,
  createTriggerMatcher,
  hasCollider,
  localColliderBounds,
} from "@/webxr/collision";
import { createWorld, type Point } from "@/webxr/scene";
import type { UnityPreviewPayload } from "@/utils/unityPreviewPayload";
import motion from "../../fixtures/webxr/motion.json";

function fixture() {
  const world = createWorld(
    structuredClone(motion) as UnityPreviewPayload,
    (m) => {
      throw Error(m);
    }
  );
  const points = [...world.targets.values()];
  const a = points.find((p) => p.triggers.length)!;
  const b = points.find((p) => p.movable)!;
  const child = points.find((p) => p.object.parent === b.object)!;
  const post = vi.fn();
  const start = () => collisionStep(world, post);
  return { world, a, b, child, start, post };
}

describe("TriggerEffect contact geometry", () => {
  it("counts unit box contacts in the shared WebGL fixture even when the labels do not overlap", () => {
    const { a, b, start, post } = fixture();
    const step = start();
    const home = b.object.position.x;
    for (const offset of [0, 0.152, 0]) {
      b.object.position.x = home + offset;
      step();
    }
    expect(post).not.toHaveBeenCalled();
    for (const offset of [0.597, 0.597, 0, 0.632]) {
      b.object.position.x = home + offset;
      step();
    }
    expect(post.mock.calls).toEqual([
      [a.triggers[0].action],
      [a.triggers[0].action],
    ]);
  });

  it("rejects overlapping world AABBs for separated parallel rods under a mirrored, nonuniform parent", () => {
    const { world, a, b, start, post } = fixture();
    world.root.scale.set(-2, 0.5, 3);
    for (const p of [a, b]) {
      p.object.rotation.z = Math.PI / 4;
      p.object.scale.set(4, 0.1, 0.1);
    }
    a.object.position.set(0, 0, 0);
    b.object.position.set(0, 0.3, 0);
    const step = start();
    step();
    expect(post).not.toHaveBeenCalled();
    b.object.position.y = 0.1;
    step();
    expect(post).toHaveBeenCalledOnce();
  });

  it("separates skew rods on an edge cross product when every face projection overlaps", () => {
    const { a, b, start, post } = fixture();
    for (const p of [a, b]) p.object.scale.set(3, 0.3, 0.3);
    a.object.position.set(0, 0, 0);
    b.object.rotation.set(0, Math.PI / 4, Math.PI / 4);
    b.object.position.set(0, 0.25, 0.5);
    const step = start();
    step();
    expect(post).not.toHaveBeenCalled();
    b.object.position.set(0, 0, 0);
    step();
    expect(post).toHaveBeenCalledOnce();
  });

  it("clears an existing pair while an ancestor is inactive or the target has zero scale", () => {
    const { world, a, b, start, post } = fixture();
    const parent = new Group();
    world.root.add(parent);
    parent.add(b.object);
    b.object.position.copy(a.object.position);
    const step = start();
    step();
    parent.visible = false;
    step();
    parent.visible = true;
    step();
    parent.scale.x = 0;
    step();
    parent.scale.x = 1;
    step();
    expect(post).toHaveBeenCalledTimes(3);
  });

  it("uses late asset bounds without swallowing nested points, hidden meshes or tooltips", () => {
    const { world, a, b, child, start, post } = fixture();
    b.kind = "polygen";
    b.data.resource = 5;
    world.resources.set("5", { info: "bad metadata" });
    const step = start();
    step();
    const large = () => new Mesh(new BoxGeometry(20, 20, 20));
    child.object.add(large());
    b.tooltip = large();
    const hidden = large();
    hidden.visible = false;
    b.object.add(hidden, b.tooltip);
    expect(localColliderBounds(b, world)).toBeUndefined();
    const group = new Group();
    group.position.x = 0.2;
    group.add(new Mesh(new BoxGeometry(0.4, 0.5, 0.1)));
    b.object.add(group);
    step();
    expect(post).not.toHaveBeenCalled();
    b.object.position.copy(a.object.position);
    step();
    expect(post).toHaveBeenCalledOnce();
  });

  it.each(["polygen", "voxel"])(
    "uses resource center and size before applying a mirrored %s transform",
    (kind) => {
      const { world, a, b, start, post } = fixture();
      b.kind = kind;
      b.data.resource = 3;
      const metadata = {
        size: { x: 0.4, y: 1, z: 0.5 },
        center: { x: -1, y: 0, z: 0 },
      };
      world.resources.set("3", {
        info: kind === "polygen" ? JSON.stringify(metadata) : metadata,
      });
      a.object.position.set(0, 0, 0);
      b.object.position.set(-2, 0, 0);
      b.object.scale.x = 2;
      const step = start();
      step();
      expect(post).not.toHaveBeenCalled();
      b.object.scale.x = -2;
      step();
      expect(post).toHaveBeenCalledOnce();
    }
  );

  it("uses picture width, pixel aspect ratio and Unity's physical depth", () => {
    const { world, b } = fixture();
    b.kind = "picture";
    b.data = { resource: 8, width: 3 };
    world.resources.set("8", { info: { size: { x: 1440, y: 960 } } });
    expect(localColliderBounds(b, world)?.getSize(new Vector3())).toEqual(
      new Vector3(3, 2, 0.125)
    );
  });
});

describe("TriggerEffect registration and stepping", () => {
  it("distinguishes unset, dangling and collider-less targets without matching by proximity", () => {
    const { world, a, b, child, start, post } = fixture();
    child.kind = "voxel";
    child.rotate = { speed: new Vector3(0, 1, 0), isRotating: true };
    b.object.position.copy(a.object.position);
    const match = createTriggerMatcher(world);
    for (const [target, status] of [
      ["", "empty"],
      ["missing", "missing"],
      [a.uuid, "missing"],
      [b.uuid + " ", "missing"],
      [child.uuid, "no-collider"],
    ]) {
      a.triggers[0].target = target;
      expect(match(a, target)).toEqual({ status, colliders: [] });
      start()();
    }
    expect(post).not.toHaveBeenCalled();
  });

  it("keeps an empty trigger as a collider for another trigger without emitting its own action", () => {
    const { world, a, b, start, post } = fixture();
    a.triggers[0].target = "";
    const action = { index: b.index, uuid: "incoming" };
    b.triggers.push({ target: a.uuid, action });
    b.object.position.copy(a.object.position);
    const match = createTriggerMatcher(world);
    expect(match(b, a.uuid)).toEqual({ status: "matched", colliders: [a] });
    start()();
    expect(post.mock.calls).toEqual([[action]]);
  });

  it("allows another instance of the source UUID and excludes passive copies", () => {
    const { world, a, child, start, post } = fixture();
    const addCopy = (p: Point, index: string) => {
      const object = a.object.clone(false);
      const copy = { ...p, index, object, uuid: a.uuid };
      world.root.add(object);
      world.targets.set(object, copy);
      return copy;
    };
    addCopy(child, "passive");
    const active = addCopy(a, "active");
    active.triggers = [{ ...a.triggers[0], target: "" }];
    a.triggers[0].target = a.uuid;
    const match = createTriggerMatcher(world);
    expect(match(a, a.uuid).colliders).toEqual([active]);
    start()();
    expect(post.mock.calls).toEqual([[a.triggers[0].action]]);
  });

  it("ignores an unregistered child even when its mesh overlaps and keeps a disabled grab collider", () => {
    const { world, a, b, child, start, post } = fixture();
    b.object.position.copy(a.object.position);
    child.object.add(new Mesh(new BoxGeometry()));
    a.triggers[0].target = child.uuid;
    expect(hasCollider(child)).toBe(false);
    expect(localColliderBounds(child, world)).toBeUndefined();
    start()();
    expect(post).not.toHaveBeenCalled();
    b.movable = false;
    a.triggers[0].target = b.uuid;
    start()();
    expect(post).toHaveBeenCalledOnce();
  });

  it("deduplicates registrations per trigger and per target and ignores self and empty ids", () => {
    const { a, b, start, post } = fixture();
    const first = a.triggers[0],
      second = { ...first.action, uuid: "second" };
    a.triggers.push(
      { ...first },
      { target: b.uuid, action: second },
      { target: a.uuid, action: { ...second, uuid: "self" } },
      { target: "", action: second }
    );
    b.object.position.copy(a.object.position);
    const step = start();
    step();
    step();
    expect(post.mock.calls).toEqual([[first.action], [second]]);
  });

  it("tracks two physical copies of the same target UUID independently", () => {
    const { world, a, b, start, post } = fixture();
    b.object.position.copy(a.object.position);
    const copy: Point = { ...b, index: "other", object: b.object.clone(false) };
    world.root.add(copy.object);
    world.targets.set(copy.object, copy);
    const step = start();
    step();
    expect(post).toHaveBeenCalledTimes(2);
    copy.object.position.x += 4;
    step();
    copy.object.position.copy(a.object.position);
    step();
    expect(post).toHaveBeenCalledTimes(3);
  });

  it("samples every 0.0167 s, carries the remainder and posts once per entry", () => {
    const { a, b, start, post } = fixture();
    b.object.position.copy(a.object.position);
    const step = start();
    for (const dt of [0, -1, NaN, Infinity, 0.0166]) step(dt);
    expect(post).not.toHaveBeenCalled();
    step(0.0011);
    expect(post).toHaveBeenCalledOnce();
    b.object.position.x += 3;
    step(0.0158);
    b.object.position.copy(a.object.position);
    step(0.016);
    expect(post).toHaveBeenCalledOnce();
    step(0.001);
    step(0.5);
    expect(post).toHaveBeenCalledTimes(2);
  });
});

describe("compound trigger bodies (locked Unity WebGL)", () => {
  function compound() {
    const f = fixture();
    const { a, b, child } = f;
    a.object.add(child.object);
    child.action = { index: child.index, uuid: "click" };
    child.object.position.set(5, 0, 0);
    b.object.position.copy(a.object.position);
    b.object.position.x += 5;
    return f;
  }

  it("does not collide with a child sharing its Rigidbody", () => {
    const { a, child, world, start, post } = compound();
    child.object.position.set(0, 0, 0);
    a.triggers[0].target = child.uuid;
    expect(createTriggerMatcher(world)(a, child.uuid)).toEqual({
      status: "same-body",
      colliders: [],
    });
    start()();
    expect(post).not.toHaveBeenCalled();
    // A moved child has a separate Rigidbody even when grab is disabled.
    child.movable = false;
    start()();
    expect(post.mock.calls).toEqual([[a.triggers[0].action]]);
  });

  it("posts to a parent when its action-only child hits a moved box, once per entering shape", () => {
    const { a, child, b, start, post } = compound();
    const step = start();
    step();
    step();
    expect(post.mock.calls).toEqual([[a.triggers[0].action]]);
    child.object.visible = false;
    step();
    child.object.visible = true;
    step();
    expect(post).toHaveBeenCalledTimes(2);
    // Leave and enter both boxes together at the parent's center.
    b.object.position.x += 2;
    step();
    child.object.position.x = 0;
    b.object.position.copy(a.object.position);
    step();
    expect(post).toHaveBeenCalledTimes(4);
  });

  it("keeps the child UUID for the opposite trigger and ignores two action-only boxes", () => {
    const { a, child, b, start, post } = compound();
    b.movable = undefined;
    b.action = { index: b.index, uuid: "other-click" };
    start()();
    expect(post).not.toHaveBeenCalled();
    const incoming = { index: b.index, uuid: "incoming" };
    b.triggers.push({ target: child.uuid, action: incoming });
    start()();
    expect(post).toHaveBeenCalledTimes(2);
    expect(post).toHaveBeenCalledWith(incoming);
    expect(post).toHaveBeenCalledWith(a.triggers[0].action);
  });

  it("stops at an intervening moved body even across ordinary groups", () => {
    const { world, b, a, child, start, post } = compound();
    const group = new Group();
    a.object.add(group);
    group.add(child.object);
    start()();
    expect(post).toHaveBeenCalledOnce();
    const moving = { ...b, uuid: "middle", object: group };
    world.targets.set(group, moving);
    start()();
    expect(post).toHaveBeenCalledOnce();
  });

  it("uses first handler registration order when a handler is extended to a second target", () => {
    const { a, b, start, post } = fixture();
    const first = a.triggers[0].action;
    const second = { ...first, uuid: "second" };
    a.triggers = [
      { action: first, target: "" },
      { action: second, target: b.uuid },
      { action: first, target: b.uuid },
      { action: second, target: b.uuid },
    ];
    b.object.position.copy(a.object.position);
    start()();
    expect(post.mock.calls).toEqual([[first], [second]]);
  });
});
