// @vitest-environment-options {"url":"https://www.bujiaban.com/"}
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, nextTick, type Component } from "vue";
import RegistrationPage from "@/views/site/register/index.vue";
import LoginDialog from "@/components/Account/LoginDialog.vue";
import LoginForm from "@/components/LoginForm.vue";
import LoginPage from "@/views/site/login/index.vue";
import Wechat from "@/components/Account/Wechat.vue";
import {
  finishMiniBinding,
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
  session: 0,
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
    getSessionVersion: () => mocks.session,
    beginSignIn: () => {
      const owner = mocks.session;
      return () => {
        if (owner !== mocks.session) throw new Error("Sign-in superseded");
      };
    },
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
  window.history.replaceState({}, "");
  mocks.session = 0;
  mocks.acceptToken.mockImplementation(() => {
    mocks.session++;
  });
  mocks.clearToken.mockImplementation(() => {
    mocks.session++;
  });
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
        .mockResolvedValueOnce(response({ status: "unbound" }));
      await click(".mini-login-button");
      expect(el.querySelector(".site")?.textContent).toBe("d.dev.xrugc.com");
      expect(el.querySelector(".check-number")?.textContent).toBe(
        code.checkNumber
      );
      await vi.advanceTimersByTimeAsync(2000);
      expect(el.textContent).toContain("login.miniBindFallback");
      expect(button(".bind-entry")).not.toBeNull();
      expect(mocks.getQrcode).not.toHaveBeenCalled();
    }
  );

  it.each(["signin", "signup"])(
    "handles official %s without forwarding sign-up credentials when mini login is disabled",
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
        expect(mocks.push).toHaveBeenCalledWith("/home/index");
      } else {
        expect(mocks.push).not.toHaveBeenCalled();
        expect(mocks.loginByWechat).not.toHaveBeenCalled();
        expect(el.textContent).toContain("login.miniRegistrationClosed");
        expect(el.innerHTML).not.toContain("legacy-result");
      }
      expect(mocks.fetch).not.toHaveBeenCalled();
    }
  );

  it.each([
    ["https://d.dev.xrugc.com", false],
    ["https://www.bujiaban.com", true],
    ["http://localhost:3001", true],
    ["https://other.example.org", true],
  ] as const)(
    "explains registration is unavailable on %s without requesting a scan",
    async (origin, enabled) => {
      vi.stubGlobal("window", { location: new URL(origin) });
      mocks.query = { invite: "discard-code", token: "discard-token" };
      mount({ wechatMiniLogin: enabled }, RegistrationPage);
      await nextTick();
      expect(el.textContent).toContain("login.miniRegistrationClosed");
      expect(el.querySelector("form, input, .registration-scan")).toBeNull();
      expect(el.innerHTML).not.toContain("discard-");
      expect(mocks.fetch).not.toHaveBeenCalled();
    }
  );

  it.each(["bookmark", "official signup"])(
    "starts a fresh trial scan from %s without reusing a credential",
    async (source) => {
      vi.stubGlobal("window", {
        location: new URL("https://d.dev.xrugc.com"),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      });
      mocks.query = { invite: "discard-code", token: "discard-token" };
      mocks.fetch
        .mockResolvedValueOnce(
          response({ ...code, scene: "t_" + "a".repeat(30) })
        )
        .mockResolvedValueOnce(response({ status: "unbound" }));
      mount(
        { wechatMiniLogin: true, wechatLogin: true },
        source === "bookmark" ? RegistrationPage : Wechat
      );
      if (source === "official signup") {
        mocks.refresh.mockResolvedValue({
          data: { message: "signup", token: "old-token", success: true },
        });
        await click(".wechat-login-button");
        await vi.advanceTimersByTimeAsync(3000);
      }
      await vi.advanceTimersByTimeAsync(0);
      expect(mocks.fetch).toHaveBeenCalledTimes(1);
      expect(mocks.fetch.mock.calls[0][0]).toBe("/api/v1/wechat/mini/start");
      expect(JSON.parse(mocks.fetch.mock.calls[0][1].body)).toEqual({
        linkOnMiss: true,
      });
      expect(mocks.push).not.toHaveBeenCalled();
      expect(mocks.loginByWechat).not.toHaveBeenCalled();
      expect(el.querySelector(".check-number")?.textContent).toBe(
        code.checkNumber
      );
      await vi.advanceTimersByTimeAsync(2000);
      expect(button(".register-entry").disabled).toBe(false);
      expect(button(".bind-entry")).not.toBeNull();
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

  it("preserves a deep link when the approved scan hits a temporary profile failure", async () => {
    const redirect = "/plugins/phototype?pluginUrl=%2Fprefabs%3Fpage%3D2#list";
    mocks.query = { redirect };
    mount();
    mocks.fetch
      .mockResolvedValueOnce(response(code))
      .mockResolvedValueOnce(response(confirmed));
    mocks.getUserInfo.mockRejectedValueOnce({ response: { status: 503 } });
    await click(".mini-login-button");
    await vi.advanceTimersByTimeAsync(2000);
    expect(mocks.replace).toHaveBeenCalledWith({
      path: "/session/retry",
      state: { profileTarget: redirect },
      replace: true,
    });
    expect(mocks.acceptToken).toHaveBeenCalledOnce();
    expect(mocks.clearToken).not.toHaveBeenCalled();
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
  });

  it("ignores confirmation of a previous scan after a different account signs in", async () => {
    const poll = deferred();
    mount();
    mocks.fetch
      .mockResolvedValueOnce(response(code))
      .mockReturnValueOnce(poll.promise);
    await click(".mini-login-button");
    await vi.advanceTimersByTimeAsync(2000);
    mocks.session++;
    poll.resolve(response(confirmed));
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.acceptToken).not.toHaveBeenCalled();
    expect(mocks.clearToken).not.toHaveBeenCalled();
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(el.querySelector(".mini-login")).toBeNull();
  });

  it("cannot navigate or log out the new session after a stale profile response", async () => {
    const profile = deferred();
    mount();
    mocks.fetch
      .mockResolvedValueOnce(response(code))
      .mockResolvedValueOnce(response(confirmed));
    mocks.getUserInfo.mockReturnValueOnce(profile.promise);
    await click(".mini-login-button");
    await vi.advanceTimersByTimeAsync(2000);
    expect(window.history.state).toEqual({
      signInStartedAt: expect.any(Number),
    });
    mocks.session++;
    profile.resolve(undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.clearToken).not.toHaveBeenCalled();
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(el.querySelector(".mini-login")).toBeNull();
  });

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

  it("allows a fresh scan after a failed account lookup cleared the session", async () => {
    mount();
    mocks.fetch
      .mockResolvedValueOnce(response(code))
      .mockResolvedValueOnce(response(confirmed))
      .mockResolvedValueOnce(response(nextCode))
      .mockResolvedValueOnce(response(confirmed));
    mocks.getUserInfo.mockRejectedValueOnce(new Error("unauthorized"));
    await click(".mini-login-button");
    await vi.advanceTimersByTimeAsync(2000);
    expect(mocks.clearToken).toHaveBeenCalledWith("unauthorized");
    await click(".mini-login button");
    expect(el.querySelector(".check-number")?.textContent).toBe(
      nextCode.checkNumber
    );
    await vi.advanceTimersByTimeAsync(2000);
    expect(mocks.acceptToken).toHaveBeenCalledTimes(2);
    expect(mocks.replace).toHaveBeenCalledWith("/home/index");
    expect(mocks.clearToken).toHaveBeenCalledOnce();
  });

  it("sends unmatched users back to the original login choices without registering", async () => {
    mount();
    mocks.fetch
      .mockResolvedValueOnce(response(code))
      .mockResolvedValueOnce(response({ status: "fallback" }));
    await click(".mini-login-button");
    await vi.advanceTimersByTimeAsync(2000);
    expect(el.textContent).toContain("login.miniFallback");
    expect(button(".bind-entry")).toBeNull();
    expect(button(".register-entry")).toBeNull();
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
    { status: "binding" },
    { status: "unbound" },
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

describe("One-scan linking on the development site", () => {
  const trial = "https://d.dev.xrugc.com";
  const loginQr = { ...code, scene: "t_" + "a".repeat(30) };
  const keys = { scene: loginQr.scene, browserKey: loginQr.browserKey };
  const username = "dev-user";
  const password = "  fixture-only-password  ";
  const newPassword = "Fiction-4827!";
  const field = (selector: string) =>
    el.querySelector<HTMLInputElement>(".bind-form input" + selector)!;
  const repeatPassword = () =>
    el.querySelectorAll<HTMLInputElement>(
      '.bind-form input[autocomplete="new-password"]'
    )[1];

  async function submit() {
    el.querySelector("form.bind-form")!.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true })
    );
    await vi.advanceTimersByTimeAsync(0);
    await nextTick();
  }

  async function scan(
    result: unknown = { status: "unbound" },
    expiresIn = 180
  ) {
    vi.stubGlobal("window", {
      location: new URL(trial),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    mount({ wechatMiniLogin: true, wechatLogin: false });
    mocks.fetch
      .mockResolvedValueOnce(response({ ...loginQr, expiresIn }))
      .mockResolvedValueOnce(response({ status: "scanned" }))
      .mockResolvedValueOnce(response(result));
    await click(".mini-login-button");
    expect(mocks.fetch).toHaveBeenNthCalledWith(
      1,
      "/api/v1/wechat/mini/start",
      expect.objectContaining({ body: JSON.stringify({ linkOnMiss: true }) })
    );
    expect(button(".bind-entry")).toBeNull();
    await vi.advanceTimersByTimeAsync(2000);
    expect(el.textContent).toContain("login.miniScanned");
    expect(el.querySelector(".bind-form")).toBeNull();
    await vi.advanceTimersByTimeAsync(2000);
  }

  function typeUsername(value: string) {
    const input = field('[autocomplete="username"]');
    input.value = value;
    input.dispatchEvent(new Event("input"));
  }

  function fill() {
    typeUsername("  " + username + "  ");
    const pass = field('[type="password"]');
    pass.value = password;
    return pass;
  }

  it.each([
    ["https://bujiaban.com", true],
    ["https://www.bujiaban.com", true],
    ["http://localhost:3001", true],
    ["https://d.dev.xrugc.com.attacker.test", true],
    [trial, false],
  ] as const)("refuses linking on %s with flag %s", async (origin, enabled) => {
    vi.stubGlobal("window", { location: new URL(origin) });
    mocks.flags = { wechatMiniLogin: enabled };
    await expect(
      finishMiniBinding(keys, username, password, true)
    ).rejects.toThrow("disabled");
    await expect(finishMiniBinding(keys, username, password)).rejects.toThrow(
      "disabled"
    );
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("signs a matched account into the development site without any extra form", async () => {
    await scan(confirmed);
    expect(mocks.fetch).toHaveBeenCalledTimes(3);
    expect(mocks.acceptToken).toHaveBeenCalledWith(
      { ...token, token: token.accessToken },
      "wechat"
    );
    expect(mocks.replace).toHaveBeenCalledWith("/home/index");
    expect(el.querySelector(".bind-form")).toBeNull();
  });

  it.each(["fallback", "binding", "cancelled", "expired"])(
    "never accepts %s as permission to link",
    async (status) => {
      await scan({ status });
      expect(el.querySelector(".bind-form")).toBeNull();
      expect(button(".register-entry")).toBeNull();
      if (status === "fallback") {
        expect(el.querySelector(".mini-login")).toBeNull();
        expect(el.querySelector('[role="alert"]')?.textContent).toContain(
          "login.miniUnavailable"
        );
        await vi.advanceTimersByTimeAsync(6000);
        expect(mocks.fetch).toHaveBeenCalledTimes(3);
      }
      expect(mocks.acceptToken).not.toHaveBeenCalled();
    }
  );

  it.each([false, true])(
    "uses only the approved scan through login, including after correcting a form (register %s)",
    async (register) => {
      await scan();
      if (register) await click(".register-entry");
      const enter = () => {
        const pass = fill();
        if (register) pass.value = repeatPassword().value = newPassword;
      };
      enter();
      mocks.fetch.mockResolvedValueOnce({
        ok: false,
        status: register ? 409 : 401,
      });
      await submit();
      expect(el.querySelector("img, [autocomplete=one-time-code]")).toBeNull();
      expect(mocks.acceptToken).not.toHaveBeenCalled();
      enter();
      mocks.fetch.mockResolvedValueOnce(response(confirmed));
      await submit();
      await vi.advanceTimersByTimeAsync(6000);
      expect(
        mocks.fetch.mock.calls.map(([url]) => url.split("/").at(-1))
      ).toEqual(["start", "poll", "poll", "bind-finish", "bind-finish"]);
      for (const [, options] of mocks.fetch.mock.calls.slice(3)) {
        const body = JSON.parse(options.body);
        expect(body).toMatchObject({
          ...keys,
          approved: true,
          linkOnMiss: true,
        });
        expect(body.register).toBe(register || undefined);
        expect(body).not.toHaveProperty("bindingCode");
      }
      expect(mocks.acceptToken).toHaveBeenCalledTimes(1);
      expect(mocks.getUserInfo).toHaveBeenCalledTimes(1);
      expect(mocks.replace).toHaveBeenCalledWith("/home/index");
      expect(el.querySelector(".mini-login")).toBeNull();
    }
  );

  it("keeps an official-account match on the original password form through a retry", async () => {
    await scan({ status: "unbound", existingOnly: true });
    expect(el.textContent).toContain("login.miniBindExistingOnly");
    expect(el.textContent).not.toContain("login.miniBindFallback");
    expect(button(".bind-entry").getAttribute("aria-pressed")).toBe("true");
    expect(button(".register-entry").disabled).toBe(true);
    await click(".register-entry");
    expect(el.querySelectorAll(".bind-form input")).toHaveLength(2);
    expect(fill().autocomplete).toBe("current-password");
    mocks.fetch.mockResolvedValueOnce({ ok: false, status: 401 });
    await submit();
    expect(el.textContent).toContain("login.invalidCredentials");
    expect(button(".register-entry").disabled).toBe(true);
    fill();
    mocks.fetch.mockResolvedValueOnce(response(confirmed));
    await submit();
    expect(
      mocks.fetch.mock.calls.map(([url]) => url.split("/").at(-1))
    ).toEqual(["start", "poll", "poll", "bind-finish", "bind-finish"]);
    for (const [, options] of mocks.fetch.mock.calls.slice(3)) {
      expect(JSON.parse(options.body)).toEqual({
        ...keys,
        username,
        password,
        approved: true,
        linkOnMiss: true,
      });
    }
    expect(mocks.acceptToken).toHaveBeenCalledWith(
      { ...token, token: token.accessToken },
      "wechat"
    );
    expect(mocks.replace).toHaveBeenCalledWith("/home/index");
  });

  it("allows registration again when a new scan has no linked account", async () => {
    await scan({ status: "unbound", existingOnly: true }, 5);
    expect(button(".register-entry").disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(el.textContent).toContain("login.loginCodeExpired");
    mocks.fetch
      .mockResolvedValueOnce(
        response({ ...loginQr, scene: "t_" + "b".repeat(30) })
      )
      .mockResolvedValueOnce(response({ status: "unbound" }));
    await click(".mini-login button");
    await vi.advanceTimersByTimeAsync(2000);
    expect(el.textContent).toContain("login.miniBindFallback");
    expect(button(".register-entry").disabled).toBe(false);
    await click(".register-entry");
    expect(el.querySelectorAll(".bind-form input")).toHaveLength(3);
  });

  it("retains the first scan and offers two fields with no extra code or checkbox", async () => {
    await scan();
    expect(el.textContent).toContain("login.miniBindFallback");
    expect(button(".bind-entry").getAttribute("aria-pressed")).toBe("true");
    expect(button(".register-entry").getAttribute("aria-pressed")).toBe(
      "false"
    );
    expect(el.querySelectorAll(".bind-form input")).toHaveLength(2);
    expect(el.querySelector(".check-number")).toBeNull();
    expect(el.querySelector("img")).toBeNull();
    expect(el.textContent).toContain("login.miniBindConsent");
    expect(el.textContent).toContain("login.miniBindConfirm");
    expect(el.innerHTML).not.toContain(loginQr.browserKey);
    const pass = fill();
    expect(pass.autocomplete).toBe("current-password");
    await vi.advanceTimersByTimeAsync(6000);
    expect(mocks.fetch).toHaveBeenCalledTimes(3);
    const request = deferred();
    mocks.fetch.mockReturnValueOnce(request.promise);
    const form = el.querySelector("form.bind-form")!;
    await submit();
    form.dispatchEvent(new Event("submit"));
    expect(pass.value).toBe("");
    expect(mocks.fetch).toHaveBeenCalledTimes(4);
    expect(mocks.fetch).toHaveBeenLastCalledWith(
      "/api/v1/wechat/mini/bind-finish",
      expect.objectContaining({
        method: "POST",
        redirect: "error",
        mode: "same-origin",
        cache: "no-store",
        credentials: "omit",
        keepalive: false,
        body: JSON.stringify({
          ...keys,
          username,
          password,
          approved: true,
          linkOnMiss: true,
        }),
      })
    );
    request.resolve(response(confirmed));
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.acceptToken).toHaveBeenCalledTimes(1);
    expect(mocks.replace).toHaveBeenCalledWith("/home/index");
    expect(el.querySelector(".mini-login")).toBeNull();
  });

  it("rejects blank, oversized and invalid account fields before transmission", async () => {
    await scan();
    for (const invalid of ["  ", "😀".repeat(256), "A\u0001B"]) {
      typeUsername(invalid);
      await submit();
      expect(el.textContent).toContain("login.miniBindInvalidUser");
    }
    const pass = fill();
    pass.value = "";
    await submit();
    pass.value = "x".repeat(1025);
    await submit();
    expect(mocks.fetch).toHaveBeenCalledTimes(3);
  });

  it("creates an account only after an explicit choice, password policy and matching confirmation", async () => {
    await scan();
    const old = fill();
    await click(".register-entry");
    expect(old.value).toBe("");
    expect(button(".register-entry").getAttribute("aria-pressed")).toBe("true");
    expect(el.textContent).toContain("login.miniRegisterConsent");
    expect(el.textContent).toContain("login.miniRegisterConfirm");
    expect(
      el.querySelector('.agreement a[href="/privacy-policy?tab=terms"]')
    ).not.toBeNull();
    expect(
      el.querySelector('.agreement a[href="/privacy-policy?tab=privacy"]')
    ).not.toBeNull();
    expect(el.querySelectorAll(".bind-form input")).toHaveLength(3);
    const pass = field('[type="password"]');
    expect(pass.value).toBe("");
    const repeat = repeatPassword();
    pass.value = repeat.value = "short";
    await submit();
    expect(el.textContent).toContain("passwordPolicy.minLength");
    pass.value = repeat.value = username + newPassword;
    await submit();
    expect(el.textContent).toContain("passwordPolicy.accountInfo");
    pass.value = newPassword;
    await submit();
    expect(el.textContent).toContain("login.rules.repassword.message2");
    expect(mocks.fetch).toHaveBeenCalledTimes(3);
    repeat.value = newPassword;
    mocks.fetch.mockResolvedValueOnce(response(confirmed));
    await submit();
    expect(mocks.fetch).toHaveBeenLastCalledWith(
      "/api/v1/wechat/mini/bind-finish",
      expect.objectContaining({
        body: JSON.stringify({
          ...keys,
          username,
          password: newPassword,
          approved: true,
          linkOnMiss: true,
          register: true,
        }),
      })
    );
    expect(pass.value).toBe("");
    expect(repeat.value).toBe("");
    expect(mocks.acceptToken).toHaveBeenCalledWith(
      { ...token, token: token.accessToken },
      "register"
    );
    expect(mocks.replace).toHaveBeenCalledWith("/home/index");
  });

  it.each([400, 409])(
    "allows rejected registration %i to switch to existing login on the same scan",
    async (status) => {
      await scan();
      await click(".register-entry");
      fill().value = repeatPassword().value = newPassword;
      mocks.fetch.mockResolvedValueOnce({ ok: false, status, json: vi.fn() });
      await submit();
      expect(el.textContent).toContain(
        status === 409
          ? "login.miniRegisterConflict"
          : "login.miniRegisterRejected"
      );
      expect(mocks.acceptToken).not.toHaveBeenCalled();
      await click(".bind-entry");
      expect(field('[type="password"]').value).toBe("");
      fill();
      mocks.fetch.mockResolvedValueOnce(response(confirmed));
      await submit();
      expect(mocks.fetch).toHaveBeenCalledTimes(5);
      expect(mocks.fetch).toHaveBeenLastCalledWith(
        "/api/v1/wechat/mini/bind-finish",
        expect.objectContaining({
          body: JSON.stringify({
            ...keys,
            username,
            password,
            approved: true,
            linkOnMiss: true,
          }),
        })
      );
      expect(mocks.acceptToken).toHaveBeenCalledWith(
        { ...token, token: token.accessToken },
        "wechat"
      );
    }
  );

  it.each([true, false])(
    "stops after an uncertain result without replay (register %s)",
    async (register) => {
      await scan();
      if (register) await click(".register-entry");
      const pass = fill();
      if (register) pass.value = repeatPassword().value = newPassword;
      mocks.fetch.mockRejectedValueOnce(new Error("timeout " + newPassword));
      await submit();
      await vi.advanceTimersByTimeAsync(30000);
      expect(el.textContent).toContain("login.miniBindUncertain");
      expect(el.textContent).toContain("login.miniPasswordLogin");
      expect(el.innerHTML).not.toContain(newPassword);
      expect(
        mocks.fetch.mock.calls.filter(([url]) => url.endsWith("bind-finish"))
      ).toHaveLength(1);
      expect(mocks.acceptToken).not.toHaveBeenCalled();
      await click(".mini-login button");
      expect(el.querySelector(".mini-login")).toBeNull();
    }
  );

  it.each([
    [400, "miniBindFailed"],
    [401, "invalidCredentials"],
    [409, "miniBindConflict"],
  ] as const)(
    "allows deliberate retry after HTTP %i without sending secrets to any other endpoint",
    async (status, message) => {
      await scan();
      const pass = fill();
      const json = vi.fn(async () => ({ error: password }));
      mocks.fetch.mockResolvedValueOnce({ ok: false, status, json });
      await submit();
      await vi.advanceTimersByTimeAsync(10000);
      expect(json).toHaveBeenCalledTimes(status === 409 ? 1 : 0);
      expect(el.textContent).toContain("login." + message);
      expect(pass.value).toBe("");
      expect(field('[type="password"]').value).toBe("");
      expect(field('[autocomplete="username"]').value).toBe(username);
      expect(el.innerHTML).not.toContain(password);
      expect(mocks.fetch).toHaveBeenCalledTimes(4);
      expect(mocks.acceptToken).not.toHaveBeenCalled();
      field('[type="password"]').value = "second-attempt";
      mocks.fetch.mockResolvedValueOnce(response(confirmed));
      await submit();
      expect(mocks.fetch).toHaveBeenCalledTimes(5);
      expect(mocks.fetch).toHaveBeenLastCalledWith(
        "/api/v1/wechat/mini/bind-finish",
        expect.objectContaining({
          body: JSON.stringify({
            ...keys,
            username,
            password: "second-attempt",
            approved: true,
            linkOnMiss: true,
          }),
        })
      );
      expect(mocks.acceptToken).toHaveBeenCalledTimes(1);
    }
  );

  it("requires a different username after an official-account owner mismatch", async () => {
    await scan({ status: "unbound", existingOnly: true });
    fill();
    mocks.fetch.mockResolvedValueOnce({
      ok: false,
      status: 409,
      json: async () => ({
        error: { code: "MINI_OWNER_MISMATCH", message: keys.browserKey },
      }),
    });
    await submit();
    expect(el.textContent).toContain("login.miniBindOwnerMismatch");
    expect(el.textContent).not.toContain("login.invalidCredentials");
    expect(el.innerHTML).not.toContain(keys.browserKey);
    expect(button(".bind-form button[native-type=submit]").disabled).toBe(true);
    fill();
    await submit();
    expect(mocks.fetch).toHaveBeenCalledTimes(4);
    typeUsername("original-account");
    await nextTick();
    expect(el.textContent).not.toContain("login.miniBindOwnerMismatch");
    expect(button(".bind-form button[native-type=submit]").disabled).toBe(
      false
    );
    mocks.fetch.mockResolvedValueOnce(response(confirmed));
    await submit();
    expect(mocks.fetch).toHaveBeenCalledTimes(5);
    expect(JSON.parse(mocks.fetch.mock.calls[4][1].body)).toMatchObject({
      ...keys,
      username: "original-account",
    });
    expect(mocks.acceptToken).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])(
    "allows only a manual retry after a short cooldown (register %s)",
    async (register) => {
      await scan(undefined, 10);
      if (register) await click(".register-entry");
      const enterPassword = () => {
        const pass = fill();
        if (register) pass.value = repeatPassword().value = newPassword;
      };
      enterPassword();
      const form = el.querySelector("form.bind-form")!;
      mocks.fetch.mockResolvedValueOnce({
        ok: false,
        status: 429,
        json: async () => ({
          error: {
            code: "RATE_LIMIT_EXCEEDED",
            retry_after: 3,
            message: password,
          },
        }),
      });
      await submit();
      expect(el.textContent).toContain("login.miniBindWait 3");
      expect(el.textContent).not.toContain("login.loginCodeExpiresIn");
      expect(el.innerHTML).not.toContain(password);
      expect(
        el.querySelector(".bind-form, .register-entry, .bind-entry")
      ).toBeNull();
      form.dispatchEvent(new Event("submit"));
      await vi.advanceTimersByTimeAsync(2000);
      expect(el.textContent).toContain("login.miniBindWait 1");
      await vi.advanceTimersByTimeAsync(1000);
      expect(mocks.fetch).toHaveBeenCalledTimes(4);
      expect(el.textContent).toContain("login.loginCodeExpiresIn 3");
      expect(field('[type="password"]').value).toBe("");
      expect(button(".register-entry").getAttribute("aria-pressed")).toBe(
        String(register)
      );
      enterPassword();
      mocks.fetch.mockResolvedValueOnce(response(confirmed));
      await submit();
      expect(mocks.fetch).toHaveBeenCalledTimes(5);
      expect(mocks.acceptToken).toHaveBeenCalledTimes(1);
    }
  );

  it("keeps the longer Retry-After countdown visible past QR expiry until a manual refresh", async () => {
    await scan(undefined, 6);
    fill();
    const json = vi.fn();
    mocks.fetch.mockResolvedValueOnce({
      ok: false,
      status: 429,
      headers: new Headers({ "Retry-After": "7" }),
      json,
    });
    await submit();
    expect(json).not.toHaveBeenCalled();
    expect(el.textContent).toContain("login.miniBindWaitRescan 7");
    expect(mocks.fetch).toHaveBeenLastCalledWith(
      "/api/v1/wechat/mini/cancel",
      expect.objectContaining({ body: JSON.stringify(keys) })
    );
    await vi.advanceTimersByTimeAsync(4000);
    expect(el.textContent).toContain("login.miniBindWaitRescan 3");
    expect(el.textContent).not.toContain("login.refreshLoginCode");
    await vi.advanceTimersByTimeAsync(3000);
    expect(el.textContent).toContain("login.refreshLoginCode");
    expect(mocks.fetch).toHaveBeenCalledTimes(5);
    mocks.fetch.mockResolvedValueOnce(response(loginQr));
    await click(".mini-login button");
    expect(mocks.fetch).toHaveBeenCalledTimes(6);
    expect(el.textContent).toContain("login.loginCodeExpiresIn 180");
  });

  it("does not invent a retry time or leak untrusted rate limit details", async () => {
    await scan();
    fill();
    mocks.fetch.mockResolvedValueOnce({
      ok: false,
      status: 429,
      headers: new Headers({ "Retry-After": "2.5" }),
      json: async () => ({
        error: {
          code: "RATE_LIMIT_EXCEEDED",
          retry_after: -2,
          message: password,
        },
      }),
    });
    await submit();
    expect(el.textContent).toContain("login.miniBindLimited");
    expect(el.innerHTML).not.toContain(password);
    expect(el.querySelector(".bind-form")).toBeNull();
    await vi.advanceTimersByTimeAsync(190000);
    expect(mocks.fetch).toHaveBeenCalledTimes(5);
  });

  it("does not reopen the binding form after closing a cooldown", async () => {
    await scan();
    fill();
    mocks.fetch.mockResolvedValueOnce({
      ok: false,
      status: 429,
      headers: new Headers({ "Retry-After": "2" }),
    });
    await submit();
    await click(".close");
    await vi.advanceTimersByTimeAsync(4000);
    expect(el.querySelector(".mini-login")).toBeNull();
    expect(mocks.fetch).toHaveBeenCalledTimes(5);
    expect(mocks.acceptToken).not.toHaveBeenCalled();
  });

  it("never retries a confirmed link when the subsequent navigation fails", async () => {
    await scan();
    fill();
    mocks.fetch.mockResolvedValueOnce(response(confirmed));
    mocks.replace.mockRejectedValueOnce(new Error("navigation failed"));
    await submit();
    expect(mocks.acceptToken).toHaveBeenCalledTimes(1);
    expect(el.textContent).toContain("login.miniBindUncertain");
    expect(el.querySelector(".bind-form")).toBeNull();
    expect(mocks.fetch).toHaveBeenCalledTimes(4);
  });

  it.each([
    ["expired", "login.loginCodeExpired"],
    ["cancelled", "login.miniCancelled"],
    ["fallback", "login.miniUnavailable"],
  ])(
    "stops on a terminal %s result from the server",
    async (status, message) => {
      await scan();
      fill();
      mocks.fetch.mockResolvedValueOnce(response({ status }));
      await submit();
      expect(el.textContent).toContain(message);
      expect(el.querySelector(".bind-form")).toBeNull();
      expect(mocks.acceptToken).not.toHaveBeenCalled();
      expect(mocks.fetch).toHaveBeenCalledTimes(4);
    }
  );

  it("keeps the original deadline even after a rejected submission", async () => {
    await scan(undefined, 5);
    fill();
    mocks.fetch.mockResolvedValueOnce({ ok: false, status: 401 });
    await submit();
    expect(el.textContent).toContain("login.invalidCredentials");
    await vi.advanceTimersByTimeAsync(1000);
    expect(el.textContent).toContain("login.loginCodeExpired");
    expect(mocks.fetch).toHaveBeenLastCalledWith(
      "/api/v1/wechat/mini/cancel",
      expect.objectContaining({ body: JSON.stringify(keys) })
    );
  });

  it("clears the password and cancels the original scan on close", async () => {
    await scan();
    const pass = fill();
    await click(".close");
    expect(pass.value).toBe("");
    expect(mocks.fetch).toHaveBeenLastCalledWith(
      "/api/v1/wechat/mini/cancel",
      expect.objectContaining({ body: JSON.stringify(keys) })
    );
    expect(JSON.stringify(mocks.fetch.mock.calls)).not.toContain(password);
  });

  it("ignores a delayed result after closing the binding dialog", async () => {
    await scan();
    fill();
    const request = deferred();
    mocks.fetch.mockReturnValueOnce(request.promise);
    await submit();
    app?.unmount();
    app = undefined;
    request.resolve(response(confirmed));
    await vi.advanceTimersByTimeAsync(5000);
    expect(mocks.fetch).toHaveBeenLastCalledWith(
      "/api/v1/wechat/mini/cancel",
      expect.objectContaining({ body: JSON.stringify(keys) })
    );
    expect(mocks.acceptToken).not.toHaveBeenCalled();
  });
});
