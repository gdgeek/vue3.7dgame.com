import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { PluginSystem } from "@/plugin-system/core/PluginSystem";
import { PLUGIN_HANDSHAKE_TIMEOUT } from "@/plugin-system/core/PluginMount";
import { PLUGIN_READ_TIMEOUT } from "@/plugin-system/services/pluginRead";
import { getSystemAdminPluginList } from "@/plugin-system/services/systemAdminApi";
import authClient from "@/services/auth/authClient";
import type { PluginManifest } from "@/plugin-system/types";

vi.mock("@/services/auth/authClient", () => ({
  default: {
    getAccessToken: vi.fn(() => "fixture"),
    onTokenChanged: vi.fn(() => vi.fn()),
  },
}));
vi.mock("@/plugin-system/services/systemAdminApi", () => ({
  getSystemAdminPluginList: vi.fn(),
}));

const plugin: PluginManifest = {
  id: "tools",
  name: "Tools",
  icon: "Tools",
  description: "test",
  enabled: true,
  order: 1,
  version: "1",
  url: "https://plugin.example.test/app",
  allowedOrigin: "https://plugin.example.test",
  group: "base",
  accessScope: "auth-only",
};
const config = (plugins: PluginManifest[]) => ({
  version: "1",
  menuGroups: [],
  plugins,
});
function catalogResponse(plugins: PluginManifest[]) {
  return { data: { data: config(plugins) } } as Awaited<
    ReturnType<typeof getSystemAdminPluginList>
  >;
}
let system: PluginSystem;
let container: HTMLDivElement;
const api = vi.mocked(getSystemAdminPluginList);
const ready = (
  source: Window | null,
  origin = plugin.allowedOrigin,
  session?: unknown
) => {
  window.dispatchEvent(
    new MessageEvent("message", {
      origin,
      source,
      data: {
        type: "PLUGIN_READY",
        id: "ready",
        payload: session === undefined ? {} : { handshakeSession: session },
      },
    })
  );
};
const message = (
  source: Window,
  data: Record<string, unknown>,
  origin = plugin.allowedOrigin
) => {
  window.dispatchEvent(new MessageEvent("message", { source, origin, data }));
};
const startHandshake = (
  source: Window,
  id = "document-1",
  handshakeSession?: string
) => {
  message(source, {
    type: "PLUGIN_READY",
    id,
    payload: { initAck: true, ...(handshakeSession && { handshakeSession }) },
  });
};
const ack = (
  source: Window,
  requestId = "document-1",
  handshakeSession?: string
) => {
  message(source, {
    type: "INIT_ACK",
    id: "received",
    requestId,
    ...(handshakeSession && { payload: { handshakeSession } }),
  });
};
const mount = async (hasAccess?: () => boolean) => {
  await system.loadPlugin("tools", container, undefined, hasAccess);
  const frame = container.querySelector("iframe")!;
  const source = frame.contentWindow!;
  const post = vi.spyOn(source, "postMessage").mockImplementation(() => {});
  return { frame, source, post };
};

beforeEach(() => {
  vi.useFakeTimers();
  api.mockReset().mockResolvedValue(catalogResponse([]));
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({ ok: true, json: async () => config([plugin]) })
  );
  system = new PluginSystem();
  container = document.createElement("div");
  document.body.appendChild(container);
});
afterEach(async () => {
  await system.destroy();
  container.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("plugin iframe readiness with the real registry, DOM loader and window message bus", () => {
  it("does not count navigation, unrelated windows or a malformed session as readiness", async () => {
    await system.initialize();
    const { frame, source, post } = await mount();
    const result = system.waitForReady("tools");
    frame.dispatchEvent(new Event("load"));
    ready(window);
    ready(source, "https://other.example.test");
    ready(source, plugin.allowedOrigin, "bad");
    for (const payload of [null, 1, "bad", []]) {
      window.dispatchEvent(
        new MessageEvent("message", {
          source,
          origin: plugin.allowedOrigin,
          data: { type: "PLUGIN_READY", id: "malformed", payload },
        })
      );
    }
    expect(system.getPluginState("tools")).toBe("loading");
    expect(post).not.toHaveBeenCalled();
    ready(source, plugin.allowedOrigin, "valid-handshake-session-1");
    ready(source);
    expect(await result).toBe("ready");
    expect(post).toHaveBeenCalledOnce();
    expect(post).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "INIT",
        payload: expect.objectContaining({
          handshakeSession: "valid-handshake-session-1",
        }),
      }),
      plugin.allowedOrigin
    );
    await vi.advanceTimersByTimeAsync(PLUGIN_HANDSHAKE_TIMEOUT);
    expect(system.getPluginState("tools")).toBe("active");
  });

  it("only activates the registered window after an acknowledgement for its own handshake", async () => {
    await system.initialize();
    const { source, post } = await mount();
    const session = "valid-handshake-session-1";
    const handler = vi.fn();
    const unsubscribe = system.onPluginEvent(handler);
    const event = {
      type: "EVENT",
      id: "route",
      payload: { handshakeSession: session },
    };
    ack(source, "document-1", session);
    startHandshake(source, "document-1", session);
    startHandshake(source, "document-2", session);
    expect(post).toHaveBeenCalledOnce();
    expect(post).toHaveBeenCalledWith(
      expect.objectContaining({ type: "INIT", requestId: "document-1" }),
      plugin.allowedOrigin
    );
    const foreign = {
      type: "INIT_ACK",
      id: "received",
      requestId: "document-1",
      payload: { handshakeSession: session },
    };
    message(source, foreign, "https://other.example.test");
    message(window, foreign);
    ack(source, "document-2", session);
    ack(source);
    ack(source, "document-1", "valid-handshake-session-2");
    ack(source, "document-1", "bad");
    message(source, event);
    expect(handler).not.toHaveBeenCalled();
    expect(system.getPluginState("tools")).toBe("loading");
    ack(source, "document-1", session);
    expect(await system.waitForReady("tools")).toBe("ready");
    message(source, event);
    expect(handler).toHaveBeenCalledOnce();
    unsubscribe();
    await vi.advanceTimersByTimeAsync(PLUGIN_HANDSHAKE_TIMEOUT);
    expect(post).toHaveBeenCalledOnce();
  });

  it("pauses retries while hidden, preserves the original timeout and cleans up after lost ACKs", async () => {
    vi.spyOn(performance, "now").mockImplementation(() => Date.now());
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    await system.initialize();
    const { source, post, frame } = await mount();
    const result = system.waitForReady("tools");
    await vi.advanceTimersByTimeAsync(400);
    startHandshake(source);
    await vi.advanceTimersByTimeAsync(450);
    hidden.mockReturnValue(true);
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(60000);
    expect(post).toHaveBeenCalledOnce();
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event("visibilitychange"));
    for (const [index, wait] of [150, 1500, 3000].entries()) {
      await vi.advanceTimersByTimeAsync(wait - 1);
      expect(post).toHaveBeenCalledTimes(index + 1);
      await vi.advanceTimersByTimeAsync(1);
      expect(post).toHaveBeenCalledTimes(index + 2);
    }
    await vi.advanceTimersByTimeAsync(PLUGIN_HANDSHAKE_TIMEOUT - 5501);
    expect(post).toHaveBeenCalledTimes(4);
    expect(frame.isConnected).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toBe("init-timeout");
    expect(frame.isConnected).toBe(false);
    expect(post.mock.calls.map(([msg]) => msg.type)).toEqual([
      "INIT",
      "INIT",
      "INIT",
      "INIT",
      "DESTROY",
    ]);
    ack(source);
    expect(system.getPluginState("tools")).toBe("error");
  });

  it("keeps INIT and retries behind the access gate and resolves the current token at send time", async () => {
    await system.initialize();
    let allowed = false;
    const { source, post } = await mount(() => allowed);
    startHandshake(source);
    expect(post).not.toHaveBeenCalled();
    allowed = true;
    system.resumeAfterAuthorization("tools");
    expect(post).toHaveBeenCalledOnce();
    allowed = false;
    ack(source);
    await vi.advanceTimersByTimeAsync(2200);
    expect(post).toHaveBeenCalledOnce();
    expect(system.getPluginState("tools")).toBe("loading");
    allowed = true;
    vi.mocked(authClient.getAccessToken).mockReturnValueOnce("current");
    system.resumeAfterAuthorization("tools");
    expect(post).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: "INIT",
        requestId: "document-1",
        payload: expect.objectContaining({ token: "current" }),
      }),
      plugin.allowedOrigin
    );
    ack(source);
    expect(await system.waitForReady("tools")).toBe("ready");
    await vi.advanceTimersByTimeAsync(PLUGIN_HANDSHAKE_TIMEOUT);
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("discards pending deliveries and a late ACK when the same plugin is mounted again", async () => {
    await system.initialize();
    const old = await mount();
    const original = system.waitForReady("tools");
    startHandshake(old.source);
    await system.unloadPlugin("tools");
    expect(await original).toBe("cancelled");
    const next = await mount();
    startHandshake(next.source, "document-2");
    ack(old.source, "document-2");
    ack(next.source, "document-1");
    expect(system.getPluginState("tools")).toBe("loading");
    await vi.advanceTimersByTimeAsync(600);
    ack(next.source, "document-2");
    expect(await system.waitForReady("tools")).toBe("ready");
    await vi.advanceTimersByTimeAsync(PLUGIN_HANDSHAKE_TIMEOUT);
    expect(next.post).toHaveBeenCalledTimes(2);
    expect(old.post.mock.calls.map(([msg]) => msg.type)).toEqual([
      "INIT",
      "DESTROY",
    ]);
  });

  it("removes a silent iframe on timeout, ignores late messages and accepts a retry", async () => {
    await system.initialize();
    const old = await mount();
    const result = system.waitForReady("tools");
    await vi.advanceTimersByTimeAsync(PLUGIN_HANDSHAKE_TIMEOUT);
    expect(await result).toBe("timeout");
    expect(old.frame.isConnected).toBe(false);
    expect(system.getPluginState("tools")).toBe("error");
    const replacement = await mount();
    ready(old.source);
    expect(replacement.post).not.toHaveBeenCalled();
    ready(replacement.source);
    expect(await system.waitForReady("tools")).toBe("ready");
    expect(replacement.post).toHaveBeenCalledOnce();
  });

  it("cancels a loading instance before a second mount of the same ID", async () => {
    await system.initialize();
    const old = await mount();
    const waiting = system.waitForReady("tools");
    await system.unloadPlugin("tools");
    expect(await waiting).toBe("cancelled");
    const current = await mount();
    ready(current.source);
    ready(old.source);
    await vi.advanceTimersByTimeAsync(PLUGIN_HANDSHAKE_TIMEOUT);
    expect(current.frame.isConnected).toBe(true);
    expect(current.post).toHaveBeenCalledOnce();
    expect(system.getPluginState("tools")).toBe("active");
  });

  it("reattaches its message listener when the same singleton is initialized after destruction", async () => {
    await system.initialize();
    const old = await mount();
    await system.destroy();
    await system.initialize();
    const current = await mount();
    ready(old.source);
    ready(current.source);
    expect(current.post).toHaveBeenCalledOnce();
    expect(system.getPluginState("tools")).toBe("active");
    expect(api).toHaveBeenCalledTimes(2);
  });

  it("a blocked config source times out, then recovers without losing an active local frame", async () => {
    api.mockImplementationOnce(() => new Promise(() => {}));
    const init = system.initialize();
    await vi.advanceTimersByTimeAsync(PLUGIN_READ_TIMEOUT);
    await init;
    expect(system.incompleteConfig).toBe(true);
    expect(api.mock.calls[0][0]?.aborted).toBe(true);
    const first = await mount();
    ready(first.source);
    api.mockResolvedValue(catalogResponse([{ ...plugin, id: "second" }]));
    await system.recoverConfig();
    expect(system.incompleteConfig).toBe(false);
    expect(system.getAllPlugins()).toHaveLength(2);
    expect(first.frame.isConnected).toBe(true);
    expect(system.getPluginState("tools")).toBe("active");
    expect(first.post).toHaveBeenCalledOnce();
  });

  it("never sends a new sign-in token to a previous account's frame", async () => {
    await system.initialize();
    const first = await mount();
    ready(first.source);
    const change = vi.mocked(authClient.onTokenChanged).mock.calls.at(-1)![0];
    change(
      {
        token: "next-account",
        accessToken: "next-account",
        refreshToken: "",
        expires: "",
      },
      {
        reason: "login",
        provider: "legacy",
      }
    );
    expect(first.frame.isConnected).toBe(false);
    expect(first.post.mock.calls.map(([message]) => message.type)).toEqual([
      "INIT",
      "DESTROY",
    ]);
    expect(system.getAllPlugins()).toEqual([]);
  });

  it("does not revive a registry destroyed while a config read is pending", async () => {
    api.mockImplementationOnce(() => new Promise(() => {}));
    const init = system.initialize();
    await system.destroy();
    await init;
    expect(system.getAllPlugins()).toHaveLength(0);
    await system.initialize();
    expect(system.getAllPlugins()).toHaveLength(1);
  });

  it("only spends its handshake timeout while visible and releases the listener on success", async () => {
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    const remove = vi.spyOn(document, "removeEventListener");
    await system.initialize();
    const first = await mount();
    await vi.advanceTimersByTimeAsync(5_000);
    hidden.mockReturnValue(true);
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(45_000);
    expect(first.frame.isConnected).toBe(true);
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(PLUGIN_HANDSHAKE_TIMEOUT - 5_001);
    ready(first.source);
    expect(await system.waitForReady("tools")).toBe("ready");
    expect(remove).toHaveBeenCalledWith(
      "visibilitychange",
      expect.any(Function)
    );
    await vi.advanceTimersByTimeAsync(PLUGIN_HANDSHAKE_TIMEOUT);
    expect(first.frame.isConnected).toBe(true);
  });

  it("starts the clock when a background tab returns, without granting access on visibility alone", async () => {
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    await system.initialize();
    const { post, frame } = await mount();
    const waiting = system.waitForReady("tools");
    await vi.advanceTimersByTimeAsync(PLUGIN_HANDSHAKE_TIMEOUT);
    expect(frame.isConnected).toBe(true);
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(PLUGIN_HANDSHAKE_TIMEOUT);
    expect(await waiting).toBe("timeout");
    expect(post).not.toHaveBeenCalled();
    expect(frame.isConnected).toBe(false);
  });
});
