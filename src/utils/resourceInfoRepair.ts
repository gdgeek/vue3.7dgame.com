type Info = Record<string, unknown>;

const knownTypes = new Set(["audio", "video", "picture", "polygen", "voxel"]);
const axes = ["x", "y", "z"];
const finite = (n: unknown): n is number =>
  typeof n === "number" && Number.isFinite(n);
const positive = (n: unknown) => finite(n) && n > 0;
const pixels = (n: unknown) =>
  finite(n) && Number.isInteger(n) && n > 0 && n <= 2147483647;
const record = (value: unknown): value is Info =>
  value !== null && typeof value === "object" && !Array.isArray(value);

function decode(raw: unknown): Info | null {
  if (typeof raw === "string" && raw.trim()) {
    try {
      raw = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (raw == null || raw === "" || (Array.isArray(raw) && !raw.length))
    return {};
  return record(raw) ? raw : null;
}

// Match Resource::initializationIssue, including the old unit-cube fallback.
export function needsResourceInfoRepair(type: string, info: unknown): boolean {
  type = type.trim().toLowerCase();
  if (!knownTypes.has(type)) return false;
  const data = decode(info);
  if (!data) return true;
  const { size, center } = data;
  if (type === "audio") return !positive(data.length);
  if (type === "picture" || type === "video") {
    return (
      !record(size) ||
      !pixels(size.x) ||
      !pixels(size.y) ||
      (type === "video" && !positive(data.length))
    );
  }
  if (!record(size) || !record(center)) return true;
  for (const axis of axes) {
    const dimension = size[axis];
    if (!finite(dimension) || dimension < 0 || !finite(center[axis]))
      return true;
  }
  return (
    axes.every((axis) => size[axis] === 0) ||
    (type === "polygen" &&
      axes.every((axis) => size[axis] === 1 && center[axis] === 0) &&
      data.faces === 0 &&
      Array.isArray(data.anim) &&
      data.anim.length === 0)
  );
}

// Same trusted storage origins as the scene player. Never log a signed URL.
const storageOrigins = new Set([
  "https://data.7dgame.com",
  "https://7dgame-public-1251022382.cos.ap-nanjing.myqcloud.com",
  "https://mrpp-1257979353.cos.ap-chengdu.myqcloud.com",
]);

function assetUrl(value: string) {
  const denied = new Error("素材地址无效或来源不受信任");
  if (!value || !/^(?:https?:\/\/|\/)/i.test(value)) throw denied;
  let url: URL;
  try {
    url = new URL(value, location.origin);
  } catch {
    throw denied;
  }
  const local =
    url.origin === location.origin &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol === "http:" && !local) url.protocol = "https:";
  if (
    url.username ||
    url.password ||
    (url.protocol !== "https:" && !local) ||
    (url.origin !== location.origin && !storageOrigins.has(url.origin))
  )
    throw denied;
  return url.href;
}

async function measureMedia(
  type: string,
  info: Info,
  url: string,
  signal: AbortSignal
): Promise<Info> {
  const element =
    type === "picture"
      ? new Image()
      : document.createElement(type === "audio" ? "audio" : "video");
  const event = type === "picture" ? "load" : "loadedmetadata";
  let cleanup: () => void = () => {};
  try {
    await new Promise<void>((resolve, reject) => {
      const fail = () => reject(new Error("无法读取素材文件信息"));
      const cancel = () => reject(signal.reason);
      const ready = () => resolve();
      cleanup = () => {
        signal.removeEventListener("abort", cancel);
        element.removeEventListener(event, ready);
        element.removeEventListener("error", fail);
      };
      signal.addEventListener("abort", cancel, { once: true });
      element.addEventListener(event, ready, { once: true });
      element.addEventListener("error", fail, { once: true });
      if (element instanceof HTMLMediaElement) element.preload = "metadata";
      element.crossOrigin = "anonymous";
      element.src = url;
    });
    const result = { ...info };
    if (element instanceof HTMLMediaElement && !positive(info.length))
      result.length = element.duration;
    if (
      element instanceof HTMLImageElement ||
      element instanceof HTMLVideoElement
    ) {
      const size = record(info.size) ? info.size : {};
      const image = element instanceof HTMLImageElement;
      const width = image ? element.naturalWidth : element.videoWidth;
      const height = image ? element.naturalHeight : element.videoHeight;
      result.size = {
        ...size,
        x: pixels(size.x) ? size.x : width,
        y: pixels(size.y) ? size.y : height,
      };
    }
    return result;
  } finally {
    cleanup();
    element.removeAttribute("src");
    if (element instanceof HTMLMediaElement) element.load();
  }
}

// Dynamic imports and GLTFLoader.parseAsync have no native abort support.
// Stop waiting even if a lazy chunk stalls, and check again before fetching.
async function inspectModel(
  type: "polygen" | "voxel",
  url: string,
  signal: AbortSignal
) {
  let onAbort: () => void;
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    const load = import("./resourceModelMeasurement").then(
      ({ measureModel }) => {
        signal.throwIfAborted();
        return measureModel(type, url, signal);
      }
    );
    return await Promise.race([load, aborted]);
  } finally {
    signal.removeEventListener("abort", onAbort!);
  }
}

export async function measureResourceInfo(
  type: string,
  info: unknown,
  url: string,
  signal: AbortSignal
): Promise<Info> {
  signal.throwIfAborted();
  type = type.trim().toLowerCase();
  if (!knownTypes.has(type)) throw new Error("不支持此素材类型");
  const data = decode(info);
  if (!data) throw new Error("原素材信息格式无效，无法安全合并");
  if (!needsResourceInfoRepair(type, data)) return { ...data };
  const src = assetUrl(url);
  const controller = new AbortController();
  const cancel = () => controller.abort(signal.reason);
  signal.addEventListener("abort", cancel, { once: true });
  const timeout = setTimeout(
    () => controller.abort(new DOMException("素材读取超时", "TimeoutError")),
    30000
  );
  try {
    let result: Info;
    if (type === "polygen" || type === "voxel") {
      const measured = await inspectModel(type, src, controller.signal);
      if (needsResourceInfoRepair(type, measured))
        throw new Error("模型尺寸或中心无效");
      result = {
        ...data,
        size: { ...(record(data.size) ? data.size : {}), ...measured.size },
        center: {
          ...(record(data.center) ? data.center : {}),
          ...measured.center,
        },
      };
      if ("faces" in measured && !positive(data.faces))
        result.faces = measured.faces;
      if ("count" in measured && !positive(data.count))
        result.count = measured.count;
    } else {
      result = await measureMedia(type, data, src, controller.signal);
    }
    controller.signal.throwIfAborted();
    if (needsResourceInfoRepair(type, result))
      throw new Error("无法取得有效的素材尺寸、中心或时长");
    return result;
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort", cancel);
  }
}
