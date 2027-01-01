import { normalizeLegacyResources } from "./legacy";
import { prepareScenePreviewPayload } from "@/composables/useUnityPreviewBridge";
import { onBeforeUnmount, ref, shallowRef } from "vue";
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
  const session = ref(0);
  const frame = shallowRef<HTMLIFrameElement>();
  let sequence = 0;
  let controller: AbortController | null = null;
  let acknowledge: (() => void) | undefined;
  let documentId: string | undefined;
  let snapshot: UnityPreviewPayload | undefined;
  const preparing = ref(false);
  let phase: SceneRuntimePreviewStatus["phase"] = "closed";
  let error = "";
  function status() {
    return {
      engine: "WebXR",
      visible: !!session.value,
      frameVisible: !!session.value && !!frame.value,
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
    session.value = 0;
    snapshot = undefined;
    documentId = undefined;
    acknowledge?.();
    acknowledge = undefined;
    phase = "closed";
    error = "";
  }
  function sendSnapshot(player: Window) {
    phase = "loading";
    error = "";
    player.postMessage(
      { type: "WEBXR_SCENE", documentId, payload: snapshot },
      location.origin
    );
  }
  function receive(event: MessageEvent) {
    const player = frame.value?.contentWindow;
    if (
      !session.value ||
      !player ||
      event.source !== player ||
      event.origin !== location.origin
    )
      return;
    const incoming = event.data?.documentId;
    if (typeof incoming !== "string" || !incoming) return;
    if (event.data.type === "WEBXR_READY") {
      if (incoming === documentId) return;
      documentId = incoming;
      // A new document in the same modal needs the already validated scene.
      if (snapshot) sendSnapshot(player);
      else acknowledge?.();
      return;
    }
    if (incoming !== documentId) return;
    switch (event.data?.type) {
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
    if (session.value) return;
    session.value = ++sequence;
    const active = new AbortController();
    controller = active;
    phase = "loading";
    preparing.value = true;
    window.addEventListener("message", receive);
    window.addEventListener("pagehide", close);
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
      const player = frame.value?.contentWindow;
      if (!player) throw new Error(t("verse.toolbar.webxrLoadFailed"));
      snapshot = prepareScenePreviewPayload(payload);
      sendSnapshot(player);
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
  return { open, close, status, preparing, session, frame };
}
