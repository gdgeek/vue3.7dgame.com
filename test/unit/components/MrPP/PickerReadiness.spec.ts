import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, nextTick } from "vue";
import ResourceDialog from "@/components/MrPP/ResourceDialog.vue";
import MetaDialog from "@/components/MrPP/MetaDialog.vue";
import { getItemCoverUrl } from "@/utils/itemCover";

const api = vi.hoisted(() => ({ list: vi.fn(), detail: vi.fn() }));
vi.mock("@/api/v1/resources", () => ({
  getResources: api.list,
  getAudio: api.detail,
  getPicture: api.detail,
  getParticle: api.detail,
  getPolygen: api.detail,
  getVideo: api.detail,
  getVoxel: api.detail,
}));
vi.mock("@/api/v1/meta", () => ({
  getMeta: api.detail,
  getMetas: api.list,
  postMeta: vi.fn(),
}));
vi.mock("@/assets/js/helper", () => ({ printVector2: vi.fn() }));
vi.mock("@/utils/helper", () => ({ toHttps: (url: string) => url }));
vi.mock("@/utils/utilityFunctions", () => ({
  convertToLocalTime: String,
  formatFileSize: String,
  getResourceFormat: String,
  getVideoCover: String,
}));
vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/components/Meta/SignalInfoPanel.vue", () => ({
  default: { template: "<i />" },
}));
vi.mock("@/components/StandardPage", async () => ({
  ViewContainer: (await import("@/components/StandardPage/ViewContainer.vue"))
    .default,
  PageActionBar: {
    template: `<div><button class="list-mode" @click="$emit('view-change','list')"></button><slot name="actions"/></div>`,
  },
  DetailPanel: {
    props: ["modelValue", "name", "loading"],
    template: `<section v-if="modelValue" class="detail" :aria-busy="loading">
      <button class="close-detail" @click="$emit('update:modelValue',false);$emit('close')"></button>
      <span v-if="!loading">{{ name }}</span><slot name="preview" /></section>`,
  },
  PagePagination: {
    props: ["totalPages"],
    template: "<span class='pages'>{{totalPages}}</span>",
  },
  StandardCard: { template: "<i />" },
}));

const cleanup: (() => void)[] = [];
beforeEach(() => {
  api.list.mockReset();
  api.detail.mockReset();
});
afterEach(() => {
  cleanup.splice(0).forEach((fn) => fn());
});

function mount(kind: "resource" | "meta", options = {}) {
  const root = document.createElement("div");
  const onSelected = vi.fn();
  const app = createApp(kind === "resource" ? ResourceDialog : MetaDialog, {
    ...options,
    onSelected,
  });
  app.config.globalProperties.$t = (key: string) => key;
  app.directive("loading", {});
  app.component("ElDialog", {
    props: { modelValue: Boolean },
    template: `<section v-if="modelValue" class="picker"><slot name="header"/><slot/><slot name="footer"/>
      <button class="exit" @click="$emit('close')"></button>
    </section>`,
  });
  app.component("ElButton", { template: "<button><slot/></button>" });
  app.component("ElCard", { template: "<div><slot/></div>" });
  app.component("ElEmpty", {
    props: { description: String },
    template: "<div>{{ description }}</div>",
  });
  for (const name of ["ElCheckbox", "FontAwesomeIcon"])
    app.component(name, { template: "<i/>" });
  const vm = app.mount(root) as unknown as {
    open: (
      value?: unknown,
      id?: number | null,
      type?: string,
      mode?: string
    ) => Promise<void>;
  };
  cleanup.push(() => app.unmount());
  const click = async (selector: string) => {
    root.querySelector<HTMLElement>(selector)!.click();
    await nextTick();
  };
  return { root, open: vm.open, click, onSelected };
}

const entries = [
  { id: 1, name: "First", type: "picture" },
  { id: 2, name: "Second", type: "picture" },
];

describe.each(["resource", "meta"] as const)("%s picker", (kind) => {
  it("shows the selected layout while opening, offers retry on failure and settles empty results", async () => {
    const page = Promise.withResolvers<never>();
    api.list
      .mockReturnValueOnce(page.promise)
      .mockResolvedValueOnce({ data: [], headers: {} });
    const { root, open, click } = mount(kind);
    const pending = open();
    await nextTick();
    expect(root.querySelector(".placeholder-card")).not.toBeNull();
    await click(".list-mode");
    expect(root.querySelector(".placeholder-row")).not.toBeNull();
    page.reject(new Error("offline"));
    await pending;
    await nextTick();
    expect(root.querySelector('[role="alert"]')?.textContent).toContain(
      "tools.listFailed"
    );
    await click(".empty-action");
    await vi.waitFor(() => expect(root.textContent).toContain("common.noData"));
    expect(root.querySelector(".workspace-skeleton")).toBeNull();
    expect(root.querySelector('[role="alert"]')).toBeNull();
    expect(api.list).toHaveBeenCalledTimes(2);
  });

  it("keeps a new detail pending when the closed item's response arrives late", async () => {
    api.list.mockResolvedValue({ data: entries, headers: {} });
    const old = Promise.withResolvers<unknown>();
    const fresh = Promise.withResolvers<unknown>();
    api.detail
      .mockReturnValueOnce(old.promise)
      .mockReturnValueOnce(fresh.promise);
    const { root, open, click } = mount(kind);
    await open();
    await click(".list-mode");
    await click(".list-row");
    await click(".close-detail");
    expect(api.detail.mock.calls[0][2].aborted).toBe(true);
    await click(".list-row:nth-child(2)");
    old.resolve({ data: { id: 1, name: "Old result" } });
    await old.promise;
    await nextTick();
    expect(root.querySelector(".detail")?.getAttribute("aria-busy")).toBe(
      "true"
    );
    fresh.resolve({ data: { id: 2, name: "New result" } });
    await vi.waitFor(() =>
      expect(root.querySelector(".detail")?.textContent).toBe("New result")
    );
  });
});

it("keeps the audio picker’s generated and uploaded covers in the detail preview", async () => {
  const audio = [
    { id: 1, type: "audio", name: "First", image: null },
    { id: 2, type: "audio", name: "Second", image: { url: "/cover.png" } },
  ];
  api.list.mockResolvedValue({ data: audio, headers: {} });
  api.detail.mockImplementation(async (id) => ({ data: audio[id - 1] }));
  const { root, open, click } = mount("resource");
  await open(null, null, "audio");
  await click(".list-mode");
  const expected = [getItemCoverUrl(audio[0], "audio"), "/cover.png"];
  for (const [index, src] of expected.entries()) {
    const thumb = `.list-row:nth-child(${index + 1}) .item-thumb`;
    expect(root.querySelector(`${thumb} img`)?.getAttribute("src")).toBe(src);
    await click(thumb);
    await vi.waitFor(() =>
      expect(root.querySelector(".audio-cover img")?.getAttribute("src")).toBe(
        src
      )
    );
    await click(".close-detail");
  }
});

it("does not insert a pending entity into a reopened picker session", async () => {
  api.list.mockResolvedValue({ data: entries });
  const old = Promise.withResolvers<unknown>();
  const entity = {
    id: 2,
    title: "Complete",
    data: {},
    resources: [],
    events: {},
  };
  api.detail
    .mockReturnValueOnce(old.promise)
    .mockResolvedValueOnce({ data: entity });
  const { open, root, click, onSelected } = mount("meta");
  await open();
  await click(".list-mode");
  await click(".list-row:first-child .list-actions button:last-child");
  await click(".exit");
  expect(root.querySelector(".picker")).toBeNull();
  await open();
  old.resolve({ data: { ...entity, id: 1 } });
  await old.promise;
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(onSelected).not.toHaveBeenCalled();
  expect(root.querySelector(".picker")).not.toBeNull();
  await click(".list-row:last-child .list-actions button:last-child");
  await vi.waitFor(() => expect(onSelected).toHaveBeenCalledOnce());
  expect(onSelected).toHaveBeenCalledWith({
    data: entity,
    title: entity.title,
  });
  expect(root.querySelector(".picker")).toBeNull();
});

it("respects a custom resource provider, pagination and replacement after reopening", async () => {
  const old = Promise.withResolvers<unknown>();
  const item = { ...entries[1], enabled: true, context: entries[1] };
  const onGetDatas = vi
    .fn()
    .mockReturnValueOnce(old.promise)
    .mockResolvedValueOnce({
      items: [item],
      pagination: { current: 1, size: 24, count: 4, total: 95 },
    });
  const { root, open, click, onSelected } = mount("resource", { onGetDatas });
  const earlier = open(null, null, "polygen");
  await nextTick();
  await click(".exit");
  await open(null, null, "picture", "replace");
  await click(".list-mode");
  old.resolve({ items: [], pagination: { current: 1, count: 1 } });
  await earlier;
  await nextTick();
  expect(root.querySelector(".pages")?.textContent).toBe("4");
  expect(root.querySelector(".item-name")?.textContent).toBe("Second");
  await click(".list-actions button");
  expect(onSelected).toHaveBeenCalledWith(item, true);
});
