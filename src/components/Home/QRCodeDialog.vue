<template>
  <div>
    <el-dialog
      v-model="dialogVisible"
      width="min(420px, calc(100vw - 24px))"
      :title="t('login.loginCode')"
      align-center
      class="qrcode-dialog home-code-dialog"
      :show-close="true"
      @close="handleDialogClose"
    >
      <template #header>
        <div class="dialog-header-custom">
          <font-awesome-icon
            :icon="['fas', 'qrcode']"
            class="header-icon"
          ></font-awesome-icon>
          <span class="header-title">{{ t("login.loginCode") }}</span>
        </div>
      </template>
      <div class="qrcode-container">
        <div class="qrcode-wrapper">
          <div class="qrcode-box" :aria-busy="isLoadingCode">
            <div
              v-if="isLoadingCode"
              class="qrcode-placeholder workspace-skeleton"
              aria-hidden="true"
            ></div>
            <qrcode-vue
              v-else-if="loginCodeState === 'active'"
              :value="code"
              :size="260"
              level="H"
              class="qrcode-img content-reveal"
              v-bind="{ role: 'img', 'aria-label': t('login.loginCode') }"
            ></qrcode-vue>
            <div
              v-else-if="isLoginCodeInactive"
              class="qrcode-blocker content-reveal"
              aria-hidden="true"
            >
              <font-awesome-icon
                :icon="['fas', 'circle-exclamation']"
              ></font-awesome-icon>
            </div>
          </div>
        </div>
        <p class="qrcode-tip" role="status" aria-atomic="true">
          {{ loginCodeTip }}
        </p>
        <div class="qrcode-actions">
          <p
            v-if="loginCodeState === 'active' && remainingSeconds > 0"
            class="qrcode-subtip"
          >
            {{ t("login.loginCodeExpiresIn", { seconds: remainingSeconds }) }}
          </p>
          <el-button
            v-else-if="isLoginCodeInactive"
            type="primary"
            class="qrcode-refresh"
            @click="refreshLoginCode"
          >
            {{
              t(
                loginCodeState === "failed"
                  ? "tools.retry"
                  : "login.refreshLoginCode"
              )
            }}
          </el-button>
        </div>
      </div>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { logger } from "@/utils/logger";
import { computed, ref, onUnmounted } from "vue";
import { getUserLinked } from "@/api/v1/tools";
import { useI18n } from "vue-i18n";
import QrcodeVue from "qrcode.vue";

const { t } = useI18n();
const LOGIN_CODE_TTL_SECONDS = 60;

type LoginCodeState = "idle" | "loading" | "active" | "expired" | "failed";
type ExpiringResponse = {
  expires_at?: number | string | null;
  expiresAt?: number | string | null;
  expires_in?: number | string | null;
  expiresIn?: number | string | null;
};

const dialogVisible = ref(false);
const code = ref<string>("");
const loginCodeState = ref<LoginCodeState>("idle");
const isLoadingCode = computed(() => loginCodeState.value === "loading");
const expiresAtMs = ref<number | null>(null);
const remainingSeconds = ref(0);
let expiryTimer: ReturnType<typeof setTimeout> | null = null;
let countdownTimer: ReturnType<typeof setInterval> | null = null;
let loginCodeRequestId = 0;

const isLoginCodeInactive = computed(
  () => loginCodeState.value === "expired" || loginCodeState.value === "failed"
);
const loginCodeTip = computed(() => {
  switch (loginCodeState.value) {
    case "loading":
      return t("login.loginCodeLoading");
    case "active":
      return t("login.scanTip");
    case "expired":
      return t("login.loginCodeExpired");
    case "failed":
      return t("login.loginCodeFailed");
    default:
      return "";
  }
});

const openDialog = () => {
  dialogVisible.value = true;
  void refreshLoginCode();
};

const clearExpiryTimer = () => {
  if (expiryTimer !== null) {
    clearTimeout(expiryTimer);
    expiryTimer = null;
  }
};

const clearCountdownTimer = () => {
  if (countdownTimer !== null) {
    clearInterval(countdownTimer);
    countdownTimer = null;
  }
};

const stopLoginCodeTimers = () => {
  clearExpiryTimer();
  clearCountdownTimer();
};

const clearLoginCode = (state: "idle" | "loading" | "expired") => {
  stopLoginCodeTimers();
  loginCodeState.value = state;
  code.value = "";
  expiresAtMs.value = null;
  remainingSeconds.value = 0;
};

const parseExpiresAtMs = (value: ExpiringResponse): number => {
  const rawExpiresAt = value.expires_at ?? value.expiresAt;
  if (typeof rawExpiresAt === "number" && Number.isFinite(rawExpiresAt)) {
    return rawExpiresAt > 1_000_000_000_000
      ? rawExpiresAt
      : rawExpiresAt * 1000;
  }

  if (typeof rawExpiresAt === "string" && rawExpiresAt.trim() !== "") {
    const numericExpiresAt = Number(rawExpiresAt);
    if (Number.isFinite(numericExpiresAt)) {
      return numericExpiresAt > 1_000_000_000_000
        ? numericExpiresAt
        : numericExpiresAt * 1000;
    }

    const dateExpiresAt = Date.parse(rawExpiresAt);
    if (Number.isFinite(dateExpiresAt)) {
      return dateExpiresAt;
    }
  }

  const rawExpiresIn = value.expires_in ?? value.expiresIn;
  const expiresIn = Number(rawExpiresIn);
  return (
    Date.now() + (expiresIn > 0 ? expiresIn : LOGIN_CODE_TTL_SECONDS) * 1000
  );
};

const updateRemainingSeconds = () => {
  if (expiresAtMs.value === null) {
    remainingSeconds.value = 0;
    return;
  }

  remainingSeconds.value = Math.max(
    0,
    Math.ceil((expiresAtMs.value - Date.now()) / 1000)
  );
};

const scheduleLoginCodeExpiry = (nextExpiresAtMs: number) => {
  clearExpiryTimer();
  clearCountdownTimer();
  expiresAtMs.value = nextExpiresAtMs;
  updateRemainingSeconds();

  const delay = nextExpiresAtMs - Date.now();
  if (delay <= 0) {
    clearLoginCode("expired");
    return;
  }

  expiryTimer = setTimeout(() => {
    clearLoginCode("expired");
  }, delay);

  countdownTimer = setInterval(updateRemainingSeconds, 1000);
};

const refreshLoginCode = async () => {
  if (!dialogVisible.value || isLoadingCode.value) return;
  const requestId = ++loginCodeRequestId;
  clearLoginCode("loading");
  try {
    const { data } = await getUserLinked();
    if (requestId !== loginCodeRequestId || !dialogVisible.value) return;

    if (typeof data?.key !== "string" || !data.key.trim()) {
      loginCodeState.value = "failed";
      return;
    }
    code.value = "web_" + data.key;
    loginCodeState.value = "active";
    scheduleLoginCodeExpiry(parseExpiresAtMs(data));
  } catch {
    if (requestId !== loginCodeRequestId || !dialogVisible.value) return;
    loginCodeState.value = "failed";
    logger.error("Failed to initialize QR code");
  }
};

const handleDialogClose = () => {
  loginCodeRequestId += 1;
  clearLoginCode("idle");
};

onUnmounted(handleDialogClose);

defineExpose({
  openDialog,
});
</script>

<style lang="scss" scoped>
.qrcode-container {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 24px clamp(8px, 4vw, 20px) 12px;
}

.qrcode-wrapper {
  width: min(282px, 100%, max(148px, 52dvh));
}

.qrcode-box {
  box-sizing: border-box;
  display: grid;
  grid-template: minmax(0, 1fr) / minmax(0, 1fr);
  width: 100%;
  aspect-ratio: 1;
  padding: 10px;
  overflow: hidden;
  background: var(--bg-card, #fff);
  border: 1px solid var(--border-color, #e2e8f0);
  border-radius: var(--radius-md, 8px);
}

.qrcode-placeholder {
  background: var(--el-skeleton-color);
  border-radius: var(--radius-sm, 6px);
}

.qrcode-img {
  display: block;
  max-width: 100%;
  height: auto !important;
}

.qrcode-blocker {
  display: grid;
  place-items: center;
  font-size: 32px;
  color: var(--text-secondary, #616161);
  background: var(--bg-secondary, #f8f8f8);
  border-radius: var(--radius-sm, 6px);
}

.qrcode-tip {
  display: grid;
  place-items: center;
  min-height: 3em;
  margin: 16px 0 0;
  font-size: 15px;
  font-weight: 500;
  line-height: 1.5;
  color: var(--text-primary, #303133);
  text-align: center;
  text-wrap: balance;
}

.qrcode-actions {
  display: grid;
  place-items: center;
  min-height: 36px;
}

.qrcode-refresh {
  min-width: 112px;
  border-radius: var(--radius-full, 999px);
}

.qrcode-subtip {
  margin: 0;
  font-size: 14px;
  font-variant-numeric: tabular-nums;
  color: var(--text-secondary, #909399);
  text-align: center;
}

.dialog-header-custom {
  display: flex;
  gap: 8px;
  align-items: center;
  padding-right: 36px;
}

.header-icon {
  font-size: 18px;
  color: var(--primary-color, #03a9f4);
}

.header-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--text-primary, #303133);
}
</style>

<style lang="scss">
.home-code-dialog {
  max-height: calc(100dvh - 24px);
  overflow-y: auto;
  background: var(--bg-card, #fff);
  border-radius: var(--radius-lg, 18px);
  box-shadow: var(--shadow-lg, 0 12px 32px rgb(0 0 0 / 20%));

  .el-dialog__header {
    padding: 8px 8px 0;
    margin: 0;
    border-bottom: none;
  }

  .el-dialog__headerbtn {
    top: 12px;
    right: 12px;
    font-size: 18px;

    .el-dialog__close {
      color: var(--text-secondary, #909399);

      &:hover {
        color: var(--text-primary, #303133);
      }
    }
  }

  .el-dialog__body {
    padding: 0;
  }
}
</style>
