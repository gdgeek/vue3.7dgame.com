<template>
  <component
    :is="embedded ? 'section' : 'dialog'"
    :class="{ embedded }"
    ref="dialog"
    class="xr-preview"
    aria-label="WebXR 测试"
    @cancel.prevent="emit('close')"
  >
    <header>
      <strong>WebXR 测试</strong>
      <span class="scene-name">{{ payload.scene.name }}</span>
      <template v-if="mode">
        <button v-if="listening" @click="stopListening">停止识别</button>
        <button @click="player?.exit()">退出沉浸模式</button>
      </template>
      <template v-else>
        <button
          v-if="commands.length"
          :disabled="!ready"
          :aria-expanded="voiceOpen"
          @click="toggleVoice"
        >
          语音口令
        </button>
        <button :disabled="!ready" @click="player?.reset()">复位视角</button>
        <button :disabled="!ready && !failure" @click="restart">
          重新运行
        </button>
        <button
          v-if="vr"
          class="primary"
          :disabled="!ready"
          @click="player?.enter('immersive-vr')"
        >
          进入 VR
        </button>
        <button
          v-if="ar"
          class="primary"
          :disabled="!ready"
          @click="player?.enter('immersive-ar')"
        >
          进入 AR
        </button>
      </template>
      <button aria-label="关闭 WebXR 测试" class="close" @click="emit('close')">
        ×
      </button>
    </header>
    <div ref="viewport" class="viewport">
      <div v-if="!ready" role="status" class="overlay">
        <span v-if="failure" role="alert">{{ failure }}</span>
        <span v-else>正在加载场景与脚本…</span>
      </div>

      <section v-if="voiceOpen" class="voice" aria-label="语音口令">
        <div>
          <strong>语音口令</strong>
          <button class="close" aria-label="关闭语音口令" @click="closeVoice">
            ×
          </button>
        </div>
        <form @submit.prevent="submitVoice(phrase)">
          <input
            v-model="phrase"
            aria-label="输入口令"
            placeholder="输入口令或点选下方按钮"
            autocomplete="off"
          />
          <button class="primary" :disabled="!phrase.trim()">发送</button>
        </form>
        <p aria-live="polite" :class="{ running: listening }">{{ feedback }}</p>
        <template v-if="listen">
          <div class="capture">
            <button v-if="listening" @click="stopListening">停止识别</button>
            <template v-else>
              <button @click="startListening(false)">说出口令</button>
              <button @click="startListening(true)">持续识别</button>
            </template>
          </div>
          <span
            >{{ offline ? "离线中文模型" : "浏览器本机中文识别" }} ·
            持续识别可带入 VR / AR，关闭面板、退出沉浸或失焦时停止。</span
          >
        </template>
        <span v-else>{{
          checking
            ? "正在准备本机中文识别…"
            : "本地中文识别不可用，请输入或点选口令。"
        }}</span>
        <div class="choices">
          <button
            v-for="command in commands"
            :key="command"
            @click="submitVoice(command)"
          >
            {{ command }}
          </button>
        </div>
      </section>
      <aside v-if="showLog" aria-label="运行日志">
        <h3>运行日志</h3>
        <span v-if="!logs.length">暂无输出</span>
        <p
          v-for="entry in logs"
          :key="entry.id"
          :class="{ warning: entry.issue }"
        >
          {{ entry.text }}
        </p>
      </aside>
    </div>
    <footer>
      <span :class="{ running: ready }">{{
        failure ? "已停止" : ready ? (mode ? "沉浸模式" : "桌面预览") : "加载中"
      }}</span>
      <span class="hint">{{
        vr || ar
          ? "拖动空白处旋转视角，滚轮缩放"
          : "当前浏览器未检测到可用的 AR / VR 设备，可用鼠标或触屏测试"
      }}</span>
      <button
        :aria-expanded="showLog"
        :class="{ warning: issues > 0 }"
        @click="
          closeVoice();
          showLog = !showLog;
        "
      >
        运行日志 {{ issues ? "· " + issues + " 条提示" : logs.length || "" }}
      </button>
    </footer>
  </component>
</template>
<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, watch } from "vue";
import type { UnityPreviewPayload } from "@/utils/unityPreviewPayload";
import { localVoice, type Listen } from "@/webxr/voice";
import { startPreview, type Mode } from "@/webxr/player";
const props = defineProps<{
  embedded?: boolean;
  payload: UnityPreviewPayload;
  schools?: ReadonlyMap<string, Blob>;
}>();
const emit = defineEmits<{
  close: [];
  status: [running: boolean, error: string];
}>();
const dialog = ref<HTMLDialogElement>();
const viewport = ref<HTMLElement>();
const failure = ref("");
const ready = ref(false);
watch([ready, failure], ([running, error]) => emit("status", running, error));
const showLog = ref(false);
const issues = ref(0);
const logs = ref<{ text: string; issue: boolean; id: number }[]>([]);
const mode = ref<Mode | null>(null);
const vr = ref(false),
  ar = ref(false);
let player: ReturnType<typeof startPreview> | undefined;

const commands = ref<string[]>([]);
const voiceOpen = ref(false);
const phrase = ref("");
const feedback = ref("");
const checking = ref(false);
const listen = ref<Listen>();
const listening = ref(false);
const offline = ref(false);
let continuous = false;
let panel: AbortController | undefined;
let cancel: (() => void) | undefined;
let panelVersion = 0;

function stopListening() {
  if (!listening.value) return;
  listening.value = continuous = false;
  cancel?.();
  cancel = undefined;
  feedback.value = "已停止识别";
}

function closeVoice() {
  panelVersion++;
  voiceOpen.value = false;
  stopListening();
  panel?.abort();
  panel = undefined;
  listen.value = undefined;
  offline.value = false;
  feedback.value = phrase.value = "";
}

async function toggleVoice() {
  if (voiceOpen.value) return closeVoice();
  showLog.value = false;
  voiceOpen.value = true;
  const current = ++panelVersion;
  checking.value = true;
  panel = new AbortController();
  const { signal } = panel;
  try {
    let available = await localVoice();
    if (signal.aborted) return;
    if (
      import.meta.env.VITE_WEBXR_OFFLINE_ZH === "true" &&
      !available &&
      window.isSecureContext &&
      typeof navigator.mediaDevices?.getUserMedia === "function" &&
      typeof window.AudioWorkletNode === "function"
    ) {
      const { offlineVoice } = await import("@/webxr/offlineVoice");
      available = await offlineVoice(
        player?.voiceCommands ?? commands.value,
        signal
      );
      if (!signal.aborted) offline.value = true;
    }
    if (!signal.aborted) listen.value = available;
  } catch {
    if (!signal.aborted)
      feedback.value = "离线语音模型加载失败，仍可输入口令。";
  } finally {
    if (current === panelVersion) checking.value = false;
  }
}

function submitVoice(text: string, fromSpeech = false) {
  if (!fromSpeech) stopListening();
  phrase.value = text.trim();
  if (!phrase.value) return;
  const sent = fromSpeech
    ? player?.sendVoice(phrase.value, true)
    : player?.sendVoice(phrase.value);
  feedback.value = sent
    ? `「${phrase.value}」已发送至 ${sent} 个节点`
    : "没有活动节点响应，请检查口令和节点状态。";
}

function startListening(repeat: boolean) {
  if (listening.value || !listen.value) return;
  const current = panelVersion;
  continuous = repeat;
  feedback.value = "请说出口令…";
  listening.value = true;
  try {
    cancel = listen.value((text) => {
      if (current !== panelVersion || !listening.value) return;
      if (!repeat || !text) {
        listening.value = continuous = false;
        cancel = undefined;
      }
      if (text) submitVoice(text, true);
      else feedback.value = "识别已结束，请检查麦克风权限或重新开始。";
    }, repeat);
  } catch {
    listening.value = false;
    feedback.value = "无法启动本机识别，请输入口令。";
  }
}

let count = 0;
const restart = () => {
  closeVoice();
  player?.dispose();
  ready.value = false;
  failure.value = "";
  issues.value = 0;
  logs.value = [];
  mode.value = null;
  try {
    player = startPreview(
      viewport.value!,
      props.payload,
      {
        commandsChanged(next) {
          commands.value = next;
          if (!next.length) closeVoice();
        },
        ready() {
          ready.value = true;
        },
        failed(text) {
          closeVoice();
          ready.value = false;
          failure.value = text;
          mode.value = null;
        },
        log(text, issue = false) {
          if (issue) issues.value++;
          logs.value.unshift({ id: ++count, text, issue });
          if (logs.value.length > 100) logs.value.pop();
        },
        presenting(next) {
          if (!next || !continuous || !listening.value) closeVoice();
          mode.value = next;
        },
      },
      props.schools
    );
    commands.value = player.voiceCommands;
  } catch (e) {
    failure.value = e instanceof Error ? e.message : "WebXR 初始化失败";
  }
};
function visibilityChanged() {
  if (document.hidden) stopListening();
}
onMounted(() => {
  document.addEventListener("visibilitychange", visibilityChanged);
  window.addEventListener("pagehide", stopListening);
  window.addEventListener("blur", stopListening);
  if (!props.embedded) dialog.value?.showModal();
  restart();
  for (const [type, supported] of [
    ["immersive-vr", vr],
    ["immersive-ar", ar],
  ] as const) {
    void navigator.xr
      ?.isSessionSupported(type)
      .then((ok) => {
        supported.value = ok;
      })
      .catch(() => {});
  }
});
onBeforeUnmount(() => {
  document.removeEventListener("visibilitychange", visibilityChanged);
  window.removeEventListener("pagehide", stopListening);
  window.removeEventListener("blur", stopListening);
  closeVoice();
  player?.dispose();
  if (!props.embedded) dialog.value?.close();
});
</script>
<style scoped>
.xr-preview {
  width: min(1460px, 96vw);
  max-width: 100vw;
  height: 92dvh;
  max-height: 100dvh;
  padding: 0;
  margin: auto;
  overflow: hidden;
  font:
    14px/1.5 system-ui,
    sans-serif;
  color: #eef3fb;
  background: #101722;
  border: 1px solid #394458;
  border-radius: 14px;
}

.xr-preview.embedded {
  width: 100vw;
  height: 100dvh;
  border: 0;
  border-radius: 0;
}

.xr-preview.embedded,
.xr-preview[open] {
  display: grid;
  grid-template-rows: auto 1fr auto;
}

.xr-preview::backdrop {
  background: rgb(5 10 19 / 78%);
}

header,
footer {
  display: flex;
  gap: 10px;
  align-items: center;
  padding: 12px 18px;
}

header strong {
  font-size: 16px;
}

.scene-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  color: #abb9cd;
  text-overflow: ellipsis;
  white-space: nowrap;
}

button {
  padding: 6px 12px;
  font: inherit;
  color: inherit;
  cursor: pointer;
  background: #263144;
  border: 1px solid transparent;
  border-radius: 7px;
}

button:hover:enabled {
  border-color: #82dcf5;
}

button:disabled {
  cursor: default;
  opacity: 0.5;
}

.primary {
  color: #092330;
  background: #80e0fb;
}

.close {
  padding: 0 8px;
  font-size: 24px;
  background: transparent;
}

.viewport {
  position: relative;
  min-height: 0;
  overflow: hidden;
  background: #1a2231;
}

.viewport :deep(canvas) {
  position: absolute;
  inset: 0;
}

.overlay {
  position: absolute;
  inset: 0;
  z-index: 1;
  display: grid;
  place-items: center;
  padding: 24px;
  text-align: center;
  overflow-wrap: anywhere;
  background: #1a2231;
}

.voice {
  position: absolute;
  top: 12px;
  left: 12px;
  z-index: 2;
  box-sizing: border-box;
  width: min(338px, calc(100% - 24px));
  max-height: calc(100% - 24px);
  padding: 8px 14px 14px;
  overflow: auto;
  overflow-wrap: anywhere;
  background: rgb(9 15 25 / 96%);
  border: 1px solid #394458;
  border-radius: 10px;
}

.voice div,
.voice form {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
}

.voice input {
  flex: 1;
  min-width: 0;
  padding: 6px 9px;
  font: inherit;
  color: inherit;
  background: #141e2f;
  border: 1px solid #526079;
  border-radius: 7px;
}

.voice p {
  margin: 8px 0;
}

.voice span {
  font-size: 12px;
  color: #bfcce0;
}

.voice .choices {
  flex-wrap: wrap;
  justify-content: start;
  margin-top: 12px;
}

aside {
  position: absolute;
  top: 12px;
  right: 12px;
  z-index: 2;
  width: min(360px, 85%);
  max-height: 80%;
  padding: 14px;
  overflow: auto;
  font: 13px/1.6 monospace;
  overflow-wrap: anywhere;
  background: rgb(9 15 25 / 90%);
  border-radius: 9px;
}

aside h3,
aside p {
  margin: 0 0 6px;
}

footer {
  color: #bfcce0;
}

footer button {
  margin-left: auto;
}

.hint {
  margin-left: 8px;
  font-size: 12px;
  color: #a6b3c9;
}

.running {
  color: #72e0c8;
}

.warning {
  color: #ffd38b;
}

@media (width <= 750px) {
  .xr-preview {
    width: 100vw;
    height: 100dvh;
    border: 0;
    border-radius: 0;
  }

  .scene-name,
  .hint {
    display: none;
  }

  header,
  footer {
    flex-wrap: wrap;
    gap: 6px;
    padding: 8px;
  }

  header strong {
    margin-right: auto;
  }

  /* Keep the close target outside the wrapping action buttons. */
  header {
    position: relative;
    padding-right: 50px;
  }

  header > .close {
    position: absolute;
    top: 4px;
    right: 8px;
  }

  button {
    padding: 5px 7px;
    font-size: 12px;
  }
}
</style>
