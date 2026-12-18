import * as T from "three";

export type LocalAssets = ReadonlyMap<string, Blob>;

// A scene can use the same glow dozens of times. Share decoded assets within
// one preview only. The meshes and materials are still per-instance.
function decoder<A extends T.Texture | T.BufferGeometry>(
  decode: (file: Blob, signal: AbortSignal) => Promise<A>
) {
  const cache = new WeakMap<AbortSignal, WeakMap<Blob, Promise<A | null>>>();
  return function load(
    files: LocalAssets | undefined,
    name: string,
    signal: AbortSignal
  ) {
    signal.throwIfAborted();
    const file = files?.get(name);
    if (!file) return null;
    let entries = cache.get(signal);
    if (!entries) cache.set(signal, (entries = new WeakMap()));
    let result = entries.get(file);
    if (!result) {
      result = decode(file, signal).then(
        (asset) => {
          if (signal.aborted) {
            asset.dispose();
            signal.throwIfAborted();
          }
          asset.name = name;
          return asset;
        },
        () => {
          signal.throwIfAborted();
          return null;
        }
      );
      entries.set(file, result);
    }
    return result;
  };
}

export const texture = decoder(async (file, signal) => {
  const url = URL.createObjectURL(file);
  const revoke = () => URL.revokeObjectURL(url);
  signal.addEventListener("abort", revoke, { once: true });
  try {
    const map = await new T.TextureLoader().loadAsync(url);
    map.colorSpace = T.SRGBColorSpace;
    return map;
  } finally {
    signal.removeEventListener("abort", revoke);
    if (!signal.aborted) revoke();
  }
});

// The four Candy models and the particle cylinder each contain one static
// mesh. Unity replaces their materials. Never follow an FBX texture path or
// retain its embedded image URLs, even when an external texture is missing.
export const meshGeometry = decoder(async (file, signal) => {
  const [{ FBXLoader }, bytes] = await Promise.all([
    import("three/examples/jsm/loaders/FBXLoader.js"),
    file.arrayBuffer(),
  ]);
  signal.throwIfAborted();
  const manager = new T.LoadingManager().setURLModifier((path) => {
    if (path.startsWith("blob:")) URL.revokeObjectURL(path);
    return "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=";
  });
  const source = new FBXLoader(manager).parse(bytes, "");
  const mesh = source.getObjectByProperty("isMesh", true);
  if (!(mesh instanceof T.Mesh) || !mesh.geometry.hasAttribute("uv"))
    throw Error("预制体网格无效");
  for (const material of [mesh.material].flat()) {
    for (const value of Object.values(material))
      if (value instanceof T.Texture) value.dispose();
    material.dispose();
  }
  // Unity imports the FBX coordinates as centimetres. The prefab overrides
  // the imported node scale and rotation, so retain only the local geometry.
  const geometry: T.BufferGeometry = mesh.geometry;
  geometry.scale(0.01, 0.01, 0.01);
  return geometry;
});

export function sound(
  file: Blob | undefined,
  signal: AbortSignal,
  report?: (message: string) => void
) {
  if (!file || typeof Audio === "undefined") return;
  const url = URL.createObjectURL(file);
  const media = new Audio(url);
  signal.addEventListener(
    "abort",
    () => {
      media.pause();
      media.removeAttribute("src");
      media.load();
      URL.revokeObjectURL(url);
    },
    { once: true }
  );
  return () => {
    if (signal.aborted) return;
    media.currentTime = 0;
    void media.play().catch(() => {
      if (!signal.aborted)
        report?.("未能播放媒体，糖果音效需要可用的音频解码器或用户操作");
    });
  };
}
