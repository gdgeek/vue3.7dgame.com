import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

const mockInitialize = vi.fn();
const mockGetConfig = vi.fn();
const mockGetAllPlugins = vi.fn();
const mockLoadPlugin = vi.fn();
const mockVerifyPluginHostSession = vi.fn();
const authState = vi.hoisted(() => ({
  accessToken: "token-visible-001",
}));
const mockAuthClient = vi.hoisted(() => ({
  getAccessToken: vi.fn(() => authState.accessToken),
  onTokenChanged: vi.fn(() => () => {}),
}));

vi.mock("@/plugin-system", () => ({
  pluginSystem: {
    initialize: (...args: unknown[]) => mockInitialize(...args),
    getConfig: (...args: unknown[]) => mockGetConfig(...args),
    getAllPlugins: (...args: unknown[]) => mockGetAllPlugins(...args),
    destroy: vi.fn(),
    invalidateCatalog: vi.fn(),
    incompleteConfig: false,
    waitForReady: vi.fn(async () => "ready"),
    loadPlugin: (...args: unknown[]) => mockLoadPlugin(...args),
    unloadPlugin: vi.fn(),
    getPluginState: vi.fn(() => "unloaded"),
  },
}));

vi.mock("@/plugin-system/services/hostSessionApi", () => ({
  verifyPluginHostSession: (...args: unknown[]) =>
    mockVerifyPluginHostSession(...args),
}));

vi.mock("@/services/auth/authClient", () => ({
  default: mockAuthClient,
}));

describe("plugin-system store access-scope visibility", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.resetModules();
    mockInitialize.mockReset();
    mockGetConfig.mockReset();
    mockGetAllPlugins.mockReset();
    mockLoadPlugin.mockReset();
    mockVerifyPluginHostSession.mockReset();
    authState.accessToken = "token-visible-001";
    mockAuthClient.getAccessToken
      .mockReset()
      .mockImplementation(() => authState.accessToken);
    mockGetConfig.mockReturnValue({
      version: "1.0.0",
      menuGroups: [{ id: "admin", name: "Admin", order: 1 }],
      plugins: [
        {
          id: "user-management",
          name: "User Management",
          description: "",
          url: "https://plugins.example.com/user-management",
          icon: "User",
          group: "admin",
          enabled: true,
          order: 1,
          version: "1.0.0",
          allowedOrigin: "https://plugins.example.com",
          accessScope: "admin-only",
        },
        {
          id: "system-admin",
          name: "System Admin",
          description: "",
          url: "https://plugins.example.com/system-admin",
          icon: "Setting",
          group: "admin",
          enabled: true,
          order: 2,
          version: "1.0.0",
          allowedOrigin: "https://plugins.example.com",
          accessScope: "root-only",
        },
      ],
    });
    mockGetAllPlugins.mockReturnValue([
      {
        pluginId: "user-management",
        name: "User Management",
        description: "",
        icon: "User",
        group: "admin",
        state: "unloaded",
        enabled: true,
        order: 1,
      },
      {
        pluginId: "system-admin",
        name: "System Admin",
        description: "",
        icon: "Setting",
        group: "admin",
        state: "unloaded",
        enabled: true,
        order: 2,
      },
    ]);
  });

  it("init does not eagerly verify the host plugin session", async () => {
    const { usePluginSystemStore } = await import(
      "@/store/modules/plugin-system"
    );
    const store = usePluginSystemStore();

    await store.init();

    expect(mockVerifyPluginHostSession).not.toHaveBeenCalled();
    expect(store.pluginAccessStates["user-management"]).toBe("unknown");
  });

  it("verifies host roles once and caches per current token fingerprint", async () => {
    mockVerifyPluginHostSession.mockResolvedValue({
      data: {
        code: 0,
        data: {
          id: 7,
          username: "admin",
          roles: ["admin"],
        },
      },
    });

    const { usePluginSystemStore } = await import(
      "@/store/modules/plugin-system"
    );
    const store = usePluginSystemStore();

    await store.init();
    await store.ensurePluginAccess("user-management");
    await store.ensurePluginAccess("user-management");

    expect(mockVerifyPluginHostSession).toHaveBeenCalledTimes(1);
    expect(store.pluginAccessStates["user-management"]).toBe("visible");
    expect(store.currentTokenPluginAccessScopes["user-management"]).toBe(
      "admin-only"
    );
  });

  it("evaluates root-only plugins as forbidden for non-root sessions", async () => {
    mockVerifyPluginHostSession.mockResolvedValue({
      data: {
        code: 0,
        data: {
          id: 7,
          username: "admin",
          roles: ["admin"],
        },
      },
    });

    const { usePluginSystemStore } = await import(
      "@/store/modules/plugin-system"
    );
    const store = usePluginSystemStore();

    await store.init();
    const result = await store.ensurePluginAccess("system-admin");

    expect(result).toEqual({
      status: "forbidden",
      accessScope: "root-only",
    });
    // One verified session resolves every scope. An admin gets the admin
    // tool but must never see the root-only one.
    expect(store.enabledPlugins.map((p) => p.pluginId)).toEqual([
      "user-management",
    ]);
    expect(store.currentTokenPluginAccessStates["system-admin"]).toBe(
      "forbidden"
    );
  });

  it("reloads host visibility after the token fingerprint changes", async () => {
    mockVerifyPluginHostSession
      .mockResolvedValueOnce({
        data: {
          code: 0,
          data: {
            id: 7,
            username: "admin",
            roles: ["admin"],
          },
        },
      })
      .mockResolvedValueOnce({
        data: {
          code: 0,
          data: {
            id: 1,
            username: "root",
            roles: ["root"],
          },
        },
      });

    const { usePluginSystemStore } = await import(
      "@/store/modules/plugin-system"
    );
    const store = usePluginSystemStore();

    await store.init();
    await store.ensurePluginAccess("system-admin");
    authState.accessToken = "token-visible-002";
    await store.ensurePluginAccess("system-admin");
    await store.ensurePluginAccess("system-admin");

    expect(mockVerifyPluginHostSession).toHaveBeenCalledTimes(2);
    expect(store.pluginAccessStates["system-admin"]).toBe("visible");
  });

  it("hides stale cached visibility from current-token getters until re-evaluated", async () => {
    authState.accessToken = "token-current";

    const { usePluginSystemStore } = await import(
      "@/store/modules/plugin-system"
    );
    const store = usePluginSystemStore();

    await store.init();

    store.pluginAccessScopes["user-management"] = "admin-only";
    store.pluginAccessStates["user-management"] = "visible";
    store.pluginPermissionFingerprints["user-management"] = "stale-token";

    expect(store.currentTokenPluginAccessStates["user-management"]).toBe(
      "unknown"
    );
    expect(store.currentTokenPluginAccessScopes["user-management"]).toBeNull();
    expect(store.enabledPlugins).toEqual([]);
    expect(store.pluginsByGroup.get("admin")).toBeUndefined();
  });

  it("does not treat degraded as a stable cached result", async () => {
    mockVerifyPluginHostSession
      .mockRejectedValueOnce({ response: { status: 500 } })
      .mockResolvedValueOnce({
        data: {
          code: 0,
          data: {
            id: 7,
            username: "admin",
            roles: ["admin"],
          },
        },
      });

    const { usePluginSystemStore } = await import(
      "@/store/modules/plugin-system"
    );
    const store = usePluginSystemStore();

    await store.init();
    await store.ensurePluginAccess("user-management");
    expect(store.pluginAccessStates["user-management"]).toBe("degraded");

    await store.ensurePluginAccess("user-management");

    expect(mockVerifyPluginHostSession).toHaveBeenCalledTimes(2);
    expect(store.pluginAccessStates["user-management"]).toBe("visible");
  });

  it("does not set activePluginId when plugin activation fails", async () => {
    mockLoadPlugin.mockRejectedValueOnce(new Error("Load failed"));
    mockVerifyPluginHostSession.mockResolvedValue({
      data: { roles: ["admin"] },
    });

    const { usePluginSystemStore } = await import(
      "@/store/modules/plugin-system"
    );
    const store = usePluginSystemStore();

    await store.init();
    await store.ensurePluginAccess("user-management");
    await store.activatePlugin(
      "user-management",
      document.createElement("div")
    );

    expect(store.activePluginId).toBeNull();
    expect(store.error).toBe("Load failed");
    expect(store.plugins.get("user-management")?.state).toBe("error");
    expect(store.plugins.get("user-management")?.lastError).toBe("Load failed");
  });

  it("cannot start a new frame from unknown or forbidden access", async () => {
    const { usePluginSystemStore } = await import(
      "@/store/modules/plugin-system"
    );
    const store = usePluginSystemStore();
    await store.init();
    const container = document.createElement("div");
    expect(await store.activatePlugin("system-admin", container)).toBe(
      "failed"
    );
    mockVerifyPluginHostSession.mockResolvedValue({
      data: { roles: ["admin"] },
    });
    await store.ensureAllEnabledPluginAccess();
    expect(await store.activatePlugin("system-admin", container)).toBe(
      "failed"
    );
    expect(mockLoadPlugin).not.toHaveBeenCalled();
    expect(store.activePluginId).toBeNull();
  });

  it("a forced denial of one restricted tool keeps other verified tools visible", async () => {
    const { useUserStore } = await import("@/store/modules/user");
    const user = useUserStore();
    user.userInfo = { id: 17, roles: ["admin"] } as NonNullable<
      typeof user.userInfo
    >;
    const { usePluginSystemStore } = await import(
      "@/store/modules/plugin-system"
    );
    const store = usePluginSystemStore();
    mockVerifyPluginHostSession.mockResolvedValue({
      data: { roles: ["admin"] },
    });
    await store.ensureAllEnabledPluginAccess();
    await store.ensurePluginAccess("system-admin", { force: true });
    expect(store.currentTokenPluginAccessStates).toEqual({
      "system-admin": "forbidden",
      "user-management": "visible",
    });
    expect(mockVerifyPluginHostSession).toHaveBeenCalledTimes(1);
  });

  it("keeps accessible plugins in the menu even when their group is missing", async () => {
    const { usePluginSystemStore } = await import(
      "@/store/modules/plugin-system"
    );
    const store = usePluginSystemStore();
    mockGetConfig.mockReturnValue({ ...mockGetConfig(), menuGroups: [] });
    mockVerifyPluginHostSession.mockResolvedValue({
      data: { roles: ["admin"] },
    });
    await store.ensureAllEnabledPluginAccess();
    expect(store.menuGroups.map((group) => group.id)).toEqual(["admin"]);
  });

  it("deduplicates in-flight host session visibility checks for the same token", async () => {
    let resolveRequest:
      | ((value: { data: { code: number; data: { roles: string[] } } }) => void)
      | undefined;
    const responsePromise = new Promise<{
      data: { code: number; data: { roles: string[] } };
    }>((resolve) => {
      resolveRequest = resolve;
    });
    mockVerifyPluginHostSession.mockImplementation(() => responsePromise);

    const { usePluginSystemStore } = await import(
      "@/store/modules/plugin-system"
    );
    const store = usePluginSystemStore();

    await store.init();

    const pendingA = store.ensurePluginAccess("user-management");
    const pendingB = store.ensurePluginAccess("user-management");

    expect(mockVerifyPluginHostSession).toHaveBeenCalledTimes(1);

    resolveRequest?.({
      data: { code: 0, data: { roles: ["admin"] } },
    });

    await Promise.all([pendingA, pendingB]);
    expect(store.pluginAccessStates["user-management"]).toBe("visible");
  });

  it("does not let stale session responses overwrite newer token state", async () => {
    authState.accessToken = "token-old";

    let resolveOldRequest:
      | ((value: { data: { code: number; data: { roles: string[] } } }) => void)
      | undefined;
    let resolveNewRequest:
      | ((value: { data: { code: number; data: { roles: string[] } } }) => void)
      | undefined;

    const oldDeferred = new Promise<{
      data: { code: number; data: { roles: string[] } };
    }>((resolve) => {
      resolveOldRequest = resolve;
    });
    const newDeferred = new Promise<{
      data: { code: number; data: { roles: string[] } };
    }>((resolve) => {
      resolveNewRequest = resolve;
    });

    mockVerifyPluginHostSession
      .mockReturnValueOnce(oldDeferred)
      .mockReturnValueOnce(newDeferred);

    const { usePluginSystemStore } = await import(
      "@/store/modules/plugin-system"
    );
    const store = usePluginSystemStore();

    await store.init();

    const oldRequest = store.ensurePluginAccess("system-admin");
    authState.accessToken = "token-new";
    const newRequest = store.ensurePluginAccess("system-admin", {
      force: true,
    });

    resolveNewRequest?.({
      data: { code: 0, data: { roles: ["root"] } },
    });
    await newRequest;

    resolveOldRequest?.({
      data: { code: 0, data: { roles: ["admin"] } },
    });
    await oldRequest;

    expect(store.pluginAccessStates["system-admin"]).toBe("visible");
    expect(store.currentTokenPluginAccessScopes["system-admin"]).toBe(
      "root-only"
    );
  });

  it("does not reject plugin preload when host session has already expired", async () => {
    const hostError = { response: { status: 401 }, message: "host expired" };
    mockVerifyPluginHostSession.mockRejectedValueOnce(hostError);

    const { usePluginSystemStore } = await import(
      "@/store/modules/plugin-system"
    );
    const store = usePluginSystemStore();

    await store.init();

    await expect(store.ensureAllEnabledPluginAccess()).resolves.toBeUndefined();

    expect(mockVerifyPluginHostSession).toHaveBeenCalledTimes(1);
    expect(store.accessDegraded).toBe(true);
    expect(store.enabledPlugins).toHaveLength(0);
    mockVerifyPluginHostSession.mockResolvedValueOnce({
      data: { data: { roles: ["admin"] } },
    });
    await store.ensureAllEnabledPluginAccess();
    expect(store.accessDegraded).toBe(false);
    expect(store.pluginAccessStates["user-management"]).toBe("visible");
  });

  it("denies scoped plugins from known host roles without probing verify-token", async () => {
    const { useUserStore } = await import("@/store/modules/user");
    const userStore = useUserStore();
    userStore.userInfo = {
      id: 7,
      roles: ["user"],
    } as NonNullable<typeof userStore.userInfo>;

    const { usePluginSystemStore } = await import(
      "@/store/modules/plugin-system"
    );
    const store = usePluginSystemStore();

    await store.init();

    await expect(store.ensureAllEnabledPluginAccess()).resolves.toBeUndefined();

    expect(mockVerifyPluginHostSession).not.toHaveBeenCalled();
    expect(store.pluginAccessStates["user-management"]).toBe("forbidden");
    expect(store.pluginAccessStates["system-admin"]).toBe("forbidden");
  });

  it("treats forbidden host session probes as a stable denied plugin session", async () => {
    const hostError = { response: { status: 403 }, message: "forbidden" };
    mockVerifyPluginHostSession.mockRejectedValueOnce(hostError);

    const { usePluginSystemStore } = await import(
      "@/store/modules/plugin-system"
    );
    const store = usePluginSystemStore();

    await store.init();

    await expect(store.ensureAllEnabledPluginAccess()).resolves.toBeUndefined();

    expect(mockVerifyPluginHostSession).toHaveBeenCalledTimes(1);
    expect(store.pluginAccessStates["user-management"]).toBe("forbidden");
    expect(store.pluginAccessStates["system-admin"]).toBe("forbidden");
    expect(store.pluginsByGroup.get("admin")).toBeUndefined();
  });
  it("commits concurrent initialization once for the sidebar and direct route", async () => {
    const { usePluginSystemStore } = await import(
      "@/store/modules/plugin-system"
    );
    const store = usePluginSystemStore();
    await Promise.all([store.init(), store.init()]);
    expect(mockInitialize).toHaveBeenCalledOnce();
    expect(mockGetAllPlugins).toHaveBeenCalledOnce();
  });

  it("shares one failed verification across every enabled plugin and recovers on retry", async () => {
    mockVerifyPluginHostSession.mockRejectedValue({
      response: { status: 503 },
    });
    const { usePluginSystemStore } = await import(
      "@/store/modules/plugin-system"
    );
    const store = usePluginSystemStore();
    await store.init();
    await store.ensureAllEnabledPluginAccess();
    expect(mockVerifyPluginHostSession).toHaveBeenCalledOnce();
    expect(Object.values(store.currentTokenPluginAccessStates)).toEqual([
      "degraded",
      "degraded",
    ]);
    mockVerifyPluginHostSession.mockResolvedValue({
      data: { roles: ["root"] },
    });
    await store.ensureAllEnabledPluginAccess();
    expect(mockVerifyPluginHostSession).toHaveBeenCalledTimes(2);
    expect(store.enabledPlugins).toHaveLength(2);
  });

  it("keeps navigation usable during a management recheck, then denies the revoked role", async () => {
    const { usePluginSystemStore } = await import(
      "@/store/modules/plugin-system"
    );
    const store = usePluginSystemStore();
    mockVerifyPluginHostSession.mockResolvedValueOnce({
      data: { roles: ["root"] },
    });
    await store.ensureAllEnabledPluginAccess();
    let finish!: (value: unknown) => void;
    mockVerifyPluginHostSession.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    const check = store.ensurePluginAccess("system-admin", { force: true });
    expect(store.enabledPlugins).toHaveLength(2);
    const other = store.ensurePluginAccess("user-management");
    expect(mockVerifyPluginHostSession).toHaveBeenCalledTimes(2);
    finish({ data: { roles: ["admin"] } });
    await expect(check).resolves.toMatchObject({ status: "forbidden" });
    await expect(other).resolves.toMatchObject({ status: "visible" });
    expect(mockVerifyPluginHostSession).toHaveBeenCalledTimes(2);
  });

  it("does not let an older same-token verification win against a forced recheck", async () => {
    const { usePluginSystemStore } = await import(
      "@/store/modules/plugin-system"
    );
    const store = usePluginSystemStore();
    await store.init();
    let done!: (value: unknown) => void;
    mockVerifyPluginHostSession
      .mockReturnValueOnce(
        new Promise((resolve) => {
          done = resolve;
        })
      )
      .mockResolvedValueOnce({ data: { roles: ["user"] } });
    const first = store.ensurePluginAccess("system-admin");
    const latest = store.ensurePluginAccess("system-admin", { force: true });
    await latest;
    done({ data: { roles: ["root"] } });
    await first;
    expect(store.hostSessionRoles).toEqual(["user"]);
    expect(store.enabledPlugins).toEqual([]);
  });

  it("re-evaluates a same-token role change rather than pinning a transient denial", async () => {
    const { useUserStore } = await import("@/store/modules/user");
    const user = useUserStore();
    user.userInfo = { id: 17, roles: [] } as NonNullable<typeof user.userInfo>;
    const { usePluginSystemStore } = await import(
      "@/store/modules/plugin-system"
    );
    const store = usePluginSystemStore();
    await store.init();
    await store.ensureAllEnabledPluginAccess();
    expect(store.enabledPlugins).toEqual([]);
    mockVerifyPluginHostSession.mockResolvedValue({
      data: { roles: ["root"] },
    });
    user.userInfo.roles = ["root"];
    await store.ensureAllEnabledPluginAccess();
    expect(store.enabledPlugins).toHaveLength(2);
    user.userInfo.roles = ["user"];
    expect(store.enabledPlugins).toEqual([]);
  });
});
