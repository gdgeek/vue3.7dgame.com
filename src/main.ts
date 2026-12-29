import { createApp } from "vue";
import App from "./App.vue";
import { logger } from "@/utils/logger";
import setupPlugins from "@/plugins";
import { FontAwesomeIcon } from "@fortawesome/vue-fontawesome";
import { library } from "@fortawesome/fontawesome-svg-core";
// 按需导入图标，而不是全量导入 fas（可减少约 750KB）
import {
  faThumbsUp,
  faUser,
  faPlus,
  faInfo,
  faBoxOpen,
  faEdit,
  faEye,
  // 侧边栏
  faHome,
  faThLarge,
  faPuzzlePiece,
  faRobot,
  faLayerGroup,
  faBuilding,
  faSliders,
  faRightFromBracket,
  // NavBar
  faExpand,
  faCompress,
  faPalette,
  faCheck,
  faLanguage,
  faGear,
  // 通用操作
  faSearch,
  faXmark,
  faTrashCan,
  faPenToSquare,
  faFileLines,
  faDownload,
  faUpload,
  faCloudArrowUp,
  faEllipsis,
  faArrowsRotate,
  faEyeDropper,
  faGrip,
  faList,
  // 内容类型
  faImage,
  faHeadphones,
  faVideo,
  faCube,
  faCubes,
  faHand,
  faCircleDot,
  // 状态/权限
  faLock,
  faGlobe,
  faBolt,
  faBullhorn,
  faClock,
  faCircleInfo,
  faCircleQuestion,
  faQrcode,
  faUserTie,
  // 新增：组件迁移所需
  faCircleCheck,
  faChevronLeft,
  faChevronRight,
  faChevronDown,
  faArrowRight,
  faPlay,
  faPause,
  faIndent,
  faOutdent,
  faSquarePlus,
  faFilter,
  faTriangleExclamation,
  faCircleExclamation,
  faFolderOpen,
  faCopy,
  faCheckDouble,
  faSquareMinus,
  faChevronUp,
  faFloppyDisk,
  faAppleWhole,
  faToolbox,
  faClockRotateLeft,
} from "@fortawesome/free-solid-svg-icons";
import { getVueAppleLoginConfig } from "@/utils/helper";
import { homeProfile } from "@/services/auth/homeProfile";
import env, { initializeDeploymentConfig } from "@/environment";
import "element-plus/dist/index.css";
import { ability } from "@/ability";

import { abilitiesPlugin } from "@casl/vue";

import highlightDirective from "./directive/highlight";
import VueAppleLogin from "vue-apple-login";
// 只注册实际使用的图标
library.add(
  faThumbsUp,
  faUser,
  faPlus,
  faInfo,
  faBoxOpen,
  faEdit,
  faEye,
  faHome,
  faThLarge,
  faPuzzlePiece,
  faRobot,
  faLayerGroup,
  faBuilding,
  faSliders,
  faRightFromBracket,
  faExpand,
  faCompress,
  faPalette,
  faCheck,
  faLanguage,
  faGear,
  faSearch,
  faXmark,
  faTrashCan,
  faPenToSquare,
  faFileLines,
  faDownload,
  faUpload,
  faCloudArrowUp,
  faEllipsis,
  faArrowsRotate,
  faEyeDropper,
  faGrip,
  faList,
  faImage,
  faHeadphones,
  faVideo,
  faCube,
  faCubes,
  faHand,
  faCircleDot,
  faLock,
  faGlobe,
  faBolt,
  faBullhorn,
  faClock,
  faCircleInfo,
  faCircleQuestion,
  faQrcode,
  faUserTie,
  faCircleCheck,
  faChevronLeft,
  faChevronRight,
  faChevronDown,
  faArrowRight,
  faPlay,
  faPause,
  faIndent,
  faOutdent,
  faSquarePlus,
  faFilter,
  faTriangleExclamation,
  faCircleExclamation,
  faFolderOpen,
  faCopy,
  faCheckDouble,
  faSquareMinus,
  faChevronUp,
  faFloppyDisk,
  faAppleWhole,
  faToolbox,
  faClockRotateLeft
);

// 本地SVG图标
import "virtual:svg-icons-register";
import "element-plus/theme-chalk/display.css";
// 样式
import "element-plus/theme-chalk/dark/css-vars.css";
import "@/styles/index.scss";
import "uno.css";
import "@/styles/animate.css";
import { useRouter } from "@/router";
import { initializeIamAuthzSubjectBindingProbeBootstrap } from "@/composables/useIamAuthzSubjectBindingProbe";
import { translateRouteTitle } from "./utils/i18n";
import { useAppStore, store } from "./store";
import { useDomainStore } from "./store/modules/domain";
import { getSiteTitle } from "@/composables/useSiteTitle";
initializeIamAuthzSubjectBindingProbeBootstrap();
const router = useRouter();
const domainStore = useDomainStore(store);

// 更新页面标题
const updateTitle = (title: string) => {
  const siteName = getSiteTitle(domainStore.title);
  document.title = title
    ? `${translateRouteTitle(title)} - ${siteName}`
    : siteName;
};

// 监听路由变化更新页面标题
router.beforeEach((to) => {
  const metaTitle = to.meta.title as string;
  if (metaTitle) {
    updateTitle(metaTitle);
  } else {
    updateTitle("");
  }
});

const appStore = useAppStore(store);

// 监听语言变化，自动更新页面标题
watch(
  () => appStore.language,
  () => {
    const metaTitle = router.currentRoute.value.meta.title as string;
    if (metaTitle) {
      updateTitle(metaTitle);
    }
  }
);

const app = createApp(App);

// 全局 Vue 错误处理：捕获渲染/生命周期中的未捕获错误
app.config.errorHandler = (err, _instance, info) => {
  logger.error("[Vue Error]", err, info);
};

// 捕获未被 .catch() 处理的 Promise 拒绝
window.addEventListener("unhandledrejection", (event) => {
  logger.error("[Unhandled Promise]", event.reason);
});

import { loadLanguageAsync } from "@/lang";
import {
  initUrlSettings,
  watchUrlSettings,
  installRouterGuard,
} from "@/composables/useUrlSettings";
// 全局注册 Element Plus 图标，使 PluginMenu 中的 <component :is="iconName"> 动态渲染生效
import * as ElementPlusIconsVue from "@element-plus/icons-vue";

async function bootstrapApp() {
  // Start the same-origin, read-only profile request while deployment and
  // locale settings load. Vue still owns publication of the verified user.
  homeProfile.start(window.location);
  await initializeDeploymentConfig();

  //const time = new Date().getTime();
  if (env.featureEnabled("appleLogin", env.deploymentMode() !== "local")) {
    app.use(VueAppleLogin, getVueAppleLoginConfig());
  }

  app.use(abilitiesPlugin, ability, {
    useGlobalProperties: true,
  });
  app.component("FontAwesomeIcon", FontAwesomeIcon);

  for (const [key, component] of Object.entries(ElementPlusIconsVue)) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    app.component(key, component as any);
  }

  app.directive("highlight", highlightDirective);
  app.use(setupPlugins);
  //app.use(ElementPlus);

  // 从 URL 参数初始化语言和主题设置，然后加载语言包
  await initUrlSettings();
  loadLanguageAsync(appStore.language, { persistPreference: false }).then(
    () => {
      app.mount("#app");
      // 启动 URL 参数同步 watcher + 路由守卫
      watchUrlSettings();
      installRouterGuard(router);
      // 确保路由就绪后，再更新页面标题（修复刷新时标题多语言不生效的问题）
      router.isReady().then(() => {
        const metaTitle = router.currentRoute.value.meta.title as string;
        if (metaTitle) {
          updateTitle(metaTitle);
        }
      });
    }
  );
}

void bootstrapApp();
