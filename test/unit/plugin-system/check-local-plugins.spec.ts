import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("vite", () => ({
  loadEnv: () => ({
    VITE_APP_API_URL: "http://localhost:8081",
    VITE_APP_BLOCKLY_URL: "http://localhost:3100/",
    VITE_APP_EDITOR_URL: "http://localhost:3002/",
  }),
}));

const originalArgs = process.argv;
const originalExitCode = process.exitCode;
afterEach(() => {
  process.argv = originalArgs;
  process.exitCode = originalExitCode;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetModules();
});

function fixture(url: URL) {
  const { port, pathname: path } = url;
  const reply = (body: string, mime: string, status = 200) =>
    new Response(body, { status, headers: { "content-type": mime } });
  const html = (body: string) => reply(body, "text/html");
  const json = (body: unknown, status = 200) =>
    reply(JSON.stringify(body), "application/json", status);
  const catalog = { version: "1", menuGroups: [], plugins: [] };
  if (path === "/health") return json({ status: "healthy" });
  if (path === "/api-config/api/v1/plugin/list")
    return json({ code: 0, data: catalog });
  if (path === "/config/plugins.json")
    return json({
      ...catalog,
      plugins: [
        { id: "sn-management", enabled: true, url: "http://localhost:3018/" },
      ],
    });
  if (path === "/api-config/api/v1/plugin/access-config/sn-management")
    return json({
      code: 0,
      data: {
        id: "sn-management",
        policy_version: 1,
        enabled: true,
        access_scope: "root-only",
      },
    });
  if (path === "/api/v1/plugin/verify-token") return json({}, 401);
  if (path === "/backend/health")
    return json({ status: "ok", checks: { database: { status: "ok" } } });
  if (path === "/plugin-manifest.json")
    return json({ id: port === "3006" ? "campus" : "ai-3d-generator-v3" });
  if (port === "3001") return html("/src/main.ts");
  if (port === "3018") return html("<title>SN 管理</title>");
  if (port === "3100") {
    if (path.endsWith(".mp3")) return reply("audio", "audio/mpeg");
    if (path.endsWith(".svg")) return reply("<svg/>", "image/svg+xml");
    return reply("PLUGIN_READY", "application/javascript");
  }
  if (port === "3002") {
    const meta = path.includes("meta-");
    return path.endsWith(".html")
      ? html(meta ? "meta-bootstrap.js" : "verse-bootstrap.js")
      : reply(
          meta ? "initMetaEditor" : "initVerseEditor",
          "application/javascript"
        );
  }
  return html('<div id="app"></div>');
}

async function check(
  override?: (url: URL) => Response | undefined,
  includeOrg = true
) {
  const output = vi.spyOn(console, "log").mockImplementation(() => {});
  const fetcher = vi.fn(
    async (url: URL, _init: RequestInit) => override?.(url) ?? fixture(url)
  );
  vi.stubGlobal("fetch", fetcher);
  process.argv = [
    "node",
    "check-local-plugins.mjs",
    ...(includeOrg ? ["--with-organization"] : []),
  ];
  process.exitCode = 0;
  await import("../../../scripts/check-local-plugins.mjs");
  return {
    calls: fetcher.mock.calls,
    result: output.mock.calls.map(([message]) => message).join("\n"),
    code: process.exitCode,
  };
}

describe("本地插件自检", () => {
  it("checks the API, assets, plugin manifests and service dependencies without sending credentials", async () => {
    const { calls, result, code } = await check();
    expect(code).toBe(0);
    expect(result).toContain("已通过 11/11");
    for (const [url, init] of calls) {
      expect(url.hostname).toBe("localhost");
      expect(init).toMatchObject({ credentials: "omit", redirect: "error" });
      expect(init.headers).toBeUndefined();
    }
  });

  it("does not report a working backend just because a plugin's HTML loads", async () => {
    const { result, code } = await check((url) => {
      if (url.pathname.includes("access-config"))
        return Response.json({}, { status: 404 });
      if (url.pathname === "/backend/health")
        return new Response("gateway", { status: 502 });
    });
    expect(code).toBe(1);
    expect(result).toMatch(/SN 分发授权策略.*404/);
    expect(result).toMatch(/AI 3D 生成服务.*502/);
    expect(result).toContain("已通过 9/11");
  });

  it("never probes out-of-scope origins, including a known plugin at an external URL", async () => {
    const { calls, code } = await check((url) => {
      if (url.pathname === "/config/plugins.json")
        return Response.json({
          version: "1",
          menuGroups: [],
          plugins: [
            {
              id: "sn-management",
              enabled: true,
              url: "https://other.invalid/",
            },
          ],
        });
    }, false);
    expect(code).toBe(1);
    expect(
      calls.every(
        ([url]) =>
          url.hostname === "localhost" && !["3006", "3008"].includes(url.port)
      )
    ).toBe(true);
  });

  it("rejects a failed envelope even if its data looks usable and continues to check local overrides", async () => {
    const { result, code } = await check((url) => {
      if (url.pathname.endsWith("/plugin/list"))
        return Response.json({
          code: 401,
          data: { version: "1", menuGroups: [], plugins: [] },
        });
    }, false);
    expect(code).toBe(1);
    expect(result).toContain("配置代理读取失败");
    expect(result).toMatch(/SN 管理.*通过/);
  });
});
