import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, KeepAlive, nextTick, ref } from "vue";
import PageActionBar from "@/components/StandardPage/PageActionBar.vue";

vi.mock("vue-i18n", () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));
vi.mock("@/components/ThemeIcon.vue", () => ({
  default: { template: "<span />" },
}));

const cleanups: Array<() => void> = [];
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
  vi.useRealTimers();
});

function mountBar(keepAlive = false) {
  const visible = ref(true);
  const onSearch = vi.fn();
  const onSortChange = vi.fn();
  const onViewChange = vi.fn();
  const el = document.createElement("div");
  const renderBar = () =>
    visible.value
      ? h(PageActionBar, {
          title: "Assets",
          searchPlaceholder: "Find assets",
          onSearch,
          onSortChange,
          onViewChange,
        })
      : null;
  const app = createApp(() =>
    keepAlive ? h(KeepAlive, null, renderBar) : renderBar()
  );
  app.component("ElButton", { template: "<button><slot /></button>" });
  app.component("FontAwesomeIcon", { template: "<span />" });
  app.mount(el);
  cleanups.push(() => app.unmount());
  const input = el.querySelector('input[type="search"]') as HTMLInputElement;
  const type = (text: string) => {
    input.value = text;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  return { el, input, type, visible, onSearch, onSortChange, onViewChange };
}

describe("PageActionBar", () => {
  it("searches only for the last term and clears immediately", () => {
    const { input, type, onSearch } = mountBar();
    expect(input.getAttribute("aria-label")).toBe("Find assets");
    type("a");
    vi.advanceTimersByTime(200);
    type("ab");
    vi.advanceTimersByTime(299);
    expect(onSearch).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onSearch.mock.calls).toEqual([["ab"]]);
    type("abc");
    type("");
    expect(onSearch.mock.calls).toEqual([["ab"], [""]]);
    vi.advanceTimersByTime(500);
    expect(onSearch).toHaveBeenCalledTimes(2);
  });

  it("ignores Enter during composition and submits the committed query only once", () => {
    const { input, type, onSearch } = mountBar();
    input.dispatchEvent(new CompositionEvent("compositionstart"));
    type("mo");
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", isComposing: true })
    );
    vi.advanceTimersByTime(500);
    expect(onSearch).not.toHaveBeenCalled();
    type("模型");
    input.dispatchEvent(new CompositionEvent("compositionend"));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(onSearch.mock.calls).toEqual([["模型"]]);
    vi.advanceTimersByTime(500);
    expect(onSearch).toHaveBeenCalledOnce();
  });

  it.each([false, true])(
    "cancels pending searches when leaving the page (KeepAlive=%s)",
    async (keepAlive) => {
      const { type, visible, onSearch } = mountBar(keepAlive);
      type("3D");
      visible.value = false;
      await nextTick();
      vi.advanceTimersByTime(500);
      expect(onSearch).not.toHaveBeenCalled();
    }
  );

  it("exposes active sorting and view modes as pressed buttons", async () => {
    const { el, onSortChange, onViewChange } = mountBar();
    const [time, name, grid, list] = el.querySelectorAll<HTMLButtonElement>(
      "button[aria-pressed]"
    );
    const pressed = () =>
      [time, name, grid, list].map((button) =>
        button.getAttribute("aria-pressed")
      );
    expect(pressed()).toEqual(["true", "false", "true", "false"]);
    name.click();
    list.click();
    await nextTick();
    expect(pressed()).toEqual(["false", "true", "false", "true"]);
    expect(onSortChange).toHaveBeenCalledWith("-name");
    expect(onViewChange).toHaveBeenCalledWith("list");
  });
});
