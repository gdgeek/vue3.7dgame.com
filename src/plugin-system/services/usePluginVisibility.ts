import { computed, shallowRef, ref } from "vue";
import {
  buildTokenFingerprint,
  getTokenAwarePluginAccess,
  isStableAccessState,
  isVisibleForScope,
  normalizeAccessScope,
} from "./pluginAccess";
import type {
  HostSessionSnapshot,
  PluginAccessResult,
  PluginAccessState,
} from "./pluginAccess";
import type { PluginAccessScope, PluginsConfig } from "../types";
import type { verifyPluginHostSession } from "./hostSessionApi";
import { pluginRead } from "./pluginRead";
import authClient from "@/services/auth/authClient";

const denied: HostSessionSnapshot = { authenticated: false, roles: [] };
type Verify = typeof verifyPluginHostSession;
type PendingCheck = {
  fingerprint: string;
  controller: AbortController;
  forced: boolean;
  promise: Promise<void>;
};

function readVerifiedSession(
  response: Awaited<ReturnType<Verify>>
): HostSessionSnapshot {
  const result = response.data;
  const body = (result?.data ?? result) as
    | { roles?: unknown; authenticated?: boolean }
    | undefined;
  if (
    (result?.code !== undefined && result.code !== 0) ||
    result?.success === false ||
    body?.authenticated === false ||
    !Array.isArray(body?.roles)
  )
    throw new Error("Invalid plugin session");
  return {
    authenticated: true,
    roles: body.roles.filter(
      (role): role is string => typeof role === "string" && !!role.trim()
    ),
  };
}

/** One authorization decision for the entire catalog. Only verified roles can
 * grant access. A known profile may restrict the decision, never broaden it. */
export function usePluginVisibility(
  verify: Verify,
  knownRoles: () => string[] | null
) {
  const pluginAccessScopes = shallowRef<Record<string, PluginAccessScope>>({});
  const pluginAccessStates = ref<Record<string, PluginAccessState>>({});
  const pluginPermissionFingerprints = ref<Record<string, string>>({});
  const hostSession = shallowRef<HostSessionSnapshot | null>(null);
  const hostSessionFingerprint = ref<string | null>(null);
  const accessRevision = ref(0);
  let pending: PendingCheck | undefined;

  const fingerprint = () =>
    buildTokenFingerprint(authClient.getAccessToken() ?? undefined);

  function updateScopes(config: PluginsConfig | null, enabled: Set<string>) {
    const scopes = (config?.plugins ?? [])
      .filter((p) => enabled.has(p.id))
      .map((p) => [p.id, normalizeAccessScope(p.accessScope)] as const);
    const previous = pluginAccessScopes.value;
    pluginAccessScopes.value = Object.fromEntries(scopes);
    pluginAccessStates.value = Object.fromEntries(
      scopes.map(([id, scope]) => [
        id,
        previous[id] === scope
          ? (pluginAccessStates.value[id] ?? "unknown")
          : "unknown",
      ])
    );
    pluginPermissionFingerprints.value = Object.fromEntries(
      scopes.flatMap(([id, scope]) =>
        previous[id] === scope &&
        Object.hasOwn(pluginPermissionFingerprints.value, id)
          ? [[id, pluginPermissionFingerprints.value[id]]]
          : []
      )
    );
  }

  function invalidateAccess() {
    pending?.controller.abort();
    pending = undefined;
    hostSession.value = null;
    hostSessionFingerprint.value = null;
    pluginPermissionFingerprints.value = {};
    pluginAccessStates.value = Object.fromEntries(
      Object.keys(pluginAccessScopes.value).map((id) => [id, "unknown"])
    );
    accessRevision.value++;
  }

  const current = computed(() => {
    const key = fingerprint();
    const state = {
      pluginAccessScopes: pluginAccessScopes.value,
      pluginAccessStates: pluginAccessStates.value,
      pluginPermissionFingerprints: pluginPermissionFingerprints.value,
    };
    return Object.fromEntries(
      Object.keys(state.pluginAccessScopes).map((id) => [
        id,
        getTokenAwarePluginAccess(state, id, key, false),
      ])
    );
  });
  const currentTokenPluginAccessStates = computed(() =>
    Object.fromEntries(
      Object.entries(current.value).map(([id, access]) => [id, access.status])
    )
  );
  const currentTokenPluginAccessScopes = computed(() =>
    Object.fromEntries(
      Object.entries(current.value).map(([id, access]) => [
        id,
        access.accessScope,
      ])
    )
  );

  function apply(
    key: string,
    result: HostSessionSnapshot | "loading" | "degraded" | "unknown"
  ) {
    const entries = Object.entries(pluginAccessScopes.value);
    const roles = knownRoles();
    const states: [string, PluginAccessState][] = entries.map(([id, scope]) => {
      if (roles && !isVisibleForScope(scope, { authenticated: true, roles }))
        return [id, "forbidden"];
      return [
        id,
        typeof result === "string"
          ? result
          : isVisibleForScope(scope, result)
            ? "visible"
            : "forbidden",
      ];
    });
    pluginPermissionFingerprints.value = Object.fromEntries(
      entries.map(([id]) => [id, key])
    );
    pluginAccessStates.value = Object.fromEntries(states);
    if (typeof result !== "string") {
      hostSession.value = result;
      hostSessionFingerprint.value = key;
    }
  }

  async function check(key: string, controller: AbortController) {
    const isCurrent = () => !controller.signal.aborted && key === fingerprint();
    try {
      const session = readVerifiedSession(
        await pluginRead(verify, controller.signal)
      );
      if (isCurrent()) apply(key, session);
    } catch (failure) {
      if (!isCurrent()) return;
      const status = (failure as { response?: { status?: number } })?.response
        ?.status;
      if (status === 401) {
        // Sign-out invalidates this check. If the host is still mounted, show
        // the recovery affordance until the central auth flow takes over.
        apply(key, "degraded");
        throw failure;
      }
      apply(key, status === 403 ? denied : "degraded");
    } finally {
      if (pending?.controller === controller) pending = undefined;
    }
  }

  function verifyAll(force = false, target?: string): Promise<void> {
    const key = fingerprint();
    const scopes = pluginAccessScopes.value;
    const ids = target ? [target] : Object.keys(scopes);
    if (!ids.length || ids.some((id) => !Object.hasOwn(scopes, id)))
      return Promise.resolve();
    const roles = knownRoles();
    if (
      target &&
      roles &&
      !isVisibleForScope(scopes[target], { authenticated: true, roles })
    ) {
      // Refusing one route is not a new session verdict. Don't cancel an
      // in-flight menu read or erase unrelated verified permissions.
      pluginPermissionFingerprints.value[target] = key;
      pluginAccessStates.value[target] = "forbidden";
      return Promise.resolve();
    }
    if (pending?.fingerprint === key && (!force || pending.forced))
      return pending.promise;
    if (
      !force &&
      ids.every(
        (id) =>
          pluginPermissionFingerprints.value[id] === key &&
          isStableAccessState(pluginAccessStates.value[id])
      )
    )
      return Promise.resolve();
    if (!force && hostSession.value && hostSessionFingerprint.value === key) {
      apply(key, hostSession.value);
      return Promise.resolve();
    }
    // A foreground check blocks the new frame, but should not blank the
    // rest of a verified menu or interrupt a second selection during the read.
    const keepMenu =
      force &&
      target &&
      hostSession.value &&
      hostSessionFingerprint.value === key;
    pending?.controller.abort();
    pending = undefined;
    hostSession.value = null;
    hostSessionFingerprint.value = null;
    if (
      key === "anonymous" ||
      (roles &&
        !ids.some((id) =>
          isVisibleForScope(scopes[id], { authenticated: true, roles })
        ))
    ) {
      apply(key, key === "anonymous" ? denied : "unknown");
      return Promise.resolve();
    }
    const controller = new AbortController();
    if (!keepMenu) apply(key, "loading");
    const promise = check(key, controller);
    pending = { fingerprint: key, controller, forced: force, promise };
    return promise;
  }

  async function ensurePluginAccess(
    id: string,
    options: { force?: boolean } = {}
  ): Promise<PluginAccessResult> {
    await verifyAll(options.force, id);
    // A token refresh can occur inside the HTTP interceptor itself.
    if (pending && current.value[id]?.status !== "forbidden")
      await pending.promise;
    if (!Object.hasOwn(current.value, id))
      return { status: "unknown", accessScope: null };
    return current.value[id];
  }

  return {
    updateScopes,
    invalidateAccess,
    verifyAll,
    state: {
      accessRevision,
      pluginAccessScopes,
      pluginAccessStates,
      pluginPermissionFingerprints,
      hostSessionFingerprint,
      hostSessionRoles: computed(() => hostSession.value?.roles ?? []),
      hostSessionAuthenticated: computed(
        () => hostSession.value?.authenticated ?? false
      ),
      hostSessionResolved: computed(() => !!hostSession.value),
      currentTokenPluginAccessScopes,
      currentTokenPluginAccessStates,
      ensurePluginAccess,
    },
  };
}
