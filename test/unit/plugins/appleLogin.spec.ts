import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, ref, resolveComponent, type App } from "vue";
import { registerAppleLogin } from "@/plugins/appleLogin";

const imports = vi.hoisted(() => ({ count: 0 }));
vi.mock("vue-apple-login", async (importOriginal) => {
  imports.count++;
  // Keep the package's real install, render, callback and lifecycle implementations.
  return importOriginal<typeof import("vue-apple-login")>();
});

const sdkUrl =
  "https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js";
const mounted = new Set<App>();
let scripts: DocumentFragment;

beforeEach(() => {
  // The script never enters a live document. Events are triggered in this test only.
  scripts = document.createDocumentFragment();
  vi.spyOn(document.head, "appendChild").mockImplementation((node) =>
    scripts.appendChild(node)
  );
});

afterEach(() => {
  for (const app of mounted) app.unmount();
  mounted.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function hostApp(show = true) {
  const visible = ref(show);
  const onFailure = vi.fn();
  const error = vi.fn();
  const element = document.createElement("div");
  const app = createApp(() =>
    h("main", [
      h("button", "Local sign-in"),
      visible.value
        ? h(resolveComponent("VueAppleLogin"), { onFailure, color: "white" })
        : null,
    ])
  );
  registerAppleLogin(app);
  app.config.errorHandler = error;
  app.mount(element);
  mounted.add(app);
  return { app, element, error, onFailure, visible };
}

function installSdk() {
  const init = vi.fn();
  vi.stubGlobal("AppleID", { auth: { init } });
  return init;
}

function pendingScript() {
  expect(scripts.querySelectorAll("script")).toHaveLength(1);
  return scripts.querySelector("script")!;
}

async function expectReady(element: HTMLElement) {
  await vi.waitFor(
    () => {
      const button = element.querySelector("#appleid-signin");
      expect(button?.getAttribute("data-color")).toBe("white");
    },
    { interval: 5 }
  );
}

describe("VueAppleLogin lazy registration", () => {
  it("keeps the plugin and SDK lazy and resolves the registered component on demand", async () => {
    const before = imports.count;
    const { app, element, visible, error } = hostApp(false);
    await nextTick();
    const registration = app.component("VueAppleLogin");
    expect(registration).toBeDefined();
    expect(imports.count).toBe(before);
    expect(scripts.childElementCount).toBe(0);

    visible.value = true;
    await nextTick();
    const script = pendingScript();
    expect(script.src).toBe(sdkUrl);
    expect(script.async).toBe(true);
    expect(script.referrerPolicy).toBe("no-referrer");
    expect(element.querySelector("#appleid-signin")).toBeNull();
    const init = installSdk();
    script.dispatchEvent(new Event("load"));
    await expectReady(element);
    expect(script.onload).toBeNull();
    expect(script.onerror).toBeNull();
    expect(imports.count).toBe(1);
    expect(app.component("VueAppleLogin")).toBe(registration);
    expect(init).toHaveBeenCalledWith({
      clientId: "com.mrpp.www",
      redirectURI: window.location.origin,
      scope: "name email",
      state: expect.any(String),
      usePopup: true,
    });
    expect(error).not.toHaveBeenCalled();
  });

  it("uses a ready SDK and removes the same document listeners on Vue 3 unmount", async () => {
    installSdk();
    const add = vi.spyOn(document, "addEventListener");
    const remove = vi.spyOn(document, "removeEventListener");
    const { app, element, onFailure } = hostApp();
    await expectReady(element);
    expect(scripts.childElementCount).toBe(0);
    document.dispatchEvent(new CustomEvent("AppleIDSignInOnFailure"));
    expect(onFailure).toHaveBeenCalledOnce();
    app.unmount();
    mounted.delete(app);
    for (const name of ["AppleIDSignInOnSuccess", "AppleIDSignInOnFailure"]) {
      const listener = add.mock.calls.find(([event]) => event === name)?.[1];
      expect(listener).toBeTypeOf("function");
      expect(remove).toHaveBeenCalledWith(name, listener);
    }
    document.dispatchEvent(new CustomEvent("AppleIDSignInOnFailure"));
    expect(onFailure).toHaveBeenCalledOnce();
  });

  it("shares one pending SDK request across simultaneous hosts", async () => {
    const first = hostApp();
    const second = hostApp();
    const script = pendingScript();
    const init = installSdk();
    script.dispatchEvent(new Event("load"));
    await Promise.all([
      expectReady(first.element),
      expectReady(second.element),
    ]);
    expect(init).toHaveBeenCalledTimes(2);
  });

  it.each(["error", "invalid SDK", "timeout"])(
    "cleans failed script and permits another load after %s",
    async (reason) => {
      vi.useFakeTimers();
      if (reason === "invalid SDK") vi.stubGlobal("AppleID", { auth: {} });
      const { error, element } = hostApp();
      const script = pendingScript();
      if (reason === "timeout") {
        await vi.advanceTimersByTimeAsync(12000);
      } else {
        script.dispatchEvent(new Event(reason === "error" ? "error" : "load"));
      }
      expect(script.parentNode).toBeNull();
      expect(script.onload).toBeNull();
      expect(script.onerror).toBeNull();
      expect(vi.getTimerCount()).toBe(0);
      vi.useRealTimers();
      await vi.waitFor(() => expect(error).toHaveBeenCalledOnce(), {
        interval: 5,
      });
      expect(error.mock.calls[0][0]).toMatchObject({
        message: "Apple sign-in SDK unavailable",
      });
      expect(element.textContent).toContain("Local sign-in");
      expect(element.querySelector("#appleid-signin")).toBeNull();

      const retry = hostApp();
      const next = pendingScript();
      expect(next).not.toBe(script);
      installSdk();
      next.dispatchEvent(new Event("load"));
      await expectReady(retry.element);
    }
  );
});
