import { describe, expect, it, vi } from "vitest";
import type { UnityPreviewPayload } from "@/utils/unityPreviewPayload";
import { createWorld } from "@/webxr/scene";
import sample from "../../fixtures/webxr/parity.json";

const notice = "已按旧版场景结构读取实体";
const id = sample.metas[0].id;
const legacy = { type: "Meta", parameters: { uuid: "left", id } };
function fixture(children: unknown): UnityPreviewPayload {
  return {
    ...structuredClone(sample),
    protocolVersion: 1,
    sceneType: "verse",
    scene: { ...sample.scene, data: { children } },
  };
}

describe("saved scene instance formats", () => {
  it("records a successful legacy read separately from runtime warnings", () => {
    const warn = vi.fn(),
      info = vi.fn();
    createWorld(fixture({ metas: [legacy] }), warn, info);
    expect(warn).not.toHaveBeenCalled();
    expect(info).toHaveBeenCalledWith(notice);
  });
  it("reads the original chieldren spelling only as a fallback", () => {
    const payload = fixture({});
    payload.scene.data = { chieldren: { metas: [legacy] } };
    expect([...createWorld(payload, vi.fn()).instances.keys()]).toEqual([
      "left",
    ]);
    payload.scene.data = {
      children: { modules: [] },
      chieldren: { metas: [legacy] },
    };
    expect(() => createWorld(payload, vi.fn())).toThrow(/没有可运行/);
  });
  it("preserves legacy instance UUIDs and script addresses without mutating the payload", () => {
    const payload = fixture({
      metas: [
        legacy,
        {
          type: "Meta",
          parameters: {
            uuid: "right",
            meta: { id: String(id) },
            active: false,
            transform: { position: { x: 3 } },
          },
        },
      ],
    });
    const original = structuredClone(payload);
    const report = vi.fn();
    const world = createWorld(payload, report);
    expect(payload).toEqual(original);
    expect(report).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith(notice);
    expect([...world.instances.keys()]).toEqual(["left", "right"]);
    expect(world.scripts.map((s) => s.index)).toEqual(["left", "right", ""]);
    expect([...world.targets.values()].map((p) => p.action?.index)).toEqual([
      "left",
      "right",
    ]);
    const [a, b] = world.root.children;
    expect(a.position.toArray()).toEqual([0, 0, 0]);
    expect(a.scale.toArray()).toEqual([1, 1, 1]);
    expect(a.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    expect(b.position.x).toBe(3);
    expect(b.visible).toBe(false);
  });
  it("supports Meta entries in serialized modules alongside modern references", () => {
    const payload = fixture({
      modules: [
        legacy,
        { type: "Module", parameters: { uuid: "right", meta_id: id } },
      ],
    });
    payload.scene.data = JSON.stringify(payload.scene.data);
    const report = vi.fn();
    const world = createWorld(payload, report);
    expect([...world.instances.keys()]).toEqual(["left", "right"]);
    expect(report).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith(notice);
  });
  it("prefers modules and explicit meta_id even if stale legacy values exist", () => {
    const payload = fixture({
      modules: [
        { type: "Meta", parameters: { uuid: "modern", id: 999, meta_id: id } },
      ],
      metas: [legacy],
    });
    const report = vi.fn();
    expect([...createWorld(payload, report).instances.keys()]).toEqual([
      "modern",
    ]);
    expect(report).not.toHaveBeenCalled();
    expect(() =>
      createWorld(fixture({ modules: [], metas: [legacy] }), report)
    ).toThrow(/没有可运行/);
    expect(report).not.toHaveBeenCalled();
  });
  it.each([
    { modules: [{ type: "Module", parameters: legacy.parameters }] },
    { metas: [legacy, legacy] },
    { metas: [{ type: "Meta", parameters: { id } }] },
    {
      metas: [
        { type: "Meta", parameters: { uuid: "left", meta: { id: 999 } } },
      ],
    },
    {
      modules: [
        { type: "Meta", parameters: { uuid: "left", id, meta_id: 999 } },
      ],
    },
  ])(
    "requires a unique instance UUID and a payload definition for %o",
    (children) => {
      expect(() => createWorld(fixture(children), vi.fn())).toThrow(
        /缺少实体定义或标识重复/
      );
    }
  );
});

describe("legacy resource references", () => {
  function nodes(...entries: [string, Record<string, unknown>][]) {
    const p = fixture({
      modules: [{ parameters: { uuid: "modern", meta_id: id } }],
    });
    p.metas[0].data = {
      children: {
        entities: entries.map(([type, params], i) => ({
          type,
          parameters: { uuid: String(i), ...params },
        })),
      },
    };
    return p;
  }
  it("resolves per-kind numeric or decimal-string IDs on copies of nested node parameters", () => {
    const p = nodes(
      ["Polygen", { polygen: "7" }],
      ["Sound", { sound: 8 }],
      ["VIDEO", { video: 9 }],
      ["Picture", { picture: "10" }],
      ["Voxel", { voxel: 11 }]
    );
    const original = structuredClone(p);
    const report = vi.fn();
    const world = createWorld(p, report);
    expect(
      [...world.targets.values()].map((n) => String(n.data.resource))
    ).toEqual(["7", "8", "9", "10", "11"]);
    expect(report).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith("已按旧版节点结构读取资源");
    expect(p).toEqual(original);
  });
  it("uses the voxel decoder for early Polygen saves and retains the ID after transparency", () => {
    const p = nodes(
      ["Polygen", { polygen: 9 }],
      ["Polygen", { resource: 9 }],
      ["Polygen", { polygen: 8 }]
    );
    Object.assign(
      (p.metas[0].data as { children: { entities: object[] } }).children
        .entities[0],
      {
        children: {
          components: [{ type: "Transparent", parameters: { alpha: 0.3 } }],
        },
      }
    );
    p.resources = [
      { id: 9, type: "voxel" },
      { id: 8, type: "polygen" },
    ];
    const [old, modern, model] = createWorld(p, vi.fn()).targets.values();
    expect(old.kind).toBe("voxel");
    expect(old.data).toMatchObject({ resource: 9, alpha: 0.3 });
    expect(modern.kind).toBe("voxel");
    expect(model.kind).toBe("polygen");
  });
  it("does not override the current field, cross kinds or interpret arbitrary data as references", () => {
    const p = nodes(
      ["Video", { resource: 12, video: 7 }],
      ["Picture", { video: 8 }],
      ["Text", { text: "9" }],
      ...[
        "",
        "0",
        -1,
        0,
        "-2",
        "1.5",
        1.5,
        "9e2",
        " 9",
        true,
        [1],
        { id: 2 },
      ].map(
        (value) =>
          ["Sound", { sound: value }] as [string, Record<string, unknown>]
      )
    );
    const report = vi.fn();
    const [first, ...rest] = createWorld(p, report).targets.values();
    expect(first.data.resource).toBe(12);
    expect(rest.every((n) => n.data.resource === undefined)).toBe(true);
    expect(report).not.toHaveBeenCalled();
  });
});
