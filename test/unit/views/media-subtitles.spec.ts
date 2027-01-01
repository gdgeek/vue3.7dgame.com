import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, reactive, type App } from "vue";
import type { ResourceInfo } from "@/api/v1/resources/model";
import MediaSubtitleBinding from "@/views/subtitle/MediaSubtitleBinding.vue";
import InlineSubtitlePreview from "@/components/subtitles/InlineSubtitlePreview.vue";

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
  app = createApp({
    render: () => [
      h(MediaSubtitleBinding, { resource, player, onSaved: saved }),
      h(InlineSubtitlePreview, { resource, player }),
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
      findButton("保存字幕").click();
      await vi.waitFor(() => expect(saved).toHaveBeenCalledOnce());
      expect(api.write).toHaveBeenCalledWith("12", { info: resource.info });
      expect(saved).toHaveBeenCalledWith(12, { info: resource.info });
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
