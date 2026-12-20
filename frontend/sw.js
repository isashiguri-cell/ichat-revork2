const CACHE_NAME = "ichat-media-v2";

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", e => {
    e.waitUntil(
        caches.keys().then(keys =>
            Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
        ).then(() => self.clients.claim())
    );
});

self.addEventListener("fetch", e => {
    const url = new URL(e.request.url);
    if (e.request.method !== "GET") return;

    if (url.pathname.startsWith("/api/media/") || url.pathname.startsWith("/uploads/")) {
        e.respondWith(
            caches.open(CACHE_NAME).then(cache =>
                cache.match(e.request).then(cached => {
                    if (cached) return cached;
                    return fetch(e.request).then(res => {
                        if (res.ok && res.headers.get("content-type")?.startsWith("image/")) {
                            cache.put(e.request, res.clone());
                        }
                        return res;
                    });
                })
            )
        );
    }
});
