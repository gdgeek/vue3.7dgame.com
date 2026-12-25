<template>
  <el-dialog
    :model-value="true"
    :title="t('login.miniLogin')"
    width="min(360px, 92vw)"
    align-center
    append-to-body
    :show-close="state !== 'signingIn'"
    :close-on-click-modal="state !== 'signingIn'"
    :close-on-press-escape="state !== 'signingIn'"
    :before-close="close"
  >
    <div class="mini-login">
      <template v-if="state === 'pending' || state === 'scanned'">
        <img
          v-if="state === 'pending'"
          :src="image"
          :alt="t('login.miniLogin')"
          width="216"
          height="216"
          @error="finish('failed')"
        />
        <p role="status">
          {{
            t(state === "scanned" ? "login.miniScanned" : "login.miniScanTip")
          }}
        </p>
        <p>{{ t("login.miniVerify") }}</p>
        <span class="site" dir="ltr">{{ site }}</span>
        <strong class="check-number" dir="ltr">{{ checkNumber }}</strong>
        <span class="expiry">{{
          t("login.loginCodeExpiresIn", { seconds })
        }}</span>
        <el-button v-if="state === 'scanned'" @click="refresh">{{
          t("login.refreshLoginCode")
        }}</el-button>
      </template>
      <p v-else-if="state === 'loading'" role="status">
        {{ t("ui.preparing") }}
      </p>
      <p v-else-if="state === 'signingIn'" role="status">
        {{ t("login.wechatLoginLoading") }}
      </p>
      <template v-else-if="state === 'fallback'">
        <p role="status">
          {{
            t(
              officialEnabled
                ? "login.miniFallback"
                : "login.miniFallbackAccount"
            )
          }}
        </p>
        <el-button @click="close">{{ t("login.back") }}</el-button>
      </template>
      <template v-else>
        <p role="status">{{ t(resultMessages[state]) }}</p>
        <el-button type="primary" @click="refresh">{{
          t("login.refreshLoginCode")
        }}</el-button>
      </template>
    </div>
  </el-dialog>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useRoute, useRouter } from "vue-router";
import {
  cancelMiniLogin,
  pollMiniLogin,
  startMiniLogin,
  type MiniSession,
} from "@/api/auth/wechatMini";
import authClient from "@/services/auth/authClient";
import { useUserStore } from "@/store";
import { sanitizeSsoRedirect } from "@/views/sso/ssoCallback";

defineProps<{ officialEnabled: boolean }>();
const emit = defineEmits<{ close: [] }>();
const { t } = useI18n();
const router = useRouter();
const route = useRoute();
const user = useUserStore();

const resultMessages = {
  expired: "login.loginCodeExpired",
  cancelled: "login.miniCancelled",
  failed: "login.loginFailed",
};
type Result = keyof typeof resultMessages | "fallback";
const state = ref<"loading" | "pending" | "scanned" | "signingIn" | Result>(
  "loading"
);
const site = window.location.host;
const image = ref("");
const checkNumber = ref("");
const seconds = ref(0);

// Only the image and the check number belong in the view.
let active: MiniSession | undefined;
let closed = false;
let deadline = 0;
let countdown: ReturnType<typeof setInterval>;
let pollTimer: ReturnType<typeof setTimeout>;

function stop(cancel = true) {
  clearInterval(countdown);
  clearTimeout(pollTimer);
  if (cancel && active) void cancelMiniLogin(active);
  active = undefined;
  image.value = "";
  checkNumber.value = "";
}

function close() {
  closed = true;
  stop();
  emit("close");
}

function finish(result: Result, cancel = true) {
  stop(cancel);
  state.value = result;
}

function expired() {
  seconds.value = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  if (seconds.value > 0) return false;
  finish("expired");
  return true;
}

function refresh() {
  if (closed || state.value === "loading" || state.value === "signingIn")
    return;
  // Retire the previous scan before showing another code, even if a poll is in flight.
  stop();
  void start();
}

async function start() {
  state.value = "loading";
  const started = Date.now();
  try {
    const code = await startMiniLogin();
    if (closed) {
      void cancelMiniLogin(code);
      return;
    }
    active = { scene: code.scene, browserKey: code.browserKey };
    deadline = started + code.expiresIn * 1000;
    if (expired()) return;
    state.value = "pending";
    image.value = code.image;
    checkNumber.value = code.checkNumber;
    countdown = setInterval(expired, 1000);
    schedulePoll(active);
  } catch {
    if (!closed) finish("failed");
  }
}

function schedulePoll(session: MiniSession) {
  pollTimer = setTimeout(() => poll(session), 2000);
}

async function poll(session: MiniSession) {
  if (active !== session || expired()) return;
  try {
    const result = await pollMiniLogin(session).catch(() => undefined);
    // A manual close, expiry, or refresh invalidates an in-flight response.
    if (active !== session || expired()) return;
    if (!result) return finish("failed");
    if (result.status === "pending") return schedulePoll(session);
    if (result.status === "scanned") {
      image.value = "";
      state.value = "scanned";
      return schedulePoll(session);
    }
    if (
      result.status === "expired" ||
      result.status === "cancelled" ||
      result.status === "fallback"
    ) {
      return finish(result.status, false);
    }
    if (result.status !== "confirmed") return finish("failed");
    const token = result.token;
    if (
      typeof token?.accessToken !== "string" ||
      !token.accessToken ||
      typeof token.refreshToken !== "string" ||
      !token.refreshToken ||
      typeof token.expires !== "string" ||
      !token.expires
    )
      return finish("failed");

    stop(false);
    state.value = "signingIn";
    try {
      authClient.acceptToken(
        {
          token: token.accessToken,
          accessToken: token.accessToken,
          refreshToken: token.refreshToken,
          expires: token.expires,
        },
        "wechat"
      );
      const info = await user.getUserInfo();
      if (!info) throw new Error("Missing account");
    } catch {
      if (authClient.getAccessToken() === token.accessToken)
        authClient.clearToken("unauthorized");
      if (!closed) finish("failed");
      return;
    }
    if (closed) return;
    const redirect = route.query.redirect;
    const target = sanitizeSsoRedirect(
      typeof redirect === "string" && !redirect.includes("\\")
        ? redirect
        : undefined
    );
    await router.replace(target.startsWith("//") ? "/home/index" : target);
    if (!closed) close();
  } catch {
    if (!closed) finish("failed");
  }
}

onMounted(() => {
  window.addEventListener("pagehide", close);
  void start();
});
onBeforeUnmount(() => {
  window.removeEventListener("pagehide", close);
  closed = true;
  stop();
});
</script>

<style scoped lang="scss">
.mini-login {
  display: flex;
  flex-direction: column;
  gap: 12px;
  align-items: center;
  line-height: 1.5;
  text-align: center;
}

.site {
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.check-number {
  font-size: 30px;
  font-variant-numeric: tabular-nums;
  color: var(--el-text-color-primary);
  letter-spacing: 0.2em;
}

.expiry {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
</style>
