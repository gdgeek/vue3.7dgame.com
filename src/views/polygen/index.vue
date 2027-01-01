<template>
  <TransitionWrapper>
    <div class="polygen-index">
      <PageActionBar
        :title="t('polygen.listPageTitle')"
        :show-title="false"
        :search-placeholder="t('polygen.searchPlaceholder')"
        :selection-count="selectedCount"
        :is-page-selected="isPageSelected"
        @search="handleSearchWithScope"
        @sort-change="handleSortChangeWithScope"
        @view-change="handleViewChange"
        @batch-download="handleBatchDownload"
        @batch-delete="handleBatchDelete"
        @cancel-selection="handleCancelSelection"
        @select-all-page="handleSelectAllPage"
        @cancel-select-all-page="handleCancelSelectAllPage"
      >
        <template #filters>
          <ResourceScopeFilter
            v-bind="scopeProps"
            @scene-change="handleSceneChangeWithReset"
            @entity-change="handleEntityChange"
          ></ResourceScopeFilter>
        </template>
        <template #actions>
          <el-button type="primary" @click="openUploadDialog">
            <font-awesome-icon
              :icon="['fas', 'upload']"
              style="margin-right: 4px; font-size: 18px"
            ></font-awesome-icon>
            {{ $t("polygen.uploadPolygen") }}
          </el-button>
        </template>
      </PageActionBar>

      <ViewContainer
        :items="displayItems"
        :view-mode="viewMode"
        :loading="loading"
        :load-failed="loadFailed"
        :filtered="filtered"
        @retry="retryLoading"
        :card-gutter="denseResourceCardGutter"
        @row-click="(item) => openViewDialog(item.id)"
      >
        <template #grid-card="{ item }">
          <StandardCard
            class="polygen-card"
            :image="item.image?.url"
            :title="item.name || t('ui.unnamed')"
            :meta="{ date: formatItemDate(item.updated_at || item.created_at) }"
            :selected="isSelected(item.id)"
            :selection-mode="hasSelection"
            :type-icon="['fas', 'cube']"
            :placeholder-icon="['fas', 'cube']"
            @view="openViewDialog(item.id)"
            @select="() => toggleSelection(item.id)"
          ></StandardCard>
        </template>

        <template #list-item="{ item }">
          <ResourceListRow
            :item="item"
            :selected="isSelected(item.id)"
            :view-label="t('polygen.viewPolygen')"
            @select="toggleSelection(item.id)"
            @view="openViewDialog(item.id)"
            @rename="namedWindow(item)"
            @delete="deletedWindow(item)"
          >
            <ThumbnailImage
              :src="item.image?.url && toHttps(item.image.url)"
              :alt="item.name"
            >
              <div class="thumb-placeholder">
                <font-awesome-icon :icon="['fas', 'cube']"></font-awesome-icon>
              </div>
            </ThumbnailImage>
          </ResourceListRow>
        </template>

        <template #empty>
          <EmptyState
            :icon="['fas', 'cube']"
            :text="t('polygen.emptyText')"
            :action-text="t('polygen.uploadPolygen')"
            @action="openUploadDialog"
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

      <!-- Dialogs -->
      <StandardUploadDialog
        v-if="uploadDialogMounted"
        v-model="uploadDialogVisible"
        dir="polygen"
        :file-type="fileType"
        :max-size="30"
        :title="$t('polygen.uploadPolygen')"
        :compatibility-title="t('polygen.uploadCompatibility.title')"
        :compatibility-notes="modelCompatibilityNotes"
        @save-resource="saveResource"
        @success="handleUploadSuccess"
      >
      </StandardUploadDialog>

      <!-- Detail Panel -->
      <DetailPanel
        v-model="viewDialogVisible"
        :title="t('polygen.detailsTitle')"
        :name="currentPolygen?.name || ''"
        :loading="detailLoading"
        :editable="!!currentPolygen"
        preview-height="360px"
        :properties="detailProperties"
        :placeholder-icon="['fas', 'cube']"
        :download-text="t('polygen.downloadText')"
        :delete-text="t('polygen.deleteText')"
        @download="handleDownload"
        @rename="handleRename"
        @delete="handleDelete"
        @close="handlePanelClose"
      >
        <template #preview>
          <div
            v-if="currentPolygen"
            class="polygen-preview"
            :class="{ 'has-animations': hasAnimations }"
            @mouseenter="isPreviewHovered = true"
            @mouseleave="isPreviewHovered = false"
            @pointerdown.capture="handlePreviewInteracted"
            @wheel.capture.passive="handlePreviewInteracted"
            @touchstart.capture.passive="handlePreviewInteracted"
          >
            <polygen-view
              ref="polygenViewRef"
              :key="currentPolygen.id"
              :file="currentPolygen.file"
              :has-animations="hasAnimations"
              @loaded="handleModelLoaded"
            ></polygen-view>
            <div
              v-show="isPreviewHovered && !hasPreviewInteracted"
              class="preview-center-hint"
            >
              <font-awesome-icon :icon="['fas', 'hand']"></font-awesome-icon>
            </div>
          </div>
          <div v-else class="preview-placeholder">
            <font-awesome-icon :icon="['fas', 'cube']"></font-awesome-icon>
          </div>
        </template>
      </DetailPanel>
    </div>
  </TransitionWrapper>
</template>

<script setup lang="ts">
import ThumbnailImage from "@/components/StandardPage/ThumbnailImage.vue";
import { computed, defineAsyncComponent, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { useRoute, useRouter } from "vue-router";
import {
  PageActionBar,
  ViewContainer,
  PagePagination,
  EmptyState,
  StandardCard,
  DetailPanel,
  ResourceScopeFilter,
} from "@/components/StandardPage";
import ResourceListRow from "@/components/StandardPage/ResourceListRow.vue";
import { StandardUploadDialog } from "@/composables/useResourceUpload";
import { useModelThumbnails } from "./useModelThumbnails";
import TransitionWrapper from "@/components/TransitionWrapper.vue";
import {
  getPolygens,
  getPolygen,
  putPolygen,
  deletePolygen,
  postPolygen,
} from "@/api/v1/resources/index";
import { useResourceLibrary } from "@/composables/useResourceLibrary";
import {
  formatItemDate,
  parseResourceMetadata,
  resourceFileProperties,
} from "@/composables/resourceMetadata";
import type { ResourceInfo } from "@/api/v1/resources/model";

import { toHttps } from "@/utils/helper";
import { denseResourceCardGutter } from "@/utils/resourceGrid";

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const PolygenView = defineAsyncComponent(
  () => import("@/components/PolygenView.vue")
);

const {
  loading,
  loadFailed,
  filtered,
  retryLoading,
  viewMode,
  handleViewChange,
  scopeProps,
  displayItems,
  displayCurrentPage,
  displayTotalPages,
  handleSearchWithScope,
  handleSortChangeWithScope,
  handlePageChangeWithScope,
  handleSceneChangeWithReset,
  handleEntityChange,
  selectedCount,
  hasSelection,
  isSelected,
  toggleSelection,
  isPageSelected,
  handleSelectAllPage,
  handleCancelSelectAllPage,
  handleCancelSelection,
  uploadDialogMounted,
  uploadDialogVisible,
  openUploadDialog,
  saveResource,
  handleUploadSuccess,
  viewDialogVisible,
  currentResource: currentPolygen,
  detailLoading,
  openViewDialog,
  handlePanelClose,
  handleRename,
  namedWindow,
  handleDelete,
  deletedWindow,
  handleBatchDelete,
  handleDownload,
  handleBatchDownload,
  updateDisplayedResource,
} = useResourceLibrary({
  kind: "polygen",
  list: getPolygens,
  read: getPolygen,
  create: postPolygen,
  update: putPolygen,
  remove: deletePolygen,
  onClose: () => clearDetailQuery(),
});

const fileType = ".glb";
const modelCompatibilityNotes = computed(() => [
  t("polygen.uploadCompatibility.textureFormats"),
  t("polygen.uploadCompatibility.recommendation"),
]);
const polygenViewRef = ref<InstanceType<typeof PolygenView> | null>(null);
const isPreviewHovered = ref(false);
const hasPreviewInteracted = ref(false);
const loadedModelStats = ref<{ faces?: number; vertices?: number } | null>(
  null
);
const autoOpenedResourceId = ref<number | null>(null);

const formatModelStat = (value: unknown) => {
  const numericValue = Number(value);
  return Number.isFinite(numericValue) && numericValue > 0
    ? numericValue.toLocaleString()
    : "—";
};

const detailProperties = computed(() => {
  if (!currentPolygen.value) return [];
  const info = parseResourceMetadata(currentPolygen.value.info);
  const faces = info?.faces ?? loadedModelStats.value?.faces;
  const vertices = info?.vertices ?? loadedModelStats.value?.vertices;
  return [
    ...resourceFileProperties(currentPolygen.value, t),
    { label: t("ui.modelFaces"), value: formatModelStat(faces) },
    { label: t("ui.modelVertices"), value: formatModelStat(vertices) },
  ];
});

const getQueryResourceId = () => {
  const rawResourceId = Array.isArray(route.query.resourceId)
    ? route.query.resourceId[0]
    : route.query.resourceId;
  const rawOpen = Array.isArray(route.query.open)
    ? route.query.open[0]
    : route.query.open;

  if (rawOpen === "0") {
    return null;
  }

  const parsedId = Number(rawResourceId);
  return Number.isSafeInteger(parsedId) && parsedId > 0 ? parsedId : null;
};

const clearDetailQuery = () => {
  if (route.query.resourceId === undefined && route.query.open === undefined) {
    return;
  }

  const nextQuery = { ...route.query };
  delete nextQuery.resourceId;
  delete nextQuery.open;
  void router.replace({
    path: route.path,
    query: nextQuery,
  });
};

const hasAnimations = ref(false);

watch(
  currentPolygen,
  (current) => {
    hasAnimations.value =
      parseResourceMetadata(current?.info)?.hasAnimations ?? false;
    isPreviewHovered.value = false;
    hasPreviewInteracted.value = false;
    loadedModelStats.value = null;
  },
  { flush: "sync" }
);

const updateDisplayedThumbnail = (
  id: number,
  image: NonNullable<ResourceInfo["image"]>
) => {
  updateDisplayedResource(id, { image, image_id: image.id });
};

const { capturePreview } = useModelThumbnails({
  items: displayItems,
  loading,
  panelVisible: viewDialogVisible,
  current: currentPolygen,
  update: updateDisplayedThumbnail,
});

const handleModelLoaded = (info: {
  size: { x: number; y: number; z: number };
  center: { x: number; y: number; z: number };
  faces?: number;
  vertices?: number;
  anim?: { name: string; length: number }[];
}) => {
  const hasAnimationsFromLoaded = !!(info.anim && info.anim.length > 0);
  hasAnimations.value = hasAnimations.value || hasAnimationsFromLoaded;
  loadedModelStats.value = {
    faces: info.faces,
    vertices: info.vertices,
  };

  const preview = polygenViewRef.value;
  if (preview) void capturePreview(() => preview.screenshot());
};

const handlePreviewInteracted = () => {
  hasPreviewInteracted.value = true;
};

watch(
  () => [route.query.resourceId, route.query.open],
  () => {
    const requestedResourceId = getQueryResourceId();
    if (requestedResourceId == null) {
      autoOpenedResourceId.value = null;
      return;
    }

    if (autoOpenedResourceId.value === requestedResourceId) {
      return;
    }

    autoOpenedResourceId.value = requestedResourceId;
    void openViewDialog(requestedResourceId);
  },
  { immediate: true }
);
</script>

<style scoped lang="scss">
.polygen-index {
  padding: 12px;
}
</style>

<!-- Unscoped: Override DetailPanel's Teleported .panel-preview for polygen -->
<style lang="scss">
.panel-preview:has(.polygen-preview) {
  aspect-ratio: unset !important;
  overflow: visible !important;
}

// These styles target teleported DOM (via DetailPanel's Teleport to="body")
// and MUST be unscoped to take effect.
.polygen-preview {
  position: relative;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  overflow: visible;
  background: var(--bg-secondary, #f1f5f9);
  border: 1px solid var(--border-color, #e2e8f0);
  border-radius: var(--radius-lg, 16px);

  &.has-animations {
    .box-card #three {
      border-radius: var(--radius-lg, 16px) var(--radius-lg, 16px) 0 0;
    }
  }

  .box-card {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
    background: transparent !important;
    background-color: transparent !important;
    border: none !important;
    box-shadow: none !important;

    .el-card__body {
      display: flex;
      flex: 1;
      flex-direction: column;
      padding: 0;
      background: transparent !important;
    }

    #three {
      flex: 1;
      height: 100%;
      min-height: 0;
      background: transparent !important;
      border-radius: var(--radius-lg, 16px);
    }

    .animation-bar {
      flex-shrink: 0;
      border-radius: 0 0 var(--radius-lg, 16px) var(--radius-lg, 16px);
    }
  }
}

.panel-preview > .preview-placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  color: var(--text-muted, #94a3b8);
  background: var(--bg-secondary, #f1f5f9);
  border: 1px solid var(--border-color, #e2e8f0);
  border-radius: var(--radius-lg, 16px);

  .svg-inline--fa {
    font-size: 48px;
  }
}

.preview-center-hint {
  position: absolute;
  top: 50%;
  left: 50%;
  z-index: 3;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  font-size: 11px;
  color: #fff;
  pointer-events: none;
  background: rgb(30 41 59 / 45%);
  backdrop-filter: blur(6px);
  border: 1px solid rgb(255 255 255 / 28%);
  border-radius: 50%;
  transform: translate(-50%, -50%);
  animation:
    preview-hint-float 1.8s ease-in-out infinite,
    preview-hint-pulse 1.8s ease-in-out infinite;
}

@keyframes preview-hint-float {
  0%,
  100% {
    transform: translate(-50%, -50%);
  }

  50% {
    transform: translate(-50%, calc(-50% - 5px));
  }
}

@keyframes preview-hint-pulse {
  0%,
  100% {
    box-shadow: 0 0 0 0 rgb(255 255 255 / 35%);
  }

  70% {
    box-shadow: 0 0 0 12px rgb(255 255 255 / 0%);
  }
}
</style>
