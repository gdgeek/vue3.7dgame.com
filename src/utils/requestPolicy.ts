import axios, { type AxiosRequestConfig, type AxiosError } from "axios";
import { parseHttpUrl } from "./requestUrl";
import {
  IAM_AUTHZ_SUBJECT_BINDING_PROBE_URL,
  shouldRunIamAuthzSubjectBindingProbe,
} from "@/composables/useIamAuthzSubjectBindingProbe";

interface ApiBases {
  api: string;
  authApi?: string;
  config_api?: string;
  wechatAuthApi?: string;
}

type RequestPolicy = "session" | "logout" | "public" | "blocked";

function apiRoot(base: string, pageOrigin: string) {
  const url = parseHttpUrl(base || "/", pageOrigin);
  if (!url || url.search || url.hash) return null;
  return url.origin + url.pathname.replace(/\/+$/, "") + "/v1/";
}

function isWechatLogin(path: string) {
  return path === "wechat/qrcode" || path === "wechat/refresh";
}

// Only the configured API namespaces may receive platform credentials.
// Resolve relative API bases against the page origin, never a document <base>.
export function createRequestPolicy(bases: ApiBases, page: Location) {
  const main = apiRoot(bases.api, page.origin);
  const auth = bases.authApi && apiRoot(bases.authApi, page.origin);
  const admin = bases.config_api && apiRoot(bases.config_api, page.origin);
  const wechat =
    bases.wechatAuthApi && apiRoot(bases.wechatAuthApi, page.origin);

  return (config: AxiosRequestConfig): RequestPolicy => {
    if (!config.url) return "blocked";
    let target: URL | null;
    try {
      // Follow Axios' URL joining rules without running a params serializer twice.
      const uri = axios.getUri({
        baseURL: config.baseURL ?? bases.api,
        url: config.url,
        allowAbsoluteUrls: config.allowAbsoluteUrls,
      });
      target = parseHttpUrl(uri, document.baseURI);
    } catch {
      return "blocked";
    }
    if (!target) return "blocked";

    const address = target.origin + target.pathname;
    if (main && address.startsWith(main)) {
      const path = address.slice(main.length).replace(/\/+$/, "");
      if (
        path === "auth/login" ||
        path === "auth/refresh" ||
        isWechatLogin(path)
      )
        return "public";
      return path === "auth/logout" ? "logout" : "session";
    }
    if (auth && address === auth + "user/update") return "session";
    if (admin && config.authScope === "plugin" && address.startsWith(admin))
      return "session";
    if (
      wechat &&
      address.startsWith(wechat) &&
      isWechatLogin(address.slice(wechat.length))
    )
      return "public";

    if (
      target.href === IAM_AUTHZ_SUBJECT_BINDING_PROBE_URL &&
      config.method?.toLowerCase() === "get" &&
      page.protocol === "https:" &&
      !page.port &&
      shouldRunIamAuthzSubjectBindingProbe({
        hostname: page.hostname,
        queryValue: config.params?.iamAuthzProbe,
      })
    )
      return "session";
    return "blocked";
  };
}

export function isCanceledRequest(error: unknown) {
  const failure = error as AxiosError | undefined;
  return (
    axios.isCancel(error) ||
    failure?.code === "ERR_CANCELED" ||
    failure?.name === "AbortError" ||
    failure?.config?.signal?.aborted
  );
}
