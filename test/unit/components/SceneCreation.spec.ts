import { createApp, h, nextTick, ref } from "vue";
import { ElButton, ElInput } from "element-plus";
import { afterEach, describe, expect, it, vi } from "vitest";
import Create from "@/components/MrPP/MrPPVerse/MrPPVerseWindowCreate.vue";

vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/components/MrPP/ImageSelector.vue", () => ({
  default: { template: "<button type='button'>pick</button>" },
}));

const cleanups: Array<() => void> = [];
afterEach(() => cleanups.splice(0).forEach((dispose) => dispose()));

async function mountEditor() {
  const el = document.createElement("div");
  document.body.appendChild(el);
  const dialog = ref<InstanceType<typeof Create>>();
  const submitting = ref(false);
  const onSubmit = vi.fn();
  const app = createApp(() =>
    h(Create, { ref: dialog, submitting: submitting.value, onSubmit })
  );
  app.config.globalProperties.$t = (key: string) => key;
  app.component("ElButton", ElButton);
  app.component("ElInput", ElInput);
  app.component("ElForm", {
    methods: { validate: (done: (valid: boolean) => void) => done(true) },
    template: "<form><slot /></form>",
  });
  app.component("ElFormItem", { template: "<div><slot /></div>" });
  app.component("ElDialog", {
    props: { modelValue: Boolean },
    template: '<div v-if="modelValue"><slot/><slot name="footer"/></div>',
  });
  app.mount(el);
  cleanups.push(() => {
    app.unmount();
    el.remove();
  });
  const original = {
    id: 1,
    name: "Initial",
    description: "A",
    image: { id: 4, url: "/a.jpg" },
  };
  dialog.value!.show(
    original as Parameters<InstanceType<typeof Create>["show"]>[0]
  );
  await nextTick();
  await vi.dynamicImportSettled();
  return { el, original, submitting, onSubmit, dialog };
}
const enter = (target: Element, isComposing = false) =>
  target.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "Enter",
      isComposing,
      bubbles: true,
      cancelable: true,
    })
  );
describe("Scene creation and metadata form", () => {
  it("keeps multiline, IME and button key presses out of form submission", async () => {
    const { el, submitting, onSubmit } = await mountEditor();
    const name = el.querySelector("input")!;
    enter(el.querySelector("textarea")!);
    enter(el.querySelector("button")!);
    enter(name, true);
    expect(onSubmit).not.toHaveBeenCalled();
    enter(name);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    submitting.value = true;
    await nextTick();
    enter(name);
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("discards edits on cancel and reopens with the original name", async () => {
    const { el, original, dialog, onSubmit } = await mountEditor();
    const input = el.querySelector("input")!;
    input.value = "Draft";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await nextTick();
    el.querySelector<HTMLButtonElement>(".dialog-footer button")!.click();
    await nextTick();
    expect(original.name).toBe("Initial");
    expect(onSubmit).not.toHaveBeenCalled();
    dialog.value!.show(
      original as Parameters<InstanceType<typeof Create>["show"]>[0]
    );
    await nextTick();
    expect(el.querySelector("input")!.value).toBe("Initial");
  });
});
