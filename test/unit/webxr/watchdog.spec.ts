import { afterEach, expect, it, vi } from "vitest";
import { watchWorker } from "@/webxr/player";
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});
it("survives a long first WebGL frame but stops a worker that misses six probes", () => {
  vi.useFakeTimers();
  const controller = new AbortController(),
    ping = vi.fn(),
    fail = vi.fn();
  const response = watchWorker(controller.signal, ping, fail);
  vi.advanceTimersByTime(2000);
  // A renderer stall advances wall time without dispatching the timer.
  vi.setSystemTime(Date.now() + 25000);
  vi.advanceTimersByTime(2000);
  expect(ping).toHaveBeenCalledTimes(2);
  response();
  vi.advanceTimersByTime(12000);
  expect(fail).not.toHaveBeenCalled();
  vi.advanceTimersByTime(5000);
  expect(fail).toHaveBeenCalledTimes(1);
  controller.abort();
});
it("does not accumulate probes in the background or after close", () => {
  vi.useFakeTimers();
  const controller = new AbortController(),
    ping = vi.fn(),
    fail = vi.fn();
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  watchWorker(controller.signal, ping, fail);
  vi.advanceTimersByTime(10000);
  hidden.mockReturnValue(true);
  document.dispatchEvent(new Event("visibilitychange"));
  vi.advanceTimersByTime(60000);
  hidden.mockReturnValue(false);
  document.dispatchEvent(new Event("visibilitychange"));
  vi.advanceTimersByTime(4000);
  controller.abort();
  vi.advanceTimersByTime(30000);
  expect(fail).not.toHaveBeenCalled();
  expect(ping).toHaveBeenCalledTimes(7);
});
