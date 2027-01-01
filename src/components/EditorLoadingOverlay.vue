<template>
  <Transition :css="false" @leave="fadeOut">
    <div
      v-if="visible"
      class="editor-loading-overlay"
      :class="{ 'is-preview': preview, 'is-error': failed }"
      role="status"
      aria-live="polite"
      :aria-label="message"
      :aria-busy="!failed"
    >
      <div class="editor-loading-card">
        <div class="editor-loading-mark" aria-hidden="true">
          <FontAwesomeIcon
            :class="{ 'editor-loading-spinner': !failed && !preview }"
            :icon="failed ? faCloudArrowDown : icons[mode]"
          ></FontAwesomeIcon>
        </div>
        <div class="editor-loading-copy">
          <p class="editor-loading-title">{{ title }}</p>
          <p v-if="detail" class="editor-loading-work" :title="detail">
            {{ detail }}
          </p>
        </div>
        <div
          v-if="!failed"
          class="editor-loading-track"
          :class="{ 'is-waiting': !percentage }"
          :style="{ '--fraction': (percentage ?? 0) / 100 }"
        >
          <progress
            class="editor-loading-progress"
            :value="percentage ?? undefined"
            max="100"
            :aria-label="t('common.editorLoading.progressLabel')"
          >
            <template v-if="percentage !== null">{{ percentage }}%</template>
          </progress>
        </div>
        <button v-else type="button" @click="$emit('retry')">
          {{ t("common.editorLoading.retry") }}
        </button>
      </div>
    </div>
  </Transition>
</template>

<script setup lang="ts">
import { computed, onActivated, onDeactivated, ref } from "vue";
import { useI18n } from "vue-i18n";
import { FontAwesomeIcon } from "@fortawesome/vue-fontawesome";
import {
  faCloudArrowDown,
  faCode,
  faCube,
  faLayerGroup,
} from "@fortawesome/free-solid-svg-icons";
import type { EditorLoadProgress } from "@/utils/editorLoadProgress";

const icons = { scene: faLayerGroup, entity: faCube, script: faCode };
const props = withDefaults(
  defineProps<{
    mode?: "scene" | "entity" | "script";
    blocked: boolean;
    failed: boolean;
    editable?: boolean;
    progress?: EditorLoadProgress;
  }>(),
  { mode: "script" }
);
defineEmits<{ retry: [] }>();
const { t } = useI18n();
const active = ref(true);
const visible = computed(() => props.blocked && active.value);
const preview = computed(
  () =>
    !props.failed &&
    props.progress?.previewReady === true &&
    (props.progress.phase === "assets" || props.progress.phase === "finishing")
);
const message = computed(() =>
  t(
    props.failed
      ? "common.editorLoading.failed"
      : "common.editorLoading.message"
  )
);
const title = computed(() => {
  if (props.failed) return message.value;
  if (preview.value && props.editable)
    return t("common.editorLoading.layoutReady");
  return t(`common.editorLoading.preparing.${props.mode}`);
});
const percentage = computed(() => {
  const p = props.progress;
  return p?.phase === "assets" &&
    p.total !== null &&
    p.total > 0 &&
    p.completed !== null
    ? Math.floor((p.completed / p.total) * 100)
    : null;
});
const detail = computed(() => {
  const p = props.progress;
  if (props.failed) return t("common.editorLoading.workFailed");
  // The handshake and data fetch are one short wait. Avoid rapidly cycling
  // technical stage names or announcing every counter update.
  if (p?.phase === "assets" && p.currentItem) {
    const work = t(`common.editorLoading.stages.${p.currentKind ?? "assets"}`);
    return `${work} · ${p.currentItem}`;
  }
  if (preview.value && props.editable)
    return t("common.editorLoading.transformHint");
  return "";
});

function fadeOut(el: Element, done: () => void) {
  if (
    !active.value ||
    !el.animate ||
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  ) {
    done();
    return;
  }
  // Never wait for an animation to enable the canvas or bring a very short
  // load back into view. Fade only the opacity that is already on screen.
  const node = el as HTMLElement;
  node.style.pointerEvents = "none";
  node.setAttribute("aria-hidden", "true");
  const opacity = getComputedStyle(node).opacity;
  if (opacity === "0") return done();
  const fade = node.animate([{ opacity }, { opacity: 0 }], {
    duration: 160,
    easing: "ease-out",
    fill: "forwards",
  });
  fade.finished.then(done, done);
}

onActivated(() => {
  active.value = true;
});
onDeactivated(() => {
  active.value = false;
});
</script>

<style scoped>
.editor-loading-overlay {
  --accent: var(--primary-color, var(--el-color-primary, #3478df));
  --surface: var(--bg-card, var(--el-bg-color-overlay, #fff));
  --ink: var(--text-primary, var(--el-text-color-primary, #17263d));

  position: absolute;
  inset: 0;
  z-index: 2;
  overflow: hidden;
  color: var(--ink);
  border-radius: inherit;
  animation: reveal 200ms ease-out 160ms both;
}

.editor-loading-overlay::before {
  position: absolute;
  inset: 0;
  content: "";
  background:
    radial-gradient(ellipse at center, var(--surface) 0%, transparent 72%),
    radial-gradient(
        color-mix(in srgb, var(--accent) 11%, transparent) 0.8px,
        transparent 1px
      )
      center / 20px 20px,
    color-mix(in srgb, var(--surface) 95%, var(--accent));
  transition: opacity 240ms ease;
}

.editor-loading-card {
  position: absolute;
  top: 50%;
  left: 50%;
  display: grid;
  gap: 16px;
  justify-items: center;
  width: min(320px, calc(100% - 32px));
  text-align: center;
  transform: translate(-50%, -50%);
}

.editor-loading-mark {
  display: grid;
  place-items: center;
  width: 56px;
  height: 56px;
  font-size: 26px;
  color: var(--accent);
  background: color-mix(in srgb, var(--surface) 88%, var(--accent));
  border-radius: 18px;
  box-shadow: 0 8px 36px color-mix(in srgb, var(--accent) 13%, transparent);
}

.editor-loading-spinner {
  animation: breathe 3.6s ease-in-out infinite;
}

.editor-loading-copy {
  min-width: 0;
  max-width: 100%;
}

.editor-loading-title,
.editor-loading-work {
  margin: 0;
  line-height: 1.55;
}

.editor-loading-title {
  font-size: 16px;
  font-weight: 600;
}

.editor-loading-work {
  margin-top: 4px;
  overflow: hidden;
  font-size: 13px;
  color: color-mix(in srgb, var(--ink) 74%, var(--surface));
  text-overflow: ellipsis;
  white-space: nowrap;
}

.editor-loading-track {
  position: relative;
  width: 164px;
  max-width: 100%;
  height: 3px;
  overflow: hidden;
  background: color-mix(in srgb, var(--accent) 13%, transparent);
  border-radius: 4px;
}

.editor-loading-track::after {
  position: absolute;
  inset: 0;
  content: "";
  background: var(--accent);
  border-radius: inherit;
  transition: transform 360ms ease-out;
  transform: scaleX(var(--fraction));
  transform-origin: left;
}

.editor-loading-track.is-waiting::after {
  background: linear-gradient(90deg, transparent, var(--accent), transparent);
  animation: glimmer 3.8s ease-in-out infinite alternate;
}

.editor-loading-progress {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
}

.is-preview {
  pointer-events: none;
}

.is-preview::before {
  opacity: 0;
}

/* Dissolve into the corner without sweeping across selected objects. */
.is-preview .editor-loading-card {
  top: 48px;
  left: 14px;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 10px;
  place-items: center start;
  width: fit-content;
  max-width: min(288px, calc(100% - 28px));
  padding: 10px 14px 11px 11px;
  overflow: hidden;
  text-align: left;
  background: color-mix(in srgb, var(--surface) 96%, transparent);
  border: 1px solid color-mix(in srgb, var(--ink) 9%, transparent);
  border-radius: 12px;
  box-shadow: 0 3px 16px rgb(10 31 63 / 9%);
  transform: none;
  animation: settle 240ms ease-out both;
}

.is-preview .editor-loading-mark {
  width: 32px;
  height: 32px;
  font-size: 16px;
  border-radius: 10px;
  box-shadow: none;
}

.is-preview .editor-loading-title {
  font-size: 13px;
}

.is-preview .editor-loading-work {
  margin-top: 1px;
  font-size: 12px;
}

.is-preview .editor-loading-track {
  position: absolute;
  bottom: 0;
  width: 100%;
  height: 2px;
}

.is-error {
  animation: none;
}

.is-error .editor-loading-work {
  white-space: normal;
}

button {
  padding: 8px 18px;
  font-size: 14px;
  font-weight: 600;
  color: var(--ink);
  cursor: pointer;
  background: color-mix(in srgb, var(--accent) 12%, var(--surface));
  border: 1px solid color-mix(in srgb, var(--accent) 32%, transparent);
  border-radius: var(--control-radius, 8px);
}

button:hover {
  background: color-mix(in srgb, var(--accent) 19%, var(--surface));
}

@keyframes reveal {
  from {
    opacity: 0;
  }

  to {
    opacity: 1;
  }
}

@keyframes settle {
  from {
    opacity: 0;
    transform: translateY(-4px);
  }

  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@keyframes breathe {
  0%,
  100% {
    opacity: 0.84;
    transform: translateY(1px);
  }

  50% {
    opacity: 1;
    transform: translateY(-2px);
  }
}

@keyframes glimmer {
  from {
    opacity: 0.45;
    transform: translateX(-48%);
  }

  to {
    opacity: 0.8;
    transform: translateX(48%);
  }
}

@media (prefers-reduced-motion: reduce) {
  .editor-loading-overlay,
  .editor-loading-overlay::before,
  .editor-loading-overlay .editor-loading-card,
  .editor-loading-spinner,
  .editor-loading-track::after,
  .editor-loading-track.is-waiting::after {
    transition: none;
    animation: none;
  }

  .editor-loading-track.is-waiting::after {
    transform: none;
  }
}
</style>
