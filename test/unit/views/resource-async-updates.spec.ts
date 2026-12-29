import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, defineComponent, nextTick, reactive, ref } from "vue";
import type { ResourceInfo } from "@/api/v1/resources/model";
import { useSelection } from "@/composables/useSelection";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  create: vi.fn(),
  list: vi.fn(),
  put: vi.fn(),
  remove: vi.fn(),
  confirm: vi.fn(),
  prompt: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
}));

let page: ReturnType<typeof makePage>;
let scope: ReturnType<typeof makeScope>;
const route = reactive({ path: "/resources", query: {} });

vi.mock("vue-router", () => ({
  useRoute: () => route,
  useRouter: () => ({ replace: vi.fn() }),
}));
vi.mock("vue-i18n", () => ({
  useI18n: () => ({
    t: (key: string, params?: { count?: number }) =>
      params?.count === undefined ? key : `${key}:${params.count}`,
  }),
}));
vi.mock("element-plus", () => ({
  ElMessageBox: { confirm: mocks.confirm },
}));
vi.mock("@/components/Dialog", () => ({
  Message: { success: mocks.success, error: mocks.error, info: mocks.info },
  MessageBox: { confirm: mocks.confirm, prompt: mocks.prompt },
}));
vi.mock("@/components/StandardPage", () => {
  const stub = defineComponent({ template: "<div />" });
  return {
    PageActionBar: stub,
    ViewContainer: stub,
    PagePagination: stub,
    EmptyState: stub,
    StandardCard: stub,
    DetailPanel: stub,
    ResourceScopeFilter: stub,
  };
});
vi.mock("@/components/StandardPage/StandardUploadDialog.vue", () => ({
  default: defineComponent({ template: "<div />" }),
}));
// 详情面板已替换为桩组件，避免音视频的字幕插槽在导入时初始化真实路由和权限仓库。
vi.mock("@/views/subtitle/MediaSubtitleBinding.vue", () => ({
  default: defineComponent({ template: "<div />" }),
}));
vi.mock("@/components/PolygenView.vue", () => ({
  default: defineComponent({ template: "<div />" }),
}));
vi.mock("@/components/TransitionWrapper.vue", () => ({
  default: defineComponent({ template: "<div><slot /></div>" }),
}));
vi.mock("@/api/v1/resources/index", () => ({
  getPictures: mocks.list,
  getAudios: mocks.list,
  getVideos: mocks.list,
  getPolygens: mocks.list,
  getPicture: mocks.get,
  getAudio: mocks.get,
  getVideo: mocks.get,
  getPolygen: mocks.get,
  putPicture: mocks.put,
  putAudio: mocks.put,
  putVideo: mocks.put,
  putPolygen: mocks.put,
  deletePicture: mocks.remove,
  deleteAudio: mocks.remove,
  deleteVideo: mocks.remove,
  deletePolygen: mocks.remove,
  postPicture: mocks.create,
  postAudio: mocks.create,
  postVideo: mocks.create,
  postPolygen: mocks.create,
}));
vi.mock("@/composables/usePageData", () => ({
  usePageData: ({ fetchFn }: { fetchFn: typeof page.fetch }) => {
    page.fetch = fetchFn;
    return page;
  },
}));
vi.mock("@/composables/useResourceScopeFilter", () => ({
  useResourceScopeFilter: () => scope,
}));
vi.mock("@/composables/useWebMcpUploadIntent", () => ({
  useWebMcpUploadIntent: () => (create: () => Promise<unknown>) => create(),
}));
vi.mock("@/api/v1/files", () => ({ postFile: vi.fn() }));
vi.mock("@/store/modules/config", () => ({
  useFileStore: () => ({ store: {} }),
}));
vi.mock("@/utils/modelProcessor", () => ({
  generateModelThumbnailFromUrl: vi.fn(),
}));
vi.mock("@/utils/downloadHelper", () => ({
  downloadResource: vi.fn(),
  downloadResources: vi.fn(),
}));
vi.mock("@/utils/utilityFunctions", () => ({
  convertToLocalTime: (value: string) => value,
  formatFileSize: (value: number) => String(value),
  getResourceFormat: () => "glb",
  getDefaultAvatarUrl: () => "",
}));
vi.mock("@/assets/js/helper", () => ({ printVector2: vi.fn() }));
vi.mock("@/utils/helper", () => ({ toHttps: (value: string) => value }));
vi.mock("@/utils/logger", () => ({ logger: { error: vi.fn() } }));
vi.mock("@/utils/resourceGrid", () => ({
  denseResourceBreakpoints: {},
  denseResourceCardGutter: 0,
  getAspectRatioFromInfo: vi.fn(),
}));

const resource = (id: number, name = `resource-${id}`): ResourceInfo =>
  ({
    id,
    name,
    info: "{}",
    image: { url: `https://example.test/${id}.png` },
    file: { filename: `${id}.glb`, url: `https://example.test/${id}.glb` },
  }) as ResourceInfo;

function makePage() {
  return {
    fetch: async (_params: {
      sort: string;
      search: string;
      page: number;
    }) => {},
    items: ref<ResourceInfo[]>([resource(1), resource(2), resource(3)]),
    loadFailed: ref(false),
    filtered: ref(false),
    loading: ref(false),
    pagination: reactive({ current: 2 }),
    viewMode: ref("grid"),
    totalPages: ref(2),
    refresh: vi.fn(async () => {}),
    refreshAfterRemoval: vi.fn(async () => {}),
    handleSearch: vi.fn(),
    handleSortChange: vi.fn(),
    handlePageChange: vi.fn(),
    handleViewChange: vi.fn(),
  };
}

function makeScope() {
  return {
    isFilterActive: ref(true),
    scopeFailed: ref(false),
    pagedResources: ref<ResourceInfo[]>([
      resource(1),
      resource(2),
      resource(3),
    ]),
    localPage: ref(2),
    totalPages: ref(2),
    scopeMode: ref("entity"),
    selectedSceneId: ref(8),
    selectedEntityId: ref(9),
    showSceneSelect: ref(true),
    showEntitySelect: ref(true),
    loadingScenes: ref(false),
    loadingSceneDetail: ref(false),
    loadingEntityDetail: ref(false),
    scenes: ref([]),
    entities: ref([]),
    handleScopedSearch: vi.fn(),
    handleScopedSort: vi.fn(),
    handleScopedPageChange: vi.fn(),
    handleSceneChange: vi.fn(),
    handleEntityChange: vi.fn(),
    updateResourceById: vi.fn((id: number, patch: Partial<ResourceInfo>) => {
      const item = scope.pagedResources.value.find((entry) => entry.id === id);
      if (item) Object.assign(item, patch);
    }),
    removeResourcesByIds: vi.fn((ids: Array<number | string>) => {
      scope.pagedResources.value = scope.pagedResources.value.filter(
        (entry) => !ids.includes(entry.id)
      );
    }),
    refreshSelectedScope: vi.fn(async () => {}),
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((accept, fail) => {
    resolve = accept;
    reject = fail;
  });
  return { promise, resolve, reject };
}

interface ResourceView {
  currentPicture?: ResourceInfo | null;
  currentAudio?: ResourceInfo | null;
  currentVideo?: ResourceInfo | null;
  currentPolygen?: ResourceInfo | null;
  detailLoading: boolean;
  detailProperties: Array<{ label: string; value: unknown }>;
  saveResource: (
    name: string,
    id: number,
    count: number,
    done: (id: number) => void,
    effect: undefined,
    info: string,
    image: number
  ) => Promise<void>;
  viewDialogVisible: boolean;
  openViewDialog: (id: number) => Promise<void>;
  handlePanelClose: () => void;
  handleRename: (name: string) => Promise<void>;
  handleDelete: () => Promise<void>;
  namedWindow: (item: ResourceInfo) => Promise<void>;
  deletedWindow: (item: ResourceInfo, reset: () => void) => Promise<void>;
  handleBatchDelete: () => Promise<void>;
  handleSceneChangeWithReset: (id: number | null) => Promise<void>;
  updateDisplayedThumbnail?: (
    id: number,
    image: NonNullable<ResourceInfo["image"]>
  ) => void;
  toggleSelection: ReturnType<typeof useSelection>["toggleSelection"];
  handleSelectAllPage: () => void;
  isSelected: ReturnType<typeof useSelection>["isSelected"];
}

const imports = {
  picture: () => import("@/views/picture/index.vue"),
  audio: () => import("@/views/audio/index.vue"),
  video: () => import("@/views/video/index.vue"),
  polygen: () => import("@/views/polygen/index.vue"),
};
type ResourceKind = keyof typeof imports;

describe.each<ResourceKind>(["picture", "audio", "video", "polygen"])(
  "%s asynchronous resource updates",
  (kind) => {
    const cleanups: Array<() => void> = [];
    const current = (view: ResourceView) =>
      view[
        `current${kind[0].toUpperCase()}${kind.slice(1)}` as keyof ResourceView
      ] as ResourceInfo | null;

    beforeEach(() => {
      vi.clearAllMocks();
      page = makePage();
      scope = makeScope();
      mocks.get.mockReset().mockImplementation(async (id: number) => ({
        data: resource(id),
      }));
      mocks.create.mockReset();
      mocks.put.mockReset().mockResolvedValue({});
      mocks.remove.mockReset().mockResolvedValue({});
      mocks.confirm.mockReset().mockResolvedValue(true);
      mocks.prompt.mockReset().mockResolvedValue({ value: "renamed" });
    });

    afterEach(() =>
      cleanups
        .splice(0)
        .reverse()
        .forEach((cleanup) => cleanup())
    );

    async function mountView() {
      const { default: Component } = await imports[kind]();
      const element = document.createElement("div");
      document.body.appendChild(element);
      const app = createApp(Component);
      app.config.globalProperties.$t = (key: string) => key;
      app.component(
        "FontAwesomeIcon",
        defineComponent({ template: "<span />" })
      );
      for (const name of [
        "el-button",
        "el-checkbox",
        "el-dropdown-item",
        "el-dropdown-menu",
        "el-dropdown",
      ]) {
        app.component(
          name,
          defineComponent({ template: "<div><slot /></div>" })
        );
      }
      const vm = app.mount(element);
      cleanups.push(() => {
        app.unmount();
        element.remove();
      });
      return vm.$.setupState as unknown as ResourceView;
    }

    if (kind === "polygen") {
      it("synchronizes model thumbnails and image IDs with every scope cache", async () => {
        const view = await mountView();
        await view.openViewDialog(1);
        const image = {
          id: 99,
          url: "https://example.test/refreshed.png",
        } as NonNullable<ResourceInfo["image"]>;
        view.updateDisplayedThumbnail!(1, image);
        expect(current(view)).toMatchObject({ id: 1, image, image_id: 99 });
        expect(page.items.value[0]).toMatchObject({ image, image_id: 99 });
        expect(scope.pagedResources.value[0]).toMatchObject({
          image,
          image_id: 99,
        });
        expect(scope.updateResourceById).toHaveBeenCalledWith(1, {
          image,
          image_id: 99,
        });
        expect(mocks.put).not.toHaveBeenCalled();
      });

      it("routes a thumbnail update by resource ID after switching detail", async () => {
        const view = await mountView();
        await view.openViewDialog(2);
        const image = {
          id: 99,
          url: "https://example.test/refreshed.png",
        } as NonNullable<ResourceInfo["image"]>;
        view.updateDisplayedThumbnail!(1, image);
        expect(current(view)).toMatchObject({
          id: 2,
          image: { url: "https://example.test/2.png" },
        });
        expect(page.items.value[0]).toMatchObject({ image, image_id: 99 });
        expect(scope.updateResourceById).toHaveBeenCalledWith(1, {
          image,
          image_id: 99,
        });
      });
    }

    it("deduplicates a pending read and aborts obsolete reads on switch and close", async () => {
      const first = deferred<{ data: ResourceInfo }>();
      const second = deferred<{ data: ResourceInfo }>();
      mocks.get
        .mockReturnValueOnce(first.promise)
        .mockReturnValueOnce(second.promise);
      const view = await mountView();
      const a = view.openViewDialog(1);
      const duplicate = view.openViewDialog(1);
      expect(mocks.get).toHaveBeenCalledTimes(1);
      const signal = mocks.get.mock.calls[0][2] as AbortSignal;
      expect(signal.aborted).toBe(false);
      const b = view.openViewDialog(2);
      expect(signal.aborted).toBe(true);
      view.handlePanelClose();
      expect(mocks.get.mock.calls[1][2].aborted).toBe(true);
      first.reject(new Error("stale"));
      second.reject(new Error("closed"));
      await Promise.all([a, duplicate, b]);
      expect(current(view)).toBeNull();
      expect(mocks.error).not.toHaveBeenCalled();
    });

    it("aborts superseded pages and disposes page and detail reads on unmount", async () => {
      const view = await mountView();
      const params = { sort: "-created_at", search: "", page: 1 };
      await page.fetch(params);
      await page.fetch({ ...params, page: 2 });
      expect(mocks.list.mock.calls[0][4].aborted).toBe(true);
      expect(mocks.list.mock.calls[1][4].aborted).toBe(false);
      const result = deferred<{ data: ResourceInfo }>();
      mocks.get.mockReturnValueOnce(result.promise);
      const opening = view.openViewDialog(1);
      cleanups.pop()!();
      expect(mocks.list.mock.calls[1][4].aborted).toBe(true);
      expect(mocks.get.mock.calls[0][2].aborted).toBe(true);
      result.resolve({ data: resource(1) });
      await opening;
      expect(current(view)).toBeNull();
    });

    it("never exposes panel actions for a different ID returned by the server", async () => {
      const view = await mountView();
      mocks.get.mockResolvedValueOnce({ data: resource(2) });
      await view.openViewDialog(1);
      expect(current(view)).toBeNull();
      expect(view.viewDialogVisible).toBe(false);
      await view.handleDelete();
      expect(mocks.confirm).not.toHaveBeenCalled();
      expect(mocks.remove).not.toHaveBeenCalled();
    });

    it("keeps the basic panel available for invalid or incomplete metadata", async () => {
      const view = await mountView();
      for (const info of [
        "{",
        "null",
        "[]",
        '{"length":"not-a-number","size":7}',
      ]) {
        mocks.get.mockResolvedValueOnce({ data: { ...resource(1), info } });
        await view.openViewDialog(1);
        expect(view.detailProperties.length).toBeGreaterThanOrEqual(3);
        expect(view.detailProperties.map((item) => item.value)).not.toContain(
          "NaNs"
        );
      }
    });

    it("settles each upload once and preserves format-specific cover handling", async () => {
      const view = await mountView();
      const done = vi.fn();
      mocks.create
        .mockResolvedValueOnce({ data: { id: 7 } })
        .mockResolvedValueOnce({ data: {} })
        .mockRejectedValueOnce(new Error("offline"));
      for (let i = 0; i < 3; i++)
        await view.saveResource("test", 2, 3, done, undefined, "{}", 9);
      expect(done.mock.calls).toEqual([[7], [-1], [-1]]);
      expect(mocks.create.mock.calls[0][0]).toEqual({
        file_id: 2,
        name: "test",
        info: "{}",
        ...(kind === "audio" ? {} : { image_id: kind === "picture" ? 2 : 9 }),
      });
    });

    it("uses one confirmation and one delete on duplicate clicks", async () => {
      const view = await mountView();
      await view.openViewDialog(1);
      await Promise.all([view.handleDelete(), view.handleDelete()]);
      expect(mocks.confirm).toHaveBeenCalledTimes(1);
      expect(mocks.remove).toHaveBeenCalledTimes(1);
    });

    it("does not write after a confirmation outlives its page", async () => {
      const view = await mountView();
      const waiting = deferred<boolean>();
      mocks.confirm.mockReturnValueOnce(waiting.promise);
      await view.openViewDialog(1);
      const pending = view.handleDelete();
      cleanups.pop()!();
      waiting.resolve(true);
      await pending;
      expect(mocks.remove).not.toHaveBeenCalled();
    });

    it("preserves a newer scene selection when an earlier scene finishes late", async () => {
      const first = deferred<void>();
      const second = deferred<void>();
      scope.handleSceneChange
        .mockReturnValueOnce(first.promise)
        .mockReturnValueOnce(second.promise);
      const view = await mountView();
      view.toggleSelection(1);
      const changingA = view.handleSceneChangeWithReset(10);
      expect(view.isSelected(1)).toBe(false);
      const changingB = view.handleSceneChangeWithReset(20);
      second.resolve();
      await changingB;
      view.toggleSelection(2);
      first.resolve();
      await changingA;
      expect(view.isSelected(2)).toBe(true);
      expect(page.handleSearch).not.toHaveBeenCalled();
    });

    it("resets an all-resources search at switch time without a late reset", async () => {
      const first = deferred<void>();
      scope.handleSceneChange
        .mockReturnValueOnce(first.promise)
        .mockResolvedValueOnce(undefined);
      const view = await mountView();
      const clearingScene = view.handleSceneChangeWithReset(null);
      expect(page.handleSearch).toHaveBeenCalledWith("");
      expect(page.handleSearch).toHaveBeenCalledTimes(1);
      await view.handleSceneChangeWithReset(20);
      view.toggleSelection(2);
      first.resolve();
      await clearingScene;
      expect(page.handleSearch).toHaveBeenCalledTimes(1);
      expect(view.isSelected(2)).toBe(true);
    });

    it("keeps the newest detail response when opening A then B", async () => {
      const first = deferred<{ data: ResourceInfo }>();
      const second = deferred<{ data: ResourceInfo }>();
      mocks.get
        .mockReturnValueOnce(first.promise)
        .mockReturnValueOnce(second.promise);
      const view = await mountView();
      const openingA = view.openViewDialog(1);
      const openingB = view.openViewDialog(2);
      second.resolve({ data: resource(2) });
      await openingB;
      first.resolve({ data: resource(1) });
      await openingA;
      expect(current(view)?.id).toBe(2);
      expect(view.detailLoading).toBe(false);
    });

    it("ignores old errors and keeps loading until the current detail finishes", async () => {
      const first = deferred<{ data: ResourceInfo }>();
      const second = deferred<{ data: ResourceInfo }>();
      mocks.get
        .mockReturnValueOnce(first.promise)
        .mockReturnValueOnce(second.promise);
      const view = await mountView();
      const openingA = view.openViewDialog(1);
      const openingB = view.openViewDialog(2);
      first.reject(new Error("old failure"));
      await openingA;
      expect(view.detailLoading).toBe(true);
      expect(mocks.error).not.toHaveBeenCalled();
      second.resolve({ data: resource(2) });
      await openingB;
      expect(current(view)?.id).toBe(2);
    });

    it("invalidates in-flight detail reads when the panel closes", async () => {
      const request = deferred<{ data: ResourceInfo }>();
      mocks.get.mockReturnValueOnce(request.promise);
      const view = await mountView();
      const opening = view.openViewDialog(1);
      view.handlePanelClose();
      request.resolve({ data: resource(1) });
      await opening;
      expect(current(view)).toBeNull();
      expect(view.viewDialogVisible).toBe(false);
      expect(view.detailLoading).toBe(false);
    });

    it("renames the captured resource even after switching details", async () => {
      const mutation = deferred<unknown>();
      mocks.put.mockReturnValueOnce(mutation.promise);
      const view = await mountView();
      await view.openViewDialog(1);
      const renaming = view.handleRename("renamed");
      await view.openViewDialog(2);
      mutation.resolve({});
      await renaming;
      expect(mocks.put).toHaveBeenCalledWith("1", { name: "renamed" });
      expect(current(view)).toMatchObject({ id: 2, name: "resource-2" });
      expect(page.items.value[0].name).toBe("renamed");
      expect(scope.pagedResources.value[0].name).toBe("renamed");
      expect(scope.updateResourceById).toHaveBeenCalledWith(1, {
        name: "renamed",
      });
      expect(scope.refreshSelectedScope).toHaveBeenCalledTimes(1);
      expect(page.refreshAfterRemoval).not.toHaveBeenCalled();
      expect(scope.selectedSceneId.value).toBe(8);
      expect(scope.selectedEntityId.value).toBe(9);
      expect(scope.localPage.value).toBe(2);
    });

    it("keeps a card rename when an older detail read finishes afterward", async () => {
      const request = deferred<{ data: ResourceInfo }>();
      mocks.get.mockReturnValueOnce(request.promise);
      const view = await mountView();
      const opening = view.openViewDialog(1);
      await view.namedWindow(resource(1));
      request.resolve({ data: resource(1) });
      await opening;
      expect(current(view)).toMatchObject({ id: 1, name: "renamed" });
      expect(scope.updateResourceById).toHaveBeenCalledWith(1, {
        name: "renamed",
      });
    });

    it("revalidates regular pagination after a rename can leave a searched last page empty", async () => {
      scope.isFilterActive.value = false;
      const view = await mountView();
      await view.openViewDialog(1);
      await view.namedWindow(resource(1));
      expect(current(view)?.name).toBe("renamed");
      expect(page.refreshAfterRemoval).toHaveBeenCalledTimes(1);
      expect(scope.updateResourceById).toHaveBeenCalledWith(1, {
        name: "renamed",
      });
      expect(scope.refreshSelectedScope).not.toHaveBeenCalled();
    });

    it("keeps a confirmed rename successful when scope revalidation fails", async () => {
      scope.refreshSelectedScope.mockRejectedValueOnce(new Error("offline"));
      const view = await mountView();
      await view.openViewDialog(1);
      await view.handleRename("renamed");
      expect(current(view)?.name).toBe("renamed");
      expect(page.items.value[0].name).toBe("renamed");
      expect(scope.pagedResources.value[0].name).toBe("renamed");
      expect(mocks.success).toHaveBeenCalledWith(
        `${kind}.prompt.successrenamed`
      );
      expect(mocks.error).not.toHaveBeenCalled();
    });

    it("keeps original names when the rename API rejects the write", async () => {
      mocks.put.mockRejectedValueOnce(new Error("rename denied"));
      const view = await mountView();
      await view.openViewDialog(1);
      await view.handleRename("renamed");
      expect(current(view)?.name).toBe("resource-1");
      expect(page.items.value[0].name).toBe("resource-1");
      expect(scope.pagedResources.value[0].name).toBe("resource-1");
      expect(scope.updateResourceById).not.toHaveBeenCalled();
      expect(mocks.success).not.toHaveBeenCalled();
      expect(mocks.error).toHaveBeenCalledWith("Error: rename denied");
    });

    it("deletes the confirmed target without closing a different current detail", async () => {
      const confirmation = deferred<unknown>();
      mocks.confirm.mockReturnValueOnce(confirmation.promise);
      const view = await mountView();
      await view.openViewDialog(1);
      const deleting = view.handleDelete();
      await view.openViewDialog(2);
      confirmation.resolve(true);
      await deleting;
      expect(mocks.remove).toHaveBeenCalledWith("1");
      expect(scope.removeResourcesByIds).toHaveBeenCalledWith([1]);
      expect(page.items.value.map((item) => item.id)).toEqual([2, 3]);
      expect(current(view)?.id).toBe(2);
      expect(view.viewDialogVisible).toBe(true);
    });

    it("invalidates pending details for a resource deleted from its card", async () => {
      const request = deferred<{ data: ResourceInfo }>();
      mocks.get.mockReturnValueOnce(request.promise);
      const view = await mountView();
      const opening = view.openViewDialog(1);
      await view.deletedWindow(resource(1), vi.fn());
      request.resolve({ data: resource(1) });
      await opening;
      expect(scope.removeResourcesByIds).toHaveBeenCalledWith([1]);
      expect(current(view)).toBeNull();
      expect(view.viewDialogVisible).toBe(false);
    });

    it("keeps the detail and resource when its delete API rejects the write", async () => {
      mocks.remove.mockRejectedValueOnce(new Error("delete denied"));
      const view = await mountView();
      await view.openViewDialog(1);
      await view.handleDelete();
      expect(current(view)?.id).toBe(1);
      expect(view.viewDialogVisible).toBe(true);
      expect(page.items.value).toHaveLength(3);
      expect(scope.removeResourcesByIds).not.toHaveBeenCalled();
      expect(mocks.success).not.toHaveBeenCalled();
      expect(mocks.error).toHaveBeenCalledWith("Error: delete denied");
      expect(mocks.info).not.toHaveBeenCalled();
    });

    it("keeps the selection count aligned with the visible batch targets after paging", async () => {
      const view = await mountView();
      view.handleSelectAllPage();
      scope.pagedResources.value = [resource(3), resource(4)];
      await nextTick();
      expect(view.isSelected(1)).toBe(false);
      expect(view.isSelected(2)).toBe(false);
      expect(view.isSelected(3)).toBe(true);
      expect(view.isSelected(4)).toBe(false);
      await view.handleBatchDelete();
      expect(mocks.remove.mock.calls).toEqual([["3"]]);
    });

    it("removes only successful batch deletions and preserves failed selections", async () => {
      mocks.remove.mockImplementation(async (id: string) => {
        if (id === "2") throw new Error("resource 2 denied");
      });
      const view = await mountView();
      view.handleSelectAllPage();
      await view.handleBatchDelete();
      expect(mocks.remove.mock.calls).toEqual([["1"], ["2"], ["3"]]);
      expect(scope.removeResourcesByIds).toHaveBeenCalledWith([1, 3]);
      expect(page.items.value.map((item) => item.id)).toEqual([2]);
      expect(scope.pagedResources.value.map((item) => item.id)).toEqual([2]);
      expect(view.isSelected(1)).toBe(false);
      expect(view.isSelected(2)).toBe(true);
      expect(view.isSelected(3)).toBe(false);
      expect(mocks.success).toHaveBeenCalledWith("ui.batchDeleteSuccess:2");
      expect(mocks.error).toHaveBeenCalledWith("Error: resource 2 denied");
      expect(mocks.info).not.toHaveBeenCalledWith("ui.cancelDelete");
      expect(scope.refreshSelectedScope).toHaveBeenCalledTimes(1);
    });

    it("uses normal-list page correction after deleting its last resource", async () => {
      scope.isFilterActive.value = false;
      page.items.value = [resource(3)];
      const view = await mountView();
      view.handleSelectAllPage();
      await view.handleBatchDelete();
      expect(page.items.value).toEqual([]);
      expect(scope.removeResourcesByIds).toHaveBeenCalledWith([3]);
      expect(page.refreshAfterRemoval).toHaveBeenCalledTimes(1);
      expect(scope.refreshSelectedScope).not.toHaveBeenCalled();
    });

    it("preserves confirmed removals when scope revalidation fails", async () => {
      scope.refreshSelectedScope.mockRejectedValueOnce(new Error("offline"));
      const view = await mountView();
      view.handleSelectAllPage();
      await view.handleBatchDelete();
      expect(page.items.value).toEqual([]);
      expect(scope.pagedResources.value).toEqual([]);
      expect(view.isSelected(1)).toBe(false);
      expect(mocks.success).toHaveBeenCalledWith("ui.batchDeleteSuccess:3");
      expect(mocks.info).not.toHaveBeenCalledWith("ui.cancelDelete");
    });

    it("keeps every selection when all batch delete requests fail", async () => {
      mocks.remove.mockRejectedValue(new Error("delete denied"));
      const view = await mountView();
      for (const item of scope.pagedResources.value)
        view.toggleSelection(item.id);
      await view.handleBatchDelete();
      expect(view.isSelected(1)).toBe(true);
      expect(view.isSelected(2)).toBe(true);
      expect(view.isSelected(3)).toBe(true);
      expect(page.items.value).toHaveLength(3);
      expect(scope.removeResourcesByIds).not.toHaveBeenCalled();
      expect(mocks.success).not.toHaveBeenCalled();
      expect(mocks.error).toHaveBeenCalledTimes(1);
      expect(scope.refreshSelectedScope).not.toHaveBeenCalled();
    });

    it("keeps data and selection intact when batch confirmation is canceled", async () => {
      mocks.confirm.mockRejectedValueOnce("cancel");
      const view = await mountView();
      view.handleSelectAllPage();
      await view.handleBatchDelete();
      await nextTick();
      expect(mocks.remove).not.toHaveBeenCalled();
      expect(scope.removeResourcesByIds).not.toHaveBeenCalled();
      expect(view.isSelected(1)).toBe(true);
      expect(view.isSelected(2)).toBe(true);
      expect(page.items.value).toHaveLength(3);
      expect(mocks.info).toHaveBeenCalledWith("ui.cancelDelete");
    });
  }
);
