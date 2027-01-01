(function () {
  const loopbackHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
  const page = window.location;
  if (page.protocol !== "http:" || !loopbackHosts.has(page.hostname)) return;

  function localProxyUrl(input) {
    let url;
    try {
      url = new URL(input, page.href);
    } catch {
      return input;
    }
    // The locked Unity build upgrades its loopback proxy URL to HTTPS.
    // Keep the request in this iframe's origin so its service worker handles it.
    if (
      url.protocol !== "https:" ||
      !loopbackHosts.has(url.hostname) ||
      url.port !== page.port ||
      url.pathname !== "/__xrugc_proxy__" ||
      url.username ||
      url.password
    ) {
      return input;
    }
    return page.origin + url.pathname + url.search;
  }

  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url, ...options) {
    return open.call(this, method, localProxyUrl(url), ...options);
  };

  const fetchResource = window.fetch;
  window.fetch = function (input, options) {
    const url = input instanceof Request ? input.url : input;
    const local = localProxyUrl(url);
    if (local === url) return fetchResource.call(this, input, options);
    const request = input instanceof Request ? new Request(local, input) : local;
    return fetchResource.call(this, request, options);
  };

  const media = HTMLMediaElement.prototype;
  const source = Object.getOwnPropertyDescriptor(media, "src");
  Object.defineProperty(media, "src", {
    ...source,
    set(url) {
      source.set.call(this, localProxyUrl(url));
    },
  });
})();
