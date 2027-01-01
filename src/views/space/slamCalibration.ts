import { Unzip, UnzipInflate } from "three/examples/jsm/libs/fflate.module.js";
import type { SlamRegion, SlamScan } from "@/api/v1/experience-space";

function vector(value: unknown, length: number): value is number[] {
  return (
    Array.isArray(value) &&
    value.length === length &&
    value.every(
      (entry) => Number.isFinite(entry) && Number.isFinite(Math.fround(entry))
    )
  );
}

// The scan ZIP and the Unity map ZIP can contain different ancillary files.
// Their shared, uncompressed Immersal data is the stable identity.
export async function readMapHash(url: string, signal: AbortSignal) {
  const location = new URL(url, window.location.href);
  if (location.protocol !== "https:" && location.protocol !== "http:")
    throw new Error("Bad scan URL");
  const response = await fetch(location, { signal, credentials: "omit" });
  if (!response.ok || !response.body) throw new Error("Map unavailable");
  const chunks: BlobPart[] = [];
  let found = false;
  let complete = false;
  let size = 0;
  const zip = new Unzip((file) => {
    if (!/\.bytes?$/i.test(file.name) || /(^|\/)__MACOSX\//.test(file.name))
      return;
    if (found) throw new Error("Ambiguous map");
    found = true;
    file.ondata = (error, chunk, final) => {
      if (error) throw error;
      size += chunk.byteLength;
      if (size > 128 * 1024 * 1024) throw new Error("Map too large");
      chunks.push(chunk.slice());
      complete = final;
    };
    file.start();
  });
  zip.register(UnzipInflate);
  const reader = response.body.getReader();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      zip.push(value, false);
    }
    zip.push(new Uint8Array(), true);
  } finally {
    await reader.cancel();
  }
  if (!complete || !size) throw new Error("Incomplete map");
  const digest = await crypto.subtle.digest(
    "SHA-256",
    await new Blob(chunks).arrayBuffer()
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
}

export function calibrationRegion(
  payload: unknown,
  mapHash: string
): SlamRegion | null {
  const data = payload as {
    schemaVersion?: number;
    regions?: SlamRegion[];
  } | null;
  if (data?.schemaVersion !== 1 || !Array.isArray(data.regions)) return null;
  const matches = data.regions.filter(
    (region) => region?.mapSha256 === mapHash
  );
  if (matches.length !== 1 || !/^[a-f0-9]{64}$/.test(mapHash)) return null;
  const { regionId, anchors } = matches[0];
  if (
    typeof regionId !== "string" ||
    !regionId.trim() ||
    regionId.trim() !== regionId ||
    regionId.length > 120
  )
    return null;
  if (!Array.isArray(anchors) || !anchors.length || anchors.length > 94)
    return null;
  const seen = new Set<string>();
  for (const anchor of anchors) {
    if (
      !anchor ||
      typeof anchor.pointId !== "string" ||
      !/^[!-~]$/.test(anchor.pointId) ||
      seen.has(anchor.pointId)
    )
      return null;
    if (
      !vector(anchor.position, 3) ||
      !vector(anchor.rotation, 4) ||
      Math.abs(Math.hypot(...anchor.rotation) - 1) > 0.001
    )
      return null;
    seen.add(anchor.pointId);
  }
  return {
    regionId,
    mapSha256: mapHash,
    anchors: anchors.map(({ pointId, position, rotation }) => ({
      pointId,
      position,
      rotation,
    })),
  };
}

export function supportsCalibration(scan: SlamScan) {
  return (
    scan.data?.provider === "immersal" && !!scan.mesh?.url && !!scan.file?.url
  );
}
