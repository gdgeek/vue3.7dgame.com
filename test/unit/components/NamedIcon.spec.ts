import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, ref, type Component } from "vue";
import {
  Grid,
  House,
  Key,
  StarFilled,
  UploadFilled,
  VideoCamera,
} from "@element-plus/icons-vue";
import NamedIcon from "@/components/NamedIcon.vue";

const cleanup: Array<() => void> = [];

afterEach(() => {
  for (const unmount of cleanup.splice(0)) unmount();
});

function renderIcon(value?: string) {
  const name = ref(value);
  const host = document.createElement("div");
  const unexpected = vi.fn(() => h("span", "unexpected component"));
  const app = createApp(() => h(NamedIcon, { name: name.value }));
  app.component("LocalAction", unexpected);
  app.mount(host);
  cleanup.push(() => app.unmount());
  return { host, name, unexpected };
}

function expectSvg(host: HTMLElement, expected: Component) {
  const reference = document.createElement("div");
  const app = createApp(expected);
  app.mount(reference);
  try {
    const icon = host.querySelector("svg");
    expect(icon).not.toBeNull();
    expect(icon?.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(icon?.innerHTML).toBe(reference.querySelector("svg")?.innerHTML);
    expect(host.querySelectorAll("svg")).toHaveLength(1);
  } finally {
    app.unmount();
  }
}

describe("NamedIcon", () => {
  it.each([
    ["Key", Key],
    ["house", House],
    ["el-icon-StarFilled", StarFilled],
    ["el-icon-uploadFilled", UploadFilled],
    ["el-icon-video-camera", VideoCamera],
  ] as const)("renders the matching Element Plus icon for %s", (name, icon) => {
    expectSvg(renderIcon(name).host, icon);
  });

  it.each([
    undefined,
    "",
    "el-icon-",
    "__proto__",
    "constructor",
    "iframe",
    "LocalAction",
    "not-an-icon",
  ])(
    "uses Grid without resolving a tag or application component for %s",
    (value) => {
      const { host, unexpected } = renderIcon(value);
      expectSvg(host, Grid);
      expect(unexpected).not.toHaveBeenCalled();
      expect(host.querySelector("iframe")).toBeNull();
    }
  );

  it("reacts to a changed menu configuration without keeping the previous icon", async () => {
    const { host, name } = renderIcon("Key");
    expectSvg(host, Key);
    name.value = "el-icon-video-camera";
    await nextTick();
    expectSvg(host, VideoCamera);
    name.value = undefined;
    await nextTick();
    expectSvg(host, Grid);
  });
});
