import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

import type { PluginsConfig, PluginManifest } from "@/plugin-system/types";

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

// Mock the logger
vi.mock("@/utils/logger", () => ({
  createLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    log: vi.fn(),
  }),
}));

// Mock systemAdminApi (used by loadApiConfig)
const mockGetSystemAdminPluginList = vi.fn();
vi.mock("@/plugin-system/services/systemAdminApi", () => ({
  getSystemAdminPluginList: (...args: unknown[]) =>
    mockGetSystemAdminPluginList(...args),
}));

// Import after mocks are set up
import { ConfigService } from "@/plugin-system/services/ConfigService";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makePlugin(overrides: Partial<PluginManifest> = {}): PluginManifest {
  return {
    id: "test-plugin",
    name: "Test Plugin",
    description: "A test plugin",
    url: "https://test.example.com",
    icon: "Edit",
    group: "tools",
    enabled: true,
    order: 1,
    allowedOrigin: "https://test.example.com",
    accessScope: "auth-only",
    version: "1.0.0",
    ...overrides,
  };
}

function makeConfig(overrides: Partial<PluginsConfig> = {}): PluginsConfig {
  return {
    version: "1.0.0",
    menuGroups: [{ id: "tools", name: "Tools", icon: "Tools", order: 1 }],
    plugins: [makePlugin()],
    ...overrides,
  };
}

/**
 * Mock fetch for local config (/config/plugins.json) and plugin manifests.
 * API config uses request.get which is mocked separately.
 */
function mockLocalFetch(config: PluginsConfig | null, ok = true) {
  global.fetch = vi.fn().mockResolvedValue({
    ok,
    status: ok ? 200 : 404,
    statusText: ok ? "OK" : "Not Found",
    json: vi.fn().mockResolvedValue(config),
  });
}

function mockLocalFetchError(error: Error) {
  global.fetch = vi.fn().mockRejectedValue(error);
}

function mockApiConfig(config: PluginsConfig | null) {
  if (config) {
    mockGetSystemAdminPluginList.mockResolvedValue({ data: { data: config } });
  } else {
    mockGetSystemAdminPluginList.mockRejectedValue(new Error("API error"));
  }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("ConfigService", () => {
  let service: ConfigService;

  beforeEach(() => {
    service = new ConfigService();
    mockGetSystemAdminPluginList.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  describe("loadConfig", () => {
    it("does not append the localhost-only prefab plugin in production without registration", async () => {
      vi.stubEnv("DEV", false);
      const builtin = makePlugin({ id: "system-admin" });
      mockApiConfig(null);
      mockLocalFetch(
        makeConfig({
          plugins: [
            builtin,
            makePlugin({
              id: "phototype",
              url: "http://localhost:3017/",
              developmentOnly: true,
            }),
          ],
        })
      );

      const result = await service.loadConfig();

      expect(result.plugins).toEqual([builtin]);
    });

    it.each([true, false])(
      "only overrides the registered prefab URL in development (DEV=%s)",
      async (isDevelopment) => {
        vi.stubEnv("DEV", isDevelopment);
        const registeredPlugin = makePlugin({
          id: "phototype",
          url: "https://registered.example.com/",
          allowedOrigin: "https://registered.example.com",
          accessScope: "root-only",
        });
        mockApiConfig(makeConfig({ plugins: [registeredPlugin] }));
        mockLocalFetch(
          makeConfig({
            plugins: [
              {
                ...registeredPlugin,
                url: "http://localhost:3017/",
                allowedOrigin: "http://localhost:3017",
                developmentOnly: true,
              },
            ],
          })
        );

        const result = await service.loadConfig();

        expect(result.plugins).toHaveLength(1);
        expect(result.plugins[0].url).toBe(
          isDevelopment ? "http://localhost:3017/" : registeredPlugin.url
        );
      }
    );

    it("should derive allowedOrigin from url when local plugins.json omits it", async () => {
      const localConfig = makeConfig({
        plugins: [
          {
            ...makePlugin(),
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            allowedOrigin: undefined as any,
            url: "https://local.example.com/app/index.html",
          },
        ],
      });
      mockLocalFetch(localConfig);
      mockApiConfig({ version: "0.0.0", menuGroups: [], plugins: [] });

      const result = await service.loadConfig();

      expect(result.plugins).toHaveLength(1);
      expect(result.plugins[0].allowedOrigin).toBe("https://local.example.com");
      expect(result.plugins[0].accessScope).toBe("auth-only");
    });

    it("should derive allowedOrigin from url when API config omits it", async () => {
      mockLocalFetch({ version: "0.0.0", menuGroups: [], plugins: [] });
      mockApiConfig(
        makeConfig({
          plugins: [
            {
              ...makePlugin(),
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              allowedOrigin: undefined as any,
              url: "https://api.example.com/embedded/plugin",
            },
          ],
        })
      );

      const result = await service.loadConfig();

      expect(result.plugins).toHaveLength(1);
      expect(result.plugins[0].allowedOrigin).toBe("https://api.example.com");
      expect(result.plugins[0].accessScope).toBe("auth-only");
    });

    it("should default plugin accessScope to auth-only when omitted by API", async () => {
      mockLocalFetch({ version: "0.0.0", menuGroups: [], plugins: [] });
      mockApiConfig(
        makeConfig({
          plugins: [
            {
              ...makePlugin(),
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              accessScope: undefined as any,
            },
          ],
        })
      );

      const result = await service.loadConfig();

      expect(result.plugins[0].accessScope).toBe("auth-only");
    });

    it("should let local accessScope override API accessScope for the same plugin id", async () => {
      const apiPlugin = makePlugin({
        id: "shared",
        name: "API Name",
        accessScope: "auth-only",
      });
      mockApiConfig(makeConfig({ plugins: [apiPlugin] }));

      const localPlugin = makePlugin({
        id: "shared",
        name: "Local Name",
        accessScope: "root-only",
      });
      mockLocalFetch(makeConfig({ plugins: [localPlugin] }));

      const result = await service.loadConfig();

      expect(result.plugins).toHaveLength(1);
      expect(result.plugins[0].name).toBe("Local Name");
      expect(result.plugins[0].accessScope).toBe("root-only");
    });

    it("should return local config when API has no plugins", async () => {
      const localConfig = makeConfig();
      mockLocalFetch(localConfig);
      mockApiConfig({ version: "0.0.0", menuGroups: [], plugins: [] });

      const result = await service.loadConfig();

      expect(result.plugins).toHaveLength(1);
      expect(result.plugins[0].id).toBe("test-plugin");
    });

    it("should return API config when local fetch fails", async () => {
      mockLocalFetchError(new Error("Network error"));
      const apiConfig = makeConfig({ version: "2.0.0" });
      mockApiConfig(apiConfig);

      const result = await service.loadConfig();

      expect(result.plugins).toHaveLength(1);
      expect(result.version).toBe("2.0.0");
    });

    it("should merge local plugins over API config by id", async () => {
      const apiPlugin = makePlugin({ id: "shared", name: "API Name" });
      mockApiConfig(makeConfig({ plugins: [apiPlugin] }));

      const localPlugin = makePlugin({ id: "shared", name: "Local Name" });
      mockLocalFetch(makeConfig({ plugins: [localPlugin] }));

      const result = await service.loadConfig();

      expect(result.plugins).toHaveLength(1);
      expect(result.plugins[0].name).toBe("Local Name");
    });

    it("should append new local plugins not in API config", async () => {
      const apiPlugin = makePlugin({ id: "api-only" });
      mockApiConfig(makeConfig({ plugins: [apiPlugin] }));

      const localPlugin = makePlugin({ id: "local-new", name: "New Plugin" });
      mockLocalFetch(makeConfig({ plugins: [localPlugin] }));

      const result = await service.loadConfig();

      expect(result.plugins).toHaveLength(2);
      expect(result.plugins[0].id).toBe("api-only");
      expect(result.plugins[1].id).toBe("local-new");
    });

    it("should use local version when provided", async () => {
      mockApiConfig(makeConfig({ version: "1.0.0" }));
      mockLocalFetch(makeConfig({ version: "2.0.0" }));

      const result = await service.loadConfig();

      expect(result.version).toBe("2.0.0");
    });

    it("should merge local menuGroups over API menuGroups", async () => {
      mockApiConfig(makeConfig());
      const localGroups = [
        { id: "custom", name: "Custom", icon: "Star", order: 1 },
      ];
      mockLocalFetch(makeConfig({ menuGroups: localGroups }));

      const result = await service.loadConfig();

      // local menuGroups appended (different id from API's "tools")
      expect(result.menuGroups).toHaveLength(2);
      expect(result.menuGroups[1].id).toBe("custom");
    });
  });

  it("starts both sources together and shares one pending snapshot", async () => {
    let resolve!: (value: unknown) => void;
    mockGetSystemAdminPluginList.mockReturnValue(
      new Promise((done) => {
        resolve = done;
      })
    );
    mockLocalFetch(makeConfig());
    const one = service.loadConfig();
    const two = service.loadConfig();
    expect(global.fetch).toHaveBeenCalledOnce();
    expect(mockGetSystemAdminPluginList).toHaveBeenCalledOnce();
    resolve({ data: makeConfig({ plugins: [] }) });
    expect(await one).toBe(await two);
  });

  it("recovers a missing API source without discarding or re-fetching the local source", async () => {
    mockLocalFetch(makeConfig());
    mockApiConfig(null);
    await service.loadConfig();
    expect(service.incomplete).toBe(true);
    mockApiConfig(makeConfig({ plugins: [makePlugin({ id: "recovered" })] }));
    expect((await service.loadConfig()).plugins.map((p) => p.id)).toEqual([
      "recovered",
      "test-plugin",
    ]);
    expect(service.incomplete).toBe(false);
    expect(global.fetch).toHaveBeenCalledOnce();
  });

  it("isolates malformed entries, including siblings of a retired plugin", async () => {
    mockLocalFetch(makeConfig({ plugins: [] }));
    mockGetSystemAdminPluginList.mockResolvedValue({
      data: {
        ...makeConfig(),
        plugins: [
          null,
          { name: 3 },
          makePlugin({ id: "good" }),
          makePlugin({ id: "webgl-preview" }),
        ],
        menuGroups: [null, ...makeConfig().menuGroups],
      },
    });
    const result = await service.loadConfig();
    expect(result.plugins.map((p) => p.id)).toEqual(["good"]);
    expect(result.menuGroups.map((g) => g.id)).toEqual(["tools"]);
    expect(service.incomplete).toBe(true);
    mockApiConfig(
      makeConfig({
        plugins: [
          makePlugin({ id: "good" }),
          makePlugin({ id: "fixed" }),
          makePlugin({ id: "webgl-preview" }),
        ],
      })
    );
    expect((await service.loadConfig()).plugins.map((p) => p.id)).toEqual([
      "good",
      "fixed",
    ]);
    expect(service.incomplete).toBe(false);
    expect(global.fetch).toHaveBeenCalledOnce();
  });

  it("rejects a conflicting declared origin without dropping healthy siblings or lifting a local override", async () => {
    mockApiConfig(makeConfig());
    mockLocalFetch(
      makeConfig({
        plugins: [
          makePlugin({ url: "https://different.example.com/" }),
          makePlugin({ id: "working", allowedOrigin: undefined }),
        ],
      })
    );
    const catalog = await service.loadConfig();
    expect(catalog.plugins.map((entry) => entry.enabled)).toEqual([
      false,
      true,
    ]);
    expect(catalog.plugins[0].allowedOrigin).toBe("https://test.example.com");
    expect(service.incomplete).toBe(true);
  });

  it("treats an explicit invalid scope as a broken override and only defaults omitted scopes", async () => {
    mockApiConfig(makeConfig());
    mockLocalFetch(
      makeConfig({
        plugins: [
          { ...makePlugin(), accessScope: null } as unknown as PluginManifest,
          makePlugin({ id: "legacy", accessScope: undefined }),
        ],
      })
    );
    const catalog = await service.loadConfig();
    expect(catalog.plugins.map(({ enabled }) => enabled)).toEqual([
      false,
      true,
    ]);
    expect(catalog.plugins[1].accessScope).toBe("auth-only");
    expect(service.incomplete).toBe(true);
  });

  it("retains a disabled override across a retry failure and rechecks only the broken source", async () => {
    mockApiConfig(makeConfig());
    mockLocalFetch(
      makeConfig({
        plugins: [
          makePlugin({ url: "invalid", accessScope: "root-only" }),
          makePlugin({ id: "working" }),
        ],
      })
    );
    const first = await service.loadConfig();
    expect(first.plugins.filter((p) => p.enabled).map((p) => p.id)).toEqual([
      "working",
    ]);
    expect(service.incomplete).toBe(true);
    mockLocalFetch(null, false);
    expect((await service.loadConfig()).plugins).toEqual(first.plugins);
    expect(service.incomplete).toBe(true);
    mockLocalFetch(
      makeConfig({
        plugins: [
          makePlugin({ accessScope: "root-only" }),
          makePlugin({ id: "working" }),
        ],
      })
    );
    const repaired = await service.loadConfig();
    expect(repaired.plugins[0]).toMatchObject({
      enabled: true,
      accessScope: "root-only",
    });
    expect(service.incomplete).toBe(false);
    expect(mockGetSystemAdminPluginList).toHaveBeenCalledOnce();
  });

  it("never revives a previous account's slow response after an explicit refresh", async () => {
    let done!: (value: unknown) => void;
    mockLocalFetch(makeConfig({ plugins: [] }));
    mockGetSystemAdminPluginList.mockReturnValueOnce(
      new Promise((resolve) => {
        done = resolve;
      })
    );
    const old = service.loadConfig();
    mockApiConfig(makeConfig({ plugins: [makePlugin({ id: "new" })] }));
    await service.refreshConfig();
    done({ data: makeConfig({ plugins: [makePlugin({ id: "old" })] }) });
    await old;
    expect(service.getConfig()?.plugins.map((p) => p.id)).toEqual(["new"]);
  });

  describe("getConfig (cache)", () => {
    it("should return null before loadConfig is called", () => {
      expect(service.getConfig()).toBeNull();
    });

    it("should return cached config after loadConfig", async () => {
      const config = makeConfig();
      mockLocalFetch(config);
      mockApiConfig({ version: "0.0.0", menuGroups: [], plugins: [] });

      await service.loadConfig();

      expect(service.getConfig()).not.toBeNull();
    });

    it("should return cached result on second loadConfig call without re-fetching", async () => {
      const config = makeConfig();
      mockLocalFetch(config);
      mockApiConfig({ version: "0.0.0", menuGroups: [], plugins: [] });

      await service.loadConfig();
      await service.loadConfig();

      // fetch called once for local, request.get called once for API
      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(mockGetSystemAdminPluginList).toHaveBeenCalledTimes(1);
    });
  });

  describe("refreshConfig", () => {
    it("should clear cache and reload", async () => {
      mockLocalFetch(makeConfig({ version: "1.0.0" }));
      mockApiConfig({ version: "0.0.0", menuGroups: [], plugins: [] });
      await service.loadConfig();

      mockLocalFetch(makeConfig({ version: "2.0.0" }));
      mockApiConfig({ version: "0.0.0", menuGroups: [], plugins: [] });
      const result = await service.refreshConfig();

      expect(result.version).toBe("2.0.0");
    });

    it("should update getConfig after refresh", async () => {
      mockLocalFetch(makeConfig({ version: "1.0.0" }));
      mockApiConfig({ version: "0.0.0", menuGroups: [], plugins: [] });
      await service.loadConfig();

      mockLocalFetch(makeConfig({ version: "2.0.0" }));
      mockApiConfig({ version: "0.0.0", menuGroups: [], plugins: [] });
      await service.refreshConfig();

      expect(service.getConfig()?.version).toBe("2.0.0");
    });
  });

  describe("error handling", () => {
    it("should use empty config when both API and local fail", async () => {
      mockLocalFetchError(new Error("Network error"));
      mockApiConfig(null);

      const result = await service.loadConfig();

      expect(result).toEqual({
        version: "0.0.0",
        menuGroups: [],
        plugins: [],
      });
    });

    it("should use API config when local fetch returns invalid data", async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: vi.fn().mockResolvedValue({ invalid: true }),
      });
      const apiConfig = makeConfig();
      mockApiConfig(apiConfig);

      const result = await service.loadConfig();

      expect(result.plugins).toHaveLength(1);
    });
  });
});
