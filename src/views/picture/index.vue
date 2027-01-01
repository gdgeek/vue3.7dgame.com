<template>
  <TransitionWrapper>
    <div class="picture-index">
      <PageActionBar
        :title="t('route.resourceManagement.pictureManagement.pictureList')"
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
            {{ $t("picture.uploadPicture") }}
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
            :image="getPictureThumbnailUrl(item)"
            :aspect-ratio="getPictureAspectRatio(item)"
            :title="item.name || t('ui.unnamed')"
            :meta="{ date: formatItemDate(item.updated_at || item.created_at) }"
            :placeholder-icon="['fas', 'image']"
            :selected="isSelected(item.id)"
            :selection-mode="hasSelection"
            :type-icon="['fas', 'image']"
            @view="openViewDialog(item.id)"
            @select="() => toggleSelection(item.id)"
          ></StandardCard>
        </template>

        <template #list-item="{ item }">
          <ResourceListRow
            :item="item"
            :selected="isSelected(item.id)"
            :view-label="t('picture.viewPicture')"
            @select="toggleSelection(item.id)"
            @view="openViewDialog(item.id)"
            @rename="namedWindow(item)"
            @delete="deletedWindow(item)"
          >
            <ThumbnailImage
              :src="getPictureThumbnailUrl(item)"
              :alt="item.name"
            >
              <div class="thumb-placeholder">
                <font-awesome-icon :icon="['fas', 'image']"></font-awesome-icon>
              </div>
            </ThumbnailImage>
          </ResourceListRow>
        </template>

        <template #empty>
          <EmptyState
            :icon="['fas', 'image']"
            :text="t('picture.emptyText')"
            :action-text="t('picture.uploadPicture')"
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
        dir="picture"
        :file-type="fileType"
        :max-size="5"
        :title="$t('picture.uploadPicture')"
        @save-resource="saveResource"
        @success="handleUploadSuccess"
      >
      </StandardUploadDialog>

      <!-- Detail Panel -->
      <DetailPanel
        v-model="viewDialogVisible"
        :title="t('picture.viewPicture')"
        :name="currentPicture?.name || ''"
        :loading="detailLoading"
        :editable="!!currentPicture"
        :properties="detailProperties"
        :placeholder-icon="['fas', 'image']"
        :download-text="t('ui.download')"
        :delete-text="t('ui.deleteResource')"
        @download="handleDownload"
        @rename="handleRename"
        @delete="handleDelete"
        @close="handlePanelClose"
      >
        <template #preview>
          <img
            v-if="currentPicture?.file?.url"
            :src="toHttps(currentPicture.file.url)"
            :alt="currentPicture.name"
          />
        </template>
      </DetailPanel>
    </div>
  </TransitionWrapper>
</template>

<script setup lang="ts">
import ThumbnailImage from "@/components/StandardPage/ThumbnailImage.vue";
import { computed } from "vue";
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
  getPictures,
  getPicture,
  putPicture,
  deletePicture,
  postPicture,
} from "@/api/v1/resources/index";
import { useResourceLibrary } from "@/composables/useResourceLibrary";
import {
  formatItemDate,
  parseResourceMetadata,
  resourceFileProperties,
} from "@/composables/resourceMetadata";
import type { ResourceInfo } from "@/api/v1/resources/model";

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
  viewDialogVisible,
  currentResource: currentPicture,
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
  kind: "picture",
  list: getPictures,
  read: getPicture,
  create: postPicture,
  update: putPicture,
  remove: deletePicture,
});

const fileType = "image/jpeg, image/png";
const detailProperties = computed(() => {
  if (!currentPicture.value) return [];
  const info = parseResourceMetadata(currentPicture.value.info);
  return [
    ...resourceFileProperties(
      currentPicture.value,
      t,
      "verse.listPage.createdTime"
    ),
    ...(info?.size
      ? [
          {
            label: t("picture.view.info.item5"),
            value: printVector2(info.size),
          },
        ]
      : []),
  ];
});

const getPictureThumbnailUrl = (item: ResourceInfo) => {
  return toHttps(item.file?.url || item.image?.url || "");
};

const getPictureAspectRatio = (item: ResourceInfo) =>
  getAspectRatioFromInfo(item.info);
</script>

<style scoped lang="scss">
.picture-index {
  padding: 12px;
}
</style>
