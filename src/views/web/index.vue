<template>
  <div
    class="app-container"
    :class="{ 'dark-theme': isDark }"
    @keydown.esc="sidebarVisible = false"
  >
    <!-- 导航栏 -->
    <nav
      class="nav-container"
      :class="{ 'nav-scrolled': scrolled, 'dark-theme': isDark }"
    >
      <div class="nav-left" :title="siteTitle">
        <picture class="site-mark"
          ><img
            :src="domainStore.icon || '/media/image/logo.gif'"
            alt="Logo"
            class="logo"
        /></picture>
        <RadiantText
          class="company-name"
          :duration="5"
          :fontSize="isMobile ? 16 : 20"
          :textColor="textColor"
        >
          <span class="font-bold">{{ siteTitle }}</span>
        </RadiantText>
      </div>
      <div class="nav-middle" v-if="!isMobile">
        <div
          class="nav-menu-item"
          role="link"
          tabindex="0"
          :aria-current="
            route.path === item.path.split('?')[0] ? 'page' : undefined
          "
          @keydown.enter="select(item)"
          v-for="(item, index) in navMenuItems"
          :key="index"
          @click="select(item)"
        >
          <div class="menu-text">{{ item.label }}</div>
          <div class="menu-line"></div>
        </div>
      </div>
      <div class="nav-right">
        <div class="theme-switch" v-if="!isMobile && !isDshStudio">
          <el-switch
            :model-value="isDark"
            :ariaLabel="t('ui.switchTheme')"
            inline-prompt
            :active-icon="Moon"
            :inactive-icon="Sunny"
            @change="toggleTheme"
          ></el-switch>
        </div>
        <div class="lang-select" v-if="!isMobile && !isDshStudio">
          <LangSelect></LangSelect>
        </div>
        <el-button
          type="primary"
          class="login-button"
          @click="openLoginDialog"
          :class="{ 'mobile-button': isMobile }"
        >
          {{ $t("web.login") }}
        </el-button>
        <div
          class="hamburger-menu"
          v-if="isMobile"
          role="button"
          tabindex="0"
          :aria-label="t('ui.toggleSidebar')"
          :aria-expanded="sidebarVisible"
          @keydown.enter="toggleSidebar"
          @keydown.space.prevent="toggleSidebar"
          @click="toggleSidebar"
        >
          <el-icon>
            <component :is="sidebarVisible ? Close : Fold"></component>
          </el-icon>
        </div>
      </div>
    </nav>

    <!-- 移动端侧边栏菜单 -->
    <div
      class="sidebar-overlay"
      v-if="isMobile && sidebarVisible"
      @click="toggleSidebar"
    ></div>
    <div
      class="sidebar-menu"
      :inert="!sidebarVisible"
      :class="{ 'sidebar-visible': sidebarVisible, 'dark-theme': isDark }"
      v-if="isMobile"
    >
      <!-- 侧边栏顶部 -->
      <div class="sidebar-header">
        <picture class="site-mark"
          ><img
            :src="domainStore.icon || '/media/image/logo.gif'"
            alt="Logo"
            class="sidebar-logo"
        /></picture>
        <span class="sidebar-company-name">{{ siteTitle }}</span>
      </div>
      <div class="sidebar-items">
        <div v-if="!isDshStudio" class="theme-switch-mobile">
          <span v-if="!isStandardTheme">{{ t("ui.switchTheme") }}</span>
          <el-switch
            :model-value="isDark"
            :ariaLabel="t('ui.switchTheme')"
            inline-prompt
            :active-icon="Moon"
            :inactive-icon="Sunny"
            @change="toggleTheme"
          ></el-switch>
        </div>
        <div v-if="!isDshStudio" class="lang-select-mobile">
          <span v-if="!isStandardTheme">{{ t("ui.language") }}</span>
          <LangSelect></LangSelect>
        </div>
        <div
          v-for="item in navMenuItems"
          :key="item.key"
          class="sidebar-item"
          role="link"
          tabindex="0"
          :aria-current="
            route.path === item.path.split('?')[0] ? 'page' : undefined
          "
          @keydown.enter="
            select(item);
            toggleSidebar();
          "
          @click="
            select(item);
            toggleSidebar();
          "
        >
          {{ item.label }}
        </div>
        <div
          class="sidebar-item"
          role="button"
          tabindex="0"
          @click="openLoginDialog"
          @keydown.enter="openLoginDialog"
          @keydown.space.prevent="openLoginDialog"
        >
          {{ $t("web.login") }}
        </div>
      </div>
    </div>

    <!-- 主体内容区域 -->
    <div
      class="content-container"
      ref="contentRef"
      :class="{ 'dark-theme': isDark }"
    >
      <Hero v-if="isIndex" @open-login="openLoginDialog"></Hero>
      <router-view></router-view>
      <Footer :maxwidth="true"></Footer>
    </div>
    <!-- 登录对话框 -->
    <LoginDialog ref="loginDialogRef"></LoginDialog>
  </div>
</template>

<script setup lang="ts">
import { isDshStudio } from "@/utils/dshStudio";
import { Close, Fold, Moon, Sunny } from "@element-plus/icons-vue";
import { logger } from "@/utils/logger";
import "@/assets/font/font.css";
import { useRouter, useRoute } from "vue-router";
import { useI18n } from "vue-i18n";
import { isMiniLoginTrialLink } from "@/api/auth/wechatMini";
import LoginDialog from "@/components/Account/LoginDialog.vue";
import LangSelect from "@/components/LangSelect/index.vue";
import { ThemeEnum } from "@/enums/ThemeEnum";
import { useSettingsStore } from "@/store/modules/settings";
import { useAppStore } from "@/store/modules/app";
import { useDomainStore } from "@/store/modules/domain";
import { useTheme } from "@/composables/useTheme";
import { isStandardTheme } from "@/composables/themeState";
import { useAOS } from "@/composables/useAOS";
import { useSiteTitle } from "@/composables/useSiteTitle";
import authClient from "@/services/auth/authClient";
import { debounce } from "@/utils/utilityFunctions";
import {
  buildHomepageRedirectUrl,
  pointsToCurrentSiteRoot,
} from "@/utils/homepageRedirect";

useAOS();

const router = useRouter();
const route = useRoute();
const contentRef = ref<HTMLElement | null>(null);
const settingsStore = useSettingsStore();
const appStore = useAppStore();
const domainStore = useDomainStore();
const siteTitle = useSiteTitle();
const { setTheme } = useTheme();
const isDark = computed(() => settingsStore.theme === ThemeEnum.DARK);

defineOptions({
  name: "WebHome",
  inheritAttrs: false,
});

// 导航菜单项
const { t } = useI18n();
const navMenuItems = computed(() => [
  { key: "news", label: t("web.nav.home"), path: "/web/index" },
  {
    key: "tutorial",
    label: t("web.nav.tutorial"),
    path: "/web/category?section=tutorial",
  },
  { key: "buy", label: t("web.nav.authorization"), path: "/web/buy" },
  {
    key: "bbs",
    label: t("web.nav.forum"),
    path: "https://forum.rokid.com/index",
  },
]);
type LoginDialogExpose = {
  openDialog: () => void;
};

const loginDialogRef = ref<LoginDialogExpose | null>(null);

/** 主题切换 */
const toggleTheme = () => {
  // 标准主题的官网开关仍只切换官网明暗。其他风格与工作区共享选择。
  if (isStandardTheme.value) {
    settingsStore.changeTheme(isDark.value ? ThemeEnum.LIGHT : ThemeEnum.DARK);
    return;
  }
  setTheme(isDark.value ? "modern-blue" : "deep-space");
};

const textColor = computed(() => {
  if (isDark.value) {
    return "#fff";
  } else {
    return scrolled.value ? "#333" : "#fff";
  }
});
const isIndex = computed(() => {
  if (route.path == "/web/index") {
    return true;
  }
  return false;
});
const scrolled = computed(() => {
  if (!isIndex.value) {
    return true;
  }
  return isScrolled.value;
});

const openLoginDialog = () => {
  if (loginDialogRef.value) {
    loginDialogRef.value.openDialog();
  }
};

const isScrolled = ref(false);

// 自动滚动
const SCROLL_POSITION_KEY = "web_scroll_position";

// 保存滚动位置
const saveScrollPosition = () => {
  if (contentRef.value) {
    const scrollTop = window.scrollY || document.documentElement.scrollTop;
    try {
      sessionStorage.setItem(SCROLL_POSITION_KEY, scrollTop.toString());
    } catch (e) {
      logger.error("保存滚动位置失败:", e);
    }
  }
};

// 恢复滚动位置
const restoreScrollPosition = () => {
  try {
    const savedPosition = sessionStorage.getItem(SCROLL_POSITION_KEY);
    if (savedPosition !== null) {
      nextTick(() => {
        window.scrollTo({
          top: parseInt(savedPosition),
          behavior: "auto",
        });
      });
    }
  } catch (e) {
    logger.error("恢复滚动位置失败:", e);
  }
};

// 使用防抖处理滚动事件
const debouncedSaveScrollPosition = debounce(saveScrollPosition, 200);

// 监听滚动事件
const handleScroll = () => {
  isScrolled.value = window.scrollY > 50;
  // 保存滚动位置（使用防抖）
  debouncedSaveScrollPosition();
};

const viewportWidth = ref(window.innerWidth);
const isMobile = computed(() => {
  if (isStandardTheme.value) return viewportWidth.value <= 768;
  // 为长导航译文预留空间，窄屏使用已有抽屉。
  const compact = ["en-US", "th-TH", "ja-JP"].includes(appStore.language);
  return viewportWidth.value <= (compact ? 1080 : 900);
});
const sidebarVisible = ref(false);

const toggleSidebar = () => {
  sidebarVisible.value = !sidebarVisible.value;
};

const checkMobile = () => {
  viewportWidth.value = window.innerWidth;
  if (!isMobile.value) sidebarVisible.value = false;
};

const select = (item: { path?: string }) => {
  if (
    item.path &&
    (item.path.startsWith("http://") || item.path.startsWith("https://"))
  ) {
    // 使用 window.open 在新窗口/标签页中打开外部链接

    window.open(item.path, "_blank");
  } else {
    // 内部路由跳转
    router.push(item.path ?? "/");
  }
};
// 滚动到指定部分的函数
const scrollToSection = (sectionId: string) => {
  // 计算导航栏高度（加点额外的间距）
  const navHeight = 80;

  // 根据传入的ID获取对应的元素
  const element = document.getElementById(sectionId);

  if (element) {
    // 获取元素相对于视口的位置
    const elementPosition = element.getBoundingClientRect().top;
    // 获取当前滚动位置
    const offsetPosition = elementPosition + window.scrollY - navHeight;

    // 平滑滚动到指定位置
    window.scrollTo({
      top: offsetPosition,
      behavior: "smooth",
    });
  }
};

// 监听窗口大小变化和滚动事件
onMounted(() => {
  const redirect = route.query.redirect;
  const studioTarget =
    import.meta.env.VITE_APP_STUDIO_AVAILABLE === "true" &&
    route.path === "/web/index" &&
    typeof redirect === "string" &&
    /^\/studio\/(?:\?|$)/.test(redirect)
      ? redirect
      : null;
  if (studioTarget) {
    if (authClient.getAccessToken()) {
      window.location.replace(studioTarget);
      return;
    }
    openLoginDialog();
  } else if (isMiniLoginTrialLink(route.path, route.query.miniLogin)) {
    openLoginDialog();
  } else if (domainStore.homepage && !import.meta.env.DEV) {
    const homepageUrl = buildHomepageRedirectUrl(
      domainStore.homepage,
      appStore.language
    );

    if (!pointsToCurrentSiteRoot(homepageUrl)) {
      window.location.href = homepageUrl;
      return;
    }
  }

  //滚到news上
  const section = route.query.section;
  if (section) {
    setTimeout(() => {
      scrollToSection("news");
    }, 100);
  }
  checkMobile();
  window.addEventListener("resize", checkMobile);
  window.addEventListener("scroll", handleScroll);

  // 恢复滚动位置
  restoreScrollPosition();

  // 监听路由变化，在路由变化后保存滚动位置
  router.beforeEach((to, from) => {
    if (from.path.startsWith("/web")) {
      saveScrollPosition();
    }
    return true;
  });
});

onUnmounted(() => {
  window.removeEventListener("resize", checkMobile);
  window.removeEventListener("scroll", handleScroll);
  // 页面卸载前保存滚动位置
  saveScrollPosition();
});
</script>

<style lang="scss" scoped>
.app-container {
  position: relative;
  display: flex;
  flex-direction: column;
  width: 100%;
  min-height: 100vh;
  padding: 0;
  margin: 0;
  background-color: #fff;

  &.dark-theme {
    color: #fff;
    background-color: #121212;
  }
}

.nav-container {
  position: fixed;
  top: 0;
  right: 0;
  left: 0;
  z-index: 999;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  height: 70px;
  padding: 0 60px;
  margin: 0;
  background-color: transparent;
  backdrop-filter: blur(0);
  transition: all 0.3s ease;

  &.nav-scrolled {
    height: 64px;
    background-color: rgb(255 255 255 / 95%);
    backdrop-filter: blur(10px);
    box-shadow: 0 2px 20px rgb(0 0 0 / 10%);
  }

  &.dark-theme {
    &.nav-scrolled {
      background-color: rgb(18 18 18 / 90%);
      backdrop-filter: blur(10px);
      box-shadow: 0 2px 20px rgb(0 0 0 / 30%);
    }
  }

  .nav-left {
    display: flex;
    align-items: center;

    .logo {
      width: 40px;
      height: 40px;
      margin-right: 12px;
    }

    .company-name {
      font-size: 20px;
      font-weight: 600;
      color: #fff;
      transition: color 0.3s ease;
    }
  }

  .nav-middle {
    display: flex;
    gap: 30px;
    align-items: center;

    .nav-menu-item {
      position: relative;
      display: flex;
      flex-direction: column;
      align-items: center;
      cursor: pointer;

      .menu-text {
        font-size: 15px;
        font-weight: 500;
        color: #fff;
        transition: all 0.3s ease;
      }

      .menu-line {
        position: absolute;
        bottom: -6px;
        width: 0;
        height: 2px;
        background: linear-gradient(90deg, #00dbde, #afafaf);
        transition: all 0.3s ease;
      }

      &:hover {
        .menu-text {
          color: #00dbde;
        }

        .menu-line {
          width: 100%;
        }
      }
    }
  }

  .nav-right {
    display: flex;
    align-items: center;

    .theme-switch {
      margin-right: 24px;
    }

    .lang-select {
      display: flex;
      align-items: center;
      padding: 8px 12px;
      margin-right: 24px;
      font-size: 18px;
      color: #fff;
      cursor: pointer;
      border: 1px solid rgb(255 255 255 / 50%);
      border-radius: 8px;
      transition: all 0.3s ease;

      :deep(.lang-trigger),
      :deep(.lang-text),
      :deep(.svg-icon) {
        color: #fff !important;
        fill: #fff !important;
      }

      &:hover {
        background-color: rgb(0 219 222 / 10%);
        border-color: #00dbde;
        transform: translateY(-1px);
      }
    }

    .login-button {
      padding: 8px 20px;
      font-size: 15px;
      font-weight: 500;
      // background: linear-gradient(90deg, #00dbde, #fc00ff);
      background: linear-gradient(90deg, #00a8ab 0%, #bfbfbf 100%);
      border: none;
      border-radius: 10px;
      transition: all 0.3s ease;

      &:hover {
        background: linear-gradient(90deg, #bfbfbf 0%, #00a8ab 100%);
        box-shadow: 0 8px 15px rgb(0 0 0 / 20%);
        transform: translateY(-1px);
      }

      &.mobile-button {
        padding: 6px 14px;
        font-size: 14px;
      }
    }

    .hamburger-menu {
      margin-left: 16px;
      font-size: 24px;
      color: #fff;
      cursor: pointer;
      transition: all 0.3s ease;

      &:hover {
        transform: scale(1.1);
      }
    }
  }

  &.nav-scrolled {
    .nav-left .company-name,
    .nav-middle .nav-menu-item .menu-text,
    .nav-right .hamburger-menu,
    .nav-right .lang-select {
      color: #333;
    }

    .nav-right .lang-select {
      border-color: rgb(51 51 51 / 50%);

      :deep(.lang-trigger),
      :deep(.lang-text),
      :deep(.svg-icon) {
        color: #333 !important;
        fill: #333 !important;
      }
    }

    &.dark-theme {
      .nav-left .company-name,
      .nav-middle .nav-menu-item .menu-text,
      .nav-right .hamburger-menu,
      .nav-right .lang-select {
        color: #fff;
      }

      .nav-right .lang-select {
        border-color: rgb(255 255 255 / 50%);

        :deep(.lang-trigger),
        :deep(.lang-text),
        :deep(.svg-icon) {
          color: #fff !important;
          fill: #fff !important;
        }
      }
    }
  }
}

.content-container {
  position: absolute;
  box-sizing: border-box;
  display: flex;
  flex: 1;
  flex-direction: column;
  width: 100%;
  min-height: 100vh;
  overflow: hidden;
  background-color: #fff;

  &.dark-theme {
    background-color: #121212;
  }
}

// 侧边栏遮罩层
.sidebar-overlay {
  position: fixed;
  inset: 0;
  z-index: 998;
  background-color: rgb(0 0 0 / 60%);
  backdrop-filter: blur(4px);
}

// 侧边栏菜单
.sidebar-menu {
  position: fixed;
  top: 0;
  left: -300px;
  z-index: 999;
  width: 300px;
  height: 100vh;
  overflow-y: auto;
  background-color: #fff;
  box-shadow: 2px 0 30px rgb(0 0 0 / 15%);
  transition: all 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);

  &.dark-theme {
    background-color: #1e1e1e;
    box-shadow: 2px 0 30px rgb(0 0 0 / 50%);

    .sidebar-header {
      border-bottom: 1px solid #333;

      .sidebar-company-name {
        color: #f0f0f0;
      }
    }

    .sidebar-items {
      .sidebar-item {
        color: #d0d0d0;
        border-bottom: 1px solid #333;

        &:hover {
          background-color: rgb(0 219 222 / 10%);
        }
      }
    }
  }

  &.sidebar-visible {
    left: 0;

    // 侧边栏显示时的logo和名称动画
    .sidebar-header {
      .sidebar-logo {
        opacity: 1;
        transform: scale(1);
      }

      .sidebar-company-name {
        opacity: 1;
        transform: translateX(0);
      }
    }
  }

  .sidebar-header {
    display: flex;
    gap: 12px;
    align-items: center;
    padding: 24px;
    border-bottom: 1px solid #f0f0f0;

    .sidebar-logo {
      width: 32px;
      height: 32px;
      opacity: 0;
      transition: all 0.4s cubic-bezier(0.34, 1.56, 0.64, 1);
      transition-delay: 0.1s;
      transform: scale(0.8);
    }

    .sidebar-company-name {
      font-size: 16px;
      font-weight: bold;
      color: #333;
      opacity: 0;
      transition: all 0.4s cubic-bezier(0.34, 1.56, 0.64, 1);
      transition-delay: 0.2s;
      transform: translateX(-20px);
    }
  }

  .sidebar-items {
    margin-top: 0;

    .theme-switch-mobile {
      display: flex;
      justify-content: flex-start;
      padding: 16px 24px;
      border-bottom: 1px solid #f0f0f0;
    }

    .lang-select-mobile {
      display: flex;
      justify-content: flex-start;
      padding: 16px 24px;
      cursor: pointer;
      border-bottom: 1px solid #f0f0f0;
    }

    .sidebar-item {
      padding: 16px 24px;
      font-size: 16px;
      color: #333;
      cursor: pointer;
      border-bottom: 1px solid #f0f0f0;
      transition: all 0.3s ease;

      &:hover {
        color: #00dbde;
        background-color: rgb(0 219 222 / 5%);
      }
    }
  }
}

// 移动端适配样式
@media screen and (width <= 992px) {
  .nav-container {
    padding: 0 30px;
  }
}

@media screen and (width <= 768px) {
  .nav-container {
    height: 60px;
    padding: 0 16px;
  }

  .content-container {
    padding-top: 0;
  }

  .sidebar-items .theme-switch-mobile {
    border-bottom-color: #333;
  }
}
</style>
