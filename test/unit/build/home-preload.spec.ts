import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { homePreload } from "../../../build/vite-plugin-home-preload";

const html =
  '<html><head><meta http-equiv="Content-Security-Policy" content="upgrade-insecure-requests"><script src="/__env.js"></script><link rel="stylesheet" href="/css/shared.123.css"><script type="module" src="/js/index.123.js"></script></head><body></body></html>';
function chunk(name: string, id: string, css: string[] = []) {
  return {
    type: "chunk",
    fileName: "js/" + name + ".123.js",
    moduleIds: [id],
    viteMetadata: { importedCss: new Set(css) },
  };
}
const bundle = {
  layout: chunk("layout", "/project/src/layout/index.vue", [
    "css/layout.123.css",
    "css/shared.123.css",
  ]),
  structure: chunk("structure", "D:\\web\\src\\layout\\structure\\index.vue", [
    "css/layout.123.css",
  ]),
  home: chunk("home", "/project/src/views/home/index.vue", [
    "css/home.123.css",
  ]),
  editor: chunk("editor", "/project/src/views/editor/index.vue", [
    "css/editor.123.css",
  ]),
  other: chunk("other", "/project/src/views/home/index.vue?vue&type=style"),
};

async function transform(path = "/index.html", files: object = bundle) {
  const plugin = homePreload();
  expect(plugin.apply).toBe("build");
  const hook = plugin.transformIndexHtml;
  if (!hook || typeof hook === "function" || !("handler" in hook))
    throw new Error("missing post hook");
  expect(hook.order).toBe("post");
  const result = await hook.handler(html, { path, bundle: files } as never);
  if (typeof result !== "string") throw new Error("missing HTML");
  return result;
}

function hints(page: string, pathname: string) {
  const script = page.match(/<script data-home-preload>([\s\S]*?)<\/script>/);
  if (!script) throw new Error("missing hints");
  const head = document.createElement("head");
  runInNewContext(script[1], {
    location: { pathname },
    document: { head, createElement: document.createElement.bind(document) },
  });
  expect(head.querySelector(":not(link)")).toBeNull();
  return [...head.querySelectorAll("link")].map((link) => [
    link.rel,
    link.as || "",
    link.getAttribute("href"),
    link.crossOrigin,
  ]);
}

describe("home route preload", () => {
  it("hints only at matched route modules and their styles without applying styles or executing modules", async () => {
    const page = await transform();
    expect(
      page.replace(/<script data-home-preload>[\s\S]*?<\/script>\n/, "")
    ).toBe(html);
    expect(page.indexOf("data-home-preload")).toBeGreaterThan(
      page.indexOf("Content-Security-Policy")
    );
    expect(page.indexOf("data-home-preload")).toBeLessThan(
      page.indexOf("/__env.js")
    );
    expect(hints(page, "/home/index")).toEqual([
      ["modulepreload", "", "/js/layout.123.js", ""],
      ["preload", "style", "/css/layout.123.css", ""],
      ["modulepreload", "", "/js/structure.123.js", ""],
      ["modulepreload", "", "/js/home.123.js", ""],
      ["preload", "style", "/css/home.123.css", ""],
    ]);
  });

  it("leaves other routes and other entry documents untouched", async () => {
    const page = await transform();
    for (const path of [
      "/",
      "/home",
      "/home/index/",
      "/web/index",
      "/site/login",
      "/editor",
    ]) {
      expect(hints(page, path)).toEqual([]);
    }
    expect(await transform("/webxr.html")).toBe(html);
    expect(await transform("/index.html", {})).toBe(html);
  });

  it("ignores existing entry URLs and unsafe output names", async () => {
    expect(
      await transform("/index.html", {
        entry: chunk("index", "/project/src/views/home/index.vue"),
        hostile: chunk("</script>", "/project/src/layout/index.vue", [
          "//other.site/file.css",
          "css/../../file.css",
        ]),
      })
    ).toBe(html);
  });
});
