import { createApp, watch } from "vue";
import App from "./App.vue";
import { logger } from "@/utils/logger";
import setupPlugins from "@/plugins";
import { FontAwesomeIcon } from "@fortawesome/vue-fontawesome";
import { library } from "@fortawesome/fontawesome-svg-core";
import * as solidIcons from "@/plugins/fontawesome-icons";
import { registerAppleLogin } from "@/plugins/appleLogin";
import { homeProfile } from "@/services/auth/homeProfile";
import env, { initializeDeploymentConfig } from "@/environment";
import "element-plus/dist/index.css";
import { ability } from "@/ability";

import { abilitiesPlugin } from "@casl/vue";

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
import {
  installStyleRecovery,
  waitForEntryStyleRetry,
} from "@/utils/styleRecovery";
const styles = installStyleRecovery();
import.meta.hot?.dispose(styles.dispose);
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

const appStore = useAppStore(store);
const app = createApp(App);

// 全局 Vue 错误处理：捕获渲染/生命周期中的未捕获错误
app.config.errorHandler = (err, _instance, info) => {
  logger.error("[Vue Error]", err, info);
};

// 捕获未被 .catch() 处理的 Promise 拒绝
window.addEventListener("unhandledrejection", (event) => {
  logger.error("[Unhandled Promise]", event.reason);
});

import i18n, { loadLanguageAsync } from "@/lang";
import {
  initUrlSettings,
  watchUrlSettings,
  installRouterGuard,
} from "@/composables/useUrlSettings";

async function bootstrapApp() {
  // Start the same-origin, read-only profile request while deployment and
  // locale settings load. Vue still owns publication of the verified user.
  homeProfile.start(window.location);
  await initializeDeploymentConfig();

  if (env.featureEnabled("appleLogin", env.deploymentMode() !== "local")) {
    registerAppleLogin(app);
  }
  library.add(...Object.values(solidIcons));
  app.use(abilitiesPlugin, ability, {
    useGlobalProperties: true,
  });
  app.component("FontAwesomeIcon", FontAwesomeIcon);

  app.use(setupPlugins);

  // 首屏路由或语言包加载失败时，保留 index.html 的重试入口。
  await Promise.all([
    router.isReady(),
    initUrlSettings().then(() =>
      loadLanguageAsync(appStore.language, { persistPreference: false })
    ),
  ]);
  if (!(await styles.ready)) {
    await waitForEntryStyleRetry(
      i18n.global.t("common.routeLoadFailed"),
      i18n.global.t("tools.retry")
    );
  }
  watch(
    [
      () => router.currentRoute.value.meta.title,
      () => appStore.language,
      () => domainStore.title,
    ],
    ([title]) => updateTitle(typeof title === "string" ? title : ""),
    { immediate: true }
  );
  app.mount("#app");
  watchUrlSettings();
  installRouterGuard(router);
}

void bootstrapApp().catch((error: unknown) => {
  logger.error("[bootstrap]", error instanceof Error ? error.name : "failed");
  document.getElementById("app-startup")?.setAttribute("data-failed", "true");
});
