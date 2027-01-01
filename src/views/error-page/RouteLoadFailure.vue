<template>
  <main class="route-load-failure" :aria-busy="pending" role="status">
    <p>{{ $t(pending ? "tools.loading" : "common.routeLoadFailed") }}</p>
    <button v-if="!pending" type="button" @click="reload">
      {{ $t("tools.retry") }}
    </button>
  </main>
</template>

<script setup lang="ts">
defineProps<{ pending: boolean }>();

// A new document also clears Vite's preload cache and obtains the current
// asset hashes. Keep the address and the session, never replay the sign-in.
function reload() {
  window.location.reload();
}
</script>

<style scoped>
.route-load-failure {
  display: grid;
  place-content: center;
  min-height: 65dvh;
  padding: 24px;
  color: var(--text-primary, inherit);
  text-align: center;
}

button {
  justify-self: center;
  min-height: 36px;
  padding: 6px 22px;
  margin-top: 16px;
  font: inherit;
  color: var(--el-bg-color, white);
  cursor: pointer;
  background: var(--el-text-color-primary, #222);
  border: 0;
  border-radius: 8px;
}
</style>
