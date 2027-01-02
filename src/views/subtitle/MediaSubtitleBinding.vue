<template>
  <template v-if="canEdit">
    <SubtitleBindingEditor
      v-if="domain.subtitleEnabled"
      :key="resource.id"
      :media-id="resource.id"
      @changed="notifyMediaSubtitles(resource)"
    ></SubtitleBindingEditor>
    <section class="inline-subtitles" aria-label="内嵌双语字幕">
      <div>
        <strong>内嵌双语字幕</strong>
        <span>{{ count ? count + " 条" : "未添加" }}</span>
      </div>
      <el-button size="small" round @click="edit">编辑双语字幕</el-button>
    </section>
    <AudioSubtitleDialog
      v-if="opened"
      v-model="opened"
      :resource-id="resource.id"
      :media-type="resource.type === 'video' ? 'video' : 'audio'"
      @saved="onSaved"
    ></AudioSubtitleDialog>
  </template>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from "vue";
import type { ResourceInfo } from "@/api/v1/resources/model";
import { useDomainStore } from "@/store/modules/domain";
import { useUserStore } from "@/store/modules/user";
import { notifyMediaSubtitles } from "@/composables/useMediaSubtitleUpdates";
import { readAudioSubtitles } from "@/utils/audioSubtitles";

const SubtitleBindingEditor = defineAsyncComponent(
  () => import("./SubtitleBindingEditor.vue")
);
const AudioSubtitleDialog = defineAsyncComponent(
  () => import("@/components/subtitles/AudioSubtitleDialog.vue")
);
const props = defineProps<{
  resource: ResourceInfo;
  player: HTMLMediaElement | null;
}>();
const emit = defineEmits<{
  edit: [];
  saved: [id: number, patch: Pick<ResourceInfo, "info">];
}>();
const domain = useDomainStore();
const user = useUserStore();
const opened = ref(false);
const count = computed(() => readAudioSubtitles(props.resource.info).length);
// The domain switch controls the standalone SRT library. Inline cues belong to the media.
const canEdit = computed(() => {
  const username = user.userInfo?.userData?.username;
  return (
    user.isUserPermissionGreater("admin") &&
    !!username &&
    username === props.resource.author?.username &&
    ["audio", "video"].includes(props.resource.type)
  );
});
watch([() => props.resource.id, canEdit], () => (opened.value = false));

function edit() {
  props.player?.pause();
  emit("edit");
  opened.value = true;
}
function onSaved({ id, info }: ResourceInfo) {
  if (props.resource.id !== id || !canEdit.value) return;
  notifyMediaSubtitles(props.resource);
  emit("saved", id, { info });
}
</script>

<style scoped>
.inline-subtitles {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 12px;
}

.inline-subtitles strong {
  font-size: 14px;
}

.inline-subtitles span {
  margin-left: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
