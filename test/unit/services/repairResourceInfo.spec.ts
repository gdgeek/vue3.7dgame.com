import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ResourceInfo } from "@/api/v1/resources/model";
import type { MetaInfo } from "@/api/v1/types/meta";
import { saveWithResourceInfo } from "@/services/repairResourceInfo";

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  getMeta: vi.fn(),
  measure: vi.fn(),
  save: vi.fn(),
}));
vi.mock("@/api/v1/meta", () => ({ getMeta: mocks.getMeta }));
vi.mock("@/utils/request", () => ({ default: mocks.request }));
vi.mock("@/utils/resourceInfoRepair", async (original) => ({
  ...(await original<typeof import("@/utils/resourceInfoRepair")>()),
  measureResourceInfo: mocks.measure,
}));

const size = { x: 800, y: 800 };
const audio = (id = 803) =>
  ({
    id,
    type: "audio",
    author: { id: 7 },
    info: JSON.stringify({ size }),
    file: { id: 1234, md5: "hash", url: "https://data.7dgame.com/click02.mp3" },
  }) as ResourceInfo;
const entity = (resource = audio()) =>
  ({
    id: 904,
    resources: [resource],
    data: {
      type: "Meta",
      children: {
        entities: [
          { type: "Sound", parameters: { sound: String(resource.id) } },
          {
            type: "Group",
            children: {
              entities: [
                { type: "Sound", parameters: { resource: resource.id } },
              ],
            },
          },
        ],
      },
    },
  }) as unknown as MetaInfo;
const scene = (metas: MetaInfo[] = [entity()]) => ({
  kind: "scene" as const,
  metas,
  data: JSON.stringify({
    children: {
      modules: [
        { parameters: { meta_id: "904" } },
        { parameters: { meta_id: 904 } },
      ],
    },
  }),
});
const save = (
  source: Parameters<typeof saveWithResourceInfo>[0] = scene(),
  current = () => true
) => saveWithResourceInfo(source, 7, current, mocks.save);

beforeEach(() => {
  vi.resetAllMocks();
  mocks.measure.mockResolvedValue({ size, length: 0.149478 });
  mocks.request.mockImplementation(async ({ method, data }) => ({
    data: { ...audio(), ...(method === "put" ? data : {}) },
  }));
  mocks.save.mockResolvedValue("saved");
});
afterEach(() => {
  vi.useRealTimers();
});

describe("editor resource repair", () => {
  it("does not modify linked resources during a scoped scene plan", async () => {
    await expect(
      saveWithResourceInfo(scene(), 7, () => true, mocks.save, {
        skipResourceRepair: true,
      })
    ).resolves.toBe("saved");
    expect(mocks.request).not.toHaveBeenCalled();
    expect(mocks.measure).not.toHaveBeenCalled();
    expect(mocks.save).toHaveBeenCalledOnce();
  });

  it("repairs one real duration per used asset before saving, and reuses the acknowledgment", async () => {
    const source = scene([entity(), { ...entity(audio(99)), id: 42 }]);
    await expect(save(source)).resolves.toBe("saved");
    expect(mocks.measure).toHaveBeenCalledWith(
      "audio",
      audio().info,
      audio().file.url,
      expect.any(AbortSignal)
    );
    expect(mocks.measure).toHaveBeenCalledOnce();
    expect(mocks.request).toHaveBeenCalledTimes(3);
    expect(mocks.request.mock.calls[2][0]).toMatchObject({
      url: "/v1/resources/803",
      method: "put",
      skipErrorMessage: true,
      data: { info: JSON.stringify({ size, length: 0.149478 }) },
    });
    expect(mocks.request.mock.invocationCallOrder[2]).toBeLessThan(
      mocks.save.mock.invocationCallOrder[0]
    );
    await save(source);
    expect(mocks.request).toHaveBeenCalledTimes(3);
  });

  it("reads newly added modules once and handles image targets, without measuring unreferenced assets", async () => {
    const meta = entity();
    meta.data = {
      children: {
        addons: [{ type: "ImageTarget", parameters: { picture: 77 } }],
      },
    };
    mocks.getMeta.mockResolvedValue({ data: meta });
    mocks.request.mockResolvedValue({
      data: { ...audio(77), type: "picture", info: JSON.stringify({ size }) },
    });
    await save(scene([]));
    expect(mocks.getMeta).toHaveBeenCalledOnce();
    expect(mocks.request).toHaveBeenCalledOnce();
    expect(mocks.request.mock.calls[0][0].url).toContain("/v1/resources/77?");
    expect(mocks.measure).not.toHaveBeenCalled();
  });

  it("sends complete saves immediately and does not swallow a save conflict", async () => {
    const resource = { ...audio(), info: '{"length":0.1}' };
    const error = new Error("conflict");
    mocks.save.mockRejectedValueOnce(error);
    const pending = save({
      kind: "entity",
      data: entity().data,
      resources: [resource],
    });
    expect(mocks.save).toHaveBeenCalledOnce();
    await expect(pending).rejects.toBe(error);
    expect(mocks.request).not.toHaveBeenCalled();
  });

  it("skips someone else's resource and preserves metadata completed elsewhere", async () => {
    mocks.request.mockResolvedValueOnce({
      data: { ...audio(), author: { id: 99 } },
    });
    await save();
    mocks.request.mockResolvedValueOnce({
      data: { ...audio(), info: '{"length":1.25}' },
    });
    await save();
    expect(mocks.measure).not.toHaveBeenCalled();
    expect(mocks.save).toHaveBeenCalledTimes(2);
  });

  it.each([{ file: { ...audio().file, id: 100 } }, { info: '{"extra":true}' }])(
    "skips changed files and metadata",
    async (change) => {
      mocks.request
        .mockResolvedValueOnce({ data: audio() })
        .mockResolvedValueOnce({ data: { ...audio(), ...change } });
      await save();
      expect(mocks.request).toHaveBeenCalledTimes(2);
      expect(mocks.save).toHaveBeenCalledOnce();
    }
  );

  it("does not send a late resource or scene write after the session changes", async () => {
    let active = true;
    mocks.measure.mockImplementationOnce(async () => {
      active = false;
      return { length: 1 };
    });
    await expect(save(scene(), () => active)).rejects.toThrow("会话");
    expect(mocks.request).toHaveBeenCalledOnce();
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("continues after a failed resource as well as after rejected metadata writes", async () => {
    mocks.request
      .mockRejectedValueOnce(new Error("not found"))
      .mockResolvedValueOnce({ data: audio() })
      .mockResolvedValueOnce({ data: audio() })
      .mockRejectedValueOnce(new Error("forbidden"));
    await save({
      kind: "entity",
      data: {
        children: {
          entities: [
            { type: "Sound", parameters: { sound: 803 } },
            { type: "Sound", parameters: { sound: 804 } },
          ],
        },
      },
    });
    expect(mocks.request.mock.calls.at(-1)?.[0].method).toBe("put");
    expect(mocks.save).toHaveBeenCalledOnce();
  });

  it("bounds waiting even if measurement ignores abort", async () => {
    vi.useFakeTimers();
    mocks.measure.mockReturnValue(new Promise(() => {}));
    const pending = save();
    await vi.advanceTimersByTimeAsync(8001);
    await expect(pending).resolves.toBe("saved");
    expect(mocks.measure.mock.calls[0][3].aborted).toBe(true);
    expect(mocks.request).toHaveBeenCalledOnce();
  });
});
