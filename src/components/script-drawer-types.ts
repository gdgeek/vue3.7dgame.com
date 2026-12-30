export type ScriptDrawerState = {
  open: boolean;
  ready: boolean;
  dirty: boolean;
  needsPersistence: boolean;
  saving: boolean;
  tab: "blockly" | "script" | null;
};

export type ScriptDrawerStateChange = {
  editorKey: number;
  ownerRevision: string | null;
  state: ScriptDrawerState;
};

export type ScriptDrawerHandle = {
  open: () => void;
  close: (assertActive?: () => void) => Promise<boolean>;
  getState: () => ScriptDrawerState;
  resolveBeforeLeave: () => Promise<boolean>;
  closeAfterNavigation: () => Promise<boolean>;
};

export type ScriptDrawerEditor = {
  canRetain?: boolean;
  resolveBeforeClose: () => Promise<boolean>;
  save: () => Promise<unknown>;
  openVersionDialog: () => void;
  saveable: boolean;
  isSaving: boolean;
  editorContentLoading: boolean;
  hasUnsavedChanges: boolean;
  needsPersistence?: boolean;
  ownerRevision?: string | null;
  activeName: "blockly" | "script";
};
