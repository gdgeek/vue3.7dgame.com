import { effectScope, nextTick, ref } from "vue";
import { afterEach, expect, it, vi } from "vitest";

import type { ResourceInfo } from "@/api/v1/resources/model";
import {
  notifyMediaSubtitles,
  useMediaSubtitleUpdates,
} from "@/composables/useMediaSubtitleUpdates";

const flushPromises = () =>
  new Promise<void>((resolve) => setTimeout(resolve, 0));
const read = vi.hoisted(() => vi.fn());
vi.mock("@/api/v1/resources", () => ({ getResource: read }));

const audio = { id: 7, type: "audio" };
const video = { id: 8, type: "video" };
const scopes: ReturnType<typeof effectScope>[] = [];
afterEach(() => {
  scopes.splice(0).forEach((s) => s.stop());
  read.mockReset();
  vi.unstubAllGlobals();
});

function mount() {
  const scope = effectScope();
  scopes.push(scope);
  const ready = ref(true);
  const owner = ref("actor:entity");
  const cached = { ...audio, info: "old", hasSubtitle: true } as ResourceInfo;
  const send = vi.fn();
  const picked = scope.run(() =>
    useMediaSubtitleUpdates({
      ready: () => ready.value,
      owner: () => owner.value,
      resources: () => [cached],
      send,
    })
  )!;
  return { owner, ready, cached, send, picked, scope };
}

it("sends only an id and type across tabs and relays the authorized result", async () => {
  const ports: Port[] = [];
  const post = vi.fn();
  class Port {
    constructor() {
      ports.push(this);
    }
    onmessage?: (e: MessageEvent) => void;
    postMessage(data: unknown) {
      post(data);
      ports.forEach((p) =>
        p.onmessage?.(new MessageEvent("message", { data }))
      );
    }
    close = vi.fn();
  }
  vi.stubGlobal("BroadcastChannel", Port);
  const { send, cached, scope } = mount();
  read.mockResolvedValue({
    data: { ...audio, info: "fresh", file: "private" },
  });
  const edited = { ...audio, info: "untrusted" };
  notifyMediaSubtitles(edited);
  await flushPromises();
  expect(post).toHaveBeenCalledWith(audio);
  expect(send).toHaveBeenCalledWith("media-subtitles-updated", {
    resource: { ...audio, info: "fresh" },
  });
  expect(cached).toMatchObject({ info: "fresh", hasSubtitle: true });
  scope.stop();
  expect(ports.every((channel) => channel.close.mock.calls.length === 1)).toBe(
    true
  );
});

it("coalesces events during loading and refreshes newly picked media after binding and unbinding", async () => {
  vi.stubGlobal("BroadcastChannel", undefined);
  const { ready, picked, send } = mount();
  notifyMediaSubtitles(video);
  notifyMediaSubtitles({ ...audio, type: "picture" });
  expect(read).not.toHaveBeenCalled();
  picked(video);
  ready.value = false;
  await nextTick();
  notifyMediaSubtitles(video);
  notifyMediaSubtitles(video);
  read.mockResolvedValueOnce({
    data: { ...video, info: null, hasSubtitle: true },
  });
  ready.value = true;
  await flushPromises();
  expect(read).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0][1].resource.hasSubtitle).toBe(true);
  read.mockResolvedValueOnce({
    data: { ...video, info: null, hasSubtitle: false },
  });
  notifyMediaSubtitles(video);
  await flushPromises();
  expect(send.mock.calls[1][1].resource.hasSubtitle).toBe(false);
});

it("discards outdated responses, failed reads and updates after account or scene changes", async () => {
  vi.stubGlobal("BroadcastChannel", undefined);
  const { owner, cached, send, scope } = mount();
  const first = Promise.withResolvers<unknown>();
  read
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce({ data: { ...audio, info: "latest" } });
  notifyMediaSubtitles(audio);
  notifyMediaSubtitles(audio);
  await flushPromises();
  first.resolve({ data: { ...audio, info: "stale" } });
  await flushPromises();
  read.mockRejectedValueOnce(new Error("forbidden"));
  notifyMediaSubtitles(audio);
  await flushPromises();
  read.mockResolvedValueOnce({ data: { ...video, info: "mismatch" } });
  notifyMediaSubtitles(audio);
  await flushPromises();
  read.mockResolvedValueOnce({ data: { ...audio, info: "old account" } });
  notifyMediaSubtitles(audio);
  owner.value = "different";
  await flushPromises();
  scope.stop();
  notifyMediaSubtitles(audio);
  expect(read).toHaveBeenCalledTimes(5);
  expect(cached.info).toBe("latest");
  expect(send).toHaveBeenCalledTimes(1);
});
