<template>
  <el-drawer
    v-model="settingsVisible"
    size="300"
    :title="$t('settings.project')"
  >
    <el-divider v-if="!isDshStudio">{{ $t("settings.theme") }}</el-divider>

    <div v-if="!isDshStudio" class="flex-center">
      <el-switch
        v-model="isDark"
        :active-icon="Moon"
        :inactive-icon="Sunny"
        @change="changeTheme"
      ></el-switch>
    </div>

    <el-divider>{{ $t("settings.interface") }}</el-divider>

    <div v-if="!isDshStudio" class="settings-option">
      <span class="text-xs">{{ $t("settings.themeColor") }}</span>
      <ThemeColorPicker
        v-model="settingsStore.themeColor"
        @update:model-value="changeThemeColor"
      ></ThemeColorPicker>
    </div>

    <div class="settings-option">
      <span class="text-xs">{{ $t("settings.tagsView") }}</span>
      <el-switch v-model="settingsStore.tagsView"></el-switch>
    </div>

    <div class="settings-option">
      <span class="text-xs">{{ $t("settings.fixedHeader") }}</span>
      <el-switch v-model="settingsStore.fixedHeader"></el-switch>
    </div>

    <div class="settings-option">
      <span class="text-xs">{{ $t("settings.sidebarLogo") }}</span>
      <el-switch v-model="settingsStore.sidebarLogo"></el-switch>
    </div>

    <!-- <div class="settings-option">
      <span class="text-xs">{{ $t("settings.watermark") }}</span>
      <el-switch v-model="settingsStore.watermarkEnabled"></el-switch>
    </div> -->

    <el-divider style="white-space: nowrap">{{
      $t("settings.navigation")
    }}</el-divider>

    <LayoutSelect
      v-model="settingsStore.layout"
      @update:model-value="changeLayout"
    ></LayoutSelect>
  </el-drawer>
</template>

<script setup lang="ts">
import { isDshStudio } from "@/utils/dshStudio";
import { Moon, Sunny } from "@element-plus/icons-vue";
import { useSettingsStore, usePermissionStore, useAppStore } from "@/store";
import { LayoutEnum } from "@/enums/LayoutEnum";
import { ThemeEnum } from "@/enums/ThemeEnum";
import type { RouteRecordRaw } from "vue-router";

const route = useRoute();
const appStore = useAppStore();
const settingsStore = useSettingsStore();
const permissionStore = usePermissionStore();

const settingsVisible = computed({
  get() {
    return settingsStore.settingsVisible;
  },
  set() {
    settingsStore.settingsVisible = false;
  },
});

/**
 * 切换主题颜色
 */
function changeThemeColor(color: string) {
  settingsStore.changeThemeColor(color);
}

/**
 * 切换主题
 */
const isDark = ref<boolean>(settingsStore.theme === ThemeEnum.DARK);
const changeTheme = (_val: string | number | boolean) => {
  settingsStore.changeTheme(isDark.value ? ThemeEnum.DARK : ThemeEnum.LIGHT);
};

/**
 * 切换布局
 */
function changeLayout(layout: string) {
  settingsStore.changeLayout(layout);
  if (layout === LayoutEnum.MIX) {
    route.name && againActiveTop(route.name as string);
  } else if (layout === LayoutEnum.TOP) {
    appStore.openSideBar();
  }
}

function againActiveTop(newVal: string) {
  const parent = findOutermostParent(
    permissionStore.routes as AppRoute[],
    newVal
  );
  if (parent && appStore.activeTopMenuPath !== parent.path) {
    appStore.activeTopMenu(parent.path);
  }
}

type AppRoute = RouteRecordRaw & {
  children?: AppRoute[];
  name?: string | symbol | null;
};

function findOutermostParent(tree: AppRoute[], findName: string) {
  const parentMap: Record<string, AppRoute | null> = {};

  function buildParentMap(node: AppRoute, parent: AppRoute | null) {
    parentMap[String(node.name)] = parent;

    if (node.children) {
      for (let i = 0; i < node.children.length; i++) {
        buildParentMap(node.children[i], node);
      }
    }
  }

  for (let i = 0; i < tree.length; i++) {
    buildParentMap(tree[i], null);
  }

  let currentNode = parentMap[findName];
  while (currentNode) {
    if (!parentMap[currentNode.name as string]) {
      return currentNode;
    }
    currentNode = parentMap[currentNode.name as string];
  }

  return null;
}
</script>

<style lang="scss" scoped>
.settings-option {
  @apply py-1 flex-x-between;
}
</style>
