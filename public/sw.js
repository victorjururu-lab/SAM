// Service Worker leve do SAM (PWA instalável no Android e iPhone)
const CACHE_NAME = "sam-pwa-v1";
const PRECACHE = ["/sam-logo.jpg", "/icons/icon-192.png", "/icons/icon-512.png", "/manifest.webmanifest"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Nunca intercepta rotas de API ou autenticação
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/__/")) return;

  // Imagens e ícones: cache-first com atualização em segundo plano
  if (url.pathname.startsWith("/icons/") || url.pathname === "/sam-logo.jpg") {
    event.respondWith(
      caches.match(req).then((cached) => cached || fetch(req))
    );
    return;
  }

  // Demais requisições: rede primeiro, fallback de cache se estiver offline
  event.respondWith(
    fetch(req).catch(() => caches.match(req))
  );
});
