import { expect, test, type Locator } from "@playwright/test";

const imageSources = (images: Locator) =>
  images.evaluateAll((nodes: HTMLImageElement[]) =>
    nodes.map((img) => img.src)
  );

for (const { view, count, customIndex, customLabel } of [
  { view: "audio", count: 24, customIndex: 5, customLabel: "音频06" },
  { view: "meta", count: 24, customIndex: 2, customLabel: "实体03" },
  { view: "verse", count: 2, customIndex: 1, customLabel: "场景乙" },
]) {
  test(`${view} covers render locally and stay the same in both views`, async ({
    page,
  }) => {
    const externalImages: string[] = [];
    await page.route("https://**/*", (route) => {
      if (route.request().resourceType() === "image") {
        externalImages.push(route.request().url());
      }
      return route.abort();
    });
    await page.goto(`/test/browser/async-list-regression.html?view=${view}`);

    const cards = page.locator(".fixture-main .card-thumbnail img");
    await expect(cards).toHaveCount(count);
    await expect(cards.first()).toHaveJSProperty("complete", true);
    await expect(cards.first()).not.toHaveJSProperty("naturalWidth", 0);
    const sources = await imageSources(cards);
    for (const src of sources.slice(0, customIndex)) {
      expect(src).toMatch(/^data:image\/svg\+xml/);
      expect(decodeURIComponent(src)).toContain("Thumbs");
    }
    expect(sources[1]).not.toBe(sources[0]);
    expect(decodeURIComponent(sources[customIndex])).toContain(customLabel);

    await page.getByTitle("列表视图").click();
    const rows = page.locator(".fixture-main .list-row");
    const thumbs = rows.locator(".item-thumb img");
    await expect(thumbs).toHaveCount(count);
    expect(await imageSources(thumbs)).toEqual(sources);

    const panel = page.locator(".detail-panel");
    const preview = panel.locator(
      view === "audio" ? ".audio-cover img" : ".cover-picker img"
    );
    for (const index of [0, customIndex]) {
      await rows.nth(index).locator(".item-name").click();
      await expect(preview).toHaveAttribute("src", sources[index]);
      await expect(preview).not.toHaveJSProperty("naturalWidth", 0);
      await panel.locator(".panel-close").click();
      await expect(panel).toHaveCount(0);
    }
    await expect(page.locator(".fixture-error")).toHaveCount(0);
    expect(externalImages).toEqual([]);
  });
}
