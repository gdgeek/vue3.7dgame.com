import * as T from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { connectInput } from "@/webxr/input";
import type { Point, World } from "@/webxr/scene";

const aborters: AbortController[] = [];
afterEach(() => aborters.splice(0).forEach((a) => a.abort()));
const pixel = (6 * Math.tan(Math.PI / 6)) / 600;

function fixture(dpr = 1) {
  const canvas = document.createElement("canvas");
  canvas.width = 1000 * dpr;
  canvas.height = 600 * dpr;
  canvas.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: 1000, height: 600 }) as DOMRect;
  const captured = new Set<number>();
  canvas.setPointerCapture = (id) => {
    captured.add(id);
  };
  canvas.hasPointerCapture = (id) => captured.has(id);
  canvas.releasePointerCapture = (id) => {
    captured.delete(id);
  };
  const controllers = [new T.Group(), new T.Group()];
  const renderer = {
    domElement: canvas,
    xr: { isPresenting: false, getController: (i: number) => controllers[i] },
  } as unknown as T.WebGLRenderer;
  const controls = { enabled: true } as OrbitControls;
  const camera = new T.PerspectiveCamera(60, 5 / 3, 0.01, 100);
  camera.position.set(0, 0, 3);
  const root = new T.Group();
  const object = new T.Group();
  root.add(object);
  const action = { index: "i", uuid: "click" };
  const moved = { index: "i", uuid: "snap" };
  const point: Point = {
    index: "i",
    uuid: "p",
    object,
    action,
    movable: true,
    triggers: [],
    data: {},
    kind: "point",
  };
  const world: World = {
    root,
    scripts: [],
    resources: new Map(),
    instances: new Map(),
    targets: new Map([[object, point]]),
  };
  const post = vi.fn();
  const aborter = new AbortController();
  aborters.push(aborter);
  const input = connectInput(
    world,
    renderer,
    camera,
    controls,
    post,
    aborter.signal
  );
  const pointer = (kind: string, x = 0, y = 0, altKey = false) => {
    const event = new MouseEvent(kind, {
      clientX: 500 + x,
      clientY: 300 + y,
      button: 0,
      altKey,
    });
    Object.assign(event, { pointerId: 1, isPrimary: true });
    canvas.dispatchEvent(event);
  };
  const magnet = () => {
    point.magnet = { target: object.clone(false), action: moved };
  };
  const drag = (x: number) => {
    pointer("pointerdown");
    pointer("pointermove", x);
    pointer("pointerup", x);
  };
  const controller = controllers[0];
  controller.position.z = 3;
  const press = () =>
    input.controllers[0].dispatchEvent({
      type: "selectstart",
      data: {} as XRInputSource,
    });
  const release = () =>
    input.controllers[0].dispatchEvent({
      type: "selectend",
      data: {} as XRInputSource,
    });
  return {
    canvas,
    camera,
    controls,
    aborter,
    captured,
    input,
    world,
    object,
    point,
    post,
    action,
    moved,
    magnet,
    pointer,
    drag,
    controller,
    press,
    release,
  };
}

describe("WebPreviewBootstrap mouse bridge", () => {
  it.each([
    [5, 1],
    [6, 0],
    [9, 0],
  ])("treats %i pixels as a click or the dead band", (distance, count) => {
    const { drag, object, post, controls, captured } = fixture();
    drag(distance);
    expect(post).toHaveBeenCalledTimes(count);
    expect(object.position.x).toBe(0);
    expect(controls.enabled).toBe(true);
    expect(captured.size).toBe(0);
  });
  it("starts at ten drawing buffer pixels, including on high-DPI screens", () => {
    const { drag, object, post } = fixture(2);
    drag(5);
    expect(object.position.x).toBeCloseTo(pixel * 5);
    expect(post).not.toHaveBeenCalled();
  });
  it("cancels if the pointer leaves the original collider before crossing the drag threshold", () => {
    const { pointer, object, controls, post } = fixture();
    pointer("pointerdown");
    expect(controls.enabled).toBe(false);
    pointer("pointermove", 180);
    pointer("pointerup", 1);
    expect(object.position.x).toBe(0);
    expect(post).not.toHaveBeenCalled();
    expect(controls.enabled).toBe(true);
  });
  it("moves about the pivot, retaining the grab offset at the screen edge", () => {
    const { object, pointer, world } = fixture();
    world.root.rotation.y = 0.25;
    world.root.scale.set(2, 1, 1.2);
    pointer("pointerdown", 40);
    pointer("pointermove", 54);
    pointer("pointermove", 260, 20);
    pointer("pointerup", 260, 20);
    const pos = object.getWorldPosition(new T.Vector3());
    expect(pos.x).toBeCloseTo(220 * pixel);
    expect(pos.y).toBeCloseTo(-20 * pixel);
    expect(pos.z).toBeCloseTo(0);
  });
  it("clamps enabled limits relative to the initial local pose across grabs", () => {
    const { point, object, world, pointer } = fixture();
    world.root.position.x = -2;
    object.position.x = 2;
    point.dragOrigin = object.position.clone();
    point.limit = { x: { enable: true, min: -0.08, max: 0.08 } };
    for (let n = 0; n < 2; n++) {
      pointer("pointerdown");
      pointer("pointermove", 17);
      pointer("pointerup", 17);
      expect(object.position.x).toBeCloseTo(2.08);
    }
  });
  it("resolves an action on a child independently from its movable parent", () => {
    const { point, object, world, post, drag } = fixture();
    const child = new T.Group();
    child.position.z = 0.8;
    object.add(child);
    const childAction = { index: "i", uuid: "child" };
    world.targets.set(child, {
      ...point,
      object: child,
      uuid: "child",
      movable: undefined,
      action: childAction,
    });
    drag(2);
    expect(post).toHaveBeenCalledWith(childAction);
    drag(20);
    expect(object.position.x).toBeCloseTo(20 * pixel);
    expect(child.position.x).toEqual(0);
  });
  it("stops at a foreground collider but ignores a disabled surface and the unused part of a media proxy", () => {
    const { point, world, drag, post, action } = fixture();
    const front = new T.Group();
    front.position.z = 1;
    world.root.add(front);
    const blocker: Point = {
      ...point,
      uuid: "blocker",
      object: front,
      action: undefined,
      movable: false,
    };
    world.targets.set(front, blocker);
    drag(0);
    expect(post).not.toHaveBeenCalled();
    front.visible = false;
    drag(0);
    expect(post).toHaveBeenCalledWith(action);
    front.visible = true;
    blocker.kind = "text";
    const text = new T.Mesh(new T.PlaneGeometry(0.1, 0.1));
    text.position.x = 0.3;
    front.add(text);
    drag(0);
    expect(post).toHaveBeenCalledTimes(2);
  });
  it("ignores Alt and handles returning to the press position after a real drag", () => {
    const { pointer, post, controls, magnet, input, action, moved } = fixture();
    magnet();
    pointer("pointerdown", 0, 0, true);
    expect(controls.enabled).toBe(true);
    pointer("pointerdown");
    pointer("pointermove", 18);
    pointer("pointermove", 0);
    pointer("pointerup", 0);
    expect(post.mock.calls).toEqual([[action]]);
    input.update(0.03);
    expect(post.mock.calls).toEqual([[action], [moved]]);
  });
  it.each([
    "pointercancel",
    "lostpointercapture",
    "blur",
    "hide",
    "disable",
    "dispose",
  ])("cleans capture and hint on %s without firing Lua", (reason) => {
    const {
      input,
      point,
      object,
      controls,
      magnet,
      post,
      pointer,
      captured,
      aborter,
    } = fixture();
    magnet();
    pointer("pointerdown");
    pointer("pointermove", 16);
    input.update(0.02);
    expect(input.overlay.children).toHaveLength(1);
    if (reason === "blur") window.dispatchEvent(new Event("blur"));
    else if (reason === "dispose") aborter.abort();
    else if (reason === "disable") {
      point.movable = false;
      point.release?.();
    } else if (reason === "hide") {
      object.visible = false;
      input.update(0.02);
    } else pointer(reason);
    pointer("pointerup");
    input.update(0.1);
    expect(post).not.toHaveBeenCalled();
    expect(input.overlay.children).toHaveLength(0);
    expect(captured.size).toBe(0);
    expect(controls.enabled).toBe(true);
  });
  it("a script can cancel a pending snap without a stale Moved action", () => {
    const { point, drag, input, post, magnet } = fixture();
    magnet();
    drag(17);
    input.update(0.01);
    point.release?.();
    input.update(0.03);
    expect(post).not.toHaveBeenCalled();
  });
});
describe("tracked controller motion", () => {
  it("retains depth and rotation at grab distance and cancels on disconnect", () => {
    const { controller, press, input, object, post, magnet } = fixture();
    magnet();
    press();
    controller.position.z -= 0.12;
    controller.rotation.z = 0.35;
    input.update(0.02);
    expect(object.position.z).toBeCloseTo(-0.12);
    expect(object.rotation.z).toBeCloseTo(0.35);
    input.controllers[0].dispatchEvent({
      type: "disconnected",
      data: {} as XRInputSource,
    });
    input.update(0.1);
    expect(post).not.toHaveBeenCalled();
    expect(input.overlay.children).toHaveLength(0);
  });
  it("snaps after a near controller release exactly once", () => {
    const { controller, press, release, input, object, post, moved, magnet } =
      fixture();
    magnet();
    press();
    controller.position.x = 0.15;
    release();
    expect(object.position.x).toBeCloseTo(0.15);
    input.update(0.01);
    expect(post).not.toHaveBeenCalled();
    input.update(0.03);
    input.update(0.1);
    expect(object.position.x).toBeCloseTo(0);
    expect(post.mock.calls).toEqual([[moved]]);
  });
});

function hands(scalable = true) {
  const f = fixture();
  const [left, right] = f.input.controllers;
  f.point.scalable = scalable;
  left.position.set(-0.2, 0, 3);
  right.position.set(0.2, 0, 3);
  const select = (
    i: number,
    type: "selectstart" | "selectend" | "disconnected"
  ) =>
    f.input.controllers[i].dispatchEvent({ type, data: {} as XRInputSource });
  const grab = () => {
    select(0, "selectstart");
    select(1, "selectstart");
  };
  const tick = () => f.input.update(0.05);
  return { ...f, left, right, select, grab, tick };
}

describe("MRTK multiple selection", () => {
  it.each([true, false])(
    "rotates the grab offset about the remote midpoint with scalable=%s",
    (enabled) => {
      const { left, right, grab, tick, object, post } = hands(enabled);
      object.position.x = 0.05;
      object.scale.set(1, 2, -1);
      object.rotation.x = 0.25;
      const start = object.quaternion.clone();
      grab();
      left.position.set(0.1, -0.5, 2.8);
      right.position.set(0.1, 0.3, 2.8);
      tick();
      tick();
      const ratio = enabled ? 2 : 1;
      expect(object.scale.toArray()).toEqual([ratio, 2 * ratio, -ratio]);
      expect(object.position.x).toBeCloseTo(0.1);
      expect(object.position.y).toBeCloseTo(-0.1 + 0.05 * ratio);
      expect(object.position.z).toBeCloseTo(-0.2);
      const rotation = new T.Quaternion().setFromAxisAngle(
        new T.Vector3(0, 0, 1),
        Math.PI / 2
      );
      expect(object.quaternion.angleTo(rotation.multiply(start))).toBeCloseTo(
        0
      );
      expect(post).not.toHaveBeenCalled();
    }
  );

  it.each([0, 1])(
    "rebases after releasing controller %i and snaps only on the last release",
    (first) => {
      const {
        left,
        right,
        input,
        magnet,
        select,
        tick,
        point,
        object,
        post,
        moved,
      } = hands();
      magnet();
      select(0, "selectstart");
      left.position.x += 0.05;
      tick();
      right.position.x += 0.05;
      select(1, "selectstart");
      left.position.set(0.05, -0.3, 3);
      right.position.set(0.05, 0.3, 3);
      // The release may arrive before the next render frame.
      select(first, "selectend");
      tick();
      expect(object.position.x).toBeCloseTo(0.05);
      expect(object.rotation.z).toBeCloseTo(Math.PI / 2);
      expect(object.scale.x).toBeCloseTo(1.5);
      expect(input.overlay.children).toHaveLength(1);
      expect(post).not.toHaveBeenCalled();
      const remaining = 1 - first;
      input.controllers[remaining].position.x += 0.08;
      tick();
      expect(object.position.x).toBeCloseTo(0.13);
      expect(object.scale.x).toBeCloseTo(1.5);
      select(remaining, "selectend");
      expect(input.overlay.children).toHaveLength(0);
      expect(post).not.toHaveBeenCalled();
      tick();
      tick();
      expect(point.release).toBeUndefined();
      expect(object.scale.x).toBeCloseTo(1);
      expect(object.position.x).toBeCloseTo(0);
      expect(object.rotation.z).toBeCloseTo(0);
      expect(post.mock.calls).toEqual([[moved]]);
    }
  );

  it("uses local limits and keeps rotation continuous under a scaled parent", () => {
    const { world, object, point, left, right, grab, select, tick } = hands();
    world.root.scale.set(2, 1, 0.7);
    world.root.rotation.z = Math.PI / 2;
    object.rotation.y = 0.5;
    const before = object.quaternion.clone();
    point.limit = { x: { enable: true, min: -0.03, max: 0.03 } };
    grab();
    left.position.y += 0.4;
    right.position.y += 0.4;
    tick();
    expect(object.position.x).toBeCloseTo(0.03);
    select(0, "selectend");
    tick();
    expect(object.position.x).toBeCloseTo(0.03);
    expect(object.quaternion.angleTo(before)).toBeCloseTo(0);
    point.release?.();
    expect(point.release).toBeUndefined();
  });

  it("holds the last valid pose when hands meet and recovers on separation", () => {
    const { left, right, object, grab, tick } = hands();
    grab();
    left.position.x = right.position.x = 0;
    tick();
    expect(object.scale.x).toBe(1);
    left.position.x = 0.3;
    right.position.x = -0.3;
    tick();
    expect(object.scale.x).toBeCloseTo(1.5);
    expect(object.position.length()).toBeCloseTo(0);
    expect(
      new T.Vector3(1, 0, 0).applyQuaternion(object.quaternion).x
    ).toBeCloseTo(-1);
  });

  it("uses the physical hand axis when both rays initially converge", () => {
    const { left, right, object, grab, tick } = hands();
    for (const hand of [left, right])
      hand.rotation.y = Math.atan2(hand.position.x, hand.position.z);
    grab();
    // Rotate both controllers and rays around the selected point.
    const turn = new T.Quaternion().setFromAxisAngle(
      new T.Vector3(0, 0, 1),
      Math.PI / 2
    );
    for (const hand of [left, right]) {
      hand.position.applyQuaternion(turn);
      hand.quaternion.premultiply(turn);
    }
    tick();
    expect(object.quaternion.angleTo(turn)).toBeCloseTo(0);
    expect(object.position.length()).toBeCloseTo(0);
    expect(object.scale.x).toBeCloseTo(1);
  });

  it("continues a single grab when the other controller has the same pose", () => {
    const { left, right, object, grab, tick, select } = hands();
    right.position.copy(left.position);
    grab();
    left.position.y += 0.1;
    right.position.x += 0.1;
    tick();
    select(1, "selectend");
    expect(object.position.y).toBeCloseTo(0.1);
    expect(object.position.x).toBeCloseTo(0);
    expect(object.scale.x).toBe(1);
  });

  it("does not turn a motionless two-hand selection into a click or snap", () => {
    const { grab, select, post, magnet, tick } = hands();
    magnet();
    grab();
    select(1, "selectend");
    select(0, "selectend");
    tick();
    expect(post).not.toHaveBeenCalled();
  });

  it.each(["cancel", "disconnect", "disable", "hide", "abort"])(
    "releases both controllers and one ghost on %s",
    (reason) => {
      const {
        input,
        world,
        magnet,
        grab,
        left,
        right,
        select,
        tick,
        point,
        object,
        post,
        aborter,
      } = hands();
      magnet();
      grab();
      left.position.x = -0.3;
      right.position.x = 0.3;
      tick();
      expect(input.overlay.children).toHaveLength(1);
      if (reason === "cancel") input.cancel();
      if (reason === "disconnect") select(1, "disconnected");
      if (reason === "disable") {
        point.movable = false;
        point.release?.();
      }
      if (reason === "hide") world.root.visible = false;
      if (reason === "abort") aborter.abort();
      tick();
      expect(input.overlay.children).toHaveLength(0);
      expect(point.release).toBeUndefined();
      right.position.x = 1;
      left.position.x = -1;
      select(0, "selectend");
      select(1, "selectend");
      tick();
      expect(post).not.toHaveBeenCalled();
      expect(object.scale.x).toBeCloseTo(1.5);
    }
  );

  it("does not join through an occluder or transfer the first controller's grab", () => {
    const { grab, tick, world, point, object, left, right } = hands();
    const blocker = new T.Group();
    blocker.position.set(0.2, 0, 1);
    blocker.scale.setScalar(0.1);
    world.root.add(blocker);
    world.targets.set(blocker, {
      ...point,
      object: blocker,
      uuid: "blocker",
      movable: false,
      action: undefined,
    });
    grab();
    left.position.x += 0.1;
    right.position.x += 0.4;
    tick();
    expect(object.position.x).toBeCloseTo(0.1);
    expect(object.scale.x).toBe(1);
  });

  it("keeps simultaneous single-hand grabs on different objects independent", () => {
    const { grab, tick, select, world, point, object, left, right } = hands();
    const other = new T.Group();
    left.position.x = object.position.x = -0.6;
    right.position.x = other.position.x = 0.6;
    world.root.add(other);
    world.targets.set(other, { ...point, object: other, uuid: "other" });
    grab();
    left.position.x -= 0.1;
    right.position.y += 0.1;
    tick();
    select(0, "selectend");
    right.position.y += 0.2;
    tick();
    expect(object.position.x).toBeCloseTo(-0.7);
    expect(other.position.y).toBeCloseTo(0.3);
    expect(object.scale.x).toBe(1);
    expect(other.scale.x).toBe(1);
  });
});

it("uses only visible Candy geometry as an occluder on mouse and controller rays", () => {
  const { drag, press, release, world, post, point, action } = fixture();
  const front = new T.Group();
  front.position.z = 1;
  const candy = new T.Mesh(new T.BoxGeometry(0.1, 0.1, 0.1));
  candy.position.x = 0.25;
  front.add(candy);
  world.root.add(front);
  const touch = { index: "i", uuid: "candy" };
  world.targets.set(front, {
    ...point,
    object: front,
    uuid: "candy",
    kind: "phototype",
    movable: undefined,
    action: touch,
    prefabEffect: { touch: () => true, update: () => {} },
  });
  drag(0);
  press();
  release();
  candy.position.x = 0;
  drag(0);
  press();
  release();
  candy.visible = false;
  drag(0);
  expect(post.mock.calls).toEqual([
    [action],
    [action],
    [touch],
    [touch],
    [action],
  ]);
});
