<template>
  <section class="registration-guide">
    <h2>{{ t("login.miniRegister") }}</h2>
    <p role="status">
      {{
        t(
          available
            ? "login.miniRegistrationGuide"
            : "login.miniRegistrationClosed"
        )
      }}
    </p>
    <p v-if="failed" role="alert">{{ t("login.miniUnavailable") }}</p>
    <el-button
      v-if="available"
      type="primary"
      class="registration-scan"
      :disabled="open"
      @click="retry"
    >
      {{ t("login.miniSignInOrRegister") }}
    </el-button>
    <el-button @click="router.replace('/web/index')">{{
      t("login.login")
    }}</el-button>
    <WechatMiniDialog
      v-if="available && open"
      :official-enabled="officialEnabled"
      @close="open = false"
      @unavailable="unavailable"
    ></WechatMiniDialog>
  </section>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { useI18n } from "vue-i18n";
import { useRouter } from "vue-router";
import env from "@/environment";
import { miniBindingEnabled } from "@/api/auth/wechatMini";
import WechatMiniDialog from "./WechatMiniDialog.vue";

const { t } = useI18n();
const router = useRouter();
// A login-only site cannot register accounts, even if it can display a QR code.
const available = miniBindingEnabled();
const officialEnabled = env.featureEnabled(
  "wechatLogin",
  env.deploymentMode() !== "local"
);
const open = ref(available);
const failed = ref(false);

function unavailable() {
  open.value = false;
  failed.value = true;
}
function retry() {
  failed.value = false;
  open.value = true;
}
</script>

<style scoped lang="scss">
.registration-guide {
  display: grid;
  gap: 16px;

  h2 {
    margin: 0;
    font-size: clamp(26px, 3vw, 36px);
  }

  p {
    margin: 0;
    line-height: 1.7;
  }

  [role="alert"] {
    color: var(--el-color-danger);
  }

  .el-button {
    width: 100%;
    height: auto;
    min-height: 46px;
    margin: 0;
    white-space: normal;
  }
}
</style>
