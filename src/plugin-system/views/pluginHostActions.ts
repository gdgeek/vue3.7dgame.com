import type { LocationQueryRaw } from "vue-router";
import { normalizePluginUrlParam } from "@/plugin-system/utils/pluginUrl";

export type PluginHostAction =
  | {
      type: "navigate-host";
      path: string;
      query: LocationQueryRaw;
    }
  | {
      type: "sync-plugin-url";
      pluginUrl: string;
    }
  | {
      type: "refresh-registry";
    }
  | null;

function toQueryRecord(value: unknown): LocationQueryRaw {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  const query: LocationQueryRaw = {};

  Object.entries(value as Record<string, unknown>).forEach(([key, item]) => {
    if (["__proto__", "prototype", "constructor"].includes(key)) return;
    if (Array.isArray(item)) {
      query[key] = item.map((entry) => String(entry));
      return;
    }
    if (item == null) {
      query[key] = item;
      return;
    }
    query[key] = String(item);
  });

  return query;
}

export function resolvePluginHostAction(
  payload: Record<string, unknown>
): PluginHostAction {
  const event = typeof payload.event === "string" ? payload.event : "";

  if (event === "plugin-registry-changed") {
    return { type: "refresh-registry" };
  }

  if (event === "plugin-url-changed") {
    const pluginUrl = normalizePluginUrlParam(payload.pluginUrl);
    return pluginUrl ? { type: "sync-plugin-url", pluginUrl } : null;
  }

  if (event !== "navigate-host") {
    return null;
  }

  const path = typeof payload.path === "string" ? payload.path : "";
  if (
    !path.startsWith("/") ||
    path.startsWith("//") ||
    path.includes("\\") ||
    /\s/.test(path)
  ) {
    return null;
  }

  return {
    type: "navigate-host",
    path,
    query: toQueryRecord(payload.query),
  };
}
