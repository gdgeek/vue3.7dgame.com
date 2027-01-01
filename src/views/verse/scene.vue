<template>
  <div class="verse-scene" :aria-busy="editorLoading.getState().loading">
    <KnightDataDialog
      v-if="legacyCompatibilityEnabled"
      ref="knightDataRef"
    ></KnightDataDialog>
    <MetaDialog @selected="selected" ref="metaDialogRef"></MetaDialog>
    <PrefabDialog
      v-if="legacyCompatibilityEnabled"
      @selected="selectedPrefab"
      ref="prefabDialogRef"
    ></PrefabDialog>
    <el-container>
      <el-main
        class="editor-container"
        v-bind="{ 'aria-busy': editorLoading.getState().loading }"
      >
        <EditorLoadingOverlay
          mode="scene"
          :blocked="!editorLoading.ready.value"
          :failed="editorLoading.status.value === 'error'"
          :progress="editorLoading.progress.value"
          :editable="canInteract"
          @retry="retryEditor"
        ></EditorLoadingOverlay>
        <div class="content" ref="frameSlot">
          <iframe
            v-if="!usingRetainedFrame"
            :key="editorFrameKey"
            :title="t('route.project.sceneEditor')"
            id="editor"
            ref="editor"
            :inert="!canInteract || undefined"
            :tabindex="canInteract ? 0 : -1"
            :src="src"
            class="content"
            height="100%"
            width="100%"
            allow="xr-spatial-tracking; fullscreen; autoplay; clipboard-read; clipboard-write;"
          ></iframe>
        </div>
      </el-main>
    </el-container>
    <VerseScriptDrawer
      v-if="!isOrganizationView"
      ref="scriptDrawer"
      :verse-id="id"
      :title="verse?.name || ''"
      :scene-data="scriptSceneData"
      :before-publish="saveSceneBeforeScriptPublish"
      @closed="handleScriptDrawerClosed"
      @saved="handleScriptSaved"
      @state-change="handleScriptStateChange"
    ></VerseScriptDrawer>
    <PublicationHistoryDialog
      v-if="!isOrganizationView"
      v-model="publicationHistoryVisible"
      :scene-id="id"
      :actor-id="userStore.userInfo?.id"
    ></PublicationHistoryDialog>
    <ScriptDraftDialog
      :model-value="versionDialogVisible"
      :editor-loading="editorLoading.getState().loading"
      :editor-blocked="!editorLoading.ready.value"
      :versions="draftVersions"
      :auto-save-enabled="autoSaveEnabled"
      :auto-save-interval-seconds="autoSaveIntervalSeconds"
      @update:model-value="versionDialogVisible = $event"
      @update:auto-save-enabled="autoSaveEnabled = $event"
      @update:auto-save-interval-seconds="autoSaveIntervalSeconds = $event"
      @clear-history="clearDraftHistory"
      @restore="restoreDraftVersion"
    ></ScriptDraftDialog>
    <WebXRPreviewFrame v-if="webxrEnabled" :preview="xr"></WebXRPreviewFrame>
    <UnityPreviewDialog
      v-else
      ref="unityPreviewDialog"
      v-model="unityPreviewVisible"
      :frame-visible="unityPreviewFrameVisible"
      :frame-key="unityPreviewFrameKey"
      :src="unityPreviewSrc"
      @close="handleUnityPreviewClosed"
      :state="unityPreviewState"
      @retry="runSceneRuntimePreview"
      @frame-load="handleUnityPreviewLoad"
    ></UnityPreviewDialog>
  </div>
</template>

<script setup lang="ts">
import {
  useScriptPersistenceGuard,
  scriptPersistenceVersion,
} from "@/composables/useScriptPersistenceGuard";
import type { ScriptDrawerStateChange } from "@/components/script-drawer-types";
import PublicationHistoryDialog from "@/components/MrPP/PublicationHistoryDialog.vue";
import {
  createWriteOptions,
  applyWriteRevision,
  type WriteOptions,
} from "@/api/v1/write-contract";
import { getScenePublication } from "@/api/v1/write-protocol";
import { applySceneScriptSave } from "@/utils/sceneScriptSave";
import { writeOptionsForPreview } from "@/services/webmcp/operation-context";
import { readBackScenePublication } from "@/utils/scenePublicationAcknowledgement";
import { useScenePublicationScope } from "@/composables/useScenePublicationScope";
import { WebMcpCompletionError } from "@/services/webmcp/completion-result";
import {
  sceneWriteFailure,
  writeFailureMessageKey,
} from "@/services/webmcp/scene-write-failure";
import EditorLoadingOverlay from "@/components/EditorLoadingOverlay.vue";
import { retryNewEditorConnection } from "@/services/webmcp/scene-plan-connection";
import { useEditorLoading } from "@/composables/useEditorLoading";
import { useEditorDataPrefetch } from "@/composables/useEditorDataPrefetch";
import { useEditorPreviewRecovery } from "@/composables/useEditorPreviewRecovery";
import { createIframeRpc } from "@/utils/iframeRpc";
import {
  useIframeInitialization,
  type IframeInitializationTicket,
} from "@/composables/useIframeInitialization";
import { logger } from "@/utils/logger";
import { hasPublishableSceneContent } from "@/utils/versePublish";
import { saveThenPublishScene } from "@/utils/scenePublish";
import { takePhoto } from "@/api/v1/verse";
import {
  onBeforeRouteLeave,
  onBeforeRouteUpdate,
  useRoute,
  useRouter,
} from "vue-router";
import {
  computed,
  onMounted,
  onBeforeMount,
  onBeforeUnmount,
  ref,
  watch,
} from "vue";
import PrefabDialog from "@/components/MrPP/PrefabDialog.vue";
import MetaDialog from "@/components/MrPP/MetaDialog.vue";
import KnightDataDialog from "@/components/MrPP/KnightDataDialog.vue";
import ScriptDraftDialog from "@/components/ScriptDraftDialog.vue";
import { Message } from "@/components/Dialog";
import {
  putVerse,
  getVerse,
  type meta,
  type VerseData,
  type VerseMetasWithJsCode,
} from "@/api/v1/verse";
import { getMeta, getMetas } from "@/api/v1/meta";
import type { JsonValue } from "@/api/v1/types/common";
import { isLegacyPrefabFlag, legacyPrefabForm } from "@/utils/legacyPrefab";
import { getPrefab } from "@/api/v1/prefab";
import { useAppStore } from "@/store/modules/app";
import { useDomainStore } from "@/store/modules/domain";
import { saveWithResourceInfo } from "@/services/repairResourceInfo";
import { useUserStore } from "@/store/modules/user";
import { useSettingsStore } from "@/store/modules/settings";
import { ThemeEnum } from "@/enums/ThemeEnum";
import VerseScriptDrawer from "@/components/VerseScriptDrawer.vue";
import { useSceneWorkspaceWebMcp } from "@/composables/useSceneWorkspaceWebMcp";
import env from "@/environment";
import { useFileStore } from "@/store/modules/config";
import {
  useEditorVersionToolbar,
  type EditorToolbarStatus,
} from "@/composables/useEditorVersionToolbar";
import type {
  ScriptDraftVersion,
  ScriptSaveTrigger,
} from "@/composables/useScriptEditorBase";
import type { MetaInfo } from "@/api/v1/types/meta";
import { useIframeMessaging } from "@/composables/useIframeMessaging";
import authClient from "@/services/auth/authClient";
import {
  hasParkedScene,
  parkSceneFrame,
  takeSceneFrame,
  sceneSnapshot,
  probeRetainedScene,
  type RetainedScene,
} from "./retainedSceneFrame";
import { useSceneSaveGuard } from "@/composables/useSceneSaveGuard";
import {
  isStudioEditorEmbedRoute,
  useStudioEditorBridge,
} from "@/composables/useStudioEditorBridge";
import { confirmEditorSave } from "@/utils/confirmEditorSave";
import { VERSE_SCENE_EXPAND, buildVerseEditorInitConfig } from "./sceneSpace";
import WebXRPreviewFrame from "@/components/WebXRPreviewFrame.vue";
import UnityPreviewDialog from "@/components/UnityPreviewDialog.vue";
import { useUnityPreviewBridge } from "@/composables/useUnityPreviewBridge";
import {
  normalizeUnityPreviewVerseLua,
  readUnityPreviewMetaJavaScriptCode,
} from "@/utils/unityPreviewLua";
import { webxrEnabled, usePreviewWindow } from "@/webxr/previewWindow";
import { normalizeLegacyScene } from "@/webxr/legacy";
import {
  cloneForUnityPreview,
  normalizeUnityPreviewData,
  normalizeUnityPreviewMetas,
  readUnityPreviewVerseCode,
  UNITY_PREVIEW_VERSE_EXPAND,
  type UnityPreviewPayload,
} from "@/utils/unityPreviewPayload";
import {
  buildSceneModuleList,
  registerSceneEditorWebMcpTools,
  validateScene,
  type SceneEditorLiveState,
} from "@/services/webmcp/scene-editor-tools";
import type {
  SceneEntityPlacementPreview,
  SceneModuleTransform,
} from "@/services/webmcp/scene-entity-placement-tools";
import type {
  SceneModuleTransformPatch,
  SceneModuleTransformPreview,
  SceneModuleTransformSnapshot,
} from "@/services/webmcp/scene-module-transform-tools";
import type {
  SceneModulePropertyPatch,
  SceneModulePropertyPreview,
  SceneModulePropertySnapshot,
} from "@/services/webmcp/scene-module-property-tools";
import type { SceneModuleDeletionPreview } from "@/services/webmcp/scene-module-deletion-tools";
import { checkSceneReadiness } from "@/services/webmcp/scene-reliability-tools";
import type { ScenePublicationPreview } from "@/services/webmcp/scene-publication-tools";

// 组件状态
const userStore = useUserStore();
const appStore = useAppStore();
const settingsStore = useSettingsStore();
const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const editor = ref<HTMLIFrameElement>();
const frameSlot = ref<HTMLDivElement>();
const usingRetainedFrame = ref(hasParkedScene());
let checkingFrame: AbortController | null = null;
let frameToPark: RetainedScene | undefined;
let initializedScope: string | null = null;
let initializedSnapshot: string | null = null;
import qs from "querystringify";
const isOrganizationView = computed(() => route.query.scope === "organization");
const saveable = computed(
  () => !isOrganizationView.value && Boolean(verse.value?.editable)
);
let unsavedCheckPollingTimer: number | null = null;
const editorFrameKey = ref(0);
let webMcpLifecycle: AbortController | null = null;
const isRestoringDraft = ref(false);
const versionDialogVisible = ref(false);
const draftVersions = ref<ScriptDraftVersion[]>([]);
const autoSaveEnabled = ref(true);
const DEFAULT_AUTO_SAVE_INTERVAL_SECONDS = 300;
const DRAFT_SETTINGS_VERSION = 2;
const autoSaveIntervalSeconds = ref(DEFAULT_AUTO_SAVE_INTERVAL_SECONDS);
const isSavingVersion = ref(false);
const isPublishingVerse = ref(false);
const lastSaveTrigger = ref<ScriptSaveTrigger | null>(null);
const lastSavedAt = ref<string | null>(null);
const pendingRestorePayload = ref<VerseEditorPayload | null>(null);
let currentSaveTrigger: ScriptSaveTrigger = "manual";
let autoSaveTimer: number | null = null;

const publicationHistoryVisible = ref(false);
const toolbarOwner = "verse-scene-editor";
const { registerToolbar, updateToolbarStatus, unregisterToolbar } =
  useEditorVersionToolbar();

const activateToolbar = () => {
  registerToolbar(toolbarOwner, {
    status: toolbarStatus.value,
    getLoadingState: editorLoading.getState,
    onOpen: isOrganizationView.value
      ? null
      : () => {
          if (editorLoading.ready.value) openVersionDialog();
        },
    onRunPreview: () => {
      if (editorLoading.ready.value) runSceneRuntimePreview();
    },
    isPreparingWebXR: webxrEnabled ? () => xr.preparing.value : null,
    onSave: () =>
      editorLoading.ready.value && saveable.value
        ? requestManualSceneSave()
        : undefined,
    onPublish: () => publishSceneFromToolbar(),
    canStudioWrite: () =>
      isStudioEditorEmbedRoute(route) &&
      saveable.value &&
      !isPublishingVerse.value &&
      !isSavingVersion.value,
    onOpenScript: isOrganizationView.value
      ? null
      : () => {
          if (editorLoading.ready.value) void openScriptDrawer();
        },
    onOpenPublications: isOrganizationView.value
      ? null
      : () => {
          publicationHistoryVisible.value = true;
        },
  });
};
const toolbarStatus = computed<EditorToolbarStatus>(() => {
  if (isSavingVersion.value) return "saving";
  if (pendingRestorePayload.value || hasUnsavedChangesBeforeUnload.value) {
    return "dirty";
  }
  if (lastSaveTrigger.value === "auto" && lastSavedAt.value) {
    return "autosaved";
  }
  return "saved";
});

const safeClone = <T,>(value: T): T => {
  try {
    return structuredClone(value);
  } catch {
    return JSON.parse(JSON.stringify(value));
  }
};

const buildSceneDraftStorageKey = computed(() =>
  Number.isFinite(id.value) ? `scene-draft:verse:${id.value}` : null
);

const buildSceneDraftSettingsKey = computed(() =>
  buildSceneDraftStorageKey.value
    ? `${buildSceneDraftStorageKey.value}:settings`
    : null
);

// 对话框引用
const knightDataRef = ref<InstanceType<typeof KnightDataDialog>>();
const prefabDialogRef = ref<InstanceType<typeof PrefabDialog>>();
const metaDialogRef = ref<InstanceType<typeof MetaDialog>>();

const scriptDrawer = ref<InstanceType<typeof VerseScriptDrawer>>();
const scriptSceneData = ref<unknown>();
const scriptDrawerActive = ref(false);
let sceneViewActive = true;
let openingScriptDrawer: Promise<void> | null = null;
const invalidateScriptPreview = () => {
  verseMetasWithLuaCodeData.value = undefined;
  verseMetasWithJsCodeData.value = undefined;
};
const scriptPersistence = useScriptPersistenceGuard(() => {
  const scene = verse.value;
  return {
    id: scene?.id ?? null,
    revision: scene?.serverRevision ?? null,
    scriptVersion: scriptPersistenceVersion(scene?.verseCode),
    session: getHostSessionId(),
  };
});
const handleScriptStateChange = (change: ScriptDrawerStateChange) => {
  if (
    !sceneViewActive ||
    !saveable.value ||
    !scriptDrawerActive.value ||
    change.editorKey !== id.value
  )
    return;
  scriptPersistence.update(change);
};

const handleScriptSaved = (result: unknown) => {
  if (
    !sceneViewActive ||
    !saveable.value ||
    !scriptDrawerActive.value ||
    verse.value?.id !== id.value
  )
    return;
  if (applySceneScriptSave(verse.value, result)) {
    scriptPersistence.clear();
    invalidateScriptPreview();
  }
};
const assertScriptPersisted = () => {
  const script = scriptDrawer.value?.getState();
  if (
    scriptPersistence.needsPersistence.value ||
    (script?.open &&
      (script.needsPersistence || !script.ready || script.saving))
  ) {
    throw new Error("请先保存当前 Blockly 工作区，再运行或发布场景");
  }
};
const saveSceneBeforeScriptPublish = async () => {
  if (!saveable.value) throw new Error("当前场景仅供查看");
  const ownerId = id.value;
  const ownerSession = getHostSessionId();
  const assertOwner = () => {
    if (
      !sceneViewActive ||
      ownerId !== id.value ||
      ownerSession !== getHostSessionId()
    )
      throw new Error("场景工作区已切换，请重新发现工具");
    assertScriptPersisted();
  };
  assertOwner();
  const live = await getLiveSceneState();
  assertOwner();
  if (live.loading) throw new Error("场景仍在加载，请稍后重试");
  if (live.changed || pendingRestorePayload.value) {
    if (!(await requestSceneSave("manual")))
      throw new Error("场景保存失败，已取消发布");
  }
  assertOwner();
  return getSceneServerModel()?.serverRevision;
};
const openScriptDrawerOrThrow = (assertActive: () => void = () => {}) => {
  assertActive();
  if (openingScriptDrawer) return openingScriptDrawer.then(assertActive);
  const ownerId = id.value;
  const ownerSession = getHostSessionId();
  const assertOwner = () => {
    assertActive();
    if (isOrganizationView.value) throw new Error("组织场景仅供查看");
    if (
      !sceneViewActive ||
      ownerId !== id.value ||
      ownerSession !== getHostSessionId()
    )
      throw new Error("场景工作区已切换，请重新发现工具");
  };
  openingScriptDrawer = (async () => {
    assertOwner();
    if (!scriptDrawer.value) throw new Error("场景工作区尚未准备完成");
    if (scriptDrawerActive.value) {
      scriptDrawer.value.open();
      return;
    }
    closeWebXRPreview();
    await unityPreview.close();
    assertOwner();
    const live = await getLiveSceneState();
    assertOwner();
    if (live.loading) throw new Error("场景仍在加载，请稍后重试");
    scriptSceneData.value = safeClone(live.verse);
    scriptDrawerActive.value = true;
    webMcpLifecycle?.abort();
    webMcpRpc.cancel();
    scriptDrawer.value.open();
  })().finally(() => {
    openingScriptDrawer = null;
  });
  return openingScriptDrawer;
};
const openScriptDrawer = () => {
  if (!editorLoading.ready.value) return;
  return openScriptDrawerOrThrow().catch((error) => {
    if (!editorLoading.ready.value) return;
    ElMessage.error(error instanceof Error ? error.message : String(error));
  });
};
const handleScriptDrawerClosed = () => {
  scriptDrawerActive.value = false;
  invalidateScriptPreview();
  registerPageWebMcpTools();
};

const id = computed(() => parseInt(route.query.id as string));

useSceneWorkspaceWebMcp({
  ownerId: () => id.value,
  getContext: () => ({
    sceneId: Number.isFinite(id.value) ? id.value : null,
    sceneName: verse.value?.id === id.value ? (verse.value.name ?? null) : null,
    activeEditor: scriptDrawerActive.value ? "scene-script" : "scene",
    scene: {
      ...editorLoading.getState(),
      ready:
        sceneViewActive &&
        verse.value?.id === id.value &&
        editorLoading.ready.value,
      dirty:
        hasUnsavedChangesBeforeUnload.value ||
        Boolean(pendingRestorePayload.value),
      saving: isSavingVersion.value,
    },
    script: {
      ...(scriptDrawer.value?.getState() ?? {
        open: false,
        ready: false,
        dirty: false,
        saving: false,
        tab: null,
      }),
      needsPersistence:
        scriptPersistence.needsPersistence.value ||
        Boolean(
          scriptDrawer.value?.getState().open &&
            scriptDrawer.value?.getState().needsPersistence
        ),
    },
  }),
  openScriptEditor: openScriptDrawerOrThrow,
  closeScriptEditor: async (assertActive) => {
    if (openingScriptDrawer) await openingScriptDrawer;
    assertActive();
    return (await scriptDrawer.value?.close(assertActive)) ?? true;
  },
  onRegistrationError: (toolName, error) => {
    logger.warn(
      `WebMCP workspace tool registration failed: ${toolName}`,
      error
    );
  },
});

const src = computed(() => {
  const query: Record<string, string | number> = {
    language: appStore.language,
    v: env.buildVersion,
    api: env.api,
  };

  const url =
    `${env.editor.replace(/\/+$/, "")}/three.js/editor/verse-editor.html` +
    qs.stringify(query, true);

  return url;
});

const verseMetasWithLuaCodeData = ref<VerseMetasWithJsCode>();
const verseMetasWithJsCodeData = ref<VerseMetasWithJsCode>();

const ensureUnityPreviewRuntimeData = async (signal?: AbortSignal) => {
  if (verseMetasWithLuaCodeData.value && verseMetasWithJsCodeData.value) return;
  if (!Number.isFinite(id.value)) return;

  const requestedId = id.value;
  const [responseLua, responseJs] = await Promise.all([
    getVerse(requestedId, UNITY_PREVIEW_VERSE_EXPAND, "lua", signal),
    getVerse(requestedId, UNITY_PREVIEW_VERSE_EXPAND, "js", signal),
  ]);
  if (signal?.aborted || requestedId !== id.value) return;
  verseMetasWithLuaCodeData.value =
    responseLua.data as unknown as VerseMetasWithJsCode;
  verseMetasWithJsCodeData.value =
    responseJs.data as unknown as VerseMetasWithJsCode;
};

const buildUnityPreviewPayload = (): UnityPreviewPayload => {
  const runtimeData =
    verseMetasWithLuaCodeData.value ?? verseMetasWithJsCodeData.value;
  const scriptJsRuntimeData =
    verseMetasWithJsCodeData.value ?? verseMetasWithLuaCodeData.value;
  const luaCode = readUnityPreviewVerseCode(runtimeData, "lua");
  const jsCode = readUnityPreviewVerseCode(scriptJsRuntimeData, "javascript");
  const metasJavaScriptCode = (
    (scriptJsRuntimeData?.metas ?? []) as unknown as meta[]
  )
    .map((item) => readUnityPreviewMetaJavaScriptCode(item))
    .join("\n");

  return {
    protocolVersion: 1,
    source: "xrugc-web-scene-editor",
    sceneType: "verse",
    scene: {
      id: verse.value?.id ?? id.value,
      uuid: verse.value?.uuid ?? runtimeData?.uuid ?? null,
      name: verse.value?.name ?? runtimeData?.name ?? "",
      description: verse.value?.description ?? runtimeData?.description ?? "",
      data: normalizeUnityPreviewData(
        runtimeData?.data ?? verse.value?.data ?? null
      ),
    },
    resources: cloneForUnityPreview(runtimeData?.resources ?? []) ?? [],
    metas: normalizeUnityPreviewMetas(runtimeData?.metas ?? []),
    script: {
      blockly: null,
      lua: normalizeUnityPreviewVerseLua(luaCode),
      javascript: jsCode,
      metasJavaScript: metasJavaScriptCode,
    },
  };
};

const unityPreview = useUnityPreviewBridge({
  ensureRuntimeData: ensureUnityPreviewRuntimeData,
  buildPayload: buildUnityPreviewPayload,
  canOpen: () => {
    if (!verse.value || verse.value.id !== id.value)
      return "场景数据尚未加载完成";
    return verse.value.viewable ? true : "当前账号没有预览此场景的权限";
  },
  notifyError: (message) => ElMessage.error(message),
});
const unityPreviewDialog = unityPreview.dialogRef;
const unityPreviewVisible = unityPreview.visible;
const unityPreviewFrameVisible = unityPreview.frameVisible;
const unityPreviewFrameKey = unityPreview.frameKey;
const unityPreviewSrc = unityPreview.src;
const unityPreviewState = unityPreview.runtimeState;
const handleUnityPreviewLoad = unityPreview.handleLoad;
const handleUnityPreviewClosed = unityPreview.handleClosed;

const xr = usePreviewWindow(t);
let previewRequest = 0;
const closeWebXRPreview = () => {
  previewRequest++;
  xr.close();
};

const checkPublicationResources = async () => {
  const report = await checkSceneReadiness({
    getContext: () => ({
      scene: verse.value,
      dirty:
        hasUnsavedChangesBeforeUnload.value ||
        Boolean(pendingRestorePayload.value),
      loading: !editorLoading.ready.value,
      ready: editorLoading.ready.value,
    }),
    getLiveState: getLiveSceneState,
    readEntityForReadiness: async (entityId: number) =>
      (await getMeta(entityId, { expand: "resources,metaCode" })).data,
  });
  if (!report.metadataReady)
    throw new Error(`资源发布前检查未通过：${report.blockers.join("；")}`);
  return report;
};

const getSceneRuntimePreviewStatus = () => ({
  sceneId: Number.isFinite(id.value) ? id.value : null,
  sceneName: verse.value?.name ?? null,
  ...(webxrEnabled ? xr.status() : unityPreview.runtimeState.value),
});

const domainStore = useDomainStore();
const legacyCompatibilityEnabled = computed(
  () => domainStore.legacyCompatibilityEnabled
);

const verse = ref<VerseData | null>(null);
const sceneScope = () => {
  const actor = userStore.userInfo?.id;
  if (
    !actor ||
    !Number.isSafeInteger(id.value) ||
    isOrganizationView.value ||
    isStudioEditorEmbedRoute(route)
  )
    return null;
  return JSON.stringify([
    authClient.getSessionVersion(),
    actor,
    userStore.getRole(),
    id.value,
    src.value,
    settingsStore.theme,
    legacyCompatibilityEnabled.value,
  ]);
};
const pushVerseToEditor = (
  nextVerse: VerseData,
  ticket: IframeInitializationTicket | null = editorInitialization.begin()
) => {
  if (!ticket || !editorInitialization.isCurrent(ticket)) return;
  webMcpRpc.cancel("编辑器正在重新初始化");
  initializedScope = sceneScope();
  initializedSnapshot = initializedScope ? sceneSnapshot(nextVerse) : null;
  editorInitialization.send(ticket, {
    token: null,
    config: {
      features: { legacyCompatibility: legacyCompatibilityEnabled.value },
      ...buildVerseEditorInitConfig({
        id: id.value,
        verse: nextVerse,
        saveable: saveable.value,
        user: {
          id: userStore.userInfo?.id || null,
          role: userStore.getRole(),
        },
      }),
    },
  });
  registerPageWebMcpTools();
};

// 刷新场景数据
const refresh = async () => {
  const ticket = editorInitialization.begin();
  if (!ticket) return;
  editorLoading.setPhase("data");
  webMcpRpc.cancel("编辑器正在重新初始化");
  try {
    await editorData.consume(ticket, (data) => {
      if (!editorInitialization.isCurrent(ticket)) return;
      verse.value = data;
      pushVerseToEditor(verse.value, ticket);
    });
  } catch (error) {
    editorInitialization.fail(ticket);
    if (editorInitialization.isCurrent(ticket)) {
      logger.error(error);
      if (!editorInitialization.isReady())
        editorLoading.fail("data-load-failed");
    }
  }
};

// 向编辑器发送消息
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const toMetaId = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number.parseInt(value, 10);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};

const pickMetaNameFromPayload = (payload: Record<string, unknown>): string => {
  const candidates = [
    payload.meta_title,
    payload.meta_name,
    payload.title,
    payload.name,
    payload.metaTitle,
    payload.metaName,
  ];
  const found = candidates.find(
    (value) => typeof value === "string" && value.trim().length > 0
  );
  return typeof found === "string" ? found.trim() : "";
};

const buildMetaSceneTitle = (
  metaId: number,
  payload: Record<string, unknown>
): string => {
  const payloadName = pickMetaNameFromPayload(payload);
  const matchedMeta = Array.isArray(verse.value?.metas)
    ? verse.value?.metas.find((item) => item.id === metaId)
    : undefined;
  const metaName =
    payloadName ||
    String(matchedMeta?.title || matchedMeta?.name || "").trim() ||
    String(t("meta.list.unnamed"));

  return encodeURIComponent(
    t("meta.list.editorTitle", {
      name: metaName,
    })
  );
};

type PrefabSetupPayload = {
  meta_id: number | string;
  data: string;
  uuid: string;
};

type SelectedMetaPayload = {
  data: MetaInfo;
  setup?: unknown;
  title?: string;
};

type VerseModule = {
  parameters: {
    title: string;
  } & Record<string, unknown>;
};

type VerseEditorData = {
  children?: {
    modules?: VerseModule[];
  };
} & Record<string, unknown>;

type VerseEditorPayload = {
  verse?: VerseEditorData;
};

type CoverUploadPayload = {
  imageData: string;
};

type UnsavedChangesResultPayload = {
  requestId: string;
  changed: boolean;
};

const collectVerseModuleTitles = (
  modules: VerseModule[] | undefined,
  titles: string[] = []
) => {
  (modules || []).forEach((module) => {
    const title =
      typeof module?.parameters?.title === "string"
        ? module.parameters.title.trim()
        : "";
    if (title) {
      titles.push(title);
    }
  });
  return titles;
};

const formatVerseDraftSummary = (payload: VerseEditorPayload) => {
  const titles = collectVerseModuleTitles(payload.verse?.children?.modules);
  if (titles.length === 0) {
    return t("common.scriptDraft.emptySummary");
  }
  const preview = titles.slice(0, 3).join("、");
  const extra = titles.length > 3 ? ` +${titles.length - 3}` : "";
  return `${preview}${extra}`;
};

const formatVerseDraftChangeSummary = (
  payload: VerseEditorPayload,
  previousVersion?: ScriptDraftVersion
): {
  summary: string;
  summaryI18nKey?: string;
  summaryI18nParams?: Record<string, string>;
} => {
  const fallbackSummary = formatVerseDraftSummary(payload);
  if (!previousVersion) {
    return {
      summary: fallbackSummary,
      summaryI18nKey:
        fallbackSummary === t("common.scriptDraft.emptySummary")
          ? "common.scriptDraft.emptySummary"
          : undefined,
    };
  }
  const currentTitles = collectVerseModuleTitles(
    payload.verse?.children?.modules
  );
  const previousPayload = isRecord(previousVersion.blocklyData)
    ? (previousVersion.blocklyData as VerseEditorPayload)
    : {};
  const previousTitles = collectVerseModuleTitles(
    previousPayload.verse?.children?.modules
  );
  const addedTitles = currentTitles.filter(
    (title) => !previousTitles.includes(title)
  );
  if (addedTitles.length > 0) {
    const items = addedTitles.slice(0, 3).join("、");
    return {
      summary: t("common.scriptDraft.summaryAdded", { items }),
      summaryI18nKey: "common.scriptDraft.summaryAdded",
      summaryI18nParams: { items },
    };
  }
  const removedTitles = previousTitles.filter(
    (title) => !currentTitles.includes(title)
  );
  if (removedTitles.length > 0) {
    const items = removedTitles.slice(0, 3).join("、");
    return {
      summary: t("common.scriptDraft.summaryRemoved", { items }),
      summaryI18nKey: "common.scriptDraft.summaryRemoved",
      summaryI18nParams: { items },
    };
  }
  for (let index = 0; index < currentTitles.length; index += 1) {
    if (currentTitles[index] !== previousTitles[index]) {
      const items = currentTitles[index] || previousTitles[index];
      return {
        summary: t("common.scriptDraft.summaryModified", { items }),
        summaryI18nKey: "common.scriptDraft.summaryModified",
        summaryI18nParams: { items },
      };
    }
  }
  return {
    summary: fallbackSummary,
    summaryI18nKey:
      fallbackSummary === t("common.scriptDraft.emptySummary")
        ? "common.scriptDraft.emptySummary"
        : undefined,
  };
};

const persistSceneDraftVersions = () => {
  if (!buildSceneDraftStorageKey.value) return;
  try {
    window.localStorage.setItem(
      buildSceneDraftStorageKey.value,
      JSON.stringify(draftVersions.value)
    );
  } catch (error) {
    logger.error("persistVerseSceneDraftVersions error", error);
  }
};

const persistSceneDraftSettings = () => {
  if (!buildSceneDraftSettingsKey.value) return;
  try {
    window.localStorage.setItem(
      buildSceneDraftSettingsKey.value,
      JSON.stringify({
        settingsVersion: DRAFT_SETTINGS_VERSION,
        autoSaveEnabled: autoSaveEnabled.value,
        autoSaveIntervalSeconds: autoSaveIntervalSeconds.value,
      })
    );
  } catch (error) {
    logger.error("persistVerseSceneDraftSettings error", error);
  }
};

const normalizeAutoSaveInterval = (parsed: Record<string, unknown>) => {
  const interval = Number(parsed.autoSaveIntervalSeconds);
  if (!Number.isFinite(interval) || interval < 60) {
    return DEFAULT_AUTO_SAVE_INTERVAL_SECONDS;
  }
  const settingsVersion = Number(parsed.settingsVersion || 0);
  if (settingsVersion < DRAFT_SETTINGS_VERSION && interval === 60) {
    return DEFAULT_AUTO_SAVE_INTERVAL_SECONDS;
  }
  return interval;
};

const loadSceneDraftState = () => {
  draftVersions.value = [];
  autoSaveEnabled.value = true;
  autoSaveIntervalSeconds.value = DEFAULT_AUTO_SAVE_INTERVAL_SECONDS;

  if (!buildSceneDraftStorageKey.value || !buildSceneDraftSettingsKey.value) {
    return;
  }

  try {
    const rawVersions = window.localStorage.getItem(
      buildSceneDraftStorageKey.value
    );
    if (rawVersions) {
      const parsed = JSON.parse(rawVersions);
      if (Array.isArray(parsed)) {
        draftVersions.value = parsed;
        const latestVersion = parsed[0] as ScriptDraftVersion | undefined;
        if (latestVersion) {
          lastSaveTrigger.value = latestVersion.trigger;
          lastSavedAt.value = latestVersion.savedAt;
        }
      }
    }
  } catch (error) {
    logger.error("loadVerseSceneDraftState versions error", error);
  }

  try {
    const rawSettings = window.localStorage.getItem(
      buildSceneDraftSettingsKey.value
    );
    if (rawSettings) {
      const parsed = JSON.parse(rawSettings);
      autoSaveEnabled.value = parsed.autoSaveEnabled !== false;
      if (parsed && typeof parsed === "object") {
        autoSaveIntervalSeconds.value = normalizeAutoSaveInterval(
          parsed as Record<string, unknown>
        );
      }
    }
  } catch (error) {
    logger.error("loadVerseSceneDraftState settings error", error);
  }
};

const addSceneDraftVersion = (
  payload: VerseEditorPayload,
  trigger: ScriptSaveTrigger
) => {
  const latestVersion = draftVersions.value[0];
  const nextSummary = formatVerseDraftChangeSummary(payload, latestVersion);
  const nextVersion: ScriptDraftVersion = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    savedAt: new Date().toISOString(),
    trigger,
    summary: nextSummary.summary,
    summaryI18nKey: nextSummary.summaryI18nKey,
    summaryI18nParams: nextSummary.summaryI18nParams,
    blocklyData: safeClone(payload),
    lua: "",
    js: "",
  };
  const nextSignature = JSON.stringify(nextVersion.blocklyData ?? null);
  const latestSignature = latestVersion
    ? JSON.stringify(latestVersion.blocklyData ?? null)
    : "";
  if (latestSignature === nextSignature) {
    return null;
  }
  draftVersions.value = [nextVersion, ...draftVersions.value].slice(0, 20);
  persistSceneDraftVersions();
  return nextVersion.savedAt;
};

const openVersionDialog = () => {
  if (isOrganizationView.value) return;
  versionDialogVisible.value = true;
};

const clearDraftHistory = () => {
  draftVersions.value = [];
  pendingRestorePayload.value = null;
  if (!buildSceneDraftStorageKey.value) return;
  try {
    window.localStorage.removeItem(buildSceneDraftStorageKey.value);
  } catch (error) {
    logger.error("clearVerseSceneDraftHistory error", error);
  }
};

const restoreDraftVersion = (draftId: string) => {
  if (!saveable.value) return;
  const target = draftVersions.value.find((draft) => draft.id === draftId);
  if (!target || !verse.value) return;
  const payload = isRecord(target.blocklyData)
    ? (target.blocklyData as VerseEditorPayload)
    : {};
  verse.value = {
    ...verse.value,
    data: safeClone(payload.verse ?? verse.value.data),
  };
  pendingRestorePayload.value = safeClone(payload);
  isRestoringDraft.value = true;
  editorContentReady.value = false;
  webMcpRpc.cancel();
  webMcpLifecycle?.abort();
  editorFrameKey.value += 1;
  registerPageWebMcpTools();
  hasUnsavedChangesBeforeUnload.value = true;
  Message.success(t("common.scriptDraft.restoreSuccess"));
  versionDialogVisible.value = false;
};

const clearAutoSaveTimer = () => {
  if (autoSaveTimer !== null) {
    window.clearInterval(autoSaveTimer);
    autoSaveTimer = null;
  }
};

const restartAutoSaveTimer = () => {
  clearAutoSaveTimer();
  if (!autoSaveEnabled.value || !buildSceneDraftStorageKey.value) return;

  autoSaveTimer = window.setInterval(async () => {
    if (hasUnconfirmedPersistence.value) return;
    if (!pendingRestorePayload.value && !hasUnsavedChangesBeforeUnload.value) {
      return;
    }
    if (isSavingVersion.value || !editorLoading.ready.value) return;
    if (!saveable.value) return;
    try {
      await requestSceneSave("auto");
    } catch (error) {
      logger.error("verse scene auto save failed", error);
    }
  }, autoSaveIntervalSeconds.value * 1000);
};

const isPrefabSetupPayload = (value: unknown): value is PrefabSetupPayload =>
  isRecord(value) && "meta_id" in value && "data" in value && "uuid" in value;

const isCoverUploadPayload = (value: unknown): value is CoverUploadPayload =>
  isRecord(value) && typeof value.imageData === "string";

const _isUnsavedChangesResultPayload = (
  value: unknown
): value is UnsavedChangesResultPayload =>
  isRecord(value) &&
  typeof value.requestId === "string" &&
  typeof value.changed === "boolean";

// 消息发送基础设施
const {
  postStandardMessage,
  sendRequest,
  pendingRequests,
  getHostSessionId,
  resumeHostSession,
} = useIframeMessaging(editor, {
  onError: () => ElMessage.error(t("verse.view.sceneEditor.error1")),
});
const capturePublicationScope = useScenePublicationScope(() => ({
  sceneId: id.value,
  sessionId: getHostSessionId(),
  actorId: String(userStore.userInfo?.id ?? ""),
  editorTarget: `${src.value}:${editorFrameKey.value}`,
}));

const editorTarget = {
  frame: () => editor.value,
  owner: () => id.value,
  src: () => src.value,
  frameKey: () => editorFrameKey.value,
};
const editorData = useEditorDataPrefetch({
  ...editorTarget,
  skip: () => isRestoringDraft.value || usingRetainedFrame.value,
  load: async (owner, signal) => {
    const { data } = await getVerse(owner, VERSE_SCENE_EXPAND, "lua", signal);
    if (data?.id !== owner) throw new Error("Unexpected scene");
    return data;
  },
});
const editorInitialization = useIframeInitialization({
  ...editorTarget,
  sendInit: (payload) => postStandardMessage("INIT", payload),
});
const editorContentReady = editorInitialization.ready;

const webMcpRpc = createIframeRpc({
  frame: () => editor.value,
  session: getHostSessionId,
  ready: editorInitialization.isReady,
  send: sendRequest,
});
const requestEditor = webMcpRpc.request;
const editorLoading = useEditorLoading({
  onConnectionDelay: () =>
    sceneViewActive &&
    !hasUnsavedChangesBeforeUnload.value &&
    !isRestoringDraft.value &&
    !pendingRestorePayload.value &&
    !isSavingVersion.value &&
    !scriptDrawerActive.value &&
    retryNewEditorConnection(
      String(userStore.userInfo?.id ?? ""),
      "scene",
      id.value,
      () => {
        editorFrameKey.value += 1;
      }
    ),
  initialized: editorInitialization.isReady,
  onTimeout: () => {
    editorData.cancel();
    if (checkingFrame) {
      checkingFrame.abort();
      checkingFrame = null;
    }
    editorInitialization.cancelPending();
    webMcpRpc.cancel();
  },
  target: () => `${id.value}:${src.value}:${editorFrameKey.value}`,
  probe: () => requestEditor("webmcp-get-scene-state", { progressOnly: true }),
  fastStart: true,
});
const canInteract = computed(
  () =>
    editorLoading.ready.value ||
    (editorLoading.previewEditable.value && saveable.value)
);
let legacyCompatibilityRevision = 0;
watch(
  legacyCompatibilityEnabled,
  () => {
    legacyCompatibilityRevision++;
  },
  { flush: "sync" }
);
watch([legacyCompatibilityEnabled, editorContentReady], ([enabled, ready]) => {
  if (ready) sendRequest("legacy-compatibility-config", { enabled });
});

const requireSuccessfulEditorResponse = (response: Record<string, unknown>) => {
  if (response.ok !== true) {
    throw new Error(
      typeof response.error === "string" ? response.error : "场景编辑器操作失败"
    );
  }
  return response;
};

const getLiveSceneState = async (): Promise<SceneEditorLiveState> => {
  if (!editorContentReady.value) {
    throw new Error("场景编辑器尚未加载完成");
  }
  const response = requireSuccessfulEditorResponse(
    await requestEditor("webmcp-get-scene-state")
  );
  if (response.loading === true && editorLoading.ready.value)
    editorLoading.restart();
  return {
    verse: response.verse,
    sceneVersion: String(response.sceneVersion || ""),
    // Include writes whose persistence has not been acknowledged by the host.
    changed: Boolean(response.changed) || hasUnsavedChangesBeforeUnload.value,
    loading: Boolean(response.loading),
    selectedModuleIds: Array.isArray(response.selectedModuleIds)
      ? response.selectedModuleIds.map(String)
      : [],
  };
};

const confirmSaveCurrentScene = (manual = false) =>
  confirmEditorSave(
    t("common.sceneSaveConfirm.message"),
    {
      showClose: true,
      center: true,
      distinguishCancelAndClose: true,
      closeOnClickModal: false,
      closeOnPressEscape: true,
      showCancelButton: true,
      customClass: "script-save-confirm-box",
      confirmButtonText: t(
        manual ? "common.button.save" : "common.sceneSaveConfirm.confirm"
      ),
      cancelButtonText: t(
        manual ? "common.cancel" : "common.sceneSaveConfirm.cancel"
      ),
    },
    editorLoading.getState
  );

const {
  hasUnsavedChangesBeforeUnload,
  hasUnconfirmedPersistence,
  markPersistenceUnverified,
  markPersistenceAcknowledged,
  resetUnsavedState,
  syncUnsavedChangesForBeforeUnload,
  resolveLeaveSave,
  requestSceneSave,
  requestManualSceneSave,
  isManualSavePending,
  resolveUnsavedBeforeLeave,
  handleBeforeUnload,
  cleanupPendingResolver,
} = useSceneSaveGuard({
  sendRequest,
  pendingRequests,
  pendingRestorePayload,
  isSavingVersion,
  confirmDialog: confirmSaveCurrentScene,
  confirmManualSaveDialog: () => confirmSaveCurrentScene(true),
  isEditorReady: () => editorLoading.ready.value,
  canCheckPreviewEdits: () => canInteract.value,
  onBeforeSave: (trigger) => {
    currentSaveTrigger = trigger;
  },
});

const { canRestore, previewEdited, retryEditor } = useEditorPreviewRecovery({
  kind: "verse",
  owner: () => id.value,
  initialized: editorInitialization.isReady,
  session: getHostSessionId,
  editable: () => saveable.value && sceneViewActive,
  loading: editorLoading,
  dirty: hasUnsavedChangesBeforeUnload,
  pending: () => !!pendingRestorePayload.value,
  original: () => verse.value?.data,
  read: () => requestEditor("webmcp-get-scene-state", {}, 3000),
  restore: (data) => {
    verse.value = { ...verse.value!, data };
    pendingRestorePayload.value = { verse: data as VerseEditorData };
  },
  remount: (restore) => {
    isRestoringDraft.value = restore;
    editorFrameKey.value += 1;
  },
  onFailure: (error) => {
    logger.error(error);
    ElMessage.error(t("common.editorLoading.previewRecoveryFailed"));
  },
});

// Legacy prefab parameters belong to this scene instance, never to the shared meta.
const setupPrefab = async ({ uuid }: PrefabSetupPayload) => {
  if (!legacyCompatibilityEnabled.value || !saveable.value) return;
  const session = getHostSessionId();
  const revision = legacyCompatibilityRevision;
  try {
    const before = await requestEditor("legacy-prefab-read", { uuid });
    if (before.ok !== true)
      throw new Error(String(before.error || "无法读取旧版预制体"));
    const response = await getPrefab(Number(before.meta_id));
    if (
      session !== getHostSessionId() ||
      revision !== legacyCompatibilityRevision ||
      !legacyCompatibilityEnabled.value
    )
      return;
    if (!isLegacyPrefabFlag(response.data.prefab))
      throw new Error("该对象不是旧版预制体");
    const form = legacyPrefabForm(response.data.info, before.data);
    knightDataRef.value?.open({
      ...form,
      callback: async (setup: Record<string, unknown>) => {
        if (
          session !== getHostSessionId() ||
          revision !== legacyCompatibilityRevision ||
          !legacyCompatibilityEnabled.value ||
          !saveable.value
        )
          throw new Error("场景已改变，请重新打开参数设置");
        const result = await requestEditor("legacy-prefab-update", {
          uuid,
          meta_id: before.meta_id,
          sceneUuid: before.sceneUuid,
          expectedData: before.data,
          setup: { ...form.data, ...setup },
        });
        if (result.ok !== true)
          throw new Error(String(result.error || "参数更新失败"));
      },
    });
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : "旧版预制体参数加载失败"
    );
  }
};

let prefabOwner: { id: string; session: string | null | undefined } | null =
  null;
const selectedPrefab = async (payload: SelectedMetaPayload) => {
  if (
    !legacyCompatibilityEnabled.value ||
    !prefabOwner ||
    prefabOwner.id !== String(id.value) ||
    prefabOwner.session !== getHostSessionId()
  )
    return;
  await selected(payload);
};
const addPrefab = () => {
  prefabOwner = { id: String(id.value), session: getHostSessionId() };
  if (legacyCompatibilityEnabled.value && saveable.value)
    prefabDialogRef.value?.open(undefined, id.value);
};

// 添加实体
const addMeta = () => {
  if (!saveable.value) return;
  metaDialogRef.value?.open(id.value);
};

// 选择元素后的回调
const selected = async ({ data, setup, title }: SelectedMetaPayload) => {
  if (!saveable.value) return;
  if (isLegacyPrefabFlag(data?.prefab) && !legacyCompatibilityEnabled.value)
    return;
  sendRequest("add-module", { data, setup, title } as Record<string, unknown>);
};

// 保存场景数据
const saveVerse = async (
  data: unknown,
  trigger: ScriptSaveTrigger = "manual"
) => {
  const ownerId = id.value;
  const ownerSession = getHostSessionId();
  const isCurrentSave = () =>
    ownerId === id.value && ownerSession === getHostSessionId();
  const payload = data as VerseEditorPayload;
  if (!payload.verse) {
    return false;
  }

  const verse = payload.verse;

  if (!saveable.value) {
    ElMessage.info(t("verse.view.sceneEditor.info3"));
    return false;
  }

  // 处理重复标题，确保标题唯一
  const retitleVerses = (verses: VerseModule[]) => {
    const titleCount: Record<string, number> = {};

    verses.forEach((verse) => {
      let title = verse.parameters.title;

      // 提取基础标题和计数
      const match = title.match(/^(.*?)(?: \((\d+)\))?$/);
      const baseTitle = match?.[1]?.trim() || title;
      const currentCount = match?.[2] ? parseInt(match[2], 10) : 0;

      if (!titleCount[baseTitle]) {
        titleCount[baseTitle] = currentCount > 0 ? currentCount : 1;
      } else {
        titleCount[baseTitle]++;
      }

      // 生成唯一标题
      const newCount = titleCount[baseTitle];
      verse.parameters.title =
        newCount > 1 ? `${baseTitle} (${newCount})` : baseTitle;
    });
  };

  if (verse?.children?.modules) {
    retitleVerses(verse.children.modules);
  }
  await saveScenePayload(verse as unknown as JsonValue);
  if (!isCurrentSave()) return false;

  if (trigger === "manual") {
    try {
      assertScriptPersisted();
    } catch (error) {
      ElMessage.warning(error instanceof Error ? error.message : String(error));
      return true;
    }
    if (!hasPublishableSceneContent(verse)) {
      ElMessage.warning(t("verse.view.sceneEditor.emptySceneCannotPublish"));
      return true;
    }

    ElMessageBox.confirm(
      t("verse.view.sceneEditor.saveAndPublishConfirm"),
      t("verse.view.sceneEditor.publishScene"),
      {
        confirmButtonText: t("verse.view.sceneEditor.confirm"),
        cancelButtonText: t("verse.view.sceneEditor.cancel"),
        type: "warning",
      }
    )
      .then(async () => {
        if (!isCurrentSave()) return;
        assertScriptPersisted();
        const current = capturePublicationScope();
        await takePhoto(
          id.value,
          createWriteOptions(getSceneServerModel()?.serverRevision),
          () => {
            if (!current() || !saveable.value) return false;
            assertScriptPersisted();
            return true;
          }
        );
        ElMessage({
          type: "success",
          message: t("verse.view.sceneEditor.publishSuccess"),
        });
      })
      .catch((error) => {
        if (!isCurrentSave()) return;
        if (error === "cancel" || error === "close") {
          ElMessage.info(t("verse.view.sceneEditor.publishCanceled"));
        } else {
          ElMessage.error(
            error instanceof Error
              ? error.message
              : t("verse.view.sceneEditor.publishFailed")
          );
        }
      });
  }
  return true;
};

const saveVerseBeforeLeave = async (
  data: unknown,
  trigger: ScriptSaveTrigger = currentSaveTrigger,
  showSuccess = true
): Promise<boolean> => {
  const ownerId = id.value;
  const ownerSession = getHostSessionId();
  const isCurrentSave = () =>
    ownerId === id.value && ownerSession === getHostSessionId();
  const payload = data as VerseEditorPayload;
  if (!payload.verse) {
    return false;
  }

  const verse = payload.verse;

  if (!saveable.value) {
    ElMessage.info(t("verse.view.sceneEditor.info3"));
    return false;
  }

  const retitleVerses = (verses: VerseModule[]) => {
    const titleCount: Record<string, number> = {};

    verses.forEach((item) => {
      const title = item.parameters.title;
      const match = title.match(/^(.*?)(?: \((\d+)\))?$/);
      const baseTitle = match?.[1]?.trim() || title;
      const currentCount = match?.[2] ? parseInt(match[2], 10) : 0;

      if (!titleCount[baseTitle]) {
        titleCount[baseTitle] = currentCount > 0 ? currentCount : 1;
      } else {
        titleCount[baseTitle]++;
      }

      const newCount = titleCount[baseTitle];
      item.parameters.title =
        newCount > 1 ? `${baseTitle} (${newCount})` : baseTitle;
    });
  };

  if (verse?.children?.modules) {
    retitleVerses(verse.children.modules);
  }

  try {
    // Keep the existing post-save publish choice for both manual entry points.
    if (isManualSavePending()) {
      const saved = await saveVerse(payload, trigger);
      if (!saved || !isCurrentSave()) return false;
    } else {
      await saveScenePayload(verse as unknown as JsonValue);
      if (!isCurrentSave()) return false;
    }
    if (trigger === "manual" && showSuccess) {
      ElMessage.success(t("verse.view.sceneEditor.saveCompleted"));
    }
    return true;
  } catch (error) {
    if (isCurrentSave()) ElMessage.error(t(writeFailureMessageKey(error)));
    return false;
  }
};

const formatSceneVector = (value: { x: number; y: number; z: number }) =>
  `${value.x.toFixed(3)} / ${value.y.toFixed(3)} / ${value.z.toFixed(3)}`;

const formatEntityPlacementConfirmation = (
  preview: SceneEntityPlacementPreview
) =>
  [
    `确认把实体“${preview.entityTitle}”放入当前场景吗？`,
    `实例名称：${preview.proposedTitle}`,
    `位置：${formatSceneVector(preview.transform.position)}`,
    `旋转：${formatSceneVector(preview.transform.rotate)}`,
    `缩放：${formatSceneVector(preview.transform.scale)}`,
    preview.emptyEntity ? "提醒：这个实体目前没有内容" : "",
    "此操作会保存场景，但不会发布",
  ]
    .filter(Boolean)
    .join("\n");

const formatSceneModuleTransformConfirmation = (
  preview: SceneModuleTransformPreview
) => {
  const lines = [`确认修改实体实例“${preview.moduleTitle}”吗？`];
  const appendChange = (
    label: string,
    current: { x: number; y: number; z: number },
    proposed: { x: number; y: number; z: number }
  ) => {
    if (formatSceneVector(current) !== formatSceneVector(proposed)) {
      lines.push(
        `${label}：${formatSceneVector(current)} → ${formatSceneVector(proposed)}`
      );
    }
  };
  appendChange("位置", preview.current.position, preview.proposed.position);
  appendChange(
    "旋转",
    preview.current.rotationDegrees,
    preview.proposed.rotationDegrees
  );
  appendChange("缩放", preview.current.scale, preview.proposed.scale);
  lines.push("此操作会保存场景，但不会发布");
  return lines.join("\n");
};

const formatSceneModulePropertyConfirmation = (
  preview: SceneModulePropertyPreview
) => {
  const lines = [`确认修改实体实例“${preview.moduleTitle}”的属性吗？`];
  if (preview.current.title !== preview.proposed.title) {
    lines.push(`名称：${preview.current.title} → ${preview.proposed.title}`);
  }
  if (preview.current.visible !== preview.proposed.visible) {
    lines.push(
      `可见性：${preview.current.visible ? "显示" : "隐藏"} → ${
        preview.proposed.visible ? "显示" : "隐藏"
      }`
    );
  }
  lines.push("此操作会保存场景，但不会发布");
  return lines.join("\n");
};

const formatSceneModuleDeletionConfirmation = (
  preview: SceneModuleDeletionPreview
) =>
  [
    `确认删除实体实例“${preview.moduleTitle}”吗？`,
    preview.entityId === null ? "" : `来源实体 ID：${preview.entityId}`,
    `删除范围：实例本身及其 ${preview.descendantCount} 个内部对象`,
    "删除后会立即保存场景，但不会发布；仍可在编辑器中撤销后重新保存",
  ]
    .filter(Boolean)
    .join("\n");

const formatScenePublicationConfirmation = (preview: ScenePublicationPreview) =>
  [
    `确认${preview.alreadyPublished ? "重新" : ""}发布场景“${preview.sceneName}”吗？`,
    `发布内容：${preview.moduleCount} 个实体实例`,
    preview.warningCount > 0
      ? `发布前检查有 ${preview.warningCount} 条警告：${preview.warnings.join(
          "；"
        )}`
      : "发布前检查没有警告",
    "发布将创建当前已保存版本的运行快照",
  ].join("\n");

const uniqueSceneModuleTitle = (baseTitle: string, liveVerse: unknown) => {
  const existing = new Set(
    buildSceneModuleList(liveVerse, { limit: 500 }).modules.map(
      (module) => module.title
    )
  );
  if (!existing.has(baseTitle)) return baseTitle;
  let suffix = 2;
  while (existing.has(`${baseTitle} (${suffix})`)) suffix += 1;
  return `${baseTitle} (${suffix})`;
};

const countEntityRootNodes = (data: unknown) => {
  if (!isRecord(data)) return 0;
  const children = isRecord(data.children) ? data.children : null;
  return Array.isArray(children?.entities) ? children.entities.length : 0;
};

const getSceneServerModel = () => verse.value;

const persistSceneData = (data: JsonValue, write: WriteOptions) => {
  const owner = verse.value;
  const current = capturePublicationScope();
  const canSave = () => current() && owner === verse.value && saveable.value;
  return saveWithResourceInfo(
    { kind: "scene", data, metas: owner?.metas },
    userStore.userInfo?.id,
    canSave,
    () => putVerse(id.value, { data }, write),
    write
  );
};
const saveScenePayload = async (sceneData: JsonValue, write?: WriteOptions) => {
  if (!saveable.value) throw new Error("当前场景仅供查看");
  const scene = verse.value;
  const ownerId = id.value;
  const ownerSession = getHostSessionId();
  markPersistenceUnverified();
  const result = await persistSceneData(
    sceneData,
    write ?? createWriteOptions(scene?.serverRevision)
  );
  if (
    scene &&
    verse.value === scene &&
    id.value === ownerId &&
    ownerSession === getHostSessionId()
  ) {
    applyWriteRevision(scene, result);
    verse.value = { ...scene, data: safeClone(sceneData) };
    markPersistenceAcknowledged();
  }
  return result;
};

const persistWebMcpSceneMutation = async (
  response: Record<string, unknown>,
  messages: { success: string; failure: string },
  preview: object
) => {
  if (!saveable.value) throw new Error("当前场景仅供查看");
  const ownerId = id.value;
  const ownerSession = getHostSessionId();
  const ownerModel = verse.value;
  markPersistenceUnverified();
  if (!isRecord(response.verse)) {
    throw new WebMcpCompletionError(
      {
        status: "partial",
        editorApplied: true,
        persistence: "unverified",
        retry: "read_state_before_retry",
        ownerId,
        moduleId: response.moduleId,
      },
      "编辑器没有返回可保存的场景数据"
    );
  }
  const sceneData = response.verse as VerseEditorData;
  const payload: VerseEditorPayload = { verse: sceneData };
  currentSaveTrigger = "manual";
  isSavingVersion.value = true;
  let serverSaved = false;
  let editorAcknowledged = false;
  try {
    const savedResponse = await persistSceneData(
      sceneData as unknown as JsonValue,
      writeOptionsForPreview(preview, verse.value?.serverRevision)
    );
    serverSaved = true;
    if (
      ownerId === id.value &&
      ownerSession === getHostSessionId() &&
      ownerModel === verse.value
    ) {
      applyWriteRevision(verse.value, savedResponse);
      verseMetasWithLuaCodeData.value = undefined;
      verseMetasWithJsCodeData.value = undefined;
      if (verse.value)
        verse.value = {
          ...verse.value,
          data: safeClone(sceneData) as unknown as JsonValue,
        };
      const savedAt = addSceneDraftVersion(payload, currentSaveTrigger);
      pendingRestorePayload.value = null;
      lastSaveTrigger.value = currentSaveTrigger;
      lastSavedAt.value = savedAt || new Date().toISOString();
      const savedModel = verse.value;
      try {
        requireSuccessfulEditorResponse(
          await requestEditor("webmcp-mark-scene-saved", {
            expectedSceneVersion: String(response.sceneVersion || ""),
          })
        );
        editorAcknowledged = true;
      } catch {
        /* Persistence succeeded; only the editor acknowledgement failed. */
      }
      if (
        editorAcknowledged &&
        ownerId === id.value &&
        ownerSession === getHostSessionId() &&
        savedModel === verse.value
      )
        markPersistenceAcknowledged();
    }
    Message.success(messages.success);
  } catch (error) {
    if (!serverSaved)
      throw sceneWriteFailure(
        error,
        {
          ownerId,
          moduleId: response.moduleId,
          sceneVersion: response.sceneVersion,
        },
        messages.failure
      );
  } finally {
    if (ownerId === id.value && ownerSession === getHostSessionId())
      isSavingVersion.value = false;
  }
  return {
    editorApplied: true,
    persistence: "server_acknowledged",
    editorAcknowledged,
    ownerId,
  };
};

//发布场景
const releaseVerse = async (data: unknown) => {
  if (isPublishingVerse.value) return;

  const payload = data as VerseEditorPayload;
  if (!payload.verse) {
    ElMessage.error(t("verse.view.sceneEditor.noProjectToPublish"));
    return;
  }

  if (!hasPublishableSceneContent(payload.verse)) {
    ElMessage.warning(t("verse.view.sceneEditor.emptySceneCannotPublish"));
    return;
  }

  if (!saveable.value) {
    ElMessage.info(t("verse.view.sceneEditor.noPublishPermission"));
    return;
  }

  const isCurrentPublication = capturePublicationScope();
  isPublishingVerse.value = true;
  try {
    assertScriptPersisted();
    await ElMessageBox.confirm(
      t("verse.view.sceneEditor.saveCurrentAndPublishConfirm"),
      t("verse.view.sceneEditor.publishScene"),
      {
        confirmButtonText: t("verse.view.sceneEditor.confirm"),
        cancelButtonText: t("verse.view.sceneEditor.cancel"),
        type: "warning",
      }
    );
    if (!isCurrentPublication()) return;

    const published = await saveThenPublishScene(
      payload,
      (currentPayload) => saveVerseBeforeLeave(currentPayload, "manual", false),
      async () => {
        if (!isCurrentPublication()) return;
        assertScriptPersisted();
        const ownerId = id.value;
        const response = await takePhoto(
          ownerId,
          createWriteOptions(getSceneServerModel()?.serverRevision),
          () => {
            if (!isCurrentPublication() || !saveable.value) return false;
            assertScriptPersisted();
            return true;
          }
        );
        const result = await readBackScenePublication({
          sceneId: ownerId,
          snapshot: response.data,
          refresh: () => getVerse(ownerId, VERSE_SCENE_EXPAND),
          isCurrent: isCurrentPublication,
          apply: (fresh) => {
            if (verse.value?.id === ownerId) verse.value = fresh.data;
          },
        });
        if (isCurrentPublication() && !result.readBackVerified)
          ElMessage.warning(t("common.publicationHistory.pending"));
        return response;
      }
    );
    if (!published || !isCurrentPublication()) return;

    ElMessage.success(t("verse.page.list.releaseConfirm.success"));
  } catch (error) {
    if (!isCurrentPublication()) return;
    if (error === "cancel" || error === "close") {
      ElMessage.info(t("verse.view.sceneEditor.publishCanceled"));
    } else {
      logger.error("Failed to save and publish scene:", error);
      ElMessage.error(
        error instanceof Error
          ? error.message
          : t("verse.view.sceneEditor.publishFailed")
      );
    }
  } finally {
    isPublishingVerse.value = false;
  }
};

const publishSceneFromToolbar = async () => {
  const isCurrentPublication = capturePublicationScope();
  let live: SceneEditorLiveState;
  try {
    live = await getLiveSceneState();
  } catch (error) {
    if (isCurrentPublication()) {
      logger.error("Failed to read scene for publication:", error);
      ElMessage.error(t("verse.view.sceneEditor.publishFailed"));
    }
    return;
  }
  if (
    !isCurrentPublication() ||
    live.loading ||
    !editorLoading.ready.value ||
    isSavingVersion.value
  )
    return;
  await releaseVerse({ verse: live.verse });
};

// 处理来自编辑器的消息（标准协议：msg.type 路由）
const handleMessage = async (e: MessageEvent) => {
  if (e.source !== editor.value?.contentWindow) return;
  try {
    if (e.origin !== new URL(editor.value.src, window.location.href).origin)
      return;
  } catch {
    return;
  }
  webMcpRpc.handleMessage(e);
  const msg = e.data;
  if (!msg || typeof msg.type !== "string") return;

  const payload = (msg.payload ?? {}) as Record<string, unknown>;

  switch (msg.type) {
    case "PLUGIN_READY":
      if (
        !editorInitialization.acceptReady(
          msg.payload === undefined ? {} : msg.payload
        )
      )
        break;
      isSavingVersion.value = false;
      webMcpRpc.cancel("编辑器文档已重新加载");
      webMcpLifecycle?.abort();
      registerPageWebMcpTools();
      if (isRestoringDraft.value && !canRestore()) {
        editorLoading.fail("account-changed");
        break;
      }
      hasUnsavedChangesBeforeUnload.value = false;
      if (isRestoringDraft.value && verse.value) {
        isRestoringDraft.value = false;
        pushVerseToEditor(verse.value);
        hasUnsavedChangesBeforeUnload.value = true;
      } else {
        await refresh();
      }
      break;

    case "RESPONSE": {
      if (
        payload.hostSessionId !== undefined &&
        payload.hostSessionId !== getHostSessionId()
      )
        break;
      const responseOwner = id.value;
      const responseSession = getHostSessionId();
      const isCurrentResponse = () =>
        responseOwner === id.value && responseSession === getHostSessionId();
      const action = payload.action as string | undefined;
      const requestId =
        typeof msg.requestId === "string" ? msg.requestId : undefined;
      const requestResolver = requestId
        ? pendingRequests.get(requestId)
        : undefined;
      if (requestResolver) {
        requestResolver(payload);
      }

      if (action?.startsWith("webmcp-")) {
        break;
      }

      if (
        (isOrganizationView.value || !editorLoading.ready.value) &&
        (action === "save" || action === "save-before-leave")
      ) {
        resolveLeaveSave(false);
        break;
      }
      if (action === "save") {
        // The iframe updates its baseline when emitting save. Keep its snapshot
        // until persistence succeeds, including when confirmation is cancelled.
        if (!payload.noChange) {
          pendingRestorePayload.value =
            payload as unknown as VerseEditorPayload;
          hasUnsavedChangesBeforeUnload.value = true;
        }
        void requestManualSceneSave();
        break;
      } else if (action === "save-before-leave" && !payload.noChange) {
        // Original save-verse-before-leave logic
        isSavingVersion.value = true;
        const result = await saveVerseBeforeLeave(payload, currentSaveTrigger);
        if (!isCurrentResponse()) break;
        if (result && payload.verse) {
          const savedAt = addSceneDraftVersion(
            payload as VerseEditorPayload,
            currentSaveTrigger
          );
          pendingRestorePayload.value = null;
          lastSaveTrigger.value = currentSaveTrigger;
          lastSavedAt.value = savedAt || new Date().toISOString();
          hasUnsavedChangesBeforeUnload.value = false;
          if (currentSaveTrigger === "auto") {
            Message.success(t("common.scriptDraft.autoSavedNotice"));
          }
        }
        isSavingVersion.value = false;
        resolveLeaveSave(result);
      } else if (action === "save-before-leave" && payload.noChange) {
        // Original save-verse-before-leave-none logic
        if (hasUnconfirmedPersistence.value && !pendingRestorePayload.value) {
          isSavingVersion.value = false;
          resolveLeaveSave(false);
          ElMessage.error(t("common.editorSave.pending"));
          break;
        }
        if (pendingRestorePayload.value) {
          const restoredPayload = pendingRestorePayload.value;
          const result = await saveVerseBeforeLeave(
            restoredPayload,
            currentSaveTrigger
          );
          if (!isCurrentResponse()) break;
          if (result) {
            const savedAt = addSceneDraftVersion(
              restoredPayload,
              currentSaveTrigger
            );
            pendingRestorePayload.value = null;
            hasUnsavedChangesBeforeUnload.value = false;
            lastSaveTrigger.value = currentSaveTrigger;
            lastSavedAt.value = savedAt || new Date().toISOString();
            if (currentSaveTrigger === "auto") {
              Message.success(t("common.scriptDraft.autoSavedNotice"));
            }
          }
          isSavingVersion.value = false;
          resolveLeaveSave(result);
        } else {
          lastSaveTrigger.value = currentSaveTrigger;
          lastSavedAt.value = new Date().toISOString();
          hasUnsavedChangesBeforeUnload.value = false;
          isSavingVersion.value = false;
          resolveLeaveSave(true);
        }
      } else if (
        action === "check-unsaved-changes" &&
        !requestId &&
        editorLoading.ready.value &&
        typeof payload.changed === "boolean"
      ) {
        hasUnsavedChangesBeforeUnload.value = payload.changed;
      }
      break;
    }

    case "EVENT": {
      if (isOrganizationView.value) break;
      const event = payload.event as string | undefined;
      if (event === "preview-edited") {
        previewEdited(payload);
        break;
      }
      if (!editorLoading.ready.value) break;

      if (event === "edit-meta") {
        const metaId = toMetaId(payload.meta_id);
        if (metaId !== null) {
          const meta = verse.value?.metas?.find((item) => item.id === metaId);
          if (isLegacyPrefabFlag(meta?.prefab)) {
            if (typeof payload.uuid === "string") {
              await setupPrefab({
                meta_id: metaId,
                uuid: payload.uuid,
                data: "",
              });
            } else {
              ElMessage.info("请在场景中选择旧版预制体，再打开参数设置");
            }
            break;
          }
          const title = buildMetaSceneTitle(metaId, payload);
          router.push({
            path: "/meta/scene",
            query: {
              id: String(metaId),
              title,
              ...(isStudioEditorEmbedRoute(route) ? { studioEmbed: "1" } : {}),
            },
          });
        }
      } else if (event === "setup-prefab") {
        if (isPrefabSetupPayload(payload)) {
          setupPrefab(payload);
        }
      } else if (event === "add-prefab") {
        addPrefab();
      } else if (event === "add-meta") {
        addMeta();
      } else if (event === "release-verse") {
        releaseVerse(payload);
      } else if (event === "goto") {
        if (payload.target === "blockly.js") {
          await openScriptDrawer();
        }
      } else if (event === "upload-cover") {
        handleUploadCover(payload);
      }
      break;
    }
  }
};

// 处理上传封面图片
const handleUploadCover = async (data: unknown) => {
  if (!saveable.value) return;
  try {
    if (!isCoverUploadPayload(data)) {
      ElMessage.error(t("verse.view.sceneEditor.coverUploadError"));
      return;
    }

    // 将base64图片数据转换为Blob对象
    const imageData = data.imageData;
    const byteString = atob(imageData.split(",")[1]);
    const mimeType = imageData.split(",")[0].split(":")[1].split(";")[0];
    const ab = new ArrayBuffer(byteString.length);
    const ia = new Uint8Array(ab);

    for (let i = 0; i < byteString.length; i++) {
      ia[i] = byteString.charCodeAt(i);
    }

    const blob = new Blob([ab], { type: mimeType });
    const extension = mimeType.split("/")[1];
    const fileName = `cover_verse_${id.value}_${Date.now()}.${extension}`;
    const file = new File([blob], fileName, { type: mimeType });

    // 处理文件上传
    const fileStore = useFileStore();
    const { postFile } = await import("@/api/v1/files");

    // 获取文件MD5和处理器
    const md5 = await fileStore.store.fileMD5(file);
    const handler = await fileStore.store.publicHandler();

    if (!handler) {
      ElMessage.error(t("verse.view.sceneEditor.handlerError"));
      return;
    }

    // 检查文件是否已存在
    const has = await fileStore.store.fileHas(
      md5,
      extension,
      handler,
      "backup"
    );

    // 如果文件不存在，上传文件
    if (!has) {
      await fileStore.store.fileUpload(
        md5,
        extension,
        file,
        (_progress: unknown) => {},
        handler,
        "backup"
      );
    }

    // 保存图片信息到服务器
    const fileData = {
      md5,
      key: md5 + `.${extension}`,
      filename: fileName,
      url: fileStore.store.fileUrl(md5, extension, handler, "backup"),
    };

    const response = await postFile(fileData);

    if (response && response.data) {
      // 更新Verse的image_id
      const verse = await getVerse(id.value);
      if (verse && verse.data) {
        verse.data.image_id = response.data.id;
        await putVerse(id.value, {
          image_id: response.data.id,
          name: verse.data.name,
          uuid: verse.data.uuid,
          description: verse.data.description ?? undefined,
        });
        ElMessage.success(t("verse.view.sceneEditor.coverUploadSuccess"));
        await refresh();
      }
    }
  } catch (error) {
    logger.error("上传封面图片失败:", error);
    ElMessage.error(t("verse.view.sceneEditor.coverUploadFailed"));
  }
};

watch(
  [() => userStore.userInfo?.id, () => verse.value?.viewable],
  ([actor, viewable], [previousActor, wasViewable]) => {
    if (actor === previousActor && !(wasViewable && !viewable)) return;
    closeWebXRPreview();
    void unityPreview.close();
    invalidateScriptPreview();
  },
  { flush: "sync" }
);

watch(
  [id, src, editorFrameKey],
  ([, url, key], [, lastUrl, lastKey]) => {
    if (url !== lastUrl || key !== lastKey) frameToPark = undefined;
    if (usingRetainedFrame.value && !frameToPark) discardRetainedFrame();
    closeWebXRPreview();
    editorInitialization.reset();
    webMcpRpc.cancel("编辑器目标已改变");
    webMcpLifecycle?.abort();
    registerPageWebMcpTools();
  },
  { flush: "sync" }
);

watch(
  [id, isOrganizationView],
  ([nextId, nextReadOnly], [previousId, previousReadOnly]) => {
    if (
      !Number.isFinite(nextId) ||
      (nextId === previousId && nextReadOnly === previousReadOnly)
    )
      return;
    scriptPersistence.clear();
    webMcpRpc.cancel();
    webMcpLifecycle?.abort();
    closeWebXRPreview();
    unityPreview.close();
    verse.value = null;
    scriptDrawerActive.value = false;
    scriptSceneData.value = undefined;
    publicationHistoryVisible.value = false;
    versionDialogVisible.value = false;
    editorContentReady.value = false;
    pendingRestorePayload.value = null;
    isRestoringDraft.value = false;
    resetUnsavedState();
    isSavingVersion.value = false;
    verseMetasWithLuaCodeData.value = undefined;
    verseMetasWithJsCodeData.value = undefined;
    editorFrameKey.value += 1;
    loadSceneDraftState();
    restartAutoSaveTimer();
    activateToolbar();
    registerPageWebMcpTools();
  },
  { flush: "sync" }
);

const discardRetainedFrame = () => {
  checkingFrame?.abort();
  checkingFrame = null;
  frameSlot.value?.querySelector("iframe")?.remove();
  editor.value = undefined;
  usingRetainedFrame.value = false;
};

const restoreSceneFrame = async () => {
  const scene =
    frameSlot.value && takeSceneFrame(sceneScope(), frameSlot.value);
  if (!scene) {
    usingRetainedFrame.value = false;
    return;
  }
  const controller = new AbortController();
  checkingFrame = controller;
  const owner = id.value;
  const handleReload = () => {
    if (checkingFrame === controller) discardRetainedFrame();
  };
  scene.frame.addEventListener("load", handleReload);
  try {
    // Keep the parked document inert until both server and live checks agree.
    const [{ data }, clean] = await Promise.all([
      getVerse(owner, VERSE_SCENE_EXPAND, "lua", controller.signal),
      probeRetainedScene(scene, controller.signal),
    ]);
    if (controller.signal.aborted || !sceneViewActive) return;
    if (
      !clean ||
      scene.scope !== sceneScope() ||
      data.id !== owner ||
      scene.snapshot !== sceneSnapshot(data)
    )
      return;
    editor.value = scene.frame;
    verse.value = data;
    initializedSnapshot = scene.snapshot;
    initializedScope = scene.scope;
    resumeHostSession(scene.session);
    if (!editorInitialization.resume(scene.documentId)) return;
    checkingFrame = null;
    registerPageWebMcpTools();
  } catch {
    // The standard handshake below remains the recovery path.
  } finally {
    scene.frame.removeEventListener("load", handleReload);
    if (checkingFrame === controller) discardRetainedFrame();
  }
};

watch(canInteract, (ready) => {
  const frame = editor.value;
  if (!usingRetainedFrame.value || !frame) return;
  frame.inert = !ready;
  frame.tabIndex = ready ? 0 : -1;
  frame.style.visibility = ready ? "" : "hidden";
});

// 生命周期钩子
onBeforeMount(() => window.addEventListener("message", handleMessage));
onMounted(() => {
  if (usingRetainedFrame.value) void restoreSceneFrame();
  loadSceneDraftState();
  activateToolbar();
  restartAutoSaveTimer();
  window.addEventListener("beforeunload", handleBeforeUnload);
  void syncUnsavedChangesForBeforeUnload();
  unsavedCheckPollingTimer = window.setInterval(() => {
    void syncUnsavedChangesForBeforeUnload();
  }, 2000);

  registerPageWebMcpTools();
});

const validatePreviewScene = (
  scene: VerseData,
  liveState: SceneEditorLiveState
) => {
  const validation = validateScene(scene, liveState);
  if (!validation.valid) {
    throw new Error(`场景校验失败：${validation.errors.join("；")}`);
  }
  if (validation.moduleCount === 0) {
    throw new Error("空场景不能启动运行预览");
  }
};

// Unity and WebXR both preview the persisted scene, never a partially saved draft.
const checkScenePreview = async (webxr = false) => {
  const ownerId = id.value;
  const actorId = userStore.userInfo?.id;
  const ownerSession = getHostSessionId();
  const assertSceneActive = () => {
    if (
      !sceneViewActive ||
      actorId !== userStore.userInfo?.id ||
      ownerId !== id.value ||
      ownerSession !== getHostSessionId()
    )
      throw new Error("场景工作区已切换，请重新发现工具");
    if (scriptDrawerActive.value || openingScriptDrawer)
      throw new Error("请先关闭脚本编辑抽屉，再运行场景");
    assertScriptPersisted();
    const currentScene = verse.value;
    if (!currentScene || currentScene.id !== ownerId)
      throw new Error("场景数据尚未加载完成");
    if (!currentScene.viewable) throw new Error("当前账号没有预览此场景的权限");
    return currentScene;
  };
  const scene = assertSceneActive();

  const liveState = await getLiveSceneState();
  assertSceneActive();
  const hasUnsavedChanges =
    liveState.changed ||
    hasUnsavedChangesBeforeUnload.value ||
    Boolean(pendingRestorePayload.value);
  hasUnsavedChangesBeforeUnload.value = hasUnsavedChanges;
  if (liveState.loading) {
    throw new Error("场景实体仍在加载，暂时不能启动运行预览");
  }
  if (hasUnsavedChanges) {
    throw new Error("运行预览读取已保存版本，请先保存当前场景修改");
  }
  // Only historical references qualify for temporary recovery. Resolve them
  // through the authorized detail endpoint before validating the snapshot.
  const legacyState =
    webxr && normalizeLegacyScene(scene.data).converted ? liveState : null;
  if (!legacyState) validatePreviewScene(scene, liveState);
  return { assertSceneActive, legacyState };
};

const restoreLegacyPreview = async (
  payload: UnityPreviewPayload,
  liveState: SceneEditorLiveState,
  signal: AbortSignal,
  assertReady: () => VerseData
) => {
  const saved = verseMetasWithLuaCodeData.value;
  if (
    !isRecord(saved) ||
    saved.id !== payload.scene.id ||
    !("viewable" in saved) ||
    saved.viewable !== true ||
    saved.data == null ||
    !Array.isArray(saved.metas)
  )
    throw new Error("SCENE_PAYLOAD_FAILED");
  const legacy = normalizeLegacyScene(payload.scene.data);
  if (!legacy.converted) throw new Error("场景数据已变化，请刷新后再预览");
  const known = new Set(payload.metas.map((m) => String(m.id)));
  // An iframe may also send instance IDs. Never use them to request data.
  const missing = legacy.legacyIds.filter((id) => !known.has(String(id)));
  const recovered: MetaInfo[] = [];
  const batchSize = 4;
  for (let start = 0; start < missing.length; start += batchSize) {
    assertReady();
    const batch = await Promise.all(
      missing.slice(start, start + batchSize).map(async (entityId) => {
        const { data: entity } = await getMeta(
          entityId,
          { expand: "resources,metaCode" },
          signal,
          { skipErrorMessage: true }
        ).catch(() => {
          throw new Error("SCENE_PAYLOAD_FAILED");
        });
        const data = normalizeUnityPreviewData(entity?.data);
        const children = isRecord(data)
          ? (data.children ?? data.chieldren)
          : null;
        if (
          entity?.id !== entityId ||
          entity.viewable !== true ||
          !Array.isArray(entity.resources) ||
          !isRecord(children) ||
          !Array.isArray(children.entities) ||
          !children.entities.length ||
          !children.entities.every(
            (node) =>
              isRecord(node) &&
              typeof node.type === "string" &&
              isRecord(node.parameters) &&
              typeof node.parameters.uuid === "string" &&
              node.parameters.uuid.trim()
          )
        )
          throw new Error("SCENE_PAYLOAD_FAILED");
        return entity;
      })
    );
    recovered.push(...batch);
  }
  const scene = assertReady();
  const resolved = {
    ...scene,
    metas: [
      ...(scene.metas ?? []).filter((m) => known.has(String(m.id))),
      ...recovered,
    ],
  };
  validatePreviewScene(resolved, { ...liveState, verse: legacy.data });
  // The current editor can serialize an unsupported legacy tree as empty.
  // Only allow this precise case after the non-empty save passed validation.
  const live = normalizeLegacyScene(liveState.verse).data;
  const modules =
    isRecord(live) && isRecord(live.children) ? live.children.modules : null;
  if (!Array.isArray(modules) || modules.length)
    validatePreviewScene(resolved, { ...liveState, verse: live });
  payload.scene.data = legacy.data;
  const ids = new Set(
    payload.resources.filter(isRecord).map((r) => String(r.id))
  );
  for (const entity of normalizeUnityPreviewMetas(recovered)) {
    if (!Array.isArray(entity.resources))
      throw new Error("SCENE_PAYLOAD_FAILED");
    for (const resource of entity.resources) {
      if (
        !isRecord(resource) ||
        !Number.isSafeInteger(resource.id) ||
        Number(resource.id) <= 0 ||
        !isRecord(resource.file) ||
        typeof resource.file.url !== "string" ||
        !resource.file.url.trim()
      )
        throw new Error("SCENE_PAYLOAD_FAILED");
      if (!ids.has(String(resource.id))) {
        payload.resources.push(resource);
        ids.add(String(resource.id));
      }
    }
    payload.metas.push(entity);
  }
};

const buildWebXRScene = async (signal: AbortSignal) => {
  let fetching = false;
  try {
    const { assertSceneActive: assertActive, legacyState } =
      await checkScenePreview(true);
    signal.throwIfAborted();
    assertActive();
    invalidateScriptPreview();
    fetching = true;
    await ensureUnityPreviewRuntimeData(signal);
    signal.throwIfAborted();
    fetching = false;
    const assertReady = () => {
      signal.throwIfAborted();
      const scene = assertActive();
      if (!editorLoading.ready.value)
        throw new Error("场景实体仍在加载，暂时不能启动运行预览");
      if (hasUnsavedChangesBeforeUnload.value || pendingRestorePayload.value)
        throw new Error("运行预览读取已保存版本，请先保存当前场景修改");
      return scene;
    };
    assertReady();
    const payload = buildUnityPreviewPayload();
    const saved =
      verseMetasWithLuaCodeData.value ?? verseMetasWithJsCodeData.value;
    if (!readUnityPreviewVerseCode(saved, "lua").trim())
      payload.script.blockly = saved?.verseCode?.blockly ?? null;
    if (legacyState) {
      await restoreLegacyPreview(payload, legacyState, signal, assertReady);
      assertReady();
    }
    return payload;
  } catch (error) {
    if (fetching || !(error instanceof Error))
      throw new Error(t("verse.toolbar.webxrLoadFailed"));
    throw error;
  }
};

const startSceneRuntimePreview = async () => {
  if (webxrEnabled) {
    await xr.open(buildWebXRScene);
    return getSceneRuntimePreviewStatus();
  }
  closeWebXRPreview();
  const request = previewRequest;
  await checkScenePreview();
  if (request !== previewRequest) return getSceneRuntimePreviewStatus();
  invalidateScriptPreview();
  await unityPreview.open();
  return getSceneRuntimePreviewStatus();
};
const runSceneRuntimePreview = () => {
  if (!editorLoading.ready.value) return;
  void startSceneRuntimePreview().catch((error) => {
    if (!editorLoading.ready.value) return;
    ElMessage.error(
      error instanceof Error ? error.message : "无法启动场景运行"
    );
  });
};

const registerPageWebMcpTools = () => {
  if (!sceneViewActive || scriptDrawerActive.value) return;
  const ownerId = id.value;
  const ownerSession = getHostSessionId();
  let registration: AbortController | null = null;
  const assertActive = () => {
    if (
      registration?.signal.aborted ||
      !sceneViewActive ||
      scriptDrawerActive.value ||
      ownerId !== id.value ||
      ownerSession !== getHostSessionId()
    ) {
      throw new Error("编辑器会话已经切换，请重新预览");
    }
  };
  const requestEditor = (...args: Parameters<typeof webMcpRpc.request>) => {
    assertActive();
    return webMcpRpc.request(...args);
  };
  const saveWebMcpSceneMutation = (
    ...args: Parameters<typeof persistWebMcpSceneMutation>
  ) => {
    try {
      assertActive();
    } catch {
      throw new WebMcpCompletionError(
        {
          status: "partial",
          editorApplied: true,
          persistence: "unverified",
          retry: "read_state_before_retry",
          ownerId,
          nodeId: args[0].nodeId,
          moduleId: args[0].moduleId,
        },
        "编辑器已应用修改，但会话已切换，请重新读取状态"
      );
    }
    return persistWebMcpSceneMutation(...args);
  };

  webMcpLifecycle?.abort();
  registration = webMcpLifecycle = registerSceneEditorWebMcpTools({
    getEditorLoadingState: editorLoading.getState,
    readPublication: async () => {
      assertActive();
      return (await getScenePublication(ownerId)).data;
    },
    operations: {
      getScope: () => ({
        actorId: String(userStore.userInfo?.id ?? ""),
        targetType: "verse",
        targetId: id.value,
        serverRevision: verse.value?.serverRevision ?? "",
      }),
    },
    getContext: () => ({
      scene: verse.value,
      dirty:
        hasUnsavedChangesBeforeUnload.value ||
        Boolean(pendingRestorePayload.value),
      loading: !editorLoading.ready.value,
      ready: editorLoading.ready.value,
    }),
    getLiveState: getLiveSceneState,
    searchEntities: async ({ query, page, pageSize }) => {
      const response = await getMetas(
        "-updated_at",
        query,
        page,
        "image,author,resources",
        "id,uuid,title,name,updated_at,image,events,resources,editable,viewable",
        pageSize
      );
      const totalHeader = response.headers?.["x-pagination-total-count"];
      const total = Number(totalHeader);
      return {
        items: response.data,
        page,
        pageSize,
        total: Number.isFinite(total) ? total : undefined,
      };
    },
    stageEntityPlacement: async ({ entityId, title, transform }) => {
      const scene = verse.value;
      if (!scene || !Number.isFinite(scene.id)) {
        throw new Error("场景数据尚未加载完成");
      }
      if (!scene.editable || !saveable.value) {
        throw new Error("当前账号没有修改此场景的权限");
      }

      const liveState = await getLiveSceneState();
      const hasUnsavedChanges =
        liveState.changed ||
        hasUnsavedChangesBeforeUnload.value ||
        Boolean(pendingRestorePayload.value);
      hasUnsavedChangesBeforeUnload.value = hasUnsavedChanges;
      if (liveState.loading) {
        throw new Error("场景实体仍在加载，请稍后重试");
      }
      if (hasUnsavedChanges) {
        throw new Error("当前场景存在未保存修改，请先保存后再创建放入预览");
      }
      if (!liveState.sceneVersion) {
        throw new Error("无法读取当前场景版本，请刷新编辑器后重试");
      }

      const entityResponse = await getMeta(entityId, {
        expand: "resources",
      });
      const entity = entityResponse.data;
      if (!entity || entity.viewable === false) {
        throw new Error("实体不存在或当前账号无权查看");
      }
      const entityTitle = entity.title || entity.name || `实体 ${entityId}`;
      const proposedTitle = uniqueSceneModuleTitle(
        title || entityTitle,
        liveState.verse
      );
      return {
        sceneId: scene.id,
        sceneVersion: liveState.sceneVersion,
        entityId: entity.id,
        entityUuid: entity.uuid,
        entityTitle,
        entityUpdatedAt: entity.updated_at,
        proposedTitle,
        transform,
        resourceCount: entity.resources?.length ?? 0,
        emptyEntity: countEntityRootNodes(entity.data) === 0,
      };
    },
    confirmEntityPlacement: async (preview) => {
      try {
        await ElMessageBox.confirm(
          formatEntityPlacementConfirmation(preview),
          "WebMCP",
          {
            confirmButtonText: t("common.entitySaveConfirm.confirm"),
            cancelButtonText: t("common.entitySaveConfirm.cancel"),
            distinguishCancelAndClose: true,
            closeOnClickModal: false,
            closeOnPressEscape: true,
            showCancelButton: true,
            customClass: "script-save-confirm-box",
          }
        );
        return true;
      } catch {
        return false;
      }
    },
    completeEntityPlacement: async (preview) => {
      const scene = verse.value;
      if (!scene || scene.id !== preview.sceneId) {
        throw new Error("当前场景已经切换，请重新创建实体放入预览");
      }
      if (!scene.editable || !saveable.value) {
        throw new Error("当前账号没有修改此场景的权限");
      }

      const liveState = await getLiveSceneState();
      if (
        liveState.changed ||
        Boolean(pendingRestorePayload.value) ||
        liveState.sceneVersion !== preview.sceneVersion
      ) {
        throw new Error("场景在预览后已发生变化，请重新创建实体放入预览");
      }

      const entityResponse = await getMeta(preview.entityId, {
        expand: "resources",
      });
      const entity = entityResponse.data;
      if (!entity || entity.uuid !== preview.entityUuid) {
        throw new Error("实体不存在或标识已经变化，请重新预览");
      }
      if (
        preview.entityUpdatedAt &&
        entity.updated_at &&
        preview.entityUpdatedAt !== entity.updated_at
      ) {
        throw new Error("实体在预览后已被更新，请重新预览");
      }

      const response = requireSuccessfulEditorResponse(
        await requestEditor(
          "webmcp-complete-scene-entity-placement",
          {
            expectedSceneVersion: preview.sceneVersion,
            operationId: preview.operationId,
            entity,
            title: preview.proposedTitle,
            transform: preview.transform as SceneModuleTransform,
          },
          120000
        )
      );
      const persistence = await saveWebMcpSceneMutation(
        response,
        {
          success: "实体已放入场景并保存，场景尚未发布",
          failure: "实体实例已放入编辑器",
        },
        preview
      );
      // Validation must include the entity just placed, before the next reload.
      if (verse.value?.id === preview.sceneId) {
        verse.value.metas = [
          ...(verse.value.metas ?? []).filter((item) => item.id !== entity.id),
          entity,
        ];
      }
      return {
        ...persistence,
        moduleId: String(response.moduleId),
        moduleTitle: String(response.moduleTitle || preview.proposedTitle),
        entityId: Number(response.entityId),
        transform: response.transform as SceneModuleTransform,
      };
    },
    stageModuleTransform: async (moduleId, transform) => {
      const scene = verse.value;
      if (!scene || !Number.isFinite(scene.id)) {
        throw new Error("场景数据尚未加载完成");
      }
      if (!scene.editable || !saveable.value) {
        throw new Error("当前账号没有修改此场景的权限");
      }

      const liveState = await getLiveSceneState();
      const hasUnsavedChanges =
        liveState.changed ||
        hasUnsavedChangesBeforeUnload.value ||
        Boolean(pendingRestorePayload.value);
      hasUnsavedChangesBeforeUnload.value = hasUnsavedChanges;
      if (liveState.loading) {
        throw new Error("场景实体仍在加载，请稍后重试");
      }
      if (hasUnsavedChanges) {
        throw new Error("当前场景存在未保存修改，请先保存后再创建变换预览");
      }

      const response = requireSuccessfulEditorResponse(
        await requestEditor("webmcp-stage-scene-module-transform", {
          moduleId,
          transform: transform as SceneModuleTransformPatch,
        })
      );
      const sceneVersion = String(response.sceneVersion || "");
      if (!sceneVersion || sceneVersion !== liveState.sceneVersion) {
        throw new Error("场景在读取变换时发生变化，请重新预览");
      }
      return {
        sceneId: scene.id,
        sceneVersion,
        moduleId: String(response.moduleId),
        moduleTitle: String(response.moduleTitle || "未命名实体实例"),
        current: response.current as SceneModuleTransformSnapshot,
        proposed: response.proposed as SceneModuleTransformSnapshot,
        changed: Boolean(response.changed),
      };
    },
    confirmModuleTransform: async (preview) => {
      try {
        await ElMessageBox.confirm(
          formatSceneModuleTransformConfirmation(preview),
          "WebMCP",
          {
            confirmButtonText: t("common.entitySaveConfirm.confirm"),
            cancelButtonText: t("common.entitySaveConfirm.cancel"),
            distinguishCancelAndClose: true,
            closeOnClickModal: false,
            closeOnPressEscape: true,
            showCancelButton: true,
            customClass: "script-save-confirm-box",
          }
        );
        return true;
      } catch {
        return false;
      }
    },
    completeModuleTransform: async (preview) => {
      const scene = verse.value;
      if (!scene || scene.id !== preview.sceneId) {
        throw new Error("当前场景已经切换，请重新创建实例变换预览");
      }
      if (!scene.editable || !saveable.value) {
        throw new Error("当前账号没有修改此场景的权限");
      }

      const liveState = await getLiveSceneState();
      if (
        liveState.changed ||
        Boolean(pendingRestorePayload.value) ||
        liveState.sceneVersion !== preview.sceneVersion
      ) {
        throw new Error("场景在预览后已发生变化，请重新创建实例变换预览");
      }

      const response = requireSuccessfulEditorResponse(
        await requestEditor("webmcp-complete-scene-module-transform", {
          expectedSceneVersion: preview.sceneVersion,
          moduleId: preview.moduleId,
          expectedCurrent: preview.current,
          proposed: preview.proposed,
        })
      );
      const persistence = await saveWebMcpSceneMutation(
        response,
        {
          success: "实体实例变换已保存，场景尚未发布",
          failure: "实体实例变换已应用到编辑器",
        },
        preview
      );
      return {
        ...persistence,
        moduleId: String(response.moduleId),
        moduleTitle: String(response.moduleTitle || preview.moduleTitle),
        transform: response.transform as SceneModuleTransformSnapshot,
        noChange: Boolean(response.noChange),
      };
    },
    stageModuleProperties: async (moduleId, properties) => {
      const scene = verse.value;
      if (!scene || !Number.isFinite(scene.id)) {
        throw new Error("场景数据尚未加载完成");
      }
      if (!scene.editable || !saveable.value) {
        throw new Error("当前账号没有修改此场景的权限");
      }

      const liveState = await getLiveSceneState();
      const hasUnsavedChanges =
        liveState.changed ||
        hasUnsavedChangesBeforeUnload.value ||
        Boolean(pendingRestorePayload.value);
      hasUnsavedChangesBeforeUnload.value = hasUnsavedChanges;
      if (liveState.loading) {
        throw new Error("场景实体仍在加载，请稍后重试");
      }
      if (hasUnsavedChanges) {
        throw new Error("当前场景存在未保存修改，请先保存后再创建属性预览");
      }

      const response = requireSuccessfulEditorResponse(
        await requestEditor("webmcp-stage-scene-module-properties", {
          moduleId,
          properties: properties as SceneModulePropertyPatch,
        })
      );
      const sceneVersion = String(response.sceneVersion || "");
      if (!sceneVersion || sceneVersion !== liveState.sceneVersion) {
        throw new Error("场景在读取实例属性时发生变化，请重新预览");
      }
      return {
        sceneId: scene.id,
        sceneVersion,
        moduleId: String(response.moduleId),
        moduleTitle: String(response.moduleTitle || "未命名实体实例"),
        current: response.current as SceneModulePropertySnapshot,
        proposed: response.proposed as SceneModulePropertySnapshot,
        changed: Boolean(response.changed),
      };
    },
    confirmModuleProperties: async (preview) => {
      try {
        await ElMessageBox.confirm(
          formatSceneModulePropertyConfirmation(preview),
          "WebMCP",
          {
            confirmButtonText: t("common.entitySaveConfirm.confirm"),
            cancelButtonText: t("common.entitySaveConfirm.cancel"),
            distinguishCancelAndClose: true,
            closeOnClickModal: false,
            closeOnPressEscape: true,
            showCancelButton: true,
            customClass: "script-save-confirm-box",
          }
        );
        return true;
      } catch {
        return false;
      }
    },
    completeModuleProperties: async (preview) => {
      const scene = verse.value;
      if (!scene || scene.id !== preview.sceneId) {
        throw new Error("当前场景已经切换，请重新创建实例属性预览");
      }
      if (!scene.editable || !saveable.value) {
        throw new Error("当前账号没有修改此场景的权限");
      }

      const liveState = await getLiveSceneState();
      if (
        liveState.changed ||
        Boolean(pendingRestorePayload.value) ||
        liveState.sceneVersion !== preview.sceneVersion
      ) {
        throw new Error("场景在预览后已发生变化，请重新创建实例属性预览");
      }

      const response = requireSuccessfulEditorResponse(
        await requestEditor("webmcp-complete-scene-module-properties", {
          expectedSceneVersion: preview.sceneVersion,
          moduleId: preview.moduleId,
          expectedCurrent: preview.current,
          proposed: preview.proposed,
        })
      );
      const persistence = await saveWebMcpSceneMutation(
        response,
        {
          success: "实体实例属性已保存，场景尚未发布",
          failure: "实体实例属性已应用到编辑器",
        },
        preview
      );
      return {
        ...persistence,
        moduleId: String(response.moduleId),
        moduleTitle: String(response.moduleTitle || preview.proposed.title),
        properties: response.properties as SceneModulePropertySnapshot,
        noChange: Boolean(response.noChange),
      };
    },
    stageModuleDeletion: async (moduleId) => {
      const scene = verse.value;
      if (!scene || !Number.isFinite(scene.id)) {
        throw new Error("场景数据尚未加载完成");
      }
      if (!scene.editable || !saveable.value) {
        throw new Error("当前账号没有修改此场景的权限");
      }

      const liveState = await getLiveSceneState();
      const hasUnsavedChanges =
        liveState.changed ||
        hasUnsavedChangesBeforeUnload.value ||
        Boolean(pendingRestorePayload.value);
      hasUnsavedChangesBeforeUnload.value = hasUnsavedChanges;
      if (liveState.loading) {
        throw new Error("场景实体仍在加载，请稍后重试");
      }
      if (hasUnsavedChanges) {
        throw new Error("当前场景存在未保存修改，请先保存后再创建删除预览");
      }

      const response = requireSuccessfulEditorResponse(
        await requestEditor("webmcp-stage-scene-module-deletion", {
          moduleId,
        })
      );
      const sceneVersion = String(response.sceneVersion || "");
      if (!sceneVersion || sceneVersion !== liveState.sceneVersion) {
        throw new Error("场景在读取实例删除范围时发生变化，请重新预览");
      }
      const entityId = Number(response.entityId);
      return {
        sceneId: scene.id,
        sceneVersion,
        moduleId: String(response.moduleId),
        moduleTitle: String(response.moduleTitle || "未命名实体实例"),
        entityId:
          Number.isSafeInteger(entityId) && entityId > 0 ? entityId : null,
        visible: Boolean(response.visible),
        descendantCount: Number(response.descendantCount) || 0,
      };
    },
    confirmModuleDeletion: async (preview) => {
      try {
        await ElMessageBox.confirm(
          formatSceneModuleDeletionConfirmation(preview),
          "WebMCP 删除确认",
          {
            confirmButtonText: t("common.delete"),
            cancelButtonText: t("common.entitySaveConfirm.cancel"),
            distinguishCancelAndClose: true,
            closeOnClickModal: false,
            closeOnPressEscape: true,
            showCancelButton: true,
            type: "warning",
            customClass: "script-save-confirm-box",
          }
        );
        return true;
      } catch {
        return false;
      }
    },
    completeModuleDeletion: async (preview) => {
      const scene = verse.value;
      if (!scene || scene.id !== preview.sceneId) {
        throw new Error("当前场景已经切换，请重新创建实例删除预览");
      }
      if (!scene.editable || !saveable.value) {
        throw new Error("当前账号没有修改此场景的权限");
      }

      const liveState = await getLiveSceneState();
      if (
        liveState.changed ||
        Boolean(pendingRestorePayload.value) ||
        liveState.sceneVersion !== preview.sceneVersion
      ) {
        throw new Error("场景在预览后已发生变化，请重新创建实例删除预览");
      }

      const response = requireSuccessfulEditorResponse(
        await requestEditor("webmcp-complete-scene-module-deletion", {
          expectedSceneVersion: preview.sceneVersion,
          moduleId: preview.moduleId,
          expected: {
            moduleTitle: preview.moduleTitle,
            entityId: preview.entityId,
            visible: preview.visible,
            descendantCount: preview.descendantCount,
          },
        })
      );
      const persistence = await saveWebMcpSceneMutation(
        response,
        {
          success: "实体实例已删除并保存，场景尚未发布",
          failure: "实体实例已从编辑器删除",
        },
        preview
      );
      const entityId = Number(response.entityId);
      return {
        ...persistence,
        moduleId: String(response.moduleId),
        moduleTitle: String(response.moduleTitle || preview.moduleTitle),
        entityId:
          Number.isSafeInteger(entityId) && entityId > 0 ? entityId : null,
        removedObjectCount: Number(response.removedObjectCount) || 1,
      };
    },
    stageScenePublication: async () => {
      assertScriptPersisted();
      const scene = verse.value;
      if (!scene || !Number.isFinite(scene.id)) {
        throw new Error("场景数据尚未加载完成");
      }
      if (!scene.editable || !saveable.value) {
        throw new Error("当前账号没有发布此场景的权限");
      }

      const liveState = await getLiveSceneState();
      const hasUnsavedChanges =
        liveState.changed ||
        hasUnsavedChangesBeforeUnload.value ||
        Boolean(pendingRestorePayload.value);
      hasUnsavedChangesBeforeUnload.value = hasUnsavedChanges;
      if (liveState.loading) {
        throw new Error("场景实体仍在加载，暂时不能发布");
      }
      if (hasUnsavedChanges) {
        throw new Error("当前场景存在未保存修改，请先保存后再发布");
      }
      if (!liveState.sceneVersion) {
        throw new Error("无法读取当前场景版本，请刷新编辑器后重试");
      }

      const validation = validateScene(scene, liveState);
      if (!validation.valid) {
        throw new Error(`场景校验失败：${validation.errors.join("；")}`);
      }
      if (validation.moduleCount === 0) {
        throw new Error("空场景不能发布，请先放入至少一个实体");
      }
      await checkPublicationResources();
      return {
        sceneId: scene.id,
        sceneVersion: liveState.sceneVersion,
        sceneName: scene.name || "未命名场景",
        moduleCount: validation.moduleCount,
        warningCount: validation.warnings.length,
        warnings: validation.warnings.slice(0, 8),
        alreadyPublished: (await getScenePublication(scene.id)).data.published,
      };
    },
    confirmScenePublication: async (preview) => {
      try {
        await ElMessageBox.confirm(
          formatScenePublicationConfirmation(preview),
          "WebMCP 发布确认",
          {
            confirmButtonText: t("verse.page.list.releaseConfirm.confirm"),
            cancelButtonText: t("verse.page.list.releaseConfirm.cancel"),
            distinguishCancelAndClose: true,
            closeOnClickModal: false,
            closeOnPressEscape: true,
            showCancelButton: true,
            type: "warning",
            customClass: "script-save-confirm-box",
          }
        );
        return true;
      } catch {
        return false;
      }
    },
    completeScenePublication: async (preview) => {
      assertScriptPersisted();
      const isCurrentPublication = capturePublicationScope();
      const scene = verse.value;
      if (!scene || scene.id !== preview.sceneId) {
        throw new Error("当前场景已经切换，请重新执行发布前检查");
      }
      if (!scene.editable || !saveable.value) {
        throw new Error("当前账号没有发布此场景的权限");
      }

      const liveState = await getLiveSceneState();
      if (
        liveState.loading ||
        liveState.changed ||
        hasUnsavedChangesBeforeUnload.value ||
        Boolean(pendingRestorePayload.value) ||
        liveState.sceneVersion !== preview.sceneVersion
      ) {
        throw new Error("场景在发布预览后发生了变化，请重新执行发布前检查");
      }
      const validation = validateScene(scene, liveState);
      if (!validation.valid || validation.moduleCount === 0) {
        throw new Error(
          validation.errors.length > 0
            ? `场景校验失败：${validation.errors.join("；")}`
            : "空场景不能发布"
        );
      }

      const readiness = await checkPublicationResources();
      if (
        readiness.sceneId !== preview.sceneId ||
        readiness.sceneVersion !== preview.sceneVersion
      ) {
        throw new Error("资源检查期间场景发生变化，请重新执行发布前检查");
      }
      assertActive();
      if (!isCurrentPublication())
        throw new Error("编辑器会话或账号已经切换，请重新执行发布前检查");
      assertScriptPersisted();
      const snapshotResponse = await takePhoto(
        scene.id,
        writeOptionsForPreview(preview, scene.serverRevision),
        async () => {
          if (!isCurrentPublication() || !saveable.value) return false;
          const live = await getLiveSceneState();
          assertActive();
          assertScriptPersisted();
          return (
            isCurrentPublication() &&
            !live.loading &&
            !live.changed &&
            !hasUnsavedChangesBeforeUnload.value &&
            !pendingRestorePayload.value &&
            live.sceneVersion === preview.sceneVersion
          );
        }
      );
      const snapshot = isRecord(snapshotResponse.data)
        ? snapshotResponse.data
        : {};
      const result = await readBackScenePublication({
        sceneId: scene.id,
        snapshot,
        refresh: () => getVerse(scene.id, VERSE_SCENE_EXPAND),
        isCurrent: isCurrentPublication,
        apply: (response) => {
          if (verse.value?.id === scene.id) verse.value = response.data;
        },
      });
      if (isCurrentPublication())
        ElMessage.success(t("verse.page.list.releaseConfirm.success"));
      return result;
    },
    readEntityForReadiness: async (entityId) =>
      (await getMeta(entityId, { expand: "resources,metaCode" })).data,
    validateForReadiness: async () =>
      validateScene(verse.value, await getLiveSceneState()),
    getPreviewStatus: getSceneRuntimePreviewStatus,
    startPreview: startSceneRuntimePreview,
    stopPreview: async () => {
      closeWebXRPreview();
      await unityPreview.close();
      return getSceneRuntimePreviewStatus();
    },
    onRegistrationError: (toolName, error) => {
      logger.warn(`WebMCP tool registration failed: ${toolName}`, error);
    },
  });
};

onActivated(() => {
  sceneViewActive = true;
  activateToolbar();
  registerPageWebMcpTools();
});
onDeactivated(() => {
  sceneViewActive = false;
  closeWebXRPreview();
  scriptPersistence.clear();
  unregisterToolbar(toolbarOwner);
  webMcpLifecycle?.abort();
  webMcpRpc.cancel();
});

const prepareEditorClose = async () => {
  if (!((await scriptDrawer.value?.resolveBeforeLeave()) ?? true)) return false;
  if (!(await resolveUnsavedBeforeLeave())) return false;
  closeWebXRPreview();
  await unityPreview.close();
  await scriptDrawer.value?.closeAfterNavigation();
  return true;
};

useStudioEditorBridge({
  kind: "scene",
  id: () => id.value,
  enabled: () => isStudioEditorEmbedRoute(route),
  title: () => (verse.value?.id === id.value ? verse.value.name : undefined),
  dirty: () => {
    const scriptState = scriptDrawer.value?.getState();
    return (
      hasUnsavedChangesBeforeUnload.value ||
      isSavingVersion.value ||
      !!scriptState?.dirty ||
      !!scriptState?.saving
    );
  },
  prepareClose: prepareEditorClose,
});
onBeforeRouteLeave(async () => {
  frameToPark = undefined;
  if (!(await prepareEditorClose())) return false;
  // Capture the outgoing owner here. useRoute() already points at the new
  // page by the time onBeforeUnmount runs. A cancelled navigation parks nothing.
  const documentId = editorInitialization.getDocumentId();
  if (
    documentId &&
    initializedScope &&
    initializedScope === sceneScope() &&
    initializedSnapshot &&
    editor.value &&
    editorLoading.ready.value &&
    !hasUnsavedChangesBeforeUnload.value &&
    !isSavingVersion.value &&
    !isPublishingVerse.value &&
    !scriptPersistence.needsPersistence.value &&
    !scriptDrawer.value?.getState().dirty
  ) {
    frameToPark = {
      frame: editor.value,
      scope: initializedScope,
      session: getHostSessionId(),
      documentId,
      snapshot: initializedSnapshot,
    };
  }
  return true;
});
onBeforeRouteUpdate((to, from) => {
  frameToPark = undefined;
  if (
    to.query.id === from.query.id &&
    to.query.scope === from.query.scope &&
    to.query.studioEmbed === from.query.studioEmbed
  )
    return true;
  return prepareEditorClose();
});

watch(toolbarStatus, (status) => {
  updateToolbarStatus(toolbarOwner, status);
});

watch([autoSaveEnabled, autoSaveIntervalSeconds], () => {
  persistSceneDraftSettings();
  restartAutoSaveTimer();
});

watch(
  () => settingsStore.theme,
  (newTheme) => {
    postStandardMessage("THEME_CHANGE", {
      theme: newTheme === ThemeEnum.DARK ? "dark" : "light",
      dark: newTheme === ThemeEnum.DARK,
    });
  }
);

onBeforeUnmount(() => {
  sceneViewActive = false;
  checkingFrame?.abort();
  checkingFrame = null;
  const retained =
    frameToPark &&
    frameToPark.frame === editor.value &&
    frameToPark.session === getHostSessionId() &&
    !hasUnsavedChangesBeforeUnload.value &&
    !isSavingVersion.value &&
    parkSceneFrame(frameToPark);
  closeWebXRPreview();
  scriptPersistence.clear();
  editorInitialization.reset();
  webMcpLifecycle?.abort();
  webMcpLifecycle = null;
  webMcpRpc.cancel();
  editorContentReady.value = false;
  if (!retained && editor.value) postStandardMessage("DESTROY");
  unregisterToolbar(toolbarOwner);
  clearAutoSaveTimer();
  window.removeEventListener("message", handleMessage);
  window.removeEventListener("beforeunload", handleBeforeUnload);
  if (unsavedCheckPollingTimer !== null) {
    window.clearInterval(unsavedCheckPollingTimer);
    unsavedCheckPollingTimer = null;
  }
  pendingRequests.clear();
  cleanupPendingResolver();
});
</script>

<style lang="scss" scoped>
.verse-scene {
  display: flex;
  flex-direction: column;
  height: calc(100vh - var(--app-navbar-height, 60px));
  height: calc(100dvh - var(--app-navbar-height, 60px));
  overflow: hidden;

  :deep(.el-container) {
    flex: 1 1 auto;
    min-height: 0;
  }

  :deep(.el-main) {
    position: relative;
  }
}

.editor-container {
  position: relative;
  padding: 0;
  overflow: hidden;
}

.content {
  display: block;
  width: 100%;
  height: 100%;
  background: var(--bg-card, #fff);
  border: 0;
  outline: none;
}
</style>

<style lang="scss">
/* 隐藏当前页面的 footer */
.main-container:has(.verse-scene) > footer {
  display: none !important;
}
</style>
