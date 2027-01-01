<template>
  <Transition name="message-fade" @after-leave="$emit('destroy')">
    <div
      v-show="visible"
      class="custom-message"
      :class="type"
      :style="{ top: top + 'px', zIndex }"
      @mouseenter="pauseHover(true)"
      @mouseleave="pauseHover(false)"
      @focusin="pauseFocus(true)"
      @focusout="pauseFocus(false)"
    >
      <FontAwesomeIcon
        :icon="icons[type]"
        class="message-icon"
      ></FontAwesomeIcon>
      <span
        class="message-text"
        :role="type === 'error' ? 'alert' : 'status'"
        aria-atomic="true"
        >{{ message }}</span
      >
      <button
        v-if="showClose"
        type="button"
        class="message-close"
        :aria-label="i18n.global.t('ui.close')"
        @click.stop="close"
      >
        <FontAwesomeIcon :icon="faXmark"></FontAwesomeIcon>
      </button>
    </div>
  </Transition>
</template>

<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from "vue";
import { FontAwesomeIcon } from "@fortawesome/vue-fontawesome";
import {
  faCircleCheck,
  faTriangleExclamation,
  faCircleInfo,
  faCircleExclamation,
  faXmark,
} from "@/plugins/fontawesome-icons";
import i18n from "@/lang";
import type { MessageType } from "./message";

const props = withDefaults(
  defineProps<{
    id: string;
    message: string;
    type?: MessageType;
    duration?: number;
    offset?: number;
    zIndex?: number;
    showClose?: boolean;
    onClose?: () => void;
  }>(),
  {
    type: "info",
    duration: 3000,
    offset: 20,
    zIndex: 2000,
    showClose: false,
  }
);

defineEmits<{ (e: "destroy"): void }>();

// Toasts are mounted independently, outside the application's icon registry.
const icons = {
  success: faCircleCheck,
  warning: faTriangleExclamation,
  info: faCircleInfo,
  error: faCircleExclamation,
};

const top = ref(props.offset);
const visible = ref(true);
let timer: ReturnType<typeof setTimeout> | undefined;
let focused = false;
let hovered = false;

function close() {
  if (!visible.value) return;
  clearTimeout(timer);
  visible.value = false;
  props.onClose?.();
}

function scheduleClose() {
  clearTimeout(timer);
  if (visible.value && props.duration > 0 && !hovered && !focused)
    timer = setTimeout(close, props.duration);
}

function pauseHover(value: boolean) {
  hovered = value;
  scheduleClose();
}

function pauseFocus(value: boolean) {
  focused = value;
  scheduleClose();
}

onMounted(scheduleClose);
onBeforeUnmount(() => clearTimeout(timer));
defineExpose({
  visible,
  close,
  positionAt: (value: number) => {
    top.value = value;
  },
});
</script>

<style scoped>
.custom-message {
  position: fixed;
  left: 50%;
  box-sizing: border-box;
  display: flex;
  gap: 10px;
  align-items: center;
  width: max-content;
  max-width: min(440px, calc(100vw - 32px));
  padding: 11px 14px;
  font-size: 14px;
  font-weight: 500;
  line-height: 1.45;
  color: var(--text-primary, #202123);
  pointer-events: auto;
  background: var(--bg-card, white);
  border: 1px solid var(--border-color, #e5e5e5);
  border-radius: 12px;
  box-shadow: 0 4px 18px rgb(0 0 0 / 10%);
  transform: translateX(-50%);
}

.message-text {
  min-width: 0;
  overflow-wrap: anywhere;
}

.message-icon {
  flex: none;
  font-size: 16px;
  color: var(--text-secondary, #626262);
}

.success .message-icon {
  color: var(--success-color, #168352);
}

.warning .message-icon {
  color: var(--warning-color, #ba780d);
}

.error .message-icon {
  color: var(--danger-color, #d43939);
}

.message-close {
  display: grid;
  flex: none;
  place-items: center;
  width: 28px;
  height: 28px;
  padding: 0;
  margin: -4px -6px -4px 0;
  font-size: 16px;
  color: var(--text-secondary, #626262);
  cursor: pointer;
  background: transparent;
  border: none;
  border-radius: 7px;
}

.message-close:hover {
  color: var(--text-primary, #202123);
  background: var(--bg-hover, rgb(127 127 127 / 10%));
}

.message-close:focus-visible {
  outline: 2px solid currentcolor;
}

@media (prefers-reduced-motion: no-preference) {
  .custom-message {
    transition: top 0.16s ease;
  }

  .message-fade-leave-to {
    opacity: 0;
    transform: translate(-50%, -4px);
  }

  .message-fade-leave-active {
    transition:
      opacity 0.14s ease,
      transform 0.14s ease;
  }
}
</style>
