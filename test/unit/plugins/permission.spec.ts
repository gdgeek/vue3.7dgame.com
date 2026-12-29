/**
 * Unit tests for src/plugins/permission.ts
 * 覆盖：setupPermission() 导航守卫逻辑、hasAuth() 权限检查
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { afterSignIn } from "@/services/auth/signInTarget";
import type { NavigationGuardNext, RouteLocationNormalized } from "vue-router";
import { managerRoutes } from "@/router/modules/manager";
import { resourceRoutes } from "@/router/modules/resource";
import { verseRoutes } from "@/router/modules/verse";

// ── vi.hoisted 变量（在 vi.mock 工厂函数中引用，必须提前 hoist）──────────
const mockGetAccessToken = vi.hoisted(() => vi.fn(() => null as string | null));
const mockGetSessionVersion = vi.hoisted(() => vi.fn(() => 0));
const mockGetUserInfo = vi.hoisted(() => vi.fn());
const mockDomainStore = vi.hoisted(() => ({
  defaultInfo: null as Record<string, unknown> | null,
  voxelEnabled: false,
  subtitleEnabled: false,
  fetchDefaultInfo: vi.fn(),
}));
const mockUseDomainStore = vi.hoisted(() => vi.fn(() => mockDomainStore));

// ── 捕获 router 钩子 ────────────────────────────────────────────────────────
type TestRoute = Pick<
  RouteLocationNormalized,
  "path" | "params" | "query" | "meta"
> & {
  name?: string;
  fullPath?: string;
  matched: unknown[];
};
type PreviousRoute = Pick<TestRoute, "name" | "path">;
type Guard = (
  to: TestRoute,
  from: PreviousRoute,
  next: NavigationGuardNext
) => Promise<void>;
let capturedBeforeEach: Guard | null = null;
let capturedAfterEach: (() => void) | null = null;

const mockRouter = vi.hoisted(() => ({
  beforeEach: vi.fn(),
  beforeResolve: vi.fn(),
  afterEach: vi.fn(),
}));

// ── 依赖 mock（必须在 permission.ts 被导入前声明）──────────────────────────
vi.mock("@/router", () => ({
  useRouter: () => mockRouter,
  setupRouter: vi.fn(),
}));

vi.mock("@/utils/nprogress", () => ({
  default: { start: vi.fn(), done: vi.fn() },
}));

vi.mock("@/services/auth/authClient", () => ({
  default: {
    getAccessToken: mockGetAccessToken,
    getSessionVersion: mockGetSessionVersion,
  },
}));

vi.mock("@/store/modules/domain", () => ({
  useDomainStore: mockUseDomainStore,
}));

// mockUserInfo 由各 describe 块在 beforeEach 中赋值
let mockUserInfo: {
  roles?: string[];
  perms?: string[];
  organizations?: { id: number }[];
} | null = null;
vi.mock("@/store", () => ({
  useUserStore: () => ({
    userInfo: mockUserInfo,
    getUserInfo: mockGetUserInfo,
  }),
}));

import {
  setupPermission,
  hasAuth,
  hasRouteCapabilityAccess,
} from "@/plugins/permission";
import NProgress from "@/utils/nprogress";

// ── 辅助函数 ────────────────────────────────────────────────────────────────
const makeTo = (overrides: Partial<TestRoute> = {}): TestRoute => ({
  path: "/home/index",
  fullPath: overrides.path ?? "/home/index",
  params: {},
  query: {},
  meta: {} as Record<string, unknown>,
  matched: [{}],
  name: "Home",
  ...overrides,
});

const makeFrom = (overrides: Partial<PreviousRoute> = {}): PreviousRoute => ({
  name: "Previous",
  path: "/prev",
  ...overrides,
});

const prefabRoute = managerRoutes.children!.find(
  (route) => route.path === "/phototype/list"
)!;
const makePrefabRoute = () =>
  makeTo({ path: prefabRoute.path, meta: { ...prefabRoute.meta } });

// ── 全局 beforeEach ──────────────────────────────────────────────────────────
beforeEach(() => {
  vi.clearAllMocks();
  capturedBeforeEach = null;
  capturedAfterEach = null;
  mockUserInfo = null;
  mockGetAccessToken.mockReturnValue(null);
  mockGetSessionVersion.mockReturnValue(0);
  mockGetUserInfo.mockReset().mockImplementation(async () => mockUserInfo);
  mockDomainStore.defaultInfo = null;
  mockDomainStore.voxelEnabled = false;
  mockDomainStore.subtitleEnabled = false;
  mockDomainStore.fetchDefaultInfo.mockReset();
  mockDomainStore.fetchDefaultInfo.mockResolvedValue(undefined);

  // 设置 mock 实现以捕获注册的回调
  mockRouter.beforeEach.mockImplementation((cb: Guard) => {
    capturedBeforeEach = cb;
  });
  mockRouter.afterEach.mockImplementation((cb: () => void) => {
    capturedAfterEach = cb;
  });

  // 重新注册守卫（每个测试前保证钩子最新）
  setupPermission();
});

// ── setupPermission 注册行为 ─────────────────────────────────────────────────
describe("setupPermission() — 注册路由守卫", () => {
  it("调用 router.beforeEach 注册前置守卫", () => {
    expect(mockRouter.beforeEach).toHaveBeenCalledTimes(1);
  });

  it("调用 router.afterEach 注册后置守卫", () => {
    expect(mockRouter.afterEach).toHaveBeenCalledTimes(1);
  });

  it("capturedBeforeEach 是函数", () => {
    expect(typeof capturedBeforeEach).toBe("function");
  });

  it("capturedAfterEach 是函数", () => {
    expect(typeof capturedAfterEach).toBe("function");
  });
});

describe("sign-in interrupted by a reload", () => {
  const initialUrl = window.location.href;
  const initialState = window.history.state;
  const redirect = "/plugins/phototype?pluginUrl=%2Fprefabs%3Fpage%3D2";
  const login = makeTo({ path: "/web/index", query: { redirect } });

  beforeEach(() => {
    mockGetAccessToken.mockReturnValue("active-session");
    window.history.replaceState({ position: 3 }, "", "/web/index");
  });
  afterEach(() => window.history.replaceState(initialState, "", initialUrl));

  it("keeps only a timestamp through profile and lazy imports and resumes exactly once", async () => {
    const pending = afterSignIn(redirect, async () => ({ id: 7 }));
    expect(window.history.state).toEqual({
      position: 3,
      signInStartedAt: expect.any(Number),
    });
    expect(await pending).toBe(redirect);
    mockGetUserInfo.mockResolvedValue({ id: 7, roles: ["root"] });
    setupPermission();
    const next = vi.fn();
    await capturedBeforeEach!(login, makeFrom(), next);
    expect(next).toHaveBeenCalledWith(redirect);
    expect(window.history.state.signInStartedAt).toBeGreaterThan(0);
    await capturedBeforeEach!(login, makeFrom(), next);
    expect(next).toHaveBeenLastCalledWith();
    expect(mockGetUserInfo).toHaveBeenCalledOnce();
    mockRouter.beforeResolve.mock.calls.at(-1)![0]();
    expect(window.history.state).toEqual({ position: 3 });
  });

  it("resumes a registration interrupted after token acceptance without trusting a legacy redirect", async () => {
    window.history.replaceState(
      { signInStartedAt: Date.now() },
      "",
      "/site/register"
    );
    mockGetUserInfo.mockResolvedValue({ id: 7, roles: ["user"] });
    setupPermission();
    const next = vi.fn();
    await capturedBeforeEach!(
      makeTo({ path: "/site/register", query: { redirect } }),
      makeFrom(),
      next
    );
    expect(next).toHaveBeenCalledWith("/home/index");
    expect(mockGetUserInfo).toHaveBeenCalledOnce();
  });

  it.each([undefined, "recent", Date.now() - 90_000, Date.now() + 90_000])(
    "never follows an ordinary public link with timestamp %s",
    async (signInStartedAt) => {
      window.history.replaceState({ signInStartedAt }, "");
      setupPermission();
      const next = vi.fn();
      await capturedBeforeEach!(login, makeFrom(), next);
      expect(next).toHaveBeenCalledWith();
      expect(mockGetUserInfo).not.toHaveBeenCalled();
    }
  );

  it("preserves the validated destination on a transient failure during resume", async () => {
    window.history.replaceState({ signInStartedAt: Date.now() }, "");
    setupPermission();
    mockGetUserInfo.mockRejectedValue({ response: { status: 503 } });
    const next = vi.fn();
    await capturedBeforeEach!(login, makeFrom(), next);
    expect(next).toHaveBeenCalledWith({
      path: "/session/retry",
      state: { profileTarget: redirect },
      replace: true,
    });
  });
  it("clears the marker and refuses a missing profile", async () => {
    window.history.replaceState({ signInStartedAt: Date.now() }, "");
    setupPermission();
    const next = vi.fn();
    await capturedBeforeEach!(login, makeFrom(), next);
    expect(next).toHaveBeenCalledWith("/401");
    expect(window.history.state.signInStartedAt).toBeUndefined();
  });
  it("does not continue into another account", async () => {
    window.history.replaceState({ signInStartedAt: Date.now() }, "");
    setupPermission();
    mockGetUserInfo.mockImplementationOnce(async () => {
      mockGetSessionVersion.mockReturnValue(1);
      return { id: 7, roles: ["root"] };
    });
    const next = vi.fn();
    await capturedBeforeEach!(login, makeFrom(), next);
    expect(next).toHaveBeenCalledWith(false);
  });
});

// ── 后置守卫 ────────────────────────────────────────────────────────────────
describe("afterEach 守卫", () => {
  it("调用 NProgress.done()", () => {
    capturedAfterEach!();
    expect(NProgress.done).toHaveBeenCalledTimes(1);
  });
});

// ── 前置守卫：有 token ──────────────────────────────────────────────────────
describe("beforeEach 守卫 — 有 token 时", () => {
  beforeEach(() => {
    mockGetAccessToken.mockReturnValue("access-token");
  });

  it("访问 /site/login 时重定向到 /home/index", async () => {
    const next = vi.fn();
    await capturedBeforeEach!(
      makeTo({ path: "/site/login" }),
      makeFrom(),
      next
    );
    expect(next).toHaveBeenCalledWith({ path: "/home/index" });
  });

  it("访问已匹配路由时调用 next()", async () => {
    const next = vi.fn();
    await capturedBeforeEach!(
      makeTo({ path: "/home/index", matched: [{}] }),
      makeFrom(),
      next
    );
    expect(next).toHaveBeenCalledWith();
    expect(mockUseDomainStore).not.toHaveBeenCalled();
  });

  it.each(["/resource/voxel", "/resource/voxel/index", "/resource/voxel/view"])(
    "体素直链 %s 等待白牌配置后放行",
    async (path) => {
      let finishConfigLoad!: () => void;
      mockDomainStore.fetchDefaultInfo.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            finishConfigLoad = () => {
              mockDomainStore.defaultInfo = { features: { voxel: true } };
              mockDomainStore.voxelEnabled = true;
              resolve();
            };
          })
      );
      const next = vi.fn();
      const navigation = capturedBeforeEach!(
        makeTo({ path }),
        makeFrom(),
        next
      );

      expect(mockDomainStore.fetchDefaultInfo).toHaveBeenCalledOnce();
      expect(next).not.toHaveBeenCalled();

      finishConfigLoad();
      await navigation;

      expect(next).toHaveBeenCalledOnce();
      expect(next).toHaveBeenCalledWith();
    }
  );

  it.each([
    "/resource/voxel",
    "/resource/voxel/index",
    "/resource/voxel/view",
    "/RESOURCE/VOXEL/index",
  ])("白牌关闭体素时 %s 进入 /404", async (path) => {
    mockDomainStore.defaultInfo = { features: { voxel: false } };
    const next = vi.fn();

    await capturedBeforeEach!(makeTo({ path }), makeFrom(), next);

    expect(next).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith("/404");
    expect(mockDomainStore.fetchDefaultInfo).toHaveBeenCalledOnce();
    expect(mockGetUserInfo).not.toHaveBeenCalled();
  });

  it("白牌已开启体素时仍等待配置确认后放行", async () => {
    mockDomainStore.defaultInfo = { features: { voxel: true } };
    mockDomainStore.voxelEnabled = true;
    const next = vi.fn();

    await capturedBeforeEach!(
      makeTo({ path: "/resource/voxel/index" }),
      makeFrom(),
      next
    );

    expect(next).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith();
    expect(mockDomainStore.fetchDefaultInfo).toHaveBeenCalledOnce();
  });

  it("缓存配置不能在白牌配置加载完成前放行体素直链", async () => {
    mockDomainStore.defaultInfo = { features: { voxel: true } };
    mockDomainStore.voxelEnabled = true;
    let finishConfigLoad!: () => void;
    mockDomainStore.fetchDefaultInfo.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishConfigLoad = () => {
            mockDomainStore.defaultInfo = { features: { voxel: false } };
            mockDomainStore.voxelEnabled = false;
            resolve();
          };
        })
    );
    const next = vi.fn();
    const navigation = capturedBeforeEach!(
      makeTo({ path: "/resource/voxel/index" }),
      makeFrom(),
      next
    );

    expect(mockDomainStore.fetchDefaultInfo).toHaveBeenCalledOnce();
    expect(next).not.toHaveBeenCalled();

    finishConfigLoad();
    await navigation;

    expect(next).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith("/404");
  });

  it("白牌配置加载后未开启体素时进入 /404", async () => {
    mockDomainStore.fetchDefaultInfo.mockImplementationOnce(async () => {
      mockDomainStore.defaultInfo = {};
    });
    const next = vi.fn();

    await capturedBeforeEach!(
      makeTo({ path: "/resource/voxel/index" }),
      makeFrom(),
      next
    );

    expect(mockDomainStore.fetchDefaultInfo).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith("/404");
  });

  it("白牌配置加载失败时体素访问关闭", async () => {
    mockDomainStore.fetchDefaultInfo.mockRejectedValueOnce(
      new Error("white-label configuration unavailable")
    );
    const next = vi.fn();

    await capturedBeforeEach!(
      makeTo({ path: "/resource/voxel/view" }),
      makeFrom(),
      next
    );

    expect(next).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith("/404");
    expect(NProgress.done).toHaveBeenCalled();
  });

  it.each([
    "/resource/voxel-other",
    "/resource/voxels",
    "/resource/polygen/index",
  ])("白牌体素开关不匹配其他路由 %s", async (path) => {
    const next = vi.fn();

    await capturedBeforeEach!(makeTo({ path }), makeFrom(), next);

    expect(next).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith();
    expect(mockUseDomainStore).not.toHaveBeenCalled();
  });

  it("路由未匹配且 from.name 存在时回退到 from", async () => {
    const next = vi.fn();
    const from = makeFrom({ name: "Dashboard" });
    await capturedBeforeEach!(
      makeTo({ path: "/unknown", matched: [] }),
      from,
      next
    );
    expect(next).toHaveBeenCalledWith({ name: "Dashboard" });
  });

  it("路由未匹配且 from.name 为 undefined 时跳转到 /404", async () => {
    const next = vi.fn();
    const from = makeFrom({ name: undefined });
    await capturedBeforeEach!(
      makeTo({ path: "/unknown", matched: [] }),
      from,
      next
    );
    expect(next).toHaveBeenCalledWith("/404");
  });

  it.each(["/plugin-debug", "/test/vue-form-demo"])(
    "Production direct navigation %s 进入 /404 且不加载身份或调试数据",
    async (path) => {
      const next = vi.fn();
      await capturedBeforeEach!(
        makeTo({ path, name: undefined, matched: [] }),
        makeFrom({ name: undefined }),
        next
      );

      expect(next).toHaveBeenCalledWith("/404");
      expect(mockGetUserInfo).not.toHaveBeenCalled();
    }
  );

  it("params.title 覆盖路由 meta.title", async () => {
    const next = vi.fn();
    const to = makeTo({
      params: { title: "自定义标题" },
      meta: { title: "原标题" },
      matched: [{}],
    });
    await capturedBeforeEach!(to, makeFrom(), next);
    expect(to.meta.title).toBe("自定义标题");
    expect(next).toHaveBeenCalledWith();
  });

  it("query.title 覆盖路由 meta.title（params.title 为空时）", async () => {
    const next = vi.fn();
    const to = makeTo({
      params: {},
      query: { title: "Query标题" },
      meta: { title: "原标题" },
      matched: [{}],
    });
    await capturedBeforeEach!(to, makeFrom(), next);
    expect(to.meta.title).toBe("Query标题");
  });

  it("无 title 参数时不修改 meta.title", async () => {
    const next = vi.fn();
    const to = makeTo({ meta: { title: "不变标题" }, matched: [{}] });
    await capturedBeforeEach!(to, makeFrom(), next);
    expect(to.meta.title).toBe("不变标题");
  });

  it("调用 NProgress.start()", async () => {
    const next = vi.fn();
    await capturedBeforeEach!(makeTo(), makeFrom(), next);
    expect(NProgress.start).toHaveBeenCalled();
  });

  it("调用 NProgress.done()", async () => {
    const next = vi.fn();
    await capturedBeforeEach!(makeTo(), makeFrom(), next);
    expect(NProgress.done).toHaveBeenCalled();
  });

  it("Ordinary_User 直接访问受保护路由时进入 /401", async () => {
    mockUserInfo = { roles: ["user"], perms: [] };
    const next = vi.fn();
    await capturedBeforeEach!(makePrefabRoute(), makeFrom(), next);
    expect(next).toHaveBeenCalledWith("/401");
  });

  it.each(["user", "manager", "admin", "root"])(
    "%s 访问预制体插件继续遵守原 phototype 管理能力",
    async (role) => {
      mockUserInfo = { roles: [role], perms: [] };
      const next = vi.fn();
      await capturedBeforeEach!(
        makeTo({
          path: "/plugins/phototype",
          params: { pluginId: "phototype" },
          query: { pluginUrl: "/prefabs/edit?id=42" },
        }),
        makeFrom(),
        next
      );

      if (role === "root") {
        expect(next).toHaveBeenCalledWith();
      } else {
        expect(next).toHaveBeenCalledWith("/401");
      }
    }
  );

  it("does not fetch a second host profile before plugin verification", async () => {
    mockUserInfo = { roles: ["root"], perms: [] };
    const next = vi.fn();
    await capturedBeforeEach!(
      makeTo({ path: "/plugins/phototype", params: { pluginId: "phototype" } }),
      makeFrom(),
      next
    );
    expect(next).toHaveBeenCalledWith();
    expect(mockGetUserInfo).not.toHaveBeenCalled();
  });

  it("预制体插件直达时等待加载身份并保留显式 capability 语义", async () => {
    mockGetUserInfo.mockResolvedValue({
      roles: ["root"],
      perms: ["platform.phototypes.manage"],
    });
    const next = vi.fn();
    await capturedBeforeEach!(
      makeTo({
        path: "/plugins/phototype",
        params: { pluginId: "phototype" },
      }),
      makeFrom(),
      next
    );

    expect(mockGetUserInfo).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith();
  });

  it("root 可直接访问受保护路由", async () => {
    mockUserInfo = { roles: ["root"], perms: [] };
    const next = vi.fn();
    await capturedBeforeEach!(
      makeTo({
        path: "/manager/user",
        meta: { requiredCapabilities: ["platform.users.manage"] },
      }),
      makeFrom(),
      next
    );
    expect(next).toHaveBeenCalledWith();
  });

  it.each([
    ["admin", true],
    ["root", true],
    ["manager", false],
    ["user", false],
  ])("checks %s on the subtitle library route", async (role, allowed) => {
    mockDomainStore.subtitleEnabled = true;
    mockUserInfo = { roles: [role] };
    const route = resourceRoutes.children!.find(
      (child) => child.path === "/resource/subtitle/index"
    )!;
    const next = vi.fn();

    await capturedBeforeEach!(
      makeTo({ path: route.path, meta: { ...route.meta } }),
      makeFrom(),
      next
    );

    expect(next).toHaveBeenCalledOnce();
    if (allowed) expect(next).toHaveBeenCalledWith();
    else expect(next).toHaveBeenCalledWith("/401");
  });

  it.each(["user", "manager", "admin", "root"])(
    "%s 直接访问所有场景时按路由的 root 角色限制授权",
    async (role) => {
      mockUserInfo = { roles: [role], perms: ["platform.users.manage"] };
      const allScenes = verseRoutes.children!.find(
        (child) => child.path === "/verse/all"
      )!;
      const next = vi.fn();

      await capturedBeforeEach!(
        makeTo({ path: allScenes.path, meta: { ...allScenes.meta } }),
        makeFrom(),
        next
      );

      expect(next).toHaveBeenCalledOnce();
      if (role === "root") expect(next).toHaveBeenCalledWith();
      else expect(next).toHaveBeenCalledWith("/401");
    }
  );

  it.each(["revoked", "unavailable", "missing"])(
    "does not reuse a stale privileged role when authorization is %s",
    async (state) => {
      mockUserInfo = { roles: ["root"], perms: [] };
      if (state === "unavailable")
        mockGetUserInfo.mockRejectedValueOnce(new Error("unavailable"));
      else
        mockGetUserInfo.mockResolvedValueOnce(
          state === "missing" ? undefined : { roles: ["user"] }
        );
      const next = vi.fn();
      await capturedBeforeEach!(makePrefabRoute(), makeFrom(), next);
      expect(next).toHaveBeenCalledWith("/401");
    }
  );

  it("root 可直接访问受保护路由", async () => {
    mockUserInfo = { roles: ["root"], perms: [] };
    const next = vi.fn();
    await capturedBeforeEach!(makePrefabRoute(), makeFrom(), next);
    expect(next).toHaveBeenCalledWith();
  });

  it.each([
    { roles: ["manager"], organizations: [{ id: 3 }], allowed: true },
    { roles: ["manager"], organizations: [], allowed: false },
    { roles: ["manager"], organizations: undefined, allowed: false },
    { roles: ["admin"], organizations: [{ id: 3 }], allowed: true },
    { roles: ["admin"], organizations: [], allowed: false },
    { roles: ["admin"], organizations: undefined, allowed: false },
    { roles: ["admin"], organizations: [{ id: 0 }], allowed: false },
    { roles: ["user"], organizations: [{ id: 3 }], allowed: false },
    { roles: ["root"], organizations: [{ id: 3 }], allowed: false },
  ])(
    "checks organization membership for direct scene list access: $roles / $organizations",
    async ({ roles, organizations, allowed }) => {
      mockUserInfo = { roles, organizations };
      const route = verseRoutes.children!.find(
        (child) => child.path === "/verse/organization"
      )!;
      const next = vi.fn();
      await capturedBeforeEach!(
        makeTo({ path: route.path, meta: { ...route.meta } }),
        makeFrom(),
        next
      );
      if (allowed) expect(next).toHaveBeenCalledWith();
      else expect(next).toHaveBeenCalledWith("/401");
    }
  );

  it.each(["manager", "admin"])(
    "loads %s membership before opening a direct organization URL",
    async (role) => {
      mockUserInfo = null;
      mockGetUserInfo.mockResolvedValue({
        roles: [role],
        organizations: [{ id: 3 }],
      });
      const route = verseRoutes.children!.find(
        (child) => child.path === "/verse/organization"
      )!;
      const next = vi.fn();
      await capturedBeforeEach!(
        makeTo({ path: route.path, meta: { ...route.meta } }),
        makeFrom(),
        next
      );
      expect(mockGetUserInfo).toHaveBeenCalledOnce();
      expect(next).toHaveBeenCalledWith();
    }
  );

  it("用户信息未加载时仅加载身份后再做路由授权", async () => {
    mockUserInfo = null;
    mockGetUserInfo.mockResolvedValue({ roles: ["root"], perms: [] });
    const next = vi.fn();
    await capturedBeforeEach!(makePrefabRoute(), makeFrom(), next);
    expect(mockGetUserInfo).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith();
  });

  it.each(["有权限", "已丢弃", "请求失败"])(
    "等待身份时切换会话，旧结果为%s也只取消导航",
    async (outcome) => {
      if (outcome === "请求失败") {
        mockGetUserInfo.mockRejectedValueOnce(new Error("unavailable"));
      } else {
        mockGetUserInfo.mockResolvedValueOnce(
          outcome === "有权限" ? { roles: ["admin"] } : undefined
        );
      }
      const next = vi.fn();
      const navigation = capturedBeforeEach!(
        makeTo({ path: "/manager/user", meta: { roles: ["admin"] } }),
        makeFrom(),
        next
      );
      expect(mockGetUserInfo).toHaveBeenCalledOnce();
      mockGetSessionVersion.mockReturnValue(1);
      await navigation;
      expect(next).toHaveBeenCalledOnce();
      expect(next).toHaveBeenCalledWith(false);
      expect(NProgress.done).toHaveBeenCalledOnce();
    }
  );

  it("等待域名配置时注销，不继续加载身份或跳转到新页面", async () => {
    const next = vi.fn();
    mockDomainStore.voxelEnabled = true;
    const navigation = capturedBeforeEach!(
      makeTo({ path: "/resource/voxel", meta: { roles: ["admin"] } }),
      makeFrom(),
      next
    );
    expect(mockDomainStore.fetchDefaultInfo).toHaveBeenCalledOnce();
    mockGetSessionVersion.mockReturnValue(1);
    await navigation;
    expect(mockGetUserInfo).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith(false);
    expect(NProgress.done).toHaveBeenCalledOnce();
  });

  it("资料读取超时只能在恢复页重试，不能放行或报告为权限拒绝", async () => {
    mockUserInfo = null;
    mockGetUserInfo.mockRejectedValueOnce({ code: "ETIMEDOUT" });
    const next = vi.fn();
    const fullPath = "/plugins/phototype?pluginUrl=%2Fprefabs";
    await capturedBeforeEach!(
      {
        ...makeTo({
          path: "/plugins/phototype",
          params: { pluginId: "phototype" },
        }),
        fullPath,
      },
      makeFrom(),
      next
    );
    expect(next).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith({
      path: "/session/retry",
      state: { profileTarget: fullPath },
      replace: true,
    });
  });
  it("身份加载失败时 fail closed 到 /401", async () => {
    mockUserInfo = null;
    mockGetUserInfo.mockRejectedValue(new Error("identity unavailable"));
    const next = vi.fn();
    await capturedBeforeEach!(makePrefabRoute(), makeFrom(), next);
    expect(next).toHaveBeenCalledWith("/401");
  });
});

describe("hasRouteCapabilityAccess()", () => {
  it("角色映射可满足稳定能力", () => {
    expect(
      hasRouteCapabilityAccess({ roles: ["admin"], perms: [] }, [
        "platform.users.manage",
      ])
    ).toBe(true);
  });

  it("用户直接权限可满足稳定能力", () => {
    expect(
      hasRouteCapabilityAccess(
        { roles: ["user"], perms: ["platform.phototypes.manage"] },
        ["platform.phototypes.manage"]
      )
    ).toBe(true);
  });

  it("多项能力采用全部满足语义", () => {
    expect(
      hasRouteCapabilityAccess({ roles: ["admin"], perms: [] }, [
        "platform.users.manage",
        "platform.phototypes.manage",
      ])
    ).toBe(false);
  });

  it("未知能力与空要求均 fail closed", () => {
    const root = { roles: ["root"], perms: [] };
    expect(hasRouteCapabilityAccess(root, ["platform.unknown"])).toBe(false);
    expect(hasRouteCapabilityAccess(root, [])).toBe(false);
  });
});

// ── 前置守卫：无 token ──────────────────────────────────────────────────────
describe("beforeEach 守卫 — 无 token 时", () => {
  it("白名单 /site/login 直接放行", async () => {
    const next = vi.fn();
    await capturedBeforeEach!(
      makeTo({ path: "/site/login" }),
      makeFrom(),
      next
    );
    expect(next).toHaveBeenCalledWith();
  });

  it("白名单 /web/home 直接放行", async () => {
    const next = vi.fn();
    await capturedBeforeEach!(makeTo({ path: "/web/home" }), makeFrom(), next);
    expect(next).toHaveBeenCalledWith();
  });

  it("白名单 /401 直接放行", async () => {
    const next = vi.fn();
    await capturedBeforeEach!(makeTo({ path: "/401" }), makeFrom(), next);
    expect(next).toHaveBeenCalledWith();
  });

  it("白名单 /404 直接放行", async () => {
    const next = vi.fn();
    await capturedBeforeEach!(makeTo({ path: "/404" }), makeFrom(), next);
    expect(next).toHaveBeenCalledWith();
  });

  it("白名单 /privacy-policy 直接放行", async () => {
    const next = vi.fn();
    await capturedBeforeEach!(
      makeTo({ path: "/privacy-policy" }),
      makeFrom(),
      next
    );
    expect(next).toHaveBeenCalledWith();
  });

  it("非白名单路由重定向到 /web/index?redirect=...", async () => {
    const next = vi.fn();
    await capturedBeforeEach!(makeTo({ path: "/dashboard" }), makeFrom(), next);
    const redirectArg = next.mock.calls[0][0] as string;
    expect(redirectArg).toContain("/web/index?redirect=");
    expect(redirectArg).toContain(encodeURIComponent("/dashboard"));
  });

  it("非白名单路由带 query 参数时 redirect 包含 queryString", async () => {
    const next = vi.fn();
    const to = makeTo({
      path: "/secret",
      fullPath: "/secret?foo=bar",
      query: { foo: "bar" },
    });
    await capturedBeforeEach!(to, makeFrom(), next);
    const redirectArg = next.mock.calls[0][0] as string;
    expect(redirectArg).toContain("foo%3Dbar");
  });

  it("preserves nested plugin URLs, repeated keys and fragments through the login redirect", async () => {
    const fullPath =
      "/plugins/phototype?pluginUrl=%2Fprefabs%3Fname%3Da%2520b&tag=1&tag=2#active";
    const next = vi.fn();
    await capturedBeforeEach!(
      makeTo({ path: "/plugins/phototype", fullPath }),
      makeFrom(),
      next
    );
    expect(next).toHaveBeenCalledWith(
      "/web/index?redirect=" + encodeURIComponent(fullPath)
    );
  });

  it("非白名单路由不调用 next() 无参", async () => {
    const next = vi.fn();
    await capturedBeforeEach!(makeTo({ path: "/admin" }), makeFrom(), next);
    // next 应以字符串参数调用，而非无参
    expect(next).toHaveBeenCalledTimes(1);
    expect(typeof next.mock.calls[0][0]).toBe("string");
  });
});

// ── hasAuth ─────────────────────────────────────────────────────────────────
describe("hasAuth()", () => {
  it("userInfo 为 null 时返回 false", () => {
    mockUserInfo = null;
    expect(hasAuth("any:permission")).toBe(false);
  });

  it("roles 包含 manager 时 button 类型返回 true（超级管理员）", () => {
    mockUserInfo = { roles: ["manager"], perms: [] };
    expect(hasAuth("any:permission", "button")).toBe(true);
  });

  it("manager 对 role 类型不自动获得超级权限", () => {
    mockUserInfo = { roles: ["manager"], perms: [] };
    // type=role 不触发超级管理员逻辑，只检查 roles.includes(value)
    expect(hasAuth("admin", "role")).toBe(false);
  });

  it("perms 包含指定权限时 button 类型返回 true", () => {
    mockUserInfo = { roles: ["user"], perms: ["user:list"] };
    expect(hasAuth("user:list", "button")).toBe(true);
  });

  it("perms 不包含指定权限时 button 类型返回 false", () => {
    mockUserInfo = { roles: ["user"], perms: ["user:list"] };
    expect(hasAuth("user:delete", "button")).toBe(false);
  });

  it("value 为数组时匹配任意一个权限返回 true", () => {
    mockUserInfo = { roles: ["user"], perms: ["user:list", "user:view"] };
    expect(hasAuth(["user:delete", "user:list"], "button")).toBe(true);
  });

  it("value 为数组且无一匹配时返回 false", () => {
    mockUserInfo = { roles: ["user"], perms: ["user:list"] };
    expect(hasAuth(["user:delete", "user:create"], "button")).toBe(false);
  });

  it("type=role 时检查 roles 而非 perms", () => {
    mockUserInfo = { roles: ["admin"], perms: [] };
    expect(hasAuth("admin", "role")).toBe(true);
  });

  it("type=role 且 roles 不含指定角色时返回 false", () => {
    mockUserInfo = { roles: ["user"], perms: ["admin"] };
    expect(hasAuth("admin", "role")).toBe(false);
  });

  it("type=role 且 value 为数组时 some 匹配", () => {
    mockUserInfo = { roles: ["editor", "viewer"], perms: [] };
    expect(hasAuth(["admin", "editor"], "role")).toBe(true);
  });

  it("type=role 且 value 为数组无匹配时返回 false", () => {
    mockUserInfo = { roles: ["viewer"], perms: [] };
    expect(hasAuth(["admin", "editor"], "role")).toBe(false);
  });

  it("默认 type 为 button", () => {
    mockUserInfo = { roles: ["user"], perms: ["dashboard:view"] };
    // 不传 type，默认 button
    expect(hasAuth("dashboard:view")).toBe(true);
  });
});
