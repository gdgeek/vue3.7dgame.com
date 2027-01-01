import { useStorage } from "@vueuse/core";
import { computed } from "vue";
import { isDshStudio, fixedPreference } from "@/utils/dshStudio";
import { defaultTheme } from "@/styles/themes";

// 视觉组件只订阅这一份主题偏好，无需初始化路由、设置仓库和主题监听器。
export const currentThemeName = isDshStudio
  ? fixedPreference("standard")
  : useStorage<string>("appTheme", defaultTheme.name, undefined, {
      writeDefaults: false,
    });

export const isStandardTheme = computed(
  () => currentThemeName.value === "standard"
);
