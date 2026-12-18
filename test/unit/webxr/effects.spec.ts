import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { Effects, type RuntimeNode } from "@/webxr/effects";

const ref = { index: "A", uuid: "box" };
const other = { index: "B", uuid: "box" };

function scene(extra: Partial<RuntimeNode> = {}) {
  const node: RuntimeNode = { object: new THREE.Group(), ...extra };
  const target = { object: new THREE.Group() };
  const report = vi.fn();
  const effects = new Effects(({ index, uuid }) => {
    if (uuid !== ref.uuid) return;
    if (index === ref.index) return node;
    if (index === other.index) return target;
  }, report);
  effects.register(node);
  const command = (op: string, ...args: unknown[]) =>
    effects.command({ op, args: [ref, ...args] });
  const task = (op: string, ...args: unknown[]) =>
    effects.task({ op, args: [ref, ...args] });
  return {
    effects,
    command,
    task,
    report,
    node,
    target: target.object,
    object: node.object,
  };
}

// Provide the media clock explicitly. jsdom cannot decode sound or video.
function player(loop = false) {
  const media = document.createElement("video");
  let paused = true;
  Object.defineProperties(media, {
    duration: { value: 4 },
    readyState: { value: 4, writable: true },
    paused: { get: () => paused },
  });
  media.play = vi.fn(async () => {
    paused = false;
  });
  media.pause = vi.fn(() => {
    paused = true;
  });
  media.loop = loop;
  return media;
}

describe("WebXR Unity-compatible single-player effects", () => {
  it("resolves nodes by instance and uuid, releases grabs and reports missing targets", async () => {
    const release = vi.fn(),
      text = vi.fn(),
      tooltip = new THREE.Group();
    const { effects, command, task, report, node, object, target } = scene({
      release,
      text,
      tooltip,
    });
    command("polygen.set_moveable", true);
    expect(node.movable).toBe(true);
    command("polygen.set_movable", false);
    expect(release).toHaveBeenCalledOnce();
    command("point.set_tooltip_visual", false);
    command("text.set_text", "你好");
    expect(text).toHaveBeenCalledWith("你好");
    expect(tooltip.visible).toBe(false);
    expect(object.visible).toBe(true);
    command("point.set_visual", false);
    expect(object.visible).toBe(false);
    expect(target.visible).toBe(true);
    await task("tween.to_object", { index: "C", uuid: ref.uuid });
    expect(report).toHaveBeenCalledWith(expect.stringContaining("C/box"));
    effects.dispose();
  });

  it("uses local position, scale and normalized Quaternion.Lerp in TweenTransformData", async () => {
    const release = vi.fn();
    const { task, object, effects } = scene({ release });
    const parent = new THREE.Group();
    parent.position.x = 100;
    parent.add(object);
    const move = task("tween.to_data", {
      position: { x: 8, y: -4, z: 12 },
      rotate: { y: 120 },
      scale: { x: 3, y: 5, z: 9 },
    });
    expect(release).toHaveBeenCalledOnce();
    effects.update(0.25);
    expect(object.position.toArray()).toEqual([2, -1, 3]);
    expect(object.scale.toArray()).toEqual([1.5, 2, 3]);
    const expected = new THREE.Quaternion(
      0,
      Math.sqrt(3) / 8,
      0,
      7 / 8
    ).normalize();
    expect(object.quaternion.angleTo(expected)).toBeCloseTo(0);
    effects.update(0.75);
    await move;
    expect(object.position.x).toBe(8);
    expect(object.quaternion.y).toBeCloseTo(Math.sqrt(3) / 2);
    await task("tween.to_data", { position: { x: 2 } }, 0);
    expect(object.position.x).toBe(2);
    effects.dispose();
  });

  it("tracks live target world transforms across parents and uses Quaternion.Slerp", async () => {
    const { effects, task, object, target } = scene();
    const parent = new THREE.Group();
    parent.scale.setScalar(2);
    parent.position.x = 10;
    parent.add(object);
    target.position.x = 18;
    target.scale.setScalar(6);
    target.rotation.y = (2 * Math.PI) / 3;
    const move = task("tween.to_object", other, 2);
    effects.update(0.5);
    expect(object.position.x).toBeCloseTo(1);
    expect(object.rotation.y).toBeCloseTo(Math.PI / 6);
    expect(object.scale.x).toBeCloseTo(1.5);
    target.position.x = 22;
    effects.update(1.5);
    await move;
    expect(object.position.x).toBeCloseTo(6);
    expect(object.scale.x).toBeCloseTo(3);
    expect(object.quaternion.angleTo(target.quaternion)).toBeCloseTo(0);
    effects.dispose();
  });

  it.each([
    ["LINEAR", 0.25],
    ["EASE_IN", 0.07612047],
    ["EASE_OUT", 0.38268343],
    ["EASE_IN_OUT", 0.14644661],
    ["BOUNCE_IN", 0.02734375],
    ["BOUNCE_OUT", 0.47265625],
    ["BOUNCE_IN_OUT", 0.1171875],
  ] as const)("matches GDGeek.Easing %s at 25%%", async (mode, value) => {
    const { effects, task, object } = scene();
    const move = task("tween.to_data", { position: { x: 1 } }, 1, mode);
    effects.update(0.25);
    expect(object.position.x).toBeCloseTo(value, 6);
    effects.update(0.75);
    await move;
    effects.dispose();
  });

  it("stops rotating when hidden and returns to the initial local orientation in 0.3s", () => {
    const object = new THREE.Group();
    object.rotation.x = 0.7;
    const initial = object.quaternion.clone();
    const { effects, command } = scene({
      object,
      rotate: { speed: { x: 0, y: 90, z: 0 }, isRotating: true },
    });
    command("point.set_visual", false);
    effects.update(1);
    expect(object.quaternion.angleTo(initial)).toBeCloseTo(0);
    command("point.set_visual", true);
    effects.update(1);
    expect(object.quaternion.y).toBeCloseTo(-Math.SQRT1_2 * Math.cos(0.35));
    command("point.set_rotatable", false);
    effects.update(0.15);
    expect(object.quaternion.angleTo(initial)).toBeCloseTo(Math.PI / 4);
    effects.update(0.15);
    expect(object.quaternion.angleTo(initial)).toBeCloseTo(0);
    effects.dispose();
  });

  it("restores shared GLB materials on unhighlight and disposal", () => {
    const material = new THREE.MeshStandardMaterial();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
    const { command, effects } = scene({ object: mesh });
    command("polygen.set_highlight", true, "red");
    expect(mesh.material.emissive.r).toBeGreaterThan(0);
    expect(material.emissive.r).toBe(0);
    const dispose = vi.spyOn(mesh.material, "dispose");
    command("polygen.set_highlight", false);
    expect(dispose).toHaveBeenCalledOnce();
    expect(mesh.material).toBe(material);
    command("polygen.set_highlight", true, "green");
    effects.dispose();
    expect(mesh.material).toBe(material);
  });

  it("loops immediate animations and waits one clip for an animation task", async () => {
    const track = new THREE.NumberKeyframeTrack(".position[x]", [0, 2], [0, 8]);
    const clips = [new THREE.AnimationClip("walk", 2, [track])];
    const { command, task, effects, object } = scene({ clips });
    command("polygen.play_animation", "walk");
    effects.update(2.5);
    expect(object.position.x).toBeCloseTo(2);
    const done = vi.fn();
    const running = task("polygen.play_animation_task", "walk").then(done);
    effects.update(1);
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();
    expect(object.position.x).toBeCloseTo(4);
    effects.update(1);
    await running;
    effects.update(1);
    expect(object.position.x).toBe(0);
    effects.dispose();
  });

  it("waits for a delayed model before counting clip duration", async () => {
    const { effects, task, node, object } = scene();
    const done = vi.fn();
    const running = task("polygen.play_animation_task", "walk").then(done);
    effects.update(4);
    const track = new THREE.NumberKeyframeTrack(".position[x]", [0, 2], [0, 8]);
    node.clips = [new THREE.AnimationClip("walk", 2, [track])];
    effects.update(0.5);
    effects.update(1);
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();
    expect(object.position.x).toBeCloseTo(4);
    effects.update(1);
    await running;
    effects.dispose();
  });

  it("releases a task after the Unity 10s timeout for an unloaded animation", async () => {
    const { task, effects, report } = scene();
    const running = task("polygen.play_animation_task", "walk");
    effects.update(9.5);
    expect(report).not.toHaveBeenCalled();
    effects.update(0.5);
    await running;
    expect(report).toHaveBeenCalledWith(expect.stringContaining("超时"));
    effects.dispose();
  });

  it("fades audio, resumes at pause time and forces a single pass for looping sound tasks", async () => {
    const media = player(true);
    const { command, task, effects } = scene({ media });
    command("sound.auto_play");
    effects.update(0.25);
    expect(media.volume).toBeCloseTo(0.5);
    effects.update(0.25);
    media.currentTime = 2;
    command("sound.auto_play");
    effects.update(0.5);
    expect(media.paused).toBe(true);
    expect(media.volume).toBe(0);
    const running = task("sound.play_task");
    expect(media.loop).toBe(false);
    expect(media.currentTime).toBe(2);
    effects.update(1.9);
    expect(media.paused).toBe(false);
    effects.update(0.1);
    await running;
    expect(media.paused).toBe(true);
    expect(media.currentTime).toBe(0);
    expect(media.loop).toBe(true);
    effects.dispose();
  });

  it.each([false, true])(
    "finishes a video task after one pass, loop=%s",
    async (loop) => {
      const media = player(loop);
      const { task, effects } = scene({ media });
      const running = task("video.play_task");
      media.currentTime = 2;
      effects.update(2);
      expect(media.paused).toBe(false);
      effects.update(2);
      await running;
      expect(media.paused).toBe(!loop);
      if (!loop) expect(media.currentTime).toBe(0);
      effects.dispose();
    }
  );

  it.each([
    ["sound.play_task", 10],
    ["video.play_task", 15],
  ] as const)("times out %s while waiting for metadata", async (op, wait) => {
    const media = player();
    Object.defineProperty(media, "readyState", { value: 0 });
    const { task, effects, report } = scene({ media });
    const running = task(op);
    effects.update(wait - 0.5);
    expect(report).not.toHaveBeenCalled();
    effects.update(0.5);
    await running;
    expect(media.play).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledWith(expect.stringContaining("超时"));
    effects.dispose();
  });

  it("yields on zero sleep and drains unfinished tasks on dispose without moving again", async () => {
    const { effects, task, object } = scene();
    const done = vi.fn();
    const sleep = effects.task({ op: "sleep", args: [0] }).then(done);
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();
    effects.update(0);
    await sleep;
    const running = task("tween.to_data", { position: { x: 2 } }, 2);
    effects.update(0.5);
    effects.dispose();
    await running;
    effects.update(2);
    expect(object.position.x).toBeCloseTo(0.5);
  });
});
