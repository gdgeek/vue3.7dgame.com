import { afterEach, describe, it, expect, vi } from "vitest";
import { createApp, defineComponent, h, KeepAlive, nextTick, ref } from "vue";
import { useScriptSession } from "@/composables/useScriptSession";

const cleanups: Array<() => void> = [];
afterEach(() => {
  cleanups.splice(0).forEach((clean) => clean());
  vi.useRealTimers();
});

function setup(read: (id: number, signal: AbortSignal) => Promise<void>) {
  const show = ref(true);
  const id = ref(1);
  const ready = ref(false);
  const connected = ref(false);
  const frameKey = ref(0);
  const reload = vi.fn(() => {
    ready.value = false;
    connected.value = false;
    frameKey.value++;
  });
  const state = vi.fn();
  const Page = defineComponent({
    setup() {
      const current = useScriptSession({
        owner: () => id.value,
        read,
        ready,
        connected,
        initFailed: ref(false),
        frameKey,
        reload,
      });
      return () => {
        state(current.blocked.value, current.failed.value);
        return h("div");
      };
    },
  });
  const app = createApp({
    render: () => h(KeepAlive, null, () => (show.value ? h(Page) : null)),
  });
  app.mount(document.createElement("div"));
  cleanups.push(() => app.unmount());
  return { show, id, ready, connected, state, reload };
}
describe("script editor caching", () => {
  it("starts one data read, reopens the frame without replacing the draft and reads a changed target", async () => {
    const read = vi.fn(async () => {});
    const { show, id, ready, connected, state, reload } = setup(read);
    await nextTick();
    expect(read).toHaveBeenCalledOnce();
    expect(reload).not.toHaveBeenCalled();
    connected.value = ready.value = true;
    await nextTick();
    expect(state).toHaveBeenLastCalledWith(false, false);
    show.value = false;
    await nextTick();
    show.value = true;
    await nextTick();
    expect(read).toHaveBeenCalledOnce();
    expect(reload).toHaveBeenCalledOnce();
    expect(ready.value).toBe(false);
    show.value = false;
    await nextTick();
    id.value = 2;
    await nextTick();
    expect(read).toHaveBeenCalledOnce();
    show.value = true;
    await nextTick();
    expect(read).toHaveBeenCalledTimes(2);
    expect(read).toHaveBeenLastCalledWith(2, expect.any(AbortSignal));
  });
  it("cancels a pending read on deactivation and starts one replacement on return", async () => {
    vi.useFakeTimers();
    const read = vi.fn(
      (_id: number, _signal: AbortSignal) => new Promise<void>(() => {})
    );
    const { show, reload } = setup(read);
    expect(read).toHaveBeenCalledOnce();
    show.value = false;
    await nextTick();
    expect(read.mock.calls[0][1].aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    show.value = true;
    await nextTick();
    expect(read).toHaveBeenCalledTimes(2);
    expect(reload).not.toHaveBeenCalled();
    cleanups.pop()!();
    expect(read.mock.calls[1][1].aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});
