import { normalizeLegacyResources } from "./legacy";
import { prepareScenePreviewPayload } from "@/composables/useUnityPreviewBridge";
import { onBeforeUnmount, ref } from "vue";
import type { SceneRuntimePreviewStatus } from "@/services/webmcp/scene-runtime-preview-tools";
import type { UnityPreviewPayload } from "@/utils/unityPreviewPayload";

export const webxrEnabled =
  import.meta.env.VITE_WEBXR_PREVIEW === "true" ||
  import.meta.env.MODE === "development";

const prepareWebXRResources = (resources: unknown[]) => {
  // API thumbnails belong to the editor. Keep the runtime file and metadata
  // subject to the normal preview URL checks, including duplicate records.
  for (const resource of resources)
    if (resource && typeof resource === "object" && "image" in resource)
      delete resource.image;
  normalizeLegacyResources(resources);
};

export function usePreviewWindow(t: (key: string) => string) {
  let popup: Window | null = null;
  let controller: AbortController | null = null;
  let timer: number | undefined;
  let acknowledge: (() => void) | undefined;
  const preparing = ref(false);
  let phase: SceneRuntimePreviewStatus["phase"] = "closed";
  let error = "";
  function status() {
    return {
      engine: "WebXR",
      visible: !!popup && !popup.closed,
      frameVisible: false,
      ready: phase === "running",
      phase,
      status: error || phase,
      failure: error
        ? { code: "WEBXR_FAILED", stage: "loading_scene", message: error }
        : null,
    };
  }
  function close() {
    controller?.abort();
    controller = null;
    preparing.value = false;
    window.removeEventListener("message", receive);
    window.removeEventListener("pagehide", close);
    window.clearInterval(timer);
    popup?.close();
    popup = null;
    acknowledge?.();
    acknowledge = undefined;
    phase = "closed";
    error = "";
  }
  function receive(event: MessageEvent) {
    if (!popup || event.source !== popup || event.origin !== location.origin)
      return;
    switch (event.data?.type) {
      case "WEBXR_READY":
        acknowledge?.();
        break;
      case "WEBXR_STATUS":
        error = String(event.data.error || "");
        phase = error
          ? "attention"
          : event.data.running
            ? "running"
            : "loading";
        break;
      case "WEBXR_CLOSE":
        close();
    }
  }
  async function open(
    build: (signal: AbortSignal) => Promise<UnityPreviewPayload>
  ) {
    if (preparing.value && popup && !popup.closed) {
      popup.focus();
      return;
    }
    close();
    // Reserve the browsing context during the click, before any editor RPC.
    popup = window.open(
      "/webxr.html",
      "_blank",
      "popup,width=960,height=680,resizable=yes"
    );
    if (!popup) throw new Error(t("verse.toolbar.webxrBlocked"));
    const active = new AbortController();
    controller = active;
    phase = "loading";
    preparing.value = true;
    window.addEventListener("message", receive);
    window.addEventListener("pagehide", close);
    timer = window.setInterval(() => {
      if (popup?.closed) close();
    }, 400);
    const connected = new Promise<void>((resolve) => {
      acknowledge = resolve;
    });
    let timeout: number | undefined;
    try {
      const [payload] = await Promise.all([
        build(active.signal),
        Promise.race([
          connected,
          new Promise<never>((_, reject) => {
            timeout = window.setTimeout(
              () => reject(new Error(t("verse.toolbar.webxrLoadFailed"))),
              60000
            );
          }),
        ]),
      ]);
      if (active.signal.aborted) return;
      prepareWebXRResources(payload.resources);
      for (const entity of payload.metas)
        if (Array.isArray(entity.resources))
          prepareWebXRResources(entity.resources);
      if (popup.closed) {
        close();
        return;
      }
      popup.postMessage(
        { type: "WEBXR_SCENE", payload: prepareScenePreviewPayload(payload) },
        location.origin
      );
    } catch (cause) {
      if (active.signal.aborted) return;
      close();
      if (
        cause instanceof Error &&
        cause.message === "SCENE_ASSET_ORIGIN_DENIED"
      )
        throw new Error(t("verse.toolbar.webxrAssetDenied"));
      if (cause instanceof Error && cause.message === "SCENE_PAYLOAD_FAILED")
        throw new Error(t("verse.toolbar.webxrLoadFailed"));
      throw cause;
    } finally {
      window.clearTimeout(timeout);
      if (controller === active) preparing.value = false;
    }
  }
  onBeforeUnmount(close);
  return { open, close, status, preparing };
}
