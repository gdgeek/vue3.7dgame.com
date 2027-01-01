import { Group } from "three";
import { describe, expect, it, vi } from "vitest";
import type { UnityPreviewPayload } from "@/utils/unityPreviewPayload";
import { attachModelCandy, resolveModelPrefab } from "@/webxr/modelPrefab";
import { createWorld, type Point } from "@/webxr/scene";
import sample from "../../fixtures/webxr/parity.json";

function schema(value: string, fallback = value) {
  return {
    type: "object",
    properties: {
      type: { type: "string", value, default: fallback, "ui:hidden": "true" },
      uuid: { type: "string", default: "child" },
    },
  };
}

function payload(data: unknown, info: unknown): UnityPreviewPayload {
  const meta = sample.metas[0];
  const modules = ["left", "right"].map((uuid, i) => ({
    parameters: {
      uuid,
      data,
      meta_id: meta.id,
      transform: { position: { x: i + 2 } },
    },
  }));
  return {
    ...sample,
    protocolVersion: 1,
    sceneType: "verse",
    scene: { ...sample.scene, data: { children: { modules } } },
    metas: [{ ...meta, uuid: "outer", prefab: 1, info }],
  };
}

describe("Unity model factories", () => {
  it("keeps non-prefab metas on the ordinary scene path", () => {
    const warn = vi.fn();
    expect(
      resolveModelPrefab(
        { prefab: 0, info: schema("star") },
        { data: { type: "star" } },
        warn
      )
    ).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
  });

  it("recovers old empty instance data only from the linked schema, without rewriting it", () => {
    const warn = vi.fn();
    const info = JSON.stringify(schema("star"));
    const parameters = Object.freeze({ data: "{}", title: "candy" });
    expect(resolveModelPrefab({ prefabs: 1, info }, parameters, warn)).toEqual({
      type: "star",
      uuid: "child",
      recovered: true,
    });
    const world = createWorld(payload("{}", info), warn);
    expect(warn).not.toHaveBeenCalled();
    expect(world.scripts.map((s) => s.receiver)).toEqual([
      "star",
      "star",
      undefined,
    ]);
    for (const index of ["left", "right"]) {
      const nodes = world.instances.get(index)!;
      expect([...nodes.keys()]).toEqual(["outer", "child"]);
      expect(nodes.get("child")!.object.parent).toBe(
        nodes.get("outer")!.object
      );
      expect(nodes.get("child")!.kind).toBe("point");
    }
    expect(world.instances.get("left")!.get("child")!.object).not.toBe(
      world.instances.get("right")!.get("child")!.object
    );
  });

  it("prefers explicit instance types and IDs over a stale or conflicting template", () => {
    const warn = vi.fn();
    expect(
      resolveModelPrefab(
        { prefab: 1, info: schema("star") },
        { data: '{"type":"Candy","uuid":"inner"}' },
        warn
      )
    ).toEqual({
      type: "candy",
      uuid: "inner",
      recovered: false,
    });
    expect(
      resolveModelPrefab(
        { prefab: 1, info: schema("candy") },
        { data: { type: "star" } },
        warn
      )
    ).toEqual({
      type: "star",
      uuid: "",
      recovered: false,
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ["{}", "{}"],
    ["{}", schema("candy", "star")],
    ["{}", { type: "star" }],
    ["{", schema("star")],
    ["[]", schema("star")],
    [{ type: "" }, schema("star")],
    [{ type: "hud" }, schema("star")],
    [{ type: "candy", uuid: "outer" }, schema("candy")],
    [{ type: "candy" }, schema("star")],
  ])("keeps a warning when the binding is ambiguous %#", (data, info) => {
    const warn = vi.fn();
    const meta = {
      prefab: 1,
      title: "star",
      uuid: "outer",
      info,
      events: { inputs: [{ title: "FlyTo" }] },
    };
    expect(resolveModelPrefab(meta, { data }, warn)?.type).toBe("unavailable");
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("需要 Unity 预制体")
    );
  });

  it("loads legacy candy items on separate instance handlers, skipping editor placeholders", async () => {
    const warn = vi.fn();
    const world = createWorld(
      payload({ type: "candy", uuid: "sweet" }, schema("candy")),
      warn
    );
    const children = ["left", "right"].map(
      (index) => world.instances.get(index)!.get("sweet")!
    );
    expect([...world.targets.values()].map((p) => p.kind)).toEqual([
      "point",
      "model-candy",
      "point",
      "model-candy",
    ]);
    expect(children[0].object.parent?.position.x).toBe(2);
    expect(children[1].object.parent?.position.x).toBe(3);
    const abort = new AbortController();
    const random = vi.spyOn(Math, "random").mockReturnValue(0.75);
    try {
      for (const child of children) {
        await attachModelCandy(child, warn, abort.signal);
        expect(child.action).toMatchObject({
          index: child.index,
          uuid: "sweet",
        });
        const item = child.object.children[0];
        expect(item.position.toArray().map(Math.abs)).toEqual([0.1, 0.1, 0.1]);
        expect(child.object.position.length()).toBe(0);
      }
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining("近似还原 Unity 预制体 Candy")
      );
      const [left, right] = children.map((p) => p.prefabEffect!);
      const item = children[0].object.children[0];
      left.update(1);
      expect(item.rotation.y).toBeCloseTo(-Math.PI / 18);
      expect(left.touch!()).toBe(true);
      left.update(0.1);
      expect(item.scale.x).toBeCloseTo(0);
      expect(left.touch!()).toBe(false);
      expect(right.touch!()).toBe(true);
      expect(children[1].object.children[0]).not.toBe(item);
      children[0].object.parent!.visible = false;
      left.update(10);
      expect(item.scale.x).toBeCloseTo(0);
      children[0].object.parent!.visible = true;
      random.mockReturnValue(0.125);
      left.update(2.2);
      expect(item.position.x).toBeCloseTo(-0.15);
      expect(item.scale.x).toBeCloseTo(1);
      expect(left.touch!()).toBe(true);
    } finally {
      random.mockRestore();
      abort.abort();
    }
  });
  it("does not attach anything after shutdown", async () => {
    const point: Point = {
      object: new Group(),
      kind: "model-candy",
      uuid: "inner",
      index: "a",
      data: {},
      triggers: [],
    };
    const abort = new AbortController();
    abort.abort();
    await expect(
      attachModelCandy(point, vi.fn(), abort.signal)
    ).rejects.toThrow();
    expect(point.prefabEffect).toBeUndefined();
    expect(point.object.children).toHaveLength(0);
  });
});
