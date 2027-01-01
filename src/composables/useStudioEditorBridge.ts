import { onBeforeUnmount, onMounted, watch } from "vue";
import type { RouteLocationNormalizedLoaded } from "vue-router";

export function isStudioEditorEmbedRoute(
  route: Pick<RouteLocationNormalizedLoaded, "path" | "query">
): boolean {
  if (
    route.query.studioEmbed !== "1" ||
    (route.path !== "/verse/scene" && route.path !== "/meta/scene") ||
    typeof window === "undefined" ||
    window.parent === window
  ) {
    return false;
  }

  try {
    return window.parent.location.origin === window.location.origin;
  } catch {
    return false;
  }
}

type StudioEditorBridgeOptions = {
  kind: "scene" | "entity";
  id: () => number;
  enabled: () => boolean;
  title: () => string | undefined;
  dirty: () => boolean;
  prepareClose: () => Promise<boolean>;
};

export function useStudioEditorBridge(options: StudioEditorBridgeOptions) {
  let mounted = false;
  let pendingClose: { id: number; result: Promise<boolean> } | undefined;

  const currentId = () => {
    const id = options.id();
    return mounted && options.enabled() && Number.isSafeInteger(id) && id > 0
      ? id
      : null;
  };

  const announceReady = () => {
    const id = currentId();
    if (id === null) return;
    window.parent.postMessage(
      {
        type: "xrugc:studio:editor-ready",
        kind: options.kind,
        id,
        title: options.title(),
      },
      window.location.origin
    );
  };

  const announceDirty = () => {
    const id = currentId();
    if (id === null) return;
    window.parent.postMessage(
      {
        type: "xrugc:studio:editor-dirty",
        kind: options.kind,
        id,
        dirty: options.dirty(),
      },
      window.location.origin
    );
  };

  const onMessage = async (event: MessageEvent) => {
    const id = currentId();
    if (
      id === null ||
      event.source !== window.parent ||
      event.origin !== window.location.origin
    ) {
      return;
    }

    const { data } = event;
    if (!data || typeof data !== "object") return;
    if (data.type === "xrugc:studio:hello") {
      announceReady();
      announceDirty();
      return;
    }
    if (
      data.type !== "xrugc:studio:prepare-close" ||
      typeof data.requestId !== "string" ||
      data.requestId.length === 0 ||
      data.requestId.length > 128
    ) {
      return;
    }

    const { requestId } = data;
    if (pendingClose?.id !== id) {
      pendingClose = {
        id,
        result: Promise.resolve()
          .then(options.prepareClose)
          .catch(() => false),
      };
    }
    const close = pendingClose;
    const allowed = await close.result;
    if (pendingClose === close) pendingClose = undefined;
    if (currentId() !== id) return;
    window.parent.postMessage(
      { type: "xrugc:studio:prepare-close-result", requestId, allowed },
      window.location.origin
    );
  };

  onMounted(() => {
    if (!options.enabled()) return;
    mounted = true;
    window.addEventListener("message", onMessage);
    announceReady();
    announceDirty();
  });
  watch(
    () => options.enabled() && [options.id(), options.title()],
    announceReady,
    { flush: "post" }
  );
  watch(
    () => options.enabled() && [options.id(), options.dirty()],
    announceDirty,
    { flush: "post" }
  );
  onBeforeUnmount(() => {
    mounted = false;
    window.removeEventListener("message", onMessage);
  });
}
