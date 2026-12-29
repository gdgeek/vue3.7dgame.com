<template>
  <section class="app-main" :style="{ minHeight: minHeight }">
    <router-view>
      <template #default="{ Component, route }">
        <transition
          :key="getPageTransitionKey(route)"
          enter-active-class="animate__animated animate__fadeIn"
          mode="out-in"
        >
          <keep-alive :include="cachedViews">
            <component :is="Component" :key="route.path"></component>
          </keep-alive>
        </transition>
      </template>
    </router-view>
  </section>
</template>

<script setup lang="ts">
import { useSettingsStore, useTagsViewStore } from "@/store";
import { getPageTransitionKey } from "@/router/pageTransitionKey";
import variables from "@/styles/variables.module.scss";

const cachedViews = computed(() => useTagsViewStore().cachedViews); // 缓存页面集合
const minHeight = computed(() => {
  const navbarHeight = `var(--app-navbar-height, ${variables["navbar-height"]})`;
  if (useSettingsStore().tagsView) {
    return `calc(100vh - ${navbarHeight} - ${variables["tags-view-height"]})`;
  } else {
    return `calc(100vh - ${navbarHeight})`;
  }
});
</script>

<style lang="scss" scoped>
.app-main {
  position: relative;
  background-color: var(--el-bg-color-page);
}
</style>
