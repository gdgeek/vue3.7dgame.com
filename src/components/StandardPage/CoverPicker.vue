<template>
  <button
    class="cover-picker"
    :class="previewClass"
    type="button"
    :disabled="!editable"
    :aria-label="editable ? t('ui.chooseCover') : name"
    @click="visible = true"
  >
    <img
      v-if="image && !broken"
      :key="image"
      :src="image"
      :alt="name"
      decoding="async"
      @error="broken = true"
    />
    <span v-else class="preview-placeholder">
      <Picture></Picture>
      <span v-if="editable">{{ t("ui.chooseCover") }}</span>
    </span>
  </button>
  <template v-if="editable">
    <input
      ref="file"
      type="file"
      accept="image/png,image/jpeg"
      hidden
      @change="emit('upload', $event)"
    />
    <CoverSourceDialog
      v-model="visible"
      @library="selectPicture"
      @upload="upload"
    ></CoverSourceDialog>
    <ResourceDialog
      v-if="showLibrary"
      ref="library"
      :multiple="false"
      @selected="emit('selected', $event)"
    ></ResourceDialog>
  </template>
</template>

<script setup lang="ts">
import { defineAsyncComponent, ref, watch } from "vue";
import { Picture } from "@element-plus/icons-vue";
import CoverSourceDialog from "./CoverSourceDialog.vue";
import { useI18n } from "vue-i18n";
import type { CardInfo } from "@/utils/types";

const ResourceDialog = defineAsyncComponent(
  async () => (await import("@/components/MrPP/ResourceDialog.vue")).default
);
const props = defineProps<{
  previewClass: string;
  image?: string;
  name: string;
  editable: boolean;
}>();
const emit = defineEmits<{
  selected: [data: CardInfo];
  upload: [event: Event];
}>();
const { t } = useI18n();
const file = ref<HTMLInputElement>();
const visible = ref(false);
const broken = ref(false);
const showLibrary = ref(false);
const library = ref<InstanceType<typeof ResourceDialog>>();

watch(
  () => props.image,
  () => {
    broken.value = false;
  }
);
watch(
  () => props.editable,
  (editable) => {
    if (!editable) {
      showLibrary.value = false;
      visible.value = false;
    }
  }
);
function upload() {
  visible.value = false;
  file.value?.click();
}
function selectPicture() {
  visible.value = false;
  if (library.value) library.value.openIt({ type: "picture" });
  else showLibrary.value = true;
}
watch(library, (dialog) => {
  if (dialog && props.editable) dialog.openIt({ type: "picture" });
});
</script>

<style scoped lang="scss">
.cover-picker {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  padding: 0;
  color: var(--text-secondary);
  cursor: pointer;
  background: transparent;
  border: none;
  border-radius: inherit;

  &:disabled {
    cursor: default;
  }

  &:focus-visible {
    outline: 2px solid currentcolor;
    outline-offset: -3px;
  }

  &:enabled:hover {
    color: var(--text-primary);
  }

  img {
    width: 100%;
    height: 100%;
    min-height: 0;
    object-fit: contain;
  }
}

.preview-placeholder {
  display: grid;
  gap: 8px;
  place-items: center;
  font-size: 13px;

  svg {
    width: 36px;
    height: 36px;
  }
}
</style>
