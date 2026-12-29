import { readFileSync, readdirSync } from "node:fs";
import { basename, extname, resolve } from "node:path";
import type { Plugin } from "vite";

export const DOMAIN_MANIFEST_FILE_NAME = "config/domains/manifest.json";
export const DOMAIN_MANIFEST_PUBLIC_PATH = `/${DOMAIN_MANIFEST_FILE_NAME}`;
export const WHITE_LABEL_NGINX_MAP_FILE_NAME =
  "config/domains/white-label-nginx-map.conf";
export const WHITE_LABEL_PUBLIC_PATHS = new Set([
  "/white-label",
  "/white-label/",
]);
export const DOMAIN_MANIFEST_MAX_DOMAINS = 256;
export const DOMAIN_MANIFEST_MAX_BYTES = 1024 * 1024;

const DOMAIN_CONFIG_KEY_PATTERN =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;
const DEFAULT_LOCALE = "zh-CN";
const SUPPORTED_LOCALES = [
  DEFAULT_LOCALE,
  "zh-TW",
  "en-US",
  "ja-JP",
  "th-TH",
] as const;
const SUPPORTED_LOCALE_SET = new Set<string>(SUPPORTED_LOCALES);
const TOP_LEVEL_KEYS = new Set([
  "name",
  "homepage",
  "default_config",
  "configs",
]);
const DEFAULT_CONFIG_KEYS = new Set([
  "blog",
  "icon",
  "lang",
  "style",
  "features",
]);
const FEATURE_CONFIG_KEYS = new Set([
  "voxel",
  "subtitle",
  "legacyCompatibility",
]);
const LOCALIZED_CONFIG_KEYS = new Set([
  "author",
  "description",
  "keywords",
  "links",
  "title",
]);
const LOCALIZED_REQUIRED_STRING_KEYS = [
  "author",
  "description",
  "keywords",
  "title",
] as const;
const LINK_KEYS = new Set(["name", "url"]);
const SENSITIVE_VALUE_PATTERNS = [
  /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/i,
  /\b(?:password|passwd|secret|api[_-]?key|access[_-]?token|private[_-]?key)\s*[:=]\s*\S+/i,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/,
];

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue =
  | JsonPrimitive
  | JsonValue[]
  | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

export interface StaticDomainDefaultConfig {
  lang?: string;
  style?: number;
  icon?: string;
  blog?: string;
  features?: {
    voxel?: boolean;
    subtitle?: boolean;
    legacyCompatibility?: boolean;
  };
}

export interface StaticDomainLink {
  name: string;
  url: string;
}

export interface StaticDomainLocalizedConfig {
  title: string;
  description: string;
  keywords: string;
  author: string;
  links: StaticDomainLink[];
}

export interface StaticDomainConfig {
  name: string;
  homepage?: string;
  default_config: StaticDomainDefaultConfig;
  configs: Record<string, StaticDomainLocalizedConfig>;
}

export interface DomainManifestEntry {
  configKey: string;
  config: StaticDomainConfig;
}

export interface DomainManifest {
  schemaVersion: 2;
  domains: DomainManifestEntry[];
}

export interface DomainConfigSourceFile {
  fileName: string;
  source: string;
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validationError(fileName: string, message: string): never {
  throw new Error(`[domain-manifest] ${fileName}: ${message}`);
}

function validateAllowedKeys(
  fileName: string,
  path: string,
  value: Record<string, unknown>,
  allowedKeys: ReadonlySet<string>
): void {
  const unknownKey = Object.keys(value).find((key) => !allowedKeys.has(key));
  if (unknownKey) {
    validationError(fileName, `field "${path}.${unknownKey}" is not public`);
  }
}

function validatePublicString(
  fileName: string,
  path: string,
  value: unknown
): asserts value is string {
  if (typeof value !== "string") {
    validationError(fileName, `field "${path}" must be a string`);
  }
  if (SENSITIVE_VALUE_PATTERNS.some((pattern) => pattern.test(value))) {
    validationError(fileName, `field "${path}" contains a sensitive value`);
  }

  if (/^https?:\/\//i.test(value)) {
    let url: URL | undefined;
    try {
      url = new URL(value);
    } catch {
      // URL syntax remains a runtime concern; only embedded credentials are
      // rejected here so existing relative and hash links stay supported.
    }
    if (url && (url.username || url.password)) {
      validationError(
        fileName,
        `field "${path}" must not contain URL credentials`
      );
    }
  }
}

function validateDefaultConfig(
  fileName: string,
  value: Record<string, unknown>
): asserts value is Record<string, unknown> & StaticDomainDefaultConfig {
  validateAllowedKeys(fileName, "default_config", value, DEFAULT_CONFIG_KEYS);
  for (const key of ["blog", "icon", "lang"] as const) {
    if (key in value) {
      validatePublicString(fileName, `default_config.${key}`, value[key]);
    }
  }
  if (typeof value.lang === "string" && !SUPPORTED_LOCALE_SET.has(value.lang)) {
    validationError(
      fileName,
      'field "default_config.lang" uses an unsupported locale'
    );
  }
  if (
    "style" in value &&
    (typeof value.style !== "number" || !Number.isFinite(value.style))
  ) {
    validationError(fileName, 'field "default_config.style" must be a number');
  }
  if ("features" in value) {
    if (!isObjectRecord(value.features)) {
      validationError(
        fileName,
        'field "default_config.features" must be an object'
      );
    }
    validateAllowedKeys(
      fileName,
      "default_config.features",
      value.features,
      FEATURE_CONFIG_KEYS
    );
    for (const key of FEATURE_CONFIG_KEYS) {
      if (key in value.features && typeof value.features[key] !== "boolean") {
        validationError(
          fileName,
          `field "default_config.features.${key}" must be a boolean`
        );
      }
    }
  }
}

function canonicalizeDefaultConfig(
  value: Record<string, unknown> & StaticDomainDefaultConfig
): StaticDomainDefaultConfig {
  return {
    ...(typeof value.lang === "string" ? { lang: value.lang } : {}),
    ...(typeof value.style === "number" ? { style: value.style } : {}),
    ...(typeof value.icon === "string" ? { icon: value.icon } : {}),
    ...(typeof value.blog === "string" ? { blog: value.blog } : {}),
    ...(value.features
      ? {
          features: {
            ...(typeof value.features.legacyCompatibility === "boolean"
              ? { legacyCompatibility: value.features.legacyCompatibility }
              : {}),
            ...(typeof value.features.voxel === "boolean"
              ? { voxel: value.features.voxel }
              : {}),
            ...(typeof value.features.subtitle === "boolean"
              ? { subtitle: value.features.subtitle }
              : {}),
          },
        }
      : {}),
  };
}

function validateLocalizedConfig(
  fileName: string,
  locale: string,
  value: Record<string, unknown>
): asserts value is Record<string, unknown> & StaticDomainLocalizedConfig {
  const path = `configs.${locale}`;
  validateAllowedKeys(fileName, path, value, LOCALIZED_CONFIG_KEYS);

  for (const key of LOCALIZED_REQUIRED_STRING_KEYS) {
    validatePublicString(fileName, `${path}.${key}`, value[key]);
  }
  if (!Array.isArray(value.links)) {
    validationError(fileName, `field "${path}.links" must be an array`);
  }
  value.links.forEach((link, index) => {
    if (!isObjectRecord(link)) {
      validationError(
        fileName,
        `field "${path}.links[${index}]" must be an object`
      );
    }
    validateAllowedKeys(fileName, `${path}.links[${index}]`, link, LINK_KEYS);
    validatePublicString(fileName, `${path}.links[${index}].name`, link.name);
    validatePublicString(fileName, `${path}.links[${index}].url`, link.url);
  });
}

function validateFiniteNumbers(fileName: string, value: unknown): void {
  const pending: Array<{ path: string; value: unknown }> = [
    { path: "$", value },
  ];

  while (pending.length > 0) {
    const current = pending.pop();
    if (!current) break;

    if (typeof current.value === "number") {
      if (!Number.isFinite(current.value)) {
        validationError(
          fileName,
          `field "${current.path}" must contain a finite JSON number`
        );
      }
      continue;
    }

    if (Array.isArray(current.value)) {
      current.value.forEach((item, index) => {
        pending.push({ path: `${current.path}[${index}]`, value: item });
      });
      continue;
    }

    if (isObjectRecord(current.value)) {
      for (const [key, child] of Object.entries(current.value)) {
        pending.push({ path: `${current.path}.${key}`, value: child });
      }
    }
  }
}

function parseStaticDomainConfig(
  fileName: string,
  source: string
): StaticDomainConfig {
  let raw: unknown;
  try {
    raw = JSON.parse(source) as unknown;
  } catch (error) {
    const detail = error instanceof Error ? error.message : "invalid JSON";
    return validationError(fileName, `cannot parse JSON (${detail})`);
  }

  if (!isObjectRecord(raw)) {
    return validationError(fileName, "top-level value must be an object");
  }
  validateFiniteNumbers(fileName, raw);
  validateAllowedKeys(fileName, "$", raw, TOP_LEVEL_KEYS);

  const configKey = basename(fileName, extname(fileName));
  if (typeof raw.name !== "string") {
    return validationError(fileName, 'field "name" must be a string');
  }
  if (raw.name !== configKey) {
    return validationError(
      fileName,
      `filename key "${configKey}" must exactly match config.name "${raw.name}"`
    );
  }
  if (raw.name.length > 253 || !DOMAIN_CONFIG_KEY_PATTERN.test(raw.name)) {
    return validationError(
      fileName,
      'field "name" must be a lowercase domain configuration key'
    );
  }
  if ("homepage" in raw) {
    validatePublicString(fileName, "homepage", raw.homepage);
  }
  if (!isObjectRecord(raw.default_config)) {
    return validationError(
      fileName,
      'field "default_config" must be an object'
    );
  }
  validateDefaultConfig(fileName, raw.default_config);
  if (!isObjectRecord(raw.configs)) {
    return validationError(fileName, 'field "configs" must be an object');
  }
  const validatedConfigs = new Map<string, StaticDomainLocalizedConfig>();
  for (const [locale, localizedConfig] of Object.entries(raw.configs)) {
    if (!SUPPORTED_LOCALE_SET.has(locale)) {
      return validationError(
        fileName,
        `field "configs.${locale}" uses an unsupported locale`
      );
    }
    if (!isObjectRecord(localizedConfig)) {
      return validationError(
        fileName,
        `field "configs.${locale}" must be an object`
      );
    }
    validateLocalizedConfig(fileName, locale, localizedConfig);
    validatedConfigs.set(locale, localizedConfig);
  }

  const defaultLocale = raw.default_config.lang ?? DEFAULT_LOCALE;
  if (!validatedConfigs.has(defaultLocale)) {
    return validationError(
      fileName,
      `field "configs.${defaultLocale}" must provide the default language configuration`
    );
  }

  const configs: Record<string, StaticDomainLocalizedConfig> = {};
  for (const locale of SUPPORTED_LOCALES) {
    const localizedConfig = validatedConfigs.get(locale);
    if (!localizedConfig) continue;

    configs[locale] = {
      title: localizedConfig.title,
      description: localizedConfig.description,
      keywords: localizedConfig.keywords,
      author: localizedConfig.author,
      links: localizedConfig.links.map((link) => ({
        name: link.name,
        url: link.url,
      })),
    };
  }

  return {
    name: raw.name,
    ...(typeof raw.homepage === "string" ? { homepage: raw.homepage } : {}),
    default_config: canonicalizeDefaultConfig(raw.default_config),
    configs,
  };
}

/** Pure, deterministic manifest builder used by both Vite hooks and tests. */
export function createDomainManifest(
  files: readonly DomainConfigSourceFile[]
): DomainManifest {
  const domainFiles = files.filter(({ fileName }) => {
    const name = basename(fileName);
    return name !== "manifest.json" && extname(name) === ".json";
  });
  if (domainFiles.length === 0) {
    throw new Error("[domain-manifest] no domain JSON files found");
  }
  if (domainFiles.length > DOMAIN_MANIFEST_MAX_DOMAINS) {
    throw new Error(
      `[domain-manifest] at most ${DOMAIN_MANIFEST_MAX_DOMAINS} domain JSON files are allowed`
    );
  }

  const configKeys = new Set<string>();
  const domains = domainFiles.map(({ fileName, source }) => {
    const config = parseStaticDomainConfig(fileName, source);
    if (configKeys.has(config.name)) {
      return validationError(fileName, `duplicate config key "${config.name}"`);
    }
    configKeys.add(config.name);

    return {
      configKey: config.name,
      config,
    } satisfies DomainManifestEntry;
  });

  domains.sort((left, right) =>
    left.configKey < right.configKey
      ? -1
      : left.configKey > right.configKey
        ? 1
        : 0
  );
  return { schemaVersion: 2, domains };
}

export function readDomainManifest(root: string): DomainManifest {
  const directory = resolve(root, "public/config/domains");
  const files = readdirSync(directory, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() &&
        entry.name !== "manifest.json" &&
        extname(entry.name) === ".json"
    )
    .map((entry) => ({
      fileName: entry.name,
      source: readFileSync(resolve(directory, entry.name), "utf8"),
    }));

  return createDomainManifest(files);
}

export function serializeDomainManifest(manifest: DomainManifest): string {
  const serialized = `${JSON.stringify(manifest, null, 2)}\n`;
  const bytes = Buffer.byteLength(serialized, "utf8");
  if (bytes > DOMAIN_MANIFEST_MAX_BYTES) {
    throw new Error(
      `[domain-manifest] serialized manifest is ${bytes} bytes; maximum is ${DOMAIN_MANIFEST_MAX_BYTES}`
    );
  }
  return serialized;
}

/** Stable public representation used by /white-label in development. */
export function serializeWhiteLabelConfig(config: StaticDomainConfig): string {
  return `${JSON.stringify(config, null, 2)}\n`;
}

function normalizeRequestHostname(host: string | undefined): string {
  if (!host) return "";

  try {
    return new URL(`http://${host.trim()}`).hostname
      .toLowerCase()
      .replace(/\.$/, "");
  } catch {
    return "";
  }
}

/**
 * Resolves the complete request host first, then successively broader checked-in
 * parent domains. For example, d.dev.xrugc.com tries d.dev.xrugc.com,
 * dev.xrugc.com, xrugc.com, and finally default.
 */
export function resolveWhiteLabelConfig(
  manifest: DomainManifest,
  requestHost: string | undefined
): StaticDomainConfig | undefined {
  const hostname = normalizeRequestHostname(requestHost);
  const candidates = manifest.domains
    .filter(
      ({ configKey }) =>
        configKey !== "default" &&
        (hostname === configKey || hostname.endsWith(`.${configKey}`))
    )
    .sort((left, right) => right.configKey.length - left.configKey.length);

  return (
    candidates[0]?.config ??
    manifest.domains.find(({ configKey }) => configKey === "default")?.config
  );
}

/** Nginx hostnames maps use the same exact-host then longest-parent rule. */
export function serializeWhiteLabelNginxMap(manifest: DomainManifest): string {
  if (!manifest.domains.some(({ configKey }) => configKey === "default")) {
    throw new Error(
      '[domain-manifest] white-label endpoint requires "default.json"'
    );
  }

  const mappings = manifest.domains
    .filter(({ configKey }) => configKey !== "default")
    .map(
      ({ configKey }) => `    .${configKey} /config/domains/${configKey}.json;`
    );

  return [
    "# Generated by vite-plugin-domain-manifest. Do not edit.",
    "map $host $white_label_config_uri {",
    "    hostnames;",
    "    default /config/domains/default.json;",
    ...mappings,
    "}",
    "",
  ].join("\n");
}

export function domainManifestJson(): Plugin {
  let root = process.cwd();
  const read = () => readDomainManifest(root);
  const render = () => serializeDomainManifest(read());

  return {
    name: "vite-plugin-domain-manifest",

    configResolved(config) {
      root = config.root;
    },

    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        let pathname: string;
        try {
          pathname = new URL(request.url || "/", "http://vite.local").pathname;
        } catch {
          next();
          return;
        }
        const isManifest = pathname === DOMAIN_MANIFEST_PUBLIC_PATH;
        const isWhiteLabel = WHITE_LABEL_PUBLIC_PATHS.has(pathname);
        if (!isManifest && !isWhiteLabel) {
          next();
          return;
        }

        try {
          let body: string;
          if (isManifest) {
            body = render();
          } else {
            const config = resolveWhiteLabelConfig(
              read(),
              request.headers.host
            );
            if (!config) {
              throw new Error(
                '[domain-manifest] white-label endpoint requires "default.json"'
              );
            }
            body = serializeWhiteLabelConfig(config);
          }
          response.statusCode = 200;
          response.setHeader("Content-Type", "application/json; charset=utf-8");
          response.setHeader("Cache-Control", "no-store");
          if (isWhiteLabel) {
            response.setHeader("Access-Control-Allow-Origin", "*");
            response.setHeader("X-Content-Type-Options", "nosniff");
          }
          response.end(body);
        } catch (error) {
          const message =
            error instanceof Error ? error.message : "unknown manifest error";
          server.config.logger.error(message);
          response.statusCode = 500;
          response.setHeader("Content-Type", "application/json; charset=utf-8");
          response.setHeader("Cache-Control", "no-store");
          response.end(
            JSON.stringify({ error: "Domain manifest generation failed" })
          );
        }
      });
    },

    generateBundle() {
      const manifest = read();
      this.emitFile({
        type: "asset",
        fileName: DOMAIN_MANIFEST_FILE_NAME,
        source: serializeDomainManifest(manifest),
      });
      this.emitFile({
        type: "asset",
        fileName: WHITE_LABEL_NGINX_MAP_FILE_NAME,
        source: serializeWhiteLabelNginxMap(manifest),
      });
    },
  };
}
