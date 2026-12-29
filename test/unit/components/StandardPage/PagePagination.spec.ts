import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, reactive } from "vue";
import { ElButton, ElInput } from "element-plus";
import PagePagination from "@/components/StandardPage/PagePagination.vue";

vi.mock("vue-i18n", () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));

const cleanups: Array<() => void> = [];
afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
  vi.useRealTimers();
});

function mountPager(currentPage = 3, totalPages = 20) {
  const pages = reactive({ currentPage, totalPages });
  const onPageChange = vi.fn();
  const el = document.createElement("div");
  document.body.appendChild(el);
  const app = createApp(() => h(PagePagination, { ...pages, onPageChange }));
  app.component("FontAwesomeIcon", { template: "<span />" });
  app.component("ElInput", ElInput);
  app.component("ElButton", ElButton);
  app.mount(el);
  cleanups.push(() => {
    app.unmount();
    el.remove();
  });
  return { el, pages, onPageChange };
}

async function typePage(input: HTMLInputElement, value: string) {
  input.focus();
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await nextTick();
}

describe("PagePagination", () => {
  it.each([0, 1])("hides the pager for %i pages", (total) => {
    const { el } = mountPager(1, total);
    expect(el.querySelector(".page-pagination")).toBeNull();
  });

  it("allows a return to the last available page when the total shrinks", async () => {
    const { el, pages, onPageChange } = mountPager();
    pages.totalPages = 1;
    await nextTick();
    const [back, forward] = el.querySelectorAll("button");
    expect(forward.disabled).toBe(true);
    back.click();
    expect(onPageChange).toHaveBeenCalledWith(1);
    pages.currentPage = 1;
    await nextTick();
    expect(el.querySelector(".page-pagination")).toBeNull();
  });

  it("waits for a complete number and never submits again on blur after Enter", async () => {
    vi.useFakeTimers();
    const { el, onPageChange } = mountPager();
    const input = el.querySelector("input")!;
    expect(input.inputMode).toBe("numeric");
    expect(input.getAttribute("aria-label")).toBe("ui.paginationPage");
    await typePage(input, "1");
    await vi.advanceTimersByTimeAsync(3000);
    expect(onPageChange).not.toHaveBeenCalled();
    await typePage(input, "12");
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", isComposing: true })
    );
    expect(onPageChange).not.toHaveBeenCalled();
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(onPageChange).toHaveBeenCalledWith(12);
    input.blur();
    await nextTick();
    expect(onPageChange).toHaveBeenCalledOnce();
  });

  it.each(["", "abc", "1.5", "5x", "-2"])(
    "restores the current page on invalid input %j",
    async (text) => {
      const { el, onPageChange } = mountPager();
      const input = el.querySelector("input")!;
      await typePage(input, text);
      input.blur();
      await nextTick();
      expect(input.value).toBe("3");
      expect(onPageChange).not.toHaveBeenCalled();
    }
  );

  it.each([
    ["0", 1],
    ["42", 20],
    [" 06 ", 6],
  ] as const)("normalizes %s when submitted by blur", async (text, page) => {
    const { el, onPageChange } = mountPager();
    const input = el.querySelector("input")!;
    await typePage(input, text);
    input.blur();
    await nextTick();
    expect(input.value).toBe(String(page));
    expect(onPageChange.mock.calls).toEqual([[page]]);
  });

  it("discards uncommitted input when the parent changes page", async () => {
    const { el, pages, onPageChange } = mountPager();
    const input = el.querySelector("input")!;
    await typePage(input, "15");
    pages.currentPage = 7;
    await nextTick();
    expect(input.value).toBe("7");
    input.blur();
    expect(onPageChange).not.toHaveBeenCalled();
  });
});
