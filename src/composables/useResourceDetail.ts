import { onBeforeUnmount, onDeactivated, ref } from "vue";
import { useI18n } from "vue-i18n";
import type { ResourceInfo } from "@/api/v1/resources/model";
import type { ResourceReader } from "@/api/v1/resources/index";
import { Message } from "@/components/Dialog";

interface DetailSession {
  id: number;
  pending?: Promise<void>;
  controller: AbortController;
  patch: Partial<ResourceInfo>;
}

// A panel session owns exactly one read. Only that session can update the panel,
// even if an earlier request for the same ID resolves after close and reopen.
export function useResourceDetail(read: ResourceReader, onClose?: () => void) {
  const { t } = useI18n();
  const viewDialogVisible = ref(false);
  const currentResource = ref<ResourceInfo | null>(null);
  const detailLoading = ref(false);
  let active: DetailSession | null = null;

  const reset = () => {
    active?.controller.abort();
    active = null;
    detailLoading.value = false;
    viewDialogVisible.value = false;
    currentResource.value = null;
  };
  onBeforeUnmount(reset);
  onDeactivated(reset);

  const handlePanelClose = () => {
    reset();
    onClose?.();
  };

  const load = async (session: DetailSession) => {
    try {
      const { data } = await read(
        session.id,
        undefined,
        session.controller.signal
      );
      if (session !== active || !viewDialogVisible.value) return;
      // Actions on the panel must target the resource the user actually opened.
      if (!data || data.id !== session.id) {
        handlePanelClose();
        Message.error(t("common.operationFailed"));
        return;
      }
      currentResource.value = { ...data, ...session.patch };
    } catch (error) {
      if (session === active && viewDialogVisible.value) {
        handlePanelClose();
        Message.error(String(error));
      }
    } finally {
      if (session === active) {
        session.pending = undefined;
        detailLoading.value = false;
      }
    }
  };

  const openViewDialog = (id: number) => {
    if (active?.id === id && active.pending) return active.pending;
    active?.controller.abort();
    const session: DetailSession = {
      id,
      patch: {},
      controller: new AbortController(),
    };
    active = session;
    currentResource.value = null;
    viewDialogVisible.value = true;
    detailLoading.value = true;
    session.pending = load(session);
    return session.pending;
  };

  // Apply confirmed writes to both a pending read and a rendered detail.
  const patchDetail = (id: number, patch: Partial<ResourceInfo>) => {
    if (active?.id !== id) return;
    if (active.pending) Object.assign(active.patch, patch);
    if (currentResource.value?.id === id)
      Object.assign(currentResource.value, patch);
  };

  const closeIfRemoved = (ids: Set<number>) => {
    if (active && ids.has(active.id)) handlePanelClose();
  };

  return {
    viewDialogVisible,
    currentResource,
    detailLoading,
    openViewDialog,
    handlePanelClose,
    patchDetail,
    closeIfRemoved,
  };
}
