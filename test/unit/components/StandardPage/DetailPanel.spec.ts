import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp, defineComponent, h, nextTick, reactive } from "vue";
import { ElDialog } from "element-plus/es/components/dialog/index";
import { ElOption, ElSelect } from "element-plus/es/components/select/index";
import DetailPanel from "@/components/StandardPage/DetailPanel.vue";

vi.mock("vue-i18n", () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));

const cleanup: Array<() => void> = [];

afterEach(() => {
  cleanup
    .splice(0)
    .reverse()
    .forEach((dispose) => dispose());
});

const button = (selector: string) =>
  document.querySelector<HTMLButtonElement>(selector)!;
const input = () => document.querySelector<HTMLInputElement>(".name-input")!;

function key(code: string, options: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", {
    key: code,
    code,
    bubbles: true,
    cancelable: true,
    ...options,
  });
  document.activeElement!.dispatchEvent(event);
  return event;
}

async function mount(info?: () => ReturnType<typeof h>, loading = false) {
  const opener = document.createElement("button");
  const el = document.createElement("div");
  document.body.append(opener, el);
  opener.focus();
  const state = reactive({
    modelValue: false,
    title: "Scene details",
    name: "A",
    editable: true,
    loading,
    hasContent: false,
    closeOnEscape: true,
  });
  const rename = vi.fn();
  const close = vi.fn();
  const app = createApp(
    defineComponent({
      render: () =>
        h(
          DetailPanel,
          {
            ...state,
            "onUpdate:modelValue": (visible: boolean) => {
              state.modelValue = visible;
            },
            onRename: rename,
            onClose: close,
          },
          info ? { info } : {}
        ),
    })
  );
  app.directive("loading", {});
  app.component("FontAwesomeIcon", defineComponent({ template: "<i />" }));
  app.mount(el);
  cleanup.push(() => {
    app.unmount();
    opener.remove();
    el.remove();
  });
  state.modelValue = true;
  await vi.waitFor(() =>
    expect(document.activeElement).toBe(button(".panel-close"))
  );
  return { state, opener, rename, close };
}

describe("DetailPanel focus and editing", () => {
  it("allows closing during the initial read and keeps existing content inert during updates", async () => {
    const { state } = await mount(() => h("input", { class: "draft" }), true);
    const panel = document.querySelector('[role="dialog"]')!;
    expect(
      panel.querySelector('[role="status"][aria-busy="true"]')
    ).not.toBeNull();
    expect([...panel.querySelectorAll("button")]).toEqual([
      button(".panel-close"),
    ]);
    expect(panel.querySelector(".draft")).toBeNull();

    Object.assign(state, { loading: false, hasContent: true });
    await nextTick();
    expect(panel.querySelector('[role="status"]')).toBeNull();
    expect(document.activeElement).toBe(button(".panel-close"));
    const draft = panel.querySelector<HTMLInputElement>(".draft")!;
    draft.value = "unsaved";
    const remove = button(".btn-danger-text");
    expect(remove.closest("[inert]")).toBeNull();
    state.loading = true;
    await nextTick();
    expect(panel.querySelector(".draft")).toBe(draft);
    expect(draft.closest("[inert]")).not.toBeNull();
    expect(remove.closest("[inert]")).not.toBeNull();
    expect(button(".panel-close").closest("[inert]")).toBeNull();

    state.loading = false;
    await nextTick();
    expect(panel.querySelector<HTMLInputElement>(".draft")?.value).toBe(
      "unsaved"
    );
    expect(draft.closest("[inert]")).toBeNull();
    expect(remove.closest("[inert]")).toBeNull();
  });

  it("labels the dialog, loops both Tab directions and returns focus on Escape", async () => {
    const { opener, close } = await mount();
    const panel = document.querySelector('[role="dialog"]')!;
    expect(panel.getAttribute("aria-modal")).toBe("true");
    expect(
      document.getElementById(panel.getAttribute("aria-labelledby")!)
        ?.textContent
    ).toBe("Scene details");
    expect(key("Tab", { shiftKey: true }).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(button(".btn-danger-text"));
    expect(key("Tab").defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(button(".panel-close"));
    key("Escape");
    expect(close).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(document.activeElement).toBe(opener));
    key("Escape");
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("keeps the panel for a nested dialog, a handled dropdown event or an input method", async () => {
    const { state, close } = await mount();
    state.closeOnEscape = false;
    await nextTick();
    key("Escape");
    state.closeOnEscape = true;
    await nextTick();
    button(".panel-close").addEventListener(
      "keydown",
      (e) => e.preventDefault(),
      { once: true }
    );
    key("Escape");
    key("Escape", { isComposing: true });
    expect(close).not.toHaveBeenCalled();
    key("Escape");
    expect(close).toHaveBeenCalledOnce();
  });

  it("defers Escape to the actual teleported Element Plus dialog before closing the panel", async () => {
    const child = reactive({ open: false });
    const { close } = await mount(() =>
      h(ElDialog, {
        modelValue: child.open,
        title: "Scene properties",
        appendToBody: true,
        "onUpdate:modelValue": (open: boolean) => {
          child.open = open;
        },
      })
    );
    child.open = true;
    await vi.waitFor(() =>
      expect(
        document.activeElement?.closest(".el-overlay-dialog")
      ).not.toBeNull()
    );
    key("Escape");
    await vi.waitFor(() => expect(child.open).toBe(false));
    expect(close).not.toHaveBeenCalled();
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(button(".panel-close"))
    );
    key("Escape");
    expect(close).toHaveBeenCalledOnce();
  });

  it("lets an actual Element Plus combobox dismiss its options without closing the panel", async () => {
    const { close } = await mount(() =>
      h(
        ElSelect,
        { modelValue: "all" },
        {
          default: () => h(ElOption, { label: "All", value: "all" }),
        }
      )
    );
    const combo =
      document.querySelector<HTMLInputElement>('[role="combobox"]')!;
    combo.focus();
    combo.click();
    await vi.waitFor(() =>
      expect(combo.getAttribute("aria-expanded")).toBe("true")
    );
    key("Escape");
    await vi.waitFor(() =>
      expect(combo.getAttribute("aria-expanded")).toBe("false")
    );
    expect(close).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(combo);
  });

  it("cancels only the inline edit on the first Escape and restores its button", async () => {
    const { rename, close } = await mount();
    button(".btn-icon-only").click();
    await vi.waitFor(() => expect(document.activeElement).toBe(input()));
    input().value = " B ";
    input().dispatchEvent(new Event("input"));
    key("Enter", { isComposing: true });
    expect(rename).not.toHaveBeenCalled();
    key("Escape");
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(button(".btn-icon-only"))
    );
    expect(close).not.toHaveBeenCalled();
    button(".btn-icon-only").click();
    await vi.waitFor(() => expect(document.activeElement).toBe(input()));
    input().value = " B ";
    input().dispatchEvent(new Event("input"));
    key("Enter");
    expect(rename).toHaveBeenCalledWith("B");
    expect(rename).toHaveBeenCalledTimes(1);
  });

  it("discards the old draft when the selected item changes or edit access is revoked", async () => {
    const { state, rename } = await mount();
    button(".btn-icon-only").click();
    await nextTick();
    state.name = "Next";
    await nextTick();
    expect(input()).toBeNull();
    button(".btn-icon-only").click();
    await nextTick();
    expect(input().value).toBe("Next");
    state.editable = false;
    await nextTick();
    expect(input()).toBeNull();
    expect(button(".btn-icon-only")).toBeNull();
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(button(".panel-close"))
    );
    expect(rename).not.toHaveBeenCalled();
  });
});
