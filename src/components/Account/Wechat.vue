<template>
  <div
    v-if="wechatLoginEnabled || miniEnabled"
    class="wechat-container"
    :class="{ 'dark-theme': isDark }"
  >
    <el-button
      v-if="wechatLoginEnabled"
      class="wechat-login-button"
      :loading="isFetchingQrcode"
      :disabled="isFetchingQrcode || isLoginFinalizing || miniOpen"
      @click="login"
    >
      <el-icon class="wechat-icon">
        <ChatRound></ChatRound>
      </el-icon>
      <span>{{ t("login.officialLogin") }}</span>
    </el-button>

    <el-button
      v-if="miniEnabled"
      class="wechat-login-button mini-login-button"
      :disabled="
        isFetchingQrcode || isLoginFinalizing || dialogVisible || miniOpen
      "
      @click="openMiniLogin"
    >
      {{
        t(
          registrationEnabled ? "login.miniSignInOrRegister" : "login.miniLogin"
        )
      }}
    </el-button>
    <p v-if="registrationClosed" class="mini-unavailable" role="status">
      {{ t("login.miniRegistrationClosed") }}
    </p>
    <p v-if="miniUnavailable" class="mini-unavailable" role="alert">
      {{ t("login.miniUnavailable") }}
    </p>
    <WechatMiniDialog
      v-if="miniEnabled && miniOpen"
      :official-enabled="wechatLoginEnabled"
      @close="miniOpen = false"
      @unavailable="showMiniUnavailable"
    ></WechatMiniDialog>
    <el-dialog
      v-if="wechatLoginEnabled"
      v-model="dialogVisible"
      :title="t('login.officialLogin')"
      width="340px"
      class="qrcode-dialog"
      :class="{ 'dark-theme': isDark }"
      :show-close="true"
      align-center
      @close="close"
    >
      <div class="qrcode-container">
        <div class="qrcode-wrapper">
          <div class="qrcode-box">
            <Qrcode :text="url" :options="qrOptions"></Qrcode>
          </div>
          <div class="qrcode-logo">
            <img
              :src="domainStore.icon || '/media/image/logo.gif'"
              alt="Logo"
            />
          </div>
        </div>

        <div class="qrcode-tips">
          <p class="main-tip">{{ t("login.scanTip") }}</p>
        </div>

        <div class="loading-status" v-if="isScanning">
          <el-progress
            type="circle"
            :percentage="scanProgress"
            :width="36"
            :stroke-width="4"
          ></el-progress>
          <span class="scanning-text">{{ t("ui.preparing") }}</span>
        </div>
      </div>
    </el-dialog>

    <transition name="wechat-login-loading-fade">
      <div
        v-if="isLoginFinalizing"
        class="wechat-login-loading-mask"
        role="status"
        aria-live="polite"
        aria-busy="true"
      >
        <div class="wechat-login-loading-panel">
          <el-icon class="wechat-login-loading-icon" :size="32">
            <Loading></Loading>
          </el-icon>
          <span>{{ t("login.wechatLoginLoading") }}</span>
        </div>
      </div>
    </transition>
  </div>
</template>

<script setup lang="ts">
import { ChatRound, Loading } from "@element-plus/icons-vue";
import { miniBindingEnabled, miniLoginEnabled } from "@/api/auth/wechatMini";
import WechatMiniDialog from "./WechatMiniDialog.vue";
import { useUserStore } from "@/store";
import Qrcode from "./Qrcode.vue";
import { getQrcode, refresh } from "@/api/auth/wechat";
import { useSettingsStore } from "@/store/modules/settings";
import { useDomainStore } from "@/store/modules/domain";
import { ThemeEnum } from "@/enums/ThemeEnum";
import { useRouter, useRoute } from "vue-router";
import authClient from "@/services/auth/authClient";
import { afterSignIn } from "@/services/auth/signInTarget";
import { useI18n } from "vue-i18n";
import env from "@/environment";

const { t } = useI18n();

const url = ref("");
const route = useRoute();
const router = useRouter();
const userStore = useUserStore();
const settingsStore = useSettingsStore();
const domainStore = useDomainStore();
const isDark = computed(() => settingsStore.theme === ThemeEnum.DARK);
const wechatLoginEnabled = computed(() =>
  env.featureEnabled("wechatLogin", env.deploymentMode() !== "local")
);
const miniEnabled = computed(miniLoginEnabled);
const registrationEnabled = computed(miniBindingEnabled);
const registrationClosed = ref(false);
const miniOpen = ref(false);
const miniUnavailable = ref(false);

function openMiniLogin() {
  registrationClosed.value = false;
  miniUnavailable.value = false;
  miniOpen.value = true;
}

function showMiniUnavailable() {
  miniOpen.value = false;
  miniUnavailable.value = true;
}

const dialogVisible = ref(false);
const isScanning = ref(false);
const scanProgress = ref(0);
const isFetchingQrcode = ref(false);
const isLoginFinalizing = ref(false);
let unmounted = false;
let refreshing = false;
let assertCurrentScan: (() => void) | undefined;
let intervalId: NodeJS.Timeout | string | number | undefined = undefined;
let progressInterval: NodeJS.Timeout | undefined = undefined;

// 二维码配置
const qrOptions = computed(() => ({
  width: 200,
  margin: 2,
  color: {
    dark: isDark.value ? "#ffffff" : "#000000",
    light: "#ffffff00", // 透明背景
  },
}));

const clearPollingTimers = () => {
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = undefined;
  }

  if (progressInterval) {
    clearInterval(progressInterval);
    progressInterval = undefined;
  }
};

const close = () => {
  clearPollingTimers();
  token = null;
  assertCurrentScan = undefined;
  dialogVisible.value = false;
  isScanning.value = false;
  scanProgress.value = 0;
};

const fetchRefresh = async () => {
  if (isLoginFinalizing.value || refreshing || !dialogVisible.value) {
    return;
  }

  refreshing = true;
  try {
    const requested = token;
    const response = await refresh(requested);
    if (requested !== token || !dialogVisible.value || isLoginFinalizing.value)
      return;
    try {
      assertCurrentScan?.();
    } catch {
      close();
      return;
    }
    if (response.data.success) {
      clearPollingTimers();
      isScanning.value = true;
      scanProgress.value = 100;
      isLoginFinalizing.value = true;

      try {
        dialogVisible.value = false;

        if (response.data.message === "signup") {
          // The official account scan cannot authorize a Mini Program registration.
          token = null;
          if (registrationEnabled.value) openMiniLogin();
          else registrationClosed.value = true;
        } else if (response.data.message === "signin") {
          await userStore.loginByWechat({ token: response.data.token });
          const session = authClient.getSessionVersion();
          const target = await afterSignIn(route.query.redirect, () =>
            userStore.getUserInfo()
          );
          if (unmounted || session !== authClient.getSessionVersion()) return;
          if (target) await router.push(target);
          else ElMessage.error(t("login.profileInvalid"));
        }
      } catch {
        ElMessage.error(t("login.loginFailed"));
      } finally {
        isLoginFinalizing.value = false;
      }
    }
  } catch {
    // The next poll can recover without logging the scan token.
  } finally {
    refreshing = false;
  }
};

onUnmounted(() => {
  unmounted = true;
  close();
  isLoginFinalizing.value = false;
});

let token: string | null = null;

const login = async function () {
  if (
    !wechatLoginEnabled.value ||
    miniOpen.value ||
    isFetchingQrcode.value ||
    isLoginFinalizing.value ||
    dialogVisible.value
  ) {
    return;
  }
  try {
    registrationClosed.value = false;
    isFetchingQrcode.value = true;
    assertCurrentScan = authClient.beginSignIn();
    const ret = await getQrcode();
    if (unmounted) return;
    url.value = ret.data.qrcode.url;
    token = ret.data.token;
    dialogVisible.value = true;

    // 重置状态并启动轮询
    isScanning.value = false;
    scanProgress.value = 0;

    // 启动进度条动画
    progressInterval = setInterval(() => {
      if (scanProgress.value < 85) {
        scanProgress.value += 1;
      }
    }, 1000);

    // 启动轮询检查登录状态
    intervalId = setInterval(fetchRefresh, 3000);
  } catch {
    ElMessage.error(t("login.qrcodeFetchFailed"));
  } finally {
    isFetchingQrcode.value = false;
  }
};
</script>

<style scoped lang="scss">
.wechat-container {
  width: 100%;
}

.mini-unavailable {
  margin: 8px 0 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--el-color-danger);
}

.wechat-login-button {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-height: 42px;
  height: auto;
  line-height: 1.4;
  white-space: normal;
  font-size: 16px;
  font-weight: 500;
  color: white;
  background-color: #07c160;
  border: none;
  border-radius: 8px;
  transition: all 0.3s ease;

  .wechat-icon {
    margin-right: 8px;
    font-size: 20px;
  }

  &:hover {
    background-color: #06ad56;
    box-shadow: 0 8px 15px rgb(0 0 0 / 10%);
    transform: translateY(-1px);
  }

  &:active {
    transform: translateY(0);
  }
}

.wechat-login-button + .mini-login-button {
  margin: 10px 0 0;
  color: var(--el-text-color-primary);
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color);
}

.qrcode-dialog {
  :deep(.el-dialog) {
    overflow: hidden;
    background-color: var(--bg-card, #fff);
    border-radius: 16px;

    .el-dialog__header {
      padding: 16px;
      margin: 0;
      text-align: center;
      border-bottom: 1px solid var(--border-color, #f0f0f0);
    }

    .el-dialog__body {
      padding: 24px;
    }

    .el-dialog__headerbtn {
      top: 16px;
      right: 16px;
    }

    .el-dialog__title,
    .el-dialog__close {
      color: var(--text-primary, #333);
    }
  }
}

.qrcode-container {
  display: flex;
  flex-direction: column;
  gap: 16px;
  align-items: center;
}

.qrcode-wrapper {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 200px;
  height: 200px;
  padding: 8px;
  background-color: var(--bg-card, white);
  border-radius: 8px;
  box-shadow: var(--shadow-lg, 0 4px 12px rgb(0 0 0 / 10%));

  .qrcode-box {
    width: 100%;
    height: 100%;
  }

  .qrcode-logo {
    position: absolute;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    padding: 4px;
    background: var(--bg-card, white);
    border-radius: 8px;

    img {
      width: 100%;
      height: 100%;
      border-radius: 4px;
    }
  }
}

.qrcode-tips {
  text-align: center;

  .main-tip {
    margin-bottom: 4px;
    font-size: 15px;
    font-weight: 500;
    color: var(--text-primary, #333);
  }

  .sub-tip {
    font-size: 13px;
    color: var(--text-secondary, #999);
  }
}

.loading-status {
  display: flex;
  gap: 12px;
  align-items: center;
  margin-top: 8px;

  .scanning-text {
    font-size: 14px;
    color: var(--text-secondary, #666);
  }
}

.wechat-login-loading-mask {
  position: fixed;
  inset: 0;
  z-index: 3000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgb(0 0 0 / 45%);
  backdrop-filter: blur(2px);
}

.wechat-login-loading-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
  align-items: center;
  min-width: 180px;
  padding: 24px 28px;
  font-size: 15px;
  font-weight: 500;
  color: var(--text-primary, #333);
  background: var(--bg-card, #fff);
  border: 1px solid var(--border-color, rgb(255 255 255 / 45%));
  border-radius: 8px;
  box-shadow: var(--shadow-xl, 0 12px 32px rgb(0 0 0 / 18%));
}

.wechat-login-loading-icon {
  color: #07c160;
  animation: wechat-login-rotating 1.4s linear infinite;
}

.wechat-login-loading-fade-enter-active,
.wechat-login-loading-fade-leave-active {
  transition: opacity 0.18s ease;
}

.wechat-login-loading-fade-enter-from,
.wechat-login-loading-fade-leave-to {
  opacity: 0;
}

@keyframes wechat-login-rotating {
  from {
    transform: rotate(0deg);
  }

  to {
    transform: rotate(360deg);
  }
}
</style>
