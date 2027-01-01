import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp, h, inject, nextTick, provide, type App } from "vue";
import SubtitleLibrary from "@/views/subtitle/SubtitleLibrary.vue";

const api = vi.hoisted(() => ({
  get: vi.fn(),
  put: vi.fn(),
  post: vi.fn(),
  delete: vi.fn(),
}));
const confirm = vi.hoisted(() => vi.fn());
const messages = vi.hoisted(() => ({
  success: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
}));
vi.mock("element-plus", () => ({
  ElMessage: messages,
  ElMessageBox: { confirm },
}));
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
      provide("rows", () => props.data || []);
      return () => h("div", slots.default?.());
    },
  });
  app.component("ElTableColumn", {
    setup(_, { slots }) {
      const rows = inject<() => unknown[]>("rows")!;
      return () =>
        h(
          "div",
          rows().map((row) => slots.default?.({ row }))
        );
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

describe("subtitle library deletion", () => {
  const empty = { data: { items: [], total: 0 } };
  const deleted = { data: { id: asset.id } };
  function failure(status: number, message: string) {
    return { isAxiosError: true, response: { status, data: { message } } };
  }

  it.each(["cancel", "close"])(
    "names the asset and leaves it untouched on %s",
    async (action) => {
      api.get.mockResolvedValue(page());
      confirm.mockRejectedValueOnce(action);
      const { click, button } = await mount();
      await click("删除");
      expect(confirm).toHaveBeenCalledWith(
        expect.stringContaining("「字幕A」"),
        "删除字幕",
        expect.objectContaining({
          autofocus: false,
          closeOnClickModal: false,
          confirmButtonText: "确认删除",
          cancelButtonText: "取消",
        })
      );
      expect(api.delete).not.toHaveBeenCalled();
      expect(messages.error).not.toHaveBeenCalled();
      expect(button("删除").disabled).toBe(false);
    }
  );

  it("sends the displayed file version exactly once, after explicit confirmation", async () => {
    const choice = pending<string>();
    const removal = pending<typeof deleted>();
    api.get.mockResolvedValueOnce(page()).mockResolvedValueOnce(empty);
    confirm.mockReturnValueOnce(choice.promise);
    api.delete.mockReturnValueOnce(removal.promise);
    const { click, button } = await mount();
    await click("删除");
    await click("删除");
    expect(confirm).toHaveBeenCalledOnce();
    expect(api.delete).not.toHaveBeenCalled();
    choice.resolve("confirm");
    await tick();
    expect(button("编辑").disabled).toBe(true);
    expect(button("下一页").disabled).toBe(true);
    await click("删除");
    expect(api.delete).toHaveBeenCalledOnce();
    expect(api.delete).toHaveBeenCalledWith("/v1/subtitles/22", {
      params: { fileId: 88 },
      skipErrorMessage: true,
    });
    removal.resolve(deleted);
    await tick();
    expect(messages.success).toHaveBeenCalledWith("字幕已删除");
    expect(button("删除")).toBeUndefined();
  });

  it("returns from the last page after deleting its sole row", async () => {
    api.get
      .mockResolvedValueOnce(page())
      .mockResolvedValueOnce({ data: { items: [asset], total: 21 } })
      .mockResolvedValueOnce({
        data: { items: [{ ...asset, name: "前一页" }], total: 20 },
      });
    confirm.mockResolvedValueOnce("confirm");
    api.delete.mockResolvedValueOnce(deleted);
    const { click, host, button } = await mount();
    await click("下一页");
    await click("删除");
    await tick();
    expect(api.get.mock.calls.map(([, config]) => config.params.page)).toEqual([
      1, 2, 1,
    ]);
    expect(host.textContent).toContain("前一页");
    expect(button("下一页")).toBeUndefined();
  });

  it("keeps bound subtitles and relays the server explanation", async () => {
    const message = "该字幕仍被音视频使用，请先解除绑定。";
    api.get.mockResolvedValue(page());
    api.delete.mockRejectedValueOnce(failure(409, message));
    confirm.mockResolvedValueOnce("confirm");
    const { click, button, host } = await mount();
    await click("删除");
    await tick();
    expect(messages.error).toHaveBeenCalledWith(message);
    expect(messages.success).not.toHaveBeenCalled();
    expect(host.textContent).toContain(asset.name);
    expect(button("删除").disabled).toBe(false);
  });

  it("requires a fresh confirmation for the new version after a conflict", async () => {
    api.get
      .mockResolvedValueOnce(page())
      .mockResolvedValueOnce({
        data: { items: [{ ...asset, name: "字幕B", fileId: 91 }], total: 1 },
      })
      .mockResolvedValueOnce(empty);
    confirm.mockResolvedValue("confirm");
    api.delete
      .mockRejectedValueOnce(failure(409, "字幕已被其他窗口修改。"))
      .mockResolvedValueOnce(deleted);
    const { click, host } = await mount();
    await click("删除");
    await tick();
    expect(messages.error).toHaveBeenCalledWith("字幕已被其他窗口修改。");
    expect(api.delete).toHaveBeenCalledOnce();
    expect(host.textContent).toContain("字幕B");
    await click("删除");
    expect(confirm.mock.calls[1][0]).toContain("字幕B");
    expect(
      api.delete.mock.calls.map(([, config]) => config.params.fileId)
    ).toEqual([88, 91]);
  });

  it("refreshes a stale 404 and clamps the page when other rows also disappeared", async () => {
    api.get
      .mockResolvedValueOnce(page())
      .mockResolvedValueOnce(page())
      .mockResolvedValueOnce(empty)
      .mockResolvedValueOnce(empty);
    confirm.mockResolvedValueOnce("confirm");
    api.delete.mockRejectedValueOnce(failure(404, "字幕资源不存在。"));
    const { click, button } = await mount();
    await click("下一页");
    await click("删除");
    await tick();
    expect(messages.warning).toHaveBeenCalledOnce();
    expect(messages.success).not.toHaveBeenCalled();
    expect(api.get.mock.calls.map(([, config]) => config.params.page)).toEqual([
      1, 2, 2, 1,
    ]);
    expect(button("删除")).toBeUndefined();
  });

  it("retains the row and unlocks retry after a failed request or wrong response ID", async () => {
    api.get.mockResolvedValueOnce(page());
    confirm.mockResolvedValue("confirm");
    api.delete
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ data: { id: 23 } });
    const { click, button } = await mount();
    for (let attempt = 0; attempt < 2; attempt++) {
      await click("删除");
      expect(button("删除").disabled).toBe(false);
    }
    expect(messages.error).toHaveBeenCalledTimes(2);
    expect(messages.success).not.toHaveBeenCalled();
  });

  it("does not ask for confirmation when the list has no file version", async () => {
    api.get.mockResolvedValueOnce({
      data: { items: [{ ...asset, fileId: null }], total: 1 },
    });
    const { click, button } = await mount();
    expect(button("删除").disabled).toBe(true);
    await click("删除");
    expect(confirm).not.toHaveBeenCalled();
    expect(api.delete).not.toHaveBeenCalled();
  });

  it("ignores delayed confirmation after leaving the library", async () => {
    const choice = pending<string>();
    api.get.mockResolvedValueOnce(page());
    confirm.mockReturnValueOnce(choice.promise);
    const { click } = await mount();
    await click("删除");
    app!.unmount();
    app = undefined;
    choice.resolve("confirm");
    await tick();
    expect(api.delete).not.toHaveBeenCalled();
  });
});
