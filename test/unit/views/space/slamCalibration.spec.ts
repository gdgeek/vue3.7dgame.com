import { Blob } from "node:buffer";
import { webcrypto } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { zipSync } from "three/examples/jsm/libs/fflate.module.js";
import {
  calibrationRegion,
  readMapHash,
  supportsCalibration,
} from "@/views/space/slamCalibration";

const scan = {
  id: 15,
  name: "scan",
  mesh: { url: "https://assets.example/mesh.glb" },
  file: { url: "https://assets.example/file.zip" },
  data: { provider: "immersal" },
};
const mapSha256 =
  "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
const anchor = { pointId: "A", position: [1, 2, 3], rotation: [0, 0, 0, 1] };
const region = { regionId: "154014", mapSha256, anchors: [anchor] };

afterEach(() => vi.unstubAllGlobals());

describe("SLAM scan import", () => {
  it("matches the uncompressed map hash and ignores adjacent preview files", async () => {
    vi.stubGlobal("Blob", Blob);
    vi.stubGlobal("crypto", webcrypto);
    const bytes = zipSync({
      "data/office.bytes": new Uint8Array([97, 98, 99]),
      "scan.glb": new Uint8Array([37]),
    });
    vi.stubGlobal("window", { location: { href: "https://editor.example/" } });
    vi.stubGlobal("fetch", async () => new Response(bytes));
    const hash = await readMapHash(scan.file.url, new AbortController().signal);
    expect(hash).toBe(mapSha256);
    expect(
      calibrationRegion(
        {
          schemaVersion: 1,
          regions: [{ ...region, mapSha256: "0".repeat(64) }, region],
        },
        hash
      )
    ).toEqual(region);
  });
  it("rejects ambiguous map archives", async () => {
    const bytes = zipSync({
      "one.bytes": new Uint8Array([1]),
      "two.bytes": new Uint8Array([2]),
    });
    vi.stubGlobal("window", { location: { href: "https://editor.example/" } });
    vi.stubGlobal("fetch", async () => new Response(bytes));
    await expect(
      readMapHash(scan.file.url, new AbortController().signal)
    ).rejects.toThrow();
  });
  it("validates identity, quaternion, point IDs and Unity coordinates before replacing a map", () => {
    for (const regions of [
      [region, region],
      [{ ...region, anchors: [anchor, anchor] }],
      [{ ...region, anchors: [{ ...anchor, rotation: [0, 0, 0, 0] }] }],
      [{ ...region, anchors: [{ ...anchor, position: [Infinity, 0, 0] }] }],
      [{ ...region, mapSha256: "0".repeat(64) }],
    ]) {
      expect(
        calibrationRegion({ schemaVersion: 1, regions }, mapSha256)
      ).toBeNull();
    }
    expect(supportsCalibration(scan)).toBe(true);
    expect(
      supportsCalibration({
        ...scan,
        data: { provider: "area-target-scanner" },
      })
    ).toBe(false);
    expect(supportsCalibration({ ...scan, file: undefined })).toBe(false);
  });
});
