<template>
  <div class="col-checkbox" @click.stop>
    <el-checkbox
      v-bind="{ 'aria-label': name }"
      :model-value="selected"
      @change="emit('select')"
    ></el-checkbox>
  </div>
  <div class="col-name">
    <div class="item-thumb" aria-hidden="true"><slot></slot></div>
    <button
      type="button"
      class="item-name"
      :title="name"
      @click.stop="emit('view')"
    >
      {{ name }}
    </button>
  </div>
  <div class="col-size">{{ resourceSize(item.file?.size) }}</div>
  <div class="col-date">
    {{ formatItemDate(item.updated_at || item.created_at) }}
  </div>
  <div class="col-actions" @click.stop>
    <el-dropdown trigger="click">
      <button
        type="button"
        class="actions-icon"
        :aria-label="t('ui.moreActions') + ' ' + name"
      >
        <font-awesome-icon :icon="['fas', 'ellipsis']"></font-awesome-icon>
      </button>
      <template #dropdown>
        <el-dropdown-menu>
          <el-dropdown-item @click="emit('view')">{{
            viewLabel
          }}</el-dropdown-item>
          <el-dropdown-item @click="emit('rename')">{{
            t("common.rename")
          }}</el-dropdown-item>
          <el-dropdown-item @click="emit('delete')">{{
            t("common.delete")
          }}</el-dropdown-item>
        </el-dropdown-menu>
      </template>
    </el-dropdown>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type { ResourceInfo } from "@/api/v1/resources/model";
import { formatItemDate, resourceSize } from "@/composables/resourceMetadata";

const { t } = useI18n();
const props = defineProps<{
  item: ResourceInfo;
  selected: boolean;
  viewLabel: string;
}>();
const emit = defineEmits<{ select: []; view: []; rename: []; delete: [] }>();
const name = computed(() => props.item.name || t("ui.unnamed"));
</script>

<style scoped lang="scss">
.col-checkbox {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 40px;
}

.col-name {
  display: flex;
  flex: 1;
  gap: 16px;
  align-items: center;
  min-width: 0;
}

.col-size,
.col-date {
  flex-shrink: 0;
  width: 100px;
  padding-right: 24px;
  font-size: var(--font-size-sm, 13px);
  color: var(--text-secondary, #64748b);
  text-align: right;
}

.col-date {
  width: 120px;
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
  background: var(--resource-card-thumbnail-bg, #f4f7fa);
  border: 1px solid var(--border-color, #e2e8f0);
  border-radius: var(--radius-sm, 12px);

  :deep(img) {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
}

.item-thumb :deep(.thumb-placeholder) {
  font-size: 24px;
  color: var(--text-muted, #94a3b8);
}

.item-name {
  padding: 0;
  overflow: hidden;
  font-size: var(--font-size-md, 14px);
  font-weight: var(--font-weight-medium, 500);
  color: var(--text-primary, #1e293b);
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
  background: transparent;
  border: 0;
}

.actions-icon {
  display: inline-grid;
  place-items: center;
  width: 32px;
  height: 32px;
  padding: 6px;
  font-size: 18px;
  color: var(--text-secondary, #64748b);
  cursor: pointer;
  background: transparent;
  border: 0;
  border-radius: var(--radius-sm, 12px);
  transition:
    color var(--transition-fast),
    background-color var(--transition-fast);

  &:hover {
    color: var(--text-primary, #1e293b);
    background: var(--bg-active, #e2e8f0);
  }
}

.item-name:focus-visible,
.actions-icon:focus-visible {
  outline: 2px solid var(--primary-color);
  outline-offset: 2px;
}

// Match ViewContainer's header at tablet widths. Its narrower container
// layout places both metadata fields underneath the name.
@media (width <= 768px) {
  .col-size {
    display: none;
  }

  .col-date {
    width: 90px;
    padding-right: 12px;
  }

  .item-thumb {
    width: 44px;
    height: 44px;
  }
}
</style>
