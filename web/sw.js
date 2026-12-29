const base = new URL(self.registration.scope)
const prefix = "pairmargin:" + base.pathname + ":"
const name = prefix + manifest.version
const paths = new Set(manifest.files.map(file => new URL(file === "index.html" ? "./" : file, base).pathname))

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(name)
    await cache.addAll([...paths].map(path => new Request(path, { cache: "reload" })))
    await self.skipWaiting()
  })())
})

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== name && /^[a-f0-9]{64}$/.test(key.slice(prefix.length))) {
        await caches.delete(key)
      }
    }
    await self.clients.claim()
  })())
})

self.addEventListener("fetch", event => {
  const { request } = event
  const url = new URL(request.url)
  const path = url.pathname === base.pathname + "index.html" ? base.pathname : url.pathname
  if (request.method !== "GET" || url.origin !== base.origin || !paths.has(path)) return
  event.respondWith((async () => {
    const cache = await caches.open(name)
    return await cache.match(path) ?? fetch(request)
  })())
})
