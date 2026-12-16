/* Cross-origin isolation for GitHub Pages.
   Multi-threaded WebAssembly needs SharedArrayBuffer, which browsers only allow when the page is
   served with two headers (COOP and COEP). GitHub Pages can't set headers, so this service worker
   adds them to Zpeak's own files. Requests to other sites (Hugging Face, jsDelivr, Google Fonts)
   are left alone: they already allow cross-origin use (CORS). */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", e => {
  const req = e.request;
  if (new URL(req.url).origin !== self.location.origin) return;
  if (req.cache === "only-if-cached" && req.mode !== "same-origin") return;

  e.respondWith(fetch(req).then(res => {
    if (res.status === 0) return res;
    const headers = new Headers(res.headers);
    headers.set("Cross-Origin-Opener-Policy", "same-origin");
    headers.set("Cross-Origin-Embedder-Policy", "require-corp");
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  }));
});
