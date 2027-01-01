import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  createMemoryHistory,
  createRouter,
  type RouteRecordRaw,
} from "vue-router";
import {
  constantRoutes,
  isPermanentlyHiddenRoute,
  routerData,
  UpdateRoutes,
} from "@/router";
import { pluginRoutes } from "@/router/modules/plugin";
import { createMongoAbility } from "@casl/ability";
import { settingsRoutes } from "@/router/modules/home";
import { managerRoutes } from "@/router/modules/manager";
import { resourceRoutes } from "@/router/modules/resource";

const TestView = { template: "<div />" };

function cloneRouteForNavigation(route: RouteRecordRaw): RouteRecordRaw {
  const cloned = {
    ...route,
    component: TestView,
    children: route.children?.map(cloneRouteForNavigation),
  } as RouteRecordRaw;
  delete (cloned as { components?: unknown }).components;
  return cloned;
}

function createProductionParentRouter() {
  const productionSettings = cloneRouteForNavigation({
    ...settingsRoutes,
    children: settingsRoutes.children?.filter(
      (child) => child.path !== "/settings/people"
    ),
  });
  const productionManager = cloneRouteForNavigation({
    ...managerRoutes,
    children: managerRoutes.children?.filter(
      (child) => child.path !== "/test/vue-form-demo"
    ),
  });

  return createRouter({
    history: createMemoryHistory(),
    routes: [
      productionSettings,
      productionManager,
      constantRoutes.find((route) => route.path === "/manager/user")!,
      cloneRouteForNavigation(pluginRoutes),
      cloneRouteForNavigation(resourceRoutes),
      { path: "/404", component: TestView },
      { path: "/:pathMatch(.*)*", redirect: "/404" },
    ],
  });
}

async function navigateFromFreshBrowser(path: string) {
  const router = createProductionParentRouter();
  await router.push(path);
  await router.isReady();
  return router.currentRoute.value.path;
}

describe("Production parent route direct navigation and refresh", () => {
  it.each([
    ["/settings", "/settings/edit"],
    ["/manager", "/plugins/phototype"],
    ["/resource", "/resource/polygen/index"],
  ])("resolves a fresh navigation to %s through %s", async (path, target) => {
    await expect(navigateFromFreshBrowser(path)).resolves.toBe(target);
  });

  it.each(["/manager", "/phototype/list"])(
    "opens the actual prefab list in the plugin host on fresh navigation to %s",
    async (path) => {
      const router = createProductionParentRouter();
      await router.push(path);
      expect(router.currentRoute.value.name).toBe("Plugins");
      expect(router.currentRoute.value.params.pluginId).toBe("phototype");
      expect(router.currentRoute.value.query).toEqual({
        pluginUrl: "/prefabs",
      });
    }
  );

  it("routes stale user admin bookmarks through the ordinary plugin host and drops old parameters", async () => {
    const router = createProductionParentRouter();
    await router.push("/manager/user?pluginUrl=/roles&title=stale#old");
    expect(router.currentRoute.value.name).toBe("Plugins");
    expect(router.currentRoute.value.path).toBe("/plugins/user-management");
    expect(router.currentRoute.value.query).toEqual({ pluginUrl: "/users" });
    expect(router.currentRoute.value.hash).toBe("");
  });

  it("never turns the compatibility redirect into a menu item", async () => {
    await UpdateRoutes(
      createMongoAbility([{ action: "open", subject: "all" }])
    );
    const legacy = constantRoutes.find(
      (route) => route.path === "/manager/user"
    )!;
    expect(isPermanentlyHiddenRoute(legacy)).toBe(true);
    expect(legacy.meta?.hidden).toBe(true);
    expect(legacy.component).toBeUndefined();
    expect(JSON.stringify(routerData.value)).not.toContain("/manager/user");
  });

  it.each(["/settings/people", "/game", "/game/index"])(
    "keeps unsupported Production route %s out of a fresh route graph",
    async (path) => {
      await expect(navigateFromFreshBrowser(path)).resolves.toBe("/404");
    }
  );

  it("serves fresh extensionless requests through the SPA fallback", () => {
    const nginxConfig = readFileSync(
      resolve(process.cwd(), "nginx.conf.template"),
      "utf8"
    );

    expect(nginxConfig).toContain("try_files $uri /index.html");
    expect(nginxConfig).not.toContain("try_files $uri $uri/ /index.html");
  });
});
