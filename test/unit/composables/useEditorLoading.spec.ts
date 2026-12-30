import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, defineComponent, h, ref } from "vue";
import {
  waitForNewEditor,
  retryNewEditorConnection,
} from "@/services/webmcp/scene-plan-connection";
import { useEditorLoading } from "@/composables/useEditorLoading";

describe("editor content loading", () => {
  let dispose: (() => void) | undefined;
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    dispose?.();
    vi.useRealTimers();
  });
  const setup = (onConnectionDelay?: () => boolean, fastStart = false) => {
    const initialized = ref(false);
    const target = ref(1);
    const probe = vi.fn<() => Promise<Record<string, unknown>>>();
    let loading!: ReturnType<typeof useEditorLoading>;
    const app = createApp(
      defineComponent({
        setup() {
          loading = useEditorLoading({
            fastStart,
            initialized: () => initialized.value,
            target: () => target.value,
            probe,
            timeoutMs: onConnectionDelay ? undefined : 2000,
            onConnectionDelay,
          });
          return () => h("div");
        },
      })
    );
    app.mount(document.createElement("div"));
    dispose = () => app.unmount();
    return { loading, initialized, target, probe };
  };
  it("checks a fast scene at 80ms, then backs off while assets load", async () => {
    const { loading, initialized, probe } = setup(undefined, true);
    probe.mockResolvedValue({ ok: true, loading: true });
    initialized.value = true;
    await vi.advanceTimersByTimeAsync(79);
    expect(probe).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(probe).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(480);
    expect(probe).toHaveBeenCalledTimes(4);
    expect(loading.ready.value).toBe(false);
    probe.mockResolvedValue({ ok: true, loading: false });
    await vi.advanceTimersByTimeAsync(500);
    expect(probe).toHaveBeenCalledTimes(5);
    expect(loading.ready.value).toBe(true);
  });
  it("accepts a late handshake without remounting the newly opened frame", async () => {
    const retry = vi.fn();
    const { loading, initialized, probe } = setup(() =>
      retryNewEditorConnection("user", "scene", 7, retry)
    );
    await waitForNewEditor(
      "user",
      "scene",
      7,
      () => {},
      async () => {
        await vi.advanceTimersByTimeAsync(24000);
        expect(loading.status.value).toBe("loading");
        probe.mockResolvedValue({ ok: true, loading: false });
        initialized.value = true;
        await vi.advanceTimersByTimeAsync(60000);
        expect(loading.ready.value).toBe(true);
        expect(retry).not.toHaveBeenCalled();
      }
    );
    expect(retryNewEditorConnection("user", "scene", 7, retry)).toBe(false);
  });
  it("bounds a missing handshake to one reload of this new editor", async () => {
    const retry = vi.fn(() => target.value++);
    const { loading, target } = setup(() =>
      retryNewEditorConnection("user", "entity", 5, retry)
    );
    await waitForNewEditor(
      "user",
      "entity",
      5,
      () => {},
      async () => {
        await vi.advanceTimersByTimeAsync(31000);
        expect(loading.status.value).toBe("loading");
        expect(retry).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(31000);
        expect(loading.status.value).toBe("error");
        expect(retry).toHaveBeenCalledTimes(1);
      }
    );
  });
  it("never remounts after a route, account or editor change", async () => {
    const reload = vi.fn();
    await waitForNewEditor(
      "user",
      "entity",
      7,
      () => {
        throw Error("expired");
      },
      async () => {
        expect(retryNewEditorConnection("user", "scene", 7, reload)).toBe(
          false
        );
        expect(retryNewEditorConnection("other", "entity", 7, reload)).toBe(
          false
        );
        expect(retryNewEditorConnection("user", "entity", 8, reload)).toBe(
          false
        );
        expect(retryNewEditorConnection("user", "entity", 7, reload)).toBe(
          false
        );
        expect(reload).not.toHaveBeenCalled();
      }
    );
  });
  it("keeps every action blocked through INIT and asset loading until the live editor is ready", async () => {
    const { loading, initialized, probe } = setup();
    expect(loading.getState()).toMatchObject({
      loading: true,
      blocked: true,
      ready: false,
    });
    probe
      .mockResolvedValueOnce({ ok: true, loading: true })
      .mockResolvedValueOnce({ ok: true, loading: false });
    initialized.value = true;
    await vi.advanceTimersByTimeAsync(0);
    expect(loading.ready.value).toBe(false);
    await vi.advanceTimersByTimeAsync(500);
    expect(loading.getState()).toMatchObject({
      status: "ready",
      loading: false,
      blocked: false,
    });
    await vi.advanceTimersByTimeAsync(3000);
    expect(probe).toHaveBeenCalledTimes(2);
  });
  it("does not let an old document response unlock a new target", async () => {
    const { loading, initialized, target, probe } = setup();
    let resolve!: (state: Record<string, unknown>) => void;
    probe.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        })
    );
    initialized.value = true;
    await vi.advanceTimersByTimeAsync(0);
    initialized.value = false;
    target.value = 2;
    resolve({ ok: true, loading: false });
    await Promise.resolve();
    expect(loading.ready.value).toBe(false);
    expect(loading.getState().blocked).toBe(true);
  });
  it("offers recovery for missing handshake, failed API loading and retry", async () => {
    const { loading, initialized, target, probe } = setup();
    await vi.advanceTimersByTimeAsync(2000);
    expect(loading.getState()).toMatchObject({
      status: "error",
      error: "timeout",
      blocked: true,
      retryAfterMs: null,
    });
    target.value++;
    expect(loading.getState()).toMatchObject({
      status: "loading",
      error: null,
    });
    loading.fail("data-load-failed");
    expect(loading.status.value).toBe("error");
    target.value++;
    probe.mockResolvedValue({ ok: true, loading: false });
    initialized.value = true;
    await vi.advanceTimersByTimeAsync(0);
    expect(loading.ready.value).toBe(true);
  });
  it("does not unlock on missing or malformed loading responses", async () => {
    const { loading, initialized, probe } = setup();
    probe
      .mockResolvedValueOnce({ ok: true })
      .mockRejectedValueOnce(new Error("not initialized"))
      .mockResolvedValue({ ok: false, loading: false });
    initialized.value = true;
    await vi.advanceTimersByTimeAsync(2000);
    expect(loading.getState()).toMatchObject({
      status: "error",
      blocked: true,
    });
  });
  it("disposes in-flight probes and timers on unmount", async () => {
    const { initialized, probe } = setup();
    probe.mockResolvedValue({ ok: true, loading: true });
    initialized.value = true;
    await vi.advanceTimersByTimeAsync(0);
    dispose?.();
    dispose = undefined;
    await vi.advanceTimersByTimeAsync(3000);
    expect(probe).toHaveBeenCalledTimes(1);
  });
  it("reports real task counts and current work, never unlocks on asset completion alone", async () => {
    const { loading, initialized, probe } = setup();
    expect(loading.progress.value.phase).toBe("connecting");
    loading.setPhase("data");
    expect(loading.getState().progress.phase).toBe("data");
    probe
      .mockResolvedValueOnce({
        ok: true,
        loading: true,
        loadProgress: {
          phase: "assets",
          completed: 2,
          total: 5,
          currentKind: "model",
          currentItem: "展台",
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        loading: false,
        loadProgress: { phase: "finishing", completed: 5, total: 5 },
      })
      .mockResolvedValueOnce({
        ok: true,
        loading: false,
        loadProgress: { phase: "ready", completed: 5, total: 5 },
      });
    initialized.value = true;
    await vi.advanceTimersByTimeAsync(0);
    expect(loading.getState().progress).toMatchObject({
      completed: 2,
      total: 5,
      currentItem: "展台",
    });
    await vi.advanceTimersByTimeAsync(500);
    expect(loading.ready.value).toBe(false);
    expect(loading.progress.value.phase).toBe("finishing");
    await vi.advanceTimersByTimeAsync(500);
    expect(loading.ready.value).toBe(true);
  });
  it("clears stale progress on a new target and ignores the old response", async () => {
    const { loading, initialized, target, probe } = setup();
    let resolve!: (state: Record<string, unknown>) => void;
    probe.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        })
    );
    initialized.value = true;
    await vi.advanceTimersByTimeAsync(0);
    initialized.value = false;
    target.value++;
    resolve({
      ok: true,
      loading: true,
      loadProgress: {
        phase: "assets",
        completed: 4,
        total: 5,
        currentItem: "old",
      },
    });
    await Promise.resolve();
    expect(loading.progress.value).toMatchObject({
      phase: "connecting",
      completed: null,
      currentItem: null,
    });
  });
  it("keeps failed resources blocked even if the remote reports loading false", async () => {
    const { loading, initialized, probe } = setup();
    probe.mockResolvedValue({
      ok: true,
      loading: false,
      loadProgress: { phase: "error", completed: 1, total: 2 },
    });
    initialized.value = true;
    await vi.advanceTimersByTimeAsync(0);
    expect(loading.getState()).toMatchObject({
      ready: false,
      status: "error",
      error: "asset-load-failed",
    });
  });
  it("falls back without inventing counts for old editors and invalid counters", async () => {
    const { loading, initialized, probe } = setup();
    probe
      .mockResolvedValueOnce({ ok: true, loading: true })
      .mockResolvedValueOnce({
        ok: true,
        loading: true,
        loadProgress: { phase: "assets", completed: 8, total: 2 },
      });
    initialized.value = true;
    await vi.advanceTimersByTimeAsync(0);
    expect(loading.progress.value).toMatchObject({
      phase: "assets",
      total: null,
    });
    await vi.advanceTimersByTimeAsync(500);
    expect(loading.progress.value.total).toBeNull();
  });
});
