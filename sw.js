// Keeps a copy of everything the page has loaded, so it opens without a connection next time.
const COPY = "hacek-1";
addEventListener("activate", (e) => e.waitUntil(caches.keys().then((all) => Promise.all(all.filter((k) => k.startsWith("hacek-") && k !== COPY).map((k) => caches.delete(k))))));
addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const copy = await caches.open(COPY);
    try {
      const r = await fetch(e.request);
      if (r.ok) e.waitUntil(copy.put(e.request, r.clone()));
      return r;
    } catch (err) {
      const r = await copy.match(e.request, { ignoreSearch: true });
      if (r) return r;
      throw err;
    }
  })());
});
