import { defineStore } from "pinia";
import { computed, onScopeDispose, ref, shallowRef, watch } from "vue";
import { pluginSystem } from "@/plugin-system";
import type {
  PluginInfo,
  PluginsConfig,
  PluginLoadOptions,
} from "@/plugin-system";
import type { MountResult } from "@/plugin-system/core/PluginMount";
import { usePluginVisibility } from "@/plugin-system/services/usePluginVisibility";
import { verifyPluginHostSession } from "@/plugin-system/services/hostSessionApi";
import { store } from "@/store";
import { useUserStore } from "@/store/modules/user";
import authClient from "@/services/auth/authClient";

export const usePluginSystemStore = defineStore("plugin-system", () => {
  const user = useUserStore();
  const visibility = usePluginVisibility(verifyPluginHostSession, () =>
    Array.isArray(user.userInfo?.roles) ? user.userInfo.roles : null
  );
  const { currentTokenPluginAccessStates } = visibility.state;
  const initialized = ref(false);
  const config = shallowRef<PluginsConfig | null>(null);
  const incompleteConfig = ref(false);
  const plugins = ref(new Map<string, PluginInfo>());
  const activePluginId = ref<string | null>(null);
  const catalogLoading = ref(false);
  const localCatalogOnly = ref(false);
  const mounting = ref(false);
  const error = ref<string | null>(null);
  const catalogRevision = ref(0);
  let catalogRead: Promise<void> | undefined;
  let localReady: Promise<void> | undefined;
  let recheckRemote = false;
  let firstSnapshot = false;
  let activeMount: { id: string; container: HTMLElement } | undefined;
  let previous = new Map<string, PluginInfo>();

  const configuredEnabledPlugins = computed(() =>
    Array.from(plugins.value.values()).filter((p) => p.enabled)
  );
  const enabledPlugins = computed(() =>
    configuredEnabledPlugins.value.filter(
      (p) => currentTokenPluginAccessStates.value[p.pluginId] === "visible"
    )
  );
  const pluginsByGroup = computed(() => {
    const grouped = new Map<string, PluginInfo[]>();
    for (const plugin of enabledPlugins.value) {
      const group = grouped.get(plugin.group) ?? [];
      group.push(plugin);
      grouped.set(plugin.group, group);
    }
    for (const group of grouped.values())
      group.sort((a, b) => a.order - b.order);
    return grouped;
  });
  const menuGroups = computed(() => {
    const groups = [...(config.value?.menuGroups ?? [])].sort(
      (a, b) => a.order - b.order
    );
    // The API and the static catalog may arrive independently. A missing
    // group label must not hide a registered and authorized tool.
    const declared = new Set(groups.map(({ id }) => id));
    for (const id of pluginsByGroup.value.keys()) {
      if (!declared.has(id))
        groups.push({ id, name: "", order: groups.length, icon: "" });
    }
    return groups;
  });
  const accessDegraded = computed(() =>
    Object.values(currentTokenPluginAccessStates.value).includes("degraded")
  );

  let publicConfirmations = 0;
  function invalidateCatalog() {
    publicConfirmations = 0;
    catalogRevision.value++;
    activeMount = undefined;
    activePluginId.value = null;
    mounting.value = false;
    catalogRead = undefined;
    localReady = undefined;
    recheckRemote = false;
    firstSnapshot = false;
    catalogLoading.value = false;
    localCatalogOnly.value = false;
    config.value = null;
    incompleteConfig.value = false;
    initialized.value = false;
    error.value = null;
    previous.clear();
    plugins.value = new Map();
    visibility.updateScopes(null, new Set());
    visibility.invalidateAccess();
    pluginSystem.invalidateCatalog();
  }

  function commitCatalog(local?: PluginsConfig) {
    const current = new Map(
      pluginSystem.getAllPlugins().map((p) => [p.pluginId, p])
    );
    const next = new Map<string, PluginInfo>();
    for (const [id, info] of current) {
      const retained = previous.get(id) === info && plugins.value.get(id);
      next.set(id, retained || { ...info });
    }
    if (
      activeMount &&
      current.get(activeMount.id) !== previous.get(activeMount.id)
    ) {
      activeMount = undefined;
      activePluginId.value = null;
      mounting.value = false;
    }
    previous = current;
    config.value = local ?? pluginSystem.getConfig();
    localCatalogOnly.value = !!local;
    incompleteConfig.value = !local && pluginSystem.incompleteConfig;
    visibility.updateScopes(config.value, new Set(next.keys()));
    plugins.value = next;
    initialized.value = true;
  }

  // Sidebar callers await the complete catalog. A direct link may proceed
  // earlier only when its final local override is already registered.
  async function init(recover = false, target?: string): Promise<void> {
    const revision = catalogRevision.value;
    const full = readCatalog(recover);
    if (!target || recover) return full;
    if (localReady) {
      await Promise.race([localReady, full]);
      if (revision !== catalogRevision.value || plugins.value.has(target))
        return;
    }
    await full;
    if (revision !== catalogRevision.value || plugins.value.has(target)) return;
    if (catalogRead) return catalogRead;
    // A successful list can include an organization but omit the bookmarked
    // tool. Confirm a first-snapshot miss once. Never infer a missing role,
    // undo a disabled override or recheck an explicit registry removal.
    if (
      firstSnapshot &&
      !incompleteConfig.value &&
      !config.value?.plugins.some(({ id }) => id === target) &&
      config.value?.menuGroups.some(isOrganizationGroup)
    )
      await refreshRemoteConfig();
  }

  function readCatalog(recover: boolean): Promise<void> {
    if (catalogRead) return catalogRead;
    if (
      initialized.value &&
      !recheckRemote &&
      !(recover && incompleteConfig.value)
    )
      return Promise.resolve();
    const revision = catalogRevision.value;
    firstSnapshot = !initialized.value && !recover;
    catalogLoading.value = true;
    error.value = null;
    const refreshApi = recheckRemote;
    recheckRemote = false;
    let load: Promise<void>;
    if (initialized.value) {
      load = pluginSystem.recoverConfig(refreshApi);
    } else {
      let publishLocal!: () => void;
      localReady = new Promise<void>((resolve) => {
        publishLocal = resolve;
      });
      load = pluginSystem.initialize((local) => {
        if (revision !== catalogRevision.value || recheckRemote) return;
        commitCatalog(local);
        publishLocal();
      });
    }
    catalogRead = Promise.resolve(load)
      .then(async () => {
        if (revision !== catalogRevision.value) return;
        // A follow-up read can itself span another credential change.
        // Only publish a catalog completed in the current session.
        while (recheckRemote && revision === catalogRevision.value) {
          firstSnapshot = false;
          recheckRemote = false;
          await pluginSystem.recoverConfig(true);
        }
        if (revision === catalogRevision.value) commitCatalog();
      })
      .catch(() => {
        if (revision === catalogRevision.value) {
          incompleteConfig.value = true;
          error.value = "Plugin catalog unavailable";
        }
      })
      .finally(() => {
        if (revision === catalogRevision.value) {
          catalogRead = undefined;
          localReady = undefined;
          localCatalogOnly.value = false;
          catalogLoading.value = false;
        }
      });
    return catalogRead;
  }

  async function ensureAllEnabledPluginAccess(force = false) {
    if (!initialized.value) await init();
    try {
      await visibility.verifyAll(force);
    } catch (failure) {
      // Host 401 is already handled centrally.
      if (
        (failure as { response?: { status?: number } })?.response?.status !==
        401
      )
        throw failure;
    }
  }

  async function recoverPlugins(recheckAccess = false) {
    const revision = catalogRevision.value;
    if (accessDegraded.value) recheckRemote = true;
    await init(true);
    if (revision === catalogRevision.value && initialized.value)
      await ensureAllEnabledPluginAccess(recheckAccess);
  }

  function refreshRemoteConfig(recheckAccess = false) {
    recheckRemote = true;
    return recoverPlugins(recheckAccess);
  }

  // A failed identity lookup can still produce HTTP 200 with only public tools.
  // Verify the first snapshot against the current profile. Two back-to-back
  // reads can share the same brief outage, so allow one delayed confirmation
  // for members and root. A root account can see organization tools even
  // without personal memberships. A catalog can also legitimately be public-only.
  const confirmingOrganizations = ref(false);
  function isOrganizationGroup({ id }: { id: string }) {
    return id.startsWith("org:") && id !== "org:public";
  }
  const hasOrganizationProfile = computed(() => {
    const profile = user.userInfo;
    return (
      !!profile?.id &&
      !!(profile.roles?.includes("root") || profile.organizations?.length)
    );
  });
  watch(
    [
      hasOrganizationProfile,
      catalogRevision,
      initialized,
      catalogLoading,
      incompleteConfig,
    ],
    ([eligible, revision, ready, reading, incomplete], _, onCleanup) => {
      if (!eligible || !ready || reading || incomplete) return;
      const groups = config.value?.menuGroups ?? [];
      if (
        !groups.some(({ id }) => id === "org:public") ||
        groups.some(isOrganizationGroup)
      ) {
        // A later registry change can start a separate outage.
        publicConfirmations = 0;
        return;
      }
      if (publicConfirmations === 0) {
        publicConfirmations++;
        void refreshRemoteConfig();
        return;
      }
      if (publicConfirmations >= 2) return;
      confirmingOrganizations.value = true;
      const timer = setTimeout(() => {
        if (catalogRevision.value !== revision) return;
        publicConfirmations++;
        confirmingOrganizations.value = false;
        void refreshRemoteConfig();
      }, 1_500);
      onCleanup(() => {
        clearTimeout(timer);
        confirmingOrganizations.value = false;
      });
    }
  );

  async function refreshConfig() {
    invalidateCatalog();
    await init();
  }

  async function deactivatePlugin(id: string, owner?: HTMLElement) {
    if (owner && activeMount?.container !== owner) return;
    if (activeMount?.id === id) {
      activeMount = undefined;
      mounting.value = false;
      activePluginId.value = null;
    }
    const info = plugins.value.get(id);
    if (info) {
      info.state = "unloaded";
      info.lastError = undefined;
    }
    await pluginSystem.unloadPlugin(id);
  }

  async function activatePlugin(
    id: string,
    container: HTMLElement,
    options?: PluginLoadOptions
  ): Promise<MountResult> {
    const info = plugins.value.get(id);
    if (
      !info?.enabled ||
      currentTokenPluginAccessStates.value[id] !== "visible"
    )
      return "failed";
    if (activeMount) void deactivatePlugin(activeMount.id);
    const mount = { id, container };
    activeMount = mount;
    mounting.value = true;
    info.state = "loading";
    error.value = null;
    try {
      await pluginSystem.loadPlugin(
        id,
        container,
        options,
        () =>
          activeMount === mount &&
          currentTokenPluginAccessStates.value[id] === "visible"
      );
      if (activeMount !== mount) return "cancelled";
      const result = await pluginSystem.waitForReady(id);
      if (activeMount !== mount) return "cancelled";
      if (result === "ready") {
        info.state = "active";
        info.lastError = undefined;
        activePluginId.value = id;
      } else {
        info.state = result === "cancelled" ? "unloaded" : "error";
        info.lastError =
          result === "timeout" || result === "init-timeout"
            ? "Plugin handshake timed out"
            : "Plugin initialization failed";
        if (result !== "cancelled") error.value = info.lastError;
      }
      return result;
    } catch (failure) {
      if (activeMount !== mount) return "cancelled";
      info.state = "error";
      error.value =
        failure instanceof Error ? failure.message : "Plugin load failed";
      info.lastError = error.value;
      return "failed";
    } finally {
      if (activeMount === mount) mounting.value = false;
    }
  }

  watch(currentTokenPluginAccessStates, (next, old) => {
    const id = activeMount?.id;
    if (id && next[id] === "visible" && old[id] !== "visible")
      pluginSystem.resumeAfterAuthorization(id);
  });

  // Organization-specific catalogs must never survive an account switch.
  // Ordinary token rotation only revalidates access and keeps a working frame.
  const unsubscribe = authClient.onTokenChanged((_token, { reason }) => {
    if (reason === "refresh") {
      if (
        catalogRead ||
        (initialized.value && !visibility.state.hostSessionResolved.value)
      ) {
        recheckRemote = true;
      }
      visibility.invalidateAccess();
    } else invalidateCatalog();
  });
  watch(
    () => {
      const profile = user.userInfo;
      if (!profile?.id) return null;
      return JSON.stringify([
        profile.id,
        [...(profile.roles ?? [])].sort(),
        profile.organizations
          ?.map((org) => [org.id, org.name, org.title])
          .sort() ?? [],
      ]);
    },
    (value, previous) => {
      if (previous !== null) invalidateCatalog();
      else if (value) {
        // Initial profile hydration may further restrict a previously verified session.
        const roles = user.userInfo?.roles;
        if (
          visibility.state.hostSessionResolved.value &&
          Array.isArray(roles) &&
          roles.slice().sort().join() !==
            visibility.state.hostSessionRoles.value.slice().sort().join()
        )
          visibility.invalidateAccess();
      }
    },
    { flush: "sync" }
  );
  onScopeDispose(() => {
    unsubscribe();
    invalidateCatalog();
  });

  return {
    initialized,
    config,
    plugins,
    activePluginId,
    error,
    catalogRevision,
    catalogLoading,
    confirmingOrganizations,
    localCatalogOnly,
    incompleteConfig,
    accessDegraded,
    loading: computed(() => catalogLoading.value || mounting.value),
    activePlugin: computed(() =>
      activePluginId.value ? plugins.value.get(activePluginId.value) : undefined
    ),
    configuredEnabledPlugins,
    hasConfiguredEnabledPlugins: computed(
      () => configuredEnabledPlugins.value.length > 0
    ),
    enabledPlugins,
    pluginsByGroup,
    menuGroups,
    ...visibility.state,
    init,
    ensureAllEnabledPluginAccess,
    activatePlugin,
    deactivatePlugin,
    recoverPlugins,
    refreshConfig,
    refreshRemoteConfig,
  };
});

export function usePluginSystemStoreHook() {
  return usePluginSystemStore(store);
}
