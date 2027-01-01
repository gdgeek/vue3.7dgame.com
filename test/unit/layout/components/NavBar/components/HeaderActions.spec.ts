import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp, defineComponent, nextTick, ref } from "vue";
import {
  ElDropdown,
  ElDropdownItem,
  ElDropdownMenu,
} from "element-plus/es/components/dropdown/index";
import { themes } from "@/styles/themes";
import HeaderActions from "@/layout/components/NavBar/components/HeaderActions.vue";

const currentThemeName = ref("standard");
const locale = ref("zh-CN");
vi.mock("vue-i18n", () => ({
  useI18n: () => ({ t: (key: string) => key, locale }),
}));
vi.mock("@/composables/useTheme", () => ({
  useTheme: () => ({
    availableThemes: themes,
    currentThemeName,
    setTheme: (value: string) => {
      currentThemeName.value = value;
    },
  }),
}));
vi.mock("@/lang", () => ({
  loadLanguageAsync: async (value: string) => {
    locale.value = value;
  },
}));

const cleanup: Array<() => void> = [];
afterEach(() => {
  cleanup.splice(0).forEach((dispose) => dispose());
  currentThemeName.value = "standard";
  locale.value = "zh-CN";
});

async function mount() {
  const root = document.createElement("div");
  document.body.appendChild(root);
  const app = createApp(HeaderActions);
  app.component("ElDropdown", ElDropdown);
  app.component("ElDropdownMenu", ElDropdownMenu);
  app.component("ElDropdownItem", ElDropdownItem);
  app.component("FontAwesomeIcon", defineComponent({ template: "<i />" }));
  app.mount(root);
  cleanup.push(() => {
    app.unmount();
    root.remove();
  });
  await nextTick();
  return (label: string) =>
    root.querySelector<HTMLButtonElement>(
      'button[aria-label="ui.' + label + '"]'
    )!;
}

describe("HeaderActions", () => {
  it("announces the fullscreen state and the selected desktop theme", async () => {
    const action = await mount();
    expect(action("fullscreen").getAttribute("aria-pressed")).toBe("false");
    action("switchTheme").click();
    await vi.waitFor(() =>
      expect(action("switchTheme").getAttribute("aria-expanded")).toBe("true")
    );
    const items = document.querySelectorAll(
      ".theme-menu .el-dropdown-menu__item"
    );
    expect(items).toHaveLength(themes.length);
    expect(
      document.querySelector('.theme-menu [aria-current="true"] .theme-name')
        ?.textContent
    ).toBe("标准");
    (items[0] as HTMLElement).click();
    await vi.waitFor(() => expect(currentThemeName.value).toBe(themes[0].name));
  });

  it("offers all themes and locale choices in the compact menu", async () => {
    const action = await mount();
    action("moreActions").click();
    await vi.waitFor(() =>
      expect(action("moreActions").getAttribute("aria-expanded")).toBe("true")
    );
    const menu = document.querySelector(".compact-actions-menu")!;
    expect(menu.querySelector(".theme-preview-mini")).toBeNull();
    expect(menu.querySelectorAll(".compact-menu-label")).toHaveLength(
      themes.length + 5
    );
    expect(menu.querySelectorAll('[aria-current="true"]')).toHaveLength(2);
    expect(
      menu.querySelector('[aria-current="true"] [lang="zh-CN"]')
    ).not.toBeNull();
    (menu.querySelector('[lang="en-US"]') as HTMLElement).click();
    await vi.waitFor(() => expect(locale.value).toBe("en-US"));
  });

  it("shows the six artwork previews in order and keeps standard selectable", async () => {
    currentThemeName.value = "cyber-tech";
    const action = await mount();
    action("moreActions").click();
    await vi.waitFor(() =>
      expect(action("moreActions").getAttribute("aria-expanded")).toBe("true")
    );
    const menu = document.querySelector(".compact-actions-menu")!;
    const previews = menu.querySelectorAll(".theme-preview-mini");
    expect(previews).toHaveLength(themes.length);
    expect(Array.from(previews, (node) => node.getAttribute("src"))).toEqual([
      ...themes
        .slice(0, 6)
        .map(({ name }) => `/media/themes/${name}-small.webp`),
      null,
    ]);
    (menu.querySelector(".theme-preview-mini.standard") as HTMLElement).click();
    await vi.waitFor(() => expect(currentThemeName.value).toBe("standard"));
  });
});
