import { test } from "@playwright/test";
import { expectPageRoute } from "./navigation";

test.describe("Meta route auth guard", () => {
  for (const path of [
    "/meta",
    "/meta/list",
    "/meta/prefabs",
    "/meta/scene?id=1&title=test-scene",
    "/meta/script?lang=lua",
  ]) {
    test("retains the complete destination " + path, async ({ page }) => {
      await page.goto(path);
      await expectPageRoute(page, "/web/index", path);
    });
  }
});
