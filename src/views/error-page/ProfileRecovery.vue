<template>
  <main class="profile-recovery">
    <section :aria-busy="pending" aria-labelledby="recovery-title">
      <h1 id="recovery-title">{{ t("login.profileUnavailable") }}</h1>
      <p role="status">
        {{ t(pending ? "tools.loading" : "login.retryProfileHint") }}
      </p>
      <el-button type="primary" :loading="pending" @click="retry">
        {{ t("tools.retry") }}
      </el-button>
    </section>
  </main>
</template>

<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from "vue";
import { useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import { useUserStore } from "@/store/modules/user";
import authClient from "@/services/auth/authClient";
import { isTransientProfileError } from "@/services/auth/profileRead";
import { signInTarget } from "@/services/auth/signInTarget";

const { t } = useI18n();
const router = useRouter();
const user = useUserStore();
const pending = ref(false);
const target = signInTarget(window.history.state?.profileTarget);
const session = authClient.getSessionVersion();
let disposed = false;
const current = () => !disposed && session === authClient.getSessionVersion();

async function retry() {
  if (pending.value || disposed) return;
  if (!current() || !authClient.getAccessToken()) {
    await router.replace("/home/index");
    return;
  }
  pending.value = true;
  try {
    const profile = await user.getUserInfo();
    if (current()) await router.replace(profile ? target : "/401");
  } catch (error) {
    if (current() && !isTransientProfileError(error))
      await router.replace("/401");
  } finally {
    pending.value = false;
  }
}
onMounted(() => window.addEventListener("online", retry));
onBeforeUnmount(() => {
  disposed = true;
  window.removeEventListener("online", retry);
});
</script>

<style scoped>
.profile-recovery {
  box-sizing: border-box;
  display: grid;
  place-items: center;
  min-height: 100dvh;
  padding: 24px;
  color: var(--text-primary, var(--el-text-color-primary));
  text-align: center;
  background: var(--bg-card, var(--el-bg-color));
}

h1 {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
}

p {
  max-width: 34em;
  margin: 10px auto 24px;
  line-height: 1.65;
  color: var(--text-secondary, var(--el-text-color-regular));
}
</style>
