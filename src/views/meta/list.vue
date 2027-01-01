<template>
  <TransitionWrapper>
    <div class="meta-list">
      <PageActionBar
        :title="t('meta.list.pageTitle')"
        :show-title="false"
        :search-placeholder="t('meta.list.searchPlaceholder')"
        @search="handleSearchWithScope"
        @sort-change="handleSortChangeWithScope"
        @view-change="handleViewChange"
      >
        <template #filters>
          <ResourceScopeFilter
            mode="scene"
            :scene-id="selectedSceneId"
            :entity-id="null"
            :show-scene-select="true"
            :show-entity-select="false"
            :loading-scenes="loadingScenes"
            :loading-scene-detail="loadingSceneDetail"
            :loading-entity-detail="false"
            :scenes="scenes"
            :entities="[]"
            @request-scenes="loadSceneOptions"
            @scene-change="handleSceneChange"
          >
          </ResourceScopeFilter>
        </template>
        <template #actions>
          <el-button type="primary" @click="addMeta">
            <font-awesome-icon
              :icon="['fas', 'plus']"
              style="margin-right: 4px; font-size: 18px"
            ></font-awesome-icon>
            {{ t("meta.list.createAction") }}
          </el-button>
        </template>
      </PageActionBar>

      <ViewContainer
        class="list-view"
        :items="displayItems"
        :view-mode="viewMode"
        :loading="isSceneFilterActive ? loadingSceneDetail : loading"
        :load-failed="isSceneFilterActive ? sceneFailed : loadFailed"
        :filtered="isSceneFilterActive || filtered"
        @retry="
          isSceneFilterActive ? handleSceneChange(selectedSceneId) : refresh()
        "
        :card-gutter="denseResourceCardGutter"
        long-press-enabled
        @row-click="openDetail"
        @row-long-press="goToEditor"
      >
        <template #grid-card="{ item }">
          <StandardCard
            v-long-press="() => goToEditor(item)"
            :image="getItemCoverUrl(item, 'entity')"
            :title="item.title || item.name || t('meta.list.unnamed')"
            :type-icon="['fas', 'puzzle-piece']"
            :placeholder-icon="['fas', 'puzzle-piece']"
            :show-checkbox="false"
            @view="openDetail(item)"
          ></StandardCard>
        </template>

        <template #list-header>
          <div class="col-checkbox"></div>
          <div class="col-name">{{ t("meta.list.columns.name") }}</div>
          <div class="col-author">{{ t("meta.list.columns.author") }}</div>
          <div class="col-resources">
            {{ t("meta.list.columns.resources") }}
          </div>
          <div class="col-actions"></div>
        </template>

        <template #list-item="{ item }">
          <div class="col-checkbox"></div>
          <div class="col-name">
            <div class="item-thumb">
              <ThumbnailImage
                :src="getItemCoverUrl(item, 'entity')"
                :alt="item.title"
              >
                <div class="thumb-placeholder">
                  <font-awesome-icon
                    :icon="['fas', 'puzzle-piece']"
                  ></font-awesome-icon>
                </div>
              </ThumbnailImage>
            </div>
            <button type="button" class="item-name">
              {{ item.title || item.name || "—" }}
            </button>
          </div>
          <div class="col-author">
            {{ item.author?.nickname || item.author?.username || "—" }}
          </div>
          <div class="col-resources">{{ getResourceCount(item) }}</div>
          <div class="col-actions" @click.stop>
            <el-dropdown trigger="click">
              <button
                type="button"
                class="actions-icon"
                :aria-label="
                  t('ui.moreActions') +
                  ' ' +
                  (item.title || item.name || t('ui.unnamed'))
                "
              >
                <font-awesome-icon
                  :icon="['fas', 'ellipsis']"
                ></font-awesome-icon>
              </button>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item @click="openDetail(item)">{{
                    t("meta.list.viewDetail")
                  }}</el-dropdown-item>
                  <el-dropdown-item @click="copyWindow(item)">{{
                    t("meta.copy")
                  }}</el-dropdown-item>
                  <el-dropdown-item @click="namedWindow(item)">{{
                    t("meta.list.rename")
                  }}</el-dropdown-item>
                  <el-dropdown-item @click="deletedWindow(item, () => {})">{{
                    t("meta.delete")
                  }}</el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </div>
        </template>

        <template #empty>
          <EmptyState
            :icon="['fas', 'folder-open']"
            :text="t('meta.list.emptyText')"
            :action-text="t('meta.list.createAction')"
            @action="addMeta"
          ></EmptyState>
        </template>
      </ViewContainer>

      <PagePagination
        :current-page="displayCurrentPage"
        :total-pages="displayTotalPages"
        :sticky="true"
        @page-change="handlePageChangeWithScope"
      >
      </PagePagination>

      <!-- Detail Panel -->
      <DetailPanel
        v-model="detailVisible"
        :title="t('meta.list.detailTitle')"
        :name="currentMeta?.title || ''"
        :loading="detailLoading"
        :has-content="!!currentMeta"
        :properties="detailProperties"
        :placeholder-icon="['fas', 'folder-open']"
        :show-delete="true"
        :secondary-action="true"
        :download-text="t('meta.list.copyEntity')"
        :delete-text="t('meta.list.deleteEntity')"
        action-layout="grid"
        width="560px"
        @download="handleCopy"
        @rename="handleRename"
        @delete="handleDelete"
        @close="handlePanelClose"
      >
        <template #actions>
          <button
            class="btn-pill-primary enter-edit-btn"
            @click="handleGoToEditor"
          >
            <font-awesome-icon
              :icon="['fas', 'pen-to-square']"
            ></font-awesome-icon>
            {{ t("route.meta.sceneEditor") }}
          </button>
          <div class="actions-row">
            <button class="btn-pill-secondary" @click="handleCopy">
              <font-awesome-icon :icon="['fas', 'copy']"></font-awesome-icon>
              {{ t("meta.list.copyEntity") }}
            </button>
            <button class="btn-pill-danger" @click="handleDelete">
              <font-awesome-icon
                :icon="['fas', 'trash-can']"
              ></font-awesome-icon>
              {{ t("meta.list.deleteEntity") }}
            </button>
          </div>
        </template>
        <template #preview>
          <CoverPicker
            :key="currentMeta?.id"
            preview-class="meta-preview"
            :image="getItemCoverUrl(currentMeta, 'entity')"
            :name="currentMeta?.title || ''"
            :editable="Boolean(currentMeta)"
            @upload="handleCoverUpload"
            @selected="onResourceSelected"
          ></CoverPicker>
        </template>
        <template #info>
          <SignalInfoPanel
            :inputs="eventInputs"
            :outputs="eventOutputs"
          ></SignalInfoPanel>
        </template>
        <template #property-used-scenes>
          <div class="used-scenes-value">
            <template v-if="usedSceneOptions.length === 0">
              {{ t("meta.list.properties.noScenes") }}
            </template>
            <template v-else>
              <div ref="usedScenesControlsRef" class="used-scenes-controls">
                <el-select
                  v-model="selectedUsedSceneModel"
                  class="used-scenes-select"
                  size="small"
                  popper-class="detail-link-select-popper detail-link-select-popper-scene"
                  @visible-change="handleUsedScenesDropdownVisible"
                >
                  <el-option
                    v-for="scene in usedSceneOptions"
                    :key="scene.id"
                    :label="scene.name"
                    :value="scene.id"
                  ></el-option>
                </el-select>
                <el-button
                  type="primary"
                  class="used-scenes-enter-btn"
                  size="small"
                  @click="handleEnterSelectedScene"
                >
                  {{ t("meta.list.properties.enterScene") }}
                </el-button>
              </div>
            </template>
          </div>
        </template>
      </DetailPanel>
    </div>
  </TransitionWrapper>
</template>

<script setup lang="ts">
import ThumbnailImage from "@/components/StandardPage/ThumbnailImage.vue";
import { vLongPress } from "@/directive/longPress";
import { logger } from "@/utils/logger";
import { ref, shallowRef, computed, watch, onBeforeUnmount } from "vue";
import { useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
// import { ElMessage, ElMessageBox } from "element-plus";
import { Message, MessageBox } from "@/components/Dialog";
import { v4 as uuidv4 } from "uuid";
import {
  PageActionBar,
  ViewContainer,
  PagePagination,
  EmptyState,
  StandardCard,
  DetailPanel,
  ResourceScopeFilter,
} from "@/components/StandardPage";
import TransitionWrapper from "@/components/TransitionWrapper.vue";
import {
  getMetas,
  postMeta,
  deleteMeta,
  putMeta,
  getMeta,
  putMetaCode,
} from "@/api/v1/meta";
import {
  useSceneOptions,
  type SceneOption,
} from "@/composables/useSceneOptions";
import { getVerse } from "@/api/v1/verse";
import type { metaInfo } from "@/api/v1/meta";
import { usePageRead } from "@/composables/usePageRead";
import { usePageData } from "@/composables/usePageData";
import { useFileStore } from "@/store/modules/config";
import { postFile } from "@/api/v1/files";
import { getPicture } from "@/api/v1/resources/index";
import type { UploadFileType } from "@/api/user/model";
import CoverPicker from "@/components/StandardPage/CoverPicker.vue";
import SignalInfoPanel from "@/components/Meta/SignalInfoPanel.vue";
import type { CardInfo } from "@/utils/types";
import { denseResourceCardGutter } from "@/utils/resourceGrid";
import { getItemCoverUrl } from "@/utils/itemCover";
import { compareMultilingualText } from "@/utils/multilingualSort";
import { convertToLocalTime } from "@/utils/utilityFunctions";
import { formatClonedSceneName, formatSceneName } from "@/utils/sceneName";

const { t } = useI18n();
const router = useRouter();

type MetaListItem = {
  id: number;
  title: string;
  name?: string;
  created_at?: string;
  updated_at?: string;
  author?: {
    nickname?: string;
    username?: string;
  };
  image?: {
    url?: string;
  } | null;
  image_id?: number | null;
  resource_count?: number;
  resources_count?: number;
  resources?: unknown[];
};

const {
  items,
  loading,
  loadFailed,
  filtered,
  pagination,
  viewMode,
  totalPages,
  refresh,
  refreshAfterRemoval,
  handleSearch,
  handleSortChange,
  handlePageChange,
  handleViewChange,
} = usePageData<MetaListItem>({
  fetchFn: usePageRead((params, signal) =>
    getMetas(
      params.sort,
      params.search,
      params.page,
      "image,author",
      "id,title,name,created_at,updated_at,image,author,resource_count,resources_count",
      Number(params.pageSize) || 24,
      signal
    )
  ),
  pageSize: 24,
});

type MetaCachePatch = Partial<
  Pick<metaInfo, "title" | "image" | "image_id" | "updated_at">
>;

const selectedSceneId = ref<number | null>(null);
const { scenes, loadingScenes, loadScenes } = useSceneOptions();
const loadSceneOptions = () =>
  !loadingScenes.value &&
  loadScenes().catch(() => Message.error(t("tools.listHint")));
const sceneFailed = ref(false);
const loadingSceneDetail = ref(false);
const scopedMetas = ref<MetaListItem[]>([]);
const scopedSearch = ref("");
const scopedSort = ref("-created_at");
const scopedPage = ref(1);
let sceneRequestVersion = 0;
let sceneReadController: AbortController | null = null;
// A scene read that started before a completed write must retain that write.
let pendingSceneMutations = new Map<number, MetaCachePatch | null>();

const isSceneFilterActive = computed(() => selectedSceneId.value !== null);

const normalizeText = (value: unknown) =>
  String(value || "")
    .trim()
    .toLowerCase();

const parseTimeValue = (value: unknown) => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string") return 0;
  const text = value.trim();
  if (!text) return 0;
  const direct = Date.parse(text);
  if (!Number.isNaN(direct)) return direct;
  const normalized = text.replace(/-/g, "/");
  const fallback = Date.parse(normalized);
  return Number.isNaN(fallback) ? 0 : fallback;
};

const getMetaDisplayName = (item: MetaListItem) =>
  String(item.title || item.name || "");

const getMetaSortTime = (item: MetaListItem, field: string) => {
  if (field === "created_at") {
    return (
      parseTimeValue(item.created_at) ||
      parseTimeValue(item.updated_at) ||
      parseTimeValue((item as Record<string, unknown>).createdAt) ||
      parseTimeValue((item as Record<string, unknown>).updatedAt)
    );
  }
  if (field === "updated_at") {
    return (
      parseTimeValue(item.updated_at) ||
      parseTimeValue(item.created_at) ||
      parseTimeValue((item as Record<string, unknown>).updatedAt) ||
      parseTimeValue((item as Record<string, unknown>).createdAt)
    );
  }
  return parseTimeValue((item as Record<string, unknown>)[field]);
};

const sortScopedMetas = (list: MetaListItem[], sortValue: string) => {
  const descending = sortValue.startsWith("-");
  const field = descending ? sortValue.slice(1) : sortValue;

  if (field === "name" || field === "title") {
    return [...list].sort((a, b) => {
      const compared = compareMultilingualText(
        getMetaDisplayName(a),
        getMetaDisplayName(b)
      );
      if (compared !== 0) return descending ? -compared : compared;
      return descending ? b.id - a.id : a.id - b.id;
    });
  }

  return [...list].sort((a, b) => {
    const aVal = getMetaSortTime(a, field);
    const bVal = getMetaSortTime(b, field);
    if (aVal === bVal) {
      return descending ? b.id - a.id : a.id - b.id;
    }
    return descending ? bVal - aVal : aVal - bVal;
  });
};

const searchedScopedMetas = computed(() => {
  const keyword = normalizeText(scopedSearch.value);
  if (!keyword) return scopedMetas.value;
  const result: MetaListItem[] = [];
  for (const item of scopedMetas.value) {
    const label = String(item.title || item.name || "");
    if (normalizeText(label).includes(keyword)) {
      result.push(item);
    }
  }
  return result;
});

const sortedScopedMetas = computed(() =>
  sortScopedMetas(searchedScopedMetas.value, scopedSort.value)
);

const scopedTotalPages = computed(() =>
  Math.max(1, Math.ceil(sortedScopedMetas.value.length / 24))
);

const pagedScopedMetas = computed(() => {
  const start = (scopedPage.value - 1) * 24;
  return sortedScopedMetas.value.slice(start, start + 24);
});

const displayItems = computed<MetaListItem[] | null>(() =>
  isSceneFilterActive.value ? pagedScopedMetas.value : items.value
);

const displayCurrentPage = computed(() =>
  isSceneFilterActive.value ? scopedPage.value : pagination.current
);

const displayTotalPages = computed(() =>
  isSceneFilterActive.value ? scopedTotalPages.value : totalPages.value
);

watch(scopedTotalPages, (count) => {
  if (scopedPage.value > count) {
    scopedPage.value = count;
  }
});

const resetScopedState = () => {
  scopedSearch.value = "";
  scopedSort.value = "-created_at";
  scopedPage.value = 1;
};

const dedupeMetas = (metas: MetaListItem[]) => {
  const map = new Map<number, MetaListItem>();
  metas.forEach((meta) => {
    const id = meta.id;
    if (typeof id === "number") {
      map.set(id, meta);
    }
  });
  return Array.from(map.values());
};

const handleSceneChange = async (sceneId: number | null) => {
  sceneFailed.value = false;
  const request = ++sceneRequestVersion;
  sceneReadController?.abort();
  sceneReadController = null;
  pendingSceneMutations = new Map();
  selectedSceneId.value = sceneId;
  scopedMetas.value = [];
  loadingSceneDetail.value = false;
  resetScopedState();

  if (sceneId == null) {
    handleSearch("");
    return;
  }

  const controller = new AbortController();
  sceneReadController = controller;
  const mutations = pendingSceneMutations;
  loadingSceneDetail.value = true;
  try {
    const response = await getVerse(
      sceneId,
      "metas,metas.image",
      "lua",
      controller.signal,
      { skipErrorMessage: true }
    );
    if (request !== sceneRequestVersion) return;
    const verseMetas = Array.isArray(response.data?.metas)
      ? (response.data.metas as unknown as MetaListItem[])
      : [];
    scopedMetas.value = dedupeMetas(verseMetas)
      .filter((meta) => mutations.get(meta.id) !== null)
      .map((meta) => ({ ...meta, ...mutations.get(meta.id) }));
  } catch {
    if (request === sceneRequestVersion && !controller.signal.aborted) {
      sceneFailed.value = true;
    }
  } finally {
    if (request === sceneRequestVersion) {
      loadingSceneDetail.value = false;
      sceneReadController = null;
      pendingSceneMutations.clear();
    }
  }
};

const handleSearchWithScope = (value: string) => {
  if (isSceneFilterActive.value) {
    scopedSearch.value = value;
    scopedPage.value = 1;
    return;
  }
  handleSearch(value);
};

const handleSortChangeWithScope = (value: string) => {
  if (isSceneFilterActive.value) {
    scopedSort.value = value;
    scopedPage.value = 1;
    return;
  }
  handleSortChange(value);
};

const handlePageChangeWithScope = (page: number) => {
  if (isSceneFilterActive.value) {
    scopedPage.value = page;
    return;
  }
  handlePageChange(page);
};

const detailVisible = ref(false);
const detailLoading = ref(false);
const currentMeta = shallowRef<metaInfo | null>(null);
let detailRequestVersion = 0;
let detailReadController: AbortController | null = null;
let detailOwnerId: number | null = null;
let pendingDetailPatch: MetaCachePatch = {};

const isCurrentDetail = (ownerId: number, request: number) =>
  request === detailRequestVersion &&
  detailVisible.value &&
  currentMeta.value?.id === ownerId;

const updateMetaCaches = (ownerId: number, patch: MetaCachePatch) => {
  if (loadingSceneDetail.value && pendingSceneMutations.get(ownerId) !== null) {
    pendingSceneMutations.set(ownerId, {
      ...pendingSceneMutations.get(ownerId),
      ...patch,
    });
  }
  if (detailOwnerId === ownerId) {
    Object.assign(pendingDetailPatch, patch);
  }
  const update = (list: MetaListItem[]) =>
    list.map((meta) => (meta.id === ownerId ? { ...meta, ...patch } : meta));
  if (items.value) items.value = update(items.value);
  scopedMetas.value = update(scopedMetas.value);
  if (currentMeta.value?.id === ownerId) {
    currentMeta.value = { ...currentMeta.value, ...patch };
  }
};

const removeMetaFromCaches = (ownerId: number) => {
  if (loadingSceneDetail.value) pendingSceneMutations.set(ownerId, null);
  if (items.value) {
    items.value = items.value.filter((meta) => meta.id !== ownerId);
  }
  scopedMetas.value = scopedMetas.value.filter((meta) => meta.id !== ownerId);
  if (detailOwnerId === ownerId) handlePanelClose();
};

const fileStore = useFileStore();

const onResourceSelected = async (data: CardInfo) => {
  const context =
    typeof data.context === "object" && data.context !== null
      ? (data.context as { image_id?: number })
      : undefined;
  const imageId = context?.image_id || data.image?.id || data.id;
  const ownerId = currentMeta.value?.id;
  const request = detailRequestVersion;
  if (imageId && ownerId !== undefined) {
    detailLoading.value = true;
    try {
      let finalImageId = imageId;
      if (data.type === "picture") {
        const response = await getPicture(data.id);
        finalImageId = response.data.image_id || response.data.file?.id;
      }
      if (!finalImageId) throw new Error(t("meta.metaEdit.image.updateError"));
      await putMeta(String(ownerId), { image_id: finalImageId });
      Message.success(t("meta.metaEdit.image.updateSuccess"));
      const response = await getMeta(ownerId, { expand: "image,author" });
      updateMetaCaches(ownerId, {
        image: response.data.image,
        image_id: response.data.image_id,
      });
      refresh();
    } catch (error) {
      logger.error("Failed to update meta image:", error);
      Message.error(t("meta.metaEdit.image.updateError"));
    } finally {
      if (isCurrentDetail(ownerId, request)) detailLoading.value = false;
    }
  }
};

const handleCoverUpload = async (event: Event) => {
  const target = event.target as HTMLInputElement;
  const file = target.files?.[0];
  const ownerId = currentMeta.value?.id;
  const request = detailRequestVersion;
  if (!file || ownerId === undefined) return;

  if (!file.type.startsWith("image/")) {
    Message.error(t("meta.list.selectImageFile"));
    return;
  }
  if (file.size > 5 * 1024 * 1024) {
    Message.error(t("meta.list.imageTooLarge"));
    return;
  }

  detailLoading.value = true;
  try {
    const md5 = await fileStore.store.fileMD5(file);
    const extension = file.name.substring(file.name.lastIndexOf("."));
    const handler = await fileStore.store.publicHandler();
    const dir = "picture";
    const has = await fileStore.store.fileHas(md5, extension, handler, dir);

    if (!has) {
      await new Promise<void>((resolve, reject) => {
        fileStore.store
          .fileUpload(md5, extension, file, (_p: number) => {}, handler, dir)
          .then(() => resolve())
          .catch(reject);
      });
    }

    const fileData: UploadFileType = {
      filename: file.name,
      md5,
      key: md5 + extension,
      url: fileStore.store.fileUrl(md5, extension, handler, dir),
    };
    const response = await postFile(fileData);
    const imageId = response.data.id;

    await putMeta(String(ownerId), { image_id: imageId });
    Message.success(t("meta.metaEdit.image.updateSuccess"));
    const res = await getMeta(ownerId, { expand: "image,author" });
    updateMetaCaches(ownerId, {
      image: res.data.image,
      image_id: res.data.image_id,
    });
    refresh();
  } catch (error) {
    logger.error("Upload failed", error);
    Message.error(t("meta.metaEdit.image.updateError"));
  } finally {
    if (isCurrentDetail(ownerId, request)) detailLoading.value = false;
    target.value = "";
  }
};

const detailProperties = computed(() => {
  if (!currentMeta.value) return [];
  return [
    {
      label: t("meta.list.properties.type"),
      value: t("meta.list.properties.entity"),
    },
    {
      label: t("meta.list.properties.author"),
      value:
        currentMeta.value.author?.nickname ||
        currentMeta.value.author?.username ||
        "—",
    },
    {
      label: t("meta.list.properties.resources"),
      value: getResourceCount(currentMeta.value),
    },
    {
      label: t("meta.list.properties.scenes"),
      value:
        usedSceneOptions.value.length > 0
          ? usedSceneOptions.value[0].name
          : t("meta.list.properties.noScenes"),
      slotName: "used-scenes",
    },
    {
      label: t("ui.createdAt"),
      value: currentMeta.value.created_at
        ? convertToLocalTime(currentMeta.value.created_at)
        : "-",
    },
  ];
});

const getResourceCount = (item?: {
  resources?: unknown;
  resource_count?: number;
  resources_count?: number;
}) => {
  if (typeof item?.resource_count === "number") {
    return item.resource_count;
  }
  if (typeof item?.resources_count === "number") {
    return item.resources_count;
  }
  return Array.isArray(item?.resources) ? item.resources.length : 0;
};

const selectedUsedSceneId = ref<number | null>(null);
const selectedUsedSceneModel = computed<number | undefined>({
  get: () => selectedUsedSceneId.value ?? undefined,
  set: (value) => {
    selectedUsedSceneId.value = value ?? null;
  },
});
const usedScenesControlsRef = ref<HTMLElement | null>(null);

type MetaVerseRelation = {
  verse_id?: number | null;
};

type MetaSceneUsageSource = {
  verseMetas?: MetaVerseRelation[] | null;
} | null;

const getUsedSceneOptions = (item?: MetaSceneUsageSource) => {
  const verseMetas = Array.isArray(item?.verseMetas) ? item.verseMetas : [];
  if (verseMetas.length === 0) return [] as SceneOption[];

  const sceneNameMap = new Map<number, string>();
  scenes.value.forEach((scene) => {
    sceneNameMap.set(scene.id, scene.name);
  });

  const usedSceneOptions: SceneOption[] = [];
  const seenSceneIds = new Set<number>();

  verseMetas.forEach((relation) => {
    const verseId = relation?.verse_id;
    if (typeof verseId !== "number" || seenSceneIds.has(verseId)) return;
    seenSceneIds.add(verseId);
    usedSceneOptions.push({
      id: verseId,
      name:
        sceneNameMap.get(verseId) ||
        `${t("meta.list.properties.sceneFallback")}${verseId}`,
    });
  });

  return usedSceneOptions;
};

const usedSceneOptions = computed<SceneOption[]>(() =>
  getUsedSceneOptions(currentMeta.value as MetaSceneUsageSource)
);

watch(
  () => usedSceneOptions.value,
  (options) => {
    const hasCurrentSelection =
      selectedUsedSceneId.value !== null &&
      options.some((scene) => scene.id === selectedUsedSceneId.value);
    selectedUsedSceneId.value = hasCurrentSelection
      ? selectedUsedSceneId.value
      : (options[0]?.id ?? null);
  },
  { immediate: true }
);

type MetaEventItem = { title: string; name: string; type: string };

const normalizeEventList = (value: unknown): MetaEventItem[] => {
  if (!Array.isArray(value)) return [];
  return value.map((item, index) => {
    const record =
      item && typeof item === "object" ? (item as Record<string, unknown>) : {};
    const title = String(record.title ?? record.name ?? `#${index + 1}`);
    const name = String(record.name ?? "");
    const rawType = record.type;
    return {
      title,
      name,
      type: rawType === null || rawType === undefined ? "" : String(rawType),
    };
  });
};

const eventInputs = computed(() =>
  normalizeEventList(currentMeta.value?.events?.inputs)
);
const eventOutputs = computed(() =>
  normalizeEventList(currentMeta.value?.events?.outputs)
);

const openDetail = async (item: { id: number }) => {
  const request = ++detailRequestVersion;
  detailReadController?.abort();
  const controller = new AbortController();
  detailReadController = controller;
  detailOwnerId = item.id;
  pendingDetailPatch = {};
  currentMeta.value = null;
  detailVisible.value = true;
  detailLoading.value = true;

  try {
    const response = await getMeta(
      item.id,
      { expand: "image,author,resources,verseMetas" },
      controller.signal,
      { skipErrorMessage: true }
    );
    if (request !== detailRequestVersion || !detailVisible.value) return;
    currentMeta.value = { ...response.data, ...pendingDetailPatch };
  } catch (err) {
    if (request === detailRequestVersion && !controller.signal.aborted) {
      handlePanelClose();
      Message.error(String(err));
    }
  } finally {
    if (request === detailRequestVersion) {
      detailLoading.value = false;
      detailReadController = null;
    }
  }
};

const handlePanelClose = () => {
  ++detailRequestVersion;
  detailReadController?.abort();
  detailReadController = null;
  detailOwnerId = null;
  pendingDetailPatch = {};
  detailVisible.value = false;
  detailLoading.value = false;
  currentMeta.value = null;
};

onBeforeUnmount(() => {
  ++sceneRequestVersion;
  sceneReadController?.abort();
  handlePanelClose();
});

const goToEditor = (item: { id: number; title?: string; name?: string }) => {
  const title = encodeURIComponent(
    t("meta.list.editorTitle", {
      name: item.title || t("meta.list.unnamed"),
    })
  );
  router.push({ path: "/meta/scene", query: { id: item.id, title } });
};

const goToSceneEditor = (sceneId: number, sceneName?: string) => {
  const title = encodeURIComponent(
    t("verse.listPage.editorTitle", {
      name: sceneName || t("verse.listPage.unnamed"),
    })
  );
  router.push({ path: "/verse/scene", query: { id: sceneId, title } });
};

const handleGoToEditor = () => {
  if (currentMeta.value) {
    goToEditor(currentMeta.value);
  }
};

const handleEnterSelectedScene = () => {
  if (selectedUsedSceneId.value === null) return;
  const selectedScene = usedSceneOptions.value.find(
    (scene) => scene.id === selectedUsedSceneId.value
  );
  goToSceneEditor(selectedUsedSceneId.value, selectedScene?.name);
};

const updateUsedScenesDropdownWidth = () => {
  if (typeof document === "undefined") return;
  const controlsWidth = usedScenesControlsRef.value?.offsetWidth;
  if (!controlsWidth) return;
  document.documentElement.style.setProperty(
    "--detail-link-select-scene-width",
    `${controlsWidth}px`
  );
};

const handleUsedScenesDropdownVisible = (visible: boolean) => {
  if (!visible) return;
  updateUsedScenesDropdownWidth();
};

const handleCopy = async () => {
  const owner = currentMeta.value;
  if (!owner) return;
  try {
    const { value } = (await MessageBox.prompt(
      t("meta.prompt.message1"),
      t("meta.prompt.message2"),
      {
        confirmButtonText: t("meta.prompt.confirm"),
        cancelButtonText: t("meta.prompt.cancel"),
        defaultValue: formatClonedSceneName(
          owner.title,
          t("meta.list.copySuffix")
        ),
      }
    )) as { value: string };
    await copy(owner.id, value);
    Message.success(t("meta.prompt.success") + value);
  } catch {
    Message.info(t("meta.prompt.info"));
  }
};

const copy = async (id: number, newTitle: string) => {
  try {
    const response = await getMeta(id, { expand: "image,author,metaCode" });
    const meta = response.data;
    const newMeta = {
      title: newTitle,
      uuid: uuidv4(),
      image_id: meta.image_id,
      data: meta.data,
      info: meta.info,
      events: meta.events,
      prefab: meta.prefab,
    };
    const createResponse = await postMeta(newMeta);
    const newMetaId = createResponse.data.id;
    if (meta.metaCode) await putMetaCode(newMetaId, meta.metaCode);
    refresh();
  } catch (error) {
    logger.error("Copy error:", error);
    Message.error(t("meta.copyError"));
  }
};

const syncRenamedMeta = async (
  ownerId: number,
  title: string,
  confirmed: unknown
) => {
  const data =
    confirmed && typeof confirmed === "object"
      ? (confirmed as Record<string, unknown>)
      : {};
  updateMetaCaches(ownerId, {
    title: typeof data.title === "string" ? data.title : title,
  });
  let updatedAt = data.updated_at;
  if (typeof updatedAt !== "string") {
    try {
      const latest = await getMeta(ownerId, { fields: "id,updated_at" });
      updatedAt = latest.data.updated_at;
    } catch (error) {
      logger.warn("Failed to reload renamed meta timestamp:", error);
    }
  }
  if (typeof updatedAt === "string") {
    updateMetaCaches(ownerId, { updated_at: updatedAt });
  }
  await refreshAfterRemoval();
};

const handleRename = async (newName: string) => {
  const ownerId = currentMeta.value?.id;
  if (ownerId === undefined) return;
  try {
    const response = await putMeta(String(ownerId), { title: newName });
    await syncRenamedMeta(ownerId, newName, response.data);
    Message.success(t("meta.prompt.success") + newName);
  } catch (err) {
    Message.error(String(err));
  }
};

const handleDelete = async () => {
  const ownerId = currentMeta.value?.id;
  if (ownerId === undefined) return;
  try {
    await MessageBox.confirm(
      t("meta.confirm.message1"),
      t("meta.confirm.message2"),
      {
        confirmButtonText: t("meta.confirm.confirm"),
        cancelButtonText: t("meta.confirm.cancel"),
        type: "warning",
      }
    );
    await deleteMeta(String(ownerId));
    removeMetaFromCaches(ownerId);
    await refreshAfterRemoval();
    Message.success(t("meta.confirm.success"));
  } catch {
    Message.info(t("meta.confirm.info"));
  }
};

const generateDefaultName = (prefix: string) => {
  return formatSceneName(prefix);
};

const addMeta = async () => {
  try {
    const { value } = (await MessageBox.prompt(
      t("meta.create.namePlaceholder"),
      t("meta.create.title"),
      {
        confirmButtonText: t("common.confirm"),
        cancelButtonText: t("common.cancel"),
        defaultValue: generateDefaultName(t("meta.create.defaultName")),
        inputValidator: (val) =>
          !val || !val.trim() ? t("meta.create.nameRequired") : true,
      }
    )) as { value: string };
    await postMeta({ title: value.trim(), uuid: uuidv4() });
    refresh();
    Message.success(t("meta.create.success"));
  } catch {
    /* User cancelled */
  }
};

const copyWindow = async (item: { id: number; title?: string }) => {
  try {
    const { value } = (await MessageBox.prompt(
      t("meta.prompt.message1"),
      t("meta.prompt.message2"),
      {
        confirmButtonText: t("meta.prompt.confirm"),
        cancelButtonText: t("meta.prompt.cancel"),
        defaultValue: formatClonedSceneName(
          item.title || t("meta.list.unnamed"),
          t("meta.list.copySuffix")
        ),
      }
    )) as { value: string };
    await copy(item.id, value);
    Message.success(t("meta.prompt.success") + value);
  } catch {
    Message.info(t("meta.prompt.info"));
  }
};

const namedWindow = async (item: { id: number; title?: string }) => {
  try {
    const { value } = (await MessageBox.prompt(
      t("meta.prompt.message1"),
      t("meta.prompt.message2"),
      {
        confirmButtonText: t("meta.prompt.confirm"),
        cancelButtonText: t("meta.prompt.cancel"),
        defaultValue: item.title,
      }
    )) as { value: string };
    const response = await putMeta(String(item.id), { title: value });
    await syncRenamedMeta(item.id, value, response.data);
    Message.success(t("meta.prompt.success") + value);
  } catch {
    Message.info(t("meta.prompt.info"));
  }
};

const deletedWindow = async (
  item: { id: number },
  resetLoading: () => void
) => {
  try {
    await MessageBox.confirm(
      t("meta.confirm.message1"),
      t("meta.confirm.message2"),
      {
        confirmButtonText: t("meta.confirm.confirm"),
        cancelButtonText: t("meta.confirm.cancel"),
        type: "warning",
      }
    );
    await deleteMeta(String(item.id));
    removeMetaFromCaches(item.id);
    await refreshAfterRemoval();
    Message.success(t("meta.confirm.success"));
  } catch {
    Message.info(t("meta.confirm.info"));
    resetLoading();
  }
};
</script>

<style scoped lang="scss">
.meta-list {
  padding: 12px;
}

.col-name {
  display: flex;
  flex: 1;
  gap: 16px;
  align-items: center;
  min-width: 0;
}

.col-size,
.col-author {
  flex-shrink: 0;
  width: 100px;
  padding-right: 24px;
  font-size: var(--font-size-sm, 13px);
  color: var(--text-secondary, #64748b);
  text-align: right;
}

.col-resources {
  flex-shrink: 0;
  width: 90px;
  padding-right: 24px;
  font-size: var(--font-size-sm, 13px);
  color: var(--text-secondary, #64748b);
  text-align: right;
}

.col-actions {
  flex-shrink: 0;
  width: 48px;
  text-align: center;
}

.item-thumb {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 52px;
  height: 52px;
  overflow: hidden;
  background: var(--bg-hover, #f8fafc);
  border: 1px solid var(--border-color, #e2e8f0);
  border-radius: var(--radius-sm, 12px);
}

.item-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.thumb-placeholder {
  color: var(--text-muted, #94a3b8);
}

.thumb-placeholder .svg-inline--fa {
  font-size: 24px;
}

.item-name {
  padding: 0;
  overflow: hidden;
  font-size: var(--font-size-md, 14px);
  font-weight: var(--font-weight-medium, 500);
  color: var(--text-primary, #1e293b);
  text-align: start;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
  background: transparent;
  border: 0;
}

.actions-icon {
  padding: 6px;
  font-size: 22px;
  color: var(--text-secondary, #64748b);
  cursor: pointer;
  background: transparent;
  border: 0;
  border-radius: var(--radius-sm, 12px);
  opacity: 0.6;
  transition: all var(--transition-fast, 0.15s ease);
}

.actions-icon:hover {
  color: var(--text-primary, #1e293b);
  background: var(--bg-active, #e2e8f0);
  opacity: 1;
}

.events-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.events-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary, #1e293b);
}

.events-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.events-card {
  min-height: 88px;
  padding: 10px;
  background: var(--bg-hover, #f8fafc);
  border: 1px solid var(--border-color, #e2e8f0);
  border-radius: var(--radius-md, 12px);
}

.events-card-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-secondary, #64748b);
}

.events-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 18px;
  padding: 0 6px;
  font-size: 11px;
  color: var(--primary-color, #03a9f4);
  background: var(--primary-light, rgb(3 169 244 / 12%));
  border-radius: 9px;
}

.events-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.events-item {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: flex-start;
  padding: 6px 8px;
  font-size: 12px;
  background: var(--bg-card, #fff);
  border: 1px solid var(--border-color, #e2e8f0);
  border-radius: 8px;
}

.events-index {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-secondary, #64748b);
  background: var(--bg-hover, #f1f5f9);
  border-radius: 999px;
}

.events-main {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.events-title-text {
  overflow: hidden;
  font-weight: 600;
  color: var(--text-primary, #1e293b);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.events-name-sub {
  overflow: hidden;
  font-size: 11px;
  color: var(--text-muted, #94a3b8);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.events-type {
  flex-shrink: 0;
  padding: 2px 8px;
  color: var(--text-secondary, #64748b);
  background: var(--bg-hover, #f1f5f9);
  border: 1px solid var(--border-color, #e2e8f0);
  border-radius: 999px;
}

.events-empty {
  font-size: 12px;
  color: var(--text-muted, #94a3b8);
}

.used-scenes-value {
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 100%;
}

.used-scenes-controls {
  display: flex;
  gap: 6px;
  align-items: center;
  min-width: 0;
}

.used-scenes-select {
  flex: 1;
  min-width: 120px;

  :deep(.el-select__wrapper) {
    align-items: center;
    min-height: 24px;
  }

  :deep(.el-select__selection) {
    align-items: center;
    min-width: 0;
  }

  :deep(.el-select__selected-item),
  :deep(.el-select__placeholder) {
    width: 100%;
    overflow: hidden;
    line-height: 20px;
    text-align: center;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.used-scenes-enter-btn {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  height: 24px;
  padding: 0 10px;
  font-size: 12px;
  line-height: 1;
  border-radius: 12px;
}

:global(.detail-link-select-popper .el-select-dropdown__item) {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: flex-start;
  width: 100%;
  text-align: left;
}

:global(.detail-link-select-popper-scene.el-select__popper) {
  width: var(--detail-link-select-scene-width) !important;
  min-width: var(--detail-link-select-scene-width) !important;
  padding: 0 !important;
}

:global(
  .detail-link-select-popper-scene.el-select__popper .el-select-dropdown
) {
  width: 100% !important;
  min-width: 100% !important;
}

:global(
  .detail-link-select-popper.el-select__popper .el-select-dropdown__item.hover,
  .detail-link-select-popper.el-select__popper .el-select-dropdown__item:hover,
  .detail-link-select-popper.el-select__popper
    .el-select-dropdown__item.is-hovering
) {
  color: var(--primary-color, #03a9f4) !important;
  background: var(--primary-light, rgb(3 169 244 / 12%)) !important;
}

:global(
  .detail-link-select-popper.el-select__popper
    .el-select-dropdown__item.selected:not(.hover, .is-hovering, :hover),
  .detail-link-select-popper.el-select__popper
    .el-select-dropdown__item.is-selected:not(.hover, .is-hovering, :hover)
) {
  font-weight: 500 !important;
  color: var(--primary-color, #03a9f4) !important;
  background: transparent !important;
}

.list-view {
  :deep(.col-checkbox) {
    width: 40px;
  }

  .col-name {
    gap: 12px;
  }

  .col-author {
    flex-shrink: 0;
    width: 120px;
    padding-right: 24px;
    overflow: hidden;
    font-size: var(--font-size-sm, 13px);
    color: var(--text-secondary, #64748b);
    text-align: right;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.enter-edit-btn {
  display: inline-flex !important;
  gap: 8px !important;
  align-items: center !important;
  justify-content: center !important;
  width: 100%;
  height: 52px !important;
  min-height: 52px !important;
  font-size: 16px !important;
  font-weight: 600 !important;
  cursor: pointer !important;
  border-radius: var(
    --standard-page-max-radius,
    calc(var(--radius-lg, 24px) / 3)
  ) !important;
}
</style>
