<template>
  <div v-if="cues.length" class="inline-caption" :class="resource.type">
    <Transition name="subtitle-fade">
      <p v-if="lines.length">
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
watch([player, () => props.resource.id], clear);
useEventListener(player, ["timeupdate", "seeking"], () => {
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

.inline-caption span {
  display: block;
}

.inline-caption span + span {
  font-size: 12px;
}
</style>
