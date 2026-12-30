<template>
  <TransitionWrapper>
    <div class="particle-index">
      <PageActionBar
        :title="t('particle.listPageTitle')"
        :search-placeholder="t('particle.searchPlaceholder')"
        @search="handleSearch"
        @sort-change="handleSortChange"
        @view-change="handleViewChange"
      >
        <template #actions>
          <el-button type="primary" @click="openUploadDialog">
            <font-awesome-icon
              :icon="['fas', 'upload']"
              style="margin-right: 4px; font-size: 18px"
            ></font-awesome-icon>
            {{ $t("particle.uploadParticle") }}
          </el-button>
        </template>
      </PageActionBar>

      <ViewContainer
        :items="items"
        :view-mode="viewMode"
        :loading="loading"
        :load-failed="loadFailed"
        :filtered="filtered"
        @retry="refresh"
      >
        <template #grid-card="{ item }">
          <mr-p-p-card
            :item="item"
            :type="t('particle.typeName')"
            color="#e67e22"
            @named="namedWindow"
            @deleted="deletedWindow"
          >
            <template #enter>
              <router-link :to="`/resource/particle/view?id=${item.id}`">
                <el-button
                  v-if="item.info === null || item.image === null"
                  type="warning"
                  size="small"
                >
                  {{ $t("particle.initializeParticleData") }}
                </el-button>
                <el-button v-else type="primary" size="small">
                  {{ $t("particle.viewParticle") }}
                </el-button>
              </router-link>
            </template>
          </mr-p-p-card>
        </template>

        <template #list-item="{ item }">
          <div class="col-name">
            <div class="item-thumb">
              <ThumbnailImage
                :src="item.image?.url && toHttps(item.image.url)"
                :alt="item.name"
              >
                <div class="thumb-placeholder">
                  <font-awesome-icon
                    :icon="['fas', 'circle-dot']"
                  ></font-awesome-icon>
                </div>
              </ThumbnailImage>
            </div>
            <span class="item-name">{{ item.name || "—" }}</span>
          </div>
          <div class="col-size">{{ formatFileSize(item.file?.size) }}</div>
          <div class="col-date">
            {{ formatItemDate(item.updated_at || item.created_at) }}
          </div>
          <div class="col-actions">
            <el-dropdown trigger="click">
              <font-awesome-icon
                :icon="['fas', 'ellipsis']"
                class="actions-icon"
              ></font-awesome-icon>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item
                    ><router-link
                      :to="`/resource/particle/view?id=${item.id}`"
                      >{{ $t("particle.viewParticle") }}</router-link
                    ></el-dropdown-item
                  >
                  <el-dropdown-item @click="namedWindow(item)">{{
                    t("common.edit")
                  }}</el-dropdown-item>
                  <el-dropdown-item @click="deletedWindow(item, () => {})">{{
                    t("common.delete")
                  }}</el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </div>
        </template>

        <template #empty>
          <EmptyState
            :icon="['fas', 'circle-dot']"
            :text="t('common.noData')"
            :action-text="t('particle.uploadParticle')"
            @action="openUploadDialog"
          ></EmptyState>
        </template>
      </ViewContainer>

      <PagePagination
        :current-page="pagination.current"
        :total-pages="totalPages"
        @page-change="handlePageChange"
      >
      </PagePagination>

      <mr-p-p-upload-dialog
        v-model="uploadDialogVisible"
        dir="particle"
        :file-type="fileType"
        :show-effect-type-select="true"
        @save-resource="saveParticle"
        @success="handleUploadSuccess"
      >
        {{ $t("particle.uploadFile") }}
      </mr-p-p-upload-dialog>
    </div>
  </TransitionWrapper>
</template>

<script setup lang="ts">
import ThumbnailImage from "@/components/StandardPage/ThumbnailImage.vue";
import { logger } from "@/utils/logger";
import { ref } from "vue";
import { useI18n } from "vue-i18n";
import { Message, MessageBox } from "@/components/Dialog";
import {
  PageActionBar,
  ViewContainer,
  PagePagination,
  EmptyState,
} from "@/components/StandardPage";
import MrPPCard from "@/components/MrPP/MrPPCard/index.vue";
import MrPPUploadDialog from "@/components/MrPP/MrPPUploadDialog/index.vue";
import TransitionWrapper from "@/components/TransitionWrapper.vue";
import {
  getParticles,
  putParticle,
  deleteParticle,
  postParticle,
} from "@/api/v1/resources/index";
import { usePageRead } from "@/composables/usePageRead";
import { usePageData } from "@/composables/usePageData";
import { useWebMcpUploadIntent } from "@/composables/useWebMcpUploadIntent";
import { toHttps } from "@/utils/helper";

const { t } = useI18n();

const {
  items,
  loading,
  loadFailed,
  filtered,
  pagination,
  viewMode,
  totalPages,
  refresh,
  handleSearch,
  handleSortChange,
  handlePageChange,
  handleViewChange,
} = usePageData({
  fetchFn: usePageRead((params, signal) =>
    getParticles(params.sort, params.search, params.page, undefined, signal)
  ),
});

const uploadDialogVisible = ref(false);
const fileType = ref(".json");

const openUploadDialog = () => {
  uploadDialogVisible.value = true;
};
const trackWebMcpUpload = useWebMcpUploadIntent(
  openUploadDialog,
  () => uploadDialogVisible.value
);
const handleUploadSuccess = async () => {
  uploadDialogVisible.value = false;
  refresh();
};

const saveParticle = async (
  name: string,
  file_id: number,
  totalFiles: number,
  callback: (id: number) => void,
  effectType?: string,
  info?: string,
  image_id?: number
) => {
  try {
    const data: {
      name: string;
      file_id: number;
      effect_type?: string;
      info?: string;
      image_id?: number;
    } = { name, file_id };
    if (effectType) data.effect_type = effectType;
    if (info) data.info = info;
    if (image_id) data.image_id = image_id;
    const response = await trackWebMcpUpload(() => postParticle(data));
    if (response.data.id) callback(response.data.id);
  } catch (err) {
    logger.error("Failed to save particle:", err);
    callback(-1);
  }
};

const namedWindow = async (item: { id: number; name?: string }) => {
  try {
    const { value } = (await MessageBox.prompt(
      t("particle.prompt.message1"),
      t("particle.prompt.message2"),
      {
        confirmButtonText: t("particle.prompt.confirm"),
        cancelButtonText: t("particle.prompt.cancel"),
        defaultValue: item.name || "",
      }
    )) as { value: string };
    await putParticle(item.id, { name: value });
    refresh();
    Message.success(t("particle.prompt.success") + value);
  } catch {
    Message.info(t("particle.prompt.info"));
  }
};

const deletedWindow = async (
  item: { id: number },
  resetLoading: () => void
) => {
  try {
    await MessageBox.confirm(
      t("particle.confirm.message1"),
      t("particle.confirm.message2"),
      {
        confirmButtonText: t("particle.confirm.confirm"),
        cancelButtonText: t("particle.confirm.cancel"),
        type: "warning",
      }
    );
    await deleteParticle(item.id);
    refresh();
    Message.success(t("particle.confirm.success"));
  } catch {
    Message.info(t("particle.confirm.info"));
    resetLoading();
  }
};

const formatFileSize = (bytes?: number) => {
  if (!bytes) return "—";
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(2) + " KB";
  return (bytes / (1024 * 1024)).toFixed(2) + " MB";
};
const formatItemDate = (dateStr?: string) => {
  if (!dateStr) return "—";
  const d = new Date(dateStr);
  return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`;
};
</script>

<style scoped lang="scss">
.particle-index {
  padding: 20px;
}

.col-name {
  display: flex;
  flex: 1;
  gap: 12px;
  align-items: center;
  min-width: 0;
}

.col-size,
.col-date {
  flex-shrink: 0;
  width: 120px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
  text-align: center;
}

.col-date {
  width: 140px;
}

.col-actions {
  flex-shrink: 0;
  width: 60px;
  text-align: center;
}

.item-thumb {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  overflow: hidden;
  background: var(--el-fill-color-light);
  border-radius: 8px;

  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
}

.thumb-placeholder {
  color: var(--el-text-color-placeholder);

  .svg-inline--fa {
    font-size: 24px;
  }
}

.item-name {
  overflow: hidden;
  font-size: 14px;
  color: var(--el-text-color-primary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.actions-icon {
  padding: 4px;
  font-size: 20px;
  color: var(--el-text-color-secondary);
  cursor: pointer;
  border-radius: 4px;

  &:hover {
    color: var(--el-text-color-primary);
    background: var(--el-fill-color);
  }
}
</style>
