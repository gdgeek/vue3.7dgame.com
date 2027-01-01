import { afterEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { effectScope, nextTick } from "vue";

// Exercise the actual stores and i18n, without loading unrelated account modules or the network.
vi.mock("@/api/domain-query", () => ({
  getDomainDefault: async () => ({ data: { lang: "en-US", style: 2 } }),
  getDomainLanguage: async () => ({ data: {} }),
}));
vi.mock("@/api/domain-static-config", () => ({
  clearStaticDomainConfigCache: vi.fn(),
}));

const saved = {
  language: "ja-JP",
  appTheme: "deep-space",
  theme: "dark",
  themeColor: "#aa0022",
};
const url = "/home/index?lang=en-US&theme=cyber-tech&keep=42#recent";

async function boot(embedded: boolean) {
  // Both the host hint and URL are read as modules load, before Vue mounts.
  vi.resetModules();
  if (embedded) vi.stubGlobal("__DSH_XRUGC_STUDIO__", true);
  const store = createPinia();
  setActivePinia(store);
  vi.doMock("@/store", () => ({ store }));
  const { useAppStoreHook } = await import("@/store/modules/app");
  const { useSettingsStore } = await import("@/store/modules/settings");
  const { useDomainStore } = await import("@/store/modules/domain");
  const { default: i18n, loadLanguageAsync } = await import("@/lang");
  const { useTheme } = await import("@/composables/useTheme");
  const { initUrlSettings, watchUrlSettings, installRouterGuard } =
    await import("@/composables/useUrlSettings");

  const app = useAppStoreHook();
  const settings = useSettingsStore();
  const theme = useTheme();
  const initial = [
    i18n.global.locale.value,
    app.language,
    theme.currentThemeName.value,
  ];
  await initUrlSettings();
  await loadLanguageAsync(app.language, { persistPreference: false });
  const scope = effectScope();
  scope.run(watchUrlSettings);
  const afterEach = vi.fn();
  installRouterGuard({ afterEach });
  return {
    app,
    settings,
    theme,
    initial,
    i18n,
    loadLanguageAsync,
    domain: useDomainStore(),
    navigate: afterEach.mock.calls[0][0] as () => void,
    stop: () => scope.stop(),
  };
}

function expectLocked({
  app,
  settings,
  theme,
  i18n,
}: Awaited<ReturnType<typeof boot>>) {
  expect(i18n.global.locale.value).toBe("zh-CN");
  expect(app.language).toBe("zh-CN");
  expect(app.locale.name).toBe("zh-cn");
  expect(theme.currentThemeName.value).toBe("standard");
  expect(settings.theme).toBe("light");
  expect(document.body.hasAttribute("data-dsh-studio")).toBe(true);
  expect(document.body.dataset.theme).toBe("standard");
  expect(document.body.dataset.mode).toBe("light");
  expect(document.documentElement.classList.contains("dark")).toBe(false);
  expect(
    document.documentElement.style.getPropertyValue("--el-color-primary")
  ).toBe(theme.currentColors.value.primary);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.doUnmock("@/store");
  localStorage.clear();
  history.replaceState({}, "", "/");
});

describe("dsh2 创作窗口的显示偏好", () => {
  it("首次访问不采用白牌站点的语言和样式，也不写入锁定值", async () => {
    const studio = await boot(true);
    await studio.domain.fetchDefaultInfo();
    expect(studio.domain.defaultInfo).toMatchObject({
      lang: "en-US",
      style: 2,
    });
    expectLocked(studio);
    for (const key of Object.keys(saved))
      expect(localStorage.getItem(key)).toBeNull();
    studio.stop();
  });

  it("覆盖旧偏好、链接、SSO 和手动切换，跨窗口更新后依然锁定且不写回", async () => {
    for (const [key, value] of Object.entries(saved))
      localStorage.setItem(key, value);
    history.replaceState({}, "", url);
    const write = vi.spyOn(Storage.prototype, "setItem");
    const studio = await boot(true);
    expect(studio.initial).toEqual(["zh-CN", "zh-CN", "standard"]);
    expectLocked(studio);
    expect(location.search + location.hash).toBe("?keep=42#recent");

    const { app, settings, theme, navigate } = studio;
    await studio.loadLanguageAsync("zh-TW");
    await app.changeLanguage("en-US");
    app.language = "th-TH";
    theme.setTheme("modern-blue");
    theme.currentThemeName.value = "deep-space";
    settings.changeTheme("dark");
    settings.changeThemeColor("#11aa22");
    history.replaceState(
      {},
      "",
      "/verse?lang=th-TH&theme=edu-friendly&id=12#scene"
    );
    navigate();
    await nextTick();
    expect(location.search + location.hash).toBe("?id=12#scene");
    expectLocked(studio);
    expect(
      write.mock.calls.filter(([key]) => Object.hasOwn(saved, key))
    ).toEqual([]);
    for (const [key, value] of Object.entries(saved))
      expect(localStorage.getItem(key)).toBe(value);

    const external = {
      ...saved,
      language: "en-US",
      appTheme: "cyber-tech",
      themeColor: "#331177",
    };
    for (const [key, newValue] of Object.entries(external)) {
      const oldValue = localStorage.getItem(key);
      localStorage.setItem(key, newValue);
      window.dispatchEvent(
        new StorageEvent("storage", {
          key,
          oldValue,
          newValue,
          storageArea: localStorage,
        })
      );
    }
    await nextTick();
    expectLocked(studio);
    for (const [key, value] of Object.entries(external))
      expect(localStorage.getItem(key)).toBe(value);
    studio.stop();
  });

  it("普通浏览器沿用已保存偏好和 URL 优先级，可自由切换并保存", async () => {
    for (const [key, value] of Object.entries(saved))
      localStorage.setItem(key, value);
    history.replaceState({}, "", url);
    const browser = await boot(false);
    expect(browser.initial).toEqual(["ja-JP", "ja-JP", "deep-space"]);
    expect(browser.app.language).toBe("en-US");
    expect(browser.i18n.global.locale.value).toBe("en-US");
    expect(document.body.dataset.theme).toBe("cyber-tech");
    expect(document.body.hasAttribute("data-dsh-studio")).toBe(false);
    await browser.loadLanguageAsync("zh-TW");
    browser.theme.setTheme("standard");
    await nextTick();
    expect(browser.app.language).toBe("zh-TW");
    expect(localStorage.getItem("language")).toBe("zh-TW");
    expect(localStorage.getItem("appTheme")).toBe("standard");
    expect(location.search + location.hash).toBe(
      "?lang=zh-TW&theme=standard&keep=42#recent"
    );
    browser.theme.setTheme("edu-friendly");
    expect(document.body.dataset.theme).toBe("edu-friendly");
    browser.stop();
  });

  it.each(["链接", "本地偏好"])(
    "普通浏览器将旧%s中的极简主题迁移为标准",
    async (source) => {
      if (source === "链接") {
        localStorage.setItem("appTheme", "deep-space");
        history.replaceState({}, "", "/?theme=minimal-pure");
      } else {
        localStorage.setItem("appTheme", "minimal-pure");
      }
      const browser = await boot(false);
      await browser.domain.fetchDefaultInfo();
      await nextTick();
      expect(browser.theme.currentThemeName.value).toBe("standard");
      expect(document.body.dataset.theme).toBe("standard");
      expect(localStorage.getItem("appTheme")).toBe("standard");
      expect(new URLSearchParams(location.search).get("theme")).toBe(
        "standard"
      );
      browser.stop();
    }
  );
});
