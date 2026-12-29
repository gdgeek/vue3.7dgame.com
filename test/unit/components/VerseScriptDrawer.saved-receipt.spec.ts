import { describe, expect, it, vi } from "vitest";
import { createApp, defineComponent, h, nextTick } from "vue";
import VerseScriptDrawer from "@/components/VerseScriptDrawer.vue";

vi.mock("@/components/EditorScriptDrawer.vue", () => ({
  default: defineComponent({
    emits: ["saved"],
    setup(_, { emit }) {
      return () =>
        h("button", { onClick: () => emit("saved", payload) }, "save");
    },
  }),
}));
const payload = {
  sceneId: 666,
  previousRevision: "old",
  serverRevision: "new",
  verseCode: { blockly: "{}" },
};

describe("VerseScriptDrawer save event", () => {
  it("forwards the script receipt payload to the scene owner", async () => {
    const onSaved = vi.fn();
    const host = document.createElement("div");
    const app = createApp(VerseScriptDrawer, {
      verseId: 666,
      title: "test",
      onSaved,
    });
    app.mount(host);
    try {
      host.querySelector("button")!.click();
      await nextTick();
      expect(onSaved).toHaveBeenCalledWith(payload);
    } finally {
      app.unmount();
    }
  });
});
