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
  context.on("page", (page) =>
    page.on("pageerror", (e) => errors.push(e.message))
  );
  await context.route("**/*", async (route) => {
    const url = route.request().url();
    if (!url.startsWith(origin)) return route.abort();
    const path = new URL(url).pathname;
    requests.push(path);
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
  for (const close of ["button", "escape"]) {
    await page.getByRole("button", { name: "Run" }).click();
    await preview
      .getByText("桌面预览", { exact: true })
      .waitFor({ timeout: 20000 });
    await page.getByText("running", { exact: true }).waitFor();
    assert.equal(page.url(), editorUrl);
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
    "WebXR modal passed: scene interaction, close, reopen, Escape, editor preserved, no popup or Unity requests"
  );
} finally {
  await browser?.close();
  await server.close();
}
