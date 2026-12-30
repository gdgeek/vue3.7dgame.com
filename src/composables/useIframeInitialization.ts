import { ref } from "vue";

type FrameState = {
  frame: HTMLIFrameElement | null | undefined;
  window: Window | null | undefined;
  owner: number;
  src: string;
  frameKey: number;
};

export type IframeInitializationTicket = FrameState & {
  generation: number;
  request: number;
  signal: AbortSignal;
};

/** PLUGIN_READY means a document can receive INIT, not that it has received one. */
export function useIframeInitialization(options: {
  frame: () => HTMLIFrameElement | null | undefined;
  owner: () => number;
  src: () => string;
  frameKey: () => number;
  sendInit: (payload: unknown) => string | undefined;
}) {
  const ready = ref(false);
  let initialized = false;
  let generation = 0;
  let request = 0;
  let controller: AbortController | undefined;
  const cancelPending = () => {
    controller?.abort();
    controller = undefined;
  };
  let documentId: string | null = null;
  let accepted: FrameState | null = null;

  const capture = (): FrameState => ({
    frame: options.frame(),
    window: options.frame()?.contentWindow,
    owner: options.owner(),
    src: options.src(),
    frameKey: options.frameKey(),
  });
  const matches = (state: FrameState) => {
    const current = capture();
    return Object.keys(current).every(
      (key) =>
        current[key as keyof FrameState] === state[key as keyof FrameState]
    );
  };
  const reset = () => {
    cancelPending();
    generation += 1;
    request += 1;
    accepted = null;
    documentId = null;
    initialized = false;
    ready.value = false;
  };
  const acceptReady = (payload: Record<string, unknown>) => {
    if (!payload || typeof payload !== "object" || Array.isArray(payload))
      return false;
    if (
      Object.hasOwn(payload, "documentId") &&
      (typeof payload.documentId !== "string" || !payload.documentId.trim())
    )
      return false;
    const nextDocumentId =
      typeof payload.documentId === "string" && payload.documentId.trim()
        ? payload.documentId
        : null;
    // A stable document nonce distinguishes reloads from duplicate notifications.
    // Older editors without a nonce remain supported once per known frame state.
    if (accepted && matches(accepted) && nextDocumentId === documentId) {
      return false;
    }
    reset();
    const state = capture();
    if (!state.window || !Number.isFinite(state.owner)) return false;
    accepted = state;
    documentId = nextDocumentId;
    return true;
  };
  const begin = (): IframeInitializationTicket | null => {
    if (!accepted || !matches(accepted)) return null;
    ready.value = false;
    cancelPending();
    controller = new AbortController();
    return {
      ...capture(),
      generation,
      request: ++request,
      signal: controller.signal,
    };
  };
  const isCurrent = (ticket: IframeInitializationTicket) =>
    !ticket.signal.aborted &&
    ticket.generation === generation &&
    ticket.request === request &&
    Boolean(accepted) &&
    matches(ticket);
  const send = (ticket: IframeInitializationTicket, payload: unknown) => {
    if (!isCurrent(ticket)) return false;
    // INIT may rotate the host session even if posting subsequently fails.
    initialized = false;
    ready.value = false;
    const messageId = options.sendInit(payload);
    initialized = Boolean(messageId) && isCurrent(ticket);
    ready.value = initialized;
    return ready.value;
  };
  const fail = (ticket: IframeInitializationTicket) => {
    if (!isCurrent(ticket)) return;
    // A failed API refresh leaves the previously initialized document intact.
    ready.value = initialized;
  };
  const isReady = () => ready.value && Boolean(accepted && matches(accepted));

  return {
    ready,
    getDocumentId: () => (isReady() ? documentId : null),
    // Only called after a session-bound live probe of the same document.
    resume: (nonce: string) => {
      if (!acceptReady({ documentId: nonce })) return false;
      initialized = true;
      ready.value = true;
      return true;
    },
    reset,
    cancelPending,
    acceptReady,
    begin,
    isCurrent,
    send,
    fail,
    isReady,
  };
}
