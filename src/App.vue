<template>
  <el-config-provider :locale="elementLocale">
    <router-view v-slot="{ Component, route }">
      <transition
        name="page"
        mode="out-in"
        :key="getLayoutTransitionKey(route)"
      >
        <component :is="Component"></component>
      </transition>
      <span v-if="!route.params.pluginId" class="global-version"
        >v{{ appVersion }}</span
      >
    </router-view>
  </el-config-provider>
  <AppUpdateNotice></AppUpdateNotice>
  <ConflictRecovery></ConflictRecovery>
</template>
<script setup>
import { isCancel } from "axios";
import { provide, shallowRef } from "vue";
import { homeProfileRetryKey } from "@/composables/homeProfileRetry";
import { useAuthoringWebMcp } from "@/composables/useAuthoringWebMcp";
import AppUpdateNotice from "@/components/AppUpdateNotice.vue";
import ConflictRecovery from "@/components/ConflictRecovery.vue";
import { UpdateAbility } from "@/utils/ability";
import { useAbility } from "@casl/vue";
import { ElConfigProvider } from "element-plus";
import en from "element-plus/es/locale/lang/en";
import ja from "element-plus/es/locale/lang/ja";
import th from "element-plus/es/locale/lang/th";
import zhCn from "element-plus/es/locale/lang/zh-cn";
import zhTw from "element-plus/es/locale/lang/zh-tw";
import { useAppStore } from "@/store/modules/app";
import { useUserStore } from "@/store/modules/user";
import { useDomainStore } from "@/store/modules/domain";
import { UpdateRoutes } from "@/router";
import { getLayoutTransitionKey } from "@/router/pageTransitionKey";
import { disposeModelDecoders } from "@/lib/three/decoderPool";
import authClient from "@/services/auth/authClient";
import { PROFILE_RECOVERY_PATH } from "@/services/auth/signInTarget";
import { logger } from "@/utils/logger";

/** @type {string} */
const appVersion = __APP_VERSION__;

const userStore = useUserStore();
const domainStore = useDomainStore();
const ability = useAbility(); // 提取到 setup 顶层
const appStore = useAppStore();
useAuthoringWebMcp();

const profileRetry = shallowRef(null);
provide(homeProfileRetryKey, profileRetry);
const stopProfileRetry = authClient.onTokenChanged((_, { reason }) => {
  if (reason !== "refresh") profileRetry.value = null;
});
onUnmounted(stopProfileRetry);

function offerProfileRetry(session) {
  const current = () =>
    session === authClient.getSessionVersion() &&
    authClient.getAccessToken() &&
    !userStore.userInfo?.id;
  if (!current()) return;
  const retry = () => {
    // Consume the action before awaiting anything, including a token rotation.
    if (profileRetry.value !== retry || !current()) return;
    profileRetry.value = null;
    return loadProfile();
  };
  profileRetry.value = retry;
}

const elementLocaleMap = {
  "zh-CN": zhCn,
  "zh-TW": zhTw,
  "en-US": en,
  "ja-JP": ja,
  "th-TH": th,
};

watch(
  () => appStore.language,
  (language) => {
    document.documentElement.lang = Object.hasOwn(elementLocaleMap, language)
      ? language
      : "zh-CN";
  },
  { immediate: true }
);

const elementLocale = computed(
  () => elementLocaleMap[appStore.language] || zhCn
);

function getHttpStatus(error) {
  return error?.response?.status;
}

function isExpired(expires) {
  if (!expires) {
    return false;
  }

  const expiresAt = new Date(expires).getTime();
  return Number.isFinite(expiresAt) && expiresAt <= Date.now();
}

async function ensureBootToken() {
  const accessToken = authClient.getAccessToken();
  if (!accessToken) {
    return false;
  }

  const tokenInfo = authClient.getTokenInfo();
  if (!isExpired(tokenInfo?.expires)) {
    return true;
  }

  const session = authClient.getSessionVersion();
  try {
    await authClient.refresh();
    return (
      session === authClient.getSessionVersion() &&
      Boolean(authClient.getAccessToken())
    );
  } catch (error) {
    if (
      isCancel(error) ||
      session !== authClient.getSessionVersion() ||
      accessToken !== authClient.getAccessToken()
    )
      return false;
    if (getHttpStatus(error) === 401) {
      authClient.clearToken("unauthorized");
    } else {
      offerProfileRetry(session);
      logger.warn("Failed to refresh auth token during app bootstrap:", error);
    }
    return false;
  }
}

watch(
  [
    () => userStore.userInfo?.id,
    () => userStore.userInfo?.roles,
    () => userStore.userInfo?.organizations,
    () => domainStore.voxelEnabled,
    () => domainStore.subtitleEnabled,
  ],
  ([id, roles, organizations, voxelEnabled, subtitleEnabled]) => {
    UpdateAbility(ability, id ? (roles ?? []) : [], id || 0, {
      voxelEnabled,
      ...(id && subtitleEnabled ? { subtitleEnabled } : {}),
      organizations: id ? organizations : undefined,
    });
    UpdateRoutes(ability);
  },
  { deep: true, immediate: true }
);

async function loadProfile() {
  if (window.location.pathname === PROFILE_RECOVERY_PATH) return;
  const session = authClient.getSessionVersion();
  if (
    (await ensureBootToken()) &&
    session === authClient.getSessionVersion() &&
    !userStore.userInfo?.id
  ) {
    const accessToken = authClient.getAccessToken();
    try {
      const profile = await userStore.getUserInfo("startup");
      if (!profile) offerProfileRetry(session);
    } catch (error) {
      if (
        isCancel(error) ||
        session !== authClient.getSessionVersion() ||
        accessToken !== authClient.getAccessToken()
      )
        return;
      if (getHttpStatus(error) === 401) {
        authClient.clearToken("unauthorized");
      } else {
        offerProfileRetry(session);
        logger.error("Failed to bootstrap user info:", error);
      }
    }
  }
}

onMounted(async () => {
  if (window.location.pathname === "/internal/studio-data") return;
  // A slow branding lookup must not hold up the account and plugin menu.
  await Promise.all([domainStore.fetchDomainInfo(), loadProfile()]);
});

onUnmounted(disposeModelDecoders);
</script>
<style scoped lang="scss">
.page-enter-active,
.page-leave-active {
  transition: opacity 0.16s ease;
}

.page-enter-from,
.page-leave-to {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .page-enter-active,
  .page-leave-active {
    transition: none;
  }
}

.global-version {
  position: fixed;
  right: 12px;
  bottom: 8px;
  z-index: 1;
  font-size: 11px;
  color: #ccc;
  pointer-events: none;
  user-select: none;
}
</style>
