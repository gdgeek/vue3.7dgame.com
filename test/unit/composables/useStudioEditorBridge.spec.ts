import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp, defineComponent, nextTick, ref } from "vue";
import {
  isStudioEditorEmbedRoute,
  useStudioEditorBridge,
} from "@/composables/useStudioEditorBridge";

const cleanups: Array<() => void> = [];
const route = { path: "/verse/scene", query: { studioEmbed: "1" } };

function mountBridge(prepareClose = vi.fn(async () => true)) {
  const parent = document.createElement("iframe");
  parent.src = window.location.href;
  document.body.append(parent);
  const parentWindow = parent.contentWindow!;
  const post = vi
    .spyOn(parentWindow, "postMessage")
    .mockImplementation(() => {});
  vi.spyOn(window, "parent", "get").mockReturnValue(parentWindow);

  const id = ref(12);
  const title = ref<string>();
  const dirty = ref(false);
  const app = createApp(
    defineComponent({
      setup() {
        useStudioEditorBridge({
          kind: "scene",
          id: () => id.value,
          enabled: () => isStudioEditorEmbedRoute(route),
          title: () => title.value,
          dirty: () => dirty.value,
          prepareClose,
        });
        return () => null;
      },
    })
  );
  const container = document.createElement("div");
  app.mount(container);
  cleanups.push(() => {
    app.unmount();
    parent.remove();
  });

  const send = (data: unknown, options: MessageEventInit = {}) => {
    window.dispatchEvent(
      new MessageEvent("message", {
        source: parentWindow,
        origin: window.location.origin,
        data,
        ...options,
      })
    );
  };

  return { post, send, id, title, dirty, prepareClose };
}

afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
  vi.restoreAllMocks();
});

describe("Studio editor embed", () => {
  it("requires both an opt-in editor route and a same-origin parent", () => {
    expect(isStudioEditorEmbedRoute(route)).toBe(false);
    mountBridge();
    expect(isStudioEditorEmbedRoute(route)).toBe(true);
    expect(isStudioEditorEmbedRoute({ ...route, path: "/verse/index" })).toBe(
      false
    );
    expect(isStudioEditorEmbedRoute({ ...route, query: {} })).toBe(false);
  });

  it("reports the mounted editor, loaded title and unsaved changes", async () => {
    const { post, send, title, dirty } = mountBridge();
    expect(post).toHaveBeenCalledWith(
      { type: "xrugc:studio:editor-ready", kind: "scene", id: 12 },
      window.location.origin
    );
    title.value = "导览场景";
    dirty.value = true;
    await nextTick();
    expect(post).toHaveBeenCalledWith(
      {
        type: "xrugc:studio:editor-ready",
        kind: "scene",
        id: 12,
        title: "导览场景",
      },
      window.location.origin
    );
    expect(post).toHaveBeenCalledWith(
      { type: "xrugc:studio:editor-dirty", kind: "scene", id: 12, dirty: true },
      window.location.origin
    );
    post.mockClear();
    send({ type: "xrugc:studio:hello" });
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("waits for the editor’s decision and matches the caller's request ID", async () => {
    let resolveClose: (allowed: boolean) => void = () => {};
    const guard = vi.fn(
      () => new Promise<boolean>((resolve) => (resolveClose = resolve))
    );
    const { post, send } = mountBridge(guard);
    const request = {
      type: "xrugc:studio:prepare-close",
      requestId: "close-1",
    };
    post.mockClear();
    send(request, { source: window });
    send(request, { origin: "https://other.example" });
    await Promise.resolve();
    expect(guard).not.toHaveBeenCalled();

    send(request);
    send(request);
    await Promise.resolve();
    expect(guard).toHaveBeenCalledOnce();
    expect(post).not.toHaveBeenCalled();
    resolveClose(false);
    await vi.waitFor(() =>
      expect(post).toHaveBeenCalledWith(
        {
          type: "xrugc:studio:prepare-close-result",
          requestId: "close-1",
          allowed: false,
        },
        window.location.origin
      )
    );
  });

  it("drops a late leave result after changing target", async () => {
    let resolveClose: (allowed: boolean) => void = () => {};
    const { post, send, id } = mountBridge(
      vi.fn(() => new Promise((resolve) => (resolveClose = resolve)))
    );
    send({ type: "xrugc:studio:prepare-close", requestId: "old-target" });
    await Promise.resolve();
    id.value = 13;
    await nextTick();
    post.mockClear();
    resolveClose(true);
    await nextTick();
    expect(post).not.toHaveBeenCalled();
  });
});
