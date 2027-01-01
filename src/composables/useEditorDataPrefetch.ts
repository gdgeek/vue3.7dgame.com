import { onScopeDispose, watch } from "vue";
import authClient from "@/services/auth/authClient";
import { useUserStore } from "@/store/modules/user";
import type { IframeInitializationTicket } from "./useIframeInitialization";

/** Start the read as the iframe mounts. Only the first accepted READY can use it. */
export function useEditorDataPrefetch<T>(options: {
  frame: () => HTMLIFrameElement | null | undefined;
  owner: () => number;
  src: () => string;
  frameKey: () => number;
  skip: () => boolean;
  load: (owner: number, signal: AbortSignal) => Promise<T>;
}) {
  const user = useUserStore();
  const identity = () =>
    JSON.stringify([
      authClient.getSessionVersion(),
      user.userInfo?.id,
      user.getRole(),
    ]);

  function start(owner: number) {
    const controller = new AbortController();
    const result = options.load(owner, controller.signal);
    // A failed read may precede READY. The normal refresh path reports it.
    void result.catch(() => {});
    return {
      owner,
      frame: options.frame(),
      frameKey: options.frameKey(),
      src: options.src(),
      identity: identity(),
      controller,
      result,
      claimed: false,
    };
  }
  let current: ReturnType<typeof start> | undefined;
  const cancel = () => {
    current?.controller.abort();
    current = undefined;
  };
  watch(
    [options.frame, options.owner, options.src, options.frameKey],
    ([frame, owner]) => {
      cancel();
      if (
        !frame ||
        !Number.isSafeInteger(owner) ||
        owner <= 0 ||
        options.skip()
      )
        return;
      current = start(owner);
    },
    // A route change can replace the id, frame key and DOM element together.
    { flush: "post" }
  );
  watch(identity, cancel, { flush: "sync" });
  const unsubscribe = authClient.onTokenChanged((_, { reason }) => {
    if (reason !== "refresh") cancel();
  });
  onScopeDispose(() => {
    unsubscribe();
    cancel();
  });

  async function consume(
    ticket: IframeInitializationTicket,
    apply: (data: T) => void
  ) {
    if (
      !current ||
      current.claimed ||
      current.owner !== ticket.owner ||
      current.frame !== ticket.frame ||
      current.frameKey !== ticket.frameKey ||
      current.src !== ticket.src ||
      current.identity !== identity()
    ) {
      cancel();
      current = start(ticket.owner);
    }
    const job = current;
    job.claimed = true;
    const abort = () => job.controller.abort();
    ticket.signal.addEventListener("abort", abort, { once: true });
    try {
      const data = await job.result;
      job.controller.signal.throwIfAborted();
      if (identity() !== job.identity)
        throw new Error("Editor account changed");
      // Apply in this same turn so no account switch can slip past the check.
      apply(data);
    } finally {
      ticket.signal.removeEventListener("abort", abort);
      if (current === job) current = undefined;
    }
  }

  return { consume, cancel };
}
