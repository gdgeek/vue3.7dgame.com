import { Group } from "three";
import {
  isRecord,
  normalizeUnityPreviewData,
} from "@/utils/unityPreviewPayload";
import { bindPrefabEffect, candy } from "./prefab";
import type { Point } from "./scene";

type Row = Record<string, unknown>;
type ModelPrefab = {
  type: "star" | "candy" | "unavailable";
  uuid: string;
  recovered: boolean;
};
const object = (v: unknown): v is Row => isRecord(v) && !Array.isArray(v);
const text = (v: unknown) => (typeof v === "string" ? v : "");

// Legacy modules sometimes saved "{}" instead of the properties specified by
// the platform's prefab form. Require an unambiguous value and default on
// that same meta. Titles, IDs and FlyTo/Appear inputs can be shared by
// different factories and must never select one.
function template(raw: unknown) {
  const schema = normalizeUnityPreviewData(raw);
  if (!object(schema) || schema.type !== "object" || !object(schema.properties))
    return;
  const { type, uuid } = schema.properties;
  if (!object(type) || type.type !== "string" || type.value !== type.default)
    return;
  const key = text(type.value).toLowerCase();
  if (!key) return;
  return {
    type: key,
    uuid: object(uuid) && uuid.type === "string" ? text(uuid.default) : "",
  };
}

export function resolveModelPrefab(
  meta: Row,
  parameters: Row,
  report: (message: string) => void
): ModelPrefab | undefined {
  const flag = Number(meta.prefab ?? meta.prefabs);
  if (!Number.isFinite(flag) || flag === 0) return;
  // ProgrammeLoader.ReadModel / ModelFactories.create use the per-instance
  // parameters.data. Never mask invalid JSON or an unsupported explicit type.
  const data = normalizeUnityPreviewData(parameters.data ?? {});
  const defaults = template(meta.info);
  if (object(data)) {
    const recovered = !Object.hasOwn(data, "type");
    const type = recovered ? defaults?.type : text(data.type).toLowerCase();
    if (type === "star" || type === "candy") {
      const uuid =
        text(data.uuid) || (defaults?.type === type ? defaults.uuid : "");
      // A Star has no visual and can consume inputs at the outer handler.
      // A Candy's selectable item requires its own unambiguous handler.
      if (type === "star" || (uuid.trim() && uuid !== text(meta.uuid)))
        return { type, uuid, recovered };
    }
  }
  report("需要 Unity 预制体 " + String(meta.title ?? meta.id ?? ""));
  return { type: "unavailable", uuid: "", recovered: false };
}

// Foundation d5c73d09 Common.unity linked the Candy ModelObject before
// Candy moved to Phototype. Its CandyItem uses the same four meshes, order,
// rotation and clips as the current prefab. The original model always uses
// ±0.2 m per axis, independently of any Phototype settings.
export async function attachModelCandy(
  point: Point,
  report: (message: string) => void,
  signal: AbortSignal,
  resources?: ReadonlyMap<string, Blob>
): Promise<void> {
  signal.throwIfAborted();
  const item = new Group();
  item.name = "CandyItem";
  const effect = await candy(
    point,
    item,
    { range_x: 0.2, range_y: 0.2, range_z: 0.2, rotate_speed: 1 },
    signal,
    resources,
    report
  );
  signal.throwIfAborted();
  bindPrefabEffect(point, item, effect);
  report("近似还原 Unity 预制体 Candy，按旧版工厂模拟触碰与重生。");
}
