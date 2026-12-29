<script setup lang="ts">
import { usePluginRoute } from "./usePluginRoute";
import { Loading, Warning } from "@element-plus/icons-vue";

const {
  containerRef,
  onFrameLoad,
  phase,
  rootRequired,
  loading,
  retryable,
  retry,
} = usePluginRoute();
</script>

<template>
  <div class="plugin-page" :aria-busy="loading">
    <div
      ref="containerRef"
      @load.capture="onFrameLoad"
      class="plugin-page__iframe"
      :inert="phase !== 'ready' ? true : undefined"
      :aria-hidden="phase !== 'ready'"
    ></div>
    <div
      v-if="loading"
      class="plugin-page__status plugin-page__loading"
      role="status"
    >
      <span aria-hidden="true" class="plugin-page__indicator"
        ><Loading></Loading
      ></span>
      <p>{{ $t("tools." + phase) }}</p>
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
      class="plugin-page__status plugin-page__error"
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
  position: relative;
  width: 100%;
  height: calc(100vh - var(--app-navbar-height, 60px));
  height: calc(100dvh - var(--app-navbar-height, 60px));
  overflow: hidden;
  background: var(--bg-card, var(--el-bg-color));
}

.plugin-page__iframe,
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

@media (prefers-reduced-motion: no-preference) {
  .plugin-page__loading .plugin-page__indicator {
    animation: plugin-spin 1.1s linear infinite;
  }
}

@keyframes plugin-spin {
  to {
    transform: rotate(1turn);
  }
}
</style>
<style lang="scss">
.main-container:has(.plugin-page) > footer {
  display: none !important;
}
</style>
