import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, type App } from "vue";
import SubtitleLibrary from "@/views/subtitle/SubtitleLibrary.vue";

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), post: vi.fn() }));
vi.mock("@/utils/request", () => ({ default: api }));
vi.mock("@/views/subtitle/SubeditPanel.vue", () => ({
  default: { render: () => null },
}));
vi.mock("@/views/subtitle/uploadSubtitle", () => ({ uploadSubtitle: vi.fn() }));

const asset = {
  id: 22,
  fileId: 88,
  name: "字幕A",
  info: { cueCount: 1, durationMs: 3200 },
};
const page = (name = asset.name) => ({
  data: { items: [{ ...asset, name }], total: 50 },
});
const detail = (text: string) => ({
  data: { ...asset, cues: [{ startMs: 1, endMs: 3200, text }] },
});
function pending<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
async function tick() {
  await Promise.resolve();
  await nextTick();
  await nextTick();
}

let app: App | undefined;
async function mount() {
  const host = document.createElement("div");
  app = createApp(SubtitleLibrary);
  app.config.globalProperties.$t = (key: string) =>
    key === "tools.retry" ? "重试" : key;
  app.directive("loading", {});
  app.component("ElInput", { render: () => h("input") });
  app.component("ElTable", {
    props: { data: Array },
    setup(props, { slots }) {
      return () => h("div", props.data?.length ? slots.default?.() : []);
    },
  });
  app.component("ElTableColumn", {
    setup(_, { slots }) {
      return () => h("div", slots.default?.({ row: asset }));
    },
  });
  app.component("ElPagination", {
    props: { currentPage: { type: Number, required: true } },
    emits: ["update:currentPage"],
    setup(props, { emit }) {
      return () =>
        h(
          "button",
          { onClick: () => emit("update:currentPage", props.currentPage + 1) },
          "下一页"
        );
    },
  });
  app.component("ElDialog", {
    props: { modelValue: Boolean, title: String },
    setup(props, { slots }) {
      return () =>
        props.modelValue
          ? h("section", { role: "dialog" }, [
              props.title,
              slots.default?.(),
              slots.footer?.(),
            ])
          : null;
    },
  });
  app.component("ElButton", {
    setup(_, { slots }) {
      return () => h("button", slots.default?.());
    },
  });
  app.component("ElAlert", {
    props: { title: String },
    setup(props, { slots }) {
      return () =>
        h("div", { role: "alert" }, [props.title, slots.default?.()]);
    },
  });
  app.mount(host);
  await tick();
  const button = (label: string) =>
    Array.from(host.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === label
    )!;
  const click = async (label: string) => {
    button(label).click();
    await tick();
  };
  return { host, button, click };
}

afterEach(() => {
  app?.unmount();
  app = undefined;
  expect(api.post).not.toHaveBeenCalled();
  expect(api.put).not.toHaveBeenCalled();
  vi.resetAllMocks();
});

describe("subtitle library read lifecycle", () => {
  it("shows compact metadata, lets users close pending previews and ignores a late response", async () => {
    const first = pending<ReturnType<typeof detail>>();
    api.get
      .mockResolvedValueOnce(page())
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce(detail("最新内容"));
    const { click, host } = await mount();
    expect(host.querySelector(".asset-info")?.textContent).toContain(
      "00:00:03,200"
    );
    await click("预览");
    expect(host.querySelector(".dialog-body")?.hasAttribute("inert")).toBe(
      true
    );
    const signal = api.get.mock.calls[1][1].signal;
    await click("关闭");
    expect(signal.aborted).toBe(true);
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    await click("预览");
    first.resolve(detail("过期内容"));
    await tick();
    expect(host.querySelector(".screen")?.textContent).toContain("最新内容");
    expect(host.querySelector(".dialog-body")?.hasAttribute("inert")).toBe(
      false
    );
  });

  it("retries only the failed detail when the response is incomplete", async () => {
    api.get
      .mockResolvedValueOnce(page())
      .mockResolvedValueOnce({ data: { id: asset.id, cues: [] } })
      .mockResolvedValueOnce(detail("已恢复"));
    const { click, host } = await mount();
    await click("预览");
    expect(host.querySelector('[role="alert"]')).toBeTruthy();
    await click("重试");
    expect(api.get.mock.calls.map(([path]) => path)).toEqual([
      "/v1/subtitles",
      "/v1/subtitles/22",
      "/v1/subtitles/22",
    ]);
    expect(host.querySelector(".screen")?.textContent).toContain("已恢复");
  });

  it("rejects stale pages, retries the same page and aborts pending detail on unmount", async () => {
    const old = pending<ReturnType<typeof page>>();
    const active = pending<ReturnType<typeof detail>>();
    api.get
      .mockResolvedValueOnce(page())
      .mockReturnValueOnce(old.promise)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(page())
      .mockReturnValueOnce(active.promise);
    const { host, click, button } = await mount();
    await click("下一页");
    expect(button("预览").disabled).toBe(true);
    await click("下一页");
    expect(api.get.mock.calls[1][1].signal.aborted).toBe(true);
    old.resolve(page("旧列表"));
    await tick();
    expect(host.querySelector('[role="alert"]')).toBeTruthy();
    expect(button("预览")).toBeUndefined();
    await click("重试");
    expect(api.get.mock.calls[3][1].params).toEqual({ page: 3 });
    await click("预览");
    app!.unmount();
    app = undefined;
    expect(api.get.mock.calls[4][1].signal.aborted).toBe(true);
    active.resolve(detail("已离开"));
    await tick();
    expect(host.childElementCount).toBe(0);
  });
});
