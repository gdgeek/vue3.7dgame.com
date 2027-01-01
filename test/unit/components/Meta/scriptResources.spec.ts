import { afterEach, describe, expect, it, vi } from "vitest";
import { modelAnimationNames } from "@/components/Meta/modelAnimationNames";
import { loadScriptResources } from "@/components/Meta/scriptResources";
import type { metaInfo } from "@/api/v1/meta";

const source = "https://cdn.example.test/model.glb";
const data = {
  asset: { version: "2.0" },
  animations: [{ name: "行走" }, {}, { name: "" }],
};
const encode = (doc: unknown) => new TextEncoder().encode(JSON.stringify(doc));

function glb(doc: unknown) {
  const json = encode(doc);
  const size = Math.ceil(json.byteLength / 4) * 4;
  const bytes = new Uint8Array(20 + size).fill(32);
  const header = new DataView(bytes.buffer);
  const total = bytes.length + 4_000_000;
  [0x46546c67, 2, total, size, 0x4e4f534a].forEach((value, i) =>
    header.setUint32(i * 4, value, true)
  );
  bytes.set(json, 20);
  return bytes;
}

function mockStream(...chunks: Uint8Array[]) {
  const cancel = vi.fn();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
    },
    cancel,
  });
  const fetchFile = vi.fn(async () => ({ ok: true, body }));
  vi.stubGlobal("fetch", fetchFile);
  return { cancel, fetchFile };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("script model metadata", () => {
  it("handles split headers and UTF-8 without waiting for any binary mesh data", async () => {
    const bytes = glb(data);
    const { cancel, fetchFile } = mockStream(
      ...Array.from(bytes, (byte) => Uint8Array.of(byte))
    );
    const signal = new AbortController().signal;
    expect(await modelAnimationNames(source, signal)).toEqual([
      "行走",
      "animation_1",
      "animation_2",
    ]);
    expect(cancel).toHaveBeenCalledOnce();
    expect(fetchFile).toHaveBeenCalledWith(source, {
      signal,
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
  });

  it("discards the mesh portion of the same chunk and accepts plain glTF", async () => {
    const bytes = glb(data);
    mockStream(new Uint8Array([...bytes, 0x80, 0x81]));
    const signal = new AbortController().signal;
    expect(await modelAnimationNames(source, signal)).toHaveLength(3);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(encode({ asset: { version: "2.0" } })))
    );
    expect(await modelAnimationNames(source, signal)).toEqual([]);
  });

  it("rejects invalid, truncated and oversized data and never starts unsafe URLs", async () => {
    const signal = new AbortController().signal;
    const bytes = glb(data);
    const tooLarge = glb(data);
    new DataView(tooLarge.buffer).setUint32(12, 12 * 1024 * 1024, true);
    const fetchFile = vi
      .fn()
      .mockResolvedValueOnce(new Response(bytes.slice(0, 24)))
      .mockResolvedValueOnce(new Response(tooLarge))
      .mockResolvedValueOnce(new Response("<html>Login</html>"))
      .mockResolvedValueOnce(
        new Response(encode({ asset: { version: "2.0" }, animations: [null] }))
      );
    vi.stubGlobal("fetch", fetchFile);
    for (const input of [
      source,
      source,
      source,
      source,
      "data:text/plain,test",
      "https://u:p@cdn.test",
    ]) {
      await expect(modelAnimationNames(input, signal)).rejects.toThrow();
    }
    expect(fetchFile).toHaveBeenCalledTimes(4);
  });

  it("releases a stalled stream on session change", async () => {
    const owner = new AbortController();
    const { cancel } = mockStream(glb(data).slice(0, 21));
    const reading = modelAnimationNames(source, owner.signal);
    await Promise.resolve();
    owner.abort();
    await expect(reading).rejects.toThrow();
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("cancels a response delivered between the abort and the first stream read", async () => {
    const owner = new AbortController();
    const { cancel } = mockStream(glb(data));
    const reading = modelAnimationNames(source, owner.signal);
    owner.abort();
    await expect(reading).rejects.toThrow();
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("cancels a failed response body without reading it", async () => {
    const { cancel, fetchFile } = mockStream();
    fetchFile.mockImplementationOnce(async () => ({
      ok: false,
      body: new ReadableStream<Uint8Array>({ cancel }),
    }));
    await expect(
      modelAnimationNames(source, new AbortController().signal)
    ).rejects.toThrow();
    expect(cancel).toHaveBeenCalledOnce();
  });
});

function meta(ids: number[]) {
  return {
    data: {
      children: {
        entities: ids.map((id) => ({
          type: "Polygen",
          parameters: {
            uuid: "model-" + id,
            resource: String(id),
            animations: ["saved"],
          },
        })),
      },
    },
    resources: ids.map((id) => ({
      id,
      type: "polygen",
      file: { url: source + "?id=" + id },
    })),
    events: { inputs: ["start"] },
  } as unknown as metaInfo;
}

describe("entity script resource catalog", () => {
  it("preserves node metadata when the resources list is invalid", async () => {
    const entity = meta([1]);
    Object.assign(entity, { resources: {} });
    const { index, partial } = await loadScriptResources(
      entity,
      new AbortController().signal
    );
    expect(index.polygen[0].animations).toEqual(["saved"]);
    expect(partial).toBe(true);
  });
  it("preserves valid siblings and events, shares URLs and skips unreferenced files", async () => {
    const entity = meta([1, 2, 3, 4, 5]);
    entity.resources[2].file.url = entity.resources[1].file.url;
    entity.resources[4].id = 77;
    const tree = entity.data as { children: { entities: unknown[] } };
    tree.children.entities.unshift(
      null,
      { type: "Polygen" },
      { type: 1, children: { components: true } }
    );
    const original = JSON.stringify(entity);
    const fetchFile = vi
      .fn()
      .mockRejectedValueOnce(new Error("missing"))
      .mockImplementation(async () => new Response(glb(data)));
    vi.stubGlobal("fetch", fetchFile);
    const { index, partial } = await loadScriptResources(
      entity,
      new AbortController().signal
    );
    expect(partial).toBe(true);
    expect(fetchFile).toHaveBeenCalledTimes(3);
    expect(index.polygen.map((item) => item.animations)).toEqual([
      ["saved"],
      ["行走", "animation_1", "animation_2"],
      ["行走", "animation_1", "animation_2"],
      ["行走", "animation_1", "animation_2"],
      ["saved"],
    ]);
    expect(index.entity).toEqual(index.polygen);
    expect(index.events.inputs[0].title).toBe("start");
    expect(JSON.stringify(entity)).toBe(original);
  });

  it.each(["deadline", "owner"])(
    "bounds concurrency and stops processing queued reads on %s",
    async (reason) => {
      vi.useFakeTimers();
      const owner = new AbortController();
      const fetchFile = vi.fn(
        (_url: string, { signal }: { signal: AbortSignal }) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener("abort", () => reject(signal.reason), {
              once: true,
            });
          })
      );
      vi.stubGlobal("fetch", fetchFile);
      const reading = loadScriptResources(meta([1, 2, 3, 4, 5]), owner.signal);
      expect(fetchFile).toHaveBeenCalledTimes(3);
      if (reason === "deadline") await vi.advanceTimersByTimeAsync(12_000);
      else owner.abort();
      expect((await reading).partial).toBe(true);
      expect(fetchFile).toHaveBeenCalledTimes(3);
      expect(
        fetchFile.mock.calls.every(([, options]) => options.signal.aborted)
      ).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    }
  );
});
