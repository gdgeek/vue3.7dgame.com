import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, defineComponent, h } from "vue";
import ImageSelector from "@/components/MrPP/ImageSelector.vue";

const mocks = vi.hoisted(() => ({
  postFile: vi.fn(),
  postPicture: vi.fn(),
  getPicture: vi.fn(),
  upload: vi.fn(),
  message: vi.fn(),
}));

vi.mock("@/api/v1/files", () => ({ postFile: mocks.postFile }));
vi.mock("@/api/v1/resources/index", () => ({
  postPicture: mocks.postPicture,
  getPicture: mocks.getPicture,
}));
vi.mock("@/store/modules/config", () => ({
  useFileStore: () => ({
    store: {
      fileMD5: async () => "crop-hash",
      publicHandler: async () => ({}),
      fileHas: async () => false,
      fileUpload: mocks.upload,
      fileUrl: () => "https://media.example/cover.jpg",
    },
  }),
}));
vi.mock("@/utils/logger", () => ({ logger: { error: vi.fn() } }));
vi.mock("element-plus", () => ({ ElMessage: { error: mocks.message } }));
vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/components/Id2Image.vue", () => ({
  default: { render: () => null },
}));
vi.mock("@/components/MrPP/ResourceDialog.vue", () => ({
  default: { render: () => null },
}));
vi.mock("@/components/MrPP/MrPPUploadDialog/index.vue", () => ({
  default: { render: () => null },
}));
vi.mock("vue-cropper", () => ({
  VueCropper: {
    methods: {
      getCropBlob(callback: (blob: Blob) => void) {
        callback(new Blob(["cropped image"], { type: "image/jpeg" }));
      },
    },
    render: () => null,
  },
}));

const cleanups: Array<() => void> = [];

function confirmCrop() {
  const target = document.createElement("div");
  const app = createApp(ImageSelector, { enableCrop: true });
  app.config.globalProperties.$t = (key: string) => key;
  const wrapper = defineComponent({
    setup:
      (_, { slots }) =>
      () =>
        h("div", [slots.default?.(), slots.footer?.()]),
  });
  app.component("ElDialog", wrapper);
  app.component("ElIcon", wrapper);
  app.component("ElButtonGroup", wrapper);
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
  cleanups.push(() => app.unmount());
  const confirm = [...target.querySelectorAll("button")].find(
    (button) => button.textContent === "imageSelector.confirm"
  );
  expect(confirm).toBeDefined();
  confirm!.click();
}

function mockImageDecode(success: boolean) {
  vi.stubGlobal(
    "Image",
    class {
      naturalWidth = 360;
      naturalHeight = 240;
      onload?: () => void;
      onerror?: () => void;

      set src(_url: string) {
        queueMicrotask(() => (success ? this.onload?.() : this.onerror?.()));
      }
    }
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.postFile.mockResolvedValue({ data: { id: 7 } });
  mocks.postPicture.mockResolvedValue({ data: { id: 8 } });
  mocks.getPicture.mockResolvedValue({ data: { image_id: 7 } });
  const browserUrl = URL;
  vi.stubGlobal(
    "URL",
    class extends browserUrl {
      static createObjectURL = () => "blob:crop";
      static revokeObjectURL = () => {};
    }
  );
});

afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
  vi.unstubAllGlobals();
});

describe("cropped picture upload", () => {
  it("saves the real crop dimensions with the picture resource", async () => {
    mockImageDecode(true);
    confirmCrop();

    await vi.waitFor(() =>
      expect(mocks.postPicture).toHaveBeenCalledWith(
        expect.objectContaining({
          file_id: 7,
          info: '{"size":{"x":360,"y":240}}',
        })
      )
    );
  });

  it("reports a crop that cannot be decoded before uploading it", async () => {
    mockImageDecode(false);
    confirmCrop();

    await vi.waitFor(() => expect(mocks.message).toHaveBeenCalled());
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(mocks.postPicture).not.toHaveBeenCalled();
  });
});
