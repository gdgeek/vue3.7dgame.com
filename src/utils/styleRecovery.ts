// Vite records a stylesheet as seen before its request finishes. Retrying the
// route alone can therefore render an unstyled page. Keep the original link,
// its cascade position, CSP/SRI attributes and the pending import's listeners.
function isBuildStyle(link: HTMLLinkElement) {
  if (link.rel !== "stylesheet" || link.disabled || !link.href) return false;
  if (!link.href.startsWith(location.origin + "/css/")) return false;
  const url = new URL(link.href);
  return (
    url.origin === location.origin &&
    /^\/css\/[\w.-]+\.[\w-]{8}\.css$/.test(url.pathname)
  );
}

function missingStyle(link: HTMLLinkElement) {
  if (!link.isConnected || !isBuildStyle(link)) return false;
  try {
    // Failed requests may still expose an empty CSSStyleSheet.
    return !link.sheet?.cssRules.length;
  } catch {
    // An opaque redirect isn't a retriable build asset.
    return false;
  }
}

export function installStyleRecovery() {
  const tried = new WeakSet<HTMLLinkElement>();
  const pending = new Set<number>();
  // Only an unresolved HTML entry style can delay the initial mount.
  // Do not wait for window.load on a normal, styled page.
  const initial = new Set(
    Array.from(
      document.head.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')
    ).filter(missingStyle)
  );
  let complete!: (success: boolean) => void;
  let failed = false;
  const ready = new Promise<boolean>((resolve) => {
    complete = resolve;
    if (!initial.size) resolve(true);
  });

  function settle(link: HTMLLinkElement, success: boolean) {
    if (!initial.delete(link)) return;
    if (!success) failed = true;
    if (!initial.size) complete(!failed);
  }

  function onLoad(event: Event) {
    if (event.target instanceof HTMLLinkElement) settle(event.target, true);
  }

  function retry(link: HTMLLinkElement) {
    if (tried.has(link)) return false;
    tried.add(link);
    const href = link.getAttribute("href")!;
    const timer = window.setTimeout(() => {
      pending.delete(timer);
      if (
        !link.isConnected ||
        !isBuildStyle(link) ||
        link.getAttribute("href") !== href
      ) {
        settle(link, true);
        return;
      }
      link.removeAttribute("href");
      link.setAttribute("href", href);
    }, 350);
    pending.add(timer);
    return true;
  }

  function onError(event: Event) {
    const link = event.target;
    if (!(link instanceof HTMLLinkElement) || !isBuildStyle(link)) return;
    // Let the loader receive the second attempt's real load/error event.
    if (retry(link)) event.stopPropagation();
    else {
      if (!link.hasAttribute("data-failed-style"))
        link.setAttribute(
          "data-failed-style",
          initial.has(link) ? "entry" : "route"
        );
      settle(link, false);
    }
  }

  function checkEntry() {
    // An entry stylesheet can fail before the module script executes.
    for (const link of initial) {
      if (missingStyle(link)) retry(link);
      else settle(link, true);
    }
  }

  window.addEventListener("error", onError, true);
  if (initial.size) {
    document.addEventListener("load", onLoad, true);
    void ready.then(() => document.removeEventListener("load", onLoad, true));
    if (document.readyState === "complete") checkEntry();
    else window.addEventListener("load", checkEntry, { once: true });
  }
  function dispose() {
    complete(false);
    window.removeEventListener("load", checkEntry);
    window.removeEventListener("error", onError, true);
    for (const timer of pending) window.clearTimeout(timer);
    pending.clear();
  }
  return { ready, dispose };
}

// Keep the small inline startup screen available even when no application
// style loaded. The router and session have already initialized at this point.
export function waitForEntryStyleRetry(message: string, label: string) {
  const startup = document.getElementById("app-startup");
  const button = startup?.querySelector("button");
  const text = startup?.querySelector("p");
  if (!startup || !button || !text) throw new Error("Missing startup screen");
  const reload = button.onclick;
  startup.dataset.failed = "true";
  text.textContent = message;
  button.textContent = label;
  return new Promise<void>((resolve) => {
    button.onclick = async () => {
      if (button.disabled) return;
      button.disabled = true;
      try {
        await retryFailedStyles("entry");
        button.onclick = reload;
        resolve();
      } catch {
        // A persistent error leaves the same explicit action available.
      } finally {
        button.disabled = false;
      }
    };
  });
}

// A new navigation can reuse a failed Vue Router record. Vite won't preload
// its styles twice, so restore the original same-origin links before import.
export async function retryFailedStyles(scope: "route" | "entry" = "route") {
  const failed = document.head.querySelectorAll<HTMLLinkElement>(
    `link[data-failed-style="${scope}"]`
  );
  await Promise.all(
    Array.from(failed)
      .filter(isBuildStyle)
      .map(
        (link) =>
          new Promise<void>((resolve, reject) => {
            function finish() {
              clearTimeout(timer);
              link.removeEventListener("load", loaded);
              link.removeEventListener("error", unavailable);
            }
            function loaded() {
              finish();
              link.removeAttribute("data-failed-style");
              resolve();
            }
            function unavailable() {
              finish();
              reject(new Error("Unable to preload CSS"));
            }
            const timer = setTimeout(unavailable, 8000);
            link.addEventListener("load", loaded);
            link.addEventListener("error", unavailable);
            const href = link.href;
            link.removeAttribute("href");
            link.href = href;
          })
      )
  );
}
