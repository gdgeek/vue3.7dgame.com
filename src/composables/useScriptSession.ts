import {
  computed,
  onActivated,
  onDeactivated,
  onMounted,
  onScopeDispose,
  ref,
  watch,
  type Ref,
} from "vue";
import { emptyEditorProgress } from "@/utils/editorLoadProgress";
import { validRevision } from "@/api/v1/write-contract";
import authClient from "@/services/auth/authClient";
import { scriptPersistenceVersion } from "./useScriptPersistenceGuard";

type ScriptOwner = {
  id: number;
  serverRevision?: string;
  editable: boolean;
  viewable: boolean;
  data: unknown;
};

// The code read back after a save matters even if the revision happens to
// match. In-memory 3D edits and linked entities can also change independently.
export function sameScriptInputs<T extends ScriptOwner>(
  previous: T,
  next: T,
  code: (owner: T) => unknown,
  resources: (owner: T) => unknown
) {
  return (
    previous.id === next.id &&
    validRevision(previous.serverRevision) &&
    previous.serverRevision === next.serverRevision &&
    previous.editable === next.editable &&
    previous.viewable === next.viewable &&
    scriptPersistenceVersion(code(previous)) ===
      scriptPersistenceVersion(code(next)) &&
    JSON.stringify(previous.data) === JSON.stringify(next.data) &&
    JSON.stringify(resources(previous)) === JSON.stringify(resources(next))
  );
}

type SessionOptions = {
  owner: () => number | null;
  read: (
    id: number,
    signal: AbortSignal,
    revalidate?: boolean
  ) => Promise<void>;
  drawer?: {
    open: () => boolean;
    identity: () => string | null;
    enabled: Ref<boolean>;
  };
  frameKey: Ref<number>;
  connected: Ref<boolean>;
  ready: Ref<boolean>;
  initFailed: Ref<boolean>;
  reload: () => void;
};

/** Keep data reads, READY and the first workspace update separate. Retrying
 * the transport must not overwrite a local draft with a new server baseline. */
export function useScriptSession(options: SessionOptions) {
  const active = ref(false);
  const drawer = options.drawer;
  const currentIdentity = () => {
    const actor = drawer?.identity();
    return actor
      ? JSON.stringify([authClient.getSessionVersion(), actor])
      : null;
  };
  const visible = computed(() => active.value && (drawer?.open() ?? true));
  const loadedIdentity = ref<string | null>(null);
  const loadedId = ref<number>();
  const readFailed = ref(false);
  const timedOut = ref(false);
  let controller: AbortController | undefined;
  const available = computed(
    () => loadedId.value !== undefined && loadedId.value === options.owner()
  );
  const canRetain = computed(() =>
    Boolean(
      drawer &&
        loadedIdentity.value &&
        loadedIdentity.value === currentIdentity() &&
        available.value &&
        options.ready.value &&
        !options.initFailed.value &&
        !readFailed.value
    )
  );
  const checking = computed(() =>
    Boolean(drawer && available.value && !drawer.enabled.value)
  );
  const blocked = computed(
    () => checking.value || !available.value || !options.ready.value
  );
  // Show the retained canvas immediately. Keep it inert until the permission
  // and revision check resolves, with a progress indicator on slow connections.
  const slowCheck = ref(false);
  watch(
    () => visible.value && checking.value,
    (pending, _, cleanup) => {
      slowCheck.value = false;
      if (!pending) return;
      const timer = setTimeout(() => {
        slowCheck.value = true;
      }, 300);
      cleanup(() => clearTimeout(timer));
    }
  );
  const showLoading = computed(
    () => blocked.value && (!checking.value || slowCheck.value)
  );
  const failed = computed(
    () =>
      readFailed.value ||
      (available.value &&
        blocked.value &&
        (options.initFailed.value || timedOut.value))
  );
  const progress = computed(() =>
    emptyEditorProgress(
      !available.value || checking.value
        ? "data"
        : options.connected.value
          ? "initializing"
          : "connecting"
    )
  );

  async function load(id: number, revalidate = false) {
    const request = new AbortController();
    const identity = currentIdentity();
    // Session version is not reactive. Check it at the point of reuse too,
    // including a logout/login with the same user id and role.
    revalidate = revalidate && !!identity && loadedIdentity.value === identity;
    controller = request;
    if (!revalidate) loadedId.value = undefined;
    readFailed.value = false;
    const fail = () => {
      // A failed check must never expose the cached workspace or enable a save.
      loadedId.value = undefined;
      readFailed.value = true;
    };
    const deadline = setTimeout(() => {
      request.abort();
      fail();
    }, 60_000);
    request.signal.addEventListener("abort", () => clearTimeout(deadline), {
      once: true,
    });
    try {
      if (revalidate) await options.read(id, request.signal, true);
      else await options.read(id, request.signal);
      if (!request.signal.aborted && id === options.owner()) {
        if (identity !== currentIdentity()) return fail();
        loadedIdentity.value = identity ?? null;
        loadedId.value = id;
        if (drawer) drawer.enabled.value = true;
      }
    } catch {
      if (!request.signal.aborted) fail();
    } finally {
      clearTimeout(deadline);
      if (controller === request) controller = undefined;
    }
  }

  const ensure = () => {
    controller?.abort();
    if (drawer) drawer.enabled.value = false;
    if (!visible.value || (!drawer && available.value)) return;
    const id = options.owner();
    if (id === null) return;
    if (!Number.isSafeInteger(id) || id <= 0) {
      readFailed.value = true;
      return;
    }
    void load(id, canRetain.value);
  };
  // Under KeepAlive both hooks run on the first mount.
  onMounted(() => {
    active.value = true;
  });
  onActivated(() => {
    // Moving an iframe into the KeepAlive storage container can discard
    // its document. Reopen from the in-memory draft, not a fresh API read.
    if (!drawer && !active.value && available.value) options.reload();
    active.value = true;
  });
  onDeactivated(() => {
    active.value = false;
  });
  onScopeDispose(() => controller?.abort());
  watch([visible, options.owner], ensure, { flush: "sync" });

  watch(
    [
      visible,
      available,
      options.frameKey,
      options.connected,
      options.ready,
      options.initFailed,
    ],
    (_, __, cleanup) => {
      timedOut.value = false;
      if (
        !visible.value ||
        !available.value ||
        options.ready.value ||
        options.initFailed.value
      )
        return;
      const deadline = setTimeout(
        () => {
          timedOut.value = true;
        },
        options.connected.value ? 45_000 : 15_000
      );
      cleanup(() => clearTimeout(deadline));
    },
    { flush: "sync" }
  );

  function retry() {
    if (!visible.value || !failed.value) return;
    if (available.value) options.reload();
    else ensure();
  }

  function onFrameLoad() {
    // A hidden cross-origin iframe can navigate without changing its DOM
    // element. The new document has no verified workspace or READY handshake.
    if (!drawer || drawer.enabled.value || !available.value) return;
    loadedId.value = undefined;
    if (visible.value) ensure();
  }

  return {
    available,
    blocked,
    failed,
    progress,
    retry,
    canRetain,
    checking,
    showLoading,
    onFrameLoad,
  };
}
