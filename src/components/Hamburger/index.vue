<template>
  <button
    type="button"
    :aria-label="t('ui.toggleSidebar')"
    :title="t('ui.toggleSidebar')"
    :aria-expanded="isActive"
    class="sidebar-toggle px-[15px] flex items-center justify-center color-[var(--el-text-color-regular)]"
    @click="toggleClick"
  >
    <svg
      v-if="isStandardTheme"
      class="hamburger"
      width="1em"
      height="1em"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      aria-hidden="true"
    >
      <rect x="1.75" y="2.75" width="16.5" height="14.5" rx="3" />
      <path d="M7.5 3v14" />
    </svg>
    <font-awesome-icon
      v-else
      :icon="['fas', isActive ? 'outdent' : 'indent']"
      class="hamburger"
      style="font-size: 24px"
    ></font-awesome-icon>
  </button>
</template>
<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { isStandardTheme } from "@/composables/themeState";

const { t } = useI18n();
defineProps({
  isActive: {
    required: true,
    type: Boolean,
    default: false,
  },
});

const emit = defineEmits(["toggleClick"]);

function toggleClick() {
  emit("toggleClick");
}
</script>

<style scoped lang="scss">
.sidebar-toggle {
  padding-block: 0;
  cursor: pointer;
  background: transparent;
  border: 0;
}

.hamburger {
  vertical-align: middle;
  cursor: pointer;
}
</style>
