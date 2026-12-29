import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp, h } from "vue";
import type { ResourceInfo } from "@/api/v1/resources/model";
import ResourceListRow from "@/components/StandardPage/ResourceListRow.vue";

vi.mock("vue-i18n", () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));

vi.mock("@/utils/utilityFunctions", () => ({
  formatFileSize: (bytes: number) => bytes + " B",
}));

const cleanups: Array<() => void> = [];
afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()));
function mountRow() {
  const parent = vi.fn();
  const actions = {
    onView: vi.fn(),
    onRename: vi.fn(),
    onDelete: vi.fn(),
    onSelect: vi.fn(),
  };
  const item = {
    id: 3,
    name: "模型",
    file: { size: 23 },
    created_at: "2026-04-10T12:00:00",
  } as ResourceInfo;
  const el = document.createElement("div");
  document.body.appendChild(el);
  const app = createApp({
    render: () =>
      h("div", { class: "list-row", onClick: parent }, [
        h(
          ResourceListRow,
          { item, selected: true, viewLabel: "查看", ...actions },
          () => h("img", { src: "/model.png", loading: "lazy" })
        ),
      ]),
  });
  app.component("FontAwesomeIcon", { template: "<span />" });
  app.component("ElCheckbox", {
    props: { modelValue: Boolean },
    template: '<input type="checkbox" :checked="modelValue">',
  });
  app.component("ElDropdown", {
    template: '<div><slot /><slot name="dropdown" /></div>',
  });
  app.component("ElDropdownMenu", { template: "<div><slot /></div>" });
  app.component("ElDropdownItem", {
    template: '<button class="option"><slot /></button>',
  });
  app.mount(el);
  cleanups.push(() => {
    app.unmount();
    el.remove();
  });
  return { el, parent, ...actions };
}
describe("resource list row", () => {
  it("keeps the five direct grid cells, slotted thumbnail and labelled controls", () => {
    const { el } = mountRow();
    expect(
      [...el.querySelectorAll(".list-row > *")].map((node) => node.className)
    ).toEqual([
      "col-checkbox",
      "col-name",
      "col-size",
      "col-date",
      "col-actions",
    ]);
    expect(el.querySelector(".item-thumb img")?.getAttribute("src")).toBe(
      "/model.png"
    );
    expect(el.querySelector(".col-size")?.textContent).toBe("23 B");
    expect(el.querySelector(".col-date")?.textContent).toBe("2026/04/10");
    expect(el.querySelector("input")?.checked).toBe(true);
    expect(el.querySelector("input")?.getAttribute("aria-label")).toBe("模型");
    expect(
      el.querySelector(".actions-icon")?.getAttribute("aria-label")
    ).toContain("模型");
  });

  it("emits one action per activation without also triggering the clickable parent", () => {
    const { el, parent, onView, onRename, onDelete, onSelect } = mountRow();
    const name = el.querySelector<HTMLButtonElement>("button.item-name")!;
    name.focus();
    expect(document.activeElement).toBe(name);
    name.click();
    el.querySelector("input")!.click();
    el.querySelector<HTMLButtonElement>("button.actions-icon")!.click();
    expect(onSelect).toHaveBeenCalledOnce();
    expect(onView).toHaveBeenCalledOnce();
    el.querySelectorAll<HTMLButtonElement>(".option").forEach((button) =>
      button.click()
    );
    expect(onView).toHaveBeenCalledTimes(2);
    expect(onRename).toHaveBeenCalledOnce();
    expect(onDelete).toHaveBeenCalledOnce();
    expect(parent).not.toHaveBeenCalled();
  });
});
