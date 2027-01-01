<template>
  <span v-if="useLineIcons" class="line-icon" aria-hidden="true">
    <component :is="lineIcons[name]"></component>
  </span>
  <font-awesome-icon v-else :icon="['fas', name]"></font-awesome-icon>
</template>

<script setup lang="ts">
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Box,
  Brush,
  Clock,
  Close,
  Collection,
  Edit,
  Filter,
  Folder,
  FullScreen,
  Grid,
  House,
  List,
  Location,
  Operation,
  Position,
  Refresh,
  ScaleToOriginal,
  Search,
  Suitcase,
  SwitchButton,
  Upload,
} from "@element-plus/icons-vue";
import { computed } from "vue";
import { currentThemeName } from "@/composables/themeState";

// 暖阳和新粗犷保留饱满的实心图标，其他风格使用线性图标。
const useLineIcons = computed(
  () => !["edu-friendly", "neo-brutalism"].includes(currentThemeName.value)
);
const lineIcons = {
  home: House,
  "arrows-rotate": Refresh,
  "th-large": Folder,
  "puzzle-piece": Box,
  "layer-group": Collection,
  "map-location-dot": Location,
  sliders: Operation,
  toolbox: Suitcase,
  "right-from-bracket": SwitchButton,
  "chevron-right": ArrowRight,
  filter: Filter,
  xmark: Close,
  expand: FullScreen,
  compress: ScaleToOriginal,
  palette: Brush,
  "cloud-arrow-up": Upload,
  "pen-to-square": Edit,
  "square-plus": Collection,
  globe: Position,
  search: Search,
  clock: Clock,
  grip: Grid,
  list: List,
  "chevron-down": ArrowDown,
  "chevron-up": ArrowUp,
};
defineProps<{ name: keyof typeof lineIcons }>();
</script>

<style scoped>
.line-icon {
  display: inline-flex;
  flex-shrink: 0;
  width: 1em;
  height: 1em;
}
</style>
