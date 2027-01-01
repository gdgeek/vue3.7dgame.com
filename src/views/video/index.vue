<template>
  <TransitionWrapper>
    <div class="video-index">
      <PageActionBar
        :title="t('video.listPageTitle')"
        :show-title="false"
        :search-placeholder="t('video.searchPlaceholder')"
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
            {{ $t("video.uploadVideo") }}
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
            :image="getVideoCover(item.image?.url)"
            :aspect-ratio="getVideoAspectRatio(item)"
            :title="item.name || t('ui.unnamed')"
            :meta="{ date: formatItemDate(item.updated_at || item.created_at) }"
            :selected="isSelected(item.id)"
            :selection-mode="hasSelection"
            :type-icon="['fas', 'video']"
            :placeholder-icon="['fas', 'video']"
            @view="openViewDialog(item.id)"
            @select="() => toggleSelection(item.id)"
          ></StandardCard>
        </template>

        <template #list-item="{ item }">
          <ResourceListRow
            :item="item"
            :selected="isSelected(item.id)"
            :view-label="t('video.viewVideo')"
            @select="toggleSelection(item.id)"
            @view="openViewDialog(item.id)"
            @rename="namedWindow(item)"
            @delete="deletedWindow(item)"
          >
            <ThumbnailImage
              :src="item.image?.url && getVideoCover(item.image.url)"
              :alt="item.name"
            >
              <div class="thumb-placeholder">
                <font-awesome-icon :icon="['fas', 'video']"></font-awesome-icon>
              </div>
            </ThumbnailImage>
          </ResourceListRow>
        </template>

        <template #empty>
          <EmptyState
            :icon="['fas', 'video']"
            :text="t('video.emptyText')"
            :action-text="t('video.uploadVideo')"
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
        dir="video"
        :file-type="fileType"
        display-formats="MP4 (H.264)"
        :max-size="80"
        :title="$t('video.uploadVideo')"
        @save-resource="saveResource"
        @success="handleUploadSuccess"
      >
      </StandardUploadDialog>

      <!-- Detail Panel -->
      <DetailPanel
        v-model="viewDialogVisible"
        :title="t('video.detailsTitle')"
        :name="currentVideo?.name || ''"
        :loading="detailLoading"
        :editable="!!currentVideo"
        :properties="detailProperties"
        :placeholder-icon="['fas', 'video']"
        :download-text="t('video.downloadText')"
        :delete-text="t('video.deleteText')"
        @download="handleDownload"
        @rename="handleRename"
        @delete="handleDelete"
        @close="handlePanelClose"
      >
        <template #info>
          <MediaSubtitleBinding
            v-if="viewDialogVisible && currentVideo"
            :resource="currentVideo"
            :player="mediaRef"
            @edit="subtitlePreview?.clearForEdit()"
            @saved="updateDisplayedResource"
          ></MediaSubtitleBinding>
        </template>
        <template #preview>
          <div class="video-caption-container">
            <video
              ref="mediaRef"
              v-if="currentVideo?.file?.url"
              :src="toHttps(currentVideo.file.url)"
              preload="metadata"
              controls
              class="video-preview"
            ></video>
            <InlineSubtitlePreview
              ref="subtitlePreview"
              v-if="currentVideo"
              :resource="currentVideo"
              :player="mediaRef"
            ></InlineSubtitlePreview>
          </div>
        </template>
      </DetailPanel>
    </div>
  </TransitionWrapper>
</template>

<script setup lang="ts">
import ThumbnailImage from "@/components/StandardPage/ThumbnailImage.vue";
import InlineSubtitlePreview from "@/components/subtitles/InlineSubtitlePreview.vue";
import MediaSubtitleBinding from "@/views/subtitle/MediaSubtitleBinding.vue";
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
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
import TransitionWrapper from "@/components/TransitionWrapper.vue";
import {
  getVideos,
  getVideo,
  putVideo,
  deleteVideo,
  postVideo,
} from "@/api/v1/resources/index";
import { useResourceLibrary } from "@/composables/useResourceLibrary";
import {
  formatItemDate,
  parseResourceMetadata,
  resourceFileProperties,
} from "@/composables/resourceMetadata";
import type { ResourceInfo } from "@/api/v1/resources/model";
import { getVideoCover } from "@/utils/utilityFunctions";
import { printVector2 } from "@/assets/js/helper";
import { toHttps } from "@/utils/helper";
import {
  denseResourceCardGutter,
  getAspectRatioFromInfo,
} from "@/utils/resourceGrid";

const { t } = useI18n();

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
  updateDisplayedResource,
  viewDialogVisible,
  currentResource: currentVideo,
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
} = useResourceLibrary({
  kind: "video",
  list: getVideos,
  read: getVideo,
  create: postVideo,
  update: putVideo,
  remove: deleteVideo,
});

const fileType = "video/mp4";

const mediaRef = ref<HTMLMediaElement | null>(null);
const subtitlePreview = ref<InstanceType<typeof InlineSubtitlePreview> | null>(
  null
);
watch(currentVideo, () => mediaRef.value?.pause(), { flush: "sync" });
const getVideoAspectRatio = (item: ResourceInfo) =>
  getAspectRatioFromInfo(item.info);

const detailProperties = computed(() => {
  if (!currentVideo.value) return [];
  const info = parseResourceMetadata(currentVideo.value.info);
  const props = resourceFileProperties(currentVideo.value, t);
  if (info?.size)
    props.push({ label: t("ui.resolution"), value: printVector2(info.size) });
  if (info?.length)
    props.push({
      label: t("ui.duration"),
      value: info.length.toFixed(2) + "s",
    });
  return props;
});
</script>

<style scoped lang="scss">
.video-index {
  padding: 12px;
}

// Video preview in detail panel
.video-preview {
  width: 100%;
  height: 100%;
  object-fit: contain;
  background: var(--bg-hover, #000);
  border-radius: var(--radius-lg, 16px);
}

.video-caption-container {
  position: relative;
  width: 100%;
  height: 100%;
}
</style>
