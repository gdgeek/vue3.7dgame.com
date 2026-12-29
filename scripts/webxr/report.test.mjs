import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { JSDOM } from "jsdom";
import { renderReport } from "./report.mjs";

const base = {
  generatedAt: "2026-12-10T09:02:00Z",
  version: "test",
  fixes: [{ title: "原始调用不兼容", before: 1, after: 0 }],
  notes: ["只测试桌面预览"],
  priorities: [
    { code: "MISSING", title: "缺文件", count: 1, advice: "找回文件" },
    { code: "VOICE", title: "语音", count: 2, advice: "提供按钮" },
  ],
};
function row(id, status, run, issues = []) {
  return {
    id,
    name: "演示场景 " + id,
    status,
    run,
    modules: 2,
    assets: 3,
    scripted: true,
    issues: issues.map((code) => ({
      code,
      message: "说明 " + code,
      level: code === "VOICE" ? "warning" : "error",
    })),
  };
}

test("offline report escapes text and includes only a hash-approved local script", () => {
  const attack =
    '</script><img src="https://example.invalid" onerror="alert(1)">';
  const html = renderReport({
    ...base,
    version: attack,
    notes: [attack],
    rows: [
      {
        ...row(7, "blocked", "failed", [attack]),
        name: attack,
        ignored: "do-not-copy",
      },
    ],
  });
  const { document } = new JSDOM(html).window;
  assert.doesNotMatch(html, /do-not-copy/);
  assert.equal(document.querySelector(".name").textContent, attack);
  assert.equal(document.querySelector("code").textContent, attack);
  assert.equal(document.querySelector(".reason code").textContent, attack);
  assert.equal(document.querySelectorAll("[src], [href]").length, 0);
  assert.equal(document.scripts.length, 1);
  const csp = document.querySelector("[http-equiv]").content;
  const digest = createHash("sha256")
    .update(document.scripts[0].textContent)
    .digest("base64");
  assert.ok(csp.includes("script-src 'sha256-" + digest + "'"));
  assert.ok(csp.includes("default-src 'none'"));
});

test("status, evidence, issue and change filters compose and CSV uses the filtered rows", async (t) => {
  const html = renderReport({
    ...base,
    rows: [
      { ...row(7, "pass", "ok"), before: "partial" },
      { ...row(11, "partial", "skipped", ["VOICE"]), before: "partial" },
      {
        ...row(19, "blocked", "failed", ["VOICE", "MISSING"]),
        name: ' =A1,"B"',
      },
    ],
  });
  const { window } = new JSDOM(html, { runScripts: "dangerously" });
  t.after(() => window.close());
  const find = (selector) => window.document.querySelector(selector);
  const set = (selector, value) => {
    const node = find(selector);
    node.value = value;
    node.dispatchEvent(new window.Event("input", { bubbles: true }));
  };
  const visible = () =>
    [...window.document.querySelectorAll(".scene:not([hidden])")].map(
      (x) => x.dataset.id
    );
  assert.equal(find(".runs .skipped b").textContent, "1");
  assert.match(find("thead").textContent, /同批场景 · 2 条/);
  assert.equal(find(".priority").dataset.code, "VOICE");
  find(".priority").click();
  assert.deepEqual(visible(), ["11", "19"]);
  set("#run", "skipped");
  assert.deepEqual(visible(), ["11"]);
  set("#query", "演示场景");
  assert.deepEqual(visible(), ["11"]);
  find(".card.pass").click();
  assert.deepEqual(visible(), []);
  assert.ok(find("#export").disabled);
  find("#clear").click();
  assert.deepEqual(visible(), ["7", "11", "19"]);
  find("#changed").click();
  assert.deepEqual(visible(), ["7"]);
  find("#clear").click();
  set("#query", "#19");
  let csv;
  window.URL.createObjectURL = (blob) => {
    csv = blob;
    return "blob:local";
  };
  window.HTMLAnchorElement.prototype.click = () => {};
  find("#export").click();
  const text = await new Promise((resolve) => {
    const reader = new window.FileReader();
    reader.onload = () => resolve(reader.result);
    reader.readAsText(csv);
  });
  assert.equal(text.split("\r\n").length, 2);
  assert.ok(text.includes('"\' =A1,""B"""'));
  assert.match(text, /VOICE \| MISSING/);
  assert.doesNotMatch(text, /演示场景/);
});

test("empty and partial baselines don't invent missing results", () => {
  const html = renderReport({ rows: [] });
  assert.doesNotMatch(html, /NaN|undefined/);
  assert.match(html, /没有可对照/);
  assert.match(html, /没有匹配/);
});
