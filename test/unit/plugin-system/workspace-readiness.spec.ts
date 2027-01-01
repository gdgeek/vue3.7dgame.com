import { beforeEach, afterEach, expect, it, vi, describe } from "vitest";
import {
  createApp,
  defineComponent,
  h,
  nextTick,
  reactive,
  ref,
  type App,
} from "vue";
import { createPinia, disposePinia, type Pinia } from "pinia";
import { pluginSystem } from "@/plugin-system";
import { usePluginSystemStore } from "@/store/modules/plugin-system";
import { usePluginMenu } from "@/plugin-system/views/usePluginMenu";
import { PLUGIN_HANDSHAKE_TIMEOUT } from "@/plugin-system/core/PluginMount";
import PluginLayout from "@/plugin-system/views/PluginLayout.vue";
import zh from "@/lang/zh-CN/common";

type SessionListener = (
  value: { accessToken: string },
  event: { reason: string }
) => void;
const transport = vi.hoisted(() => ({
  token: "session-a",
  listeners: new Set<SessionListener>(),
  api: vi.fn(),
  verify: vi.fn(),
}));
vi.mock("@/services/auth/authClient", () => ({
  default: {
    getAccessToken: () => transport.token,
    onTokenChanged: (listener: SessionListener) => {
      transport.listeners.add(listener);
      return () => transport.listeners.delete(listener);
    },
  },
}));
vi.mock("@/plugin-system/services/systemAdminApi", () => ({
  getSystemAdminPluginList: transport.api,
}));
vi.mock("@/plugin-system/services/hostSessionApi", () => ({
  verifyPluginHostSession: transport.verify,
}));
vi.mock("@/store", () => ({ store: {} }));
vi.mock("@/store/modules/user", () => ({ useUserStore: () => user }));
vi.mock("@/store/modules/app", () => ({
  useAppStoreHook: () => ({ language: "zh-CN" }),
}));
vi.mock("@/composables/useTheme", () => ({
  useTheme: () => ({ currentThemeName: ref("standard") }),
}));
vi.mock("vue-router", () => ({
  useRoute: () => route,
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

const user = reactive<{
  userInfo: null | {
    id: number;
    roles: string[];
    organizations?: { id: number; name: string }[];
  };
}>({ userInfo: null });
const route = reactive({
  params: { pluginId: "alpha" },
  query: {},
  path: "/plugins/alpha",
});
const plugin = (id: string, accessScope = "auth-only") => ({
  id,
  name: id,
  icon: "Tools",
  group: "group",
  url: "https://plugins.example.test/" + id,
  version: "1",
  enabled: true,
  order: 1,
  accessScope,
});
const config = (...ids: string[]) => ({
  version: "1",
  plugins: ids.map((id) => plugin(id)),
  menuGroups: [],
});
const apiResponse = (...ids: string[]) => ({ data: { data: config(...ids) } });
const verified = (...roles: string[]) => ({ data: { data: { roles } } });
const changeToken = (token: string, reason = "refresh") => {
  transport.token = token;
  for (const listener of transport.listeners)
    listener({ accessToken: token }, { reason });
};
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((accept) => {
    resolve = accept;
  });
  return { promise, resolve };
}

let el: HTMLDivElement;
let app: App;
let pinia: Pinia;
let store: ReturnType<typeof usePluginSystemStore>;
const frame = () => el.querySelector("iframe");
const flush = async () => {
  await nextTick();
  await vi.advanceTimersByTimeAsync(0);
  await nextTick();
};
async function open(withSidebar = true) {
  app = createApp(
    defineComponent({
      setup() {
        store = usePluginSystemStore();
        if (withSidebar) usePluginMenu(store);
        return () => h(PluginLayout);
      },
    })
  );
  pinia = createPinia();
  app.use(pinia);
  app.config.globalProperties.$t = (key: string) =>
    zh.tools[key.split(".")[1] as keyof typeof zh.tools] ?? key;
  app.component("ElButton", { template: "<button><slot /></button>" });
  app.mount(el);
  await flush();
}
function message(
  source: Window,
  type = "PLUGIN_READY",
  payload: Record<string, unknown> = {},
  requestId?: string
) {
  window.dispatchEvent(
    new MessageEvent("message", {
      origin: "https://plugins.example.test",
      source,
      data: { type, id: "fixture", payload, requestId },
    })
  );
}
async function connect() {
  const source = frame()!.contentWindow!;
  const post = vi.spyOn(source, "postMessage").mockImplementation(() => {});
  message(source);
  await flush();
  expect(store.activePluginId).toBe(route.params.pluginId);
  expect(el.querySelector(".plugin-page__iframe")?.hasAttribute("inert")).toBe(
    false
  );
  return { post, source };
}
beforeEach(() => {
  vi.useFakeTimers();
  transport.token = "session-a";
  transport.api.mockReset().mockResolvedValue(apiResponse("alpha", "beta"));
  transport.verify.mockReset().mockResolvedValue(verified("user"));
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({ ok: true, json: async () => config() })
  );
  user.userInfo = null;
  route.params.pluginId = "alpha";
  el = document.createElement("div");
  document.body.appendChild(el);
});
afterEach(async () => {
  app?.unmount();
  if (pinia) disposePinia(pinia);
  await pluginSystem.destroy();
  el.remove();
  transport.listeners.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("sidebar + direct plugin route with real Pinia, registry, loader and message bus", () => {
  it("allows a direct link to recover after an API outage without refreshing the host", async () => {
    transport.api.mockRejectedValueOnce(new Error("offline"));
    await open();
    expect(frame()).toBeNull();
    expect(el.textContent).toContain(zh.tools.partial);
    expect(transport.verify).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(transport.api).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenCalledOnce();
    expect(transport.verify).toHaveBeenCalledOnce();
    expect(store.enabledPlugins).toHaveLength(2);
    expect(el.querySelector(".plugin-page")?.getAttribute("aria-busy")).toBe(
      "true"
    );
    await connect();
  });
  it("never mounts before verification, and only the newest window completes A → B → A", async () => {
    const check = deferred<ReturnType<typeof verified>>();
    transport.verify.mockReturnValueOnce(check.promise);
    await open();
    expect(frame()).toBeNull();
    expect(el.textContent).toContain(zh.tools.access);
    expect(transport.api).toHaveBeenCalledOnce();
    expect(transport.verify).toHaveBeenCalledOnce();
    check.resolve(verified("user"));
    await flush();
    const old = frame()!.contentWindow!;
    route.params.pluginId = "beta";
    await flush();
    const middle = frame()!.contentWindow!;
    route.params.pluginId = "alpha";
    await flush();
    expect(frame()?.contentWindow).not.toBe(old);
    message(old);
    message(middle);
    await flush();
    expect(store.activePluginId).toBeNull();
    await connect();
    expect(transport.verify).toHaveBeenCalledOnce();
    expect(el.querySelectorAll("iframe")).toHaveLength(1);
  });
  it.each([false, true])(
    "retries a loaded document that never sent READY only once (recovered %s)",
    async (recovered) => {
      await open();
      const first = frame()!;
      const stale = first.contentWindow!;
      first.dispatchEvent(new Event("load"));
      await vi.advanceTimersByTimeAsync(PLUGIN_HANDSHAKE_TIMEOUT);
      await flush();
      const replacement = frame()!;
      expect(replacement).toBeTruthy();
      expect(replacement).not.toBe(first);
      expect(first.isConnected).toBe(false);
      message(stale);
      replacement.dispatchEvent(new Event("load"));
      expect(store.activePluginId).toBeNull();
      if (recovered) await connect();
      await vi.advanceTimersByTimeAsync(PLUGIN_HANDSHAKE_TIMEOUT * 3);
      expect(transport.verify).toHaveBeenCalledOnce();
      if (recovered) expect(frame()).toBe(replacement);
      else {
        expect(frame()).toBeNull();
        expect(el.textContent).toContain(zh.tools.timeout);
      }
    }
  );

  it("never restarts a document that may already have initialized when all ACKs are lost", async () => {
    await open();
    const child = frame()!;
    child.dispatchEvent(new Event("load"));
    const post = vi
      .spyOn(child.contentWindow!, "postMessage")
      .mockImplementation(() => {});
    message(child.contentWindow!, "PLUGIN_READY", { initAck: true });
    await vi.advanceTimersByTimeAsync(PLUGIN_HANDSHAKE_TIMEOUT);
    await flush();
    expect(post.mock.calls.map(([item]) => item.type)).toEqual([
      "INIT",
      "INIT",
      "INIT",
      "INIT",
      "DESTROY",
    ]);
    expect(frame()).toBeNull();
    expect(el.textContent).toContain(zh.tools.timeout);
  });

  it("tears down a silent plugin and lets a real retry button start a clean handshake", async () => {
    await open();
    await vi.advanceTimersByTimeAsync(PLUGIN_HANDSHAKE_TIMEOUT);
    expect(frame()).toBeNull();
    expect(el.textContent).toContain(zh.tools.timeout);
    el.querySelector("button")!.click();
    await flush();
    await connect();
    expect(transport.verify).toHaveBeenCalledTimes(2);
  });
  it("re-reads an in-flight public-only catalog if credentials rotated before it finished", async () => {
    const first = deferred<ReturnType<typeof apiResponse>>();
    transport.api.mockReturnValueOnce(first.promise);
    await open();
    changeToken("session-b");
    first.resolve(apiResponse("public"));
    await flush();
    expect(transport.api).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenCalledOnce();
    expect(store.enabledPlugins.map((p) => p.pluginId)).toEqual([
      "alpha",
      "beta",
    ]);
    await connect();
  });
  it("holds READY across token rotation until the new permissions have been verified", async () => {
    await open();
    const source = frame()!.contentWindow!;
    const post = vi.spyOn(source, "postMessage").mockImplementation(() => {});
    const pending = deferred<ReturnType<typeof verified>>();
    transport.verify.mockReturnValueOnce(pending.promise);
    changeToken("fresh");
    message(source);
    await flush();
    expect(post).not.toHaveBeenCalled();
    expect(store.activePluginId).toBeNull();
    pending.resolve(verified("user"));
    await flush();
    expect(store.activePluginId).toBe("alpha");
    expect(post).toHaveBeenCalledOnce();
    expect(post.mock.calls[0][0]).toMatchObject({
      type: "INIT",
      payload: { token: "fresh" },
    });
  });

  it("holds a late ACK behind the current authorization check, then delivers only the fresh credential", async () => {
    await open();
    const source = frame()!.contentWindow!;
    const post = vi.spyOn(source, "postMessage").mockImplementation(() => {});
    message(source, "PLUGIN_READY", { initAck: true });
    await flush();
    expect(post).toHaveBeenCalledOnce();
    expect(store.activePluginId).toBeNull();
    expect(frame()?.closest("[inert]")).toBeTruthy();
    const pending = deferred<ReturnType<typeof verified>>();
    transport.verify.mockReturnValueOnce(pending.promise);
    changeToken("fresh");
    message(source, "INIT_ACK", {}, "fixture");
    await vi.advanceTimersByTimeAsync(700);
    expect(post).toHaveBeenCalledOnce();
    expect(store.activePluginId).toBeNull();
    pending.resolve(verified("user"));
    await flush();
    expect(post.mock.calls[1][0]).toMatchObject({
      type: "INIT",
      requestId: "fixture",
      payload: { token: "fresh" },
    });
    expect(store.activePluginId).toBeNull();
    message(source, "INIT_ACK", {}, "fixture");
    await flush();
    expect(store.activePluginId).toBe("alpha");
    expect(frame()?.closest("[inert]")).toBeNull();
    expect(post.mock.calls[2][0]).toMatchObject({
      type: "TOKEN_UPDATE",
      payload: { token: "fresh" },
    });
    await vi.advanceTimersByTimeAsync(PLUGIN_HANDSHAKE_TIMEOUT);
    expect(post).toHaveBeenCalledTimes(3);
  });

  it("cancels an unacknowledged INIT when roles are revoked in mid-flight", async () => {
    const config = apiResponse("alpha");
    config.data.data.plugins[0].accessScope = "root-only";
    transport.api.mockResolvedValue(config);
    transport.verify.mockResolvedValueOnce(verified("root"));
    await open();
    const source = frame()!.contentWindow!;
    const post = vi.spyOn(source, "postMessage").mockImplementation(() => {});
    message(source, "PLUGIN_READY", { initAck: true });
    changeToken("restricted");
    await flush();
    message(source, "INIT_ACK", {}, "fixture");
    await vi.advanceTimersByTimeAsync(PLUGIN_HANDSHAKE_TIMEOUT);
    expect(post.mock.calls.map(([payload]) => payload.type)).toEqual([
      "INIT",
      "DESTROY",
    ]);
    expect(frame()).toBeNull();
    expect(store.activePluginId).toBeNull();
  });

  it("rechecks access without a sidebar and retains a locked frame while verification recovers", async () => {
    await open(false);
    const original = frame();
    const { post } = await connect();
    const next = deferred<ReturnType<typeof verified>>();
    transport.verify.mockReturnValueOnce(next.promise);
    changeToken("rotated");
    await flush();
    expect(transport.verify).toHaveBeenCalledTimes(2);
    expect(el.textContent).toContain(zh.tools.access);
    expect(frame()?.closest("[inert]")).toBeTruthy();
    expect(post).toHaveBeenCalledOnce();
    next.resolve({ data: { data: {} } } as ReturnType<typeof verified>);
    await flush();
    expect(el.textContent).toContain(zh.tools.degraded);
    expect(frame()).toBe(original);
    expect(frame()?.closest("[inert]")).toBeTruthy();
    el.querySelector("button")!.click();
    await flush();
    expect(frame()).toBe(original);
    expect(frame()?.closest("[inert]")).toBeNull();
    expect(transport.verify).toHaveBeenCalledTimes(3);
    expect(post.mock.calls.map(([event]) => event.type)).toEqual([
      "INIT",
      "TOKEN_UPDATE",
    ]);
  });

  it("does not accept a failed verify-token envelope even if it includes old roles", async () => {
    transport.verify.mockResolvedValueOnce({
      data: { code: 1, data: { roles: ["root"] } },
    });
    await open();
    expect(frame()).toBeNull();
    expect(el.textContent).toContain(zh.tools.degraded);
    expect(store.enabledPlugins).toHaveLength(0);
    expect(transport.verify).toHaveBeenCalledOnce();
  });

  it("waits for the latest catalog if credentials rotate more than once during startup", async () => {
    const first = deferred<ReturnType<typeof apiResponse>>();
    const second = deferred<ReturnType<typeof apiResponse>>();
    transport.api
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    await open();
    changeToken("session-b");
    first.resolve(apiResponse("public"));
    await flush();
    changeToken("session-c");
    second.resolve(apiResponse("obsolete"));
    await flush();
    expect(transport.api).toHaveBeenCalledTimes(3);
    expect(fetch).toHaveBeenCalledOnce();
    await connect();
    expect(store.enabledPlugins.map((p) => p.pluginId)).toEqual([
      "alpha",
      "beta",
    ]);
  });

  it("does not send a fresh credential to an active plugin that loses access", async () => {
    transport.api.mockResolvedValue({
      data: { ...config(), plugins: [plugin("alpha", "root-only")] },
    });
    transport.verify.mockResolvedValueOnce(verified("root"));
    await open();
    const { post } = await connect();
    const pending = deferred<ReturnType<typeof verified>>();
    transport.verify.mockReturnValueOnce(pending.promise);
    changeToken("downgraded");
    await flush();
    expect(post).toHaveBeenCalledOnce();
    pending.resolve(verified("user"));
    await flush();
    expect(frame()).toBeNull();
    expect(post.mock.calls.map(([msg]) => msg.type)).toEqual([
      "INIT",
      "DESTROY",
    ]);
  });

  it("keeps a working frame through ordinary rotation and detaches it on account change", async () => {
    await open();
    const current = frame();
    const { post } = await connect();
    changeToken("session-b");
    await flush();
    expect(frame()).toBe(current);
    expect(transport.verify).toHaveBeenCalledTimes(2);
    expect(post.mock.calls.map(([msg]) => msg.type)).toEqual([
      "INIT",
      "TOKEN_UPDATE",
    ]);
    transport.api.mockResolvedValue(apiResponse("other"));
    changeToken("different-account", "login");
    expect(frame()).toBeNull();
    await flush();
    expect(store.activePluginId).toBeNull();
    expect(store.enabledPlugins.map((p) => p.pluginId)).toEqual(["other"]);
    expect(JSON.stringify(post.mock.calls)).not.toContain("different-account");
    expect(el.textContent).toContain(zh.tools.unavailable);
  });
  it("applies a late restrictive profile to a previously verified root tool", async () => {
    transport.api.mockResolvedValue({
      data: {
        ...config(),
        plugins: [plugin("alpha", "root-only"), plugin("beta")],
      },
    });
    transport.verify.mockResolvedValue(verified("root"));
    await open();
    await connect();
    user.userInfo = { id: 1, roles: ["user"] };
    await flush();
    expect(frame()).toBeNull();
    expect(store.activePluginId).toBeNull();
    expect(store.enabledPlugins.map((p) => p.pluginId)).toEqual(["beta"]);
    expect(el.textContent).toContain(zh.tools.rootOnly);
  });
  it("restores organization tools after the list silently fell back to public during a verification outage", async () => {
    transport.api.mockResolvedValueOnce(apiResponse("public"));
    transport.verify.mockRejectedValueOnce(new Error("offline"));
    await open();
    expect(store.enabledPlugins).toHaveLength(0);
    expect(frame()).toBeNull();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(transport.api).toHaveBeenCalledTimes(2);
    expect(transport.verify).toHaveBeenCalledTimes(2);
    await connect();
  });
  it("preserves a working tool on failed catalog refresh, accepts a later empty catalog", async () => {
    await open();
    await connect();
    const original = frame();
    transport.api.mockRejectedValueOnce(new Error("offline"));
    await store.refreshRemoteConfig(true);
    await flush();
    expect(frame()).toBe(original);
    expect(store.incompleteConfig).toBe(true);
    expect(store.activePluginId).toBe("alpha");
    transport.api.mockResolvedValueOnce(apiResponse());
    await store.refreshRemoteConfig(true);
    await flush();
    expect(frame()).toBeNull();
    expect(store.incompleteConfig).toBe(false);
    expect(el.textContent).toContain(zh.tools.unavailable);
  });

  it("preserves a working iframe across reordered JSON but replaces it when its configuration changes", async () => {
    const snapshot = (extraConfig: Record<string, unknown>) => ({
      data: {
        data: { ...config(), plugins: [{ ...plugin("alpha"), extraConfig }] },
      },
    });
    transport.api
      .mockResolvedValueOnce(
        snapshot({ organization: { id: 1, title: "A" }, tabs: ["a", "b"] })
      )
      .mockResolvedValueOnce(
        snapshot({ tabs: ["a", "b"], organization: { title: "A", id: 1 } })
      )
      .mockResolvedValueOnce(
        snapshot({ tabs: ["b", "a"], organization: { title: "A", id: 1 } })
      );
    await open();
    const first = frame();
    await connect();
    await store.refreshRemoteConfig();
    await flush();
    expect(frame()).toBe(first);
    expect(store.activePluginId).toBe("alpha");
    await store.refreshRemoteConfig();
    await flush();
    expect(first?.isConnected).toBe(false);
    expect(frame()).not.toBe(first);
    expect(store.activePluginId).toBeNull();
    await connect();
  });

  it("handles an administrative registry change without losing the current iframe", async () => {
    route.params.pluginId = "system-admin";
    transport.verify.mockResolvedValue(verified("root"));
    transport.api
      .mockResolvedValueOnce(apiResponse("system-admin"))
      .mockResolvedValue(apiResponse("system-admin", "alpha"));
    await open();
    const current = frame();
    const { source } = await connect();
    message(source, "EVENT", { event: "plugin-registry-changed" });
    await flush();
    expect(transport.api).toHaveBeenCalledTimes(2);
    expect(store.enabledPlugins.map((p) => p.pluginId)).toEqual([
      "system-admin",
      "alpha",
    ]);
    expect(frame()).toBe(current);
    expect(store.activePluginId).toBe("system-admin");
    transport.api.mockResolvedValue(apiResponse("alpha"));
    message(source, "EVENT", { event: "plugin-registry-changed" });
    await flush();
    expect(frame()).toBeNull();
    expect(store.activePluginId).toBeNull();
    expect(el.textContent).toContain(zh.tools.unavailable);
  });
  it("does not reload the registry on a notification from an unrelated tool", async () => {
    await open();
    const { source } = await connect();
    message(source, "EVENT", { event: "plugin-registry-changed" });
    await flush();
    expect(transport.api).toHaveBeenCalledOnce();
  });
  it("ignores an old verification across a same-token login while the next account loads", async () => {
    const first = deferred<ReturnType<typeof verified>>();
    transport.verify.mockReturnValueOnce(first.promise);
    await open();
    transport.api.mockResolvedValue({
      data: { ...config(), plugins: [plugin("alpha", "root-only")] },
    });
    transport.verify.mockResolvedValue(verified("user"));
    changeToken(transport.token, "login");
    await flush();
    first.resolve(verified("root"));
    await flush();
    expect(store.hostSessionRoles).toEqual(["user"]);
    expect(frame()).toBeNull();
    expect(store.enabledPlugins).toHaveLength(0);
    expect(el.textContent).toContain(zh.tools.rootOnly);
  });

  it.each(["before", "after"])(
    "reconnects after a second document loads with READY %s the load event",
    async (order) => {
      await open();
      const first = frame()!;
      first.dispatchEvent(new Event("load"));
      const { post, source } = await connect();
      if (order === "before") message(source);
      first.dispatchEvent(new Event("load"));
      if (order === "after") message(source);
      await flush();
      expect(frame()?.contentWindow === source).toBe(false);
      expect(store.activePluginId).toBeNull();
      expect(
        post.mock.calls.filter(([msg]) => msg.type === "INIT")
      ).toHaveLength(1);
      expect(el.querySelectorAll("iframe")).toHaveLength(1);
      expect(transport.api).toHaveBeenCalledOnce();
      expect(transport.verify).toHaveBeenCalledOnce();
      const replacement = await connect();
      frame()!.dispatchEvent(new Event("load"));
      message(replacement.source);
      await flush();
      expect(replacement.post).toHaveBeenCalledOnce();
      expect(frame()?.contentWindow === replacement.source).toBe(true);
    }
  );

  it("stops repeated document reloads, discards old signals and permits a manual retry", async () => {
    await open();
    const original = frame()!;
    original.dispatchEvent(new Event("load"));
    await connect();
    original.dispatchEvent(new Event("load"));
    await flush();
    const second = frame()!;
    expect(second === original).toBe(false);
    await connect();
    original.dispatchEvent(new Event("load"));
    second.dispatchEvent(new Event("load"));
    await flush();
    expect(frame() === second).toBe(true);
    second.dispatchEvent(new Event("load"));
    await flush();
    expect(frame()).toBeNull();
    expect(el.textContent).toContain(zh.tools.failed);
    el.querySelector("button")!.click();
    await flush();
    await connect();
    expect(transport.verify).toHaveBeenCalledTimes(2);
  });

  it("authorizes local tools without waiting on the registry and appends organization tools in place", async () => {
    const remote = deferred<ReturnType<typeof apiResponse>>();
    transport.api.mockReturnValueOnce(remote.promise);
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: true,
      json: async () => config("alpha"),
    } as Response);
    await open();
    expect(store.catalogLoading).toBe(true);
    expect(store.enabledPlugins.map((p) => p.pluginId)).toEqual(["alpha"]);
    expect(store.incompleteConfig).toBe(false);
    await connect();
    const original = frame();
    remote.resolve(apiResponse("alpha", "org-tool"));
    await flush();
    expect(store.catalogLoading).toBe(false);
    expect(store.enabledPlugins.map((p) => p.pluginId).sort()).toEqual([
      "alpha",
      "org-tool",
    ]);
    expect(frame() === original).toBe(true);
    expect(transport.verify).toHaveBeenCalledOnce();
    expect(transport.api).toHaveBeenCalledOnce();
  });

  it("keeps a remote link pending while showing verified local entries, honoring disabled overrides", async () => {
    const remote = deferred<ReturnType<typeof apiResponse>>();
    transport.api.mockReturnValueOnce(remote.promise);
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        ...config(),
        plugins: [plugin("local"), { ...plugin("alpha"), enabled: false }],
      }),
    } as Response);
    await open();
    expect(store.enabledPlugins.map((p) => p.pluginId)).toEqual(["local"]);
    expect(el.textContent).toContain(zh.tools.catalog);
    expect(frame()).toBeNull();
    remote.resolve(apiResponse("alpha", "org-tool"));
    await flush();
    expect(frame()).toBeNull();
    expect(el.textContent).toContain(zh.tools.unavailable);
    expect(store.enabledPlugins.map((p) => p.pluginId).sort()).toEqual([
      "local",
      "org-tool",
    ]);
    expect(transport.verify).toHaveBeenCalledOnce();
  });

  it("rejects business errors in catalog responses even if they contain a plausible list", async () => {
    transport.api.mockResolvedValueOnce({
      data: { code: 1, data: config("alpha") },
    });
    await open();
    expect(frame()).toBeNull();
    expect(store.incompleteConfig).toBe(true);
    expect(transport.verify).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2_000);
    await connect();
  });

  it("rejects old organization results if the account changes while local tools are already in use", async () => {
    const remote = deferred<ReturnType<typeof apiResponse>>();
    transport.api
      .mockReturnValueOnce(remote.promise)
      .mockResolvedValue(apiResponse("next-tool"));
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: true,
      json: async () => config("alpha"),
    } as Response);
    await open();
    const { post } = await connect();
    changeToken("other-session", "login");
    expect(frame()).toBeNull();
    remote.resolve(apiResponse("old-tool"));
    await flush();
    expect(store.enabledPlugins.map((p) => p.pluginId)).toEqual(["next-tool"]);
    expect(JSON.stringify(post.mock.calls)).not.toContain("other-session");
  });

  it.each([true, false])(
    "rechecks a public-only catalog once when the initial organization profile arrives (in flight %s)",
    async (pending) => {
      const first = deferred<ReturnType<typeof apiResponse>>();
      const publicOnly = {
        data: {
          data: {
            ...config(),
            menuGroups: [
              { id: "org:public", name: "Public", icon: "Grid", order: 0 },
            ],
            plugins: [{ ...plugin("public"), group: "org:public" }],
          },
        },
      };
      if (!pending) first.resolve(publicOnly);
      transport.api
        .mockReturnValueOnce(first.promise)
        .mockResolvedValue(apiResponse("public", "alpha"));
      await open();
      user.userInfo = {
        id: 2,
        roles: ["user"],
        organizations: [{ id: 8, name: "team" }],
      };
      if (pending) first.resolve(publicOnly);
      await flush();
      expect(transport.api).toHaveBeenCalledTimes(2);
      expect(transport.verify).toHaveBeenCalledOnce();
      await connect();
      expect(store.enabledPlugins.map((item) => item.pluginId)).toEqual([
        "public",
        "alpha",
      ]);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(transport.api).toHaveBeenCalledTimes(2);
    }
  );

  it.each([true, false])(
    "bounds confirmation for a root account without memberships (registered %s)",
    async (registered) => {
      user.userInfo = { id: 1, roles: ["root"] };
      transport.verify.mockResolvedValue(verified("root"));
      const publicOnly = {
        data: {
          data: {
            ...config(),
            menuGroups: [
              { id: "org:public", name: "Public", order: 0, icon: "Grid" },
            ],
            plugins: [{ ...plugin("public"), group: "org:public" }],
          },
        },
      };
      const pending = deferred<unknown>();
      transport.api
        .mockResolvedValueOnce(publicOnly)
        .mockReturnValueOnce(pending.promise)
        .mockResolvedValue(publicOnly);
      await open();
      expect(transport.api).toHaveBeenCalledTimes(2);
      expect(el.textContent).toContain(zh.tools.catalog);
      expect(frame()).toBeNull();
      pending.resolve(registered ? apiResponse("public", "alpha") : publicOnly);
      await flush();
      if (registered) await connect();
      else {
        expect(el.textContent).toContain(zh.tools.catalog);
        await vi.advanceTimersByTimeAsync(1500);
        expect(el.textContent).toContain(zh.tools.unavailable);
        expect(frame()).toBeNull();
      }
      await vi.advanceTimersByTimeAsync(30_000);
      expect(transport.api).toHaveBeenCalledTimes(registered ? 2 : 3);
      expect(transport.verify).toHaveBeenCalledOnce();
    }
  );

  const partialOrganization = {
    data: {
      data: {
        ...config(),
        menuGroups: [{ id: "org:1", name: "Team", order: 0 }],
        plugins: [{ ...plugin("beta"), group: "org:1" }],
      },
    },
  };
  it.each([true, false])(
    "confirms only the first missing deep link with other organization tools present (returns %s)",
    async (returns) => {
      const gate = deferred<unknown>();
      transport.api
        .mockResolvedValueOnce(partialOrganization)
        .mockReturnValueOnce(gate.promise);
      await open();
      expect(transport.api).toHaveBeenCalledTimes(2);
      expect(frame()).toBeNull();
      expect(el.textContent).toContain(zh.tools.catalog);
      expect(store.enabledPlugins.map((item) => item.pluginId)).toEqual([
        "beta",
      ]);
      const sameTarget = store.init(false, "alpha");
      gate.resolve(
        returns ? apiResponse("alpha", "beta") : partialOrganization
      );
      await sameTarget;
      await flush();
      if (returns) await connect();
      else {
        expect(frame()).toBeNull();
        expect(el.textContent).toContain(zh.tools.unavailable);
        await store.init(false, "missing");
      }
      await vi.advanceTimersByTimeAsync(30000);
      expect(transport.api).toHaveBeenCalledTimes(2);
      expect(transport.verify).toHaveBeenCalledOnce();
    }
  );
  it("does not recheck a disabled local organization override", async () => {
    transport.api.mockResolvedValue(partialOrganization);
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      json: async () => ({
        ...config(),
        plugins: [{ ...plugin("alpha"), enabled: false }],
      }),
    } as Response);
    await open();
    expect(frame()).toBeNull();
    expect(transport.api).toHaveBeenCalledOnce();
  });
  it("ignores a missing-target confirmation after switching to a different tool", async () => {
    const gate = deferred<unknown>();
    transport.api
      .mockResolvedValueOnce(partialOrganization)
      .mockReturnValueOnce(gate.promise);
    await open();
    expect(transport.api).toHaveBeenCalledTimes(2);
    route.params.pluginId = "beta";
    await flush();
    gate.resolve(apiResponse("alpha", "beta"));
    await flush();
    await connect();
    expect(store.activePluginId).toBe("beta");
    expect(el.querySelectorAll("iframe")).toHaveLength(1);
  });

  const publicCatalog = {
    data: {
      data: {
        ...config("public"),
        menuGroups: [{ id: "org:public", name: "Public", order: 0 }],
      },
    },
  };

  it.each([true, false])(
    "bounds a delayed public-only confirmation for a member, tools available %s",
    async (available) => {
      user.userInfo = {
        id: 4,
        roles: ["user"],
        organizations: [{ id: 1, name: "team" }],
      };
      transport.api
        .mockResolvedValueOnce(publicCatalog)
        .mockResolvedValueOnce(publicCatalog)
        .mockResolvedValue(
          available ? apiResponse("public", "alpha") : publicCatalog
        );
      await open();
      expect(store.confirmingOrganizations).toBe(true);
      expect(el.textContent).toContain(zh.tools.catalog);
      expect(store.enabledPlugins.map((p) => p.pluginId)).toEqual(["public"]);
      await vi.advanceTimersByTimeAsync(1499);
      expect(transport.api).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(store.confirmingOrganizations).toBe(false);
      if (available) await connect();
      else expect(el.textContent).toContain(zh.tools.unavailable);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(transport.api).toHaveBeenCalledTimes(3);
      expect(transport.verify).toHaveBeenCalledOnce();
    }
  );

  it("can recover from a second public-only snapshot after a healthy registry", async () => {
    user.userInfo = { id: 4, roles: ["root"], organizations: [] };
    transport.verify.mockResolvedValue(verified("root"));
    transport.api
      .mockResolvedValueOnce(publicCatalog)
      .mockResolvedValueOnce(apiResponse("public", "alpha"))
      .mockResolvedValueOnce(publicCatalog)
      .mockResolvedValueOnce(publicCatalog)
      .mockResolvedValue(apiResponse("public", "alpha"));
    await open();
    await connect();
    await store.refreshRemoteConfig();
    await flush();
    expect(transport.api).toHaveBeenCalledTimes(4);
    expect(store.confirmingOrganizations).toBe(true);
    await vi.advanceTimersByTimeAsync(1500);
    await connect();
    expect(transport.api).toHaveBeenCalledTimes(5);
  });
  it("never re-reads public-only tools for a user without an organization", async () => {
    user.userInfo = { id: 4, roles: ["user"], organizations: [] };
    transport.api.mockResolvedValue(publicCatalog);
    await open();
    await vi.advanceTimersByTimeAsync(30000);
    expect(transport.api).toHaveBeenCalledOnce();
    expect(store.confirmingOrganizations).toBe(false);
  });

  it("cancels an organization confirmation when the principal changes", async () => {
    user.userInfo = {
      id: 4,
      roles: ["user"],
      organizations: [{ id: 1, name: "team" }],
    };
    transport.api
      .mockResolvedValueOnce(publicCatalog)
      .mockResolvedValueOnce(publicCatalog)
      .mockResolvedValue(apiResponse("beta"));
    await open();
    expect(store.confirmingOrganizations).toBe(true);
    user.userInfo = { id: 5, roles: ["user"], organizations: [] };
    await flush();
    expect(store.confirmingOrganizations).toBe(false);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(transport.api).toHaveBeenCalledTimes(3);
    expect(store.enabledPlugins.map((p) => p.pluginId)).toEqual(["beta"]);
    expect(frame()).toBeNull();
  });

  it("turns partial into unavailable when a recovered catalog confirms the plugin is absent, then allows a real refresh", async () => {
    transport.api
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(apiResponse("other"));
    await open();
    expect(el.textContent).toContain(zh.tools.partial);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(store.incompleteConfig).toBe(false);
    expect(el.textContent).toContain(zh.tools.unavailable);
    el.querySelector("button")!.click();
    await flush();
    expect(transport.api).toHaveBeenCalledTimes(3);
    await connect();
  });
});
