import { createApp, nextTick } from "vue";
import WebXRPreviewDialog from "@/components/WebXRPreviewDialog.vue";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { UnityPreviewPayload } from "@/utils/unityPreviewPayload";
import { createLuaRuntime, type RuntimeOutput } from "@/webxr/lua";
import { createWorld } from "@/webxr/scene";
import { createVoiceCommands, localVoice } from "@/webxr/voice";

function fixture() {
  const modules = ["a", "b"].map((uuid) => ({
    parameters: { uuid, meta_id: 2 },
  }));
  const components = [
    { uuid: "old", voice: "scaleUp" },
    {
      uuid: "latest",
      action: "scaleUp",
      voice: "scaleDown",
      parameter: "ignore",
    },
    { uuid: "home", voice: "returnMain" },
    { uuid: "custom", voice: "演示" },
    { uuid: "bad" },
  ].map((parameters) => ({ type: "Voice", parameters }));
  const commands = [
    { type: "voice", parameters: { uuid: "tip", voice: "closeTooltip" } },
  ];
  const entities = [
    {
      type: "Text",
      parameters: { uuid: "p" },
      children: { components, commands },
    },
  ];
  const code = `meta['@latest']=function(p)
    assert(type(p)=='userdata' and p.uid==0 and p:ToString()=='' and p:toString()=='')
    print('received-'..index)
  end`;
  const payload = {
    scene: { data: { children: { modules } } },
    metas: [{ id: 2, code, data: { children: { entities } } }],
    script: { lua: "" },
  } as unknown as UnityPreviewPayload;
  const report = vi.fn();
  const info = vi.fn();
  const world = createWorld(payload, report, info);
  return { world, report, info, ...createVoiceCommands(world) };
}

describe("Unity VoiceData and VoiceEffect", () => {
  it("uses action before voice, keeps custom phrases and sends StringParameter to each Lua instance once", () => {
    const { world, commands, send, report, info } = fixture();
    expect(commands).toEqual(["放大", "返回主界面", "演示", "关闭说明卡"]);
    expect(info).toHaveBeenCalledOnce();
    expect(info).toHaveBeenCalledWith(
      expect.stringContaining("已注册语音口令")
    );
    expect(report).toHaveBeenCalledWith(
      expect.stringContaining("组件 voice 缺少")
    );
    const output: RuntimeOutput[] = [];
    const vm = createLuaRuntime((m) => output.push(m));
    try {
      vm.accept({ type: "load", scripts: world.scripts });
      expect(
        send("放大", (action) => vm.accept({ type: "post", action }))
      ).toBe(2);
      expect(output.filter((m) => m.type !== "ready")).toEqual([
        { type: "log", message: "received-a" },
        { type: "log", message: "received-b" },
      ]);
    } finally {
      vm.dispose();
    }
  });
  it("checks the current active hierarchy and matches complete commands only", () => {
    const { world, send } = fixture();
    const [a, b] = [...world.targets.values()];
    a.object.parent!.visible = false;
    b.object.visible = false;
    const post = vi.fn();
    expect(send("放大", post)).toBe(0);
    b.object.visible = true;
    expect(send("请放大", post)).toBe(0);
    expect(send("scaleDown", post)).toBe(0);
    expect(send("scaleUp", post)).toBe(1);
    expect(post).toHaveBeenCalledWith({
      index: "b",
      uuid: "latest",
      parameterKind: "StringParameter",
      parameter: "",
    });
    a.object.parent!.visible = true;
    expect(send("演示", post)).toBe(2);
    expect(send("关闭说明卡", post)).toBe(2);
  });
});

function recognition() {
  const started = vi.fn(),
    aborted = vi.fn();
  class Engine {
    static available = vi.fn().mockResolvedValue("available");
    static last: Engine;
    private local = false;
    get processLocally() {
      return this.local;
    }
    set processLocally(value: boolean) {
      this.local = value;
    }
    lang = "";
    onresult: ((event: unknown) => void) | null = null;
    onend: (() => void) | null = null;
    start() {
      Engine.last = this;
      started(this.lang, this.processLocally);
    }
    abort = aborted;
    result(isFinal: boolean) {
      this.onresult?.({
        resultIndex: 0,
        results: [{ isFinal, 0: { transcript: "放大。" } }],
      });
    }
  }
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("SpeechRecognition", Engine);
  return { Engine, started, aborted };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
describe("on-device Chinese recognition", () => {
  it("keeps manual commands usable in the headless shell without probing speech", async () => {
    const { Engine } = recognition();
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(
      "Mozilla/5.0 HeadlessChrome/143.0.7499.4"
    );
    expect(await localVoice()).toBeUndefined();
    expect(Engine.available).not.toHaveBeenCalled();
  });
  it("probes the local language pack without starting, then accepts one final result", async () => {
    const { Engine, started } = recognition();
    const listen = await localVoice();
    expect(Engine.available).toHaveBeenCalledWith({
      langs: ["zh-CN"],
      processLocally: true,
    });
    expect(started).not.toHaveBeenCalled();
    const done = vi.fn();
    listen!(done);
    expect(started).toHaveBeenCalledWith("zh-CN", true);
    Engine.last.result(false);
    expect(done).not.toHaveBeenCalled();
    Engine.last.result(true);
    Engine.last.onend?.();
    expect(done).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledWith("放大。");
  });
  it("accepts each continuous final once, including repeated commands at new result indices", async () => {
    const { Engine, aborted } = recognition();
    const listen = await localVoice();
    const done = vi.fn();
    const cancel = listen!(done, true);
    const receive = Engine.last.onresult!;
    const final = { isFinal: true, 0: { transcript: "放大。" } };
    receive({ resultIndex: 0, results: [final, { isFinal: false }] });
    receive({ resultIndex: 0, results: [final, final] });
    cancel();
    receive({ resultIndex: 2, results: [final, final, final] });
    expect(done.mock.calls).toEqual([["放大。"], ["放大。"]]);
    expect(aborted).toHaveBeenCalledOnce();
  });
  it("checks actual loaded Lua functions without invoking them or guessing from text", () => {
    const events: RuntimeOutput[] = [];
    const vm = createLuaRuntime((m) => events.push(m));
    try {
      vm.accept({
        type: "load",
        scripts: [
          {
            index: "m",
            events: {},
            source:
              "local k='a';meta['@'..k]=function()print('not during audit')end; -- @missing",
          },
          { index: "", events: {}, source: "verse['#m:b']=function()end" },
        ],
        voiceBindings: ["a", "b", "missing"].map((uuid) => ({
          index: "m",
          uuid,
        })),
      });
      expect(events).toEqual([
        { type: "error", message: "语音口令初始化时未绑定脚本回调 1/3" },
        { type: "ready" },
      ]);
    } finally {
      vm.dispose();
    }
  });
  it("ignores delayed events after cancellation", async () => {
    const { Engine, aborted } = recognition();
    const done = vi.fn();
    const listen = await localVoice();
    const cancel = listen!(done);
    cancel();
    Engine.last.result(true);
    Engine.last.onend?.();
    expect(aborted).toHaveBeenCalledOnce();
    expect(done).not.toHaveBeenCalled();
  });
  it("refuses insecure, legacy, unavailable, denied and cloud-only recognizers", async () => {
    const { Engine, started } = recognition();
    vi.stubGlobal("isSecureContext", false);
    expect(await localVoice()).toBeUndefined();
    vi.stubGlobal("isSecureContext", true);
    vi.stubGlobal(
      "SpeechRecognition",
      class {
        static available = Engine.available;
      }
    );
    expect(await localVoice()).toBeUndefined();
    expect(Engine.available).not.toHaveBeenCalled();
    vi.stubGlobal("SpeechRecognition", Engine);
    Engine.available
      .mockResolvedValueOnce("downloadable")
      .mockRejectedValueOnce(Error("denied"));
    expect(await localVoice()).toBeUndefined();
    expect(await localVoice()).toBeUndefined();
    vi.spyOn(Engine.prototype, "processLocally", "get").mockReturnValue(false);
    const listen = await localVoice();
    expect(() => listen!(vi.fn())).toThrow("本机识别不可用");
    expect(started).not.toHaveBeenCalled();
  });
});

const sendVoice = vi.hoisted(() => vi.fn(() => 1));
const startPlayer = vi.hoisted(() =>
  vi.fn((hooks: { ready(): void; failed(message: string): void }) =>
    hooks.ready()
  )
);
vi.mock("@/webxr/player", () => ({
  startPreview: (
    _node: HTMLElement,
    _payload: UnityPreviewPayload,
    hooks: { ready(): void; failed(message: string): void }
  ) => {
    startPlayer(hooks);
    return { voiceCommands: ["放大"], sendVoice, dispose: vi.fn() };
  },
}));

it("keeps the voice control in place and blocks duplicate restarts until ready or failed", async () => {
  const host = document.createElement("div");
  const app = createApp(WebXRPreviewDialog, {
    embedded: true,
    payload: { scene: { name: "语音测试" } },
  });
  const controls = () =>
    Array.from(host.querySelectorAll<HTMLButtonElement>("header button"));
  try {
    app.mount(host);
    await nextTick();
    const voice = controls().find((b) => b.textContent?.trim() === "语音口令")!;
    const restart = controls().find(
      (b) => b.textContent?.trim() === "重新运行"
    )!;
    startPlayer.mockImplementationOnce(() => {});
    restart.click();
    await nextTick();
    expect(controls()).toContain(voice);
    expect(voice.disabled).toBe(true);
    expect(restart.disabled).toBe(true);
    const initializations = startPlayer.mock.calls.length;
    restart.click();
    expect(startPlayer).toHaveBeenCalledTimes(initializations);
    startPlayer.mock.calls.at(-1)![0].failed("脚本初始化失败");
    await nextTick();
    expect(restart.disabled).toBe(false);
    restart.click();
    await nextTick();
    expect(voice.disabled).toBe(false);
    expect(restart.disabled).toBe(false);
  } finally {
    app.unmount();
  }
});

it("keeps text and button input available on denial and cancels capture on restart and close", async () => {
  const { Engine, started, aborted } = recognition();
  Engine.available.mockRejectedValueOnce(Error("denied"));
  const host = document.createElement("div");
  const app = createApp(WebXRPreviewDialog, {
    payload: { scene: { name: "语音测试" } },
  });
  const button = (label: string) =>
    Array.from(host.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === label
    )!;
  async function open() {
    button("语音口令").click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  // jsdom does not implement the native dialog methods.
  const proto = HTMLDialogElement.prototype;
  const original = { showModal: proto.showModal, close: proto.close };
  Object.assign(proto, { showModal: vi.fn(), close: vi.fn() });
  try {
    document.body.append(host);
    app.mount(host);
    await nextTick();
    await open();
    expect(button("说出口令")).toBeUndefined();
    button("放大").click();
    expect(sendVoice).toHaveBeenCalledWith("放大");
    const input = host.querySelector("input")!;
    input.value = "scaleUp";
    input.dispatchEvent(new Event("input"));
    await nextTick();
    button("发送").click();
    expect(sendVoice).toHaveBeenLastCalledWith("scaleUp");
    host
      .querySelector<HTMLButtonElement>('[aria-label="关闭语音口令"]')!
      .click();
    await nextTick();
    await open();
    expect(started).not.toHaveBeenCalled();
    button("说出口令").click();
    expect(started).toHaveBeenCalledOnce();
    button("重新运行").click();
    await nextTick();
    expect(host.querySelector("input")).toBeNull();
    expect(aborted).toHaveBeenCalledOnce();
    Engine.last.result(true);
    expect(sendVoice).toHaveBeenCalledTimes(2);
    await open();
    button("说出口令").click();
  } finally {
    app.unmount();
    host.remove();
    Object.assign(proto, original);
  }
  expect(aborted).toHaveBeenCalledTimes(2);
});
