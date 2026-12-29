import { expect, type Page } from "@playwright/test";

/** Match the full destination after Vue has mounted and synchronized UI settings. */
export async function expectPageRoute(
  page: Page,
  pathname: string,
  redirect?: string
) {
  await expect(page).toHaveURL(
    (url) => {
      if (url.pathname !== pathname || url.hash) return false;
      const params = new URLSearchParams(url.search);
      for (const setting of ["lang", "theme"]) {
        if (params.getAll(setting).length !== 1 || !params.get(setting))
          return false;
        params.delete(setting);
      }
      if (redirect !== undefined) {
        if (
          params.getAll("redirect").length !== 1 ||
          params.get("redirect") !== redirect
        )
          return false;
        params.delete("redirect");
      }
      return params.size === 0;
    },
    { timeout: 15000 }
  );
  await expect(page.locator("#app-startup")).toHaveCount(0);
}
