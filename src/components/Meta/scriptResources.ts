import type { metaInfo } from "@/api/v1/meta";
import {
  buildMetaResourceIndex,
  type EntityInfo,
} from "./useMetaResourceParser";
import { modelAnimationNames } from "./modelAnimationNames";

// Optional dropdown metadata must not consume the full script session timeout.
const ANIMATION_BUDGET_MS = 12_000;
const MAX_READERS = 3;

export async function loadScriptResources(meta: metaInfo, owner: AbortSignal) {
  const nodes = new Map<string, EntityInfo[]>();
  const index = buildMetaResourceIndex(meta, (id, point) => {
    const items = nodes.get(id) ?? [];
    items.push(point);
    nodes.set(id, items);
  });
  const jobs = new Map<string, string[]>();
  const scheduled = new Set<string>();
  for (const resource of Array.isArray(meta.resources) ? meta.resources : []) {
    if (resource?.type !== "polygen") continue;
    const id = String(resource.id);
    const url = resource.file?.url;
    if (
      !nodes.has(id) ||
      scheduled.has(id) ||
      typeof url !== "string" ||
      !url.trim()
    )
      continue;
    const ids = jobs.get(url) ?? [];
    ids.push(id);
    scheduled.add(id);
    jobs.set(url, ids);
  }
  if (!jobs.size || owner.aborted) return { index, partial: nodes.size > 0 };

  const controller = new AbortController();
  const cancel = () => controller.abort();
  owner.addEventListener("abort", cancel, { once: true });
  const deadline = setTimeout(cancel, ANIMATION_BUDGET_MS);
  const queue = jobs.entries();
  async function readNext() {
    while (!controller.signal.aborted) {
      const task = queue.next();
      if (task.done) return;
      const [url, ids] = task.value;
      try {
        const names = await modelAnimationNames(url, controller.signal);
        if (controller.signal.aborted) return;
        for (const id of ids) {
          for (const node of nodes.get(id) ?? []) node.animations = names;
          nodes.delete(id);
        }
      } catch {
        // Keep any saved names on this node. Other models can still succeed.
      }
    }
  }
  try {
    await Promise.all(
      Array.from({ length: Math.min(jobs.size, MAX_READERS) }, readNext)
    );
    return { index, partial: nodes.size > 0 };
  } finally {
    clearTimeout(deadline);
    owner.removeEventListener("abort", cancel);
  }
}
