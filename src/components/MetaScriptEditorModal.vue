<template>
  <el-dialog
    v-model="visible"
    :title="dialogTitle"
    fullscreen
    :show-close="true"
    :close-on-click-modal="false"
    :close-on-press-escape="false"
    :before-close="handleClose"
    class="script-editor-modal"
  >
    <div :aria-busy="blocked && !failed" class="script-editor-content">
      <el-card class="box-card">
        <template #header>
          <div v-if="meta" class="script-editor-modal-header">
            <div class="script-editor-modal-header__context">
              <el-link :href="sceneEditorLink" :underline="false">{{
                meta.title
              }}</el-link>
              <EditorModeTag
                mode="script"
                :label="String($t('route.meta.scriptEditor'))"
                :dirty="hasUnsavedChanges"
              ></EditorModeTag>
            </div>

            <el-button-group>
              <el-button
                type="primary"
                size="small"
                :disabled="blocked"
                @click="save"
              >
                <font-awesome-icon class="icon" icon="save"></font-awesome-icon>
                {{ $t("meta.script.save") }}
              </el-button>
            </el-button-group>
          </div>
        </template>

        <el-container>
          <el-tabs v-model="activeName" type="card" style="width: 100%">
            <el-tab-pane :label="$t('verse.view.script.edit')" name="blockly">
              <el-main
                style="position: relative; height: 70vh; padding: 0; margin: 0"
              >
                <div v-if="!blocked" class="fullscreen-controls">
                  <el-button-group>
                    <el-button
                      class="fullscreen-btn"
                      size="small"
                      type="primary"
                      plain
                      @click="toggleFullscreen"
                    >
                      <el-icon>
                        <FullScreen v-if="!isFullscreen"></FullScreen>
                        <Aim v-else></Aim>
                      </el-icon>
                    </el-button>
                    <template v-if="isFullscreen">
                      <el-button
                        size="small"
                        type="primary"
                        @click="showFullscreenCode('lua')"
                      >
                        Lua
                      </el-button>
                      <el-button
                        size="small"
                        color="#F7DF1E"
                        style="margin-right: 10px"
                        @click="showFullscreenCode('javascript')"
                      >
                        JavaScript
                      </el-button>
                      <el-button
                        size="small"
                        type="primary"
                        style="margin-right: 50px"
                        :disabled="blocked"
                        @click="save"
                      >
                        <font-awesome-icon
                          class="icon"
                          icon="save"
                        ></font-awesome-icon>
                        {{ $t("meta.script.save") }}
                      </el-button>
                    </template>
                  </el-button-group>
                </div>

                <el-dialog
                  v-model="showCodeDialog"
                  :title="codeDialogTitle"
                  fullscreen
                  :show-close="true"
                  :close-on-click-modal="false"
                  :close-on-press-escape="true"
                >
                  <div class="code-dialog-content">
                    <el-card :class="isDark ? 'dark-theme' : 'light-theme'">
                      <div v-highlight>
                        <div class="code-container2">
                          <el-button
                            class="copy-button2"
                            text
                            @click="copyCode(currentCode)"
                          >
                            <el-icon class="icon">
                              <CopyDocument></CopyDocument>
                            </el-icon>
                            {{ $t("copy.title") }}
                          </el-button>
                          <pre>
                    <code :class="currentCodeType">{{ currentCode }}</code>
                  </pre>
                        </div>
                      </div>
                    </el-card>
                  </div>
                </el-dialog>

                <EditorLoadingOverlay
                  :blocked="blocked"
                  :failed="failed"
                  :progress="progress"
                  @retry="retry"
                ></EditorLoadingOverlay>
                <iframe
                  v-if="available"
                  :inert="blocked || undefined"
                  :tabindex="blocked ? -1 : 0"
                  :title="t('route.meta.scriptEditor')"
                  :key="editorFrameKey"
                  style="width: 100%; height: 100%; padding: 0; margin: 0"
                  id="editor"
                  ref="editor"
                  :src="src"
                ></iframe>
              </el-main>
            </el-tab-pane>
            <el-tab-pane
              :label="$t('verse.view.script.code') || 'Script Code'"
              :disabled="blocked"
              name="script"
            >
              <el-card
                v-if="activeName === 'script'"
                class="box-card"
                :class="isDark ? 'dark-theme' : 'light-theme'"
              >
                <div v-highlight>
                  <el-tabs v-model="languageName">
                    <el-tab-pane label="Lua" name="lua">
                      <template #label>
                        <span style="display: flex; align-items: center">
                          <img
                            src="/lua.png"
                            style="width: 25px; margin-right: 5px"
                            alt=""
                          />
                          <span>Lua</span>
                        </span>
                      </template>
                      <div class="code-container">
                        <el-button
                          class="copy-button"
                          text
                          @click="copyCode(LuaCode)"
                          ><el-icon class="icon">
                            <CopyDocument></CopyDocument> </el-icon
                          >{{ $t("copy.title") || "Copy" }}</el-button
                        >
                        <pre>
                  <code class="lua">{{ LuaCode }}</code>
                </pre>
                      </div>
                    </el-tab-pane>
                    <el-tab-pane label="JavaScript" name="javascript">
                      <template #label>
                        <span style="display: flex; align-items: center">
                          <img
                            src="/javascript.png"
                            style="width: 25px; margin-right: 5px"
                            alt=""
                          />
                          <span>JavaScript</span>
                        </span>
                      </template>
                      <div class="code-container">
                        <el-button
                          class="copy-button"
                          text
                          @click="copyCode(JavaScriptCode)"
                          ><el-icon class="icon">
                            <CopyDocument></CopyDocument> </el-icon
                          >{{ $t("copy.title") }}</el-button
                        >
                        <pre>
                  <code class="javascript">{{ JavaScriptCode }}</code>
                </pre>
                      </div>
                    </el-tab-pane>
                  </el-tabs>
                </div>
              </el-card>
            </el-tab-pane>
          </el-tabs>
        </el-container>
      </el-card>
    </div>
  </el-dialog>
</template>

<script setup lang="ts">
import EditorLoadingOverlay from "@/components/EditorLoadingOverlay.vue";
import { useScriptSession } from "@/composables/useScriptSession";
import vHighlight from "@/directive/highlight";
import { CopyDocument, FullScreen, Aim } from "@element-plus/icons-vue";
import { logger } from "@/utils/logger";
import { ref, computed, watch } from "vue";
import { getMeta, metaInfo, putMetaCode } from "@/api/v1/meta";
import { Message } from "@/components/Dialog";
import { loadScriptResources } from "@/components/Meta/scriptResources";
import type { MetaResourceIndex } from "@/components/Meta/useMetaResourceParser";
import {
  useScriptEditorBase,
  type EditorPostPayload,
} from "@/composables/useScriptEditorBase";
import { saveWithResourceInfo } from "@/services/repairResourceInfo";
import { useUserStore } from "@/store/modules/user";
import pako from "pako";
import { useI18n } from "vue-i18n";
import EditorModeTag from "@/components/EditorModeTag.vue";

// Props
interface Props {
  modelValue: boolean;
  metaId: number;
  title?: string;
  switchRequestToken?: number;
}

const props = withDefaults(defineProps<Props>(), {
  title: "",
});

// Emits
const emit = defineEmits<{
  (e: "update:modelValue", value: boolean): void;
  (e: "saved"): void;
  (e: "switch-accepted"): void;
  (e: "switch-rejected"): void;
}>();

// Visible state
const visible = computed({
  get: () => props.modelValue,
  set: (value) => emit("update:modelValue", value),
});

const { t } = useI18n();
const userStore = useUserStore();

const dialogTitle = computed(() => {
  if (props.title) return props.title;
  if (meta.value) return `${meta.value.title} - 脚本编辑器`;
  return "脚本编辑器";
});

// Meta 专有状态
const meta = ref<metaInfo | null>(null);
let scriptResources: MetaResourceIndex;

const sceneEditorLink = computed(() => {
  const editorLabel = t("route.meta.sceneEditor");
  const titleText = meta.value?.title
    ? `${editorLabel}【${meta.value.title}】`
    : editorLabel;
  return `/meta/scene?id=${props.metaId}&title=${encodeURIComponent(titleText)}`;
});

const readSavedEditorSnapshot = () => {
  if (!meta.value) return null;
  let blocklyData = meta.value.metaCode?.blockly || "{}";
  blocklyData = decompressBlockly(blocklyData);
  return {
    blocklyData: JSON.parse(blocklyData),
    js: meta.value.metaCode?.js || "",
    lua: meta.value.metaCode?.lua || "",
  };
};

const initEditor = () => {
  if (!meta.value) return;
  if (!isReady()) return;

  let blocklyData = meta.value.metaCode?.blockly || "{}";
  try {
    blocklyData = decompressBlockly(blocklyData);
    const savedData = JSON.parse(blocklyData);
    const savedCode = {
      js: meta.value.metaCode?.js || "",
      lua: meta.value.metaCode?.lua || "",
    };
    initializeSavedSnapshot(
      {
        js: savedCode.js,
        lua: savedCode.lua,
        blocklyData: savedData,
      },
      `meta:${meta.value.id}`
    );
    const initState = getEditorInitState();
    if (!initState) return;
    postMessage("INIT", {
      token: null,
      config: {
        style: ["base", "meta"],
        parameters: {
          index: meta.value.id,
          resource: scriptResources,
        },
        data: initState.data,
        code: initState.code,
        persisted: initState.persisted,
        hostSessionId: initState.hostSessionId,
        userInfo: {
          id: userStore.userInfo?.id || null,
          role: userStore.getRole(),
        },
      },
    });
  } catch (error) {
    logger.error("Failed to decompress or parse data:", error);
  }
};

const postScript = async (message: EditorPostPayload) => {
  if (meta.value === null) {
    const errorMessage = t("meta.script.error1");
    Message.error(errorMessage);
    throw new Error(errorMessage);
  }
  if (!meta.value.editable) {
    const errorMessage = t("meta.script.error2");
    Message.error(errorMessage);
    throw new Error(errorMessage);
  }

  let blocklyData = JSON.stringify(message.data);
  if (blocklyData.length > 1024 * 2) {
    const uint8Array = pako.deflate(blocklyData);
    const base64Str = btoa(String.fromCharCode.apply(null, uint8Array));
    blocklyData = `compressed:${base64Str}`;
  }

  const owner = meta.value;
  const actor = userStore.userInfo?.id;
  const session = getEditorInitState()?.hostSessionId;
  const isCurrent = () =>
    visible.value &&
    meta.value === owner &&
    props.metaId === owner.id &&
    owner.editable &&
    userStore.userInfo?.id === actor &&
    getEditorInitState()?.hostSessionId === session;
  await saveWithResourceInfo(
    { kind: "entity", data: owner.data, resources: owner.resources },
    actor,
    isCurrent,
    () =>
      putMetaCode(owner.id, {
        blockly: blocklyData,
        lua: message.lua,
        js: message.js,
      })
  );

  if (!isCurrent()) return;
  Message.success(t("meta.script.success"));
  emit("saved");
};

const {
  activeName,
  languageName,
  LuaCode,
  JavaScriptCode,
  isFullscreen,
  showCodeDialog,
  currentCode,
  currentCodeType,
  codeDialogTitle,
  hasUnsavedChanges,
  editorFrameKey,
  editorContentReady,
  editorTransportReady,
  editorInitFailed,
  reloadEditorFrame,
  editor,
  src,
  isDark,
  toggleFullscreen,
  showFullscreenCode,
  copyCode,
  postMessage,
  beginEditorSession,
  initializeSavedSnapshot,
  getEditorInitState,
  resolveUnsavedChangesBeforeLeave,
  save,
  decompressBlockly,
  isReady,
} = useScriptEditorBase({
  luaLocalVar: "meta",
  i18nKeys: {
    error1: "meta.script.error1",
    error3: "meta.script.error3",
    info: "meta.script.info",
    leaveMessage1: "meta.script.leave.message1",
    leaveMessage2: "meta.script.leave.message2",
    leaveConfirm: "meta.script.leave.confirm",
    leaveCancel: "meta.script.leave.cancel",
    leaveError: "meta.script.leave.error",
    leaveInfo: "meta.script.leave.info",
  },
  onPost: postScript,
  onReady: initEditor,
  canSave: () => Boolean(meta.value?.editable),
});

async function loadSession(id: number, signal: AbortSignal) {
  activeName.value = "blockly";
  meta.value = null;
  const { data } = await getMeta(
    id,
    {
      expand: "cyber,event,share,metaCode",
    },
    signal,
    { skipErrorMessage: true }
  );
  if (signal.aborted) return;
  if (data?.id !== id) throw new Error("Unexpected entity");
  const catalog = await loadScriptResources(data, signal);
  if (signal.aborted) return;
  scriptResources = catalog.index;
  if (catalog.partial) Message.warning(t("tools.partialAnimations"));
  meta.value = data;
  const snapshot = readSavedEditorSnapshot();
  if (!snapshot) throw new Error("Missing script snapshot");
  beginEditorSession(snapshot, `meta:${id}`);
}

const { available, blocked, failed, progress, retry } = useScriptSession({
  owner: () => (props.modelValue ? props.metaId : null),
  read: loadSession,
  frameKey: editorFrameKey,
  connected: editorTransportReady,
  ready: editorContentReady,
  initFailed: editorInitFailed,
  reload: reloadEditorFrame,
});

const handleClose = async () => {
  if (
    await resolveUnsavedChangesBeforeLeave({
      showDiscardInfo: false,
    })
  ) {
    visible.value = false;
  }
};

watch(
  () => props.switchRequestToken,
  async (nextToken, previousToken) => {
    if (!props.modelValue || !nextToken || nextToken === previousToken) return;
    if (
      await resolveUnsavedChangesBeforeLeave({
        showDiscardInfo: false,
      })
    ) {
      emit("switch-accepted");
    } else {
      emit("switch-rejected");
    }
  },
  { flush: "sync" }
);
</script>

<style scoped>
.script-editor-modal-header,
.script-editor-modal-header__context {
  display: flex;
  gap: 10px;
  align-items: center;
}

.script-editor-modal-header {
  justify-content: space-between;
  min-width: 0;
}

.script-editor-modal-header__context {
  min-width: 0;
}

.script-editor-modal :deep(.el-dialog__body) {
  height: calc(100vh - 60px);
  padding: 0;
}

.script-editor-content {
  height: 100%;
  overflow: hidden;
}

.script-editor-content .box-card {
  height: 100%;
  border: none;
}

.icon {
  margin-right: 5px;
}

.code-container {
  position: relative;
}

.copy-button {
  position: absolute;
  top: 20px;
  right: 0;
  z-index: 1;
}

.dark-theme .hljs {
  background-color: rgb(24 24 24) !important;
}

.light-theme .hljs {
  background-color: #fafafa !important;
}

.fullscreen-btn {
  position: absolute;
  top: 2px;
  right: 2px;
  z-index: 100;
}

:fullscreen .el-main {
  height: 100vh !important;
  padding: 0;
}

:fullscreen iframe {
  height: 100vh !important;
}

.code-dialog-content {
  height: 100%;
  overflow: hidden;
}

.code-container2 {
  position: relative;
  max-height: 80vh;
  overflow-y: auto;
}

.copy-button2 {
  position: absolute;
  top: 35px;
  right: 0;
  z-index: 1;
}

.fullscreen-controls {
  position: absolute;
  top: 2px;
  right: 2px;
  z-index: 100;
  padding-right: 10px;
}

.dark-theme :deep(.hljs) {
  background-color: rgb(24 24 24) !important;
}

.light-theme :deep(.hljs) {
  background-color: #fafafa !important;
}
</style>
