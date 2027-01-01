import { describe, it, expect, vi } from "vitest";
import { compileWorkspace, previewSource } from "@/webxr/blockly";
import { createLuaRuntime, type RuntimeOutput } from "@/webxr/lua";
import { normalizeUnityPreviewMetaLua } from "@/utils/unityPreviewLua";
const plug = (block: unknown) => ({ block });
const num = (NUM: number) => ({ type: "math_number", fields: { NUM } });
const bool = { type: "logic_boolean", fields: { BOOL: "TRUE" } };
const workspace = (...blocks: unknown[]) => ({
  blocks: { languageVersion: 0, blocks },
});
const event = (Action: string, content: unknown) => ({
  type: "action_trigger",
  fields: { Action },
  inputs: { content: plug(content) },
});
const entity = (Entity: string) => ({ type: "entity", fields: { Entity } });
const visibility = (id: string) => ({
  type: "visual_execute",
  inputs: { entity: plug(entity(id)), bool: plug(bool) },
});
const run = (task: unknown) => ({
  type: "run_task",
  inputs: { content: plug(task) },
});
const sound = {
  type: "play_sound",
  inputs: { sound: plug({ type: "sound_entity", fields: { Sound: "tone" } }) },
};
function execute(meta: unknown, verse?: unknown, action = "click") {
  const out: RuntimeOutput[] = [];
  const vm = createLuaRuntime((m) => out.push(m));
  try {
    const scripts = [
      {
        index: "instance",
        events: {},
        source: compileWorkspace(meta, "meta").source,
      },
    ];
    if (verse)
      scripts.push({
        index: "",
        events: {},
        source: compileWorkspace(verse, "verse").source,
      });
    vm.accept({ type: "load", scripts });
    vm.accept({ type: "post", action: { index: "instance", uuid: action } });
    for (const msg of out) {
      if (out.length > 64) throw Error("too many tasks");
      if (msg.type === "task") vm.accept({ type: "complete", id: msg.id });
    }
    expect(out.filter((m) => m.type === "error")).toEqual([]);
    return out;
  } finally {
    vm.dispose();
  }
}
describe("Blockly recovery for a missing Lua projection", () => {
  it("passes signals through a verse and back to the proper instance", () => {
    const meta = workspace(
      event("click", { type: "output_event", fields: { Output: "success" } }),
      event("receive", sound)
    );
    const verse = workspace({
      type: "input_signal",
      fields: { Event: "instance:success" },
      inputs: {
        content: plug({
          type: "output_signal",
          fields: {
            Output: JSON.stringify({ index: "instance", uuid: "receive" }),
          },
        }),
      },
    });
    const messages = execute(JSON.stringify(meta), verse);
    expect(
      messages.flatMap((m) => (m.type === "log" ? [m.message] : []))
    ).toEqual(["click", "instance:success", "receive"]);
    expect(messages.at(-1)).toMatchObject({
      command: {
        op: "sound.play",
        args: [{ index: "instance", uuid: "tone" }],
      },
    });
  });
  it("keeps a negative base inside the power operation in Lua", () => {
    const square = {
      type: "math_arithmetic",
      fields: { OP: "POWER" },
      inputs: { A: plug(num(-2)), B: plug(num(2)) },
    };
    const equal = {
      type: "logic_compare",
      fields: { OP: "EQ" },
      inputs: { A: plug(square), B: plug(num(4)) },
    };
    const out = execute(
      workspace(
        event("click", {
          type: "controls_if",
          inputs: { IF0: plug(equal), DO0: plug(visibility("panel")) },
        })
      )
    );
    expect(
      out.some(
        (m) => m.type === "command" && m.command.op === "point.set_visual"
      )
    ).toBe(true);
  });
  it("uses saved variable IDs, repeated statements, shadow inputs and no-argument procedures", () => {
    const variable = { VAR: { id: "custom" } };
    const set = {
      type: "variables_set",
      fields: variable,
      inputs: { VALUE: plug(num(2)) },
    };
    const condition = {
      type: "logic_compare",
      fields: { OP: "EQ" },
      inputs: {
        A: plug({ type: "variables_get", fields: variable }),
        B: { shadow: num(2) },
      },
    };
    const def = {
      type: "procedures_defnoreturn",
      fields: { NAME: "start" },
      inputs: {
        STACK: plug({
          type: "controls_if",
          inputs: { IF0: plug(condition), DO0: plug(visibility("panel")) },
        }),
      },
    };
    const repeat = {
      type: "controls_repeat_ext",
      inputs: {
        TIMES: plug(num(3)),
        DO: plug({
          type: "procedures_callnoreturn",
          extraState: { name: "start" },
        }),
      },
    };
    const code = {
      ...workspace(event("click", repeat), set, def),
      variables: [{ name: "计数器", id: "custom" }],
    };
    const out = execute(code);
    expect(
      out.filter(
        (m) => m.type === "command" && m.command.op === "point.set_visual"
      )
    ).toHaveLength(3);
  });
  it("keeps old tween time fields and current numeric inputs, transform data and task order", () => {
    const vec = (k: number) =>
      plug({
        type: "vector3_data",
        inputs: { X: plug(num(k)), Y: plug(num(k)), Z: plug(num(k)) },
      });
    const fields = { Time: 0.5, Easy: "BOUNCE_OUT" };
    const tween = {
      type: "task-tween-to-data",
      fields,
      inputs: {
        From: plug(entity("a")),
        Transform: plug({
          type: "transform_data",
          inputs: { position: vec(2), rotate: vec(0), scale: vec(1) },
        }),
      },
    };
    const next = {
      type: "task-tween",
      fields,
      inputs: {
        From: plug(entity("b")),
        To: plug(entity("c")),
        Time: plug(num(4)),
      },
    };
    const list = {
      type: "lists_create_with",
      extraState: { itemCount: 2 },
      inputs: { ADD0: plug(tween), ADD1: plug(next) },
    };
    const out = execute(
      workspace(
        event(
          "click",
          run({
            type: "task_array",
            fields: { ArrayType: "LIST" },
            inputs: { TaskArray: plug(list) },
          })
        )
      )
    );
    const tasks = out.flatMap((m) => (m.type === "task" ? [m.task] : []));
    expect(tasks).toMatchObject([
      {
        op: "tween.to_data",
        args: [
          { uuid: "a" },
          { position: { x: 2 }, scale: { y: 1 } },
          0.5,
          "BOUNCE_OUT",
        ],
      },
      {
        op: "tween.to_object",
        args: [{ uuid: "b" }, { uuid: "c" }, 4, "BOUNCE_OUT"],
      },
    ]);
  });
  it("treats user content as literals and cannot inject Lua from a field", () => {
    const id = 'x")\nerror("injected")\n--\\路径';
    const out = execute(workspace(event("click", visibility(id))));
    expect(out.at(-1)).toMatchObject({
      command: { op: "point.set_visual", args: [{ uuid: id }, true] },
    });
  });
  it("treats a Blockly language version with no root list as an empty editor", () => {
    const warn = vi.fn();
    const empty = normalizeUnityPreviewMetaLua("");
    expect(
      previewSource("meta", empty, { blocks: { languageVersion: 0 } }, warn)
    ).toBe(empty);
    expect(warn).not.toHaveBeenCalled();
  });
  it("preserves saved Lua, does not execute a prefix of an unknown graph and warns for unbound references", () => {
    const warn = vi.fn();
    const invalid = workspace(
      event("event", { ...sound, next: plug({ type: "unsupported" }) })
    );
    expect(previewSource("meta", "print(2)", invalid, warn)).toBe("print(2)");
    expect(warn).not.toHaveBeenCalled();
    const empty = normalizeUnityPreviewMetaLua("");
    expect(previewSource("meta", empty, invalid, warn)).toBe(empty);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("Blockly"));
    const raw = workspace(event("click", visibility("")));
    const before = structuredClone(raw);
    expect(previewSource("meta", empty, raw, warn, () => false)).toContain(
      "set_visual"
    );
    expect(raw).toEqual(before);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("节点"));
  });
  it("rejects malformed operators, disabled blocks, invalid fields and recursive graphs", () => {
    const recursive = { ...sound, next: { block: {} as unknown } };
    recursive.next.block = recursive;
    for (const item of [
      { ...sound, enabled: false },
      {
        type: "controls_if",
        inputs: {
          IF0: plug({ type: "logic_compare", fields: { OP: "__proto__" } }),
        },
      },
      run({
        type: "sleep_task",
        inputs: {
          Time: plug({ type: "math_number", fields: { NUM: "0);error(1)" } }),
        },
      }),
      recursive,
    ])
      expect(() =>
        compileWorkspace(workspace(event("click", item)), "meta")
      ).toThrow();
  });
});
