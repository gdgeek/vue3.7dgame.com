import { usePageRead } from "./usePageRead";
import { computed, onBeforeUnmount, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { ResourceLister, ResourceReader } from "@/api/v1/resources/index";
import type { ResourceInfo } from "@/api/v1/resources/model";
import { Message, MessageBox } from "@/components/Dialog";
import { downloadResource, downloadResources } from "@/utils/downloadHelper";
import { logger } from "@/utils/logger";
import { usePageData } from "./usePageData";
import { useResourceDetail } from "./useResourceDetail";
import { useResourceScopeFilter } from "./useResourceScopeFilter";
import {
  useResourceUpload,
  type CreateResource,
  type LibraryKind,
} from "./useResourceUpload";
import { useSelection } from "./useSelection";

const PAGE_SIZE = 24;
const fileDefaults = {
  picture: {
    name: "image",
    extension: ".jpg",
    title: "route.resourceManagement.pictureManagement.title",
  },
  audio: {
    name: "audio",
    extension: ".mp3",
    title: "route.resourceManagement.audioManagement.title",
  },
  video: { name: "video", extension: ".mp4", title: "video.resourceName" },
  polygen: { name: "model", extension: ".glb", title: "polygen.resourceName" },
};

interface LibraryOptions {
  kind: LibraryKind;
  create: CreateResource;
  list: ResourceLister;
  read: ResourceReader;
  update: (id: string, patch: { name: string }) => Promise<unknown>;
  remove: (id: string) => Promise<unknown>;
  onClose?: () => void;
}

// Only the newest page may fill the list. Abort obsolete HTTP reads as well as
// relying on usePageData's version check for responses already in transit.
function useResourcePage({ kind, list }: LibraryOptions) {
  const { t } = useI18n();
  const page = usePageData<ResourceInfo>({
    fetchFn: usePageRead(({ sort, search, page }, signal) =>
      list(sort, search, page, PAGE_SIZE, signal)
    ),
    pageSize: PAGE_SIZE,
  });
  const scope = useResourceScopeFilter(kind, PAGE_SIZE);
  const selection = useSelection();
  const displayItems = computed<ResourceInfo[]>(() =>
    scope.isFilterActive.value
      ? scope.pagedResources.value
      : (page.items.value ?? [])
  );
  // Batch actions apply only to the visible page. A page, search or sort
  // change must not keep counting hidden rows as eligible for deletion.
  watch(displayItems, (items, previous) => {
    if (!selection.hasSelection.value) return;
    const visible = new Set(items.map(({ id }) => id));
    const hidden = previous.filter(({ id }) => !visible.has(id));
    if (hidden.length) selection.deselectItems(hidden);
  });
  const loading = computed(() =>
    scope.isFilterActive.value
      ? scope.loadingSceneDetail.value || scope.loadingEntityDetail.value
      : page.loading.value
  );
  const loadFailed = computed(() =>
    scope.isFilterActive.value ? scope.scopeFailed.value : page.loadFailed.value
  );
  const unavailable = computed(() => loading.value || loadFailed.value);
  const filtered = computed(
    () => scope.isFilterActive.value || page.filtered.value
  );
  const onScopeFailure = () =>
    logger.warn("Could not load the selected resource scope");
  const retryLoading = () =>
    scope.isFilterActive.value
      ? scope.refreshSelectedScope().catch(onScopeFailure)
      : page.refresh();
  const loadSceneOptions = () =>
    !scope.loadingScenes.value &&
    scope.loadScenes().catch(() => Message.error(t("tools.listHint")));
  const scopeProps = computed(() => ({
    onRequestScenes: loadSceneOptions,
    mode: scope.scopeMode.value,
    sceneId: scope.selectedSceneId.value,
    entityId: scope.selectedEntityId.value,
    showSceneSelect: scope.showSceneSelect.value,
    showEntitySelect: scope.showEntitySelect.value,
    loadingScenes: scope.loadingScenes.value,
    loadingSceneDetail: scope.loadingSceneDetail.value,
    loadingEntityDetail: scope.loadingEntityDetail.value,
    scenes: scope.scenes.value,
    entities: scope.entities.value,
  }));

  const handleSceneChangeWithReset = async (sceneId: number | null) => {
    selection.clearSelection();
    const changing = scope.handleSceneChange(sceneId);
    if (sceneId == null) page.handleSearch("");
    await changing.catch(onScopeFailure);
  };

  const handleEntityChange = (id: number | null) => {
    selection.clearSelection();
    return scope.handleEntityChange(id).catch(onScopeFailure);
  };

  const isPageSelected = computed(
    () =>
      displayItems.value.length > 0 &&
      displayItems.value.every((item) => selection.isSelected(item.id))
  );

  const handleSelectAllPage = () => {
    if (unavailable.value) return;
    const items = displayItems.value;
    if (!items.length) return;
    selection.selectItems(items);
    if (kind === "polygen")
      Message.success(t("polygen.selectPageSuccess", { count: items.length }));
  };

  const handleCancelSelectAllPage = () => {
    if (!displayItems.value.length) return;
    selection.deselectItems(displayItems.value);
    if (kind === "polygen")
      Message.success(t("polygen.cancelSelectPageSuccess"));
  };

  return {
    page,
    scope,
    selection,
    displayItems,
    loading,
    loadFailed,
    filtered,
    retryLoading,
    scopeProps,
    displayCurrentPage: computed(() =>
      scope.isFilterActive.value
        ? scope.localPage.value
        : page.pagination.current
    ),
    displayTotalPages: computed(() =>
      scope.isFilterActive.value
        ? scope.totalPages.value
        : page.totalPages.value
    ),
    handleSearchWithScope(value: string) {
      selection.clearSelection();
      if (!scope.handleScopedSearch(value)) page.handleSearch(value);
    },
    handleSortChangeWithScope(value: string) {
      selection.clearSelection();
      if (!scope.handleScopedSort(value)) page.handleSortChange(value);
    },
    handlePageChangeWithScope(value: number) {
      selection.clearSelection();
      if (!scope.handleScopedPageChange(value)) page.handlePageChange(value);
    },
    viewMode: page.viewMode,
    handleViewChange: page.handleViewChange,
    handleSceneChangeWithReset,
    handleEntityChange,
    selectedCount: computed(() =>
      unavailable.value ? 0 : selection.selectedCount.value
    ),
    hasSelection: selection.hasSelection,
    isSelected: selection.isSelected,
    toggleSelection: selection.toggleSelection,
    handleCancelSelection: selection.clearSelection,
    isPageSelected,
    handleSelectAllPage,
    handleCancelSelectAllPage,
  };
}

export function useResourceLibrary(options: LibraryOptions) {
  const { kind, read, update, remove, onClose } = options;
  const { t } = useI18n();
  const { page, scope, selection, ...view } = useResourcePage(options);
  const { patchDetail, closeIfRemoved, ...detail } = useResourceDetail(
    read,
    onClose
  );
  const { currentResource } = detail;
  const defaults = fileDefaults[kind];

  let disposed = false;
  onBeforeUnmount(() => {
    disposed = true;
  });

  const upload = useResourceUpload(kind, options.create, page.refresh);

  // A failed refresh must not turn a confirmed write into a failed write.
  const revalidate = async () => {
    if (disposed) return;
    try {
      if (scope.isFilterActive.value) await scope.refreshSelectedScope();
      else await page.refreshAfterRemoval();
    } catch (error) {
      logger.error("Failed to refresh resources after update:", error);
    }
  };

  const updateDisplayedResource = (
    id: number,
    patch: Partial<ResourceInfo>
  ) => {
    if (disposed) return;
    patchDetail(id, patch);
    const item = page.items.value?.find((resource) => resource.id === id);
    if (item) Object.assign(item, patch);
    scope.updateResourceById(id, patch);
  };

  const syncRemoved = async (ids: number[]) => {
    if (disposed) return;
    const removed = new Set(ids);
    scope.removeResourcesByIds(ids);
    if (page.items.value)
      page.items.value = page.items.value.filter(
        (item) => !removed.has(item.id)
      );
    selection.deselectItems(ids.map((id) => ({ id })));
    closeIfRemoved(removed);
    await revalidate();
  };

  const rename = async (id: number, name: string) => {
    if (disposed || !name.trim()) return;
    try {
      await update(String(id), { name });
      updateDisplayedResource(id, { name });
      await revalidate();
      if (!disposed) Message.success(t(`${kind}.prompt.success`) + name);
    } catch (error) {
      if (!disposed) Message.error(String(error));
    }
  };

  const handleRename = (name: string) => {
    if (currentResource.value) return rename(currentResource.value.id, name);
  };

  const namedWindow = async ({
    id,
    name,
  }: Pick<ResourceInfo, "id" | "name">) => {
    let value: string;
    try {
      ({ value } = await MessageBox.prompt(
        t(`${kind}.prompt.message1`),
        t(`${kind}.prompt.message2`),
        {
          confirmButtonText: t(`${kind}.prompt.confirm`),
          cancelButtonText: t(`${kind}.prompt.cancel`),
          defaultValue: name ?? "",
        }
      ));
    } catch {
      if (!disposed) Message.info(t(`${kind}.prompt.info`));
      return;
    }
    await rename(id, value);
  };

  // Reserve the exact confirmed IDs, not the current panel or current selection.
  // Double clicks must not schedule a second mutation for the same resource.
  const deleting = new Set<number>();
  const deleteResources = async (ids: number[], batch: boolean) => {
    if (!ids.length || disposed || ids.some((id) => deleting.has(id)))
      return false;
    ids.forEach((id) => deleting.add(id));
    const params = { resource: t(defaults.title), count: ids.length };
    try {
      try {
        await MessageBox.confirm(
          batch
            ? t("ui.batchDeleteConfirm", params)
            : t(`${kind}.confirm.message1`),
          batch ? t("ui.batchDeleteTitle") : t(`${kind}.confirm.message2`),
          {
            confirmButtonText: t(
              batch ? "common.delete" : `${kind}.confirm.confirm`
            ),
            cancelButtonText: t(
              batch ? "common.cancel" : `${kind}.confirm.cancel`
            ),
            type: "warning",
          }
        );
      } catch {
        if (!disposed)
          Message.info(t(batch ? "ui.cancelDelete" : `${kind}.confirm.info`));
        return false;
      }
      if (disposed) return false;
      const succeeded: number[] = [];
      const failures: string[] = [];
      for (const id of ids) {
        try {
          await remove(String(id));
          succeeded.push(id);
        } catch (error) {
          failures.push(String(error));
        }
      }
      if (succeeded.length) {
        await syncRemoved(succeeded);
        if (!disposed)
          Message.success(
            batch
              ? t("ui.batchDeleteSuccess", {
                  ...params,
                  count: succeeded.length,
                })
              : t(`${kind}.confirm.success`)
          );
      }
      if (!disposed && failures.length) Message.error(failures.join("\n"));
      return failures.length === 0;
    } finally {
      ids.forEach((id) => deleting.delete(id));
    }
  };

  const deletedWindow = async (
    { id }: Pick<ResourceInfo, "id">,
    resetLoading?: () => void
  ) => {
    if (!(await deleteResources([id], false))) resetLoading?.();
  };

  const handleDelete = () => {
    if (currentResource.value) return deletedWindow(currentResource.value);
  };

  const selectedItems = () =>
    view.loading.value || view.loadFailed.value
      ? []
      : view.displayItems.value.filter((item) => selection.isSelected(item.id));
  const handleBatchDelete = () =>
    deleteResources(
      selectedItems().map(({ id }) => id),
      true
    );

  const fileForDownload = (item: ResourceInfo) => ({
    name: item.name || defaults.name,
    file: item.file,
  });
  const handleDownload = () => {
    const item = currentResource.value;
    if (!item) return;
    const ext =
      item.file?.filename?.match(/\.[a-z0-9]+$/i)?.[0].toLowerCase() ??
      defaults.extension;
    return downloadResource(
      fileForDownload(item),
      ext,
      t,
      `${kind}.view.download`
    );
  };
  const handleBatchDownload = () =>
    downloadResources(
      selectedItems().map(fileForDownload),
      defaults.extension,
      t,
      `${kind}.view.download`
    );

  return {
    ...view,
    ...detail,
    updateDisplayedResource,
    ...upload,
    handleRename,
    namedWindow,
    handleDelete,
    deletedWindow,
    handleBatchDelete,
    handleDownload,
    handleBatchDownload,
  };
}
