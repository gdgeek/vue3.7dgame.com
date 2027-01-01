<template>
  <div v-if="studioEditorEmbedded" class="studio-editor-layout">
    <header class="studio-editor-toolbar">
      <EditorVersionToolbar studio-embedded></EditorVersionToolbar>
    </header>
    <router-view :key="getPageTransitionKey(route)"></router-view>
  </div>
  <div v-else class="wh-full" :class="classObj">
    <!-- 遮罩层 -->
    <div
      v-if="isMobile && isOpenSidebar"
      class="wh-full fixed-lt z-999 bg-black bg-opacity-30"
      @click="handleOutsideClick"
    ></div>

    <!-- 公用侧边栏 -->
    <Sidebar class="sidebar-container"></Sidebar>

    <!-- 混合布局 -->
    <div v-if="layout === LayoutEnum.MIX" class="mix-container">
      <div class="mix-container__left">
        <SidebarMenu
          :menu-list="mixLeftMenus"
          :base-path="activeTopMenuPath"
        ></SidebarMenu>
        <div class="sidebar-toggle">
          <hamburger
            :is-active="appStore.sidebar.opened"
            @toggle-click="toggleSidebar"
          ></hamburger>
        </div>
      </div>

      <div
        ref="mainPane"
        :class="{ hasTagsView: showTagsView }"
        class="main-container"
      >
        <div :class="{ 'fixed-header': fixedHeader }">
          <TagsView v-if="showTagsView"></TagsView>
        </div>
        <AppMain></AppMain>
        <Settings v-if="defaultSettings.showSettings"></Settings>
        <Footer :maxwidth="true"></Footer>
        <!-- 返回顶部 -->
        <el-backtop target=".main-container">
          <svg-icon icon-class="backtop" size="24px"></svg-icon>
        </el-backtop>
      </div>
    </div>

    <!-- 左侧和顶部布局 -->
    <div
      v-else
      ref="mainPane"
      :class="{ hasTagsView: showTagsView }"
      class="main-container"
    >
      <div :class="{ 'fixed-header': fixedHeader }">
        <NavBar v-if="layout === 'left'"></NavBar>
        <TagsView v-if="showTagsView"></TagsView>
      </div>
      <AppMain></AppMain>
      <Settings v-if="defaultSettings.showSettings"></Settings>
      <Footer :maxwidth="true"></Footer>
      <!-- 返回顶部 -->
      <el-backtop target=".main-container">
        <svg-icon icon-class="backtop" size="24px"></svg-icon>
      </el-backtop>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useAppStore, useSettingsStore, usePermissionStore } from "@/store";
import defaultSettings from "@/settings";
import Footer from "./components/NavBar/components/Footer.vue";
import EditorVersionToolbar from "./components/NavBar/components/EditorVersionToolbar.vue";
import { isStudioEditorEmbedRoute } from "@/composables/useStudioEditorBridge";
import { DeviceEnum } from "@/enums/DeviceEnum";
import { LayoutEnum } from "@/enums/LayoutEnum";
import type { RouteRecordRaw } from "vue-router";
import { getPageTransitionKey } from "@/router/pageTransitionKey";

const appStore = useAppStore();
const settingsStore = useSettingsStore();
const permissionStore = usePermissionStore();
const width = useWindowSize().width;

const WIDTH_DESKTOP = 992; // 响应式布局容器固定宽度  大屏（>=1200px） 中屏（>=992px） 小屏（>=768px）
const isMobile = computed(() => appStore.device === DeviceEnum.MOBILE);
const isOpenSidebar = computed(() => appStore.sidebar.opened);
const fixedHeader = computed(() => settingsStore.fixedHeader); // 是否固定header
const showTagsView = computed(() => settingsStore.tagsView); // 是否显示tagsView
const layout = computed(() => settingsStore.layout); // 布局模式 left top mix
const activeTopMenuPath = computed(() => appStore.activeTopMenuPath); // 顶部菜单激活path
const mixLeftMenus = computed(
  () => permissionStore.mixLeftMenus as unknown as RouteRecordRaw[]
); // 混合布局左侧菜单

watch(
  () => activeTopMenuPath.value,
  (newVal) => {
    permissionStore.setMixLeftMenus(newVal);
  },
  {
    deep: true,
    immediate: true,
  }
);

const classObj = computed(() => ({
  hideSidebar: !appStore.sidebar.opened,
  openSidebar: appStore.sidebar.opened,
  mobile: appStore.device === DeviceEnum.MOBILE,
  [`layout-${settingsStore.layout}`]: true,
}));

watch(
  () => width.value < WIDTH_DESKTOP,
  (narrow) =>
    appStore.toggleDevice(narrow ? DeviceEnum.MOBILE : DeviceEnum.DESKTOP),
  { immediate: true }
);

function handleOutsideClick() {
  appStore.closeSideBar();
}

function toggleSidebar() {
  appStore.toggleSidebar();
}

const route = useRoute();
const mainPane = ref<HTMLElement>();
watch(
  () => getPageTransitionKey(route),
  () => {
    if (mainPane.value) mainPane.value.scrollTop = 0;
  },
  { flush: "post" }
);
const studioEditorEmbedded = computed(() => isStudioEditorEmbedRoute(route));
watch(
  () => route.fullPath,
  () => {
    if (isMobile.value && isOpenSidebar.value) {
      appStore.closeSideBar();
    }
  }
);
</script>

<style lang="scss" scoped>
.studio-editor-layout {
  height: 100vh;
  overflow: hidden;
  background: var(--el-bg-color-page);
}

.studio-editor-toolbar {
  display: flex;
  align-items: center;
  justify-content: safe flex-end;
  height: 60px;
  padding: 0 12px;
  overflow-x: auto;
  background: var(--el-bg-color);
}

.sidebar-container {
  position: fixed;
  top: 0;
  bottom: 0;
  left: 0;
  z-index: 999;
  width: $sidebar-width;
  background-color: $menu-background;
  transition: width 0.28s;

  :deep(.el-menu) {
    border: none;
  }
}

.main-container {
  position: relative;
  height: 100%;
  margin-left: $sidebar-width;
  overflow-y: auto;
  transition: margin-left 0.28s;

  .fixed-header {
    position: sticky;
    top: 0;
    z-index: 9;
    transition: width 0.28s;
  }
}

.layout-top {
  .sidebar-container {
    position: sticky;
    z-index: 999;
    display: flex;
    width: 100% !important;
    height: $navbar-height;

    :deep(.el-scrollbar) {
      flex: 1;
      height: $navbar-height;
    }

    :deep(.el-menu-item),
    :deep(.el-sub-menu__title),
    :deep(.el-menu--horizontal) {
      height: $navbar-height;
      line-height: $navbar-height;
    }

    :deep(.el-menu--collapse) {
      width: 100%;
    }
  }

  .main-container {
    /* stylelint-disable-next-line declaration-property-value-no-unknown */
    height: calc(100vh - $navbar-height);
    margin-left: 0;
  }
}

.layout-mix {
  .sidebar-container {
    width: 100% !important;
    height: $navbar-height;

    :deep(.el-scrollbar) {
      flex: 1;
      height: $navbar-height;
    }

    :deep(.el-menu-item),
    :deep(.el-sub-menu__title),
    :deep(.el-menu--horizontal) {
      height: $navbar-height;
      line-height: $navbar-height;
    }

    :deep(.el-menu--horizontal.el-menu) {
      border: none;
    }
  }

  .mix-container {
    display: flex;
    height: 100%;
    padding-top: $navbar-height;

    .mix-container__left {
      position: relative;
      width: $sidebar-width;
      height: 100%;

      :deep(.el-menu) {
        height: 100%;
        border: none;
      }

      .sidebar-toggle {
        position: absolute;
        bottom: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 100%;
        height: 50px;
        line-height: 50px;
        box-shadow: 0 0 6px -2px var(--el-color-primary);

        div:hover {
          background-color: var(--menu-background);
        }

        :deep(svg) {
          color: var(--el-color-primary) !important;
        }
      }
    }

    .main-container {
      flex: 1;
      min-width: 0;
      margin-left: 0;
    }
  }
}

.hideSidebar {
  .main-container {
    margin-left: $sidebar-width-collapsed;
  }

  &.layout-top {
    .main-container {
      margin-left: 0;
    }
  }

  &.layout-mix {
    .sidebar-container {
      width: 100% !important;
    }

    .mix-container {
      .mix-container__left {
        width: $sidebar-width-collapsed;
      }
    }
  }
}

.layout-left.hideSidebar {
  .sidebar-container {
    width: $sidebar-width-collapsed !important;
  }

  .main-container {
    margin-left: $sidebar-width-collapsed;
  }

  &.mobile {
    .sidebar-container {
      pointer-events: none;
      transition-duration: 0.3s;
      transform: translate3d(-210px, 0, 0);
    }

    .main-container {
      margin-left: 0;
    }
  }
}

.mobile {
  .main-container {
    margin-left: 0;
  }

  &.layout-top {
    // 顶部模式全局变量修改
    --el-menu-item-height: $navbar-height;
  }
}
</style>
