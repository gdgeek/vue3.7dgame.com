import authClient from "./authClient";

// Keep the early response private to this document's bootstrap. In particular,
// permission guards must always make their own fresh request.
type Client = Pick<
  typeof authClient,
  "getAccessToken" | "getTokenInfo" | "getCurrentUser" | "onTokenChanged"
>;

export function createHomeProfile(client: Client) {
  let pending: ReturnType<typeof request> | undefined;

  function request(token: string, expires: number) {
    const controller = new AbortController();
    const cancel = () => controller.abort();
    let changed = false;
    const stop = client.onTokenChanged(() => {
      changed = true;
      cancel();
      pending = undefined;
      stop();
    });
    // A rejected request can finish before Vue mounts. Handle it immediately,
    // then let the regular bootstrap apply its 401 / temporary error policy.
    const result = client.getCurrentUser(controller.signal).then(
      (profile) => ({ profile }),
      (error: unknown) => ({ error })
    );
    return {
      stop,
      cancel,
      result,
      valid: () =>
        !changed && Date.now() < expires && token === client.getAccessToken(),
    };
  }

  function start({
    pathname,
    search,
    hash,
  }: Pick<Location, "pathname" | "search" | "hash">) {
    if (pending || pathname !== "/home/index" || search || hash) return;
    const info = client.getTokenInfo();
    // Leave near-expiry sessions on the existing refresh path.
    const expires = Date.parse(info?.expires ?? "");
    const token = client.getAccessToken();
    if (!token || !Number.isFinite(expires) || expires <= Date.now() + 15000)
      return;
    pending = request(token, expires);
  }

  async function read(...args: Parameters<Client["getCurrentUser"]>) {
    const [signal] = args;
    const early = pending;
    pending = undefined;
    if (!early) return client.getCurrentUser(...args);
    try {
      if (signal?.aborted) return;
      if (!early.valid()) return client.getCurrentUser(...args);
      signal?.addEventListener("abort", early.cancel, { once: true });
      const result = await early.result;
      // A stale 401 must not clear a different user's login either.
      if (signal?.aborted || !early.valid()) return;
      if ("error" in result) throw result.error;
      return result.profile;
    } finally {
      signal?.removeEventListener("abort", early.cancel);
      early.cancel();
      early.stop();
    }
  }

  return { start, read };
}

export const homeProfile = createHomeProfile(authClient);
