import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TokenInfo } from "@/api/v1/types/auth";
import { useUserStore } from "@/store/modules/user";
import authClient from "@/services/auth/authClient";

const api = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  wechat: vi.fn(),
}));

vi.mock("@/utils/logger", () => ({ logger: { error: vi.fn() } }));
vi.mock("@/api/v1/wechat", () => ({ login: api.wechat }));
vi.mock("@/api/v1/user", () => ({ putUserData: api.put }));
vi.mock("@/store", async () => ({
  store: (await import("pinia")).createPinia(),
}));
vi.mock("@/services/auth/authClient", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/services/auth/authClient")>();
  let stored: TokenInfo | null = null;
  return {
    default: original.createAuthClient({
      http: { get: api.get, post: api.post },
      tokenStore: {
        getToken: () => stored,
        hasToken: () => !!stored,
        setToken: (token) => {
          stored = token;
        },
        removeToken: () => {
          stored = null;
        },
      },
      provider: "legacy",
    }),
  };
});
const token = (key: string): TokenInfo => ({
  token: key,
  accessToken: key,
  refreshToken: key + "-refresh",
  expires: "2036-05-01T00:00:00Z",
});
const profile = (id: number) => ({
  data: {
    success: true,
    data: { id, roles: [id === 1 ? "root" : "user"], perms: [] },
  },
});
function deferred<T = unknown>() {
  let resolve!: (result: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

describe("user store with the real session lifecycle", () => {
  let store: ReturnType<typeof useUserStore>;
  beforeEach(() => {
    vi.resetAllMocks();
    setActivePinia(createPinia());
    authClient.acceptToken(token("first"), "login");
    store = useUserStore();
  });
  afterEach(() => {
    vi.useRealTimers();
    store.$dispose();
    authClient.clearToken();
  });

  it.each([502, 503, 504, 408])(
    "shares the delayed retry after a %i",
    async (status) => {
      vi.useFakeTimers();
      api.get
        .mockRejectedValueOnce({ response: { status } })
        .mockResolvedValueOnce(profile(1));
      const first = store.getUserInfo();
      await vi.advanceTimersByTimeAsync(299);
      const second = store.getUserInfo();
      expect(api.get).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      await expect(first).resolves.toBe(store.userInfo);
      await expect(second).resolves.toBe(store.userInfo);
      expect(api.get).toHaveBeenCalledTimes(2);
      expect(api.post).not.toHaveBeenCalled();
    }
  );

  it("shares the last bounded profile read without resubmitting a password", async () => {
    vi.useFakeTimers();
    const failure = { response: { status: 503 } };
    api.get
      .mockRejectedValueOnce(failure)
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce(profile(1));
    const first = store.getUserInfo();
    await vi.advanceTimersByTimeAsync(1299);
    const next = store.getUserInfo();
    expect(api.get).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(await first).toBe(await next);
    expect(api.get).toHaveBeenCalledTimes(3);
    expect(api.post).not.toHaveBeenCalled();
  });

  it("does not grant another timeout to a slow profile request", async () => {
    vi.useFakeTimers();
    const read = deferred();
    const failure = Object.assign(new Error("timeout"), {
      code: "ECONNABORTED",
    });
    api.get.mockReturnValueOnce(read.promise).mockRejectedValue(failure);
    const result = expect(store.getUserInfo()).rejects.toBe(failure);
    await vi.advanceTimersByTimeAsync(8000);
    read.reject(failure);
    await vi.advanceTimersByTimeAsync(4000);
    await result;
    expect(api.get).toHaveBeenCalledTimes(2);
  });

  it.each([401, 403, 429])(
    "does not retry a profile refusal or rate limit (%i)",
    async (status) => {
      const error = Object.assign(new Error("rejected"), {
        response: { status },
      });
      api.get.mockRejectedValueOnce(error);
      await expect(store.getUserInfo()).rejects.toBe(error);
      expect(api.get).toHaveBeenCalledTimes(1);
      expect(api.post).not.toHaveBeenCalled();
    }
  );

  it("does not replay an old read after a new sign-in with the same token", async () => {
    vi.useFakeTimers();
    api.get
      .mockRejectedValueOnce({ code: "ERR_NETWORK" })
      .mockResolvedValueOnce(profile(2));
    const old = store.getUserInfo();
    await vi.advanceTimersByTimeAsync(100);
    authClient.acceptToken(token("first"), "login");
    const next = await store.getUserInfo();
    expect(api.get.mock.calls[0][1].signal.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(2000);
    await expect(old).resolves.toBeUndefined();
    expect(store.userInfo).toBe(next);
    expect(api.get).toHaveBeenCalledTimes(2);
  });

  it("refreshes before a guard reads an expired profile, with no stale GET", async () => {
    authClient.acceptToken({
      ...token("old"),
      expires: "2001-01-01T00:00:00Z",
    });
    const refresh = deferred();
    api.post.mockReturnValueOnce(refresh.promise);
    api.get.mockResolvedValueOnce(profile(1));
    const pending = store.getUserInfo();
    const fromApp = authClient.refresh();
    expect(api.get).not.toHaveBeenCalled();
    expect(api.post).toHaveBeenCalledTimes(1);
    refresh.resolve({ data: { token: token("rotated") } });
    await Promise.all([pending, fromApp]);
    expect(api.get.mock.calls[0][1].headers.Authorization).toBe(
      "Bearer rotated"
    );
    expect(api.get).toHaveBeenCalledTimes(1);
    expect(store.getRole()).toBe("root");
  });

  it("reports a persistent profile outage after a successful cold refresh", async () => {
    vi.useFakeTimers();
    authClient.acceptToken({
      ...token("old"),
      expires: "2001-01-01T00:00:00Z",
    });
    const failure = Object.assign(new Error("offline"), {
      response: { status: 503 },
    });
    api.post.mockResolvedValueOnce({ data: { token: token("new") } });
    api.get.mockRejectedValue(failure);
    const result = expect(store.getUserInfo()).rejects.toBe(failure);
    await vi.advanceTimersByTimeAsync(2000);
    await result;
    expect(api.get).toHaveBeenCalledTimes(3);
    expect(api.post).toHaveBeenCalledOnce();
    expect(authClient.getAccessToken()).toBe("new");
  });

  it("coalesces the profile GET on both sides of the initial rotation", async () => {
    authClient.acceptToken({
      ...token("old"),
      expires: "2001-01-01T00:00:00Z",
    });
    const get = deferred();
    api.post.mockResolvedValueOnce({ data: { token: token("new") } });
    api.get.mockReturnValue(get.promise);
    const guard = store.getUserInfo();
    await vi.waitFor(() => expect(api.get).toHaveBeenCalledOnce());
    const boot = store.getUserInfo();
    get.resolve(profile(1));
    const [first, second] = await Promise.all([guard, boot]);
    expect(first?.id).toBe(1);
    expect(second).toBe(first);
    expect(api.get).toHaveBeenCalledOnce();
    expect(api.get.mock.calls[0][1].signal.aborted).toBe(false);
  });

  it("does not retry a failed refresh as a profile GET", async () => {
    authClient.acceptToken({
      ...token("old"),
      expires: "2001-01-01T00:00:00Z",
    });
    const failure = Object.assign(new Error("temporary refresh failure"), {
      response: { status: 503 },
    });
    api.post.mockRejectedValueOnce(failure);
    await expect(store.getUserInfo()).rejects.toBe(failure);
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.get).not.toHaveBeenCalled();
  });

  it("shares an outstanding bootstrap and guard read, then fetches fresh data on later calls", async () => {
    api.get.mockResolvedValue(profile(1));
    const [first, second] = await Promise.all([
      store.getUserInfo(),
      store.getUserInfo(),
    ]);
    expect(api.get).toHaveBeenCalledTimes(1);
    expect(first).toBe(store.userInfo);
    expect(second).toBe(store.userInfo);
    await store.getUserInfo();
    expect(api.get).toHaveBeenCalledTimes(2);
  });

  it.each(["success", "401"])(
    "discards a late previous account %s without releasing the new pending read",
    async (outcome) => {
      const old = deferred();
      const current = deferred();
      api.get
        .mockResolvedValueOnce(profile(1))
        .mockReturnValueOnce(old.promise)
        .mockReturnValueOnce(current.promise);
      await store.getUserInfo();
      expect(store.getRole()).toBe("root");
      const pending = store.getUserInfo();
      authClient.acceptToken(token("second"), "register");
      expect(store.getRole()).toBeNull();
      const next = store.getUserInfo();
      if (outcome === "success") old.resolve(profile(1));
      else old.reject({ response: { status: 401 } });
      await expect(pending).resolves.toBeUndefined();
      const shared = store.getUserInfo();
      expect(api.get).toHaveBeenCalledTimes(3);
      current.resolve(profile(2));
      await Promise.all([next, shared]);
      expect(store.getRole()).toBe("user");
      expect(authClient.getAccessToken()).toBe("second");
    }
  );

  it("keeps old reads, writes and delayed revocation from overwriting a new login", async () => {
    const get = deferred(),
      put = deferred(),
      revoke = deferred();
    api.get.mockReturnValueOnce(get.promise).mockResolvedValueOnce(profile(2));
    api.put.mockReturnValueOnce(put.promise);
    api.post.mockReturnValueOnce(revoke.promise).mockResolvedValueOnce({
      data: { success: true, token: token("second") },
    });
    const reading = store.getUserInfo();
    const writing = store.setUserInfo({ nickname: "old" });
    const logout = store.logout();
    expect(store.userInfo?.id).toBe(0);
    expect(authClient.getAccessToken()).toBeNull();
    await store.login({ username: "second", password: "test" });
    await store.getUserInfo();
    get.resolve(profile(1));
    put.resolve(profile(1));
    revoke.resolve({});
    await Promise.all([reading, writing, logout]);
    expect(store.userInfo?.id).toBe(2);
    expect(authClient.getAccessToken()).toBe("second");
  });

  it("retains the profile on normal rotation but invalidates it on SSO", async () => {
    api.get.mockResolvedValueOnce(profile(1));
    api.post
      .mockResolvedValueOnce({ data: { token: token("rotated") } })
      .mockResolvedValueOnce({ data: { token: token("external") } });
    await store.getUserInfo();
    const version = authClient.getSessionVersion();
    await authClient.refresh();
    expect(authClient.getSessionVersion()).toBe(version);
    expect(store.userInfo?.id).toBe(1);
    await authClient.refresh("sso-token");
    expect(authClient.getSessionVersion()).toBeGreaterThan(version);
    expect(store.userInfo).toBeNull();
  });

  it("does not propagate a 401 for the previous access token after rotation", async () => {
    const get = deferred();
    api.get.mockReturnValueOnce(get.promise);
    const reading = store.getUserInfo();
    authClient.acceptToken(token("rotated"), "refresh");
    get.reject({ response: { status: 401 } });
    await expect(reading).resolves.toBeUndefined();
    expect(authClient.getAccessToken()).toBe("rotated");
  });

  it("keeps a confirmed profile update ahead of an earlier read", async () => {
    const get = deferred();
    api.get.mockReturnValueOnce(get.promise);
    api.put.mockResolvedValueOnce(profile(2));
    const old = store.getUserInfo();
    await store.setUserInfo({ nickname: "new" });
    get.resolve(profile(1));
    await expect(old).resolves.toBeUndefined();
    expect(store.userInfo?.id).toBe(2);
  });

  it("cancels a pending WeChat sign-in after another sign-in wins", async () => {
    const signIn = deferred();
    api.wechat.mockReturnValueOnce(signIn.promise);
    const pending = store.loginByWechat({ token: "wechat-token" });
    authClient.acceptToken(token("newer"), "login");
    signIn.resolve({ data: { success: true, token: token("delayed") } });
    await expect(pending).rejects.toMatchObject({ code: "ERR_CANCELED" });
    expect(authClient.getAccessToken()).toBe("newer");
  });

  it("unsubscribes and cannot hydrate a disposed store", async () => {
    api.get.mockResolvedValueOnce(profile(1));
    await store.getUserInfo();
    const get = deferred();
    api.get.mockReturnValueOnce(get.promise);
    const pending = store.getUserInfo();
    store.$dispose();
    authClient.clearToken("unauthorized");
    get.resolve(profile(2));
    await expect(pending).resolves.toBeUndefined();
    expect(store.userInfo?.id).toBe(1);
  });
});
