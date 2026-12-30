import { isDshStudio, fixedPreference } from "@/utils/dshStudio";
import defaultSettings from "@/settings";

// 导入 Element Plus 中英文语言包
import zhCn from "element-plus/es/locale/lang/zh-cn";
import { store } from "@/store";
import { DeviceEnum } from "@/enums/DeviceEnum";
import { SidebarStatusEnum } from "@/enums/SidebarStatusEnum";

// setup
export const useAppStore = defineStore("app", () => {
  // state
  // Viewport dimensions belong to this tab, not to the shared account.
  const device = ref<string>(DeviceEnum.DESKTOP);
  const size = useStorage("size", defaultSettings.size);
  const language = isDshStudio
    ? fixedPreference("zh-CN")
    : useStorage("language", defaultSettings.language, undefined, {
        writeDefaults: false,
      });
  const sidebarStatus = useStorage<string>(
    "sidebarStatus",
    SidebarStatusEnum.OPENED,
    undefined,
    { writeDefaults: false }
  );
  const locale = ref<typeof zhCn | Record<string, unknown>>(zhCn); // 默认使用中文

  const sidebar = reactive({
    opened: sidebarStatus.value === SidebarStatusEnum.OPENED,
    withoutAnimation: false,
  });
  const activeTopMenuPath = useStorage("activeTopMenuPath", "");

  // actions
  function setSidebar(opened: boolean) {
    sidebar.opened = opened;
    if (device.value === DeviceEnum.DESKTOP) {
      sidebarStatus.value = opened
        ? SidebarStatusEnum.OPENED
        : SidebarStatusEnum.CLOSED;
    }
  }
  function toggleSidebar() {
    setSidebar(!sidebar.opened);
  }
  function closeSideBar() {
    setSidebar(false);
  }
  function openSideBar() {
    setSidebar(true);
  }
  function toggleDevice(val: string) {
    if (device.value === val) return;
    device.value = val;
    sidebar.opened =
      val === DeviceEnum.DESKTOP &&
      sidebarStatus.value === SidebarStatusEnum.OPENED;
  }
  function changeSize(val: string) {
    size.value = val;
  }
  /**
   * 切换语言
   *
   * @param val
   */
  async function changeLanguage(val: string) {
    if (isDshStudio) return;
    language.value = val;
    switch (val) {
      case "en-US":
        locale.value = (await import("element-plus/es/locale/lang/en"))
          .default as unknown as typeof zhCn;
        break;
      case "ja-JP":
        locale.value = (await import("element-plus/es/locale/lang/ja"))
          .default as unknown as typeof zhCn;
        break;
      case "th-TH":
        locale.value = (await import("element-plus/es/locale/lang/th"))
          .default as unknown as typeof zhCn;
        break;
      case "zh-TW":
        locale.value = (await import("element-plus/es/locale/lang/zh-tw"))
          .default as unknown as typeof zhCn;
        break;
      case "zh-CN":
      default:
        locale.value = zhCn;
    }
  }
  /**
   * 混合模式顶部切换
   */
  function activeTopMenu(val: string) {
    activeTopMenuPath.value = val;
  }
  return {
    device,
    sidebar,
    language,
    locale,
    size,
    activeTopMenu,
    toggleDevice,
    changeSize,
    changeLanguage,
    toggleSidebar,
    closeSideBar,
    openSideBar,
    activeTopMenuPath,
  };
});

// 手动提供给 useStore() 函数 pinia 实例
// https://pinia.vuejs.org/zh/core-concepts/outside-component-usage.html#using-a-store-outside-of-a-component
export function useAppStoreHook() {
  return useAppStore(store);
}
