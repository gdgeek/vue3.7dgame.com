import {
  computed,
  onActivated,
  onBeforeUnmount,
  onDeactivated,
  ref,
  watch,
  type Ref,
} from "vue";
import { postFile } from "@/api/v1/files";
import { getPolygen, putPolygen } from "@/api/v1/resources/index";
import type { ResourceInfo } from "@/api/v1/resources/model";
import type { FileType, UploadFileType } from "@/api/user/model";
import { useFileStore } from "@/store/modules/config";
import { logger } from "@/utils/logger";

interface ThumbnailOptions {
  items: Readonly<Ref<ResourceInfo[]>>;
  loading: Readonly<Ref<boolean>>;
  panelVisible: Readonly<Ref<boolean>>;
  current: Readonly<Ref<ResourceInfo | null>>;
  update: (id: number, image: FileType) => void;
}

// Loading a model and rendering its cover are expensive. Run one at a time,
// stop when navigation invalidates the page, and defer Three.js until needed.
export function useModelThumbnails({
  items,
  loading,
  panelVisible,
  current,
  update,
}: ThumbnailOptions) {
  const fileStore = useFileStore().store;
  const visible = ref(!document.hidden);
  const active = ref(true);
  const onVisibilityChange = () => {
    visible.value = !document.hidden;
  };
  document.addEventListener("visibilitychange", onVisibilityChange);
  onActivated(() => {
    active.value = true;
  });
  onDeactivated(() => {
    active.value = false;
  });
  onBeforeUnmount(() => {
    active.value = false;
    document.removeEventListener("visibilitychange", onVisibilityChange);
  });

  // Only start the next write if the task still belongs to the visible model.
  // Once the final PUT succeeds, reconcile the confirmed ID even if the panel changed.
  const upload = async (
    resource: ResourceInfo,
    file: File,
    valid: () => boolean
  ) => {
    const extension = ".png";
    const directory = "screenshot/polygen";
    const md5 = await fileStore.fileMD5(file);
    if (!valid()) return;
    const handler = await fileStore.publicHandler();
    if (!valid()) return;
    const has = await fileStore.fileHas(md5, extension, handler, directory);
    if (!valid()) return;
    if (!has) {
      await fileStore.fileUpload(
        md5,
        extension,
        file,
        () => {},
        handler,
        directory
      );
      if (!valid()) return;
    }
    const data: UploadFileType = {
      filename: file.name,
      md5,
      key: md5 + extension,
      url: fileStore.fileUrl(md5, extension, handler, directory),
    };
    const response = await postFile(data);
    if (!valid()) return;
    const id = response.data.id;
    if (!Number.isSafeInteger(id) || id <= 0) return;
    await putPolygen(String(resource.id), { image_id: id });
    update(resource.id, {
      id,
      md5,
      type: file.type || "image/png",
      url: data.url,
      filename: file.name,
      size: file.size,
      key: data.key,
    });
  };

  // Opening a preview cancels the background pass. The screenshot may arrive
  // after another panel has opened, even for the same resource ID.
  const captures = new WeakSet<ResourceInfo>();
  const capturePreview = async (screenshot: () => Promise<Blob>) => {
    const resource = current.value;
    if (!resource || captures.has(resource)) return;
    const valid = () =>
      active.value &&
      current.value === resource &&
      panelVisible.value &&
      !resource.image?.url;
    if (!valid()) return;
    captures.add(resource);
    try {
      const blob = await screenshot();
      if (!valid() || !blob) return;
      const file = new File([blob], `${resource.name || "model"}.png`, {
        type: "image/png",
      });
      await upload(resource, file, valid);
    } catch (error) {
      if (valid()) logger.error("Failed to refresh model thumbnail", error);
    } finally {
      captures.delete(resource);
    }
  };

  const allowed = computed(
    () => visible.value && active.value && !loading.value && !panelVisible.value
  );
  // Observe identities, not image URLs. A successful cover must not restart the pass.
  const page = computed(() => items.value.map(({ id }) => id).join(","));
  let running: Promise<void> | undefined;
  const renderPage = async (signal: AbortSignal) => {
    const ids = items.value
      .filter((item) => !item.image?.url)
      .map((item) => item.id);
    for (const id of ids) {
      if (signal.aborted || !allowed.value) return;
      const valid = () =>
        !signal.aborted &&
        allowed.value &&
        items.value.some((item) => item.id === id && !item.image?.url);
      if (!valid()) continue;
      try {
        const { data } = await getPolygen(id, undefined, signal);
        if (!valid()) return;
        if (data.id !== id) continue;
        // The list may be stale. Never overwrite a cover someone has already supplied.
        if (data.image?.url) {
          update(id, data.image);
          continue;
        }
        if (!data.file?.url) continue;
        const { generateModelThumbnailFromUrl } = await import(
          "@/utils/modelProcessor"
        );
        if (!valid()) return;
        const file = await generateModelThumbnailFromUrl(
          data.file.url,
          `${data.name || "model"}.glb`
        );
        if (!valid()) return;
        await upload(data, file, valid);
      } catch (error) {
        if (!signal.aborted)
          logger.error("Failed to generate model thumbnail", id, error);
      }
    }
  };

  watch(
    [page, allowed],
    ([ids, ready], _oldValue, onCleanup) => {
      if (!ids || !ready || !items.value.some((item) => !item.image?.url))
        return;
      const controller = new AbortController();
      const timer = setTimeout(async () => {
        // A previous GLTF renderer may still be releasing its WebGL context.
        await running;
        if (controller.signal.aborted) return;
        running = renderPage(controller.signal);
      }, 180);
      onCleanup(() => {
        clearTimeout(timer);
        controller.abort();
      });
    },
    { immediate: true }
  );

  return { capturePreview };
}
