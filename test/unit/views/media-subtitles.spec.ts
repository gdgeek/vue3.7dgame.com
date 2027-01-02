import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, reactive, ref, type App } from "vue";
import type { ResourceInfo } from "@/api/v1/resources/model";
import MediaSubtitleBinding from "@/views/subtitle/MediaSubtitleBinding.vue";
import InlineSubtitlePreview from "@/components/subtitles/InlineSubtitlePreview.vue";

const notify = vi.hoisted(() => vi.fn());
vi.mock("@/composables/useMediaSubtitleUpdates", () => ({
  notifyMediaSubtitles: notify,
}));
const api = vi.hoisted(() => ({
  get: vi.fn(),
  put: vi.fn(),
  read: vi.fn(),
  write: vi.fn(),
}));
vi.mock("@/utils/request", () => ({ default: api }));
vi.mock("@/api/v1/resources", () => ({
  getAudio: api.read,
  getVideo: api.read,
  putAudio: api.write,
  putVideo: api.write,
}));
vi.mock("@/components/Dialog", () => ({
  Message: { success: vi.fn(), error: vi.fn() },
  MessageBox: { confirm: vi.fn() },
}));
const domain = reactive({ subtitleEnabled: true });
const user = reactive({
  userInfo: { userData: { username: "owner" } },
  isUserPermissionGreater: vi.fn(() => true),
});
vi.mock("@/store/modules/domain", () => ({ useDomainStore: () => domain }));
vi.mock("@/store/modules/user", () => ({ useUserStore: () => user }));

let app: App;
let host: HTMLElement;
beforeEach(() => {
  vi.clearAllMocks();
  domain.subtitleEnabled = true;
  user.isUserPermissionGreater.mockReturnValue(true);
  api.get.mockResolvedValue({
    data: { subtitle: { id: 19, name: "导览.srt" } },
  });
  api.put.mockResolvedValue({ data: { subtitle: null } });
  host = document.createElement("div");
  document.body.appendChild(host);
});
afterEach(() => {
  app.unmount();
  host.remove();
});

function mount(kind: "audio" | "video", owner = "owner") {
  const player = document.createElement(kind);
  const pause = vi.spyOn(player, "pause").mockImplementation(() => {});
  const resource = reactive({
    id: 12,
    type: kind,
    author: { username: owner },
    hasSubtitle: true,
    info: JSON.stringify({
      length: 9,
      size: { x: 640, y: 360 },
      subtitles: [{ start: 0, end: 3, text: "入口", translation: "Entrance" }],
    }),
  } as ResourceInfo);
  api.read.mockImplementation(async () => ({ data: { ...resource } }));
  const saved = vi.fn((id: number, patch: Pick<ResourceInfo, "info">) => {
    if (resource.id === id) Object.assign(resource, patch);
  });
  const preview = ref<InstanceType<typeof InlineSubtitlePreview> | null>(null);
  app = createApp({
    render: () => [
      h(MediaSubtitleBinding, {
        resource,
        player,
        onSaved: saved,
        onEdit: () => preview.value?.clearForEdit(),
      }),
      h(InlineSubtitlePreview, { ref: preview, resource, player }),
    ],
  });
  app.component("ElButton", { template: "<button><slot /></button>" });
  app.component("ElDialog", {
    template: "<section><slot /><slot name='footer' /></section>",
  });
  app.directive("loading", () => {});
  app.mount(host);
  return { resource, player, pause, saved };
}
const findButton = (label: string) =>
  Array.from(host.querySelectorAll("button")).find(
    (button) => button.textContent?.trim() === label
  )!;

describe.each(["audio", "video"] as const)(
  "%s inline and library subtitles",
  (kind) => {
    it("saves only media info, keeps the binding, then unbinds without editing cues", async () => {
      const { resource, player, pause, saved } = mount(kind);
      await vi.waitFor(() =>
        expect(host.textContent).toContain("已绑定 · 导览.srt")
      );
      findButton("编辑双语字幕").click();
      expect(pause).toHaveBeenCalledOnce();
      await vi.waitFor(() =>
        expect(host.querySelectorAll("textarea")).toHaveLength(2)
      );
      const translation = host.querySelectorAll("textarea")[1];
      translation.value = "Entry";
      translation.dispatchEvent(new Event("input"));
      await nextTick();
      expect(notify).not.toHaveBeenCalled();
      findButton("保存字幕").click();
      await vi.waitFor(() => expect(saved).toHaveBeenCalledOnce());
      expect(api.write).toHaveBeenCalledWith("12", { info: resource.info });
      expect(saved).toHaveBeenCalledWith(12, { info: resource.info });
      expect(notify).toHaveBeenCalledOnce();
      expect(notify).toHaveBeenCalledWith(resource);
      expect(resource.hasSubtitle).toBe(true);
      expect(api.put).not.toHaveBeenCalled();
      expect(host.textContent).toContain("已绑定 · 导览.srt");
      findButton("关闭").click();
      await nextTick();
      findButton("解除绑定").click();
      await vi.waitFor(() => expect(host.textContent).toContain("未绑定字幕"));
      expect(api.put).toHaveBeenCalledWith(
        "/v1/resources/12/subtitle",
        { subtitleResourceId: null, previousSubtitleResourceId: 19 },
        expect.anything()
      );
      expect(api.write).toHaveBeenCalledOnce();
      expect(notify).toHaveBeenCalledTimes(2);
      player.currentTime = 1;
      player.dispatchEvent(new Event("seeking"));
      await nextTick();
      expect(host.querySelector(".inline-caption")?.textContent).toBe(
        "入口Entry"
      );
      expect(JSON.parse(resource.info)).toMatchObject({
        length: 9,
        size: { x: 640, y: 360 },
      });
    });
    it("keeps inline editing independent of the library switch and restricts both controls to the owner and admin", async () => {
      domain.subtitleEnabled = false;
      const { resource } = mount(kind, "other");
      expect(findButton("编辑双语字幕")).toBeUndefined();
      resource.author!.username = "owner";
      await nextTick();
      expect(findButton("编辑双语字幕")).toBeDefined();
      expect(api.get).not.toHaveBeenCalled();
      user.isUserPermissionGreater.mockReturnValue(false);
      resource.author!.username = "other";
      await nextTick();
      resource.author!.username = "owner";
      domain.subtitleEnabled = true;
      await nextTick();
      expect(findButton("编辑双语字幕")).toBeUndefined();
      expect(api.get).not.toHaveBeenCalled();
    });
  }
);

it("keeps a paused video caption until edit, then ignores the queued timeupdate until playback or seeking", async () => {
  const { player } = mount("video");
  const caption = () => host.querySelector(".inline-caption p");
  await nextTick();
  player.currentTime = 1;
  player.dispatchEvent(new Event("timeupdate"));
  player.dispatchEvent(new Event("pause"));
  await nextTick();
  expect(caption()?.textContent).toBe("入口Entrance");
  findButton("编辑双语字幕").click();
  player.dispatchEvent(new Event("timeupdate"));
  await vi.waitFor(() => expect(caption()).toBeNull());
  await vi.waitFor(() => expect(findButton("关闭")).toBeDefined());
  findButton("关闭").click();
  await nextTick();
  expect(caption()).toBeNull();
  player.dispatchEvent(new Event("play"));
  await vi.waitFor(() => expect(caption()?.textContent).toBe("入口Entrance"));
});

it("lets keyboard users scroll a long audio cue and resets the viewport for the next cue", async () => {
  const { player, resource } = mount("audio");
  resource.info = JSON.stringify({
    subtitles: [
      { start: 0, end: 3, text: "长字幕".repeat(75) },
      { start: 3, end: 6, text: "下一条" },
    ],
  });
  await nextTick();
  const caption = () =>
    host.querySelector<HTMLElement>(".inline-caption.audio p")!;
  player.currentTime = 1;
  player.dispatchEvent(new Event("timeupdate"));
  await nextTick();
  expect(caption().tabIndex).toBe(0);
  caption().scrollTop = 20;
  player.currentTime = 2;
  player.dispatchEvent(new Event("timeupdate"));
  await nextTick();
  expect(caption().scrollTop).toBe(20);
  player.currentTime = 4;
  player.dispatchEvent(new Event("timeupdate"));
  await vi.waitFor(() => expect(caption()?.textContent).toBe("下一条"));
  expect(caption().scrollTop).toBe(0);
});
