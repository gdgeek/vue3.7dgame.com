import { test, expect } from "@playwright/test";
import { expectPageRoute } from "./navigation";

test.describe("Home route redirects and basic pages", () => {
  for (const path of ["/", "/home", "/home/index"]) {
    test(
      "protects the resolved home page on a fresh visit to " + path,
      async ({ page }) => {
        await page.goto(path);
        await expectPageRoute(page, "/web/index", "/home/index");
      }
    );
  }

  test("404 page is publicly accessible", async ({ page }) => {
    await page.goto("/404");
    await expectPageRoute(page, "/404");
    await expect(page.locator("body")).toBeVisible();
  });

  test("retains the original path on an unknown route", async ({ page }) => {
    const path = "/this-route-does-not-exist";
    await page.goto(path);
    await expectPageRoute(page, "/web/index", path);
  });
});
