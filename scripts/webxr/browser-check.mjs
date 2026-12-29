import { assetType } from "./schools.mjs";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer as createViteServer } from "vite";

const root = fileURLToPath(new URL("../../", import.meta.url));
const host = "127.0.0.1";

// Evaluated inside a new browser context for each scene. All media and models
// come from intercepted requests, without publishing a scene or a file server.
async function play({ payload, settleMs, schoolNames }) {
  const warnings = new Set();
  let preview;
  try {
    const { startPreview } = await import("/src/webxr/player.ts");
    const files = new Map();
    for (const { file } of payload.resources) {
      if (!file.md5 || files.has(file.md5)) continue;
      files.set(
        file.md5,
        fetch("/__check_asset/" + file.md5).then((response) => {
          if (!response.ok) throw Error("本地素材读取失败");
          return response.blob();
        })
      );
    }
    const schools = new Map();
    await Promise.all(
      schoolNames.map(async (name) => {
        const r = await fetch("/__check_school/" + name);
        if (!r.ok) throw Error("本地校区模型读取失败");
        schools.set(name, await r.blob());
      })
    );
    await Promise.all([...files.values()]);
    for (const { file } of payload.resources) {
      if (file.md5) file.blob = await files.get(file.md5);
    }
    await new Promise((resolve, reject) => {
      window.addEventListener("error", (e) => reject(Error(e.message)));
      window.addEventListener("unhandledrejection", (e) => reject(e.reason));
      preview = startPreview(
        document.querySelector("main"),
        payload,
        {
          ready() {
            // Let async init handlers run and render at least two frames.
            setTimeout(
              () => requestAnimationFrame(() => requestAnimationFrame(resolve)),
              settleMs
            );
          },
          failed: (message) => reject(Error(message)),
          log(text, issue) {
            if (issue) warnings.add(text);
          },
          presenting() {},
        },
        schools
      );
    });
    return { ok: true, warnings: [...warnings] };
  } catch (e) {
    return {
      ok: false,
      warnings: [...warnings],
      error: String(e?.message || e),
    };
  } finally {
    preview?.dispose();
  }
}

// Run in a separate VM after the live preview is disposed. This checks the
// generated event entry points, not picking, visibility or real task timing.
async function probeEntries(payload) {
  const { createWorld } = await import("/src/webxr/scene.ts");
  const world = createWorld(payload, () => {});
  const entries = new Map();
  for (const point of world.targets.values()) {
    for (const action of [
      ...point.triggers.filter((t) => t.target).map((t) => t.action),
      point.action,
      point.magnet?.action,
      ...(point.voices?.values() ?? []),
    ])
      if (action?.uuid) entries.set(JSON.stringify(action), action);
  }
  const stats = { entries: entries.size, limited: 0, errors: 0 };
  if (!entries.size) return stats;
  const worker = new Worker(
    "/src/webxr/runtime.worker.ts?worker_file&type=module",
    { type: "module" }
  );
  async function advance(message) {
    // A pong is the FIFO barrier for commands issued by one operation. Bound
    // completions per entry so a forever loop cannot consume the entire check.
    await new Promise((resolve, reject) => {
      let available = 96;
      const pending = [];
      worker.onerror = () => reject(Error("事件测试 Worker 启动失败"));
      worker.onmessage = ({ data }) => {
        switch (data.type) {
          case "fatal":
            return reject(Error("事件测试脚本中断"));
          case "error":
            // Initialization diagnostics are already recorded by the player.
            if (message.type === "post") stats.errors++;
            break;
          case "task":
            pending.push(data.id);
            break;
          case "pong":
            if (!pending.length) return resolve();
            if (!available) {
              stats.limited++;
              return resolve();
            }
            for (const id of pending.splice(0, available)) {
              available--;
              worker.postMessage({ type: "complete", id });
            }
            worker.postMessage({ type: "ping" });
            break;
        }
      };
      worker.postMessage(message);
      worker.postMessage({ type: "ping" });
    });
  }
  try {
    await advance({ type: "load", scripts: world.scripts });
    for (const action of entries.values())
      await advance({ type: "post", action });
    return stats;
  } finally {
    worker.terminate();
  }
}

async function checkScene(
  browser,
  origin,
  payload,
  assets,
  timeoutMs,
  settleMs,
  schools,
  events
) {
  const allowed = new Map();
  for (const [name, bytes] of schools)
    allowed.set("/__check_school/" + name, {
      bytes,
      type: assetType(name),
    });
  const resources = (payload.resources || []).map(
    ({ id, type, info, file, md5 }) => {
      const hash = String(file?.md5 || md5 || "").toLowerCase();
      if (/^[a-f0-9]{32}$/.test(hash) && assets.has(hash)) {
        allowed.set("/__check_asset/" + hash, assets.get(hash));
        return { id, type, info, file: { md5: hash } };
      }
      // A missing sound is optional and is reported by the local player.
      // Never fall back to a URL from the data, even on a cache miss.
      return { id, type, info, file: { missing: true } };
    }
  );
  const context = await browser.newContext({
    serviceWorkers: "block",
    viewport: { width: 640, height: 360 },
  });
  let timer;
  try {
    await context.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/") {
        // Only this synthetic, offline test document needs dynamic JS for
        // the bundled Basis transcoder's generated Embind functions. Blob
        // workers inherit this policy. Do not change the application's CSP.
        return route.fulfill({
          contentType: "text/html",
          headers: {
            "Content-Security-Policy":
              "default-src 'self' blob: data:; script-src 'self' 'unsafe-eval'; worker-src 'self' blob:; object-src 'none'; style-src 'self' 'unsafe-inline'",
          },
          body: '<!doctype html><meta charset="utf-8"><style>body{margin:0}main{width:640px;height:360px}</style><main></main>',
        });
      }
      const asset = allowed.get(url.pathname);
      if (asset)
        return route.fulfill({
          body: asset.bytes,
          contentType: asset.type,
          headers: { "Cache-Control": "no-store" },
        });
      return route.continue();
    });
    const page = await context.newPage();
    return await Promise.race([
      page.goto(origin).then(async () => {
        const scene = { ...payload, resources };
        const result = await page.evaluate(play, {
          payload: scene,
          settleMs,
          schoolNames: [...schools.keys()],
        });
        if (events && result.ok) {
          result.events = await page
            .evaluate(probeEntries, scene)
            .catch(() => ({ failed: true }));
        }
        return result;
      }),
      // Exceptions in a decoder worker are not always rethrown on window.
      new Promise((_, reject) => page.once("pageerror", reject)),
      // Bound wall time outside Chromium in case the renderer itself hangs.
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(Error("浏览器场景加载超时")),
          timeoutMs
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
    await context.close();
  }
}

// The HTTP server exposes only the application's modules on an ephemeral
// loopback port. Vite dependency optimization never sees the scene payload.
export async function openBrowserCheck({
  timeoutMs = 90000,
  settleMs = 600,
  events = false,
} = {}) {
  const cacheDir = await mkdtemp(join(tmpdir(), "webxr-audit-"));
  let vite, server, browser;
  async function close() {
    try {
      await browser?.close();
    } finally {
      if (server?.listening) {
        server.closeAllConnections();
        server.close();
      }
      await vite?.close();
      await rm(cacheDir, { recursive: true, force: true });
    }
  }
  try {
    vite = await createViteServer({
      root,
      cacheDir,
      configFile: false,
      envFile: false,
      logLevel: "error",
      resolve: { alias: { "@": join(root, "src") } },
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
        cors: false,
        proxy: {},
        fs: { allow: [root, cacheDir] },
      },
      optimizeDeps: {
        esbuildOptions: { define: { "process.env.FENGARICONF": "undefined" } },
        entries: ["src/webxr/player.ts"],
        include: ["fengari"],
      },
    });
    server = createHttpServer(vite.middlewares);
    server.listen(0, host);
    await once(server, "listening");
    const origin = "http://" + host + ":" + server.address().port;
    browser = await chromium.launch({
      args: [
        "--enable-unsafe-swiftshader",
        "--use-angle=swiftshader",
        "--disable-background-networking",
        "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
      ],
    });
    return {
      async check(payload, assets = new Map(), schools = new Map()) {
        try {
          return await checkScene(
            browser,
            origin,
            payload,
            assets,
            timeoutMs,
            settleMs,
            schools,
            events
          );
        } catch (e) {
          return {
            ok: false,
            warnings: [],
            error: String(e?.message || e).split("\n", 1)[0],
          };
        }
      },
      close,
    };
  } catch (e) {
    await close();
    throw e;
  }
}
