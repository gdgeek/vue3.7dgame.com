#!/usr/bin/env node
// Check the local Vite stack without a browser session or account credentials.
import { loadEnv } from "vite";

const env = loadEnv("development", process.cwd());
const web = `http://localhost:${env.VITE_APP_PORT || 3001}`;
const skipped = [];
const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
const checks = [];
const catalog = new Map();
// An anonymous catalog cannot enumerate organization-only registrations.
// Opt in to probing these two documented loopback ports without a user token.
const organizationTools = new Map([
  ["campus", { name: "校园管理", url: "http://localhost:3006/" }],
  [
    "ai-3d-generator-v3",
    { name: "AI 3D 生成器", url: "http://localhost:3008/" },
  ],
]);
const includeOrganization = process.argv.includes("--with-organization");
const titles = new Map([
  ["user-management", "用户管理"],
  ["system-admin", "系统管理"],
  ["ar-slam", "AR SLAM 定位"],
  ["phototype", "phototype"],
  ["sn-management", "SN 管理"],
]);

function localUrl(value) {
  const url = new URL(value);
  if (
    !localHosts.has(url.hostname) ||
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error("仅支持无凭据、无查询参数的本地开发地址");
  return url;
}

async function read(url, type, status = 200) {
  localUrl(url);
  const response = await fetch(url, {
    redirect: "error",
    credentials: "omit",
    signal: AbortSignal.timeout(5_000),
  });
  const mime = response.headers.get("content-type")?.split(";")[0] || "";
  if (response.status !== status || !type.test(mime)) {
    await response.body?.cancel();
    throw new Error(
      `应返回 ${status} 及对应资源类型，实际为 ${response.status} ${/^[\w.+-]+\/[\w.+-]+$/.test(mime) ? mime : "未知类型"}`
    );
  }
  return response;
}

function check(name, address, inspect) {
  const row = { name, port: "", result: "" };
  checks.push(row);
  return (async () => {
    try {
      const url = localUrl(address);
      row.port = url.port;
      await inspect(url);
      row.result = "通过";
    } catch (e) {
      row.result =
        e instanceof SyntaxError
          ? "服务返回了无法解析的 JSON"
          : e.name === "TimeoutError"
            ? "5 秒内无响应"
            : e instanceof TypeError
              ? "请检查服务地址、进程或重定向"
              : e.message;
      process.exitCode = 1;
    }
  })();
}

const json = async (url) => (await read(url, /^application\/json$/)).json();
async function contains(url, type, marker) {
  const response = await read(url, type);
  if (!(await response.text()).includes(marker))
    throw new Error("响应内容与预期不符，请检查端口占用");
}

async function getCatalog(path) {
  const value = await json(new URL(path, web));
  const config = value?.data ?? value;
  if (
    (value?.code !== undefined && value.code !== 0) ||
    value?.success === false ||
    !Array.isArray(config?.plugins) ||
    !Array.isArray(config.menuGroups) ||
    typeof config.version !== "string" ||
    config.plugins.some(
      (p) =>
        typeof p?.id !== "string" ||
        !p.id.trim() ||
        typeof p.enabled !== "boolean"
    )
  )
    throw new Error("清单格式无效");
  return config.plugins;
}

await Promise.all([
  check("主 API", env.VITE_APP_API_URL, async (url) => {
    const health = await json(new URL("/health", url));
    if (health.status !== "healthy") throw new Error("后端健康检查未通过");
  }),
  check("主站", web, (url) => contains(url, /^text\/html$/, "/src/main.ts")),
  check("插件清单", web, async () => {
    localUrl(
      env.VITE_APP_REMOTE_ORIGIN ||
        env.VITE_APP_CONFIG_API_URL ||
        "http://localhost:8088"
    );
    const sources = await Promise.allSettled([
      getCatalog("/api-config/api/v1/plugin/list"),
      getCatalog("/config/plugins.json"),
    ]);
    for (const source of sources) {
      if (source.status === "fulfilled")
        for (const entry of source.value) {
          if (entry?.id && entry.id !== "webgl-preview")
            catalog.set(entry.id, entry);
        }
    }
    const failed = sources.flatMap((s, i) =>
      s.status === "rejected" ? [i ? "静态清单" : "配置代理"] : []
    );
    if (failed.length) throw new Error(failed.join("、") + "读取失败");
    const active = [...catalog.values()].filter((p) => p.enabled);
    if (!active.length) throw new Error("未发现启用的插件，请检查注册配置");
    const unknownCount = active.filter(
      (p) => !titles.has(p.id) && !organizationTools.has(p.id)
    ).length;
    if (unknownCount) skipped.push(`${unknownCount} 个未配置检查规则的插件`);
  }),
  check("Blockly", env.VITE_APP_BLOCKLY_URL, async (url) => {
    await contains(
      new URL("src/composables/useMessageBridge.ts", url),
      /javascript/,
      "PLUGIN_READY"
    );
    const assets = [
      "drop.mp3",
      "delete-icon.svg",
      "foldout-icon.svg",
      "resize-handle.svg",
    ];
    await Promise.all(
      assets.map(async (file) => {
        const audio = file.endsWith(".mp3");
        const response = await read(
          new URL("media/" + file, url),
          audio ? /^audio\// : /^image\/svg/
        );
        if (!(await response.arrayBuffer()).byteLength)
          throw new Error(file + " 内容为空");
      })
    );
  }),
  ...["meta", "verse"].map((kind) =>
    check(
      kind === "meta" ? "实体编辑器" : "场景编辑器",
      env.VITE_APP_EDITOR_URL,
      async (url) => {
        const filename = kind + "-bootstrap.js";
        await contains(
          new URL("three.js/editor/" + kind + "-editor.html", url),
          /^text\/html$/,
          filename
        );
        await contains(
          new URL("plugin-dist/bootstrap/" + filename, url),
          /javascript/,
          kind === "meta" ? "initMetaEditor" : "initVerseEditor"
        );
      }
    )
  ),
]);

async function verifyProxy(url) {
  const response = await read(
    new URL("/api/v1/plugin/verify-token", url),
    /^application\/json$/,
    401
  );
  await response.body?.cancel();
}

const serviceChecks = [];
if (catalog.get("sn-management")?.enabled) {
  serviceChecks.push(
    check("SN 分发授权策略", web, async (url) => {
      const { code, data } = await json(
        new URL("/api-config/api/v1/plugin/access-config/sn-management", url)
      );
      if (
        code !== 0 ||
        data?.policy_version !== 1 ||
        data.id !== "sn-management" ||
        data.enabled !== true ||
        data.access_scope !== "root-only"
      )
        throw new Error("请核对系统管理服务的 SN 登记和访问范围");
    })
  );
}
for (const [id, fallback] of organizationTools) {
  const item = catalog.get(id);
  if (item ? !item.enabled : !includeOrganization) {
    skipped.push(
      fallback.name +
        (item ? "（已停用）" : "（匿名清单未返回，可加 --with-organization）")
    );
    continue;
  }
  const address = item?.url ?? fallback.url;
  serviceChecks.push(
    check(fallback.name, address, async (url) => {
      const manifest = await json(new URL("/plugin-manifest.json", url));
      if (manifest?.id !== id) throw new Error("插件标识不匹配");
      await contains(url, /^text\/html$/, 'id="app"');
      await verifyProxy(url);
    })
  );
  if (id === "ai-3d-generator-v3") {
    serviceChecks.push(
      check("AI 3D 生成服务", address, async (url) => {
        const health = await json(new URL("/backend/health", url));
        if (health?.status !== "ok" || health.checks?.database?.status !== "ok")
          throw new Error("请检查 AI 3D 服务及其数据库状态");
      })
    );
  }
}

await Promise.all([
  ...serviceChecks,
  ...[...titles].map(([id, title]) => {
    const item = catalog.get(id);
    if (!item?.enabled) {
      skipped.push(title + (item ? "（已停用）" : "（未注册）"));
      return;
    }
    return check(title, item.url, async (url) => {
      await contains(url, /^text\/html$/, "<title>" + title + "</title>");
      await verifyProxy(url);
    });
  }),
]);
for (const row of checks)
  console.log(`${row.name}  ${row.port}  ${row.result}`);
if (skipped.length) console.log("已跳过 " + skipped.join("、"));
console.log(
  `已通过 ${checks.filter((row) => row.result === "通过").length}/${checks.length} 项检查`
);
console.log(
  "仅检查本地入口、资源、匿名代理和可公开读取的服务状态。菜单权限和握手仍需在登录后核对。"
);
