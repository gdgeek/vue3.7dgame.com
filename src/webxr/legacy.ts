import {
  isRecord,
  normalizeUnityPreviewData,
} from "@/utils/unityPreviewPayload";

function reference(value: unknown) {
  if (
    typeof value !== "number" &&
    !(typeof value === "string" && /^[1-9]\d*$/.test(value))
  )
    return;
  const id = Number(value);
  if (Number.isSafeInteger(id) && id > 0) return id;
}

// Only the historical Meta shape permits parameters.id to identify a definition.
// A modern Module can have an unrelated id, including on a saved empty scene.
export function normalizeLegacyScene(value: unknown) {
  const data = normalizeUnityPreviewData(value);
  const ids = new Set<number>();
  let converted = 0;
  if (isRecord(data)) {
    const tree = data.children ?? data.chieldren;
    if (isRecord(tree)) {
      const legacyList = tree.modules == null;
      const source = legacyList ? tree.metas : tree.modules;
      if (Array.isArray(source)) {
        const modules = source.map((item) => {
          if (!isRecord(item) || !isRecord(item.parameters)) return item;
          const p = item.parameters;
          const old = String(item.type).toLowerCase() === "meta";
          if (!legacyList && (!old || p.meta_id != null)) return item;
          const id = reference(
            p.meta_id ?? p.id ?? (isRecord(p.meta) ? p.meta.id : undefined)
          );
          if (!id) return item;
          converted++;
          ids.add(id);
          return { ...item, type: "Module", parameters: { ...p, meta_id: id } };
        });
        data.children = { ...tree, modules };
      }
    }
  }
  return { data, legacyIds: [...ids], converted };
}

const mrpp = "mrpp-1257979353.cos.ap-chengdu.myqcloud.com";
const historical =
  "https://4mr-store-1251022382.cos.ap-nanjing.myqcloud.com/polygen/";
const cdn = "https://data.7dgame.com/polygen/";

// Operate only on preview copies. Never widen the runtime origin allowlist or
// change signed links. The old COS object key must match the file fingerprint.
export function normalizeLegacyResources(resources: unknown[]) {
  let count = 0;
  for (const resource of resources) {
    if (!isRecord(resource) || !isRecord(resource.file)) continue;
    const file = resource.file;
    if (
      file.signed ||
      typeof file.md5 !== "string" ||
      !/^[a-f0-9]{32}$/i.test(file.md5) ||
      typeof file.url !== "string"
    )
      continue;
    const hash = file.md5.toLowerCase();
    const key = hash + ".glb";
    if (resource.type === "polygen" && file.url === historical + key) {
      file.url = cdn + key;
      file.webxrLegacyMd5 = hash;
      count++;
    } else if (
      (file.url === "http://" + mrpp + "/" + key &&
        resource.type === "polygen") ||
      (file.url === "http://" + mrpp + "/" + hash + ".jpg" &&
        resource.type === "picture")
    ) {
      file.url = "https:" + file.url.slice(5);
      count++;
    }
  }
  return count;
}

// Recheck the CDN object itself before handing it to the GLB decoder. The
// original fingerprint is used for file equality, never for authentication.
export async function readMigratedGlb(
  url: string,
  hash: unknown,
  signal: AbortSignal
) {
  if (
    typeof hash !== "string" ||
    !/^[a-f0-9]{32}$/.test(hash) ||
    url !== cdn + hash + ".glb"
  )
    throw Error("旧模型路径与文件指纹不一致");
  const response = await fetch(url, {
    signal,
    credentials: "omit",
    redirect: "error",
  });
  if (!response.ok) throw Error("找不到旧模型的 HTTPS 副本");
  const bytes = await response.arrayBuffer();
  const { default: SparkMD5 } = await import("spark-md5");
  signal.throwIfAborted();
  if (SparkMD5.ArrayBuffer.hash(bytes) !== hash)
    throw Error("旧模型文件指纹不一致");
  return bytes;
}
