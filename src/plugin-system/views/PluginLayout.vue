<script setup lang="ts">
import { computed } from "vue";
import { usePluginRoute } from "./usePluginRoute";
import { Warning } from "@element-plus/icons-vue";
import { ElSkeletonItem } from "element-plus";
import CollectionSkeleton from "@/components/StandardPage/CollectionSkeleton.vue";
import { PHOTOTYPE_PLUGIN_ID } from "@/plugin-system/utils/phototype";

const {
  pluginId,
  containerRef,
  onFrameLoad,
  phase,
  rootRequired,
  loading,
  retryable,
  retry,
} = usePluginRoute();

const isPrefab = computed(() => pluginId.value === PHOTOTYPE_PLUGIN_ID);
</script>

<template>
  <div class="plugin-page" :aria-busy="loading">
    <div
      ref="containerRef"
      @load.capture="onFrameLoad"
      class="plugin-page__iframe"
      :class="{ 'content-reveal': phase === 'ready' }"
      :inert="phase !== 'ready' ? true : undefined"
      :aria-hidden="phase !== 'ready'"
    ></div>
    <div
      v-if="loading"
      class="plugin-page__loading"
      :class="{ 'is-prefab': isPrefab }"
      role="status"
    >
      <div class="plugin-loading-heading">
        <div>
          <span v-if="isPrefab" class="workspace-skeleton" aria-hidden="true">
            <ElSkeletonItem variant="h3"></ElSkeletonItem>
          </span>
          <p>{{ $t("tools." + phase) }}</p>
        </div>
        <span class="workspace-skeleton" aria-hidden="true">
          <ElSkeletonItem variant="button"></ElSkeletonItem>
        </span>
      </div>
      <div
        v-if="isPrefab"
        class="prefab-controls workspace-skeleton"
        aria-hidden="true"
      >
        <ElSkeletonItem variant="rect"></ElSkeletonItem>
        <ElSkeletonItem variant="button"></ElSkeletonItem>
        <ElSkeletonItem variant="button"></ElSkeletonItem>
        <ElSkeletonItem class="selection-line"></ElSkeletonItem>
      </div>
      <div
        v-else-if="pluginId === 'ai-3d-generator-v3'"
        class="generator-placeholder workspace-skeleton"
        aria-hidden="true"
      >
        <ElSkeletonItem></ElSkeletonItem>
        <ElSkeletonItem variant="rect"></ElSkeletonItem>
        <ElSkeletonItem variant="button"></ElSkeletonItem>
      </div>
      <CollectionSkeleton
        :mode="isPrefab ? 'grid' : 'table'"
        :card-width="232"
      ></CollectionSkeleton>
    </div>
    <div
      v-else-if="phase === 'select'"
      class="plugin-page__status"
      role="status"
    >
      <p>{{ $t("tools.select") }}</p>
    </div>
    <div
      v-else-if="phase !== 'ready'"
      class="plugin-page__status plugin-page__error content-reveal"
      role="alert"
    >
      <span aria-hidden="true" class="plugin-page__indicator"
        ><Warning></Warning
      ></span>
      <h2>{{ $t("tools." + phase) }}</h2>
      <p
        v-if="
          phase === 'partial' ||
          phase === 'timeout' ||
          phase === 'unavailable' ||
          phase === 'forbidden'
        "
      >
        {{
          $t(
            phase === "forbidden" && rootRequired
              ? "tools.rootOnly"
              : "tools." + phase + "Hint"
          )
        }}
      </p>
      <el-button v-if="retryable" type="primary" @click="retry">{{
        $t("tools.retry")
      }}</el-button>
    </div>
  </div>
</template>

<style scoped>
.plugin-page {
  container: plugin-surface / inline-size;
  position: relative;
  width: 100%;
  height: calc(100vh - var(--app-navbar-height, 60px));
  height: calc(100dvh - var(--app-navbar-height, 60px));
  overflow: hidden;
  background: var(--bg-card, var(--el-bg-color));
}

.plugin-page__iframe,
.plugin-page__loading,
.plugin-page__status {
  position: absolute;
  inset: 0;
}

.plugin-page__iframe[inert] {
  visibility: hidden;
}

.plugin-page__status {
  display: flex;
  flex-direction: column;
  gap: 12px;
  align-items: center;
  justify-content: center;
  padding: 24px;
  overflow: auto;
  color: var(--text-secondary, var(--el-text-color-regular));
  text-align: center;
}

.plugin-page__status h2 {
  margin: 0;
  font-size: 17px;
  font-weight: 600;
  color: var(--text-primary, var(--el-text-color-primary));
}

.plugin-page__status p {
  max-width: 32em;
  margin: 0;
  line-height: 1.6;
}

.plugin-page__status .el-button {
  margin-top: 6px;
}

.plugin-page__indicator {
  width: 26px;
  height: 26px;
}

.plugin-page__loading {
  padding: clamp(16px, 2vw, 28px);
  overflow: hidden;
  pointer-events: none;
}

.plugin-loading-heading {
  display: flex;
  gap: 16px;
  align-items: center;
  justify-content: space-between;
  min-height: 36px;
  margin-bottom: 20px;
}

.plugin-loading-heading p {
  margin: 0;
  font-size: 14px;
  line-height: 1.5;
  color: var(--text-secondary, var(--el-text-color-regular));
}

.plugin-loading-heading .el-skeleton__button {
  width: clamp(64px, 10vw, 96px);
  height: 32px;
  border-radius: var(--radius-md, 8px);
}

/* The prefab iframe uses a 232px minimum tile and a landscape preview. */
.plugin-page__loading.is-prefab {
  --placeholder-cover-ratio: 16 / 10;
  --placeholder-caption-height: 121px;

  max-width: 1440px;
  padding: clamp(16px, 3cqi, 32px);
  margin-inline: auto;
}

.is-prefab .plugin-loading-heading {
  min-height: 54px;
  margin-bottom: 22px;
}

.plugin-loading-heading .el-skeleton__h3 {
  width: 110px;
  height: 20px;
  margin-bottom: 9px;
}

.is-prefab .el-skeleton__button {
  width: min(34cqi, 122px);
}

.prefab-controls {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 174px 116px;
  gap: 24px 10px;
  margin-bottom: 24px;
}

.prefab-controls .el-skeleton__item {
  width: 100%;
  max-width: 436px;
  height: 32px;
  background: var(--skeleton-soft);
}

.prefab-controls .selection-line {
  grid-column: 1 / -1;
  width: 86px;
  height: 12px;
  background: var(--el-skeleton-color);
}

@container plugin-surface (width <= 580px) {
  .is-prefab .plugin-loading-heading {
    flex-wrap: wrap;
    min-height: 50px;
    margin-bottom: 16px;
  }

  .is-prefab .plugin-loading-heading > div {
    width: min(100%, 208px);
  }

  .is-prefab .plugin-loading-heading .el-skeleton__h3 {
    height: 18px;
  }

  .is-prefab .plugin-loading-heading .el-skeleton__button {
    width: 122px;
  }

  .prefab-controls {
    grid-template-columns: minmax(0, 1fr) auto;
    row-gap: 10px;
  }

  .prefab-controls .el-skeleton__rect {
    grid-column: 1 / -1;
    max-width: none;
  }

  .prefab-controls .el-skeleton__button:nth-child(3) {
    width: 116px;
  }

  .prefab-controls .selection-line {
    margin-top: 14px;
  }
}

@container plugin-surface (width <= 380px) {
  .prefab-controls {
    grid-template-columns: 1fr;
  }
}

.generator-placeholder {
  display: grid;
  gap: 20px;
  padding: 24px;
  margin-bottom: 24px;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
}

.generator-placeholder .el-skeleton__text {
  width: 32%;
}

.generator-placeholder .el-skeleton__rect {
  height: min(22dvh, 180px);
  background: var(--skeleton-soft);
}
</style>
<style lang="scss">
.main-container:has(.plugin-page) > footer {
  display: none !important;
}
</style>
