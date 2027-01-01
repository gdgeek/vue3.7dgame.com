import { Mesh, Vector3, type WebGLRenderer } from "three";
import { describe, expect, it, vi } from "vitest";
import type { UnityPreviewPayload } from "@/utils/unityPreviewPayload";
import { createLuaRuntime } from "@/webxr/lua";
import { createWorld, loadAssets, releaseObject } from "@/webxr/scene";
import sample from "../../fixtures/webxr/parity.json";

const renderer = {
  extensions: { has: () => false },
} as unknown as WebGLRenderer;

function setup(data: unknown, childKind = "Native") {
  const meta = sample.metas[0];
  const effect = {
    type: "Phototype",
    parameters: {
      name: "Spark",
      uuid: "fx",
      transform: { position: { x: 2 } },
      data,
    },
    children: {
      components: meta.data.children.entities[0].children.components,
      entities: [
        {
          type: childKind,
          parameters: {
            uuid: "child",
            type: "Cube",
            transform: { position: { y: 3 } },
          },
        },
      ],
    },
  };
  const payload: UnityPreviewPayload = {
    ...sample,
    protocolVersion: 1,
    sceneType: "verse",
    metas: [{ ...meta, data: { children: { entities: [effect] } } }],
    script: { ...sample.script, lua: "" },
  };
  const report = vi.fn();
  const world = createWorld(payload, report);
  const load = () =>
    loadAssets(world, renderer, new AbortController().signal, report);
  return { world, report, load };
}

describe("Phototype preview fallback", () => {
  it.each([
    ["particle", { type: "particle", context: '{"index":"spark"}' }],
    ["candy", JSON.stringify({ type: "candy" })],
    ["未知类型", null],
  ])(
    "warns for %s and preserves the scripted group and rendered child",
    async (type, data) => {
      const { world, report, load } = setup(data);
      const output = vi.fn();
      const runtime = createLuaRuntime(output);
      try {
        await load();
        expect(report).toHaveBeenCalledTimes(1);
        expect(report).toHaveBeenCalledWith(
          "未还原 Phototype 特效 " + type + " (Spark)"
        );
        const index = sample.scene.data.children.modules[0].parameters.uuid;
        const nodes = world.instances.get(index)!;
        const fx = nodes.get("fx")!;
        const child = nodes.get("child")!.object;
        expect(fx.object.children).toHaveLength(1);
        expect(child.parent).toBe(fx.object);
        expect(child.getWorldPosition(new Vector3()).toArray()).toEqual([
          2, 3, 0,
        ]);
        expect(child.children[0]).toBeInstanceOf(Mesh);
        runtime.accept({ type: "load", scripts: world.scripts });
        runtime.accept({ type: "post", action: fx.action! });
        expect(output).toHaveBeenCalledWith({
          type: "log",
          message: "META_CLICK",
        });
      } finally {
        runtime.dispose();
        releaseObject(world.root);
      }
    }
  );

  it("still fails on a missing resource inside a Phototype", async () => {
    const { load } = setup({ type: "particle" }, "Polygen");
    await expect(load()).rejects.toThrow("节点加载失败 child (polygen ");
  });
});
