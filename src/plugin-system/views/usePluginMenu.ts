import { computed, onScopeDispose, ref, watch } from "vue";
import type { usePluginSystemStore } from "@/store/modules/plugin-system";

const AUTO_RETRY_DELAY = 2_000;
const SHOW_PROGRESS_AFTER = 200;

// The sidebar can mount before the user profile and can be recreated on
// navigation. The store owns the requests, this view owns only its retry timer.
export function usePluginMenu(store: ReturnType<typeof usePluginSystemStore>) {
  const incomplete = computed(
    () => store.incompleteConfig || store.accessDegraded
  );
  const recovering = ref(false);
  const progress = ref<"catalog" | "access">();
  const loading = computed(() => {
    if (incomplete.value || recovering.value) return undefined;
    if (store.catalogLoading || store.confirmingOrganizations) return "catalog";
    return Object.values(store.currentTokenPluginAccessStates).includes(
      "loading"
    )
      ? "access"
      : undefined;
  });
  watch(
    loading,
    (phase, _, onCleanup) => {
      if (!phase || progress.value) {
        progress.value = phase;
        return;
      }
      // Avoid flashing a temporary row on healthy, fast connections.
      const delay = setTimeout(() => {
        progress.value = phase;
      }, SHOW_PROGRESS_AFTER);
      onCleanup(() => clearTimeout(delay));
    },
    { immediate: true }
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  let attemptedRevision: number | undefined;

  async function verifyUnresolved() {
    if (disposed) return;
    if (
      store.configuredEnabledPlugins.some(
        (p) =>
          (store.currentTokenPluginAccessStates[p.pluginId] ?? "unknown") ===
          "unknown"
      )
    )
      await store.ensureAllEnabledPluginAccess();
  }

  async function ensurePluginMenuAccess() {
    await store.init();
    await verifyUnresolved();
  }

  // The first local tools can be verified while the organization catalog
  // is still in flight. The final snapshot reuses this session verdict.
  watch(
    () => store.localCatalogOnly,
    (available) => {
      if (available) void verifyUnresolved();
    },
    { immediate: true }
  );

  async function retryMenu() {
    if (disposed || recovering.value || !incomplete.value) return;
    clearTimeout(timer);
    recovering.value = true;
    attemptedRevision = store.accessRevision;
    try {
      await store.recoverPlugins();
    } finally {
      recovering.value = false;
      scheduleRecovery();
    }
  }

  function scheduleRecovery() {
    clearTimeout(timer);
    // A check can temporarily change degraded → loading → degraded.
    // Wait for it to finish before deciding whether to retry a new session.
    if (disposed || recovering.value) return;
    if (!incomplete.value) attemptedRevision = undefined;
    else if (attemptedRevision !== store.accessRevision)
      timer = setTimeout(retryMenu, AUTO_RETRY_DELAY);
  }

  watch(
    () => store.accessRevision,
    () => {
      void ensurePluginMenuAccess();
    },
    { immediate: true }
  );
  watch([incomplete, () => store.accessRevision], scheduleRecovery, {
    immediate: true,
  });
  window.addEventListener("online", retryMenu);
  onScopeDispose(() => {
    disposed = true;
    clearTimeout(timer);
    window.removeEventListener("online", retryMenu);
  });
  return {
    ensurePluginMenuAccess,
    retryMenu,
    incomplete,
    recovering,
    progress,
  };
}
