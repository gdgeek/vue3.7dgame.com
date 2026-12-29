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
          <h1 class="home-greeting-title">
            {{ greeting }}<span class="home-username">{{ name }}</span>
          </h1>
          <p class="home-greeting-subtitle">
            {{ t("homepage.header.subtitle") }}
          </p>
          <HomeIdentityStrip
            :site-label="identityDisplay.siteLabel"
            :organizations="identityDisplay.organizations"
          ></HomeIdentityStrip>
        </div>
      </el-col>
      <el-col :md="8" :span="24">
        <div :class="['home-header-button', { mobile: isMobile }]">
          <button class="btn-secondary home-btn" @click="showQRCode()">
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

  <QRCodeDialog ref="codeDialog"></QRCodeDialog>
</template>

<script setup lang="ts">
import { useIdentityDisplay } from "@/composables/useIdentityDisplay";
import HomeIdentityStrip from "./HomeIdentityStrip.vue";
import QRCodeDialog from "./QRCodeDialog.vue";
import { useUserStore } from "@/store/modules/user";
import { useScreenStore } from "@/store";
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";

type QRCodeDialogExpose = {
  openDialog: () => void;
};

const codeDialog = ref<QRCodeDialogExpose | null>(null);

const userStore = useUserStore();
const { t } = useI18n();
const screenStore = useScreenStore();
const identityDisplay = useIdentityDisplay(2);
const isMobile = computed(() => screenStore.isMobile);

const name = computed(() => {
  if (userStore.userInfo === null || userStore.userInfo.userData === null) {
    return "";
  }
  if (userStore.userInfo.userData.nickname) {
    return userStore.userInfo.userData.nickname;
  } else {
    return userStore.userInfo.userData.username;
  }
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

  &:hover {
    background: var(--bg-hover, #f8fafc);
    box-shadow: 0 6px 16px var(--shadow-md, rgb(0 0 0 / 12%));
    transform: translateY(-2px);
  }
}
</style>
