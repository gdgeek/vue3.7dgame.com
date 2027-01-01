import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, ref } from "vue";
import type { ResourceInfo } from "@/api/v1/resources/model";
import { useModelThumbnails } from "../useModelThumbnails";

const readModel = vi.hoisted(() => vi.fn());
vi.mock("@/api/v1/resources/index", () => ({
  getPolygen: readModel,
  putPolygen: vi.fn(),
}));
vi.mock("@/api/v1/files", () => ({ postFile: vi.fn() }));
vi.mock("@/store/modules/config", () => ({
  useFileStore: () => ({ store: {} }),
}));

const model = (id: number, url?: string) =>
  ({
    id,
    image: url === undefined ? undefined : { url },
  }) as ResourceInfo;

describe("polygen thumbnail refresh logic", () => {
  let unmount: () => void;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    readModel.mockReset().mockImplementation(async (id: number) => ({
      data: model(id, "/confirmed.png"),
    }));
  });
  afterEach(() => {
    unmount();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function mount(items: ResourceInfo[], preview = false) {
    const current = ref<ResourceInfo | null>(preview ? items[0] : null);
    let capturePreview!: ReturnType<
      typeof useModelThumbnails
    >["capturePreview"];
    const app = createApp({
      setup() {
        ({ capturePreview } = useModelThumbnails({
          items: ref(items),
          loading: ref(false),
          panelVisible: ref(preview),
          current,
          update: vi.fn(),
        }));
        return () => null;
      },
    });
    app.mount(document.createElement("div"));
    unmount = () => app.unmount();
    return { current, capturePreview };
  }

  it("only refreshes missing covers, including an empty URL, and preserves JPEGs", async () => {
    mount([
      model(1, "/old.jpg"),
      model(2, "/old.JPEG?revision=3"),
      model(3),
      model(4, ""),
      model(5, "/cover.webp"),
    ]);
    await vi.advanceTimersByTimeAsync(500);
    expect(readModel.mock.calls.map(([id]) => id)).toEqual([3, 4]);
  });

  it("never replaces a legacy JPEG from a preview screenshot", async () => {
    const { current, capturePreview } = mount(
      [model(1, "/old.jpg?size=2")],
      true
    );
    const screenshot = vi.fn(async () => new Blob(["preview"]));
    await capturePreview(screenshot);
    expect(screenshot).not.toHaveBeenCalled();
    current.value = model(2, "");
    const pending = capturePreview(screenshot);
    expect(screenshot).toHaveBeenCalledOnce();
    current.value = null;
    await pending;
  });
});
