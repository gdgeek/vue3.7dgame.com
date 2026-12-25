// @vitest-environment-options {"url":"https://www.bujiaban.com/"}
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, nextTick, type Component } from "vue";
import LoginDialog from "@/components/Account/LoginDialog.vue";
import LoginForm from "@/components/LoginForm.vue";
import LoginPage from "@/views/site/login/index.vue";
import Wechat from "@/components/Account/Wechat.vue";
import {
  isMiniLoginTrialLink,
  miniLoginEnabled,
  startMiniLogin,
} from "@/api/auth/wechatMini";

const mocks = vi.hoisted(() => ({
  flags: {} as Record<string, boolean>,
  query: {} as Record<string, string>,
  fetch: vi.fn(),
  getQrcode: vi.fn(),
  refresh: vi.fn(),
  acceptToken: vi.fn(),
  clearToken: vi.fn(),
  getUserInfo: vi.fn(),
  loginByWechat: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
}));
vi.mock("@/environment", () => ({
  default: {
    api: "/api/",
    deploymentMode: () => "cloud",
    featureEnabled: (name: string, defaultValue: boolean) =>
      mocks.flags[name] ?? defaultValue,
  },
}));
vi.mock("@/api/auth/wechat", () => mocks);
vi.mock("@/services/auth/authClient", () => ({
  default: {
    acceptToken: mocks.acceptToken,
    clearToken: mocks.clearToken,
    getAccessToken: () => "access",
  },
}));
vi.mock("@/store", () => ({ useUserStore: () => mocks }));
vi.mock("@/store/modules/domain", () => ({ useDomainStore: () => ({}) }));
vi.mock("@/store/modules/settings", () => ({ useSettingsStore: () => ({}) }));
vi.mock("@/components/Account/NamePassword.vue", () => ({
  default: { template: "<form />" },
}));
vi.mock("@/components/Dialog", () => ({ Message: { success: vi.fn() } }));
vi.mock("@/components/Account/Qrcode.vue", () => ({
  default: { template: "<canvas />" },
}));
vi.mock("vue-router", () => ({
  useRouter: () => mocks,
  useRoute: () => ({ query: mocks.query }),
}));
vi.mock("vue-i18n", () => ({
  useI18n: () => ({
    t: (key: string, args?: { seconds: number }) =>
      args ? key + " " + args.seconds : key,
  }),
}));

const session = { scene: "w_" + "a".repeat(30), browserKey: "key-private" };
const code = {
  ...session,
  checkNumber: "000042",
  expiresIn: 180,
  image: "data:image/png;base64,QUJD",
};
const nextCode = {
  ...code,
  scene: "w_" + "1".repeat(30),
  browserKey: "next-key",
  checkNumber: "001234",
};
const token = {
  accessToken: "access",
  refreshToken: "refresh",
  expires: "2027-01-01T00:00:00Z",
};
const confirmed = { status: "confirmed", token };
const response = (data: unknown) => ({ ok: true, json: async () => data });
function deferred() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

let app: ReturnType<typeof createApp> | undefined;
let el: HTMLDivElement;
const button = (selector: string) =>
  el.querySelector<HTMLButtonElement>(selector)!;
const click = async (selector: string) => {
  button(selector).click();
  await vi.advanceTimersByTimeAsync(0);
  await nextTick();
};
function mount(
  flags: Record<string, boolean> = { wechatMiniLogin: true },
  root: Component = Wechat
) {
  mocks.flags = flags;
  el = document.createElement("div");
  app = createApp(root);
  app.config.globalProperties.$t = (key: string) => key;
  app.directive("loading", () => undefined);
  app.component("Wechat", Wechat);
  app.component("NamePassword", { template: "<form />" });
  app.component("ElCard", { template: "<div><slot /></div>" });
  app.component("ElButton", { template: "<button><slot /></button>" });
  app.component("ElIcon", { template: "<i />" });
  app.component("ElProgress", { template: "<progress />" });
  app.component("ElDialog", {
    props: { modelValue: Boolean, beforeClose: Function },
    template:
      '<section v-if="modelValue"><slot/><button class="close" @click="beforeClose ? beforeClose() : $emit(\'close\')"></button></section>',
  });
  return app.mount(el);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.query = {};
  mocks.fetch.mockImplementation(async () => response({ status: "pending" }));
  mocks.getUserInfo.mockResolvedValue({ id: 42 });
  mocks.getQrcode.mockResolvedValue({
    data: { token: "legacy-scan", qrcode: { url: "official-url" } },
  });
});
afterEach(() => {
  app?.unmount();
  app = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe("WeChat sign-in channels", () => {
  it("keeps only the opted-in trial login on the development app", () => {
    mocks.flags = { wechatMiniLogin: true };
    const path = "/web/index";
    expect(isMiniLoginTrialLink(path, "1")).toBe(false);
    vi.stubGlobal("window", {
      location: new URL("https://d.dev.xrugc.com/web/index?miniLogin=1"),
    });
    expect(isMiniLoginTrialLink(path, "1")).toBe(true);
    expect(isMiniLoginTrialLink(path, undefined)).toBe(false);
    expect(isMiniLoginTrialLink(path, ["1", "1"])).toBe(false);
    expect(isMiniLoginTrialLink("/web/buy", "1")).toBe(false);
    mocks.flags.wechatMiniLogin = false;
    expect(isMiniLoginTrialLink(path, "1")).toBe(false);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it.each([
    ["https://bujiaban.com", true],
    ["https://www.bujiaban.com", true],
    ["http://localhost:3001", true],
    ["https://d.dev.xrugc.com", true],
    ["http://d.dev.xrugc.com", false],
    ["https://d.dev.xrugc.com:9443", false],
    ["https://d.dev.xrugc.com.attacker.test", false],
    ["https://other.dev.xrugc.com", false],
    ["http://bujiaban.com", false],
    ["https://x.bujiaban.com", false],
    ["https://bujiaban.com.attacker.test", false],
    ["https://www.bujiaban.com:9443", false],
    ["https://3dugc.com", false],
  ])("restricts the entry and API on %s", async (origin, enabled) => {
    mocks.flags = { wechatMiniLogin: true };
    vi.stubGlobal("window", { location: { origin } });
    expect(miniLoginEnabled()).toBe(enabled);
    if (!enabled) await expect(startMiniLogin()).rejects.toThrow();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it.each([
    ["https://d.dev.xrugc.com", "t_", "w_"],
    ["https://bujiaban.com", "w_", "t_"],
    ["https://www.bujiaban.com", "w_", "t_"],
    ["http://localhost:3001", "w_", "t_"],
  ])(
    "accepts only its own QR scene namespace at %s",
    async (origin, allowed, rejected) => {
      vi.stubGlobal("window", { location: new URL(origin) });
      mocks.flags = { wechatLogin: true, wechatMiniLogin: false };
      await expect(startMiniLogin()).rejects.toThrow("Mini login disabled");
      expect(mocks.fetch).not.toHaveBeenCalled();
      mocks.flags = { wechatLogin: false, wechatMiniLogin: true };
      const valid = { ...code, scene: allowed + "a".repeat(30) };
      mocks.fetch
        .mockResolvedValueOnce(response(valid))
        .mockResolvedValueOnce(
          response({ ...code, scene: rejected + "a".repeat(30) })
        );
      await expect(startMiniLogin()).resolves.toEqual(valid);
      await expect(startMiniLogin()).rejects.toThrow("Invalid mini login code");
    }
  );

  it.each([
    ["homepage dialog", LoginDialog],
    ["login form", LoginForm],
    ["site login page", LoginPage],
  ] as const)(
    "shows mini login alone in the %s on the development site",
    async (_, root) => {
      vi.stubGlobal("window", {
        location: new URL("https://d.dev.xrugc.com/web/index"),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      });
      const parent = mount({ wechatMiniLogin: true, wechatLogin: false }, root);
      if (root === LoginDialog) {
        (parent as InstanceType<typeof LoginDialog>).openDialog();
        await nextTick();
      }
      expect(el.querySelectorAll(".wechat-login-button")).toHaveLength(1);
      expect(button(".mini-login-button").disabled).toBe(false);
      mocks.fetch
        .mockResolvedValueOnce(
          response({ ...code, scene: "t_" + "1".repeat(30) })
        )
        .mockResolvedValueOnce(response({ status: "fallback" }));
      await click(".mini-login-button");
      expect(el.querySelector(".site")?.textContent).toBe("d.dev.xrugc.com");
      expect(el.querySelector(".check-number")?.textContent).toBe(
        code.checkNumber
      );
      await vi.advanceTimersByTimeAsync(2000);
      expect(el.textContent).toContain("login.miniFallbackAccount");
      expect(mocks.getQrcode).not.toHaveBeenCalled();
    }
  );

  it.each(["signin", "signup"])(
    "keeps the original %s flow when mini login is disabled by default",
    async (message) => {
      mount({});
      expect(button(".mini-login-button")).toBeNull();
      mocks.refresh.mockResolvedValue({
        data: { message, token: "legacy-result", success: true },
      });
      await click(".wechat-login-button");
      await vi.advanceTimersByTimeAsync(3000);
      expect(mocks.refresh).toHaveBeenCalledWith("legacy-scan");
      if (message === "signin") {
        expect(mocks.loginByWechat).toHaveBeenCalledWith({
          token: "legacy-result",
        });
        expect(mocks.push).toHaveBeenCalledWith({
          path: "/home/index",
          query: {},
        });
      } else {
        expect(mocks.push).toHaveBeenCalledWith({
          path: "/site/register",
          query: { token: "legacy-result" },
        });
      }
      expect(mocks.fetch).not.toHaveBeenCalled();
    }
  );

  it("uses independent flags and sends only scoped same-origin POST bodies", async () => {
    mount({ wechatMiniLogin: true, wechatLogin: false });
    expect(el.querySelectorAll("button")).toHaveLength(1);
    mocks.fetch.mockResolvedValueOnce(response(code));
    await click(".mini-login-button");
    expect(el.querySelector("img")?.getAttribute("src")).toBe(code.image);
    expect(el.querySelector("canvas")).toBeNull();
    expect(el.textContent).toContain("000042");
    expect(el.innerHTML).not.toContain(session.browserKey);
    expect(el.innerHTML).not.toContain(session.scene);
    await vi.advanceTimersByTimeAsync(2000);
    await click(".close");
    await vi.advanceTimersByTimeAsync(10000);
    expect(mocks.fetch).toHaveBeenCalledTimes(3);
    for (const [i, action] of ["start", "poll", "cancel"].entries()) {
      expect(mocks.fetch).toHaveBeenNthCalledWith(
        i + 1,
        "/api/v1/wechat/mini/" + action,
        expect.objectContaining({
          method: "POST",
          redirect: "error",
          mode: "same-origin",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(action === "start" ? {} : session),
        })
      );
    }
    expect(mocks.getQrcode).not.toHaveBeenCalled();
  });

  it.each([
    ["/verse/index?id=7#view", "/verse/index?id=7#view"],
    ["https://evil.test", "/home/index"],
    ["//evil.test", "/home/index"],
    ["/..//evil.test", "/home/index"],
    ["/\\evil.test", "/home/index"],
  ])(
    "accepts a confirmed platform session and safely redirects %s",
    async (redirect, expected) => {
      mount();
      mocks.query.redirect = redirect;
      mocks.fetch
        .mockResolvedValueOnce(response(code))
        .mockResolvedValueOnce(response({ status: "pending" }))
        .mockResolvedValueOnce(response(confirmed));
      await click(".mini-login-button");
      await vi.advanceTimersByTimeAsync(4000);
      expect(mocks.acceptToken).toHaveBeenCalledWith(
        { ...token, token: token.accessToken },
        "wechat"
      );
      expect(mocks.getUserInfo).toHaveBeenCalledTimes(1);
      expect(mocks.replace).toHaveBeenCalledWith(expected);
      expect(mocks.push).not.toHaveBeenCalled();
      expect(mocks.fetch).toHaveBeenCalledTimes(3);
      expect(el.querySelector(".mini-login")).toBeNull();
    }
  );

  it("hides the scanned QR and keeps the browser host, six digits and original deadline until confirmation", async () => {
    mount();
    mocks.fetch
      .mockResolvedValueOnce(response({ ...code, site: "example.invalid" }))
      .mockResolvedValueOnce(response({ status: "scanned" }))
      .mockResolvedValueOnce(response(confirmed));
    await click(".mini-login-button");
    expect(el.textContent).toContain("login.miniScanTip");
    expect(el.querySelector(".site")?.textContent).toBe("www.bujiaban.com");
    expect(el.textContent).not.toContain("example.invalid");
    expect(el.querySelector(".check-number")?.textContent).toBe(
      code.checkNumber
    );
    await vi.advanceTimersByTimeAsync(2000);
    expect(el.querySelector("img")).toBeNull();
    expect(el.textContent).toContain("login.miniScanned");
    expect(el.textContent).toContain("login.miniVerify");
    expect(el.textContent).toContain("login.refreshLoginCode");
    expect(el.querySelector(".site")?.textContent).toBe("www.bujiaban.com");
    expect(el.querySelector(".check-number")?.textContent).toBe(
      code.checkNumber
    );
    expect(el.querySelector(".expiry")?.textContent).toContain("178");
    expect(mocks.acceptToken).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2000);
    expect(mocks.acceptToken).toHaveBeenCalledTimes(1);
    expect(el.querySelector(".mini-login")).toBeNull();
  });

  it("stops after cancellation on the phone and offers a fresh QR", async () => {
    mount();
    mocks.fetch
      .mockResolvedValueOnce(response(code))
      .mockResolvedValueOnce(response({ status: "scanned" }))
      .mockResolvedValueOnce(response({ status: "cancelled" }))
      .mockResolvedValueOnce(response(nextCode));
    await click(".mini-login-button");
    await vi.advanceTimersByTimeAsync(10000);
    expect(mocks.fetch).toHaveBeenCalledTimes(3);
    expect(el.textContent).toContain("login.miniCancelled");
    expect(el.textContent).not.toContain(code.checkNumber);
    expect(el.querySelector("img")).toBeNull();
    await click(".mini-login button");
    expect(el.querySelector("img")?.getAttribute("src")).toBe(nextCode.image);
    expect(el.querySelector(".check-number")?.textContent).toBe(
      nextCode.checkNumber
    );
    expect(mocks.acceptToken).not.toHaveBeenCalled();
  });

  it("retires an active scan on manual refresh and ignores its in-flight confirmation", async () => {
    mount();
    const delayed = deferred();
    mocks.fetch
      .mockResolvedValueOnce(response(code))
      .mockResolvedValueOnce(response({ status: "scanned" }))
      .mockReturnValueOnce(delayed.promise)
      .mockResolvedValueOnce(response({ status: "expired" }))
      .mockResolvedValueOnce(response(nextCode));
    await click(".mini-login-button");
    await vi.advanceTimersByTimeAsync(4000);
    await click(".mini-login button");
    expect(mocks.fetch).toHaveBeenNthCalledWith(
      4,
      "/api/v1/wechat/mini/cancel",
      expect.objectContaining({ body: JSON.stringify(session) })
    );
    delayed.resolve(response(confirmed));
    await vi.advanceTimersByTimeAsync(2000);
    expect(mocks.fetch).toHaveBeenCalledTimes(6);
    expect(mocks.fetch).toHaveBeenLastCalledWith(
      "/api/v1/wechat/mini/poll",
      expect.objectContaining({
        body: JSON.stringify({
          scene: nextCode.scene,
          browserKey: nextCode.browserKey,
        }),
      })
    );
    expect(el.querySelector(".check-number")?.textContent).toBe(
      nextCode.checkNumber
    );
    expect(mocks.acceptToken).not.toHaveBeenCalled();
  });

  it.each([
    { scene: "f".repeat(32) },
    { scene: "w_" + "1".repeat(29) },
    { scene: "w_" + "F".repeat(30) },
    { scene: "w_" + "a".repeat(30) + "!" },
    { checkNumber: "0042" },
    { checkNumber: "12345x" },
    { checkNumber: 123456 },
  ])(
    "rejects a foreign scene or invalid check number %o",
    async (overrides) => {
      mount();
      mocks.fetch.mockResolvedValueOnce(response({ ...code, ...overrides }));
      await click(".mini-login-button");
      await vi.advanceTimersByTimeAsync(3000);
      expect(el.querySelector("img")).toBeNull();
      expect(el.textContent).toContain("login.loginFailed");
      expect(mocks.fetch).toHaveBeenCalledTimes(1);
    }
  );

  it("does not leave a token behind when profile retrieval fails", async () => {
    mount();
    mocks.fetch
      .mockResolvedValueOnce(response(code))
      .mockResolvedValueOnce(response(confirmed));
    mocks.getUserInfo.mockRejectedValueOnce(new Error("unavailable"));
    await click(".mini-login-button");
    await vi.advanceTimersByTimeAsync(2000);
    expect(mocks.clearToken).toHaveBeenCalledWith("unauthorized");
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(el.textContent).toContain("login.loginFailed");
  });

  it("sends unmatched users back to the original login choices without registering", async () => {
    mount();
    mocks.fetch
      .mockResolvedValueOnce(response(code))
      .mockResolvedValueOnce(response({ status: "fallback" }));
    await click(".mini-login-button");
    await vi.advanceTimersByTimeAsync(2000);
    expect(el.textContent).toContain("login.miniFallback");
    expect(el.querySelector("img")).toBeNull();
    await click(".mini-login button");
    expect(button(".wechat-login-button").disabled).toBe(false);
    expect(mocks.acceptToken).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it("does not overlap polls or accept a late confirmation after close", async () => {
    mount();
    const delayed = deferred();
    mocks.fetch
      .mockResolvedValueOnce(response(code))
      .mockReturnValueOnce(delayed.promise);
    await click(".mini-login-button");
    await vi.advanceTimersByTimeAsync(9000);
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    await click(".close");
    delayed.resolve(response(confirmed));
    await vi.advanceTimersByTimeAsync(5000);
    expect(mocks.fetch).toHaveBeenCalledTimes(3);
    expect(mocks.acceptToken).not.toHaveBeenCalled();
  });

  it("cancels a late start after unmount", async () => {
    mount();
    const delayed = deferred();
    mocks.fetch.mockReturnValueOnce(delayed.promise);
    await click(".mini-login-button");
    app?.unmount();
    app = undefined;
    delayed.resolve(response(code));
    await vi.advanceTimersByTimeAsync(10000);
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    expect(mocks.fetch).toHaveBeenLastCalledWith(
      "/api/v1/wechat/mini/cancel",
      expect.objectContaining({ body: JSON.stringify(session) })
    );
  });

  it("expires locally, permits manual refresh, and ignores confirmation of the old code", async () => {
    mount();
    const delayed = deferred();
    mocks.fetch
      .mockResolvedValueOnce(response({ ...code, expiresIn: 3 }))
      .mockReturnValueOnce(delayed.promise);
    await click(".mini-login-button");
    await vi.advanceTimersByTimeAsync(3000);
    expect(el.textContent).toContain("login.loginCodeExpired");
    expect(el.querySelector("img")).toBeNull();
    mocks.fetch.mockResolvedValueOnce(response(nextCode));
    await click(".mini-login button");
    delayed.resolve(response(confirmed));
    await vi.advanceTimersByTimeAsync(1000);
    expect(el.textContent).toContain(nextCode.checkNumber);
    expect(mocks.acceptToken).not.toHaveBeenCalled();
  });

  it.each([
    { status: "expired" },
    { status: "confirmed" },
    { status: "unknown" },
  ])("stops on $status without a valid token", async (result) => {
    mount();
    mocks.fetch
      .mockResolvedValueOnce(response(code))
      .mockResolvedValueOnce(response(result));
    await click(".mini-login-button");
    await vi.advanceTimersByTimeAsync(9000);
    expect(el.textContent).toContain(
      result.status === "expired"
        ? "login.loginCodeExpired"
        : "login.loginFailed"
    );
    expect(el.querySelector("img")).toBeNull();
    expect(mocks.acceptToken).not.toHaveBeenCalled();
  });

  it("stops browser polling and cancels when the page is hidden by navigation", async () => {
    mount();
    mocks.fetch.mockResolvedValueOnce(response(code));
    await click(".mini-login-button");
    window.dispatchEvent(new Event("pagehide"));
    await vi.advanceTimersByTimeAsync(5000);
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    expect(mocks.fetch).toHaveBeenLastCalledWith(
      "/api/v1/wechat/mini/cancel",
      expect.objectContaining({
        keepalive: true,
        body: JSON.stringify(session),
      })
    );
  });

  it("keeps an old in-flight official poll from signing in over the mini code", async () => {
    mount();
    const delayed = deferred();
    mocks.refresh.mockReturnValueOnce(delayed.promise);
    await click(".wechat-login-button");
    await vi.advanceTimersByTimeAsync(7000);
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    await click(".close");
    mocks.fetch.mockResolvedValueOnce(response(code));
    await click(".mini-login-button");
    delayed.resolve({
      data: { message: "signin", token: "stale", success: true },
    });
    await vi.advanceTimersByTimeAsync(1000);
    expect(mocks.loginByWechat).not.toHaveBeenCalled();
    expect(el.textContent).toContain("000042");
  });

  it("keeps a failed or malformed start retryable without exposing response details", async () => {
    mount();
    mocks.fetch.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ error: session.browserKey }),
    });
    await click(".mini-login-button");
    expect(el.textContent).toContain("login.loginFailed");
    expect(el.innerHTML).not.toContain(session.browserKey);
    mocks.fetch.mockResolvedValueOnce(
      response({ ...code, image: "data:image/jpeg;base64,QUJD" })
    );
    await click(".mini-login button");
    expect(el.textContent).toContain("000042");
  });

  it("never renders a server-provided remote image URL", async () => {
    mount();
    mocks.fetch.mockResolvedValueOnce(
      response({ ...code, image: "https://evil.test/track" })
    );
    await click(".mini-login-button");
    expect(el.querySelector("img")).toBeNull();
    expect(el.textContent).toContain("login.loginFailed");
  });
});
