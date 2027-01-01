<template>
  <ScriptEditorModal
    v-if="isModalOpen && currentType === 'verse'"
    :key="currentVerseId"
    v-model="isModalOpen"
    :verse-id="currentVerseId"
    :title="currentTitle"
    :switch-request-token="switchRequestToken"
    @saved="handleSaved"
    @switch-accepted="acceptPendingScriptEditor"
    @switch-rejected="rejectPendingScriptEditor"
  ></ScriptEditorModal>
  <MetaScriptEditorModal
    v-if="isModalOpen && currentType === 'meta'"
    :key="currentMetaId"
    v-model="isModalOpen"
    :meta-id="currentMetaId"
    :title="currentTitle"
    :switch-request-token="switchRequestToken"
    @saved="handleSaved"
    @switch-accepted="acceptPendingScriptEditor"
    @switch-rejected="rejectPendingScriptEditor"
  ></MetaScriptEditorModal>
</template>

<script setup lang="ts">
import ScriptEditorModal from "./ScriptEditorModal.vue";
import MetaScriptEditorModal from "./MetaScriptEditorModal.vue";
import { useScriptEditorModal } from "@/composables/useScriptEditorModal";

const {
  isModalOpen,
  currentVerseId,
  currentMetaId,
  currentType,
  currentTitle,
  handleSaved,
  switchRequestToken,
  acceptPendingScriptEditor,
  rejectPendingScriptEditor,
} = useScriptEditorModal();
</script>
