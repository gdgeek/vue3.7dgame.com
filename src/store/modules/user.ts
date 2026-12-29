import { logger } from "@/utils/logger";
import { onScopeDispose, ref } from "vue";
import { store } from "@/store";
import { LoginData } from "@/api/auth/model";
import { UserInfoType } from "@/api/user/model";
import { login as wechatLogin } from "@/api/v1/wechat";
import type { WechatLoginRequest } from "@/api/v1/types/wechat";
import { putUserData } from "@/api/v1/user";
import { homeProfile } from "@/services/auth/homeProfile";
import authClient from "@/services/auth/authClient";
import { normalizeLoginError } from "@/services/auth/loginError";
import { signalSensitiveRuntimeActivity } from "@/services/security/sensitiveRuntimeActivity";
import { revokeWebMcpDevIdentity } from "@/services/webmcp/dev-feature";

export const useUserStore = defineStore(
  "user",
  () => {
    const userInfo = ref<UserInfoType | null>(null);
    let readVersion = 0;
    let writeVersion = 0;
    type ProfileRead = { token: string | null; controller: AbortController };
    let pendingRead:
      | {
          owner: ProfileRead;
          promise: Promise<UserInfoType | undefined>;
        }
      | undefined;

    const invalidateReads = () => {
      readVersion++;
      pendingRead?.owner.controller.abort();
      pendingRead = undefined;
    };
    const unsubscribe = authClient.onTokenChanged((_token, { reason }) => {
      if (reason === "refresh") return;
      invalidateReads();
      writeVersion++;
      // The route guard must not authorize a new account from the old cache.
      userInfo.value = null;
    });
    onScopeDispose(() => {
      unsubscribe();
      invalidateReads();
      writeVersion++;
    });

    async function loginByWechat(data: WechatLoginRequest) {
      signalSensitiveRuntimeActivity();
      const assertCurrent = authClient.beginSignIn();
      const response = await wechatLogin(data);
      assertCurrent();
      if (!response.data.success) {
        throw new Error("Login failed, please try again later.");
      }
      const token = response.data.token;

      if (token) {
        authClient.acceptToken(token, "wechat");
      } else {
        throw new Error("The login response is missing the access_token");
      }
      return true;
    }
    const RoleEnum: {
      Root: string;
      Admin: string;
      Manager: string;
      User: string;
      None: null;
    } = {
      Root: "root",
      Admin: "admin",
      Manager: "manager",
      User: "user",
      None: null,
    };
    function getRoleLevel(role: string | null) {
      switch (role) {
        case RoleEnum.Root:
          return 4;
        case RoleEnum.Admin:
          return 3;
        case RoleEnum.Manager:
          return 2;
        case RoleEnum.User:
          return 1;
        default:
          return 0;
      }
    }
    function isUserPermissionGreater(role: string) {
      const currentRole = getRole();

      const currentLevel = getRoleLevel(currentRole);
      const targetLevel = getRoleLevel(role);
      return currentLevel >= targetLevel;
    }

    function getRole() {
      const roles = userInfo.value?.roles;
      if (roles && roles.length > 0) {
        if (roles.find((element) => element === RoleEnum.Root) != undefined) {
          return RoleEnum.Root;
        }
        if (roles.find((element) => element === RoleEnum.Admin) != undefined) {
          return RoleEnum.Admin;
        }
        if (
          roles.find((element) => element === RoleEnum.Manager) != undefined
        ) {
          return RoleEnum.Manager;
        }
        if (roles.find((element) => element === RoleEnum.User) != undefined) {
          return RoleEnum.User;
        }
      }
      return RoleEnum.None;
    }
    /**
     * 登录
     *
     * @param {LoginData}
     * @returns
     */
    async function login(loginData: LoginData) {
      try {
        signalSensitiveRuntimeActivity();
        const response = await authClient.login(loginData);
        if (!response.success) {
          // Extract error message from API response
          const errorData = response as unknown as { message?: string };
          const errorMessage =
            errorData.message || "Login failed, please try again later.";
          throw new Error(errorMessage);
        }
        const token = response.token;

        if (!token) {
          throw new Error("The login response is missing the access_token");
        }
        return true;
      } catch (error) {
        throw normalizeLoginError(error);
      }
    }

    // Token 刷新由 src/utils/request.ts 拦截器按需触发，无需在此维护定时器
    function applyProfile(user: UserInfoType) {
      if (!Array.isArray(user?.roles)) {
        logger.error("getUserInfo: roles must be a non-null array!");
        return;
      }
      signalSensitiveRuntimeActivity();
      userInfo.value = { ...user, perms: user.perms ?? [] };
      return userInfo.value;
    }

    /** 更新用户信息并同步到服务端。 */
    const setUserInfo = async (data: unknown) => {
      const version = ++writeVersion;
      try {
        signalSensitiveRuntimeActivity();
        const response = await putUserData(data);
        if (version !== writeVersion) return;
        if (!response.data || !response.data.success) {
          logger.error("Verification failed, please Login again.");
          return;
        }
        invalidateReads();
        return applyProfile(response.data.data);
      } catch (error) {
        if (version !== writeVersion) return;
        logger.error("Failed to update user information");
        throw error instanceof Error
          ? error
          : new Error("Error fetching user info");
      }
    };

    const loadUserInfo = async (
      version: number,
      owner: ProfileRead,
      source?: "startup"
    ) => {
      try {
        signalSensitiveRuntimeActivity();
        const read =
          source === "startup" ? homeProfile.read : authClient.getCurrentUser;
        const response = await read(owner.controller.signal, (token) => {
          owner.token = token;
        });
        if (version !== readVersion) return;
        if (!response || !response.success) {
          logger.error("Verification failed, please Login again.");
          return;
        }
        return applyProfile(response.data);
      } catch (error) {
        // A late 401 must not expire the new account or its rotated token.
        if (
          version !== readVersion ||
          owner.token !== authClient.getAccessToken()
        )
          return;
        logger.error("Error fetching user info");
        throw error instanceof Error
          ? error
          : new Error("Error fetching user info");
      }
    };

    /** 启动和路由守卫只共享同一凭据下尚未完成的读取。 */
    const getUserInfo = (source?: "startup") => {
      const token = authClient.getAccessToken();
      if (pendingRead && pendingRead.owner.token === token)
        return pendingRead.promise;
      const version = ++readVersion;
      pendingRead?.owner.controller.abort();
      const owner = { token, controller: new AbortController() };
      const promise = loadUserInfo(version, owner, source).finally(() => {
        if (version === readVersion) pendingRead = undefined;
      });
      pendingRead = { owner, promise };
      return promise;
    };

    /** 注销登录，清除 Token 和用户数据。 */
    const logout = async () => {
      revokeWebMcpDevIdentity();
      signalSensitiveRuntimeActivity();
      // authClient clears the local token synchronously. Reset the UI before
      // waiting for the server so this logout cannot overwrite a later login.
      const revoke = authClient.logout();
      invalidateReads();
      writeVersion++;
      signalSensitiveRuntimeActivity();
      userInfo.value = {
        id: 0,
        userData: {
          username: "",
          nickname: null,
          emailBind: false,
          email: null,
        },
        userInfo: {
          info: {
            sex: "",
            industry: "",
            selectedOptions: [],
            textarea: "",
          },
          gold: 0,
          points: 0,
          avatar: {
            id: 0,
            md5: "",
            type: "",
            url: "",
            filename: "",
            size: 0,
            key: "",
          },
        },
        roles: [],
        perms: [],
        organizations: [],
      };

      try {
        await revoke;
      } catch (error) {
        logger.error("Backend logout failed");
        throw error instanceof Error
          ? error
          : new Error("Backend logout failed");
      }
    };

    return {
      userInfo,
      login,
      loginByWechat,
      getUserInfo,
      setUserInfo,
      logout,

      getRole,
      isUserPermissionGreater,
      RoleEnum,
    };
  },
  {
    persist: false,
  }
);

// 非setup
export function useUserStoreHook() {
  return useUserStore(store);
}
