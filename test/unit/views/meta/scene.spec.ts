import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, defineComponent, nextTick, reactive, ref } from "vue";
import parityScene from "../../../fixtures/webxr/parity.json";

const mockRoute = reactive({
  query: {
    id: "1",
    title: "test-scene",
    scope: undefined as string | undefined,
  },
});

const mockPush = vi.fn();
let leaveCurrentScene: () => Promise<boolean>;
const mockPostStandardMessage = vi.fn();
const mockSendRequest = vi.fn();
let mockHostSession = "test-session";
const mockGetMeta = vi.fn();
const mockResourceRequest = vi.fn();
vi.mock("@/utils/request", () => ({ default: mockResourceRequest }));
const mockGetPolygen = vi.fn();
const mockPutMeta = vi.fn();
const mockGetVerse = vi.fn();
const mockPutVerse = vi.fn();
const mockDirty = ref(false);
const mockUnconfirmedPersistence = ref(false);
let mockUseActualSaveGuard = false;
const mockResolveLeaveSave = vi.fn();
const mockConfirmEditorSave = vi.fn();
vi.mock("@/utils/confirmEditorSave", () => ({
  confirmEditorSave: mockConfirmEditorSave,
}));
const mockAppStore = reactive({ language: "zh-CN" });
const mockActor = reactive({ id: 7 });
const mockGetVerses = vi.fn();
const mockRegisterToolbar = vi.fn();
const mockUpdateToolbarStatus = vi.fn();
const mockUnregisterToolbar = vi.fn();
const mockDrawerOpen = vi.fn();
const mockDrawerAllowClose = ref(true);
const mockDrawerState = reactive({
  open: false,
  ready: false,
  dirty: false,
  needsPersistence: false,
  saving: false,
  tab: null as "blockly" | "script" | null,
});
let mockReadDrawerData: () => unknown = () => undefined;
let mockEmitDrawerSaved: (result: unknown) => void = () => {};
let mockEmitDrawerState: (result: unknown) => void = () => {};

vi.mock("vue-router", () => ({
  createRouter: vi.fn(() => ({
    push: mockPush,
    replace: vi.fn(),
    beforeEach: vi.fn(),
    afterEach: vi.fn(),
  })),
  createWebHistory: vi.fn(() => ({})),
  useRoute: vi.fn(() => mockRoute),
  useRouter: vi.fn(() => ({ push: mockPush, getRoutes: () => [] })),
  onBeforeRouteLeave: (guard: () => Promise<boolean>) => {
    leaveCurrentScene = guard;
  },
  onBeforeRouteUpdate: vi.fn(),
}));

vi.mock("vue-i18n", () => ({
  createI18n: vi.fn(() => ({})),
  useI18n: vi.fn(() => ({
    t: (key: string) => key,
  })),
}));

vi.mock("@/utils/logger", () => ({
  logger: {
    error: vi.fn(),
    warn: vi.fn(),
    log: vi.fn(),
  },
}));

vi.mock("@/api/v1/meta", () => ({
  getMeta: mockGetMeta,
  getMetas: vi.fn(),
  putMeta: mockPutMeta,
}));

vi.mock("@/api/v1/write-protocol", () => ({
  getScenePublication: vi.fn(async () => ({ data: { published: false } })),
  getWriteReceipt: vi.fn(),
}));

vi.mock("@/api/v1/prefab", () => ({ getPrefab: vi.fn() }));

vi.mock("@/api/v1/files", () => ({
  postFile: vi.fn(),
}));

vi.mock("@/api/v1/verse", () => ({
  getVerses: mockGetVerses,
  getVerse: mockGetVerse,
  putVerse: mockPutVerse,
  takePhoto: vi.fn(),
}));

vi.mock("@/api/v1/resources", () => ({
  getAudio: vi.fn(),
  getParticle: vi.fn(),
  getPolygen: mockGetPolygen,
  getPicture: vi.fn(),
  getResources: vi.fn(),
  getVideo: vi.fn(),
  getVoxel: vi.fn(),
}));

vi.mock("@/api/v1/phototype", () => ({
  getPhototypes: vi.fn(),
}));

vi.mock("@/components/Dialog", () => ({
  Message: {
    success: vi.fn(),
  },
}));

vi.mock("@/store/modules/app", () => ({
  useAppStore: () => mockAppStore,
}));

vi.mock("@/store/modules/user", () => ({
  useUserStore: () => ({
    userInfo: mockActor,
    getRole: () => "editor",
  }),
}));

vi.mock("@/store/modules/settings", () => ({
  useSettingsStore: () => ({
    theme: "light",
  }),
}));

vi.mock("@/store/modules/config", () => ({
  useFileStore: () => ({
    store: {
      fileMD5: vi.fn(),
      publicHandler: vi.fn(),
      fileHas: vi.fn(),
      fileUpload: vi.fn(),
      fileUrl: vi.fn(),
    },
  }),
}));

vi.mock("@casl/vue", () => ({
  useAbility: () => ({
    can: () => true,
  }),
}));

vi.mock("@/utils/ability", () => ({
  AbilityEdit: class AbilityEdit {
    constructor(public type: string) {}
  },
}));

vi.mock("@/utils/i18n", () => ({
  translateRouteTitle: (value: string) => value,
}));

vi.mock("@/environment", () => ({
  default: {
    api: "https://api.example.test",
    buildVersion: "test-build",
    editor: "https://editor.example.test",
  },
}));

vi.mock("@/utils/base64", () => ({
  safeAtob: vi.fn(),
}));

vi.mock("@vueuse/core", () => ({
  until: () => ({
    toBeTruthy: async () => undefined,
  }),
}));

vi.mock("@/composables/useEditorVersionToolbar", () => ({
  useEditorVersionToolbar: () => ({
    registerToolbar: mockRegisterToolbar,
    updateToolbarStatus: mockUpdateToolbarStatus,
    unregisterToolbar: mockUnregisterToolbar,
  }),
}));

vi.mock("@/composables/useIframeMessaging", () => ({
  useIframeMessaging: () => ({
    postStandardMessage: mockPostStandardMessage,
    sendRequest: mockSendRequest,
    pendingRequests: new Map(),
    getHostSessionId: () => mockHostSession,
    resumeHostSession: (session: string) => {
      mockHostSession = session;
    },
  }),
}));

vi.mock("@/composables/useSceneSaveGuard", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/composables/useSceneSaveGuard")>();
  return {
    useSceneSaveGuard: (
      options: Parameters<typeof actual.useSceneSaveGuard>[0]
    ) =>
      mockUseActualSaveGuard
        ? actual.useSceneSaveGuard(options)
        : {
            hasUnsavedChangesBeforeUnload: mockDirty,
            hasUnconfirmedPersistence: mockUnconfirmedPersistence,
            markPersistenceUnverified: () => {
              mockUnconfirmedPersistence.value = true;
              mockDirty.value = true;
            },
            markPersistenceAcknowledged: () => {
              mockUnconfirmedPersistence.value = false;
              mockDirty.value = false;
            },
            resetUnsavedState: () => {
              mockUnconfirmedPersistence.value = false;
              mockDirty.value = false;
            },
            syncUnsavedChangesForBeforeUnload: vi.fn(),
            resolveLeaveSave: mockResolveLeaveSave,
            requestSceneSave: vi.fn(),
            requestManualSceneSave: vi.fn(),
            isManualSavePending: () => false,
            resolveUnsavedBeforeLeave: vi.fn(async () => true),
            handleBeforeUnload: vi.fn(),
            cleanupPendingResolver: vi.fn(),
          },
  };
});

vi.mock("@/store/modules/domain", () => ({
  useDomainStore: () => ({ legacyCompatibilityEnabled: false }),
}));
vi.mock("@/components/MrPP/PrefabDialog.vue", () => ({
  default: defineComponent({ template: "<div />" }),
}));
vi.mock("@/components/MrPP/KnightDataDialog.vue", () => ({
  default: defineComponent({ template: "<div />" }),
}));
vi.mock("@/components/MrPP/ResourceDialog.vue", () => ({
  default: defineComponent({
    name: "ResourceDialogStub",
    template: "<div class='resource-dialog-stub'></div>",
  }),
}));

vi.mock("@/components/MrPP/PhototypeDialog.vue", () => ({
  default: defineComponent({
    name: "PhototypeDialogStub",
    template: "<div class='phototype-dialog-stub'></div>",
  }),
}));

vi.mock("@/components/ScriptDraftDialog.vue", () => ({
  default: defineComponent({
    name: "ScriptDraftDialogStub",
    template: "<div class='script-draft-dialog-stub'></div>",
  }),
}));

vi.mock("@/components/VerseScriptDrawer.vue", () => ({
  default: defineComponent({
    name: "VerseScriptDrawerStub",
    props: { verseId: Number, title: String, sceneData: Object },
    emits: ["closed", "saved", "state-change"],
    setup(props, { expose, emit }) {
      mockReadDrawerData = () => props.sceneData;
      mockEmitDrawerSaved = (result) => emit("saved", result);
      mockEmitDrawerState = (result) => emit("state-change", result);
      expose({
        open: () => {
          mockDrawerOpen();
          mockDrawerState.open = true;
          mockDrawerState.tab = "blockly";
        },
        close: async (assertActive: () => void = () => {}) => {
          assertActive();
          if (!mockDrawerAllowClose.value) return false;
          Object.assign(mockDrawerState, {
            open: false,
            ready: false,
            dirty: false,
            needsPersistence: false,
            saving: false,
            tab: null,
          });
          emit("closed");
          return true;
        },
        getState: () => ({ ...mockDrawerState }),
        resolveBeforeLeave: async () => mockDrawerAllowClose.value,
        closeAfterNavigation: async () => {
          mockDrawerState.open = false;
          emit("closed");
          return true;
        },
      });
      return {};
    },
    template: "<div class='verse-script-drawer-stub'></div>",
  }),
}));

vi.mock("@/components/MetaScriptDrawer.vue", () => ({
  default: defineComponent({
    name: "MetaScriptDrawerStub",
    props: {
      metaId: Number,
      title: String,
      metaData: Object,
    },
    emits: ["closed", "saved", "state-change"],
    setup(props, { expose, emit }) {
      mockReadDrawerData = () => props.metaData;
      mockEmitDrawerSaved = (result) => emit("saved", result);
      mockEmitDrawerState = (result) => emit("state-change", result);
      expose({
        open: () => {
          mockDrawerOpen();
          mockDrawerState.open = true;
          mockDrawerState.tab = "blockly";
        },
        close: async (assertActive: () => void = () => {}) => {
          assertActive();
          if (!mockDrawerAllowClose.value) return false;
          mockDrawerState.needsPersistence = false;
          mockDrawerState.open = false;
          mockDrawerState.ready = false;
          mockDrawerState.tab = null;
          emit("closed");
          return true;
        },
        getState: () => ({ ...mockDrawerState }),
        resolveBeforeLeave: async () => mockDrawerAllowClose.value,
        closeAfterNavigation: async () => {
          mockDrawerState.open = false;
          emit("closed");
          return true;
        },
      });
      return {};
    },
    template: "<div class='meta-script-drawer-stub'></div>",
  }),
}));

vi.mock("@/components/MrPP/MetaDialog.vue", () => ({
  default: defineComponent({ template: "<div />" }),
}));
vi.mock("@/components/MrPP/KnightDataDialog.vue", () => ({
  default: defineComponent({ template: "<div />" }),
}));
vi.mock("@/components/UnityPreviewDialog.vue", () => ({
  default: defineComponent({ template: "<div />" }),
}));
const mockUnityOpen = vi.fn();
const mockUnityClose = vi.fn();
const mockWebXRPayload = vi.fn();
const openPopup = vi.fn();
const previewMessage = (
  source: Window,
  type: string,
  origin = location.origin,
  documentId = "first"
) =>
  window.dispatchEvent(
    new MessageEvent("message", { source, origin, data: { type, documentId } })
  );
vi.mock("@/composables/useUnityPreviewBridge", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/composables/useUnityPreviewBridge")
  >()),
  useUnityPreviewBridge: () => ({
    dialogRef: ref(null),
    visible: ref(false),
    frameVisible: ref(false),
    frameKey: ref(0),
    src: ref(""),
    ready: ref(false),
    status: ref("closed"),
    failure: ref(null),
    runtimeState: ref({ stage: "closed" }),
    close: mockUnityClose,
    open: mockUnityOpen,
    handleLoad: vi.fn(),
    handleClosed: vi.fn(),
  }),
}));

const flushAsync = async () => {
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
  await nextTick();
};
const sendReady = (
  documentId: string,
  origin = "https://editor.example.test",
  source = document.querySelector("iframe")?.contentWindow
) => {
  window.dispatchEvent(
    new MessageEvent("message", {
      source,
      origin,
      data: { type: "PLUGIN_READY", payload: { documentId } },
    })
  );
};
// Confirm the content probe separately from the PLUGIN_READY / INIT handshake.
const replyToLoadProbe = async (
  loading: boolean,
  loadProgress?: Record<string, unknown>,
  delay = 0
) => {
  await vi.advanceTimersByTimeAsync(delay);
  window.dispatchEvent(
    new MessageEvent("message", {
      source: document.querySelector("iframe")?.contentWindow,
      origin: "https://editor.example.test",
      data: {
        type: "RESPONSE",
        requestId: "webmcp-request",
        payload: {
          hostSessionId: mockHostSession,
          ok: true,
          loading,
          loadProgress,
        },
      },
    })
  );
  await flushAsync();
};
const finishEditorLoading = () => replyToLoadProbe(false);
const initCalls = () =>
  mockPostStandardMessage.mock.calls.filter(([type]) => type === "INIT");
const registerTools = () => {
  const registry = new Map<
    string,
    { execute: (input: unknown) => Promise<unknown> }
  >();
  Object.defineProperty(document, "modelContext", {
    configurable: true,
    value: {
      registerTool(
        tool: { name: string; execute: (input: unknown) => Promise<unknown> },
        options: { signal: AbortSignal }
      ) {
        registry.set(tool.name, tool);
        options.signal.addEventListener("abort", () => {
          if (registry.get(tool.name) === tool) registry.delete(tool.name);
        });
      },
    },
  });
  return registry;
};

const cleanups: Array<() => void> = [];

const makeMetaResponse = (id: number) => ({
  data: {
    id,
    serverRevision: `sha256:${"a".repeat(64)}`,
    editable: true,
    verseMetas: [],
    resources: [],
    data: {
      parameters: {
        uuid: `meta-${id}`,
      },
      children: {
        entities: [],
      },
    },
    events: null,
  },
});

async function mountSceneView(kind: "meta" | "verse" = "meta") {
  const { default: SceneView } =
    kind === "meta"
      ? await import("@/views/meta/scene.vue")
      : await import("@/views/verse/scene.vue");
  const el = document.createElement("div");
  document.body.appendChild(el);
  const app = createApp(SceneView);
  app.mount(el);

  cleanups.push(() => {
    app.unmount();
    el.remove();
  });

  return {
    el,
    get metaDetail() {
      return (
        app._instance!.setupState as {
          metaDetail: ReturnType<typeof makeMetaResponse>["data"] & {
            metaCode?: { blockly: string; lua?: string; js?: string };
          };
        }
      ).metaDetail;
    },
    get saving() {
      return (app._instance!.setupState as { isSavingVersion: boolean })
        .isSavingVersion;
    },
    setSaving(value: boolean) {
      (
        app._instance!.setupState as { isSavingVersion: boolean }
      ).isSavingVersion = value;
    },
    startPreview: () =>
      (
        app._instance!.setupState as {
          startSceneRuntimePreview: () => Promise<unknown>;
        }
      ).startSceneRuntimePreview(),
    prepareScriptPublication: () =>
      (
        app._instance!.setupState as {
          saveSceneBeforeScriptPublish: () => Promise<string | undefined>;
        }
      ).saveSceneBeforeScriptPublish(),
    releaseScene: (payload: Record<string, unknown>) =>
      (
        app._instance!.setupState as {
          releaseVerse: (payload: Record<string, unknown>) => Promise<void>;
        }
      ).releaseVerse(payload),
    persistSceneMutation: (response: Record<string, unknown>) =>
      (
        app._instance!.setupState as {
          persistWebMcpSceneMutation: (
            response: Record<string, unknown>,
            messages: { success: string; failure: string },
            preview: object
          ) => Promise<unknown>;
        }
      ).persistWebMcpSceneMutation(
        response,
        { success: "saved", failure: "not saved" },
        {}
      ),
    persistMetaMutation: (response: Record<string, unknown>) =>
      (
        app._instance!.setupState as {
          persistWebMcpMutation: (
            response: Record<string, unknown>,
            message: string,
            preview: object
          ) => Promise<unknown>;
        }
      ).persistWebMcpMutation(response, "entity save failed", {}),
    saveMeta: (...args: unknown[]) =>
      (
        app._instance!.setupState as {
          saveMeta: (...args: unknown[]) => Promise<boolean>;
        }
      ).saveMeta(...args),
    refresh: () =>
      (app._instance!.setupState as { refresh: () => Promise<void> }).refresh(),
    restoreDraft: (blocklyData: object) => {
      const state = app._instance!.setupState as {
        draftVersions: object[];
        restoreDraftVersion: (id: string) => void | Promise<void>;
      };
      state.draftVersions = [{ id: "draft", blocklyData }];
      return state.restoreDraftVersion("draft");
    },
  };
}

describe("views/meta/scene.vue", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockRoute.query.id = "1";
    mockRoute.query.title = "test-scene";
    mockRoute.query.scope = undefined;
    mockPush.mockReset();
    mockPostStandardMessage.mockReset();
    mockPostStandardMessage.mockReturnValue("init-request");
    mockHostSession = "test-session";
    mockGetVerse.mockReset();
    mockPutVerse.mockReset();
    mockResolveLeaveSave.mockReset();
    mockConfirmEditorSave.mockReset();
    mockConfirmEditorSave.mockResolvedValue("confirm");
    mockUnconfirmedPersistence.value = false;
    mockUseActualSaveGuard = false;
    mockAppStore.language = "zh-CN";
    mockActor.id = 7;
    mockDirty.value = false;
    mockGetVerse.mockImplementation(async (id: number) => makeMetaResponse(id));
    mockSendRequest.mockReset();
    mockSendRequest.mockReturnValue("webmcp-request");
    mockResourceRequest.mockReset();
    mockGetMeta.mockReset();
    mockGetPolygen.mockReset();
    mockPutMeta.mockReset();
    mockPutMeta.mockResolvedValue({
      data: { serverRevision: `sha256:${"b".repeat(64)}` },
    });
    mockGetVerses.mockReset();
    mockRegisterToolbar.mockReset();
    mockUpdateToolbarStatus.mockReset();
    mockUnregisterToolbar.mockReset();
    mockDrawerOpen.mockReset();
    mockDrawerAllowClose.value = true;
    Object.assign(mockDrawerState, {
      open: false,
      ready: false,
      dirty: false,
      needsPersistence: false,
      saving: false,
      tab: null,
    });
    mockReadDrawerData = () => undefined;
    mockEmitDrawerSaved = () => {};
    mockEmitDrawerState = () => {};

    mockGetMeta.mockImplementation(async (id: number) => makeMetaResponse(id));
    mockGetVerses.mockResolvedValue({
      data: [],
      headers: {
        "x-pagination-page-count": "1",
      },
    });
  });

  afterEach(() => {
    cleanups.forEach((cleanup) => cleanup());
    cleanups.length = 0;
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    delete (document as Document & { modelContext?: unknown }).modelContext;
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  describe("returning to a loaded scene", () => {
    const sameScene = () => ({
      data: { ...makeMetaResponse(1).data, viewable: true },
    });
    const prototype = HTMLElement.prototype;
    const nativeMove = Object.getOwnPropertyDescriptor(prototype, "moveBefore");
    beforeEach(() => {
      // jsdom does not implement an atomic iframe move. Preserve the window
      // identity here; the engine's native operation is exercised in Chromium.
      Object.defineProperty(prototype, "moveBefore", {
        configurable: true,
        value(this: HTMLElement, frame: HTMLIFrameElement) {
          const contentWindow = frame.contentWindow;
          this.append(frame);
          Object.defineProperty(frame, "contentWindow", {
            value: contentWindow,
            configurable: true,
          });
        },
      });
      mockGetVerse.mockImplementation(async () => sameScene());
    });
    afterEach(() => {
      if (nativeMove)
        Object.defineProperty(prototype, "moveBefore", nativeMove);
      else Reflect.deleteProperty(prototype, "moveBefore");
      window.dispatchEvent(new Event("pagehide"));
    });
    const closeScene = async (dirty = false) => {
      const first = await mountSceneView("verse");
      const frame = first.el.querySelector("iframe")!;
      sendReady("scene-document");
      await flushAsync();
      await finishEditorLoading();
      expect(frame.hasAttribute("inert")).toBe(false);
      mockDirty.value = dirty;
      expect(await leaveCurrentScene()).toBe(true);
      // The router changes the current query before unmounting the old view.
      mockRoute.query.id = "";
      cleanups.pop()!();
      mockRoute.query.id = "1";
      return frame;
    };
    const answerProbe = async (changed = false) => {
      window.dispatchEvent(
        new MessageEvent("message", {
          source: document.querySelector("iframe")?.contentWindow,
          origin: "https://editor.example.test",
          data: {
            type: "RESPONSE",
            requestId: "webmcp-request",
            payload: {
              hostSessionId: "test-session",
              ok: true,
              loading: false,
              changed,
            },
          },
        })
      );
      await flushAsync();
    };
    it("preserves the actual editor and sends no second INIT after both checks", async () => {
      const frame = await closeScene();
      expect(frame.isConnected).toBe(true);
      expect(frame.id).toBe("");
      expect(
        mockPostStandardMessage.mock.calls.some(([type]) => type === "DESTROY")
      ).toBe(false);
      mockHostSession = "new-route";
      const next = await mountSceneView("verse");
      expect(next.el.querySelector("#editor")).toBe(frame);
      expect(frame.style.visibility).toBe("hidden");
      await answerProbe();
      await finishEditorLoading();
      expect(mockGetVerse).toHaveBeenCalledTimes(2);
      expect(initCalls()).toHaveLength(1);
      expect(mockHostSession).toBe("test-session");
      expect(next.el.querySelector("#editor")).toBe(frame);
      expect(frame.style.visibility).toBe("");
      expect(frame.tabIndex).toBe(0);
      expect(frame.inert).toBe(false);
      expect(await leaveCurrentScene()).toBe(true);
      cleanups.pop()!();
      expect(frame.isConnected).toBe(true);
    });
    it.each([
      "dirty",
      "actor",
      "different-scene",
      "expired",
      "document-reloaded",
      "resource",
      "timeout",
      "live-change",
      "denied",
    ])("does a cold start on %s", async (reason) => {
      const frame = await closeScene(reason === "dirty");
      if (reason === "dirty") expect(frame.isConnected).toBe(false);
      if (reason === "actor") mockActor.id++;
      if (reason === "different-scene") mockRoute.query.id = "2";
      if (reason === "expired") await vi.advanceTimersByTimeAsync(90001);
      if (reason === "document-reloaded")
        frame.dispatchEvent(new Event("load"));
      if (reason === "resource")
        mockGetVerse.mockResolvedValueOnce({
          data: { ...sameScene().data, resources: [{ id: 3 }] },
        });
      if (reason === "denied")
        mockGetVerse.mockRejectedValueOnce(new Error("denied"));
      const next = await mountSceneView("verse");
      if (reason === "timeout") await vi.advanceTimersByTimeAsync(901);
      else if (["resource", "live-change"].includes(reason))
        await answerProbe(reason === "live-change");
      await flushAsync();
      expect(frame.isConnected).toBe(false);
      expect(next.el.querySelectorAll("iframe")).toHaveLength(1);
      expect(next.el.querySelector("#editor")).not.toBe(frame);
      expect(next.el.querySelector("#editor")?.hasAttribute("inert")).toBe(
        true
      );
    });
  });

  describe("verse preview entry points", () => {
    const error = vi.fn();
    const stored = {
      ...makeMetaResponse(1).data,
      ...parityScene.scene,
      viewable: true,
      metas: parityScene.metas,
      code: parityScene.script.lua,
    };
    const mountPreview = async (
      viewable = true,
      scene: object = stored,
      develop = true
    ) => {
      vi.stubEnv("VITE_WEBXR_PREVIEW", String(develop));
      vi.stubGlobal("open", openPopup);
      openPopup.mockClear();
      // jsdom has iframes but no native dialog methods or player document.
      const proto = HTMLDialogElement.prototype;
      const original = { showModal: proto.showModal, close: proto.close };
      proto.showModal = function () {
        this.open = true;
        const player = this.querySelector("iframe")!.contentWindow!;
        player.postMessage = ({ payload }: { payload: unknown }) =>
          mockWebXRPayload(payload);
        previewMessage(player, "WEBXR_READY");
      };
      proto.close = function () {
        this.open = false;
      };
      error.mockReset();
      mockUnityOpen.mockReset();
      mockUnityClose.mockReset();
      mockWebXRPayload.mockReset();
      vi.stubGlobal("ElMessage", { error, info: vi.fn() });
      cleanups.push(() => vi.unstubAllGlobals());
      mockGetVerse.mockResolvedValue({ data: { ...scene, viewable } });
      const view = await mountSceneView("verse");
      cleanups.push(() => Object.assign(proto, original));
      sendReady("preview-document");
      await flushAsync();
      await finishEditorLoading();
      const toolbar = mockRegisterToolbar.mock.calls.at(-1)![1];
      const respond = async (changed = false, live: unknown = stored.data) => {
        window.dispatchEvent(
          new MessageEvent("message", {
            source: view.el.querySelector("iframe")?.contentWindow,
            origin: "https://editor.example.test",
            data: {
              type: "RESPONSE",
              requestId: "webmcp-request",
              payload: {
                action: "webmcp-get-scene-state",
                hostSessionId: mockHostSession,
                ok: true,
                loading: false,
                changed,
                sceneVersion: "v1",
                verse: live,
              },
            },
          })
        );
        await flushAsync();
        await vi.advanceTimersByTimeAsync(0);
        await flushAsync();
      };
      return { el: view.el, toolbar, respond };
    };

    const legacyInstance = (id: number, suffix = 1) => {
      const { meta_id: _previous, ...parameters } =
        parityScene.scene.data.children.modules[0].parameters;
      return {
        type: "Meta",
        parameters: { ...parameters, id, uuid: "legacy-" + suffix },
      };
    };
    const legacySave = (ids = [7]) => ({
      ...stored,
      data: {
        children: { metas: ids.map((id, i) => legacyInstance(id, i + 1)) },
      },
      metas: [],
      resources: [],
    });
    const emptyEditor = { children: { modules: [] } };
    const hash = "a".repeat(32);
    const oldAsset = {
      id: 45,
      type: "polygen",
      image: { url: "https://untrusted.invalid/unused-cover.jpg" },
      file: {
        md5: hash,
        url:
          "http://mrpp-1257979353.cos.ap-chengdu.myqcloud.com/" + hash + ".glb",
      },
    };
    const originalEntity = (id: number) => ({
      ...parityScene.metas[0],
      id,
      viewable: true,
      resources: [oldAsset],
    });

    it("resolves each missing historical definition once and previews an empty iframe projection without modifying the save", async () => {
      const saved = legacySave([7, 7, 8]);
      const original = structuredClone(saved);
      const { toolbar, respond } = await mountPreview(true, saved);
      mockGetMeta.mockImplementation(async (id: number) => ({
        data: originalEntity(id),
      }));
      toolbar.onRunPreview();
      await respond(false, emptyEditor);
      expect(error).not.toHaveBeenCalled();
      expect(mockGetMeta.mock.calls.map(([id]) => id)).toEqual([7, 8]);
      expect(mockGetMeta).toHaveBeenCalledWith(
        7,
        { expand: "resources,metaCode" },
        expect.any(AbortSignal),
        { skipErrorMessage: true }
      );
      const payload = mockWebXRPayload.mock.calls[0][0];
      expect(payload.scene.data.children.modules).toMatchObject(
        [7, 7, 8].map((meta_id) => ({
          type: "Module",
          parameters: { meta_id },
        }))
      );
      expect(payload.metas).toMatchObject([{ id: 7 }, { id: 8 }]);
      expect(payload.metas[0].resources[0]).not.toHaveProperty("image");
      expect(payload.resources[0]).not.toHaveProperty("image");
      expect(oldAsset.image.url).toContain("unused-cover");
      expect(payload.resources).toHaveLength(1);
      expect(payload.resources[0].file.url).toBe(
        oldAsset.file.url.replace("http:", "https:")
      );
      expect(oldAsset.file.url.startsWith("http:")).toBe(true);
      expect(saved).toEqual(original);
      expect(mockPutMeta).not.toHaveBeenCalled();
      expect(mockPutVerse).not.toHaveBeenCalled();
    });

    it("keeps the legacy reference in modules and resolves the runtime save, never the live iframe ID", async () => {
      const saved = {
        ...legacySave(),
        data: { children: { modules: [legacyInstance(7)] } },
      };
      const { toolbar, respond } = await mountPreview(true, saved);
      mockGetMeta.mockResolvedValue({ data: originalEntity(7) });
      toolbar.onRunPreview();
      await respond(false, legacySave([99]).data);
      expect(mockGetMeta.mock.calls.map(([id]) => id)).toEqual([7]);
      expect(error).toHaveBeenCalledWith(
        expect.stringContaining("场景校验失败")
      );
      expect(mockWebXRPayload).not.toHaveBeenCalled();
    });

    it("handles eligible historic file URLs in both linked copies without an extra lookup", async () => {
      const saved = {
        ...stored,
        metas: stored.metas.map((m) => ({ ...m, resources: [oldAsset] })),
        resources: [oldAsset],
      };
      const { toolbar, respond } = await mountPreview(true, saved);
      toolbar.onRunPreview();
      await respond();
      expect(error).not.toHaveBeenCalled();
      const payload = mockWebXRPayload.mock.calls[0][0];
      expect(payload.metas[0].resources[0].file.url).toBe(
        oldAsset.file.url.replace("http:", "https:")
      );
      expect(payload.resources[0].file.url).toBe(
        payload.metas[0].resources[0].file.url
      );
      expect(mockGetMeta).not.toHaveBeenCalled();
    });

    it.each([
      ["denied", { viewable: false }],
      ["missing access flag", { viewable: undefined }],
      ["wrong id", { id: 8 }],
      ["no entity tree", { data: { children: {} } }],
      ["no resource list", { resources: null }],
      ["no file URL", { resources: [{ id: 45, file: {} }] }],
      ["invalid entity node", { data: { children: { entities: [{}] } } }],
    ])(
      "rejects incomplete or inaccessible legacy definitions (%s)",
      async (_, override) => {
        const { toolbar, respond } = await mountPreview(true, legacySave());
        mockGetMeta.mockResolvedValue({
          data: { ...originalEntity(7), ...override },
        });
        toolbar.onRunPreview();
        await respond(false, emptyEditor);
        expect(error).toHaveBeenCalledWith("verse.toolbar.webxrLoadFailed");
        expect(mockWebXRPayload).not.toHaveBeenCalled();
      }
    );

    it("cancels the remaining legacy requests after a rejected detail response", async () => {
      const { toolbar, respond } = await mountPreview(true, legacySave([7, 8]));
      const pending = Promise.withResolvers<{
        data: ReturnType<typeof originalEntity>;
      }>();
      mockGetMeta
        .mockRejectedValueOnce(Error("private error"))
        .mockReturnValueOnce(pending.promise);
      toolbar.onRunPreview();
      await respond(false, emptyEditor);
      expect(mockGetMeta.mock.calls[1][2].aborted).toBe(true);
      pending.resolve({ data: originalEntity(8) });
      await flushAsync();
      expect(error).toHaveBeenCalledWith("verse.toolbar.webxrLoadFailed");
      expect(mockWebXRPayload).not.toHaveBeenCalled();
    });

    it("rejects untrusted file URLs in nested legacy duplicates even when the top-level resource is trusted", async () => {
      const { toolbar, respond } = await mountPreview(true, {
        ...legacySave(),
        resources: [oldAsset],
      });
      const invalid = {
        ...oldAsset,
        file: { ...oldAsset.file, url: "https://untrusted.invalid/model.glb" },
      };
      mockGetMeta.mockResolvedValue({
        data: { ...originalEntity(7), resources: [invalid] },
      });
      toolbar.onRunPreview();
      await respond(false, emptyEditor);
      expect(error).toHaveBeenCalledWith("verse.toolbar.webxrAssetDenied");
      expect(mockWebXRPayload).not.toHaveBeenCalled();
    });

    it("checks the runtime save permission again before recovering any legacy definitions", async () => {
      const saved = legacySave();
      const { toolbar, respond } = await mountPreview(true, saved);
      mockGetVerse.mockResolvedValue({ data: { ...saved, viewable: false } });
      toolbar.onRunPreview();
      await respond(false, emptyEditor);
      expect(error).toHaveBeenCalledWith("verse.toolbar.webxrLoadFailed");
      expect(mockGetMeta).not.toHaveBeenCalled();
      expect(mockWebXRPayload).not.toHaveBeenCalled();
    });

    it("never falls back from an explicit empty modules array to stale metas", async () => {
      const saved = legacySave();
      const data = { children: { ...saved.data.children, modules: [] } };
      const { toolbar, respond } = await mountPreview(true, { ...saved, data });
      toolbar.onRunPreview();
      await respond(false, data);
      expect(error).toHaveBeenCalledWith("空场景不能启动运行预览");
      expect(mockGetMeta).not.toHaveBeenCalled();
      expect(mockWebXRPayload).not.toHaveBeenCalled();
    });

    it("does not interpret the id of a modern Module as an entity definition", async () => {
      const data = {
        children: { modules: [{ ...legacyInstance(7), type: "Module" }] },
      };
      const { toolbar, respond } = await mountPreview(true, {
        ...legacySave(),
        data,
      });
      toolbar.onRunPreview();
      await respond(false, data);
      expect(error).toHaveBeenCalledWith(expect.stringContaining("meta_id"));
      expect(mockGetMeta).not.toHaveBeenCalled();
      expect(mockWebXRPayload).not.toHaveBeenCalled();
    });

    it("keeps production on Unity with no WebXR window", async () => {
      const { toolbar, respond } = await mountPreview(true, stored, false);
      expect(toolbar.isPreparingWebXR).toBeNull();
      toolbar.onRunPreview();
      await respond();
      expect(mockUnityOpen).toHaveBeenCalledOnce();
      expect(openPopup).not.toHaveBeenCalled();
    });
    it("keeps Unity validation unchanged for a legacy save", async () => {
      const { toolbar, respond } = await mountPreview(
        true,
        legacySave(),
        false
      );
      toolbar.onRunPreview();
      await respond(false, emptyEditor);
      expect(mockUnityOpen).not.toHaveBeenCalled();
      expect(error).toHaveBeenCalledWith("空场景不能启动运行预览");
    });
    it("never fills a dirty WebXR projection", async () => {
      const { toolbar, respond } = await mountPreview(true, legacySave());
      toolbar.onRunPreview();
      await respond(true, emptyEditor);
      expect(error).toHaveBeenCalledWith(
        "运行预览读取已保存版本，请先保存当前场景修改"
      );
      expect(mockGetMeta).not.toHaveBeenCalled();
      expect(mockWebXRPayload).not.toHaveBeenCalled();
    });

    it.each(["user", "scene", "close", "dirty"] as const)(
      "does not mount a delayed legacy response after %s changes",
      async (change) => {
        const { toolbar, respond } = await mountPreview(
          true,
          legacySave([7, 8, 9, 10, 11])
        );
        const pending = Promise.withResolvers<void>();
        mockGetMeta.mockImplementation(async (id: number) => {
          await pending.promise;
          return { data: originalEntity(id) };
        });
        toolbar.onRunPreview();
        await respond(false, emptyEditor);
        expect(mockGetMeta).toHaveBeenCalledTimes(4);
        const signal = mockGetMeta.mock.calls[0][2] as AbortSignal;
        if (change === "user") mockActor.id = 8;
        if (change === "scene") mockRoute.query.id = "2";
        if (change === "close") window.dispatchEvent(new Event("pagehide"));
        if (change === "dirty") mockDirty.value = true;
        expect(signal.aborted).toBe(change !== "dirty");
        pending.resolve();
        await flushAsync();
        await vi.advanceTimersByTimeAsync(0);
        await flushAsync();
        expect(mockGetMeta).toHaveBeenCalledTimes(4);
        expect(mockWebXRPayload).not.toHaveBeenCalled();
        expect(toolbar.isPreparingWebXR()).toBe(false);
        if (change === "dirty")
          expect(error).toHaveBeenCalledWith(
            "运行预览读取已保存版本，请先保存当前场景修改"
          );
      }
    );

    it("runs WebXR in one modal and preserves the editor iframe", async () => {
      const { toolbar, respond, el } = await mountPreview();
      const frame = el.querySelector("#editor");
      toolbar.onRunPreview();
      expect(toolbar.isPreparingWebXR()).toBe(true);
      toolbar.onRunPreview();
      await respond();
      expect(error).not.toHaveBeenCalled();
      expect(toolbar.isPreparingWebXR()).toBe(false);
      expect(openPopup).not.toHaveBeenCalled();
      expect(mockWebXRPayload).toHaveBeenCalledOnce();
      expect(mockUnityOpen).not.toHaveBeenCalled();
      expect(mockGetVerse.mock.calls.slice(1).map((call) => call[2])).toEqual([
        "lua",
        "js",
      ]);
      expect(mockWebXRPayload).toHaveBeenCalledWith(
        expect.objectContaining({
          scene: parityScene.scene,
          metas: parityScene.metas,
          script: expect.objectContaining({ lua: parityScene.script.lua }),
        })
      );
      expect(frame).toBeTruthy();
      expect(el.querySelector("#editor")).toBe(frame);
      const players = el.querySelectorAll<HTMLIFrameElement>(
        'dialog[open] iframe[src="/webxr.html"]'
      );
      expect(players).toHaveLength(1);
      const player = players[0].contentWindow!;
      previewMessage(window, "WEBXR_CLOSE");
      previewMessage(player, "WEBXR_CLOSE", "https://other.invalid");
      await nextTick();
      expect(el.querySelector("dialog iframe")).toBe(players[0]);
      previewMessage(player, "WEBXR_CLOSE");
      await nextTick();
      expect(el.querySelector("dialog")).toBeNull();
      expect(el.querySelector("#editor")).toBe(frame);
    });
    it("replays one checked snapshot on runner reload and ignores late close messages", async () => {
      const { toolbar, respond, el } = await mountPreview();
      toolbar.onRunPreview();
      await respond();
      const frame = el.querySelector<HTMLIFrameElement>("dialog iframe")!;
      const player = frame.contentWindow!;
      const reads = mockGetVerse.mock.calls.length;
      previewMessage(player, "WEBXR_READY");
      previewMessage(player, "WEBXR_READY", "https://other.invalid", "second");
      expect(mockWebXRPayload).toHaveBeenCalledOnce();
      previewMessage(player, "WEBXR_READY", location.origin, "second");
      previewMessage(player, "WEBXR_READY", location.origin, "second");
      expect(mockWebXRPayload).toHaveBeenCalledTimes(2);
      expect(mockWebXRPayload.mock.calls[1][0]).toBe(
        mockWebXRPayload.mock.calls[0][0]
      );
      expect(mockGetVerse).toHaveBeenCalledTimes(reads);
      previewMessage(player, "WEBXR_CLOSE");
      await nextTick();
      expect(el.querySelector("dialog[open] iframe")).toBe(frame);
      previewMessage(player, "WEBXR_CLOSE", location.origin, "second");
      await nextTick();
      expect(el.querySelector("dialog")).toBeNull();
      previewMessage(player, "WEBXR_READY", location.origin, "third");
      expect(mockWebXRPayload).toHaveBeenCalledTimes(2);
    });
    it("dismisses the modal and reports a runner that never connects", async () => {
      const { toolbar, respond, el } = await mountPreview();
      HTMLDialogElement.prototype.showModal = function () {
        this.open = true;
      };
      toolbar.onRunPreview();
      await respond();
      expect(el.querySelector("dialog[open]")).toBeTruthy();
      await vi.advanceTimersByTimeAsync(60000);
      expect(error).toHaveBeenCalledWith("verse.toolbar.webxrLoadFailed");
      expect(el.querySelector("dialog")).toBeNull();
      expect(toolbar.isPreparingWebXR()).toBe(false);
      expect(mockWebXRPayload).not.toHaveBeenCalled();
    });
    it("cancels preparation and ignores a late response when the modal is closed", async () => {
      const { toolbar, respond, el } = await mountPreview();
      const pending = Promise.withResolvers<{ data: typeof stored }>();
      mockGetVerse.mockReturnValue(pending.promise);
      toolbar.onRunPreview();
      await respond();
      const signal = mockGetVerse.mock.calls.at(-1)![3] as AbortSignal;
      el.querySelector<HTMLButtonElement>("dialog button")!.click();
      expect(signal.aborted).toBe(true);
      pending.resolve({ data: stored });
      await flushAsync();
      expect(el.querySelector("dialog")).toBeNull();
      expect(toolbar.isPreparingWebXR()).toBe(false);
      expect(error).not.toHaveBeenCalled();
      expect(mockWebXRPayload).not.toHaveBeenCalled();
      expect(mockUnityOpen).not.toHaveBeenCalled();
    });

    it("passes both saved Blockly workspaces to WebXR when Lua is missing", async () => {
      const { toolbar, respond } = await mountPreview();
      const blockly = JSON.stringify({
        blocks: {
          blocks: [{ type: "input_signal", fields: { Event: "test" } }],
        },
      });
      const metaBlocks = JSON.stringify({
        blocks: { blocks: [{ type: "init_trigger" }] },
      });
      mockGetVerse.mockResolvedValue({
        data: {
          ...stored,
          code: "",
          verseCode: { lua: "", blockly },
          metas: stored.metas.map((meta) => ({
            ...meta,
            code: "",
            metaCode: { lua: "", blockly: metaBlocks },
          })),
        },
      });
      toolbar.onRunPreview();
      await respond();
      expect(error).not.toHaveBeenCalled();
      expect(mockWebXRPayload).toHaveBeenCalledWith(
        expect.objectContaining({
          script: expect.objectContaining({ blockly }),
          metas: expect.arrayContaining([
            expect.objectContaining({
              metaCode: expect.objectContaining({ blockly: metaBlocks }),
            }),
          ]),
        })
      );
    });

    it.each([true, false])(
      "requires viewable permission for %s",
      async (develop) => {
        const { toolbar } = await mountPreview(false, stored, develop);
        toolbar.onRunPreview();
        await flushAsync();
        expect(error).toHaveBeenCalledWith("当前账号没有预览此场景的权限");
        expect(mockGetVerse).toHaveBeenCalledOnce();
        expect(mockUnityOpen).not.toHaveBeenCalled();
        expect(mockWebXRPayload).not.toHaveBeenCalled();
      }
    );

    it("disposes the current WebXR preview on account changes", async () => {
      const { toolbar, respond, el } = await mountPreview();
      toolbar.onRunPreview();
      await respond();
      expect(el.querySelector("dialog[open]")).toBeTruthy();
      mockActor.id = 8;
      await nextTick();
      expect(el.querySelector("dialog")).toBeNull();
      expect(error).not.toHaveBeenCalled();
    });

    it("rejects unsaved WebXR changes before downloading scripts", async () => {
      const { toolbar, respond } = await mountPreview();
      toolbar.onRunPreview();
      await respond(true);
      expect(error).toHaveBeenCalledWith(
        "运行预览读取已保存版本，请先保存当前场景修改"
      );
      expect(mockGetVerse).toHaveBeenCalledOnce();
      expect(mockWebXRPayload).not.toHaveBeenCalled();
    });

    it("enforces the Unity origin allowlist before mounting WebXR", async () => {
      const { toolbar, respond } = await mountPreview();
      mockGetVerse.mockResolvedValue({
        data: {
          ...stored,
          resources: [{ url: "https://untrusted.invalid/model.glb?secret=1" }],
        },
      });
      toolbar.onRunPreview();
      await respond();
      expect(error).toHaveBeenCalledWith("verse.toolbar.webxrAssetDenied");
      expect(mockWebXRPayload).not.toHaveBeenCalled();
      expect(toolbar.isPreparingWebXR()).toBe(false);
    });

    it("cancels stale WebXR downloads on page exit", async () => {
      const { toolbar, respond } = await mountPreview();
      const pending = Promise.withResolvers<{ data: typeof stored }>();
      mockGetVerse.mockReturnValue(pending.promise);
      toolbar.onRunPreview();
      await respond();
      const signal = mockGetVerse.mock.calls.at(-1)![3] as AbortSignal;
      expect(signal.aborted).toBe(false);
      window.dispatchEvent(new Event("pagehide"));
      expect(signal.aborted).toBe(true);
      await respond();
      pending.resolve({ data: stored });
      await flushAsync();
      expect(error).not.toHaveBeenCalled();
      expect(mockUnityOpen).not.toHaveBeenCalled();
      expect(mockWebXRPayload).not.toHaveBeenCalled();
      expect(toolbar.isPreparingWebXR()).toBe(false);
    });
  });

  describe.each(["meta", "verse"] as const)(
    "%s script persistence ownership",
    (kind) => {
      const ownerKind = kind === "meta" ? "entity" : "scene";
      const revision = `sha256:${"a".repeat(64)}`;
      const openReadyDrawer = async () => {
        const registry = registerTools();
        const page = await mountSceneView(kind);
        sendReady("persistence-document");
        await flushAsync();
        await finishEditorLoading();
        const opening = registry
          .get(`xrugc_open_${ownerKind}_script_editor`)!
          .execute({});
        await flushAsync();
        window.dispatchEvent(
          new MessageEvent("message", {
            source: document.querySelector("iframe")?.contentWindow,
            origin: "https://editor.example.test",
            data: {
              type: "RESPONSE",
              requestId: "webmcp-request",
              payload: {
                action: `webmcp-get-${ownerKind}-state`,
                hostSessionId: mockHostSession,
                ok: true,
                entityId: 1,
                sceneId: 1,
                meta: makeMetaResponse(1).data.data,
                verse: makeMetaResponse(1).data.data,
                events: null,
                changed: false,
                loading: false,
                entityVersion: "v1",
                sceneVersion: "v1",
                contextGeneration: 1,
              },
            },
          })
        );
        await opening;
        Object.assign(mockDrawerState, { ready: true, needsPersistence: true });
        return { registry, page };
      };
      const notify = (ownerRevision = revision, editorKey = 1) =>
        mockEmitDrawerState({
          editorKey,
          ownerRevision,
          state: { ...mockDrawerState },
        });
      const readWorkspace = (registry: ReturnType<typeof registerTools>) =>
        registry.get(`xrugc_get_${ownerKind}_workspace_context`)!.execute({});

      it("retains persistence after closing the drawer without marking 3D edits dirty", async () => {
        const { registry, page } = await openReadyDrawer();
        notify();
        await expect(readWorkspace(registry)).resolves.toMatchObject({
          script: { dirty: false, needsPersistence: true },
        });
        expect(mockDirty.value).toBe(false);
        await registry
          .get(`xrugc_close_${ownerKind}_script_editor`)!
          .execute({});
        await expect(readWorkspace(registry)).resolves.toMatchObject({
          script: { open: false, needsPersistence: true },
        });
        // A late teardown notification must not erase the retained requirement.
        notify();
        await expect(readWorkspace(registry)).resolves.toMatchObject({
          script: { needsPersistence: true },
        });
        if (kind === "verse") {
          const requestsBeforeBlockedActions =
            mockSendRequest.mock.calls.length;
          await expect(page.startPreview()).rejects.toThrow(
            "请先保存当前 Blockly 工作区"
          );
          await expect(
            registry.get("xrugc_stage_scene_publication")!.execute({})
          ).resolves.toMatchObject({ isError: true, errorCode: "tool_failed" });
          expect(mockSendRequest).toHaveBeenCalledTimes(
            requestsBeforeBlockedActions
          );
          const failure = vi.fn();
          const confirmation = vi.fn();
          vi.stubGlobal("ElMessage", { error: failure, info: vi.fn() });
          vi.stubGlobal("ElMessageBox", { confirm: confirmation });
          mockRegisterToolbar.mock.calls.at(-1)![1].onRunPreview();
          await flushAsync();
          expect(failure).toHaveBeenCalledWith(
            expect.stringContaining("请先保存当前 Blockly 工作区")
          );
          await page.releaseScene({
            verse: {
              children: { modules: [{ parameters: { title: "live" } }] },
            },
          });
          expect(confirmation).not.toHaveBeenCalled();
          expect(failure).toHaveBeenCalledWith(
            "请先保存当前 Blockly 工作区，再运行或发布场景"
          );
        }
      });

      it("ignores stale revisions and clears only a current confirmed clean state", async () => {
        const { registry } = await openReadyDrawer();
        notify();
        mockDrawerState.needsPersistence = false;
        notify("old-revision");
        notify(revision, 2);
        await expect(readWorkspace(registry)).resolves.toMatchObject({
          script: { needsPersistence: true },
        });
        notify();
        await expect(readWorkspace(registry)).resolves.toMatchObject({
          script: { needsPersistence: false },
        });
      });

      it("clears the retained requirement after a matching script save receipt", async () => {
        const { registry } = await openReadyDrawer();
        notify();
        mockEmitDrawerSaved({
          [kind === "meta" ? "entityId" : "sceneId"]: 1,
          previousRevision: revision,
          serverRevision: `sha256:${"c".repeat(64)}`,
          [kind === "meta" ? "metaCode" : "verseCode"]: {
            blockly: "{}",
            js: "canonical()",
            lua: "canonical()",
          },
        });
        mockDrawerState.needsPersistence = false;
        await expect(readWorkspace(registry)).resolves.toMatchObject({
          script: { needsPersistence: false },
        });
        expect(mockDirty.value).toBe(false);
      });
    }
  );

  it("returns the confirmed parent revision after saving 3D edits before script publication", async () => {
    mockUseActualSaveGuard = true;
    vi.stubGlobal("ElMessage", {
      success: vi.fn(),
      error: vi.fn(),
      info: vi.fn(),
    });
    const scriptRevision = `sha256:${"b".repeat(64)}`;
    const sceneRevision = `sha256:${"c".repeat(64)}`;
    // Matching script receipt handling is exercised above. Start this parent
    // callback with its acknowledged B, then make the actual 3D save advance C.
    mockGetVerse.mockImplementation(async (id: number) => ({
      data: { ...makeMetaResponse(id).data, serverRevision: scriptRevision },
    }));
    const page = await mountSceneView("verse");
    sendReady("script-publication-3d-save");
    await flushAsync();
    await finishEditorLoading();
    mockPutVerse.mockResolvedValueOnce({
      data: { serverRevision: sceneRevision },
    });
    const respond = (payload: object) =>
      window.dispatchEvent(
        new MessageEvent("message", {
          source: document.querySelector("iframe")?.contentWindow,
          origin: "https://editor.example.test",
          data: {
            type: "RESPONSE",
            requestId: "webmcp-request",
            payload: { hostSessionId: mockHostSession, ...payload },
          },
        })
      );
    const liveScene = {
      children: { modules: [{ parameters: { title: "Unsaved 3D edit" } }] },
    };
    const preparation = page.prepareScriptPublication();
    await flushAsync();
    respond({
      action: "webmcp-get-scene-state",
      ok: true,
      verse: liveScene,
      changed: true,
      loading: false,
      sceneVersion: "live-v2",
    });
    await flushAsync();
    expect(mockSendRequest).toHaveBeenLastCalledWith("save-before-leave");
    respond({ action: "save-before-leave", verse: liveScene, events: null });
    await expect(preparation).resolves.toBe(sceneRevision);
    expect(mockPutVerse).toHaveBeenCalledWith(
      1,
      { data: liveScene },
      expect.objectContaining({ expectedRevision: scriptRevision })
    );
    expect(mockGetVerse).toHaveBeenCalledOnce(); // initial load; no preparation refetch
  });

  describe("organization scene viewing", () => {
    it("initializes an owned scene as read only and blocks script and scene writes", async () => {
      mockRoute.query.scope = "organization";
      const registry = registerTools();
      const view = await mountSceneView("verse");
      sendReady("organization-document");
      await flushAsync();
      await finishEditorLoading();

      expect(initCalls()[0][1].config).toMatchObject({
        saveable: false,
        data: { id: 1, editable: false },
      });
      expect(view.el.querySelector(".verse-script-drawer-stub")).toBeNull();
      await expect(
        registry.get("xrugc_open_scene_script_editor")!.execute({})
      ).resolves.toMatchObject({ isError: true });
      await expect(
        view.persistSceneMutation({ verse: makeMetaResponse(1).data.data })
      ).rejects.toThrow("当前场景仅供查看");
      expect(mockDrawerOpen).not.toHaveBeenCalled();
      expect(mockPutVerse).not.toHaveBeenCalled();

      const toolbar = mockRegisterToolbar.mock.calls.at(-1)![1];
      toolbar.onSave();
      expect(toolbar.onOpen).toBeNull();
      expect(toolbar.onOpenScript).toBeNull();
      expect(toolbar.onOpenPublications).toBeNull();
      expect(view.el.querySelector(".history-actions")).toBeNull();
      expect(mockConfirmEditorSave).not.toHaveBeenCalled();

      for (const event of [
        "edit-meta",
        "upload-cover",
        "release-verse",
        "goto",
      ]) {
        window.dispatchEvent(
          new MessageEvent("message", {
            source: view.el.querySelector("iframe")?.contentWindow,
            origin: "https://editor.example.test",
            data: {
              type: "EVENT",
              payload: {
                event,
                meta_id: 12,
                target: "blockly.js",
                imageData: "invalid",
              },
            },
          })
        );
      }
      window.dispatchEvent(
        new MessageEvent("message", {
          source: view.el.querySelector("iframe")?.contentWindow,
          origin: "https://editor.example.test",
          data: {
            type: "RESPONSE",
            payload: {
              action: "save-before-leave",
              verse: makeMetaResponse(1).data.data,
            },
          },
        })
      );
      await flushAsync();
      expect(mockPush).not.toHaveBeenCalled();
      expect(mockDrawerOpen).not.toHaveBeenCalled();
      expect(mockPutVerse).not.toHaveBeenCalled();
      expect(mockDirty.value).toBe(false);
    });

    it("reloads the same scene when switching between personal and organization views", async () => {
      const view = await mountSceneView("verse");
      sendReady("personal-document");
      await flushAsync();
      expect(initCalls()[0][1].config.saveable).toBe(true);
      const personalFrame = view.el.querySelector("iframe");

      mockRoute.query.scope = "organization";
      await flushAsync();
      expect(view.el.querySelector("iframe")).not.toBe(personalFrame);
      sendReady("organization-document");
      await flushAsync();
      expect(initCalls().at(-1)![1].config.saveable).toBe(false);

      mockRoute.query.scope = undefined;
      await flushAsync();
      sendReady("personal-document-again");
      await flushAsync();
      expect(initCalls().at(-1)![1].config.saveable).toBe(true);
    });
  });

  describe("entity script drawer host", () => {
    const workspaceTool = "xrugc_get_entity_workspace_context";
    const openTool = "xrugc_open_entity_script_editor";
    const closeTool = "xrugc_close_entity_script_editor";
    const contextTool = "xrugc_get_editor_context";
    const previousRevision = `sha256:${"a".repeat(64)}`;
    const nextRevision = `sha256:${"c".repeat(64)}`;
    const scriptCode = {
      blockly: "<xml><block type='entity_action'/></xml>",
      lua: "print('entity')",
      js: "console.log('entity')",
    };
    const liveData = {
      parameters: { uuid: "meta-1", name: "Unsaved 3D edits" },
      children: { entities: [{ parameters: { uuid: "live-node" } }] },
    };
    const liveEvents = [{ id: "unsaved-event", action: "show" }];
    const respondToSnapshot = (
      overrides: Record<string, unknown> = {},
      source = document.querySelector("iframe")?.contentWindow
    ) => {
      window.dispatchEvent(
        new MessageEvent("message", {
          source,
          origin: "https://editor.example.test",
          data: {
            type: "RESPONSE",
            requestId: "webmcp-request",
            payload: {
              action: "webmcp-get-entity-state",
              hostSessionId: "test-session",
              ok: true,
              entityId: 1,
              meta: liveData,
              events: liveEvents,
              changed: true,
              loading: false,
              entityVersion: "entity-live",
              contextGeneration: 1,
              ...overrides,
            },
          },
        })
      );
    };
    const openReadyDrawer = async () => {
      const registry = registerTools();
      const page = await mountSceneView();
      sendReady("entity-drawer-document");
      await flushAsync();
      await finishEditorLoading();
      const opening = registry.get(openTool)!.execute({});
      respondToSnapshot();
      await opening;
      await nextTick();
      return { registry, page };
    };

    it("reports loading without opening until the entity editor has initialized", async () => {
      const registry = registerTools();
      await mountSceneView();
      await expect(
        registry.get(workspaceTool)!.execute({})
      ).resolves.toMatchObject({
        entityId: 1,
        entity: { ready: false },
        script: { open: false },
      });
      await expect(registry.get(openTool)!.execute({})).resolves.toMatchObject({
        status: "loading",
        applied: false,
        retryAfterMs: 500,
      });
      expect(mockDrawerOpen).not.toHaveBeenCalled();
      expect(mockSendRequest).not.toHaveBeenCalled();
      expect(mockPutMeta).not.toHaveBeenCalled();
      expect(mockPush).not.toHaveBeenCalled();
    });

    it("passes a live unsaved snapshot to the drawer without navigation, saving or reinitialization", async () => {
      const { registry } = await openReadyDrawer();
      expect(mockSendRequest).toHaveBeenCalledWith(
        "webmcp-get-entity-state",
        {}
      );
      expect(mockReadDrawerData()).toMatchObject({
        id: 1,
        serverRevision: previousRevision,
        data: liveData,
        events: liveEvents,
      });
      expect((mockReadDrawerData() as { data: unknown }).data).not.toBe(
        liveData
      );
      expect(mockDrawerOpen).toHaveBeenCalledOnce();
      expect(mockDirty.value).toBe(true);
      expect(mockPutMeta).not.toHaveBeenCalled();
      expect(mockPush).not.toHaveBeenCalled();
      expect(mockGetMeta).toHaveBeenCalledOnce();
      expect(initCalls()).toHaveLength(1);
      await expect(
        registry.get(workspaceTool)!.execute({})
      ).resolves.toMatchObject({
        activeEditor: "entity-script",
        entity: { ready: true, dirty: true },
        script: { open: true, ready: false, tab: "blockly" },
      });
    });

    it("hydrates newly added unsaved resources and excludes deleted references without changing the host snapshot", async () => {
      const keptResource = { id: 101, type: "polygen", name: "Kept model" };
      const addedResource = { id: 202, type: "polygen", name: "New model" };
      const deletedResource = {
        id: 303,
        type: "polygen",
        name: "Deleted model",
      };
      mockGetMeta.mockResolvedValueOnce({
        data: {
          ...makeMetaResponse(1).data,
          resources: [keptResource, deletedResource],
        },
      });
      mockGetPolygen.mockResolvedValueOnce({ data: addedResource });
      const registry = registerTools();
      const page = await mountSceneView();
      sendReady("entity-drawer-document");
      await flushAsync();
      await finishEditorLoading();
      const opening = registry.get(openTool)!.execute({});
      respondToSnapshot({
        meta: {
          ...liveData,
          children: {
            entities: [
              { type: "Polygen", parameters: { resource: 101 } },
              { type: "Polygen", parameters: { resource: 202 } },
              { type: "Polygen", parameters: { resource: 202 } },
            ],
          },
        },
      });
      await opening;
      await nextTick();
      expect(mockGetPolygen).toHaveBeenCalledOnce();
      expect(mockGetPolygen).toHaveBeenCalledWith(202);
      expect(mockReadDrawerData()).toMatchObject({
        resources: [keptResource, addedResource],
      });
      expect(page.metaDetail.resources).toEqual([
        keptResource,
        deletedResource,
      ]);
      expect(mockDirty.value).toBe(true);
      expect(mockPutMeta).not.toHaveBeenCalled();
      expect(initCalls()).toHaveLength(1);
    });

    it("does not open a stale drawer when the owner changes while resource hydration is pending", async () => {
      const addedResource = { id: 202, type: "polygen", name: "New model" };
      let resolveResource!: (value: { data: typeof addedResource }) => void;
      mockGetPolygen.mockReturnValueOnce(
        new Promise((resolve) => {
          resolveResource = resolve;
        })
      );
      const registry = registerTools();
      await mountSceneView();
      sendReady("entity-drawer-document");
      await flushAsync();
      await finishEditorLoading();
      const opening = registry.get(openTool)!.execute({});
      const rejected = expect(opening).resolves.toMatchObject({
        isError: true,
        errorCode: "session_closed",
      });
      respondToSnapshot({
        meta: {
          ...liveData,
          children: {
            entities: [{ type: "Polygen", parameters: { resource: 202 } }],
          },
        },
      });
      await flushAsync();
      expect(mockGetPolygen).toHaveBeenCalledOnce();
      expect(mockGetPolygen).toHaveBeenCalledWith(202);
      expect(mockDrawerOpen).not.toHaveBeenCalled();
      mockRoute.query.id = "2";
      await nextTick();
      resolveResource({ data: addedResource });
      await rejected;
      expect(mockDrawerOpen).not.toHaveBeenCalled();
      expect(mockReadDrawerData()).toBeUndefined();
      expect(mockPutMeta).not.toHaveBeenCalled();
      await expect(
        registry.get(workspaceTool)!.execute({})
      ).resolves.toMatchObject({
        entityId: 2,
        activeEditor: "entity",
        script: { open: false },
      });
    });

    it("pauses entity tools while keeping workspace helpers and restores them on close", async () => {
      const registry = registerTools();
      await mountSceneView();
      sendReady("entity-drawer-document");
      await flushAsync();
      const staleContext = registry.get(contextTool)!;
      const helpers = [workspaceTool, openTool, closeTool].map((name) =>
        registry.get(name)
      );
      await finishEditorLoading();
      const opening = registry.get(openTool)!.execute({});
      respondToSnapshot();
      await opening;
      expect(registry.has(contextTool)).toBe(false);
      await expect(staleContext.execute({})).resolves.toMatchObject({
        isError: true,
        errorCode: "session_closed",
      });
      expect(
        [workspaceTool, openTool, closeTool].map((name) => registry.get(name))
      ).toEqual(helpers);
      await expect(registry.get(closeTool)!.execute({})).resolves.toMatchObject(
        {
          status: "closed",
          context: { activeEditor: "entity", script: { open: false } },
        }
      );
      expect(registry.has(contextTool)).toBe(true);
      expect(registry.get(contextTool)).not.toBe(staleContext);
      expect(
        [workspaceTool, openTool, closeTool].map((name) => registry.get(name))
      ).toEqual(helpers);
      expect(mockPutMeta).not.toHaveBeenCalled();
      expect(initCalls()).toHaveLength(1);
    });

    it("keeps the drawer active and entity tools paused when closing is cancelled", async () => {
      const { registry } = await openReadyDrawer();
      mockDrawerAllowClose.value = false;
      mockDrawerState.dirty = true;
      await expect(registry.get(closeTool)!.execute({})).resolves.toMatchObject(
        {
          status: "cancelled",
          rediscoverTools: false,
          context: {
            activeEditor: "entity-script",
            script: { open: true, dirty: true },
          },
        }
      );
      expect(registry.has(contextTool)).toBe(false);
      expect(mockPutMeta).not.toHaveBeenCalled();
    });

    it("adopts a matching script revision and code without clearing unsaved entity edits", async () => {
      const { page } = await openReadyDrawer();
      const before = JSON.parse(JSON.stringify(page.metaDetail));
      mockUnconfirmedPersistence.value = true;
      mockEmitDrawerSaved({
        entityId: 1,
        previousRevision,
        serverRevision: nextRevision,
        metaCode: scriptCode,
      });
      await nextTick();
      expect(page.metaDetail).toEqual({
        ...before,
        serverRevision: nextRevision,
        metaCode: scriptCode,
      });
      expect(mockDirty.value).toBe(true);
      expect(mockUnconfirmedPersistence.value).toBe(true);
      expect(mockPutMeta).not.toHaveBeenCalled();
      expect(initCalls()).toHaveLength(1);
    });

    it.each([
      { entityId: 2, previousRevision },
      { entityId: 1, previousRevision: `sha256:${"b".repeat(64)}` },
    ])(
      "ignores a script save from a different owner or revision: %j",
      async (saved) => {
        const { page } = await openReadyDrawer();
        const before = JSON.parse(JSON.stringify(page.metaDetail));
        mockEmitDrawerSaved({
          ...saved,
          serverRevision: nextRevision,
          metaCode: scriptCode,
        });
        await nextTick();
        expect(page.metaDetail).toEqual(before);
        expect(mockDirty.value).toBe(true);
        expect(mockPutMeta).not.toHaveBeenCalled();
        expect(initCalls()).toHaveLength(1);
      }
    );

    it("invalidates a pending snapshot when the owner changes before its response", async () => {
      const registry = registerTools();
      await mountSceneView();
      sendReady("entity-drawer-document");
      await flushAsync();
      const oldFrame = document.querySelector("iframe")?.contentWindow;
      await finishEditorLoading();
      const opening = registry.get(openTool)!.execute({});
      const rejected = expect(opening).resolves.toMatchObject({
        isError: true,
        errorCode: "session_closed",
      });
      mockRoute.query.id = "2";
      await nextTick();
      respondToSnapshot({}, oldFrame);
      await rejected;
      expect(mockDrawerOpen).not.toHaveBeenCalled();
      expect(mockReadDrawerData()).toBeUndefined();
      expect(mockPutMeta).not.toHaveBeenCalled();
      sendReady("next-entity-document");
      await flushAsync();
      await finishEditorLoading();
      await expect(
        registry.get(workspaceTool)!.execute({})
      ).resolves.toMatchObject({
        entityId: 2,
        activeEditor: "entity",
        entity: { ready: true, dirty: false },
        script: { open: false },
      });
    });
  });

  it("reloads meta data when the route id changes and the iframe becomes ready again", async () => {
    await mountSceneView();

    window.dispatchEvent(
      new MessageEvent("message", {
        data: { type: "PLUGIN_READY" },
        source: document.querySelector("iframe")?.contentWindow,
        origin: "https://editor.example.test",
      })
    );
    await flushAsync();
    expect(mockGetMeta).toHaveBeenNthCalledWith(
      1,
      1,
      { expand: "verseMetas" },
      expect.any(AbortSignal)
    );
    expect(mockPostStandardMessage).toHaveBeenLastCalledWith(
      "INIT",
      expect.objectContaining({
        config: expect.objectContaining({
          data: expect.objectContaining({ id: 1 }),
        }),
      })
    );

    mockRoute.query.id = "2";
    await nextTick();

    window.dispatchEvent(
      new MessageEvent("message", {
        data: { type: "PLUGIN_READY" },
        source: document.querySelector("iframe")?.contentWindow,
        origin: "https://editor.example.test",
      })
    );
    await flushAsync();
    expect(mockGetMeta).toHaveBeenNthCalledWith(
      2,
      2,
      { expand: "verseMetas" },
      expect.any(AbortSignal)
    );
    expect(mockPostStandardMessage).toHaveBeenLastCalledWith(
      "INIT",
      expect.objectContaining({
        config: expect.objectContaining({
          data: expect.objectContaining({ id: 2 }),
        }),
      })
    );
  });
  it("checks a newly referenced resource before saving the editor payload", async () => {
    const view = await mountSceneView();
    sendReady("resource-info");
    await flushAsync();
    mockResourceRequest.mockRejectedValueOnce(new Error("unavailable"));
    const meta = {
      children: {
        entities: [
          { type: "Sound", parameters: { name: "Sound", resource: 803 } },
        ],
      },
    };
    expect(await view.saveMeta({ meta, events: null })).toBe(true);
    expect(mockResourceRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "get",
        url: "/v1/resources/803?expand=file,author",
        skipErrorMessage: true,
      })
    );
    expect(mockResourceRequest.mock.invocationCallOrder[0]).toBeLessThan(
      mockPutMeta.mock.invocationCallOrder[0]
    );
  });

  it("guards an editor save with its loaded revision and adopts only the acknowledged revision", async () => {
    vi.stubGlobal("ElMessage", { error: vi.fn(), info: vi.fn() });
    const view = await mountSceneView();
    window.dispatchEvent(
      new MessageEvent("message", {
        source: document.querySelector("iframe")?.contentWindow,
        origin: "https://editor.example.test",
        data: { type: "PLUGIN_READY" },
      })
    );
    await flushAsync();
    const payload = { meta: makeMetaResponse(1).data.data, events: null };
    expect(await view.saveMeta(payload)).toBe(true);
    expect(mockPutMeta).toHaveBeenLastCalledWith(
      1,
      expect.any(Object),
      expect.objectContaining({
        expectedRevision: `sha256:${"a".repeat(64)}`,
        operationId: expect.any(String),
      })
    );
    expect(await view.saveMeta(payload)).toBe(true);
    expect(mockPutMeta).toHaveBeenLastCalledWith(
      1,
      expect.any(Object),
      expect.objectContaining({ expectedRevision: `sha256:${"b".repeat(64)}` })
    );
    mockPutMeta.mockRejectedValueOnce({ response: { status: 409 } });
    expect(await view.saveMeta(payload)).toBe(false);
    expect(mockPutMeta).toHaveBeenCalledTimes(3);
  });

  it.each(["meta", "verse"] as const)(
    "keeps rejected %s edits unsaved and refuses a later no-change save acknowledgment",
    async (kind) => {
      vi.stubGlobal("ElMessage", { error: vi.fn(), info: vi.fn() });
      const view = await mountSceneView(kind);
      sendReady("conflict-document");
      await flushAsync();
      await finishEditorLoading();
      const put = kind === "meta" ? mockPutMeta : mockPutVerse;
      put.mockRejectedValueOnce({
        isAxiosError: true,
        response: { status: 409 },
      });
      await expect(
        (kind === "meta"
          ? view.persistMetaMutation
          : view.persistSceneMutation)({
          meta: makeMetaResponse(1).data.data,
          events: null,
          entityVersion: "local-b",
          verse: makeMetaResponse(1).data.data,
          moduleId: "test-module",
          sceneVersion: "local-b",
        })
      ).rejects.toMatchObject({
        result: {
          status: "partial",
          persistence: "server_rejected",
          errorCode: "write_conflict",
          httpStatus: 409,
          retry: "review_server_state_before_retry",
        },
      });
      expect(mockDirty.value).toBe(true);
      expect(mockUnconfirmedPersistence.value).toBe(true);
      window.dispatchEvent(
        new MessageEvent("message", {
          source: document.querySelector("iframe")?.contentWindow,
          origin: "https://editor.example.test",
          data: {
            type: "RESPONSE",
            payload: { action: "save-before-leave", noChange: true },
          },
        })
      );
      await flushAsync();
      expect(mockResolveLeaveSave).toHaveBeenLastCalledWith(false);
      expect(mockUnconfirmedPersistence.value).toBe(true);
      expect(put).toHaveBeenCalledTimes(1);
    }
  );

  describe.each(["meta", "verse"] as const)(
    "%s read tools with the real persistence guard",
    (kind) => {
      it.each([409, "lost response"] as const)(
        "keeps all dirty reports consistent after %s until acknowledgment or owner change",
        async (failure) => {
          mockUseActualSaveGuard = true;
          vi.stubGlobal("ElMessage", { error: vi.fn(), info: vi.fn() });
          const registry = registerTools();
          const view = await mountSceneView(kind);
          sendReady("read-dirty-document");
          await flushAsync();
          await finishEditorLoading();
          const put = kind === "meta" ? mockPutMeta : mockPutVerse;
          put.mockResolvedValue({
            data: { serverRevision: `sha256:${"b".repeat(64)}` },
          });
          const failSave = async () => {
            put.mockRejectedValueOnce(
              failure === 409
                ? { isAxiosError: true, response: { status: 409 } }
                : new Error("connection lost")
            );
            await expect(persist()).rejects.toMatchObject({
              result: {
                status: "partial",
                persistence: failure === 409 ? "server_rejected" : "unverified",
              },
            });
          };
          const persist = () =>
            (kind === "meta"
              ? view.persistMetaMutation
              : view.persistSceneMutation)({
              meta: makeMetaResponse(1).data.data,
              verse: makeMetaResponse(1).data.data,
              events: null,
              entityVersion: "local-entity",
              sceneVersion: "local-scene",
            });
          const sendResponse = (payload: Record<string, unknown>) =>
            window.dispatchEvent(
              new MessageEvent("message", {
                source: document.querySelector("iframe")?.contentWindow,
                origin: "https://editor.example.test",
                data: {
                  type: "RESPONSE",
                  requestId: "webmcp-request",
                  payload: { hostSessionId: "test-session", ...payload },
                },
              })
            );
          const readTools: Array<[string, Record<string, unknown>]> =
            kind === "meta"
              ? [
                  ["xrugc_get_editor_context", {}],
                  ["xrugc_get_entity_tree", {}],
                  ["xrugc_inspect_entity_node", { nodeId: "local-node" }],
                  ["xrugc_validate_entity", {}],
                  ["xrugc_get_entity_asset_usage", {}],
                ]
              : [
                  ["xrugc_get_scene_editor_context", {}],
                  ["xrugc_validate_scene", {}],
                ];
          const expectDirtyReports = async (dirty: boolean) => {
            await finishEditorLoading();
            for (const [name, input] of readTools) {
              const reading = registry.get(name)!.execute(input);
              await flushAsync();
              sendResponse({
                action:
                  kind === "meta"
                    ? "webmcp-get-entity-state"
                    : "webmcp-get-scene-state",
                ok: true,
                entityId: Number(mockRoute.query.id),
                meta: {
                  children: {
                    entities: [
                      {
                        parameters: { uuid: "local-node", name: "Local edits" },
                      },
                    ],
                  },
                },
                verse: makeMetaResponse(Number(mockRoute.query.id)).data.data,
                events: null,
                changed: false,
                loading: false,
                entityVersion: "local-entity",
                sceneVersion: "local-scene",
                contextGeneration: 1,
              });
              await expect(reading, name).resolves.toMatchObject({ dirty });
            }
            const owner = kind === "meta" ? "entity" : "scene";
            await expect(
              registry.get(`xrugc_get_${owner}_workspace_context`)!.execute({})
            ).resolves.toMatchObject({ [owner]: { dirty } });
          };

          await failSave();
          // The legacy iframe may reset its own baseline before the failed HTTP save returns.
          sendResponse({ action: "check-unsaved-changes", changed: false });
          sendResponse({ action: "save-before-leave", noChange: true });
          await flushAsync();
          await expectDirtyReports(true);
          expect(put).toHaveBeenCalledTimes(1);

          const saving = persist();
          await flushAsync();
          acknowledgeSceneSave(kind);
          await expect(saving).resolves.toMatchObject({
            persistence: "server_acknowledged",
            editorAcknowledged: true,
          });
          await expectDirtyReports(false);

          await failSave();
          await expectDirtyReports(true);
          mockRoute.query.id = "2";
          await nextTick();
          sendReady("replacement-read-document");
          await flushAsync();
          await expectDirtyReports(false);
        }
      );
    }
  );

  describe.each(["meta", "verse"] as const)(
    "%s unified manual save entry points",
    (kind) => {
      it.each(["toolbar", "editor"])(
        "confirms %s saves and preserves edits on cancellation",
        async (entry) => {
          mockUseActualSaveGuard = true;
          vi.stubGlobal("ElMessage", {
            error: vi.fn(),
            info: vi.fn(),
            success: vi.fn(),
          });
          await mountSceneView(kind);
          sendReady("manual-confirmation");
          await flushAsync();
          await finishEditorLoading();
          const put = kind === "meta" ? mockPutMeta : mockPutVerse;
          const respond = (payload: object) =>
            window.dispatchEvent(
              new MessageEvent("message", {
                source: document.querySelector("iframe")?.contentWindow,
                origin: "https://editor.example.test",
                data: { type: "RESPONSE", payload },
              })
            );
          const data = {
            meta: makeMetaResponse(1).data.data,
            events: null,
            verse: makeMetaResponse(1).data.data,
          };
          const save = () =>
            entry === "toolbar"
              ? mockRegisterToolbar.mock.calls.at(-1)![1].onSave()
              : respond({ action: "save", ...data });
          mockSendRequest.mockClear();
          mockConfirmEditorSave.mockRejectedValueOnce("cancel");
          save();
          await flushAsync();
          expect(mockConfirmEditorSave).toHaveBeenCalledOnce();
          expect(mockConfirmEditorSave.mock.calls[0][1]).toMatchObject({
            cancelButtonText: "common.cancel",
            confirmButtonText: "common.button.save",
          });
          expect(mockSendRequest).not.toHaveBeenCalledWith("save-before-leave");
          expect(put).not.toHaveBeenCalled();
          if (entry === "editor")
            expect(mockUpdateToolbarStatus).toHaveBeenLastCalledWith(
              expect.anything(),
              "dirty"
            );
          // After cancelling, either entry can confirm and request the same snapshot path.
          save();
          await flushAsync();
          expect(mockSendRequest).toHaveBeenCalledWith("save-before-leave");
          expect(put).not.toHaveBeenCalled();
          put.mockRejectedValueOnce({
            isAxiosError: true,
            response: { status: 409 },
          });
          respond(
            entry === "editor"
              ? { action: "save-before-leave", noChange: true }
              : { action: "save-before-leave", ...data }
          );
          await flushAsync();
          expect(put).toHaveBeenCalledOnce();
          expect(mockUpdateToolbarStatus).toHaveBeenLastCalledWith(
            expect.anything(),
            "dirty"
          );
        }
      );
    }
  );

  it.each([409, "lost response"] as const)(
    "never saves a cancelled voice snapshot after newer pinyin fails with %s",
    async (failure) => {
      mockUseActualSaveGuard = true;
      mockRoute.query.id = "1101";
      const errorMessage = vi.fn();
      vi.stubGlobal("ElMessage", { error: errorMessage, info: vi.fn() });
      const voiceSnapshot = (pinyin: string) => ({
        meta: {
          ...makeMetaResponse(1101).data.data,
          children: {
            entities: [
              {
                type: "Entity",
                parameters: { uuid: "voice-node", name: "Model" },
                children: {
                  commands: [
                    {
                      type: "Voice",
                      parameters: {
                        uuid: "voice-command",
                        phrase: "测试一下吧",
                        pinyin,
                      },
                    },
                  ],
                },
              },
            ],
          },
        },
        events: null,
      });
      const cancelled = voiceSnapshot("da kai mo xing");
      const current = voiceSnapshot("ce shi yi xia ba");
      await mountSceneView();
      sendReady("voice-save-retry");
      await flushAsync();
      await finishEditorLoading();
      const { Message } = await import("@/components/Dialog");
      vi.mocked(Message.success).mockClear();
      const respond = (payload: object) =>
        window.dispatchEvent(
          new MessageEvent("message", {
            source: document.querySelector("iframe")?.contentWindow,
            origin: "https://editor.example.test",
            data: { type: "RESPONSE", payload },
          })
        );
      const saveFromToolbar = () =>
        mockRegisterToolbar.mock.calls.at(-1)![1].onSave();

      // The iframe menu advances its baseline and sends A before the host asks
      // for confirmation. Cancelling leaves A pending, without an HTTP write.
      mockConfirmEditorSave.mockRejectedValueOnce("cancel");
      respond({ action: "save", ...cancelled });
      await flushAsync();
      expect(mockPutMeta).not.toHaveBeenCalled();

      // The user confirms the corrected pinyin B, then saves from the toolbar.
      saveFromToolbar();
      await flushAsync();
      expect(mockSendRequest).toHaveBeenLastCalledWith("save-before-leave");
      mockPutMeta.mockRejectedValueOnce(
        failure === 409
          ? { isAxiosError: true, response: { status: 409 } }
          : new Error("connection lost")
      );
      respond({ action: "save-before-leave", ...current });
      await flushAsync();
      expect(mockPutMeta).toHaveBeenCalledOnce();
      expect(mockPutMeta).toHaveBeenLastCalledWith(
        1101,
        { data: current.meta, events: null },
        expect.objectContaining({
          expectedRevision: `sha256:${"a".repeat(64)}`,
        })
      );

      // The iframe has already moved its baseline to B. Retrying must keep
      // the rejected/unverified state, never write the cancelled A snapshot.
      saveFromToolbar();
      await flushAsync();
      respond({ action: "save-before-leave", noChange: true });
      await flushAsync();
      expect
        .soft(
          mockPutMeta.mock.calls.map(
            ([, body]) =>
              body.data.children.entities[0].children.commands[0].parameters
                .pinyin
          )
        )
        .toEqual(["ce shi yi xia ba"]);
      expect.soft(Message.success).not.toHaveBeenCalled();
      expect
        .soft(errorMessage)
        .toHaveBeenLastCalledWith("common.editorSave.pending");
      expect
        .soft(mockUpdateToolbarStatus)
        .toHaveBeenLastCalledWith(expect.anything(), "dirty");
    }
  );

  describe.each(["meta", "verse"] as const)(
    "%s manual save failures",
    (kind) => {
      it.each(["save-before-leave"])(
        "reports a rejected %s and never acknowledges a noChange retry",
        async (action) => {
          const errorMessage = vi.fn();
          vi.stubGlobal("ElMessage", { error: errorMessage, info: vi.fn() });
          await mountSceneView(kind);
          sendReady("manual-conflict");
          await flushAsync();
          await finishEditorLoading();
          const put = kind === "meta" ? mockPutMeta : mockPutVerse;
          put.mockRejectedValueOnce({
            isAxiosError: true,
            response: { status: 409 },
          });
          const send = (payload: object) =>
            window.dispatchEvent(
              new MessageEvent("message", {
                source: document.querySelector("iframe")?.contentWindow,
                origin: "https://editor.example.test",
                data: { type: "RESPONSE", payload: { action, ...payload } },
              })
            );
          send({
            meta: makeMetaResponse(1).data.data,
            events: null,
            verse: makeMetaResponse(1).data.data,
          });
          await flushAsync();
          expect(errorMessage).toHaveBeenCalledWith(
            "common.editorSave.conflict"
          );
          expect(mockUnconfirmedPersistence.value).toBe(true);
          expect(mockResolveLeaveSave).toHaveBeenLastCalledWith(false);
          send({ noChange: true });
          await flushAsync();
          expect(errorMessage).toHaveBeenLastCalledWith(
            "common.editorSave.pending"
          );
          expect(mockResolveLeaveSave).toHaveBeenLastCalledWith(false);
          expect(put).toHaveBeenCalledTimes(1);
          expect(mockDirty.value).toBe(true);
        }
      );

      it("reports a lost response as unverified, retaining its local edits", async () => {
        vi.stubGlobal("ElMessage", { error: vi.fn(), info: vi.fn() });
        const view = await mountSceneView(kind);
        sendReady("lost-response");
        await flushAsync();
        (kind === "meta" ? mockPutMeta : mockPutVerse).mockRejectedValueOnce(
          new Error("connection lost")
        );
        await expect(
          (kind === "meta"
            ? view.persistMetaMutation
            : view.persistSceneMutation)({
            meta: makeMetaResponse(1).data.data,
            events: null,
            verse: makeMetaResponse(1).data.data,
          })
        ).rejects.toMatchObject({
          result: {
            status: "partial",
            persistence: "unverified",
            retry: "read_state_before_retry",
          },
        });
        expect(mockDirty.value).toBe(true);
        expect(mockUnconfirmedPersistence.value).toBe(true);
      });
    }
  );

  const acknowledgeSceneSave = (kind: "meta" | "verse" = "verse") => {
    window.dispatchEvent(
      new MessageEvent("message", {
        source: document.querySelector("iframe")?.contentWindow,
        origin: "https://editor.example.test",
        data: {
          type: "RESPONSE",
          requestId: "webmcp-request",
          payload: {
            action:
              kind === "meta"
                ? "webmcp-mark-entity-saved"
                : "webmcp-mark-scene-saved",
            hostSessionId: "test-session",
            ok: true,
          },
        },
      })
    );
  };

  it.each(["meta", "verse"] as const)(
    "clears an unconfirmed %s save only after server and editor acknowledge it",
    async (kind) => {
      const view = await mountSceneView(kind);
      sendReady("save-document");
      await flushAsync();
      mockPutVerse.mockResolvedValueOnce({
        data: { serverRevision: `sha256:${"b".repeat(64)}` },
      });
      const pending = (
        kind === "meta" ? view.persistMetaMutation : view.persistSceneMutation
      )({
        meta: makeMetaResponse(1).data.data,
        events: null,
        entityVersion: "saved-entity",
        verse: makeMetaResponse(1).data.data,
        moduleId: "test-module",
        sceneVersion: "saved-scene",
      });
      await flushAsync();
      expect(mockSendRequest).toHaveBeenLastCalledWith(
        kind === "meta"
          ? "webmcp-mark-entity-saved"
          : "webmcp-mark-scene-saved",
        kind === "meta"
          ? { expectedEntityVersion: "saved-entity" }
          : { expectedSceneVersion: "saved-scene" }
      );
      expect(mockDirty.value).toBe(true);
      expect(mockUnconfirmedPersistence.value).toBe(true);

      acknowledgeSceneSave(kind);
      await expect(pending).resolves.toMatchObject({
        persistence: "server_acknowledged",
        editorAcknowledged: true,
      });
      expect(mockDirty.value).toBe(false);
      expect(mockUnconfirmedPersistence.value).toBe(false);
    }
  );

  it.each(["meta", "verse"] as const)(
    "does not clear replacement %s dirty state when the old server save returns",
    async (kind) => {
      const view = await mountSceneView(kind);
      sendReady("old-save-document");
      await flushAsync();
      let finishSave!: (response: { data: { serverRevision: string } }) => void;
      (kind === "meta" ? mockPutMeta : mockPutVerse).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishSave = resolve;
          })
      );
      const pending = (
        kind === "meta" ? view.persistMetaMutation : view.persistSceneMutation
      )({
        meta: makeMetaResponse(1).data.data,
        events: null,
        entityVersion: "old-entity",
        verse: makeMetaResponse(1).data.data,
        moduleId: "old-module",
        sceneVersion: "old-scene",
      });
      expect(mockUnconfirmedPersistence.value).toBe(true);
      expect(view.saving).toBe(true);

      mockRoute.query.id = "2";
      await nextTick();
      expect(mockUnconfirmedPersistence.value).toBe(false);
      expect(view.saving).toBe(false);
      sendReady("replacement-document");
      await flushAsync();
      view.setSaving(true);
      mockDirty.value = true;
      mockUnconfirmedPersistence.value = true;
      finishSave({ data: { serverRevision: `sha256:${"b".repeat(64)}` } });

      await expect(pending).resolves.toMatchObject({
        persistence: "server_acknowledged",
        editorAcknowledged: false,
        ownerId: 1,
      });
      expect(mockSendRequest).not.toHaveBeenCalledWith(
        "webmcp-mark-scene-saved",
        expect.anything()
      );
      expect(mockDirty.value).toBe(true);
      expect(view.saving).toBe(true);
      expect(mockUnconfirmedPersistence.value).toBe(true);
    }
  );

  it.each(["meta", "verse"] as const)(
    "does not clear new %s session edits after an old editor acknowledgment",
    async (kind) => {
      const view = await mountSceneView(kind);
      sendReady("ack-document");
      await flushAsync();
      mockPutVerse.mockResolvedValueOnce({
        data: { serverRevision: `sha256:${"b".repeat(64)}` },
      });
      const pending = (
        kind === "meta" ? view.persistMetaMutation : view.persistSceneMutation
      )({
        meta: makeMetaResponse(1).data.data,
        events: null,
        entityVersion: "saved-entity",
        verse: makeMetaResponse(1).data.data,
        moduleId: "test-module",
        sceneVersion: "saved-scene",
      });
      await flushAsync();
      expect(mockSendRequest).toHaveBeenLastCalledWith(
        kind === "meta"
          ? "webmcp-mark-entity-saved"
          : "webmcp-mark-scene-saved",
        kind === "meta"
          ? { expectedEntityVersion: "saved-entity" }
          : { expectedSceneVersion: "saved-scene" }
      );

      acknowledgeSceneSave(kind);
      // The RPC has resolved, but its awaiting save continuation has not resumed.
      mockHostSession = "replacement-session";
      mockDirty.value = true;
      mockUnconfirmedPersistence.value = true;
      await expect(pending).resolves.toMatchObject({
        persistence: "server_acknowledged",
        editorAcknowledged: true,
      });
      expect(mockDirty.value).toBe(true);
      expect(mockUnconfirmedPersistence.value).toBe(true);
    }
  );

  it("reads unsaved entity content from the current iframe and aborts the old tools on route changes", async () => {
    const registry = new Map<
      string,
      { execute: (input: unknown) => Promise<unknown> }
    >();
    Object.defineProperty(document, "modelContext", {
      configurable: true,
      value: {
        registerTool(
          tool: { name: string; execute: (input: unknown) => Promise<unknown> },
          options: { signal: AbortSignal }
        ) {
          registry.set(tool.name, tool);
          options.signal.addEventListener("abort", () => {
            if (registry.get(tool.name) === tool) registry.delete(tool.name);
          });
        },
      },
    });
    await mountSceneView();
    window.dispatchEvent(
      new MessageEvent("message", {
        source: document.querySelector("iframe")?.contentWindow,
        origin: "https://editor.example.test",
        data: { type: "PLUGIN_READY" },
      })
    );
    await flushAsync();
    const tool = registry.get("xrugc_get_entity_tree")!;
    expect(tool).toBeDefined();
    await finishEditorLoading();
    const result = tool.execute({});
    expect(mockSendRequest).toHaveBeenCalledWith("webmcp-get-entity-state", {});
    window.dispatchEvent(
      new MessageEvent("message", {
        source: document.querySelector("iframe")?.contentWindow,
        origin: "https://editor.example.test",
        data: {
          type: "RESPONSE",
          requestId: "webmcp-request",
          payload: {
            action: "webmcp-get-entity-state",
            hostSessionId: "test-session",
            ok: true,
            entityId: 1,
            meta: {
              children: {
                entities: [
                  {
                    type: "Group",
                    parameters: { uuid: "new-node", name: "Unsaved live node" },
                    children: { entities: [] },
                  },
                ],
              },
            },
            events: null,
            entityVersion: "live-version",
            changed: true,
            loading: false,
            contextGeneration: 1,
          },
        },
      })
    );
    const snapshot = await result;
    expect(JSON.stringify(snapshot)).toContain("Unsaved live node");
    expect(snapshot).toMatchObject({
      source: "live-editor",
      dirty: true,
      entityVersion: "live-version",
    });
    mockRoute.query.id = "2";
    await nextTick();
    mockRoute.query.id = "1";
    await nextTick();
    await expect(tool.execute({})).resolves.toMatchObject({
      isError: true,
      errorCode: "session_closed",
    });
  });
  it("keeps entity live reads blocked while referenced scene names are loading", async () => {
    const registry = registerTools();
    const result = makeMetaResponse(1);
    mockGetMeta.mockResolvedValueOnce({
      data: { ...result.data, verseMetas: [{ verse_id: 10 }] },
    });
    let release!: (value: unknown) => void;
    mockGetVerses.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        })
    );
    await mountSceneView();
    await flushAsync();
    expect(mockGetVerses).toHaveBeenCalledOnce();
    expect(initCalls()).toHaveLength(0);
    sendReady("document-one");
    await flushAsync();
    expect(mockGetVerses).toHaveBeenCalledOnce();
    await expect(
      registry.get("xrugc_get_editor_context")!.execute({})
    ).resolves.toMatchObject({ ready: false });
    expect(mockSendRequest).not.toHaveBeenCalled();
    expect(initCalls()).toHaveLength(0);
    release({
      data: [{ id: 10, name: "Referenced scene" }],
      headers: { "x-pagination-page-count": "1" },
    });
    await flushAsync();
    expect(initCalls()[0][1].config.entitySceneNames).toEqual([
      "Referenced scene",
    ]);
  });

  describe.each(["meta", "verse"] as const)(
    "%s initialization lifecycle",
    (kind) => {
      const contextTool =
        kind === "meta"
          ? "xrugc_get_editor_context"
          : "xrugc_get_scene_editor_context";
      const fetchData = () => (kind === "meta" ? mockGetMeta : mockGetVerse);
      const previewProgress = {
        phase: "assets",
        previewReady: true,
        previewEditable: true,
      };
      const sendFrameMessage = (type: string, payload: object) =>
        window.dispatchEvent(
          new MessageEvent("message", {
            source: document.querySelector("iframe")?.contentWindow,
            origin: "https://editor.example.test",
            data: {
              type,
              requestId: "webmcp-request",
              payload: { hostSessionId: mockHostSession, ...payload },
            },
          })
        );
      const blocksUnload = () =>
        !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

      it("tracks preview edits and undo for the current session without saving unfinished data", async () => {
        mockUseActualSaveGuard = true;
        await mountSceneView(kind);
        sendReady("preview-edits");
        await flushAsync();
        await replyToLoadProbe(true, previewProgress);
        const edit = { event: "preview-edited", changed: true };
        sendFrameMessage("EVENT", { ...edit, hostSessionId: "stale" });
        expect(blocksUnload()).toBe(false);
        sendFrameMessage("EVENT", edit);
        expect(blocksUnload()).toBe(true);
        mockConfirmEditorSave.mockRejectedValueOnce("close");
        expect(await leaveCurrentScene()).toBe(false);
        expect(mockConfirmEditorSave).toHaveBeenCalledOnce();
        sendFrameMessage("RESPONSE", {
          action: "save-before-leave",
          [kind]: makeMetaResponse(1).data.data,
        });
        await flushAsync();
        expect(mockPutMeta).not.toHaveBeenCalled();
        expect(mockPutVerse).not.toHaveBeenCalled();
        sendFrameMessage("EVENT", { ...edit, changed: false });
        expect(blocksUnload()).toBe(false);
      });

      it("keeps the failed frame until its edited transforms can be restored without losing metadata", async () => {
        mockUseActualSaveGuard = true;
        const error = vi.fn();
        vi.stubGlobal("ElMessage", { error, success: vi.fn() });
        const key = kind === "meta" ? "entities" : "modules";
        const node = (uuid: string, x: number) => ({
          parameters: {
            uuid,
            transform: {
              position: { x, y: 1, z: 2 },
              rotate: { x: 0, y: 90, z: 0 },
              scale: { x: 2, y: 2, z: 2 },
            },
          },
        });
        const tree = (x: number) => ({
          children: {
            [key]: [
              {
                ...node("parent", 0),
                children: {
                  entities: kind === "meta" ? [node("nested", x)] : [],
                },
              },
              node("second", x),
            ],
          },
        });
        const original = { ...tree(0), description: "preserve this" };
        const events = { inputs: [{ name: "input" }], outputs: [] };
        fetchData().mockResolvedValueOnce({
          data: { ...makeMetaResponse(1).data, data: original, events },
        });
        const { el } = await mountSceneView(kind);
        sendReady("edit-before-error");
        await flushAsync();
        await replyToLoadProbe(true, previewProgress);
        sendFrameMessage("EVENT", { event: "preview-edited", changed: true });
        await replyToLoadProbe(
          true,
          { ...previewProgress, phase: "error" },
          500
        );
        const frame = el.querySelector("iframe");
        const retry = el.querySelector<HTMLButtonElement>(
          ".editor-loading-overlay button"
        )!;
        const action =
          kind === "meta"
            ? "webmcp-get-entity-state"
            : "webmcp-get-scene-state";
        const response = { action, ok: true, entityId: 1, changed: true };
        expect(mockSendRequest).toHaveBeenCalledWith(action, {
          progressOnly: true,
        });
        retry.click();
        expect(mockSendRequest).toHaveBeenLastCalledWith(action, {});
        sendFrameMessage("RESPONSE", { ...response, [kind]: { children: {} } });
        await flushAsync();
        expect(error).toHaveBeenCalledWith(
          "common.editorLoading.previewRecoveryFailed"
        );
        expect(el.querySelector("iframe")).toBe(frame);
        expect(blocksUnload()).toBe(true);
        retry.click();
        const snapshot = tree(7);
        snapshot.children[key].reverse();
        sendFrameMessage("RESPONSE", { ...response, [kind]: snapshot });
        await flushAsync();
        expect(el.querySelector("iframe")).not.toBe(frame);
        // A second failure before READY must not discard the recovered draft.
        await vi.advanceTimersByTimeAsync(15000);
        el.querySelector<HTMLButtonElement>(
          ".editor-loading-overlay button"
        )!.click();
        await flushAsync();
        sendReady("recovered-edits");
        await flushAsync();
        expect(fetchData()).toHaveBeenCalledOnce();
        expect(initCalls()[1][1].config.data).toMatchObject({
          data: { ...tree(7), description: "preserve this" },
          events,
        });
        expect(original).toEqual({ ...tree(0), description: "preserve this" });
        await finishEditorLoading();
        expect(blocksUnload()).toBe(true);
        expect(mockPutMeta).not.toHaveBeenCalled();
        expect(mockPutVerse).not.toHaveBeenCalled();
      });

      it("shows placeholders without enabling edits, save or live reads until ready", async () => {
        const registry = registerTools();
        const { el } = await mountSceneView(kind);
        const frame = el.querySelector("iframe")!;
        const preview = () =>
          el.querySelector(".editor-loading-overlay.is-preview");
        sendReady("with-models");
        await flushAsync();
        const progress = {
          phase: "assets",
          completed: 1,
          total: 4,
          currentKind: "model",
          currentItem: "展台",
        };
        await replyToLoadProbe(true, { ...progress, previewReady: "true" });
        expect(preview()).toBeNull();
        expect(el.querySelector(".editor-loading-spinner")).not.toBeNull();
        await replyToLoadProbe(true, { ...progress, previewReady: true }, 500);
        expect(preview()?.textContent).toContain("展台");
        expect(preview()?.querySelector("progress")?.value).toBe(25);
        expect(el.querySelector(".editor-loading-spinner")).toBeNull();
        expect(frame.hasAttribute("inert")).toBe(true);
        expect(frame.tabIndex).toBe(-1);
        const toolbar = mockRegisterToolbar.mock.calls.at(-1)![1];
        expect(toolbar.getLoadingState()).toMatchObject({
          ready: false,
          blocked: true,
          loading: true,
        });
        mockSendRequest.mockClear();
        toolbar.onSave();
        await expect(
          registry.get(contextTool)!.execute({})
        ).resolves.toMatchObject({
          ready: false,
        });
        expect(mockSendRequest).not.toHaveBeenCalled();
        await replyToLoadProbe(false, { phase: "ready" }, 500);
        expect(el.querySelector(".editor-loading-overlay")).toBeNull();
        expect(frame.hasAttribute("inert")).toBe(false);
      });

      it("allows transforms with an explicit editable layout while keeping the save toolbar blocked", async () => {
        const { el } = await mountSceneView(kind);
        const frame = el.querySelector("iframe")!;
        sendReady("editable-layout");
        await flushAsync();
        const layout = { phase: "assets", previewReady: true };
        await replyToLoadProbe(true, { ...layout, previewEditable: "true" });
        expect(frame.hasAttribute("inert")).toBe(true);
        await replyToLoadProbe(true, { ...layout, previewEditable: true }, 500);
        expect(frame.hasAttribute("inert")).toBe(false);
        expect(frame.tabIndex).toBe(0);
        const toolbar = mockRegisterToolbar.mock.calls.at(-1)![1];
        expect(toolbar.getLoadingState()).toMatchObject({
          ready: false,
          blocked: true,
        });
        mockSendRequest.mockClear();
        toolbar.onSave();
        expect(mockSendRequest).not.toHaveBeenCalled();
        await replyToLoadProbe(
          false,
          { ...layout, phase: "error", previewEditable: true },
          500
        );
        expect(frame.hasAttribute("inert")).toBe(true);
      });

      it("returns to the full overlay on failure and when retrying a preview", async () => {
        const { el } = await mountSceneView(kind);
        sendReady("failed-model");
        await flushAsync();
        await replyToLoadProbe(true, { phase: "assets", previewReady: true });
        const overlay = el.querySelector(".editor-loading-overlay")!;
        expect(overlay.classList.contains("is-preview")).toBe(true);
        await replyToLoadProbe(
          false,
          { phase: "error", previewReady: true },
          500
        );
        expect(overlay.classList.contains("is-preview")).toBe(false);
        overlay.querySelector("button")!.click();
        await flushAsync();
        expect(el.querySelector(".editor-loading-spinner")).not.toBeNull();
        expect(
          el.querySelector(".editor-loading-overlay.is-preview")
        ).toBeNull();
        expect(el.querySelector("iframe")?.hasAttribute("inert")).toBe(true);
      });

      it("shows one recovery control and creates a new frame when READY is missing", async () => {
        await mountSceneView(kind);
        await flushAsync();
        const firstRead = fetchData().mock.calls[0].at(-1) as AbortSignal;
        const frame = document.querySelector("iframe")!;
        expect(
          document.querySelectorAll(".editor-loading-overlay")
        ).toHaveLength(1);
        expect(frame.hasAttribute("inert")).toBe(true);
        await vi.advanceTimersByTimeAsync(15000);
        await nextTick();
        expect(firstRead.aborted).toBe(true);
        const retry = document.querySelectorAll<HTMLButtonElement>(
          ".editor-loading-overlay button"
        );
        expect(retry).toHaveLength(1);
        retry[0].click();
        await flushAsync();
        const next = document.querySelector("iframe")!;
        expect(next).not.toBe(frame);
        sendReady("replacement");
        await flushAsync();
        expect(fetchData()).toHaveBeenCalledTimes(2);
        expect(initCalls()).toHaveLength(1);
        expect(next.hasAttribute("inert")).toBe(true);
        await finishEditorLoading();
        expect(next.hasAttribute("inert")).toBe(false);
        expect(document.querySelector(".editor-loading-overlay")).toBeNull();
      });

      it("aborts timed out data and never unlocks from its late response", async () => {
        let resolve!: (value: ReturnType<typeof makeMetaResponse>) => void;
        fetchData().mockImplementationOnce(
          () =>
            new Promise((done) => {
              resolve = done;
            })
        );
        await mountSceneView(kind);
        sendReady("waiting");
        await flushAsync();
        const signal = fetchData().mock.calls[0].at(-1) as AbortSignal;
        await vi.advanceTimersByTimeAsync(15000);
        expect(signal.aborted).toBe(false);
        await vi.advanceTimersByTimeAsync(45000);
        expect(signal.aborted).toBe(true);
        resolve(makeMetaResponse(1));
        await flushAsync();
        expect(initCalls()).toHaveLength(0);
        expect(
          document.querySelector(".editor-loading-overlay button")
        ).not.toBeNull();
      });

      it("rejects a response for another owner without posting it to the editor", async () => {
        fetchData().mockResolvedValueOnce(makeMetaResponse(99));
        await mountSceneView(kind);
        sendReady("document-one");
        await flushAsync();
        expect(initCalls()).toHaveLength(0);
        expect(
          document.querySelector(".editor-loading-overlay button")
        ).not.toBeNull();
      });

      it("does not issue live RPC while scene data is waiting for INIT", async () => {
        const registry = registerTools();
        let release!: (value: ReturnType<typeof makeMetaResponse>) => void;
        fetchData().mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              release = resolve;
            })
        );
        await mountSceneView(kind);
        await expect(
          registry.get(contextTool)!.execute({})
        ).resolves.toMatchObject({ ready: false });
        sendReady("document-one");
        await flushAsync();
        expect(initCalls()).toHaveLength(0);
        await expect(
          registry.get(contextTool)!.execute({})
        ).resolves.toMatchObject({ ready: false });
        expect(registry.has("xrugc_get_workflow_guide")).toBe(true);
        await expect(
          registry.get("xrugc_get_workflow_guide")!.execute({})
        ).resolves.toMatchObject({ topic: "overview" });
        expect(mockSendRequest).not.toHaveBeenCalled();
        release(makeMetaResponse(1));
        await flushAsync();
        expect(initCalls()).toHaveLength(1);
        expect(registry.has(contextTool)).toBe(true);
        const action =
          kind === "meta"
            ? "webmcp-get-entity-state"
            : "webmcp-get-scene-state";
        await finishEditorLoading();
        const context = registry.get(contextTool)!.execute({});
        expect(mockSendRequest).toHaveBeenCalledWith(action, {});
        window.dispatchEvent(
          new MessageEvent("message", {
            source: document.querySelector("iframe")?.contentWindow,
            origin: "https://editor.example.test",
            data: {
              type: "RESPONSE",
              requestId: "webmcp-request",
              payload: {
                action,
                hostSessionId: "test-session",
                ok: true,
                entityId: 1,
                meta: makeMetaResponse(1).data.data,
                verse: makeMetaResponse(1).data.data,
                entityVersion: "entity-live",
                sceneVersion: "scene-live",
                changed: false,
                loading: false,
                selectedModuleIds: [],
              },
            },
          })
        );
        await expect(context).resolves.toMatchObject(
          kind === "meta"
            ? { editor: "entity", entity: { id: 1 } }
            : { editor: "scene", ready: true, scene: { id: 1 } }
        );
      });

      it("ignores duplicate READY and initializes a new document in the same frame", async () => {
        await mountSceneView(kind);
        sendReady("document-one");
        await flushAsync();
        expect(initCalls()).toHaveLength(1);
        mockDirty.value = true;
        sendReady("document-one");
        await flushAsync();
        expect(initCalls()).toHaveLength(1);
        expect(mockDirty.value).toBe(true);
        expect(fetchData()).toHaveBeenCalledTimes(1);
        sendReady("document-two");
        await flushAsync();
        expect(initCalls()).toHaveLength(2);
        expect(fetchData()).toHaveBeenCalledTimes(2);
      });

      it("ignores a prior document fetch after an iframe reload", async () => {
        let release!: (value: ReturnType<typeof makeMetaResponse>) => void;
        fetchData().mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              release = resolve;
            })
        );
        await mountSceneView(kind);
        sendReady("document-one");
        await flushAsync();
        const originalSignal = fetchData().mock.calls[0].at(-1) as AbortSignal;
        expect(originalSignal.aborted).toBe(false);
        sendReady("document-two");
        await flushAsync();
        expect(originalSignal.aborted).toBe(true);
        release(makeMetaResponse(99));
        await flushAsync();
        expect(initCalls()).toHaveLength(1);
        expect(initCalls()[0][1].config.data.id).toBe(1);
      });

      it("does not apply an older route response to the replacement frame", async () => {
        let release!: (value: ReturnType<typeof makeMetaResponse>) => void;
        fetchData().mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              release = resolve;
            })
        );
        await mountSceneView(kind);
        sendReady("document-one");
        await flushAsync();
        mockRoute.query.id = "2";
        await nextTick();
        sendReady("document-two");
        await flushAsync();
        release(makeMetaResponse(1));
        await flushAsync();
        expect(initCalls()).toHaveLength(1);
        expect(initCalls()[0][1].config.data.id).toBe(2);
      });

      it("waits for the new src document and discards the previous src fetch", async () => {
        let release!: (value: ReturnType<typeof makeMetaResponse>) => void;
        fetchData().mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              release = resolve;
            })
        );
        await mountSceneView(kind);
        sendReady("document-one");
        await flushAsync();
        mockAppStore.language = "en-US";
        await nextTick();
        release(makeMetaResponse(1));
        await flushAsync();
        expect(initCalls()).toHaveLength(0);
        sendReady("document-two");
        await flushAsync();
        expect(initCalls()).toHaveLength(1);
      });

      it("starts the data read at mount but waits for READY from this window and origin", async () => {
        await mountSceneView(kind);
        await flushAsync();
        expect(fetchData()).toHaveBeenCalledOnce();
        expect(initCalls()).toHaveLength(0);
        sendReady("foreign", "https://wrong.example");
        sendReady("foreign", "https://editor.example.test", window);
        await flushAsync();
        expect(fetchData()).toHaveBeenCalledOnce();
        expect(initCalls()).toHaveLength(0);
        sendReady("document-one");
        await flushAsync();
        expect(fetchData()).toHaveBeenCalledOnce();
        expect(initCalls()).toHaveLength(1);
      });

      it("never reuses prefetched data across account changes", async () => {
        await mountSceneView(kind);
        await flushAsync();
        const signal = fetchData().mock.calls[0].at(-1) as AbortSignal;
        mockActor.id = 8;
        expect(signal.aborted).toBe(true);
        fetchData().mockResolvedValueOnce({
          data: { ...makeMetaResponse(1).data, editable: false },
        });
        sendReady("document-one");
        await flushAsync();
        expect(fetchData()).toHaveBeenCalledTimes(2);
        expect(initCalls()).toHaveLength(1);
        expect(initCalls()[0][1].config).toMatchObject({
          user: { id: 8 },
          data: { editable: false },
        });
      });

      it("rejects a claimed read that finishes after the account changes", async () => {
        let release!: (value: ReturnType<typeof makeMetaResponse>) => void;
        fetchData().mockReturnValueOnce(
          new Promise((resolve) => {
            release = resolve;
          })
        );
        await mountSceneView(kind);
        sendReady("document-one");
        await flushAsync();
        const signal = fetchData().mock.calls[0].at(-1) as AbortSignal;
        mockActor.id = 8;
        expect(signal.aborted).toBe(true);
        release(makeMetaResponse(1));
        await flushAsync();
        expect(initCalls()).toHaveLength(0);
        expect(
          document.querySelector(".editor-loading-overlay button")
        ).not.toBeNull();
      });

      it("cancels the unclaimed read when switching owners before READY", async () => {
        await mountSceneView(kind);
        await flushAsync();
        const signal = fetchData().mock.calls[0].at(-1) as AbortSignal;
        mockRoute.query.id = "2";
        await flushAsync();
        expect(signal.aborted).toBe(true);
        expect(fetchData().mock.calls.map(([id]) => id)).toEqual([1, 2]);
        expect(initCalls()).toHaveLength(0);
        sendReady("document-two");
        await flushAsync();
        expect(initCalls()[0][1].config.data.id).toBe(2);
        expect(fetchData()).toHaveBeenCalledTimes(2);
      });

      it("restores a draft into the replacement frame without reading the server again", async () => {
        const page = await mountSceneView(kind);
        sendReady("document-one");
        await flushAsync();
        await finishEditorLoading();
        const draft = { ...makeMetaResponse(1).data.data, name: "local draft" };
        await page.restoreDraft({ [kind]: draft });
        await flushAsync();
        expect(fetchData()).toHaveBeenCalledOnce();
        sendReady("draft-document");
        await flushAsync();
        expect(fetchData()).toHaveBeenCalledOnce();
        expect(initCalls()).toHaveLength(2);
        expect(initCalls()[1][1].config.data.data).toEqual(draft);
        expect(mockDirty.value).toBe(true);
      });

      const resolveContext = async (
        registry: ReturnType<typeof registerTools>
      ) => {
        const action =
          kind === "meta"
            ? "webmcp-get-entity-state"
            : "webmcp-get-scene-state";
        await finishEditorLoading();
        const context = registry.get(contextTool)!.execute({});
        expect(mockSendRequest).toHaveBeenCalledWith(action, {});
        window.dispatchEvent(
          new MessageEvent("message", {
            source: document.querySelector("iframe")?.contentWindow,
            origin: "https://editor.example.test",
            data: {
              type: "RESPONSE",
              requestId: "webmcp-request",
              payload: {
                action,
                hostSessionId: "test-session",
                ok: true,
                entityId: 1,
                meta: makeMetaResponse(1).data.data,
                verse: makeMetaResponse(1).data.data,
                sceneVersion: "scene-live",
                entityVersion: "entity-live",
                changed: false,
                loading: false,
                selectedModuleIds: [],
              },
            },
          })
        );
        await expect(context).resolves.toMatchObject(
          kind === "meta"
            ? { editor: "entity", entity: { id: 1 } }
            : { editor: "scene", ready: true, scene: { id: 1 } }
        );
      };

      it("restores live RPC after an API refresh fails without sending a new INIT", async () => {
        const registry = registerTools();
        const page = await mountSceneView(kind);
        sendReady("document-one");
        await flushAsync();
        await resolveContext(registry);
        mockSendRequest.mockClear();
        fetchData().mockRejectedValueOnce(new Error("Temporary API failure"));
        await page.refresh();
        expect(initCalls()).toHaveLength(1);
        await resolveContext(registry);
      });

      it("keeps a document blocked when its first API initialization fails", async () => {
        const registry = registerTools();
        fetchData().mockRejectedValueOnce(new Error("Initial API failure"));
        await mountSceneView(kind);
        sendReady("document-one");
        await flushAsync();
        await expect(
          registry.get(contextTool)!.execute({})
        ).resolves.toMatchObject({ ready: false });
        expect(initCalls()).toHaveLength(0);
        expect(mockSendRequest).not.toHaveBeenCalled();
      });

      it.each(["returns no id", "throws"])(
        "keeps RPC blocked when re-INIT %s",
        async (failure) => {
          const registry = registerTools();
          const page = await mountSceneView(kind);
          sendReady("document-one");
          await flushAsync();
          mockSendRequest.mockClear();
          if (failure === "throws")
            mockPostStandardMessage.mockImplementationOnce(() => {
              throw new Error("Post failed after session rotation");
            });
          else mockPostStandardMessage.mockReturnValueOnce(undefined);
          await page.refresh();
          await expect(
            registry.get(contextTool)!.execute({})
          ).resolves.toMatchObject({ ready: false });
          expect(mockSendRequest).not.toHaveBeenCalled();
        }
      );

      it("does not restore old readiness when a stale refresh fails after reload", async () => {
        const registry = registerTools();
        const page = await mountSceneView(kind);
        sendReady("document-one");
        await flushAsync();
        mockSendRequest.mockClear();
        let rejectOld!: (error: Error) => void;
        fetchData().mockImplementationOnce(
          () =>
            new Promise((_resolve, reject) => {
              rejectOld = reject;
            })
        );
        const oldRefresh = page.refresh();
        let resolveNew!: (value: ReturnType<typeof makeMetaResponse>) => void;
        fetchData().mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              resolveNew = resolve;
            })
        );
        sendReady("document-two");
        await flushAsync();
        rejectOld(new Error("Old API failure"));
        await oldRefresh;
        await expect(
          registry.get(contextTool)!.execute({})
        ).resolves.toMatchObject({ ready: false });
        expect(mockSendRequest).not.toHaveBeenCalled();
        resolveNew(makeMetaResponse(1));
        await flushAsync();
        await resolveContext(registry);
      });

      it("keeps live RPC blocked when posting INIT fails", async () => {
        const registry = registerTools();
        mockPostStandardMessage.mockReturnValue(undefined);
        await mountSceneView(kind);
        sendReady("document-one");
        await flushAsync();
        await expect(
          registry.get(contextTool)!.execute({})
        ).resolves.toMatchObject({ ready: false });
        expect(mockSendRequest).not.toHaveBeenCalled();
      });
    }
  );
});
