import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, defineComponent, h, nextTick, reactive, ref } from "vue";
import type {
  EditorPostPayload,
  UseScriptEditorBaseOptions,
} from "@/composables/useScriptEditorBase";
import VerseScript from "@/views/verse/script.vue";

const mocks = vi.hoisted(() => ({
  sessionVersion: vi.fn(() => 1),
  getVerse: vi.fn(),
  putVerseCode: vi.fn(),
  takePhoto: vi.fn(),
  useBase: vi.fn(),
  confirm: vi.fn(),
  success: vi.fn(),
  notice: vi.fn(),
  failure: vi.fn(),
  registerToolbar: vi.fn(),
  updateToolbarStatus: vi.fn(),
  unregisterToolbar: vi.fn(),
  runtimeTools: vi.fn(() => []),
  registerVerseTools: vi.fn(),
  request: vi.fn(),
  openPreview: vi.fn(),
}));
const route = reactive({ name: "Script", query: { id: "7" } });
vi.mock("@/services/auth/authClient", () => ({
  default: { getSessionVersion: mocks.sessionVersion },
}));
vi.mock("vue-router", () => ({
  useRoute: () => route,
  useRouter: () => ({ push: vi.fn() }),
  onBeforeRouteUpdate: vi.fn(),
  onBeforeRouteLeave: vi.fn(),
}));
vi.mock("vue-i18n", () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));
vi.mock("@/api/v1/verse", () => ({
  getVerse: mocks.getVerse,
  putVerseCode: mocks.putVerseCode,
  takePhoto: mocks.takePhoto,
}));
vi.mock("@/utils/request", () => ({ default: vi.fn() }));
vi.mock("@/api/v1/meta", () => ({ getMeta: vi.fn() }));
vi.mock("@/store/modules/user", () => ({
  useUserStore: () => ({ userInfo: { id: 7 }, getRole: () => "editor" }),
}));
vi.mock("@/utils/logger", () => ({
  logger: { log: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));
vi.mock("@/utils/i18n", () => ({ translateRouteTitle: (s: string) => s }));
vi.mock("@/components/Dialog", () => ({
  Message: { success: mocks.success },
}));
vi.mock("element-plus", () => ({
  ElMessage: {
    success: mocks.success,
    info: mocks.notice,
    error: mocks.failure,
    warning: vi.fn(),
  },
  ElMessageBox: { confirm: mocks.confirm },
}));
vi.mock("@/components/ScriptDraftDialog.vue", () => ({
  default: defineComponent({ render: () => h("div") }),
}));
vi.mock("@/components/UnityPreviewDialog.vue", () => ({
  default: defineComponent({ render: () => h("div") }),
}));
vi.mock("@/composables/useEditorVersionToolbar", () => ({
  useEditorVersionToolbar: () => ({
    registerToolbar: mocks.registerToolbar,
    updateToolbarStatus: mocks.updateToolbarStatus,
    unregisterToolbar: mocks.unregisterToolbar,
  }),
}));
vi.mock("@/composables/useScriptEditorBase", () => ({
  useScriptEditorBase: mocks.useBase,
}));
vi.mock("@/composables/useUnityPreviewBridge", () => ({
  useUnityPreviewBridge: () => ({
    dialogRef: ref(null),
    visible: ref(false),
    frameVisible: ref(false),
    frameKey: ref(0),
    src: ref(""),
    runtimeState: ref({}),
    close: vi.fn(async () => {}),
    open: mocks.openPreview,
  }),
}));
vi.mock("@/utils/iframeRpc", () => ({
  createIframeRpc: () => ({
    request: mocks.request,
    handleMessage: vi.fn(),
    cancel: vi.fn(),
  }),
}));
vi.mock("@/services/webmcp/verse-script-tools", () => ({
  registerVerseScriptWebMcpTools: mocks.registerVerseTools,
}));
vi.mock("@/services/webmcp/script-block-tools", () => ({
  registerScriptBlockWebMcpTools: vi.fn(),
}));
vi.mock("@/services/webmcp/scene-runtime-preview-tools", () => ({
  createSceneRuntimePreviewTools: mocks.runtimeTools,
}));
vi.mock("@/services/webmcp/model-context", () => ({
  registerWebMcpTools: vi.fn(),
}));

const revision = `sha256:${"a".repeat(64)}`;
const nextRevision = `sha256:${"b".repeat(64)}`;
const payload: EditorPostPayload = {
  data: {},
  js: "updated();",
  lua: "updated()",
};
const savedVerse = (id = 7) => ({
  id,
  name: `scene ${id}`,
  editable: true,
  serverRevision: revision,
  verseCode: { blockly: "{}", js: "", lua: "" },
  data: { children: { modules: [{ parameters: {} }] } },
  metas: [],
});
const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
};
const flushAsync = async () => {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  await nextTick();
};
function createBase(options: UseScriptEditorBaseOptions) {
  const session = ref(0);
  return {
    session,
    activeName: ref("blockly"),
    languageName: ref("lua"),
    LuaCode: ref(""),
    JavaScriptCode: ref(""),
    unsavedBlocklyData: ref(null),
    resolveUnsavedChangesBeforeLeave: vi.fn(async () => true),
    hasUnsavedChanges: ref(false),
    needsPersistence: ref(false),
    draftVersions: ref([]),
    versionDialogVisible: ref(false),
    autoSaveEnabled: ref(false),
    autoSaveIntervalSeconds: ref(300),
    isSaving: ref(false),
    lastSaveTrigger: ref(null),
    lastSavedAt: ref(null),
    editorFrameKey: ref(0),
    editor: ref<HTMLIFrameElement>(),
    src: ref("https://blockly.example.test"),
    editorContentReady: ref(false),
    postMessage: vi.fn(),
    beginEditorSession: vi.fn(() => {
      session.value += 1;
    }),
    initializeSavedSnapshot: vi.fn(),
    getEditorInitState: () => ({
      data: {},
      code: { js: "", lua: "" },
      editingBaseline: { canonical: true },
      persisted: { data: {} },
      hostSessionId: `script-session-${session.value}`,
    }),
    save: vi.fn(() => options.onPost(payload, { trigger: "manual" })),
    openVersionDialog: vi.fn(),
    clearDraftHistory: vi.fn(),
    restoreDraftVersion: vi.fn(),
    reloadEditorFrame: vi.fn(),
    editorTransportReady: ref(false),
    editorInitFailed: ref(false),
    decompressBlockly: (value: string) => value,
    isReady: () => true,
    copyCode: vi.fn(),
  };
}
const bases: Array<ReturnType<typeof createBase>> = [];
const cleanups: Array<() => void> = [];
function mountScript(
  beforePublish?: () => Promise<void | string>,
  props: { embedded?: boolean; verseId?: number } = {}
) {
  const saved = vi.fn();
  const root = document.createElement("div");
  document.body.appendChild(root);
  const drawerOpen = ref(true);
  const editor = ref<InstanceType<typeof VerseScript>>();
  const app = createApp({
    render: () =>
      h(VerseScript, {
        ...props,
        beforePublish,
        onSaved: saved,
        ref: editor,
        drawerOpen: drawerOpen.value,
      }),
  });
  app.config.globalProperties.$t = (key: string) => key;
  app.config.warnHandler = () => {};
  app.directive("highlight", {});
  const passthrough = defineComponent({
    setup(_, { slots }) {
      return () => h("div", slots.default?.());
    },
  });
  for (const name of [
    "ElContainer",
    "ElMain",
    "ElCard",
    "ElTabs",
    "ElTabPane",
    "ElIcon",
    "ElSelect",
    "ElOption",
    "ElButton",
    "FontAwesomeIcon",
  ])
    app.component(name, passthrough);
  app.mount(root);
  const vm = editor.value as unknown as {
    save: () => Promise<void>;
    needsPersistence: boolean;
    ownerRevision: string | null;
  };
  let mounted = true;
  const unmount = () => {
    if (!mounted) return;
    mounted = false;
    app.unmount();
    root.remove();
  };
  cleanups.push(unmount);
  return { root, vm, saved, unmount, drawerOpen, base: bases.at(-1)! };
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.sessionVersion.mockReturnValue(1);
  route.query.id = "7";
  bases.length = 0;
  mocks.getVerse.mockImplementation(async (id: number) => ({
    data: savedVerse(id),
  }));
  mocks.putVerseCode.mockResolvedValue({
    data: { serverRevision: nextRevision },
  });
  mocks.takePhoto.mockResolvedValue({ data: { id: 1 } });
  mocks.request.mockResolvedValue({ ok: true, warnings: [] });
  mocks.openPreview.mockResolvedValue(undefined);
  mocks.confirm.mockReturnValue(new Promise(() => {}));
  mocks.useBase.mockImplementation((options: UseScriptEditorBaseOptions) => {
    const base = createBase(options);
    bases.push(base);
    return base;
  });
});
afterEach(() => {
  cleanups
    .splice(0)
    .reverse()
    .forEach((cleanup) => cleanup());
});

describe("scene script readiness", () => {
  it("suspends tools and revalidates before reusing the same connected Blockly document", async () => {
    const registration = new AbortController();
    mocks.registerVerseTools.mockReturnValueOnce(registration);
    const { root, base, drawerOpen } = mountScript(undefined, {
      embedded: true,
      verseId: 7,
    });
    await flushAsync();
    base.editorContentReady.value = true;
    await flushAsync();
    const frame = root.querySelector("iframe")!;
    expect(mocks.registerVerseTools).toHaveBeenCalledOnce();
    drawerOpen.value = false;
    await flushAsync();
    expect(registration.signal.aborted).toBe(true);
    expect(mocks.useBase.mock.calls[0][0].enabled()).toBe(false);
    expect(mocks.getVerse).toHaveBeenCalledOnce();
    const read = deferred<{ data: ReturnType<typeof savedVerse> }>();
    mocks.getVerse.mockReturnValueOnce(read.promise);
    drawerOpen.value = true;
    await flushAsync();
    expect(mocks.getVerse).toHaveBeenCalledTimes(2);
    expect(frame.hasAttribute("inert")).toBe(true);
    expect(root.querySelector(".editor-loading-overlay")).toBeNull();
    expect(mocks.registerVerseTools).toHaveBeenCalledOnce();
    read.resolve({ data: savedVerse() });
    await flushAsync();
    expect(root.querySelector("iframe")).toBe(frame);
    expect(frame.hasAttribute("inert")).toBe(false);
    expect(base.beginEditorSession).toHaveBeenCalledOnce();
    expect(base.reloadEditorFrame).not.toHaveBeenCalled();
    expect(mocks.registerVerseTools).toHaveBeenCalledTimes(2);
  });
  it.each(["session", "frame"])(
    "discards a hidden workspace after a %s change",
    async (change) => {
      const { root, base, drawerOpen } = mountScript(undefined, {
        embedded: true,
        verseId: 7,
      });
      await flushAsync();
      base.editorContentReady.value = true;
      await flushAsync();
      const frame = root.querySelector("iframe")!;
      drawerOpen.value = false;
      await flushAsync();
      if (change === "frame") frame.dispatchEvent(new Event("load"));
      else mocks.sessionVersion.mockReturnValue(2);
      await flushAsync();
      expect(mocks.getVerse).toHaveBeenCalledOnce();
      drawerOpen.value = true;
      await flushAsync();
      expect(mocks.getVerse).toHaveBeenCalledTimes(2);
      expect(base.beginEditorSession).toHaveBeenCalledTimes(2);
    }
  );
  it.each([
    { serverRevision: nextRevision },
    { verseCode: { blockly: '{"fresh":true}', lua: "", js: "" } },
    { editable: false },
    { data: { children: { modules: [] } } },
  ])("builds a fresh session on changed server inputs %o", async (change) => {
    const { base, drawerOpen } = mountScript(undefined, {
      embedded: true,
      verseId: 7,
    });
    await flushAsync();
    base.editorContentReady.value = true;
    drawerOpen.value = false;
    await flushAsync();
    mocks.getVerse.mockResolvedValueOnce({
      data: { ...savedVerse(), ...change },
    });
    drawerOpen.value = true;
    await flushAsync();
    expect(base.beginEditorSession).toHaveBeenCalledTimes(2);
  });
  it("removes the retained frame when the permission check fails and retries from server data", async () => {
    const { root, base, drawerOpen } = mountScript(undefined, {
      embedded: true,
      verseId: 7,
    });
    await flushAsync();
    base.editorContentReady.value = true;
    drawerOpen.value = false;
    await flushAsync();
    mocks.getVerse.mockRejectedValueOnce(new Error("access revoked"));
    drawerOpen.value = true;
    await flushAsync();
    expect(root.querySelector("iframe")).toBeNull();
    expect(mocks.useBase.mock.calls[0][0].enabled()).toBe(false);
    root
      .querySelector<HTMLButtonElement>(".editor-loading-overlay button")!
      .click();
    await flushAsync();
    expect(base.beginEditorSession).toHaveBeenCalledTimes(2);
    expect(mocks.getVerse).toHaveBeenCalledTimes(3);
  });
  it("does not mount a blank editor before the correct script arrives", async () => {
    const first = deferred<{ data: ReturnType<typeof savedVerse> }>();
    mocks.getVerse.mockReturnValueOnce(first.promise);
    const { root, base } = mountScript();
    await flushAsync();
    const signal = mocks.getVerse.mock.calls[0][3] as AbortSignal;
    expect(root.querySelector("iframe")).toBeNull();
    route.query.id = "8";
    await flushAsync();
    expect(signal.aborted).toBe(true);
    expect(base.beginEditorSession).toHaveBeenCalledOnce();
    expect(base.beginEditorSession).toHaveBeenCalledWith(
      expect.anything(),
      "verse:8"
    );
    first.resolve({ data: savedVerse(7) });
    await flushAsync();
    expect(base.beginEditorSession).toHaveBeenCalledOnce();
    const frame = root.querySelector("iframe")!;
    expect(frame.hasAttribute("inert")).toBe(true);
    base.editorTransportReady.value = true;
    await nextTick();
    expect(frame.hasAttribute("inert")).toBe(true);
    base.editorContentReady.value = true;
    await nextTick();
    expect(frame.hasAttribute("inert")).toBe(false);
    expect(root.querySelector(".editor-loading-overlay")).toBeNull();
  });

  it("recovers from a failed data read and never starts a session with a wrong owner", async () => {
    mocks.getVerse
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ data: savedVerse(99) });
    const { root, base } = mountScript();
    await flushAsync();
    for (const attempt of [1, 2]) {
      expect(mocks.getVerse).toHaveBeenCalledTimes(attempt);
      expect(base.beginEditorSession).not.toHaveBeenCalled();
      expect(root.querySelector("iframe")).toBeNull();
      root
        .querySelector<HTMLButtonElement>(".editor-loading-overlay button")!
        .click();
      await flushAsync();
    }
    expect(base.beginEditorSession).toHaveBeenCalledOnce();
    expect(root.querySelector("iframe")).not.toBeNull();
  });

  it.each(["connecting", "initializing", "error"])(
    "retries a %s frame without replacing the draft",
    async (phase) => {
      vi.useFakeTimers();
      try {
        const { root, base, unmount } = mountScript();
        await flushAsync();
        if (phase !== "connecting") base.editorTransportReady.value = true;
        if (phase === "error") base.editorInitFailed.value = true;
        await vi.advanceTimersByTimeAsync(
          phase === "connecting" ? 15000 : phase === "initializing" ? 45000 : 0
        );
        await nextTick();
        root
          .querySelector<HTMLButtonElement>(".editor-loading-overlay button")!
          .click();
        expect(base.reloadEditorFrame).toHaveBeenCalledOnce();
        expect(base.beginEditorSession).toHaveBeenCalledOnce();
        expect(mocks.getVerse).toHaveBeenCalledOnce();
        unmount();
      } finally {
        vi.useRealTimers();
      }
    }
  );

  it("aborts a timed out read and ignores its result after retry", async () => {
    vi.useFakeTimers();
    try {
      const slow = deferred<{ data: ReturnType<typeof savedVerse> }>();
      mocks.getVerse.mockReturnValueOnce(slow.promise);
      const { root, base, unmount } = mountScript();
      await vi.advanceTimersByTimeAsync(60000);
      expect(mocks.getVerse.mock.calls[0][3].aborted).toBe(true);
      root
        .querySelector<HTMLButtonElement>(".editor-loading-overlay button")!
        .click();
      await flushAsync();
      slow.resolve({ data: savedVerse() });
      await flushAsync();
      expect(base.beginEditorSession).toHaveBeenCalledOnce();
      unmount();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("scene script save and publication ownership", () => {
  it("saves and publishes the confirmed current scene with the new revision", async () => {
    const confirmation = deferred<boolean>();
    const beforePublish = vi.fn(async () => {});
    mocks.confirm.mockReturnValue(confirmation.promise);
    const view = mountScript(beforePublish);
    await flushAsync();
    await view.vm.save();
    expect(view.saved).toHaveBeenCalledOnce();
    expect(mocks.confirm).toHaveBeenCalledOnce();
    expect(mocks.takePhoto).not.toHaveBeenCalled();
    confirmation.resolve(true);
    await flushAsync();
    expect(beforePublish).toHaveBeenCalledOnce();
    expect(mocks.takePhoto).toHaveBeenCalledWith(
      7,
      expect.objectContaining({ expectedRevision: nextRevision }),
      expect.any(Function)
    );
    expect(mocks.success).toHaveBeenCalledWith(
      "verse.view.sceneEditor.publishSuccess"
    );
  });

  it("publishes with the parent 3D save revision after the script save advances it", async () => {
    const parentRevision = `sha256:${"c".repeat(64)}`;
    const preparation = deferred<string>();
    const beforePublish = vi.fn(() => preparation.promise);
    mocks.confirm.mockResolvedValue(true);
    const view = mountScript(beforePublish);
    await flushAsync();
    await view.vm.save();
    expect(view.vm.ownerRevision).toBe(nextRevision);
    expect(beforePublish).toHaveBeenCalledOnce();
    expect(mocks.takePhoto).not.toHaveBeenCalled();
    preparation.resolve(parentRevision);
    await flushAsync();
    expect(view.vm.ownerRevision).toBe(parentRevision);
    expect(mocks.takePhoto).toHaveBeenCalledWith(
      7,
      expect.objectContaining({ expectedRevision: parentRevision }),
      expect.any(Function)
    );
    // Advancing the write revision must not reload over the parent's unsaved 3D data.
    expect(mocks.getVerse).toHaveBeenCalledTimes(2); // initial load + publication read-back
  });

  it.each(["target", "session", "unmount"])(
    "does not emit or open publication after a late save in a replaced %s",
    async (change) => {
      const pending = deferred<{ data: { serverRevision: string } }>();
      mocks.putVerseCode.mockReturnValue(pending.promise);
      const view = mountScript();
      await flushAsync();
      const saving = view.vm.save();
      if (change === "target") route.query.id = "8";
      else if (change === "session") view.base.session.value += 1;
      else view.unmount();
      await flushAsync();
      pending.resolve({ data: { serverRevision: nextRevision } });
      await saving;
      expect(view.saved).not.toHaveBeenCalled();
      expect(mocks.confirm).not.toHaveBeenCalled();
      expect(mocks.success).not.toHaveBeenCalled();
    }
  );

  it.each(["target", "session", "unmount"])(
    "ignores old publication confirmation after replacing the %s",
    async (change) => {
      const confirmation = deferred<boolean>();
      const beforePublish = vi.fn(async () => {});
      mocks.confirm.mockReturnValue(confirmation.promise);
      const view = mountScript(beforePublish);
      await flushAsync();
      await view.vm.save();
      if (change === "target") route.query.id = "8";
      else if (change === "session") view.base.session.value += 1;
      else view.unmount();
      await flushAsync();
      confirmation.resolve(true);
      await flushAsync();
      expect(beforePublish).not.toHaveBeenCalled();
      expect(mocks.takePhoto).not.toHaveBeenCalled();
    }
  );

  it.each(["target", "session", "unmount"])(
    "rechecks the %s after asynchronous preparation before publishing",
    async (change) => {
      const preparation = deferred<string>();
      const beforePublish = vi.fn(() => preparation.promise);
      mocks.confirm.mockResolvedValue(true);
      const view = mountScript(beforePublish);
      await flushAsync();
      await view.vm.save();
      expect(beforePublish).toHaveBeenCalledOnce();
      if (change === "target") route.query.id = "8";
      else if (change === "session") view.base.session.value += 1;
      else view.unmount();
      await flushAsync();
      preparation.resolve(`sha256:${"c".repeat(64)}`);
      await flushAsync();
      expect(mocks.takePhoto).not.toHaveBeenCalled();
    }
  );

  it("forwards editingBaseline and keeps the toolbar edit marker independent of persistence", async () => {
    const view = mountScript();
    await flushAsync();
    expect(view.base.postMessage).not.toHaveBeenCalled();
    mocks.useBase.mock.calls[0][0].onReady();
    expect(view.base.postMessage).toHaveBeenCalledWith(
      "INIT",
      expect.objectContaining({
        config: expect.objectContaining({
          editingBaseline: { canonical: true },
        }),
      })
    );
    const toolbar = mocks.registerToolbar.mock.lastCall![1];
    view.base.needsPersistence.value = true;
    await nextTick();
    expect(view.vm.needsPersistence).toBe(true);
    expect(view.vm.ownerRevision).toBe(revision);
    expect(toolbar.getUnsavedChanges()).toBe(false);
    view.base.hasUnsavedChanges.value = true;
    expect(toolbar.getUnsavedChanges()).toBe(true);
  });

  it("never replaces the 3D toolbar owner from an embedded scene script", async () => {
    const view = mountScript(undefined, { embedded: true, verseId: 7 });
    await flushAsync();
    view.base.hasUnsavedChanges.value = true;
    await nextTick();
    view.unmount();
    expect(mocks.registerToolbar).not.toHaveBeenCalled();
    expect(mocks.updateToolbarStatus).not.toHaveBeenCalled();
    expect(mocks.unregisterToolbar).not.toHaveBeenCalled();
  });

  it("blocks publication when persistence changes during confirmation", async () => {
    const confirmation = deferred<boolean>();
    const beforePublish = vi.fn(async () => {});
    mocks.confirm.mockReturnValue(confirmation.promise);
    const view = mountScript(beforePublish);
    await flushAsync();
    await view.vm.save();
    view.base.needsPersistence.value = true;
    confirmation.resolve(true);
    await flushAsync();
    expect(beforePublish).not.toHaveBeenCalled();
    expect(mocks.takePhoto).not.toHaveBeenCalled();
    expect(mocks.failure).toHaveBeenCalledWith(
      "请先保存当前 Blockly 工作区，再发布场景"
    );
    expect(mocks.notice).not.toHaveBeenCalledWith(
      "verse.view.sceneEditor.publishCanceled"
    );
  });

  it("rechecks persistence after asynchronous publication preparation", async () => {
    const preparation = deferred<void>();
    mocks.confirm.mockResolvedValue(true);
    const view = mountScript(() => preparation.promise);
    await flushAsync();
    await view.vm.save();
    view.base.needsPersistence.value = true;
    preparation.resolve();
    await flushAsync();
    expect(mocks.takePhoto).not.toHaveBeenCalled();
  });

  it("requires adapted generated code to be saved before standalone runtime preview", async () => {
    const view = mountScript();
    await flushAsync();
    view.base.editorContentReady.value = true;
    await flushAsync();
    const runtime = mocks.runtimeTools.mock.lastCall![0] as {
      startPreview: () => Promise<unknown>;
    };
    view.base.needsPersistence.value = true;
    await expect(runtime.startPreview()).rejects.toThrow(
      "请先保存当前 Blockly 工作区"
    );
    expect(mocks.request).not.toHaveBeenCalled();
    expect(mocks.openPreview).not.toHaveBeenCalled();
    view.base.needsPersistence.value = false;
    await runtime.startPreview();
    expect(mocks.openPreview).toHaveBeenCalledOnce();
  });

  it("rechecks script persistence after asynchronous runtime validation", async () => {
    const view = mountScript();
    await flushAsync();
    view.base.editorContentReady.value = true;
    await flushAsync();
    const runtime = mocks.runtimeTools.mock.lastCall![0] as {
      startPreview: () => Promise<unknown>;
    };
    const validation = deferred<{ ok: boolean }>();
    mocks.request.mockReturnValue(validation.promise);
    const starting = runtime.startPreview();
    view.base.needsPersistence.value = true;
    validation.resolve({ ok: true });
    await expect(starting).rejects.toThrow("请先保存当前 Blockly 工作区");
    expect(mocks.openPreview).not.toHaveBeenCalled();
  });

  it("does not show a late publish result in another scene", async () => {
    const publication = deferred<{ data: object }>();
    mocks.confirm.mockResolvedValue(true);
    mocks.takePhoto.mockReturnValue(publication.promise);
    const view = mountScript();
    await flushAsync();
    await view.vm.save();
    await flushAsync();
    expect(mocks.takePhoto).toHaveBeenCalledOnce();
    route.query.id = "8";
    await flushAsync();
    publication.resolve({ data: {} });
    await flushAsync();
    expect(mocks.success).not.toHaveBeenCalledWith(
      "verse.view.sceneEditor.publishSuccess"
    );
  });
});
