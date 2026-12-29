import { createLogger } from "@/utils/logger";

import type { PluginManifest, ValidationResult } from "@/plugin-system/types";

const logger = createLogger("PluginRegistry");

// Manifest values come from JSON. Object key order may differ between
// catalog replicas. Array order, omitted fields and all values still matter.
export function sameManifest(left: PluginManifest, right: PluginManifest) {
  const pending: [unknown, unknown][] = [[left, right]];
  while (pending.length) {
    const [a, b] = pending.pop()!;
    if (a === b) continue;
    if (
      !a ||
      !b ||
      typeof a !== "object" ||
      typeof b !== "object" ||
      Array.isArray(a) !== Array.isArray(b)
    )
      return false;
    const keys = Object.keys(a);
    if (keys.length !== Object.keys(b).length) return false;
    for (const key of keys) {
      if (!Object.hasOwn(b, key)) return false;
      pending.push([Reflect.get(a, key), Reflect.get(b, key)]);
    }
  }
  return true;
}

/** 插件清单必需字段及其期望类型 */
const REQUIRED_FIELDS: ReadonlyArray<{
  key: keyof PluginManifest;
  type: string;
}> = [
  { key: "id", type: "string" },
  { key: "name", type: "string" },
  { key: "url", type: "string" },
  { key: "allowedOrigin", type: "string" },
  { key: "version", type: "string" },
  { key: "group", type: "string" },
  { key: "icon", type: "string" },
  { key: "description", type: "string" },
  { key: "enabled", type: "boolean" },
  { key: "order", type: "number" },
];

export function pluginOrigin(value: string): string | null {
  try {
    if (typeof value !== "string") return null;
    const parsed = new URL(value);
    if (
      !["http:", "https:"].includes(parsed.protocol) ||
      parsed.username ||
      parsed.password
    )
      return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function validatePluginManifest(
  manifest: PluginManifest
): ValidationResult {
  const errors: string[] = [];

  for (const { key, type } of REQUIRED_FIELDS) {
    const value = manifest[key];

    if (value === undefined || value === null) {
      errors.push(`Missing required field: "${key}"`);
    } else if (typeof value !== type) {
      errors.push(
        `Field "${key}" must be of type "${type}", got "${typeof value}"`
      );
    } else if (type === "string" && (value as string).trim() === "") {
      errors.push(`Field "${key}" must not be empty`);
    }
  }

  // IDs are used as route segments and as keys in the permission store.
  if (
    typeof manifest.id === "string" &&
    (/[\s/\\?#%]/u.test(manifest.id) ||
      manifest.id === "." ||
      manifest.id === ".." ||
      Object.hasOwn(Object.prototype, manifest.id))
  ) {
    errors.push('Field "id" must be a usable route segment');
  }
  if (
    manifest.accessScope !== undefined &&
    !["auth-only", "manager-only", "admin-only", "root-only"].includes(
      manifest.accessScope
    )
  ) {
    errors.push("Unsupported plugin access scope");
  }
  if (manifest.allowedHostOrigins !== undefined) {
    if (!Array.isArray(manifest.allowedHostOrigins)) {
      errors.push('Field "allowedHostOrigins" must be an array');
    } else {
      manifest.allowedHostOrigins.forEach((origin, index) => {
        if (typeof origin !== "string" || origin.trim() === "") {
          errors.push(
            `Field "allowedHostOrigins[${index}]" must be a non-empty string`
          );
        } else if (pluginOrigin(origin) !== origin) {
          errors.push(
            `Field "allowedHostOrigins[${index}]" must be an exact HTTP(S) origin`
          );
        }
      });
    }
  }

  if (
    typeof manifest.allowedOrigin === "string" &&
    manifest.allowedOrigin.trim() !== "" &&
    pluginOrigin(manifest.allowedOrigin) !== manifest.allowedOrigin
  ) {
    errors.push('Field "allowedOrigin" must be an exact HTTP(S) origin');
  }
  if (
    typeof manifest.url === "string" &&
    manifest.url.trim() &&
    pluginOrigin(manifest.url) !== manifest.allowedOrigin
  ) {
    errors.push('Field "url" must match the registered HTTP(S) origin');
  }

  return { valid: errors.length === 0, errors };
}

/**
 * 插件元数据注册表
 *
 * 存储和查询已注册插件的元数据，数据来源于 plugins.json 配置。
 * 注册前会验证清单格式，无效清单将被拒绝。
 */
export class PluginRegistry {
  private plugins: Map<string, PluginManifest> = new Map();

  /** 注册插件（验证清单后存入注册表） */
  register(config: PluginManifest): void {
    const result = this.validateManifest(config);
    if (!result.valid) {
      const errorMsg = `Invalid manifest for plugin "${config.id ?? "unknown"}": ${result.errors.join("; ")}`;
      logger.error(errorMsg);
      throw new Error(errorMsg);
    }

    this.plugins.set(config.id, config);
    logger.info(`Plugin registered: ${config.id} (${config.name})`);
  }

  /** 注销插件 */
  unregister(pluginId: string): void {
    const existed = this.plugins.delete(pluginId);
    if (existed) {
      logger.info(`Plugin unregistered: ${pluginId}`);
    } else {
      logger.warn(`Plugin not found for unregister: ${pluginId}`);
    }
  }

  /** 获取插件配置 */
  get(pluginId: string): PluginManifest | undefined {
    return this.plugins.get(pluginId);
  }

  /** 获取所有插件 */
  getAll(): PluginManifest[] {
    return Array.from(this.plugins.values());
  }

  /** 按分组查询 */
  getByGroup(group: string): PluginManifest[] {
    return this.getAll().filter((plugin) => plugin.group === group);
  }

  /** 验证清单格式 */
  validateManifest(manifest: PluginManifest): ValidationResult {
    return validatePluginManifest(manifest);
  }
}

export default PluginRegistry;
