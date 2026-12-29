import { describe, expect, it, vi } from "vitest";
import type { UnityPreviewPayload } from "@/utils/unityPreviewPayload";
import { createLuaRuntime, type Action, type RuntimeOutput } from "@/webxr/lua";
import { createWorld } from "@/webxr/scene";
import { createVoiceCommands } from "@/webxr/voice";

function scene(
  keys: string[],
  instances = ["a"],
  field: "voice" | "action" = "voice"
) {
  const modules = instances.map((uuid) => ({
    parameters: { uuid, meta_id: 1 },
  }));
  const commands = keys.map((key, i) => ({
    type: "Voice",
    parameters: { uuid: "event-" + i, [field]: key },
  }));
  const entities = [
    { type: "Entity", parameters: { uuid: "point" }, children: { commands } },
  ];
  const code = commands
    .map(
      ({ parameters: { uuid } }) =>
        `meta["@${uuid}"] = function(p)
       assert(p.uid == 0 and p:ToString() == "" and p:toString() == "")
       print("${uuid}")
     end`
    )
    .join("\n");
  const world = createWorld(
    {
      scene: { data: { children: { modules } } },
      metas: [{ id: 1, code, data: { children: { entities } } }],
      script: { lua: "" },
    } as unknown as UnityPreviewPayload,
    vi.fn()
  );
  return { world, ...createVoiceCommands(world) };
}

describe("Rokid voice command matching", () => {
  // These groups match the saved key sets. Use a short test handler for every
  // command to check both the selected UUID and the XLua parameter contract.
  const common = ["scaleUp", "scaleDown", "decompose", "reset"];
  it.each([
    [497, "voice", common, ["放 大", "缩小", "分 解", "还原。"]],
    [610, "voice", common, ["FANG DA", "suo xiao", "fen jie", "huan yuan"]],
    [612, "voice", common, [" 放大！", "缩 小。", "分解！", "还 原"]],
    [
      613,
      "voice",
      ["decompose", "reset", "returnMain", "closeTooltip", "openTooltip"],
      ["分解", "还原", "返回 主 界面", "关闭 说明卡", "显示说明卡。"],
    ],
    [
      615,
      "voice",
      ["closeTooltip", "openTooltip", "nextStep"],
      ["关 闭 说 明 卡", "显 示 说 明 卡", "下 一 步"],
    ],
    [
      628,
      "action",
      [
        "showXinglin",
        "bgmOn",
        "bgmOff",
        "sandboxFxOn",
        "sandboxFxOff",
        "scaleUp",
        "scaleDown",
        "goBack",
        "sandboxRotateOn",
        "sandboxRotateOff",
        "campusIntroOn",
        "campusIntroOff",
        "showKaifu",
        "showYuelu",
        "showTianxin",
        "showLunan",
        "showXiaoxiang",
      ],
      [
        "展示 杏林 校区",
        "打开 背景 音乐",
        "关闭 背景音乐",
        "打开 沙盘 特效。",
        "关闭 沙盘 特效",
        "放大",
        "缩小",
        "返回",
        "打开 沙盘 旋转",
        "关闭 沙盘 旋转",
        "打开 校区 介绍",
        "关闭 校区 介绍",
        "展示 开福 校区",
        "展示 岳麓山 校区",
        "展示 天心 校区",
        "展示 麓南 校区",
        "展示 潇湘 校区",
      ],
    ],
    [
      650,
      "action",
      ["decompose", "reset", "scaleUp", "scaleDown"],
      ["分解", "还原", "放大", "缩小"],
    ],
  ] as [number, "voice" | "action", string[], string[]][])(
    "dispatches complete transcripts to the matching handlers for scene %i",
    (_, field, keys, text) => {
      const { world, commands, sendTranscript } = scene(keys, ["a"], field);
      expect(commands).toHaveLength(text.length);
      const output: RuntimeOutput[] = [];
      const vm = createLuaRuntime((message) => output.push(message));
      try {
        vm.accept({ type: "load", scripts: world.scripts });
        for (const t of text)
          expect(
            sendTranscript(t, (action) => vm.accept({ type: "post", action }))
          ).toBe(1);
        expect(output.filter((m) => m.type !== "ready")).toEqual(
          keys.map((_, i) => ({ type: "log", message: "event-" + i }))
        );
      } finally {
        vm.dispose();
      }
    }
  );

  it("does not interpret a partial result, an internal key or an unrelated sentence as a command", () => {
    const { send, sendTranscript } = scene(["scaleUp", "goBack"]);
    const post = vi.fn();
    for (const text of [
      "",
      "。",
      "放",
      "scaleUp",
      "请 放大",
      "返回主界面",
      "放大，返回",
      "fang da le",
    ])
      expect(sendTranscript(text, post)).toBe(0);
    expect(send("放 大", post)).toBe(0);
    expect(post).not.toHaveBeenCalled();
    expect(send("scaleUp", post)).toBe(1);
  });

  it("prefers a literal custom phrase over punctuation, pinyin and Han token normalization", () => {
    const { sendTranscript } = scene([
      "scaleUp",
      "放大。",
      "fang da",
      "放 大",
      "Go Home",
    ]);
    const sent: string[] = [];
    for (const text of [
      "放大",
      "放大。",
      "fang da",
      "放 大",
      "Go Home!",
      "go home",
    ])
      sendTranscript(text, (action) => sent.push(action.uuid));
    expect(sent).toEqual([
      "event-0",
      "event-1",
      "event-2",
      "event-3",
      "event-4",
    ]);
  });

  it("deduplicates equivalent bindings per point and snapshots enabled listeners once per result", () => {
    const { world, commands, sendTranscript } = scene(
      ["scaleUp", "放大"],
      ["a", "b"]
    );
    const b = world.instances.get("b")!.get("point")!.object.parent!;
    const sent: Action[] = [];
    const receive = (action: Action) => {
      b.visible = false;
      sent.push(action);
    };
    expect(commands).toEqual(["放大"]);
    expect(sendTranscript("放大", receive)).toBe(2);
    expect(sendTranscript("放大", receive)).toBe(1);
    b.visible = true;
    expect(sendTranscript("放大", receive)).toBe(2);
    expect(sent.map((a) => a.index)).toEqual(["a", "b", "a", "a", "b"]);
    expect(sent.every((a) => a.uuid === "event-1")).toBe(true);
  });
});
