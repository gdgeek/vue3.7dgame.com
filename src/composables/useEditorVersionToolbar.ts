import { reactive, readonly } from "vue";

export type EditorToolbarStatus = "saving" | "saved" | "autosaved" | "dirty";

type EditorVersionToolbarState = {
  active: boolean;
  owner: string | null;
  status: EditorToolbarStatus;
  getLoadingState: (() => { loading: boolean; blocked: boolean }) | null;
  getUnsavedChanges: (() => boolean) | null;
  onRunPreview: (() => void) | null;
  onRunWebXR: (() => void) | null;
  isPreparingWebXR: (() => boolean) | null;
  onSave: (() => void) | null;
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
  onRunWebXR: null,
  isPreparingWebXR: null,
  onSave: null,
  onOpen: null,
  onOpenScript: null,
  onOpenPublications: null,
});

const resetState = () => {
  state.active = false;
  state.owner = null;
  state.status = "saved";
  state.getLoadingState = null;
  state.getUnsavedChanges = null;
  state.onRunPreview = null;
  state.onRunWebXR = null;
  state.isPreparingWebXR = null;
  state.onSave = null;
  state.onOpen = null;
  state.onOpenScript = null;
  state.onOpenPublications = null;
};

export const useEditorVersionToolbar = () => {
  const registerToolbar = (
    owner: string,
    payload: Partial<EditorVersionToolbarState>
  ) => {
    state.active = true;
    state.owner = owner;
    state.status = payload.status || "saved";
    state.getLoadingState = payload.getLoadingState || null;
    state.getUnsavedChanges = payload.getUnsavedChanges || null;
    state.onRunPreview = payload.onRunPreview || null;
    state.onRunWebXR = payload.onRunWebXR || null;
    state.isPreparingWebXR = payload.isPreparingWebXR || null;
    state.onSave = payload.onSave || null;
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
    state.onRunPreview?.();
  };

  const runWebXR = () => {
    if (state.getLoadingState?.().blocked || state.isPreparingWebXR?.()) return;
    state.onRunWebXR?.();
  };

  const openScript = () => {
    if (state.getLoadingState?.().blocked) return;
    state.onOpenScript?.();
  };

  return {
    editorVersionToolbarState: readonly(state),
    registerToolbar,
    updateToolbarStatus,
    unregisterToolbar,
    openDialog,
    runPreview,
    runWebXR,
    openScript,
    openPublications: () => state.onOpenPublications?.(),
  };
};
