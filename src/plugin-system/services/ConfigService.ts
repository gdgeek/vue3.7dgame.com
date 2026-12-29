import { createLogger } from "@/utils/logger";
import { getSystemAdminPluginList } from "./systemAdminApi";
import { pluginRead } from "./pluginRead";
import { pluginOrigin, validatePluginManifest } from "../core/PluginRegistry";
import type { PluginManifest, PluginsConfig } from "@/plugin-system/types";

type CatalogSource = PluginsConfig & { partial?: true };
const logger = createLogger("ConfigService");
const EMPTY_CONFIG: CatalogSource = {
  version: "0.0.0",
  menuGroups: [],
  plugins: [],
};

function normalizePlugin(plugin: PluginManifest): PluginManifest {
  const text = (value: unknown) =>
    typeof value === "string" ? value.trim() : "";
  const name = text(plugin.name);
  return {
    ...plugin,
    name,
    description: text(plugin.description) || name,
    version: text(plugin.version) || "0.0.0",
    accessScope:
      plugin.accessScope === undefined ? "auth-only" : plugin.accessScope,
    // Derive an omitted origin only. An explicit trust boundary must match
    // the actual document URL before this entry may receive a credential.
    allowedOrigin:
      plugin.allowedOrigin === undefined
        ? (pluginOrigin(plugin.url) ?? "")
        : plugin.allowedOrigin,
  };
}

function normalizeConfig(value: unknown, local: boolean): CatalogSource {
  const config = value as Partial<PluginsConfig> | null;
  if (
    !config ||
    typeof config.version !== "string" ||
    !Array.isArray(config.menuGroups) ||
    !Array.isArray(config.plugins)
  ) {
    throw new Error("Invalid plugin catalog");
  }
  const menuGroups = config.menuGroups.filter(
    (group) =>
      typeof group?.id === "string" &&
      group.id.trim() &&
      typeof group.name === "string"
  );
  let partial = menuGroups.length !== config.menuGroups.length;
  const plugins: PluginManifest[] = [];
  for (const entry of config.plugins) {
    if (typeof entry?.id !== "string" || !entry.id.trim()) {
      partial = true;
      continue;
    }
    if (
      entry.id === "webgl-preview" ||
      (local && entry.developmentOnly && !import.meta.env.DEV)
    )
      continue;
    const plugin = normalizePlugin(entry);
    if (plugin.enabled !== false && !validatePluginManifest(plugin).valid) {
      // Keep the disabled ID so a bad override cannot silently expose a
      // differently scoped entry from the other source.
      plugin.enabled = false;
      partial = true;
    }
    plugins.push(plugin);
  }
  return {
    version: config.version,
    menuGroups,
    plugins,
    ...(partial && { partial }),
  };
}

// Replacing a Map value preserves the position of the original item. A local
// override (including enabled:false) always takes precedence over the API.
function mergeById<T extends { id: string }>(base: T[], overrides: T[]): T[] {
  return [
    ...new Map([...base, ...overrides].map((item) => [item.id, item])).values(),
  ];
}

export class ConfigService {
  private api: CatalogSource | null = null;
  private apiStale = false;
  private local: CatalogSource | null = null;
  private cachedConfig: PluginsConfig | null = null;
  private pending?: {
    controller: AbortController;
    promise: Promise<PluginsConfig>;
  };

  get incomplete() {
    return this.apiStale || !this.api || !this.local || !!this.local.partial;
  }

  getConfig(): PluginsConfig | null {
    return this.cachedConfig;
  }

  invalidateApi() {
    this.apiStale = true;
  }

  // A valid empty catalog is authoritative. A missing source is retried on
  // recovery without throwing away the other source or duplicating requests.
  async loadConfig(
    onLocal?: (catalog: PluginsConfig) => void
  ): Promise<PluginsConfig> {
    if (this.pending) return this.pending.promise;
    if (this.cachedConfig && !this.incomplete) return this.cachedConfig;
    const controller = new AbortController();
    const promise = this.readSources(controller.signal, onLocal);
    this.pending = { controller, promise };
    try {
      return await promise;
    } finally {
      if (this.pending?.controller === controller) this.pending = undefined;
    }
  }

  private async readSources(
    signal: AbortSignal,
    onLocal?: (catalog: PluginsConfig) => void
  ): Promise<PluginsConfig> {
    let remoteSettled = false;
    const remote =
      this.api && !this.apiStale
        ? Promise.resolve(this.api)
        : this.loadApiConfig(signal);
    const localRead =
      this.local && !this.local.partial
        ? Promise.resolve(this.local)
        : this.loadLocalConfig(signal);
    // Only the static overrides have final precedence. Never expose a remote
    // tool early: the local catalog can still disable it or raise its scope.
    const [incoming, local] = await Promise.all([
      remote.then((source) => {
        remoteSettled = true;
        return source;
      }),
      localRead.then((source) => {
        if (
          onLocal &&
          !this.cachedConfig &&
          !signal.aborted &&
          !remoteSettled &&
          source.plugins.some((entry) => entry.enabled)
        ) {
          onLocal({
            version: source.version,
            menuGroups: mergeById([], source.menuGroups),
            plugins: mergeById([], source.plugins),
          });
        }
        return source;
      }),
    ]);
    if (signal.aborted) return EMPTY_CONFIG;
    // A transient read failure is not a removal. Reuse only the current
    // principal's last catalog, and keep the retry action visible.
    this.apiStale = incoming === EMPTY_CONFIG || !!incoming.partial;
    if (incoming !== EMPTY_CONFIG) this.api = incoming;
    const api = this.api ?? EMPTY_CONFIG;
    if (local !== EMPTY_CONFIG) this.local = local;
    const overrides = this.local ?? EMPTY_CONFIG;
    this.cachedConfig = {
      version:
        overrides.version !== EMPTY_CONFIG.version
          ? overrides.version
          : api.version,
      menuGroups: mergeById(api.menuGroups, overrides.menuGroups),
      plugins: mergeById(api.plugins, overrides.plugins),
    };
    return this.cachedConfig;
  }

  async loadLocalConfig(owner?: AbortSignal): Promise<CatalogSource> {
    try {
      return await pluginRead(async (signal) => {
        const response = await fetch(
          `/config/plugins.json?v=${__APP_INFO__.buildTimestamp}`,
          { signal, cache: "no-cache" }
        );
        if (!response.ok) throw new Error("Local catalog unavailable");
        return normalizeConfig(await response.json(), true);
      }, owner);
    } catch {
      if (!owner?.aborted) logger.warn("Local plugin catalog unavailable");
      return EMPTY_CONFIG;
    }
  }

  async loadApiConfig(owner?: AbortSignal): Promise<CatalogSource> {
    try {
      return await pluginRead(async (signal) => {
        const res = await getSystemAdminPluginList(signal);
        if (
          (res.data?.code !== undefined && res.data.code !== 0) ||
          res.data?.success === false
        )
          throw new Error("Plugin catalog request failed");
        return normalizeConfig(res.data?.data ?? res.data, false);
      }, owner);
    } catch {
      if (!owner?.aborted) logger.warn("API plugin catalog unavailable");
      return EMPTY_CONFIG;
    }
  }

  clearCache() {
    this.pending?.controller.abort();
    this.pending = undefined;
    this.apiStale = false;
    this.cachedConfig = null;
    this.api = null;
    this.local = null;
  }

  refreshConfig(): Promise<PluginsConfig> {
    this.clearCache();
    return this.loadConfig();
  }
}

export default ConfigService;
