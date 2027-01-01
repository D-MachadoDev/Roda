const cacheName = "roda-static-icons";
const icons = ["/icon-192.png", "/icon-512.png", "/icon-maskable-512.png", "/apple-touch-icon.png"];
self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName);
      await Promise.all(
        icons.map(async (path) => {
          const response = await fetch(path, {
            cache: "no-store",
            credentials: "omit",
            redirect: "error",
          });
          if (response.ok && response.headers.get("Content-Type")?.startsWith("image/png")) {
            await cache.put(path, response);
          }
        }),
      );
    })(),
  );
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith("roda-static-") && key !== cacheName) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});
self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") event.waitUntil(self.skipWaiting());
});
function offline() {
  return new Response(
    `<!doctype html><html lang="es-CO"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Sin conexión · Roda</title>
<style>:root{color-scheme:light dark;font:100%/1.5 system-ui}html,body{width:100%;min-width:0}*{box-sizing:border-box}body{margin:0;min-height:100svh;display:flex;flex-direction:column;color:#20252b;background:#f6f5f1}header,footer{padding:1rem max(1rem,calc((100% - 64rem)/2))}header{width:100%;flex:none;min-height:64px;background:#1c1f24;color:white;display:flex;align-items:center;gap:.75rem;font-weight:800}footer{margin-top:auto;border-top:1px solid #919698;font-size:.875rem}main{background:white;border:1px solid #93989c;border-radius:.5rem}h1{font-size:1.5rem} @media(prefers-color-scheme:dark){header{background:#121519}body{background:#101720;color:#f6f6f2}main{background:#1e2832}}main{width:min(28rem,calc(100% - 2rem));overflow-wrap:anywhere;max-width:28rem;margin:clamp(1rem,10vh,6rem) auto;padding:1.25rem}a{display:inline-block;padding:.75rem 1rem;background:#f2ae1c;color:#181b20;font-weight:700;border-radius:5px}a + a{background:transparent;color:inherit;text-decoration:underline}a:focus-visible{outline:3px solid CanvasText;outline-offset:4px}#result{font-weight:650;border-inline-start:4px solid #d28a00;padding-inline-start:.75rem}#result:empty{display:none}</style></head>
<body><header><img alt="" width="36" height="36" src="/icon-192.png">Roda</header><main><h1>Sin conexión</h1><p>Necesitas conexión para ver tus órdenes. Revisa el wifi o los datos móviles.</p><p>Cuando recuperes la conexión, pulsa Reintentar para abrir esta misma página.</p><p id="result" role="status" aria-live="polite" aria-atomic="true"></p><a href="" id="retry" aria-describedby="result">Reintentar</a><a href="/">Ir al taller</a></main><footer>Roda · Registro de órdenes y seguimiento para talleres</footer>
<script>
const retry = document.getElementById("retry");
const result = document.getElementById("result");
if (history.state?.rodaRetry) {
  history.replaceState(null, "");
  result.textContent = "No se pudo abrir la página. Comprueba tu conexión y vuelve a intentarlo.";
  retry.focus();
}
retry.addEventListener("click", event => {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  history.replaceState({rodaRetry:true}, "");
  event.preventDefault();
  result.textContent = "Intentando abrir la página…";
  location.reload();
});
window.addEventListener("online", () => {
  result.textContent = "El dispositivo detectó una red. Pulsa Reintentar para abrir la página.";
});
window.addEventListener("offline", () => {
  result.textContent = "Se perdió la conexión. Revisa el wifi o los datos móviles.";
});
</script></body></html>`,
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      },
    },
  );
}
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (
    request.method !== "GET" ||
    url.origin !== self.location.origin ||
    /^\/api(?:\/|$)/.test(url.pathname)
  )
    return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request, { cache: "no-store" }).catch(offline));
  } else if (icons.includes(url.pathname) && !url.search) {
    event.respondWith(
      caches
        .open(cacheName)
        .then(async (cache) => (await cache.match(url.pathname)) ?? fetch(request)),
    );
  }
});
