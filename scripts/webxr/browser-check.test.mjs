import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { openBrowserCheck } from "./browser-check.mjs";
import fixture from "../../test/fixtures/webxr/signals.json" with { type: "json" };

test("batch player runs each scene in isolation with only matched local assets", async (t) => {
  const checker = await openBrowserCheck();
  t.after(() => checker.close());
  const ok = { ok: true, warnings: [] };
  assert.deepEqual(await checker.check(fixture), ok);
  const broken = await checker.check({ ...fixture, metas: [] });
  assert.equal(broken.ok, false);
  assert.match(broken.error, /缺少实体定义/);

  const payload = structuredClone(fixture);
  const bytes = await readFile(
    new URL("../../public/local/ar_logo.png", import.meta.url)
  );
  const md5 = createHash("md5").update(bytes).digest("hex");
  const assets = new Map([[md5, { type: "image/png", bytes }]]);
  const node = payload.metas[0].data.children.entities[0];
  node.type = "Picture";
  node.parameters.resource = 9;
  payload.resources = [
    {
      id: 9,
      type: "picture",
      file: {
        md5: md5.toUpperCase(),
        url: "https://data.7dgame.com/no-remote.png",
      },
    },
  ];
  assert.deepEqual(await checker.check(payload, assets), ok);
  assert.match((await checker.check(payload)).error, /节点加载失败/);
  assert.equal(payload.resources[0].file.blob, undefined);
  node.type = "Sound";
  assert.match((await checker.check(payload)).warnings.join(), /缺少本地音频/);
  assert.deepEqual(await checker.check(fixture), ok);
});

test("optional event probe executes Lua callbacks apart from the scene and bounds repeating tasks", async (t) => {
  const checker = await openBrowserCheck({ events: true, settleMs: 20 });
  t.after(() => checker.close());
  const payload = structuredClone(fixture);
  const source = payload.metas[0];
  const action = source.data.children.entities[0].children.components.find(
    (c) => c.type === "Action"
  );
  payload.script.lua = "";
  const handler = (body) => {
    source.code =
      "meta['@" + action.parameters.uuid + "']=function() " + body + " end";
  };
  handler("print('got it')");
  assert.deepEqual((await checker.check(payload)).events, {
    entries: 1,
    limited: 0,
    errors: 0,
  });
  handler("local x=nil; print(x.a)");
  assert.equal((await checker.check(payload)).events.errors, 1);
  handler("while true do _G.task.execute(_G.task.sleep(1)) end");
  assert.deepEqual((await checker.check(payload)).events, {
    entries: 1,
    limited: 1,
    errors: 0,
  });
});
