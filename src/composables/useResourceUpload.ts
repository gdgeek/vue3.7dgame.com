import { defineAsyncComponent, ref } from "vue";
import { useWebMcpUploadIntent } from "./useWebMcpUploadIntent";
import { logger } from "@/utils/logger";

export const StandardUploadDialog = defineAsyncComponent(
  () => import("@/components/StandardPage/StandardUploadDialog.vue")
);

interface UploadFields {
  name: string;
  file_id: number;
  info?: string;
  image_id?: number;
}

export type LibraryKind = "audio" | "video" | "picture" | "polygen";
export type CreateResource = (
  data: UploadFields
) => Promise<{ data: { id?: number } }>;

export function useResourceUpload(
  kind: LibraryKind,
  create: CreateResource,
  refresh: () => Promise<void>
) {
  // Keep the mounted dialog through its close transition and pending callbacks.
  const uploadDialogMounted = ref(false);
  const uploadDialogVisible = ref(false);
  const openUploadDialog = () => {
    uploadDialogMounted.value = true;
    uploadDialogVisible.value = true;
  };
  const handleUploadSuccess = () => {
    uploadDialogVisible.value = false;
    return refresh();
  };
  const track = useWebMcpUploadIntent(
    openUploadDialog,
    () => uploadDialogVisible.value
  );

  // Always advance the dialog's progress exactly once, even for a malformed
  // response. A missing ID must never be treated as a successful file.
  const saveResource = async (
    name: string,
    file_id: number,
    _totalFiles: number,
    callback: (id: number) => void,
    _effectType?: string,
    info?: string,
    image_id?: number
  ) => {
    const data: UploadFields = { name, file_id };
    if (info) data.info = info;
    if (kind === "picture" && info) data.image_id = file_id;
    if (kind === "video") data.image_id = image_id || file_id;
    if (kind === "polygen" && image_id) data.image_id = image_id;
    let id = -1;
    try {
      const response = await track(() => create(data));
      if (response.data.id && response.data.id > 0) id = response.data.id;
    } catch (error) {
      logger.error(`Failed to save ${kind}:`, error);
    }
    callback(id);
  };
  return {
    uploadDialogMounted,
    uploadDialogVisible,
    openUploadDialog,
    handleUploadSuccess,
    saveResource,
  };
}
