import { createApp } from "vue";
import WebXRPreviewDialog from "@/components/WebXRPreviewDialog.vue";

const host = window.opener;
const root = document.getElementById("app")!;
if (!host) {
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
    const app = createApp(WebXRPreviewDialog, {
      payload: event.data.payload,
      onStatus: (running: boolean, error: string) =>
        host.postMessage(
          { type: "WEBXR_STATUS", running, error },
          location.origin
        ),
      onClose: () => window.close(),
    });
    window.addEventListener(
      "pagehide",
      () => {
        app.unmount();
        host.postMessage({ type: "WEBXR_CLOSE" }, location.origin);
      },
      { once: true }
    );
    app.mount(root);
  };
  window.addEventListener("message", receive);
  host.postMessage({ type: "WEBXR_READY" }, location.origin);
}
