import { watch, type Ref } from "vue";
import type { JsonValue } from "@/api/v1/types/common";
import authClient from "@/services/auth/authClient";
import { useUserStore } from "@/store/modules/user";
import type { useEditorLoading } from "./useEditorLoading";

function record(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid editor snapshot");
  return value as Record<string, unknown>;
}

// An incompletely loaded editor can omit anchors, events and other authored
// data. Only carry the allowed transform changes back to the original tree.
function mergeTransforms(
  original: JsonValue,
  snapshot: unknown,
  kind: "verse" | "meta"
): JsonValue {
  const copy = JSON.parse(JSON.stringify(original));
  const index = (root: unknown) => {
    const nodes = new Map<string, Record<string, unknown>>();
    const key = kind === "verse" ? "modules" : "entities";
    const visit = (node: unknown) => {
      const children = record(record(node).children ?? {})[key] ?? [];
      if (!Array.isArray(children)) throw new Error("Invalid editor tree");
      for (const child of children) {
        if (!child) continue;
        const params = record(record(child).parameters);
        const id = params.uuid;
        if (typeof id !== "string" || !id || nodes.has(id))
          throw new Error("Invalid editor node ID");
        nodes.set(id, params);
        if (kind === "meta") visit(child);
      }
    };
    visit(root);
    return nodes;
  };
  const before = index(copy);
  const live = index(snapshot);
  if (!live.size || before.size !== live.size)
    throw new Error("Incomplete editor snapshot");
  for (const [id, node] of before) {
    const transform = record(live.get(id)?.transform);
    const next = { ...record(node.transform ?? {}) };
    for (const key of ["position", "rotate", "scale"]) {
      const { x, y, z } = record(transform[key]);
      if (![x, y, z].every(Number.isFinite))
        throw new Error("Invalid editor transform");
      next[key] = { x, y, z };
    }
    node.transform = next;
  }
  return copy;
}

export function useEditorPreviewRecovery(options: {
  kind: "verse" | "meta";
  owner: () => number;
  initialized: () => boolean;
  session: () => string;
  editable: () => boolean;
  loading: ReturnType<typeof useEditorLoading>;
  dirty: Ref<boolean>;
  pending: () => boolean;
  original: () => JsonValue | undefined;
  read: () => Promise<Record<string, unknown>>;
  restore: (data: JsonValue) => void;
  remount: (restore: boolean) => void;
  onFailure: (error: unknown) => void;
}) {
  const user = useUserStore();
  const scope = () =>
    JSON.stringify([
      authClient.getSessionVersion(),
      user.userInfo?.id,
      user.getRole(),
      options.owner(),
    ]);
  let initializedFor: string | undefined;
  let previewChanged = false;
  watch(
    options.initialized,
    (ready) => {
      if (ready) {
        initializedFor = scope();
        previewChanged = false;
      }
    },
    { flush: "sync" }
  );
  const canRestore = () => initializedFor === scope();
  const { loading } = options;
  function previewEdited(payload: Record<string, unknown>) {
    if (
      options.initialized() &&
      options.editable() &&
      canRestore() &&
      !loading.ready.value &&
      loading.progress.value.previewEditable === true &&
      payload.hostSessionId === options.session() &&
      typeof payload.changed === "boolean"
    ) {
      previewChanged = payload.changed;
      options.dirty.value = payload.changed;
    }
  }

  let retrying = false;
  async function retryEditor() {
    if (retrying || loading.status.value !== "error") return;
    if (!previewChanged && !options.dirty.value && !options.pending())
      return options.remount(false);
    if (!canRestore())
      return options.onFailure(new Error("Editor account changed"));
    // A previous retry can itself fail before the replacement editor is usable.
    if (!previewChanged && options.pending()) return options.remount(true);
    const session = options.session();
    const current = () =>
      options.initialized() &&
      options.editable() &&
      canRestore() &&
      session === options.session() &&
      loading.status.value === "error";
    if (!current())
      return options.onFailure(new Error("Editor is unavailable"));
    retrying = true;
    try {
      const result = await options.read();
      if (!current()) return;
      const original = options.original();
      if (
        result.ok !== true ||
        !original ||
        (options.kind === "meta" && result.entityId !== options.owner())
      )
        throw new Error("Could not read preview changes");
      const data = mergeTransforms(
        original,
        result[options.kind],
        options.kind
      );
      options.restore(data);
      previewChanged = false;
      options.remount(true);
    } catch (error) {
      // Never replace the only copy of an edit if its snapshot could not be read.
      if (current()) options.onFailure(error);
    } finally {
      retrying = false;
    }
  }
  return { canRestore, previewEdited, retryEditor };
}
