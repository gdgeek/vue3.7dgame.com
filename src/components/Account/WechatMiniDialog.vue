<template>
  <el-dialog
    :model-value="true"
    :title="t('login.miniLogin')"
    :width="showForm ? 'min(400px, 92vw)' : 'min(360px, 92vw)'"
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
            t(
              accountScan
                ? state === "scanned"
                  ? "login.miniLegacyScanned"
                  : "login.miniLegacyConfirm"
                : state === "scanned"
                  ? "login.miniScanned"
                  : "login.miniScanTip"
            )
          }}
        </p>
        <p>{{ t("login.miniVerify") }}</p>
        <span class="site" dir="ltr">{{ site }}</span>
        <strong class="check-number" dir="ltr">{{ checkNumber }}</strong>
        <span class="expiry">{{
          t("login.loginCodeExpiresIn", { seconds })
        }}</span>
        <el-button v-if="accountScan" @click="offerChoices()">{{
          t("login.back")
        }}</el-button>
        <el-button v-else-if="state === 'scanned'" @click="refresh">{{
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
        <p role="status">{{ t(fallbackMessage) }}</p>
        <el-button @click="close">{{ t("login.back") }}</el-button>
      </template>
      <template
        v-else-if="
          state === 'cancelled' ||
          state === 'expired' ||
          state === 'failed' ||
          state === 'uncertain'
        "
      >
        <p role="status">{{ t(resultMessages[state]) }}</p>
        <el-button v-if="state === 'uncertain'" type="primary" @click="close">{{
          t("login.miniPasswordLogin")
        }}</el-button>
        <el-button
          v-else-if="accountScan"
          type="primary"
          @click="offerChoices()"
          >{{ t("login.miniLegacyRetry") }}</el-button
        >
        <el-button v-else type="primary" @click="refresh">{{
          t("login.refreshLoginCode")
        }}</el-button>
      </template>
      <form
        v-if="showForm || (accountScan && waiting)"
        v-show="showForm"
        class="bind-form"
        method="post"
        @submit.prevent="submitBinding"
      >
        <p v-if="state !== 'binding'" role="status">
          {{
            t(
              state === "choose"
                ? "login.miniChooseAccount"
                : "login.miniBindFallback"
            )
          }}
        </p>
        <div
          v-if="state !== 'binding'"
          class="bind-options"
          role="group"
          :aria-label="t('login.miniLogin')"
        >
          <button
            type="button"
            class="bind-entry"
            :aria-pressed="!registering"
            @click="chooseRegistration(false)"
          >
            {{ t("login.miniBind") }}
          </button>
          <button
            type="button"
            class="register-entry"
            :aria-pressed="registering"
            @click="chooseRegistration(true)"
          >
            {{ t("login.miniRegister") }}
          </button>
        </div>
        <label>
          {{ t(registering ? "login.miniNewUsername" : "login.username") }}
          <input
            v-model="username"
            :readonly="accountScan"
            autocomplete="username"
            required
            @input="formError = ''"
          />
        </label>
        <label>
          {{ t(registering ? "login.password" : "login.miniBindPassword") }}
          <input
            :key="registering ? 'new' : 'existing'"
            ref="passwordField"
            type="password"
            pattern=".{1,1024}"
            :autocomplete="registering ? 'new-password' : 'current-password'"
            @input="formError = ''"
            required
          />
        </label>
        <template v-if="registering">
          <span class="policy"
            >{{ t("login.rules.password.message2") }} ·
            {{ t("passwordPolicy.characterVariety") }}</span
          >
          <label>
            {{ t("login.repassword") }}
            <input
              ref="repeatField"
              type="password"
              autocomplete="new-password"
              required
              @input="formError = ''"
            />
          </label>
          <p class="agreement">
            {{ t("login.agreementPrefix") }}
            <a
              href="/privacy-policy?tab=terms"
              target="_blank"
              rel="noopener noreferrer"
              >{{ t("login.termsOfService") }}</a
            >
            {{ t("login.agreementAnd") }}
            <a
              href="/privacy-policy?tab=privacy"
              target="_blank"
              rel="noopener noreferrer"
              >{{ t("login.privacyPolicy") }}</a
            >
          </p>
        </template>
        <label v-if="state === 'binding'">
          {{ t("login.miniBindCode") }}
          <input
            ref="codeField"
            autocomplete="one-time-code"
            inputmode="numeric"
            maxlength="6"
            pattern="[0-9]{6}"
            required
          />
        </label>
        <p v-if="formError" role="alert">{{ t(formError) }}</p>
        <p v-if="state === 'choose'" class="notice">
          {{ t("login.miniLegacyNotice") }}
        </p>
        <p v-else class="notice">
          {{
            t(
              registering
                ? "login.miniRegisterConsent"
                : "login.miniBindConsent"
            )
          }}
        </p>
        <el-button type="primary" native-type="submit">{{
          t(
            state === "choose"
              ? "login.miniContinue"
              : registering
                ? "login.miniRegisterConfirm"
                : "login.miniBindConfirm"
          )
        }}</el-button>
        <el-button
          v-if="state === 'binding'"
          native-type="button"
          @click="offerChoices()"
          >{{ t("login.back") }}</el-button
        >
        <span v-if="state !== 'choose'" class="expiry">{{
          t("login.loginCodeExpiresIn", { seconds })
        }}</span>
      </form>
    </div>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useRoute, useRouter } from "vue-router";
import {
  cancelMiniLogin,
  finishMiniBinding,
  finishLegacyMiniBinding,
  startLegacyMiniBinding,
  miniBindingEnabled,
  MiniBindingRejected,
  pollMiniLogin,
  startMiniLogin,
  type MiniSession,
  type MiniToken,
} from "@/api/auth/wechatMini";
import { validatePassword } from "@/utils/password-validator";
import authClient from "@/services/auth/authClient";
import { useUserStore } from "@/store";
import { sanitizeSsoRedirect } from "@/views/sso/ssoCallback";

const props = defineProps<{ officialEnabled: boolean }>();
const emit = defineEmits<{ close: [] }>();
const { t } = useI18n();
const router = useRouter();
const route = useRoute();
const user = useUserStore();

const resultMessages = {
  expired: "login.loginCodeExpired",
  cancelled: "login.miniCancelled",
  failed: "login.loginFailed",
  uncertain: "login.miniBindUncertain",
};
type Result = keyof typeof resultMessages | "fallback";
const state = ref<
  | "loading"
  | "pending"
  | "scanned"
  | "signingIn"
  | "unbound"
  | "choose"
  | "binding"
  | Result
>("loading");
const accountScan = ref(false);
const waiting = computed(() =>
  ["loading", "pending", "scanned"].includes(state.value)
);
const showForm = computed(() =>
  ["choose", "binding", "unbound"].includes(state.value)
);
const codeField = ref<HTMLInputElement>();
const site = window.location.host;
const image = ref("");
const checkNumber = ref("");
const seconds = ref(0);
const registering = ref(false);
const formError = ref("");
const username = ref("");
const passwordField = ref<HTMLInputElement>();
const repeatField = ref<HTMLInputElement>();
const fallbackMessage = computed(() => {
  return props.officialEnabled
    ? "login.miniFallback"
    : "login.miniFallbackAccount";
});

// Only the QR image and the check number from the server belong in the view.
let active: MiniSession | undefined;
let closed = false;
let deadline = 0;
let countdown: ReturnType<typeof setInterval>;
let pollTimer: ReturnType<typeof setTimeout>;

function stop(cancel = true) {
  clearBindingFields();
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

// The login request was consumed. Offer both actions but never reuse a
// login-only or disputed identity as proof of consent for either action.
function offerChoices(cancel = true) {
  stop(cancel);
  accountScan.value = false;
  state.value = "choose";
}

function finish(result: Result, cancel = true) {
  if (result === "fallback" && miniBindingEnabled())
    return offerChoices(cancel);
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

async function start(forAccount = false) {
  accountScan.value = forAccount;
  state.value = "loading";
  if (!forAccount) {
    registering.value = false;
    username.value = "";
  }
  const started = Date.now();
  try {
    const code = forAccount
      ? await startLegacyMiniBinding(username.value, registering.value)
      : await startMiniLogin();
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
    if (closed) return;
    if (!forAccount) return finish("failed");
    offerChoices(false);
    formError.value = "login.miniBindFailed";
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
    if (result.status === "unbound" || result.status === "binding") {
      if (
        !miniBindingEnabled() ||
        accountScan.value !== (result.status === "binding")
      )
        return finish("failed");
      image.value = "";
      checkNumber.value = "";
      state.value = result.status;
      return;
    }
    if (
      result.status === "expired" ||
      result.status === "cancelled" ||
      result.status === "fallback"
    ) {
      return finish(result.status, false);
    }
    if (accountScan.value || result.status !== "confirmed")
      return finish("failed");
    await signIn(result.token);
  } catch {
    if (!closed) finish("failed");
  }
}

function clearBindingFields() {
  formError.value = "";
  if (codeField.value) codeField.value.value = "";
  if (repeatField.value) repeatField.value.value = "";
  if (passwordField.value) passwordField.value.value = "";
}

function chooseRegistration(register: boolean) {
  if (
    closed ||
    (state.value !== "unbound" && state.value !== "choose") ||
    registering.value === register ||
    (state.value === "unbound" && expired())
  )
    return;
  clearBindingFields();
  registering.value = register;
}

async function submitBinding() {
  const session = active;
  if (closed || !showForm.value || !miniBindingEnabled()) return;
  if (state.value !== "choose" && (!session || expired())) return;
  username.value = username.value.trim();
  if (!/^[^\p{Cc}]{1,255}$/u.test(username.value)) {
    formError.value = "login.miniBindInvalidUser";
    return;
  }
  if (
    !passwordField.value?.value ||
    [...passwordField.value.value].length > 1024
  )
    return;

  if (registering.value) {
    const result = validatePassword(passwordField.value.value, {
      accountIdentifiers: [username.value],
    });
    formError.value = result.rules.find((rule) => !rule.passed)?.message ?? "";
    if (
      !formError.value &&
      repeatField.value?.value !== passwordField.value.value
    )
      formError.value = "login.rules.repassword.message2";
    if (formError.value) return;
  }

  // A separate approval is needed only when the phone did not hand off
  // a usable scan. Keep the original inputs mounted without copying secrets.
  if (state.value === "choose") return start(true);
  if (!session) return;
  const code = codeField.value?.value ?? "";
  if (accountScan.value && (!code || !/^\d{6}$/.test(code))) return;

  // Clear the inputs immediately after submitting, even for a delayed request.
  clearInterval(countdown);
  state.value = "signingIn";
  try {
    const pending = accountScan.value
      ? finishLegacyMiniBinding(
          session,
          username.value,
          passwordField.value.value,
          code,
          registering.value
        )
      : finishMiniBinding(
          session,
          username.value,
          passwordField.value.value,
          registering.value
        );
    clearBindingFields();
    const result = await pending;
    if (active !== session || closed) return;
    if (
      result.status === "expired" ||
      result.status === "cancelled" ||
      result.status === "fallback"
    )
      return finish(result.status, false);
    if (result.status !== "confirmed") return finish("uncertain");
    await signIn(result.token, true);
  } catch (err) {
    if (closed) return;
    if (!(err instanceof MiniBindingRejected)) return finish("uncertain");
    if (active !== session || expired()) return;

    // Only a one-scan grant can be corrected in place. Account-specific
    // approvals are consumed on the first submission, including rejections.
    if (accountScan.value) offerChoices(false);
    else {
      state.value = "unbound";
      countdown = setInterval(expired, 1000);
    }
    if (err.status === 429) formError.value = "login.miniBindLimited";
    else if (err.status === 401) formError.value = "login.invalidCredentials";
    else
      formError.value = registering.value
        ? "login.miniRegisterRejected"
        : "login.miniBindFailed";
  }
}

async function signIn(token: MiniToken, afterLink = false) {
  if (
    typeof token?.accessToken !== "string" ||
    !token.accessToken ||
    typeof token.refreshToken !== "string" ||
    !token.refreshToken ||
    typeof token.expires !== "string" ||
    !token.expires
  )
    return finish(afterLink ? "uncertain" : "failed");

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
      registering.value ? "register" : "wechat"
    );
    const info = await user.getUserInfo();
    if (!info) throw new Error("Missing account");
  } catch {
    if (authClient.getAccessToken() === token.accessToken)
      authClient.clearToken("unauthorized");
    if (!closed) finish(afterLink ? "uncertain" : "failed");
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

.bind-form {
  box-sizing: border-box;
  display: grid;
  gap: 10px;
  width: 100%;
  max-height: 70vh;
  padding: 4px;
  overflow-y: auto;
  text-align: start;

  input {
    box-sizing: border-box;
    width: 100%;
    height: 40px;
    padding: 0 12px;
    margin-top: 4px;
    font: inherit;
    color: var(--el-text-color-primary);
    background: var(--el-fill-color-blank);
    border: 1px solid var(--el-border-color);
    border-radius: var(--el-border-radius-base);

    &:focus {
      outline: 2px solid var(--el-color-primary);
      outline-offset: 1px;
    }
  }

  [role="alert"] {
    color: var(--el-color-danger);
  }
}

.bind-options {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
  padding: 4px;
  background: var(--el-fill-color-light);
  border-radius: var(--el-border-radius-base);

  button {
    padding: 9px 6px;
    font: inherit;
    color: var(--el-text-color-regular);
    cursor: pointer;
    background: transparent;
    border: 0;
    border-radius: var(--el-border-radius-base);

    &[aria-pressed="true"] {
      font-weight: 600;
      color: var(--el-color-primary);
      background: var(--el-fill-color-blank);
      box-shadow: var(--el-box-shadow-lighter);
    }

    &:focus-visible {
      outline: 2px solid var(--el-color-primary);
    }
  }
}

.bind-form .expiry {
  text-align: center;
}

.notice,
.policy,
.agreement {
  font-size: 13px;
}

.agreement a {
  color: var(--el-color-primary);
}
</style>
