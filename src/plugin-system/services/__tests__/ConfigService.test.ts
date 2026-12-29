import { beforeEach, describe, expect, it, vi } from "vitest";
import ConfigService from "../ConfigService";

const mockGet = vi.fn();

vi.mock("@/utils/request", () => ({
  default: {
    get: (...args: unknown[]) => mockGet(...args),
  },
}));

describe("ConfigService", () => {
  beforeEach(() => {
    mockGet.mockReset();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("loads plugin config without sending a domain query parameter", async () => {
    mockGet.mockResolvedValue({
      data: {
        version: "1.0.0",
        menuGroups: [],
        plugins: [],
      },
    });

    const service = new ConfigService();
    await service.loadApiConfig();

    expect(mockGet).toHaveBeenCalledWith(
      expect.stringContaining("/v1/plugin/list"),
      expect.objectContaining({
        skipErrorMessage: true,
      })
    );
    expect(mockGet.mock.calls[0]?.[1]?.params).toBeUndefined();
  });

  it("uses a stable build version when loading local plugins config", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        version: "1.0.0",
        menuGroups: [],
        plugins: [],
      }),
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("__APP_INFO__", { buildTimestamp: 1712345678901 });
    const now = vi.spyOn(Date, "now").mockReturnValue(111);

    const service = new ConfigService();
    await service.loadLocalConfig();
    now.mockReturnValue(222);
    await service.loadLocalConfig();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/config/plugins.json?v=1712345678901",
      { signal: expect.any(AbortSignal), cache: "no-cache" }
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/config/plugins.json?v=1712345678901",
      { signal: expect.any(AbortSignal), cache: "no-cache" }
    );
  });

  it("normalizes blank plugin metadata required by the host registry", async () => {
    mockGet.mockResolvedValue({
      data: {
        version: "1.0.0",
        menuGroups: [
          {
            id: "org:public",
            name: "公共插件",
            icon: "Grid",
            order: 0,
          },
        ],
        plugins: [
          {
            id: "ai-3d-generator-v3",
            name: "AI 3D 生成器 V3",
            description: "",
            url: "http://localhost:3008/",
            icon: "MagicStick",
            group: "org:public",
            enabled: true,
            order: 0,
            accessScope: "manager-only",
            version: "",
          },
        ],
      },
    });

    const service = new ConfigService();
    const config = await service.loadApiConfig();

    expect(config.plugins).toEqual([
      expect.objectContaining({
        id: "ai-3d-generator-v3",
        description: "AI 3D 生成器 V3",
        version: "0.0.0",
        allowedOrigin: "http://localhost:3008",
        accessScope: "manager-only",
      }),
    ]);
  });

  it("merges plugins by id so display names and i18n labels can repeat", async () => {
    mockGet.mockResolvedValue({
      data: {
        version: "1.0.0",
        menuGroups: [],
        plugins: [
          {
            id: "campus-dev",
            name: "Campus",
            nameI18n: { "zh-CN": "校园管理" },
            description: "Development campus plugin",
            url: "https://campus-dev.plugins.xrugc.com/",
            icon: "OfficeBuilding",
            group: "org:test",
            enabled: true,
            order: 1,
            allowedOrigin: "https://campus-dev.plugins.xrugc.com",
            accessScope: "manager-only",
            version: "1.0.0",
          },
          {
            id: "campus-prod",
            name: "Campus",
            nameI18n: { "zh-CN": "校园管理" },
            description: "Production campus plugin",
            url: "https://campus.plugins.xrugc.com/",
            icon: "OfficeBuilding",
            group: "org:test",
            enabled: true,
            order: 2,
            allowedOrigin: "https://campus.plugins.xrugc.com",
            accessScope: "manager-only",
            version: "1.0.0",
          },
        ],
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          version: "1.0.1",
          menuGroups: [],
          plugins: [
            {
              id: "campus-dev",
              name: "Campus",
              nameI18n: { "zh-CN": "校园管理" },
              description: "Local override keeps the same display label",
              url: "http://localhost:3009/",
              icon: "OfficeBuilding",
              group: "org:test",
              enabled: true,
              order: 1,
              allowedOrigin: "http://localhost:3009",
              accessScope: "manager-only",
              version: "1.0.1",
            },
            {
              id: "campus-local",
              name: "Campus",
              nameI18n: { "zh-CN": "校园管理" },
              description: "Local-only campus plugin",
              url: "http://localhost:3010/",
              icon: "OfficeBuilding",
              group: "org:test",
              enabled: true,
              order: 3,
              allowedOrigin: "http://localhost:3010",
              accessScope: "manager-only",
              version: "1.0.0",
            },
          ],
        }),
      })
    );

    const service = new ConfigService();
    const config = await service.loadConfig();

    expect(config.plugins.map((plugin) => plugin.id)).toEqual([
      "campus-dev",
      "campus-prod",
      "campus-local",
    ]);
    expect(config.plugins.map((plugin) => plugin.name)).toEqual([
      "Campus",
      "Campus",
      "Campus",
    ]);
    expect(config.plugins[0]).toEqual(
      expect.objectContaining({
        id: "campus-dev",
        url: "http://localhost:3009/",
        version: "1.0.1",
      })
    );
  });
});
