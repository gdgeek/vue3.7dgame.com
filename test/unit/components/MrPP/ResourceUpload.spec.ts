import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, defineComponent, h } from "vue";
import MrPPUploadDialog from "@/components/MrPP/MrPPUploadDialog/index.vue";

const mocks = vi.hoisted(() => ({
  fileOpen: vi.fn(),
  fileUpload: vi.fn(),
  postFile: vi.fn(),
  showError: vi.fn(),
}));

vi.mock("@/api/v1/files", () => ({ postFile: mocks.postFile }));
vi.mock("@/store/modules/config", () => ({
  useFileStore: () => ({
    store: {
      fileOpen: mocks.fileOpen,
      fileMD5: async () => "voxel-hash",
      publicHandler: async () => ({}),
      fileHas: async () => false,
      fileUpload: mocks.fileUpload,
      fileUrl: () => "https://media.example/model.vox",
    },
  }),
}));
vi.mock("@/utils/logger", () => ({ logger: { error: vi.fn() } }));
vi.mock("element-plus", () => ({ ElMessage: { error: mocks.showError } }));
vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));

let unmount: (() => void) | undefined;

function buildVoxFile(name: string, empty = false) {
  const voxels = empty ? [] : [0, 1, 2, 1, 2, 4, 6, 1];
  const buffer = new ArrayBuffer(8 + 12 + 12 + 12 + 12 + 4 + voxels.length);
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const tag = (offset: number, value: string) => {
    bytes.set(
      [...value].map((character) => character.charCodeAt(0)),
      offset
    );
  };
  tag(0, "VOX ");
  view.setUint32(4, 150, true);
  tag(8, "MAIN");
  view.setUint32(16, buffer.byteLength - 20, true);
  tag(20, "SIZE");
  view.setUint32(24, 12, true);
  view.setUint32(32, 4, true);
  view.setUint32(36, 6, true);
  view.setUint32(40, 8, true);
  tag(44, "XYZI");
  view.setUint32(48, 4 + voxels.length, true);
  view.setUint32(56, voxels.length / 4, true);
  bytes.set(voxels, 60);

  return Object.assign(new File([buffer], name), {
    extension: "vox",
    arrayBuffer: async () => buffer,
  });
}

function selectFiles(files: File[], dir = "voxel", fileType = ".vox") {
  mocks.fileOpen.mockResolvedValue(files);
  const save = vi.fn(
    (_name: string, _id: number, _count: number, done: (id: number) => void) =>
      done(8)
  );
  const target = document.createElement("div");
  const app = createApp(MrPPUploadDialog, {
    dir,
    fileType,
    modelValue: true,
    onSaveResource: save,
  });
  app.config.globalProperties.$t = (key: string) => key;
  const wrapper = defineComponent({
    setup:
      (_, { slots }) =>
      () =>
        h("div", slots.default?.()),
  });
  for (const name of [
    "Dialog",
    "Card",
    "Progress",
    "Tooltip",
    "Scrollbar",
    "Icon",
    "Divider",
    "Select",
    "Option",
  ]) {
    app.component(`El${name}`, wrapper);
  }
  app.component(
    "ElButton",
    defineComponent({
      setup:
        (_, { slots }) =>
        () =>
          h("button", slots.default?.()),
    })
  );
  app.mount(target);
  unmount = () => app.unmount();
  target.querySelector("button")!.click();
  return save;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.postFile.mockResolvedValue({ data: { id: 7 } });
});

afterEach(() => {
  unmount?.();
  vi.unstubAllGlobals();
});

describe("VOX uploads", () => {
  it("passes actual occupied bounds and count to resource registration", async () => {
    const save = selectFiles([buildVoxFile("model.vox")]);

    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
    const [filename, fileId, count, , , info] = save.mock.calls[0] as unknown[];
    expect([filename, fileId, count]).toEqual(["model.vox", 7, 1]);
    expect(info).toEqual(expect.any(String));
    expect(JSON.parse(info as string)).toEqual({
      count: 2,
      size: { x: 3, y: 5, z: 4 },
      center: { x: -0.5, y: 0.5, z: 0 },
    });
  });

  it("skips an empty VOX and still uploads a valid selection", async () => {
    const save = selectFiles([
      buildVoxFile("empty.vox", true),
      buildVoxFile("model.vox"),
    ]);

    await vi.waitFor(() => expect(save).toHaveBeenCalled());
    expect(mocks.showError).toHaveBeenCalledOnce();
    expect(mocks.fileUpload).toHaveBeenCalledOnce();
    expect(save).toHaveBeenCalledOnce();
    expect(save.mock.calls[0][0]).toBe("model.vox");
  });
});

it("initializes an accepted picture when the browser supplies no MIME type", async () => {
  const browserUrl = URL;
  vi.stubGlobal(
    "URL",
    class extends browserUrl {
      static createObjectURL = () => "blob:picture";
      static revokeObjectURL = () => {};
    }
  );
  vi.stubGlobal(
    "Image",
    class {
      naturalWidth = 320;
      naturalHeight = 180;
      onload?: () => void;
      set src(_url: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
  );
  const file = Object.assign(new File(["picture data"], "picture.png"), {
    extension: "png",
  });
  const save = selectFiles([file], "picture", ".png");

  await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
  const info = (save.mock.calls[0] as unknown[])[5];
  expect(info).toBe('{"size":{"x":320,"y":180}}');
});
