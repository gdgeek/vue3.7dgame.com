<template>
  <div v-if="cues.length" class="inline-caption" :class="resource.type">
    <Transition name="subtitle-fade" mode="out-in">
      <p
        v-if="lines.length"
        :key="resource.type === 'audio' ? lines.join('\n') : undefined"
        :tabindex="resource.type === 'audio' ? 0 : undefined"
      >
        <span v-for="(line, i) in lines" :key="i">{{ line }}</span>
      </p>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useEventListener } from "@vueuse/core";
import type { ResourceInfo } from "@/api/v1/resources/model";
import { readAudioSubtitles, subtitleLinesAt } from "@/utils/audioSubtitles";

const props = defineProps<{
  resource: ResourceInfo;
  player: HTMLMediaElement | null;
}>();
const time = ref(-1);
const cues = computed(() => readAudioSubtitles(props.resource.info));
const lines = computed(() => subtitleLinesAt(cues.value, time.value));
const player = computed(() => props.player);
const clear = () => (time.value = -1);
// pause() may queue a final timeupdate after the editor has opened.
let waitForPlayback = false;
function clearForEdit() {
  waitForPlayback = true;
  clear();
}
defineExpose({ clearForEdit });
watch([player, () => props.resource.id], () => {
  waitForPlayback = false;
  clear();
});
useEventListener(player, ["play", "seeking", "timeupdate"], (event) => {
  if (waitForPlayback && event.type === "timeupdate") return;
  waitForPlayback = false;
  time.value = player.value?.currentTime ?? -1;
});
useEventListener(player, ["ended", "emptied"], clear);
useEventListener(player, "pause", () => {
  if (props.resource.type === "audio") clear();
});
</script>

<style scoped>
.inline-caption {
  display: flex;
  flex: 0 0 48px;
  align-items: center;
  justify-content: center;
  width: 100%;
  pointer-events: none;
}

.inline-caption.video {
  position: absolute;
  bottom: 48px;
  left: 0;
}

.inline-caption p {
  max-width: 94%;
  padding: 4px 8px;
  margin: 0;
  font-size: 14px;
  line-height: 1.35;
  color: #fff;
  text-align: center;
  overflow-wrap: anywhere;
  white-space: pre-line;
  background: rgb(0 0 0 / 78%);
  border-radius: 5px;
}

.inline-caption.audio p {
  box-sizing: border-box;
  max-height: 48px;
  overflow-y: auto;
  overscroll-behavior: contain;
  pointer-events: auto;
}

.inline-caption span {
  display: block;
}

.inline-caption span + span {
  font-size: 12px;
}
</style>
