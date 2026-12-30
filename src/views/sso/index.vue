<template>
  <div class="sso-container">
    {{ isDshStudio ? "正在登录…" : "Processing login..." }}
  </div>
</template>

<script setup lang="ts">
import { isDshStudio } from "@/utils/dshStudio";
import { logger } from "@/utils/logger";
import { isCanceledRequest } from "@/utils/requestPolicy";
import { onBeforeUnmount, onMounted } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useUserStore } from "@/store/modules/user";
import { loadLanguageAsync } from "@/lang";
import authClient from "@/services/auth/authClient";
import {
  clearSsoCallbackUrl,
  normalizeSsoLanguage,
  readSsoCallbackParams,
  sanitizeSsoRedirect,
} from "./ssoCallback";

const route = useRoute();
const router = useRouter();
const userStore = useUserStore();
let disposed = false;

onBeforeUnmount(() => {
  disposed = true;
});

onMounted(async () => {
  const { refreshToken, lang, redirect } = readSsoCallbackParams(route.query);

  clearSsoCallbackUrl();

  let version = authClient.getSessionVersion();
  const isStale = () => disposed || version !== authClient.getSessionVersion();

  if (refreshToken) {
    try {
      await authClient.refresh(refreshToken);
    } catch (err) {
      if (isCanceledRequest(err) || isStale()) return;
      // Axios 错误包含回调凭据，仅记录失败阶段。
      logger.error("Refresh token failed in SSO callback");
      router.replace("/login");
      return;
    }

    // 显式 SSO 登录会建立一次新会话，后续的会话变更不属于本次回调。
    version++;
    if (isStale()) return;
    try {
      await userStore.getUserInfo();
    } catch (err) {
      if (isCanceledRequest(err) || isStale()) return;
      logger.error("Failed to fetch user info after SSO refresh");
    }
    if (isStale()) return;
  }

  const normalizedLang = normalizeSsoLanguage(lang);
  if (normalizedLang) {
    await loadLanguageAsync(normalizedLang);
    if (isStale()) return;
  }

  // Redirect
  const redirectPath = sanitizeSsoRedirect(redirect);
  router.replace(redirectPath);
});
</script>

<style scoped>
.sso-container {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100vh;
  font-size: 18px;
  color: #666;
}
</style>
