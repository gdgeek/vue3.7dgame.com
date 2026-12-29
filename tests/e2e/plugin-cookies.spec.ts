import { createServer } from "node:http";
import { once } from "node:events";
import { test, expect } from "@playwright/test";
import { expectPageRoute } from "./navigation";

test("a local plugin starts even when the host cookies exceed its HTTP header limit", async ({
  context,
  page,
}) => {
  await page.goto("/web/index");
  await expectPageRoute(page, "/web/index");
  const { hostname, origin } = new URL(page.url());
  // All ports on the same hostname share cookies. Simulate a plugin with a
  // smaller header limit than Vite. Only this test context receives fake data.
  const server = createServer({ maxHeaderSize: 8192 }, (request, response) => {
    response.end(request.headers.cookie ? "unexpected cookie" : "plugin ready");
  });
  server.listen(0, hostname);
  try {
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Expected TCP");
    const endpoint = "http://" + hostname + ":" + address.port;
    await context.addCookies(
      [1, 2, 3].map((i) => ({
        url: origin,
        name: "dev_fixture_" + i,
        value: "x".repeat(3100),
        httpOnly: true,
      }))
    );
    const control = await context.request.get(endpoint);
    expect(control.status()).toBe(431);
    await page.evaluate(async (url) => {
      const modulePath = "/src/plugin-system/core/PluginLoader.ts";
      const { PluginLoader } = await import(modulePath);
      const loader = new PluginLoader();
      await loader.load(
        "fixture",
        { url, name: "Header test", allowedOrigin: new URL(url).origin },
        document.body
      );
    }, endpoint);
    const plugin = page.frameLocator('iframe[title="Header test"]');
    await expect(plugin.locator("body")).toHaveText("plugin ready");
    expect((await context.request.get(endpoint)).status()).toBe(431);
  } finally {
    server.close();
    server.closeAllConnections();
  }
});
