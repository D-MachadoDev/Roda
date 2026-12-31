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
<style>:root{color-scheme:light dark;font:100%/1.5 system-ui}body{margin:0;border-top:5px solid #f2ae1c}main{max-width:28rem;margin:12vh auto;padding:1.25rem}a{display:inline-block;padding:.75rem 1rem;background:#f2ae1c;color:#181b20;font-weight:700;border-radius:5px}a:focus-visible{outline:3px solid CanvasText;outline-offset:4px}</style></head>
<body><main><strong>Roda</strong><h1>Sin conexión</h1><p>Vuelve a conectarte para consultar la orden o entrar al taller.</p><a href="">Reintentar</a></main></body></html>`,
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
