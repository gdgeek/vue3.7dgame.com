import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, ref } from "vue";
import PageFilter from "@/components/StandardPage/PageFilter.vue";

vi.mock("vue-i18n", () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));
vi.mock("@/components/ThemeIcon.vue", () => ({
  default: { template: "<span />" },
}));

const cleanups: Array<() => void> = [];
afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()));

function mountFilter() {
  const selected = ref<(string | number)[]>([1]);
  const onChange = vi.fn();
  const onUpdate = vi.fn();
  const el = document.createElement("div");
  document.body.appendChild(el);
  const app = createApp(() =>
    h(PageFilter, {
      label: "Format",
      modelValue: selected.value,
      options: [
        { value: 1, label: "Image" },
        { value: "video", label: "Video" },
      ],
      "onUpdate:modelValue": onUpdate,
      onChange,
    })
  );
  const hide = vi.fn();
  app.component("ElPopover", {
    emits: ["before-enter", "before-leave"],
    mounted() {
      this.$emit("before-enter");
    },
    methods: { hide },
    template: '<div><slot name="reference" /><slot /></div>',
  });
  app.component("ElScrollbar", { template: "<div><slot /></div>" });
  app.component("FontAwesomeIcon", { template: "<span />" });
  app.mount(el);
  cleanups.push(() => {
    app.unmount();
    el.remove();
  });
  const trigger = el.querySelector<HTMLButtonElement>("button.filter-trigger")!;
  const [image, video] =
    el.querySelectorAll<HTMLButtonElement>("button.filter-item");
  return { el, trigger, image, video, selected, onUpdate, onChange, hide };
}

describe("PageFilter", () => {
  it("moves Tab into teleported options and Escape back to the trigger", async () => {
    const { trigger, image, hide } = mountFilter();
    await nextTick();
    trigger.focus();
    const tab = new KeyboardEvent("keydown", {
      key: "Tab",
      bubbles: true,
      cancelable: true,
    });
    trigger.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(image);
    image.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
    );
    expect(hide).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(trigger);
  });

  it("keeps options focusable and reports checked values without mutating props", async () => {
    const { trigger, image, video, selected, onUpdate, onChange } =
      mountFilter();
    for (const button of [trigger, image, video]) {
      expect(button.type).toBe("button");
      expect(button.tabIndex).toBe(0);
      button.focus();
      expect(document.activeElement).toBe(button);
    }
    expect(trigger.textContent).toContain("Format (1)");
    expect(image.getAttribute("aria-pressed")).toBe("true");
    expect(video.getAttribute("aria-pressed")).toBe("false");
    video.click();
    await nextTick();
    expect(video.getAttribute("aria-pressed")).toBe("true");
    expect(trigger.textContent).toContain("Format (2)");
    image.click();
    await nextTick();
    expect(image.getAttribute("aria-pressed")).toBe("false");
    expect(selected.value).toEqual([1]);
    expect(onUpdate.mock.calls).toEqual([[[1, "video"]], [["video"]]]);
    expect(onChange.mock.calls).toEqual(onUpdate.mock.calls);
  });

  it("tracks external changes and clears all options from a single button", async () => {
    const { el, selected, trigger, image, video, onUpdate, onChange } =
      mountFilter();
    selected.value = ["video"];
    await nextTick();
    expect(image.getAttribute("aria-pressed")).toBe("false");
    expect(video.getAttribute("aria-pressed")).toBe("true");
    expect(onChange).not.toHaveBeenCalled();
    const clear = el.querySelector<HTMLButtonElement>("button.clear-btn")!;
    expect(clear.type).toBe("button");
    clear.click();
    await nextTick();
    expect(video.getAttribute("aria-pressed")).toBe("false");
    expect(el.querySelector(".clear-btn")).toBeNull();
    expect(trigger.textContent?.trim()).toBe("Format");
    expect(onChange.mock.calls).toEqual([[[]]]);
    expect(onUpdate.mock.calls).toEqual([[[]]]);
  });
});
