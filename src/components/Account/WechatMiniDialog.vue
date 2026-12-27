<template>
  <el-dialog
    :model-value="true"
    :title="t(titleKey)"
    :width="binding ? 'min(400px, 92vw)' : 'min(360px, 92vw)'"
    align-center
    append-to-body
    :show-close="state !== 'signingIn'"
    :close-on-click-modal="state !== 'signingIn'"
    :close-on-press-escape="state !== 'signingIn'"
    :before-close="close"
  >
    <div class="mini-login">
      <template v-if="state === 'pending' || state === 'scanned'">
        <p v-if="binding" class="bind-account">
          {{ t("login.username") }} · <bdi>{{ username }}</bdi>
        </p>
        <img
          v-if="state === 'pending'"
          :src="image"
          :alt="t(titleKey)"
          width="216"
          height="216"
          @error="finish('failed')"
        />
        <p role="status">{{ t(scanTip) }}</p>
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
      <template v-else-if="state === 'fallback' && miniBindingEnabled()">
        <p role="status">{{ t("login.miniBindFallback") }}</p>
        <el-button
          type="primary"
          class="bind-entry"
          @click="enterAccount('bind')"
        >
          {{ t("login.miniBind") }}
        </el-button>
        <el-button class="register-entry" @click="enterAccount('register')">{{
          t("login.miniRegister")
        }}</el-button>
        <el-button text @click="close">{{
          t("login.miniPasswordLogin")
        }}</el-button>
      </template>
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
      <form
        v-else-if="state === 'account'"
        class="bind-form"
        method="post"
        @submit.prevent="requestBinding"
      >
        <p>
          {{
            t(registering ? "login.miniRegisterIntro" : "login.miniBindIntro")
          }}
        </p>
        <label>
          {{ t("login.username") }}
          <input v-model="username" autocomplete="username" required />
        </label>
        <p v-if="invalidUsername" role="alert">
          {{ t("login.miniBindInvalidUser") }}
        </p>
        <el-button type="primary" native-type="submit">{{
          t("login.miniBindStart")
        }}</el-button>
      </form>
      <form
        v-else-if="state === 'binding'"
        class="bind-form"
        method="post"
        @submit.prevent="submitBinding"
      >
        <p role="status">{{ t("login.miniBindTip") }}</p>
        <label>
          {{ t("login.username") }}
          <input :value="username" autocomplete="username" readonly />
        </label>
        <label>
          {{ t(registering ? "login.password" : "login.miniBindPassword") }}
          <input
            ref="passwordField"
            type="password"
            pattern=".{1,1024}"
            :autocomplete="registering ? 'new-password' : 'current-password'"
            @input="passwordError = ''"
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
              @input="passwordError = ''"
            />
          </label>
          <p v-if="passwordError" role="alert">{{ t(passwordError) }}</p>
        </template>
        <label>
          {{ t("login.miniBindCode") }}
          <input
            ref="codeField"
            autocomplete="one-time-code"
            inputmode="numeric"
            pattern="[0-9]{6}"
            maxlength="6"
            required
          />
        </label>
        <span class="expiry">{{
          t("login.loginCodeExpiresIn", { seconds })
        }}</span>
        <p v-if="registering" class="agreement">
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
        <label class="bind-consent">
          <input ref="consentField" type="checkbox" required />
          {{
            t(
              registering
                ? "login.miniRegisterConsent"
                : "login.miniBindConsent"
            )
          }}
        </label>
        <el-button type="primary" native-type="submit">{{
          t(registering ? "login.miniRegisterConfirm" : "login.miniBindConfirm")
        }}</el-button>
      </form>
      <template v-else>
        <p role="status">{{ t(resultMessages[state]) }}</p>
        <el-button v-if="state === 'uncertain'" type="primary" @click="close">{{
          t("login.miniPasswordLogin")
        }}</el-button>
        <el-button v-else-if="binding" type="primary" @click="enterAccount()">
          {{
            t(registering ? "login.miniRegisterRetry" : "login.miniBindRetry")
          }}
        </el-button>
        <el-button v-else type="primary" @click="refresh">{{
          t("login.refreshLoginCode")
        }}</el-button>
      </template>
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
  miniBindingEnabled,
  MiniBindingRejected,
  pollMiniLogin,
  startMiniBinding,
  startMiniLogin,
  type MiniSession,
  type MiniToken,
} from "@/api/auth/wechatMini";
import { validatePassword } from "@/utils/password-validator";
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
  bindingRejected: "login.miniBindFailed",
  registrationRejected: "login.miniRegisterRejected",
  uncertain: "login.miniBindUncertain",
};
type Result = keyof typeof resultMessages | "fallback";
const state = ref<
  | "loading"
  | "pending"
  | "scanned"
  | "signingIn"
  | "binding"
  | "account"
  | Result
>("loading");
const site = window.location.host;
const image = ref("");
const checkNumber = ref("");
const seconds = ref(0);
const intent = ref<"login" | "bind" | "register">("login");
const binding = computed(() => intent.value !== "login");
const registering = computed(() => intent.value === "register");
const titleKey = computed(() => {
  if (registering.value) return "login.miniRegister";
  return binding.value ? "login.miniBind" : "login.miniLogin";
});
const passwordError = ref("");
const username = ref("");
const invalidUsername = ref(false);
const passwordField = ref<HTMLInputElement>();
const repeatField = ref<HTMLInputElement>();
const codeField = ref<HTMLInputElement>();
const consentField = ref<HTMLInputElement>();
const scanTip = computed(() => {
  const scanned = state.value === "scanned";
  if (registering.value && scanned) return "login.miniRegisterScanned";
  if (binding.value)
    return scanned ? "login.miniBindScanned" : "login.miniBindScan";
  return scanned ? "login.miniScanned" : "login.miniScanTip";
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
    const code = binding.value
      ? await startMiniBinding(username.value, registering.value)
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
  } catch (err) {
    if (!closed)
      finish(
        registering.value && err instanceof MiniBindingRejected
          ? "registrationRejected"
          : "failed"
      );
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
    if (result.status === "binding") {
      if (!binding.value || !miniBindingEnabled()) return finish("failed");
      image.value = "";
      checkNumber.value = "";
      state.value = "binding";
      return;
    }
    if (
      result.status === "expired" ||
      result.status === "cancelled" ||
      result.status === "fallback"
    ) {
      return finish(
        result.status === "fallback" && binding.value
          ? "failed"
          : result.status,
        false
      );
    }
    if (binding.value || result.status !== "confirmed") return finish("failed");
    await signIn(result.token);
  } catch {
    if (!closed) finish("failed");
  }
}

function clearBindingFields() {
  passwordError.value = "";
  if (repeatField.value) repeatField.value.value = "";
  if (passwordField.value) passwordField.value.value = "";
  if (codeField.value) codeField.value.value = "";
  if (consentField.value) consentField.value.checked = false;
}

function enterAccount(choice?: "bind" | "register") {
  if (closed || !miniBindingEnabled()) return;
  if (choice && state.value === "fallback") intent.value = choice;
  if (!binding.value) return;
  invalidUsername.value = false;
  state.value = "account";
}

function requestBinding() {
  if (closed || state.value !== "account") return;
  username.value = username.value.trim();
  invalidUsername.value = !/^[^\p{Cc}]{1,255}$/u.test(username.value);
  if (invalidUsername.value) return;
  void start();
}

async function submitBinding() {
  const session = active;
  if (
    !session ||
    closed ||
    !binding.value ||
    state.value !== "binding" ||
    expired()
  )
    return;
  if (
    !passwordField.value?.value ||
    [...passwordField.value.value].length > 1024 ||
    !codeField.value ||
    !/^\d{6}$/.test(codeField.value.value) ||
    !consentField.value?.checked
  )
    return;

  if (registering.value) {
    const result = validatePassword(passwordField.value.value, {
      accountIdentifiers: [username.value],
    });
    passwordError.value =
      result.rules.find((rule) => !rule.passed)?.message ?? "";
    if (
      !passwordError.value &&
      repeatField.value?.value !== passwordField.value.value
    )
      passwordError.value = "login.rules.repassword.message2";
    if (passwordError.value) return;
  }

  // Only a deliberate submit reads the two proofs. Keep both out of reactive
  // state, URL parameters, polling and cancellation, including after failure.
  clearInterval(countdown);
  state.value = "signingIn";
  try {
    const pending = finishMiniBinding(
      session,
      username.value,
      passwordField.value.value,
      codeField.value.value,
      consentField.value.checked,
      registering.value
    );
    clearBindingFields();
    const result = await pending;
    if (active !== session || closed) return;
    if (result.status === "expired") return finish("expired", false);
    if (result.status !== "confirmed") return finish("uncertain");
    await signIn(result.token);
  } catch (err) {
    if (closed) return;
    if (err instanceof MiniBindingRejected)
      return finish(
        registering.value ? "registrationRejected" : "bindingRejected"
      );
    finish("uncertain");
  }
}

async function signIn(token: MiniToken) {
  if (
    typeof token?.accessToken !== "string" ||
    !token.accessToken ||
    typeof token.refreshToken !== "string" ||
    !token.refreshToken ||
    typeof token.expires !== "string" ||
    !token.expires
  )
    return finish(binding.value ? "uncertain" : "failed");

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
    if (!closed) finish(binding.value ? "uncertain" : "failed");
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

  input:not([type="checkbox"]) {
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

    &[readonly] {
      background: var(--el-fill-color-light);
    }
  }

  [role="alert"] {
    color: var(--el-color-danger);
  }
}

.bind-consent {
  display: flex;
  gap: 8px;
  align-items: baseline;
  cursor: pointer;

  input {
    flex: none;
    accent-color: var(--el-color-primary);
  }
}

.bind-account {
  overflow-wrap: anywhere;
}

.policy,
.agreement {
  font-size: 13px;
}

.agreement a {
  color: var(--el-color-primary);
}

.mini-login > .el-button + .el-button {
  margin-left: 0;
}
</style>
