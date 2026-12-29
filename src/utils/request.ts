import axios, { type AxiosError, type InternalAxiosRequestConfig } from "axios";
import { v4 as uuidv4 } from "uuid";
import { ElMessage } from "element-plus";
import { publicationWarning } from "@/api/v1/publication-warning";
import env from "@/environment";
import i18n from "@/lang";
import { useRouter } from "@/router";
import authClient from "@/services/auth/authClient";
import { logger } from "@/utils/logger";
import { createRequestPolicy, isCanceledRequest } from "./requestPolicy";

const requestPolicy = createRequestPolicy(env, window.location);
const refreshAheadMs = 5 * 60 * 1000;

const service = axios.create({
  baseURL: env.api,
  timeout: 50000,
  headers: { "Content-Type": "application/json;charset=utf-8" },
});

function showErrorMessage(message: string) {
  if (message) ElMessage.error({ message, duration: 5000 });
}

let isHandlingUnauthorized = false;
const handledRefreshErrors = new WeakSet<object>();
// 关联实际发出的请求，不把版本号写入请求头或请求体。
const requestSessions = new WeakMap<InternalAxiosRequestConfig, number>();

function assertCurrentSession(version: number) {
  if (authClient.getSessionVersion() !== version) {
    throw new axios.CanceledError("Session changed during refresh");
  }
}

function handleUnauthorized(error: unknown) {
  if (!isHandlingUnauthorized) {
    isHandlingUnauthorized = true;
    showErrorMessage(i18n.global.t("request.loginExpired"));
    authClient.clearToken("unauthorized");
    useRouter().push({ path: "/site/logout" });
    setTimeout(() => {
      isHandlingUnauthorized = false;
    }, 1000);
  }
  return Promise.reject(error);
}

service.interceptors.request.use(
  async (config: InternalAxiosRequestConfig) => {
    // Axios dispatch rejects aborted signals. Avoid starting a shared refresh for them.
    if (config.signal?.aborted) return config;
    const policy = requestPolicy(config);
    if (policy === "blocked") {
      throw new Error("Unsupported API destination");
    }
    config.auth = undefined;
    config.headers.delete("Authorization");
    if (policy === "public") return config;

    if (
      /^(post|put|patch|delete)$/i.test(config.method ?? "") &&
      /^\/v1\/(user|people|password|email|wechat|plugin-user|organization)(\/|\?|$)/.test(
        config.url ?? ""
      ) &&
      !config.headers.has("Idempotency-Key")
    ) {
      config.headers.set("Idempotency-Key", uuidv4());
    }

    const token = authClient.getTokenInfo();
    if (!token) return config;
    const version = authClient.getSessionVersion();
    // getTokenInfo 已经读取过加密存储，普通请求不必再读取一次。
    let accessToken: string | null = token.accessToken || token.token || null;
    if (
      policy === "session" &&
      token.expires &&
      Date.parse(token.expires) - Date.now() < refreshAheadMs
    ) {
      try {
        await authClient.refresh();
      } catch (error) {
        if (config.signal?.aborted) return config;
        if (isCanceledRequest(error)) throw error;
        assertCurrentSession(version);
        const failure = error as AxiosError | undefined;
        const detached =
          config.authScope === "plugin" ||
          authClient.getAccessToken() !== accessToken;
        // 网络中断、限流和服务暂不可用都不能证明登录态失效。
        const rejected =
          !failure?.isAxiosError ||
          [400, 401, 403].includes(failure.response?.status ?? 0);
        // Axios 还会将请求拦截器的拒绝传给响应拦截器，避免重复提示或跨会话处理。
        if (
          error &&
          typeof error === "object" &&
          (rejected || detached || config.skipErrorMessage)
        ) {
          handledRefreshErrors.add(error);
        }
        if (detached || !rejected) throw error;
        return handleUnauthorized(error);
      }
      // 不允许旧会话发起的请求改用新会话的令牌发送。
      assertCurrentSession(version);
      accessToken = authClient.getAccessToken();
    }

    if (accessToken) {
      requestSessions.set(config, version);
      config.headers.set("Authorization", `Bearer ${accessToken}`);
    }
    return config;
  },
  (error) => Promise.reject(error)
);

service.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (
      !error ||
      isCanceledRequest(error) ||
      (typeof error === "object" && handledRefreshErrors.has(error))
    ) {
      return Promise.reject(error);
    }
    const { config, response, message } = error as AxiosError;
    const silent = config?.skipErrorMessage;

    if (response?.status === 401) {
      // 不让插件、公开接口或旧会话迟到的响应清除当前会话。
      const version = config && requestSessions.get(config);
      if (
        config?.authScope === "plugin" ||
        (version !== undefined && version !== authClient.getSessionVersion())
      ) {
        return Promise.reject(error);
      }
      const activeToken = authClient.getAccessToken();
      if (
        !activeToken ||
        config?.headers?.get("Authorization") !== `Bearer ${activeToken}`
      ) {
        return Promise.reject(error);
      }
      return handleUnauthorized(error);
    }

    if (!response) {
      if (!silent) {
        if (message !== "Network Error") {
          logger.error(i18n.global.t("request.unknownError"));
        }
        showErrorMessage(i18n.global.t("request.networkError"));
      }
    } else if (response.status >= 500) {
      // Axios response.config 包含完整请求头和请求体，日志仅记录 HTTP 状态。
      const serverError = i18n.global.t("request.serverError");
      logger.error(serverError, { status: response.status });
      if (!silent) showErrorMessage(serverError);
    } else if (!silent && !publicationWarning(error)) {
      if (response.status === 404) {
        showErrorMessage(i18n.global.t("request.error404"));
      } else {
        const data = response.data as { message?: unknown } | undefined;
        showErrorMessage(
          typeof data?.message === "string" && data.message
            ? data.message
            : message
        );
      }
    }
    return Promise.reject(error);
  }
);

export default service;
