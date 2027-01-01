import { createHash } from "node:crypto";

const statusLabels = {
  pass: "可运行",
  partial: "部分兼容",
  blocked: "无法运行",
};
const runLabels = { ok: "实跑通过", failed: "实跑失败", skipped: "未实跑" };
const escape = (text) =>
  String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

// Keep the complete report readable offline without JavaScript. Only the
// filtering and download controls use this fixed, hash-authorised script.
function enableControls() {
  const get = (id) => document.getElementById(id);
  const status = get("status");
  const run = get("run");
  const issue = get("issue");
  const query = get("query");
  const changed = get("changed");
  const cards = document.querySelectorAll("[data-filter]");
  const rows = [...document.querySelectorAll(".scene")].map((el) => ({
    el,
    text: el.querySelector(".name").textContent.toLowerCase(),
    codes: [...el.querySelectorAll(".reason code")].map((c) => c.textContent),
  }));
  function filter() {
    const q = query.value.trim().toLowerCase();
    let count = 0;
    for (const { el, text, codes } of rows) {
      const d = el.dataset;
      const match =
        (!q || text.includes(q) || ("#" + d.id).includes(q)) &&
        (!status.value || status.value === d.status) &&
        (!run.value || run.value === d.run) &&
        (!issue.value || codes.includes(issue.value)) &&
        (!changed?.checked || (d.before && d.before !== d.status));
      el.hidden = !match;
      if (match) count++;
    }
    for (const card of cards) {
      card.setAttribute(
        "aria-pressed",
        String(card.dataset.filter === status.value)
      );
    }
    get("result").textContent = count + " / " + rows.length + " 个场景";
    get("empty").hidden = count > 0;
    get("export").disabled = !count;
  }
  get("filters").addEventListener("input", filter);
  get("filters").addEventListener("submit", (event) => event.preventDefault());
  get("clear").onclick = () => {
    get("filters").reset();
    filter();
  };
  function showList() {
    filter();
    get("list").focus({ preventScroll: true });
    get("list").scrollIntoView?.({ block: "start" });
  }
  for (const card of cards)
    card.onclick = () => {
      if (!card.dataset.filter) get("filters").reset();
      status.value = card.dataset.filter;
      showList();
    };
  for (const button of document.querySelectorAll("[data-code]")) {
    button.onclick = () => {
      get("filters").reset();
      issue.value = button.dataset.code;
      showList();
    };
  }
  get("export").onclick = () => {
    // Quoting protects separators and newlines. Disable spreadsheet formulas
    // even when an imported name starts with invisible whitespace.
    const cell = (value) => {
      const text = String(value || "");
      const prefix = /^[\s\u200B]*[=+\-@＝＋－＠]|^[\t\r\n]/u.test(text)
        ? "'"
        : "";
      return '"' + prefix + text.replaceAll('"', '""') + '"';
    };
    const data = [
      [
        "编号",
        "场景",
        "修复前",
        "当前状态",
        "浏览器验证",
        "实体实例数",
        "资源数",
        "Lua",
        "问题编号",
        "检查依据",
      ],
    ];
    for (const { el, codes } of rows) {
      if (el.hidden) continue;
      const text = (name) => el.querySelector("." + name)?.textContent ?? "";
      data.push([
        el.dataset.id,
        text("name"),
        text("before"),
        text("status"),
        text("run"),
        text("modules"),
        text("assets"),
        text("lua"),
        codes.join(" | "),
        [...el.querySelectorAll(".message")]
          .map((m) => m.textContent)
          .join(" | "),
      ]);
    }
    const csv = data.map((row) => row.map(cell).join(",")).join("\r\n");
    const url = URL.createObjectURL(
      new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" })
    );
    const a = document.createElement("a");
    a.download = "webxr-scenes.csv";
    a.href = url;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  filter();
}

function sceneRow(row) {
  const { id, name, status, before, run, issues = [] } = row;
  const evidence = issues
    .map(
      (i) => `<div class="reason">
    <code>${escape(i.code)}</code><span class="${i.level === "error" ? "error" : ""}">${i.level === "error" ? "阻断" : "提示"}</span>
    <span class="message">${escape(i.message)}</span>
  </div>`
    )
    .join("");
  const summary =
    issues[0]?.message ||
    {
      ok: "已完成加载及脚本初始化",
      failed: "加载或初始化失败",
      skipped: "未进行浏览器验证",
    }[run];
  return `<details class="scene" data-id="${escape(id)}" data-status="${escape(status)}" data-run="${escape(run)}" data-before="${escape(before)}">
    <summary class="grid">
      <span class="id">#${escape(id)}</span><strong class="name">${escape(name || "未命名场景")}</strong>
      <span class="status ${escape(status)}">${escape(statusLabels[status])}</span>
      <span class="run ${escape(run)}">${escape(runLabels[run])}</span>
      <span class="brief">${escape(summary)}${issues.length > 1 ? `（共 ${issues.length} 项）` : ""}</span>
    </summary>
    <div class="evidence">
      <div class="meta"><span>实体实例 <b class="modules">${escape(row.modules)}</b></span>
      <span>资源 <b class="assets">${escape(row.assets)}</b></span>
      <span>Lua <b class="lua">${row.scripted ? "有" : "无"}</b></span>
      ${row.legacyScene ? "<span>已转换旧版实例</span>" : ""}
      ${row.legacyResourceIds ? "<span>已解析旧版资源编号</span>" : ""}
      ${row.recoveredMetas?.length ? `<span>临时补齐实体 <b>#${escape(row.recoveredMetas.join("、#"))}</b>，编辑器需有读取权限</span>` : ""}
      ${row.legacyUrls ? `<span>旧地址转 HTTPS <b>${escape(row.legacyUrls)}</b></span>` : ""}
      ${row.inactiveButtons ? `<span>旧工具栏无绑定按钮 <b>${escape(row.inactiveButtons)}</b>，按 Unity 行为不执行</span>` : ""}
      ${row.recoveredPrefabs ? `<span>从模板恢复预制体 <b>${escape(row.recoveredPrefabs)}</b></span>` : ""}
      ${row.builtin ? `<span>Unity 内置文件 <b>${escape(row.builtin.available)} / ${escape(row.builtin.requested)}</b></span>` : ""}
      ${row.restoredScripts ? `<span>从积木恢复脚本 <b>${escape(row.restoredScripts)}</b></span>` : ""}
      ${row.events && !row.events.failed ? `<span>已投递事件入口 <b>${escape(row.events.entries)}</b></span>` : ""}
      ${row.events?.limited ? `<span>任务流达检查上限 <b>${escape(row.events.limited)}</b></span>` : ""}
      ${row.voiceBindings ? `<span>语音事件 <b>${escape(row.voiceBindings)}</b></span>` : ""}
      ${row.voiceUnbound ? `<span>未找到回调 <b>${escape(row.voiceUnbound)}</b></span>` : ""}
      ${row.colliderOnly ? `<span>仅提供碰撞体 <b>${escape(row.colliderOnly)}</b></span>` : ""}
      ${before ? `<span>修复前 <b class="before">${escape(statusLabels[before])}</b> → ${escape(statusLabels[status])}</span>` : ""}</div>
      ${evidence || `<span class="message">${escape(summary)}</span>`}
    </div>
  </details>`;
}

function changes(rows, fixes) {
  const compared = rows.filter((r) => r.before);
  const pairs = compared.length
    ? Object.entries(statusLabels).map(([code, title]) => ({
        title,
        before: compared.filter((r) => r.before === code).length,
        after: compared.filter((r) => r.status === code).length,
      }))
    : [];
  if (!pairs.length && !fixes.length) return "<p>没有可对照的修复前记录</p>";
  const body = (items) =>
    items
      .map(
        (f) =>
          `<tr><th scope="row">${escape(f.title)}</th><td>${escape(f.before)}</td><td>${escape(f.after)}</td></tr>`
      )
      .join("");
  return `<table><thead><tr><th>${pairs.length ? `同批场景 · ${compared.length} 条` : "问题影响场景数"}</th><th>修复前</th><th>修复后</th></tr></thead>
    <tbody>${body(pairs)}${pairs.length && fixes.length ? '<tr><th colspan="3">问题影响场景数</th></tr>' : ""}${body(fixes)}</tbody></table>`;
}

/** Render a standalone copy containing only the displayed audit fields. */
export function renderReport({
  generatedAt,
  version,
  rows,
  notes = [],
  priorities = [],
  fixes = [],
}) {
  const script = "(" + enableControls.toString() + ")();";
  const hash = createHash("sha256").update(script).digest("base64");
  const time = new Date(generatedAt);
  const date = Number.isFinite(time.valueOf())
    ? time.toLocaleString("zh-CN", {
        timeZone: "Asia/Shanghai",
        hour12: false,
      }) + " 北京时间"
    : "未记录时间";
  const sorted = [...priorities].sort((a, b) => b.count - a.count);
  const issueNames = new Map(sorted.map((p) => [p.code, p.title]));
  for (const row of rows)
    for (const { code } of row.issues ?? [])
      if (!issueNames.has(code)) issueNames.set(code, code);
  const options = (values) =>
    Array.from(
      values,
      ([code, label]) =>
        `<option value="${escape(code)}">${escape(label)}</option>`
    ).join("");
  const cards = Object.entries({ "": "全部场景", ...statusLabels })
    .map(([code, label]) => {
      const count = code
        ? rows.filter((r) => r.status === code).length
        : rows.length;
      const pct = rows.length
        ? Math.round((count / rows.length) * 1000) / 10
        : 0;
      return `<button data-filter="${code}" class="card ${code}" aria-pressed="${!code}">${label}
      <span><strong>${count}</strong>${code ? pct + "%" : "条"}</span>
      <progress value="${count}" max="${rows.length || 1}"></progress></button>`;
    })
    .join("");
  const badges = Object.entries(runLabels)
    .map(
      ([key, title]) =>
        `<span class="${key}">${title} <b>${rows.filter((r) => r.run === key).length}</b></span>`
    )
    .join("");
  const priority = sorted.map(
    (
      p,
      i
    ) => `<button class="priority" data-code="${escape(p.code)}" title="筛选相关场景">
    <span class="rank">${String(i + 1).padStart(2, "0")}</span>
    <span><b>${escape(p.title)}</b><small>${escape(p.advice)}</small></span>
    <strong>${escape(p.count)} <span>›</span></strong></button>`
  );
  const hasChanges = rows.some((r) => r.before && r.before !== r.status);
  return `<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-${hash}'; base-uri 'none'; form-action 'none'">
<title>WebXR 场景兼容性报告</title><style>${styles}</style></head>
<body><main>
<header><div><small>XRUGC &nbsp; / &nbsp; WEBXR</small><h1>场景兼容性报告</h1></div>
<div class="stamp">${escape(date)}<br> 版本 <code>${escape(version)}</code></div></header>
<div class="cards">${cards}</div>
<section class="boundary"><div class="runs">${badges}</div>
<p>桌面浏览器实跑检查场景加载和 Lua 初始化。“可运行”仅限本次检查范围，完整交互、内容正确性和头显效果仍需单独验证。</p>
${notes.length ? `<details><summary>检查范围与限制</summary><ul>${notes.map((n) => `<li>${escape(n)}</li>`).join("")}</ul></details>` : ""}</section>
<div class="panels">
<section><h2>优先处理的问题</h2><p>按受影响场景数排序。同一场景可有多个问题，点击问题筛选场景。</p>
${priority.slice(0, 5).join("") || "<p>没有列入优先处理的问题</p>"}
${priority.length > 5 ? `<details class="more"><summary>其余 ${priority.length - 5} 个问题</summary>${priority.slice(5).join("")}</details>` : ""}
</section>
<section><h2>回归对比</h2>${changes(rows, fixes)}</section>
</div>
<section id="list" tabindex="-1">
<div class="heading"><h2>场景明细</h2><span id="result" aria-live="polite">${rows.length} 个场景</span><button id="export">导出筛选结果 CSV</button></div>
<form id="filters">
<input type="search" id="query" placeholder="输入编号或场景名称" aria-label="场景编号或名称">
<select id="status" aria-label="兼容状态"><option value="">全部状态</option>${options(Object.entries(statusLabels))}</select>
<select id="run" aria-label="浏览器验证"><option value="">全部验证方式</option>${options(Object.entries(runLabels))}</select>
<select id="issue" aria-label="问题类型"><option value="">全部问题</option>${options(issueNames)}</select>
${hasChanges ? '<label><input type="checkbox" id="changed"> 仅状态变化</label>' : ""}
<button id="clear" type="button">重置</button></form>
<div class="grid labels"><span>编号</span><span>场景</span><span>当前状态</span><span>桌面浏览器</span><span>检查依据 · 展开查看详情</span></div>
${rows.map(sceneRow).join("")}
<p id="empty" ${rows.length ? "hidden" : ""}>没有匹配的场景</p>
</section></main><script>${script}</script></body></html>`;
}
const styles = `
:root{--ink:#142742;--gray:#51647c;--line:#dde5ef;--pale:#f3f7fb;--blue:#215cc7;--tone:var(--blue);--tint:#e2ebff}
*{box-sizing:border-box}
body{margin:0;background:var(--pale);color:var(--ink);font:14px/1.6 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}
main{max-width:1216px;margin:auto;padding:32px 28px 72px;overflow-wrap:anywhere}
header,.runs,.heading,.card span,.meta{display:flex;align-items:center;gap:16px}
header{justify-content:space-between;margin-bottom:20px}
header small{font:bold 12px monospace;color:var(--blue);letter-spacing:2px}
h1,h2,p{margin:0}h1{font-size:30px;line-height:1.4;margin-top:4px}h2{font-size:18px}
.stamp,p,#result,.meta,small,form label{color:var(--gray);font-size:13px}
.stamp{text-align:right;max-width:52%}
code,.id,.rank{font:13px ui-monospace,monospace}
.cards,.panels{display:grid;gap:16px}
.cards{grid-template-columns:repeat(4,1fr)}
.panels{grid-template-columns:1.35fr 1fr;align-items:start}
section,.card{border:1px solid var(--line);border-radius:14px;background:white}
section{min-width:0;padding:20px 24px;margin-top:16px}
button,input,select{font:inherit;color:inherit}
button,select,summary,label{cursor:pointer}
button{border:0;background:none;padding:0}
button:disabled{opacity:.5;cursor:default}
:focus-visible{outline:3px solid #86b7fa;outline-offset:2px}
.pass,.ok{--tone:#087157;--tint:#def6ee}
.partial,.skipped{--tone:#8e5502;--tint:#fff0cf}
.blocked,.failed,.error{--tone:#b73042;--tint:#ffe7ea}
.card{text-align:left;padding:15px 20px 18px;color:var(--tone);font-weight:650}
.card span{margin:5px 0 12px;align-items:baseline;gap:10px;color:var(--gray);font-size:13px}
.card strong{font-size:32px;line-height:1.25;color:var(--ink)}
.card[aria-pressed=true],.card:hover{border-color:var(--tone);box-shadow:inset 0 0 0 1px var(--tone)}
progress{appearance:none;width:100%;height:5px;display:block;border:0;border-radius:10px;overflow:hidden;background:#eaf0f7;color:var(--tone)}
progress::-webkit-progress-bar{background:#eaf0f7}
progress::-webkit-progress-value{background:var(--tone)}
progress::-moz-progress-bar{background:var(--tone)}
.boundary{padding-block:15px}
.runs,.meta{flex-wrap:wrap;gap:8px 18px}
.runs span,.status,.run{justify-self:start;color:var(--tone);background:var(--tint);font-size:13px;font-weight:600;padding:2px 10px;border-radius:6px}
.runs b{margin-left:4px}
.run:not(.skipped){background:none;padding-left:0}
p,details:not(.scene){margin-top:7px}
details:not(.scene)>summary,#clear{font-size:13px;color:var(--blue);font-weight:600}
ul{margin:8px 0 0;padding-left:20px}
.priority{display:grid;align-items:center;grid-template-columns:22px 1fr auto;gap:10px;text-align:left;width:100%;padding:10px 0;border-top:1px solid var(--line)}
.priority:first-of-type{margin-top:12px}
.rank,.id{color:var(--gray)}
.priority strong{color:var(--blue);font-size:16px}
.priority strong span{margin-left:6px}
.priority small{display:block;margin-top:2px;line-height:1.45}
.priority:hover b,#clear:hover{text-decoration:underline}
table{width:100%;border-collapse:collapse;margin-top:8px;text-align:right}
th,td{padding:8px 0;border-top:1px solid var(--line)}
th:first-child{text-align:left}th{font-weight:500}thead th,th[colspan]{font-size:13px;color:var(--gray);border:0}
thead th,td{min-width:62px}
td:last-child{font-weight:700}
#list{scroll-margin-top:18px;outline:none}
#export{margin-left:auto;padding:7px 15px;background:var(--blue);color:white;border-radius:8px;font-size:13px}
#export:hover{background:#16479e}
form{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:16px 0}
form input[type=search],select{padding:0 8px;min-width:0;max-width:100%;height:38px;border:1px solid #c6d2e0;border-radius:8px;background:white;font-size:13px}
form input[type=search]{flex:1 1 190px}
input[type=checkbox]{vertical-align:middle}
#issue{max-width:250px}
#clear{padding:6px}
.grid{display:grid;align-items:center;grid-template-columns:68px minmax(100px,1fr) 94px 104px minmax(100px,1.45fr) 16px;gap:12px;padding:13px 12px}
.labels{background:var(--pale);color:var(--gray);font-size:13px;border-radius:7px}
.scene{border-bottom:1px solid var(--line)}
.scene summary{list-style:none}
.scene summary::-webkit-details-marker{display:none}
.scene .brief{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:var(--gray);font-size:13px}
.scene summary::after{content:"";height:7px;width:7px;border:solid var(--gray);border-width:0 1.5px 1.5px 0;transform:rotate(45deg)}
.scene[open] summary::after{transform:rotate(225deg)}
.scene[open],.scene summary:hover{background:#f7faff}
.evidence{padding:0 14px 16px 92px}
.evidence .meta{margin-bottom:8px}
.reason{display:flex;gap:6px 12px;flex-wrap:wrap;align-items:baseline;margin-top:4px}
.reason code{color:#415579}
.reason span:not(.message){font-size:12px;color:#915705}
.reason .error:not(.message){color:var(--tone)}
.message{white-space:pre-wrap;flex:1 1 300px}
#empty{text-align:center;margin:35px}
@media(max-width:850px){
 .panels{grid-template-columns:1fr;gap:0}
 .cards{gap:9px}.card{padding:12px}.card span{gap:5px}.card strong{font-size:26px}
 .labels{display:none}
 .scene summary{grid-template-columns:auto 1fr auto auto 16px;padding:12px 2px;gap:6px 10px}
 .brief{grid-row:2;grid-column:1/5}
 .evidence{padding:2px 6px 14px}
}
@media(max-width:640px){
 main{padding:22px 12px}
 header{display:block;margin-left:4px}
 h1{font-size:25px}.stamp{text-align:left;max-width:none;margin-top:8px;font-size:12px}
 .stamp br{display:none}.stamp code{font-size:12px}
 .cards{grid-template-columns:repeat(2,1fr)}
 section{padding:16px;margin-top:12px}
 .runs,.heading{gap:6px;flex-wrap:wrap}
 .runs span{padding-inline:6px;font-size:12px}
 #export{padding:7px 10px;font-size:12px}
 form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
 #query,#issue{grid-column:1/-1;max-width:100%}
 .scene summary{grid-template-columns:auto 1fr 16px;gap:7px 10px}
 .name{grid-column:2/4}
 .brief{grid-row:3;grid-column:1/4}
 .scene summary::after{grid-column:3;grid-row:2}
}
@media print{
 body,main{padding:0;background:white}
 form,#export{display:none}
 .scene{break-inside:avoid}
}
`;
