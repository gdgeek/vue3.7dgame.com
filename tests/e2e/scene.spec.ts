import { test, expect } from "@playwright/test";
import { expectPageRoute } from "./navigation";

test("does not mount a scene script editor before authentication", async ({
  page,
}) => {
  await page.goto("/verse/script");
  await expectPageRoute(page, "/web/index", "/verse/script");
  await expect(page.locator("iframe#editor")).toHaveCount(0);
});
