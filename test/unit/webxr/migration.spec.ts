import { afterEach, it, describe, expect, vi } from "vitest";
import {
  normalizeLegacyResources,
  normalizeLegacyScene,
  readMigratedGlb,
} from "@/webxr/legacy";
import { rewriteUnityPreviewUrls } from "@/utils/unityPreviewPayload";

const md5 = "900150983cd24fb0d6963f7d28e17f72";
const key = md5 + ".glb";
const old =
  "https://4mr-store-1251022382.cos.ap-nanjing.myqcloud.com/polygen/" + key;
const cdn = "https://data.7dgame.com/polygen/" + key;
const mrpp = "http://mrpp-1257979353.cos.ap-chengdu.myqcloud.com/";
const glb = (url: string) => ({ type: "polygen", file: { url, md5 } });
afterEach(() => {
  vi.unstubAllGlobals();
});
describe("legacy WebXR preview projection", () => {
  it("uses only historical ids, preserves transforms and does not write into the input", () => {
    const obj = {
      type: "Meta",
      parameters: {
        uuid: "u",
        meta: { id: "3" },
        transform: { position: { z: 2 } },
      },
    };
    const source = {
      chieldren: {
        metas: [obj, { ...obj, parameters: { ...obj.parameters, uuid: "v" } }],
      },
    };
    const copy = structuredClone(source);
    const result = normalizeLegacyScene(source);
    expect(result).toEqual(normalizeLegacyScene(JSON.stringify(source)));
    expect(source).toEqual(copy);
    expect(result.legacyIds).toEqual([3]);
    expect(result.converted).toBe(2);
    expect(result.data).toMatchObject({
      children: {
        modules: [
          {
            type: "Module",
            parameters: {
              meta_id: 3,
              uuid: "u",
              transform: { position: { z: 2 } },
            },
          },
          { parameters: { uuid: "v", meta_id: 3 } },
        ],
      },
    });
    expect(normalizeLegacyScene(result.data).converted).toBe(0);
    for (const modules of [
      [],
      [{ ...obj, type: "Module" }],
      [{ ...obj, parameters: { id: 3, meta_id: 0 } }],
      [{ ...obj, parameters: { id: "1e2" } }],
    ]) {
      expect(
        normalizeLegacyScene({ children: { metas: [obj], modules } }).legacyIds
      ).toEqual([]);
    }
  });
  it("only upgrades exact fingerprint paths, retaining the runtime origin allowlist", () => {
    const items = [
      glb(old),
      glb(mrpp + key),
      { type: "picture", file: { url: mrpp + md5 + ".jpg", md5 } },
    ];
    const check = (value: unknown) =>
      rewriteUnityPreviewUrls(
        value,
        "https://example.com",
        "https://example.com",
        { restrictToRuntimeOrigins: true }
      );
    expect(() => check(structuredClone(items))).toThrow();
    expect(normalizeLegacyResources(items)).toBe(3);
    expect(() => check(items)).not.toThrow();
    expect(items[0].file).toMatchObject({ url: cdn, webxrLegacyMd5: md5 });
    expect(items[1].file.url).toBe(mrpp.replace("http:", "https:") + key);
    expect(normalizeLegacyResources(items)).toBe(0);
    const invalid = [
      old + "?q=1",
      old + "#fragment",
      old.replace("https://", "https://a@"),
      old.replace(".com/", ".com:123/"),
      old.replace(md5, md5.toUpperCase()),
      old.replace(".com/", ".com.bad/"),
      mrpp + "sub/" + key,
      mrpp + "../" + key,
    ].map(glb);
    expect(
      normalizeLegacyResources([
        ...invalid,
        { type: "voxel", file: glb(old).file },
        { type: "polygen", file: { ...glb(old).file, signed: true } },
      ])
    ).toBe(0);
  });
  it("verifies the actual bytes of the migrated model and rejects other URLs before fetch", async () => {
    const fetcher = vi.fn(async () => new Response("abc"));
    vi.stubGlobal("fetch", fetcher);
    const signal = new AbortController().signal;
    await expect(readMigratedGlb(old, md5, signal)).rejects.toThrow("路径");
    expect(fetcher).not.toHaveBeenCalled();
    expect(
      new TextDecoder().decode(await readMigratedGlb(cdn, md5, signal))
    ).toBe("abc");
    expect(fetcher).toHaveBeenCalledWith(cdn, {
      signal,
      credentials: "omit",
      redirect: "error",
    });
    fetcher.mockResolvedValueOnce(new Response("xyz"));
    await expect(readMigratedGlb(cdn, md5, signal)).rejects.toThrow(
      "指纹不一致"
    );
  });
});
