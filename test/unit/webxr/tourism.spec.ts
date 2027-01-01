import * as T from "three";
import { describe, it, expect, vi } from "vitest";
import { createLuaRuntime, type RuntimeOutput } from "@/webxr/lua";
import { compileWorkspace } from "@/webxr/blockly";
import { Effects, type RuntimeNode } from "@/webxr/effects";
import { configureSurface, readCues } from "@/webxr/media";
import { createVoiceCommands, registerVoice } from "@/webxr/voice";
import type { Point, World } from "@/webxr/scene";

const ref = { index: "room", uuid: "item" };
function script(source: string, bindings: string[] = []) {
  const output: RuntimeOutput[] = [];
  const vm = createLuaRuntime((m) => output.push(m));
  vm.accept({
    type: "load",
    voiceBindings: bindings.map((uuid) => ({ index: ref.index, uuid })),
    scripts: [{ index: ref.index, source, events: {} }],
  });
  const post = (uuid: string) =>
    vm.accept({
      type: "post",
      action: { index: ref.index, uuid, voice: true },
    });
  const logs = () =>
    output.flatMap((m) => (m.type === "log" ? [m.message] : []));
  return { vm, output, post, logs };
}
function fixture(extra: Partial<RuntimeNode> = {}) {
  const object = new T.Group();
  const mesh = new T.Mesh(new T.BoxGeometry(), new T.MeshBasicMaterial());
  object.add(mesh);
  const node = { ...ref, object, ...extra };
  const ended = vi.fn(),
    display = vi.fn(),
    palm = vi.fn(),
    report = vi.fn();
  const fx = new Effects(() => node, report, { ended, display, palm });
  fx.register(node);
  const command = (op: string, ...args: unknown[]) =>
    fx.command({ op, args: [ref, ...args] });
  const particle = (key: string) => command("point.play_particle", key);
  return {
    node,
    mesh,
    object,
    fx,
    ended,
    display,
    palm,
    report,
    command,
    particle,
  };
}
describe("tourism Blockly runtime", () => {
  it("runs one named loop, detaches stale callbacks and destroys exactly once", () => {
    const { vm, output, post, logs } = script(`
    function run() start_parallel_loop("spin",0,function() print("step") end) end
    meta["@init"]=function() run() run() end
    meta["@again"]=function() stop_parallel_loop("spin") run() end
    meta["@destroy"]=function() print("bye") end`);
    expect(logs()).toEqual(["step"]);
    post("again");
    expect(output).toContainEqual({ type: "cancel", id: 1 });
    vm.accept({ type: "complete", id: 1 });
    vm.accept({ type: "complete", id: 2 });
    vm.dispose();
    vm.dispose();
    vm.accept({ type: "complete", id: 3 });
    expect(logs()).toEqual(["step", "step", "step", "bye"]);
  });
  it("cancels branches sleeping in parallel without resuming the parent", () => {
    const { vm, post, output, logs } = script(`
    meta["@init"]=function()
     start_parallel_loop("walk",1,function()
       task.execute(task.array("SET",{task.sleep(1),task.sleep(3)})) print("bad")
     end)
    end
    meta["@stop"]=function() stop_parallel_loop("walk") end`);
    vm.accept({ type: "complete", id: 1 });
    post("stop");
    expect(output.filter((m) => m.type === "cancel")).toHaveLength(2);
    for (const id of [2, 3]) vm.accept({ type: "complete", id });
    expect(logs()).toEqual([]);
    vm.dispose();
  });
  it("keeps score and the countdown local and separate from media subtitles", () => {
    const { vm, output, post } = script(`
      meta["@init"]=function()
        managers.game_countdown(3)
        managers.game_add_score(7,argument.server_player())
      end
      meta["@reset"]=function() managers.game_reset() end`);
    const scoreboard = vi.fn(),
      display = vi.fn();
    const effects = new Effects(() => undefined, vi.fn(), {
      scoreboard,
      display,
    });
    function frame(dt: number) {
      for (const m of output.splice(0))
        if (m.type === "command") effects.command(m.command);
      effects.update(dt);
    }
    frame(1.3);
    expect(scoreboard).toHaveBeenLastCalledWith([
      { text: "得分 7    剩余 2 秒" },
    ]);
    expect(display).toHaveBeenLastCalledWith([]);
    frame(2);
    expect(scoreboard).toHaveBeenLastCalledWith([{ text: "得分 7    已结束" }]);
    post("reset");
    frame(1);
    expect(scoreboard).toHaveBeenLastCalledWith([]);
    effects.dispose();
    vm.dispose();
  });
  it("passes local transform snapshots through worker tasks", () => {
    const { vm, output } = script(`
     meta["@init"]=function()
       local entity=helper.handler(index,"item")
       local start=CS.MLua.Point.ToTransformData(entity)
       point.tween(entity,2,start)
     end`);
    expect(output[0]).toMatchObject({
      type: "task",
      task: { op: "point.transform", args: [ref] },
    });
    const { object, fx } = fixture();
    object.position.set(1, 2, 3);
    object.rotation.z = Math.PI / 2;
    object.scale.setScalar(3);
    const value = fx.snapshot(ref);
    object.position.x = 9;
    vm.accept({ type: "complete", id: 1, value });
    expect(output.at(-1)).toMatchObject({
      type: "task",
      task: { op: "tween.to_data", args: [ref, value, 2, "LINEAR"] },
    });
    expect(value?.position.x).toBe(1);
    expect(value?.rotate.z).toBeCloseTo(90);
    vm.dispose();
    fx.dispose();
  });
  it("resolves legacy and custom voice phrases and checks conditions before dispatch", () => {
    const p = { ...ref, object: new T.Group() } as Point;
    registerVoice(p, { uuid: "a", action: "openFilm2" }, vi.fn());
    registerVoice(
      p,
      { uuid: "b", action: "legacy", phrase: "下一站", pinyin: "xia yi zhan" },
      vi.fn()
    );
    const voice = createVoiceCommands({
      targets: new Map([["x", p]]),
    } as World);
    const { post, logs, vm, output } = script(
      `
     local ok=false
     meta["allow:a"]=function() return ok end
     meta["@a"]=function()print("movie")end
     meta["@b"]=function()ok=true end`,
      ["a", "b"]
    );
    function refresh() {
      return output
        .splice(0)
        .flatMap((m) =>
          m.type === "voice"
            ? [voice.setEnabled(m.index, m.uuid, m.enabled)]
            : []
        );
    }
    expect(refresh()).toEqual([["下一站"]]);
    expect(voice.sendTranscript("打开第二个", vi.fn())).toBe(0);
    post("a");
    expect(logs()).toEqual([]);
    voice.sendTranscript("xia yi zhan", (a) => post(a.uuid));
    expect(refresh()).toEqual([["打开第二个", "下一站"]]);
    voice.sendTranscript("da kai di er ge", (a) => post(a.uuid));
    expect(logs()).toEqual(["movie"]);
    vm.dispose();
  });
  it("recovers the eight new presets and old exhibit blocks without saved Lua", () => {
    const presets = [
      "timeGateOn",
      "timeGateOff",
      "hologramOn",
      "hologramOff",
      "tubeRimsOn",
      "tubeRimsOff",
      "exhibitFade",
      "exhibitReset",
      "legacy",
    ];
    const entity = {
      block: { type: "polygen_entity", fields: { Polygen: "item" } },
    };
    let chain: unknown;
    for (const preset of presets.reverse()) {
      chain = {
        block: {
          type: preset === "legacy" ? "exhibit_hologram" : "play_particle",
          fields: { PRESET: preset, ACTION: "rims", AT: 4, DURATION: 0.5 },
          inputs: { entity },
          next: chain,
        },
      };
    }
    const { source } = compileWorkspace(
      {
        blocks: {
          blocks: [
            {
              type: "video_ended",
              fields: { Video: "item" },
              inputs: { content: chain },
            },
          ],
        },
      },
      "meta"
    );
    const { vm, output, post } = script(source);
    post("video-ended:item");
    expect(
      output.filter((m) => m.type === "command").map((m) => m.command.args[1])
    ).toEqual([
      "timeGateOn",
      "timeGateOff",
      "exhibit:on:4:0.5",
      "exhibit:off:4:0.5",
      "exhibit:rims:4:0.5",
      "exhibit:clear:4:0",
      "exhibit:fade:4:0.5",
      "exhibit:reset:0:0",
      "exhibit:rims:4:0.5",
    ]);
    vm.dispose();
  });
  it("recovers video, transition and subtitle blocks when the saved Lua is missing", () => {
    const entity = {
      block: { type: "video_entity", fields: { Video: "item" } },
    };
    const { source } = compileWorkspace(
      {
        blocks: {
          blocks: [
            {
              type: "video_ended",
              fields: { Video: "item" },
              inputs: {
                content: {
                  block: {
                    type: "video_black_key",
                    fields: { KEY: "on" },
                    inputs: { entity },
                    next: {
                      block: {
                        type: "visual_execute",
                        fields: { EFFECT: "dissolve", DISSOLVE_DIRECTION: "1" },
                        inputs: {
                          entity,
                          bool: {
                            block: {
                              type: "logic_boolean",
                              fields: { BOOL: "TRUE" },
                            },
                          },
                        },
                        next: {
                          block: {
                            type: "show_subtitle",
                            inputs: {
                              TEXT: {
                                block: {
                                  type: "text",
                                  fields: { TEXT: "字幕" },
                                },
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          ],
        },
      },
      "meta"
    );
    const { vm, output, post } = script(source);
    post("video-ended:item");
    expect(
      output.filter((m) => m.type === "command").map((m) => m.command)
    ).toEqual([
      { op: "point.play_particle", args: [ref, "videoKeyOn"] },
      { op: "point.set_visual", args: [ref, true, 1.5, "dissolve", 1, 3] },
      { op: "sound.show_subtitle", args: ["字幕", 0] },
    ]);
    vm.dispose();
  });
  it("accepts all generated point and subtitle commands", () => {
    const { vm, output } = script(`meta["@init"]=function()
    local p=helper.handler(index,"item")
    point.set_float(p,20,1) point.play_particle(p,"oceanOn") point.set_flow_glow(p,true,"#123456",0)
    point.set_palm_model(p,"left") point.clear_palm_model()
    sound.subtitle_mode(true) sound.show_subtitle("hello",0) sound.hide_subtitle()
    video.play(p,"hide") sound.play(p,"show")
  end`);
    expect(output.filter((m) => m.type === "command")).toHaveLength(10);
    expect(output.filter((m) => m.type === "error")).toEqual([]);
    vm.dispose();
  });
});
describe("tourism rendering and playback", () => {
  it("isolates cropped video shaders and keeps full or invalid frames unchanged", () => {
    function surface(uvRect?: unknown) {
      const screen = new T.Mesh(
        new T.PlaneGeometry(),
        new T.MeshBasicMaterial()
      );
      configureSurface(screen, { uvRect }, true);
      const shader = {
        uniforms: {},
        fragmentShader: "#include <map_fragment>",
      } as Parameters<T.Material["onBeforeCompile"]>[0];
      screen.material.onBeforeCompile(shader, {} as T.WebGLRenderer);
      return {
        key: screen.material.customProgramCacheKey(),
        bounds: shader.uniforms.xrVideoCrop?.value?.toArray(),
      };
    }
    const full = surface();
    expect(full.bounds).toBeUndefined();
    expect(surface({ x: 0, y: 0, width: 1, height: 1 })).toEqual(full);
    expect(surface({ y: 0.75, height: 0.5 })).toEqual(full);
    expect(surface({ width: 0 })).toEqual(full);
    const top = surface({ y: 0.5, height: 0.5 });
    const bottom = surface({ height: 0.5 });
    expect(top.key).not.toBe(full.key);
    expect(top.key).toBe(bottom.key);
    expect(top.bounds).toEqual([0, 0.5, 1, 1]);
    expect(bottom.bounds).toEqual([0, 0, 1, 0.5]);
  });
  it("keeps crop coordinates, additive blend and video texture on key changes", () => {
    const map = new T.Texture();
    const screen = new T.Mesh(
      new T.PlaneGeometry(),
      new T.MeshBasicMaterial({ map })
    );
    const key = configureSurface(
      screen,
      {
        blendMode: "additive",
        uvRect: { x: 0.25, y: 0.25, width: 0.5, height: 0.25 },
      },
      true
    )!;
    expect(Array.from(screen.geometry.getAttribute("uv").array)).toEqual([
      0.25, 0.5, 0.75, 0.5, 0.25, 0.25, 0.75, 0.25,
    ]);
    const { fx, particle } = fixture({ setBlackKey: key });
    const compiled = {
      uniforms: {},
      fragmentShader: "#include <map_fragment>",
    } as Parameters<T.Material["onBeforeCompile"]>[0];
    screen.material.onBeforeCompile(compiled, {} as T.WebGLRenderer);
    particle("videoKeyOn");
    expect(compiled.uniforms.xrBlackKey?.value).toBe(1);
    particle("videoKeyOff");
    expect(compiled.uniforms.xrBlackKey?.value).toBe(0);
    expect(screen.material.map).toBe(map);
    expect(screen.material.blending).toBe(T.AdditiveBlending);
    fx.dispose();
  });
  it("restores authored position, scale and materials after transitions and retriggering", () => {
    const { fx, command, mesh, object } = fixture();
    const mat = mesh.material;
    object.position.y = 4;
    object.scale.set(2, 3, 4);
    command("point.set_float", 10, 1);
    fx.update(0.25);
    expect(object.position.y).toBeCloseTo(4.1);
    command("point.set_float", 0, 0);
    expect(object.position.y).toBe(4);
    command("point.set_visual", false, 1, "scale");
    fx.update(0.5);
    expect(object.scale.x).toBeCloseTo(1);
    command("point.set_visual", true, 1, "scale");
    fx.update(1);
    expect(object.scale.toArray()).toEqual([2, 3, 4]);
    command("point.set_flow_glow", true, "#00ffff", 100);
    expect(mesh.material).not.toBe(mat);
    command("point.set_visual", false, 1, "dissolve", 2, 5);
    fx.update(0.2);
    expect(object.visible).toBe(true);
    fx.update(0.8);
    expect(object.visible).toBe(false);
    command("point.set_flow_glow", false);
    expect(mesh.material).toBe(mat);
    fx.dispose();
  });
  it("restores nested effects in either order without stacking injected shaders", () => {
    const { fx, object, mesh, node } = fixture();
    const original = mesh.material;
    const child = { ...node, object: mesh, uuid: "mesh" };
    const effects = new Effects(
      ({ uuid }) => (uuid === "mesh" ? child : node),
      vi.fn()
    );
    const glow = (target: RuntimeNode, enable: boolean) =>
      effects.command({ op: "point.set_flow_glow", args: [target, enable] });
    for (const first of [child, node]) {
      glow(node, true);
      const parentLayer = mesh.material;
      glow(child, true);
      const childLayer = mesh.material;
      glow(first, false);
      expect(mesh.material).toBe(first === child ? parentLayer : childLayer);
      glow(first === child ? node : child, false);
      expect(mesh.material).toBe(original);
    }
    expect(object.children).toContain(mesh);
    effects.dispose();
    fx.dispose();
  });
  it("reuses, stops and releases decorations and cancels delayed exhibit effects", () => {
    const { fx, particle, mesh, object } = fixture();
    mesh.name = "tube-01";
    for (const [on, off] of [
      ["orbit", "stopOrbit"],
      ["oceanOn", "oceanOff"],
      ["timeGateOn", "timeGateOff"],
    ] as const) {
      particle(on);
      particle(on);
      expect(object.children.length).toBe(2);
      particle(off);
      expect(object.children.length).toBe(1);
    }
    particle("exhibit:rims:1:2");
    particle("exhibit:clear:0:0");
    fx.update(2);
    expect(object.children.length).toBe(1);
    particle("exhibit:on:0:1");
    fx.update(1);
    expect(object.children.length).toBe(2);
    particle("exhibit:reset:0:0");
    expect(object.children.length).toBe(1);
    particle("gather");
    particle("scatter");
    particle("rise");
    fx.update(2);
    expect(object.children.length).toBe(1);
    particle("orbit");
    fx.dispose();
    expect(object.children.length).toBe(1);
  });
  it("anchors one gate on the threshold and releases a video gate independently", () => {
    const { fx, particle, object } = fixture();
    particle("timeGateOn");
    const frame = object.children[1]!;
    particle("timeGateOn");
    expect(object.children[1]).toBe(frame);
    expect(frame.position.toArray()).toEqual([0, 1, 0]);
    fx.dispose();
    const toggle = vi.fn();
    const video = fixture({ kind: "video", setTimeGate: toggle });
    video.particle("timeGateOn");
    expect(toggle).toHaveBeenLastCalledWith(true);
    expect(video.object.children.length).toBe(1);
    video.fx.dispose();
    expect(toggle).toHaveBeenLastCalledWith(false);
  });
  it("uses the animation start even if a command arrives later and reverses without flashing", () => {
    const { fx, object, particle, command } = fixture({
      kind: "polygen",
      clips: [new T.AnimationClip("open", 7, [])],
    });
    command("polygen.play_animation", "open");
    fx.update(3);
    particle("exhibit:on:2:2");
    const overlay = object.children[1]!.children[0] as T.Mesh<
      T.BufferGeometry,
      T.MeshBasicMaterial
    >;
    expect(overlay.material.opacity).toBeCloseTo(0.4);
    particle("exhibit:off:0:2");
    expect(overlay.material.opacity).toBeCloseTo(0.4);
    fx.update(1);
    expect(overlay.material.opacity).toBeCloseTo(0.2);
    fx.update(1);
    expect(object.children).toHaveLength(1);
    fx.dispose();
  });
  it("orders named groups explicitly, follows animated children and cleans up owned resources", () => {
    const { node, mesh, object, particle, fx } = fixture({
      kind: "polygen",
      exhibitParts: ["Assembly/Cap", "Bolt"],
    });
    mesh.name = "Bolt";
    const assembly = new T.Group();
    assembly.name = "Assembly";
    const cap = new T.Group();
    cap.name = "Cap";
    assembly.add(cap);
    cap.add(mesh.clone(), mesh.clone());
    object.add(assembly);
    node.asset = object;
    const shared = vi.spyOn(mesh.geometry, "dispose");
    particle("exhibit:rims:0:2");
    const layer = object.children[2]!;
    expect(layer.children.map((x) => x.visible)).toEqual([false, true, true]);
    const released = vi.spyOn(
      (layer.children[0] as T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>)
        .material,
      "dispose"
    );
    cap.position.x = 3;
    fx.update(1.1);
    expect(layer.children.map((x) => x.visible)).toEqual([true, true, true]);
    expect(layer.children[1]!.matrix.elements[12]).toBeCloseTo(3);
    particle("exhibit:clear:0:0");
    expect(object.children).toHaveLength(2);
    particle("exhibit:reset:0:0");
    expect(released).toHaveBeenCalledOnce();
    expect(shared).not.toHaveBeenCalled();
    fx.dispose();
  });
  it("falls back to numeric order and never treats Primary as a rim", () => {
    const { mesh, object, particle, fx } = fixture();
    mesh.name = "tube-10";
    const second = mesh.clone();
    second.name = "tube-2";
    const third = mesh.clone();
    third.name = "Primary";
    object.add(second, third);
    particle("exhibit:rims:0:3");
    expect(object.children[3]!.children.map((o) => o.visible)).toEqual([
      false,
      true,
      false,
    ]);
    particle("exhibit:rims:1:0");
    particle("exhibit:clear:0:0");
    fx.update(2);
    expect(object.children.length).toBe(3);
    fx.dispose();
  });
  it("fades the layers with the surface and restores the asset after reset or disposal", () => {
    const { mesh, object, particle, fx } = fixture();
    const material = mesh.material;
    particle("exhibit:on:0:0");
    particle("exhibit:fade:0:60");
    fx.update(30);
    const overlay = object.children[1]!.children[0] as T.Mesh<
      T.BufferGeometry,
      T.MeshBasicMaterial
    >;
    expect(overlay.material.opacity).toBeCloseTo(0.4);
    expect(mesh.material).not.toBe(material);
    particle("exhibit:reset:0:0");
    fx.update(31);
    expect(mesh.material).toBe(material);
    expect(object.visible).toBe(true);
    particle("exhibit:fade:0:0");
    expect(object.visible).toBe(false);
    fx.dispose();
    expect(object.visible).toBe(true);
  });
  it("does not apply model effects to text or accept non-finite timing", () => {
    for (const kind of ["text", "polygen"]) {
      const { fx, particle, object, report } = fixture({ kind });
      particle(kind === "text" ? "exhibit:fade:0:0" : "exhibit:on:NaN:0");
      expect(report).toHaveBeenCalledOnce();
      expect(object.children).toHaveLength(1);
      expect(object.visible).toBe(true);
      fx.dispose();
    }
  });
  it("uses the decoder clock for captions and posts only a natural end once", () => {
    const media = document.createElement("video");
    let paused = true,
      done = false;
    Object.defineProperties(media, {
      paused: { get: () => paused },
      ended: { get: () => done },
    });
    media.play = vi.fn(async () => {
      paused = false;
      done = false;
    });
    media.pause = vi.fn(() => {
      paused = true;
    });
    const cues = readCues(
      { version: 1, cues: [{ startMs: 200, endMs: 1000, text: "one" }] },
      true
    );
    const { fx, command, ended, display } = fixture({ media, cues });
    const finish = () => {
      done = true;
      media.dispatchEvent(new Event("ended"));
    };
    command("video.play", "hide");
    media.currentTime = 0.5;
    fx.update(0.1);
    expect(display).toHaveBeenLastCalledWith([]);
    command("video.pause");
    finish();
    command("video.stop");
    finish();
    expect(ended).not.toHaveBeenCalled();
    command("video.play", "show");
    media.currentTime = 0.4;
    fx.update(0.1);
    expect(display).toHaveBeenLastCalledWith([{ text: "one" }]);
    fx.command({ op: "sound.show_subtitle", args: ["two", 0] });
    fx.command({ op: "sound.subtitle_mode", args: [true] });
    fx.update(5);
    expect(display).toHaveBeenLastCalledWith([
      { text: "two", primary: true },
      { text: "one" },
    ]);
    finish();
    finish();
    expect(ended).toHaveBeenCalledWith("room", "video-ended:item");
    fx.dispose();
    finish();
    expect(ended).toHaveBeenCalledOnce();
  });
});
