import { onScopeDispose, watch } from "vue";
import { getResource } from "@/api/v1/resources";
import type { ResourceInfo } from "@/api/v1/resources/model";

const channelName = "xrugc:media-subtitles-updated";
type Media = Pick<ResourceInfo, "id" | "type">;

function channel() {
  try {
    return new BroadcastChannel(channelName);
  } catch {
    return null;
  }
}

// Broadcast only an invalidation. Each editor re-reads with its own API permissions.
export function notifyMediaSubtitles({ id, type }: Media) {
  const sender = channel();
  if (!sender) {
    window.dispatchEvent(
      new CustomEvent(channelName, { detail: { id, type } })
    );
    return;
  }
  try {
    sender.postMessage({ id, type });
  } finally {
    sender.close();
  }
}

export function useMediaSubtitleUpdates(options: {
  ready: () => boolean;
  owner: () => string;
  resources: () => ResourceInfo[] | undefined;
  send: (action: string, payload: Record<string, unknown>) => void;
}) {
  const receiver = channel();
  const queued = new Map<number, Media>();
  const pending = new Map<number, AbortController>();
  // The iframe may also contain newly picked, unsaved media.
  const picked = new Map<number, string>();
  function clear() {
    queued.clear();
    picked.clear();
    pending.forEach((request) => request.abort());
    pending.clear();
  }
  watch(options.owner, clear, { flush: "sync" });

  function find({ id, type }: Media) {
    return options
      .resources()
      ?.find(
        (r) =>
          Number(r?.id) === id &&
          (!r.type ||
            r.type === type ||
            (type === "audio" && r.type === "sound"))
      );
  }

  async function refresh(media: Media) {
    const { id, type } = media;
    if (!find(media) && picked.get(id) !== type) return;
    const request = new AbortController();
    pending.set(id, request);
    try {
      const { data } = await getResource(type, id, "", request.signal);
      if (pending.get(id) !== request || data.id !== id || data.type !== type)
        return;
      if (!options.ready()) {
        queued.set(id, media);
        return;
      }
      const cached = find(media);
      if (!cached && picked.get(id) !== type) return;
      const patch = {
        info: data.info,
        ...(typeof data.hasSubtitle === "boolean"
          ? { hasSubtitle: data.hasSubtitle }
          : {}),
      };
      if (cached) Object.assign(cached, patch);
      options.send("media-subtitles-updated", {
        resource: { id, type, ...patch },
      });
    } catch {
      // A failed or unauthorized read must leave the existing cache untouched.
    } finally {
      if (pending.get(id) === request) pending.delete(id);
    }
  }
  function receive(event: MessageEvent | CustomEvent) {
    const media = "detail" in event ? event.detail : event.data;
    if (
      !Number.isSafeInteger(media?.id) ||
      media.id <= 0 ||
      (media.type !== "audio" && media.type !== "video")
    )
      return;
    pending.get(media.id)?.abort();
    pending.delete(media.id);
    if (options.ready()) void refresh(media);
    else queued.set(media.id, media);
  }
  watch(options.ready, (ready) => {
    if (!ready) return;
    queued.forEach((media) => void refresh(media));
    queued.clear();
  });
  if (receiver) receiver.onmessage = receive;
  else window.addEventListener(channelName, receive as EventListener);
  onScopeDispose(() => {
    receiver?.close();
    window.removeEventListener(channelName, receive as EventListener);
    clear();
  });
  return (media: Media) => {
    if (media.type === "audio" || media.type === "video")
      picked.set(Number(media.id), media.type);
  };
}
