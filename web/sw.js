const name = "pairmargin-shell-v2"
const files = ["/", "/styles.css", "/app.js", "/reader.js", "/model.js", "/store.js", "/mark.svg"]

self.addEventListener("install", event => {
  event.waitUntil(caches.open(name).then(cache => cache.addAll(files)))
})

self.addEventListener("activate", event => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener("fetch", event => {
  const url = new URL(event.request.url)
  if (url.origin !== self.location.origin || event.request.method !== "GET" ||
      !files.includes(url.pathname)) return
  event.respondWith(fetch(event.request).catch(async () => {
    const cache = await caches.open(name)
    return await cache.match(url.pathname) ?? Response.error()
  }))
})
