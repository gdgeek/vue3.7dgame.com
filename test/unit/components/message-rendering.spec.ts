import { afterEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import Message from "@/components/Dialog/message";

vi.mock("@/lang", () => ({ default: { global: { t: () => "关闭" } } }));

const active: ReturnType<typeof Message>[] = [];
const alerts = () =>
  Array.from(document.querySelectorAll<HTMLElement>(".custom-message"));
afterEach(async () => {
  active.splice(0).forEach((item) => item.close());
  await nextTick();
  await vi.runAllTimersAsync();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("standalone notifications", () => {
  it("renders local icons, announces status and removes the message once on immediate close", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn");
    const onClose = vi.fn();
    const toast = Message.success({
      message: "插件列表已刷新",
      onClose,
      showClose: true,
    });
    active.push(toast);
    const [item] = alerts();
    expect(
      item.querySelector("svg.message-icon")?.getAttribute("aria-hidden")
    ).toBe("true");
    expect(item.querySelector('[role="status"]')?.textContent).toBe(
      "插件列表已刷新"
    );
    expect(item.querySelector("button")?.getAttribute("aria-label")).toBe(
      "关闭"
    );
    item.querySelector("button")!.click();
    toast.close();
    await nextTick();
    await vi.runAllTimersAsync();
    expect(onClose).toHaveBeenCalledOnce();
    expect(alerts()).toHaveLength(0);
    expect(warn.mock.calls.flat().join(" ")).not.toMatch(
      /Failed to resolve component/
    );
  });
  it("does not cover the next notice after a shorter-lived toast disappears", async () => {
    vi.useFakeTimers();
    active.push(
      Message.success({ message: "first", duration: 100 }),
      Message.error({ message: "second", duration: 0 })
    );
    await nextTick();
    expect(parseFloat(alerts()[1].style.top)).toBeGreaterThan(20);
    await vi.advanceTimersByTimeAsync(300);
    expect(alerts()).toHaveLength(1);
    expect(alerts()[0].querySelector('[role="alert"]')?.textContent).toBe(
      "second"
    );
    expect(alerts()[0].style.top).toBe("20px");
  });
  it("pauses both hover and keyboard focus without leaving a stale timer", async () => {
    vi.useFakeTimers();
    active.push(
      Message.warning({ message: "paused", duration: 100, showClose: true })
    );
    const [notice] = alerts();
    notice.dispatchEvent(new MouseEvent("mouseenter"));
    const button = notice.querySelector("button")!;
    button.focus();
    notice.dispatchEvent(new MouseEvent("mouseleave"));
    await vi.advanceTimersByTimeAsync(500);
    expect(alerts()).toHaveLength(1);
    button.blur();
    await vi.advanceTimersByTimeAsync(500);
    expect(alerts()).toHaveLength(0);
  });
});
