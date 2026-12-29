import { getCurrentScope, onScopeDispose, ref, shallowRef } from "vue";
import { getVerses } from "@/api/v1/verse";
import { pageNumber } from "@/utils/pageNumber";

export type SceneOption = { id: number; name: string };

/** Scan only on first interaction. Commit a complete run, never a partial
 * page or a response for an unmounted filter. A failed run is retryable. */
export function useSceneOptions() {
  const scenes = shallowRef<SceneOption[]>([]);
  const loadingScenes = ref(false);
  const controller = new AbortController();
  const { signal } = controller;
  let loaded = false;
  let pending: Promise<void> | undefined;

  if (getCurrentScope())
    onScopeDispose(() => {
      controller.abort();
      loadingScenes.value = false;
    });

  async function read() {
    const options = new Map<number, SceneOption>();
    let count = 1;
    try {
      for (let page = 1; page <= count; page++) {
        const response = await getVerses(
          { sort: "-updated_at", page, perPage: 100 },
          signal
        );
        if (signal.aborted) return;
        if (!Array.isArray(response.data))
          throw new Error("Invalid scene list");
        const previousSize = options.size;
        for (const scene of response.data) {
          if (!Number.isSafeInteger(scene?.id)) continue;
          options.set(scene.id, {
            id: scene.id,
            name: String(scene.name || `Scene-${scene.id}`).trim(),
          });
        }
        if (previousSize === options.size) break;
        count = pageNumber(response.headers?.["x-pagination-page-count"]);
      }
      scenes.value = [...options.values()];
      loaded = true;
    } catch (error) {
      if (!signal.aborted) throw error;
    }
  }

  function loadScenes(): Promise<void> {
    if (loaded || signal.aborted) return Promise.resolve();
    if (pending) return pending;
    loadingScenes.value = true;
    pending = read().finally(() => {
      pending = undefined;
      loadingScenes.value = false;
    });
    return pending;
  }

  return { scenes, loadingScenes, loadScenes };
}
