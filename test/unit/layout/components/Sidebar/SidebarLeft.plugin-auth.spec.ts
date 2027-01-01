import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, defineComponent, h, nextTick, reactive } from "vue";

const mockEnsureAllEnabledPluginAccess = vi.fn();
const mockAbilityCan = vi.fn<
  (action: string, subject: { path?: string }) => boolean
>(() => true);
const mockMenuGroups = reactive<Array<Record<string, unknown>>>([]);
const mockPluginsByGroup = reactive(
  new Map<string, Array<Record<string, unknown>>>()
);
const mockCurrentRoute = reactive({
  path: "/home",
});
const mockAppStore = reactive({ language: "zh-CN", device: "desktop" });
const mockUser = reactive({
  userInfo: { id: 42 },
  logout: vi.fn(),
  isUserPermissionGreater: vi.fn(() => false),
});
const mockDomainStore = reactive({
  icon: "",
  title: "XRUGC",
  voxelEnabled: false,
  subtitleEnabled: false,
});
const mockPluginStore = reactive({
  init: vi.fn(),
  enabledPlugins: [] as Array<Record<string, unknown>>,
  configuredEnabledPlugins: [] as Array<Record<string, unknown>>,
  get hasConfiguredEnabledPlugins() {
    return this.configuredEnabledPlugins.length > 0;
  },
  initialized: false,
  menuGroups: mockMenuGroups,
  pluginsByGroup: mockPluginsByGroup,
  currentTokenPluginAccessStates: {} as Record<string, string>,
  pluginAccessScopes: { phototype: "root-only" },
  ensureAllEnabledPluginAccess: mockEnsureAllEnabledPluginAccess,
});

vi.mock("@/store/modules/plugin-system", () => ({
  usePluginSystemStore: vi.fn(() => mockPluginStore),
}));

vi.mock("@/components/Dialog/ConfirmDialog.vue", () => ({
  default: defineComponent({
    name: "ConfirmDialog",
    template: "<div class='confirm-dialog-stub'></div>",
  }),
}));

vi.mock("vue-router", () => ({
  useRouter: vi.fn(() => ({
    currentRoute: { value: mockCurrentRoute },
    push: vi.fn(),
  })),
}));

vi.mock("@/store", () => ({
  useUserStore: vi.fn(() => mockUser),
}));

vi.mock("@/store/modules/domain", () => ({
  useDomainStore: vi.fn(() => mockDomainStore),
}));

vi.mock("@/store/modules/app", () => ({
  useAppStoreHook: vi.fn(() => mockAppStore),
}));

vi.mock("@casl/vue", () => ({
  useAbility: vi.fn(() => ({ can: mockAbilityCan })),
}));

vi.mock("@/utils/ability", () => ({
  AbilityRouter: class AbilityRouter {
    constructor(public path: string) {}
  },
}));

vi.mock("vue-i18n", () => ({
  useI18n: vi.fn(() => ({ t: (key: string) => key })),
}));

const ElScrollbarStub = defineComponent({
  name: "ElScrollbar",
  template: "<div><slot /></div>",
});
const ElPopoverStub = defineComponent({
  name: "ElPopover",
  props: { width: Number },
  emits: ["show"],
  template:
    "<div class='popover-stub' :data-width='width'><button class='popover-show' @click=\"$emit('show')\"></button><slot name='reference' /><slot /></div>",
});
const RouterLinkStub = defineComponent({
  name: "RouterLink",
  props: { to: [String, Object] },
  template:
    "<a href='#' class='router-link-stub' :data-to=\"typeof to === 'string' ? to : to.path\" :data-query=\"typeof to === 'string' ? undefined : JSON.stringify(to.query)\"><slot /></a>",
});
const FontAwesomeIconStub = defineComponent({
  name: "FontAwesomeIcon",
  template: "<i class='fa-stub'></i>",
});

const cleanups: Array<() => void> = [];

async function mount(collapsed = false) {
  const { default: SidebarLeft } = await import(
    "@/layout/components/Sidebar/SidebarLeft.vue"
  );

  const el = document.createElement("div");
  document.body.appendChild(el);

  const state = reactive({ collapsed });
  const app = createApp({
    render: () =>
      h(SidebarLeft, {
        collapsed: state.collapsed,
        onToggle: () => {
          state.collapsed = !state.collapsed;
        },
      }),
  });
  app.component("ElScrollbar", ElScrollbarStub);
  app.component("ElPopover", ElPopoverStub);
  app.component("RouterLink", RouterLinkStub);
  app.component("FontAwesomeIcon", FontAwesomeIconStub);
  app.mount(el);

  cleanups.push(() => {
    app.unmount();
    el.remove();
  });

  await nextTick();
  return { el, state };
}

function showVisiblePluginMenu() {
  mockPluginStore.configuredEnabledPlugins = [
    {
      pluginId: "ai-3d-generator-v3",
    },
  ];
  mockPluginStore.currentTokenPluginAccessStates = {
    "ai-3d-generator-v3": "visible",
  };
  mockMenuGroups.push({
    id: "ai-tools",
    name: "AI Tools",
    nameI18n: null,
    order: 1,
    icon: "toolbox",
  });
  mockPluginsByGroup.set("ai-tools", [
    {
      pluginId: "ai-3d-generator-v3",
      name: "AI 3D Generator",
      nameI18n: null,
      group: "ai-tools",
      order: 1,
    },
  ]);
}

describe("SidebarLeft plugin auth", () => {
  beforeEach(() => {
    mockAbilityCan.mockReturnValue(true);
    mockCurrentRoute.path = "/home";
    mockDomainStore.voxelEnabled = false;
    mockDomainStore.subtitleEnabled = false;
    mockUser.isUserPermissionGreater.mockReturnValue(false);
    mockAppStore.device = "desktop";
    mockPluginStore.initialized = false;
    mockPluginStore.init.mockResolvedValue(undefined);
    mockPluginStore.configuredEnabledPlugins = [
      {
        pluginId: "ai-3d-generator-v3",
      },
    ];
    mockPluginStore.currentTokenPluginAccessStates = {};
    mockMenuGroups.splice(0, mockMenuGroups.length);
    mockPluginsByGroup.clear();
    mockEnsureAllEnabledPluginAccess.mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanups
      .splice(0)
      .reverse()
      .forEach((fn) => fn());
    vi.clearAllMocks();
  });

  it.each([false, true])(
    "supports keyboard entry and Escape in both sidebar modes (%s)",
    async (collapsed) => {
      const { el, state } = await mount(collapsed);
      const trigger = el.querySelector<HTMLButtonElement>(
        'button[aria-label="sidebar.resources"]'
      )!;
      const section = document.getElementById(
        trigger.getAttribute("aria-controls")!
      )!;
      expect(trigger.getAttribute("aria-expanded")).toBe("false");
      expect(section.hasAttribute("inert")).toBe(true);
      expect(
        el.querySelector('a.sidebar-item[data-to="/home"]')
      ).not.toBeNull();
      expect(el.querySelector("button.logout-item")).not.toBeNull();
      trigger.focus();
      trigger.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })
      );
      await nextTick();
      await nextTick();
      expect(state.collapsed).toBe(false);
      expect(trigger.getAttribute("aria-expanded")).toBe("true");
      expect(section.hasAttribute("inert")).toBe(false);
      const link = section.querySelector(
        'a[data-to="/resource/polygen/index"]'
      )!;
      expect(document.activeElement).toBe(link);
      link.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
      );
      await nextTick();
      expect(trigger.getAttribute("aria-expanded")).toBe("false");
      expect(document.activeElement).toBe(trigger);
    }
  );

  it("excludes the closed mobile drawer from Tab and cycles focus when open", async () => {
    mockAppStore.device = "mobile";
    const { el, state } = await mount(true);
    const aside = el.querySelector("aside")!;
    expect(aside.hasAttribute("inert")).toBe(true);
    state.collapsed = false;
    await nextTick();
    expect(aside.hasAttribute("inert")).toBe(false);
    const first = el.querySelector(".sidebar-item")!;
    const last = el.querySelector(".logout-item")!;
    expect(document.activeElement).toBe(first);
    first.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Tab",
        shiftKey: true,
        bubbles: true,
      })
    );
    expect(document.activeElement).toBe(last);
    last.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Tab", bubbles: true })
    );
    expect(document.activeElement).toBe(first);
    first.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
    );
    await nextTick();
    expect(state.collapsed).toBe(true);
  });

  it("reveals the active section on navigation without resetting other sections", async () => {
    const { el } = await mount();
    const scene = el.querySelector<HTMLButtonElement>(
      'button[aria-label="sidebar.scene"]'
    )!;
    const resource = el.querySelector<HTMLButtonElement>(
      'button[aria-label="sidebar.resources"]'
    )!;
    resource.click();
    mockCurrentRoute.path = "/verse/index";
    await nextTick();
    expect(resource.getAttribute("aria-expanded")).toBe("true");
    expect(scene.getAttribute("aria-expanded")).toBe("true");
  });

  it("requires both admin access and a site flag for subtitle links", async () => {
    const { el } = await mount();
    const links = () =>
      el.querySelectorAll('[data-to="/resource/subtitle/index"]');
    mockDomainStore.subtitleEnabled = true;
    await nextTick();
    expect(links()).toHaveLength(0);
    mockUser.isUserPermissionGreater.mockReturnValue(true);
    mockUser.userInfo.id = 43;
    await nextTick();
    expect(links()).toHaveLength(2);
    expect(mockUser.isUserPermissionGreater).toHaveBeenCalledWith("admin");
    mockDomainStore.subtitleEnabled = false;
    await nextTick();
    expect(links()).toHaveLength(0);
  });

  it.each([false, true])(
    "shows the space link only while authorized, collapsed=%s",
    async (collapsed) => {
      const access = reactive({ value: true });
      mockAbilityCan.mockImplementation(
        (action, subject) =>
          action === "open" && subject.path === "/space" && access.value
      );
      const { el } = await mount(collapsed);
      const link = () => el.querySelector('[data-to="/space"]');
      expect(link()?.textContent).toContain("route.space.title");
      access.value = false;
      await nextTick();
      expect(link()).toBeNull();
    }
  );

  it.each([false, true])(
    "shows and revokes organization scenes in both menu layouts, collapsed=%s",
    async (collapsed) => {
      const organizationAccess = reactive({ value: true });
      mockAbilityCan.mockImplementation(
        (action, subject) =>
          (subject.path === "/verse/organization" &&
            organizationAccess.value) ||
          action === "user"
      );
      const { el } = await mount(collapsed);
      expect(
        el.querySelectorAll('[data-to="/verse/organization"]')
      ).toHaveLength(2);
      organizationAccess.value = false;
      await nextTick();
      expect(
        el.querySelectorAll('[data-to="/verse/organization"]')
      ).toHaveLength(0);
    }
  );

  function configurePrefabManager(status = "visible") {
    const prefabPlugin = {
      pluginId: "phototype",
      name: "Prefab Management",
      group: "builtins",
      order: 3,
    };
    mockPluginStore.initialized = true;
    mockPluginStore.configuredEnabledPlugins = [prefabPlugin];
    mockPluginStore.currentTokenPluginAccessStates = {
      phototype: status,
    };
    mockMenuGroups.push({
      id: "builtins",
      name: "Core Tools",
      order: 99,
    });
    mockPluginsByGroup.set("builtins", [prefabPlugin]);
  }

  it.each([false, true])(
    "shows both all-scenes menu entries only while root is present (collapsed=%s)",
    async (collapsed) => {
      const rootAccess = reactive({ value: true });
      mockAbilityCan.mockImplementation(
        (action) => action !== "root" || rootAccess.value
      );
      mockCurrentRoute.path = "/verse/all";
      const { el } = await mount(collapsed);

      expect(el.querySelectorAll('[data-to="/verse/all"]')).toHaveLength(2);
      expect(
        el.querySelector('.popover-menu [data-to="/verse/all"]')?.textContent
      ).toContain("sidebar.allScenes");
      expect(
        el.querySelector('.submenu [data-to="/verse/all"]')?.textContent
      ).toContain("sidebar.allScenes");

      rootAccess.value = false;
      await nextTick();

      expect(el.querySelectorAll('[data-to="/verse/all"]')).toHaveLength(0);
      expect(el.querySelectorAll('[data-to="/verse/index"]')).toHaveLength(2);
      expect(el.querySelectorAll('[data-to="/verse/public"]')).toHaveLength(2);
    }
  );

  it.each([false, true])(
    "keeps the prefab plugin in admin center without a duplicate tools entry (collapsed=%s)",
    async (collapsed) => {
      configurePrefabManager();
      mockCurrentRoute.path = "/plugins/phototype";
      const { el } = await mount(collapsed);
      const links = el.querySelectorAll('[data-to="/plugins/phototype"]');

      expect(links).toHaveLength(2);
      for (const link of links) {
        expect(link.getAttribute("data-query")).toBe(
          JSON.stringify({ pluginUrl: "/prefabs" })
        );
        expect(link.textContent).toContain("sidebar.prefabManagement");
      }
      expect(el.textContent).not.toContain("sidebar.tools");
      expect(el.querySelector('[data-to="/phototype/list"]')).toBeNull();
      if (!collapsed) {
        const submenu = links[1].closest(".submenu") as HTMLElement;
        expect(submenu.style.display).not.toBe("none");
      }
    }
  );

  it.each([false, true])(
    "keeps user management only in Core Tools across permission changes (collapsed=%s)",
    async (collapsed) => {
      configurePrefabManager("loading");
      mockCurrentRoute.path = "/manager/user";
      mockPluginsByGroup.get("builtins")!.push({
        pluginId: "user-management",
        name: "User Management",
        group: "builtins",
        order: 1,
      });
      const { el } = await mount(collapsed);
      const verifyUserLinks = () => {
        expect(el.querySelector('[data-to="/manager/user"]')).toBeNull();
        for (const layout of [".popover-menu", ".submenu-level3"]) {
          expect(
            el.querySelectorAll(
              layout + ' [data-to="/plugins/user-management"]'
            )
          ).toHaveLength(1);
        }
      };
      verifyUserLinks();
      expect(el.textContent).not.toContain("sidebar.adminCenter");
      mockPluginStore.currentTokenPluginAccessStates.phototype = "visible";
      await nextTick();
      verifyUserLinks();
      const adminButton = el.querySelector(
        '[aria-label="sidebar.adminCenter"]'
      )!;
      const group = adminButton.closest(".nav-group")!;
      expect(adminButton.getAttribute("aria-expanded")).toBe("false");
      expect(group.querySelectorAll("a")).toHaveLength(2);
      expect(
        group.querySelectorAll('[data-to="/plugins/phototype"]')
      ).toHaveLength(2);
      mockPluginStore.configuredEnabledPlugins = [];
      await nextTick();
      expect(el.textContent).not.toContain("sidebar.adminCenter");
      verifyUserLinks();
    }
  );

  it.each(["unknown", "loading", "degraded", "forbidden"])(
    "does not offer the prefab plugin while access is %s",
    async (status) => {
      configurePrefabManager(status);
      const { el } = await mount();

      expect(el.textContent).not.toContain("sidebar.prefabManagement");
    }
  );

  it("requires the original root-only phototype menu ability", async () => {
    configurePrefabManager();
    mockAbilityCan.mockImplementation(
      (_action, subject) => subject?.path !== "/phototype/list"
    );
    const { el } = await mount();

    expect(el.textContent).not.toContain("sidebar.prefabManagement");
  });

  it.each([false, true])(
    "explains the root-only prefab entry to admins without a link (collapsed=%s)",
    async (collapsed) => {
      configurePrefabManager("forbidden");
      mockAbilityCan.mockImplementation(
        (action, subject) => action === "open" && subject.path === "/manager"
      );
      const { el } = await mount(collapsed);
      expect(el.querySelector('[data-to="/manager/user"]')).toBeNull();
      expect(el.querySelector('[data-to="/plugins/phototype"]')).toBeNull();
      const notes = el.querySelectorAll(".restricted-entry");
      expect(notes).toHaveLength(2);
      for (const note of notes) {
        expect(note.textContent).toContain("sidebar.prefabManagement");
        expect(note.textContent).toContain("sidebar.rootOnly");
        expect(note.closest("a,button")).toBeNull();
      }
      mockPluginStore.currentTokenPluginAccessStates.phototype = "loading";
      await nextTick();
      expect(el.querySelector(".restricted-entry")).toBeNull();
      mockPluginStore.configuredEnabledPlugins = [];
      mockPluginStore.currentTokenPluginAccessStates.phototype = "forbidden";
      await nextTick();
      expect(el.querySelector(".restricted-entry")).toBeNull();
    }
  );
  it("does not expose admin items to users outside management", async () => {
    configurePrefabManager("forbidden");
    mockAbilityCan.mockReturnValue(false);
    const { el } = await mount();
    expect(el.textContent).not.toContain("sidebar.adminCenter");
    expect(el.textContent).not.toContain("sidebar.prefabManagement");
  });

  it("does not offer an unregistered or disabled prefab plugin", async () => {
    const { el } = await mount();
    expect(el.textContent).not.toContain("sidebar.prefabManagement");
  });

  it.each([false, true])(
    "updates voxel links in both menus when white-label access changes (collapsed=%s)",
    async (collapsed) => {
      const { el } = await mount(collapsed);
      const voxelLinks = () =>
        el.querySelectorAll('[data-to="/resource/voxel/index"]');

      expect(voxelLinks()).toHaveLength(0);
      expect(el.textContent).not.toContain("sidebar.voxel");
      expect(
        el.querySelector('[data-to="/resource/polygen/index"]')
      ).not.toBeNull();

      mockDomainStore.voxelEnabled = true;
      await nextTick();

      expect(voxelLinks()).toHaveLength(2);
      expect(
        el.querySelector('.popover-menu [data-to="/resource/voxel/index"]')
      ).not.toBeNull();
      expect(
        el.querySelector('.submenu [data-to="/resource/voxel/index"]')
      ).not.toBeNull();

      mockDomainStore.voxelEnabled = false;
      await nextTick();

      expect(voxelLinks()).toHaveLength(0);
      expect(el.textContent).not.toContain("sidebar.voxel");
    }
  );

  it("hides the tools root until at least one plugin is visible", async () => {
    mockPluginStore.configuredEnabledPlugins = [
      {
        pluginId: "ai-3d-generator-v3",
      },
    ];

    const { el } = await mount();
    expect(el.textContent).not.toContain("sidebar.tools");
  });

  it("renders the tools root when a visible plugin group exists", async () => {
    showVisiblePluginMenu();

    const { el } = await mount();
    expect(el.textContent).toContain("sidebar.tools");
  });

  it("hides the tools root when every configured plugin is confirmed forbidden", async () => {
    mockPluginStore.initialized = true;
    mockPluginStore.configuredEnabledPlugins = [
      {
        pluginId: "ai-3d-generator-v3",
      },
    ];
    mockPluginStore.currentTokenPluginAccessStates = {
      "ai-3d-generator-v3": "forbidden",
    };
    mockMenuGroups.push({
      id: "ai-tools",
      name: "AI Tools",
      nameI18n: null,
      order: 1,
      icon: "toolbox",
    });

    const { el } = await mount();

    expect(el.textContent).not.toContain("sidebar.tools");
  });

  it("preloads plugin visibility on mount so the tools root only appears for openable plugins", async () => {
    await mount();

    expect(mockEnsureAllEnabledPluginAccess).toHaveBeenCalledOnce();
  });

  it("preloads plugin visibility when entering a plugin route directly", async () => {
    mockCurrentRoute.path = "/plugins/user-management";
    mockPluginStore.configuredEnabledPlugins = [
      {
        pluginId: "user-management",
      },
      {
        pluginId: "ai-3d-generator-v3",
      },
    ];
    mockPluginStore.init.mockResolvedValue(undefined);

    await mount();
    await Promise.resolve();
    await nextTick();

    expect(mockEnsureAllEnabledPluginAccess).toHaveBeenCalledOnce();
  });

  it("preloads plugin visibility after plugin init finishes on direct entry", async () => {
    mockCurrentRoute.path = "/plugins/user-management";
    let resolveInit: (() => void) | null = null;
    mockPluginStore.initialized = false;
    mockPluginStore.configuredEnabledPlugins = [];
    mockPluginStore.init.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveInit = resolve;
        })
    );

    await mount();
    await nextTick();

    expect(mockEnsureAllEnabledPluginAccess).not.toHaveBeenCalled();

    mockPluginStore.initialized = true;
    mockPluginStore.configuredEnabledPlugins = [
      {
        pluginId: "user-management",
      },
      {
        pluginId: "system-admin",
      },
    ];
    resolveInit?.();

    await Promise.resolve();
    await nextTick();
    await nextTick();

    expect(mockEnsureAllEnabledPluginAccess).toHaveBeenCalledOnce();
  });

  it("does not reload plugin visibility when a resolved tools root is opened", async () => {
    showVisiblePluginMenu();

    const { el } = await mount();
    const toolsTrigger = Array.from(el.querySelectorAll(".sidebar-item")).find(
      (node) => node.textContent?.includes("sidebar.tools")
    ) as HTMLElement;

    toolsTrigger.click();
    await nextTick();

    expect(mockEnsureAllEnabledPluginAccess).not.toHaveBeenCalled();
  });

  it("does not reload plugin visibility again when the tools root is closed", async () => {
    showVisiblePluginMenu();

    const { el } = await mount();
    const toolsTrigger = Array.from(el.querySelectorAll(".sidebar-item")).find(
      (node) => node.textContent?.includes("sidebar.tools")
    ) as HTMLElement;

    toolsTrigger.click();
    await nextTick();
    toolsTrigger.click();
    await nextTick();

    expect(mockEnsureAllEnabledPluginAccess).not.toHaveBeenCalled();
  });

  it("does not reload plugin visibility when the resolved collapsed popover is shown", async () => {
    showVisiblePluginMenu();

    const { el } = await mount(true);
    const pluginPopoverShow = el.querySelector(
      ".popover-stub[data-width='220'] .popover-show"
    ) as HTMLButtonElement;

    pluginPopoverShow.click();
    await nextTick();

    expect(mockEnsureAllEnabledPluginAccess).not.toHaveBeenCalled();
  });

  it("expands the active plugin group after plugin visibility becomes available", async () => {
    mockCurrentRoute.path = "/plugins/ai-3d-generator-v3";
    mockPluginStore.initialized = true;
    mockMenuGroups.push({
      id: "ai-tools",
      name: "AI Tools",
      nameI18n: null,
      order: 1,
      icon: "toolbox",
    });

    const { el } = await mount();

    expect(el.querySelector(".submenu-level3")).toBeNull();

    mockPluginsByGroup.set("ai-tools", [
      {
        pluginId: "ai-3d-generator-v3",
        name: "AI 3D Generator",
        nameI18n: null,
        group: "ai-tools",
        order: 1,
      },
    ]);
    await nextTick();
    await nextTick();

    const level3Menu = el.querySelector(".submenu-level3") as HTMLDivElement;
    expect(level3Menu).not.toBeNull();
    expect(level3Menu.style.display).not.toBe("none");
  });
});
