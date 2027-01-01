<template>
  <el-popover
    ref="popover"
    :persistent="false"
    :hide-after="0"
    v-bind="{ role: 'dialog' }"
    placement="bottom-start"
    :width="220"
    trigger="click"
    popper-class="page-filter-popper"
    @before-enter="dropdownVisible = true"
    @before-leave="dropdownVisible = false"
  >
    <template #reference>
      <button
        type="button"
        ref="trigger"
        class="filter-trigger"
        aria-haspopup="dialog"
        :aria-expanded="dropdownVisible"
        @keydown.tab="enterOptions"
        @keydown.esc="closeFromKeyboard"
        :class="{ 'is-active': dropdownVisible || selectedCount > 0 }"
      >
        <ThemeIcon
          v-if="icon === 'filter'"
          name="filter"
          class="filter-icon"
        ></ThemeIcon>
        <font-awesome-icon
          v-else
          :icon="['fas', icon]"
          class="filter-icon"
        ></font-awesome-icon>
        <span class="filter-label">
          {{ displayLabel }}
        </span>
        <ThemeIcon
          name="chevron-down"
          class="filter-arrow"
          :class="{ 'is-open': dropdownVisible }"
        ></ThemeIcon>
      </button>
    </template>

    <!-- Popover Content -->
    <div
      ref="panel"
      class="filter-content"
      :aria-label="displayLabel"
      role="group"
      @keydown.tab="leaveOptions"
      @keydown.esc="closeFromKeyboard"
    >
      <el-scrollbar max-height="320px">
        <div class="filter-list">
          <span v-if="!options.length" class="filter-empty">{{
            t("common.noData")
          }}</span>
          <button
            v-for="opt in options"
            type="button"
            :aria-pressed="isChecked(opt.value)"
            :key="opt.value"
            class="filter-item"
            @click="toggleOption(opt.value)"
          >
            <span
              class="filter-checkbox"
              :class="{ 'is-checked': isChecked(opt.value) }"
            >
              <font-awesome-icon
                v-if="isChecked(opt.value)"
                :icon="['fas', 'check']"
                class="check-icon"
              ></font-awesome-icon>
            </span>
            <span class="filter-item-label">{{ opt.label }}</span>
          </button>
        </div>
      </el-scrollbar>

      <!-- Clear Button (only show when has selection) -->
      <div v-if="selectedCount > 0" class="filter-footer">
        <button type="button" class="clear-btn" @click="clearSelection">
          {{ t("ui.clearFilters") }}
        </button>
      </div>
    </div>
  </el-popover>
</template>

<script setup lang="ts">
import ThemeIcon from "@/components/ThemeIcon.vue";
import { ref, computed, watch } from "vue";

import { useI18n } from "vue-i18n";

const { t } = useI18n();

interface FilterOption {
  label: string;
  value: string | number;
}

const props = withDefaults(
  defineProps<{
    modelValue?: (string | number)[];
    label?: string;
    icon?: string;
    options?: FilterOption[];
    placeholder?: string;
  }>(),
  {
    modelValue: () => [],
    options: () => [],
    icon: "filter",
  }
);

const emit = defineEmits<{
  (e: "update:modelValue", value: (string | number)[]): void;
  (e: "change", value: (string | number)[]): void;
}>();

const dropdownVisible = ref(false);
const popover = ref<{ hide: () => void }>();
const trigger = ref<HTMLButtonElement>();
const panel = ref<HTMLDivElement>();
const internalValue = ref<(string | number)[]>([]);

watch(
  () => props.modelValue,
  (val) => {
    internalValue.value = val ? [...val] : [];
  },
  { immediate: true }
);

const selectedCount = computed(() => internalValue.value.length);

const displayLabel = computed(() => {
  if (selectedCount.value > 0) {
    return `${props.label || props.placeholder || t("ui.filter")} (${selectedCount.value})`;
  }
  return props.label || props.placeholder || t("ui.filter");
});

const isChecked = (value: string | number) => {
  return internalValue.value.includes(value);
};

const toggleOption = (value: string | number) => {
  const index = internalValue.value.indexOf(value);
  if (index > -1) {
    internalValue.value.splice(index, 1);
  } else {
    internalValue.value.push(value);
  }
  emit("update:modelValue", [...internalValue.value]);
  emit("change", [...internalValue.value]);
};

// 浮层由 Element Plus 移到 body 下，需保持触发器与选项之间的 Tab 顺序。
function enterOptions(event: KeyboardEvent) {
  if (!dropdownVisible.value) return;
  const first = panel.value?.querySelector("button");
  if (event.shiftKey || !first) {
    popover.value?.hide();
    return;
  }
  event.preventDefault();
  first.focus();
}

function leaveOptions(event: KeyboardEvent) {
  const buttons = panel.value?.querySelectorAll("button");
  if (!buttons?.length) return;
  const boundary = event.shiftKey ? buttons[0] : buttons[buttons.length - 1];
  if (event.target !== boundary) return;
  // 从首项反向回到触发器。从末项向前时让浏览器继续到下一个工具按钮。
  if (event.shiftKey) event.preventDefault();
  else popover.value?.hide();
  trigger.value?.focus({ preventScroll: true });
}

function closeFromKeyboard(event: KeyboardEvent) {
  if (!dropdownVisible.value || event.isComposing) return;
  event.preventDefault();
  event.stopPropagation();
  popover.value?.hide();
  trigger.value?.focus({ preventScroll: true });
}

const clearSelection = () => {
  panel.value?.querySelector<HTMLButtonElement>("button.filter-item")?.focus();
  internalValue.value = [];
  emit("update:modelValue", []);
  emit("change", []);
};
</script>

<style scoped lang="scss">
.filter-trigger {
  display: flex;
  gap: 8px;
  align-items: center;
  width: fit-content;
  height: 44px;
  padding: 0 16px;
  color: var(--text-secondary, #64748b);
  cursor: pointer;
  user-select: none;
  background: var(--bg-card, #fff);
  border: var(--border-width, 1px) solid var(--border-color, #e2e8f0);
  border-radius: var(
    --standard-page-max-radius,
    calc(var(--radius-lg, 24px) / 3)
  );
  transition: all var(--transition-fast, 0.15s ease);

  &:hover {
    color: var(--text-primary, #1e293b);
    border-color: var(--border-color-hover, #94a3b8);
  }

  &.is-active {
    color: var(--primary-color, #00baff);
    border-color: var(--primary-color, #00baff);
  }
}

.filter-icon {
  font-size: 20px;
  color: inherit;
}

.filter-label {
  font-size: var(--font-size-md, 14px);
  font-weight: 500;
  white-space: nowrap;
}

.filter-arrow {
  font-size: 20px;
  color: inherit;
  transition: transform var(--transition-normal, 0.2s ease);

  &.is-open {
    transform: rotate(180deg);
  }
}
</style>

<style lang="scss">
.page-filter-popper {
  padding: 0 !important;
  overflow: hidden;
  background: var(--bg-card, #fff) !important;
  border: var(--border-width, 1px) solid var(--border-color, #e2e8f0) !important;
  border-radius: var(
    --standard-page-max-radius,
    calc(var(--radius-lg, 24px) / 3)
  ) !important;
  box-shadow: var(--shadow-lg, 0 8px 24px rgb(0 0 0 / 12%)) !important;

  .filter-content {
    display: flex;
    flex-direction: column;
  }

  .filter-list {
    padding: 12px 8px;
  }

  .filter-empty {
    display: block;
    padding: 10px;
    color: var(--text-secondary);
    text-align: center;
  }

  .filter-item {
    display: flex;
    gap: 16px;
    align-items: center;
    width: 100%;
    padding: 16px;
    font: inherit;
    color: inherit;
    text-align: start;
    cursor: pointer;
    background: none;
    border: 0;
    border-radius: calc(var(--radius-md, 20px) - 8px);
    transition: background var(--transition-fast, 0.15s ease);

    &:hover {
      background: var(--bg-hover, #f8fafc);
    }
  }

  .filter-checkbox {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    border: 2px solid var(--border-color, #e2e8f0);
    border-radius: 6px;
    transition: all var(--transition-fast, 0.15s ease);

    &.is-checked {
      background: var(--primary-color, #00baff);
      border-color: var(--primary-color, #00baff);

      .check-icon {
        font-size: 16px;
        font-weight: 600;
        color: var(--text-inverse, #fff);
      }
    }
  }

  .filter-item-label {
    font-size: 16px;
    font-weight: 500;
    color: var(--text-primary, #1e293b);
  }

  .filter-footer {
    padding: 12px;
    border-top: var(--border-width, 1px) solid var(--border-color, #e2e8f0);
  }

  .clear-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 44px;
    font-size: 15px;
    color: var(--text-secondary, #64748b);
    cursor: pointer;
    background: var(--bg-secondary, #f1f5f9);
    border: none;
    border-radius: var(
      --standard-page-max-radius,
      calc(var(--radius-lg, 24px) / 3)
    );
    transition: all var(--transition-fast, 0.15s ease);

    &:hover {
      color: var(--text-primary, #1e293b);
      background: var(--bg-tertiary, #e2e8f0);
    }
  }
}
</style>
