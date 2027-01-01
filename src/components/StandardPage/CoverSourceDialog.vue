<template>
  <el-dialog
    v-model="visible"
    :title="t('imageSelector.selectImageMethod')"
    width="min(420px, calc(100vw - 32px))"
    align-center
    :close-on-click-modal="false"
    append-to-body
    destroy-on-close
  >
    <div class="cover-options">
      <button type="button" class="selection-card" @click="emit('library')">
        <FolderOpened></FolderOpened>
        <span>
          <strong>{{ t("imageSelector.selectFromResource") }}</strong>
          {{ t("imageSelector.selectFromResourceDesc") }}
        </span>
      </button>
      <button type="button" class="selection-card" @click="emit('upload')">
        <Upload></Upload>
        <span>
          <strong>{{ t("imageSelector.uploadLocal") }}</strong>
          {{ t("imageSelector.uploadLocalDesc") }}
        </span>
      </button>
    </div>
  </el-dialog>
</template>

<script setup lang="ts">
import { FolderOpened, Upload } from "@element-plus/icons-vue";
import { useI18n } from "vue-i18n";

const { t } = useI18n();
const visible = defineModel<boolean>({ required: true });
const emit = defineEmits<{ library: []; upload: [] }>();
</script>

<style scoped lang="scss">
.cover-options {
  display: grid;
  gap: 8px;
}

.selection-card {
  display: flex;
  gap: 14px;
  align-items: center;
  padding: 14px;
  font-size: 13px;
  line-height: 1.6;
  color: var(--text-secondary);
  text-align: start;
  cursor: pointer;
  background: var(--bg-card);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);

  &:hover,
  &:focus-visible {
    background: var(--bg-hover);
  }

  svg {
    flex: 0 0 24px;
    width: 24px;
    height: 24px;
  }

  strong {
    display: block;
    font-size: 14px;
    font-weight: 500;
    color: var(--text-primary);
  }
}
</style>
