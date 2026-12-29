import { constants } from "node:fs";
import { open, lstat } from "node:fs/promises";
import { join } from "node:path";

// Only allow the local Unity scan meshes. No filenames from scene JSON.
export const schoolFiles = new Set([
  "xinglin",
  "kaifu",
  "lunan",
  "tianxin",
  "xiaoxiang",
  "yuelushan",
]);

const candy = new Map([
  ["candy-in", "Mesh/candy/sound/in.MP3"],
  ["candy-out", "Mesh/candy/sound/out.MP3"],
]);
[
  [
    "dc4e0655-3a3f-403c-8e80-af87a0644257",
    "267b7e3b-5b23-4d02-82d3-9d235af3361d",
  ],
  [
    "477e66f2-781d-4fda-a307-3736b0560ebf",
    "c78f8e5d-6b41-4953-b293-92ce3c3a9211",
  ],
  [
    "389e7828-90ff-4be6-a59b-8b92e1c76a21",
    "34ba1002-8d56-4aeb-aaa3-51783e7af18f",
  ],
  [
    "7f3d9ef7-f0be-403d-a566-c03bf2713241",
    "3a91d737-8f6f-4268-b000-8512dde8067a",
  ],
].forEach(([folder, mesh], i) => {
  const dir = "Mesh/candy/tripo_convert_" + folder + "/";
  candy.set("candy-" + i + ".fbx", dir + "tripo_convert_" + mesh + ".fbx");
  candy.set("candy-" + i + ".jpg", dir + "tripo_image_" + folder + "_0.jpg");
});
const glow = [
  "Circle_10.png",
  "Circle_16.png",
  "Glow_9.png",
  "Light_5.png",
  "Cylinder_1.FBX",
];
const wave = ["Circle_17.png"];
const files = new Map([
  ...candy,
  ...[...glow, ...wave].map((k) => [
    k,
    k.endsWith(".png") ? "Particle/Textures/" + k : "Particle/Mesh/" + k,
  ]),
]);

export function effectKeys(type, index) {
  if (type === "candy") return [...candy.keys()];
  if (type !== "particle" || typeof index !== "string") return [];
  const k = index.toLowerCase();
  if (schoolFiles.has(k)) return [k];
  if (k === "glow" || k === "yellowglow") return glow;
  return k === "wave" ? wave : [];
}

export function assetType(key) {
  if (schoolFiles.has(key)) return "model/gltf-binary";
  if (key.endsWith(".jpg")) return "image/jpeg";
  if (key.endsWith(".png")) return "image/png";
  if (key === "candy-in" || key === "candy-out") return "audio/mpeg";
  return "application/octet-stream";
}

// The old positional argument grants access only to GLBs in School. Never
// walk above it to discover a Resources tree. The latter requires explicit opt-in.
export async function schoolAssets(dir, keys, resources) {
  const assets = new Map();
  for (const key of keys ?? []) {
    const scan = schoolFiles.has(key);
    const base = scan && dir ? dir : resources;
    const path = scan
      ? (dir ? "" : "Particle/School/") + key + ".glb"
      : files.get(key);
    if (!base || !path) continue;
    const parts = path.split("/");
    let folder = base;
    for (const part of parts.slice(0, -1)) {
      if (!(await lstat(folder).catch(() => null))?.isDirectory()) {
        folder = null;
        break;
      }
      folder = join(folder, part);
    }
    if (!folder || !(await lstat(folder).catch(() => null))?.isDirectory())
      continue;
    const f = await open(
      join(folder, parts.at(-1)),
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
    ).catch(() => null);
    if (!f) continue;
    try {
      const info = await f.stat();
      if (info.isFile() && info.size > 0 && info.size < 16 * 1024 * 1024)
        assets.set(key, await f.readFile());
    } finally {
      await f.close();
    }
  }
  return assets;
}
