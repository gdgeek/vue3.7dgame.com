vi.mock("@/composables/useAuthoringWebMcp", () => ({
  useAuthoringWebMcp: vi.fn(),
}));
vi.mock("@/components/AppUpdateNotice.vue", () => ({
  default: { render: () => null },
}));
vi.mock("@/components/ConflictRecovery.vue", () => ({
  default: { render: () => null },
}));
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createApp,
  defineComponent,
  h,
  inject,
  nextTick,
  onMounted,
  onUnmounted,
  reactive,
} from "vue";

const mockRoute = reactive({
  matched: [] as { name: string }[],
  fullPath:
    "/resource/polygen/index?lang=zh-CN&theme=edu-friendly&resourceId=5391&open=1",
  path: "/resource/polygen/index",
  params: {} as Record<string, string>,
  query: {
    lang: "zh-CN",
    theme: "edu-friendly",
    resourceId: "5391",
    open: "1",
  } as Record<string, string | string[] | null | undefined>,
  hash: "",
  meta: {} as Record<string, unknown>,
});

const probeStats = {
  mounted: 0,
  unmounted: 0,
};

const ProbePage = defineComponent({
  name: "ProbePage",
  setup() {
    onMounted(() => {
      probeStats.mounted += 1;
    });
    onUnmounted(() => {
      probeStats.unmounted += 1;
    });
    return () => h("div", { class: "probe-page" }, "probe");
  },
});

const TransitionStub = defineComponent({
  name: "Transition",
  setup(_props, { slots }) {
    return () => slots.default?.();
  },
});

const mockUpdateAbility = vi.fn();
const mockUpdateRoutes = vi.fn();
const mockFetchDomainInfo = vi.fn(async () => {});
const mockGetUserInfo = vi.fn(async () => {});
const mockUserStore = reactive({
  userInfo: null as {
    id: number;
    roles: string[];
    organizations?: { id: number }[];
  } | null,
  getUserInfo: mockGetUserInfo,
});
const mockDomainStore = reactive({
  voxelEnabled: false,
  fetchDomainInfo: mockFetchDomainInfo,
});
const mockDisposeModelDecoders = vi.fn();
const mockLoggerWarn = vi.fn();
const mockLoggerError = vi.fn();
const mockAuthClient = {
  clearToken: vi.fn(),
  onTokenChanged: vi.fn(
    (_listener: (token: unknown, change: { reason: string }) => void) => vi.fn()
  ),
  getSessionVersion: vi.fn(() => 0),
  getAccessToken: vi.fn(() => null),
  getTokenInfo: vi.fn(() => null),
  refresh: vi.fn(async () => ({})),
};

vi.mock("@/utils/ability", () => ({
  UpdateAbility: mockUpdateAbility,
}));

vi.mock("@/utils/logger", () => ({
  logger: {
    error: mockLoggerError,
    warn: mockLoggerWarn,
  },
}));

vi.mock("@casl/vue", () => ({
  useAbility: () => ({}),
}));

vi.mock("element-plus", () => ({
  ElConfigProvider: {
    name: "ElConfigProvider",
    template: "<div class='el-config-provider-stub'><slot /></div>",
  },
}));

vi.mock("element-plus/es/locale/lang/en", () => ({ default: {} }));
vi.mock("element-plus/es/locale/lang/ja", () => ({ default: {} }));
vi.mock("element-plus/es/locale/lang/th", () => ({ default: {} }));
vi.mock("element-plus/es/locale/lang/zh-cn", () => ({ default: {} }));
vi.mock("element-plus/es/locale/lang/zh-tw", () => ({ default: {} }));

vi.mock("@/store/modules/app", () => ({
  useAppStore: () => ({
    language: "zh-CN",
  }),
}));

vi.mock("@/store/modules/user", () => ({
  useUserStore: () => mockUserStore,
}));

vi.mock("@/store/modules/domain", () => ({
  useDomainStore: () => mockDomainStore,
}));

vi.mock("@/services/auth/authClient", () => ({
  default: mockAuthClient,
}));

vi.mock("@/router", () => ({
  UpdateRoutes: mockUpdateRoutes,
}));

vi.mock("@/store/modules/token", () => ({
  default: {
    getToken: () => false,
  },
}));

vi.mock("@/lib/three/decoderPool", () => ({
  disposeModelDecoders: mockDisposeModelDecoders,
}));

describe("App.vue route transition key", () => {
  const cleanups: Array<() => void> = [];

  beforeEach(() => {
    vi.stubGlobal("__APP_VERSION__", "test-version");
    probeStats.mounted = 0;
    probeStats.unmounted = 0;
    mockUpdateAbility.mockReset();
    mockUpdateRoutes.mockReset();
    mockFetchDomainInfo.mockReset();
    mockFetchDomainInfo.mockResolvedValue(undefined);
    mockUserStore.userInfo = null;
    mockDomainStore.voxelEnabled = false;
    mockGetUserInfo.mockClear();
    mockDisposeModelDecoders.mockReset();
    mockLoggerWarn.mockReset();
    mockLoggerError.mockReset();
    mockAuthClient.clearToken.mockReset();
    mockAuthClient.onTokenChanged.mockClear();
    mockAuthClient.getSessionVersion.mockReturnValue(0);
    mockAuthClient.getAccessToken.mockReset();
    mockAuthClient.getAccessToken.mockReturnValue(null);
    mockAuthClient.getTokenInfo.mockReset();
    mockAuthClient.getTokenInfo.mockReturnValue(null);
    mockAuthClient.refresh.mockReset();
    mockAuthClient.refresh.mockResolvedValue({});
    mockRoute.fullPath =
      "/resource/polygen/index?lang=zh-CN&theme=edu-friendly&resourceId=5391&open=1";
    mockRoute.path = "/resource/polygen/index";
    mockRoute.params = {};
    mockRoute.query = {
      lang: "zh-CN",
      theme: "edu-friendly",
      resourceId: "5391",
      open: "1",
    };
    mockRoute.hash = "";
    mockRoute.meta = {};
    mockRoute.matched = [];
  });

  afterEach(() => {
    cleanups
      .splice(0)
      .reverse()
      .forEach((fn) => fn());
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  async function flushAll() {
    await nextTick();
    await Promise.resolve();
    await Promise.resolve();
    await nextTick();
  }

  async function mountApp() {
    const { default: App } = await import("@/App.vue");
    const { homeProfileRetryKey } = await import(
      "@/composables/homeProfileRetry"
    );
    const el = document.createElement("div");
    document.body.appendChild(el);

    const app = createApp(App);
    let getRetry: () => (() => void) | null = () => null;
    app.component(
      "RouterView",
      defineComponent({
        name: "RouterView",
        setup(_props, { slots }) {
          const action = inject(homeProfileRetryKey)!;
          getRetry = () => action.value;
          return () =>
            slots.default?.({
              Component: ProbePage,
              route: mockRoute,
            });
        },
      })
    );
    app.component("Transition", TransitionStub);
    app.mount(el);

    cleanups.push(() => {
      app.unmount();
      el.remove();
    });

    await flushAll();
    return { getRetry };
  }

  it("keeps the workspace shell mounted when navigating between pages and plugins", async () => {
    mockRoute.matched = [{ name: "/" }];
    await mountApp();
    for (const path of [
      "/plugins/ar-slam",
      "/verse/index",
      "/plugins/ar-slam",
    ]) {
      mockRoute.path = path;
      mockRoute.fullPath = path;
      const plugin = path.startsWith("/plugins/");
      mockRoute.params = plugin ? { pluginId: "ar-slam" } : {};
      await flushAll();
      expect(!!document.querySelector(".global-version")).toBe(!plugin);
    }
    expect(probeStats).toEqual({ mounted: 1, unmounted: 0 });
    mockRoute.matched = [{ name: "Login" }];
    mockRoute.path = "/login";
    await flushAll();
    expect(probeStats).toEqual({ mounted: 2, unmounted: 1 });
  });

  it("does not remount opted-in pages when only the query string changes", async () => {
    mockRoute.meta = {
      preserveComponentOnQueryChange: true,
    };

    await mountApp();

    expect(probeStats.mounted).toBe(1);

    mockRoute.fullPath =
      "/resource/polygen/index?lang=zh-CN&theme=edu-friendly";
    mockRoute.query = {
      lang: "zh-CN",
      theme: "edu-friendly",
    };
    await nextTick();
    await nextTick();

    expect(probeStats.mounted).toBe(1);
    expect(probeStats.unmounted).toBe(0);
  });

  it("keeps plugin pages mounted when only pluginUrl changes", async () => {
    mockRoute.fullPath =
      "/plugins/ai-3d-generator-v3?pluginUrl=%2Fsample%3Ftab%3Dlist&panel=wide";
    mockRoute.path = "/plugins/ai-3d-generator-v3";
    mockRoute.params = { pluginId: "ai-3d-generator-v3" };
    mockRoute.query = {
      pluginUrl: "/sample?tab=list",
      panel: "wide",
    };
    mockRoute.meta = {
      preserveComponentOnQueryKeys: ["pluginUrl"],
    };

    await mountApp();

    mockRoute.fullPath =
      "/plugins/ai-3d-generator-v3?pluginUrl=%2Fsample%3Ftab%3Ddetail&panel=wide";
    mockRoute.query = {
      pluginUrl: "/sample?tab=detail",
      panel: "wide",
    };
    await nextTick();
    await nextTick();

    expect(probeStats.mounted).toBe(1);
    expect(probeStats.unmounted).toBe(0);
  });

  it("keeps Home mounted while the one-shot AuthZ probe query is consumed", async () => {
    mockRoute.fullPath =
      "/home/index?lang=zh-CN&iamAuthzProbe=wp3-subject-binding-v1&theme=modern-blue";
    mockRoute.path = "/home/index";
    mockRoute.query = {
      lang: "zh-CN",
      iamAuthzProbe: "wp3-subject-binding-v1",
      theme: "modern-blue",
    };
    mockRoute.meta = {
      preserveComponentOnQueryKeys: ["iamAuthzProbe"],
    };

    await mountApp();

    mockRoute.fullPath = "/home/index?lang=zh-CN&theme=modern-blue";
    mockRoute.query = {
      lang: "zh-CN",
      theme: "modern-blue",
    };
    await nextTick();
    await nextTick();

    expect(probeStats.mounted).toBe(1);
    expect(probeStats.unmounted).toBe(0);
  });

  it("still remounts Home for non-probe query changes", async () => {
    mockRoute.fullPath =
      "/home/index?lang=zh-CN&iamAuthzProbe=wp3-subject-binding-v1&theme=modern-blue";
    mockRoute.path = "/home/index";
    mockRoute.query = {
      lang: "zh-CN",
      iamAuthzProbe: "wp3-subject-binding-v1",
      theme: "modern-blue",
    };
    mockRoute.meta = {
      preserveComponentOnQueryKeys: ["iamAuthzProbe"],
    };

    await mountApp();

    mockRoute.fullPath = "/home/index?lang=en-US&theme=modern-blue";
    mockRoute.query = {
      lang: "en-US",
      theme: "modern-blue",
    };
    await nextTick();
    await nextTick();

    expect(probeStats.mounted).toBe(2);
    expect(probeStats.unmounted).toBe(1);
  });

  it("remounts plugin pages for non-pluginUrl query changes", async () => {
    mockRoute.fullPath =
      "/plugins/ai-3d-generator-v3?pluginUrl=%2Fsample&panel=wide";
    mockRoute.path = "/plugins/ai-3d-generator-v3";
    mockRoute.params = { pluginId: "ai-3d-generator-v3" };
    mockRoute.query = { pluginUrl: "/sample", panel: "wide" };
    mockRoute.meta = {
      preserveComponentOnQueryKeys: ["pluginUrl"],
    };

    await mountApp();

    mockRoute.fullPath =
      "/plugins/ai-3d-generator-v3?pluginUrl=%2Fsample&panel=compact";
    mockRoute.query = { pluginUrl: "/sample", panel: "compact" };
    await nextTick();
    await nextTick();

    expect(probeStats.mounted).toBe(2);
    expect(probeStats.unmounted).toBe(1);
  });

  it("remounts plugin pages when the hash changes", async () => {
    mockRoute.fullPath =
      "/plugins/ai-3d-generator-v3?pluginUrl=%2Fsample#overview";
    mockRoute.path = "/plugins/ai-3d-generator-v3";
    mockRoute.params = { pluginId: "ai-3d-generator-v3" };
    mockRoute.query = { pluginUrl: "/sample" };
    mockRoute.hash = "#overview";
    mockRoute.meta = {
      preserveComponentOnQueryKeys: ["pluginUrl"],
    };

    await mountApp();

    mockRoute.fullPath =
      "/plugins/ai-3d-generator-v3?pluginUrl=%2Fsample#details";
    mockRoute.hash = "#details";
    await nextTick();
    await nextTick();

    expect(probeStats.mounted).toBe(2);
    expect(probeStats.unmounted).toBe(1);
  });

  it("still remounts normal pages when the query string changes", async () => {
    await mountApp();

    expect(probeStats.mounted).toBe(1);

    mockRoute.fullPath =
      "/resource/polygen/index?lang=zh-CN&theme=edu-friendly";
    mockRoute.query = {
      lang: "zh-CN",
      theme: "edu-friendly",
    };
    await nextTick();
    await nextTick();

    expect(probeStats.mounted).toBe(2);
    expect(probeStats.unmounted).toBe(1);
  });

  it("loads the profile without waiting for branding", async () => {
    let finish!: () => void;
    mockFetchDomainInfo.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finish = resolve;
      })
    );
    mockAuthClient.getAccessToken.mockReturnValue("test-user");
    const before = window.location.href;
    window.history.replaceState(null, "", "/home/index");
    try {
      await mountApp();
      expect(mockGetUserInfo).toHaveBeenCalledWith("startup");
      expect(mockGetUserInfo).toHaveBeenCalledTimes(1);
    } finally {
      window.history.replaceState(null, "", before);
      finish();
    }
  });

  it("does not request user info when startup has no access token", async () => {
    const { getRetry } = await mountApp();

    expect(getRetry()).toBeNull();
    expect(mockFetchDomainInfo).toHaveBeenCalledTimes(1);
    expect(mockGetUserInfo).not.toHaveBeenCalled();
    expect(mockAuthClient.refresh).not.toHaveBeenCalled();
  });

  it("keeps the existing recovery route in charge of its own retry", async () => {
    const before = window.location.href;
    window.history.replaceState(null, "", "/session/retry");
    mockAuthClient.getAccessToken.mockReturnValue("test-user");
    try {
      const { getRetry } = await mountApp();
      expect(getRetry()).toBeNull();
      expect(mockGetUserInfo).not.toHaveBeenCalled();
    } finally {
      window.history.replaceState(null, "", before);
    }
  });

  it("allows a single manual retry per failed profile read without reloading the page or branding", async () => {
    const before = window.location.href;
    mockAuthClient.getAccessToken.mockReturnValue("test-user");
    mockGetUserInfo
      .mockRejectedValueOnce({ response: { status: 503 } })
      .mockRejectedValueOnce({ code: "ERR_NETWORK" })
      .mockImplementationOnce(async () => {
        mockUserStore.userInfo = { id: 7, roles: ["user"] };
      });
    const { getRetry } = await mountApp();
    expect(mockGetUserInfo).toHaveBeenCalledTimes(1);
    const retry = getRetry()!;
    retry();
    retry();
    expect(getRetry()).toBeNull();
    await flushAll();
    expect(mockGetUserInfo).toHaveBeenCalledTimes(2);
    expect(getRetry()).toBeTypeOf("function");
    retry();
    getRetry()!();
    await flushAll();
    expect(mockGetUserInfo).toHaveBeenCalledTimes(3);
    expect(getRetry()).toBeNull();
    expect(mockFetchDomainInfo).toHaveBeenCalledTimes(1);
    expect(mockAuthClient.clearToken).not.toHaveBeenCalled();
    expect(window.location.href).toBe(before);
  });

  it("can retry an unavailable refresh without sending an expired profile read", async () => {
    mockAuthClient.getAccessToken.mockReturnValue("test-user");
    mockAuthClient.getTokenInfo.mockReturnValue({
      expires: "2000-01-01T00:00:00Z",
    });
    mockAuthClient.refresh.mockRejectedValueOnce({ response: { status: 503 } });
    const { getRetry } = await mountApp();
    expect(mockGetUserInfo).not.toHaveBeenCalled();
    expect(mockAuthClient.clearToken).not.toHaveBeenCalled();
    mockGetUserInfo.mockImplementationOnce(async () => {
      mockUserStore.userInfo = { id: 7, roles: ["user"] };
    });
    getRetry()!();
    await flushAll();
    expect(mockAuthClient.refresh).toHaveBeenCalledTimes(2);
    expect(mockGetUserInfo).toHaveBeenCalledTimes(1);
    expect(getRetry()).toBeNull();
  });

  it("discards a stale retry on sign-in changes, but keeps it on token rotation", async () => {
    mockAuthClient.getAccessToken.mockReturnValue("test-user");
    mockGetUserInfo.mockRejectedValueOnce({ code: "ERR_NETWORK" });
    const { getRetry } = await mountApp();
    const stale = getRetry()!;
    const notify = mockAuthClient.onTokenChanged.mock.calls[0][0];
    notify({}, { reason: "refresh" });
    expect(getRetry()).toBe(stale);
    mockAuthClient.getSessionVersion.mockReturnValue(1);
    notify({}, { reason: "login" });
    expect(getRetry()).toBeNull();
    stale();
    await flushAll();
    expect(mockGetUserInfo).toHaveBeenCalledTimes(1);
  });

  it("recomputes voxel access when white-label configuration finishes loading", async () => {
    mockUserStore.userInfo = { id: 7, roles: ["user"] };
    let finishDomainLoad!: () => void;
    mockFetchDomainInfo.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishDomainLoad = () => {
            mockDomainStore.voxelEnabled = true;
            resolve();
          };
        })
    );

    await mountApp();

    expect(mockUpdateAbility).toHaveBeenLastCalledWith({}, ["user"], 7, {
      voxelEnabled: false,
      organizations: undefined,
    });
    expect(mockUpdateRoutes).toHaveBeenCalledTimes(1);

    finishDomainLoad();
    await flushAll();

    expect(mockUpdateAbility).toHaveBeenLastCalledWith({}, ["user"], 7, {
      voxelEnabled: true,
      organizations: undefined,
    });
    expect(mockUpdateRoutes).toHaveBeenCalledTimes(2);

    mockDomainStore.voxelEnabled = false;
    await flushAll();

    expect(mockUpdateAbility).toHaveBeenLastCalledWith({}, ["user"], 7, {
      voxelEnabled: false,
      organizations: undefined,
    });
    expect(mockUpdateRoutes).toHaveBeenCalledTimes(3);
  });

  it("recomputes access when user info arrives after configuration and revokes on logout", async () => {
    mockDomainStore.voxelEnabled = true;
    await mountApp();

    expect(mockUpdateAbility).toHaveBeenLastCalledWith({}, [], 0, {
      voxelEnabled: true,
      organizations: undefined,
    });

    mockUserStore.userInfo = { id: 7, roles: ["user"] };
    await flushAll();

    expect(mockUpdateAbility).toHaveBeenLastCalledWith({}, ["user"], 7, {
      voxelEnabled: true,
      organizations: undefined,
    });

    mockUserStore.userInfo = null;
    await flushAll();

    expect(mockUpdateAbility).toHaveBeenLastCalledWith({}, [], 0, {
      voxelEnabled: true,
      organizations: undefined,
    });
    expect(mockUpdateRoutes).toHaveBeenCalledTimes(3);
  });

  it.each(["manager", "admin"])(
    "recomputes %s organization scene access when membership arrives or is removed",
    async (role) => {
      mockUserStore.userInfo = { id: 7, roles: [role], organizations: [] };
      await mountApp();
      mockUserStore.userInfo.organizations = [{ id: 3 }];
      await flushAll();
      expect(mockUpdateAbility).toHaveBeenLastCalledWith({}, [role], 7, {
        voxelEnabled: false,
        organizations: [{ id: 3 }],
      });
      mockUserStore.userInfo.organizations = [];
      await flushAll();
      expect(mockUpdateAbility).toHaveBeenLastCalledWith({}, [role], 7, {
        voxelEnabled: false,
        organizations: [],
      });
    }
  );

  it("refreshes an expired access token before requesting user info", async () => {
    mockAuthClient.getAccessToken.mockReturnValue("access-token");
    mockAuthClient.getTokenInfo.mockReturnValue({
      accessToken: "access-token",
      expires: "2000-01-01T00:00:00.000Z",
      refreshToken: "refresh-token",
      token: "access-token",
    });

    await mountApp();

    expect(mockAuthClient.refresh).toHaveBeenCalledTimes(1);
    expect(mockGetUserInfo).toHaveBeenCalledTimes(1);
  });

  it.each(["refresh", "profile"])(
    "ignores a late %s 401 after sign-in changed",
    async (phase) => {
      mockAuthClient.getAccessToken.mockReturnValue("previous-token");
      const switchAccount = async () => {
        mockAuthClient.getSessionVersion.mockReturnValue(1);
        mockAuthClient.getAccessToken.mockReturnValue("new-token");
        throw { response: { status: 401 } };
      };
      if (phase === "refresh") {
        mockAuthClient.getTokenInfo.mockReturnValue({
          expires: "2000-01-01T00:00:00Z",
        });
        mockAuthClient.refresh.mockImplementationOnce(switchAccount);
      } else {
        mockGetUserInfo.mockImplementationOnce(switchAccount);
      }
      const { getRetry } = await mountApp();
      expect(getRetry()).toBeNull();
      expect(mockAuthClient.getSessionVersion()).toBe(1);
      expect(mockAuthClient.clearToken).not.toHaveBeenCalled();
    }
  );

  it("does not rebuild routes on a profile update unrelated to permissions", async () => {
    mockUserStore.userInfo = { id: 12, roles: ["user"] };
    await mountApp();
    mockUpdateRoutes.mockClear();
    Object.assign(mockUserStore.userInfo, { nickname: "New" });
    await nextTick();
    expect(mockUpdateRoutes).not.toHaveBeenCalled();
    mockUserStore.userInfo.roles.push("manager");
    await nextTick();
    expect(mockUpdateRoutes).toHaveBeenCalledTimes(1);
  });

  it("clears stale auth when startup user info is unauthorized", async () => {
    mockAuthClient.getAccessToken.mockReturnValue("access-token");
    mockAuthClient.getTokenInfo.mockReturnValue({
      accessToken: "access-token",
      expires: "2999-01-01T00:00:00.000Z",
      refreshToken: "refresh-token",
      token: "access-token",
    });
    mockGetUserInfo.mockRejectedValueOnce({
      response: { status: 401 },
    });

    const { getRetry } = await mountApp();
    expect(getRetry()).toBeNull();
    expect(mockAuthClient.clearToken).toHaveBeenCalledWith("unauthorized");
    expect(mockLoggerError).not.toHaveBeenCalledWith(
      "Failed to bootstrap user info:",
      expect.anything()
    );
  });
});
