import { describe, expect, it } from "vitest";
import {
  decodeScriptDraft,
  encodeScriptDraft,
} from "@/utils/scriptDraftStorage";

describe("script draft storage", () => {
  it("reads existing JSON and leaves small drafts unchanged", () => {
    const raw = JSON.stringify([{ script: "显示模型" }]);
    expect(decodeScriptDraft(raw)).toBe(raw);
    expect(encodeScriptDraft(raw)).toBe(raw);
  });

  it("preserves every version of a large multilingual history", () => {
    const raw = JSON.stringify(
      Array.from({ length: 8 }, (_, version) => ({
        version,
        script: "显示模型 🌊 block".repeat(1200),
      }))
    );
    const encoded = encodeScriptDraft(raw);
    expect(encoded.length).toBeLessThan(raw.length);
    expect(decodeScriptDraft(encoded)).toBe(raw);
    expect(decodeScriptDraft(raw)).toBe(raw);
  });
});
