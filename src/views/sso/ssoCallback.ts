import type { LocationQuery, LocationQueryValue } from "vue-router";

export { signInTarget as sanitizeSsoRedirect } from "@/services/auth/signInTarget";
const SUPPORTED_LANGUAGES = new Set([
  "zh-CN",
  "zh-TW",
  "en-US",
  "th-TH",
  "ja-JP",
]);

const LANGUAGE_ALIASES: Record<string, string> = {
  en: "en-US",
  ja: "ja-JP",
  th: "th-TH",
};

export interface SsoCallbackParams {
  refreshToken?: string;
  lang?: string;
  redirect?: string;
}

function firstQueryValue(
  value: LocationQueryValue | LocationQueryValue[] | undefined
): string | undefined {
  if (Array.isArray(value)) {
    return value.find((item): item is string => typeof item === "string");
  }

  return typeof value === "string" ? value : undefined;
}

function hashParams(hash: string): URLSearchParams {
  const rawHash = hash.replace(/^#\??/, "");
  return new URLSearchParams(rawHash);
}

export function readSsoCallbackParams(
  query: LocationQuery,
  hash = window.location.hash
): SsoCallbackParams {
  const params = hashParams(hash);

  return {
    refreshToken:
      params.get("refreshToken") ?? firstQueryValue(query.refreshToken),
    lang: params.get("lang") ?? firstQueryValue(query.lang),
    redirect: params.get("redirect") ?? firstQueryValue(query.redirect),
  };
}

export function normalizeSsoLanguage(lang?: string): string | undefined {
  if (!lang) return undefined;

  const normalized = LANGUAGE_ALIASES[lang] ?? lang;
  return SUPPORTED_LANGUAGES.has(normalized) ? normalized : undefined;
}

export function clearSsoCallbackUrl() {
  window.history.replaceState(
    window.history.state,
    document.title,
    window.location.pathname
  );
}
