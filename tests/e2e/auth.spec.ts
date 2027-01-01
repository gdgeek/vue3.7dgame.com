import { test, expect } from "@playwright/test";
import { expectPageRoute } from "./navigation";

test.describe("Auth and login page basic checks", () => {
  test("/site/login is redirected to /web/index", async ({ page }) => {
    await page.goto("/site/login");
    await expectPageRoute(page, "/web/index");
  });

  test("/login is redirected to /web/index", async ({ page }) => {
    await page.goto("/login");
    await expectPageRoute(page, "/web/index");
  });

  test("/web/index loads nav and login entry", async ({ page }) => {
    await page.goto("/web/index");
    await expectPageRoute(page, "/web/index");

    await expect(page.locator(".nav-container")).toBeVisible();
    await expect(
      page.locator(".nav-right .login-button").first()
    ).toBeVisible();
  });

  test("Click login button opens login dialog with required form fields", async ({
    page,
  }) => {
    await page.goto("/web/index");
    await expectPageRoute(page, "/web/index");

    await page.locator(".nav-right .login-button").first().click();

    await expect(page.locator(".login-container")).toBeVisible();
    await expect(page.locator(".name-password-form .login-form")).toBeVisible();
    await expect(
      page.locator(".name-password-form .login-form .el-input input").first()
    ).toBeVisible();
    await expect(
      page.locator(".name-password-form input[type='password']")
    ).toBeVisible();
    await expect(
      page.locator(".name-password-form .login-button").first()
    ).toBeVisible();
  });

  test("Forgot password dialog can be opened from login form", async ({
    page,
  }) => {
    await page.goto("/web/index");
    await expectPageRoute(page, "/web/index");

    await page.locator(".nav-right .login-button").first().click();
    await expect(
      page.locator(".name-password-form .forgot-password")
    ).toBeVisible();

    await page.locator(".name-password-form .forgot-password").click();

    await expect(page.locator("input[type='email']")).toBeVisible();
  });
});

test("registration removes obsolete credentials and redirect targets even on refresh", async ({
  page,
}) => {
  await page.goto(
    "/site/register?token=fixture&invite=expired&redirect=%2Fmanager#old"
  );
  await expectPageRoute(page, "/site/register");
  await expect(page.locator(".registration-guide [role=status]")).toBeVisible();
  await expect(page.locator(".registration-guide input")).toHaveCount(0);
  await page.reload();
  await expectPageRoute(page, "/site/register");
  await expect(page.locator(".registration-guide [role=status]")).toBeVisible();
});

test("preserves a bookmarked plugin subpage including the fragment and repeated filters", async ({
  page,
}) => {
  const path =
    "/plugins/phototype?pluginUrl=%2Fprefabs%3Fname%3Da%2520b&tag=1&tag=2#active";
  await page.goto(path);
  await expectPageRoute(page, "/web/index", path);
  await expect(page.locator(".plugin-page iframe")).toHaveCount(0);
  await page.reload();
  await expectPageRoute(page, "/web/index", path);
});

test("drops stale user admin parameters and redirects into the plugin access path", async ({
  page,
}) => {
  await page.goto("/manager/user?pluginUrl=%2Froles&title=stale#old");
  await expectPageRoute(
    page,
    "/web/index",
    "/plugins/user-management?pluginUrl=/users"
  );
});
