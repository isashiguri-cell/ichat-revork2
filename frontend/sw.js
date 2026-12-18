const CACHE_NAME = "ichat-media-v1";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", e => {
    const url = new URL(e.request.url);
    if (e.request.method !== "GET") return;

    // Картинки с медиа-сервера кэшируем навсегда (Cache-First)
    if (url.pathname.startsWith("/api/media/") || url.pathname.startsWith("/uploads/")) {
        e.respondWith(
            caches.open(CACHE_NAME).then(cache =>
                cache.match(e.request).then(cached => {
                    if (cached) return cached;
                    return fetch(e.request).then(res => {
                        if (res.ok) cache.put(e.request, res.clone());
                        return res;
                    });
                })
            )
        );
    }
});
