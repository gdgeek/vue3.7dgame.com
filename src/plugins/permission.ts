import { NavigationGuardNext, RouteLocationNormalized } from "vue-router";

import NProgress from "@/utils/nprogress";
import { useRouter } from "@/router";
import authClient from "@/services/auth/authClient";
import { isTransientProfileError } from "@/services/auth/profileRead";
import {
  afterSignIn,
  clearPendingSignIn,
  hasPendingSignIn,
  profileRecoveryRoute,
} from "@/services/auth/signInTarget";
const router = useRouter();
import { useUserStore } from "@/store";
import { useDomainStore } from "@/store/modules/domain";
import {
  canViewOrganizationScenes,
  type OrganizationSceneUser,
} from "@/utils/organizationSceneAccess";
import {
  PHOTOTYPE_CAPABILITY,
  PHOTOTYPE_PLUGIN_ID,
} from "@/plugin-system/utils/phototype";

type RouteAccessUser =
  | (NonNullable<OrganizationSceneUser> & {
      roles?: string[] | null;
      perms?: string[] | null;
    })
  | null;

const ROUTE_CAPABILITY_ROLES: Readonly<Record<string, readonly string[]>> = {
  "platform.users.manage": ["admin", "root"],
  "platform.phototypes.manage": ["root"],
};

/** 路由角色采用任一匹配语义；空要求不构成授权。 */
export function hasRouteRoleAccess(
  userInfo: RouteAccessUser,
  requiredRoles: readonly string[]
): boolean {
  if (!userInfo || requiredRoles.length === 0) return false;
  const roles = Array.isArray(userInfo.roles) ? userInfo.roles : [];
  return requiredRoles.some((role) => roles.includes(role));
}

/** 路由能力采用全部满足语义；未知能力与空要求均 fail closed。 */
export function hasRouteCapabilityAccess(
  userInfo: RouteAccessUser,
  requiredCapabilities: readonly string[]
): boolean {
  if (!userInfo || requiredCapabilities.length === 0) return false;
  const roles = Array.isArray(userInfo.roles) ? userInfo.roles : [];
  const perms = Array.isArray(userInfo.perms) ? userInfo.perms : [];

  return requiredCapabilities.every((capability) => {
    if (perms.includes(capability)) return true;
    const allowedRoles = ROUTE_CAPABILITY_ROLES[capability];
    return Boolean(
      allowedRoles && allowedRoles.some((role) => roles.includes(role))
    );
  });
}

export function setupPermission() {
  // Only the first navigation of a new document may resume an interrupted
  // login. A normal visit to a public URL with ?redirect never opts in.
  let resumeSignIn = hasPendingSignIn();
  // 白名单路由
  const whiteList = [
    "/internal/studio-data",
    "/site/login",
    "/sso",
    "/site/register",
    "/site",
    "/web",
    "/web/news",
    "/web/buy",
    "/web/category",
    "/web/document",
    "/web/news/document",
    "/web/news/category",
    "/web/bbs",
    "/web/docment",
    "/web/category",
    "/web/home",
    "/web/rokid",
    "/web/index",
    "/site/register",
    "/site/logout",
    "/privacy-policy",
    "/404",
    "/401",
  ];

  router.beforeEach(async (to, from, next) => {
    NProgress.start(); //开始进度条
    const resume = resumeSignIn;
    resumeSignIn = false;
    if (authClient.getAccessToken()) {
      if (
        resume &&
        to.path === window.location.pathname &&
        (to.path === "/site/login" || to.path.startsWith("/web/"))
      ) {
        const version = authClient.getSessionVersion();
        const target = await afterSignIn(to.query.redirect, () =>
          useUserStore().getUserInfo()
        ).catch(() => undefined);
        // A marker authorizes no route. The replacement navigation still
        // passes through capability, organization and plugin access checks.
        if (version !== authClient.getSessionVersion()) next(false);
        else next(target ?? "/401");
        NProgress.done();
        return;
      }
      // 判断是否有token
      if (to.path === "/site/login") {
        // 如果已登录，跳转到首页
        next({ path: "/home/index" });
        NProgress.done();
      } else {
        if (to.matched.length === 0) {
          //   alert(JSON.stringify(to));
          next(from.name ? { name: from.name } : "/404");
        } else {
          const sessionVersion = authClient.getSessionVersion();
          // 旧守卫不能放行原有路由，也不能把新会话带到错误页。
          const cancelIfSessionChanged = () => {
            if (authClient.getSessionVersion() === sessionVersion) return false;
            next(false);
            NProgress.done();
            return true;
          };

          const limitedResource = /^\/resource\/(voxel|subtitle)(\/|$)/i.exec(
            to.path
          );
          if (limitedResource) {
            const domainStore = useDomainStore();
            try {
              // defaultInfo 可能只是 Cookie 品牌缓存，必须等本次配置请求完成。
              await domainStore.fetchDefaultInfo();
            } catch {
              if (cancelIfSessionChanged()) return;
              next("/404");
              NProgress.done();
              return;
            }
            if (cancelIfSessionChanged()) return;
            const enabled =
              limitedResource[1].toLowerCase() === "voxel"
                ? domainStore.voxelEnabled
                : domainStore.subtitleEnabled;
            if (!enabled) {
              next("/404");
              NProgress.done();
              return;
            }
          }

          const requiredRoles = Array.isArray(to.meta.roles)
            ? to.meta.roles.filter(
                (role): role is string =>
                  typeof role === "string" && role.length > 0
              )
            : [];

          const requiredCapabilities = Array.isArray(
            to.meta.requiredCapabilities
          )
            ? to.meta.requiredCapabilities.filter(
                (capability): capability is string =>
                  typeof capability === "string" && capability.length > 0
              )
            : [];

          // Redirect routes do not run their own guards. Preserve the existing
          // phototype capability on direct plugin URLs and legacy bookmarks.
          if (to.params.pluginId === PHOTOTYPE_PLUGIN_ID) {
            requiredCapabilities.push(PHOTOTYPE_CAPABILITY);
          }

          if (
            requiredCapabilities.length > 0 ||
            requiredRoles.length > 0 ||
            to.meta.requiresOrganization === true
          ) {
            const userStore = useUserStore();
            let userInfo = userStore.userInfo;

            if (!userInfo && typeof userStore.getUserInfo === "function") {
              try {
                const loadedUserInfo = await userStore.getUserInfo();
                if (loadedUserInfo) userInfo = loadedUserInfo;
              } catch (error) {
                if (cancelIfSessionChanged()) return;
                next(
                  isTransientProfileError(error)
                    ? profileRecoveryRoute(to.fullPath)
                    : "/401"
                );
                NProgress.done();
                return;
              }
              if (cancelIfSessionChanged()) return;
            }

            const hasAccess =
              requiredCapabilities.length > 0
                ? hasRouteCapabilityAccess(userInfo, requiredCapabilities)
                : hasRouteRoleAccess(userInfo, requiredRoles);

            if (
              !hasAccess ||
              (to.meta.requiresOrganization === true &&
                !canViewOrganizationScenes(userInfo))
            ) {
              next("/401");
              NProgress.done();
              return;
            }
          }

          // 如果路由参数中有 title，覆盖路由元信息中的 title
          const title =
            (to.params.title as string) || (to.query.title as string);
          if (title) {
            to.meta.title = title;
          }
          next();
        }
        NProgress.done();
        /*else {
          const permissionStore = usePermissionStore();
          try {
            // await userStore.getUserInfo();
            const dynamicRoutes = await permissionStore.generateRoutes();
            dynamicRoutes.forEach((route: RouteRecordRaw) =>
              router.addRoute(route)
            );
            next({ ...to, replace: true });
          } catch (error) {
            // 移除 token 并重定向到登录页，携带当前页面路由作为跳转参数
            authClient.clearToken("unauthorized");
            // await userStore.resetToken();
            redirectToLogin(to, next);
            NProgress.done();
          }*/
      }
    } else {
      if (whiteList.includes(to.path)) {
        next();
      } else {
        redirectToLogin(to, next);
      }
      NProgress.done();
    }
  });

  // Keep the marker until lazy route imports have succeeded. Clear it on
  // the source entry before a push creates the next history entry.
  router.beforeResolve(() => clearPendingSignIn());
  router.afterEach(() => {
    NProgress.done();
  });
}

/** 重定向到登录页 */
function redirectToLogin(
  to: RouteLocationNormalized,
  next: NavigationGuardNext
) {
  const params = new URLSearchParams(to.query as Record<string, string>);
  const queryString = params.toString();
  const redirect = queryString ? `${to.path}?${queryString}` : to.path;
  next(`/web/index?redirect=${encodeURIComponent(redirect)}`);
}

/** 判断是否有权限 */
export function hasAuth(
  value: string | string[],
  type: "button" | "role" = "button"
) {
  const userInfo = useUserStore().userInfo;
  if (userInfo === null) {
    return false;
  }
  const roles = userInfo.roles;
  const perms = userInfo.perms;
  // 超级管理员 拥有所有权限
  if (type === "button" && roles?.includes("manager")) {
    return true;
  }

  const auths = type === "button" ? perms : roles;
  return typeof value === "string"
    ? auths!.includes(value)
    : value.some((perm) => auths!.includes(perm));
}
