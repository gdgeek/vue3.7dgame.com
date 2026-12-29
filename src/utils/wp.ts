import axios, { type AxiosError } from "axios";
import { ElMessage } from "element-plus";
import { useDomainStoreHook } from "@/store/modules/domain";
import i18n from "@/lang";
import { isCanceledRequest } from "./requestPolicy";
import { parseHttpUrl } from "./requestUrl";

const service = axios.create({
  baseURL: import.meta.env.DEV
    ? import.meta.env.VITE_APP_DOC_API || ""
    : "/api-doc",
  timeout: 50000,
});

service.interceptors.request.use(
  (config) => {
    // 公开文档不使用平台登录态，也不继承 Axios 全局默认认证头。
    config.headers?.delete("Authorization");
    config.auth = undefined;
    config.withCredentials = false;
    config.withXSRFToken = false;

    try {
      const blog = useDomainStoreHook().blog;
      if (blog) {
        const url = parseHttpUrl(blog, window.location.origin);
        if (url && !url.search && !url.hash) {
          config.baseURL = `${url.href.replace(/\/+$/, "")}/wp-json/wp/v2/`;
        }
      }
    } catch {
      // store 未初始化时使用默认文档地址
    }
    return config;
  },
  (error) => Promise.reject(error)
);

service.interceptors.response.use(
  (response) => response,
  (error: AxiosError<{ message?: unknown }>) => {
    if (isCanceledRequest(error)) return Promise.reject(error);
    const { response } = error;
    // 文档站点独立认证。其 401 不代表平台会话已失效。
    if (!error.config?.skipErrorMessage && response?.status !== 401) {
      let message = error.message;
      if (!response) {
        message = i18n.global.t("request.networkError");
      } else if (response.status >= 500) {
        message = i18n.global.t("request.serverError");
      } else if (typeof response.data?.message === "string") {
        message = response.data.message;
      }
      if (message) ElMessage.error({ message, duration: 5000 });
    }
    return Promise.reject(response ?? error);
  }
);

export default service;
