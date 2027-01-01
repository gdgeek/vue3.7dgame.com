import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { effectScope, nextTick, reactive } from "vue";
import { usePluginMenu } from "@/plugin-system/views/usePluginMenu";

function mountMenu() {
  const store = reactive({
    incompleteConfig: true,
    catalogLoading: false,
    accessDegraded: false,
    accessRevision: 0,
    configuredEnabledPlugins: [{ pluginId: "tool" }],
    currentTokenPluginAccessStates: { tool: "visible" },
    init: vi.fn(async () => {}),
    ensureAllEnabledPluginAccess: vi.fn(async () => {}),
    recoverPlugins: vi.fn(async () => {}),
  });
  const scope = effectScope();
  const menu = scope.run(() =>
    usePluginMenu(store as unknown as Parameters<typeof usePluginMenu>[0])
  )!;
  return { store, menu, scope };
}

describe("plugin menu recovery", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("explains a slow catalog and verification without flashing progress for fast reads", async () => {
    const { store, menu, scope } = mountMenu();
    try {
      store.incompleteConfig = false;
      store.catalogLoading = true;
      await vi.advanceTimersByTimeAsync(150);
      expect(menu.progress.value).toBeUndefined();
      await vi.advanceTimersByTimeAsync(60);
      expect(menu.progress.value).toBe("catalog");
      store.currentTokenPluginAccessStates.tool = "loading";
      store.catalogLoading = false;
      await nextTick();
      expect(menu.progress.value).toBe("access");
      store.currentTokenPluginAccessStates.tool = "visible";
      await nextTick();
      expect(menu.progress.value).toBeUndefined();
      store.catalogLoading = true;
      await vi.advanceTimersByTimeAsync(30);
      store.catalogLoading = false;
      await vi.advanceTimersByTimeAsync(500);
      expect(menu.progress.value).toBeUndefined();
    } finally {
      scope.stop();
    }
  });

  it("performs one timed retry, allows network recovery, and releases listeners", async () => {
    const { store, scope } = mountMenu();
    try {
      await vi.advanceTimersByTimeAsync(20_000);
      expect(store.recoverPlugins).toHaveBeenCalledOnce();
      window.dispatchEvent(new Event("online"));
      await nextTick();
      expect(store.recoverPlugins).toHaveBeenCalledTimes(2);
      store.incompleteConfig = false;
      await nextTick();
      window.dispatchEvent(new Event("online"));
      expect(store.recoverPlugins).toHaveBeenCalledTimes(2);
      store.accessDegraded = true;
      await nextTick();
    } finally {
      scope.stop();
    }
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(store.recoverPlugins).toHaveBeenCalledTimes(2);
  });

  it("gives a new session its own retry when the previous recovery is still pending", async () => {
    const { store, scope } = mountMenu();
    let finish!: () => void;
    store.recoverPlugins.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        })
    );
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      expect(store.recoverPlugins).toHaveBeenCalledOnce();
      store.accessRevision++;
      await nextTick();
      finish();
      await vi.advanceTimersByTimeAsync(20_000);
      expect(store.recoverPlugins).toHaveBeenCalledTimes(2);
      store.accessRevision++;
      await vi.advanceTimersByTimeAsync(20_000);
      expect(store.recoverPlugins).toHaveBeenCalledTimes(3);
    } finally {
      scope.stop();
    }
  });

  it("rechecks a new access revision on the same route and coalesces retries", async () => {
    const { store, menu, scope } = mountMenu();
    try {
      await nextTick();
      store.currentTokenPluginAccessStates.tool = "unknown";
      store.accessRevision++;
      await nextTick();
      await nextTick();
      expect(store.ensureAllEnabledPluginAccess).toHaveBeenCalledOnce();
      await Promise.all([menu.retryMenu(), menu.retryMenu()]);
      expect(store.recoverPlugins).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(store.recoverPlugins).toHaveBeenCalledOnce();
    } finally {
      scope.stop();
    }
  });
});
