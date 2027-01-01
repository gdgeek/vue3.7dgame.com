import axios, { type AxiosError } from "axios";
import { useDomainStoreHook } from "@/store/modules/domain";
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

// WordPress provides optional content. Its callers handle missing content locally.
service.interceptors.response.use(
  (response) => response,
  (error: AxiosError) => Promise.reject(error.response ?? error)
);

export default service;
