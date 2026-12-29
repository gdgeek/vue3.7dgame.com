import type { ResourceInfo } from "@/api/v1/resources/model";
import {
  convertToLocalTime,
  formatFileSize,
  getResourceFormat,
} from "@/utils/utilityFunctions";

const positiveNumber = (value: unknown) => {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : undefined;
};

// Legacy uploads can have missing, malformed or partially populated info.
// Omit only the invalid fields, keeping the file itself usable.
export function parseResourceMetadata(raw?: string | null) {
  if (!raw) return;
  try {
    const info = JSON.parse(raw);
    if (!info || typeof info !== "object" || Array.isArray(info)) return;
    const x = positiveNumber(info.size?.x ?? info.size?.width ?? info.width);
    const y = positiveNumber(info.size?.y ?? info.size?.height ?? info.height);
    return {
      size: x && y ? { x, y } : undefined,
      length: positiveNumber(info.length),
      faces: positiveNumber(info.faces),
      vertices: positiveNumber(info.vertices),
      hasAnimations:
        (Array.isArray(info.anim) && info.anim.length > 0) ||
        (Array.isArray(info.animations) && info.animations.length > 0),
    };
  } catch {
    return;
  }
}

export const resourceSize = (bytes?: number) =>
  typeof bytes === "number" && Number.isFinite(bytes) && bytes >= 0
    ? formatFileSize(bytes)
    : "—";

export function resourceFileProperties(
  { file, created_at }: ResourceInfo,
  t: (key: string) => string,
  dateLabel = "ui.createdAt"
) {
  return [
    { label: t("ui.format"), value: getResourceFormat(file) },
    { label: t("ui.size"), value: resourceSize(file?.size) },
    {
      label: t(dateLabel),
      value:
        created_at && Number.isFinite(Date.parse(created_at))
          ? convertToLocalTime(created_at)
          : "—",
    },
  ];
}

export const formatItemDate = (date?: string) => {
  if (!date) return "—";
  const d = new Date(date);
  if (!Number.isFinite(d.getTime())) return "—";
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("/");
};
