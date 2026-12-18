import { describe, expect, it, vi } from "vitest";
import type { UnityPreviewPayload } from "@/utils/unityPreviewPayload";
import { createLuaRuntime, type RuntimeOutput } from "@/webxr/lua";
import { createWorld } from "@/webxr/scene";
import sample from "../../fixtures/webxr/parity.json";

function fixture(
  prefab = 1,
  data: unknown = { type: "star", name: "normal" }
): UnityPreviewPayload {
  const source = structuredClone(sample);
  const meta = source.metas[0];
  const mod = source.scene.data.children.modules[0];
  const modules = ["left", "right"].map((uuid, i) => ({
    parameters: {
      ...mod.parameters,
      uuid,
      data,
      transform: { position: { x: i + 1 } },
    },
  }));
  return {
    ...source,
    protocolVersion: 1,
    sceneType: "verse",
    scene: { ...source.scene, data: { children: { modules } } },
    metas: [
      {
        ...meta,
        uuid: "outer",
        prefab,
        events: {
          inputs: [
            { uuid: "fly", title: "FlyTo" },
            { uuid: "show", title: "Appear" },
          ],
        },
        code: `local hits=0
      meta['@fly']=function(arg)
        hits=hits+1
        print(index..":"..hits..":"..arg)
      end
      meta['#fly']=function() print("fly input") end
      meta['#show']=function() print("show input") end
      meta['#other']=function() print("other input") end`,
      },
    ],
    script: {
      ...source.script,
      lua: `verse["#left:fly"]=function(arg) print("scene:"..arg) end`,
    },
  };
}
function run(payload: UnityPreviewPayload) {
  const world = createWorld(payload, () => {});
  const results: RuntimeOutput[] = [];
  const runtime = createLuaRuntime((result) => results.push(result));
  try {
    runtime.accept({ type: "load", scripts: world.scripts });
    for (const [index, uuid] of [
      ["left", "fly"],
      ["right", "fly"],
      ["left", "show"],
      ["left", "fly"],
      ["right", "other"],
    ]) {
      runtime.accept({
        type: "post",
        action: { index, uuid, parameter: "test" },
      });
    }
  } finally {
    runtime.dispose();
  }
  expect(results.filter((r) => r.type !== "ready" && r.type !== "log")).toEqual(
    []
  );
  return results.flatMap((r) => (r.type === "log" ? [r.message] : []));
}

describe("Unity Star receiver", () => {
  it("keeps a separate module transform without rendering meta.data when an old save has no child UUID", () => {
    const report = vi.fn();
    const world = createWorld(fixture(), report);
    expect(report).not.toHaveBeenCalled();
    expect(world.targets.size).toBe(2);
    for (const [i, index] of ["left", "right"].entries()) {
      const nodes = world.instances.get(index)!;
      expect([...nodes.keys()]).toEqual(["outer"]);
      const root = nodes.get("outer")!;
      expect(root.kind).toBe("point");
      expect(root.object).toBe(world.root.children[i]);
      expect(root.object.position.x).toBe(i + 1);
      expect(root.object.children).toHaveLength(0);
    }
  });
  it("registers the optional inner handler by instance for serialized parameters.data", () => {
    const world = createWorld(
      fixture(1, JSON.stringify({ type: "Star", uuid: "child" })),
      () => {}
    );
    const left = world.instances.get("left")!;
    const child = left.get("child")!;
    expect(child.object.parent).toBe(left.get("outer")!.object);
    expect(child.object).not.toBe(
      world.instances.get("right")!.get("child")!.object
    );
    expect(child.object.children).toHaveLength(0);
  });
  it("consumes mapped inputs immediately, retaining action, independent script state, scene and unmapped routes", () => {
    expect(run(fixture())).toEqual([
      "left:1:test",
      "scene:test",
      "right:1:test",
      "left:2:test",
      "scene:test",
      "other input",
    ]);
  });
  it("retains ordinary entity rendering and # handlers with the same instance data", () => {
    const payload = fixture(0);
    const world = createWorld(payload, () => {});
    expect([...world.targets.values()].map((p) => p.kind)).toEqual([
      "text",
      "text",
    ]);
    expect(run(payload)).toEqual([
      "left:1:test",
      "fly input",
      "scene:test",
      "right:1:test",
      "fly input",
      "show input",
      "left:2:test",
      "fly input",
      "scene:test",
      "other input",
    ]);
  });
  it.each(["{", JSON.stringify({ type: "hud" })])(
    "still reports unsupported prefabs for %s",
    (data) => {
      const report = vi.fn();
      const world = createWorld(fixture(1, data), report);
      expect(report).toHaveBeenCalledWith(
        expect.stringContaining("需要 Unity 预制体")
      );
      expect(world.scripts[0].receiver).toBeUndefined();
    }
  );
});
