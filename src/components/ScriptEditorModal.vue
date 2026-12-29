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
          <div v-if="verse" class="script-editor-modal-header">
            <div class="script-editor-modal-header__context">
              <el-link :href="sceneEditorLink" :underline="false">{{
                verse.name
              }}</el-link>
              <EditorModeTag
                mode="script"
                :label="String($t('route.project.scriptEditor'))"
                :dirty="hasUnsavedChanges"
              ></EditorModeTag>
            </div>

            <el-button-group>
              <el-button
                v-if="saveable"
                type="primary"
                size="small"
                :disabled="blocked"
                @click="save"
              >
                <font-awesome-icon class="icon" icon="save"></font-awesome-icon>
                {{ $t("verse.view.script.save") }}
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
                        v-if="saveable"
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
                        {{ $t("verse.view.script.save") }}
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
                <UnityPreviewDialog
                  ref="unityPreviewDialog"
                  v-model="unityPreviewVisible"
                  :frame-visible="unityPreviewFrameVisible"
                  :frame-key="unityPreviewFrameKey"
                  :src="unityPreviewSrc"
                  @close="handleUnityPreviewClosed"
                  :state="unityPreviewState"
                  @retry="unityPreview.retry"
                  @frame-load="handleUnityPreviewLoad"
                ></UnityPreviewDialog>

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
                  :title="t('route.project.scriptEditor')"
                  :key="editorFrameKey"
                  style="width: 100%; height: 100%; padding: 0; margin: 0"
                  id="editor"
                  ref="editor"
                  :src="src"
                ></iframe>
              </el-main>
            </el-tab-pane>
            <el-tab-pane
              :label="$t('verse.view.script.code')"
              :disabled="blocked"
              name="script"
            >
              <el-card v-if="activeName === 'script'" class="box-card">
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
                          >{{ $t("copy.title") }}</el-button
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
import { logger } from "@/utils/logger";
import { hasPublishableSceneContent } from "@/utils/versePublish";
import { ref, computed, watch } from "vue";
import {
  getVerse,
  putVerseCode,
  type meta,
  type VerseData,
  type VerseMetasWithJsCode,
} from "@/api/v1/verse";
import { useI18n } from "vue-i18n";
import { Message, MessageBox } from "@/components/Dialog";
import { takePhoto } from "@/api/v1/verse";
import pako from "pako";
import {
  useScriptEditorBase,
  type EditorPostPayload,
} from "@/composables/useScriptEditorBase";
import { saveWithResourceInfo } from "@/services/repairResourceInfo";
import { useUserStore } from "@/store/modules/user";
import { CopyDocument, FullScreen, Aim } from "@element-plus/icons-vue";
import UnityPreviewDialog from "@/components/UnityPreviewDialog.vue";
import EditorModeTag from "@/components/EditorModeTag.vue";
import { useUnityPreviewBridge } from "@/composables/useUnityPreviewBridge";
import {
  normalizeUnityPreviewVerseLua,
  readUnityPreviewMetaJavaScriptCode,
} from "@/utils/unityPreviewLua";
import {
  cloneForUnityPreview,
  normalizeUnityPreviewData,
  normalizeUnityPreviewMetas,
  UNITY_PREVIEW_VERSE_EXPAND,
} from "@/utils/unityPreviewPayload";

// Props
interface Props {
  modelValue: boolean;
  verseId: number;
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

const dialogTitle = computed(() => {
  if (props.title) return props.title;
  if (verse.value) return `${verse.value.name} - 脚本编辑器`;
  return "脚本编辑器";
});

// Verse 专有状态
const verse = ref<VerseData>();
const verseMetasWithJsCodeData = ref<VerseMetasWithJsCode>();
const verseMetasWithLuaCodeData = ref<VerseMetasWithJsCode>();
const metasJavaScriptCode = ref("");
const map = new Map<string, Array<{ uuid: string; title: string }>>();

const { t } = useI18n();
const userStore = useUserStore();

const sceneEditorLink = computed(() => {
  const editorLabel = t("route.project.sceneEditor");
  const titleText = verse.value?.name
    ? `${editorLabel}【${verse.value.name}】`
    : editorLabel;
  return `/verse/scene?id=${props.verseId}&title=${encodeURIComponent(titleText)}`;
});

const saveable = computed(() => verse.value?.editable ?? false);

type VerseEntityNode = {
  parameters?: { uuid?: string; title?: string; meta_id?: string | number };
  children?: {
    modules?: VerseEntityNode[];
    entities?: VerseEntityNode[];
  };
};

type VerseMetaEventItem = { title: string; uuid: string };
type VerseMeta = {
  id: number | string;
  name?: string;
  title?: string;
  events?: {
    inputs?: VerseMetaEventItem[];
    outputs?: VerseMetaEventItem[];
  };
};

const readSavedEditorSnapshot = () => {
  if (!verse.value) return null;
  let blocklyData = verse.value.verseCode?.blockly || "{}";
  blocklyData = decompressBlockly(blocklyData);
  return {
    blocklyData: JSON.parse(blocklyData),
    js: verse.value.verseCode?.js || "",
    lua: verse.value.verseCode?.lua || "",
  };
};

const initEditor = () => {
  if (!verse.value) return;
  if (!isReady()) return;

  try {
    let blocklyData = verse.value.verseCode?.blockly || "{}";
    blocklyData = decompressBlockly(blocklyData);
    const savedData = JSON.parse(blocklyData);
    const savedCode = {
      js: verse.value.verseCode?.js || "",
      lua: verse.value.verseCode?.lua || "",
    };
    initializeSavedSnapshot(
      {
        js: savedCode.js,
        lua: savedCode.lua,
        blocklyData: savedData,
      },
      `verse:${verse.value.id}`
    );
    const initState = getEditorInitState();
    if (!initState) return;
    postMessage("INIT", {
      token: null,
      config: {
        style: ["base", "verse"],
        parameters: {
          index: verse.value!.id,
          resource: resource.value,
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
    logger.error("Fail to decompress or parse data:", error);
  }
};

const postScript = async (message: EditorPostPayload) => {
  if (!verse.value) {
    const errorMessage = t("verse.view.script.error1");
    Message.error(errorMessage);
    throw new Error(errorMessage);
  }
  if (!verse.value.editable) {
    const errorMessage = t("verse.view.script.error2");
    Message.error(errorMessage);
    throw new Error(errorMessage);
  }

  let blocklyData = JSON.stringify(message.data);
  if (blocklyData.length > 1024 * 2) {
    const uint8Array = pako.deflate(blocklyData);
    const base64Str = btoa(String.fromCharCode.apply(null, uint8Array));
    blocklyData = `compressed:${base64Str}`;
  }

  const owner = verse.value;
  const actor = userStore.userInfo?.id;
  const session = getEditorInitState()?.hostSessionId;
  const isCurrent = () =>
    visible.value &&
    verse.value === owner &&
    props.verseId === owner.id &&
    owner.editable &&
    userStore.userInfo?.id === actor &&
    getEditorInitState()?.hostSessionId === session;
  await saveWithResourceInfo(
    { kind: "scene", data: owner.data, metas: owner.metas },
    actor,
    isCurrent,
    () =>
      putVerseCode(owner.id, {
        blockly: blocklyData,
        js: message.js,
        lua: message.lua,
      })
  );

  if (!isCurrent()) return;
  Message.success(t("verse.view.script.success"));
  emit("saved");

  if (!hasPublishableSceneContent(verse.value)) {
    Message.warning(t("verse.view.sceneEditor.emptySceneCannotPublish"));
    return;
  }

  MessageBox.confirm(
    t("verse.view.sceneEditor.saveAndPublishConfirm"),
    t("verse.view.sceneEditor.publishScene"),
    {
      confirmButtonText: t("verse.view.sceneEditor.confirm"),
      cancelButtonText: t("verse.view.sceneEditor.cancel"),
      type: "warning",
    }
  )
    .then(async () => {
      if (!isCurrent()) return;
      await takePhoto(owner.id, undefined, isCurrent);
      Message({
        type: "success",
        message: t("verse.view.sceneEditor.publishSuccess"),
      });
    })
    .catch(() => {
      Message({
        type: "info",
        message: t("verse.view.sceneEditor.publishCanceled"),
      });
    });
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
  unsavedBlocklyData,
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
  luaLocalVar: "verse",
  i18nKeys: {
    error1: "verse.view.script.error1",
    error3: "verse.view.script.error3",
    info: "verse.view.script.info",
    leaveMessage1: "verse.view.script.leave.message1",
    leaveMessage2: "verse.view.script.leave.message2",
    leaveConfirm: "verse.view.script.leave.confirm",
    leaveCancel: "verse.view.script.leave.cancel",
    leaveError: "verse.view.script.leave.error",
    leaveInfo: "verse.view.script.leave.info",
  },
  onPost: postScript,
  onReady: initEditor,
  canSave: () => Boolean(verse.value?.editable),
});

const resource = computed(() => {
  const inputs: Array<{ title: string; index: string; uuid: string }> = [];
  const outputs: Array<{ title: string; index: string; uuid: string }> = [];
  const metas = (verse.value?.metas || []) as unknown as VerseMeta[];
  metas.forEach((meta) => {
    const events = meta.events || {};
    const inputsList = events.inputs || [];
    const outputsList = events.outputs || [];
    const instances: Array<{ uuid: string; title: string }> =
      map.get(meta.id.toString()) || [];
    const effectiveInstances = instances.length
      ? instances
      : [
          {
            uuid: meta.id?.toString() || "",
            title: meta.name || meta.title || "meta",
          },
        ];
    effectiveInstances.forEach((instance) => {
      outputsList.forEach((input) => {
        inputs.push({
          title: `${instance.title}:${input.title}`,
          index: instance.uuid,
          uuid: input.uuid,
        });
      });
      inputsList.forEach((output) => {
        outputs.push({
          title: `${instance.title}:${output.title}`,
          index: instance.uuid,
          uuid: output.uuid,
        });
      });
    });
  });
  return { events: { inputs, outputs } };
});

const ensureUnityPreviewRuntimeData = async () => {
  if (verseMetasWithLuaCodeData.value) return;
  if (!props.verseId) return;

  const response = await getVerse(
    props.verseId,
    UNITY_PREVIEW_VERSE_EXPAND,
    "lua"
  );
  verseMetasWithLuaCodeData.value =
    response.data as unknown as VerseMetasWithJsCode;
};

const buildUnityPreviewPayload = () => {
  const runtimeData =
    verseMetasWithLuaCodeData.value ?? verseMetasWithJsCodeData.value;

  return {
    protocolVersion: 1,
    source: "xrugc-web-script-editor",
    sceneType: "verse",
    scene: {
      id: verse.value?.id ?? props.verseId,
      uuid: verse.value?.uuid ?? null,
      name: verse.value?.name ?? "",
      description: verse.value?.description ?? "",
      data: normalizeUnityPreviewData(
        runtimeData?.data ?? verse.value?.data ?? null
      ),
    },
    resources: cloneForUnityPreview(runtimeData?.resources ?? []),
    metas: normalizeUnityPreviewMetas(runtimeData?.metas ?? []),
    script: {
      blockly: cloneForUnityPreview(unsavedBlocklyData.value),
      lua: normalizeUnityPreviewVerseLua(LuaCode.value),
      javascript: JavaScriptCode.value,
      metasJavaScript: metasJavaScriptCode.value,
    },
  };
};

const unityPreview = useUnityPreviewBridge({
  ensureRuntimeData: ensureUnityPreviewRuntimeData,
  buildPayload: buildUnityPreviewPayload,
  canOpen: () => (verse.value ? true : "场景数据尚未加载完成"),
  notifyError: (message) => Message.error(message),
});
const unityPreviewDialog = unityPreview.dialogRef;
const unityPreviewVisible = unityPreview.visible;
const unityPreviewFrameVisible = unityPreview.frameVisible;
const unityPreviewFrameKey = unityPreview.frameKey;
const unityPreviewSrc = unityPreview.src;
const unityPreviewState = unityPreview.runtimeState;
const handleUnityPreviewLoad = unityPreview.handleLoad;
const handleUnityPreviewClosed = unityPreview.handleClosed;

async function loadSession(id: number, signal: AbortSignal) {
  activeName.value = "blockly";
  verse.value = undefined;
  map.clear();
  const options = { skipErrorMessage: true };
  const [response, responseLua, responseJs] = await Promise.all([
    getVerse(id, "metas, module, share, verseCode", "lua", signal, options),
    getVerse(id, UNITY_PREVIEW_VERSE_EXPAND, "lua", signal, options),
    getVerse(id, UNITY_PREVIEW_VERSE_EXPAND, "js", signal, options),
  ]);
  if (signal.aborted) return;
  if ([response, responseLua, responseJs].some((item) => item.data?.id !== id))
    throw new Error("Unexpected scene");
  verse.value = response.data;
  verseMetasWithJsCodeData.value =
    responseJs.data as unknown as VerseMetasWithJsCode;
  verseMetasWithLuaCodeData.value =
    responseLua.data as unknown as VerseMetasWithJsCode;
  metasJavaScriptCode.value = (verseMetasWithJsCodeData.value.metas as meta[])
    .map((m) => readUnityPreviewMetaJavaScriptCode(m))
    .join("\n");

  if (verse.value && verse.value.data) {
    const data = verse.value.data;
    (data as VerseEntityNode).children?.modules?.forEach((module) => {
      if (!module.parameters?.meta_id || !module.parameters?.uuid) return;
      const key = module.parameters.meta_id.toString();
      const entry = {
        uuid: module.parameters.uuid,
        title: module.parameters.title || "",
      };
      const arr = map.get(key) || [];
      arr.push(entry);
      map.set(key, arr);
    });
  }
  const snapshot = readSavedEditorSnapshot();
  if (!snapshot) throw new Error("Missing script snapshot");
  beginEditorSession(snapshot, `verse:${id}`);
}

const { available, blocked, failed, progress, retry } = useScriptSession({
  owner: () => (props.modelValue ? props.verseId : null),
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

.button-icon {
  margin-right: 4px;
}

.unity-preview-trigger-button {
  height: 30px;
  padding: 0 13px;
  font-weight: 500;
  color: var(--primary-color, #06a7ee);
  background: var(--bg-card, #fff);
  border: 1px solid var(--primary-color, #06a7ee);
  border-radius: 8px;
  box-shadow: none;
}

.unity-preview-trigger-button:hover,
.unity-preview-trigger-button:focus {
  color: var(--primary-color, #06a7ee);
  background: var(--primary-light, rgb(3 169 244 / 10%));
  border-color: var(--primary-color, #06a7ee);
  box-shadow: none;
}

.unity-preview-trigger-button:active {
  color: var(--primary-color, #06a7ee);
  background: var(--primary-light, rgb(3 169 244 / 14%));
  border-color: var(--primary-color, #06a7ee);
  box-shadow: none;
}

.unity-preview-trigger-button .button-icon {
  color: currentcolor;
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
