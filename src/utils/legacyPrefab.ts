export type LegacyPrefabSchema = {
  type: string;
  properties: Record<
    string,
    { type: string; title: string; [key: string]: unknown }
  >;
  required?: string[];
  [key: string]: unknown;
};

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const isLegacyPrefabFlag = (value: unknown) =>
  value === 1 || value === "1";

export function parseLegacyPrefabParameters(
  value: unknown
): Record<string, unknown> {
  const parsed =
    typeof value === "string" ? JSON.parse(value || "{}") : (value ?? {});
  if (!record(parsed)) throw new Error("旧版预制体参数必须是 JSON 对象");
  return structuredClone(parsed);
}

/** Schema lives in info; data contains the model and must never be used as a form schema. */
export function legacyPrefabForm(info: unknown, parameters: unknown) {
  const data = parseLegacyPrefabParameters(parameters);
  const parsed = typeof info === "string" ? JSON.parse(info) : info;
  if (
    !record(parsed) ||
    parsed.type !== "object" ||
    !record(parsed.properties)
  ) {
    throw new Error("旧版预制体缺少有效的参数模板，原参数未修改");
  }
  const schema = structuredClone(parsed) as LegacyPrefabSchema;
  if (
    schema.required !== undefined &&
    (!Array.isArray(schema.required) ||
      !schema.required.every((key) => typeof key === "string"))
  ) {
    throw new Error("旧版预制体参数模板的 required 必须是字段名列表");
  }
  // Some legacy templates declare required fields without defining them. Expose
  // those fields locally rather than deleting requirements or modifying shared info.
  for (const key of schema.required ?? []) {
    if (Object.hasOwn(schema.properties, key)) continue;
    const value = data[key];
    const type =
      typeof value === "number" || typeof value === "boolean"
        ? typeof value
        : "string";
    Object.defineProperty(schema.properties, key, {
      value: { type, title: key },
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  return { schema, data };
}
