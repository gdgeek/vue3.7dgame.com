import { describe, expect, it } from "vitest";
import { isLegacyPrefabFlag, legacyPrefabForm } from "@/utils/legacyPrefab";

describe("legacy prefab compatibility", () => {
  it("uses info, tolerates string/object storage, and keeps unknown instance fields", () => {
    const info = {
      type: "object",
      properties: { type: { type: "string", title: "类型" } },
      required: ["type", "name"],
    };
    const parameters = { type: "star", name: "normal", legacy: { score: 7 } };
    const form = legacyPrefabForm(
      JSON.stringify(info),
      JSON.stringify(parameters)
    );
    expect(form.data).toEqual(parameters);
    expect(form.schema.properties.name).toEqual({
      type: "string",
      title: "name",
    });
    form.data.legacy = null;
    expect(parameters.legacy.score).toBe(7);
    expect(info.properties).not.toHaveProperty("name");
    expect(legacyPrefabForm(info, parameters).schema).toEqual(form.schema);
  });

  it("fails closed on damaged parameters and model trees used as schema", () => {
    const schema = { type: "object", properties: {} };
    expect(() => legacyPrefabForm(schema, "{broken")).toThrow();
    expect(() => legacyPrefabForm(schema, "[]")).toThrow();
    expect(() =>
      legacyPrefabForm({ type: "MetaRoot", children: {} }, "{}")
    ).toThrow();
    expect(() =>
      legacyPrefabForm({ ...schema, required: "name" }, "{}")
    ).toThrow();
  });

  it("does not classify ordinary/new content as legacy by truthiness", () => {
    expect([1, "1"].every(isLegacyPrefabFlag)).toBe(true);
    expect([0, "0", true, undefined, "prefab"].some(isLegacyPrefabFlag)).toBe(
      false
    );
  });
});
