/**
 * Tests for src/layout/components/NavBar/components/Breadcrumb.vue
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { createApp, nextTick, ref } from "vue";

// ─── Mock vue-router ───────────────────────────────────────────────────────────
const mockRoute = {
  params: {} as Record<string, string>,
  path: "/dashboard",
  meta: { title: "dashboard" },
  query: {},
};

const mockPush = vi.fn();
vi.mock("@/store/modules/plugin-system", () => ({
  usePluginSystemStore: () => ({
    enabledPlugins: [
      { pluginId: "ar", name: "AR", nameI18n: { "zh-CN": "定位工具" } },
    ],
  }),
}));

vi.mock("vue-router", () => ({
  createRouter: vi.fn(() => ({
    push: mockPush,
    replace: vi.fn(),
    beforeEach: vi.fn(),
    afterEach: vi.fn(),
  })),
  createWebHistory: vi.fn(() => ({})),
  useRoute: vi.fn(() => mockRoute),
  useRouter: vi.fn(() => ({
    push: mockPush,
  })),
}));

// ─── Mock vue-i18n ────────────────────────────────────────────────────────────
vi.mock("vue-i18n", () => ({
  useI18n: vi.fn(() => ({
    locale: { value: "zh-CN" },
    t: (k: string) => {
      if (k === "meta.script.title") return "meta.script.title"; // return key = not translated
      return k;
    },
  })),
}));

vi.mock("@/lang", () => ({
  default: {
    global: {
      locale: { value: "zh-CN" },
      te: (k: string) => k === "route.dashboard",
      t: (k: string) => k,
    },
  },
}));

// ─── Helpers ──────────────────────────────────────────────────────────────────
const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.forEach((fn) => fn());
  cleanups.length = 0;
  vi.resetModules();
});

async function mount() {
  const { default: Breadcrumb } = await import(
    "@/layout/components/NavBar/components/Breadcrumb.vue"
  );
  const el = document.createElement("div");
  const app = createApp(Breadcrumb as Parameters<typeof createApp>[0]);
  app.mount(el);
  cleanups.push(() => app.unmount());
  await nextTick();
  return { el };
}

// ─── Tests ────────────────────────────────────────────────────────────────────
describe("layout/components/NavBar/components/Breadcrumb.vue", () => {
  afterEach(() => {
    mockRoute.path = "/dashboard";
    mockRoute.params = {};
    mockRoute.meta = { title: "dashboard" };
    mockRoute.query = {};
    mockPush.mockClear();
  });

  it("mounts without throwing", async () => {
    await expect(mount()).resolves.toBeDefined();
  });

  it("renders nav.breadcrumb-nav element", async () => {
    const { el } = await mount();
    expect(el.querySelector("nav.breadcrumb-nav")).not.toBeNull();
  });

  it("keeps bookmarked user pages out of the management center", async () => {
    mockRoute.path = "/manager/user";
    const { el } = await mount();
    expect(el.textContent).not.toContain("sidebar.adminCenter");
    expect(el.querySelector('[aria-current="page"]')?.textContent).toContain(
      "sidebar.userManagement"
    );
  });

  it("keeps the prefab page under the management center", async () => {
    mockRoute.path = "/plugins/phototype";
    const { el } = await mount();
    expect(el.textContent).toContain("sidebar.adminCenter");
    expect(el.querySelector('[aria-current="page"]')?.textContent).toContain(
      "sidebar.prefabManagement"
    );
    expect(el.textContent).not.toContain("sidebar.tools");
  });

  it("shows the localized tool only when the plugin is visible", async () => {
    mockRoute.path = "/plugins/ar";
    mockRoute.params = { pluginId: "ar" };
    const { el } = await mount();
    expect(el.querySelector('[aria-current="page"]')?.textContent).toContain(
      "定位工具"
    );
    mockRoute.path = "/plugins/restricted";
    mockRoute.params = { pluginId: "restricted" };
    const denied = await mount();
    expect(
      denied.el.querySelector('[aria-current="page"]')?.textContent
    ).toContain("sidebar.tools");
  });

  it("renders at least one .crumb-link item", async () => {
    const { el } = await mount();
    expect(el.querySelector(".crumb-link")).not.toBeNull();
  });

  it("renders breadcrumb text content from i18n key", async () => {
    const { el } = await mount();
    const crumb = el.querySelector(".crumb-link");
    expect(crumb).not.toBeNull();
    expect(crumb!.textContent).toContain("breadcrumb.workspace");
  });

  it.each([
    ["/meta/script", "测试实体", "route.meta.scriptEditor"],
    ["/meta/scene", "测试实体", "route.meta.sceneEditor"],
    ["/verse/script", "测试场景", "route.project.scriptEditor"],
    ["/verse/scene", "测试场景", "route.project.sceneEditor"],
  ])(
    "keeps the breadcrumb chain and the expected mode tag for %s",
    async (path, name, modeLabel) => {
      mockRoute.meta = { title: "编辑器" };
      mockRoute.path = path;
      mockRoute.query = { title: name };
      const { el } = await mount();
      const crumbs = Array.from(el.querySelectorAll(".crumb-link")).map(
        (node) => node.textContent?.trim() || ""
      );
      const modeTag = el.querySelector(".editor-mode-tag");

      expect(crumbs).toContain("breadcrumb.workspace");
      expect(crumbs).toContain(name);
      expect(el.querySelector(".crumb-link.is-primary")?.textContent).toContain(
        name
      );
      if (path === "/verse/scene" || path === "/meta/scene") {
        expect(modeTag).toBeNull();
      } else {
        expect(modeTag?.getAttribute("aria-label")).toBe(modeLabel);
        expect(modeTag?.textContent).toContain(modeLabel);
        expect(modeTag?.getAttribute("aria-current")).toBe("page");
        expect(modeTag?.previousElementSibling?.classList).not.toContain(
          "crumb-separator"
        );
      }
    }
  );

  it("keeps script edits visible during saving and prefers real user dirty state", async () => {
    mockRoute.path = "/meta/script";
    const dirty = ref(false);
    const toolbar = (
      await import("@/composables/useEditorVersionToolbar")
    ).useEditorVersionToolbar();
    toolbar.registerToolbar("meta-script-editor", {
      status: "dirty",
      getUnsavedChanges: () => dirty.value,
    });
    const { el } = await mount();
    expect(el.querySelector(".editor-mode-tag__dirty")).toBeNull();
    dirty.value = true;
    toolbar.updateToolbarStatus("meta-script-editor", "saving");
    await nextTick();
    expect(el.querySelector(".editor-mode-tag__dirty")).not.toBeNull();
    dirty.value = false;
    await nextTick();
    expect(el.querySelector(".editor-mode-tag__dirty")).toBeNull();
    toolbar.unregisterToolbar("meta-script-editor");
  });

  it("preserves the scene status fallback and clears a previous script getter on owner changes", async () => {
    mockRoute.path = "/verse/scene";
    const toolbar = (
      await import("@/composables/useEditorVersionToolbar")
    ).useEditorVersionToolbar();
    toolbar.registerToolbar("verse-script-editor", {
      status: "saving",
      getUnsavedChanges: () => true,
    });
    toolbar.registerToolbar("verse-scene-editor", { status: "saved" });
    const { el } = await mount();
    expect(el.querySelector(".crumb-unsaved-dot")).toBeNull();
    toolbar.updateToolbarStatus("verse-script-editor", "dirty");
    await nextTick();
    expect(el.querySelector(".crumb-unsaved-dot")).toBeNull();
    toolbar.updateToolbarStatus("verse-scene-editor", "dirty");
    await nextTick();
    expect(el.querySelector(".crumb-unsaved-dot")).not.toBeNull();
    toolbar.unregisterToolbar("verse-scene-editor");
    await nextTick();
    expect(el.querySelector(".crumb-unsaved-dot")).toBeNull();
  });

  it("handles unknown path — returns workspace breadcrumb key", async () => {
    mockRoute.meta = { title: "SomeTitle" };
    mockRoute.path = "/meta/editor";
    const { el } = await mount();
    const crumb = el.querySelector(".crumb-link");
    // i18n mock returns key, unknown path falls through to t("breadcrumb.workspace")
    expect(crumb!.textContent).toContain("breadcrumb.workspace");
  });

  it("places space directly under the workspace", async () => {
    mockRoute.path = "/space";
    const { el } = await mount();
    expect(
      Array.from(el.querySelectorAll(".crumb-link"), (node) =>
        node.textContent?.trim()
      )
    ).toEqual(["breadcrumb.workspace", "route.space.title"]);
  });

  it.each([
    ["/verse/all", "sidebar.scene", "sidebar.allScenes"],
    ["/verse/organization", "sidebar.scene", "sidebar.organizationScenes"],
    ["/resource/subtitle/index", "sidebar.resources", "sidebar.subtitle"],
  ])("labels %s with its sidebar destination", async (path, section, label) => {
    mockRoute.path = path;
    const { el } = await mount();
    const crumbs = Array.from(el.querySelectorAll(".crumb-link")).map((node) =>
      node.textContent?.trim()
    );

    expect(crumbs).toEqual(["breadcrumb.workspace", section, label]);
    expect(el.querySelector('[aria-current="page"]')?.textContent).toContain(
      label
    );
  });

  it.each([
    ["organization", "sidebar.organizationScenes", "/verse/organization"],
    [undefined, "sidebar.scene", "/verse/index"],
  ])(
    "returns a scene to the right list for scope %s",
    async (scope, label, path) => {
      mockRoute.path = "/verse/scene";
      mockRoute.query = { scope, id: "1", title: "图书馆" };
      const { el } = await mount();
      const parent =
        el.querySelectorAll<HTMLButtonElement>("button.crumb-link")[1];
      expect(parent.textContent?.trim()).toBe(label);
      parent.click();
      expect(mockPush).toHaveBeenCalledWith({ path });
      expect(el.querySelector('[aria-current="page"]')?.textContent).toContain(
        "图书馆"
      );
    }
  );

  it("navigates when clicking clickable breadcrumb item", async () => {
    mockRoute.path = "/meta/script";
    mockRoute.query = { title: "测试实体" };
    const { el } = await mount();
    const clickable = el.querySelector(".crumb-link.is-clickable");
    expect(clickable).not.toBeNull();
    clickable!.dispatchEvent(new MouseEvent("click"));
    expect(mockPush).toHaveBeenCalledTimes(1);
  });
});
