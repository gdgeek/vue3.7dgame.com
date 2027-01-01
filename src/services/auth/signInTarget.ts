import { isTransientProfileError } from "./profileRead";

export const PROFILE_RECOVERY_PATH = "/session/retry";

// The login response may be committed long before the profile and the
// destination's lazy components arrive. Tie that gap to this history entry.
// Never copy a credential or the redirect into storage or another URL.
const RESUME_WINDOW = 60_000;

export function hasPendingSignIn() {
  const started = window.history.state?.signInStartedAt;
  if (!Number.isFinite(started)) return false;
  const elapsed = Date.now() - started;
  return elapsed >= 0 && elapsed < RESUME_WINDOW;
}

function updatePendingSignIn(started?: number) {
  try {
    const state = { ...window.history.state };
    if (started === undefined) delete state.signInStartedAt;
    else state.signInStartedAt = started;
    window.history.replaceState(state, "");
  } catch {
    // A browser that blocks history updates can still complete sign-in.
  }
}

export function clearPendingSignIn() {
  if (window.history.state?.signInStartedAt !== undefined)
    updatePendingSignIn();
}

/** Keep encoded plugin routes intact, including nested query strings and hashes. */
export function signInTarget(redirect: unknown, fallback = "/home/index") {
  const target = typeof redirect === "string" ? redirect.trim() : "";
  if (
    !target.startsWith("/") ||
    target.startsWith("//") ||
    /[\\\u0000-\u001f\u007f]/.test(target)
  )
    return fallback;
  const url = new URL(target, window.location.origin);
  if (
    url.origin !== window.location.origin ||
    url.pathname.startsWith("//") ||
    /^\/(?:sso|session\/retry|site\/logout)(?:\/|$)/i.test(url.pathname)
  )
    return fallback;
  return url.pathname + url.search + url.hash;
}

// History state survives a reload without putting a private deep link in a
// second URL. It is validated again on use, then normal route guards run.
export function profileRecoveryRoute(target: unknown) {
  return {
    path: PROFILE_RECOVERY_PATH,
    state: { profileTarget: signInTarget(target) },
    replace: true,
  };
}

export async function afterSignIn(
  redirect: unknown,
  loadProfile: () => Promise<unknown>
) {
  const started = Date.now();
  updatePendingSignIn(started);
  const abandon = () => {
    if (window.history.state?.signInStartedAt === started) clearPendingSignIn();
  };
  try {
    if (!(await loadProfile())) {
      abandon();
      return;
    }
    return signInTarget(redirect);
  } catch (error) {
    if (isTransientProfileError(error)) return profileRecoveryRoute(redirect);
    abandon();
    throw error;
  }
}
