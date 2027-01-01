<template>
  <div
    v-if="safeTotalPages > 1 || currentPage > 1"
    class="page-pagination"
    :class="{ sticky: props.sticky }"
  >
    <el-button
      round
      class="page-btn"
      :disabled="currentPage <= 1"
      @click="changePage(Math.min(currentPage - 1, safeTotalPages))"
    >
      <font-awesome-icon
        :icon="['fas', 'chevron-left']"
        class="btn-icon"
        style="margin-right: 4px; font-size: 18px"
      ></font-awesome-icon>
      {{ t("ui.paginationPrev") }}
    </el-button>

    <span class="page-info">
      {{ t("ui.paginationPrefix") }}
      <el-input
        v-model="targetPageInput"
        v-bind="{ inputmode: 'numeric', 'aria-label': t('ui.paginationPage') }"
        @input="dirty = true"
        class="page-input"
        size="small"
        @keydown.enter.prevent="jumpToPage"
        @blur="jumpToPage"
      ></el-input>
      {{ t("ui.paginationSuffix", { total: safeTotalPages }) }}
    </span>

    <el-button
      round
      class="page-btn"
      :disabled="currentPage >= safeTotalPages"
      @click="changePage(currentPage + 1)"
    >
      {{ t("ui.paginationNext") }}
      <font-awesome-icon
        :icon="['fas', 'chevron-right']"
        class="btn-icon"
        style="margin-left: 4px; font-size: 18px"
      ></font-awesome-icon>
    </el-button>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { PagePaginationProps } from "./types";

const props = withDefaults(defineProps<PagePaginationProps>(), {
  sticky: false,
});
const emit = defineEmits<{
  (e: "page-change", page: number): void;
}>();
const { t } = useI18n();

const safeTotalPages = computed(() => Math.max(1, props.totalPages || 1));
const targetPageInput = ref(String(props.currentPage));
let dirty = false;

watch(
  () => props.currentPage,
  (page) => {
    dirty = false;
    targetPageInput.value = String(page);
  }
);

const changePage = (page: number) => {
  if (page < 1 || page > safeTotalPages.value) return;
  if (page === props.currentPage) return;
  emit("page-change", page);
};

// 仅在回车或失焦时提交，输入两位数时不提前翻页。
const jumpToPage = (event: Event) => {
  if (!dirty || (event instanceof KeyboardEvent && event.isComposing)) return;
  dirty = false;
  const value = targetPageInput.value.trim();
  if (!/^\d+$/.test(value)) {
    targetPageInput.value = String(props.currentPage);
    return;
  }
  const page = Math.min(Math.max(Number(value), 1), safeTotalPages.value);
  targetPageInput.value = String(page);
  changePage(page);
};
</script>

<style scoped lang="scss">
.page-pagination {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  align-items: center;
  justify-content: center;
  max-width: 100%;
  padding: 20px 0;

  &.sticky {
    position: sticky;
    bottom: 10px;
    z-index: 20;
    width: fit-content;
    padding: 10px 14px;
    margin: 12px auto 0;
    background: var(--bg-page, #f8fafc);
    backdrop-filter: blur(6px);
    border: 1px solid var(--border-color, #e2e8f0);
    border-radius: var(
      --standard-page-max-radius,
      calc(var(--radius-lg, 24px) / 3)
    );
  }
}

.page-btn {
  // el-button handles most styles. We just ensure alignment if needed.
  display: inline-flex;
  align-items: center;
  margin-left: 0;
  border-radius: var(
    --standard-page-max-radius,
    calc(var(--radius-lg, 24px) / 3)
  );
}

.page-info {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  justify-content: center;
  min-width: 0;
  max-width: 100%;
  font-size: 14px;
  color: var(--el-text-color-secondary, #909399);
  user-select: none;

  strong {
    font-weight: 600;
    color: var(--el-text-color-primary, #303133);
  }
}

.page-input {
  width: 46px;

  :deep(.el-input__inner) {
    padding-right: 4px;
    padding-left: 4px;
    text-align: center;
  }
}
</style>
