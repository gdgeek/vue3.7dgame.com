import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, defineComponent, nextTick } from "vue";
import type { metaInfo } from "@/api/v1/meta";
import type { CardInfo } from "@/utils/types";

const mocks = vi.hoisted(() => ({
  getVerses: vi.fn(async () => ({ data: [], headers: {} })),
  getMetas: vi.fn(),
  getMeta: vi.fn(),
  getVerse: vi.fn(),
  putMeta: vi.fn(),
  deleteMeta: vi.fn(),
  postMeta: vi.fn(),
  getPicture: vi.fn(),
  postFile: vi.fn(),
  prompt: vi.fn(),
  confirm: vi.fn(),
  error: vi.fn(),
  fileMD5: vi.fn(),
  publicHandler: vi.fn(),
  fileHas: vi.fn(),
  fileUpload: vi.fn(),
  fileUrl: vi.fn(),
}));

vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("vue-i18n", () => ({
  useI18n: () => ({
    t: (key: string) => (key === "meta.list.copySuffix" ? " - 副本" : key),
  }),
}));
vi.mock("@/api/v1/meta", () => ({
  getMetas: mocks.getMetas,
  getMeta: mocks.getMeta,
  putMeta: mocks.putMeta,
  deleteMeta: mocks.deleteMeta,
  postMeta: mocks.postMeta,
  putMetaCode: vi.fn(),
}));
vi.mock("@/api/v1/verse", () => ({
  getVerses: mocks.getVerses,
  getVerse: mocks.getVerse,
}));
vi.mock("@/api/v1/resources/index", () => ({ getPicture: mocks.getPicture }));
vi.mock("@/api/v1/files", () => ({ postFile: mocks.postFile }));
vi.mock("@/components/Dialog", () => ({
  Message: { error: mocks.error, success: vi.fn(), info: vi.fn() },
  MessageBox: { prompt: mocks.prompt, confirm: mocks.confirm },
}));
vi.mock("@/store/modules/config", () => ({
  useFileStore: () => ({
    store: {
      fileMD5: mocks.fileMD5,
      publicHandler: mocks.publicHandler,
      fileHas: mocks.fileHas,
      fileUpload: mocks.fileUpload,
      fileUrl: mocks.fileUrl,
    },
  }),
}));
vi.mock("@/utils/utilityFunctions", () => ({
  convertToLocalTime: (value: string) => value,
}));
vi.mock("@/components/StandardPage", () => {
  const empty = defineComponent({ template: "<div />" });
  return {
    PageActionBar: empty,
    ViewContainer: defineComponent({
      props: { items: Array },
      template: `<div class="cards"><div v-for="item in items" :key="item.id" :data-id="item.id">
        {{ item.title }}<img v-if="item.image" :src="item.image.url" />
      </div></div>`,
    }),
    PagePagination: empty,
    EmptyState: empty,
    StandardCard: empty,
    ResourceScopeFilter: empty,
    DetailPanel: defineComponent({
      props: { modelValue: Boolean, name: String, loading: Boolean },
      template: `<section v-if="modelValue" class="detail" :data-loading="loading">
        <h2>{{name}}</h2><slot name="preview" />
      </section>`,
    }),
  };
});
vi.mock("@/components/TransitionWrapper.vue", () => ({
  default: defineComponent({ template: "<div><slot /></div>" }),
}));
vi.mock("@/components/MrPP/ResourceDialog.vue", () => ({
  default: defineComponent({ template: "<div />" }),
}));
vi.mock("@/components/Meta/SignalInfoPanel.vue", () => ({
  default: defineComponent({ template: "<div />" }),
}));

import MetaList from "@/views/meta/list.vue";

type ListItem = { id: number; title: string; image?: { url: string } };
type ViewState = {
  items: ListItem[];
  displayItems: ListItem[];
  scopedMetas: ListItem[];
  currentMeta: metaInfo | null;
  scopedPage: number;
  loadingSceneDetail: boolean;
  detailLoading: boolean;
  detailVisible: boolean;
  pagination: { current: number };
  handleSceneChange: (id: number | null) => Promise<void>;
  openDetail: (item: { id: number }) => Promise<void>;
  handlePanelClose: () => void;
  namedWindow: (item: ListItem) => Promise<void>;
  handleRename: (title: string) => Promise<void>;
  deletedWindow: (item: { id: number }, reset: () => void) => Promise<void>;
  handleDelete: () => Promise<void>;
  handleCopy: () => Promise<void>;
  copyWindow: (item: ListItem) => Promise<void>;
  onResourceSelected: (item: CardInfo) => Promise<void>;
  handleCoverUpload: (event: Event) => Promise<void>;
  handlePageChangeWithScope: (page: number) => void;
  handleSearchWithScope: (search: string) => void;
  handleSortChangeWithScope: (sort: string) => void;
};

const meta = (id: number, title = `Entity ${id}`) =>
  ({
    id,
    title,
    image: { id: id * 10, url: `old-${id}.png` },
    resources: [{ id: 99 }],
    verseMetas: [{ verse_id: 3 }],
  }) as metaInfo;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

async function flush() {
  for (let index = 0; index < 10; index++) await Promise.resolve();
  await nextTick();
}

let cleanup: (() => void) | undefined;
let serverItems: metaInfo[];
async function mountView() {
  const el = document.createElement("div");
  document.body.appendChild(el);
  const app = createApp(MetaList);
  app.config.globalProperties.$t = (key: string) => key;
  app.config.warnHandler = () => {};
  app.mount(el);
  cleanup = () => {
    app.unmount();
    el.remove();
  };
  await flush();
  return { el, view: app._instance!.setupState as unknown as ViewState };
}

beforeEach(() => {
  vi.clearAllMocks();
  serverItems = [meta(1), meta(2)];
  mocks.getMetas.mockImplementation(async (_sort, search = "", page = 1) => {
    const filtered = serverItems.filter((item) => item.title.includes(search));
    return {
      data: filtered.slice((page - 1) * 24, page * 24),
      headers: {
        "x-pagination-current-page": String(page),
        "x-pagination-page-count": String(Math.ceil(filtered.length / 24)),
        "x-pagination-total-count": String(filtered.length),
        "x-pagination-per-page": "24",
      },
    };
  });
  mocks.getMeta.mockImplementation(async (id) => ({ data: meta(Number(id)) }));
  mocks.getVerse.mockResolvedValue({ data: { metas: [meta(1), meta(2)] } });
  mocks.putMeta.mockImplementation(async (id, patch) => {
    serverItems = serverItems.map((item) =>
      item.id === Number(id) ? { ...item, ...patch } : item
    );
    return { data: {} };
  });
  mocks.deleteMeta.mockImplementation(async (id) => {
    serverItems = serverItems.filter((item) => item.id !== Number(id));
    return { data: {} };
  });
  mocks.confirm.mockResolvedValue(undefined);
  mocks.prompt.mockResolvedValue({ value: "Renamed" });
  mocks.getPicture.mockResolvedValue({ data: { image_id: 77 } });
  mocks.fileMD5.mockResolvedValue("md5");
  mocks.publicHandler.mockResolvedValue({});
  mocks.fileHas.mockResolvedValue(true);
  mocks.fileUrl.mockReturnValue("uploaded.png");
  mocks.postFile.mockResolvedValue({ data: { id: 88 } });
});
afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  vi.useRealTimers();
});

describe("active entity list asynchronous updates", () => {
  it("does not download every scene to show the unfiltered entity list", async () => {
    await mountView();
    expect(mocks.getMetas).toHaveBeenCalledOnce();
    expect(mocks.getVerses).not.toHaveBeenCalled();
  });
  it("keeps scene, global list and open detail in sync when renaming", async () => {
    const { el, view } = await mountView();
    await view.handleSceneChange(3);
    expect(mocks.getVerse.mock.calls[0][1].split(",")).toContain("metas.image");
    await view.openDetail({ id: 1 });
    await view.namedWindow({ id: 1, title: "Entity 1" });
    await flush();
    expect(view.items[0].title).toBe("Renamed");
    expect(view.scopedMetas[0].title).toBe("Renamed");
    expect(el.querySelector(".detail h2")?.textContent).toBe("Renamed");
    await view.handleRename("Detail rename");
    await flush();
    expect(view.items[0].title).toBe("Detail rename");
    expect(view.scopedMetas[0].title).toBe("Detail rename");
    expect(view.currentMeta?.title).toBe("Detail rename");
  });

  it("discards scene A after B or all scenes have been selected", async () => {
    const { view } = await mountView();
    const a = deferred<{ data: { metas: metaInfo[] } }>();
    const b = deferred<{ data: { metas: metaInfo[] } }>();
    mocks.getVerse
      .mockReturnValueOnce(a.promise)
      .mockReturnValueOnce(b.promise);
    const readA = view.handleSceneChange(3);
    const readB = view.handleSceneChange(4);
    a.resolve({ data: { metas: [meta(1)] } });
    await readA;
    expect(view.loadingSceneDetail).toBe(true);
    expect(view.scopedMetas).toEqual([]);
    await view.handleSceneChange(null);
    b.resolve({ data: { metas: [meta(2)] } });
    await readB;
    expect(view.loadingSceneDetail).toBe(false);
    expect(view.scopedMetas).toEqual([]);
    expect(mocks.getVerse.mock.calls[0][3].aborted).toBe(true);
    expect(mocks.getVerse.mock.calls[1][3].aborted).toBe(true);
    expect(mocks.getVerse.mock.calls[0][4]).toEqual({ skipErrorMessage: true });
  });

  it("keeps only the latest detail and discards reads after closing", async () => {
    const { view } = await mountView();
    const a = deferred<{ data: metaInfo }>();
    const b = deferred<{ data: metaInfo }>();
    mocks.getMeta.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise);
    const readA = view.openDetail({ id: 1 });
    const readB = view.openDetail({ id: 2 });
    a.resolve({ data: meta(1) });
    await readA;
    expect(view.currentMeta).toBeNull();
    expect(view.detailLoading).toBe(true);
    b.resolve({ data: meta(2) });
    await readB;
    expect(view.currentMeta?.id).toBe(2);
    const pending = deferred<{ data: metaInfo }>();
    mocks.getMeta.mockReturnValueOnce(pending.promise);
    const readClosed = view.openDetail({ id: 1 });
    view.handlePanelClose();
    pending.resolve({ data: meta(1) });
    await readClosed;
    expect(view.currentMeta).toBeNull();
    expect(view.detailVisible).toBe(false);
    expect(view.detailLoading).toBe(false);
    expect(mocks.getMeta.mock.calls[0][3]).toEqual({ skipErrorMessage: true });
  });

  it("ignores stale detail failures while a later detail is loading", async () => {
    const { view } = await mountView();
    const a = deferred<{ data: metaInfo }>();
    const b = deferred<{ data: metaInfo }>();
    mocks.getMeta.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise);
    const readA = view.openDetail({ id: 1 });
    const readB = view.openDetail({ id: 2 });
    a.reject(new Error("old failure"));
    await readA;
    expect(mocks.error).not.toHaveBeenCalled();
    expect(view.detailLoading).toBe(true);
    b.resolve({ data: meta(2) });
    await readB;
  });

  it("binds a pending rename to its original entity", async () => {
    const { view } = await mountView();
    await view.handleSceneChange(3);
    await view.openDetail({ id: 1 });
    const write = deferred<{ data: object }>();
    mocks.putMeta.mockReturnValueOnce(write.promise);
    const rename = view.handleRename("A renamed");
    await view.openDetail({ id: 2 });
    write.resolve({ data: {} });
    await rename;
    expect(mocks.putMeta).toHaveBeenLastCalledWith("1", { title: "A renamed" });
    expect(view.currentMeta?.title).toBe("Entity 2");
    expect(view.scopedMetas[0].title).toBe("A renamed");
  });

  it("updates an entity cover without replacing a newly selected detail", async () => {
    const { view } = await mountView();
    await view.handleSceneChange(3);
    await view.openDetail({ id: 1 });
    const picture = deferred<{ data: { image_id: number } }>();
    mocks.getPicture.mockReturnValueOnce(picture.promise);
    const cover = view.onResourceSelected({
      id: 10,
      type: "picture",
    } as CardInfo);
    await view.openDetail({ id: 2 });
    const updated = meta(1);
    updated.image = { ...updated.image, url: "new-cover.png" };
    serverItems[0] = updated;
    mocks.getMeta.mockResolvedValueOnce({ data: updated });
    picture.resolve({ data: { image_id: 77 } });
    await cover;
    await flush();
    expect(mocks.putMeta).toHaveBeenLastCalledWith("1", { image_id: 77 });
    expect(view.currentMeta?.id).toBe(2);
    expect(view.currentMeta?.image.url).toBe("old-2.png");
    expect(view.scopedMetas[0].image?.url).toBe("new-cover.png");
    expect(view.items[0].image?.url).toBe("new-cover.png");
  });

  it("binds local cover upload to its original entity and retains detail expansions", async () => {
    const { view } = await mountView();
    await view.handleSceneChange(3);
    await view.openDetail({ id: 1 });
    const md5 = deferred<string>();
    mocks.fileMD5.mockReturnValueOnce(md5.promise);
    const input = {
      files: [new File(["image"], "cover.png", { type: "image/png" })],
      value: "cover.png",
    };
    const upload = view.handleCoverUpload({
      target: input,
    } as unknown as Event);
    await view.openDetail({ id: 2 });
    const updated = meta(1);
    updated.image = { ...updated.image, url: "uploaded.png" };
    serverItems[0] = updated;
    mocks.getMeta.mockResolvedValueOnce({ data: updated });
    md5.resolve("md5");
    await upload;
    expect(mocks.putMeta).toHaveBeenLastCalledWith("1", { image_id: 88 });
    expect(view.currentMeta?.id).toBe(2);
    expect(view.currentMeta?.resources).toEqual([{ id: 99 }]);
    expect(view.scopedMetas[0].image?.url).toBe("uploaded.png");
    expect(input.value).toBe("");
  });

  it("removes a confirmed deletion from all caches and closes its detail", async () => {
    const { view } = await mountView();
    await view.handleSceneChange(3);
    await view.openDetail({ id: 1 });
    await view.deletedWindow({ id: 1 }, vi.fn());
    expect(view.scopedMetas.map((item) => item.id)).toEqual([2]);
    expect(view.items.map((item) => item.id)).toEqual([2]);
    expect(view.currentMeta).toBeNull();
    expect(view.detailVisible).toBe(false);
  });

  it("retains failed deletions and the detail panel", async () => {
    const { view } = await mountView();
    await view.handleSceneChange(3);
    await view.openDetail({ id: 1 });
    mocks.deleteMeta.mockRejectedValueOnce(new Error("delete failed"));
    await view.handleDelete();
    expect(view.scopedMetas).toHaveLength(2);
    expect(view.items).toHaveLength(2);
    expect(view.currentMeta?.id).toBe(1);
    expect(view.detailVisible).toBe(true);
  });

  it("deletes the confirmed entity even if detail changed during confirmation", async () => {
    const { view } = await mountView();
    await view.handleSceneChange(3);
    await view.openDetail({ id: 1 });
    const confirm = deferred<void>();
    mocks.confirm.mockReturnValueOnce(confirm.promise);
    const deleting = view.handleDelete();
    await view.openDetail({ id: 2 });
    confirm.resolve();
    await deleting;
    expect(mocks.deleteMeta).toHaveBeenLastCalledWith("1");
    expect(view.currentMeta?.id).toBe(2);
    expect(view.detailVisible).toBe(true);
    expect(view.scopedMetas.map((item) => item.id)).toEqual([2]);
  });

  it("moves the scoped list back from an empty last page after deletion", async () => {
    const { view } = await mountView();
    const metas = Array.from({ length: 25 }, (_, index) => meta(index + 1));
    mocks.getVerse.mockResolvedValueOnce({ data: { metas } });
    await view.handleSceneChange(3);
    view.handlePageChangeWithScope(2);
    await view.deletedWindow({ id: 25 }, vi.fn());
    await flush();
    expect(view.scopedPage).toBe(1);
    expect(view.scopedMetas).toHaveLength(24);
  });

  it("reloads the previous global page when the last item is deleted", async () => {
    serverItems = Array.from({ length: 25 }, (_, index) => meta(index + 1));
    const { view } = await mountView();
    view.handlePageChangeWithScope(2);
    await flush();
    expect(view.items.map((item) => item.id)).toEqual([25]);
    await view.deletedWindow({ id: 25 }, vi.fn());
    expect(view.pagination.current).toBe(1);
    expect(view.items).toHaveLength(24);
  });

  it("does not resurrect mutations from an already pending scene read", async () => {
    const { view } = await mountView();
    await view.openDetail({ id: 1 });
    const scene = deferred<{ data: { metas: metaInfo[] } }>();
    mocks.getVerse.mockReturnValueOnce(scene.promise);
    const read = view.handleSceneChange(3);
    await view.handleRename("Renamed during read");
    await view.deletedWindow({ id: 2 }, vi.fn());
    scene.resolve({ data: { metas: [meta(1), meta(2)] } });
    await read;
    expect(view.scopedMetas.map((item) => [item.id, item.title])).toEqual([
      [1, "Renamed during read"],
    ]);
  });

  it("invalidates a pending detail when its row is deleted", async () => {
    const { view } = await mountView();
    const detail = deferred<{ data: metaInfo }>();
    mocks.getMeta.mockReturnValueOnce(detail.promise);
    const read = view.openDetail({ id: 1 });
    await view.deletedWindow({ id: 1 }, vi.fn());
    detail.resolve({ data: meta(1) });
    await read;
    expect(view.currentMeta).toBeNull();
    expect(view.detailVisible).toBe(false);
  });

  it("retains resources and scene relations when only a cover was reloaded", async () => {
    const { view } = await mountView();
    await view.openDetail({ id: 1 });
    const updated = meta(1);
    mocks.getMeta.mockResolvedValueOnce({
      data: {
        id: 1,
        title: "Entity 1",
        image_id: 77,
        image: { url: "new.png" },
      },
    });
    await view.onResourceSelected({ id: 10, type: "picture" } as CardInfo);
    expect(view.currentMeta?.resources).toEqual(updated.resources);
    expect(view.currentMeta?.verseMetas).toEqual(updated.verseMetas);
    expect(view.currentMeta?.image_id).toBe(77);
    expect(view.currentMeta?.image.url).toBe("new.png");
  });

  it("keeps a newer detail loading when an earlier cover update completes", async () => {
    const { view } = await mountView();
    await view.openDetail({ id: 1 });
    const picture = deferred<{ data: { image_id: number } }>();
    mocks.getPicture.mockReturnValueOnce(picture.promise);
    const cover = view.onResourceSelected({
      id: 10,
      type: "picture",
    } as CardInfo);
    const laterDetail = deferred<{ data: metaInfo }>();
    mocks.getMeta.mockReturnValueOnce(laterDetail.promise);
    const readB = view.openDetail({ id: 2 });
    picture.resolve({ data: { image_id: 77 } });
    await cover;
    expect(view.detailLoading).toBe(true);
    expect(view.currentMeta).toBeNull();
    laterDetail.resolve({ data: meta(2) });
    await readB;
    expect(view.currentMeta?.id).toBe(2);
  });

  it("retains a row rename that completed during a detail read", async () => {
    const { view } = await mountView();
    const pending = deferred<{ data: metaInfo }>();
    mocks.getMeta.mockReturnValueOnce(pending.promise);
    const read = view.openDetail({ id: 1 });
    await view.namedWindow({ id: 1, title: "Entity 1" });
    pending.resolve({ data: meta(1) });
    await read;
    expect(view.currentMeta?.title).toBe("Renamed");
  });

  it("copies the entity selected when the confirmation opened", async () => {
    const { view } = await mountView();
    await view.openDetail({ id: 1 });
    const prompt = deferred<{ value: string }>();
    mocks.prompt.mockReturnValueOnce(prompt.promise);
    mocks.postMeta.mockResolvedValueOnce({ data: { id: 3 } });
    const copying = view.handleCopy();
    await view.openDetail({ id: 2 });
    prompt.resolve({ value: "Copy of A" });
    await copying;
    expect(mocks.getMeta).toHaveBeenLastCalledWith(1, {
      expand: "image,author,metaCode",
    });
    expect(mocks.postMeta).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Copy of A", image_id: undefined })
    );
    expect(view.currentMeta?.id).toBe(2);
  });

  it.each(["detail", "row"])(
    "refreshes the %s clone suggestion on each copy and respects a custom confirmed name",
    async (entry) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(2026, 9, 24, 14, 5, 6));
      serverItems = [meta(1, "组件_2026-06-30_11-00-05")];
      mocks.getMeta.mockImplementation(async (id) => ({
        data: serverItems.find((item) => item.id === Number(id)),
      }));
      mocks.postMeta.mockImplementation(async (input) => {
        const created = meta(serverItems.length + 1, input.title);
        serverItems.push(created);
        return { data: created };
      });
      mocks.prompt.mockImplementation(
        async (_message, _title, options: { defaultValue: string }) => ({
          value: options.defaultValue,
        })
      );
      const { view } = await mountView();
      const copy = async (item: metaInfo) => {
        if (entry === "detail") {
          await view.openDetail(item);
          await view.handleCopy();
        } else {
          await view.copyWindow(item);
        }
      };

      await copy(serverItems[0]);
      const firstName = "组件_2026-10-24_14-05-06";
      expect(mocks.postMeta.mock.calls[0][0].title).toBe(firstName);

      vi.setSystemTime(new Date(2026, 9, 24, 14, 6, 7));
      await copy(serverItems[1]);
      const secondName = "组件_2026-10-24_14-06-07";
      expect(mocks.prompt.mock.calls[1][2].defaultValue).toBe(secondName);
      expect(mocks.postMeta.mock.calls[1][0].title).toBe(secondName);

      mocks.prompt.mockResolvedValueOnce({ value: "用户指定的组件名称" });
      await copy(serverItems[2]);
      expect(mocks.postMeta.mock.calls[2][0].title).toBe("用户指定的组件名称");
    }
  );

  it("invalidates pending scene and detail reads when leaving the page", async () => {
    const { view } = await mountView();
    const scene = deferred<{ data: { metas: metaInfo[] } }>();
    const detail = deferred<{ data: metaInfo }>();
    mocks.getVerse.mockReturnValueOnce(scene.promise);
    mocks.getMeta.mockReturnValueOnce(detail.promise);
    const readScene = view.handleSceneChange(3);
    const readDetail = view.openDetail({ id: 1 });
    cleanup?.();
    cleanup = undefined;
    expect(mocks.getVerse.mock.calls[0][3].aborted).toBe(true);
    expect(mocks.getMeta.mock.calls[0][2].aborted).toBe(true);
    scene.resolve({ data: { metas: [meta(1)] } });
    detail.resolve({ data: meta(1) });
    await Promise.all([readScene, readDetail]);
    expect(view.currentMeta).toBeNull();
    expect(view.scopedMetas).toEqual([]);
  });

  it.each(["detail", "row"])(
    "clamps an empty final search page after a %s rename moves the row out",
    async (source) => {
      serverItems = Array.from({ length: 25 }, (_, index) =>
        meta(index + 1, `Needle ${index + 1}`)
      );
      const { view } = await mountView();
      view.handleSearchWithScope("Needle");
      await flush();
      view.handlePageChangeWithScope(2);
      await flush();
      expect(view.items.map((item) => item.id)).toEqual([25]);
      if (source === "detail") {
        await view.openDetail({ id: 25 });
        await view.handleRename("Outside result");
      } else {
        mocks.prompt.mockResolvedValueOnce({ value: "Outside result" });
        await view.namedWindow({ id: 25, title: "Needle 25" });
      }
      expect(view.pagination.current).toBe(1);
      expect(view.items).toHaveLength(24);
      expect(view.items.every((item) => item.title.includes("Needle"))).toBe(
        true
      );
    }
  );

  it("reorders scoped metas using the timestamp confirmed by the rename write", async () => {
    const { view } = await mountView();
    const first = { ...meta(1), updated_at: "2026-10-16T00:00:00Z" };
    const second = { ...meta(2), updated_at: "2026-10-17T00:00:00Z" };
    mocks.getVerse.mockResolvedValueOnce({ data: { metas: [first, second] } });
    await view.handleSceneChange(3);
    view.handleSortChangeWithScope("-updated_at");
    expect(view.displayItems.map((item) => item.id)).toEqual([2, 1]);
    await view.openDetail({ id: 1 });
    const readsBefore = mocks.getMeta.mock.calls.length;
    mocks.putMeta.mockResolvedValueOnce({
      data: { title: "Server title", updated_at: "2026-10-18T00:00:00Z" },
    });
    await view.handleRename("Requested title");
    expect(view.displayItems.map((item) => item.id)).toEqual([1, 2]);
    expect(view.currentMeta?.title).toBe("Server title");
    expect(view.currentMeta?.updated_at).toBe("2026-10-18T00:00:00Z");
    expect(mocks.getMeta).toHaveBeenCalledTimes(readsBefore);
  });

  it("fetches only a missing rename timestamp and preserves expanded detail relations", async () => {
    const { view } = await mountView();
    await view.handleSceneChange(3);
    await view.openDetail({ id: 1 });
    mocks.getMeta.mockResolvedValueOnce({
      data: { id: 1, updated_at: "2026-10-18T00:00:00Z" },
    });
    await view.handleRename("Renamed");
    expect(mocks.getMeta).toHaveBeenLastCalledWith(1, {
      fields: "id,updated_at",
    });
    expect(view.currentMeta?.resources).toEqual([{ id: 99 }]);
    expect(view.currentMeta?.verseMetas).toEqual([{ verse_id: 3 }]);
    expect(view.scopedMetas[0]).toEqual(
      expect.objectContaining({
        title: "Renamed",
        updated_at: "2026-10-18T00:00:00Z",
      })
    );
  });
});
