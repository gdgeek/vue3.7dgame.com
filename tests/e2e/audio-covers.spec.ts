import { expect, test } from "@playwright/test";

test("audio covers render locally and stay the same in both views", async ({
  page,
}) => {
  const externalImages: string[] = [];
  await page.route("https://**/*", (route) => {
    if (route.request().resourceType() === "image") {
      externalImages.push(route.request().url());
    }
    return route.abort();
  });
  await page.goto("/test/browser/async-list-regression.html?view=audio");

  const cards = page.locator(".audio-index .card-thumbnail img");
  await expect(cards).toHaveCount(24);
  await expect(cards.first()).toHaveJSProperty("complete", true);
  await expect(cards.first()).not.toHaveJSProperty("naturalWidth", 0);
  const sources = await cards.evaluateAll((images: HTMLImageElement[]) =>
    images.map((image) => image.src)
  );
  expect(sources[0]).toMatch(/^data:image\/svg\+xml/);
  expect(sources[1]).not.toBe(sources[0]);
  expect(decodeURIComponent(sources[5])).toContain("音频06");

  await page.getByTitle("列表视图").click();
  const rows = page.locator(".audio-index .item-thumb img");
  await expect(rows).toHaveCount(sources.length);
  expect(
    await rows.evaluateAll((images: HTMLImageElement[]) =>
      images.map((image) => image.src)
    )
  ).toEqual(sources);
  expect(externalImages).toEqual([]);
});
