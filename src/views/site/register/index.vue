<template>
  <div class="register-page" :class="{ 'dark-theme': isDark }">
    <img
      class="page-backdrop"
      src="/media/bg/register-spatial-bg.png"
      alt=""
      aria-hidden="true"
    />
    <div class="page-wash"></div>

    <section class="register-shell">
      <aside class="register-story">
        <div class="story-copy">
          <span class="story-kicker">{{ $t("login.registerBadge") }}</span>
          <h1>{{ $t("login.registerHeroTitle") }}</h1>
          <p>{{ $t("login.registerHeroSubtitle") }}</p>
        </div>

        <div class="story-features" aria-label="platform features">
          <span>
            <el-icon><Platform></Platform></el-icon>
            {{ $t("login.registerFeatureWorkspace") }}
          </span>
          <span>
            <el-icon><Box></Box></el-icon>
            {{ $t("login.registerFeatureAssets") }}
          </span>
          <span>
            <el-icon><Connection></Connection></el-icon>
            {{ $t("login.registerFeaturePlugins") }}
          </span>
        </div>
      </aside>

      <div class="register-panel">
        <RegisterForm></RegisterForm>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { Box, Connection, Platform } from "@element-plus/icons-vue";
import { computed } from "vue";
import "@/assets/font/font.css";
import RegisterForm from "@/components/Account/RegisterForm.vue";
import { useSettingsStore } from "@/store/modules/settings";
import { ThemeEnum } from "@/enums/ThemeEnum";

const settingsStore = useSettingsStore();
const isDark = computed(() => settingsStore.theme === ThemeEnum.DARK);
</script>

<style scoped lang="scss">
.register-page {
  position: relative;
  display: grid;
  box-sizing: border-box;
  width: 100%;
  height: 100vh;
  height: 100dvh;
  min-height: 100vh;
  padding: clamp(16px, 3vw, 40px);
  overflow: auto;
  color: #172033;
  background: #edf6f8;
  place-items: center;
  isolation: isolate;
}

.page-backdrop,
.page-wash {
  position: fixed;
  inset: 0;
  pointer-events: none;
}

.page-backdrop {
  z-index: -3;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center;
}

.page-wash {
  z-index: -2;
  background:
    linear-gradient(90deg, rgb(255 255 255 / 20%) 0%, transparent 42%),
    linear-gradient(180deg, rgb(255 255 255 / 24%), rgb(239 248 250 / 38%));
}

.register-shell {
  display: grid;
  grid-template-columns: minmax(420px, 1fr) minmax(440px, 0.82fr);
  gap: clamp(28px, 5vw, 84px);
  align-items: center;
  width: min(1280px, 100%);
  min-height: min(780px, calc(100vh - 80px));
  color: #172033;
}

.register-story {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: center;
  min-height: 560px;
  padding: clamp(18px, 3vw, 36px) 0;
  color: #172033;
}

.story-copy {
  max-width: 620px;

  h1 {
    margin: 18px 0 18px;
    font-size: clamp(44px, 5.2vw, 68px);
    font-weight: 750;
    line-height: 1.08;
    letter-spacing: 0;
  }

  p {
    margin: 0;
    font-size: clamp(16px, 1.7vw, 20px);
    line-height: 1.75;
    color: #536276;
  }
}

.story-kicker {
  display: inline-flex;
  align-items: center;
  height: 30px;
  padding: 0 12px;
  font-size: 13px;
  font-weight: 700;
  color: #087f7a;
  background: rgb(225 249 246 / 74%);
  border: 1px solid rgb(173 222 218 / 72%);
  border-radius: 8px;
  box-shadow: 0 8px 24px rgb(20 88 102 / 8%);
  backdrop-filter: blur(14px);
}

.story-features {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 30px;

  span {
    display: inline-flex;
    gap: 10px;
    align-items: center;
    min-height: 56px;
    padding: 0 18px;
    font-size: 13px;
    font-weight: 700;
    color: #28384e;
    background: rgb(255 255 255 / 66%);
    border: 1px solid rgb(214 227 235 / 78%);
    border-radius: 28px;
    box-shadow: 0 12px 32px rgb(39 76 92 / 10%);
    backdrop-filter: blur(18px);
  }

  .el-icon {
    font-size: 21px;
    color: #12938d;
  }
}

.register-panel {
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: clamp(28px, 3.4vw, 44px);
  background: rgb(255 255 255 / 72%);
  border: 1px solid rgb(255 255 255 / 78%);
  border-radius: 8px;
  box-shadow:
    0 24px 70px rgb(48 83 107 / 18%),
    inset 0 1px 0 rgb(255 255 255 / 76%);
  backdrop-filter: blur(22px);
}

.register-page.dark-theme {
  color: #f6f8fb;
  background: #101822;

  .page-backdrop {
    filter: brightness(55%) saturate(92%);
  }

  .page-wash {
    background:
      linear-gradient(90deg, rgb(7 11 20 / 22%) 0%, transparent 42%),
      linear-gradient(180deg, rgb(7 11 20 / 24%), rgb(7 11 20 / 58%));
  }

  .story-copy h1 {
    color: #f7fbff;
  }

  .story-copy p {
    color: #d8e2ed;
  }

  .story-features span {
    color: #eef6ff;
    background: rgb(20 29 40 / 54%);
    border-color: rgb(255 255 255 / 14%);
  }

  .register-panel {
    background: rgb(30 36 47 / 76%);
    border-color: rgb(255 255 255 / 14%);
    color: #f4f8ff;
  }
}

@media (max-width: 980px) {
  .register-page {
    padding: 24px 16px;
  }

  .register-shell {
    grid-template-columns: minmax(0, 1fr);
    max-width: 460px;
    gap: 24px;
  }

  .register-story {
    display: none;
  }
}
</style>
