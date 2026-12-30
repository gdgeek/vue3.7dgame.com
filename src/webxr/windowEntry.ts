import { createApp } from "vue";
import WebXRPreviewDialog from "@/components/WebXRPreviewDialog.vue";

const host = window.parent;
const root = document.getElementById("app")!;
if (host === window) {
  root.textContent = "请从场景编辑器点击运行";
} else {
  const receive = (event: MessageEvent) => {
    if (
      event.origin !== location.origin ||
      event.source !== host ||
      event.data?.type !== "WEBXR_SCENE"
    )
      return;
    window.removeEventListener("message", receive);
    const close = () =>
      host.postMessage({ type: "WEBXR_CLOSE" }, location.origin);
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
          { type: "WEBXR_STATUS", running, error },
          location.origin
        ),
      onClose: close,
    });
    window.addEventListener(
      "pagehide",
      () => {
        app.unmount();
        close();
      },
      { once: true }
    );
    app.mount(root);
  };
  window.addEventListener("message", receive);
  host.postMessage({ type: "WEBXR_READY" }, location.origin);
}
