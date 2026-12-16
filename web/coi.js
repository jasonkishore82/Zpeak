/* Registers coi-sw.js and reloads once, so the page is served with the isolation headers
   and the voice model can use several CPU cores. If isolation still isn't available
   (an old browser, or a private window without service workers), Zpeak runs on one core. */
(function () {
  if (window.crossOriginIsolated || !window.isSecureContext || !("serviceWorker" in navigator)) return;
  const KEY = "zpeak.coi.reloaded";
  navigator.serviceWorker.register("coi-sw.js").then(() => navigator.serviceWorker.ready).then(() => {
    if (sessionStorage.getItem(KEY)) return; // tried once this session; don't loop
    sessionStorage.setItem(KEY, "1");
    location.reload();
  }).catch(err => console.warn("Zpeak: multi-threading not available.", err));
})();
