<template>
  <TransitionWrapper>
    <div class="audio-index">
      <PageActionBar
        :title="t('route.resourceManagement.audioManagement.audioList')"
        :show-title="false"
        :search-placeholder="t('ui.search')"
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
            {{ $t("audio.uploadAudio") }}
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
            :image="getItemCoverUrl(item, 'audio')"
            :title="item.name || t('ui.unnamed')"
            :meta="{ date: formatItemDate(item.updated_at || item.created_at) }"
            :selected="isSelected(item.id)"
            :selection-mode="hasSelection"
            :type-icon="['fas', 'headphones']"
            :placeholder-icon="['fas', 'headphones']"
            @view="openViewDialog(item.id)"
            @select="() => toggleSelection(item.id)"
          ></StandardCard>
        </template>

        <template #list-item="{ item }">
          <ResourceListRow
            :item="item"
            :selected="isSelected(item.id)"
            :view-label="t('audio.viewAudio')"
            @select="toggleSelection(item.id)"
            @view="openViewDialog(item.id)"
            @rename="namedWindow(item)"
            @delete="deletedWindow(item)"
          >
            <img
              loading="lazy"
              decoding="async"
              :src="getItemCoverUrl(item, 'audio')"
              :alt="item.name"
            />
          </ResourceListRow>
        </template>

        <template #empty>
          <EmptyState
            :icon="['fas', 'headphones']"
            :text="t('audio.emptyText')"
            :action-text="t('audio.uploadAudio')"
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
        dir="audio"
        :file-type="fileType"
        :max-size="5"
        :title="$t('audio.uploadAudio')"
        @save-resource="saveResource"
        @success="handleUploadSuccess"
      >
      </StandardUploadDialog>

      <!-- Detail Panel -->
      <DetailPanel
        v-model="viewDialogVisible"
        :title="t('audio.viewAudio')"
        :name="currentAudio?.name || ''"
        :loading="detailLoading"
        :editable="!!currentAudio"
        :properties="detailProperties"
        :placeholder-icon="['fas', 'headphones']"
        :download-text="t('ui.download')"
        :delete-text="t('ui.deleteResource')"
        @download="handleDownload"
        @rename="handleRename"
        @delete="handleDelete"
        @close="handlePanelClose"
      >
        <template #info>
          <MediaSubtitleBinding
            v-if="viewDialogVisible && currentAudio"
            :resource="currentAudio"
            :player="mediaRef"
            @saved="updateDisplayedResource"
          ></MediaSubtitleBinding>
        </template>
        <template #preview>
          <div class="audio-preview">
            <div class="audio-cover">
              <ThumbnailImage
                :src="getItemCoverUrl(currentAudio, 'audio')"
                :alt="currentAudio?.name"
              >
                <font-awesome-icon
                  :icon="['fas', 'headphones']"
                ></font-awesome-icon>
              </ThumbnailImage>
            </div>
            <audio
              v-if="currentAudio?.file?.url"
              ref="mediaRef"
              :src="toHttps(currentAudio.file.url)"
              preload="metadata"
              controls
              class="audio-player"
            ></audio>
            <InlineSubtitlePreview
              v-if="currentAudio"
              :resource="currentAudio"
              :player="mediaRef"
            ></InlineSubtitlePreview>
          </div>
        </template>
      </DetailPanel>
    </div>
  </TransitionWrapper>
</template>

<script setup lang="ts">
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
import ThumbnailImage from "@/components/StandardPage/ThumbnailImage.vue";
import { StandardUploadDialog } from "@/composables/useResourceUpload";
import TransitionWrapper from "@/components/TransitionWrapper.vue";
import {
  getAudios,
  getAudio,
  putAudio,
  deleteAudio,
  postAudio,
} from "@/api/v1/resources/index";
import { useResourceLibrary } from "@/composables/useResourceLibrary";
import {
  formatItemDate,
  parseResourceMetadata,
  resourceFileProperties,
} from "@/composables/resourceMetadata";

import { toHttps } from "@/utils/helper";
import { denseResourceCardGutter } from "@/utils/resourceGrid";
import { getItemCoverUrl } from "@/utils/itemCover";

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
  currentResource: currentAudio,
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
  kind: "audio",
  list: getAudios,
  read: getAudio,
  create: postAudio,
  update: putAudio,
  remove: deleteAudio,
});

const fileType = "audio/mp3, audio/wav";

const mediaRef = ref<HTMLMediaElement | null>(null);
watch(currentAudio, () => mediaRef.value?.pause(), { flush: "sync" });
const detailProperties = computed(() => {
  if (!currentAudio.value) return [];
  const info = parseResourceMetadata(currentAudio.value.info);
  const props = resourceFileProperties(
    currentAudio.value,
    t,
    "verse.listPage.createdTime"
  );
  if (info?.length)
    props.push({
      label: t("video.view.info.item6"),
      value: info.length.toFixed(2) + "s",
    });
  return props;
});
</script>

<style scoped lang="scss">
.audio-index {
  padding: 12px;
}

// Audio preview in detail panel
.audio-preview {
  display: flex;
  flex-direction: column;
  gap: 12px;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  padding: 12px 24px;
}

.audio-cover {
  display: grid;
  place-items: center;
  width: 144px;
  height: 144px;
  overflow: hidden;
  font-size: 36px;
  color: var(--text-muted, #94a3b8);
  border-radius: var(--radius-md, 12px);
}

.audio-player {
  flex-shrink: 0;
  width: 100%;
  max-width: 320px;
  height: 48px;
  border-radius: var(--radius-md, 12px);

  &::-webkit-media-controls-panel {
    background: var(--bg-hover, #f1f5f9);
  }
}
</style>
