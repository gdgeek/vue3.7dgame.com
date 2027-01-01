<template>
  <div class="subtitle-import" aria-live="polite">
    <input
      ref="input"
      type="file"
      accept=".srt,.vtt,.json"
      hidden
      :disabled="busy || reading"
      @change="importFile"
    />
    <span v-if="!cues.length">内嵌双语字幕（可选）</span>
    <span v-else>
      已导入 {{ cues.length }} 条字幕{{ hasTranslation ? "（含译文）" : "" }}
    </span>
    <el-button
      type="primary"
      plain
      round
      :disabled="busy || reading"
      :loading="reading && importTarget === 'original'"
      @click="chooseFile('original')"
    >
      {{ cues.length ? "重选原字幕" : "选择字幕文件" }}
    </el-button>
    <el-button
      v-if="cues.length && !hasTranslation"
      type="primary"
      plain
      round
      :disabled="busy || reading"
      :loading="reading && importTarget === 'translation'"
      @click="chooseFile('translation')"
    >
      导入译文
    </el-button>
    <el-button
      v-if="cues.length"
      link
      :disabled="busy || reading"
      @click="clear"
    >
      移除字幕
    </el-button>
    <small v-if="!cues.length">SRT、VTT、JSON，最多 512 KB</small>
    <small v-else-if="!hasTranslation">译文需与原文时间轴一致</small>
    <small v-else>重选原字幕会替换当前原文并移除译文</small>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from "vue";
import { Message } from "@/components/Dialog";
import {
  mergeAdjacentSubtitles,
  mergeSubtitleTranslation,
  parseSubtitleFile,
  type SubtitleCue,
} from "@/utils/audioSubtitles";

const props = defineProps<{ busy: boolean }>();
const input = ref<HTMLInputElement>();
type ImportTarget = "original" | "translation";
const importTarget = ref<ImportTarget>("original");
const cues = shallowRef<SubtitleCue[]>([]);
const hasTranslation = computed(() =>
  cues.value.some((cue) => cue.translation)
);
const reading = ref(false);
let disposed = false;
onBeforeUnmount(() => {
  disposed = true;
});

function clear() {
  cues.value = [];
}

function chooseFile(target: ImportTarget) {
  if (props.busy || reading.value) return;
  importTarget.value = target;
  input.value?.click();
}

async function importFile(event: Event) {
  const picker = event.target as HTMLInputElement;
  const file = picker.files?.[0];
  picker.value = "";
  if (!file || props.busy || reading.value) return;
  reading.value = true;
  try {
    if (file.size > 512 * 1024) throw new Error("字幕文件不能超过 512 KB");
    const text = await file.text();
    if (disposed) return;
    const imported = parseSubtitleFile(text);
    if (importTarget.value === "translation") {
      cues.value = mergeSubtitleTranslation(cues.value, imported);
    } else {
      cues.value = mergeAdjacentSubtitles(imported);
      const merged = imported.length - cues.value.length;
      if (merged) Message.success(`已自动合并 ${merged} 个相邻字幕片段`);
    }
  } catch (error) {
    if (!disposed)
      Message.error(error instanceof Error ? error.message : String(error));
  } finally {
    reading.value = false;
  }
}

defineExpose({ cues, reading, clear });
</script>

<style scoped>
.subtitle-import {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
  align-items: center;
  margin-bottom: 16px;
}

.subtitle-import small {
  color: var(--text-secondary, #64748b);
}
</style>
