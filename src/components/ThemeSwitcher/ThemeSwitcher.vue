<template>
  <div class="theme-switcher">
    <!-- 风格主题选择 -->
    <div class="theme-section">
      <div class="section-header">
        <font-awesome-icon :icon="['fas', 'palette']"></font-awesome-icon>
        <span class="section-title">界面风格</span>
      </div>
      <div class="theme-list">
        <button
          v-for="theme in availableThemes"
          :key="theme.name"
          type="button"
          :aria-pressed="currentThemeName === theme.name"
          class="theme-card"
          :class="{ active: currentThemeName === theme.name }"
          @click="setTheme(theme.name)"
        >
          <img
            v-if="theme.name !== 'standard'"
            class="theme-preview"
            :src="`/media/themes/${theme.name}-small.webp`"
            alt=""
          />
          <div v-else class="theme-preview standard">
            <div class="preview-sidebar"></div>
            <div class="preview-content">
              <div class="preview-header"></div>
              <div class="preview-cards">
                <div class="preview-card"></div>
                <div class="preview-card"></div>
              </div>
            </div>
          </div>
          <div class="theme-info">
            <span class="theme-name">{{ theme.displayName }}</span>
            <span class="theme-desc">{{ theme.description }}</span>
          </div>
          <font-awesome-icon
            v-if="currentThemeName === theme.name"
            :icon="['fas', 'circle-check']"
            class="check-icon"
          ></font-awesome-icon>
        </button>
      </div>
    </div>

    <!-- 日间模式主题色选择 -->
    <div v-if="currentThemeName === 'modern-blue'" class="theme-section">
      <div class="section-header">
        <font-awesome-icon :icon="['fas', 'eye-dropper']"></font-awesome-icon>
        <span class="section-title">主题色</span>
      </div>
      <div class="color-picker-section">
        <div class="preset-colors">
          <button
            v-for="preset in presetPrimaryColors"
            :key="preset.color"
            class="color-btn"
            :class="{ active: currentPrimaryColor === preset.color }"
            :style="{ '--preset-color': preset.color }"
            type="button"
            :aria-pressed="currentPrimaryColor === preset.color"
            :aria-label="preset.name"
            :title="preset.name"
            @click="handleColorSelect(preset.color)"
          >
            <font-awesome-icon
              v-if="currentPrimaryColor === preset.color"
              :icon="['fas', 'check']"
              class="color-check"
            ></font-awesome-icon>
          </button>
        </div>
        <div class="custom-color-row">
          <label class="custom-color-label">
            <font-awesome-icon
              :icon="['fas', 'pen-to-square']"
            ></font-awesome-icon>
            <span>自定义</span>
            <input
              type="color"
              :value="currentPrimaryColor"
              class="color-input"
              @input="handleCustomColor"
            />
          </label>
          <button
            v-if="customPrimaryColor"
            class="reset-btn"
            @click="handleResetColor"
          >
            <font-awesome-icon
              :icon="['fas', 'arrows-rotate']"
            ></font-awesome-icon>
            <span>重置</span>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { defaultTheme } from "@/styles/themes";
import { useTheme } from "@/composables/useTheme";

const {
  availableThemes,
  currentThemeName,
  setTheme,
  presetPrimaryColors,
  setCustomPrimaryColor,
  getCustomPrimaryColor,
} = useTheme();

// 当前主题色
const customPrimaryColor = computed(() => getCustomPrimaryColor());
const currentPrimaryColor = computed(
  () => customPrimaryColor.value || defaultTheme.colors.primary
);

// 选择预设颜色
function handleColorSelect(color: string) {
  if (color === defaultTheme.colors.primary) {
    setCustomPrimaryColor(null);
  } else {
    setCustomPrimaryColor(color);
  }
}

// 自定义颜色
function handleCustomColor(e: Event) {
  const color = (e.target as HTMLInputElement).value;
  setCustomPrimaryColor(color);
}

// 重置为默认
function handleResetColor() {
  setCustomPrimaryColor(null);
}
</script>

<style lang="scss" scoped>
.theme-switcher {
  display: flex;
  flex-direction: column;
  gap: 28px;
}

.section-header {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-bottom: 16px;

  .svg-inline--fa {
    font-size: 20px;
    color: var(--primary-color, #00baff);
  }

  .section-title {
    font-size: 15px;
    font-weight: 600;
    color: var(--text-primary, #1e293b);
  }
}

// 风格主题
.theme-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.theme-card {
  display: flex;
  gap: 16px;
  align-items: center;
  padding: 12px;
  text-align: left;
  cursor: pointer;
  background: var(--bg-card, #fff);
  border: 2px solid var(--border-color, #e2e8f0);
  border-radius: var(--radius-md, 16px);
  transition: all 0.2s;

  &:hover {
    border-color: var(--border-color-hover, #94a3b8);
  }

  &.active {
    background: var(--primary-light, rgb(0 186 255 / 5%));
    border-color: var(--primary-color, #00baff);
  }
}

.theme-preview {
  position: relative;
  display: flex;
  flex-shrink: 0;
  width: 80px;
  height: 56px;
  overflow: hidden;
  object-fit: cover;
  object-position: 73% center;
  border: 1px solid rgb(0 0 0 / 10%);
  border-radius: 8px;

  .preview-sidebar {
    width: 16px;
    background: #1e293b;
  }

  .preview-content {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 3px;
    padding: 4px;
    background: #f0f4f8;
  }

  .preview-header {
    height: 8px;
    background: #fff;
    border-radius: 2px;
  }

  .preview-cards {
    display: flex;
    flex: 1;
    gap: 3px;
  }

  .preview-card {
    flex: 1;
    background: #fff;
    border: 1px solid #e2e8f0;
    border-radius: 4px;
  }

  &.standard {
    border-color: #ddd;

    .preview-sidebar {
      background: #f8f8f8;
      border-right: 1px solid #e5e5e5;
    }

    .preview-content {
      background: #fff;
    }

    .preview-header {
      width: 50%;
      height: 5px;
      margin-block: 3px;
      background: #202020;
    }

    .preview-card {
      border-color: #ddd;
    }
  }
}

.theme-info {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.theme-name {
  font-size: 15px;
  font-weight: 600;
  color: var(--text-primary, #1e293b);
}

.theme-desc {
  overflow: hidden;
  font-size: 13px;
  color: var(--text-muted, #94a3b8);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.check-icon {
  flex-shrink: 0;
  font-size: 24px;
  color: var(--primary-color, #00baff);
}

// 响应式
@media (width <= 640px) {
  .theme-desc {
    display: none;
  }

  .theme-preview {
    width: 60px;
    height: 42px;
  }
}

// 主题色选择器
.color-picker-section {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.preset-colors {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.color-btn {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  cursor: pointer;
  background: var(--preset-color);
  border: 2px solid transparent;
  border-radius: 50%;
  transition: all 0.2s;

  &:hover {
    box-shadow: 0 4px 12px rgb(0 0 0 / 15%);
    transform: scale(1.1);
  }

  &.active {
    border-color: var(--text-primary, #1e293b);
    box-shadow:
      0 0 0 2px var(--bg-card, #fff),
      0 0 0 4px var(--preset-color);
  }

  .color-check {
    font-size: 18px;
    color: #fff;
    text-shadow: 0 1px 2px rgb(0 0 0 / 30%);
  }
}

.custom-color-row {
  display: flex;
  gap: 12px;
  align-items: center;
}

.custom-color-label {
  display: flex;
  gap: 6px;
  align-items: center;
  padding: 8px 14px;
  font-size: 13px;
  color: var(--text-secondary, #64748b);
  cursor: pointer;
  background: var(--bg-hover, #f8fafc);
  border: 1px solid var(--border-color, #e2e8f0);
  border-radius: var(--radius-full, 9999px);
  transition: all 0.2s;

  &:hover {
    color: var(--text-primary, #1e293b);
    border-color: var(--border-color-hover, #94a3b8);
  }

  .svg-inline--fa {
    font-size: 16px;
  }

  .color-input {
    width: 24px;
    height: 24px;
    padding: 0;
    cursor: pointer;
    background: transparent;
    border: none;
    border-radius: 50%;

    &::-webkit-color-swatch-wrapper {
      padding: 0;
    }

    &::-webkit-color-swatch {
      border: 1px solid var(--border-color, #e2e8f0);
      border-radius: 50%;
    }
  }
}

.reset-btn {
  display: flex;
  gap: 4px;
  align-items: center;
  padding: 8px 14px;
  font-size: 13px;
  color: var(--text-muted, #94a3b8);
  cursor: pointer;
  background: transparent;
  border: 1px solid var(--border-color, #e2e8f0);
  border-radius: var(--radius-full, 9999px);
  transition: all 0.2s;

  &:hover {
    color: var(--danger-color, #ef4444);
    background: var(--danger-light, rgb(239 68 68 / 10%));
    border-color: var(--danger-color, #ef4444);
  }

  .svg-inline--fa {
    font-size: 16px;
  }
}
</style>
