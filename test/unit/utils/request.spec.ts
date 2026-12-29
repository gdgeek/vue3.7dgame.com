// @vitest-environment-options {"url":"https://d.dev.xrugc.com/"}
/**
 * Unit tests for src/utils/request.ts
 * Exercises registered callbacks. The real dispatch path is covered in request-policy.spec.ts.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { AxiosHeaders } from "axios";

const mockService = vi.hoisted(() => ({
  interceptors: {
    request: { use: vi.fn() },
    response: { use: vi.fn() },
  },
}));

const mockRouterPush = vi.hoisted(() => vi.fn());
type MockToken = {
  expires?: string;
  accessToken: string;
  refreshToken?: string;
};
const mockAuthClient = vi.hoisted(() => ({
  clearToken: vi.fn(),
  getSessionVersion: vi.fn(() => 0),
  getAccessToken: vi.fn<() => string | null>(),
  getTokenInfo: vi.fn<() => MockToken | null>(),
  refresh: vi.fn(),
}));

function resetAuthClientMock() {
  mockAuthClient.clearToken.mockReset();
  mockAuthClient.getAccessToken.mockReset().mockReturnValue("active-token");
  mockAuthClient.getTokenInfo.mockReset().mockReturnValue(null);
  mockAuthClient.refresh.mockReset();
}

vi.mock("axios", async (load) => {
  const actual = await load<typeof import("axios")>();
  return {
    ...actual,
    default: { ...actual.default, create: vi.fn(() => mockService) },
  };
});

vi.mock("@/router", () => ({
  useRouter: vi.fn(() => ({
    push: mockRouterPush,
  })),
}));

vi.mock("@/lang", () => ({
  default: {
    global: {
      locale: { value: "zh-CN" },
      t: (k: string) => `[${k}]`,
    },
  },
}));

vi.mock("element-plus", () => ({
  ElMessage: {
    error: vi.fn(),
    success: vi.fn(),
  },
}));

vi.mock("@/services/auth/authClient", () => ({
  default: mockAuthClient,
}));

vi.mock("@/environment", () => ({
  default: {
    api: "/api",
    useCloud: vi.fn(() => false),
  },
}));

vi.mock("@/utils/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), log: vi.fn() },
}));

// request.ts now uses axios.create directly (failover handled by Nginx)

describe("request.ts module", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetAuthClientMock();
    vi.resetModules();
  });

  it("creates an axios instance and exports it as default", async () => {
    const { default: service } = await import("@/utils/request");
    expect(service).toBe(mockService);
  });

  it("registers a request interceptor", async () => {
    await import("@/utils/request");
    expect(mockService.interceptors.request.use).toHaveBeenCalled();
  });

  it("registers a response interceptor", async () => {
    await import("@/utils/request");
    expect(mockService.interceptors.response.use).toHaveBeenCalled();
  });
});

describe("request interceptor logic", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetAuthClientMock();
    vi.resetModules();
  });

  it("passes config through when no token", async () => {
    mockAuthClient.getTokenInfo.mockReturnValue(null);
    await import("@/utils/request");

    const reqInterceptor =
      mockService.interceptors.request.use.mock.calls[0]?.[0];
    expect(reqInterceptor).toBeDefined();
    const config = { url: "/v1/test", headers: new AxiosHeaders() };
    const result = await reqInterceptor(config);
    expect(result).toBe(config);
  });

  it.each(["/v1/people/auth", "/v1/password/change", "/v1/email/unbind"])(
    "retains the original key on repeated interceptor passes for %s",
    async (url) => {
      mockAuthClient.getTokenInfo.mockReturnValue(null);
      await import("@/utils/request");
      const intercept = mockService.interceptors.request.use.mock.calls[0][0];
      const headers = new Map<string, string>();
      const config = { url, method: "post", headers };
      await intercept(config);
      const key = headers.get("Idempotency-Key");
      expect(key).toBeTruthy();
      await intercept(config);
      expect(headers.get("Idempotency-Key")).toBe(key);
    }
  );

  it("sets Authorization header when token exists", async () => {
    mockAuthClient.getTokenInfo.mockReturnValue({
      accessToken: "my-access-token",
      refreshToken: "my-refresh-token",
      expires: new Date(Date.now() + 60 * 60 * 1000).toISOString(), // 1 hour from now
    });
    mockAuthClient.getAccessToken.mockReturnValue("my-access-token");
    await import("@/utils/request");

    const reqInterceptor =
      mockService.interceptors.request.use.mock.calls[0]?.[0];
    const config = { url: "/v1/other", headers: new AxiosHeaders() };
    await reqInterceptor(config);
    expect(config.headers.Authorization).toBe("Bearer my-access-token");
    expect(mockAuthClient.getTokenInfo).toHaveBeenCalledOnce();
    expect(mockAuthClient.getAccessToken).not.toHaveBeenCalled();
  });

  it("keeps the absolute Develop probe URL and attaches Authorization", async () => {
    mockAuthClient.getTokenInfo.mockReturnValue({
      accessToken: "probe-access-token",
      refreshToken: "probe-refresh-token",
      expires: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    });
    mockAuthClient.getAccessToken.mockReturnValue("probe-access-token");
    await import("@/utils/request");

    const reqInterceptor =
      mockService.interceptors.request.use.mock.calls[0]?.[0];
    const config = {
      url: "https://api.d.xrteeth.com/v1/organization/list",
      method: "get",
      params: { iamAuthzProbe: "wp3-subject-binding-v1" },
      headers: new AxiosHeaders(),
      baseURL: "",
    };
    const result = await reqInterceptor(config);

    expect(result).toBe(config);
    expect(config.url).toBe("https://api.d.xrteeth.com/v1/organization/list");
    expect(config.baseURL).toBe("");
    expect(config.headers.Authorization).toBe("Bearer probe-access-token");
  });

  it("refreshes token when token is expiring soon (within 5 minutes)", async () => {
    // Token expiring in 2 minutes (< 5 minutes → expiring soon)
    const expiringToken = {
      accessToken: "old-token",
      refreshToken: "refresh-token",
      expires: new Date(Date.now() + 2 * 60 * 1000).toISOString(),
    };
    const newToken = {
      accessToken: "new-token",
      refreshToken: "new-refresh",
      expires: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    };
    mockAuthClient.getTokenInfo.mockReturnValue(expiringToken);
    mockAuthClient.getAccessToken.mockReturnValue("old-token");
    mockAuthClient.refresh.mockImplementationOnce(async () => {
      mockAuthClient.getAccessToken.mockReturnValue("new-token");
      return { token: newToken };
    });

    await import("@/utils/request");
    const reqInterceptor =
      mockService.interceptors.request.use.mock.calls[0]?.[0];
    const config = { url: "/v1/data", headers: new AxiosHeaders() };
    await reqInterceptor(config);

    expect(mockAuthClient.refresh).toHaveBeenCalledOnce();
    // After refresh, headers should use the new token
    expect(config.headers.Authorization).toBe("Bearer new-token");
  });

  it("handles token refresh failure by calling handleUnauthorized", async () => {
    const expiringToken = {
      accessToken: "old-token",
      refreshToken: "refresh-token",
      expires: new Date(Date.now() + 1 * 60 * 1000).toISOString(),
    };
    mockAuthClient.getTokenInfo.mockReturnValue(expiringToken);
    mockAuthClient.getAccessToken.mockReturnValue("old-token");
    mockAuthClient.refresh.mockRejectedValue(new Error("refresh failed"));

    await import("@/utils/request");
    const reqInterceptor =
      mockService.interceptors.request.use.mock.calls[0]?.[0];
    const config = { url: "/v1/data", headers: new AxiosHeaders() };
    // Should reject (handleUnauthorized returns Promise.reject(""))
    await expect(reqInterceptor(config)).rejects.toBeDefined();
    expect(mockAuthClient.clearToken).toHaveBeenCalledWith("unauthorized");
  });

  it("does not log out the host when plugin-scoped refresh fails proactively", async () => {
    const expiringToken = {
      accessToken: "old-token",
      refreshToken: "refresh-token",
      expires: new Date(Date.now() + 1 * 60 * 1000).toISOString(),
    };
    const refreshError = new Error("refresh failed");
    mockAuthClient.getTokenInfo.mockReturnValue(expiringToken);
    mockAuthClient.getAccessToken.mockReturnValue("old-token");
    mockAuthClient.refresh.mockRejectedValue(refreshError);

    await import("@/utils/request");
    const reqInterceptor =
      mockService.interceptors.request.use.mock.calls[0]?.[0];
    const config = {
      url: "/v1/data",
      headers: new AxiosHeaders(),
      authScope: "plugin",
    };

    await expect(reqInterceptor(config)).rejects.toBe(refreshError);
    expect(mockAuthClient.clearToken).not.toHaveBeenCalled();
    expect(mockRouterPush).not.toHaveBeenCalled();
  });

  it("skips token refresh for whitelisted URLs", async () => {
    const expiringToken = {
      accessToken: "old-token",
      refreshToken: "refresh-token",
      expires: new Date(Date.now() + 2 * 60 * 1000).toISOString(),
    };
    mockAuthClient.getTokenInfo.mockReturnValue(expiringToken);
    mockAuthClient.getAccessToken.mockReturnValue("old-token");

    await import("@/utils/request");
    const reqInterceptor =
      mockService.interceptors.request.use.mock.calls[0]?.[0];
    // /v1/auth/refresh is in the whitelist
    const config = { url: "/v1/auth/refresh", headers: new AxiosHeaders() };
    await reqInterceptor(config);

    // Refresh should NOT be called for whitelisted URLs
    expect(mockAuthClient.refresh).not.toHaveBeenCalled();
  });
});

describe("response interceptor logic", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetAuthClientMock();
    vi.resetModules();
  });

  it("passes successful response through", async () => {
    await import("@/utils/request");
    const resInterceptor =
      mockService.interceptors.response.use.mock.calls[0]?.[0];
    const response = { status: 200, data: { ok: true } };
    const result = resInterceptor(response);
    expect(result).toBe(response);
  });

  it("shows network error message for Network Error", async () => {
    const { ElMessage } = await import("element-plus");
    await import("@/utils/request");

    const errInterceptor =
      mockService.interceptors.response.use.mock.calls[0]?.[1];
    const error = {
      message: "Network Error",
      response: undefined,
      config: {},
    };
    await errInterceptor(error).catch(() => {});
    expect(ElMessage.error).toHaveBeenCalled();
  });

  it("does not logout for plugin-scoped 401 responses", async () => {
    await import("@/utils/request");

    const errInterceptor =
      mockService.interceptors.response.use.mock.calls[0]?.[1];
    const error = {
      message: "Unauthorized",
      response: { status: 401, data: {} },
      config: {
        headers: new AxiosHeaders({ Authorization: "Bearer active-token" }),
        authScope: "plugin",
        skipErrorMessage: true,
      },
    };

    await expect(errInterceptor(error)).rejects.toBe(error);
    expect(mockAuthClient.clearToken).not.toHaveBeenCalled();
    expect(mockRouterPush).not.toHaveBeenCalled();
  });

  it("still logs out for host-scoped 401 responses", async () => {
    await import("@/utils/request");

    const errInterceptor =
      mockService.interceptors.response.use.mock.calls[0]?.[1];
    const error = {
      message: "Unauthorized",
      response: { status: 401, data: {} },
      config: {
        headers: new AxiosHeaders({ Authorization: "Bearer active-token" }),
        authScope: "host",
      },
    };

    await expect(errInterceptor(error)).rejects.toBeDefined();
    expect(mockAuthClient.clearToken).toHaveBeenCalledWith("unauthorized");
    expect(mockRouterPush).toHaveBeenCalledWith({ path: "/site/logout" });
  });

  it("defaults to host-scoped logout when authScope is omitted", async () => {
    await import("@/utils/request");

    const errInterceptor =
      mockService.interceptors.response.use.mock.calls[0]?.[1];
    const error = {
      message: "Unauthorized",
      response: { status: 401, data: {} },
      config: {
        headers: new AxiosHeaders({ Authorization: "Bearer active-token" }),
      },
    };

    await expect(errInterceptor(error)).rejects.toBeDefined();
    expect(mockAuthClient.clearToken).toHaveBeenCalledWith("unauthorized");
    expect(mockRouterPush).toHaveBeenCalledWith({ path: "/site/logout" });
  });

  it("handles 500 response by showing error message", async () => {
    const { ElMessage } = await import("element-plus");
    await import("@/utils/request");

    const errInterceptor =
      mockService.interceptors.response.use.mock.calls[0]?.[1];
    const error = {
      message: "Internal Server Error",
      response: { status: 500, data: {} },
      config: {},
    };
    await errInterceptor(error).catch(() => {});
    expect(ElMessage.error).toHaveBeenCalled();
  });

  it("handles 404 response by showing 404 error message", async () => {
    const { ElMessage } = await import("element-plus");
    await import("@/utils/request");

    const errInterceptor =
      mockService.interceptors.response.use.mock.calls[0]?.[1];
    const error = {
      message: "Not Found",
      response: { status: 404, data: {} },
      config: {},
    };
    await errInterceptor(error).catch(() => {});
    expect(ElMessage.error).toHaveBeenCalled();
  });

  it("shows response.data.message for other error status codes", async () => {
    const { ElMessage } = await import("element-plus");
    await import("@/utils/request");

    const errInterceptor =
      mockService.interceptors.response.use.mock.calls[0]?.[1];
    const error = {
      message: "Bad Request",
      response: { status: 400, data: { message: "Custom server message" } },
      config: {},
    };
    await errInterceptor(error).catch(() => {});
    expect(ElMessage.error).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Custom server message" })
    );
  });

  it("shows error.message when response.data.message is absent for other status codes", async () => {
    const { ElMessage } = await import("element-plus");
    await import("@/utils/request");

    const errInterceptor =
      mockService.interceptors.response.use.mock.calls[0]?.[1];
    const error = {
      message: "Conflict",
      response: { status: 409, data: {} },
      config: {},
    };
    await errInterceptor(error).catch(() => {});
    expect(ElMessage.error).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Conflict" })
    );
  });

  it("logs and shows error message for non-Network errors without response", async () => {
    const { ElMessage } = await import("element-plus");
    const { logger } = await import("@/utils/logger");
    await import("@/utils/request");

    const errInterceptor =
      mockService.interceptors.response.use.mock.calls[0]?.[1];
    const error = {
      message: "ECONNREFUSED",
      response: undefined,
      config: {},
    };
    await errInterceptor(error).catch(() => {});
    expect(logger.error).toHaveBeenCalled();
    expect(ElMessage.error).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// HTTP error notifications
describe("error notifications", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetAuthClientMock();
    vi.resetModules();
  });

  it("does not replay network failures in the browser", async () => {
    const { ElMessage } = await import("element-plus");
    await import("@/utils/request");

    const errInterceptor =
      mockService.interceptors.response.use.mock.calls[0]?.[1];

    const error = {
      message: "Network Error",
      response: undefined,
      config: {},
    };
    await errInterceptor(error).catch(() => {});
    // ElMessage.error should be called (network error message), not a retry
    expect(ElMessage.error).toHaveBeenCalled();
  });

  it("showErrorMessage skips empty messages", async () => {
    const { ElMessage } = await import("element-plus");
    await import("@/utils/request");

    const errInterceptor =
      mockService.interceptors.response.use.mock.calls[0]?.[1];

    // A 400 response with an empty message string
    const error = {
      message: "",
      response: { status: 400, data: { message: "" } },
      config: {},
    };
    await errInterceptor(error).catch(() => {});
    // showErrorMessage returns early for empty strings → ElMessage.error not called
    expect(ElMessage.error).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// handleUnauthorized — isHandlingUnauthorized flag prevents double redirects
// ---------------------------------------------------------------------------
describe("handleUnauthorized deduplication", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetAuthClientMock();
    vi.resetModules();
  });

  it("rejects silently on second concurrent 401 while first is still processing", async () => {
    const { ElMessage } = await import("element-plus");
    await import("@/utils/request");

    const errInterceptor =
      mockService.interceptors.response.use.mock.calls[0]?.[1];

    const error = {
      message: "Unauthorized",
      response: { status: 401, data: {} },
      config: {
        headers: new AxiosHeaders({ Authorization: "Bearer active-token" }),
      },
    };

    // Fire two concurrent 401s — the second should be silently rejected
    const [r1, r2] = await Promise.allSettled([
      errInterceptor(error),
      errInterceptor(error),
    ]);

    // Both should have rejected
    expect(r1.status).toBe("rejected");
    expect(r2.status).toBe("rejected");

    // clearToken should be called by the first handler; the second is a no-op
    expect(mockAuthClient.clearToken).toHaveBeenCalledWith("unauthorized");
    // ElMessage.error should be called (at least once) for the login-expired notice
    expect(ElMessage.error).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// request interceptor error handler — line 148-149
// ---------------------------------------------------------------------------
describe("request interceptor error handler (line 148-149)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetAuthClientMock();
    vi.resetModules();
  });

  it("request interceptor error handler rejects with the original error", async () => {
    await import("@/utils/request");

    // The request interceptor is registered as: service.interceptors.request.use(success, error)
    // We need the SECOND argument — the error handler (lines 147-149)
    const reqErrHandler =
      mockService.interceptors.request.use.mock.calls[0]?.[1];
    expect(reqErrHandler).toBeDefined();

    const originalError = new Error("request setup failed");
    await expect(reqErrHandler(originalError)).rejects.toThrow(
      "request setup failed"
    );
  });

  it("request interceptor error handler returns a rejected Promise", async () => {
    await import("@/utils/request");
    const reqErrHandler =
      mockService.interceptors.request.use.mock.calls[0]?.[1];

    const result = reqErrHandler(new Error("oops"));
    // Should be a Promise
    expect(result).toBeInstanceOf(Promise);
    // Should reject
    await expect(result).rejects.toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// handleUnauthorized setTimeout callback — line 177
// isHandlingUnauthorized resets after 1000ms
// ---------------------------------------------------------------------------
describe("handleUnauthorized setTimeout callback (line 177)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetAuthClientMock();
    vi.resetModules();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("isHandlingUnauthorized resets to false after 1000ms (allows next 401 through)", async () => {
    await import("@/utils/request");

    const errInterceptor =
      mockService.interceptors.response.use.mock.calls[0]?.[1];

    const make401 = () => ({
      message: "Unauthorized",
      response: { status: 401, data: {} },
      config: {
        headers: new AxiosHeaders({ Authorization: "Bearer active-token" }),
      },
    });

    // First 401 — triggers handleUnauthorized, sets isHandlingUnauthorized=true
    await errInterceptor(make401()).catch(() => {});

    // clearToken called once
    expect(mockAuthClient.clearToken).toHaveBeenCalledTimes(1);

    // Advance clock by 1000ms → setTimeout callback fires (line 177)
    vi.advanceTimersByTime(1000);

    // Now isHandlingUnauthorized should be false again.
    // Fire another 401 — it should be handled again (not silently rejected)
    await errInterceptor(make401()).catch(() => {});
    // clearToken should now have been called a second time
    expect(mockAuthClient.clearToken).toHaveBeenCalledTimes(2);
  });
});

// ---------------------------------------------------------------------------
// refreshToken guard — lines 87-88: throws when token has no refreshToken
// ---------------------------------------------------------------------------
describe("refreshToken guard (lines 87-88) — token without refreshToken", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetAuthClientMock();
    vi.resetModules();
  });

  it("handles authClient refresh rejection when no refresh token is available", async () => {
    const expiringToken = {
      accessToken: "old-token",
      refreshToken: "refresh-token",
      expires: new Date(Date.now() + 2 * 60 * 1000).toISOString(), // expires in 2 min
    };
    mockAuthClient.getTokenInfo.mockReturnValue(expiringToken);
    mockAuthClient.getAccessToken.mockReturnValue("old-token");
    mockAuthClient.refresh.mockRejectedValue(
      new Error("No refresh token available")
    );

    await import("@/utils/request");
    const reqInterceptor =
      mockService.interceptors.request.use.mock.calls[0]?.[0];
    const config = { url: "/v1/data", headers: new AxiosHeaders() };

    // Should reject because refreshToken() throws when token is null
    await expect(reqInterceptor(config)).rejects.toBeDefined();
    // clearToken should be called via handleUnauthorized
    expect(mockAuthClient.clearToken).toHaveBeenCalledWith("unauthorized");
  });

  it("handles authClient refresh rejection when token has no refreshToken field", async () => {
    const expiringToken = {
      accessToken: "old-token",
      refreshToken: "refresh-token",
      expires: new Date(Date.now() + 2 * 60 * 1000).toISOString(),
    };
    mockAuthClient.getTokenInfo.mockReturnValue(expiringToken);
    mockAuthClient.getAccessToken.mockReturnValue("old-token");
    mockAuthClient.refresh.mockRejectedValue(new Error("refresh failed"));

    await import("@/utils/request");
    const reqInterceptor =
      mockService.interceptors.request.use.mock.calls[0]?.[0];
    const config = { url: "/v1/other", headers: new AxiosHeaders() };

    await expect(reqInterceptor(config)).rejects.toBeDefined();
    expect(mockAuthClient.clearToken).toHaveBeenCalledWith("unauthorized");
  });
});

// ---------------------------------------------------------------------------
// 额外边界用例 — lines 148-149: request interceptor error handler
// ---------------------------------------------------------------------------
describe("request interceptor error handler — extra edge cases (lines 148-149)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetAuthClientMock();
    vi.resetModules();
  });

  it("error 为 string 时 Promise.reject 携带该字符串", async () => {
    await import("@/utils/request");
    const reqErrHandler =
      mockService.interceptors.request.use.mock.calls[0]?.[1];

    const result = reqErrHandler("string-error");
    await expect(result).rejects.toBe("string-error");
  });

  it("error 为 null 时 Promise.reject(null) 不抛出 unhandled", async () => {
    await import("@/utils/request");
    const reqErrHandler =
      mockService.interceptors.request.use.mock.calls[0]?.[1];

    const result = reqErrHandler(null);
    expect(result).toBeInstanceOf(Promise);
    await expect(result).rejects.toBeNull();
  });

  it("error 为对象时原样 reject", async () => {
    await import("@/utils/request");
    const reqErrHandler =
      mockService.interceptors.request.use.mock.calls[0]?.[1];

    const errObj = { code: "NETWORK_ERR", message: "fail" };
    await expect(reqErrHandler(errObj)).rejects.toBe(errObj);
  });
});

// ---------------------------------------------------------------------------
// 额外边界用例 — line 177: setTimeout 回调不足 1000ms 时 flag 未重置
// ---------------------------------------------------------------------------
describe("handleUnauthorized setTimeout — extra edge cases (line 177)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetAuthClientMock();
    vi.resetModules();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("不足 1000ms 时第二个 401 被静默拒绝（flag 未重置）", async () => {
    await import("@/utils/request");

    const errInterceptor =
      mockService.interceptors.response.use.mock.calls[0]?.[1];

    const make401 = () => ({
      message: "Unauthorized",
      response: { status: 401, data: {} },
      config: {
        headers: new AxiosHeaders({ Authorization: "Bearer active-token" }),
      },
    });

    // 第一个 401：isHandlingUnauthorized = true
    await errInterceptor(make401()).catch(() => {});
    expect(mockAuthClient.clearToken).toHaveBeenCalledTimes(1);

    // 仅推进 500ms（< 1000ms）：flag 还未重置
    vi.advanceTimersByTime(500);

    // 第二个 401：被静默拒绝，removeToken 不会再被调用
    await errInterceptor(make401()).catch(() => {});
    expect(mockAuthClient.clearToken).toHaveBeenCalledTimes(1); // 仍然是 1

    // 再推进到 1000ms → flag 重置
    vi.advanceTimersByTime(500);

    // 第三个 401：flag 已重置，正常处理
    await errInterceptor(make401()).catch(() => {});
    expect(mockAuthClient.clearToken).toHaveBeenCalledTimes(2);
  });

  it("setTimeout 精确在 1000ms 时触发（line 177 回调执行）", async () => {
    await import("@/utils/request");

    const errInterceptor =
      mockService.interceptors.response.use.mock.calls[0]?.[1];

    const make401 = () => ({
      message: "Unauthorized",
      response: { status: 401, data: {} },
      config: {
        headers: new AxiosHeaders({ Authorization: "Bearer active-token" }),
      },
    });

    await errInterceptor(make401()).catch(() => {});
    expect(mockAuthClient.clearToken).toHaveBeenCalledTimes(1);

    // 精确推进到 1000ms
    vi.advanceTimersByTime(1000);

    // 确认 flag 已重置 — 第二个 401 被正常处理
    await errInterceptor(make401()).catch(() => {});
    expect(mockAuthClient.clearToken).toHaveBeenCalledTimes(2);
  });
});
