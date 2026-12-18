import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { adapters, catalog, prepare, runScene, summarize } from "./audit.mjs";

// Real preview adapters, synthetic SQL projection and a browser test double.
// No Docker connection or HTTP request is required.
const api = await adapters();
const slot = { type: "Module", parameters: { uuid: "instance", meta_id: "2" } };
const verse = {
  kind: "verse",
  id: 1,
  name: "Audit example",
  uuid: "v",
  data: { children: { modules: [slot] } },
};
const vm = { kind: "vm", verse: 1, meta: 2 };
const mr = { kind: "mr", meta: 2, resource: 3 };
const node = (type, params = {}) => ({
  type,
  parameters: { uuid: "p", ...params },
});
const meta = (...entities) => ({
  kind: "meta",
  id: 2,
  uuid: "entity",
  data: { children: { entities } },
});
const text = meta(node("Text", { text: "demo" }));
const bytes = Buffer.from("synthetic model");
const md5 = createHash("md5").update(bytes).digest("hex");
const model = {
  kind: "resource",
  id: 3,
  type: "polygen",
  file: {
    md5: md5.toUpperCase(),
    type: "model/gltf-binary",
    url: "https://data.7dgame.com/example.glb",
  },
};
const dbOf = (...rows) =>
  catalog(rows.map((r) => JSON.stringify(r)).join("\r\n") + "\r\n");
function entry(...rows) {
  const db = dbOf(...rows);
  return prepare(db.verses[0], db, api);
}
const codes = (row) => row.issues.map((i) => i.code).sort();
const ok = { check: async () => ({ ok: true, warnings: [] }) };
const never = { check: () => assert.fail("blocked entries must never launch") };

test("catalog keeps link sets and distinct scene IDs in numeric order", () => {
  assert.throws(() => catalog(""));
  assert.throws(() => dbOf(verse, verse));
  const db = dbOf({ ...verse, id: 10 }, verse, text, vm, vm, mr, mr, model);
  assert.deepEqual(
    db.verses.map((v) => v.id),
    [1, 10]
  );
  assert.deepEqual([...db.vm.get("1")], ["2"]);
  assert.deepEqual([...db.mr.get("2")], ["3"]);
});

test("empty, invalid, missing and non-renderable scenes remain separate blockers", async () => {
  for (const [expected, item] of [
    ["EMPTY", entry({ ...verse, data: null })],
    [
      "EMPTY",
      entry(
        { ...verse, data: { children: { modules: [], metas: [slot] } } },
        vm,
        text
      ),
    ],
    [
      "INVALID",
      entry(
        { ...verse, data: { children: { modules: [slot, slot] } } },
        vm,
        text
      ),
    ],
    ["MISSING_META", entry(verse, vm)],
    [
      "MISSING_REF",
      entry(verse, vm, meta(node("Polygen", { resource: 3 })), model),
    ],
    ["NO_CONTENT", entry(verse, vm, meta(node("Point")))],
  ]) {
    const row = await runScene(item, undefined, never);
    assert.equal(row.status, "blocked");
    assert.equal(row.run, "skipped");
    assert.equal(row.issues[0].code, expected);
    assert.equal(row.issues[0].level, "error");
  }
});

test("legacy instance and file references are recovered without writing new associations", async () => {
  const data = JSON.stringify({
    children: {
      metas: [
        { type: "Meta", parameters: { uuid: "first", id: 2 } },
        { type: "Meta", parameters: { uuid: "second", meta: { id: "2" } } },
      ],
    },
  });
  const db = dbOf({ ...verse, data }, meta(node("Sound", { sound: "3" })), mr, {
    ...model,
    type: "audio",
  });
  const original = structuredClone(db);
  const item = prepare(db.verses[0], db, api);
  assert.equal(item.row.modules, 2);
  assert.equal(item.row.assets, 1);
  assert.deepEqual(codes(item.row), []);
  assert.deepEqual(item.row.recoveredMetas, [2]);
  assert.equal(item.row.legacyScene, true);
  assert.equal(item.row.legacyResourceIds, true);
  const result = await runScene(item, undefined, ok);
  assert.equal(result.run, "ok");
  assert.equal(result.status, "partial");
  assert.deepEqual(codes(result), ["AUDIO"]);
  assert.deepEqual(db, original);
});

test("missing, substituted and symlinked assets cannot pass as checksum-verified files", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "webxr-verify-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const make = () =>
    entry(verse, vm, meta(node("Polygen", { resource: 3 })), mr, model);
  const file = join(dir, md5);
  const reject = async () => {
    const row = await runScene(make(), dir, never);
    assert.equal(row.status, "blocked");
    assert.equal(row.run, "skipped");
    assert.deepEqual(codes(row), ["BYTES"]);
  };
  await reject();
  await writeFile(file, "wrong bytes");
  await reject();
  await rm(file);
  await writeFile(join(dir, "other"), bytes);
  await symlink(join(dir, "other"), file);
  await reject();
  await rm(file);
  await writeFile(file, bytes);
  const row = await runScene(make(), dir, {
    check: async (payload, files) => {
      assert.equal(payload.resources.length, 1);
      assert.deepEqual(files.get(md5), { bytes, type: "model/gltf-binary" });
      return { ok: true, warnings: [] };
    },
  });
  assert.equal(row.run, "ok");
  assert.equal(row.status, "pass");
});

test("only a confirmed browser start without warnings is a clean pass", async () => {
  const make = () =>
    entry(verse, vm, { ...text, lua: "print('private-script')" });
  const skipped = await runScene(make());
  assert.equal(skipped.status, "partial");
  assert.equal(skipped.run, "skipped");
  assert.equal(skipped.scripted, true);
  const passed = await runScene(make(), undefined, ok);
  assert.equal(passed.status, "pass");
  assert.equal(passed.run, "ok");
  assert.ok(!JSON.stringify(passed).includes("private-script"));
  for (const success of [true, false]) {
    const row = await runScene(make(), undefined, {
      check: async () => ({
        ok: success,
        warnings: [
          "unknown private-log",
          "找不到节点 private-path",
          "音频加载失败 private-media",
        ],
        error: "超时 private-error",
      }),
    });
    assert.equal(row.status, success ? "partial" : "blocked");
    assert.equal(row.run, success ? "ok" : "failed");
    assert.deepEqual(
      codes(row),
      success ? ["AUDIO", "RUNTIME"] : ["AUDIO", "FAILED", "RUNTIME"]
    );
    if (!success) assert.equal(row.issues[0].code, "FAILED");
    assert.doesNotMatch(JSON.stringify(row), /private-/);
  }
});

test("check every linked URL but request bytes only for referenced nodes", async () => {
  const item = entry({ ...verse, blocks: true }, vm, text, mr, {
    ...model,
    file: { ...model.file, url: "https://example.invalid/private-model.glb" },
  });
  assert.deepEqual(item.payload.resources, []);
  const result = await runScene(item, undefined, ok);
  assert.equal(result.assets, 0);
  assert.equal(result.status, "partial");
  assert.deepEqual(codes(result), ["NO_LUA", "ORIGIN"]);
  assert.doesNotMatch(JSON.stringify(result), /private-model/);
});

test("tooltip preflight works without a canvas and diagnoses disconnected triggers", () => {
  const point = {
    ...node("Text"),
    children: {
      components: [
        { type: "Tooltip", parameters: { text: "hint" } },
        { type: "Trigger", parameters: { uuid: "a", target: "" } },
        { type: "Trigger", parameters: { uuid: "b", target: "missing" } },
        { type: "Trigger", parameters: { uuid: "c", target: "other" } },
      ],
    },
  };
  const item = entry(verse, vm, meta(point, node("Text", { uuid: "other" })));
  assert.deepEqual(codes(item.row), ["TRIGGER"]);
  assert.match(item.row.issues[0].message, /留空.*没有对应节点.*没有碰撞组件/);
});

test("only compare the same snapshot and scene IDs, counting each affected scene once", async () => {
  const row = await runScene(entry(verse, vm, text), undefined, ok);
  const previous = summarize([entry(verse, vm).row], "old", "snapshot");
  const next = summarize([row], "new", "snapshot", previous);
  assert.equal(next.rows[0].before, "blocked");
  assert.equal(next.rows[0].status, "pass");
  assert.equal(next.fixes[0].before, 1);
  assert.equal(next.fixes[0].after, 0);
  assert.throws(() => summarize([row], "new", "other", previous), /同一份/);
  assert.throws(
    () => summarize([{ ...row, id: 2 }], "new", "snapshot", previous),
    /同一份/
  );
});

test("empty triggers used as target colliders are distinguished from lost bindings", () => {
  const trigger = (id, target) => ({
    type: "Trigger",
    parameters: { uuid: id, target },
  });
  const base = meta(
    { ...node("Text"), children: { components: [trigger("source", "box")] } },
    {
      ...node("Text", { uuid: "box" }),
      children: { components: [trigger("inactive", "")] },
    }
  );
  const okRow = entry(verse, vm, base).row;
  assert.deepEqual(codes(okRow), []);
  assert.equal(okRow.colliderOnly, 1);
  for (const overrides of [
    { lua: "meta['@inactive']=function() end" },
    { events: { inputs: [{ uuid: "inactive" }] } },
    { lua: "meta[key]=function() end" },
  ]) {
    assert.deepEqual(codes(entry(verse, vm, { ...base, ...overrides }).row), [
      "TRIGGER",
    ]);
  }
});
test("only a fully compiled workspace qualifies for recovered scripts", async () => {
  const workspace = JSON.stringify({
    blocks: { blocks: [{ type: "init_trigger" }] },
  });
  const good = entry(verse, vm, { ...text, blocks: true, workspace });
  assert.equal(good.row.restoredScripts, 1);
  assert.equal(good.row.scripted, true);
  assert.equal((await runScene(good, undefined, ok)).status, "pass");
  const bad = entry(verse, vm, {
    ...text,
    blocks: true,
    workspace: workspace.replace("init_trigger", "unknown"),
  });
  assert.equal(bad.row.restoredScripts, undefined);
  assert.deepEqual(codes(bad.row), ["NO_LUA"]);
});

test("modern detached modules and legacy prefab references still require a real link", () => {
  assert.deepEqual(codes(entry(verse, text).row), ["UNLINKED"]);
  const legacy = {
    ...verse,
    data: {
      children: { metas: [{ type: "Meta", parameters: { id: 2, uuid: "v" } }] },
    },
  };
  assert(codes(entry(legacy, { ...text, prefab: 1 }).row).includes("UNLINKED"));
});
test("a recovered Star is a receiver, not the editor's placeholder model", () => {
  const receiver = {
    ...text,
    id: 7,
    prefab: 1,
    info: {
      type: "object",
      properties: { type: { type: "string", value: "star", default: "star" } },
    },
  };
  const scene = {
    ...verse,
    data: {
      children: {
        modules: [
          slot,
          { parameters: { meta_id: 7, uuid: "star", data: "{}" } },
        ],
      },
    },
  };
  const item = entry(scene, vm, { ...vm, meta: 7 }, text, receiver);
  assert.equal(item.row.recoveredPrefabs, 1);
  assert.deepEqual(codes(item.row), []);
});

test("distinguishes valid voice registration from missing Lua bindings or malformed commands", async () => {
  const voice = (parameters) => ({ type: "Voice", parameters });
  const fixture = (...commands) =>
    entry(verse, vm, meta({ ...node("Text"), children: { commands } }));
  const item = fixture(
    voice({ action: "scaleUp", uuid: "x" }),
    voice({ action: "scaleUp", uuid: "y" })
  );
  assert.equal(item.row.voiceBindings, 1);
  assert.deepEqual(codes(item.row), []);
  const warn = (msg) => ({
    check: async () => ({ ok: true, warnings: [msg] }),
  });
  const row = await runScene(
    item,
    undefined,
    warn("语音口令初始化时未绑定脚本回调 1/1")
  );
  assert.deepEqual(codes(row), ["VOICE_BINDING"]);
  assert.equal(row.voiceUnbound, 1);
  assert.deepEqual(codes(fixture(voice({ uuid: "no-word" })).row), ["VOICE"]);
  for (const [message, code] of [
    ["已恢复旧版补间时长，第 3 行", "TWEEN_DEFAULT"],
    [
      "polygen.play_animation 目标未选择，按 Unity 行为跳过本次操作",
      "SCRIPT_TARGET",
    ],
    ["unexpected symbol near ','", "LUA_SYNTAX"],
  ])
    assert.deepEqual(
      codes(await runScene(entry(verse, vm, text), undefined, warn(message))),
      [code]
    );
});

test("checks empty generated targets in post-init branches, not comments or inert picker variables", () => {
  const call = "_G.sound.play(_G.helper.handler(index, ''))";
  const inspect = (lua) => codes(entry(verse, vm, { ...text, lua }).row);
  for (const code of [
    call,
    "_G.task.execute(_G.tween.to_data((_G.helper.handler(index, '')), t, 1))",
  ])
    assert.deepEqual(
      inspect("meta['@later']=function()\n  " + code + "\nend"),
      ["SCRIPT_TARGET"]
    );
  for (const code of [
    "-- " + call,
    "local _ = _G.helper.handler(index, '')",
    "local test = [[\n" + call + "\n]]",
    "--[=[\n" + call + "\n]=]",
  ])
    assert.deepEqual(inspect(code), []);
});
