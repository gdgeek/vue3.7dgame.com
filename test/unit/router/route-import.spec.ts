import { afterEach, describe, expect, it, vi } from "vitest";
import { routeImport } from "@/router/routeImport";
import {
  installStyleRecovery,
  retryFailedStyles,
  waitForEntryStyleRetry,
} from "@/utils/styleRecovery";

afterEach(() => {
  vi.useRealTimers();
});

describe("workspace route assets", () => {
  it("joins an overlapping navigation until the first preload has settled", async () => {
    let reject!: (error: Error) => void;
    const module = { default: { name: "Tool" } };
    const load = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((_, fail) => {
            reject = fail;
          })
      )
      .mockResolvedValue(module);
    const next = routeImport(load);
    const first = next();
    const second = next();
    expect(first).toBe(second);
    expect(load).toHaveBeenCalledOnce();
    reject(
      new Error("Unable to preload CSS for /css/PluginLayout.Qwer1234.css")
    );
    expect(await second).toMatchObject({ name: "RecoverableRoute" });
    expect(await next()).toBe(module);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("a failed entry stylesheet can be retried in place after repeated outages", async () => {
    vi.useFakeTimers();
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "/css/index.Qwer1234.css";
    document.head.append(link);
    const startup = document.createElement("div");
    startup.id = "app-startup";
    const button = document.createElement("button");
    const reload = vi.fn();
    button.onclick = reload;
    startup.append(document.createElement("p"), button);
    document.body.append(startup);
    const styles = installStyleRecovery();
    try {
      window.dispatchEvent(new Event("load"));
      await vi.advanceTimersByTimeAsync(350);
      link.dispatchEvent(new Event("error"));
      expect(await styles.ready).toBe(false);
      const retried = waitForEntryStyleRetry("Failed", "Retry");
      expect(button.textContent).toBe("Retry");
      const requests = vi.spyOn(link, "removeAttribute");
      button.click();
      button.click();
      expect(requests).toHaveBeenCalledOnce();
      expect(button.disabled).toBe(true);
      link.dispatchEvent(new Event("error"));
      await vi.advanceTimersByTimeAsync(0);
      expect(button.disabled).toBe(false);
      expect(link.dataset.failedStyle).toBe("entry");
      button.click();
      link.dispatchEvent(new Event("load"));
      await retried;
      expect(link.hasAttribute("data-failed-style")).toBe(false);
      expect(reload).not.toHaveBeenCalled();
      expect(button.onclick).toBe(reload);
    } finally {
      styles.dispose();
      startup.remove();
      link.remove();
    }
  });

  it("does not delay startup on assets outside the local stylesheet set", async () => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "https://assets.example.test/css/index.Qwer1234.css";
    document.head.append(link);
    const styles = installStyleRecovery();
    try {
      expect(await styles.ready).toBe(true);
      expect(link.hasAttribute("data-failed-style")).toBe(false);
    } finally {
      styles.dispose();
      link.remove();
    }
  });

  it.each([true, false])(
    "retries a network import once and keeps a usable result (recovers %s)",
    async (recover) => {
      vi.useFakeTimers();
      const error = new TypeError(
        "Failed to fetch dynamically imported module"
      );
      const module = { default: { name: "Tool" } };
      const load = vi.fn().mockRejectedValueOnce(error);
      if (recover) load.mockResolvedValue(module);
      else load.mockRejectedValue(error);
      const result = routeImport(load)();
      await vi.advanceTimersByTimeAsync(399);
      expect(load).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(1);
      if (recover) expect(await result).toBe(module);
      else expect(await result).toMatchObject({ name: "RecoverableRoute" });
      expect(load).toHaveBeenCalledTimes(2);
    }
  );

  it("never repeats a module with an initialization exception", async () => {
    const error = new Error("component setup failed");
    const load = vi.fn().mockRejectedValue(error);
    await expect(routeImport(load)()).rejects.toBe(error);
    expect(load).toHaveBeenCalledOnce();
  });

  it("does not re-import without styles after a stylesheet retry was exhausted", async () => {
    const load = vi
      .fn()
      .mockRejectedValue(new Error("Unable to preload CSS for /css/page.css"));
    expect(await routeImport(load)()).toMatchObject({
      name: "RecoverableRoute",
    });
    expect(load).toHaveBeenCalledOnce();
  });

  it("only retries a local build stylesheet and preserves its position and attributes", async () => {
    vi.useFakeTimers();
    const { dispose } = installStyleRecovery();
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.nonce = "fixture";
    const onError = vi.fn();
    link.addEventListener("error", onError);
    document.head.append(link);
    const update = vi.spyOn(link, "setAttribute");
    try {
      link.href = "https://example.test/css/index-Qwer1234.css";
      link.dispatchEvent(new Event("error"));
      link.href = "/css/custom.css";
      link.dispatchEvent(new Event("error"));
      link.href = "/css/PluginLayout.Qwer1234.css";
      link.dispatchEvent(new Event("error"));
      expect(onError).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(350);
      expect(update).toHaveBeenCalledOnce();
      expect(link.nonce).toBe("fixture");
      expect(document.head.lastChild === link).toBe(true);
      link.dispatchEvent(new Event("error"));
      expect(onError).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(3000);
      expect(link.hasAttribute("data-failed-style")).toBe(true);
      const retry = retryFailedStyles();
      link.dispatchEvent(new Event("load"));
      await retry;
      expect(link.hasAttribute("data-failed-style")).toBe(false);
    } finally {
      dispose();
      link.remove();
    }
  });
});
