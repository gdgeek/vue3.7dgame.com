import { describe, expect, it } from "vitest";
import {
  buildHomepageRedirectUrl,
  normalizeHomepageRedirectLanguage,
  pointsToCurrentSiteRoot,
} from "@/utils/homepageRedirect";

describe("homepageRedirect", () => {
  it("adds the selected main-platform language to homepage redirects", () => {
    const result = buildHomepageRedirectUrl(
      "https://www.example.com/",
      "zh-TW"
    );
    const url = new URL(result);

    expect(`${url.origin}${url.pathname}`).toBe("https://www.example.com/");
    expect(url.searchParams.get("lang")).toBe("zh-TW");
  });

  it("preserves existing query and hash while replacing lang", () => {
    const result = buildHomepageRedirectUrl(
      "https://www.example.com/?utm=nav&lang=en-US#top",
      "ja-JP"
    );
    const url = new URL(result);

    expect(url.searchParams.get("utm")).toBe("nav");
    expect(url.searchParams.get("lang")).toBe("ja-JP");
    expect(url.hash).toBe("#top");
  });

  it("keeps relative white-label paths and parameters while applying the selected language", () => {
    const link = "/landing?source=home#help";
    expect(buildHomepageRedirectUrl(link, null, "https://tenant.example")).toBe(
      link
    );
    expect(buildHomepageRedirectUrl(link, "en", "https://tenant.example")).toBe(
      "https://tenant.example/landing?source=home&lang=en-US#help"
    );
  });

  it.each([
    "javascript:void(0)",
    "data:text/plain,example",
    "https://username:secret@example.test/",
    "https://[",
    "   ",
  ])("falls back to the current site for invalid destination %s", (value) => {
    for (const lang of [undefined, "zh-CN", "unsupported"]) {
      const link = buildHomepageRedirectUrl(
        value,
        lang,
        "https://tenant.example"
      );
      expect(link).toBe("/");
      expect(
        pointsToCurrentSiteRoot(link, "https://tenant.example/web/index")
      ).toBe(true);
      expect(
        pointsToCurrentSiteRoot(value, "https://tenant.example/web/index")
      ).toBe(true);
    }
  });

  it("avoids reloading the current landing page regardless of suffix or language", () => {
    expect(
      pointsToCurrentSiteRoot(
        "/web/index/?lang=en-US#help",
        "https://tenant.example/web/index"
      )
    ).toBe(true);
    expect(
      pointsToCurrentSiteRoot(
        "https://other.example/web/index",
        "https://tenant.example/web/index"
      )
    ).toBe(false);
  });

  it("normalizes supported aliases", () => {
    expect(normalizeHomepageRedirectLanguage("en")).toBe("en-US");
    expect(normalizeHomepageRedirectLanguage("ja")).toBe("ja-JP");
    expect(normalizeHomepageRedirectLanguage("th")).toBe("th-TH");
  });

  it("leaves the homepage URL unchanged for unsupported language values", () => {
    const homepageUrl = "https://www.example.com/?utm=nav";

    expect(buildHomepageRedirectUrl(homepageUrl, "javascript:alert(1)")).toBe(
      homepageUrl
    );
    expect(buildHomepageRedirectUrl(homepageUrl)).toBe(homepageUrl);
  });

  it("detects same-site root homepage redirects", () => {
    expect(
      pointsToCurrentSiteRoot(
        "https://www.bujiaban.com/?lang=zh-CN",
        "https://www.bujiaban.com/web/index?redirect=%2Fhome"
      )
    ).toBe(true);

    expect(
      pointsToCurrentSiteRoot(
        "https://www.example.com/",
        "https://www.bujiaban.com/web/index"
      )
    ).toBe(false);
    expect(
      pointsToCurrentSiteRoot(
        "https://www.bujiaban.com/landing",
        "https://www.bujiaban.com/web/index"
      )
    ).toBe(false);
  });
});
