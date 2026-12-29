import { afterEach, describe, it, expect, vi } from "vitest";
import { createApp, defineComponent, h, nextTick, reactive } from "vue";
import ViewContainer from "@/components/StandardPage/ViewContainer.vue";

const renderer = vi.hoisted(() => vi.fn());
vi.mock("@/utils/helper", () => ({ toHttps: (value: string) => value }));
vi.mock("vue-waterfall-plugin-next", async () => {
  const { defineComponent, h } = await import("vue");
  return {
    Waterfall: defineComponent({
      setup(_, { expose }) {
        expose({ renderer });
        return () => h("img");
      },
    }),
  };
});

const cleanups: Array<() => void> = [];
afterEach(() => {
  cleanups.splice(0).forEach((clean) => clean());
  vi.unstubAllGlobals();
  vi.useRealTimers();
  renderer.mockReset();
});
function mount() {
  const state = reactive({
    items: null as { id: number; name: string }[] | null,
    loading: true,
    loadFailed: false,
    filtered: false,
    viewMode: "list" as "list" | "grid",
  });
  const click = vi.fn();
  const press = vi.fn();
  const retry = vi.fn();
  const root = document.createElement("div");
  document.body.append(root);
  const app = createApp(
    defineComponent({
      render: () =>
        h(
          ViewContainer,
          {
            ...state,
            longPressEnabled: true,
            onRowClick: click,
            onRowLongPress: press,
            onRetry: retry,
          },
          {
            empty: () => h("span", "Create first item"),
            "list-item": () => h("span", "item"),
          }
        ),
    })
  );
  app.config.globalProperties.$t = (key: string) => key;
  for (const name of ["ElEmpty", "ElSkeleton", "ElCheckbox", "FontAwesomeIcon"])
    app.component(name, { render: () => h("i") });
  app.mount(root);
  cleanups.push(() => {
    app.unmount();
    root.remove();
  });
  return { root, state, click, press, retry };
}

describe("resource list readiness", () => {
  it("distinguishes loading, failure, no matches and a genuinely empty list", async () => {
    const { root, state, retry } = mount();
    expect(root.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(root.textContent).not.toContain("Create first item");
    Object.assign(state, {
      loading: false,
      items: [],
      loadFailed: true,
      filtered: true,
    });
    await nextTick();
    expect(root.querySelector('[role="alert"]')?.textContent).toContain(
      "tools.listFailed"
    );
    expect(root.textContent).not.toContain("tools.noResults");
    root.querySelector<HTMLButtonElement>(".empty-action")!.click();
    expect(retry).toHaveBeenCalledOnce();
    state.loadFailed = false;
    await nextTick();
    expect(root.textContent).toContain("tools.noResults");
    state.filtered = false;
    await nextTick();
    expect(root.textContent).toContain("Create first item");
  });
  it("locks stale rows and cancels a long press that began before a refresh", async () => {
    vi.useFakeTimers();
    const { root, state, click, press } = mount();
    Object.assign(state, { loading: false, items: [{ id: 1, name: "first" }] });
    await nextTick();
    const row = root.querySelector<HTMLElement>(".list-row")!;
    expect(row.closest("[inert]")).toBeNull();
    row.dispatchEvent(
      new MouseEvent("pointerdown", { bubbles: true, button: 0 })
    );
    await vi.advanceTimersByTimeAsync(500);
    state.loading = true;
    await nextTick();
    expect(row.closest("[inert]")).not.toBeNull();
    row.click();
    await vi.advanceTimersByTimeAsync(750);
    expect(press).not.toHaveBeenCalled();
    expect(click).not.toHaveBeenCalled();
    state.loading = false;
    await nextTick();
    row.click();
    expect(click).toHaveBeenCalledOnce();
  });
  it("uses one layout per frame and cancels a pending frame on unmount", async () => {
    const callbacks: FrameRequestCallback[] = [];
    const cancel = vi.fn();
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn((callback: FrameRequestCallback) => callbacks.push(callback))
    );
    vi.stubGlobal("cancelAnimationFrame", cancel);
    const { root, state } = mount();
    Object.assign(state, {
      viewMode: "grid",
      loading: false,
      items: [{ id: 1, name: "first" }],
    });
    await nextTick();
    const image = root.querySelector("img")!;
    for (let i = 0; i < 30; i++) image.dispatchEvent(new Event("load"));
    expect(callbacks).toHaveLength(1);
    callbacks[0](0);
    expect(renderer).toHaveBeenCalledOnce();
    image.dispatchEvent(new Event("load"));
    cleanups.pop()!();
    expect(cancel).toHaveBeenCalledWith(2);
  });
});
