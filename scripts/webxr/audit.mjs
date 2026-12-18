import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { constants } from "node:fs";
import { mkdir, open, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { openBrowserCheck } from "./browser-check.mjs";
import { schoolAssets, effectKeys } from "./schools.mjs";
import { renderReport } from "./report.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const mediaKinds = new Set(["voxel", "polygen", "picture", "sound", "video"]);
const supported = new Set([
  ...mediaKinds,
  "point",
  "entity",
  "native",
  "text",
  "phototype",
  "model-candy",
]);
const list = (v) => (Array.isArray(v) ? v : []);
const index = (rows) => new Map(list(rows).map((r) => [String(r.id), r]));
function links(rows, key, value) {
  const result = new Map();
  for (const row of list(rows)) {
    const id = String(row[key]);
    if (!result.has(id)) result.set(id, new Set());
    result.get(id).add(String(row[value]));
  }
  return result;
}

export function catalog(input) {
  const rows = input
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  const { verse, meta, resource, vm, mr } = Object.groupBy(rows, (r) => r.kind);
  if (!verse?.length || index(verse).size !== verse.length)
    throw Error("没有场景，或场景编号重复");
  return {
    verses: verse.sort((a, b) => a.id - b.id),
    metas: index(meta),
    resources: index(resource),
    vm: links(vm, "verse", "meta"),
    mr: links(mr, "meta", "resource"),
  };
}

// Reuse the real adapter and loader for structure checks, without evaluating
// any scene scripts in Node. Untrusted Lua runs only in a browser worker.
export async function adapters() {
  const vite = await createServer({
    root,
    configFile: false,
    envFile: false,
    logLevel: "error",
    resolve: { alias: { "@": join(root, "src") } },
    server: { middlewareMode: true, watch: null, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    return Object.assign(
      {},
      ...(await Promise.all(
        [
          "/src/webxr/scene.ts",
          "/src/webxr/legacy.ts",
          "/src/webxr/collision.ts",
          "/src/utils/unityPreviewPayload.ts",
          "/src/utils/unityPreviewLua.ts",
        ].map((path) => vite.ssrLoadModule(path))
      ))
    );
  } finally {
    await vite.close();
  }
}

const codes = {
  EMPTY: ["没有实体实例", "补充内容或归档空草稿，和运行时缺陷分开处理。"],
  MISSING_META: ["缺少实体定义", "从备份恢复实体或在编辑器重新选用可用实体。"],
  UNLINKED: [
    "仅从场景树找回实体",
    "在有权限的编辑器中核实实体并重新建立关联。本次只在内存中补齐。",
  ],
  INVALID: ["场景或实例结构无效", "检查重复或缺失的 UUID、场景树和嵌套层级。"],
  LEGACY: ["使用旧版字段兼容读取", "核对旧版实例、坐标和素材后再迁移源数据。"],
  NO_CONTENT: ["缺少可呈现的节点", "检查空实体、预制体和缺失的节点树。"],
  NO_LUA: ["积木或 JS 缺少对应 Lua", "检查脚本抽屉中的积木并重新生成 Lua。"],
  PREFAB: ["Unity 专用预制体", "按实例的类型补齐工厂、输入事件和资源。"],
  SOURCE_PREFAB: [
    "Unity 工程缺失预制体",
    "原工程中的 normal 粒子引用没有对应资源。保留节点、子树及事件，补齐原件后才能核对表现。",
  ],
  PHOTOTYPE: [
    "未还原 Phototype 特效",
    "补齐粒子和专用预制体。目前保留变换、子树与脚本。",
  ],
  VOICE: [
    "语音识别依赖本机支持",
    "检查口令及事件编号。麦克风输入需要本机识别或离线中文模型，未测头显。",
  ],
  VOICE_BINDING: [
    "语音事件没有脚本回调",
    "检查对应实体的口令事件和场景回调。初始化时未注册的事件可能在运行中才绑定。",
  ],
  TWEEN_DEFAULT: [
    "已用默认时长恢复旧版补间",
    "原脚本缺少时长，预览使用 Unity 默认值 1 秒。请核对积木中的时长并重新保存。",
  ],
  APPROX: [
    "预制体效果部分还原",
    "粒子与触碰采用本地实现，视效、音效和 Unity 仍有差异。",
  ],
  SCRIPT_TARGET: [
    "积木引用的目标缺失",
    "在编辑器检查空白的目标选项和失效的节点 UUID。",
  ],
  LUA_SYNTAX: [
    "Lua 编译失败",
    "修正脚本语法或在积木编辑器中重新生成。浏览器场景可打开，但该脚本不能执行。",
  ],
  SCALE: ["未支持双手缩放", "在头显中验证双手抓取、缩放和松手。"],
  COMPONENT: ["未接入的组件", "逐类核对 Unity 组件及其执行时序。"],
  NODE: ["不支持的节点类型", "补充对应资源解码和节点工厂。"],
  MISSING_REF: ["资源关系缺失", "按节点资源编号核对实体关联和资源记录。"],
  ORIGIN: [
    "编辑器素材来源未通过预检",
    "将旧链接迁移到受信任的 HTTPS 素材域名并校验文件。",
  ],
  BYTES: [
    "本地缺少已核验的必要文件",
    "补齐原文件并核对指纹，未下载不代表文件已被删除。",
  ],
  AUDIO: ["缺少可用音频", "核对音频原件及其格式。播放任务可能提前结束。"],
  TRIGGER: ["触发目标未匹配", "检查目标 UUID 与目标节点是否具备碰撞组件。"],
  SCRIPT_API: [
    "脚本接口兼容风险",
    "核实旧脚本使用的宿主接口，补齐实现并单独触发。",
  ],
  EVENT_ERROR: [
    "脚本入口检查异常",
    "在交互时重现并检查脚本。自动投递包含未显示的节点，未模拟真实任务时序。",
  ],
  RUNTIME: ["运行日志有提示", "单独复测启动脚本和媒体播放。"],
  FAILED: ["浏览器加载或初始化失败", "检查模型格式、纹理、脚本和设备内存。"],
};
function note(row, code, message, level = "warning") {
  if (!row.issues.some((i) => i.code === code))
    row.issues.push({ code, message: message || codes[code][0], level });
}
// Inspect complete generated call sites only. Never execute Lua in Node.
// Skip sources with long strings/comments or escaped newlines. An unused
// handler in a local variable does not constitute an action.
function hasUnselectedAction(source) {
  if (/\[=*\[|\\(?:[\r\n]|z)/.test(source)) return false;
  return /^[\t ]*_G\.(?:task\.execute\(_G\.tween\.to_data\(\(_G\.helper\.handler\(index, ''\)\), |(?:sound\.play|polygen\.play_animation)\(_G\.helper\.handler\(index, ''\)[,)])/m.test(
    source
  );
}

function warnings(row, lines) {
  for (const line of lines) {
    if (line.startsWith("需要 Unity 预制体")) note(row, "PREFAB");
    else if (line.startsWith("已按旧版节点结构")) row.legacyResourceIds = true;
    else if (line.startsWith("已按旧版场景结构")) row.legacyScene = true;
    else if (line.startsWith("Unity 原工程缺少 normal"))
      note(row, "SOURCE_PREFAB");
    else if (line.startsWith("近似还原 Unity 预制体 Candy"))
      note(
        row,
        "APPROX",
        "已按旧版 Candy 工厂接入触碰、缩放与重生，外观及音效仍需与原版核对。"
      );
    else if (line.startsWith("未能从 Blockly")) note(row, "NO_LUA");
    else if (
      line.startsWith("积木引用的节点标识为空") ||
      line.includes("目标未选择，按 Unity 行为跳过")
    )
      note(
        row,
        "SCRIPT_TARGET",
        "动作没有选择节点，按 Unity 行为跳过该操作，其余脚本继续。"
      );
    else if (line.startsWith("积木引用")) note(row, "SCRIPT_TARGET");
    else if (line.startsWith("已恢复旧版补间时长")) note(row, "TWEEN_DEFAULT");
    else if (line.startsWith("碰撞触发器：")) note(row, "TRIGGER");
    else if (line.startsWith("已注册语音口令")) continue;
    else if (line.startsWith("语音口令初始化时未绑定脚本回调")) {
      const unbound = Number(/回调 (\d+)\//.exec(line)?.[1]);
      if (Number.isSafeInteger(unbound)) row.voiceUnbound = unbound;
      note(row, "VOICE_BINDING");
    } else if (line.startsWith("近似还原 Phototype")) note(row, "APPROX");
    else if (
      /syntax error|unexpected symbol near|unfinished string|expected near/.test(
        line
      )
    )
      note(row, "LUA_SYNTAX");
    else if (line.startsWith("未还原 Phototype")) note(row, "PHOTOTYPE");
    else if (line.includes("双手缩放")) note(row, "SCALE");
    else if (line.includes("组件 voice")) note(row, "VOICE");
    else if (line.startsWith("此 WebXR") || line.includes("附加组件"))
      note(row, "COMPONENT");
    else if (line.includes("音频") || line.includes("缺少媒体组件"))
      note(row, "AUDIO");
    else if (line.includes("未能播放媒体"))
      note(row, "RUNTIME", "浏览器未能自动播放媒体，需通过用户手势复测。");
    else if (line.includes("缺少实例或节点标识"))
      note(row, "RUNTIME", "脚本调用缺少实例或节点标识。");
    else if (line.includes("找不到节点"))
      note(row, "RUNTIME", "初始化脚本引用了未找到的节点。");
    else if (line.includes("找不到动画片段"))
      note(row, "RUNTIME", "找不到脚本指定的动画片段。");
    else
      note(
        row,
        "RUNTIME",
        "初始化期间有脚本或运行时提示，请在本地查看运行日志。"
      );
  }
}
function status(row) {
  row.issues.sort(
    (a, b) => Number(b.level === "error") - Number(a.level === "error")
  );
  row.status = row.issues.some((i) => i.level === "error")
    ? "blocked"
    : row.issues.length || row.run !== "ok"
      ? "partial"
      : "pass";
  return row;
}
const idList = (xs) =>
  [...xs]
    .slice(0, 8)
    .map((v) => (/^\d+$/.test(v) ? "#" + v : "无编号"))
    .join("、") + (xs.size > 8 ? " 等" : "");
export function prepare(v, db, api) {
  const { data, legacyIds, converted } = api.normalizeLegacyScene(v.data);
  const children = data?.children ?? data?.chieldren;
  const instances = children?.modules ?? children?.metas;
  const modules = list(instances);
  const row = {
    id: v.id,
    name: v.name || "",
    modules: modules.length,
    assets: 0,
    scripted: !!v.lua?.trim(),
    run: "skipped",
    issues: [],
  };
  const stop = (code, message) => {
    note(row, code, message, "error");
    return { row: status(row) };
  };
  if (!modules.length)
    return stop(
      (data && !children) || (instances != null && !Array.isArray(instances))
        ? "INVALID"
        : "EMPTY"
    );
  if (converted) row.legacyScene = true;
  const ids = new Set(modules.map((m) => String(m?.parameters?.meta_id)));
  const missing = new Set([...ids].filter((id) => !db.metas.has(id)));
  const metas = [...ids].map((id) => db.metas.get(id)).filter(Boolean);
  const scripts = [v, ...metas];
  row.scripted = scripts.some((n) => n.lua?.trim());
  if (missing.size)
    return stop("MISSING_META", "未找到实体 " + idList(missing));
  const recovered = new Set(
    [...ids].filter((id) => !db.vm.get(String(v.id))?.has(id))
  );
  // The editor can resolve ordinary definitions directly through getMeta.
  // A missing modern link or prefab still needs an explicit repair.
  for (const id of legacyIds) {
    const key = String(id);
    if (recovered.has(key) && Number(db.metas.get(key)?.prefab ?? 0) === 0) {
      (row.recoveredMetas ??= []).push(id);
      recovered.delete(key);
    }
  }
  if (recovered.size)
    note(
      row,
      "UNLINKED",
      "按旧引用找到 " + idList(recovered) + "，关联表中缺失，当前仅本地恢复。"
    );
  if (scripts.some((n) => (n.blocks || n.js) && !n.workspace && !n.lua?.trim()))
    note(row, "NO_LUA");
  if (
    scripts.some((n) =>
      /_G\.(?:managers\.|polygen\.set_(?:emote|viseme_clip))/.test(n.lua)
    )
  )
    note(row, "SCRIPT_API");
  const linked = new Set([...ids].flatMap((id) => [...(db.mr.get(id) || [])]));
  const payload = {
    protocolVersion: 1,
    sceneType: "verse",
    source: "xrugc-local-audit",
    scene: { id: v.id, uuid: v.uuid, name: v.name, description: "", data },
    metas: api.normalizeUnityPreviewMetas(
      metas.map(({ id, uuid, data, events, prefab, info, lua, workspace }) => ({
        id,
        uuid,
        data,
        events,
        prefab,
        ...(prefab && info ? { info } : {}),
        metaCode: { lua, blockly: workspace },
      }))
    ),
    resources: [...linked].map((id) => db.resources.get(id)).filter(Boolean),
    script: {
      blockly: v.workspace ?? null,
      lua: api.normalizeUnityPreviewVerseLua(v.lua),
      javascript: "",
      metasJavaScript: "",
    },
  };
  const messages = [];
  let world;
  try {
    world = api.createWorld(payload, (m) => messages.push(m));
  } catch {
    return stop("INVALID");
  }
  warnings(row, messages);
  if (world.recoveredPrefabs) row.recoveredPrefabs = world.recoveredPrefabs;
  if (world.inactiveButtons) row.inactiveButtons = world.inactiveButtons;
  const recovery = scripts.filter((n) => !n.lua?.trim() && n.workspace);
  if (recovery.length && !row.issues.some((i) => i.code === "NO_LUA")) {
    row.scripted = true;
    row.restoredScripts = recovery.length;
  }
  const refs = new Map(),
    required = new Set(),
    absent = new Set(),
    points = [...world.targets.values()];
  const voiceBindings = points.reduce((n, p) => n + (p.voices?.size ?? 0), 0);
  if (voiceBindings) row.voiceBindings = voiceBindings;
  const triggers = api.inspectTriggers(world);
  if (triggers.colliderOnly) row.colliderOnly = triggers.colliderOnly;
  if (triggers.issues.length) note(row, "TRIGGER", triggers.issues.join("，"));
  if (world.scripts.some(({ source }) => hasUnselectedAction(source)))
    note(
      row,
      "SCRIPT_TARGET",
      "旧版生成的动作缺少节点目标，触发时按 Unity 行为跳过该操作。"
    );
  const schools = new Set();
  let renderable = 0;
  for (const p of points) {
    const kind = p.kind;
    if (!supported.has(kind)) {
      note(row, "NODE", undefined, "error");
      continue;
    }
    if (kind === "phototype") {
      const info = api.normalizeUnityPreviewData(p.data.data);
      const key = api.normalizeUnityPreviewData(info?.context)?.index;
      for (const id of effectKeys(info?.type, key)) schools.add(id);
    } else if (kind === "model-candy") {
      for (const id of effectKeys("candy")) schools.add(id);
    }
    if (!["entity", "point", "phototype"].includes(kind)) renderable++;
    if (mediaKinds.has(kind)) {
      const id = String(p.data.resource);
      if (kind !== "sound") required.add(id);
      if (!world.resources.has(id)) absent.add(id);
      else refs.set(id, world.resources.get(id));
    }
  }
  row.assets = refs.size + absent.size;
  if (absent.size)
    note(row, "MISSING_REF", "缺少资源关联 " + idList(absent), "error");
  if (!renderable) note(row, "NO_CONTENT", undefined, "error");
  // Check the stored asset URLs with the editor's own whitelist, including
  // linked resources the browser doesn't need for rendering.
  try {
    const checked = structuredClone(payload);
    const normalized = api.normalizeLegacyResources(checked.resources);
    if (normalized) row.legacyUrls = normalized;
    api.rewriteUnityPreviewUrls(
      checked,
      "http://127.0.0.1",
      "http://127.0.0.1",
      { restrictToRuntimeOrigins: true }
    );
    if (
      checked.resources.some(
        (r) => refs.has(String(r.id)) && !/^https:\/\//i.test(r.file?.url)
      )
    )
      note(row, "ORIGIN");
  } catch {
    note(row, "ORIGIN");
  }
  payload.resources = [...refs.values()];
  status(row);
  return row.status === "blocked"
    ? { row }
    : { row, payload, required, schools };
}

export async function verifiedFile(dir, file) {
  const hash = String(file?.md5 ?? "").toLowerCase();
  if (!dir || !/^[a-f0-9]{32}$/.test(hash)) return;
  const handle = await open(
    join(dir, hash),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
  ).catch(() => null);
  if (!handle) return;
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size === 0) return;
    const bytes = await handle.readFile();
    if (createHash("md5").update(bytes).digest("hex") !== hash) return;
    const type = /^(?:image|audio|video|model)\/[a-z0-9.+-]+$/i.test(file.type)
      ? file.type
      : "application/octet-stream";
    return { bytes, type };
  } finally {
    await handle.close();
  }
}
export async function runScene(item, dir, runner, schoolDir, resourcesDir) {
  const { row, payload } = item;
  if (!payload) return row;
  const assets = new Map(),
    missing = new Set();
  for (const r of payload.resources) {
    const hash = String(r.file?.md5 ?? "").toLowerCase();
    if (assets.has(hash)) continue;
    const asset = await verifiedFile(dir, r.file);
    if (asset) assets.set(hash, asset);
    else if (item.required && !item.required.has(String(r.id)))
      note(row, "AUDIO");
    else missing.add(String(r.id));
  }
  if (missing.size)
    note(
      row,
      "BYTES",
      "本地未核验 " + idList(missing) + "，未启动预览。",
      "error"
    );
  else if (runner) {
    const builtin = await schoolAssets(schoolDir, item.schools, resourcesDir);
    if (item.schools?.size)
      row.builtin = { available: builtin.size, requested: item.schools.size };
    const result = await runner.check(payload, assets, builtin);
    row.run = result.ok ? "ok" : "failed";
    if (!result.ok)
      note(
        row,
        "FAILED",
        result.error?.includes("超时") ? "浏览器预览超时。" : undefined,
        "error"
      );
    warnings(row, result.warnings);
    if (result.events) {
      row.events = result.events;
      if (row.events.failed || row.events.errors) note(row, "EVENT_ERROR");
    }
  }
  return status(row);
}

function counts(rows) {
  return Object.entries(codes).map(([code, [title, advice]]) => ({
    code,
    title,
    advice,
    count: rows.filter((r) => r.issues.some((i) => i.code === code)).length,
  }));
}
export function summarize(rows, version, snapshot, baseline) {
  const priorities = counts(rows)
    .filter((p) => p.count > 0)
    .sort((a, b) => b.count - a.count);
  const notes = [
    "按本地开发库的保存记录统计，包括空草稿。展开场景可查看问题，未实跑的场景不会标记为可运行。",
    "部分兼容表示能够启动但存在提示。无法运行包括没有内容、缺实体或素材、加载失败，具体原因见明细。",
    "优先读取已有 Lua。缺少 Lua 时仅从受支持的 Blockly 工作区生成临时脚本，不执行 JavaScript。旧版实体只在内存中按原编号补齐。离线检查不代表实际账号通过了实体权限校验。",
    "未绑定脚本的空目标触发器若只为其他触发器提供碰撞体，按 Unity 行为保留并标注。悬空目标和缺失碰撞器仍告警。",
    "语音按实际 Lua 环境检查初始绑定，不自动开启麦克风。有效绑定不代表所在设备有可用识别引擎。仅在动作实际触发时，才能确认完整脚本表现。",
    "素材没有通过本机校验时不执行依赖该素材的场景。旧素材来源限制与文件缺失分别统计。",
    "使用本地指纹匹配的文件和另行指定的 Unity 内置资源。每个场景在独立 Chromium 上下文执行，等到播放器就绪后再观察 600 毫秒及两帧。未测联机、头显或所有交互分支。",
  ];
  const checked = rows.filter((r) => r.events && !r.events.failed);
  if (checked.length) {
    const sum = (key) => checked.reduce((total, r) => total + r.events[key], 0);
    notes.push(
      "独立 Worker 检查 " +
        checked.length +
        " 个场景，直接投递 " +
        sum("entries") +
        " 个去重事件入口，包含隐藏节点。初始化和每个入口最多补发 96 条任务完成回执。" +
        checked.filter((r) => r.events.limited).length +
        " 个场景的 " +
        sum("limited") +
        " 条任务流达到上限。未模拟拾取、真实媒体时序或全部状态组合。"
    );
  }
  const fixes = [];
  if (baseline) {
    const prior = new Map(baseline.rows.map((r) => [r.id, r]));
    if (
      baseline.snapshot !== snapshot ||
      prior.size !== rows.length ||
      rows.some((r) => !prior.has(r.id))
    )
      throw Error("比较需要同一份数据快照");
    notes.push(
      "对比版本 " +
        baseline.version +
        "。场景和问题按编号计数，旧版预制体占位模型可能会被误认为有效内容。"
    );
    for (const row of rows) row.before = prior.get(row.id).status;
    const before = counts(baseline.rows);
    for (const { title, count, code } of counts(rows)) {
      const old = before.find((b) => b.code === code).count;
      if (old !== count) fixes.push({ title, before: old, after: count });
    }
  }
  return {
    generatedAt: new Date().toISOString(),
    snapshot,
    version,
    rows,
    priorities,
    fixes,
    notes,
  };
}

export async function saveReport(out, report) {
  await mkdir(out, { recursive: true, mode: 0o700 });
  await writeFile(
    join(out, "report.json"),
    JSON.stringify(report, null, 2) + "\n",
    { mode: 0o600 }
  );
  await writeFile(join(out, "report.html"), renderReport(report), {
    mode: 0o600,
  });
}

async function main() {
  const { values } = parseArgs({
    options: {
      input: { type: "string" },
      assets: { type: "string" },
      out: { type: "string" },
      baseline: { type: "string" },
      events: { type: "boolean" },
      schools: { type: "string" },
      "unity-resources": { type: "string" },
    },
  });
  if (!values.input || !values.assets || !values.out)
    throw Error(
      "用法：pnpm webxr:audit --input snapshot.ndjson --assets <目录> --out <目录> [--baseline report.json] [--events] [--schools <Unity School 目录>] [--unity-resources <Resources 目录>]"
    );
  if (!(await stat(values.assets)).isDirectory())
    throw Error("素材缓存必须是目录");
  const input = await readFile(values.input, "utf8");
  const snapshot = createHash("sha256").update(input).digest("hex");
  const baseline = values.baseline
    ? JSON.parse(await readFile(values.baseline, "utf8"))
    : null;
  if (baseline && baseline.snapshot !== snapshot)
    throw Error("比较需要同一份数据快照");
  const db = catalog(input);
  const api = await adapters();
  const items = db.verses.map((v) => prepare(v, db, api));
  // Decoder workers and GPU memory are shared by Chromium. Avoid running
  // large multi-model scenes alongside another scene on the same browser.
  const small = [],
    large = [];
  for (const item of items) {
    const bytes =
      item.payload?.resources.reduce(
        (total, r) => total + Number(r.file?.size || 0),
        0
      ) ?? 0;
    (bytes >= 64 * 1024 * 1024 ? large : small).push(item);
  }
  const runner = await openBrowserCheck({ events: values.events });
  let next = 0,
    done = 0;
  async function worker(queue) {
    while (next < queue.length) {
      const item = queue[next++];
      const row = await runScene(
        item,
        values.assets,
        runner,
        values.schools,
        values["unity-resources"]
      );
      done++;
      if (done % 20 === 0 || done === items.length || row.run === "failed")
        console.log(done + "/" + items.length, "#" + row.id, row.run);
    }
  }
  try {
    await Promise.all([worker(small), worker(small)]);
    next = 0;
    await worker(large);
  } finally {
    await runner.close();
  }
  const version = execFileSync(
    "git",
    ["describe", "--always", "--abbrev=8", "--dirty"],
    {
      cwd: root,
      encoding: "utf8",
    }
  ).trim();
  const report = summarize(
    items.map((i) => i.row),
    version,
    snapshot,
    baseline
  );
  await saveReport(values.out, report);
  for (const [key, rows] of Object.entries(
    Object.groupBy(report.rows, (r) => r.status)
  ))
    console.log(key, rows.length);
}
if (import.meta.main) await main();
