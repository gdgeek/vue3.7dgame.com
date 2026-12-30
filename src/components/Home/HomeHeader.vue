<template>
  <div class="home-header">
    <el-row
      :gutter="10"
      justify="space-between"
      align="middle"
      class="home-header-row"
    >
      <el-col :md="16" :span="24">
        <div class="home-greeting-container">
          <h1
            class="home-greeting-title"
            :aria-busy="!userStore.userInfo && !retry"
            aria-live="polite"
          >
            {{ retry ? t("login.profileUnavailable") : greeting }}
            <span
              v-if="userStore.userInfo"
              class="home-username content-reveal"
              >{{ name }}</span
            >
            <span
              v-else-if="!retry"
              class="home-name-placeholder workspace-skeleton"
              aria-hidden="true"
            ></span>
          </h1>
          <p v-if="!isDshStudio || retry" class="home-greeting-subtitle">
            {{
              t(
                retry
                  ? "login.homeProfileRetryHint"
                  : "homepage.header.subtitle"
              )
            }}
          </p>
          <HomeIdentityStrip
            v-if="(userStore.userInfo || retry) && !waitingForSite"
            class="content-reveal"
            :site-label="siteLabel"
            :organizations="
              userStore.userInfo ? identityDisplay.organizations : []
            "
          ></HomeIdentityStrip>
          <div
            v-else-if="!retry"
            class="home-identity-strip home-identity-placeholder workspace-skeleton"
            aria-hidden="true"
          ></div>
        </div>
      </el-col>
      <el-col :md="8" :span="24">
        <div :class="['home-header-button', { mobile: isMobile }]">
          <button
            v-if="retry"
            type="button"
            class="btn-secondary home-btn home-profile-retry"
            @click="retry"
          >
            <font-awesome-icon
              :icon="['fas', 'arrows-rotate']"
              class="btn-icon"
            ></font-awesome-icon>
            {{ t("tools.retry") }}
          </button>
          <button
            v-else
            type="button"
            class="btn-secondary home-btn"
            aria-haspopup="dialog"
            :disabled="!userStore.userInfo"
            @click="showQRCode()"
          >
            <font-awesome-icon
              :icon="['fas', 'qrcode']"
              class="btn-icon"
            ></font-awesome-icon>
            {{ t("login.loginCode") }}
          </button>
        </div>
      </el-col>
    </el-row>
    <slot></slot>
  </div>

  <QRCodeDialog
    v-if="userStore.userInfo"
    :key="userStore.userInfo.id ?? undefined"
    ref="codeDialog"
  ></QRCodeDialog>
</template>

<script setup lang="ts">
import { isDshStudio } from "@/utils/dshStudio";
import {
  DEFAULT_SITE_TITLE,
  useIdentityDisplay,
} from "@/composables/useIdentityDisplay";
import HomeIdentityStrip from "./HomeIdentityStrip.vue";
import QRCodeDialog from "./QRCodeDialog.vue";
import { homeProfileRetryKey } from "@/composables/homeProfileRetry";
import { useUserStore } from "@/store/modules/user";
import { useDomainStore } from "@/store/modules/domain";
import { useScreenStore } from "@/store";
import { computed, inject, ref } from "vue";
import { useI18n } from "vue-i18n";

type QRCodeDialogExpose = {
  openDialog: () => void;
};

const codeDialog = ref<QRCodeDialogExpose | null>(null);

const userStore = useUserStore();
const profileRetry = inject(homeProfileRetryKey, null);
const retry = computed(() => (userStore.userInfo ? null : profileRetry?.value));
const { t } = useI18n();
const screenStore = useScreenStore();
const identityDisplay = useIdentityDisplay(2);
const domainStore = useDomainStore();
const siteLabel = computed(() =>
  identityDisplay.value.siteLabel === DEFAULT_SITE_TITLE
    ? ""
    : identityDisplay.value.siteLabel
);
const waitingForSite = computed(
  () => !siteLabel.value && !domainStore.error && !domainStore.isLoaded
);
const isMobile = computed(() => screenStore.isMobile);

const name = computed(() => {
  const account = userStore.userInfo?.userData;
  return account?.nickname || account?.username || t("ui.user");
});

const greeting = computed(() => {
  const hours = new Date().getHours();
  if (6 < hours && hours < 12) {
    return t("homepage.greeting.morning");
  } else if (hours < 13) {
    return t("homepage.greeting.noon");
  } else if (hours < 18) {
    return t("homepage.greeting.afternoon");
  } else {
    return t("homepage.greeting.evening");
  }
});

const showQRCode = () => {
  codeDialog.value?.openDialog();
};
</script>

<style lang="scss" scoped>
.home-header {
  position: relative;
  width: auto;
  padding: 0;
  background: transparent;
}

.home-greeting-title {
  margin: 0 0 16px; // Increased spacing to 16px as requested
  font-size: 32px;
  font-weight: 700;
  line-height: 1.2;
  color: var(--text-primary);
}

.home-username {
  color: var(--primary-color, #03a9f4);
}

.home-name-placeholder {
  display: inline-block;
  width: min(3em, 30cqi);
  height: 0.86em;
  vertical-align: -0.05em;
  background: var(--el-skeleton-color);
  border-radius: var(--radius-sm, 6px);
}

.home-identity-placeholder {
  display: grid;
  align-items: center;
  width: min(176px, 70%);
  height: 24px;

  &::before {
    height: 12px;
    content: "";
    background: var(--el-skeleton-color);
    border-radius: var(--radius-sm, 6px);
  }
}

.home-greeting-container :deep(.home-identity-chip--site:empty) {
  display: none;
}

.home-greeting-subtitle {
  margin: 0;
  font-size: 16px;
  line-height: 1.5;
  color: var(--text-secondary);
}

.home-header-row {
  position: relative;
  z-index: 1;
  align-items: flex-end; // Align items to bottom so button aligns with subtitle
}

.home-header-button {
  display: flex;
  justify-content: flex-end;
  padding: 0;
  padding-bottom: 4px; // Fine-tune alignment with text baseline
  margin-top: 0;

  &.mobile {
    justify-content: flex-start;
    padding-bottom: 0;
    margin-top: var(--spacing-md);
  }
}

.home-btn {
  display: inline-flex;
  gap: 8px;
  align-items: center;
  height: 44px;
  padding: 0 20px;
  font-size: var(--font-size-md);
  font-weight: 500;
  color: var(--text-primary);
  cursor: pointer;
  background: var(--bg-card, #fff);
  border: 1px solid var(--border-color, #e2e8f0);
  border-radius: var(--radius-full);
  box-shadow: 0 4px 12px var(--shadow-sm, rgb(0 0 0 / 8%));
  transition: all var(--transition-normal);

  .btn-icon {
    font-size: 20px;
    color: var(--primary-color, #03a9f4);
  }

  &:disabled {
    cursor: default;
    opacity: 0.55;
  }

  &:enabled:hover {
    background: var(--bg-hover, #f8fafc);
    box-shadow: 0 6px 16px var(--shadow-md, rgb(0 0 0 / 12%));
    transform: translateY(-2px);
  }
}
</style>
