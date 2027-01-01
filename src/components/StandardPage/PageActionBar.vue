<template>
  <div class="page-action-bar">
    <!-- Row 1: Title line -->
    <div v-if="showTitleRow" class="title-row">
      <div class="title-area">
        <h2 v-if="showTitle" class="page-title">{{ title }}</h2>
        <p v-if="subtitle" class="page-subtitle">{{ subtitle }}</p>
      </div>
    </div>

    <!-- Row 2: Controls toolbar -->
    <div class="controls-row">
      <div class="controls-left">
        <p
          v-if="selectionCount > 0"
          class="selection-count selection-count-inline"
        >
          {{ t("ui.selected", { count: selectionCount }) }}
        </p>

        <!-- Search - Hide in selection mode -->
        <div v-if="showSearch && selectionCount === 0" class="search-box">
          <ThemeIcon name="search" class="search-icon"></ThemeIcon>
          <input
            v-model="searchValue"
            type="search"
            :aria-label="searchPlaceholder || t('ui.search')"
            class="search-input"
            :placeholder="searchPlaceholder || t('ui.search')"
            @keydown.enter="handleSearch"
          />
        </div>

        <!-- Custom filters slot (tags, visibility, etc.) - Hide in selection mode -->
        <slot v-if="selectionCount === 0" name="filters"></slot>
      </div>

      <div class="controls-right">
        <!-- Batch actions - Show in selection mode -->
        <template v-if="selectionCount > 0">
          <el-button
            v-if="isPageSelected"
            @click="$emit('cancel-select-all-page')"
          >
            <font-awesome-icon
              :icon="['fas', 'square-minus']"
              style="margin-right: 4px; font-size: 18px"
            ></font-awesome-icon>
            {{ t("ui.cancelSelectAll") }}
          </el-button>
          <el-button v-else @click="$emit('select-all-page')">
            <font-awesome-icon
              :icon="['fas', 'check-double']"
              style="margin-right: 4px; font-size: 18px"
            ></font-awesome-icon>
            {{ t("ui.selectAllPage") }}
          </el-button>
          <el-button @click="$emit('batch-download')">
            <font-awesome-icon
              :icon="['fas', 'download']"
              style="margin-right: 4px; font-size: 18px"
            ></font-awesome-icon>
            {{ t("ui.batchDownload") }}
          </el-button>
          <el-button type="danger" @click="$emit('batch-delete')">
            <font-awesome-icon
              :icon="['fas', 'trash-can']"
              style="margin-right: 4px; font-size: 18px"
            ></font-awesome-icon>
            {{ t("ui.batchDelete") }}
          </el-button>
          <el-button @click="$emit('cancel-selection')">{{
            t("common.cancel")
          }}</el-button>
        </template>

        <!-- Normal actions - Hide in selection mode -->
        <template v-else>
          <!-- Sort buttons -->
          <template v-if="showSort">
            <div class="sort-control">
              <button
                type="button"
                class="sort-btn"
                :class="{ active: isSortedByTime }"
                :aria-pressed="isSortedByTime"
                @click="toggleSort(sortByTime)"
              >
                <ThemeIcon name="clock" class="sort-icon"></ThemeIcon>
                {{ t("ui.time") }}
                <ThemeIcon
                  v-if="isSortedByTime"
                  :name="sortAscending ? 'chevron-down' : 'chevron-up'"
                  class="sort-arrow"
                ></ThemeIcon>
              </button>

              <button
                v-if="showNameSort"
                type="button"
                class="sort-btn"
                :class="{ active: isSortedByName }"
                :aria-pressed="isSortedByName"
                @click="toggleSort(sortByNameField)"
              >
                <span class="sort-az">A<small>Z</small></span>
                {{ t("common.name") }}
                <ThemeIcon
                  v-if="isSortedByName"
                  :name="sortAscending ? 'chevron-down' : 'chevron-up'"
                  class="sort-arrow"
                ></ThemeIcon>
              </button>
            </div>
          </template>

          <!-- Vertical Divider -->
          <div v-if="showSort && showViewToggle" class="vertical-divider"></div>

          <!-- View toggle -->
          <div v-if="showViewToggle" class="view-toggle">
            <div class="segment-control">
              <button
                type="button"
                class="segment-btn"
                :class="{ active: currentView === 'grid' }"
                :title="t('ui.gridView')"
                :aria-pressed="currentView === 'grid'"
                @click="setView('grid')"
              >
                <ThemeIcon name="grip"></ThemeIcon>
              </button>
              <button
                type="button"
                class="segment-btn"
                :class="{ active: currentView === 'list' }"
                :title="t('ui.listView')"
                :aria-pressed="currentView === 'list'"
                @click="setView('list')"
              >
                <ThemeIcon name="list"></ThemeIcon>
              </button>
            </div>
          </div>

          <slot name="actions"></slot>
        </template>
      </div>
    </div>

    <!-- Row 3 (optional): Tabs slot -->
    <div v-if="$slots.tabs" class="tabs-row">
      <slot name="tabs"></slot>
    </div>
  </div>
</template>

<script setup lang="ts">
import ThemeIcon from "@/components/ThemeIcon.vue";
import { ref, computed, watch, onBeforeUnmount, onDeactivated } from "vue";
import { useI18n } from "vue-i18n";
import type { PageActionBarProps, ViewMode } from "./types";

const { t } = useI18n();

const props = withDefaults(
  defineProps<
    PageActionBarProps & { selectionCount?: number; isPageSelected?: boolean }
  >(),
  {
    showTitle: true,
    showSearch: true,
    showSort: true,
    showNameSort: true,
    showViewToggle: true,
    defaultView: "grid",
    defaultSort: "-created_at",
    sortByName: "name",
    sortByTime: "created_at",
    selectionCount: 0,
    isPageSelected: false,
  }
);

const emit = defineEmits<{
  (e: "search", value: string): void;
  (e: "sort-change", value: string): void;
  (e: "view-change", mode: ViewMode): void;
  (e: "batch-download"): void;
  (e: "batch-delete"): void;
  (e: "cancel-selection"): void;
  (e: "select-all-page"): void;
  (e: "cancel-select-all-page"): void;
}>();

const searchValue = ref("");
const currentSort = ref(props.defaultSort);
const currentView = ref<ViewMode>(props.defaultView);
let searchTimer: ReturnType<typeof setTimeout> | null = null;

const sortByNameField = computed(() => props.sortByName || "name");
const showTitle = computed(() => props.showTitle);
const showTitleRow = computed(() => showTitle.value || !!props.subtitle);

const isSortedByTime = computed(() =>
  currentSort.value.includes(props.sortByTime)
);
const isSortedByName = computed(() =>
  currentSort.value.includes(sortByNameField.value)
);
const sortAscending = computed(() => !currentSort.value.startsWith("-"));

const cancelSearch = () => {
  if (searchTimer !== null) clearTimeout(searchTimer);
  searchTimer = null;
};

const handleSearch = (event: KeyboardEvent) => {
  if (event.isComposing) return;
  cancelSearch();
  emit("search", searchValue.value);
};

watch(
  searchValue,
  (value) => {
    cancelSearch();
    if (value === "") {
      emit("search", value);
      return;
    }
    searchTimer = setTimeout(() => {
      searchTimer = null;
      emit("search", value);
    }, 300);
  },
  { flush: "sync" }
);
onBeforeUnmount(cancelSearch);
onDeactivated(cancelSearch);

const toggleSort = (field: string) => {
  if (currentSort.value === field) {
    currentSort.value = "-" + field;
  } else if (currentSort.value === "-" + field) {
    currentSort.value = field;
  } else {
    currentSort.value = "-" + field;
  }
  emit("sort-change", currentSort.value);
};

const setView = (mode: ViewMode) => {
  currentView.value = mode;
  emit("view-change", mode);
};

defineExpose({
  searchValue,
  currentSort,
  currentView,
});
</script>

<style scoped lang="scss">
.page-action-bar {
  container: resource-toolbar / inline-size;
  display: flex;
  flex-direction: column;
  gap: 0;
  padding-bottom: 4px;
  margin-bottom: 16px;
  border-bottom: var(--border-width, 1px) solid var(--border-color, #e2e8f0);
}

// ===== Title Row =====
.title-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: 24px 0 16px;
}

.title-area {
  flex: 1;
}

.page-title {
  margin: 0;
  font-size: 24px;
  font-weight: 600;
  line-height: 1.3;
  color: var(--text-primary, #1e293b);
}

.page-subtitle {
  margin: 6px 0 0;
  font-size: var(--font-size-md, 14px);
  line-height: 1.5;
  color: var(--text-secondary, #64748b);
}

// Selection info container
.selection-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  align-items: flex-end;
  margin-top: 0;
}

.selection-count {
  margin: 0;
  font-size: var(--font-size-md, 14px);
  font-weight: var(--font-weight-medium, 500);
  line-height: 1.5;
  color: var(--primary-color, #00baff);
}

.selection-count-inline {
  display: inline-flex;
  align-items: center;
  min-height: 40px;
}

.select-all-btn {
  height: auto;
  padding: 0;
  font-size: 12px;
  font-weight: normal;

  &:hover {
    text-decoration: underline;
  }
}

// ===== Controls Row =====
.controls-row {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
  padding: 0 0 16px;
}

.controls-left {
  display: flex;
  flex: 1 1 320px;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  min-width: 0;
}

.controls-right {
  display: flex;
  flex: 0 1 auto;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  min-width: 0;
  max-width: 100%;

  // Customize action buttons to be pill-shaped
  :deep(.el-button) {
    padding: 8px 20px; // Ensure enough padding for pill shape
    margin-left: 0;
    border-radius: var(
      --standard-page-max-radius,
      calc(var(--radius-lg, 24px) / 3)
    );
  }
}

// ===== Search Box =====
.search-box {
  position: relative;
  display: flex;
  align-items: center;
  width: 280px;
  max-width: 100%;
}

.search-icon {
  position: absolute;
  left: 16px;
  font-size: 20px;
  color: var(--text-muted, #94a3b8);
  pointer-events: none;
}

.search-input {
  width: 100%;
  height: 44px;
  padding: 0 16px 0 48px;
  font-size: var(--font-size-md, 14px);
  color: var(--text-primary, #1e293b);
  background: var(--bg-card, #fff);
  border: var(--border-width, 1px) solid var(--border-color, #e2e8f0);
  border-radius: var(
    --standard-page-max-radius,
    calc(var(--radius-lg, 24px) / 3)
  );
  outline: none;
  transition: all var(--transition-fast, 0.15s ease);

  &::placeholder {
    color: var(--text-muted, #94a3b8);
  }

  &:focus {
    border-color: var(--primary-color, #00baff);
    box-shadow: 0 0 0 3px var(--primary-light, rgb(0 186 255 / 10%));
  }
}

// ===== Vertical Divider =====
// Updated to separate Sort and View groups visually
.vertical-divider {
  width: 1px;
  height: 24px;
  margin: 0 4px 0 0;
  background-color: var(--border-color, #e2e8f0);
}

// ===== Sort Buttons =====
.sort-control {
  display: flex;
  gap: 8px; // Increased gap for pill buttons
  align-items: center;
  padding: 2px; // Add padding to avoid shadow clipping
  margin-right: 12px;
}

.sort-btn {
  display: inline-flex;
  gap: 6px;
  align-items: center;
  justify-content: center;
  height: 40px; // Match view toggle height
  padding: 0 16px; // More horizontal padding
  font-size: var(--font-size-sm, 13px);
  font-weight: 500;
  color: var(--text-secondary, #64748b);
  cursor: pointer;
  background: transparent;
  border: none;
  border-radius: 8px; // Standard rounded rectangle
  transition: all var(--transition-fast, 0.15s ease);

  &:hover {
    color: var(--text-primary, #1e293b);
    background: var(--bg-tertiary, #e2e8f0);
  }

  &.active {
    font-weight: 600;
    color: var(--primary-color, #00baff);
    background: var(--bg-card, #fff);
    box-shadow:
      0 1px 3px rgb(0 0 0 / 10%),
      0 1px 2px rgb(0 0 0 / 6%); // Soft shadow

    &:hover {
      background: var(--bg-card, #fff); // Keep white on hover
    }
  }

  .sort-icon {
    font-size: 18px;
  }

  .sort-az {
    display: flex;
    align-items: center;
    font-size: 12px;
    font-weight: 600;
    line-height: 1;

    small {
      font-size: 10px;
    }
  }

  .sort-arrow {
    margin-left: 0;
    font-size: 18px; // Matching icon size
  }
}

// ===== View Toggle (Segment Control) =====
.view-toggle {
  .segment-control {
    box-sizing: border-box;
    display: flex;
    gap: 2px;
    align-items: center;
    height: 40px;
    padding: 3px;
    background-color: var(--bg-secondary, #f1f5f9);
    border: var(--border-width, 1px) solid var(--border-color, #e2e8f0); // Added border
    border-radius: 8px;
    box-shadow: inset 0 1px 2px rgb(0 0 0 / 5%); // Optional: slight inset for track depth

    :global(.dark) & {
      background-color: var(--bg-page);
      border-color: var(--border-color);
    }
  }

  .segment-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 32px; // Slightly smaller to fit with padding
    padding: 0;
    color: var(--text-secondary, #64748b);
    cursor: pointer;
    background: transparent;
    border: none;
    border-radius: 6px;
    transition: all var(--transition-fast, 0.15s ease);

    .svg-inline--fa {
      font-size: 20px;
    }

    &:hover:not(.active) {
      color: var(--text-primary, #1e293b);
    }

    &.active {
      color: var(--primary-color, #00baff);
      background-color: var(--bg-card, #fff);
      box-shadow:
        0 1px 2px rgb(0 0 0 / 10%),
        0 1px 1px rgb(0 0 0 / 5%); // Enhanced shadow

      .svg-inline--fa {
        font-variation-settings: "FILL" 1;
      }
    }
  }
}

// ===== Tabs Row =====
.tabs-row {
  padding: 8px 0 0;
}

@container resource-toolbar (width <= 640px) {
  .controls-row {
    align-items: stretch;
  }

  .controls-left,
  .controls-right {
    flex-basis: 100%;
    width: 100%;
  }

  .search-box {
    flex: 1 1 160px;
    min-width: 0;
  }

  .controls-left :deep(.resource-scope-filter) {
    flex-basis: 100%;
    width: 100%;
  }

  .controls-left :deep(.el-select) {
    min-width: 0;
    max-width: 100%;
  }

  .controls-right {
    gap: var(--spacing-sm, 8px);
  }

  .sort-control {
    gap: 4px;
    margin-right: 0;
  }

  .sort-btn {
    padding-right: 12px;
    padding-left: 12px;
  }

  .vertical-divider {
    display: none;
  }
}
</style>
