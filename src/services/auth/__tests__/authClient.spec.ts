import { describe, expect, it, vi } from "vitest";

import type { TokenInfo } from "@/api/v1/types/auth";
import { subscribeSensitiveRuntimeActivity } from "@/services/security/sensitiveRuntimeActivity";
import { createAuthClient } from "../authClient";

function createToken(value: Partial<TokenInfo> = {}): TokenInfo {
  return {
    token: value.token ?? value.accessToken ?? "access-token",
    accessToken: value.accessToken ?? value.token ?? "access-token",
    refreshToken: value.refreshToken ?? "refresh-token",
    expires:
      value.expires ?? new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    tokenType: value.tokenType,
  };
}

function createTokenStore(initialToken: TokenInfo | null = null) {
  let token = initialToken;

  return {
    getToken: vi.fn(() => token),
    hasToken: vi.fn(() => token !== null),
    removeToken: vi.fn(() => {
      token = null;
    }),
    setToken: vi.fn((nextToken: TokenInfo) => {
      token = nextToken;
    }),
  };
}

describe("authClient", () => {
  it("signals synchronously before auth network and token-store side effects", async () => {
    const token = createToken({ accessToken: "fence-test-token" });
    const refreshed = createToken({ accessToken: "fence-refreshed-token" });
    const tokenStore = createTokenStore(token);
    const http = {
      get: vi.fn().mockResolvedValue({ data: { success: true } }),
      post: vi.fn(async (url: string) => {
        if (url === "/v1/auth/refresh") return { data: { token: refreshed } };
        return { data: { success: true } };
      }),
    };
    const client = createAuthClient({ http, tokenStore, provider: "legacy" });
    const activity = vi.fn();
    const unsubscribe = subscribeSensitiveRuntimeActivity(activity);

    try {
      await client.login({ username: "test-user", password: "test-pass" });
      expect(activity.mock.invocationCallOrder[0]).toBeLessThan(
        http.post.mock.invocationCallOrder[0]
      );

      activity.mockClear();
      tokenStore.setToken.mockClear();
      client.acceptToken(token);
      expect(activity.mock.invocationCallOrder[0]).toBeLessThan(
        tokenStore.setToken.mock.invocationCallOrder[0]
      );

      activity.mockClear();
      tokenStore.removeToken.mockClear();
      client.clearToken();
      expect(activity.mock.invocationCallOrder[0]).toBeLessThan(
        tokenStore.removeToken.mock.invocationCallOrder[0]
      );

      client.acceptToken(token);
      activity.mockClear();
      http.post.mockClear();
      await client.refresh();
      expect(activity.mock.invocationCallOrder[0]).toBeLessThan(
        http.post.mock.invocationCallOrder[0]
      );

      activity.mockClear();
      http.get.mockClear();
      await client.getCurrentUser();
      expect(activity.mock.invocationCallOrder[0]).toBeLessThan(
        http.get.mock.invocationCallOrder[0]
      );

      activity.mockClear();
      http.post.mockClear();
      await client.logout();
      expect(activity.mock.invocationCallOrder[0]).toBeLessThan(
        http.post.mock.invocationCallOrder[0]
      );
    } finally {
      unsubscribe();
    }
  });

  it("logs in through legacy API, stores the token, and notifies subscribers", async () => {
    const token = createToken({ accessToken: "login-token" });
    const tokenStore = createTokenStore();
    const http = {
      get: vi.fn(),
      post: vi.fn().mockResolvedValue({
        data: { success: true, token },
      }),
    };
    const listener = vi.fn();
    const client = createAuthClient({
      http,
      tokenStore,
      provider: "legacy",
    });

    client.onTokenChanged(listener);

    const response = await client.login({
      username: "guanfei",
      password: "123456",
    });

    expect(response.success).toBe(true);
    expect(http.post).toHaveBeenCalledWith("/v1/auth/login", {
      username: "guanfei",
      password: "123456",
    });
    expect(tokenStore.setToken).toHaveBeenCalledWith(token);
    expect(client.getAccessToken()).toBe("login-token");
    expect(listener).toHaveBeenCalledWith(token, {
      reason: "login",
      provider: "legacy",
    });
  });

  it("deduplicates concurrent refresh calls and stores the returned token", async () => {
    const oldToken = createToken({
      accessToken: "old-token",
      refreshToken: "old-refresh",
    });
    const newToken = createToken({
      accessToken: "new-token",
      refreshToken: "new-refresh",
    });
    const tokenStore = createTokenStore(oldToken);
    let resolveRefresh:
      | ((value: { data: { token: TokenInfo } }) => void)
      | undefined;
    const http = {
      get: vi.fn(),
      post: vi.fn(
        () =>
          new Promise<{ data: { token: TokenInfo } }>((resolve) => {
            resolveRefresh = resolve;
          })
      ),
    };
    const client = createAuthClient({
      http,
      tokenStore,
      provider: "legacy",
    });
    const listener = vi.fn();
    client.onTokenChanged(listener);

    const first = client.refresh();
    const second = client.refresh();

    expect(http.post).toHaveBeenCalledTimes(1);
    expect(http.post).toHaveBeenCalledWith("/v1/auth/refresh", {
      refreshToken: "old-refresh",
    });

    resolveRefresh?.({ data: { token: newToken } });

    await expect(Promise.all([first, second])).resolves.toEqual([
      { token: newToken },
      { token: newToken },
    ]);
    expect(tokenStore.setToken).toHaveBeenCalledTimes(1);
    expect(client.getAccessToken()).toBe("new-token");
    expect(listener).toHaveBeenCalledOnce();
    expect(listener).toHaveBeenCalledWith(newToken, {
      reason: "refresh",
      provider: "legacy",
    });
  });

  it("clears local token on logout even when backend revoke fails", async () => {
    const token = createToken({ accessToken: "logout-token" });
    const tokenStore = createTokenStore(token);
    const http = {
      get: vi.fn(),
      post: vi.fn().mockRejectedValue(new Error("backend unavailable")),
    };
    const listener = vi.fn();
    const client = createAuthClient({
      http,
      tokenStore,
      provider: "legacy",
    });

    client.onTokenChanged(listener);

    await expect(client.logout()).rejects.toThrow("backend unavailable");

    expect(http.post).toHaveBeenCalledWith(
      "/v1/auth/logout",
      { refreshToken: "refresh-token" },
      { headers: { Authorization: "Bearer logout-token" } }
    );
    expect(tokenStore.removeToken).toHaveBeenCalled();
    expect(client.getAccessToken()).toBeNull();
    expect(listener).toHaveBeenCalledWith(null, {
      reason: "logout",
      provider: "legacy",
    });
  });

  it("loads the current user with the stored access token", async () => {
    const token = createToken({ accessToken: "current-user-token" });
    const tokenStore = createTokenStore(token);
    const currentUser = {
      id: 1,
      username: "guanfei",
      roles: [],
    };
    const http = {
      get: vi.fn().mockResolvedValue({ data: currentUser }),
      post: vi.fn(),
    };
    const client = createAuthClient({
      http,
      tokenStore,
      provider: "legacy",
    });

    await expect(client.getCurrentUser()).resolves.toEqual(currentUser);

    expect(http.get).toHaveBeenCalledWith("/v1/user/info", {
      headers: { Authorization: "Bearer current-user-token" },
      timeout: 8_000,
    });
  });

  it("routes identity auth calls to the auth API while keeping current user on the main API", async () => {
    const loginToken = createToken({
      accessToken: "identity-login-token",
      refreshToken: "identity-refresh",
    });
    const refreshToken = createToken({
      accessToken: "identity-refresh-token",
      refreshToken: "identity-refresh-next",
    });
    const tokenStore = createTokenStore(loginToken);
    const mainHttp = {
      get: vi.fn().mockResolvedValue({
        data: { id: 24, username: "guanfei", roles: ["admin"] },
      }),
      post: vi.fn(),
    };
    const authHttp = {
      get: vi.fn(),
      post: vi
        .fn()
        .mockResolvedValueOnce({ data: { success: true, token: loginToken } })
        .mockResolvedValueOnce({ data: { token: refreshToken } })
        .mockResolvedValueOnce({ data: { success: true, message: "logout" } }),
    };
    const client = createAuthClient({
      authHttp,
      mainHttp,
      tokenStore,
      provider: "identity",
    });

    await client.login({ username: "guanfei", password: "123456" });
    await client.refresh();
    await client.getCurrentUser();
    await client.logout();

    expect(authHttp.post).toHaveBeenNthCalledWith(1, "/v1/auth/login", {
      username: "guanfei",
      password: "123456",
    });
    expect(authHttp.post).toHaveBeenNthCalledWith(2, "/v1/auth/refresh", {
      refreshToken: "identity-refresh",
    });
    expect(authHttp.post).toHaveBeenNthCalledWith(
      3,
      "/v1/auth/logout",
      { refreshToken: "identity-refresh-next" },
      { headers: { Authorization: "Bearer identity-refresh-token" } }
    );
    expect(mainHttp.get).toHaveBeenCalledWith("/v1/user/info", {
      headers: { Authorization: "Bearer identity-refresh-token" },
      timeout: 8_000,
    });
    expect(mainHttp.post).not.toHaveBeenCalled();
  });

  it("can upgrade an identity login through the OIDC bridge when explicitly enabled", async () => {
    const loginToken = createToken({
      accessToken: "identity-login-token",
      refreshToken: "identity-refresh",
    });
    const tokenStore = createTokenStore();
    const mainHttp = {
      get: vi.fn(),
      post: vi.fn(),
    };
    const authHttp = {
      get: vi.fn().mockResolvedValue({
        data: { code: "oidc-code", state: "state-1" },
      }),
      post: vi
        .fn()
        .mockResolvedValueOnce({ data: { success: true, token: loginToken } })
        .mockResolvedValueOnce({
          data: {
            access_token: "oidc-access-token",
            token_type: "Bearer",
            expires_in: 3600,
            refresh_token: "oidc-refresh-token",
            id_token: "oidc-id-token",
          },
        }),
    };
    const client = createAuthClient({
      authHttp,
      mainHttp,
      tokenStore,
      provider: "identity",
      oidcBridge: {
        enabled: true,
        clientId: "xrugc-web",
        redirectUri: "https://xrugc.com/oidc/callback",
        scope: "openid profile offline_access",
      },
    });

    const response = await client.login({
      username: "guanfei",
      password: "123456",
    });

    expect(authHttp.get).toHaveBeenCalledWith(
      "/authorize",
      expect.objectContaining({
        headers: { Authorization: "Bearer identity-login-token" },
        params: expect.objectContaining({
          response_type: "code",
          response_mode: "json",
          client_id: "xrugc-web",
          redirect_uri: "https://xrugc.com/oidc/callback",
          scope: "openid profile offline_access",
          code_challenge_method: "S256",
          code_challenge: expect.any(String),
        }),
      })
    );
    expect(authHttp.post).toHaveBeenNthCalledWith(2, "/token", {
      grant_type: "authorization_code",
      client_id: "xrugc-web",
      redirect_uri: "https://xrugc.com/oidc/callback",
      code: "oidc-code",
      code_verifier: expect.any(String),
    });
    expect(response.token.accessToken).toBe("oidc-access-token");
    expect(response.token.refreshToken).toBe("oidc-refresh-token");
    expect(client.getAccessToken()).toBe("oidc-access-token");
    expect(tokenStore.setToken).toHaveBeenCalledTimes(2);
  });

  it("keeps the identity login token when the OIDC bridge is unavailable", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const loginToken = createToken({
      accessToken: "identity-login-token",
      refreshToken: "identity-refresh",
    });
    const tokenStore = createTokenStore();
    const authHttp = {
      get: vi.fn().mockRejectedValue(new Error("oidc unavailable")),
      post: vi.fn().mockResolvedValueOnce({
        data: { success: true, token: loginToken },
      }),
    };
    const client = createAuthClient({
      authHttp,
      tokenStore,
      provider: "identity",
      oidcBridge: {
        enabled: true,
        clientId: "xrugc-web",
        redirectUri: "https://xrugc.com/oidc/callback",
        scope: "openid profile",
      },
    });

    const response = await client.login({
      username: "guanfei",
      password: "123456",
    });

    expect(response.token.accessToken).toBe("identity-login-token");
    expect(client.getAccessToken()).toBe("identity-login-token");
    expect(tokenStore.setToken).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      "[auth] OIDC bridge failed; keeping identity login token",
      expect.any(Error)
    );
    warn.mockRestore();
  });
});

describe("authClient session isolation", () => {
  function pending() {
    let resolve!: (response: unknown) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<unknown>((done, fail) => {
      resolve = done;
      reject = fail;
    });
    return { promise, resolve, reject };
  }
  const first = createToken({
    accessToken: "first",
    refreshToken: "first-refresh",
  });
  const second = createToken({
    accessToken: "second",
    refreshToken: "second-refresh",
  });
  function setup() {
    const http = { get: vi.fn(), post: vi.fn() };
    const tokenStore = createTokenStore(first);
    const client = createAuthClient({ http, tokenStore, provider: "legacy" });
    const changed = vi.fn();
    client.onTokenChanged(changed);
    return { client, tokenStore, http, changed };
  }

  it.each(["success", "failure"])(
    "cancels a stale refresh %s without releasing a newer single flight",
    async (outcome) => {
      const { client, http, changed } = setup();
      const old = pending(),
        next = pending();
      http.post
        .mockReturnValueOnce(old.promise)
        .mockReturnValueOnce(next.promise);
      const refreshA = client.refresh();
      client.acceptToken(second, "login");
      const refreshB = client.refresh();
      if (outcome === "success") old.resolve({ data: { token: first } });
      else old.reject({ response: { status: 401 } });
      await expect(refreshA).rejects.toMatchObject({ code: "ERR_CANCELED" });
      expect(client.getAccessToken()).toBe("second");
      expect(changed).toHaveBeenCalledTimes(1);
      const refreshB2 = client.refresh();
      expect(http.post).toHaveBeenCalledTimes(2);
      next.resolve({ data: { token: second } });
      await Promise.all([refreshB, refreshB2]);
      expect(changed).toHaveBeenCalledTimes(2);
    }
  );

  it("does not restore a logged-out session after a delayed refresh", async () => {
    const { client, http, tokenStore } = setup();
    const next = pending();
    http.post.mockReturnValueOnce(next.promise).mockResolvedValueOnce({});
    const refresh = client.refresh();
    await client.logout();
    next.resolve({ data: { token: first } });
    await expect(refresh).rejects.toMatchObject({ code: "ERR_CANCELED" });
    expect(tokenStore.setToken).not.toHaveBeenCalled();
    expect(client.getTokenInfo()).toBeNull();
  });

  it("does not overwrite a credential replaced directly in shared storage", async () => {
    const { client, http, tokenStore } = setup();
    const next = pending();
    http.post.mockReturnValueOnce(next.promise);
    const refresh = client.refresh();
    tokenStore.setToken(second);
    next.resolve({ data: { token: first } });
    await expect(refresh).rejects.toMatchObject({ code: "ERR_CANCELED" });
    expect(client.getAccessToken()).toBe("second");
  });

  it("allows a fresh attempt after the active refresh fails", async () => {
    const { client, http } = setup();
    const failure = new Error("offline");
    http.post
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce({ data: { token: second } });
    await expect(client.refresh()).rejects.toBe(failure);
    await client.refresh();
    expect(client.getAccessToken()).toBe("second");
    expect(client.getSessionVersion()).toBe(0);
  });

  it("keeps implicit rotation and explicit SSO separate and shares repeated SSO callbacks", async () => {
    const { client, http, changed } = setup();
    const rotation = pending(),
      login = pending();
    http.post
      .mockReturnValueOnce(rotation.promise)
      .mockReturnValueOnce(login.promise);
    const automatic = client.refresh();
    const sso = client.refresh("from-sso");
    const duplicate = client.refresh("from-sso");
    expect(http.post.mock.calls.map(([, body]) => body)).toEqual([
      { refreshToken: "first-refresh" },
      { refreshToken: "from-sso" },
    ]);
    await expect(client.refresh()).rejects.toMatchObject({
      code: "ERR_CANCELED",
    });
    rotation.resolve({ data: { token: first } });
    await expect(automatic).rejects.toMatchObject({ code: "ERR_CANCELED" });
    login.resolve({ data: { token: second } });
    await Promise.all([sso, duplicate]);
    expect(client.getAccessToken()).toBe("second");
    expect(client.getSessionVersion()).toBe(1);
    expect(changed).toHaveBeenCalledOnce();
    expect(changed).toHaveBeenCalledWith(second, {
      reason: "sso",
      provider: "legacy",
    });
  });

  it("ignores an earlier SSO callback after a different callback is accepted", async () => {
    const { client, http } = setup();
    const old = pending();
    http.post
      .mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce({ data: { token: second } });
    const a = client.refresh("sso-a");
    await client.refresh("sso-b");
    old.resolve({ data: { token: first } });
    await expect(a).rejects.toMatchObject({ code: "ERR_CANCELED" });
    expect(client.getAccessToken()).toBe("second");
    expect(client.getSessionVersion()).toBe(1);
  });

  it("prevents an older password login from winning out of order", async () => {
    const { client, http } = setup();
    const old = pending();
    http.post
      .mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce({ data: { success: true, token: second } });
    const earlier = client.login({ username: "old", password: "test" });
    await client.login({ username: "new", password: "test" });
    old.resolve({ data: { success: true, token: first } });
    await expect(earlier).rejects.toMatchObject({ code: "ERR_CANCELED" });
    expect(client.getAccessToken()).toBe("second");
  });

  it("does not commit an OIDC bridge response after a new login", async () => {
    const authorization = pending();
    const started = pending();
    const authHttp = {
      get: vi.fn().mockResolvedValue({ data: { code: "example" } }),
      post: vi
        .fn()
        .mockResolvedValueOnce({ data: { success: true, token: first } })
        .mockImplementationOnce(() => {
          started.resolve(true);
          return authorization.promise;
        }),
    };
    const client = createAuthClient({
      authHttp,
      mainHttp: authHttp,
      provider: "identity",
      tokenStore: createTokenStore(),
      oidcBridge: {
        enabled: true,
        clientId: "test",
        redirectUri: "https://example.com/callback",
      },
    });
    const request = client.login({ username: "old", password: "test" });
    await started.promise;
    client.acceptToken(second, "wechat");
    authorization.resolve({
      data: { access_token: "delayed", token_type: "Bearer", expires_in: 300 },
    });
    await expect(request).rejects.toMatchObject({ code: "ERR_CANCELED" });
    expect(client.getAccessToken()).toBe("second");
  });
});
