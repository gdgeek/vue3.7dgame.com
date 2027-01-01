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
  it.each(["/work/webxr.html", "C:\\work\\webxr.html"])(
    "measures a separate WebXR entry and keeps the workbench budget intact (%s)",
    (facadeModuleId) => {
      const popup = {
        ...chunk("popup", ["renderer"]),
        facadeModuleId,
        isEntry: true,
      };
      const renderer = chunk("renderer", ["math"]);
      const math = chunk("math");
      const extra = [popup, renderer, math];
      const stats = measureStartup([...chunks, ...extra]);
      expect(stats.slice(0, -1)).toEqual(measureStartup(chunks));
      expect(stats.at(-1)).toEqual({
        name: "webxr",
        files: 3,
        bytes: extra.reduce((sum, item) => sum + gzipSync(item.code).length, 0),
        limit: stats[0].limit,
      });
      // Loading preview code from the app must still count against its budget.
      const coupled = { ...chunks[0], imports: ["shared", "renderer"] };
      expect(
        measureStartup([coupled, ...chunks.slice(1), ...extra])[0].files
      ).toBe(4);
      expect(() => measureStartup([...chunks.slice(1), ...extra])).toThrow(
        "No entry"
      );
    }
  );

  it("does not report misleading savings if a view or entry moves", () => {
    expect(() => measureStartup(chunks.slice(1))).toThrow("No entry");
    expect(() =>
      measureStartup(chunks.filter((c) => c.fileName !== "home"))
    ).toThrow("views/home/index.vue");
  });
});
