<template>
  <div
    :class="
      isStandardTheme ? ['hero-section', { 'dark-theme': isDark }] : 'art-hero'
    "
  >
    <div v-if="isStandardTheme" class="hero-background">
      <div class="particle-container">
        <div
          v-for="n in 20"
          :key="n"
          class="particle"
          :style="getParticleStyle(n)"
        ></div>
      </div>
      <div class="overlay"></div>
    </div>

    <div :class="isStandardTheme ? 'hero-content' : 'art-shell'">
      <!-- AOS 只识别新增的动画节点，切换布局时重新挂载标题和演示图。 -->
      <div
        :key="isStandardTheme ? 'standard-text' : 'art-text'"
        :class="isStandardTheme ? 'hero-text' : 'art-intro'"
        :data-aos="isStandardTheme ? 'fade-up' : undefined"
        data-aos-delay="200"
      >
        <h1 class="hero-title">
          <span class="gradient-text">{{ siteTitle }}</span>
        </h1>
        <p class="hero-subtitle">{{ domainStore.description }}</p>
        <div class="hero-cta">
          <el-button
            type="primary"
            :style="isStandardTheme ? { width: '150px' } : undefined"
            size="large"
            @click="openLoginDialog"
          >
            {{ $t("web.hero.startCreating") }}
            <el-icon class="el-icon--right">
              <ArrowRight></ArrowRight>
            </el-icon>
          </el-button>
          <el-button
            v-if="isStandardTheme"
            style="width: 100px"
            size="large"
            @click="scrollToAuthorization"
          >
            {{ $t("web.hero.authorize") }}
            <el-icon class="el-icon--right">
              <ArrowDown></ArrowDown>
            </el-icon>
          </el-button>
          <button
            v-else
            type="button"
            class="art-demo"
            @click="openVideoDialog"
          >
            <span class="art-demo-preview">
              <img src="/media/themes/demo.webp" alt="" />
              <el-icon><VideoPlay></VideoPlay></el-icon>
            </span>
            {{ $t("web.hero.watchDemo") }}
          </button>
        </div>
      </div>

      <div v-if="!isDshStudio" class="art-controls">
        <div
          ref="themeOptions"
          class="art-options"
          role="group"
          :aria-label="$t('ui.switchTheme')"
        >
          <button
            v-for="theme in availableThemes"
            :key="theme.name"
            type="button"
            :aria-pressed="currentThemeName === theme.name"
            :aria-label="theme.displayName"
            :title="theme.displayName"
            @click="selectTheme(theme.name)"
          >
            <ThemeMenuPreview :name="theme.name"></ThemeMenuPreview>
          </button>
        </div>
        <button
          v-if="!isStandardTheme"
          type="button"
          class="art-scroll"
          @click="scrollToFeatures"
        >
          {{ $t("web.hero.scrollDown") }}
          <el-icon><ArrowDown></ArrowDown></el-icon>
        </button>
      </div>

      <div
        :key="isStandardTheme ? 'standard-image' : 'art-image'"
        :class="isStandardTheme ? 'hero-image' : 'art-credits'"
        :data-aos="isStandardTheme ? 'fade-left' : undefined"
        data-aos-delay="400"
      >
        <!-- 3D展示区域 -->
        <div class="showcase-container">
          <!-- 主图片区域 -->
          <img
            v-if="isStandardTheme"
            src="/media/bg/bujiaban.png"
            @click="openVideoDialog"
            :alt="siteTitle"
            class="primary-image"
          />

          <!-- 悬浮元素容器 -->
          <div class="floating-elements">
            <!-- 产品合作伙伴 - Rokid -->
            <RouterLink to="/web/buy" custom v-slot="{ href, navigate }">
              <el-link
                class="floating-element partner-card"
                :href="href"
                @click="navigate"
              >
                <picture class="art-media"
                  ><img
                    src="/media/bg/rokid.webp"
                    alt="Rokid合作伙伴"
                    class="partner-logo"
                /></picture>
                <div class="partner-info">
                  <span class="partner-name">Rokid</span>
                  <div class="partner-badge">
                    {{ $t("web.hero.officialPartner") }}
                  </div>
                </div>
              </el-link>
            </RouterLink>

            <RouterLink to="/web/buy" custom v-slot="{ href, navigate }">
              <el-link
                class="floating-element device-card"
                :href="href"
                @click="navigate"
              >
                <picture class="art-media"
                  ><img
                    src="/media/bg/rokid-lite.webp"
                    alt="Rokid AR眼镜"
                    class="device-image"
                /></picture>
                <div class="device-info">
                  <span class="device-name">Rokid AR</span>
                  <div class="device-badge">
                    {{ $t("web.hero.recommendedDevice") }}
                  </div>
                </div>
              </el-link>
            </RouterLink>

            <!-- 功能亮点卡片 -->
            <div class="floating-element feature-card">
              <div class="feature-icon art-media">
                <img
                  src="/media/icon/blockly_logo_only.png"
                  alt="可视化编程"
                  class="feature-img"
                />
              </div>
              <div class="feature-info">
                <span class="feature-title">{{
                  $t("web.hero.visualProgramming")
                }}</span>
                <span class="feature-desc">{{
                  $t("web.hero.buildArApps")
                }}</span>
              </div>
            </div>
            <button
              v-if="!isStandardTheme"
              type="button"
              class="art-authorize"
              @click="scrollToAuthorization"
            >
              {{ $t("web.nav.authorization") }}
              <el-icon><ArrowDown></ArrowDown></el-icon>
            </button>
          </div>

          <!-- 视频播放按钮 -->
          <div
            v-if="isStandardTheme"
            class="play-button-container"
            @click="openVideoDialog"
          >
            <div class="play-button">
              <el-icon class="play-icon">
                <VideoPlay></VideoPlay>
              </el-icon>
            </div>
            <div class="play-label">{{ $t("web.hero.watchDemo") }}</div>
          </div>

          <!-- 3D效果装饰 -->
          <div v-if="isStandardTheme" class="decoration-elements">
            <div class="deco-circle circle-1"></div>
            <div class="deco-circle circle-2"></div>
            <div class="deco-line line-1"></div>
            <div class="deco-line line-2"></div>
          </div>
        </div>
      </div>
    </div>

    <div
      v-if="isStandardTheme"
      class="scroll-indicator"
      @click="scrollToFeatures"
    >
      <div class="scroll-text">{{ $t("web.hero.scrollDown") }}</div>
      <div class="scroll-icon">
        <el-icon class="scroll-arrow">
          <ArrowDown></ArrowDown>
        </el-icon>
      </div>
    </div>
  </div>

  <!-- 视频弹窗 -->
  <el-dialog
    v-model="videoDialogVisible"
    :class="{ 'art-video-dialog': !isStandardTheme }"
    :title="siteTitle + ' ' + $t('web.hero.introVideo')"
    :width="isStandardTheme ? '70%' : 'min(960px, 94vw)'"
    :before-close="handleCloseVideo"
    destroy-on-close
  >
    <Bilibili :bvid="bilibiliVideoId" :height="500" :autoplay="true"></Bilibili>
  </el-dialog>
</template>

<script setup lang="ts">
import { ref, computed, nextTick } from "vue";
import { RouterLink } from "vue-router";
import { useSettingsStore } from "@/store/modules/settings";
import { useDomainStore } from "@/store/modules/domain";
import { useTheme } from "@/composables/useTheme";
import { isStandardTheme } from "@/composables/themeState";
import { isDshStudio } from "@/utils/dshStudio";
import ThemeMenuPreview from "@/layout/components/NavBar/components/ThemeMenuPreview.vue";
import { useAOS } from "@/composables/useAOS";
import { useSiteTitle } from "@/composables/useSiteTitle";
import { VideoPlay, ArrowDown, ArrowRight } from "@element-plus/icons-vue";

useAOS();

// 获取主题设置
const settingsStore = useSettingsStore();
const domainStore = useDomainStore();
const siteTitle = useSiteTitle();
const isDark = computed(() => settingsStore.theme === "dark");

const emit = defineEmits(["openLogin"]);
const { availableThemes, currentThemeName, setTheme } = useTheme();
const themeOptions = ref<HTMLElement | null>(null);

async function selectTheme(name: string) {
  const wasStandard = isStandardTheme.value;
  setTheme(name);
  if (wasStandard === isStandardTheme.value) return;
  // 两种首屏布局的切换栏位置不同，窄屏下避免落到固定导航后面。
  await nextTick();
  themeOptions.value?.scrollIntoView?.({
    block: "nearest",
    behavior: "instant",
  });
}

// 视频弹窗控制
const videoDialogVisible = ref(false);

// B站视频ID
const bilibiliVideoId = ref("BV1j2dPYWEh1");

// 打开视频对话框
const openVideoDialog = () => {
  videoDialogVisible.value = true;
};

// 关闭视频对话框
const handleCloseVideo = () => {
  videoDialogVisible.value = false;
};

// 生成粒子样式
const getParticleStyle = (_n: number) => {
  const size = Math.floor(Math.random() * 10) + 3;
  const posX = Math.random() * 100;
  const posY = Math.random() * 100;
  const duration = Math.random() * 20 + 10;
  const delay = Math.random() * 5;

  return {
    width: `${size}px`,
    height: `${size}px`,
    left: `${posX}%`,
    top: `${posY}%`,
    animationDuration: `${duration}s`,
    animationDelay: `${delay}s`,
  };
};

const openLoginDialog = () => {
  emit("openLogin");
};

const scrollToFeatures = () => {
  const newsSection = document.querySelector(".news-section");
  if (newsSection) {
    newsSection.scrollIntoView({
      behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches
        ? "instant"
        : "smooth",
    });
  }
};

// 滚动到授权部分
const scrollToAuthorization = () => {
  const statsSection = document.querySelector(".stats-section");
  if (statsSection) {
    statsSection.scrollIntoView({
      behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches
        ? "instant"
        : "smooth",
    });
  }
};
</script>

<style lang="scss" scoped>
.hero-section {
  position: relative;
  width: 100%;
  height: 100vh;
  overflow: hidden;
  color: #fff;
  background: linear-gradient(135deg, #1a2980 0%, #26d0ce 100%);

  &.dark-theme {
    background: linear-gradient(135deg, #16222a 0%, #3a6073 100%);
  }
}

.hero-background {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  overflow: hidden;

  .overlay {
    position: absolute;
    top: 0;
    left: 0;
    z-index: 1;
    width: 100%;
    height: 100%;
    background: rgb(0 0 0 / 30%);
  }
}

// 粒子动画
.particle-container {
  position: absolute;
  width: 100%;
  height: 100%;
}

.particle {
  position: absolute;
  z-index: 0;
  pointer-events: none;
  background-color: rgb(255 255 255 / 60%);
  border-radius: 50%;
  animation: float linear infinite;
}

@keyframes float {
  0% {
    opacity: 0;
    transform: translateY(0) translateX(0) rotate(0deg);
  }

  10% {
    opacity: 1;
  }

  90% {
    opacity: 1;
  }

  100% {
    opacity: 0;
    transform: translateY(-100vh) translateX(100px) rotate(360deg);
  }
}

.hero-content {
  position: relative;
  z-index: 10;
  display: flex;
  align-items: center;
  justify-content: space-between;
  max-width: 1400px;
  height: 100%;
  padding: 0 60px;
  margin: 0 auto;
}

.hero-text {
  flex: 1;
  max-width: 600px;

  .hero-title {
    margin-bottom: 1.5rem;
    font-size: 3.5rem;
    font-weight: 800;
    line-height: 1.2;
  }

  .gradient-text {
    background: linear-gradient(90deg, #fff 0%, #8e8e8e 100%);
    background-clip: text;
    -webkit-text-fill-color: transparent;
    background-clip: text;
  }

  .hero-subtitle {
    margin-bottom: 3rem;
    font-size: 1.5rem;
    font-weight: 400;
    opacity: 0.9;
  }

  .hero-cta {
    gap: 16px;
  }
}

.hero-image {
  position: relative;
  z-index: 2;
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  width: 100%;
  max-width: 660px;
  perspective: 1000px;

  .showcase-container {
    position: relative;
    width: 100%;
    transition: transform 0.1s ease-out;
    transform: rotateY(calc(var(--mouse-x, 0) * 5deg))
      rotateX(calc(var(--mouse-y, 0) * -5deg));
    transform-style: preserve-3d;

    &:hover {
      .play-button-container {
        visibility: visible;
        opacity: 1;
      }
    }
  }

  .primary-image {
    z-index: 1;
    width: 100%;
    height: auto;
    object-fit: contain;
    filter: drop-shadow(0 10px 20px rgb(0 0 0 / 10%));
    border-radius: 24px;
    box-shadow: 0 25px 50px rgb(0 0 0 / 25%);
    transition: all 0.5s cubic-bezier(0.25, 0.8, 0.25, 1);

    &:hover {
      box-shadow: 0 30px 60px rgb(0 0 0 / 30%);
      transform: scale(1.02);
    }
  }

  .floating-elements {
    position: absolute;
    top: 0;
    left: 0;
    z-index: 2;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }

  .floating-element {
    position: absolute;
    padding: 12px;
    overflow: hidden;
    background: rgb(255 255 255 / 95%);
    backdrop-filter: blur(15px);
    border-radius: 16px;
    box-shadow:
      0 15px 35px rgb(0 0 0 / 15%),
      0 3px 10px rgb(0 0 0 / 10%);
    transition:
      transform 0.3s ease,
      box-shadow 0.3s ease;
    transform-style: preserve-3d;

    &:hover {
      box-shadow: 0 20px 40px rgb(0 0 0 / 20%);
      transform: translateY(-5px) translateZ(20px);
    }

    &::before {
      position: absolute;
      top: 0;
      left: 0;
      z-index: -1;
      width: 100%;
      height: 100%;
      content: "";
      background: linear-gradient(
        135deg,
        rgb(255 255 255 / 40%) 0%,
        rgb(255 255 255 / 0%) 50%
      );
    }
  }

  /* 合作伙伴卡片 */
  .partner-card {
    top: -35px;
    right: -50px;
    z-index: 5;
    display: flex;
    gap: 12px;
    align-items: center;
    padding: 12px 16px;
    pointer-events: auto;
    cursor: pointer;
    transform: rotate(-5deg);
    animation: float-card 8s ease-in-out infinite;

    .partner-logo {
      width: 80px;
      height: auto;
      object-fit: contain;
      border-radius: 8px;
    }

    .partner-info {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .partner-name {
      font-size: 16px;
      font-weight: 700;
      color: #333;
    }

    .partner-badge {
      display: inline-block;
      padding: 3px 8px;
      font-size: 11px;
      font-weight: 600;
      color: white;
      background: linear-gradient(90deg, #00dbde 0%, #1a2980 100%);
      border-radius: 8px;
    }
  }

  /* 设备展示卡片 */
  .device-card {
    right: -50px;
    bottom: -35px;
    z-index: 4;
    display: flex;
    gap: 12px;
    align-items: center;
    padding: 12px 16px;
    transform: rotate(-5deg);
    animation: float-card 8s ease-in-out infinite;

    .device-image {
      width: 80px;
      height: auto;
      object-fit: contain;
      border-radius: 8px;
    }

    .device-info {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .device-name {
      font-size: 16px;
      font-weight: 700;
      color: #333;
    }

    .device-badge {
      display: inline-block;
      padding: 3px 8px;
      font-size: 11px;
      font-weight: 600;
      color: white;
      background: linear-gradient(90deg, #00dbde 0%, #1a2980 100%);
      border-radius: 8px;
    }
  }

  /* 功能亮点卡片 */
  .feature-card {
    top: 40%;
    left: -70px;
    z-index: 3;
    display: flex;
    gap: 12px;
    align-items: center;
    padding: 14px;
    transform: rotate(-3deg);
    animation: float-card 7s ease-in-out infinite 0.5s;

    .feature-icon {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 40px;
      height: 40px;
      overflow: hidden;
      border-radius: 12px;

      .feature-img {
        width: 100%;
        height: 100%;
        object-fit: contain;
      }
    }

    .feature-info {
      display: flex;
      flex-direction: column;
    }

    .feature-title {
      font-size: 16px;
      font-weight: 700;
      color: #333;
    }

    .feature-desc {
      font-size: 12px;
      color: #666;
    }
  }

  /* 播放按钮样式 */
  .play-button-container {
    position: absolute;
    top: 50%;
    left: 50%;
    z-index: 10;
    display: flex;
    flex-direction: column;
    gap: 12px;
    align-items: center;
    cursor: pointer;
    visibility: hidden;
    opacity: 0;
    transition: all 0.3s ease;
    transform: translate(-50%, -50%);

    &:hover {
      transform: translate(-50%, -50%) scale(1.1);

      .play-icon {
        color: rgb(255 255 255 / 100%);
      }
    }
  }

  .play-button {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;

    &::after {
      position: absolute;
      z-index: -1;
      width: 100%;
      height: 100%;
      content: "";
      background: rgb(255 255 255 / 30%);
      border-radius: 50%;
      transition:
        transform 0.5s ease,
        opacity 0.5s ease;
      animation: pulse-ring 2s infinite;
    }

    .play-icon {
      font-size: 48px;
      color: rgb(255 255 255 / 90%);
      filter: drop-shadow(0 2px 5px rgb(0 0 0 / 30%));
      transition: color 0.3s ease;
    }
  }

  .play-label {
    padding: 6px 16px;
    font-size: 14px;
    font-weight: 600;
    color: white;
    text-shadow: 0 1px 2px rgb(0 0 0 / 30%);
    background: rgb(0 0 0 / 60%);
    border-radius: 20px;
    transition: all 0.3s ease;
  }

  /* 装饰元素 */
  .decoration-elements {
    position: absolute;
    top: 0;
    left: 0;
    z-index: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }

  .deco-circle {
    position: absolute;
    border-radius: 50%;
    opacity: 0.1;
  }

  .circle-1 {
    top: -100px;
    right: -100px;
    width: 300px;
    height: 300px;
    background: radial-gradient(
      circle,
      rgb(255 255 255 / 80%) 0%,
      rgb(255 255 255 / 0%) 70%
    );
    animation: pulse-slow 10s infinite;
  }

  .circle-2 {
    bottom: -50px;
    left: -70px;
    width: 200px;
    height: 200px;
    background: radial-gradient(
      circle,
      rgb(255 255 255 / 80%) 0%,
      rgb(255 255 255 / 0%) 70%
    );
    animation: pulse-slow 8s infinite 1s;
  }

  .deco-line {
    position: absolute;
    width: 100%;
    height: 1px;
    background: linear-gradient(
      90deg,
      rgb(255 255 255 / 0%) 0%,
      rgb(255 255 255 / 30%) 50%,
      rgb(255 255 255 / 0%) 100%
    );
    opacity: 0.5;
  }

  .line-1 {
    top: 30%;
    transform: rotate(-30deg);
    animation: line-move 15s infinite linear;
  }

  .line-2 {
    bottom: 40%;
    transform: rotate(20deg);
    animation: line-move 20s infinite linear reverse;
  }
}

@keyframes float-card {
  0%,
  100% {
    transform: translateY(0);
  }

  50% {
    transform: translateY(-15px);
  }
}

@keyframes pulse-ring {
  0% {
    opacity: 0.8;
    transform: scale(0.8);
  }

  70% {
    opacity: 0;
    transform: scale(1.5);
  }

  100% {
    opacity: 0;
    transform: scale(0.8);
  }
}

@keyframes pulse-slow {
  0%,
  100% {
    opacity: 0.1;
    transform: scale(1);
  }

  50% {
    opacity: 0.2;
    transform: scale(1.2);
  }
}

@keyframes line-move {
  0% {
    background-position: -100% 0;
  }

  100% {
    background-position: 200% 0;
  }
}

.scroll-indicator {
  position: absolute;
  bottom: 40px;
  left: 50%;
  z-index: 10;
  display: flex;
  flex-direction: column;
  align-items: center;
  cursor: pointer;
  transform: translateX(-50%);

  .scroll-text {
    margin-bottom: 10px;
    font-size: 14px;
    font-weight: 500;
    color: rgb(255 255 255 / 90%);
    text-shadow: 0 2px 4px rgb(0 0 0 / 30%);
    letter-spacing: 1px;
  }

  .scroll-icon {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    background: rgb(255 255 255 / 20%);
    backdrop-filter: blur(5px);
    border: 1px solid rgb(255 255 255 / 30%);
    border-radius: 50%;
    box-shadow: 0 4px 8px rgb(0 0 0 / 15%);
    transition: all 0.3s ease;
    animation: pulse 2s infinite;

    &:hover {
      background: rgb(255 255 255 / 30%);
      transform: translateY(-3px);
    }

    .scroll-arrow {
      font-size: 18px;
      color: rgb(255 255 255 / 90%);
    }
  }
}

@keyframes pulse {
  0% {
    box-shadow: 0 0 0 0 rgb(255 255 255 / 40%);
  }

  70% {
    box-shadow: 0 0 0 10px rgb(255 255 255 / 0%);
  }

  100% {
    box-shadow: 0 0 0 0 rgb(255 255 255 / 0%);
  }
}

// 移动端适配
@media screen and (width <= 1024px) {
  .hero-content {
    flex-direction: column;
    justify-content: center;
    padding: 120px 30px 60px;
    text-align: center;
  }

  .hero-text {
    margin-bottom: 40px;

    .hero-title {
      font-size: 2.5rem;
    }

    .hero-subtitle {
      font-size: 1.2rem;
    }

    .hero-cta {
      justify-content: center;
    }
  }

  .hero-image {
    width: 100%;
    max-width: 500px;
    margin-bottom: 40px;

    .partner-card {
      top: -25px;
      right: -20px;

      .partner-logo {
        width: 60px;
      }
    }

    .device-card {
      right: -20px;
      bottom: -25px;

      .device-image {
        width: 60px;
      }
    }

    .feature-card {
      left: -30px;
    }
  }

  .scroll-indicator {
    bottom: 20px;
  }
}

@media screen and (width <= 768px) {
  .hero-content {
    padding: 100px 15px 40px;
  }

  .hero-text {
    .hero-title {
      font-size: 2rem;
    }

    .hero-subtitle {
      margin-bottom: 2rem;
      font-size: 1rem;
    }

    .hero-cta {
      flex-direction: column;
      gap: 12px;
    }
  }

  .hero-image {
    width: 100%;
    max-width: 350px;
    margin-bottom: 60px;

    .showcase-container {
      transform: none !important;
    }

    .partner-card {
      top: -15px;
      right: -10px;
      padding: 8px 12px;
      transform: scale(0.8) rotate(-5deg);

      .partner-logo {
        width: 50px;
      }

      .partner-name {
        font-size: 14px;
      }

      .partner-badge {
        font-size: 9px;
      }
    }

    .device-card {
      right: -10px;
      bottom: -15px;
      padding: 8px 12px;
      transform: scale(0.8) rotate(5deg);

      .device-image {
        width: 50px;
      }

      .device-name {
        font-size: 14px;
      }

      .device-badge {
        font-size: 9px;
      }
    }

    .feature-card {
      left: -15px;
      padding: 10px;
      transform: scale(0.8) rotate(-3deg);

      .feature-icon {
        width: 30px;
        height: 30px;
        font-size: 16px;
      }

      .feature-title {
        font-size: 14px;
      }

      .feature-desc {
        font-size: 10px;
      }
    }

    .play-button-container {
      .play-button {
        width: 60px;
        height: 60px;

        .play-icon {
          font-size: 24px;
        }
      }

      .play-label {
        padding: 4px 12px;
        font-size: 12px;
      }
    }
  }

  .scroll-indicator {
    bottom: 15px;

    .scroll-text {
      margin-bottom: 5px;
      font-size: 12px;
    }

    .scroll-icon {
      width: 30px;
      height: 30px;

      .scroll-arrow {
        font-size: 14px;
      }
    }
  }
}

@media screen and (width <= 480px) {
  .hero-image {
    max-width: 280px;

    .primary-image {
      border-radius: 20px;
    }

    .partner-card,
    .device-card,
    .feature-card {
      transform: scale(0.7);
    }

    .partner-card {
      top: -10px;
      right: -5px;
    }

    .device-card {
      right: -5px;
      bottom: -10px;
    }

    .play-button-container {
      .play-button {
        width: 50px;
        height: 50px;

        .play-icon {
          font-size: 20px;
        }
      }
    }
  }
}
</style>
