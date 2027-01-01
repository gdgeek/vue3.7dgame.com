import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp, defineComponent, h, nextTick, reactive } from "vue";
import EditorLoadingOverlay from "@/components/EditorLoadingOverlay.vue";
import EditorVersionToolbar from "@/layout/components/NavBar/components/EditorVersionToolbar.vue";
import { useEditorVersionToolbar } from "@/composables/useEditorVersionToolbar";

vi.mock("vue-i18n", () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));

const cleanups: Array<() => void> = [];
afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
});

describe("local editor loading", () => {
  it("keeps early stages quiet and announces layout editing only when allowed", async () => {
    const container = document.createElement("div");
    const state = reactive({
      blocked: true,
      failed: false,
      editable: false,
      mode: "scene" as const,
      progress: {
        phase: "connecting" as "connecting" | "data" | "assets",
        currentKind: null,
        currentItem: null,
        total: 5,
        completed: 0,
        previewReady: false,
      },
    });
    const app = createApp({ render: () => h(EditorLoadingOverlay, state) });
    app.mount(container);
    cleanups.push(() => app.unmount());
    const title = () =>
      container.querySelector(".editor-loading-title")?.textContent;
    expect(title()).toBe("common.editorLoading.preparing.scene");
    state.progress.phase = "data";
    await nextTick();
    expect(title()).toBe("common.editorLoading.preparing.scene");
    state.progress.phase = "assets";
    state.progress.previewReady = true;
    await nextTick();
    expect(title()).toBe("common.editorLoading.preparing.scene");
    state.editable = true;
    state.progress.completed = 2;
    await nextTick();
    expect(title()).toBe("common.editorLoading.layoutReady");
    expect(container.querySelector("progress")?.value).toBe(40);
    expect(
      container.querySelector(".editor-loading-copy")?.textContent
    ).not.toContain("%");
  });

  it("keeps the overlay inside its editor without disabling or focusing the surrounding page", async () => {
    const page = document.createElement("div");
    page.id = "app";
    const navigation = document.createElement("button");
    const frameContainer = document.createElement("section");
    page.append(navigation, frameContainer);
    document.body.append(page);
    navigation.focus();
    const state = reactive({ blocked: true, failed: false });
    const retry = vi.fn();
    const app = createApp({
      render: () => h(EditorLoadingOverlay, { ...state, onRetry: retry }),
    });
    app.component(
      "ElIcon",
      defineComponent({
        setup:
          (_, { slots }) =>
          () =>
            h("span", slots.default?.()),
      })
    );
    app.mount(frameContainer);
    cleanups.push(() => {
      app.unmount();
      page.remove();
    });
    await nextTick();
    expect(
      frameContainer.querySelector(".editor-loading-overlay")
    ).not.toBeNull();
    expect(page.inert).not.toBe(true);
    expect(document.activeElement).toBe(navigation);
    expect(page.querySelector('[aria-modal="true"]')).toBeNull();
    state.failed = true;
    await nextTick();
    expect(frameContainer.querySelector(".editor-loading-spinner")).toBeNull();
    frameContainer.querySelector<HTMLButtonElement>("button")!.click();
    expect(retry).toHaveBeenCalledOnce();
    state.blocked = false;
    await nextTick();
    expect(frameContainer.querySelector(".editor-loading-overlay")).toBeNull();
    expect(document.activeElement).toBe(navigation);
  });

  it("shows counted progress and escapes item names, with indeterminate initialization", async () => {
    const container = document.createElement("div");
    const state = reactive({
      blocked: true,
      failed: false,
      progress: {
        phase: "assets" as const,
        completed: 2,
        total: 5,
        currentKind: "model",
        currentItem: "<script>bad</script>",
      },
    });
    const app = createApp({ render: () => h(EditorLoadingOverlay, state) });
    app.component(
      "ElIcon",
      defineComponent({
        setup:
          (_, { slots }) =>
          () =>
            h("span", slots.default?.()),
      })
    );
    app.mount(container);
    cleanups.push(() => app.unmount());
    expect(container.querySelector("progress")?.getAttribute("value")).toBe(
      "40"
    );
    expect(container.textContent).toContain("40%");
    expect(container.textContent).toContain("<script>bad</script>");
    expect(container.querySelector("script")).toBeNull();
    state.progress.total = 0;
    await nextTick();
    expect(container.querySelector("progress")?.hasAttribute("value")).toBe(
      false
    );
    state.failed = true;
    await nextTick();
    expect(container.querySelector("progress")).toBeNull();
  });

  it("loads dependent toolbar buttons independently while server history stays usable", async () => {
    const state = reactive({ loading: true, blocked: true });
    const studio = reactive({ embedded: false, editable: false });
    const onRun = vi.fn();
    const webxr = reactive({ preparing: false });
    const onVersions = vi.fn();
    const onScript = vi.fn();
    const onPublications = vi.fn();
    let finishSave!: (saved: boolean) => void;
    const onSave = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          finishSave = resolve;
        })
    );
    const onPublish = vi.fn(async () => {});
    const toolbar = useEditorVersionToolbar();
    toolbar.registerToolbar("local-loading-test", {
      getLoadingState: () => state,
      onRunPreview: onRun,
      isPreparingWebXR: () => webxr.preparing,
      onOpen: onVersions,
      onOpenScript: onScript,
      onOpenPublications: onPublications,
      onSave,
      onPublish,
      canStudioWrite: () => studio.editable,
    });
    const app = createApp({
      render: () =>
        h(EditorVersionToolbar, { studioEmbedded: studio.embedded }),
    });
    app.component(
      "ElTooltip",
      defineComponent({
        setup:
          (_, { slots }) =>
          () =>
            slots.default?.(),
      })
    );
    app.component(
      "ElButton",
      defineComponent({
        setup:
          (_, { attrs, slots }) =>
          () =>
            h("button", attrs, slots.default?.()),
      })
    );
    app.component(
      "FontAwesomeIcon",
      defineComponent({ setup: () => () => h("span") })
    );
    const root = document.createElement("div");
    document.body.append(root);
    app.mount(root);
    cleanups.push(() => {
      app.unmount();
      root.remove();
      toolbar.unregisterToolbar("local-loading-test");
    });
    const button = (label: string) =>
      root.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
    expect(button("Unity WebGL")).toBeNull();
    expect(button("common.unityPreview.entry")).toBeNull();
    const dependentLabels = [
      "verse.toolbar.webxr",
      "common.scriptDraft.entry",
      "route.project.scriptEditor",
    ];
    const saveLabel = "common.button.save";
    const publishLabel = "verse.view.sceneEditor.publishScene";
    expect(button(saveLabel)).toBeNull();
    expect(button(publishLabel)).toBeNull();
    studio.embedded = true;
    studio.editable = true;
    await nextTick();
    expect(button(saveLabel).disabled).toBe(true);
    expect(button(publishLabel).disabled).toBe(true);
    for (const label of dependentLabels) {
      expect(button(label).disabled).toBe(true);
      expect(button(label).getAttribute("aria-busy")).toBe("true");
      button(label).click();
    }
    toolbar.runPreview();
    toolbar.openDialog();
    toolbar.openScript();
    expect(onRun).not.toHaveBeenCalled();
    expect(onVersions).not.toHaveBeenCalled();
    expect(onScript).not.toHaveBeenCalled();
    button("common.publicationHistory.title").click();
    expect(onPublications).toHaveBeenCalledOnce();
    state.loading = false;
    await nextTick();
    for (const label of dependentLabels) {
      expect(button(label).disabled).toBe(true);
      expect(button(label).getAttribute("aria-busy")).toBe("false");
    }
    state.blocked = false;
    await nextTick();
    for (const label of dependentLabels) button(label).click();
    expect(onRun).toHaveBeenCalledOnce();
    expect(onVersions).toHaveBeenCalledOnce();
    expect(onScript).toHaveBeenCalledOnce();

    webxr.preparing = true;
    await nextTick();
    expect(button("verse.toolbar.webxr").disabled).toBe(true);
    expect(button("verse.toolbar.webxr").getAttribute("aria-busy")).toBe(
      "true"
    );
    toolbar.runPreview();
    expect(onRun).toHaveBeenCalledOnce();

    studio.editable = false;
    await nextTick();
    expect(button(saveLabel).disabled).toBe(true);
    expect(button(publishLabel).disabled).toBe(true);
    await toolbar.runStudioWrite("save");
    await toolbar.runStudioWrite("publish");
    expect(onSave).not.toHaveBeenCalled();
    expect(onPublish).not.toHaveBeenCalled();
    studio.editable = true;
    await nextTick();
    button(saveLabel).click();
    await nextTick();
    expect(onSave).toHaveBeenCalledOnce();
    expect(button(saveLabel).getAttribute("aria-busy")).toBe("true");
    expect(button(publishLabel).disabled).toBe(true);
    await toolbar.runStudioWrite("publish");
    expect(onPublish).not.toHaveBeenCalled();
    finishSave(true);
    await Promise.resolve();
    await nextTick();
    button(publishLabel).click();
    expect(onPublish).toHaveBeenCalledOnce();

    toolbar.registerToolbar("local-loading-test", {
      getLoadingState: () => state,
      onRunPreview: onRun,
      onOpen: null,
      onOpenScript: null,
      onOpenPublications: null,
    });
    await nextTick();
    expect(button("common.unityPreview.entry")).not.toBeNull();
    expect(button("verse.toolbar.webxr")).toBeNull();
    expect(toolbar.editorVersionToolbarState.isPreparingWebXR).toBeNull();
    for (const label of [
      "common.scriptDraft.entry",
      "route.project.scriptEditor",
      "common.publicationHistory.title",
      saveLabel,
      publishLabel,
    ])
      expect(button(label)).toBeNull();
  });
});
