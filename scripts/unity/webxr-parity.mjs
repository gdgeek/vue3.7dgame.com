#!/usr/bin/env node
// UNITY_WEBGL_BUILD=/path/to/Build node scripts/unity/webxr-parity.mjs [--motion]
// Run the platform's locked WebGL player without credentials or external assets.
import assert from "node:assert/strict";
import { createReadStream } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { chromium } from "playwright";
import { describeSources, lock, webRoot } from "./runtime.mjs";

import signalsTrace from "../../test/fixtures/webxr/trace.json" with { type: "json" };
import motionTrace from "../../test/fixtures/webxr/motion-trace.json" with { type: "json" };
const motion = process.argv.includes("--motion");
const expected = motion ? motionTrace : signalsTrace;
const build = process.env.UNITY_WEBGL_BUILD;
assert(build, "Set UNITY_WEBGL_BUILD to the local Unity Build directory.");
const payload = JSON.parse(
  await readFile(
    join(
      webRoot,
      "test/fixtures/webxr",
      motion ? "motion.json" : "signals.json"
    ),
    "utf8"
  )
);

// Local Unity builds and deployed builds can use different filenames.
const sources = await describeSources(build);
const files = new Map();
for (const artifact of lock.files) {
  const source = sources.find(
    (item) => item.sha256 === artifact.sha256 && item.size === artifact.size
  );
  assert(source, "Missing or mismatched Unity " + artifact.role);
  files.set("/" + artifact.url, { ...artifact, path: join(build, source.url) });
}
const server = createServer((req, res) => {
  if (req.url === "/") {
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(
      '<!doctype html><canvas id="unity-canvas" width="640" height="360"></canvas>' +
        '<script src="/Build/public.loader.js"></script>'
    );
    return;
  }
  const file = files.get(req.url);
  if (!file) return res.writeHead(404).end();
  res.writeHead(200, {
    "Content-Type": file.contentType,
    "Content-Encoding": file.contentEncoding,
    "Content-Length": file.size,
  });
  createReadStream(file.path).pipe(res);
});

// Keep each mouse move through an actual frame. Unity polls Input in Update,
// so an instantaneous Playwright drag can skip the drag-start hit test.
async function verifyMotion(page, trace, appeals, waitForMarker) {
  const { paths, blueCenter } = await import("../webxr/motion.mjs");
  const canvas = page.locator("canvas");
  const box = await canvas.boundingBox();
  assert.equal(box.width, 640);
  assert.equal(box.height, 360);
  const centers = [];
  for (const [i, [a, b, dx]] of paths.entries()) {
    const move = (x) => page.mouse.move(box.x + 320 + x, box.y + 180);
    await move(a);
    await Promise.all([
      waitForMarker("[WebPreview][MouseBridge] drag candidate"),
      page.mouse.down(),
    ]);
    const steps = Math.ceil(Math.abs(a - b) / 6);
    const marker = expected[i + 2];
    await Promise.all([
      waitForMarker("LUA: " + marker),
      waitForMarker("[WebPreview][MouseBridge] drag end"),
      (async () => {
        for (let step = 1; step <= steps; step++) {
          await move(a + ((b - a) * step) / steps);
          await page.evaluate(
            () =>
              new Promise((done) =>
                requestAnimationFrame(() => requestAnimationFrame(() => done()))
              )
          );
        }
        await page.mouse.up();
      })(),
    ]);
    assert.deepEqual(
      trace.filter((mark) => mark !== "running"),
      expected.slice(0, i + 3)
    );
    const appeal = appeals[i];
    assert.equal(appeal.result, marker === "SNAP" ? "snapped" : "skipped");
    assert.equal(appeal.threshold, 0.2);
    assert(
      Math.abs(appeal.distance - (i === 2 ? 0 : dx)) < 0.002,
      JSON.stringify(appeal)
    );
    const x = await blueCenter(canvas);
    const goal = [56, 5, 56, 2][i];
    assert(
      x !== null && Math.abs(x - goal) < 2,
      "Expected Unity blue panel at offset " + goal + ", got " + x
    );
    centers.push(x.toFixed(1));
  }
  assert.equal(appeals.length, paths.length);
  return centers;
}

let browser;
try {
  await new Promise((resolve, reject) =>
    server.once("error", reject).listen(0, "127.0.0.1", resolve)
  );
  const origin = "http://127.0.0.1:" + server.address().port;
  browser = await chromium.launch({
    args: [
      "--enable-unsafe-swiftshader",
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--disable-background-networking",
    ],
  });
  const page = await browser.newPage({ serviceWorkers: "block" });
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin
      ? route.continue()
      : route.abort()
  );

  const trace = [];
  const errors = [];
  const appeals = [];
  const warnings = new Set();
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    const line = message.text().split("\n", 1)[0].trim();
    // Unity also prints the Lua source at load time. Only accept actual prints.
    const match = /^LUA: ([A-Z_]+)$/.exec(line);
    if (match) trace.push(match[1]);
    if (line.startsWith("[WebPreview] Scene is running")) trace.push("running");
    const appeal =
      /^\[WebPreview\]\[Magnetic\] appeal (snapped|skipped) .+ distance=([\d.]+), threshold=([\d.]+)/.exec(
        line
      );
    if (appeal)
      appeals.push({
        result: appeal[1],
        distance: Number(appeal[2]),
        threshold: Number(appeal[3]),
      });
    if (
      motion &&
      line ===
        "MissingMethodException: Default constructor not found for type MixedReality.Toolkit.SpatialManipulation.DefaultTransformSmoothingLogic"
    )
      warnings.add(line);
    else if (
      /^(LuaException|NullReferenceException|MissingMethodException|RuntimeError):/.test(
        line
      )
    )
      errors.push(line);
  });
  const waitForMarker = (line) =>
    page.waitForEvent("console", (msg) =>
      msg.text().split("\n", 1)[0].trim().startsWith(line)
    );

  await page.goto(origin);
  await Promise.all([
    waitForMarker("[WebPreview] Scene is running"),
    waitForMarker(motion ? "LUA: MOVE_ENABLED" : "LUA: XR_END"),
    page.evaluate(async (scene) => {
      const player = await createUnityInstance(
        document.querySelector("canvas"),
        {
          dataUrl: "Build/public.data.gz",
          frameworkUrl: "Build/public.framework.js.gz",
          codeUrl: "Build/public.wasm.gz",
          streamingAssetsUrl: "StreamingAssets",
          companyName: "bujiaban.com",
          productName: "Web Preview",
          productVersion: "1.0.0",
          devicePixelRatio: 1,
        }
      );
      player.SendMessage(
        "WebPreviewBootstrap",
        "LoadSceneJson",
        JSON.stringify(scene)
      );
    }, payload),
  ]);
  let details = {};
  if (motion) {
    const centers = await verifyMotion(page, trace, appeals, waitForMarker);
    details = { centers, appeals, warnings: [...warnings] };
  } else {
    // The default Unity camera points at y=0.6. Hold through a rendered frame.
    await Promise.all([
      waitForMarker("LUA: VERSE_DONE"),
      page.locator("canvas").click({ delay: 160 }),
    ]);
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(
    trace.filter((mark) => mark !== "running"),
    expected
  );
  console.log(JSON.stringify({ buildId: lock.buildId, trace, ...details }));
} finally {
  await browser?.close();
  server.close();
}
