import { createApp } from "vue";
import WebXRPreviewDialog from "@/components/WebXRPreviewDialog.vue";

const host = window.parent;
const root = document.getElementById("app")!;
if (host === window) {
  root.textContent = "请从场景编辑器点击运行";
} else {
  // The iframe's WindowProxy survives a reload. Identify the document too.
  const documentId = crypto.getRandomValues(new Uint32Array(4)).join("-");
  const receive = (event: MessageEvent) => {
    if (
      event.origin !== location.origin ||
      event.source !== host ||
      event.data?.type !== "WEBXR_SCENE" ||
      (event.data.documentId != null && event.data.documentId !== documentId)
    )
      return;
    window.removeEventListener("message", receive);
    const close = () =>
      host.postMessage({ type: "WEBXR_CLOSE", documentId }, location.origin);
    // Escape inside the player does not bubble to the editor's dialog.
    window.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        close();
      }
    });
    const app = createApp(WebXRPreviewDialog, {
      embedded: true,
      payload: event.data.payload,
      onStatus: (running: boolean, error: string) =>
        host.postMessage(
          { type: "WEBXR_STATUS", documentId, running, error },
          location.origin
        ),
      onClose: close,
    });
    // Only the close button and Escape dismiss the host. A cached document
    // may resume unchanged, while a replacement will announce itself again.
    window.addEventListener("pagehide", (event) => {
      if (!event.persisted) app.unmount();
    });
    app.mount(root);
  };
  window.addEventListener("message", receive);
  host.postMessage({ type: "WEBXR_READY", documentId }, location.origin);
}
