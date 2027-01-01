import { describe, expect, it, vi } from "vitest";
import { createHomeProfile } from "@/services/auth/homeProfile";
import type { TokenChangedListener } from "@/services/auth/authClient";

function fixture() {
  const listeners = new Set<TokenChangedListener>();
  let token = "person-a";
  const getTokenInfo = vi.fn(() => ({
    token,
    accessToken: token,
    refreshToken: "test-only",
    expires: new Date(Date.now() + 60000).toISOString(),
  }));
  const getCurrentUser = vi.fn(async () => ({
    success: true as const,
    data: { id: 7, roles: [], perms: [], userData: null, userInfo: null },
  }));
  const read = createHomeProfile({
    getTokenInfo,
    getAccessToken: () => token,
    getCurrentUser,
    onTokenChanged(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  });
  return {
    ...read,
    listeners,
    getCurrentUser,
    getTokenInfo,
    change(next: string, notify = true) {
      token = next;
      if (notify)
        for (const fn of listeners)
          fn(null, { reason: "external", provider: "identity" });
    },
  };
}

const home = new URL("https://example.test/home/index");

describe("home bootstrap profile", () => {
  it("overlaps configuration, hands off one response, then always reads fresh", async () => {
    const f = fixture();
    f.start(home);
    f.start(home);
    expect(f.getCurrentUser).toHaveBeenCalledTimes(1);
    expect((await f.read())?.data.id).toBe(7);
    expect(f.listeners.size).toBe(0);
    expect(f.getCurrentUser).toHaveBeenCalledTimes(1);
    await f.read();
    expect(f.getCurrentUser).toHaveBeenCalledTimes(2);
  });

  it.each(["/web/index", "/home/index?callback=1", "/home/index#sso", "/sso"])(
    "skips %s",
    (path) => {
      const f = fixture();
      f.start(new URL(path, home.href));
      expect(f.getCurrentUser).not.toHaveBeenCalled();
    }
  );

  it("keeps missing, expired and near-expiry sessions on the normal login path", () => {
    const f = fixture();
    f.change("");
    f.start(home);
    f.change("person-a");
    for (const expires of [
      "",
      "2001-01-01",
      new Date(Date.now() + 1000).toISOString(),
    ]) {
      f.getTokenInfo.mockReturnValueOnce({ ...f.getTokenInfo(), expires });
      f.start(home);
    }
    expect(f.getCurrentUser).not.toHaveBeenCalled();
  });

  it("does not reuse a response across re-login with the same identity", async () => {
    const f = fixture();
    f.start(home);
    f.change("person-a");
    expect(f.listeners.size).toBe(0);
    await f.read();
    expect(f.getCurrentUser).toHaveBeenCalledTimes(2);
  });

  it.each([true, false])(
    "ignores a different session during handoff (notification %s)",
    async (notify) => {
      const f = fixture();
      f.start(home);
      const read = f.read();
      f.change("person-b", notify);
      expect(await read).toBeUndefined();
      expect(f.listeners.size).toBe(0);
    }
  );

  it("cancels a handed-off request when the store invalidates the profile", async () => {
    const f = fixture();
    const controller = new AbortController();
    f.start(home);
    const result = f.read(controller.signal);
    const [signal] = f.getCurrentUser.mock.calls[0] as unknown as [AbortSignal];
    controller.abort();
    expect(signal.aborted).toBe(true);
    expect(await result).toBeUndefined();
    expect(f.listeners.size).toBe(0);
  });

  it("forwards a current 401 but discards a late 401 from the old account", async () => {
    const error = { response: { status: 401 } };
    for (const same of [true, false]) {
      const f = fixture();
      f.getCurrentUser.mockRejectedValueOnce(error);
      f.start(home);
      await Promise.resolve();
      const result = f.read();
      if (!same) f.change("person-b");
      if (same) await expect(result).rejects.toBe(error);
      else expect(await result).toBeUndefined();
      expect(f.listeners.size).toBe(0);
    }
  });
});
