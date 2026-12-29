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
  page.on("console", (msg) => {
    if (msg.type() === "error") console.error(msg.text().slice(0, 160));
  });
  page.on("pageerror", console.error);
  page.setDefaultTimeout(15000);
  await page.goto(origin + "test/fixtures/webxr/window.html");
  const draft = page.frameLocator("iframe").getByRole("textbox");
  await draft.fill("before");
  const [popup] = await Promise.all([
    page.waitForEvent("popup"),
    page.getByRole("button").click(),
  ]);
  await popup
    .getByText("桌面预览", { exact: true })
    .waitFor({ timeout: 20000 });
  await page.getByText("running", { exact: true }).waitFor();
  await draft.fill("while running");
  await popup.getByRole("button", { name: "关闭 WebXR 测试" }).click();
  await page.getByText("closed", { exact: true }).waitFor();
  assert.equal(await draft.evaluate((input) => input.value), "while running");
  assert(!requests.some((path) => path.startsWith("/webgl-preview/")));
  assert.deepEqual(errors, []);
  console.log(
    "WebXR built popup passed: running, editable host, close, no Unity requests"
  );
} finally {
  await browser?.close();
  await server.close();
}
