import { afterEach, describe, expect, it, vi } from "vitest";
import {
  measureResourceInfo as measure,
  needsResourceInfoRepair as needs,
} from "@/utils/resourceInfoRepair";

const url = "https://data.7dgame.com/resource";
const signal = () => new AbortController().signal;
const size = { x: 800, y: 800 };
const cube = {
  size: { x: 1, y: 1, z: 1 },
  center: { x: 0, y: 0, z: 0 },
  faces: 0,
  anim: [],
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("resource initialization parity", () => {
  it("accepts only finite numeric durations and positive 32-bit pixel dimensions", () => {
    for (const length of [NaN, Infinity, -1, 0, "1", true, null, undefined]) {
      expect(needs("audio", { length })).toBe(true);
      expect(needs("video", { size, length })).toBe(true);
    }
    for (const x of [0, 0.5, NaN, 2147483648, "10"]) {
      expect(needs("picture", { size: { x, y: 1 } })).toBe(true);
      expect(needs("video", { size: { x, y: 1 }, length: 3 })).toBe(true);
    }
    expect(needs("VIDEO ", JSON.stringify({ size, length: 0.3 }))).toBe(false);
    expect(needs("picture", { size })).toBe(false);
    expect(needs("particle", null)).toBe(false);
    expect(needs("audio", "{broken")).toBe(true);
  });

  it("rejects the polygen placeholder, missing axes and zero-volume points, but allows flat models", () => {
    expect(needs("polygen", cube)).toBe(true);
    expect(needs("polygen", { ...cube, faces: 12 })).toBe(false);
    expect(needs("voxel", cube)).toBe(false);
    for (const type of ["polygen", "voxel"]) {
      expect(needs(type, { ...cube, center: { x: 0, y: 0 } })).toBe(true);
      expect(needs(type, { ...cube, size: cube.center })).toBe(true);
      expect(needs(type, { ...cube, size: { x: -1, y: 2, z: 1 } })).toBe(true);
      expect(needs(type, { ...cube, size: { x: 0, y: 2, z: 1 } })).toBe(false);
    }
  });
});

function mockMedia(type: "audio" | "video", length = 0.125) {
  const element = document.createElement(type);
  Object.defineProperties(element, {
    duration: { value: length },
    videoWidth: { value: 1920 },
    videoHeight: { value: 1080 },
    load: { value: vi.fn() },
  });
  vi.spyOn(document, "createElement").mockReturnValue(element);
  return element;
}

describe("measure media without changing the source", () => {
  // All four production records have only size. Durations below simulate
  // the browser's metadata event, not hardcoded file-specific defaults.
  it.each([803, 4418, 4421, 4429])(
    "repairs legacy SU7 audio #%i",
    async (id) => {
      const media = mockMedia("audio", 0.345);
      const original = JSON.stringify({ size });
      const result = measure("audio", original, url + "/" + id, signal());
      expect(media.preload).toBe("metadata");
      expect(media.crossOrigin).toBe("anonymous");
      media.dispatchEvent(new Event("loadedmetadata"));
      await expect(result).resolves.toEqual({ size, length: 0.345 });
      expect(media.hasAttribute("src")).toBe(false);
      expect(media.load).toHaveBeenCalledTimes(1);
    }
  );

  it("merges missing video fields and retains subtitles", async () => {
    const media = mockMedia("video");
    const original = {
      length: 1.5,
      subtitleResourceId: 27,
      size: { unit: "px" },
    };
    const result = measure("video", original, url, signal());
    media.dispatchEvent(new Event("loadedmetadata"));
    await expect(result).resolves.toEqual({
      ...original,
      size: { x: 1920, y: 1080, unit: "px" },
    });
    expect(original.size).toEqual({ unit: "px" });
  });
  it("reads picture dimensions from the decoded file", async () => {
    const img = new Image();
    Object.defineProperties(img, {
      naturalWidth: { value: 300 },
      naturalHeight: { value: 400 },
    });
    vi.stubGlobal(
      "Image",
      vi.fn(() => img)
    );
    const result = measure("picture", null, url, signal());
    img.dispatchEvent(new Event("load"));
    await expect(result).resolves.toEqual({ size: { x: 300, y: 400 } });
    expect(img.hasAttribute("src")).toBe(false);
  });
  it("does not fetch already complete metadata or clobber malformed records", async () => {
    const create = vi.spyOn(document, "createElement");
    await expect(
      measure("audio", { length: 2 }, url, signal())
    ).resolves.toEqual({ length: 2 });
    await expect(measure("audio", "{broken", url, signal())).rejects.toThrow();
    expect(create).not.toHaveBeenCalled();
  });
  it.each([
    "data:text/html,foo",
    "javascript:foo",
    "http://192.168.0.1/",
    "https://data.7dgame.com.evil.test/a",
    "https://user:secret@data.7dgame.com/a",
    "//evil.test/a",
  ])("refuses unsafe input %s before loading", async (src) => {
    const create = vi.spyOn(document, "createElement");
    await expect(measure("audio", null, src, signal())).rejects.toThrow(/来源/);
    expect(create).not.toHaveBeenCalled();
  });
  it.each(["loadedmetadata", "error"])(
    "rejects unusable media on %s",
    async (event) => {
      const media = mockMedia("audio", Infinity);
      const result = measure("audio", null, url, signal());
      media.dispatchEvent(new Event(event));
      await expect(result).rejects.toThrow();
      expect(media.hasAttribute("src")).toBe(false);
    }
  );
  it("cancels pending work, cleans up the player and releases the timer", async () => {
    vi.useFakeTimers();
    const media = mockMedia("audio");
    const controller = new AbortController();
    const result = measure("audio", null, url, controller.signal);
    controller.abort();
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    expect(media.hasAttribute("src")).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    await expect(
      measure("audio", null, url, controller.signal)
    ).rejects.toMatchObject({ name: "AbortError" });
  });
  it("times out a stalled media request", async () => {
    vi.useFakeTimers();
    const media = mockMedia("audio");
    const result = measure("audio", null, url, signal());
    vi.advanceTimersByTime(30000);
    await expect(result).rejects.toMatchObject({ name: "TimeoutError" });
    expect(media.hasAttribute("src")).toBe(false);
  });
});

function glb(uri?: string) {
  const vertices = new Float32Array([0, 0, 0, 2, 0, 0, 0, 4, 0]);
  const json = new TextEncoder().encode(
    JSON.stringify({
      asset: { version: "2.0" },
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0, translation: [1, 2, 3] }],
      buffers: [{ byteLength: vertices.byteLength, uri }],
      bufferViews: [{ buffer: 0, byteLength: vertices.byteLength }],
      accessors: [
        {
          bufferView: 0,
          type: "VEC3",
          componentType: 5126,
          count: 3,
          min: [0, 0, 0],
          max: [2, 4, 0],
        },
      ],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    })
  );
  const jsonLength = Math.ceil(json.length / 4) * 4;
  const out = new Uint8Array(28 + jsonLength + vertices.byteLength);
  new Uint32Array(out.buffer, 0, 5).set([
    0x46546c67,
    2,
    out.length,
    jsonLength,
    0x4e4f534a,
  ]);
  out.fill(32, 20, 20 + jsonLength);
  out.set(json, 20);
  new Uint32Array(out.buffer, 20 + jsonLength, 2).set([
    vertices.byteLength,
    0x004e4942,
  ]);
  out.set(new Uint8Array(vertices.buffer), 28 + jsonLength);
  return out;
}

describe("bounded model inspection", () => {
  it("does not wait for a stalled decoder after the save is cancelled", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>(() => {}))
    );
    const controller = new AbortController();
    const pending = measure("polygen", null, url, controller.signal);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });
  it("does not use stale GLB accessor bounds when geometry is missing", async () => {
    const model = glb();
    model.fill(0, model.length - 36);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(model))
    );
    await expect(measure("polygen", cube, url, signal())).rejects.toThrow();
  });
  it("reads the transformed embedded mesh and retains existing animation data", async () => {
    const fetch = vi.fn(async () => new Response(glb()));
    vi.stubGlobal("fetch", fetch);
    const anim = [{ name: "Door", length: 3 }];
    await expect(measure("polygen", { anim }, url, signal())).resolves.toEqual({
      anim,
      size: { x: 2, y: 4, z: 0 },
      center: { x: 2, y: 4, z: 3 },
      faces: 1,
    });
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith(
      url,
      expect.objectContaining({ redirect: "error", credentials: "omit" })
    );
  });
  it("never follows external model references", async () => {
    const fetch = vi.fn(async () => new Response(glb("https://evil.test/bin")));
    vi.stubGlobal("fetch", fetch);
    await expect(measure("polygen", null, url, signal())).rejects.toThrow();
    expect(fetch).toHaveBeenCalledOnce();
  });
  it("bounds model downloads before allocating a full buffer", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response("too big", {
            headers: { "content-length": "999999999" },
          })
      )
    );
    await expect(measure("voxel", null, url, signal())).rejects.toThrow(/过大/);
  });
  it("reads VOX coordinates using the renderer's axes", async () => {
    const vox = new Uint32Array([
      0x20584f56, 150, 0x4e49414d, 0, 44, 0x455a4953, 12, 0, 4, 2, 6,
      0x495a5958, 8, 0, 1, 0x01030100,
    ]);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(vox.buffer))
    );
    await expect(measure("voxel", null, url, signal())).resolves.toEqual({
      size: { x: 1, y: 1, z: 1 },
      center: { x: -1.5, y: 0.5, z: -0.5 },
      count: 1,
    });
  });
});
