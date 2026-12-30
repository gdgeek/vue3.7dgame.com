import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, nextTick, reactive, ref } from "vue";
import zhCN from "@/lang/zh-CN/common";
import type { PluginMessage } from "@/plugin-system/types";

const mockRoute = reactive({
  path: "/plugins/ai-3d-generator-v3",
  params: {
    pluginId: "ai-3d-generator-v3" as string | undefined,
  },
  query: {} as Record<string, string | undefined>,
});

const mockActivatePlugin = vi.fn();
const mockDeactivatePlugin = vi.fn();
const mockInit = vi.fn();
const mockRefreshConfig = vi.fn();
const mockEnsurePluginAccess = vi.fn();
const mockBroadcastThemeChange = vi.fn();
const mockBroadcastLangChange = vi.fn();
const mockRouterPush = vi.fn();
const mockRouterReplace = vi.fn();
let pluginEventHandler:
  | ((pluginId: string, message: PluginMessage) => void)
  | undefined;
const mockUnsubscribePluginEvent = vi.fn();
const mockOnPluginEvent = vi.fn(
  (handler: (pluginId: string, message: PluginMessage) => void) => {
    pluginEventHandler = handler;
    return mockUnsubscribePluginEvent;
  }
);

const mockPlugins = new Map([
  [
    "ai-3d-generator-v3",
    {
      pluginId: "ai-3d-generator-v3",
      state: "unloaded",
      lastError: undefined as string | undefined,
    },
  ],
  [
    "plugin-b",
    {
      pluginId: "plugin-b",
      state: "unloaded",
      lastError: undefined as string | undefined,
    },
  ],
]);

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

vi.mock("vue-router", () => ({
  useRoute: vi.fn(() => mockRoute),
  useRouter: vi.fn(() => ({
    push: mockRouterPush,
    replace: mockRouterReplace,
  })),
}));

vi.mock("@/store/modules/plugin-system", () => ({
  usePluginSystemStore: vi.fn(() => ({
    init: mockInit,
    refreshConfig: mockRefreshConfig,
    ensurePluginAccess: mockEnsurePluginAccess,
    activatePlugin: mockActivatePlugin,
    deactivatePlugin: mockDeactivatePlugin,
    plugins: mockPlugins,
    hostSessionResolved: true,
    currentTokenPluginAccessStates: {
      phototype: "visible",
      "user-management": "visible",
      "ai-3d-generator-v3": "visible",
      "plugin-b": "visible",
    },
  })),
}));

vi.mock("@/store/modules/app", () => ({
  useAppStoreHook: vi.fn(() => ({
    language: "zh-CN",
  })),
}));

vi.mock("@/composables/useTheme", () => ({
  useTheme: vi.fn(() => ({
    currentThemeName: ref("edu-friendly"),
  })),
}));

vi.mock("@/plugin-system", () => ({
  pluginSystem: {
    broadcastThemeChange: mockBroadcastThemeChange,
    broadcastLangChange: mockBroadcastLangChange,
    onPluginEvent: mockOnPluginEvent,
  },
}));

const cleanups: Array<() => void> = [];

async function mountView() {
  const { default: PluginLayout } = await import(
    "@/plugin-system/views/PluginLayout.vue"
  );

  const el = document.createElement("div");
  document.body.appendChild(el);

  const app = createApp(PluginLayout);
  app.config.globalProperties.$t = (key: string) =>
    zhCN.tools[key.split(".")[1] as keyof typeof zhCN.tools] ?? key;
  app.component("ElButton", {
    emits: ["click"],
    template: "<button @click=\"$emit('click')\"><slot /></button>",
  });
  app.mount(el);

  cleanups.push(() => {
    app.unmount();
    el.remove();
  });

  await nextTick();
  await Promise.resolve();

  return { app, el };
}

describe("plugin-system/views/PluginLayout.vue", () => {
  beforeEach(() => {
    mockRoute.path = "/plugins/ai-3d-generator-v3";
    mockRoute.params.pluginId = "ai-3d-generator-v3";
    mockRoute.query = {};
    mockInit.mockResolvedValue(undefined);
    mockEnsurePluginAccess.mockResolvedValue({
      status: "visible",
      accessScope: "admin-only",
    });
    mockActivatePlugin.mockImplementation(async (pluginId: string) => {
      const info = mockPlugins.get(pluginId);
      if (info) {
        info.state = "active";
        info.lastError = undefined;
      }
    });
    mockDeactivatePlugin.mockResolvedValue(undefined);
    mockBroadcastThemeChange.mockReset();
    mockBroadcastLangChange.mockReset();
    mockRouterPush.mockReset();
    mockRouterReplace.mockReset();
    pluginEventHandler = undefined;
    mockOnPluginEvent.mockClear();
    mockUnsubscribePluginEvent.mockClear();
  });

  afterEach(() => {
    cleanups
      .splice(0)
      .reverse()
      .forEach((fn) => fn());
    mockInit.mockClear();
    mockEnsurePluginAccess.mockClear();
    mockActivatePlugin.mockClear();
    mockDeactivatePlugin.mockClear();
    mockPlugins.get("ai-3d-generator-v3")!.state = "unloaded";
    mockPlugins.get("ai-3d-generator-v3")!.lastError = undefined;
    mockPlugins.get("plugin-b")!.state = "unloaded";
    mockPlugins.get("plugin-b")!.lastError = undefined;
  });

  it("activates the plugin for the current route", async () => {
    const { el } = await mountView();

    expect(mockInit).toHaveBeenCalledOnce();
    expect(mockEnsurePluginAccess).toHaveBeenCalledWith(
      "ai-3d-generator-v3",
      {}
    );
    expect(mockActivatePlugin).toHaveBeenCalledOnce();
    expect(mockActivatePlugin).toHaveBeenCalledWith(
      "ai-3d-generator-v3",
      expect.any(HTMLDivElement),
      expect.objectContaining({
        lang: "zh-CN",
        theme: "edu-friendly",
      })
    );
    expect(el.querySelector(".plugin-page__iframe")).not.toBeNull();
  });

  it.each(["phototype", "user-management"])(
    "rechecks cached management access and never mounts a revoked %s frame",
    async (id) => {
      mockRoute.params.pluginId = id;
      mockRoute.path = "/plugins/" + id;
      mockPlugins.set(id, {
        pluginId: id,
        state: "unloaded",
        lastError: undefined,
      });
      try {
        mockEnsurePluginAccess.mockResolvedValueOnce({
          status: "forbidden",
          accessScope: "root-only",
        });
        const { el } = await mountView();
        expect(mockEnsurePluginAccess).toHaveBeenCalledWith(id, {
          force: true,
        });
        expect(mockActivatePlugin).not.toHaveBeenCalled();
        expect(el.textContent).toContain("无权限访问插件");
      } finally {
        mockPlugins.delete(id);
      }
    }
  );

  it("checks plugin access before activation", async () => {
    mockEnsurePluginAccess.mockResolvedValue({
      status: "visible",
      accessScope: "admin-only",
    });

    await mountView();

    expect(mockEnsurePluginAccess).toHaveBeenCalledWith(
      "ai-3d-generator-v3",
      {}
    );
    expect(mockActivatePlugin).toHaveBeenCalledOnce();
  });

  it("does not activate forbidden plugins", async () => {
    mockEnsurePluginAccess.mockResolvedValue({
      status: "forbidden",
      accessScope: "root-only",
    });

    const { el } = await mountView();

    expect(mockActivatePlugin).not.toHaveBeenCalled();
    expect(el.textContent).toContain("无权限访问插件");
    expect(el.textContent).toContain("root");
  });

  it("shows a stable unavailable state for an unregistered plugin route", async () => {
    mockRoute.path = "/plugins/stale-plugin";
    mockRoute.params.pluginId = "stale-plugin";

    const { el } = await mountView();

    expect(mockInit).toHaveBeenCalledOnce();
    expect(mockEnsurePluginAccess).not.toHaveBeenCalled();
    expect(mockActivatePlugin).not.toHaveBeenCalled();
    expect(el.textContent).toContain("插件不可用");
    expect(el.querySelector(".plugin-page__iframe")?.childElementCount).toBe(0);
    const retry = el.querySelector("button");
    expect(retry).not.toBeNull();
    retry!.click();
    await nextTick();
    expect(mockRefreshConfig).toHaveBeenCalledOnce();
  });

  it("does not replace host-expiry handling with local plugin error text on 401", async () => {
    mockEnsurePluginAccess.mockRejectedValueOnce({
      response: { status: 401 },
      message: "host expired",
    });

    const { el } = await mountView();

    expect(mockActivatePlugin).not.toHaveBeenCalled();
    expect(el.textContent).not.toContain("加载插件失败");
    expect(el.textContent).not.toContain("host expired");
    expect(el.querySelector(".plugin-page")?.getAttribute("aria-busy")).toBe(
      "false"
    );
  });

  it("retries degraded access by checking access again before activation", async () => {
    mockEnsurePluginAccess
      .mockResolvedValueOnce({
        status: "degraded",
        accessScope: "admin-only",
      })
      .mockResolvedValueOnce({
        status: "visible",
        accessScope: "admin-only",
      });

    const { el } = await mountView();

    expect(mockActivatePlugin).not.toHaveBeenCalled();
    expect(el.textContent).toContain("插件暂时不可用，请稍后重试");

    const retryButton = el.querySelector("button") as HTMLButtonElement;
    retryButton.click();
    await nextTick();
    await Promise.resolve();
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    await Promise.resolve();

    expect(mockEnsurePluginAccess).toHaveBeenCalledTimes(2);
    expect(mockActivatePlugin).toHaveBeenCalledOnce();
  });

  it("does not activate a stale plugin after switching routes", async () => {
    const staleAccess = createDeferred<{
      status: "visible";
      accessScope: "admin-only";
    }>();
    mockEnsurePluginAccess.mockImplementation((id: string) => {
      if (id === "ai-3d-generator-v3") {
        return staleAccess.promise;
      }
      return Promise.resolve({
        status: "visible" as const,
        accessScope: "admin-only" as const,
      });
    });

    await mountView();

    mockRoute.params.pluginId = "plugin-b";
    await nextTick();
    await Promise.resolve();
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    await Promise.resolve();

    staleAccess.resolve({
      status: "visible",
      accessScope: "admin-only",
    });
    await Promise.resolve();
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    await Promise.resolve();

    expect(mockActivatePlugin).toHaveBeenCalledTimes(1);
    expect(mockActivatePlugin).toHaveBeenCalledWith(
      "plugin-b",
      expect.any(HTMLDivElement),
      expect.objectContaining({
        lang: "zh-CN",
        theme: "edu-friendly",
      })
    );
  });

  it("does not activate the plugin when retry access becomes forbidden", async () => {
    mockEnsurePluginAccess
      .mockResolvedValueOnce({
        status: "degraded",
        accessScope: "admin-only",
      })
      .mockResolvedValueOnce({
        status: "forbidden",
        accessScope: "root-only",
      });

    const { el } = await mountView();

    const retryButton = el.querySelector("button") as HTMLButtonElement;
    retryButton.click();
    await nextTick();
    await Promise.resolve();
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    await Promise.resolve();

    expect(mockActivatePlugin).not.toHaveBeenCalled();
    expect(el.textContent).toContain("无权限访问插件");
  });

  it("deactivates the last mounted plugin even if the route param is already cleared", async () => {
    const { app } = await mountView();

    mockDeactivatePlugin.mockClear();

    mockRoute.params.pluginId = undefined;
    app.unmount();

    expect(mockDeactivatePlugin).toHaveBeenCalledWith(
      "ai-3d-generator-v3",
      expect.any(HTMLDivElement)
    );
  });

  it("ignores host events from stale plugin ids during route switches", async () => {
    await mountView();

    const deactivation = createDeferred<void>();
    mockDeactivatePlugin.mockImplementationOnce(async () => {
      return deactivation.promise;
    });

    mockRoute.params.pluginId = "plugin-b";
    await nextTick();
    await Promise.resolve();
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    await Promise.resolve();

    expect(mockOnPluginEvent).toHaveBeenCalledOnce();
    expect(pluginEventHandler).toBeDefined();

    pluginEventHandler?.("ai-3d-generator-v3", {
      type: "EVENT",
      id: "event-stale",
      payload: {
        event: "navigate-host",
        path: "/resource/legacy/index",
        query: {
          lang: "zh-CN",
          theme: "edu-friendly",
          resourceId: "7391",
        },
      },
    });

    await nextTick();

    expect(mockRouterPush).not.toHaveBeenCalled();

    deactivation.resolve();
    await Promise.resolve();
  });

  it("routes host navigation events from the mounted plugin through PluginSystem", async () => {
    await mountView();

    expect(mockOnPluginEvent).toHaveBeenCalledOnce();
    expect(pluginEventHandler).toBeDefined();

    pluginEventHandler?.("ai-3d-generator-v3", {
      type: "EVENT",
      id: "event-1",
      payload: {
        event: "navigate-host",
        path: "/resource/polygen/index",
        query: {
          lang: "zh-CN",
          theme: "edu-friendly",
          resourceId: "5391",
          open: "1",
        },
      },
    });

    await nextTick();

    expect(mockRouterPush).toHaveBeenCalledWith({
      path: "/resource/polygen/index",
      query: {
        lang: "zh-CN",
        theme: "edu-friendly",
        resourceId: "5391",
        open: "1",
      },
    });
  });

  it("syncs mounted plugin URL change events into the host route query", async () => {
    await mountView();

    pluginEventHandler?.("ai-3d-generator-v3", {
      type: "EVENT",
      id: "event-plugin-url",
      payload: {
        event: "plugin-url-changed",
        pluginUrl: "/sample?tab=detail#top",
      },
    });

    await nextTick();

    expect(mockRouterReplace).toHaveBeenCalledWith({
      path: "/plugins/ai-3d-generator-v3",
      query: {
        pluginUrl: "/sample?tab=detail#top",
      },
    });
  });

  it("allows the same plugin URL sync to retry after router.replace rejects", async () => {
    mockRouterReplace
      .mockRejectedValueOnce(new Error("navigation rejected"))
      .mockImplementationOnce(
        async ({ query }: { query: Record<string, string> }) => {
          mockRoute.query = query;
          await nextTick();
        }
      );
    await mountView();
    mockActivatePlugin.mockClear();
    mockDeactivatePlugin.mockClear();

    const message: PluginMessage = {
      type: "EVENT",
      id: "event-plugin-url-retry",
      payload: {
        event: "plugin-url-changed",
        pluginUrl: "/sample?tab=detail#top",
      },
    };

    pluginEventHandler?.("ai-3d-generator-v3", message);
    await Promise.resolve();
    await Promise.resolve();
    pluginEventHandler?.("ai-3d-generator-v3", message);
    await Promise.resolve();
    await nextTick();

    expect(mockRouterReplace).toHaveBeenCalledTimes(2);
    expect(mockDeactivatePlugin).not.toHaveBeenCalled();
    expect(mockActivatePlugin).not.toHaveBeenCalled();
  });

  it("keeps the iframe mounted when pluginUrl is echoed from that iframe", async () => {
    mockRouterReplace.mockImplementation(
      async ({ query }: { query: Record<string, string> }) => {
        mockRoute.query = query;
        await nextTick();
      }
    );
    await mountView();
    mockActivatePlugin.mockClear();
    mockDeactivatePlugin.mockClear();

    pluginEventHandler?.("ai-3d-generator-v3", {
      type: "EVENT",
      id: "event-plugin-url-echo",
      payload: {
        event: "plugin-url-changed",
        pluginUrl: "/sample?tab=detail#top",
      },
    });

    await nextTick();
    await Promise.resolve();
    await nextTick();

    expect(mockDeactivatePlugin).not.toHaveBeenCalled();
    expect(mockActivatePlugin).not.toHaveBeenCalled();
  });

  it("reactivates the iframe when pluginUrl changes outside that iframe", async () => {
    await mountView();
    mockActivatePlugin.mockClear();
    mockDeactivatePlugin.mockClear();

    mockRoute.query = {
      pluginUrl: "/external?view=details",
    };
    await nextTick();
    await Promise.resolve();
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    await Promise.resolve();

    expect(mockDeactivatePlugin).toHaveBeenCalledOnce();
    expect(mockDeactivatePlugin).toHaveBeenCalledWith(
      "ai-3d-generator-v3",
      expect.any(HTMLDivElement)
    );
    expect(mockActivatePlugin).toHaveBeenCalledOnce();
    expect(mockActivatePlugin).toHaveBeenCalledWith(
      "ai-3d-generator-v3",
      expect.any(HTMLDivElement),
      expect.objectContaining({
        pluginUrl: "/external?view=details",
      })
    );
  });

  it("coalesces rapid external pluginUrl changes and activates only the latest URL", async () => {
    await mountView();
    mockActivatePlugin.mockClear();
    mockDeactivatePlugin.mockClear();
    mockEnsurePluginAccess.mockClear();

    const firstAccessCheck = createDeferred<{
      status: "visible";
      accessScope: "admin-only";
    }>();
    mockEnsurePluginAccess.mockImplementationOnce(
      () => firstAccessCheck.promise
    );

    mockRoute.query = { pluginUrl: "/external-a" };
    await nextTick();
    await Promise.resolve();
    await Promise.resolve();

    expect(mockDeactivatePlugin).toHaveBeenCalledTimes(1);
    expect(mockEnsurePluginAccess).toHaveBeenCalledTimes(1);

    mockRoute.query = { pluginUrl: "/external-b" };
    await nextTick();
    await Promise.resolve();

    expect(mockActivatePlugin).not.toHaveBeenCalled();

    firstAccessCheck.resolve({
      status: "visible",
      accessScope: "admin-only",
    });
    await Promise.resolve();
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    await Promise.resolve();
    await nextTick();

    // The second URL arrived before mounting. No second teardown is needed.
    expect(mockDeactivatePlugin).toHaveBeenCalledTimes(1);
    expect(mockActivatePlugin).toHaveBeenCalledTimes(1);
    expect(mockActivatePlugin).toHaveBeenCalledWith(
      "ai-3d-generator-v3",
      expect.any(HTMLDivElement),
      expect.objectContaining({
        pluginUrl: "/external-b",
      })
    );
  });

  it("unsubscribes plugin event handlers when unmounted", async () => {
    const { app } = await mountView();

    app.unmount();

    expect(mockUnsubscribePluginEvent).toHaveBeenCalledOnce();
  });
  it.each(["loading", "unknown"])(
    "does not start a frame before a positive decision (%s)",
    async (status) => {
      mockEnsurePluginAccess.mockResolvedValueOnce({ status });
      const { el } = await mountView();
      expect(mockActivatePlugin).not.toHaveBeenCalled();
      expect(el.textContent).toContain("插件暂时不可用");
    }
  );

  it("hides the outgoing frame on the first route update and only reveals the replacement after its handshake", async () => {
    const old = document.createElement("iframe");
    const replacement = document.createElement("iframe");
    const release = createDeferred<void>();
    const handshake = createDeferred<string>();
    mockActivatePlugin
      .mockImplementationOnce((id: string, container: HTMLElement) => {
        container.append(old);
        mockPlugins.get(id)!.state = "active";
        return "ready";
      })
      .mockImplementationOnce((_id: string, container: HTMLElement) => {
        container.append(replacement);
        return handshake.promise;
      });
    mockDeactivatePlugin.mockImplementationOnce(async () => {
      await release.promise;
      old.remove();
    });
    const { el } = await mountView();
    const page = el.querySelector(".plugin-page")!;
    const host = page.querySelector(".plugin-page__iframe")!;
    await vi.waitFor(() => expect(host.hasAttribute("inert")).toBe(false));
    expect(page.querySelector("iframe")).toBe(old);

    mockRoute.params.pluginId = "plugin-b";
    await nextTick();
    expect(page.getAttribute("aria-busy")).toBe("true");
    expect(old.closest("[inert]")).toBe(host);
    expect(host.getAttribute("aria-hidden")).toBe("true");
    expect(host.classList.contains("content-reveal")).toBe(false);
    expect(
      page.querySelector('[role="status"] .collection-skeleton')
    ).not.toBeNull();
    release.resolve();
    await vi.waitFor(() => expect(host.firstElementChild).toBe(replacement));
    expect(replacement.closest("[inert]")).toBe(host);
    expect(page.getAttribute("aria-busy")).toBe("true");

    mockPlugins.get("plugin-b")!.state = "active";
    handshake.resolve("ready");
    await handshake.promise;
    await nextTick();
    expect(page.getAttribute("aria-busy")).toBe("false");
    expect(page.querySelector('[role="status"]')).toBeNull();
    expect(host.getAttribute("aria-hidden")).toBe("false");
    expect(host.classList.contains("content-reveal")).toBe(true);
    expect(replacement.closest("[inert]")).toBeNull();
    expect(page.querySelector("iframe")).toBe(replacement);
    expect(mockActivatePlugin).toHaveBeenCalledTimes(2);
  });

  it("stays busy until handshake and provides an actionable timeout", async () => {
    const mount = createDeferred<string>();
    mockActivatePlugin.mockReturnValueOnce(mount.promise);
    const { el } = await mountView();
    expect(el.querySelector(".plugin-page__loading")?.textContent).toContain(
      "正在连接插件"
    );
    expect(
      el.querySelector(".plugin-page__iframe")?.hasAttribute("inert")
    ).toBe(true);
    mount.resolve("timeout");
    await Promise.resolve();
    await nextTick();
    expect(el.querySelector(".collection-skeleton")).toBeNull();
    expect(el.querySelector(".plugin-page__iframe[inert]")).not.toBeNull();
    expect(el.textContent).toContain("插件没有响应");
    expect(el.querySelector("button")?.textContent).toContain("重试");
  });

  it("a stale A completion cannot unload the replacement A after switching A/B/A", async () => {
    const waiting = createDeferred<string>();
    mockActivatePlugin.mockReturnValueOnce(waiting.promise);
    const { el } = await mountView();
    mockRoute.params.pluginId = "plugin-b";
    await new Promise((resolve) => setTimeout(resolve, 0));
    mockRoute.params.pluginId = "ai-3d-generator-v3";
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mockActivatePlugin).toHaveBeenCalledTimes(3);
    mockDeactivatePlugin.mockClear();
    waiting.resolve("timeout");
    await Promise.resolve();
    await nextTick();
    expect(mockDeactivatePlugin).not.toHaveBeenCalled();
    expect(el.querySelector(".plugin-page__error")).toBeNull();
    expect(el.querySelector(".plugin-page__loading")).toBeNull();
    expect(
      el.querySelector(".plugin-page__iframe:not([inert])")
    ).not.toBeNull();
  });

  it("cancels a pending host update when the plugin quickly returns to its original page", async () => {
    mockRoute.query = { pluginUrl: "/", lang: "zh-CN" };
    const leaving = createDeferred<void>();
    mockRouterReplace.mockReturnValueOnce(leaving.promise);
    await mountView();
    const send = (pluginUrl: string) =>
      pluginEventHandler?.("ai-3d-generator-v3", {
        type: "EVENT",
        id: "rapid-url",
        payload: { event: "plugin-url-changed", pluginUrl },
      });
    send("/history");
    send("/history");
    send("/");
    expect(mockRouterReplace.mock.calls.map(([to]) => to.query)).toEqual([
      { pluginUrl: "/history", lang: "zh-CN" },
      { pluginUrl: "/", lang: "zh-CN" },
    ]);
    leaving.resolve();
    await nextTick();
    expect(mockDeactivatePlugin).not.toHaveBeenCalled();
  });

  it("does not let the first A erase the last A's echo during rapid A-B-A events", async () => {
    const first = createDeferred<void>();
    const last = createDeferred<void>();
    mockRouterReplace
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce(undefined)
      .mockReturnValueOnce(last.promise);
    await mountView();
    for (const pluginUrl of ["/admin", "/history", "/admin"]) {
      pluginEventHandler?.("ai-3d-generator-v3", {
        type: "EVENT",
        id: "rapid-url",
        payload: { event: "plugin-url-changed", pluginUrl },
      });
    }
    first.resolve();
    await Promise.resolve();
    await nextTick();
    mockRoute.query = { pluginUrl: "/admin" };
    await nextTick();
    last.resolve();
    expect(mockRouterReplace).toHaveBeenCalledTimes(3);
    expect(mockDeactivatePlugin).not.toHaveBeenCalled();
    expect(mockActivatePlugin).toHaveBeenCalledOnce();
  });
});
