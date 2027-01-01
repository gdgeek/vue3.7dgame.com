// Include the wait for the auth interceptor in the deadline. A slow refresh
// can outlive this read, but must not send its request after cancellation.
export const PLUGIN_READ_TIMEOUT = 8_000;

export async function pluginRead<T>(
  read: (signal: AbortSignal) => Promise<T>,
  owner?: AbortSignal
): Promise<T> {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (owner?.aborted) throw new DOMException("Cancelled", "AbortError");
  owner?.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(cancel, PLUGIN_READ_TIMEOUT);
  try {
    const cancelled = new Promise<never>((_, reject) => {
      controller.signal.addEventListener(
        "abort",
        () => reject(controller.signal.reason),
        { once: true }
      );
    });
    return await Promise.race([read(controller.signal), cancelled]);
  } finally {
    clearTimeout(timer);
    owner?.removeEventListener("abort", cancel);
  }
}
