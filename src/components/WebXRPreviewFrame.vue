<template>
  <dialog
    v-if="session"
    :key="session"
    v-modal
    class="webxr-preview-frame"
    aria-label="WebXR 场景运行"
    @cancel.prevent="close"
  >
    <iframe
      ref="frame"
      :inert="preparing || undefined"
      title="WebXR 场景运行器"
      src="/webxr.html"
      allow="autoplay; gamepad; xr-spatial-tracking; microphone"
    ></iframe>
    <div v-if="preparing" class="loading" role="status">
      <span>正在准备 WebXR 场景…</span>
      <button type="button" @click="close">取消</button>
    </div>
  </dialog>
</template>

<script setup lang="ts">
import type { ObjectDirective } from "vue";
import type { usePreviewWindow } from "@/webxr/previewWindow";

const props = defineProps<{ preview: ReturnType<typeof usePreviewWindow> }>();
const { session, frame, preparing, close } = props.preview;
// Close while the dialog is still connected so the browser restores focus.
const vModal: ObjectDirective<HTMLDialogElement> = {
  mounted: (dialog) => dialog.showModal(),
  beforeUnmount: (dialog) => dialog.close(),
};
</script>

<style scoped>
.webxr-preview-frame {
  width: min(1120px, calc(100vw - 64px));
  max-width: 100vw;
  height: min(760px, 90dvh);
  max-height: 100dvh;
  padding: 0;
  margin: auto;
  overflow: hidden;
  color: #eef3fb;
  background: #101722;
  border: 0;
  border-radius: 10px;
  box-shadow: 0 18px 44px rgb(15 23 42 / 28%);
}

.webxr-preview-frame::backdrop {
  background: rgb(5 10 19 / 65%);
}

iframe {
  display: block;
  width: 100%;
  height: 100%;
  border: 0;
}

.loading {
  position: absolute;
  inset: 0;
  display: flex;
  gap: 16px;
  align-items: center;
  justify-content: center;
  background: #101722;
}

button {
  padding: 6px 12px;
  color: inherit;
  cursor: pointer;
  background: #263144;
  border: 1px solid #526079;
  border-radius: 6px;
}

@media (width <= 540px) {
  .webxr-preview-frame {
    width: 100vw;
    height: 100dvh;
    border-radius: 0;
  }
}
</style>
