import { defineComponent, h, ref, shallowRef, type Component } from "vue";
import { onBeforeRouteUpdate } from "vue-router";
import RouteLoadFailure from "@/views/error-page/RouteLoadFailure.vue";
import { retryFailedStyles } from "@/utils/styleRecovery";

const networkFailure =
  /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed/i;
const styleFailure = /unable to preload css/i;

type RouteModule = { default: Component };

// Vue Router caches the resolved component even after a failed navigation.
// Keep this boundary only on the failure path. A different tool must be
// able to retry the shared layout without reloading the signed-in shell.
function recoverableView(load: () => Promise<RouteModule>) {
  const restored = shallowRef<Component>();
  const pending = ref(false);
  let shown = false;
  async function recover() {
    if (restored.value || pending.value) return;
    pending.value = true;
    try {
      await retryFailedStyles();
      restored.value = (await load()).default;
    } catch {
      // Keep the explicit reload for persistent failures or obsolete hashes.
    } finally {
      pending.value = false;
    }
  }
  return defineComponent({
    name: "RecoverableRoute",
    setup() {
      if (shown) void recover();
      shown = true;
      onBeforeRouteUpdate(() => {
        void recover();
      });
      return () =>
        restored.value
          ? h(restored.value)
          : h(RouteLoadFailure, { pending: pending.value });
    },
  });
}

async function importWithRetry<T extends RouteModule>(load: () => Promise<T>) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await load();
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      // Stylesheets already had their one retry on the original link.
      if (styleFailure.test(error.message)) return recoverableView(load);
      if (!networkFailure.test(error.message)) throw error;
      if (attempt > 0) return recoverableView(load);
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }
}

/** Share the whole preload, including CSS, between overlapping navigations.
 * Vite alone only deduplicates the request, not the wait for its result.
 * Vue Router still decides which navigation may commit. */
export function routeImport<T extends RouteModule>(load: () => Promise<T>) {
  let pending: ReturnType<typeof importWithRetry<T>> | undefined;
  return () => {
    pending ??= importWithRetry(load).finally(() => {
      pending = undefined;
    });
    return pending;
  };
}
