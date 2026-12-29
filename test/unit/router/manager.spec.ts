/**
 * 路由模块单元测试 - 管理后台路由 (manager.ts)
 * 验证 managerRoutes 和 gameRoutes 的结构完整性
 */
import { describe, it, expect } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import { pluginRoutes } from "@/router/modules/plugin";
import {
  gameRoutes,
  managerRoutes,
  shouldRegisterGameRoutes,
  shouldRegisterVueFormDemoRoute,
} from "@/router/modules/manager";

// ============================================================================
// managerRoutes
// ============================================================================
describe("managerRoutes 路由模块", () => {
  describe("根路由基本属性", () => {
    it("path 为 /manager", () => {
      expect(managerRoutes.path).toBe("/manager");
    });

    it("name 为 Manager", () => {
      expect(managerRoutes.name).toBe("Manager");
    });

    it("component 为 null", () => {
      expect(managerRoutes.component).toBeNull();
    });

    it("redirect 为 /manager/user", () => {
      expect(managerRoutes.redirect).toBe("/manager/user");
    });
  });

  describe("根路由 meta 属性", () => {
    it("meta.title 为 manager.title", () => {
      expect(managerRoutes.meta?.title).toBe("manager.title");
    });

    it("meta.hidden 为 true", () => {
      expect(managerRoutes.meta?.hidden).toBe(true);
    });

    it("meta.alwaysShow 为 false", () => {
      expect(managerRoutes.meta?.alwaysShow).toBe(false);
    });

    it("meta.icon 不为空", () => {
      expect(managerRoutes.meta?.icon).toBeTruthy();
    });
  });

  describe("子路由列表", () => {
    it("children 是非空数组", () => {
      expect(Array.isArray(managerRoutes.children)).toBe(true);
      expect(managerRoutes.children!.length).toBeGreaterThan(0);
    });

    it("包含 /manager/user 子路由", () => {
      const route = managerRoutes.children!.find(
        (r) => r.path === "/manager/user"
      );
      expect(route).toBeDefined();
      expect(route?.name).toBe("ManagerUser");
      expect(route?.meta?.roles).toEqual(["admin", "root"]);
      expect(route?.meta?.requiredCapabilities).toEqual([
        "platform.users.manage",
      ]);
    });

    it("包含 /phototype/list 子路由", () => {
      const route = managerRoutes.children!.find(
        (r) => r.path === "/phototype/list"
      );
      expect(route).toBeDefined();
      expect(route?.name).toBe("PhototypeList");
      expect(route?.meta?.requiredCapabilities).toEqual([
        "platform.phototypes.manage",
      ]);
    });

    it("包含 /phototype/edit 子路由（private）", () => {
      const route = managerRoutes.children!.find(
        (r) => r.path === "/phototype/edit"
      );
      expect(route).toBeDefined();
      expect(route?.name).toBe("PhototypeEdit");
      expect((route?.meta as any)?.private).toBe(true);
      expect(route?.meta?.requiredCapabilities).toEqual([
        "platform.phototypes.manage",
      ]);
    });

    it("包含 /test/vue-form-demo 子路由", () => {
      const route = managerRoutes.children!.find(
        (r) => r.path === "/test/vue-form-demo"
      );
      expect(route).toBeDefined();
      expect(route?.name).toBe("VueFormDemo");
    });

    it("页面组件懒加载，已迁移页面使用重定向", () => {
      for (const r of managerRoutes.children!) {
        if (r.redirect) {
          expect(r.component).toBeUndefined();
        } else {
          expect(typeof r.component).toBe("function");
        }
      }
    });
  });

  it.each([
    ["/phototype/list", "/prefabs"],
    ["/phototype/edit?id=42", "/prefabs/edit?id=42"],
    ["/phototype/edit?id=42&id=99", "/prefabs/edit?id=42"],
    ["/phototype/edit", "/prefabs/edit"],
    ["/phototype/edit?id=", "/prefabs/edit"],
    ["/phototype/edit?id", "/prefabs/edit"],
    [
      "/phototype/edit?id=42%26search%3Dother",
      "/prefabs/edit?id=42%26search%3Dother",
    ],
    [
      "/phototype/edit?id=42&pluginUrl=https://example.com",
      "/prefabs/edit?id=42",
    ],
  ])("旧地址 %s 在刷新和直达时进入插件", async (path, pluginUrl) => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        managerRoutes,
        { ...pluginRoutes, component: { template: "<div />" } },
      ],
    });
    await router.push(path);
    await router.isReady();

    expect(router.currentRoute.value.path).toBe("/plugins/phototype");
    expect(router.currentRoute.value.params.pluginId).toBe("phototype");
    expect(router.currentRoute.value.query).toEqual({ pluginUrl });
  });

  it("旧插件标识从其他插件进入时保留内部页面、语言和锚点", async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        managerRoutes,
        { ...pluginRoutes, component: { template: "<div />" } },
      ],
    });
    await router.push("/plugins/system-admin");
    await router.push({
      path: "/plugins/prefab-manager",
      query: { pluginUrl: "/prefabs/edit?id=42", lang: "en-US" },
      hash: "#settings",
    });
    expect(router.currentRoute.value.path).toBe("/plugins/phototype");
    expect(router.currentRoute.value.params.pluginId).toBe("phototype");
    expect(router.currentRoute.value.query).toEqual({
      pluginUrl: "/prefabs/edit?id=42",
      lang: "en-US",
    });
    expect(router.currentRoute.value.hash).toBe("#settings");
  });

  it("Production 不注册 VueForm demo", () => {
    expect(shouldRegisterVueFormDemoRoute(true)).toBe(false);
  });
});

// ============================================================================
// gameRoutes
// ============================================================================
describe("gameRoutes 路由模块", () => {
  describe("根路由基本属性", () => {
    it("path 为 /game", () => {
      expect(gameRoutes.path).toBe("/game");
    });

    it("name 为 Game", () => {
      expect(gameRoutes.name).toBe("Game");
    });

    it("component 为 null", () => {
      expect(gameRoutes.component).toBeNull();
    });

    it("开发环境 redirect 到 /game/index", () => {
      expect(gameRoutes.redirect).toBe("/game/index");
    });
  });

  describe("根路由 meta 属性", () => {
    it("meta.title 为 game.title", () => {
      expect(gameRoutes.meta?.title).toBe("game.title");
    });

    it("meta.hidden 为 true", () => {
      expect(gameRoutes.meta?.hidden).toBe(true);
    });

    it("meta.private 为 true", () => {
      expect((gameRoutes.meta as any)?.private).toBe(true);
    });
  });

  describe("子路由列表", () => {
    it("children 包含 2 个子路由", () => {
      expect(gameRoutes.children?.length).toBe(2);
    });

    it("包含 /game/index 子路由", () => {
      const route = gameRoutes.children!.find((r) => r.path === "/game/index");
      expect(route).toBeDefined();
      expect(route?.name).toBe("GameIndex");
    });

    it("包含 /game/map 子路由", () => {
      const route = gameRoutes.children!.find((r) => r.path === "/game/map");
      expect(route).toBeDefined();
      expect(route?.name).toBe("GameMap");
    });

    it("子路由 component 均为函数（懒加载）", () => {
      for (const r of gameRoutes.children!) {
        expect(typeof r.component).toBe("function");
      }
    });
  });

  it("Production 不注册尚无有效数据契约的 Game 路由", () => {
    expect(shouldRegisterGameRoutes(true)).toBe(false);
  });
});
