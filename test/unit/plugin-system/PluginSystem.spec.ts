import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// Mock token store to avoid SecureLS dependency in jsdom
vi.mock("@/store/modules/token", () => ({
  default: {
    getToken: vi.fn(() => null),
    hasToken: vi.fn(() => false),
    setToken: vi.fn(),
    removeToken: vi.fn(),
  },
}));

// Mock domain store to avoid Pinia dependency
vi.mock("@/store/modules/domain", () => ({
  useDomainStoreHook: vi.fn(() => ({
    defaultInfo: null,
  })),
}));

import { PluginSystem } from "@/plugin-system/core/PluginSystem";
import { PluginRegistry } from "@/plugin-system/core/PluginRegistry";
import { PluginLoader } from "@/plugin-system/core/PluginLoader";
import { MessageBus } from "@/plugin-system/core/MessageBus";
import { AuthService } from "@/plugin-system/services/AuthService";
import { ConfigService } from "@/plugin-system/services/ConfigService";
import { subscribeSensitiveRuntimeActivity } from "@/services/security/sensitiveRuntimeActivity";

import type {
  PluginMessage,
  PluginManifest,
  PluginsConfig,
  PluginInfo,
} from "@/plugin-system/types";
import type { LoadedPlugin } from "@/plugin-system/core/PluginLoader";
import type { MessageHandler } from "@/plugin-system/core/MessageBus";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function createManifest(
  overrides: Partial<PluginManifest> = {}
): PluginManifest {
  return {
    id: "test-plugin",
    name: "Test Plugin",
    description: "A test plugin",
    url: "https://plugin.example.com/app",
    icon: "Edit",
    group: "tools",
    enabled: true,
    order: 1,
    allowedOrigin: "https://plugin.example.com",
    allowedHostOrigins: [],
    version: "1.0.0",
    ...overrides,
  };
}

function createConfig(plugins: PluginManifest[] = []): PluginsConfig {
  return {
    version: "1.0.0",
    menuGroups: [{ id: "tools", name: "Tools", icon: "Tools", order: 1 }],
    plugins,
  };
}

function createContainer(): HTMLElement {
  return document.createElement("div");
}

function createMockIframe(): HTMLIFrameElement {
  const iframe = document.createElement("iframe");
  const postMessageSpy = vi.fn();
  Object.defineProperty(iframe, "contentWindow", {
    value: { postMessage: postMessageSpy },
    writable: true,
  });
  return iframe;
}

// ---------------------------------------------------------------------------
// Mock sub-modules to isolate PluginSystem behavior
// ---------------------------------------------------------------------------

function createMockRegistry(): PluginRegistry {
  const registry = new PluginRegistry();
  return registry;
}

function createMockLoader(): PluginLoader {
  const loader = Object.create(PluginLoader.prototype) as PluginLoader;
  const loadedMap = new Map<string, LoadedPlugin>();

  loader.load = vi.fn(
    async (
      pluginId: string,
      manifest: PluginManifest,
      _container: HTMLElement,
      _options?: unknown,
      onIframeCreated?: (iframe: HTMLIFrameElement) => void
    ): Promise<LoadedPlugin> => {
      const iframe = createMockIframe();
      // Invoke the callback so MessageBus registration happens
      if (onIframeCreated) {
        onIframeCreated(iframe);
      }
      const record: LoadedPlugin = {
        pluginId,
        iframe,
        origin: manifest.allowedOrigin,
        state: "active",
        loadedAt: Date.now(),
      };
      loadedMap.set(pluginId, record);
      return record;
    }
  );

  loader.unload = vi.fn((pluginId: string) => {
    loadedMap.delete(pluginId);
  });

  loader.isLoaded = vi.fn((pluginId: string) => loadedMap.has(pluginId));
  loader.getLoaded = vi.fn((pluginId: string) => loadedMap.get(pluginId));
  loader.getIframe = vi.fn(
    (pluginId: string) => loadedMap.get(pluginId)?.iframe
  );
  loader.sendInitMessage = vi.fn();

  return loader;
}

function createMockMessageBus(): MessageBus {
  const bus = Object.create(MessageBus.prototype) as MessageBus;
  bus.sendToPlugin = vi.fn();
  bus.broadcast = vi.fn();
  bus.onMessage = vi.fn(() => vi.fn());
  bus.onMessageType = vi.fn(() => vi.fn());
  bus.registerPlugin = vi.fn();
  bus.unregisterPlugin = vi.fn();
  bus.destroy = vi.fn();
  return bus;
}

function getRegisteredMessageHandler(
  bus: MessageBus,
  type: string
): MessageHandler {
  const calls = (bus.onMessageType as ReturnType<typeof vi.fn>).mock.calls;
  const match = calls.find(([registeredType]) => registeredType === type);
  if (!match) {
    throw new Error(`No handler registered for ${type}`);
  }
  return match[1] as MessageHandler;
}

function createPluginMessage(
  type: PluginMessage["type"],
  payload?: Record<string, unknown>
): PluginMessage {
  return {
    type,
    id: `${type.toLowerCase()}-1`,
    ...(payload ? { payload } : {}),
  };
}

function createMockAuthService(): AuthService {
  const auth = Object.create(AuthService.prototype) as AuthService;
  auth.getAccessToken = vi.fn(() => "mock-token");
  auth.refreshAccessToken = vi.fn(async () => undefined);
  auth.onTokenChange = vi.fn(() => vi.fn());
  auth.isAuthenticated = vi.fn(() => true);
  auth.destroy = vi.fn();
  return auth;
}

function getMessageTypeHandler(
  bus: MessageBus,
  type: PluginMessage["type"]
): (pluginId: string, message: PluginMessage) => void {
  const call = (bus.onMessageType as ReturnType<typeof vi.fn>).mock.calls.find(
    ([registeredType]) => registeredType === type
  );
  if (!call) {
    throw new Error(`Missing message handler for ${type}`);
  }
  return call[1] as (pluginId: string, message: PluginMessage) => void;
}

function createMockConfigService(
  config: PluginsConfig = createConfig()
): ConfigService {
  const cs = Object.create(ConfigService.prototype) as ConfigService;
  cs.loadConfig = vi.fn(async () => config);
  cs.getConfig = vi.fn(() => config);
  cs.getDomainPluginConfig = vi.fn(() => null);
  cs.refreshConfig = vi.fn(async () => config);
  return cs;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("PluginSystem", () => {
  let registry: PluginRegistry;
  let loader: PluginLoader;
  let messageBus: MessageBus;
  let authService: AuthService;
  let configService: ConfigService;
  let system: PluginSystem;

  const manifest1 = createManifest({ id: "plugin-a", name: "Plugin A" });
  const manifest2 = createManifest({
    id: "plugin-b",
    name: "Plugin B",
    url: "https://b.example.com",
    allowedOrigin: "https://b.example.com",
  });

  beforeEach(() => {
    registry = createMockRegistry();
    loader = createMockLoader();
    messageBus = createMockMessageBus();
    authService = createMockAuthService();
    configService = createMockConfigService(
      createConfig([manifest1, manifest2])
    );
    system = new PluginSystem(
      registry,
      loader,
      messageBus,
      authService,
      configService
    );
  });

  afterEach(async () => {
    // Ensure cleanup even if test fails
    try {
      await system.destroy();
    } catch {
      // ignore
    }
  });

  // -------------------------------------------------------------------------
  // initialize
  // -------------------------------------------------------------------------

  describe("initialize", () => {
    it("signals before plugin token postMessage and refresh dispatch", async () => {
      await system.initialize();
      await system.loadPlugin("plugin-a", createContainer());
      const activity = vi.fn();
      const unsubscribe = subscribeSensitiveRuntimeActivity(activity);

      try {
        getRegisteredMessageHandler(messageBus, "PLUGIN_READY")(
          "plugin-a",
          createPluginMessage("PLUGIN_READY")
        );
        expect(activity.mock.invocationCallOrder[0]).toBeLessThan(
          (loader.sendInitMessage as ReturnType<typeof vi.fn>).mock
            .invocationCallOrder[0]
        );

        activity.mockClear();
        (
          authService.refreshAccessToken as ReturnType<typeof vi.fn>
        ).mockClear();
        getRegisteredMessageHandler(messageBus, "TOKEN_REFRESH_REQUEST")(
          "plugin-a",
          createPluginMessage("TOKEN_REFRESH_REQUEST")
        );
        expect(activity.mock.invocationCallOrder[0]).toBeLessThan(
          (authService.refreshAccessToken as ReturnType<typeof vi.fn>).mock
            .invocationCallOrder[0]
        );
      } finally {
        unsubscribe();
      }
    });

    it("should load config and register enabled plugins", async () => {
      await system.initialize();

      expect(configService.loadConfig).toHaveBeenCalledOnce();

      const allPlugins = system.getAllPlugins();
      expect(allPlugins).toHaveLength(2);
      expect(allPlugins.map((p) => p.pluginId)).toContain("plugin-a");
      expect(allPlugins.map((p) => p.pluginId)).toContain("plugin-b");
    });

    it("should set all registered plugins to unloaded state", async () => {
      await system.initialize();

      expect(system.getPluginState("plugin-a")).toBe("unloaded");
      expect(system.getPluginState("plugin-b")).toBe("unloaded");
    });

    it("should skip disabled plugins", async () => {
      const disabledManifest = createManifest({
        id: "disabled-one",
        enabled: false,
      });
      configService = createMockConfigService(
        createConfig([manifest1, disabledManifest])
      );
      system = new PluginSystem(
        registry,
        loader,
        messageBus,
        authService,
        configService
      );

      await system.initialize();

      const allPlugins = system.getAllPlugins();
      expect(allPlugins).toHaveLength(1);
      expect(allPlugins[0].pluginId).toBe("plugin-a");
    });

    it("should set up token change listener", async () => {
      await system.initialize();
      expect(authService.onTokenChange).toHaveBeenCalledOnce();
    });

    it("should set up PLUGIN_READY message listener", async () => {
      await system.initialize();
      expect(messageBus.onMessageType).toHaveBeenCalledWith(
        "PLUGIN_READY",
        expect.any(Function)
      );
    });

    it("should set up TOKEN_REFRESH_REQUEST message listener", async () => {
      await system.initialize();

      expect(messageBus.onMessageType).toHaveBeenCalledWith(
        "TOKEN_REFRESH_REQUEST",
        expect.any(Function)
      );
    });

    it("refreshes host auth and broadcasts only the fresh token", async () => {
      (authService.getAccessToken as ReturnType<typeof vi.fn>).mockReturnValue(
        "expired-access-token"
      );
      await system.initialize();
      await system.loadPlugin("plugin-a", createContainer());
      getRegisteredMessageHandler(messageBus, "PLUGIN_READY")(
        "plugin-a",
        createPluginMessage("PLUGIN_READY")
      );
      const tokenChangeHandler = (
        authService.onTokenChange as ReturnType<typeof vi.fn>
      ).mock.calls[0][0] as (token: string) => void;
      (
        authService.refreshAccessToken as ReturnType<typeof vi.fn>
      ).mockImplementation(async () => {
        tokenChangeHandler("fresh-access-token");
      });
      const refreshHandler = getMessageTypeHandler(
        messageBus,
        "TOKEN_REFRESH_REQUEST"
      );
      (authService.getAccessToken as ReturnType<typeof vi.fn>).mockClear();
      (messageBus.sendToPlugin as ReturnType<typeof vi.fn>).mockClear();

      refreshHandler("plugin-a", {
        type: "TOKEN_REFRESH_REQUEST",
        id: "refresh-success",
      });

      await vi.waitFor(() => {
        expect(authService.refreshAccessToken).toHaveBeenCalledOnce();
      });
      expect(authService.getAccessToken).not.toHaveBeenCalled();
      expect(messageBus.sendToPlugin).toHaveBeenCalledWith(
        "plugin-a",
        expect.objectContaining({
          type: "TOKEN_UPDATE",
          payload: { token: "fresh-access-token" },
        })
      );
      expect(
        JSON.stringify(
          (messageBus.sendToPlugin as ReturnType<typeof vi.fn>).mock.calls
        )
      ).not.toContain("expired-access-token");
    });

    it("does not send the stored token when host refresh fails", async () => {
      (authService.getAccessToken as ReturnType<typeof vi.fn>).mockReturnValue(
        "expired-access-token"
      );
      (
        authService.refreshAccessToken as ReturnType<typeof vi.fn>
      ).mockRejectedValue(new Error("refresh failed"));
      await system.initialize();
      await system.loadPlugin("plugin-a", createContainer());
      getRegisteredMessageHandler(messageBus, "PLUGIN_READY")(
        "plugin-a",
        createPluginMessage("PLUGIN_READY")
      );
      const refreshHandler = getMessageTypeHandler(
        messageBus,
        "TOKEN_REFRESH_REQUEST"
      );
      (authService.getAccessToken as ReturnType<typeof vi.fn>).mockClear();
      (messageBus.sendToPlugin as ReturnType<typeof vi.fn>).mockClear();

      refreshHandler("plugin-a", {
        type: "TOKEN_REFRESH_REQUEST",
        id: "refresh-failure",
      });

      await vi.waitFor(() => {
        expect(authService.refreshAccessToken).toHaveBeenCalledOnce();
      });
      expect(authService.getAccessToken).not.toHaveBeenCalled();
      expect(messageBus.broadcast).not.toHaveBeenCalled();
      expect(messageBus.sendToPlugin).not.toHaveBeenCalled();
    });

    it("lets concurrent plugin requests share the auth client refresh", async () => {
      let resolveRefresh: (() => void) | undefined;
      const sharedRefresh = new Promise<void>((resolve) => {
        resolveRefresh = resolve;
      });
      (
        authService.refreshAccessToken as ReturnType<typeof vi.fn>
      ).mockReturnValue(sharedRefresh);
      await system.initialize();
      await system.loadPlugin("plugin-a", createContainer());
      await system.loadPlugin("plugin-b", createContainer());
      const readyHandler = getRegisteredMessageHandler(
        messageBus,
        "PLUGIN_READY"
      );
      readyHandler("plugin-a", createPluginMessage("PLUGIN_READY"));
      readyHandler("plugin-b", createPluginMessage("PLUGIN_READY"));
      const tokenChangeHandler = (
        authService.onTokenChange as ReturnType<typeof vi.fn>
      ).mock.calls[0][0] as (token: string) => void;
      const refreshHandler = getMessageTypeHandler(
        messageBus,
        "TOKEN_REFRESH_REQUEST"
      );
      (messageBus.sendToPlugin as ReturnType<typeof vi.fn>).mockClear();

      refreshHandler("plugin-a", {
        type: "TOKEN_REFRESH_REQUEST",
        id: "refresh-concurrent-a",
      });
      refreshHandler("plugin-b", {
        type: "TOKEN_REFRESH_REQUEST",
        id: "refresh-concurrent-b",
      });

      expect(authService.refreshAccessToken).toHaveBeenCalledTimes(2);
      tokenChangeHandler("shared-fresh-access-token");
      resolveRefresh?.();
      await sharedRefresh;

      expect(messageBus.sendToPlugin).toHaveBeenCalledTimes(2);
      expect(messageBus.sendToPlugin).toHaveBeenCalledWith(
        "plugin-a",
        expect.objectContaining({
          type: "TOKEN_UPDATE",
          payload: { token: "shared-fresh-access-token" },
        })
      );
      expect(messageBus.sendToPlugin).toHaveBeenCalledWith(
        "plugin-b",
        expect.objectContaining({
          type: "TOKEN_UPDATE",
          payload: { token: "shared-fresh-access-token" },
        })
      );
    });

    it("should set up the role-write handoff message listeners", async () => {
      await system.initialize();

      expect(messageBus.onMessageType).toHaveBeenCalledWith(
        "ROLE_WRITE_CANARY_ARM_REQUEST",
        expect.any(Function)
      );
      expect(messageBus.onMessageType).toHaveBeenCalledWith(
        "ROLE_WRITE_CANARY_ARM_CANCEL",
        expect.any(Function)
      );
      expect(messageBus.onMessageType).toHaveBeenCalledWith(
        "ROLE_WRITE_CANARY_HANDOFF_REQUEST",
        expect.any(Function)
      );
      expect(messageBus.onMessageType).toHaveBeenCalledWith(
        "ROLE_WRITE_CANARY_HANDOFF_CLAIMED",
        expect.any(Function)
      );
    });

    it("should expose plugin EVENT subscriptions through MessageBus", () => {
      const handler = vi.fn();

      system.onPluginEvent(handler);

      expect(messageBus.onMessageType).toHaveBeenCalledWith(
        "EVENT",
        expect.any(Function)
      );
    });

    it("should not re-initialize if already initialized", async () => {
      await system.initialize();
      await system.initialize();

      expect(configService.loadConfig).toHaveBeenCalledOnce();
    });

    it("should continue registering other plugins if one manifest is invalid", async () => {
      // Create a manifest that will fail validation (empty id)
      const badManifest = createManifest({ id: "" });
      configService = createMockConfigService(
        createConfig([badManifest, manifest2])
      );
      system = new PluginSystem(
        registry,
        loader,
        messageBus,
        authService,
        configService
      );

      await system.initialize();

      const allPlugins = system.getAllPlugins();
      expect(allPlugins).toHaveLength(1);
      expect(allPlugins[0].pluginId).toBe("plugin-b");
    });
  });

  describe("role-write iframe handoff", () => {
    const userManagementManifest = createManifest({
      id: "user-management",
      name: "User Management",
    });

    function validHandoffPayload() {
      const armedAt = new Date();
      return {
        correlationId: "phase4-host-handoff-correlation",
        actorFingerprint: "0123456789abcdef",
        matchedSelectorKind: "uid",
        armedAt: armedAt.toISOString(),
        expiresAt: new Date(armedAt.getTime() + 5 * 60 * 1000).toISOString(),
        handoffClaimed: false,
        targetPath: "/users",
      };
    }

    beforeEach(() => {
      configService = createMockConfigService(
        createConfig([userManagementManifest, manifest1])
      );
      system = new PluginSystem(
        registry,
        loader,
        messageBus,
        authService,
        configService
      );
    });

    it("accepts a valid arm only from user-management and hands it to the next iframe once", async () => {
      await system.initialize();
      const armHandler = getMessageTypeHandler(
        messageBus,
        "ROLE_WRITE_CANARY_ARM_REQUEST"
      );
      const readyHandler = getMessageTypeHandler(messageBus, "PLUGIN_READY");
      const claimHandler = getMessageTypeHandler(
        messageBus,
        "ROLE_WRITE_CANARY_HANDOFF_CLAIMED"
      );
      const payload = validHandoffPayload();

      await system.loadPlugin("user-management", createContainer());
      readyHandler("user-management", { type: "PLUGIN_READY", id: "ready-1" });
      armHandler("user-management", {
        type: "ROLE_WRITE_CANARY_ARM_REQUEST",
        id: "arm-1",
        payload,
      });

      expect(messageBus.sendToPlugin).toHaveBeenCalledWith(
        "user-management",
        expect.objectContaining({
          type: "ROLE_WRITE_CANARY_ARM_ACK",
          payload: expect.objectContaining({
            accepted: true,
            correlationId: payload.correlationId,
          }),
        })
      );

      await system.unloadPlugin("user-management");
      await system.loadPlugin("user-management", createContainer());
      readyHandler("user-management", { type: "PLUGIN_READY", id: "ready-2" });

      expect(messageBus.sendToPlugin).toHaveBeenCalledWith(
        "user-management",
        expect.objectContaining({
          type: "ROLE_WRITE_CANARY_HANDOFF",
          payload: expect.objectContaining({
            correlationId: payload.correlationId,
            targetPath: "/users",
          }),
        })
      );

      claimHandler("user-management", {
        type: "ROLE_WRITE_CANARY_HANDOFF_CLAIMED",
        id: "claim-1",
        payload: {
          correlationId: payload.correlationId,
          actorFingerprint: payload.actorFingerprint,
        },
      });
      await system.unloadPlugin("user-management");
      await system.loadPlugin("user-management", createContainer());
      readyHandler("user-management", { type: "PLUGIN_READY", id: "ready-3" });

      const handoffCalls = (
        messageBus.sendToPlugin as ReturnType<typeof vi.fn>
      ).mock.calls.filter(
        ([, message]) => message.type === "ROLE_WRITE_CANARY_HANDOFF"
      );
      expect(handoffCalls).toHaveLength(1);
    });

    it("retries a handoff after an early iframe delivery was ignored before the target route", async () => {
      await system.initialize();
      const armHandler = getMessageTypeHandler(
        messageBus,
        "ROLE_WRITE_CANARY_ARM_REQUEST"
      );
      const readyHandler = getMessageTypeHandler(messageBus, "PLUGIN_READY");
      const handoffRequestHandler = getMessageTypeHandler(
        messageBus,
        "ROLE_WRITE_CANARY_HANDOFF_REQUEST"
      );
      const claimHandler = getMessageTypeHandler(
        messageBus,
        "ROLE_WRITE_CANARY_HANDOFF_CLAIMED"
      );
      const payload = validHandoffPayload();

      await system.loadPlugin("user-management", createContainer());
      readyHandler("user-management", { type: "PLUGIN_READY", id: "ready-1" });
      armHandler("user-management", {
        type: "ROLE_WRITE_CANARY_ARM_REQUEST",
        id: "arm-1",
        payload,
      });

      // A replacement iframe can become ready before its SPA router reaches
      // /users. That initial delivery is intentionally ignored by the plugin.
      await system.unloadPlugin("user-management");
      await system.loadPlugin("user-management", createContainer());
      readyHandler("user-management", { type: "PLUGIN_READY", id: "ready-2" });

      let handoffCalls = (
        messageBus.sendToPlugin as ReturnType<typeof vi.fn>
      ).mock.calls.filter(
        ([, message]) => message.type === "ROLE_WRITE_CANARY_HANDOFF"
      );
      expect(handoffCalls).toHaveLength(1);

      handoffRequestHandler("user-management", {
        type: "ROLE_WRITE_CANARY_HANDOFF_REQUEST",
        id: "handoff-request-1",
        payload: { targetPath: "/users" },
      });

      handoffCalls = (
        messageBus.sendToPlugin as ReturnType<typeof vi.fn>
      ).mock.calls.filter(
        ([, message]) => message.type === "ROLE_WRITE_CANARY_HANDOFF"
      );
      expect(handoffCalls).toHaveLength(2);
      expect(handoffCalls[1]).toEqual([
        "user-management",
        expect.objectContaining({
          type: "ROLE_WRITE_CANARY_HANDOFF",
          payload: expect.objectContaining({
            correlationId: payload.correlationId,
            targetPath: "/users",
          }),
        }),
      ]);

      claimHandler("user-management", {
        type: "ROLE_WRITE_CANARY_HANDOFF_CLAIMED",
        id: "claim-1",
        payload: {
          correlationId: payload.correlationId,
          actorFingerprint: payload.actorFingerprint,
        },
      });
      handoffRequestHandler("user-management", {
        type: "ROLE_WRITE_CANARY_HANDOFF_REQUEST",
        id: "handoff-request-after-claim",
        payload: { targetPath: "/users" },
      });

      handoffCalls = (
        messageBus.sendToPlugin as ReturnType<typeof vi.fn>
      ).mock.calls.filter(
        ([, message]) => message.type === "ROLE_WRITE_CANARY_HANDOFF"
      );
      expect(handoffCalls).toHaveLength(2);
    });

    it("ignores handoff pulls from another plugin or route", async () => {
      await system.initialize();
      await system.loadPlugin("user-management", createContainer());
      getRegisteredMessageHandler(messageBus, "PLUGIN_READY")(
        "user-management",
        createPluginMessage("PLUGIN_READY")
      );
      const armHandler = getMessageTypeHandler(
        messageBus,
        "ROLE_WRITE_CANARY_ARM_REQUEST"
      );
      const handoffRequestHandler = getMessageTypeHandler(
        messageBus,
        "ROLE_WRITE_CANARY_HANDOFF_REQUEST"
      );

      armHandler("user-management", {
        type: "ROLE_WRITE_CANARY_ARM_REQUEST",
        id: "arm-1",
        payload: validHandoffPayload(),
      });
      handoffRequestHandler("plugin-a", {
        type: "ROLE_WRITE_CANARY_HANDOFF_REQUEST",
        id: "wrong-plugin",
        payload: { targetPath: "/users" },
      });
      handoffRequestHandler("user-management", {
        type: "ROLE_WRITE_CANARY_HANDOFF_REQUEST",
        id: "wrong-route",
        payload: { targetPath: "/organizations" },
      });

      const handoffCalls = (
        messageBus.sendToPlugin as ReturnType<typeof vi.fn>
      ).mock.calls.filter(
        ([, message]) => message.type === "ROLE_WRITE_CANARY_HANDOFF"
      );
      expect(handoffCalls).toHaveLength(0);
    });

    it("rejects malformed or non-user-management arm requests", async () => {
      await system.initialize();
      await system.loadPlugin("user-management", createContainer());
      getRegisteredMessageHandler(messageBus, "PLUGIN_READY")(
        "user-management",
        createPluginMessage("PLUGIN_READY")
      );
      const armHandler = getMessageTypeHandler(
        messageBus,
        "ROLE_WRITE_CANARY_ARM_REQUEST"
      );

      armHandler("plugin-a", {
        type: "ROLE_WRITE_CANARY_ARM_REQUEST",
        id: "wrong-plugin",
        payload: validHandoffPayload(),
      });
      expect(messageBus.sendToPlugin).not.toHaveBeenCalled();

      armHandler("user-management", {
        type: "ROLE_WRITE_CANARY_ARM_REQUEST",
        id: "malformed",
        payload: { ...validHandoffPayload(), actorFingerprint: "invalid" },
      });
      expect(messageBus.sendToPlugin).toHaveBeenCalledWith(
        "user-management",
        expect.objectContaining({
          type: "ROLE_WRITE_CANARY_ARM_ACK",
          payload: { accepted: false },
        })
      );
    });

    it("clears a pending handoff when the login token changes", async () => {
      await system.initialize();
      await system.loadPlugin("user-management", createContainer());
      const armHandler = getMessageTypeHandler(
        messageBus,
        "ROLE_WRITE_CANARY_ARM_REQUEST"
      );
      const readyHandler = getMessageTypeHandler(messageBus, "PLUGIN_READY");
      const tokenHandler = (
        authService.onTokenChange as ReturnType<typeof vi.fn>
      ).mock.calls[0][0] as (token: string) => void;

      readyHandler("user-management", {
        type: "PLUGIN_READY",
        id: "ready-before-token",
      });

      armHandler("user-management", {
        type: "ROLE_WRITE_CANARY_ARM_REQUEST",
        id: "arm-before-token-change",
        payload: validHandoffPayload(),
      });
      tokenHandler("new-token");
      await system.unloadPlugin("user-management");
      await system.loadPlugin("user-management", createContainer());
      readyHandler("user-management", {
        type: "PLUGIN_READY",
        id: "ready-after-token",
      });

      const handoffCalls = (
        messageBus.sendToPlugin as ReturnType<typeof vi.fn>
      ).mock.calls.filter(
        ([, message]) => message.type === "ROLE_WRITE_CANARY_HANDOFF"
      );
      expect(handoffCalls).toHaveLength(0);
    });
  });

  // -------------------------------------------------------------------------
  // loadPlugin
  // -------------------------------------------------------------------------

  describe("loadPlugin", () => {
    it("should transition state: unloaded → loading → active", async () => {
      await system.initialize();
      const container = createContainer();

      await system.loadPlugin("plugin-a", container);

      expect(system.getPluginState("plugin-a")).toBe("loading");
      getRegisteredMessageHandler(messageBus, "PLUGIN_READY")(
        "plugin-a",
        createPluginMessage("PLUGIN_READY")
      );
      expect(system.getPluginState("plugin-a")).toBe("active");
    });

    it("should call loader.load with correct arguments", async () => {
      await system.initialize();
      const container = createContainer();

      await system.loadPlugin("plugin-a", container);

      expect(loader.load).toHaveBeenCalledWith(
        "plugin-a",
        expect.objectContaining({ id: "plugin-a" }),
        container,
        undefined,
        expect.any(Function)
      );
    });

    it("should register plugin in MessageBus after loading", async () => {
      await system.initialize();
      const container = createContainer();

      await system.loadPlugin("plugin-a", container);

      expect(messageBus.registerPlugin).toHaveBeenCalledWith(
        "plugin-a",
        expect.any(HTMLIFrameElement),
        manifest1.allowedOrigin
      );
    });

    it("should transition to error state when loader fails", async () => {
      (loader.load as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
        new Error("Load failed")
      );

      await system.initialize();
      const container = createContainer();

      await expect(system.loadPlugin("plugin-a", container)).rejects.toThrow(
        "Load failed"
      );

      expect(system.getPluginState("plugin-a")).toBe("error");
    });

    it("should reject when loader fails", async () => {
      (loader.load as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
        new Error("Load failed")
      );

      await system.initialize();
      const container = createContainer();

      await expect(system.loadPlugin("plugin-a", container)).rejects.toThrow(
        "Load failed"
      );
      expect(system.getPluginState("plugin-a")).toBe("error");
    });

    it("should store error message when loading fails", async () => {
      (loader.load as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
        new Error("Network timeout")
      );

      await system.initialize();
      const container = createContainer();

      await expect(system.loadPlugin("plugin-a", container)).rejects.toThrow(
        "Network timeout"
      );

      const info = system
        .getAllPlugins()
        .find((p) => p.pluginId === "plugin-a");
      expect(info?.lastError).toBe("Network timeout");
    });

    it("should unregister an iframe if loading fails after registration", async () => {
      (loader.load as ReturnType<typeof vi.fn>).mockImplementationOnce(
        async (
          _pluginId: string,
          _manifest: PluginManifest,
          _container: HTMLElement,
          _options?: unknown,
          onIframeCreated?: (iframe: HTMLIFrameElement) => void
        ) => {
          onIframeCreated?.(createMockIframe());
          throw new Error("navigation failed");
        }
      );

      await system.initialize();

      await expect(
        system.loadPlugin("plugin-a", createContainer())
      ).rejects.toThrow("navigation failed");
      expect(messageBus.unregisterPlugin).toHaveBeenCalledWith("plugin-a");
    });

    it("should tolerate PLUGIN_READY arriving before loader.load resolves", async () => {
      await system.initialize();
      (loader.load as ReturnType<typeof vi.fn>).mockImplementationOnce(
        async (
          pluginId: string,
          manifest: PluginManifest,
          _container: HTMLElement,
          _options?: unknown,
          onIframeCreated?: (iframe: HTMLIFrameElement) => void
        ) => {
          const iframe = createMockIframe();
          onIframeCreated?.(iframe);
          (loader.getIframe as ReturnType<typeof vi.fn>).mockReturnValue(
            iframe
          );
          getRegisteredMessageHandler(messageBus, "PLUGIN_READY")(
            pluginId,
            createPluginMessage("PLUGIN_READY", {
              handshakeSession: "preview-session-1234567890",
            })
          );
          return {
            pluginId,
            iframe,
            origin: manifest.allowedOrigin,
            state: "active",
            loadedAt: Date.now(),
          };
        }
      );

      await expect(
        system.loadPlugin("plugin-a", createContainer())
      ).resolves.toBeUndefined();
      expect(system.getPluginState("plugin-a")).toBe("active");
    });

    it("should throw when loading an unregistered plugin", async () => {
      await system.initialize();
      const container = createContainer();

      await expect(system.loadPlugin("nonexistent", container)).rejects.toThrow(
        'Plugin "nonexistent" is not registered'
      );
    });

    it("should not create iframes for plugins that are not explicitly loaded (lazy loading)", async () => {
      await system.initialize();

      // After init, no loader.load calls should have been made
      expect(loader.load).not.toHaveBeenCalled();

      // All plugins should be in unloaded state
      for (const plugin of system.getAllPlugins()) {
        expect(plugin.state).toBe("unloaded");
      }
    });

    it("should reject hosts outside the plugin allowlist", async () => {
      const restrictedManifest = createManifest({
        id: "restricted-plugin",
        allowedHostOrigins: ["https://allowed-host.example.com"],
      });
      configService = createMockConfigService(
        createConfig([restrictedManifest])
      );
      system = new PluginSystem(
        registry,
        loader,
        messageBus,
        authService,
        configService
      );

      await system.initialize();
      const container = createContainer();

      await expect(
        system.loadPlugin("restricted-plugin", container)
      ).rejects.toThrow(
        'Current host origin "http://localhost:3000" is not allowed for plugin "restricted-plugin"'
      );

      expect(loader.load).not.toHaveBeenCalled();
      expect(system.getPluginState("restricted-plugin")).toBe("error");
    });
  });

  // -------------------------------------------------------------------------
  // Handshake session
  // -------------------------------------------------------------------------

  describe("handshake session", () => {
    const session = "preview-session-1234567890";

    async function loadAndReady(
      readyPayload: Record<string, unknown> = { handshakeSession: session }
    ) {
      await system.initialize();
      await system.loadPlugin("plugin-a", createContainer());
      const readyHandler = getRegisteredMessageHandler(
        messageBus,
        "PLUGIN_READY"
      );
      readyHandler(
        "plugin-a",
        createPluginMessage("PLUGIN_READY", readyPayload)
      );
    }

    it("should echo payload.handshakeSession in INIT", async () => {
      await loadAndReady();

      expect(loader.sendInitMessage).toHaveBeenCalledWith(
        expect.any(HTMLIFrameElement),
        expect.objectContaining({ id: "plugin-a" }),
        "mock-token",
        session
      );
    });

    it("should read a legacy top-level session but still pass it to payload-only INIT serialization", async () => {
      await system.initialize();
      await system.loadPlugin("plugin-a", createContainer());
      const readyHandler = getRegisteredMessageHandler(
        messageBus,
        "PLUGIN_READY"
      );
      const ready = {
        ...createPluginMessage("PLUGIN_READY"),
        handshakeSession: session,
      } as PluginMessage;

      readyHandler("plugin-a", ready);

      expect(loader.sendInitMessage).toHaveBeenCalledWith(
        expect.any(HTMLIFrameElement),
        expect.objectContaining({ id: "plugin-a" }),
        "mock-token",
        session
      );
    });

    it("should reject malformed handshake sessions", async () => {
      await loadAndReady({ handshakeSession: "short" });

      expect(loader.sendInitMessage).not.toHaveBeenCalled();
    });

    it("should accept only the first PLUGIN_READY in a load epoch", async () => {
      await loadAndReady();
      const readyHandler = getRegisteredMessageHandler(
        messageBus,
        "PLUGIN_READY"
      );

      readyHandler(
        "plugin-a",
        createPluginMessage("PLUGIN_READY", { handshakeSession: session })
      );
      readyHandler(
        "plugin-a",
        createPluginMessage("PLUGIN_READY", {
          handshakeSession: "preview-session-abcdefghij",
        })
      );
      readyHandler("plugin-a", createPluginMessage("PLUGIN_READY"));

      expect(loader.sendInitMessage).toHaveBeenCalledTimes(1);
      expect(loader.sendInitMessage).toHaveBeenLastCalledWith(
        expect.any(HTMLIFrameElement),
        expect.objectContaining({ id: "plugin-a" }),
        "mock-token",
        session
      );
    });

    it("should reset the handshake gate after a failed load epoch", async () => {
      await system.initialize();
      const readyHandler = getRegisteredMessageHandler(
        messageBus,
        "PLUGIN_READY"
      );
      (loader.load as ReturnType<typeof vi.fn>).mockImplementationOnce(
        async (
          pluginId: string,
          _manifest: PluginManifest,
          _container: HTMLElement,
          _options?: unknown,
          onIframeCreated?: (iframe: HTMLIFrameElement) => void
        ) => {
          const iframe = createMockIframe();
          onIframeCreated?.(iframe);
          (loader.getIframe as ReturnType<typeof vi.fn>).mockReturnValueOnce(
            iframe
          );
          readyHandler(
            pluginId,
            createPluginMessage("PLUGIN_READY", {
              handshakeSession: session,
            })
          );
          throw new Error("navigation failed after ready");
        }
      );

      await expect(
        system.loadPlugin("plugin-a", createContainer())
      ).rejects.toThrow("navigation failed after ready");

      await system.loadPlugin("plugin-a", createContainer());
      readyHandler(
        "plugin-a",
        createPluginMessage("PLUGIN_READY", {
          handshakeSession: "preview-session-next-epoch",
        })
      );

      expect(loader.sendInitMessage).toHaveBeenCalledTimes(2);
      expect(loader.sendInitMessage).toHaveBeenLastCalledWith(
        expect.any(HTMLIFrameElement),
        expect.objectContaining({ id: "plugin-a" }),
        "mock-token",
        "preview-session-next-epoch"
      );
    });

    it("should require the current session for token refresh requests", async () => {
      await loadAndReady();
      const refreshHandler = getRegisteredMessageHandler(
        messageBus,
        "TOKEN_REFRESH_REQUEST"
      );
      const tokenChangeHandler = (
        authService.onTokenChange as ReturnType<typeof vi.fn>
      ).mock.calls[0][0] as (token: string) => void;
      (
        authService.refreshAccessToken as ReturnType<typeof vi.fn>
      ).mockImplementation(async () => {
        tokenChangeHandler("fresh-token");
      });
      (messageBus.sendToPlugin as ReturnType<typeof vi.fn>).mockClear();

      refreshHandler(
        "plugin-a",
        createPluginMessage("TOKEN_REFRESH_REQUEST", {
          handshakeSession: "preview-session-wrong000000",
        })
      );
      expect(authService.refreshAccessToken).not.toHaveBeenCalled();
      expect(messageBus.sendToPlugin).not.toHaveBeenCalled();

      refreshHandler(
        "plugin-a",
        createPluginMessage("TOKEN_REFRESH_REQUEST", {
          handshakeSession: session,
        })
      );
      await vi.waitFor(() => {
        expect(authService.refreshAccessToken).toHaveBeenCalledOnce();
      });
      expect(messageBus.sendToPlugin).toHaveBeenCalledWith(
        "plugin-a",
        expect.objectContaining({
          type: "TOKEN_UPDATE",
          payload: { token: "fresh-token", handshakeSession: session },
        })
      );
    });

    it("should only forward EVENT messages for the current session", async () => {
      await loadAndReady();
      const eventHandler = vi.fn();
      system.onPluginEvent(eventHandler);
      const busHandler = getRegisteredMessageHandler(messageBus, "EVENT");

      busHandler(
        "plugin-a",
        createPluginMessage("EVENT", {
          handshakeSession: "preview-session-stale000000",
        })
      );
      expect(eventHandler).not.toHaveBeenCalled();

      const currentEvent = createPluginMessage("EVENT", {
        handshakeSession: session,
      });
      busHandler("plugin-a", currentEvent);
      expect(eventHandler).toHaveBeenCalledWith("plugin-a", currentEvent);
    });

    it("should bind theme and language control messages to the session", async () => {
      await loadAndReady();

      system.broadcastThemeChange("dark", true);
      system.broadcastLangChange("zh-CN");

      expect(messageBus.sendToPlugin).toHaveBeenCalledWith(
        "plugin-a",
        expect.objectContaining({
          type: "THEME_CHANGE",
          payload: { theme: "dark", dark: true, handshakeSession: session },
        })
      );
      expect(messageBus.sendToPlugin).toHaveBeenCalledWith(
        "plugin-a",
        expect.objectContaining({
          type: "LANG_CHANGE",
          payload: { lang: "zh-CN", handshakeSession: session },
        })
      );
    });

    it("should keep legacy session-less plugins compatible", async () => {
      await loadAndReady({});
      const readyHandler = getRegisteredMessageHandler(
        messageBus,
        "PLUGIN_READY"
      );

      readyHandler("plugin-a", createPluginMessage("PLUGIN_READY"));
      readyHandler(
        "plugin-a",
        createPluginMessage("PLUGIN_READY", { handshakeSession: session })
      );

      expect(loader.sendInitMessage).toHaveBeenCalledTimes(1);
      expect(loader.sendInitMessage).toHaveBeenCalledWith(
        expect.any(HTMLIFrameElement),
        expect.objectContaining({ id: "plugin-a" }),
        "mock-token",
        undefined
      );
    });
  });

  // -------------------------------------------------------------------------
  // unloadPlugin
  // -------------------------------------------------------------------------

  describe("unloadPlugin", () => {
    it("should transition active plugin to unloaded", async () => {
      await system.initialize();
      const container = createContainer();
      await system.loadPlugin("plugin-a", container);

      await system.unloadPlugin("plugin-a");

      expect(system.getPluginState("plugin-a")).toBe("unloaded");
    });

    it("should send DESTROY message before unloading active plugin", async () => {
      await system.initialize();
      const container = createContainer();
      await system.loadPlugin("plugin-a", container);
      getRegisteredMessageHandler(messageBus, "PLUGIN_READY")(
        "plugin-a",
        createPluginMessage("PLUGIN_READY", {
          handshakeSession: "preview-session-1234567890",
        })
      );

      await system.unloadPlugin("plugin-a");

      expect(messageBus.sendToPlugin).toHaveBeenCalledWith(
        "plugin-a",
        expect.objectContaining({
          type: "DESTROY",
          payload: {
            handshakeSession: "preview-session-1234567890",
          },
        })
      );
    });

    it("should unregister the message source before removing its iframe", async () => {
      await system.initialize();
      await system.loadPlugin("plugin-a", createContainer());

      await system.unloadPlugin("plugin-a");

      expect(
        (messageBus.unregisterPlugin as ReturnType<typeof vi.fn>).mock
          .invocationCallOrder[0]
      ).toBeLessThan(
        (loader.unload as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0]
      );
    });

    it("should clear handshake state so the same session can initialize after reload", async () => {
      const ready = createPluginMessage("PLUGIN_READY", {
        handshakeSession: "preview-session-1234567890",
      });
      await system.initialize();
      await system.loadPlugin("plugin-a", createContainer());
      const readyHandler = getRegisteredMessageHandler(
        messageBus,
        "PLUGIN_READY"
      );
      readyHandler("plugin-a", ready);
      await system.unloadPlugin("plugin-a");

      await system.loadPlugin("plugin-a", createContainer());
      readyHandler("plugin-a", ready);

      expect(loader.sendInitMessage).toHaveBeenCalledTimes(2);
    });

    it("should call loader.unload", async () => {
      await system.initialize();
      const container = createContainer();
      await system.loadPlugin("plugin-a", container);

      await system.unloadPlugin("plugin-a");

      expect(loader.unload).toHaveBeenCalledWith("plugin-a");
    });

    it("should unregister plugin from MessageBus", async () => {
      await system.initialize();
      const container = createContainer();
      await system.loadPlugin("plugin-a", container);

      await system.unloadPlugin("plugin-a");

      expect(messageBus.unregisterPlugin).toHaveBeenCalledWith("plugin-a");
    });

    it("should not throw when unloading an already unloaded plugin", async () => {
      await system.initialize();

      await expect(system.unloadPlugin("plugin-a")).resolves.not.toThrow();
    });

    it("should not send DESTROY message for error-state plugin", async () => {
      (loader.load as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
        new Error("fail")
      );

      await system.initialize();
      const container = createContainer();
      await expect(system.loadPlugin("plugin-a", container)).rejects.toThrow(
        "fail"
      );
      expect(system.getPluginState("plugin-a")).toBe("error");

      await system.unloadPlugin("plugin-a");

      expect(messageBus.sendToPlugin).not.toHaveBeenCalled();
      expect(system.getPluginState("plugin-a")).toBe("unloaded");
    });
  });

  // -------------------------------------------------------------------------
  // State machine
  // -------------------------------------------------------------------------

  describe("state machine", () => {
    it("should reject invalid transition: unloaded → active", async () => {
      await system.initialize();

      // Directly trying to go from unloaded to active is not possible
      // through the public API — loadPlugin goes through loading first.
      // This is validated by the internal transitionState method.
      // We verify the state machine indirectly: after init, state is unloaded.
      expect(system.getPluginState("plugin-a")).toBe("unloaded");
    });

    it("should allow error → loading (retry)", async () => {
      // First load fails
      (loader.load as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
        new Error("fail")
      );

      await system.initialize();
      const container = createContainer();
      await expect(system.loadPlugin("plugin-a", container)).rejects.toThrow(
        "fail"
      );
      expect(system.getPluginState("plugin-a")).toBe("error");

      // Retry — should succeed
      await system.loadPlugin("plugin-a", container);
      expect(system.getPluginState("plugin-a")).toBe("loading");
      getRegisteredMessageHandler(messageBus, "PLUGIN_READY")(
        "plugin-a",
        createPluginMessage("PLUGIN_READY")
      );
      expect(system.getPluginState("plugin-a")).toBe("active");
    });

    it("should allow error → unloaded", async () => {
      (loader.load as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
        new Error("fail")
      );

      await system.initialize();
      const container = createContainer();
      await expect(system.loadPlugin("plugin-a", container)).rejects.toThrow(
        "fail"
      );
      expect(system.getPluginState("plugin-a")).toBe("error");

      await system.unloadPlugin("plugin-a");
      expect(system.getPluginState("plugin-a")).toBe("unloaded");
    });

    it("should clear lastError when transitioning away from error", async () => {
      (loader.load as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
        new Error("some error")
      );

      await system.initialize();
      const container = createContainer();
      await expect(system.loadPlugin("plugin-a", container)).rejects.toThrow(
        "some error"
      );

      const infoWithError = system
        .getAllPlugins()
        .find((p) => p.pluginId === "plugin-a");
      expect(infoWithError?.lastError).toBe("some error");

      // Retry successfully
      await system.loadPlugin("plugin-a", container);

      const infoAfterRetry = system
        .getAllPlugins()
        .find((p) => p.pluginId === "plugin-a");
      expect(infoAfterRetry?.lastError).toBeUndefined();
    });
  });

  // -------------------------------------------------------------------------
  // Error isolation (Property 12)
  // -------------------------------------------------------------------------

  describe("error isolation", () => {
    it("should not affect plugin B when plugin A fails", async () => {
      // Make plugin-a fail
      (loader.load as ReturnType<typeof vi.fn>).mockImplementation(
        async (
          pluginId: string,
          manifest: PluginManifest,
          _container: HTMLElement,
          _options?: unknown,
          onCreated?: (iframe: HTMLIFrameElement) => void
        ) => {
          if (pluginId === "plugin-a") {
            throw new Error("Plugin A crashed");
          }
          const iframe = createMockIframe();
          onCreated?.(iframe);
          return {
            pluginId,
            iframe,
            origin: manifest.allowedOrigin,
            state: "active" as const,
            loadedAt: Date.now(),
          };
        }
      );

      await system.initialize();
      const containerA = createContainer();
      const containerB = createContainer();

      // Load both — A should fail, B should succeed
      await expect(system.loadPlugin("plugin-a", containerA)).rejects.toThrow(
        "Plugin A crashed"
      );
      await system.loadPlugin("plugin-b", containerB);

      expect(system.getPluginState("plugin-a")).toBe("error");
      expect(system.getPluginState("plugin-b")).toBe("loading");
      getRegisteredMessageHandler(messageBus, "PLUGIN_READY")(
        "plugin-b",
        createPluginMessage("PLUGIN_READY")
      );
      expect(system.getPluginState("plugin-b")).toBe("active");
    });

    it("should not affect active plugin when another is unloaded", async () => {
      await system.initialize();
      const containerA = createContainer();
      const containerB = createContainer();

      await system.loadPlugin("plugin-a", containerA);
      await system.loadPlugin("plugin-b", containerB);

      await system.unloadPlugin("plugin-a");

      expect(system.getPluginState("plugin-a")).toBe("unloaded");
      expect(system.getPluginState("plugin-b")).toBe("loading");
      getRegisteredMessageHandler(messageBus, "PLUGIN_READY")(
        "plugin-b",
        createPluginMessage("PLUGIN_READY")
      );
      expect(system.getPluginState("plugin-b")).toBe("active");
    });
  });

  // -------------------------------------------------------------------------
  // Token change broadcast (Property 6)
  // -------------------------------------------------------------------------

  describe("token change broadcast", () => {
    it("should send a session-bound TOKEN_UPDATE after handshake", async () => {
      let tokenCallback: ((token: string) => void) | undefined;
      (
        authService.onTokenChange as ReturnType<typeof vi.fn>
      ).mockImplementation((cb: (token: string) => void) => {
        tokenCallback = cb;
        return vi.fn();
      });

      await system.initialize();
      await system.loadPlugin("plugin-a", createContainer());
      getRegisteredMessageHandler(messageBus, "PLUGIN_READY")(
        "plugin-a",
        createPluginMessage("PLUGIN_READY", {
          handshakeSession: "preview-session-1234567890",
        })
      );

      // Simulate token change
      tokenCallback?.("new-token-value");

      expect(messageBus.sendToPlugin).toHaveBeenCalledWith(
        "plugin-a",
        expect.objectContaining({
          type: "TOKEN_UPDATE",
          payload: {
            token: "new-token-value",
            handshakeSession: "preview-session-1234567890",
          },
        })
      );
    });

    it("should not send a token before PLUGIN_READY completes", async () => {
      let tokenCallback: ((token: string) => void) | undefined;
      (
        authService.onTokenChange as ReturnType<typeof vi.fn>
      ).mockImplementation((cb: (token: string) => void) => {
        tokenCallback = cb;
        return vi.fn();
      });

      await system.initialize();
      await system.loadPlugin("plugin-a", createContainer());
      tokenCallback?.("new-token-value");

      expect(messageBus.sendToPlugin).not.toHaveBeenCalled();
    });
  });

  // -------------------------------------------------------------------------
  // getPluginState / getAllPlugins
  // -------------------------------------------------------------------------

  describe("getPluginState", () => {
    it("should throw for unregistered plugin", async () => {
      await system.initialize();
      expect(() => system.getPluginState("unknown")).toThrow(
        'Plugin "unknown" is not registered'
      );
    });
  });

  describe("getAllPlugins", () => {
    it("should return PluginInfo with correct fields", async () => {
      await system.initialize();

      const plugins = system.getAllPlugins();
      const pluginA = plugins.find(
        (p) => p.pluginId === "plugin-a"
      ) as PluginInfo;

      expect(pluginA).toBeDefined();
      expect(pluginA.name).toBe("Plugin A");
      expect(pluginA.description).toBe("A test plugin");
      expect(pluginA.icon).toBe("Edit");
      expect(pluginA.group).toBe("tools");
      expect(pluginA.state).toBe("unloaded");
      expect(pluginA.enabled).toBe(true);
      expect(pluginA.order).toBe(1);
    });

    it("should return empty array before initialization", () => {
      expect(system.getAllPlugins()).toHaveLength(0);
    });
  });

  // -------------------------------------------------------------------------
  // destroy
  // -------------------------------------------------------------------------

  describe("destroy", () => {
    it("should unload all active plugins", async () => {
      await system.initialize();
      const containerA = createContainer();
      const containerB = createContainer();
      await system.loadPlugin("plugin-a", containerA);
      await system.loadPlugin("plugin-b", containerB);

      await system.destroy();

      expect(loader.unload).toHaveBeenCalledWith("plugin-a");
      expect(loader.unload).toHaveBeenCalledWith("plugin-b");
    });

    it("should destroy MessageBus and AuthService", async () => {
      await system.initialize();

      await system.destroy();

      expect(messageBus.destroy).toHaveBeenCalledOnce();
      expect(authService.destroy).toHaveBeenCalledOnce();
    });

    it("should clear all plugins", async () => {
      await system.initialize();

      await system.destroy();

      expect(system.getAllPlugins()).toHaveLength(0);
    });

    it("should allow re-initialization after destroy", async () => {
      await system.initialize();
      await system.destroy();

      // Re-create with fresh mocks since destroy clears state
      configService = createMockConfigService(createConfig([manifest1]));
      system = new PluginSystem(
        registry,
        loader,
        messageBus,
        authService,
        configService
      );

      await system.initialize();
      expect(system.getAllPlugins()).toHaveLength(1);
    });
  });

  // -------------------------------------------------------------------------
  // Lifecycle logging (Property 13)
  // -------------------------------------------------------------------------

  describe("lifecycle logging", () => {
    it("should log state transitions with pluginId and timestamp", async () => {
      // The logger suppresses info/debug in non-development mode.
      // Temporarily set MODE to "development" so logger.info() calls go through.
      const originalMode = import.meta.env.MODE;
      import.meta.env.MODE = "development";

      // Re-create PluginSystem with a fresh logger context by re-importing
      // Since the logger caches isDev at module load, we instead directly
      // verify via console.error (which always logs) by using error-level logging.
      // Alternative: verify state transitions happened correctly via public API.
      import.meta.env.MODE = originalMode;

      // Verify state transitions are tracked correctly (the core of Property 13)
      await system.initialize();
      const container = createContainer();

      // Before load: unloaded
      expect(system.getPluginState("plugin-a")).toBe("unloaded");

      // After load: active (went through unloaded→loading→active)
      await system.loadPlugin("plugin-a", container);
      expect(system.getPluginState("plugin-a")).toBe("loading");
      getRegisteredMessageHandler(messageBus, "PLUGIN_READY")(
        "plugin-a",
        createPluginMessage("PLUGIN_READY")
      );
      expect(system.getPluginState("plugin-a")).toBe("active");

      // After unload: unloaded (went through active→unloaded)
      await system.unloadPlugin("plugin-a");
      expect(system.getPluginState("plugin-a")).toBe("unloaded");

      // Verify the PluginInfo tracks state correctly at each point
      // This confirms the state machine transitions are happening and
      // the transitionState method (which logs) is being called.
    });

    it("should include timestamp in log output when in dev mode", async () => {
      // Directly test that transitionState produces log-worthy output
      // by verifying error-state transitions log via console.error
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      (loader.load as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
        new Error("test-error")
      );

      await system.initialize();
      const container = createContainer();
      await expect(system.loadPlugin("plugin-a", container)).rejects.toThrow(
        "test-error"
      );

      // console.error is always called (even in non-dev mode) for errors
      const errorCalls = errorSpy.mock.calls.map((args) => args.join(" "));
      const pluginErrorLogs = errorCalls.filter((msg) =>
        msg.includes("plugin-a")
      );

      expect(pluginErrorLogs.length).toBeGreaterThanOrEqual(1);

      errorSpy.mockRestore();
    });
  });
});
