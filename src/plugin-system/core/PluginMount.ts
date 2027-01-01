// One mount is one handshake. The window may outlive a route change and a
// later mount may use the same plugin ID. Neither can settle the other's wait.
export const PLUGIN_HANDSHAKE_TIMEOUT = 15_000;
const INIT_RETRY_DELAYS = [600, 1_500, 3_000];
// Only a pre-READY timeout is safe to recover with a fresh document. If
// INIT may already have run, a missing acknowledgement must not restart it.
export type MountResult =
  | "ready"
  | "timeout"
  | "init-timeout"
  | "failed"
  | "cancelled";

export class PluginMount {
  iframe?: HTMLIFrameElement;
  // undefined: not ready, null: legacy plugin without a session field.
  session?: string | null;
  pendingSession?: string | null;
  // Only bridges that explicitly opt in are required to acknowledge INIT.
  initRequestId?: string;
  private retryInit?: () => void;
  private retryIn = Infinity;
  private retryIndex = 0;
  needsToken = false;
  private settle!: (result: MountResult) => void;
  readonly result = new Promise<MountResult>((resolve) => {
    this.settle = resolve;
  });
  private timer?: ReturnType<typeof setTimeout>;
  private remaining = PLUGIN_HANDSHAKE_TIMEOUT;
  private started = 0;

  constructor(
    private readonly onTimeout: () => void,
    readonly hasAccess: () => boolean = () => true
  ) {
    document.addEventListener("visibilitychange", this.syncTimeout);
    this.syncTimeout();
  }

  get waitingForAck() {
    return this.retryInit !== undefined;
  }

  waitForAck(retry: () => void) {
    if (this.waitingForAck) return;
    this.pause();
    this.retryInit = retry;
    this.retryIn = INIT_RETRY_DELAYS[0];
    this.armTimer();
  }

  private pause(spent = 0) {
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
      const elapsed = Math.max(spent, performance.now() - this.started);
      this.remaining -= elapsed;
      this.retryIn -= elapsed;
    }
  }

  // A single foreground clock covers both delivery and the original deadline.
  // Never replay a burst of late timers when the tab resumes.
  private readonly syncTimeout = () => {
    this.pause();
    this.armTimer();
  };

  private armTimer() {
    if (document.hidden) return;
    if (this.remaining <= 0) {
      this.onTimeout();
      return;
    }
    const retry = this.retryIn <= 0 ? this.retryInit : undefined;
    if (retry) this.retryIn = INIT_RETRY_DELAYS[++this.retryIndex] ?? Infinity;
    this.started = performance.now();
    const delay = Math.ceil(Math.min(this.remaining, this.retryIn));
    this.timer = setTimeout(() => {
      // Count at least the interval that just expired, even with a coarse
      // performance clock. A visibility change only spends actual elapsed time.
      this.pause(delay);
      this.armTimer();
    }, delay);
    retry?.();
  }

  finish(result: MountResult) {
    document.removeEventListener("visibilitychange", this.syncTimeout);
    clearTimeout(this.timer);
    this.retryInit = undefined;
    this.timer = undefined;
    this.settle(result);
  }
}
