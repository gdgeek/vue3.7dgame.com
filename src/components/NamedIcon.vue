<template>
  <component :is="icon" v-bind="{ 'aria-hidden': 'true' }"></component>
</template>

<script setup lang="ts">
import { computed } from "vue";
import * as icons from "@element-plus/icons-vue";

const props = defineProps<{ name?: string }>();

// 配置只能选取图标，不负责解析 DOM 标签或应用内的其他组件。
const icon = computed(() => {
  const key = (typeof props.name === "string" ? props.name : "")
    .replace(/^el-icon-/, "")
    .replace(/(^|-)([a-z])/g, (_, _dash: string, letter: string) =>
      letter.toUpperCase()
    );
  return Object.hasOwn(icons, key)
    ? icons[key as keyof typeof icons]
    : icons.Grid;
});
</script>
