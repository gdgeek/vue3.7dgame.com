import { describe, expect, it } from "vitest";
import { gzipSync } from "node:zlib";
import { measureStartup } from "../../../build/vite-plugin-startup-budget";

const chunk = (
  fileName: string,
  imports: string[] = [],
  ...modules: string[]
) => ({
  code: fileName,
  fileName,
  imports,
  isEntry: fileName === "main",
  moduleIds: modules.map((path) => "/workspace/src/" + path),
});
const chunks = [
  chunk("main", ["shared"]),
  chunk("shared", ["main"]),
  chunk("layout", ["shared"], "layout/index.vue"),
  chunk("home", ["shared"], "views/home/index.vue"),
  chunk(
    "combined",
    ["shared"],
    "views/meta-verse/index.vue",
    "views/meta/list.vue"
  ),
  chunk("pictures", [], "views/picture/index.vue"),
  chunk("lazy-only"),
];
describe("startup budget", () => {
  it("deduplicates shared imports and cycles, skipping deferred features", () => {
    const stats = measureStartup(chunks);
    expect(stats[0]).toMatchObject({
      name: "entry",
      files: 2,
      bytes: gzipSync("main").length + gzipSync("shared").length,
    });
    expect(stats.slice(1).map((item) => item.files)).toEqual([4, 4, 4, 4]);
    expect(stats[2].bytes).toBe(stats[3].bytes);
    expect(stats.every((item) => item.bytes < item.limit)).toBe(true);
  });
  it("does not report misleading savings if a view or entry moves", () => {
    expect(() => measureStartup(chunks.slice(1))).toThrow("No entry");
    expect(() =>
      measureStartup(chunks.filter((c) => c.fileName !== "home"))
    ).toThrow("views/home/index.vue");
  });
});
