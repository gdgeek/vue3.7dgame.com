import { createLogger } from "@/utils/logger";
import { buildPluginIframeUrl } from "@/plugin-system/utils/pluginUrl";
import authClient from "@/services/auth/authClient";

import type { PluginManifest, PluginState } from "@/plugin-system/types";

const logger = createLogger("PluginLoader");

/** Default sandbox attributes for plugin iframes */
const DEFAULT_SANDBOX =
  "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads";

/** Represents a plugin that has been loaded into an iframe */
export interface LoadedPlugin {
  pluginId: string;
  iframe: HTMLIFrameElement;
  origin: string;
  state: PluginState;
  loadedAt: number;
}

/** Options passed when loading a plugin to customise the iframe URL */
export interface PluginLoadOptions {
  /** Current UI language code, e.g. "zh-CN" */
  lang?: string;
  /** Current theme name, e.g. "edu-friendly" */
  theme?: string;
  /** Relative URL inside the plugin app, e.g. "/sample?tab=detail" */
  pluginUrl?: string;
  /** Plugin version string, appended as ?v=xxx to bust cache */
  version?: string;
  /** Cache-busting token for the iframe entry document */
  cacheBust?: string;
}

/**
 * PluginLoader — iframe 创建与 INIT 消息发送
 *
 * 负责创建 iframe、设置 sandbox/src、挂载 iframe，并提供 INIT 发送方法。
 * 插件业务初始化由 PluginSystem 在收到 PLUGIN_READY 后触发。
 */
export class PluginLoader {
  private loaded: Map<string, LoadedPlugin> = new Map();

  /**
   * 加载插件：创建 iframe 并立即返回宿主侧挂载记录。
   *
   * @param pluginId  插件唯一标识
   * @param manifest  插件清单
   * @param container 挂载 iframe 的 DOM 容器
   * @param options   可选的 lang/theme 参数，会附加到 iframe URL
   * @returns 已挂载的插件记录
   */
  async load(
    pluginId: string,
    manifest: PluginManifest,
    container: HTMLElement,
    options?: PluginLoadOptions,
    onIframeCreated?: (iframe: HTMLIFrameElement) => void
  ): Promise<LoadedPlugin> {
    const existing = this.loaded.get(pluginId);
    if (existing) {
      // If the origin changed (e.g. local config overriding production URL),
      // unload the stale iframe so the new URL is loaded fresh.
      if (existing.origin !== manifest.allowedOrigin) {
        logger.info(
          `Plugin "${pluginId}" origin changed (${existing.origin} → ${manifest.allowedOrigin}), reloading`
        );
        this.unload(pluginId);
      } else {
        logger.warn(`Plugin "${pluginId}" is already loaded, skipping`);
        return existing;
      }
    }

    // Build iframe URL with optional lang/theme/version/cache-busting query params
    const iframeUrl = this.buildPluginUrl(manifest.url, {
      ...options,
      version: options?.version ?? manifest.version,
      cacheBust: options?.cacheBust ?? String(Date.now()),
    });

    logger.info(`Mounting plugin "${pluginId}"`);

    const iframe = document.createElement("iframe");
    iframe.setAttribute("sandbox", manifest.sandbox ?? DEFAULT_SANDBOX);
    iframe.setAttribute("allow", "clipboard-write; clipboard-read");
    iframe.title = manifest.name;

    if (import.meta.env.DEV) {
      // Local ports share cookies. An unrelated app's cookies can exceed a
      // plugin server's header limit before its document can send READY.
      // Local plugins authenticate via INIT, independently of host cookies.
      const target = new URL(iframeUrl);
      const host = window.location;
      if (
        ["localhost", "127.0.0.1", "[::1]"].includes(host.hostname) &&
        target.hostname === host.hostname &&
        target.protocol === host.protocol &&
        target.port !== host.port
      )
        iframe.setAttribute("credentialless", "");
    }

    // Style: fill container
    iframe.style.width = "100%";
    iframe.style.height = "100%";
    iframe.style.border = "0";

    // Register before navigation starts so an eagerly cached plugin cannot send
    // PLUGIN_READY before the host MessageBus knows this iframe.
    onIframeCreated?.(iframe);

    const record: LoadedPlugin = {
      pluginId,
      iframe,
      origin: manifest.allowedOrigin,
      state: "loading",
      loadedAt: Date.now(),
    };

    this.loaded.set(pluginId, record);
    try {
      iframe.src = iframeUrl;
      container.appendChild(iframe);
    } catch (error) {
      this.loaded.delete(pluginId);
      iframe.remove();
      throw error;
    }

    return record;
  }

  /** 卸载插件：销毁 iframe，释放资源 */
  unload(pluginId: string): void {
    const record = this.loaded.get(pluginId);
    if (!record) {
      logger.warn(`Cannot unload: plugin "${pluginId}" not found`);
      return;
    }

    record.iframe.parentElement?.removeChild(record.iframe);
    this.loaded.delete(pluginId);
    logger.info(`Plugin "${pluginId}" unloaded`);
  }

  /** 获取已加载的插件 */
  getLoaded(pluginId: string): LoadedPlugin | undefined {
    return this.loaded.get(pluginId);
  }

  /** 检查是否已加载 */
  isLoaded(pluginId: string): boolean {
    return this.loaded.has(pluginId);
  }

  /**
   * Send the INIT postMessage to the plugin iframe with token and config.
   * Public so that external callers (e.g. PluginSystem) can
   * trigger INIT after receiving PLUGIN_READY from the plugin.
   */
  public sendInitMessage(
    iframe: HTMLIFrameElement,
    manifest: PluginManifest,
    token?: string,
    handshakeSession?: string,
    requestId?: string
  ): void {
    const jwt = token ?? this.getToken();
    const message = {
      type: "INIT" as const,
      id: `init-${manifest.id}-${Date.now()}`,
      ...(requestId && { requestId }),
      payload: {
        token: jwt,
        ...(handshakeSession ? { handshakeSession } : {}),
        config: JSON.parse(
          JSON.stringify({
            ...(manifest.extraConfig ?? {}),
            hostContext: {
              pluginId: manifest.id,
              group: manifest.group,
            },
          })
        ),
      },
    };

    const target = iframe.contentWindow;
    if (!target) throw new Error("Plugin frame detached before INIT");
    target.postMessage(message, manifest.allowedOrigin);
    logger.debug(`INIT message sent to plugin "${manifest.id}"`);
  }

  /**
   * Retrieve the current access token from the Token store.
   */
  public getToken(): string {
    return authClient.getAccessToken() || "";
  }

  /** Get the loaded iframe element for a plugin */
  public getIframe(pluginId: string): HTMLIFrameElement | undefined {
    return this.loaded.get(pluginId)?.iframe;
  }

  /**
   * Build the full iframe URL by appending lang/theme/version/cache-busting query parameters.
   */
  private buildPluginUrl(baseUrl: string, options?: PluginLoadOptions): string {
    return buildPluginIframeUrl(baseUrl, options);
  }
}

export default PluginLoader;
