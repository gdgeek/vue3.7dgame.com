import { gzipSync } from "node:zlib";
import type { Plugin } from "vite";

interface Chunk {
  code: string;
  fileName: string;
  imports: string[];
  isEntry: boolean;
  facadeModuleId?: string | null;
  moduleIds: string[];
}

const routes = [
  ["entry", "", 400],
  ["home", "views/home/index.vue", 525],
  ["scenes", "views/meta-verse/index.vue", 600],
  ["entities", "views/meta/list.vue", 560],
  ["pictures", "views/picture/index.vue", 560],
] as const;

/** 独立冷启动估算，只沿 JS 静态依赖遍历，同一文件在一条路径内只计一次。 */
export function measureStartup(chunks: Chunk[]) {
  const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
  const sizes = new Map<string, number>();
  // WebXR is a separate document. Count its imports only for that window,
  // unless a static dependency of the workbench actually references them.
  const preview = chunks.filter(
    (chunk) =>
      chunk.isEntry &&
      /(?:^|[\\/])webxr\.html$/.test(chunk.facadeModuleId ?? "")
  );
  const entries = chunks.filter(
    (chunk) => chunk.isEntry && !preview.includes(chunk)
  );
  if (!entries.length) throw new Error("No entry chunk");
  const findModule = (suffix: string) => {
    const chunk = chunks.find((item) =>
      item.moduleIds.some((id) =>
        id.replaceAll("\\", "/").endsWith("/src/" + suffix)
      )
    );
    if (!chunk) throw new Error("Missing route module " + suffix);
    return chunk;
  };
  const layout = findModule("layout/index.vue");
  const measure = (name: string, initial: Chunk[], limit: number) => {
    const files = new Set(initial);
    let bytes = 0;
    for (const chunk of files) {
      for (const file of chunk.imports) {
        const dependency = byName.get(file);
        if (dependency) files.add(dependency);
      }
      if (!sizes.has(chunk.fileName)) {
        sizes.set(chunk.fileName, gzipSync(chunk.code).byteLength);
      }
      bytes += sizes.get(chunk.fileName)!;
    }
    return { name, files: files.size, bytes, limit: limit * 1024 };
  };
  const results = routes.map(([name, path, limit]) =>
    measure(
      name,
      path ? [...entries, layout, findModule(path)] : entries,
      limit
    )
  );
  if (preview.length) results.push(measure("webxr", preview, routes[0][2]));
  return results;
}

export function startupBudget(): Plugin {
  return {
    name: "startup-budget",
    apply: "build",
    enforce: "post",
    generateBundle: {
      order: "post",
      handler(_, bundle) {
        const strict = process.env.BUNDLE_BUDGET === "strict";
        const report = (message: string) => {
          if (strict) this.error(message);
          else this.warn(message);
        };
        try {
          const chunks = Object.values(bundle).filter(
            (file) => file.type === "chunk"
          );
          const results = measureStartup(chunks);
          for (const { name, bytes, files, limit } of results) {
            const summary = `[startup] ${name}: ${bytes} B gzip in ${files} JS files (limit ${limit} B)`;
            if (bytes > limit) report(summary);
            else this.info(summary);
          }
        } catch (error) {
          report(
            error instanceof Error ? error.message : "Cannot measure startup"
          );
        }
      },
    },
  };
}
