import { describe, expect, it, vi } from "vitest";
import type { UnityPreviewPayload } from "@/utils/unityPreviewPayload";
import { createWorld } from "@/webxr/scene";

const empty = {
  type: "Toolbar",
  parameters: { uuid: "toolbar", destroy: false },
  children: { buttons: [] },
};

function inspect(addons: unknown[]) {
  const modules = [{ parameters: { meta_id: 1, uuid: "instance" } }];
  const entities = [
    { type: "Voxel", parameters: { uuid: "model", resource: 2 } },
  ];
  const payload = {
    scene: { data: { children: { modules } } },
    metas: [{ id: 1, data: { children: { entities, addons } } }],
    script: { lua: "" },
  } as unknown as UnityPreviewPayload;
  const original = structuredClone(payload);
  const report = vi.fn();
  const world = createWorld(payload, report);
  expect(world.instances.get("instance")?.get("model")?.kind).toBe("voxel");
  expect(payload).toEqual(original);
  return report;
}

describe("Toolbar addons in saved entities", () => {
  it("accepts an explicitly empty, non-destructive toolbar without inventing controls", () => {
    expect(inspect([empty])).not.toHaveBeenCalled();
  });

  it("retains warnings for actual buttons, destroy requests, missing data and unrelated addons", () => {
    const button = {
      type: "Button",
      parameters: { uuid: "show", title: "展示" },
    };
    for (const addon of [
      { ...empty, children: { buttons: [button] } },
      { ...empty, parameters: { uuid: "clear", destroy: true } },
      { ...empty, children: {} },
      { ...empty, type: "ImageTarget" },
    ]) {
      expect(inspect([empty, addon])).toHaveBeenCalled();
    }
  });
});

it("distinguishes old inert action labels from a bound input", () => {
  const button = {
    type: "Button",
    parameters: {
      action: "expand",
      parameter: "",
      uuid: "tool",
      title: "展示",
    },
  };
  const toolbar = (b: typeof button) => ({
    ...empty,
    children: { buttons: [b] },
  });
  expect(inspect([toolbar(button)])).not.toHaveBeenCalled();
  const bound = {
    ...button,
    parameters: { ...button.parameters, action_parameter: "go" },
  };
  expect(inspect([toolbar(bound)])).toHaveBeenCalledWith(
    expect.stringContaining("附加组件")
  );
});
