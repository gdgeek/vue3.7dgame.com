import { reactive, readonly } from "vue";

export type EditorToolbarStatus = "saving" | "saved" | "autosaved" | "dirty";
type StudioWriteAction = "save" | "publish";

type EditorVersionToolbarState = {
  active: boolean;
  owner: string | null;
  status: EditorToolbarStatus;
  getLoadingState: (() => { loading: boolean; blocked: boolean }) | null;
  getUnsavedChanges: (() => boolean) | null;
  onRunPreview: (() => void) | null;
  isPreparingWebXR: (() => boolean) | null;
  onSave: (() => void | Promise<boolean>) | null;
  onPublish: (() => Promise<void>) | null;
  canStudioWrite: (() => boolean) | null;
  pendingStudioWrite: StudioWriteAction | null;
  onOpen: (() => void) | null;
  onOpenScript: (() => void) | null;
  onOpenPublications: (() => void) | null;
};

const state = reactive<EditorVersionToolbarState>({
  active: false,
  owner: null,
  status: "saved",
  getLoadingState: null,
  getUnsavedChanges: null,
  onRunPreview: null,
  isPreparingWebXR: null,
  onSave: null,
  onPublish: null,
  canStudioWrite: null,
  pendingStudioWrite: null,
  onOpen: null,
  onOpenScript: null,
  onOpenPublications: null,
});
let toolbarRevision = 0;

const resetState = () => {
  toolbarRevision++;
  state.active = false;
  state.owner = null;
  state.status = "saved";
  state.getLoadingState = null;
  state.getUnsavedChanges = null;
  state.onRunPreview = null;
  state.isPreparingWebXR = null;
  state.onSave = null;
  state.onPublish = null;
  state.canStudioWrite = null;
  state.pendingStudioWrite = null;
  state.onOpen = null;
  state.onOpenScript = null;
  state.onOpenPublications = null;
};

export const useEditorVersionToolbar = () => {
  const registerToolbar = (
    owner: string,
    payload: Partial<EditorVersionToolbarState>
  ) => {
    toolbarRevision++;
    state.active = true;
    state.owner = owner;
    state.status = payload.status || "saved";
    state.getLoadingState = payload.getLoadingState || null;
    state.getUnsavedChanges = payload.getUnsavedChanges || null;
    state.onRunPreview = payload.onRunPreview || null;
    state.isPreparingWebXR = payload.isPreparingWebXR || null;
    state.onSave = payload.onSave || null;
    state.onPublish = payload.onPublish || null;
    state.canStudioWrite = payload.canStudioWrite || null;
    state.pendingStudioWrite = null;
    state.onOpen = payload.onOpen || null;
    state.onOpenScript = payload.onOpenScript || null;
    state.onOpenPublications = payload.onOpenPublications || null;
  };

  const updateToolbarStatus = (owner: string, status: EditorToolbarStatus) => {
    if (state.owner !== owner) return;
    state.status = status;
  };

  const unregisterToolbar = (owner: string) => {
    if (state.owner !== owner) return;
    resetState();
  };

  const openDialog = () => {
    if (state.getLoadingState?.().blocked) return;
    state.onOpen?.();
  };

  const runPreview = () => {
    if (state.getLoadingState?.().blocked) return;
    if (!state.isPreparingWebXR?.()) state.onRunPreview?.();
  };

  const openScript = () => {
    if (state.getLoadingState?.().blocked) return;
    state.onOpenScript?.();
  };

  const canRunStudioWrite = () =>
    state.canStudioWrite?.() === true &&
    !state.getLoadingState?.().blocked &&
    state.status !== "saving" &&
    state.pendingStudioWrite === null;

  const runStudioWrite = async (action: StudioWriteAction) => {
    const handler = action === "save" ? state.onSave : state.onPublish;
    if (!handler || !canRunStudioWrite()) return;
    const revision = toolbarRevision;
    state.pendingStudioWrite = action;
    try {
      await handler();
    } finally {
      if (revision === toolbarRevision) state.pendingStudioWrite = null;
    }
  };

  return {
    editorVersionToolbarState: readonly(state),
    registerToolbar,
    updateToolbarStatus,
    unregisterToolbar,
    openDialog,
    runPreview,
    openScript,
    canRunStudioWrite,
    runStudioWrite,
    openPublications: () => state.onOpenPublications?.(),
  };
};
