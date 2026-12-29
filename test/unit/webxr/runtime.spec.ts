import { describe, it, expect, afterEach } from "vitest";
import { BoxGeometry, Mesh } from "three";
import {
  createLuaRuntime,
  type Action,
  type Script,
  type RuntimeOutput,
} from "@/webxr/lua";
import { Effects } from "@/webxr/effects";
import { createWorld, resourceUrl } from "@/webxr/scene";
import { collisionStep, snapBack } from "@/webxr/input";
import type { UnityPreviewPayload } from "@/utils/unityPreviewPayload";
import motion from "../../fixtures/webxr/motion.json";
import sample from "../../fixtures/webxr/parity.json";

function fixture() {
  return structuredClone(sample) as unknown as UnityPreviewPayload;
}
const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const f of cleanup.splice(0)) f();
});
function run(scripts: Script[]) {
  const output: RuntimeOutput[] = [];
  const vm = createLuaRuntime((m) => output.push(m));
  cleanup.push(vm.dispose);
  vm.accept({ type: "load", scripts });
  return {
    output,
    logs: () => output.flatMap((m) => (m.type === "log" ? [m.message] : [])),
    errors: () =>
      output.flatMap((m) => (m.type === "error" ? [m.message] : [])),
    tasks: () => output.flatMap((m) => (m.type === "task" ? [m] : [])),
    complete: (id: number) => vm.accept({ type: "complete", id }),
    dispatch: (action: Action) => vm.accept({ type: "post", action }),
    post: (index: string, uuid: string, name?: string) =>
      vm.accept({ type: "post", action: { index, uuid, name } }),
  };
}
const entity = (index: string, source: string): Script => ({
  index,
  source,
  events: { inputs: [{ uuid: "show" }] },
});
const scene = (source: string) => entity("", source);

describe("Unity preview Lua parity", () => {
  it("delivers Unity Moved and Trigger parameters to the saved Lua handlers", () => {
    const world = createWorld(
      structuredClone(motion) as unknown as UnityPreviewPayload,
      (m) => {
        throw Error(m);
      }
    );
    const [drag, , target] = [...world.targets.values()];
    const r = run(world.scripts);
    r.complete(r.tasks()[0].id);
    for (let i = 0; i < 2; i++) {
      r.dispatch(drag.magnet!.action!);
      r.dispatch(target.triggers[0].action);
    }
    expect(r.errors()).toEqual([]);
    expect(r.logs()).toEqual([
      "MOTION_READY",
      "MOVE_ENABLED",
      "SNAP",
      "ENTER",
      "SNAP",
      "ENTER",
    ]);
    expect(
      r.output.flatMap((m) =>
        m.type === "command" && m.command.op === "text.set_text"
          ? [m.command.args?.[1]]
          : []
      )
    ).toEqual(["Snap 1", "Hit 1", "Snap 2", "Hit 2"]);
  });
  it("loads the same saved payload as the WebGL probe and waits for completion before resuming", () => {
    const world = createWorld(fixture(), (m) => {
      throw Error(m);
    });
    const { logs, tasks, post, complete, errors } = run(world.scripts);
    expect(logs()).toEqual(["META_INIT", "XR_BEGIN"]);
    expect(tasks()[0].task).toEqual({ op: "sleep", args: [0.15] });
    complete(tasks()[0].id);
    const point = [...world.targets.values()][0];
    expect(point.object.position.y).toBe(0.6);
    post(point.index, point.action!.uuid, point.action!.name);
    expect(errors()).toEqual([]);
    expect(logs()).toEqual(["META_INIT", "XR_BEGIN", "XR_END", "META_CLICK"]);
  });
  it("routes a box click through a scene output to only the second copy of a shared meta", () => {
    const stars = `local meta = {}
   local index = ''
   meta['@init']=function() count=0 end
   meta['#show']=function(v)
    is_playing=true
    count=count+1
    print(index..':'..v..':'..count)
    _G.point.set_visual(_G.helper.handler(index,'star'),true)
    _G.task.execute(_G.task.sleep(2))
    print('finished')
    is_playing=false
   end`;
    const r = run([
      entity(
        "box",
        `meta['@tap']=function()
      _G.event.trigger(index,'opened','gold')
      print('return')
    end`
      ),
      entity("left", stars),
      entity("right", stars),
      scene(`verse['#box:opened']=function(v)
      is_playing=true
      _G.event.signal('right','show',v)
      print('after signal')
      is_playing=false
    end`),
    ]);
    r.post("box", "tap");
    expect(r.errors()).toEqual([]);
    expect(r.logs()).toEqual(["right:gold:1"]);
    expect(r.output).toContainEqual({
      type: "command",
      command: {
        op: "point.set_visual",
        args: [{ index: "right", uuid: "star" }, true],
      },
    });
    r.complete(1);
    expect(r.logs().slice(1, 4)).toEqual([
      "finished",
      "after signal",
      "return",
    ]);
    expect(r.errors()).toEqual([]);
    expect(r.tasks()).toHaveLength(1);
  });
  it("releases a caller while the recipient is sleeping without is_playing, as in WebGL", () => {
    const r = run([
      entity(
        "a",
        `meta['#show']=function()
        print('input')
        task.execute(task.sleep(1))
        print('completed')
      end`
      ),
      scene(`verse['#init']=function()
        event.signal('a','show')
        print('returned')
      end`),
    ]);
    expect(r.logs()).toEqual(["input", "returned"]);
    r.complete(1);
    expect(r.logs()).toEqual(["input", "returned", "completed"]);
    expect(r.errors()).toEqual([]);
  });
  it("releases pending callers when another post clears the same instance's flag", () => {
    const r = run([
      entity(
        "a",
        `meta['#show']=function()
        is_playing=true
        task.execute(task.sleep(1))
        print('completed')
        is_playing=false
      end
      meta['@stop']=function() is_playing=false end`
      ),
      scene(`verse['#init']=function()
        event.signal('a','show')
        print('returned')
      end`),
    ]);
    expect(r.logs()).toEqual([]);
    r.post("a", "stop");
    expect(r.logs()).toEqual(["returned"]);
    r.complete(1);
    expect(r.logs()).toEqual(["returned", "completed"]);
    expect(r.errors()).toEqual([]);
  });
  it("preserves ActionData on forwarding, including Unity's name fallback alongside the input mapping", () => {
    const world = createWorld(fixture(), () => {});
    const action = [...world.targets.values()][0].action!;
    expect(JSON.parse(action.parameter!)).toEqual({
      uid: 0,
      handler: action.uuid,
      action: "Tap",
      parameter: "",
      mode: ["Pinch"],
    });
    const r = run([
      entity("a", "meta['#show']=function() print('input') end"),
      scene(
        "verse['#init']=function() event.signal('a','show'," +
          JSON.stringify(action.parameter) +
          ") end"
      ),
    ]);
    expect(r.logs()).toEqual(["input", "input"]);
    expect(r.errors()).toEqual([]);
  });
  it("keeps independent meta variables and ignores unknown completions", () => {
    const src = `meta['@init']=function() count=0 end
    meta['@tap']=function() count=count+1 print(index..count) end`;
    const r = run([entity("a", src), entity("b", src), scene("")]);
    r.complete(9);
    for (const key of ["a", "a", "b"]) r.post(key, "tap");
    expect(r.logs()).toEqual(["a1", "a2", "b1"]);
    expect(r.errors()).toEqual([]);
  });
  it("joins SET once, advances LIST in order and repeats circle the requested number of times", () => {
    const r = run([
      scene(`verse['#init']=function()
     task.execute(task.array('LIST',{
       task.array('SET',{task.sleep(1),task.sleep(2)}),
       task.circle(2,{task.sleep(3)})
     }))
     print('done')
    end`),
    ]);
    expect(r.tasks().map((t) => t.task.args[0])).toEqual([1, 2]);
    r.complete(2);
    r.complete(2);
    expect(r.tasks()).toHaveLength(2);
    r.complete(1);
    r.complete(3);
    expect(r.tasks().map((t) => t.task.args[0])).toEqual([1, 2, 3, 3]);
    expect(r.logs()).toEqual([]);
    r.complete(4);
    expect(r.logs()).toEqual(["done"]);
  });
  it("runs Blockly coin drop tweens with the generated vector and transform constructors", () => {
    const r = run([
      entity(
        "coins",
        `meta['#show'] = function()
          local x, z, seconds = -0.25, 0.125, 3
          _G.task.execute(_G.tween.to_data((_G.helper.handler(index, 'coin')), (CS.MLua.Transform((CS.UnityEngine.Vector3(x,2,z)), (CS.UnityEngine.Vector3(0,0,0)), (CS.UnityEngine.Vector3(0.7,0.7,0.7)))), 0.5, "LINEAR"))
          _G.task.execute(_G.tween.to_data((_G.helper.handler(index, 'coin')), (CS.MLua.Transform((CS.UnityEngine.Vector3(x,0,z)), (CS.UnityEngine.Vector3(0,90,0)), (CS.UnityEngine.Vector3(0.01,0.01,0.01)))), seconds, "LINEAR"))
          print("landed")
        end`
      ),
    ]);
    r.post("coins", "show");
    expect(r.errors()).toEqual([]);
    const expected = (
      height: number,
      angle: number,
      size: number,
      seconds: number
    ) => ({
      op: "tween.to_data",
      args: [
        { index: "coins", uuid: "coin" },
        {
          position: { x: -0.25, y: height, z: 0.125 },
          rotate: { x: 0, y: angle, z: 0 },
          scale: { x: size, y: size, z: size },
        },
        seconds,
        "LINEAR",
      ],
    });
    expect(r.tasks().map((m) => m.task)).toEqual([expected(2, 0, 0.7, 0.5)]);
    r.complete(r.tasks()[0].id);
    expect(r.tasks()[1].task).toEqual(expected(0, 90, 0.01, 3));
    expect(r.logs()).toEqual([]);
    r.complete(r.tasks()[1].id);
    expect(r.logs()).toEqual(["landed"]);
    expect(r.errors()).toEqual([]);
  });
  it("keeps the two data constructors isolated between Lua instances", () => {
    const r = run([
      entity("a", "CS.MLua.Transform = nil CS.UnityEngine.Vector3 = nil"),
      entity(
        "b",
        `assert(CS.System == nil and CS.UnityEngine.Application == nil)
        local v = CS.UnityEngine.Vector3(1,2,3)
        print(CS.MLua.Transform(v, nil, nil).position.z)`
      ),
    ]);
    expect(r.errors()).toEqual([]);
    expect(r.logs()).toEqual(["3"]);
  });
  it("supports generated init scalar defaults during an outstanding wait", () => {
    const r = run([
      entity(
        "a",
        `meta['@init']=function()
     task.execute(task.sleep(5))
     _E123 = 55
     _EA = false
   end
   meta['@tap']=function() print(_E123,_EA) end`
      ),
    ]);
    r.post("a", "tap");
    expect(r.logs()).toEqual(["55\tfalse"]);
  });
  it("runs Lua without host libraries, JavaScript, dynamic code loading or networking", () => {
    const r = run([
      scene(`assert(not os and not debug and not io and not package and not load and not dofile and not require and not emit and not js and not fetch and not coroutine)
    print("restricted")`),
    ]);
    expect(r.errors()).toEqual([]);
    expect(r.logs()).toEqual(["restricted"]);
  });
  it("interrupts a runaway handler and keeps the next event usable", () => {
    const r = run([
      entity(
        "a",
        `meta['@tap']=function() while true do end end
    meta['@next']=function() print('ok') end`
      ),
    ]);
    r.post("a", "tap");
    r.post("a", "next");
    expect(r.errors()[0]).toMatch(/instruction limit/);
    expect(r.logs()).toEqual(["ok"]);
  });
  it("surfaces malformed scripts instead of executing the JS fallback", () => {
    const p = fixture();
    p.script.lua = "not valid Lua";
    p.script.javascript = "throw Error('not runnable')";
    const r = run(createWorld(p, () => {}).scripts);
    expect(r.errors()[0]).toMatch(/verse/);
    expect(r.logs()).toEqual(["META_INIT"]);
  });
  it("applies real Lua handler references and frame timing to the scene", async () => {
    const p = fixture();
    p.metas[0].code = `meta['@init']=function()
     local h=helper.handler(index,'00000000-0000-0000-0000-000000000004')
     point.set_visual(h,false)
     task.execute(task.sleep(0.5))
     point.set_visual(h,true)
   end`;
    p.script.lua = "";
    const world = createWorld(p, () => {});
    const node = [...world.targets.values()][0];
    const fx = new Effects(
      ({ index, uuid }) => world.instances.get(index)?.get(uuid),
      (m) => {
        throw Error(m);
      }
    );
    let settled: Promise<void> | undefined;
    const vm = createLuaRuntime((m) => {
      if (m.type === "command") fx.command(m.command);
      if (m.type === "task")
        settled = fx
          .task(m.task)
          .then(() => vm.accept({ type: "complete", id: m.id }));
    });
    cleanup.push(vm.dispose, () => fx.dispose());
    vm.accept({ type: "load", scripts: world.scripts });
    fx.update(0.49);
    await Promise.resolve();
    expect(node.object.visible).toBe(false);
    fx.update(0.01);
    await settled;
    expect(node.object.visible).toBe(true);
  });
});
describe("WebXR scene graph", () => {
  it("preserves nested transforms across separate instances and rejects ambiguous IDs", () => {
    const p = structuredClone(sample);
    const mod = p.scene.data.children.modules[0];
    const second = structuredClone(mod);
    second.parameters.uuid = "second";
    second.parameters.transform.position.y = 2;
    p.scene.data.children.modules.push(second);
    const world = createWorld(p as UnityPreviewPayload, () => {});
    const [a, b] = [...world.targets.values()];
    expect(a.uuid).toBe(b.uuid);
    expect(a.object).not.toBe(b.object);
    expect(b.object.getWorldPosition(b.object.position.clone()).y).toBeCloseTo(
      2.6
    );
    second.parameters.uuid = mod.parameters.uuid;
    expect(() => createWorld(p as UnityPreviewPayload, () => {})).toThrow(
      /重复/
    );
  });
  it("dispatches collision enter exactly once per visible crossing", () => {
    const p = structuredClone(sample);
    const nodes = p.metas[0].data.children.entities;
    nodes.push(structuredClone(nodes[0]));
    nodes[1].parameters.uuid = "other";
    const world = createWorld(p as UnityPreviewPayload, () => {});
    const [a, b] = [...world.targets.values()];
    for (const point of [a, b]) point.object.add(new Mesh(new BoxGeometry()));
    a.triggers.push({ action: a.action!, target: b.uuid });
    const messages: unknown[] = [];
    const tick = collisionStep(world, (e) => messages.push(e));
    tick();
    tick();
    b.object.visible = false;
    tick();
    b.object.visible = true;
    tick();
    expect(messages).toEqual([a.action, a.action]);
  });
  it("sends Moved only when the magnet has finished snapping inside the Unity threshold", () => {
    const world = createWorld(fixture(), () => {});
    const node = [...world.targets.values()][0];
    const sent: unknown[] = [];
    const post = (a: unknown) => sent.push(a);
    expect(snapBack(node, post)).toBeUndefined();
    node.magnet = { target: node.object.clone(false), action: node.action };
    node.object.position.x = 0.2;
    expect(snapBack(node, post)).toBeUndefined();
    node.object.position.x = 0.1;
    const snap = snapBack(node, post)!;
    expect(snap(0.015)).toBe(false);
    expect(sent).toEqual([]);
    expect(snap(0.015)).toBe(true);
    expect(node.object.position.x).toBe(0);
    expect(sent).toEqual([node.action]);
  });
  it("checks all asset origins, including dependencies referenced inside glTF", () => {
    expect(resourceUrl("https://data.7dgame.com/a.glb")).toBe(
      "https://data.7dgame.com/a.glb"
    );
    for (const url of [
      "https://example.com/model.glb",
      "http://data.7dgame.com/a.glb",
      "https://secret@data.7dgame.com/a.glb",
      "javascript:test()",
    ])
      expect(() => resourceUrl(url)).toThrow();
  });
});

it("runs scripted Candy touches alongside callbacks and waits once for the two-second respawn", () => {
  const r = run([
    {
      index: "sweet",
      receiver: "candy",
      events: { inputs: [{ uuid: "touch" }] },
      source: `meta["@touch"]=function() print("hit") end
     meta["#touch"]=function() print("unexpected") end`,
    },
    {
      index: "sender",
      events: {},
      source: `meta["@run"]=function()
      event.signal("sweet","touch")
      print("resumed")
      task.execute(task.event(helper.handler("sweet","touch")))
      print("done")
    end`,
    },
  ]);
  r.post("sender", "run");
  expect(r.logs()).toEqual(["hit"]);
  expect(r.tasks()[0].task).toEqual({ op: "sleep", args: [2] });
  r.complete(1);
  expect(r.logs()).toEqual(["hit", "resumed", "hit"]);
  r.complete(2);
  expect(r.logs().at(-1)).toBe("done");
  // The pointer already invoked the effect in the player.
  r.post("sweet", "touch");
  expect(r.logs().at(-1)).toBe("hit");
  expect(
    r.output.filter(
      (m) => m.type === "command" && m.command.op === "candy.touch"
    )
  ).toHaveLength(2);
  expect(r.tasks()).toHaveLength(2);
  expect(r.errors()).toEqual([]);
});
