import { afterEach, expect, it, vi } from "vitest";
import { createApp, defineComponent, h, onMounted } from "vue";
import VoxelView from "@/views/voxel/view.vue";

const mocks = vi.hoisted(() => ({
  postFile: vi.fn(),
  putVoxel: vi.fn(),
  getVoxel: vi.fn(),
  screenshot: vi.fn(),
}));

const info = {
  count: 2,
  size: { x: 3, y: 5, z: 4 },
  center: { x: -0.5, y: 0.5, z: 0 },
};

vi.mock("vue-router", () => ({
  useRoute: () => ({ query: { id: "42" } }),
  useRouter: () => ({}),
}));
vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/api/v1/files", () => ({ postFile: mocks.postFile }));
vi.mock("@/api/v1/meta-verse", () => ({ createVerseFromResource: vi.fn() }));
vi.mock("@/api/v1/resources/index", () => ({
  getVoxel: mocks.getVoxel,
  putVoxel: mocks.putVoxel,
  deleteVoxel: vi.fn(),
}));
vi.mock("@/store/modules/config", () => ({
  useFileStore: () => ({
    store: {
      fileMD5: async () => "thumbnail-hash",
      publicHandler: async () => ({}),
      fileHas: async () => true,
      fileUrl: () => "https://media.example/thumbnail.jpg",
    },
  }),
}));
vi.mock("@/components/Voxel.vue", () => ({
  default: defineComponent({
    emits: ["loaded"],
    setup(_, { emit, expose }) {
      expose({ screenshot: mocks.screenshot });
      onMounted(() => emit("loaded", info));
      return () => null;
    },
  }),
}));
vi.mock("@/components/MrPP/MrppInfo/index.vue", () => ({
  default: { render: () => null },
}));

let unmount: (() => void) | undefined;

afterEach(() => unmount?.());

it("generates a missing preview thumbnail for a voxel with complete upload metadata", async () => {
  mocks.getVoxel.mockResolvedValue({
    data: {
      id: 42,
      name: "model.vox",
      info: JSON.stringify(info),
      file: { url: "https://media.example/model.vox", size: 68 },
      author: { nickname: "Creator" },
      created_at: "2026-12-11T00:00:00Z",
    },
  });
  mocks.postFile.mockResolvedValue({ data: { id: 7 } });
  mocks.putVoxel.mockResolvedValue({
    data: { image_id: 7, info: JSON.stringify(info) },
  });
  mocks.screenshot.mockResolvedValue(new Blob(["screenshot"]));

  const app = createApp(VoxelView);
  app.config.globalProperties.$t = (key: string) => key;
  const wrapper = defineComponent({
    setup:
      (_, { slots }) =>
      () =>
        h("div", slots.default?.()),
  });
  for (const name of ["Row", "Col", "Card", "Progress"]) {
    app.component(`El${name}`, wrapper);
  }
  app.directive("loading", {});
  app.mount(document.createElement("div"));
  unmount = () => app.unmount();

  await vi.waitFor(() =>
    expect(mocks.putVoxel).toHaveBeenCalledWith(42, {
      image_id: 7,
      info: JSON.stringify(info),
    })
  );
});
