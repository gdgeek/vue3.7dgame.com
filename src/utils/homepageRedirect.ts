import { parseHttpUrl } from "./requestUrl";

const SUPPORTED_HOMEPAGE_LANGUAGES = new Set([
  "zh-CN",
  "zh-TW",
  "en-US",
  "th-TH",
  "ja-JP",
]);

const HOMEPAGE_LANGUAGE_ALIASES: Record<string, string> = {
  en: "en-US",
  ja: "ja-JP",
  th: "th-TH",
};

export function normalizeHomepageRedirectLanguage(
  lang?: string | null
): string | undefined {
  if (!lang) return undefined;

  const normalized = HOMEPAGE_LANGUAGE_ALIASES[lang] ?? lang;
  return SUPPORTED_HOMEPAGE_LANGUAGES.has(normalized) ? normalized : undefined;
}

export function buildHomepageRedirectUrl(
  homepageUrl: string,
  lang?: string | null,
  baseOrigin?: string
): string {
  const base =
    baseOrigin ??
    (typeof window !== "undefined"
      ? window.location.origin
      : "http://localhost");
  const url = parseHttpUrl(homepageUrl, base);
  if (!url) return "/";
  const normalizedLang = normalizeHomepageRedirectLanguage(lang);
  if (!normalizedLang) return homepageUrl;
  url.searchParams.set("lang", normalizedLang);

  return url.toString();
}

export function pointsToCurrentSiteRoot(
  homepageUrl: string,
  currentHref?: string
): boolean {
  const current =
    currentHref ??
    (typeof window !== "undefined"
      ? window.location.href
      : "http://localhost/");

  const currentUrl = new URL(current);
  const targetUrl = parseHttpUrl(homepageUrl, currentUrl.origin);
  if (!targetUrl) return true;
  const normalizedPath = targetUrl.pathname.replace(/\/+$/, "") || "/";
  const currentPath = currentUrl.pathname.replace(/\/+$/, "") || "/";
  return (
    targetUrl.origin === currentUrl.origin &&
    (normalizedPath === "/" || normalizedPath === currentPath)
  );
}
