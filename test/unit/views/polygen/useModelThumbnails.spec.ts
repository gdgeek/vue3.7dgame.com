import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, nextTick, ref } from "vue";
import type { ResourceInfo } from "@/api/v1/resources/model";
import { useModelThumbnails } from "@/views/polygen/useModelThumbnails";

const mocks = vi.hoisted(() => ({
  read: vi.fn(),
  update: vi.fn(),
  render: vi.fn(),
  createFile: vi.fn(),
  store: {
    fileMD5: vi.fn(),
    publicHandler: vi.fn(),
    fileHas: vi.fn(),
    fileUpload: vi.fn(),
    fileUrl: vi.fn(),
  },
}));
vi.mock("@/api/v1/resources/index", () => ({
  getPolygen: mocks.read,
  putPolygen: mocks.update,
}));
vi.mock("@/api/v1/files", () => ({ postFile: mocks.createFile }));
vi.mock("@/store/modules/config", () => ({
  useFileStore: () => ({ store: mocks.store }),
}));
vi.mock("@/utils/modelProcessor", () => ({
  generateModelThumbnailFromUrl: mocks.render,
}));
vi.mock("@/utils/logger", () => ({ logger: { error: vi.fn() } }));

const model = (id: number) =>
  ({
    id,
    name: "model",
    file: { url: "https://example.org/scene.glb" },
  }) as ResourceInfo;
const cover = { id: 88, url: "https://example.org/scene.png" };
const screenshot = new Blob(["image"], { type: "image/png" });
function pending<T>() {
  let resolve!: (data: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

let unmount: (() => void) | undefined;
const mount = (preview = false) => {
  const items = ref([model(1), model(2)]);
  const panelVisible = ref(preview);
  const current = ref<ResourceInfo | null>(preview ? model(1) : null);
  const update = vi.fn();
  let capturePreview!: ReturnType<typeof useModelThumbnails>["capturePreview"];
  const app = createApp({
    setup() {
      ({ capturePreview } = useModelThumbnails({
        items,
        loading: ref(false),
        panelVisible,
        current,
        update,
      }));
      return () => null;
    },
  });
  app.mount(document.createElement("div"));
  unmount = () => {
    app.unmount();
    unmount = undefined;
  };
  return { items, panelVisible, current, update, capturePreview };
};

describe("model thumbnail lifecycle", () => {
  let hidden = false;
  beforeEach(() => {
    hidden = false;
    vi.useFakeTimers();
    vi.clearAllMocks();
    vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
    mocks.store.fileMD5.mockResolvedValue("hash");
    mocks.store.fileHas.mockResolvedValue(true);
    mocks.store.fileUrl.mockReturnValue(cover.url);
    mocks.createFile.mockResolvedValue({ data: { id: cover.id } });
    mocks.read.mockImplementation(async (id: number) => ({
      data: { ...model(id), image: cover },
    }));
  });
  afterEach(() => {
    unmount?.();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("defers hidden tabs and reuses covers already available on the server", async () => {
    hidden = true;
    const { update } = mount();
    await vi.advanceTimersByTimeAsync(300);
    expect(mocks.read).not.toHaveBeenCalled();
    hidden = false;
    document.dispatchEvent(new Event("visibilitychange"));
    await nextTick();
    await vi.advanceTimersByTimeAsync(200);
    expect(update.mock.calls).toEqual([
      [1, cover],
      [2, cover],
    ]);
    expect(mocks.render).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it.each(["page", "panel", "unmount"])(
    "cancels stale background reads on %s changes",
    async (reason) => {
      const read = pending<{ data: ResourceInfo }>();
      mocks.read.mockReturnValueOnce(read.promise);
      const { items, panelVisible, update } = mount();
      await vi.advanceTimersByTimeAsync(200);
      const signal = mocks.read.mock.calls[0][2];
      if (reason === "page") items.value = [model(3)];
      if (reason === "panel") panelVisible.value = true;
      if (reason === "unmount") unmount?.();
      await nextTick();
      expect(signal.aborted).toBe(true);
      read.resolve({ data: model(1) });
      await vi.advanceTimersByTimeAsync(1);
      expect(mocks.read).toHaveBeenCalledOnce();
      expect(mocks.render).not.toHaveBeenCalled();
      expect(update).not.toHaveBeenCalled();
    }
  );

  it("rejects a stale screenshot when the same ID is reopened", async () => {
    const { capturePreview, current } = mount(true);
    const image = pending<Blob>();
    const work = capturePreview(() => image.promise);
    current.value = model(1);
    image.resolve(screenshot);
    await work;
    expect(mocks.store.fileMD5).not.toHaveBeenCalled();
  });

  it("deduplicates concurrent preview captures and commits the confirmed cover", async () => {
    const { capturePreview, update } = mount(true);
    const capture = vi.fn(async () => screenshot);
    await Promise.all([capturePreview(capture), capturePreview(capture)]);
    expect(capture).toHaveBeenCalledOnce();
    expect(mocks.update).toHaveBeenCalledOnce();
    expect(mocks.update).toHaveBeenCalledWith("1", { image_id: cover.id });
    expect(update).toHaveBeenCalledWith(1, expect.objectContaining(cover));
  });

  it("skips the model update when file registration returns an invalid ID", async () => {
    const { capturePreview } = mount(true);
    mocks.createFile.mockResolvedValueOnce({ data: { id: -1 } });
    await capturePreview(async () => screenshot);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("does not attach an image if its file registration outlives the panel", async () => {
    const { capturePreview, panelVisible } = mount(true);
    mocks.createFile.mockImplementationOnce(async () => {
      panelVisible.value = false;
      return { data: { id: cover.id } };
    });
    await capturePreview(async () => screenshot);
    expect(mocks.createFile).toHaveBeenCalledOnce();
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
