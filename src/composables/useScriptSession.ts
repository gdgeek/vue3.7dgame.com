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

type SessionOptions = {
  owner: () => number | null;
  read: (id: number, signal: AbortSignal) => Promise<void>;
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
  const loadedId = ref<number>();
  const readFailed = ref(false);
  const timedOut = ref(false);
  let controller: AbortController | undefined;
  const available = computed(
    () => loadedId.value !== undefined && loadedId.value === options.owner()
  );
  const blocked = computed(() => !available.value || !options.ready.value);
  const failed = computed(
    () =>
      readFailed.value ||
      (available.value &&
        blocked.value &&
        (options.initFailed.value || timedOut.value))
  );
  const progress = computed(() =>
    emptyEditorProgress(
      !available.value
        ? "data"
        : options.connected.value
          ? "initializing"
          : "connecting"
    )
  );

  async function load(id: number) {
    const request = new AbortController();
    controller = request;
    loadedId.value = undefined;
    readFailed.value = false;
    const deadline = setTimeout(() => {
      request.abort();
      readFailed.value = true;
    }, 60_000);
    request.signal.addEventListener("abort", () => clearTimeout(deadline), {
      once: true,
    });
    try {
      await options.read(id, request.signal);
      if (!request.signal.aborted && id === options.owner())
        loadedId.value = id;
    } catch {
      if (!request.signal.aborted) readFailed.value = true;
    } finally {
      clearTimeout(deadline);
      if (controller === request) controller = undefined;
    }
  }

  const ensure = () => {
    controller?.abort();
    if (!active.value || available.value) return;
    const id = options.owner();
    if (id === null) return;
    if (!Number.isSafeInteger(id) || id <= 0) {
      readFailed.value = true;
      return;
    }
    void load(id);
  };
  // Under KeepAlive both hooks run on the first mount.
  onMounted(() => {
    active.value = true;
  });
  onActivated(() => {
    // Moving an iframe into the KeepAlive storage container can discard
    // its document. Reopen from the in-memory draft, not a fresh API read.
    if (!active.value && available.value) options.reload();
    active.value = true;
  });
  onDeactivated(() => {
    active.value = false;
  });
  onScopeDispose(() => controller?.abort());
  watch([active, options.owner], ensure, { flush: "sync" });

  watch(
    [
      active,
      available,
      options.frameKey,
      options.connected,
      options.ready,
      options.initFailed,
    ],
    (_, __, cleanup) => {
      timedOut.value = false;
      if (
        !active.value ||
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
    if (!active.value || !failed.value) return;
    if (available.value) options.reload();
    else ensure();
  }

  return { available, blocked, failed, progress, retry };
}
