// Service Worker do SAM (PWA instalável no Android, iPhone e Desktop com suporte offline real)
const CACHE_NAME = "sam-pwa-v3";
const PRECACHE = [
  "/",
  "/sam-logo.jpg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/manifest.webmanifest",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE))
      .catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

async function putInCache(req, res) {
  try {
    if (res && res.ok && res.type === "basic") {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(req, res.clone());
    }
  } catch {
    /* ignora erros de quota de cache */
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Nunca intercepta rotas de API ou autenticação
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/__/")) return;

  // Ativos imutáveis do Next.js, imagens e ícones: cache-first preenchendo cache na 1ª visita
  if (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/sam-logo.jpg"
  ) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req)
          .then((res) => {
            void putInCache(req, res);
            return res;
          })
          .catch(() => new Response("", { status: 503 }));
      })
    );
    return;
  }

  // Navegação de páginas: rede primeiro com atualização de cache, fallback offline para a página ou "/"
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          void putInCache(req, res);
          return res;
        })
        .catch(async () => {
          const exact = await caches.match(req);
          if (exact) return exact;
          const root = await caches.match("/");
          if (root) return root;
          return new Response(
            "<!doctype html><html><body style='font-family:sans-serif;padding:24px'><h2>SAM Offline</h2><p>Abra o SAM uma vez com internet para salvar o app neste dispositivo.</p></body></html>",
            { headers: { "Content-Type": "text/html; charset=utf-8" } }
          );
        })
    );
    return;
  }

  // Demais requisições same-origin: rede primeiro, grava no cache e faz fallback se estiver offline
  event.respondWith(
    fetch(req)
      .then((res) => {
        void putInCache(req, res);
        return res;
      })
      .catch(() => caches.match(req).then((r) => r || new Response("", { status: 503 })))
  );
});
