import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from "vue";
import { useRoute, useRouter } from "vue-router";
import { usePluginSystemStore } from "@/store/modules/plugin-system";
import { useAppStoreHook } from "@/store/modules/app";
import { useTheme } from "@/composables/useTheme";
import { pluginSystem } from "@/plugin-system";
import { PHOTOTYPE_PLUGIN_ID } from "@/plugin-system/utils/phototype";
import { normalizePluginUrlQuery } from "@/plugin-system/utils/pluginUrl";
import { resolvePluginHostAction } from "./pluginHostActions";
import type { PluginMessage } from "@/plugin-system/types";

type Phase =
  | "select"
  | "catalog"
  | "access"
  | "connecting"
  | "ready"
  | "partial"
  | "unavailable"
  | "degraded"
  | "forbidden"
  | "failed"
  | "timeout";

// A redirect loop inside a plugin must not keep recreating its iframe.
const RECONNECT_COOLDOWN = 10_000;

export function usePluginRoute() {
  const route = useRoute();
  const router = useRouter();
  const store = usePluginSystemStore();
  const app = useAppStoreHook();
  const { currentThemeName } = useTheme();
  const containerRef = ref<HTMLDivElement>();
  const pluginId = computed(() =>
    typeof route.params.pluginId === "string"
      ? route.params.pluginId
      : undefined
  );
  const pluginUrl = computed(
    () => normalizePluginUrlQuery(route.query.pluginUrl) ?? undefined
  );
  const phase = ref<Phase>("select");
  const rootRequired = ref(false);
  const accessStatus = computed(() =>
    pluginId.value
      ? store.currentTokenPluginAccessStates[pluginId.value]
      : undefined
  );
  // A connected frame may contain a draft. Keep its document during a
  // credential refresh but only expose it while access is confirmed.
  const displayPhase = computed<Phase>(() => {
    // A successful recovery may confirm an absence without changing the
    // binding (undefined → undefined). Follow the catalog's live status.
    if (phase.value === "partial" || phase.value === "unavailable") {
      if (store.catalogLoading || store.confirmingOrganizations)
        return "catalog";
      return store.incompleteConfig ? "partial" : "unavailable";
    }
    if (phase.value !== "ready" && phase.value !== "connecting")
      return phase.value;
    if (accessStatus.value === "visible") return phase.value;
    return accessStatus.value === "degraded" ? "degraded" : "access";
  });
  const loading = computed(() =>
    ["catalog", "access", "connecting"].includes(displayPhase.value)
  );
  const retryable = computed(() =>
    ["partial", "unavailable", "failed", "timeout", "degraded"].includes(
      displayPhase.value
    )
  );
  const echoedUrls = new Map<string, symbol>();
  let pendingUrl: string | undefined;
  let sequence = 0;
  let mounted:
    | { id: string; container: HTMLDivElement; documentLoaded: boolean }
    | undefined;
  let lastReconnect = -Infinity;
  let unsubscribe: (() => void) | undefined;

  function release() {
    const previous = mounted;
    mounted = undefined;
    if (previous)
      return store.deactivatePlugin(previous.id, previous.container);
  }

  function broadcastTheme(theme: string) {
    pluginSystem.broadcastThemeChange(
      theme,
      ["deep-space", "cyber-tech"].includes(theme)
    );
  }

  function onFrameLoad(event: Event) {
    const frame = event.target;
    if (
      !(frame instanceof HTMLIFrameElement) ||
      !mounted ||
      mounted.id !== pluginId.value ||
      frame.parentElement !== mounted.container
    )
      return;
    // The first load may precede or follow READY. It never authorizes INIT.
    if (!mounted.documentLoaded) {
      mounted.documentLoaded = true;
      return;
    }
    // A full navigation reuses the WindowProxy. Recreate the frame so old
    // messages cannot cross into a second document with the same origin.
    const now = performance.now();
    if (now - lastReconnect < RECONNECT_COOLDOWN) {
      sequence++;
      void release();
      phase.value = "failed";
      return;
    }
    lastReconnect = now;
    void present(false, true);
  }

  async function present(retry = false, reconnect = false): Promise<void> {
    if (!reconnect) lastReconnect = -Infinity;
    const id = pluginId.value;
    // The first activation shares the sidebar's pending verification. When
    // entering a management tool from a live workspace, refresh its authority
    // before any iframe receives a credential, even if the token is unchanged.
    const recheckManagement =
      (id === PHOTOTYPE_PLUGIN_ID || id === "user-management") &&
      store.hostSessionResolved &&
      accessStatus.value === "visible";
    const current = ++sequence;
    const valid = () => current === sequence && id === pluginId.value;
    const previous = release();
    phase.value = id ? "catalog" : "select";
    if (!id) return;
    try {
      if (previous) await previous;
      if (!valid()) return;
      await store.init(retry, id);
      if (!valid()) return;
      const binding = store.plugins.get(id);
      if (!binding) {
        phase.value = store.incompleteConfig ? "partial" : "unavailable";
        return;
      }

      phase.value = "access";
      // A fast rejection may have already settled the sidebar's shared
      // verification. Do not turn route startup into an immediate retry.
      if (!retry && accessStatus.value === "degraded") {
        phase.value = "degraded";
        return;
      }
      const access = await store.ensurePluginAccess(
        id,
        retry || recheckManagement ? { force: true } : {}
      );
      if (!valid()) return;
      if (access.status !== "visible") {
        rootRequired.value = access.accessScope === "root-only";
        phase.value = access.status === "forbidden" ? "forbidden" : "degraded";
        return;
      }
      if (!containerRef.value) await nextTick();
      if (!valid()) return;
      if (!containerRef.value || store.plugins.get(id) !== binding) {
        phase.value = "failed";
        return;
      }

      // Capture the requested URL as late as possible. During a slow access
      // check, query changes collapse into one navigation to the latest URL.
      const lang = app.language;
      const theme = currentThemeName.value;
      mounted = { id, container: containerRef.value, documentLoaded: false };
      phase.value = "connecting";
      const result = await store.activatePlugin(id, mounted.container, {
        lang,
        theme,
        pluginUrl: pluginUrl.value,
      });
      // The next flow owns its frame, even on A → B → A. Only release on
      // entry/unmount. Late continuations must not deactivate by plugin ID.
      if (!valid()) return;
      // A failed HTML response or entry bundle may still fire iframe load.
      // Give a silent, finished navigation one clean attempt. Never interrupt
      // a pending download, revive a revoked tool or restart after INIT.
      if (
        result === "timeout" &&
        mounted?.documentLoaded &&
        accessStatus.value === "visible" &&
        !retry &&
        !reconnect
      )
        return present(false, true);
      if (result === "timeout" || result === "init-timeout")
        phase.value = "timeout";
      else if (
        result === "failed" ||
        result === "cancelled" ||
        binding.state !== "active"
      )
        phase.value = "failed";
      else {
        phase.value = "ready";
        if (theme !== currentThemeName.value)
          broadcastTheme(currentThemeName.value);
        if (lang !== app.language)
          pluginSystem.broadcastLangChange(app.language);
      }
    } catch (failure) {
      if (!valid()) return;
      if (
        (failure as { response?: { status?: number } })?.response?.status ===
        401
      ) {
        phase.value = "degraded";
        return;
      }
      phase.value = phase.value === "catalog" ? "partial" : "failed";
    }
  }

  watch(
    [pluginId, () => store.catalogRevision],
    () => {
      echoedUrls.clear();
      pendingUrl = undefined;
      void present();
    },
    { immediate: true }
  );

  // Reconcile a recovered catalog with the active route without recreating
  // working frames. Recheck a previously degraded direct link on recovery.
  watch(
    () => (pluginId.value ? store.plugins.get(pluginId.value) : undefined),
    (plugin, old) => {
      if (phase.value === "catalog" || !pluginId.value) return;
      if (
        (old && old !== plugin) ||
        (plugin && ["partial", "unavailable"].includes(phase.value))
      )
        void present();
    }
  );
  // Direct links can be rendered without a sidebar. Both paths share the
  // in-flight verification in the store.
  watch(
    () => store.accessRevision,
    async () => {
      if (!pluginId.value || !store.initialized) return;
      const current = sequence;
      await store.init();
      if (current === sequence && accessStatus.value === "unknown")
        await store.ensureAllEnabledPluginAccess();
    }
  );
  watch(accessStatus, (status) => {
    if (status === "forbidden" && mounted) {
      sequence++;
      void release();
      rootRequired.value =
        !!pluginId.value &&
        store.pluginAccessScopes[pluginId.value] === "root-only";
      phase.value = "forbidden";
    } else if (
      status === "visible" &&
      ["forbidden", "degraded"].includes(phase.value)
    ) {
      void present();
    }
  });

  watch(pluginUrl, (url) => {
    if (url && echoedUrls.has(url)) return;
    if (mounted && mounted.id === pluginId.value) void present();
  });
  watch(currentThemeName, (theme) => {
    if (phase.value === "ready") broadcastTheme(theme);
  });
  watch(
    () => app.language,
    (lang) => {
      if (phase.value === "ready") pluginSystem.broadcastLangChange(lang);
    }
  );

  async function syncPluginUrl(url: string) {
    // Returning to the current address must cancel an in-flight replace.
    if ((pendingUrl ?? pluginUrl.value) === url) return;
    const request = Symbol();
    pendingUrl = url;
    echoedUrls.set(url, request);
    try {
      await router.replace({
        path: route.path,
        query: { ...route.query, pluginUrl: url },
      });
      await nextTick();
    } catch {
      // Keep the live document. A later notification can retry this URL.
    } finally {
      // In A → B → A, the first completion no longer owns the echo for A.
      if (echoedUrls.get(url) === request) {
        echoedUrls.delete(url);
        if (pendingUrl === url) pendingUrl = undefined;
      }
    }
  }

  function onEvent(id: string, message: PluginMessage) {
    if (id !== pluginId.value || id !== mounted?.id || message.type !== "EVENT")
      return;
    const action = resolvePluginHostAction(message.payload ?? {});
    if (!action) return;
    if (action.type === "refresh-registry") {
      if (id === "system-admin") void store.refreshRemoteConfig();
    } else if (action.type === "sync-plugin-url") {
      void syncPluginUrl(action.pluginUrl);
    } else {
      void router.push({ path: action.path, query: action.query });
    }
  }
  onMounted(() => {
    unsubscribe = pluginSystem.onPluginEvent(onEvent);
  });
  onBeforeUnmount(() => {
    sequence++;
    unsubscribe?.();
    echoedUrls.clear();
    void release();
  });

  return {
    pluginId,
    containerRef,
    onFrameLoad,
    phase: displayPhase,
    rootRequired,
    loading,
    retryable,
    retry: () => {
      if (displayPhase.value === "degraded" && mounted)
        return store.recoverPlugins(true);
      // A successful but incomplete response can look like a missing ID.
      // The catalog revision watcher resumes this route after invalidation.
      return displayPhase.value === "unavailable"
        ? store.refreshConfig()
        : present(true);
    },
  };
}
