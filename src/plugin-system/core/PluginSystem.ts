import { createLogger } from "@/utils/logger";
import {
  PluginRegistry,
  sameManifest,
} from "@/plugin-system/core/PluginRegistry";
import { PluginMount, type MountResult } from "./PluginMount";
import { PluginLoader } from "@/plugin-system/core/PluginLoader";
import type { PluginLoadOptions } from "@/plugin-system/core/PluginLoader";
import { MessageBus } from "@/plugin-system/core/MessageBus";
import { AuthService } from "@/plugin-system/services/AuthService";
import { ConfigService } from "@/plugin-system/services/ConfigService";
import { signalSensitiveRuntimeActivity } from "@/services/security/sensitiveRuntimeActivity";
import type {
  MessageHandler,
  Unsubscribe,
} from "@/plugin-system/core/MessageBus";

import type {
  PluginState,
  PluginInfo,
  PluginManifest,
  PluginsConfig,
  PluginMessage,
} from "@/plugin-system/types";

const logger = createLogger("PluginSystem");

const ROLE_WRITE_HANDOFF_PLUGIN_ID = "user-management";
const ROLE_WRITE_HANDOFF_TARGET_PATH = "/users";
const ROLE_WRITE_HANDOFF_TTL_MS = 5 * 60 * 1000;
const ROLE_WRITE_HANDOFF_CLOCK_SKEW_MS = 30 * 1000;

interface PendingRoleWriteHandoff {
  correlationId: string;
  actorFingerprint: string;
  matchedSelectorKind: "uid";
  armedAt: string;
  expiresAt: string;
  handoffClaimed: false;
  targetPath: "/users";
  delivered: boolean;
}

function parseRoleWriteHandoff(
  payload: Record<string, unknown> | undefined
): PendingRoleWriteHandoff | null {
  const correlationId = payload?.correlationId;
  const actorFingerprint = payload?.actorFingerprint;
  const matchedSelectorKind = payload?.matchedSelectorKind;
  const armedAt = payload?.armedAt;
  const expiresAt = payload?.expiresAt;
  const handoffClaimed = payload?.handoffClaimed;
  const targetPath = payload?.targetPath;

  if (
    typeof correlationId !== "string" ||
    !/^[A-Za-z0-9._:-]{8,128}$/.test(correlationId) ||
    typeof actorFingerprint !== "string" ||
    !/^[a-f0-9]{16}$/.test(actorFingerprint) ||
    matchedSelectorKind !== "uid" ||
    typeof armedAt !== "string" ||
    typeof expiresAt !== "string" ||
    handoffClaimed !== false ||
    targetPath !== ROLE_WRITE_HANDOFF_TARGET_PATH
  ) {
    return null;
  }

  const now = Date.now();
  const armedAtMs = Date.parse(armedAt);
  const expiresAtMs = Date.parse(expiresAt);
  if (
    !Number.isFinite(armedAtMs) ||
    !Number.isFinite(expiresAtMs) ||
    armedAtMs > now + ROLE_WRITE_HANDOFF_CLOCK_SKEW_MS ||
    expiresAtMs <= now ||
    expiresAtMs - armedAtMs > ROLE_WRITE_HANDOFF_TTL_MS ||
    expiresAtMs >
      now + ROLE_WRITE_HANDOFF_TTL_MS + ROLE_WRITE_HANDOFF_CLOCK_SKEW_MS
  ) {
    return null;
  }

  return {
    correlationId,
    actorFingerprint,
    matchedSelectorKind,
    armedAt,
    expiresAt,
    handoffClaimed: false,
    targetPath,
    delivered: false,
  };
}

/** Valid state transitions: Map<fromState, Set<toState>> */
const VALID_TRANSITIONS: ReadonlyMap<
  PluginState,
  ReadonlySet<PluginState>
> = new Map<PluginState, ReadonlySet<PluginState>>([
  ["unloaded", new Set(["loading"])],
  ["loading", new Set(["active", "unloaded", "error"])],
  ["active", new Set(["unloaded", "error"])],
  ["error", new Set(["loading", "unloaded"])],
]);

function isCurrentHostAllowed(manifest: PluginManifest): boolean {
  const allowedHostOrigins =
    manifest.allowedHostOrigins
      ?.map((origin) => origin.trim())
      .filter((origin) => origin !== "") ?? [];

  if (allowedHostOrigins.length === 0) {
    return true;
  }

  return allowedHostOrigins.includes(window.location.origin);
}

const HANDSHAKE_SESSION_PATTERN = /^[A-Za-z0-9._~-]{16,256}$/;

type HandshakeSessionCandidate =
  | { present: false; value: null }
  | { present: true; valid: false; value: null }
  | { present: true; valid: true; value: string };

function readHandshakeSession(
  message: PluginMessage
): HandshakeSessionCandidate {
  const payload = message.payload;
  const hasPayloadSession =
    payload !== undefined &&
    Object.prototype.hasOwnProperty.call(payload, "handshakeSession");
  const legacyMessage = message as PluginMessage & {
    handshakeSession?: unknown;
  };
  const hasLegacySession = Object.prototype.hasOwnProperty.call(
    legacyMessage,
    "handshakeSession"
  );

  if (!hasPayloadSession && !hasLegacySession) {
    return { present: false, value: null };
  }

  const candidate = hasPayloadSession
    ? payload?.handshakeSession
    : legacyMessage.handshakeSession;

  if (
    typeof candidate !== "string" ||
    !HANDSHAKE_SESSION_PATTERN.test(candidate)
  ) {
    return { present: true, valid: false, value: null };
  }

  return { present: true, valid: true, value: candidate };
}

/**
 * PluginSystem — 核心协调器
 *
 * 协调 PluginRegistry / PluginLoader / MessageBus / AuthService / ConfigService，
 * 管理插件生命周期和状态机。
 *
 * 状态机：unloaded → loading → active | error
 *         active → unloaded
 *         error → loading | unloaded
 */
export class PluginSystem {
  private readonly registry: PluginRegistry;
  private readonly loader: PluginLoader;
  private readonly messageBus: MessageBus;
  private readonly authService: AuthService;
  private readonly configService: ConfigService;

  /** Runtime plugin info keyed by pluginId */
  private plugins: Map<string, PluginInfo> = new Map();

  /** Token change unsubscribe handle */
  private tokenUnsubscribe: (() => void) | null = null;

  /** PLUGIN_READY message unsubscribe handle */
  private readyUnsubscribe: (() => void) | null = null;
  private initAckUnsubscribe: Unsubscribe | null = null;

  /** TOKEN_REFRESH_REQUEST message unsubscribe handle */
  private tokenRefreshUnsubscribe: (() => void) | null = null;

  /** Role-write handoff message unsubscribe handles */
  private roleWriteArmUnsubscribe: (() => void) | null = null;
  private roleWriteCancelUnsubscribe: (() => void) | null = null;
  private roleWriteHandoffRequestUnsubscribe: (() => void) | null = null;
  private roleWriteClaimUnsubscribe: (() => void) | null = null;

  /** Short-lived, non-secret handoffs survive only inside this host session. */
  private pendingRoleWriteHandoffs: Map<string, PendingRoleWriteHandoff> =
    new Map();

  private readonly mounts = new Map<string, PluginMount>();
  private catalogRevision = 0;

  /** Whether initialize() has been called */
  private initialized = false;

  /** Deduplicates concurrent initialize() calls — stores the in-flight promise */
  private initPromise: Promise<void> | null = null;

  constructor(
    registry?: PluginRegistry,
    loader?: PluginLoader,
    messageBus?: MessageBus,
    authService?: AuthService,
    configService?: ConfigService
  ) {
    this.registry = registry ?? new PluginRegistry();
    this.loader = loader ?? new PluginLoader();
    this.messageBus = messageBus ?? new MessageBus();
    this.authService = authService ?? new AuthService();
    this.configService = configService ?? new ConfigService();
  }

  /**
   * 初始化插件系统：加载配置，注册所有启用的插件，设置 Token 变化监听。
   *
   * 并发安全：多个调用方同时 await initialize() 时，只会执行一次初始化逻辑，
   * 所有调用方都会等待同一个 promise 完成。
   */
  async initialize(onLocal?: (config: PluginsConfig) => void): Promise<void> {
    if (this.initialized) {
      logger.warn("PluginSystem already initialized");
      return;
    }

    // Deduplicate concurrent calls: return the in-flight promise if one exists
    if (this.initPromise) {
      return this.initPromise;
    }

    const promise = this.readCatalog(this.catalogRevision, onLocal);
    this.initPromise = promise;
    try {
      await promise;
    } finally {
      if (this.initPromise === promise) this.initPromise = null;
    }
  }

  get incompleteConfig() {
    return this.configService.incomplete;
  }

  /** Recover only missing sources. Do not restart a healthy iframe. */
  async recoverConfig(refreshApi = false) {
    if (this.initPromise) return this.initPromise;
    if (refreshApi) this.configService.invalidateApi();
    if (!this.incompleteConfig) return;
    this.initialized = false;
    await this.initialize();
  }

  /** Clear the principal-specific registry without losing view subscriptions. */
  invalidateCatalog() {
    this.catalogRevision++;
    this.initPromise = null;
    this.initialized = false;
    this.configService.clearCache();
    this.pendingRoleWriteHandoffs.clear();
    for (const id of this.plugins.keys()) {
      this.detach(id, "cancelled");
      this.registry.unregister(id);
    }
    this.plugins.clear();
  }

  private async readCatalog(
    revision: number,
    onLocal?: (config: PluginsConfig) => void
  ) {
    const config = await this.configService.loadConfig(
      onLocal &&
        ((local) => {
          if (revision !== this.catalogRevision) return;
          this.syncRegistry(local);
          onLocal(local);
        })
    );
    if (revision !== this.catalogRevision) return;
    this.syncRegistry(config);
    this.initialized = true;
  }

  private syncRegistry(config: PluginsConfig) {
    // Recovery retains the original objects from the successful source.
    // Remove stale bindings before accepting any new origin or access scope.
    const enabled = new Map(
      config.plugins.filter((p) => p.enabled).map((p) => [p.id, p])
    );
    for (const id of this.plugins.keys()) {
      const next = enabled.get(id);
      const current = this.registry.get(id);
      // Re-reading the remote JSON creates new manifest objects. Only a
      // complete match (including origin, configuration and scope) can reuse
      // the prior authenticated window.
      if (next && current && sameManifest(next, current)) continue;
      this.detach(id, "cancelled");
      this.pendingRoleWriteHandoffs.delete(id);
      this.registry.unregister(id);
      this.plugins.delete(id);
    }
    for (const manifest of enabled.values()) {
      if (this.plugins.has(manifest.id)) continue;
      try {
        this.registry.register(manifest);
        this.plugins.set(manifest.id, this.createPluginInfo(manifest));
      } catch (err) {
        logger.error(`Failed to register plugin "${manifest.id}":`, err);
      }
    }
    if (!this.readyUnsubscribe) this.bindListeners();
  }

  private bindListeners() {
    // Listen for token changes and broadcast to all active plugins
    this.tokenUnsubscribe = this.authService.onTokenChange(
      (token) => {
        signalSensitiveRuntimeActivity();
        this.pendingRoleWriteHandoffs.clear();
        logger.info(
          "Token changed, broadcasting TOKEN_UPDATE to active plugins"
        );
        this.broadcastAfterHandshake({
          type: "TOKEN_UPDATE",
          id: `token-update-${Date.now()}`,
          payload: { token: token ?? "" },
        });
      },
      () => this.invalidateCatalog()
    );

    // Listen for PLUGIN_READY messages from plugins
    this.readyUnsubscribe = this.messageBus.onMessageType(
      "PLUGIN_READY",
      (pluginId, message) => {
        this.handlePluginReady(pluginId, message);
      }
    );
    this.initAckUnsubscribe = this.messageBus.onMessageType(
      "INIT_ACK",
      (pluginId, message) => this.handleInitAck(pluginId, message)
    );

    // Refresh through authClient. A successful refresh synchronously emits a
    // token change, and the listener above broadcasts only the fresh token.
    this.tokenRefreshUnsubscribe = this.messageBus.onMessageType(
      "TOKEN_REFRESH_REQUEST",
      (pluginId, message) => {
        if (!this.matchesCurrentHandshake(pluginId, message)) {
          logger.warn(
            `Ignoring TOKEN_REFRESH_REQUEST with an invalid handshake session from "${pluginId}"`
          );
          return;
        }
        void this.handleTokenRefreshRequest(pluginId);
      }
    );

    this.roleWriteArmUnsubscribe = this.messageBus.onMessageType(
      "ROLE_WRITE_CANARY_ARM_REQUEST",
      (pluginId, message) => {
        if (!this.matchesCurrentHandshake(pluginId, message)) return;
        this.handleRoleWriteArmRequest(pluginId, message.payload);
      }
    );

    this.roleWriteCancelUnsubscribe = this.messageBus.onMessageType(
      "ROLE_WRITE_CANARY_ARM_CANCEL",
      (pluginId, message) => {
        if (!this.matchesCurrentHandshake(pluginId, message)) return;
        this.handleRoleWriteArmCancel(pluginId, message.payload);
      }
    );

    this.roleWriteHandoffRequestUnsubscribe = this.messageBus.onMessageType(
      "ROLE_WRITE_CANARY_HANDOFF_REQUEST",
      (pluginId, message) => {
        if (!this.matchesCurrentHandshake(pluginId, message)) return;
        this.handleRoleWriteHandoffRequest(pluginId, message.payload);
      }
    );

    this.roleWriteClaimUnsubscribe = this.messageBus.onMessageType(
      "ROLE_WRITE_CANARY_HANDOFF_CLAIMED",
      (pluginId, message) => {
        if (!this.matchesCurrentHandshake(pluginId, message)) return;
        this.handleRoleWriteHandoffClaim(pluginId, message.payload);
      }
    );
  }

  /** Mount only. The frame remains loading until its own READY → INIT. */
  async loadPlugin(
    pluginId: string,
    container: HTMLElement,
    options?: PluginLoadOptions,
    hasAccess?: () => boolean
  ): Promise<void> {
    if (!this.plugins.has(pluginId))
      throw new Error(`Plugin "${pluginId}" is not registered`);
    const manifest = this.registry.get(pluginId);
    if (!manifest)
      throw new Error(`Plugin manifest not found for "${pluginId}"`);
    this.transitionState(pluginId, "loading");
    const mount = new PluginMount(() => {
      if (this.mounts.get(pluginId) !== mount) return;
      this.detach(
        pluginId,
        mount.pendingSession === undefined ? "timeout" : "init-timeout"
      );
      this.transitionState(pluginId, "error", "Plugin handshake timed out");
    }, hasAccess);
    this.mounts.set(pluginId, mount);
    try {
      if (!isCurrentHostAllowed(manifest)) {
        throw new Error(
          `Current host origin "${window.location.origin}" is not allowed for plugin "${pluginId}"`
        );
      }
      const loaded = await this.loader.load(
        pluginId,
        manifest,
        container,
        options,
        (iframe) => {
          if (this.mounts.get(pluginId) !== mount)
            throw new DOMException("Mount superseded", "AbortError");
          mount.iframe = iframe;
          this.messageBus.registerPlugin(
            pluginId,
            iframe,
            manifest.allowedOrigin
          );
        }
      );
      if (this.mounts.get(pluginId) === mount) {
        mount.iframe = loaded.iframe;
        loaded.state = mount.session === undefined ? "loading" : "active";
      }
    } catch (err) {
      if (this.mounts.get(pluginId) === mount) {
        logger.error(`Plugin "${pluginId}" could not be mounted`);
        this.detach(pluginId, "failed");
        this.transitionState(
          pluginId,
          "error",
          err instanceof Error ? err.message : String(err)
        );
      }
      throw err;
    }
  }

  waitForReady(pluginId: string): Promise<MountResult> {
    const mount = this.mounts.get(pluginId);
    if (mount) return mount.result;
    return Promise.resolve(
      this.plugins.get(pluginId)?.state === "error" ? "failed" : "cancelled"
    );
  }

  private detach(pluginId: string, result: Exclude<MountResult, "ready">) {
    const mount = this.mounts.get(pluginId);
    if (!mount) return;
    // Close the message boundary before DOM teardown. A failed DESTROY
    // notification cannot keep a stale frame or timer alive.
    if (mount.session !== undefined || mount.waitingForAck) {
      try {
        this.messageBus.sendToPlugin(
          pluginId,
          this.bindHandshakeSession(pluginId, {
            type: "DESTROY",
            id: `destroy-${pluginId}-${Date.now()}`,
          })
        );
      } catch {
        logger.warn("Plugin frame was already detached");
      }
    }
    this.mounts.delete(pluginId);
    mount.finish(result);
    this.messageBus.unregisterPlugin(pluginId);
    if (this.loader.isLoaded(pluginId)) this.loader.unload(pluginId);
    else mount.iframe?.remove();
  }

  async unloadPlugin(pluginId: string): Promise<void> {
    const info = this.plugins.get(pluginId);
    if (!info || info.state === "unloaded") return;
    this.detach(pluginId, "cancelled");
    this.transitionState(pluginId, "unloaded");
  }

  /** 获取插件运行状态 */
  getPluginState(pluginId: string): PluginState {
    const info = this.plugins.get(pluginId);
    if (!info) {
      throw new Error(`Plugin "${pluginId}" is not registered`);
    }
    return info.state;
  }

  /** 获取所有已注册插件 */
  getAllPlugins(): PluginInfo[] {
    return Array.from(this.plugins.values());
  }

  /** 获取插件配置 */
  getConfig() {
    return this.configService.getConfig();
  }

  /** 销毁插件系统，卸载所有插件并清理资源 */
  async destroy(): Promise<void> {
    logger.info("Destroying PluginSystem...");

    this.invalidateCatalog();

    // Cleanup subscriptions
    if (this.tokenUnsubscribe) {
      this.tokenUnsubscribe();
      this.tokenUnsubscribe = null;
    }
    if (this.readyUnsubscribe) {
      this.readyUnsubscribe();
      this.readyUnsubscribe = null;
    }
    this.initAckUnsubscribe?.();
    this.initAckUnsubscribe = null;
    if (this.tokenRefreshUnsubscribe) {
      this.tokenRefreshUnsubscribe();
      this.tokenRefreshUnsubscribe = null;
    }
    if (this.roleWriteArmUnsubscribe) {
      this.roleWriteArmUnsubscribe();
      this.roleWriteArmUnsubscribe = null;
    }
    if (this.roleWriteCancelUnsubscribe) {
      this.roleWriteCancelUnsubscribe();
      this.roleWriteCancelUnsubscribe = null;
    }
    if (this.roleWriteHandoffRequestUnsubscribe) {
      this.roleWriteHandoffRequestUnsubscribe();
      this.roleWriteHandoffRequestUnsubscribe = null;
    }
    if (this.roleWriteClaimUnsubscribe) {
      this.roleWriteClaimUnsubscribe();
      this.roleWriteClaimUnsubscribe = null;
    }

    // Destroy sub-modules
    this.messageBus.destroy();
    this.authService.destroy();

    logger.info("PluginSystem destroyed");
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  /**
   * Ask the canonical auth client to refresh the host session.
   *
   * Never answer from getAccessToken(): the currently stored token is the one
   * that just failed. authClient deduplicates concurrent refresh calls and its
   * token-change notification drives the TOKEN_UPDATE broadcast. A rejected
   * refresh therefore sends no stale token back to any plugin.
   */
  private async handleTokenRefreshRequest(pluginId: string): Promise<void> {
    logger.info(`Refreshing access token for plugin "${pluginId}"`);
    try {
      signalSensitiveRuntimeActivity();
      await this.authService.refreshAccessToken();
      logger.info(`Access token refreshed for plugin "${pluginId}"`);
    } catch {
      logger.warn(`Access token refresh failed for plugin "${pluginId}"`);
    }
  }

  /** Create initial PluginInfo from a manifest (state = unloaded) */
  private createPluginInfo(manifest: PluginManifest): PluginInfo {
    return {
      pluginId: manifest.id,
      name: manifest.name,
      nameI18n: manifest.nameI18n,
      description: manifest.description,
      icon: manifest.icon,
      group: manifest.group,
      state: "unloaded",
      enabled: manifest.enabled,
      order: manifest.order,
      accessScope: manifest.accessScope,
    };
  }

  /**
   * Transition a plugin to a new state, enforcing the state machine.
   * Logs every transition with pluginId and timestamp.
   */
  private transitionState(
    pluginId: string,
    newState: PluginState,
    errorMessage?: string
  ): void {
    const info = this.plugins.get(pluginId);
    if (!info) {
      throw new Error(`Plugin "${pluginId}" not found for state transition`);
    }

    const oldState = info.state;
    const allowed = VALID_TRANSITIONS.get(oldState);

    if (!allowed || !allowed.has(newState)) {
      throw new Error(
        `Invalid state transition for plugin "${pluginId}": ${oldState} → ${newState}`
      );
    }

    info.state = newState;

    if (newState === "error" && errorMessage) {
      info.lastError = errorMessage;
    }

    if (newState !== "error") {
      info.lastError = undefined;
    }

    logger.info(
      `[${new Date().toISOString()}] Plugin "${pluginId}" state: ${oldState} → ${newState}`
    );
  }

  /** Handle the first valid PLUGIN_READY in the current load epoch. */
  private handlePluginReady(pluginId: string, message: PluginMessage): void {
    const mount = this.mounts.get(pluginId);
    if (
      !mount?.iframe ||
      mount.session !== undefined ||
      mount.pendingSession !== undefined
    )
      return;
    const candidate = readHandshakeSession(message);
    if (candidate.present && !candidate.valid) return;
    if (message.payload?.initAck === true) {
      if (message.id.length > 256) return;
      mount.initRequestId = message.id;
    }
    mount.pendingSession = candidate.value;
    this.resumeAfterAuthorization(pluginId);
  }

  private handleInitAck(pluginId: string, message: PluginMessage) {
    const mount = this.mounts.get(pluginId);
    if (
      !mount?.waitingForAck ||
      !mount.initRequestId ||
      message.requestId !== mount.initRequestId ||
      !mount.hasAccess()
    )
      return;
    const session = readHandshakeSession(message);
    if (
      (session.present && !session.valid) ||
      session.value !== mount.pendingSession
    )
      return;
    this.completeHandshake(pluginId, mount);
  }

  /** Re-check the live mount. Only the handshake nonce or a refresh flag
   * waits here, never a credential belonging to a prior access revision. */
  resumeAfterAuthorization(pluginId: string): void {
    const mount = this.mounts.get(pluginId);
    if (!mount?.iframe || !mount.hasAccess()) return;
    if (mount.session !== undefined) {
      if (!mount.needsToken) return;
      const token = this.authService.getAccessToken();
      if (token)
        this.sendAfterHandshake(pluginId, {
          type: "TOKEN_UPDATE",
          id: `token-update-${Date.now()}`,
          payload: { token },
        });
      return;
    }
    if (mount.pendingSession === undefined) return;
    try {
      this.sendInitToPlugin(
        pluginId,
        mount.iframe,
        mount.pendingSession ?? undefined,
        mount.initRequestId
      );
    } catch {
      this.detach(pluginId, "failed");
      this.transitionState(pluginId, "error", "Could not initialize plugin");
      return;
    }
    if (mount.initRequestId) {
      // Never cache a token for retransmission. Resolve it again only after
      // checking the very same mount and the current access decision.
      mount.waitForAck(() => {
        if (this.mounts.get(pluginId) === mount)
          this.resumeAfterAuthorization(pluginId);
      });
      return;
    }
    this.completeHandshake(pluginId, mount);
  }

  private completeHandshake(pluginId: string, mount: PluginMount) {
    mount.session = mount.pendingSession;
    mount.pendingSession = undefined;
    this.transitionState(pluginId, "active");
    const loaded = this.loader.getLoaded(pluginId);
    if (loaded) loaded.state = "active";
    mount.finish("ready");
    if (mount.needsToken) this.resumeAfterAuthorization(pluginId);
    this.sendPendingRoleWriteHandoff(pluginId);
  }

  private handleRoleWriteArmRequest(
    pluginId: string,
    payload: Record<string, unknown> | undefined
  ): void {
    if (pluginId !== ROLE_WRITE_HANDOFF_PLUGIN_ID) {
      return;
    }

    const handoff = parseRoleWriteHandoff(payload);
    if (!handoff) {
      this.sendAfterHandshake(pluginId, {
        type: "ROLE_WRITE_CANARY_ARM_ACK",
        id: `role-write-arm-rejected-${Date.now()}`,
        payload: { accepted: false },
      });
      return;
    }

    this.pendingRoleWriteHandoffs.set(pluginId, handoff);
    this.sendAfterHandshake(pluginId, {
      type: "ROLE_WRITE_CANARY_ARM_ACK",
      id: `role-write-arm-accepted-${Date.now()}`,
      payload: {
        accepted: true,
        correlationId: handoff.correlationId,
        actorFingerprint: handoff.actorFingerprint,
      },
    });
  }

  private handleRoleWriteArmCancel(
    pluginId: string,
    payload: Record<string, unknown> | undefined
  ): void {
    if (pluginId !== ROLE_WRITE_HANDOFF_PLUGIN_ID) {
      return;
    }
    const pending = this.pendingRoleWriteHandoffs.get(pluginId);
    const correlationId = payload?.correlationId;
    if (
      !pending ||
      (typeof correlationId === "string" &&
        correlationId !== pending.correlationId)
    ) {
      return;
    }
    this.pendingRoleWriteHandoffs.delete(pluginId);
  }

  private handleRoleWriteHandoffClaim(
    pluginId: string,
    payload: Record<string, unknown> | undefined
  ): void {
    if (pluginId !== ROLE_WRITE_HANDOFF_PLUGIN_ID) {
      return;
    }
    const pending = this.pendingRoleWriteHandoffs.get(pluginId);
    if (
      !pending ||
      !pending.delivered ||
      payload?.correlationId !== pending.correlationId ||
      payload?.actorFingerprint !== pending.actorFingerprint
    ) {
      return;
    }
    this.pendingRoleWriteHandoffs.delete(pluginId);
  }

  private handleRoleWriteHandoffRequest(
    pluginId: string,
    payload: Record<string, unknown> | undefined
  ): void {
    if (
      pluginId !== ROLE_WRITE_HANDOFF_PLUGIN_ID ||
      payload?.targetPath !== ROLE_WRITE_HANDOFF_TARGET_PATH
    ) {
      return;
    }
    // A replacement iframe can report ready before its SPA router reaches
    // /users. In that case the initial handoff is intentionally ignored by
    // the plugin, so its explicit target-route request must be allowed one
    // retry until the plugin claims the short-lived handoff.
    this.sendPendingRoleWriteHandoff(pluginId, true);
  }

  private sendPendingRoleWriteHandoff(
    pluginId: string,
    forceTargetRouteRetry = false
  ): void {
    if (pluginId !== ROLE_WRITE_HANDOFF_PLUGIN_ID) {
      return;
    }
    const pending = this.pendingRoleWriteHandoffs.get(pluginId);
    if (!pending || (pending.delivered && !forceTargetRouteRetry)) {
      return;
    }
    if (Date.parse(pending.expiresAt) <= Date.now()) {
      this.pendingRoleWriteHandoffs.delete(pluginId);
      return;
    }

    pending.delivered = true;
    this.sendAfterHandshake(pluginId, {
      type: "ROLE_WRITE_CANARY_HANDOFF",
      id: `role-write-handoff-${Date.now()}`,
      payload: {
        correlationId: pending.correlationId,
        actorFingerprint: pending.actorFingerprint,
        matchedSelectorKind: pending.matchedSelectorKind,
        armedAt: pending.armedAt,
        expiresAt: pending.expiresAt,
        handoffClaimed: false,
        targetPath: pending.targetPath,
      },
    });
  }

  private sendInitToPlugin(
    pluginId: string,
    iframe: HTMLIFrameElement,
    handshakeSession?: string,
    requestId?: string
  ): void {
    const manifest = this.registry.get(pluginId);
    const token = this.authService.getAccessToken();
    if (!manifest || !token) throw new Error("Missing plugin or session");
    signalSensitiveRuntimeActivity();
    this.loader.sendInitMessage(
      iframe,
      manifest,
      token,
      handshakeSession,
      ...(requestId ? [requestId] : [])
    );
  }

  private bindHandshakeSession(
    pluginId: string,
    message: PluginMessage
  ): PluginMessage {
    const mount = this.mounts.get(pluginId);
    const handshakeSession = mount?.session ?? mount?.pendingSession;
    if (!handshakeSession) {
      return message;
    }

    return {
      ...message,
      payload: {
        ...(message.payload ?? {}),
        handshakeSession,
      },
    };
  }

  private sendAfterHandshake(pluginId: string, message: PluginMessage): void {
    const mount = this.mounts.get(pluginId);
    if (mount?.waitingForAck && message.type === "TOKEN_UPDATE") {
      mount.needsToken = true;
      return;
    }
    if (mount?.session === undefined) return;
    if (message.type === "TOKEN_UPDATE") {
      mount.needsToken = !mount.hasAccess();
      if (mount.needsToken) return;
      signalSensitiveRuntimeActivity();
    }
    this.messageBus.sendToPlugin(
      pluginId,
      this.bindHandshakeSession(pluginId, message)
    );
  }

  private broadcastAfterHandshake(message: PluginMessage): void {
    for (const pluginId of this.mounts.keys()) {
      this.sendAfterHandshake(pluginId, message);
    }
  }

  private matchesCurrentHandshake(
    pluginId: string,
    message: PluginMessage
  ): boolean {
    const mount = this.mounts.get(pluginId);
    if (mount?.session === undefined || !mount.hasAccess()) {
      return false;
    }

    const expected = mount.session;
    const candidate = readHandshakeSession(message);
    if (expected === null) {
      return !candidate.present;
    }
    return candidate.present && candidate.valid && candidate.value === expected;
  }

  /**
   * 广播主题变更到所有活跃插件。
   * 供外部（如 PluginLayout）在主题切换时调用。
   */
  broadcastThemeChange(theme: string, dark: boolean): void {
    this.broadcastAfterHandshake({
      type: "THEME_CHANGE",
      id: `theme-change-${Date.now()}`,
      payload: { theme, dark },
    });
  }

  /**
   * 广播语言变更到所有活跃插件。
   * 供外部（如 PluginLayout）在语言切换时调用。
   */
  broadcastLangChange(lang: string): void {
    this.broadcastAfterHandshake({
      type: "LANG_CHANGE",
      id: `lang-change-${Date.now()}`,
      payload: { lang },
    });
  }

  /**
   * Subscribe to semantic EVENT messages from registered plugin iframes.
   * The MessageBus has already validated source and origin before invoking
   * the handler.
   */
  onPluginEvent(handler: MessageHandler): Unsubscribe {
    return this.messageBus.onMessageType("EVENT", (pluginId, message) => {
      if (this.matchesCurrentHandshake(pluginId, message)) {
        handler(pluginId, message);
      }
    });
  }

  /** 获取 PluginLoader 实例（供视图层获取 iframe 引用） */
  getLoader(): PluginLoader {
    return this.loader;
  }
}

export default PluginSystem;
