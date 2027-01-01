import { afterEach, describe, expect, it, vi } from "vitest";
import { effectScope, nextTick, reactive } from "vue";
import { useTheme } from "@/composables/useTheme";

const appStore = reactive({ language: "zh-CN" });
const changeTheme = vi.fn();
vi.mock("@/store/modules/app", () => ({ useAppStoreHook: () => appStore }));
vi.mock("@/store/modules/settings", () => ({
  useSettingsStore: () => ({ changeTheme }),
}));
vi.mock("@/lang", () => ({ loadLanguageAsync: vi.fn() }));
vi.mock("@/utils/logger", () => ({ logger: { warn: vi.fn() } }));

afterEach(async () => {
  vi.restoreAllMocks();
  const theme = useTheme();
  theme.setTheme("modern-blue");
  theme.setCustomPrimaryColor(null);
  await nextTick();
  localStorage.clear();
  window.history.replaceState({}, "", "/");
  changeTheme.mockClear();
});

describe("全局主题同步", () => {
  it("多个消费者共用一次同步切换，下一帧不重复套用或写入", async () => {
    const first = effectScope();
    first.run(useTheme);
    const { setTheme } = useTheme();
    const { currentTheme } = useTheme();
    first.stop();
    const persist = vi.spyOn(Storage.prototype, "setItem");

    setTheme("standard");
    expect(currentTheme.value.name).toBe("standard");
    expect(document.body.dataset.theme).toBe("standard");
    expect(localStorage.getItem("appTheme")).toBe("standard");
    expect(changeTheme).toHaveBeenCalledOnce();
    await nextTick();
    expect(changeTheme).toHaveBeenCalledOnce();
    expect(persist.mock.calls.filter(([key]) => key === "appTheme")).toEqual([
      ["appTheme", "standard"],
    ]);
  });

  it("重复选择默认主题仅首次持久化显式偏好", async () => {
    const { initTheme, setTheme } = useTheme();
    initTheme();
    expect(localStorage.getItem("appTheme")).toBeNull();
    const persist = vi.spyOn(Storage.prototype, "setItem");
    setTheme("modern-blue");
    setTheme("modern-blue");
    await nextTick();
    expect(persist.mock.calls.filter(([key]) => key === "appTheme")).toEqual([
      ["appTheme", "modern-blue"],
    ]);
  });

  it("浏览器拒绝读取偏好时仍然可以立即切换主题", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementationOnce(() => {
      throw new DOMException("Storage disabled", "SecurityError");
    });

    useTheme().setTheme("standard");
    expect(document.body.dataset.theme).toBe("standard");
    expect(changeTheme).toHaveBeenCalledOnce();
  });

  it("消费者卸载后跨标签切回日间主题，一次写入已保存的自定义色", async () => {
    const scope = effectScope();
    const { setTheme, setCustomPrimaryColor } = scope.run(useTheme)!;
    setCustomPrimaryColor("#845411");
    setTheme("standard");
    await nextTick();
    scope.stop();
    changeTheme.mockClear();
    const style = vi.spyOn(document.documentElement.style, "setProperty");

    localStorage.setItem("appTheme", "modern-blue");
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: "appTheme",
        oldValue: "standard",
        newValue: "modern-blue",
        storageArea: localStorage,
      })
    );
    expect(document.body.dataset.theme).toBe("modern-blue");
    await nextTick();
    expect(changeTheme).toHaveBeenCalledOnce();
    expect(
      style.mock.calls.filter(([key]) => key === "--primary-color")
    ).toEqual([["--primary-color", "#845411"]]);
  });

  it("通过链接启动仅套用一次主题，同一轮语言与主题变更只更新一次 URL", async () => {
    window.history.replaceState({}, "", "/?lang=zh-CN&theme=standard&q=a%20b");
    const { initUrlSettings, watchUrlSettings, installRouterGuard } =
      await import("@/composables/useUrlSettings");
    const replace = vi.spyOn(window.history, "replaceState");
    await initUrlSettings();
    await nextTick();
    expect(changeTheme).toHaveBeenCalledOnce();
    expect(document.body.dataset.theme).toBe("standard");

    const scope = effectScope();
    const removeGuard = vi.fn();
    const router = { afterEach: () => removeGuard };
    scope.run(watchUrlSettings);
    scope.run(watchUrlSettings);
    installRouterGuard(router);
    installRouterGuard(router);
    expect(removeGuard).toHaveBeenCalledOnce();
    expect(replace).not.toHaveBeenCalled();

    appStore.language = "ja-JP";
    useTheme().setTheme("deep-space");
    await nextTick();
    scope.stop();
    expect(changeTheme).toHaveBeenCalledTimes(2);
    expect(replace).toHaveBeenCalledOnce();
    const params = new URLSearchParams(window.location.search);
    expect(params.get("lang")).toBe("ja-JP");
    expect(params.get("theme")).toBe("deep-space");
    expect(params.get("q")).toBe("a b");
  });
});
