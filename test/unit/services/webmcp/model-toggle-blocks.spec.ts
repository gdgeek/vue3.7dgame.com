import { describe, expect, it } from "vitest";
import { Group } from "three";
import {
  buildModelToggleBlocks,
  verifyModelToggleBlocks,
} from "@/services/webmcp/model-toggle-blocks";
import { compileWorkspace } from "@/webxr/blockly";
import { createLuaRuntime, type RuntimeOutput } from "@/webxr/lua";
import { Effects } from "@/webxr/effects";

const node = "model-node";
const button = "button-component";

describe("editable model click behaviour", () => {
  it("keeps references intact when Blockly adds IDs and changes canvas positions", () => {
    const workspace = buildModelToggleBlocks(node, button);
    const roundTrip = JSON.parse(JSON.stringify(workspace));
    roundTrip.blocks.blocks[1].x += 100;
    roundTrip.blocks.blocks[1].id = "new-block-id";
    roundTrip.backpack = [];
    expect(verifyModelToggleBlocks(roundTrip, node, button)).toBe(true);
    expect(verifyModelToggleBlocks(roundTrip, "other", button)).toBe(false);
    expect(verifyModelToggleBlocks(roundTrip, node, "other")).toBe(false);
    expect(verifyModelToggleBlocks(roundTrip, node, button, 2)).toBe(false);
    roundTrip.blocks.blocks.push(roundTrip.blocks.blocks[1]);
    expect(verifyModelToggleBlocks(roundTrip, node, button)).toBe(false);
    roundTrip.blocks.blocks.pop();
    roundTrip.blocks.blocks[1].disabled = true;
    expect(verifyModelToggleBlocks(roundTrip, node, button)).toBe(false);
    roundTrip.blocks.blocks[1] = workspace.blocks.blocks[1];
    roundTrip.variables[0].id = "other";
    expect(verifyModelToggleBlocks(roundTrip, node, button)).toBe(false);
  });

  it("requires distinct node and action IDs, and finite positive scales", () => {
    expect(() => buildModelToggleBlocks(node, node)).toThrow();
    expect(() => buildModelToggleBlocks("", button)).toThrow();
    expect(() => buildModelToggleBlocks(node, "x\ny")).toThrow();
    for (const scale of [0, -1, NaN, Infinity, Number.MAX_VALUE])
      expect(() => buildModelToggleBlocks(node, button, scale)).toThrow();
  });

  it("runs repeated clicks in WebXR Lua and restores a non-unit model without moving its instance", async () => {
    const workspace = buildModelToggleBlocks(node, button, 0.5);
    const { source, references } = compileWorkspace(workspace, "meta");
    expect([...references]).toEqual([node]);
    const index = "display";
    const placement = new Group();
    const object = new Group();
    object.scale.setScalar(0.5);
    placement.position.set(0, 1.5, -3);
    placement.add(object);
    const errors: string[] = [];
    const tasks: Extract<RuntimeOutput, { type: "task" }>[] = [];
    const effects = new Effects(
      (r) => (r.uuid === node && r.index === index ? { object } : undefined),
      (message) => errors.push(message)
    );
    const vm = createLuaRuntime((message) => {
      if (message.type === "task") tasks.push(message);
      if (message.type === "error" || message.type === "fatal")
        errors.push(message.message);
    });
    try {
      vm.accept({ type: "load", scripts: [{ source, index, events: {} }] });
      for (const expected of [0.75, 0.5, 0.75, 0.5]) {
        vm.accept({ type: "post", action: { index, uuid: button } });
        expect(tasks).toHaveLength(1);
        const { id, task } = tasks.shift()!;
        expect(task.op).toBe("tween.to_data");
        const done = effects.task(task);
        effects.update(0.5);
        await done;
        vm.accept({ type: "complete", id });
        expect(object.scale.toArray()).toEqual([expected, expected, expected]);
        expect(placement.position.toArray()).toEqual([0, 1.5, -3]);
        expect(errors).toEqual([]);
      }
    } finally {
      vm.dispose();
      effects.dispose();
    }
  });
});
