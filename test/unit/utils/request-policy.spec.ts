import {
  AxiosError,
  type AxiosAdapter,
  type InternalAxiosRequestConfig,
} from "axios";
import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "@/utils/request";
import { createRequestPolicy } from "@/utils/requestPolicy";
import {
  IAM_AUTHZ_SUBJECT_BINDING_PROBE_URL,
  IAM_AUTHZ_SUBJECT_BINDING_PROBE_QUERY,
} from "@/composables/useIamAuthzSubjectBindingProbe";

const mocks = vi.hoisted(() => ({
  auth: {
    getAccessToken: vi.fn(() => "current"),
    getSessionVersion: vi.fn(() => 0),
    getTokenInfo: vi.fn(() => ({
      expires: "2020-01-01T00:00:00Z",
      accessToken: "current",
    })),
    refresh: vi.fn(),
    clearToken: vi.fn(),
  },
  push: vi.fn(),
  toast: vi.fn(),
  log: vi.fn(),
}));

vi.mock("@/services/auth/authClient", () => ({ default: mocks.auth }));
vi.mock("@/router", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@/lang", () => ({ default: { global: { t: (key: string) => key } } }));
vi.mock("@/utils/logger", () => ({ logger: { error: mocks.log } }));
vi.mock("element-plus", () => ({ ElMessage: { error: mocks.toast } }));
vi.mock("@/environment", () => ({
  default: {
    api: "/api",
    config_api: "/api-config/api",
    authApi: "/api-auth",
    wechatAuthApi: "https://login.example.test",
  },
}));

// Exercise Axios' real config merge + interceptor + dispatch. Nothing goes over the network.
const adapter = vi.fn<AxiosAdapter>(async (config) => ({
  config,
  data: null,
  status: 200,
  statusText: "OK",
  headers: {},
}));

function httpError(config: InternalAxiosRequestConfig, status: number) {
  return new AxiosError("HTTP", undefined, config, undefined, {
    config,
    status,
    statusText: "failed",
    headers: {},
    data: { message: "private server detail" },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  request.defaults.adapter = adapter;
  mocks.auth.getAccessToken.mockReturnValue("current");
  mocks.auth.getSessionVersion.mockReturnValue(0);
  mocks.auth.refresh.mockResolvedValue(undefined);
});

describe("platform request boundary", () => {
  it.each([
    "https://another.example.test/v1/resources",
    "//another.example.test/v1/resources",
    "/v1/../../public",
    "https://user@another.example.test/v1/resources",
    "https://[",
  ])("does not read credentials or dispatch requests to %s", async (url) => {
    await expect(request.get(url)).rejects.toThrow(
      "Unsupported API destination"
    );
    expect(mocks.auth.getTokenInfo).not.toHaveBeenCalled();
    expect(mocks.auth.refresh).not.toHaveBeenCalled();
    expect(adapter).not.toHaveBeenCalled();
    expect(JSON.stringify(mocks.log.mock.calls)).not.toContain(url);
  });

  it("requires the configured API namespace, including for an overridden base URL", async () => {
    await expect(
      request.get("/v1/upload/file", { baseURL: "https://other.example.test" })
    ).rejects.toThrow();
    await expect(
      request.get("/api-config/api/v1/plugin/list", { baseURL: "" })
    ).rejects.toThrow();
    await expect(
      request.get("/api-shadow/v1/users", { baseURL: "" })
    ).rejects.toThrow();
    expect(adapter).not.toHaveBeenCalled();
  });

  it.each([
    { url: "/v1/plugin/verify-token", authScope: "host" as const },
    {
      url: "/api-config/api/v1/plugin/list",
      authScope: "plugin" as const,
      baseURL: "",
    },
    { url: "/v1/user/update", baseURL: "/api-auth", method: "put" },
    { url: "/v1/verses?name=/v1/auth/login" },
    { url: "/v1/auth/login-history" },
  ])("refreshes protected requests by resolved path $url", async (options) => {
    mocks.auth.refresh.mockImplementationOnce(async () => {
      mocks.auth.getAccessToken.mockReturnValue("refreshed");
    });
    const { config } = await request(options);
    expect(mocks.auth.refresh).toHaveBeenCalledOnce();
    expect(config.headers.get("Authorization")).toBe("Bearer refreshed");
  });

  it("does not alter form data, multipart headers or serialize query parameters during checks", async () => {
    const data = new FormData();
    data.append("name", "example");
    const serialize = vi.fn(() => "page=1");
    const { config } = await request.post("/v1/upload/file", data, {
      headers: { "Content-Type": "multipart/form-data" },
      params: { page: 1 },
      paramsSerializer: { serialize },
    });
    expect(config.data).toBe(data);
    expect(config.headers.get("Content-Type")).toBe("multipart/form-data");
    expect(config.headers.get("Authorization")).toBe("Bearer current");
    expect(serialize).not.toHaveBeenCalled();
  });

  it.each([
    { url: "/v1/wechat/qrcode", baseURL: "https://login.example.test" },
    {
      url: "/v1/wechat/refresh?token=example",
      baseURL: "https://login.example.test",
    },
    { url: "/v1/auth/login" },
    { url: "/v1/auth/refresh?lang=zh-CN" },
  ])("keeps platform credentials out of $url", async (options) => {
    const { config } = await request({
      ...options,
      headers: { authorization: "Bearer previous" },
    });
    expect(config.headers.has("Authorization")).toBe(false);
    expect(mocks.auth.getTokenInfo).not.toHaveBeenCalled();
    expect(mocks.auth.refresh).not.toHaveBeenCalled();
  });

  it("retains logout authentication without trying to refresh", async () => {
    const { config } = await request.post("/v1/auth/logout");
    expect(config.headers.get("Authorization")).toBe("Bearer current");
    expect(mocks.auth.refresh).not.toHaveBeenCalled();
  });

  it("supports local API and white-label paths while pinning origins, ports and directories", () => {
    const check = createRequestPolicy(
      {
        api: "http://localhost:8081/",
        authApi: "https://identity.example.test/auth",
      },
      window.location
    );
    expect(check({ url: "v1/files" })).toBe("session");
    expect(check({ url: "http://localhost:8081/v1/resource" })).toBe("session");
    expect(check({ url: "http://localhost:8082/v1/resource" })).toBe("blocked");
    expect(
      check({ url: "https://identity.example.test/auth/v1/user/update" })
    ).toBe("session");
    expect(
      check({ url: "https://identity.example.test/auth/v1/user/info" })
    ).toBe("blocked");
    expect(
      createRequestPolicy(
        { api: "" },
        window.location
      )({ url: "/v1/user/info" })
    ).toBe("session");
  });

  it("does not enable the dedicated Develop probe on another site's session", () => {
    const check = createRequestPolicy({ api: "/api" }, window.location);
    expect(
      check({
        url: IAM_AUTHZ_SUBJECT_BINDING_PROBE_URL,
        baseURL: "",
        method: "get",
        params: { iamAuthzProbe: IAM_AUTHZ_SUBJECT_BINDING_PROBE_QUERY },
      })
    ).toBe("blocked");
  });
});

describe("request cancellation, error handling and session isolation", () => {
  it.each(["success", "failure"])(
    "cancels the old request on refresh %s after a session change",
    async (outcome) => {
      mocks.auth.refresh.mockImplementationOnce(async () => {
        mocks.auth.getSessionVersion.mockReturnValue(1);
        // A fresh login can even return the same token text.
        if (outcome === "failure") throw new Error("refresh rejected");
        mocks.auth.getAccessToken.mockReturnValue("new-session");
      });

      await expect(
        request.post("/v1/files", { name: "old-session" })
      ).rejects.toMatchObject({ code: "ERR_CANCELED" });
      expect(mocks.auth.getAccessToken).not.toHaveBeenCalled();
      expect(mocks.auth.clearToken).not.toHaveBeenCalled();
      expect(mocks.push).not.toHaveBeenCalled();
      expect(mocks.toast).not.toHaveBeenCalled();
      expect(mocks.log).not.toHaveBeenCalled();
      expect(adapter).not.toHaveBeenCalled();
    }
  );

  it("silently aborts canceled reads before starting a refresh", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      request.get("/v1/files", { signal: controller.signal })
    ).rejects.toMatchObject({ code: "ERR_CANCELED" });
    expect(mocks.auth.refresh).not.toHaveBeenCalled();
    expect(adapter).not.toHaveBeenCalled();
    expect(mocks.toast).not.toHaveBeenCalled();
    expect(mocks.log).not.toHaveBeenCalled();
  });

  it("does not log out or report errors if a read is canceled while waiting for refresh", async () => {
    const controller = new AbortController();
    mocks.auth.refresh.mockImplementationOnce(async () => {
      controller.abort();
      throw new Error("refresh failed");
    });
    await expect(
      request.get("/v1/files", { signal: controller.signal })
    ).rejects.toMatchObject({ code: "ERR_CANCELED" });
    expect(mocks.auth.clearToken).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
    expect(mocks.toast).not.toHaveBeenCalled();
    expect(mocks.log).not.toHaveBeenCalled();
    expect(adapter).not.toHaveBeenCalled();
  });

  it("does not show aliases of AbortError or ERR_CANCELED", async () => {
    for (const error of [
      new DOMException("aborted", "AbortError"),
      new AxiosError("canceled", "ERR_CANCELED"),
    ]) {
      adapter.mockRejectedValueOnce(error);
      await expect(request.get("/v1/files")).rejects.toBe(error);
    }
    expect(mocks.toast).not.toHaveBeenCalled();
    expect(mocks.log).not.toHaveBeenCalled();
  });

  it("rejects stale 401 responses without clearing the new token", async () => {
    adapter.mockImplementationOnce(async (config) => {
      mocks.auth.getAccessToken.mockReturnValue("new-session");
      throw httpError(config, 401);
    });
    await expect(request.get("/v1/user/info")).rejects.toMatchObject({
      response: { status: 401 },
    });
    expect(mocks.auth.clearToken).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("ignores an old 401 even if the new login reuses the same token", async () => {
    mocks.auth.getTokenInfo.mockReturnValueOnce({
      accessToken: "current",
      expires: new Date(Date.now() + 3600_000).toISOString(),
    });
    adapter.mockImplementationOnce(async (config) => {
      mocks.auth.getSessionVersion.mockReturnValue(1);
      throw httpError(config, 401);
    });
    await expect(request.get("/v1/user/info")).rejects.toMatchObject({
      response: { status: 401 },
    });
    expect(mocks.auth.refresh).not.toHaveBeenCalled();
    expect(mocks.auth.clearToken).not.toHaveBeenCalled();
    expect(mocks.toast).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("treats refresh network failures as transport errors", async () => {
    const error = new AxiosError("Network Error", "ERR_NETWORK");
    mocks.auth.refresh.mockRejectedValueOnce(error);
    await expect(request.get("/v1/user/info")).rejects.toBe(error);
    expect(mocks.auth.clearToken).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
    expect(adapter).not.toHaveBeenCalled();
  });

  it.each([429, 503])(
    "keeps the session after refresh status %i",
    async (status) => {
      const error = Object.assign(new AxiosError("temporary"), {
        response: { status },
      });
      mocks.auth.refresh.mockRejectedValueOnce(error);
      await expect(
        request.get("/v1/user/info", { skipErrorMessage: true })
      ).rejects.toBe(error);
      expect(mocks.auth.clearToken).not.toHaveBeenCalled();
      expect(mocks.push).not.toHaveBeenCalled();
      expect(mocks.toast).not.toHaveBeenCalled();
      expect(adapter).not.toHaveBeenCalled();
    }
  );

  it("does not resend an inherited authorization header on a public 401", async () => {
    adapter.mockImplementationOnce(async (config) => {
      throw httpError(config, 401);
    });
    await expect(
      request.get("/v1/wechat/qrcode", {
        baseURL: "https://login.example.test",
        headers: { Authorization: "Bearer current" },
      })
    ).rejects.toMatchObject({ response: { status: 401 } });
    expect(mocks.auth.clearToken).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("propagates a shared refresh rejection once without a second transport notification", async () => {
    const error = new Error("No refresh token available");
    mocks.auth.refresh.mockRejectedValueOnce(error);
    await expect(request.get("/v1/user/info")).rejects.toBe(error);
    expect(mocks.auth.clearToken).toHaveBeenCalledOnce();
    expect(mocks.push).toHaveBeenCalledOnce();
    expect(mocks.toast.mock.calls).toEqual([
      [{ message: "request.loginExpired", duration: 5000 }],
    ]);
    expect(mocks.log).not.toHaveBeenCalled();
  });

  it("logs only the status of server errors, never the request config, query or response body", async () => {
    adapter.mockImplementationOnce(async (config) => {
      throw httpError(config, 503);
    });
    await expect(
      request.post("/v1/files?token=example", { privateData: "example" })
    ).rejects.toMatchObject({ response: { status: 503 } });
    expect(mocks.log.mock.calls).toEqual([
      ["request.serverError", { status: 503 }],
    ]);
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({ message: "request.serverError" })
    );
  });
});
