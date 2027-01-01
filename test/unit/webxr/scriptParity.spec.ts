import { Group } from "three";
import { describe, expect, it, vi } from "vitest";
import { createLuaRuntime, type RuntimeOutput } from "@/webxr/lua";
import { Effects, resolvePreviewHandler } from "@/webxr/effects";
import { previewSource } from "@/webxr/blockly";

const from = "00000000-0000-0000-0000-000000000001";
const to = "00000000-0000-0000-0000-000000000002";
const missingTime = `  _G.task.execute(_G.tween.to_object((_G.helper.handler(index, '${from}')), (_G.helper.handler(index, '${to}')), , "LINEAR"))`;

function run(source: string) {
  const out: RuntimeOutput[] = [];
  const vm = createLuaRuntime((m) => out.push(m));
  try {
    vm.accept({ type: "load", scripts: [{ source, index: "A", events: {} }] });
    vm.accept({ type: "post", action: { index: "A", uuid: "tap" } });
    for (const m of out) {
      if (out.length > 64) throw Error("unexpected loop");
      if (m.type === "task") vm.accept({ type: "complete", id: m.id });
    }
    return out;
  } finally {
    vm.dispose();
  }
}

describe("Unity script compatibility", () => {
  it("prefers the exact instance then the first active UUID match, never an empty key", () => {
    const a = { object: new Group() },
      b = { object: new Group() },
      c = { object: new Group() };
    const parent = new Group();
    parent.add(a.object);
    parent.visible = false;
    const instances = new Map([
      ["A", new Map([[from, a]])],
      ["B", new Map([[from, b]])],
      ["C", new Map([[from, c]])],
    ]);
    const lookup = (index: string, uuid = from) =>
      resolvePreviewHandler(instances, index, uuid);
    expect(lookup("A")).toBe(a);
    expect(lookup("C")).toBe(c);
    expect(lookup("")).toBe(b);
    b.object.visible = false;
    expect(lookup("old-id")).toBe(c);
    c.object.visible = false;
    expect(lookup("")).toBe(a);
    expect(lookup("A", "")).toBeUndefined();
    expect(lookup("A", to)).toBeUndefined();
  });

  it("executes top-level statements before binding the instance for init and events", () => {
    const out = run(
      [
        "local h = helper.handler(index, '')",
        "polygen.play_animation(h, 'idle')",
        "is_playing=true",
        "meta['@init']=function() print(index,is_playing) end",
        "meta['@tap']=function() print(index) end",
      ].join("\n")
    );
    expect(out).toEqual([
      {
        type: "command",
        command: {
          op: "polygen.play_animation",
          args: [{ index: "", uuid: "" }, "idle"],
        },
      },
      { type: "log", message: "A\tfalse" },
      { type: "ready" },
      { type: "log", message: "A" },
    ]);
  });

  it("skips just an unselected animation, sound or tween, even when there is one possible target", async () => {
    const resolve = vi.fn(() => ({ object: new Group() }));
    const warn = vi.fn();
    const fx = new Effects(resolve, warn);
    const unselected = { index: "A", uuid: "" };
    try {
      fx.command({ op: "polygen.play_animation", args: [unselected, "idle"] });
      await fx.task({
        op: "tween.to_data",
        args: [unselected, {}, 0.6, "LINEAR"],
      });
      expect(resolve).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledTimes(2);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("目标未选择"));
      await fx.task({
        op: "tween.to_object",
        args: [{ index: "A", uuid: from }, unselected, 1, "LINEAR"],
      });
      expect(resolve).toHaveBeenCalledTimes(1);
      fx.command({ op: "sound.play", args: [unselected] });
      expect(resolve).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledTimes(4);
      expect(warn).toHaveBeenLastCalledWith(
        expect.stringMatching(/^sound.play 目标未选择/)
      );
    } finally {
      fx.dispose();
    }
  });

  it("distinguishes an empty Blockly selection from a dangling UUID while preserving subsequent commands", () => {
    const animation = (Polygen: string) => ({
      type: "play_animation",
      fields: { animation: "idle" },
      inputs: {
        polygen: { block: { type: "polygen_entity", fields: { Polygen } } },
      },
    });
    const workspace = {
      blocks: {
        blocks: [
          { ...animation(""), next: { block: animation(from) } },
          animation(to),
        ],
      },
    };
    const warn = vi.fn();
    const source = previewSource(
      "meta",
      "",
      workspace,
      warn,
      (id) => id === from
    );
    expect(warn.mock.calls.map(([m]) => m)).toEqual([
      expect.stringContaining("积木引用的节点标识为空"),
      expect.stringContaining("不存在的实体节点"),
    ]);
    expect(
      run(source).flatMap((m) =>
        m.type === "command" ? [m.command.args[0]] : []
      )
    ).toMatchObject([{ uuid: "" }, { uuid: from }, { uuid: to }]);
  });

  it.each(["\n", "\r\n"])(
    "restores only the parser-reported old tween on %j lines",
    (newline) => {
      const source = [
        "local text = [=[",
        missingTime,
        "]=]",
        "--[[",
        missingTime,
        "]]",
        "meta['@init'] = function()",
        "  task.execute(task.sleep(0.5))",
        missingTime,
        "  print('done')",
        "end",
        "meta['@tap'] = function() print(text) end",
      ].join(newline);
      expect(run(source)).toEqual([
        {
          type: "error",
          message: expect.stringMatching(/^已恢复旧版补间时长.*第 9 行.*1 秒/),
        },
        { type: "task", id: 1, task: { op: "sleep", args: [0.5] } },
        { type: "ready" },
        { type: "log", message: missingTime + "\n" },
        {
          type: "task",
          id: 2,
          task: {
            op: "tween.to_object",
            args: [
              { index: "A", uuid: from },
              { index: "A", uuid: to },
              1,
              "LINEAR",
            ],
          },
        },
        { type: "log", message: "done" },
      ]);
    }
  );

  it("leaves valid zero-duration calls and literal text alone", () => {
    const zero = missingTime.replace(", ,", ", 0,");
    const out = run(["print([[" + missingTime + "]])", zero].join("\n"));
    expect(out).toEqual([
      { type: "log", message: missingTime },
      {
        type: "task",
        id: 1,
        task: {
          op: "tween.to_object",
          args: [
            { index: "", uuid: from },
            { index: "", uuid: to },
            0,
            "LINEAR",
          ],
        },
      },
      { type: "ready" },
    ]);
  });

  it.each([
    missingTime.replace(from, ""),
    missingTime.replace("LINEAR", "custom"),
    missingTime + "; print('extra')",
    missingTime + "\n" + "not valid lua",
    missingTime + "\n" + missingTime,
    "print(1, ,2)",
  ])(
    "does not run partially recovered scripts or guess a non-generator expression %s",
    (line) => {
      expect(run("print('before')\n" + line)).toEqual([
        {
          type: "error",
          message: expect.stringMatching(/:2: unexpected symbol near ','/),
        },
        { type: "ready" },
      ]);
    }
  );
});
describe("Unity tooltip overloads", () => {
  it("keeps the old global boolean distinct from an explicit node list, including inactive objects", () => {
    const a = { object: new Group(), tooltip: new Group() };
    const b = { object: new Group(), tooltip: new Group() };
    b.object.visible = false;
    const warn = vi.fn();
    const fx = new Effects(({ uuid }) => (uuid === from ? a : b), warn);
    fx.register(a);
    fx.register(b);
    const states: boolean[][] = [];
    const vm = createLuaRuntime((m) => {
      if (m.type === "error") warn(m.message);
      if (m.type === "command") {
        fx.command(m.command);
        states.push([a.tooltip.visible, b.tooltip.visible]);
      }
    });
    try {
      const source = [
        "meta['@init']=function() point.set_tooltips_visual(false) end",
        "meta['@tap']=function()",
        "  point.set_tooltips_visual({helper.handler(index, '" +
          from +
          "')},true)",
        "  point.set_tooltips_visual({},false)",
        "  point.set_tooltips_visual(true)",
        "end",
      ].join("\n");
      vm.accept({
        type: "load",
        scripts: [{ source, index: "A", events: {} }],
      });
      vm.accept({ type: "post", action: { index: "A", uuid: "tap" } });
      expect(warn).not.toHaveBeenCalled();
      expect(states).toEqual([
        [false, false],
        [true, false],
        [true, true],
      ]);
      expect(b.object.visible).toBe(false);
    } finally {
      fx.dispose();
      vm.dispose();
    }
  });
});
