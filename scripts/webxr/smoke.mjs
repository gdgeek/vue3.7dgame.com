import assert from "node:assert/strict";

import { fileURLToPath } from "node:url";
import expected from "../../test/fixtures/webxr/trace.json" with { type: "json" };
import { readdir } from "node:fs/promises";
import { verifyMotion } from "./motion.mjs";
import { installMockSession } from "./mock-session.mjs";
import { chromium } from "playwright";
import { createServer } from "vite";

const root = fileURLToPath(new URL("../../", import.meta.url));
const server = await createServer({
  root,
  server: { host: "127.0.0.1", port: 43179, strictPort: false },
  optimizeDeps: {
    entries: ["test/fixtures/webxr/index.html"],
    include: ["fengari"],
  },
  logLevel: "error",
});
let browser;
try {
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  browser = await chromium.launch({
    args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
  });
  const page = await browser.newPage({ serviceWorkers: "block" });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", (e) => {
    console.error(e);
    errors.push(e.message);
  });
  page.on("console", (m) => {
    if (m.type() === "error") console.error(m.text());
  });
  await page.route("**/*", (route) =>
    route.request().url().startsWith(origin) ? route.continue() : route.abort()
  );
  const production = process.argv.includes("--built-worker");
  let bundled = 0;
  if (production) {
    const assets = new URL("../../dist/assets/", import.meta.url);
    const worker = (await readdir(assets)).find((file) =>
      /^runtime[.]worker-.*[.]js$/.test(file)
    );
    assert(worker, "Run pnpm build before testing the production worker");
    await page.route("**/runtime.worker.ts*", (route) => {
      bundled++;
      return route.fulfill({
        path: fileURLToPath(new URL(worker, assets)),
        contentType: "text/javascript",
      });
    });
    console.log("Production worker", worker);
  }
  await page.goto(origin + "test/fixtures/webxr/index.html");
  await page.getByRole("button", { name: /运行日志/ }).click();
  const logs = page.locator("aside p");
  const trace = async () => (await logs.allTextContents()).reverse();
  const verify = async () => {
    await page.getByText("XR_END", { exact: true }).waitFor();
    assert.deepEqual(await trace(), expected.slice(0, 4));
    const canvas = page.locator("canvas");
    // Compare the scene without the changing log overlay.
    const snapshot = () =>
      canvas.screenshot({ style: "aside { visibility: hidden !important }" });
    const before = await snapshot();
    await canvas.click();
    await page.getByText("VERSE_DONE", { exact: true }).waitFor();
    assert.deepEqual(await trace(), expected);
    assert(
      !before.equals(await snapshot()),
      "Click should change visible text"
    );
    console.log("WebXR", await trace());
  };
  try {
    await verify();
    await page.getByRole("button", { name: "重新运行" }).click();
    await verify();
    await page.getByRole("button", { name: "关闭 WebXR 测试" }).click();
    await page.locator("canvas").waitFor({ state: "detached" });
    await page.addInitScript(installMockSession);
    for (const mode of ["VR", "AR"]) {
      await page.reload();
      await page.getByRole("button", { name: /运行日志/ }).click();
      await page.getByText("XR_END", { exact: true }).waitFor();
      await page.getByRole("button", { name: "进入 " + mode }).click();
      await page.waitForFunction(() => window.sampleSession?.frames >= 3);
      assert.equal(
        await page.evaluate(() => window.sampleSession.mode),
        "immersive-" + mode.toLowerCase()
      );
      await page.evaluate(() => window.sampleSession.select());
      await page.getByText("VERSE_DONE", { exact: true }).waitFor();
      assert.deepEqual(await trace(), expected);
      await page.getByRole("button", { name: "退出沉浸模式" }).click();
      await page.getByText("桌面预览", { exact: true }).waitFor();
      console.log("Simulated " + mode + " selection and exit passed");
    }
    await verifyMotion(page, origin);
    assert.deepEqual(errors, []);
    if (production) assert.equal(bundled, 6);
  } catch (e) {
    console.error(await page.locator("body").innerText());
    throw e;
  }
} finally {
  await browser?.close();
  await server.close();
}
