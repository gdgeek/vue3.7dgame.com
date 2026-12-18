import { parseArgs } from "node:util";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assetType, effectKeys, schoolAssets } from "./schools.mjs";
import vue from "@vitejs/plugin-vue";
import { createServer } from "vite";

const host = "127.0.0.1";
const snapshotMode = import.meta.main && process.argv[2] === "--snapshot";
const port = snapshotMode ? 43183 : 43182;
const authority = `${host}:${port}`;
const origin = `http://${authority}`;
const prefix = "/__webxr_local/";
const root = fileURLToPath(new URL("../../", import.meta.url));
const page = "test/fixtures/webxr/local.html";
const mime = {
  ".glb": "model/gltf-binary",
  ".vox": "application/octet-stream",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".jfif": "image/jpeg",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".gif": "image/gif",
  ".bmp": "image/bmp",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".aac": "audio/aac",
  ".m4a": "audio/mp4",
  ".flac": "audio/flac",
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".m4v": "video/mp4",
  ".webm": "video/webm",
};

async function readRegular(path) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    return await file.readFile();
  } finally {
    await file.close();
  }
}

// Asset paths never come from scene JSON. Snapshot only matching bytes so a
// subsequent file change (or symlink replacement) cannot change a served asset.
async function indexAssets(dir, wanted, assets) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (!wanted.size) break;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await indexAssets(path, wanted, assets);
    const type = mime[extname(entry.name).toLowerCase()];
    if (!type || !entry.isFile()) continue;
    const bytes = await readRegular(path);
    const md5 = createHash("md5").update(bytes).digest("hex");
    if (wanted.delete(md5)) assets.set(md5, { bytes, type });
  }
}

// Legacy exports can contain nested asset URLs, even on individual nodes.
function data(value) {
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== "object") return null;
  return JSON.parse(
    JSON.stringify(value, (key, item) =>
      /^(?:src|url|file|image|key|author_id|user_id|account|token|password|email)$/i.test(
        key
      )
        ? undefined
        : item
    )
  );
}

function code(value) {
  const lua = typeof value?.lua === "string" ? value.lua : "";
  const workspace = !lua.trim() && data(value?.blockly);
  return workspace ? { lua, blockly: workspace } : { lua };
}

function project({ verse, metas, resources = [] }) {
  return {
    verse: {
      id: verse.id,
      uuid: verse.uuid,
      name: verse.name,
      data: data(verse.data),
      verseCode: code(verse.verseCode),
    },
    metas: metas.map(
      ({
        id,
        title,
        uuid,
        data: sceneData,
        events,
        prefab,
        info,
        metaCode,
      }) => ({
        id,
        title,
        uuid,
        data: data(sceneData),
        events: data(events),
        prefab,
        ...(Number(prefab) && info ? { info: data(info) } : {}),
        metaCode: code(metaCode),
      })
    ),
    resources: resources.map(({ id, type, info, file }) => ({
      id,
      type,
      info: data(info),
      md5: /^[a-f0-9]{32}$/i.test(file?.md5) ? file.md5.toLowerCase() : "",
    })),
  };
}

function schoolKeys(scene) {
  const keys = new Set();
  function visit(nodes) {
    if (!Array.isArray(nodes)) return;
    for (const node of nodes) {
      if (String(node?.type).toLowerCase() === "phototype") {
        const info = data(node.parameters?.data);
        const key = data(info?.context)?.index;
        for (const id of effectKeys(info?.type, key)) keys.add(id);
      }
      visit((node?.children ?? node?.chieldren)?.entities);
    }
  }
  for (const meta of scene.metas)
    visit((meta.data?.children ?? meta.data?.chieldren)?.entities);
  const tree = scene.verse.data?.children ?? scene.verse.data?.chieldren;
  const modules = tree?.modules ?? tree?.metas;
  if (Array.isArray(modules))
    for (const mod of modules) {
      const p = mod?.parameters;
      const meta = scene.metas.find(
        (m) => String(m.id) === String(p?.meta_id ?? p?.id ?? p?.meta?.id)
      );
      if (!Number(meta?.prefab)) continue;
      const schema = meta?.info?.properties?.type;
      const type = data(p?.data)?.type ?? schema?.value ?? schema?.default;
      if (String(type).toLowerCase() === "candy")
        for (const id of effectKeys("candy")) keys.add(id);
    }
  return [...keys];
}

export async function buildCatalog(
  sceneDir,
  assetDir,
  schoolDir,
  resourcesDir
) {
  for (const dir of [sceneDir, assetDir, ...(schoolDir ? [schoolDir] : [])]) {
    if (!(await lstat(dir)).isDirectory()) throw Error("Expected a directory");
  }
  const files = (await readdir(sceneDir, { withFileTypes: true }))
    .filter(
      (f) => f.isFile() && /^(?:scene|.+_scene_pretty)\.json$/i.test(f.name)
    )
    .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  if (!files.length) throw Error("No scene JSON");
  const scenes = [];
  const wanted = new Set();
  for (const file of files) {
    const raw = await readRegular(join(sceneDir, file.name));
    const scene = project(
      JSON.parse(raw.toString("utf8").replace(/^\uFEFF/, ""))
    );
    scenes.push(scene);
    for (const { md5 } of scene.resources) if (md5) wanted.add(md5);
  }
  const assets = new Map();
  await indexAssets(assetDir, wanted, assets);
  return finishCatalog(scenes, assets, schoolDir, resourcesDir);
}

// Explicit IDs only. Never serve the database snapshot or arbitrary files from
// the cache. Keep the original IDs for links from a compatibility report.
export async function buildSnapshotCatalog(
  input,
  assetDir,
  ids,
  schoolDir,
  resourcesDir
) {
  if (!/^[1-9]\d*(,[1-9]\d*)*$/.test(ids ?? ""))
    throw Error("Expected scene IDs");
  for (const dir of [assetDir, ...(schoolDir ? [schoolDir] : [])]) {
    if (!(await lstat(dir)).isDirectory()) throw Error("Expected a directory");
  }
  const { adapters, catalog, prepare, verifiedFile } = await import(
    "./audit.mjs"
  );
  const db = catalog((await readRegular(input)).toString("utf8"));
  const api = await adapters();
  const scenes = [];
  const assets = new Map();
  for (const id of new Set(ids.split(","))) {
    const verse = db.verses.find((v) => String(v.id) === id);
    if (!verse || !Number.isSafeInteger(verse.id))
      throw Error("Unknown scene ID");
    const { payload } = prepare(verse, db, api);
    if (!payload) throw Error("Scene failed preflight");
    scenes.push(
      project({
        verse: {
          ...payload.scene,
          verseCode: { lua: verse.lua, blockly: verse.workspace },
        },
        metas: payload.metas,
        resources: payload.resources,
      })
    );
    for (const { file } of payload.resources) {
      const hash = String(file?.md5 ?? "").toLowerCase();
      if (assets.has(hash)) continue;
      const value = await verifiedFile(assetDir, file);
      if (value) assets.set(hash, value);
    }
  }
  return finishCatalog(scenes, assets, schoolDir, resourcesDir, true);
}

async function finishCatalog(
  scenes,
  assets,
  schoolDir,
  resourcesDir,
  useSceneIds = false
) {
  const list = scenes.map(({ verse, resources }, i) => ({
    id: useSceneIds ? verse.id : i + 1,
    name: verse.name || `场景 ${i + 1}`,
    total: resources.length,
    missing: resources
      .filter((r) => !assets.has(r.md5))
      .map((r) => String(r.id)),
  }));
  const schools = new Map();
  if (schoolDir || resourcesDir) {
    const keys = scenes.map(schoolKeys);
    const models = await schoolAssets(
      schoolDir,
      new Set(keys.flat()),
      resourcesDir
    );
    for (const [name, bytes] of models)
      schools.set(name, { bytes, type: assetType(name) });
    scenes.forEach((scene, i) => {
      scene.schools = keys[i].filter((name) => schools.has(name));
    });
  }
  return { list, scenes, assets, schools };
}

export function localMiddleware({ list, scenes, assets, schools, voiceModel }) {
  const byId = new Map(list.map(({ id }, i) => [String(id), scenes[i]]));
  return (req, res, next) => {
    if (req.headers.host !== authority) return res.writeHead(403).end();
    const modelRequest =
      voiceModel && req.url === "/webxr-voice/vosk-model-small-cn-0.22.tar.gz";
    if (!modelRequest && !req.url.startsWith(prefix)) return next();
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    const site = req.headers["sec-fetch-site"];
    const source = req.headers.origin;
    if (
      req.method !== "GET" ||
      (!modelRequest && req.headers["x-webxr-local"] !== "1") ||
      (site !== undefined && site !== "same-origin") ||
      (source !== undefined && source !== origin) ||
      (!site && !source)
    )
      return res.writeHead(403).end();
    if (modelRequest) {
      res.writeHead(200, {
        "Content-Type": "application/gzip",
        "Content-Length": voiceModel.length,
      });
      return res.end(voiceModel);
    }
    const route = req.url.slice(prefix.length);
    const json = (value) =>
      res
        .writeHead(200, { "Content-Type": "application/json; charset=utf-8" })
        .end(JSON.stringify(value));
    if (route === "list") return json(list);
    const match = /^scene\/([1-9]\d*)$/.exec(route);
    const scene = match && byId.get(match[1]);
    if (scene) return json(scene);
    const asset = route.startsWith("school/")
      ? schools?.get(route.slice(7))
      : route.startsWith("asset/") && assets.get(route.slice(6));
    if (asset)
      return res
        .writeHead(200, {
          "Content-Type": asset.type,
          "Content-Length": asset.bytes.length,
        })
        .end(asset.bytes);
    res.writeHead(404).end();
  };
}

if (import.meta.main) {
  const { positionals: args, values } = parseArgs({
    args: process.argv.slice(snapshotMode ? 3 : 2),
    allowPositionals: true,
    options: {
      "unity-resources": { type: "string" },
      "voice-model": { type: "string" },
    },
  });
  const required = snapshotMode ? 3 : 2;
  if (args.length < required || args.length > required + 1) {
    console.error(
      "用法  node scripts/webxr/local.mjs <场景 JSON 目录> <素材目录> [Unity School 目录] [--unity-resources <Resources 目录>] [--voice-model <中文模型.tar.gz>]\n      node scripts/webxr/local.mjs --snapshot <快照> <缓存目录> <场景编号,场景编号> [Unity School 目录] [--unity-resources <Resources 目录>] [--voice-model <中文模型.tar.gz>]"
    );
    process.exitCode = 1;
  } else {
    try {
      if (args.length === required) args.push(undefined);
      args.push(values["unity-resources"]);
      const catalog = snapshotMode
        ? await buildSnapshotCatalog(...args)
        : await buildCatalog(...args);
      if (values["voice-model"]) {
        const file = values["voice-model"];
        const info = await lstat(file);
        if (!info.isFile() || info.size > 64 * 1024 * 1024)
          throw Error("离线中文模型必须是普通文件且小于 64 MB");
        const bytes = await readRegular(file);
        if (bytes[0] !== 0x1f || bytes[1] !== 0x8b)
          throw Error("需要打包为 tar.gz 的离线中文模型");
        catalog.voiceModel = bytes;
      }
      // Keep platform API proxies, account configuration and plugins out of this server.
      const server = await createServer({
        root,
        configFile: false,
        define: {
          "import.meta.env.VITE_WEBXR_OFFLINE_ZH": JSON.stringify(
            String(!!catalog.voiceModel)
          ),
        },
        envFile: false,
        cacheDir: "node_modules/.vite-webxr-local-" + port,
        resolve: { alias: { "@": join(root, "src") } },
        server: {
          host,
          port,
          strictPort: true,
          cors: false,
          proxy: {},
          fs: { allow: [root] },
        },
        optimizeDeps: {
          esbuildOptions: {
            define: { "process.env.FENGARICONF": "undefined" },
          },
          entries: [page],
          include: ["fengari"],
        },
        plugins: [
          vue(),
          {
            name: "webxr-local-catalog",
            configureServer(vite) {
              vite.middlewares.use(localMiddleware(catalog));
            },
          },
        ],
      });
      await server.listen();
      console.log(`${origin}/${page}`);
    } catch (error) {
      console.error(
        "无法启动本地预览，请检查目录、场景编号、文件格式及端口 " + port,
        error.code || error.name
      );
      process.exitCode = 1;
    }
  }
}
