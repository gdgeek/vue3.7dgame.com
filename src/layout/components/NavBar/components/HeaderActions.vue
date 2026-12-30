<template>
  <div class="header-actions">
    <!-- Icon button group -->
    <div class="actions-group" :class="{ 'studio-actions': isDshStudio }">
      <button
        type="button"
        class="icon-btn"
        @click="toggleFullscreen"
        :title="t('ui.fullscreen')"
        :aria-label="t('ui.fullscreen')"
        :aria-pressed="isFullscreen"
      >
        <ThemeIcon :name="isFullscreen ? 'compress' : 'expand'"></ThemeIcon>
      </button>

      <!-- 主题切换下拉菜单 -->
      <el-dropdown
        v-if="!isDshStudio"
        @command="handleThemeChange"
        trigger="click"
        :persistent="false"
        class="theme-dropdown"
      >
        <button
          type="button"
          class="icon-btn"
          :title="t('ui.switchTheme')"
          :aria-label="t('ui.switchTheme')"
        >
          <ThemeIcon name="palette"></ThemeIcon>
        </button>
        <template #dropdown>
          <el-dropdown-menu class="theme-menu">
            <el-dropdown-item
              v-for="theme in availableThemes"
              :key="theme.name"
              :command="theme.name"
              :class="{ 'is-active': currentThemeName === theme.name }"
              v-bind="{ 'aria-current': currentThemeName === theme.name }"
            >
              <div class="theme-item">
                <ThemeMenuPreview :name="theme.name"></ThemeMenuPreview>
                <div class="theme-info">
                  <span class="theme-name">{{ theme.displayName }}</span>
                  <span class="theme-desc">{{ theme.description }}</span>
                </div>
                <span
                  v-if="currentThemeName === theme.name"
                  class="theme-check"
                >
                  <font-awesome-icon
                    :icon="['fas', 'check']"
                  ></font-awesome-icon>
                </span>
              </div>
            </el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>

      <el-dropdown
        v-if="!isDshStudio"
        @command="handleLanguageChange"
        trigger="click"
        :persistent="false"
        class="language-dropdown"
      >
        <button
          type="button"
          class="icon-btn"
          :title="t('ui.language')"
          :aria-label="t('ui.language')"
        >
          <font-awesome-icon :icon="['fas', 'language']"></font-awesome-icon>
        </button>
        <template #dropdown>
          <el-dropdown-menu class="language-menu">
            <el-dropdown-item
              v-for="lang in languages"
              :key="lang.value"
              :command="lang.value"
              :class="{ 'is-active': currentLocale === lang.value }"
              v-bind="{ 'aria-current': currentLocale === lang.value }"
            >
              <div class="language-item">
                <span class="language-name" :lang="lang.value">{{
                  lang.label
                }}</span>
                <span
                  v-if="currentLocale === lang.value"
                  class="language-check"
                >
                  <font-awesome-icon
                    :icon="['fas', 'check']"
                  ></font-awesome-icon>
                </span>
              </div>
            </el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
    </div>

    <el-dropdown
      v-if="!isDshStudio"
      class="compact-actions-dropdown"
      trigger="click"
      :persistent="false"
      @command="handleCompactCommand"
    >
      <button
        type="button"
        class="icon-btn compact-actions-trigger"
        :title="t('ui.moreActions')"
        :aria-label="t('ui.moreActions')"
      >
        <font-awesome-icon :icon="['fas', 'ellipsis']"></font-awesome-icon>
      </button>
      <template #dropdown>
        <el-dropdown-menu class="compact-actions-menu">
          <el-dropdown-item command="fullscreen">
            <ThemeIcon
              class="compact-menu-icon"
              :name="isFullscreen ? 'compress' : 'expand'"
            ></ThemeIcon>
            {{ t("ui.fullscreen") }}
          </el-dropdown-item>

          <el-dropdown-item class="compact-menu-heading" disabled divided>
            {{ t("ui.switchTheme") }}
          </el-dropdown-item>
          <el-dropdown-item
            v-for="theme in availableThemes"
            :key="`compact-theme-${theme.name}`"
            :command="`theme:${theme.name}`"
            :class="{ 'is-active': currentThemeName === theme.name }"
            v-bind="{ 'aria-current': currentThemeName === theme.name }"
          >
            <ThemeMenuPreview
              v-if="currentThemeName !== 'standard'"
              :name="theme.name"
            ></ThemeMenuPreview>
            <span class="compact-menu-label">{{ theme.displayName }}</span>
            <font-awesome-icon
              v-if="currentThemeName === theme.name"
              class="compact-menu-check"
              :icon="['fas', 'check']"
            ></font-awesome-icon>
          </el-dropdown-item>

          <el-dropdown-item class="compact-menu-heading" disabled divided>
            {{ t("ui.language") }}
          </el-dropdown-item>
          <el-dropdown-item
            v-for="lang in languages"
            :key="`compact-language-${lang.value}`"
            :command="`language:${lang.value}`"
            :class="{ 'is-active': currentLocale === lang.value }"
            v-bind="{ 'aria-current': currentLocale === lang.value }"
          >
            <span class="compact-menu-label" :lang="lang.value">{{
              lang.label
            }}</span>
            <font-awesome-icon
              v-if="currentLocale === lang.value"
              class="compact-menu-check"
              :icon="['fas', 'check']"
            ></font-awesome-icon>
          </el-dropdown-item>
        </el-dropdown-menu>
      </template>
    </el-dropdown>
  </div>
</template>

<script setup lang="ts">
import { isDshStudio } from "@/utils/dshStudio";
import ThemeIcon from "@/components/ThemeIcon.vue";
import ThemeMenuPreview from "./ThemeMenuPreview.vue";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useTheme } from "@/composables/useTheme";
import { useFullscreen } from "@vueuse/core";

const { locale, t } = useI18n();
const { availableThemes, currentThemeName, setTheme } = useTheme();
const { isFullscreen, toggle: toggleFullscreen } = useFullscreen();

const currentLocale = computed(() => locale.value);

const languages = [
  { value: "en-US", label: "English" },
  { value: "zh-CN", label: "简体中文" },
  { value: "zh-TW", label: "繁體中文" },
  { value: "ja-JP", label: "日本語" },
  { value: "th-TH", label: "ภาษาไทย" },
];

const handleThemeChange = (themeName: string) => {
  setTheme(themeName);
};

const handleLanguageChange = async (lang: string) => {
  const { loadLanguageAsync } = await import("@/lang");
  await loadLanguageAsync(lang);
};

const handleCompactCommand = async (command: string) => {
  if (command === "fullscreen") {
    await toggleFullscreen();
    return;
  }

  const [kind, value] = command.split(":", 2);
  if (!value) return;

  if (kind === "theme") {
    handleThemeChange(value);
    return;
  }

  if (kind === "language") {
    await handleLanguageChange(value);
  }
};
</script>

<style lang="scss" scoped>
.header-actions {
  display: flex;
  align-items: center;
}

.actions-group {
  display: flex;
  gap: 4px;
  align-items: center;
  padding-right: 16px;
  border-right: 1px solid var(--ar-divider);
}

.compact-actions-dropdown {
  display: none;
}

.compact-actions-trigger {
  min-width: 40px;
  min-height: 40px;
}

:global(.compact-actions-menu) {
  min-width: 220px;
}

// 下拉框由 Element Plus 挂到 body。小屏和低窗口也应能选到最后一项。
:global(.el-dropdown-menu.compact-actions-menu),
:global(.el-dropdown-menu.language-menu),
:global(.el-dropdown-menu.theme-menu) {
  max-width: calc(100vw - 24px);
  max-height: calc(100dvh - 96px);
  overflow-y: auto !important;
  overscroll-behavior: contain;
}

:global(.compact-actions-menu .el-dropdown-menu__item) {
  gap: 10px;
}

:global(.compact-actions-menu .compact-menu-heading) {
  font-size: 12px;
  font-weight: 700;
  color: var(--text-muted, #64748b);
  cursor: default;
}

.compact-menu-icon {
  width: 16px;
}

.compact-menu-label {
  flex: 1;
}

.compact-menu-check {
  margin-left: auto;
  color: var(--primary-color);
}

// Use the viewport here so an expanded sidebar does not make a wide screen
// look like a compact device. Other navbar content can still respond to the
// space available inside app-navbar.
@media (width <= 1280px) {
  .actions-group:not(.studio-actions) {
    display: none;
  }

  .compact-actions-dropdown {
    display: inline-flex;
  }
}

// 主题下拉菜单
.theme-dropdown {
  :deep(.el-dropdown-menu) {
    min-width: 280px;
    padding: 8px;
    background: var(--bg-card);
    border: 1px solid var(--border-color);
    border-radius: 16px;
    box-shadow: 0 8px 32px rgb(0 0 0 / 15%);
  }

  :deep(.el-dropdown-menu__item) {
    padding: 0;
    margin-bottom: 6px;
    border-radius: 12px;
    transition: all 0.2s ease;

    &:last-child {
      margin-bottom: 0;
    }

    &:hover {
      background-color: var(--bg-hover);
    }

    &.is-active {
      background-color: var(--primary-light);

      .theme-name {
        color: var(--primary-color);
      }
    }
  }
}

.theme-item {
  display: flex;
  gap: 12px;
  align-items: center;
  width: 100%;
  padding: 10px 12px;
}

.theme-info {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.theme-name {
  font-size: 14px;
  font-weight: 500;
  color: var(--text-primary);
}

.theme-desc {
  overflow: hidden;
  font-size: 12px;
  color: var(--text-muted);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.theme-check {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  color: var(--primary-color);

  .svg-inline--fa {
    font-size: 14px;
  }
}

// 语言下拉菜单
.language-dropdown {
  :deep(.el-dropdown-menu) {
    min-width: 200px;
    padding: 8px;
    background: var(--bg-card);
    border: 1px solid var(--border-color);
    border-radius: 12px;
    box-shadow: 0 8px 24px rgb(0 0 0 / 12%);
  }

  :deep(.el-dropdown-menu__item) {
    padding: 0;
    margin-bottom: 4px;
    border-radius: 8px;
    transition: all 0.2s ease;

    &:last-child {
      margin-bottom: 0;
    }

    &:hover {
      background-color: var(--bg-hover);
    }

    &.is-active {
      background-color: var(--primary-light);

      .language-item {
        color: var(--primary-color);
      }
    }
  }
}

.language-item {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding: 10px 14px;
  color: var(--text-primary);
  transition: color 0.2s ease;
}

.language-name {
  flex: 1;
  font-size: 14px;
  font-weight: 500;
}

.language-check {
  display: flex;
  align-items: center;
  color: var(--primary-color);

  .svg-inline--fa {
    font-size: 14px;
  }
}
</style>
