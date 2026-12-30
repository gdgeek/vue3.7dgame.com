// Run after VITE_WEBXR_PREVIEW=true corepack pnpm run build.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createServer } from "vite";

const server = await createServer({
  server: { host: "127.0.0.1", port: 43189, strictPort: false },
  optimizeDeps: { entries: ["test/fixtures/webxr/window.html"] },
  logLevel: "error",
});
let browser;
try {
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
  });
  const context = await browser.newContext();
  const errors = [];
  const requests = [];
  let workerGate;
  context.on("page", (page) =>
    page.on("pageerror", (e) => errors.push(e.message))
  );
  await context.route("**/*", async (route) => {
    const url = route.request().url();
    if (!url.startsWith(origin)) return route.abort();
    const path = new URL(url).pathname;
    requests.push(path);
    if (path.startsWith("/assets/runtime.worker-")) await workerGate;
    if (/^\/(webxr\.html|(assets|js|css)\/[^/]+)$/.test(path))
      return route.fulfill({ path: "dist" + path });
    return route.continue();
  });
  const page = await context.newPage();
  page.on("popup", () => errors.push("Unexpected preview popup"));
  page.on("console", (msg) => {
    if (msg.type() === "error") console.error(msg.text().slice(0, 160));
  });
  page.on("pageerror", console.error);
  page.setDefaultTimeout(15000);
  const editorUrl = origin + "test/fixtures/webxr/window.html";
  await page.goto(editorUrl);
  const draft = page.frameLocator("#editor").getByRole("textbox");
  await draft.fill("before");
  const preview = page.frameLocator("dialog:modal iframe");
  const desktop = preview.getByText("桌面预览", { exact: true });
  const restart = preview.getByRole("button", { name: "重新运行" });
  for (const close of ["button", "escape"]) {
    await page.getByRole("button", { name: "Run" }).click();
    await desktop.waitFor({ timeout: 20000 });
    await page.getByText("running", { exact: true }).waitFor();
    assert.equal(page.url(), editorUrl);
    if (close === "button") {
      const runner = page
        .frames()
        .find((f) => f.url() === origin + "webxr.html");
      assert(runner);
      // At 340px the close button used to wrap onto the restart hit area
      // when the voice control disappeared between two taps.
      await page.setViewportSize({ width: 340, height: 680 });
      const voice = preview.getByRole("button", { name: "语音口令" });
      const closeButton = preview.getByRole("button", {
        name: "关闭 WebXR 测试",
      });
      await voice.waitFor();
      const box = await restart.boundingBox();
      const closeBox = await closeButton.boundingBox();
      const tap = () =>
        page.mouse.click(box.x + box.width * 0.7, box.y + box.height / 2);
      const gate = Promise.withResolvers();
      workerGate = gate.promise;
      try {
        await tap();
        await preview.getByText("正在加载场景与脚本…").waitFor();
        await tap();
        assert.equal(await page.locator("dialog:modal").count(), 1);
        assert.deepEqual(await closeButton.boundingBox(), closeBox);
        assert.deepEqual(await restart.boundingBox(), box);
        assert(await voice.isDisabled());
        assert(await restart.isDisabled());
      } finally {
        workerGate = undefined;
        gate.resolve();
      }
      await desktop.waitFor();
      assert(await voice.isEnabled());
      assert(await restart.isEnabled());
      for (const width of [746, 1280, 746]) {
        await page.setViewportSize({ width, height: 720 });
        const previous = await preview.locator("canvas").elementHandle();
        await restart.click();
        await desktop.waitFor();
        assert.equal(
          await previous.evaluate((node) => node.isConnected),
          false
        );
        assert.equal(await preview.locator("canvas").count(), 1);
        assert(!runner.isDetached());
      }
      // A page lifecycle event isn't an instruction to dismiss the modal.
      await runner.evaluate(() => {
        for (const type of ["pagehide", "pageshow"])
          window.dispatchEvent(
            new PageTransitionEvent(type, { persisted: true })
          );
      });
      await restart.click();
      await runner.goto(origin + "webxr.html");
      await desktop.waitFor();
      await page.getByText("running", { exact: true }).waitFor();
      assert.equal(await page.locator("dialog:modal iframe").count(), 1);
      assert.equal(await preview.locator("canvas").count(), 1);
      await page.setViewportSize({ width: 1280, height: 720 });
    }
    await preview.getByRole("button", { name: /运行日志/ }).click();
    if (close === "button") {
      await preview.getByText("XR_END", { exact: true }).waitFor();
      await preview.locator("canvas").click();
      await preview.getByText("VERSE_DONE", { exact: true }).waitFor();
      await preview.getByRole("button", { name: "关闭 WebXR 测试" }).click();
    } else {
      await page.keyboard.press("Escape");
    }
    await page.getByText("closed", { exact: true }).waitFor();
    await page.locator("dialog iframe").waitFor({ state: "detached" });
    assert.equal(page.url(), editorUrl);
    assert.equal(await draft.inputValue(), "before");
    assert.equal(await page.locator("button:focus").textContent(), "Run");
  }
  await draft.fill("after");
  assert.equal(await draft.inputValue(), "after");
  assert(!requests.some((path) => path.startsWith("/webgl-preview/")));
  assert.deepEqual(errors, []);
  console.log(
    "WebXR modal passed: restart, resize, runner reload, scene interaction, close, reopen, Escape, editor preserved, no popup or Unity requests"
  );
} finally {
  await browser?.close();
  await server.close();
}
