import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, ref, type App } from "vue";
import StandardUploadDialog from "@/components/StandardPage/StandardUploadDialog.vue";
import {
  useResourceUpload,
  type LibraryKind,
} from "@/composables/useResourceUpload";

const mocks = vi.hoisted(() => ({
  fileOpen: vi.fn(),
  error: vi.fn(),
  create: vi.fn(),
  upload: vi.fn(),
}));
const admin = ref(true);
vi.mock("@/store/modules/user", () => ({
  useUserStore: () => ({
    isUserPermissionGreater: (role: string) => role === "admin" && admin.value,
  }),
}));
vi.mock("@/store/modules/config", () => ({
  useFileStore: () => ({ store: { fileOpen: mocks.fileOpen } }),
}));
vi.mock("@/components/Dialog", () => ({
  Message: { error: mocks.error, success: vi.fn() },
}));
vi.mock("@/api/v1/files", () => ({
  postFile: async () => ({ data: { id: 31 } }),
}));
vi.mock("@/services/resource-upload", () => ({
  uploadResourceFile: mocks.upload,
}));
vi.mock("@/composables/useWebMcpUploadIntent", () => ({
  useWebMcpUploadIntent: () => (create: () => unknown) => create(),
}));
vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));

const text = "1\n00:00:00,000 --> 00:00:02,000\n你好";
const audio = new File(["audio"], "one.mp3", { type: "audio/mpeg" });
const video = new File(["video"], "one.mp4", { type: "video/mp4" });
const open = ref(true);
let app: App;
let target: HTMLElement;

beforeEach(() => {
  vi.resetAllMocks();
  open.value = true;
  admin.value = true;
  mocks.create.mockResolvedValue({ data: { id: 32 } });
  mocks.upload.mockImplementation(async (f: File) => ({
    data: { filename: f.name },
  }));
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL() {
        return "blob:preview";
      }
      static revokeObjectURL() {}
    }
  );
  vi.spyOn(HTMLMediaElement.prototype, "src", "set").mockImplementation(
    function (this: HTMLMediaElement) {
      queueMicrotask(() => this.dispatchEvent(new Event("loadedmetadata")));
    }
  );
  vi.spyOn(HTMLMediaElement.prototype, "duration", "get").mockReturnValue(10);
  vi.spyOn(HTMLVideoElement.prototype, "videoWidth", "get").mockReturnValue(
    1280
  );
  vi.spyOn(HTMLVideoElement.prototype, "videoHeight", "get").mockReturnValue(
    720
  );
});
afterEach(() => {
  app.unmount();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function mount(dir: LibraryKind = "audio") {
  target = document.createElement("div");
  app = createApp({
    setup() {
      const { saveResource } = useResourceUpload(
        dir,
        mocks.create,
        async () => {}
      );
      return () =>
        h(StandardUploadDialog, {
          dir,
          fileType: dir === "video" ? "video/mp4" : ".mp3,.wav",
          modelValue: open.value,
          onSaveResource: saveResource,
        });
    },
  });
  app.component("ElDialog", {
    props: { modelValue: Boolean },
    emits: ["closed"],
    watch: {
      modelValue(open: boolean) {
        if (!open) this.$emit("closed");
      },
    },
    template: "<div><slot /></div>",
  });
  app.component("ElButton", { template: "<button><slot /></button>" });
  app.component("ElProgress", { template: "<progress />" });
  app.component("FontAwesomeIcon", { template: "<span />" });
  app.mount(target);
  await nextTick();
}

function button(label: string) {
  return Array.from(target.querySelectorAll("button")).find(
    (item) => item.textContent?.trim() === label
  );
}

async function select(
  source: string | Promise<string> | null = text,
  label = "选择字幕文件",
  size = 42
) {
  const file = target.querySelector("input")!;
  const click = vi.spyOn(file, "click").mockImplementation(() => {});
  button(label)!.click();
  expect(click).toHaveBeenCalledOnce();
  click.mockRestore();
  Object.defineProperty(file, "value", {
    configurable: true,
    writable: true,
    value: source === null ? "" : "subtitles.srt",
  });
  Object.defineProperty(file, "files", {
    configurable: true,
    value: source === null ? [] : [{ size, text: async () => source }],
  });
  file.dispatchEvent(new Event("change"));
  expect(file.value).toBe("");
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function drop(...files: File[]) {
  const event = new Event("drop");
  Object.defineProperty(event, "dataTransfer", { value: { files } });
  target.querySelector(".upload-area")!.dispatchEvent(event);
}

describe("media subtitle import with the standard resource uploader", () => {
  it.each(["audio", "video"] as const)(
    "keeps %s metadata and image IDs with bilingual cues",
    async (dir) => {
      await mount(dir);
      await select();
      await select("WEBVTT\n\n00:00.000 --> 00:02.000\nHello", "导入译文");
      const file = dir === "video" ? video : audio;
      mocks.fileOpen.mockResolvedValue([file]);
      target.querySelector<HTMLElement>(".browse-btn")!.click();
      expect(mocks.fileOpen).toHaveBeenCalledWith(
        dir === "video" ? "video/mp4" : ".mp3,.wav",
        false
      );
      await vi.waitFor(() => expect(mocks.create).toHaveBeenCalledOnce());
      const data = mocks.create.mock.calls[0][0];
      expect(data).toMatchObject({ file_id: 31, name: file.name });
      expect(data.image_id).toBe(dir === "video" ? 31 : undefined);
      expect(JSON.parse(data.info)).toEqual({
        size: dir === "video" ? { x: 1280, y: 720 } : { x: 800, y: 800 },
        length: 10,
        subtitles: [{ start: 0, end: 2, text: "你好", translation: "Hello" }],
      });
      expect(target.textContent).not.toContain("已导入");
    }
  );

  it.each(["audio", "video"] as const)(
    "preserves both %s tracks if a replacement is invalid or cancelled",
    async (dir) => {
      await mount(dir);
      await select();
      await select(text.replace("你好", "Hello"), "导入译文");
      expect(target.textContent).toContain("替换当前原文并移除译文");
      await select(null, "重选原字幕");
      expect(mocks.error).not.toHaveBeenCalled();
      await select("invalid", "重选原字幕");
      expect(mocks.error).toHaveBeenCalledOnce();
      expect(target.textContent).toContain("含译文");
      drop(dir === "video" ? video : audio);
      await vi.waitFor(() => expect(mocks.create).toHaveBeenCalledOnce());
      expect(JSON.parse(mocks.create.mock.calls[0][0].info).subtitles).toEqual([
        { start: 0, end: 2, text: "你好", translation: "Hello" },
      ]);
    }
  );

  it("replaces the whole group only after reading and allows a new translation", async () => {
    await mount();
    await select();
    await select(text.replace("你好", "Hello"), "导入译文");
    let complete!: (value: string) => void;
    await select(
      new Promise<string>((resolve) => {
        complete = resolve;
      }),
      "重选原字幕"
    );
    expect(target.textContent).toContain("含译文");
    drop(audio);
    expect(mocks.upload).not.toHaveBeenCalled();
    complete(text.replace("你好", "再见"));
    await vi.waitFor(() => expect(button("导入译文")).toBeDefined());
    expect(target.textContent).not.toContain("含译文");
    await select(text.replace("你好", "Bye"), "导入译文");
    drop(audio);
    await vi.waitFor(() => expect(mocks.create).toHaveBeenCalledOnce());
    expect(JSON.parse(mocks.create.mock.calls[0][0].info).subtitles).toEqual([
      { start: 0, end: 2, text: "再见", translation: "Bye" },
    ]);
  });

  it("can reselect the same original before adding a translation", async () => {
    await mount();
    await select();
    await select(text, "重选原字幕");
    expect(button("导入译文")).toBeDefined();
    expect(button("移除字幕")).toBeDefined();
    expect(mocks.error).not.toHaveBeenCalled();
  });

  it("accepts the same MP3 again in a fresh audio picker", async () => {
    await mount();
    const { fileOpen } = await import("@/assets/js/file/base");
    mocks.fileOpen.mockImplementation(fileOpen);
    const pickers: HTMLInputElement[] = [];
    vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(function (
      this: HTMLInputElement
    ) {
      pickers.push(this);
      Object.defineProperty(this, "files", { value: [audio] });
      this.dispatchEvent(new Event("change"));
    });
    for (const count of [1, 2]) {
      button("浏览文件")!.click();
      await vi.waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(count));
      open.value = false;
      await nextTick();
      open.value = true;
      await nextTick();
    }
    expect(pickers[0].accept).toBe(".mp3,.wav");
    expect(pickers[0]).not.toBe(pickers[1]);
  });

  it("keeps non-media and non-admin uploads unchanged", async () => {
    await mount("picture");
    expect(target.querySelector("input")).toBeNull();
    app.unmount();
    admin.value = false;
    await mount();
    expect(target.querySelector("input")).toBeNull();
    drop(audio, audio);
    await vi.waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(2));
    expect(JSON.parse(mocks.create.mock.calls[0][0].info)).not.toHaveProperty(
      "subtitles"
    );
  });

  it("rejects a wrong media type and multiple files, then allows unbound batch uploads", async () => {
    await mount();
    await select('{"data":[{"time":0,"text":"你好"}]}');
    drop(video);
    drop(audio, audio);
    expect(mocks.error).toHaveBeenCalledTimes(2);
    expect(mocks.upload).not.toHaveBeenCalled();
    button("移除字幕")!.click();
    await nextTick();
    drop(audio, audio);
    await vi.waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(2));
    expect(JSON.parse(mocks.create.mock.calls[0][0].info)).not.toHaveProperty(
      "subtitles"
    );
  });

  it("blocks media while reading and discards a late result from a closed dialog", async () => {
    await mount();
    let complete!: (value: string) => void;
    await select(
      new Promise<string>((resolve) => {
        complete = resolve;
      })
    );
    drop(audio);
    expect(mocks.upload).not.toHaveBeenCalled();
    open.value = false;
    await nextTick();
    open.value = true;
    await nextTick();
    await select(text.replace("你好", "新字幕"));
    complete(text);
    drop(audio);
    await vi.waitFor(() => expect(mocks.create).toHaveBeenCalledOnce());
    expect(
      JSON.parse(mocks.create.mock.calls[0][0].info).subtitles[0].text
    ).toBe("新字幕");
  });

  it("keeps a late save callback from clearing the next batch", async () => {
    await mount();
    let finish!: (data: { data: { id: number } }) => void;
    mocks.create.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    await select();
    drop(audio);
    await vi.waitFor(() => expect(mocks.create).toHaveBeenCalledOnce());
    open.value = false;
    await nextTick();
    open.value = true;
    await nextTick();
    expect(target.textContent).toContain("内嵌双语字幕（可选）");
    await select(text.replace("你好", "新字幕"));
    finish({ data: { id: 42 } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(target.textContent).toContain("已导入 1 条字幕");
    drop(audio);
    await vi.waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(2));
    expect(
      JSON.parse(mocks.create.mock.calls[1][0].info).subtitles[0].text
    ).toBe("新字幕");
  });

  it("rejects oversized files and mismatched translations without losing the original", async () => {
    await mount();
    await select(text, "选择字幕文件", 512 * 1024 + 1);
    expect(mocks.error).toHaveBeenCalledWith(expect.stringContaining("512 KB"));
    await select();
    await select(text.replace("02,000", "03,000"), "导入译文");
    expect(mocks.error).toHaveBeenCalledWith(expect.stringContaining("不匹配"));
    drop(audio);
    await vi.waitFor(() => expect(mocks.create).toHaveBeenCalledOnce());
    expect(JSON.parse(mocks.create.mock.calls[0][0].info).subtitles).toEqual([
      { start: 0, end: 2, text: "你好" },
    ]);
  });
});
