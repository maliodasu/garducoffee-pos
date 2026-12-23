const CACHE_NAME = 'gardu-coffee-pos-v1'

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const response = await fetch('/')
      const html = await response.clone().text()
      const assets = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
        .map((match) => match[1])
        .filter((path) => path.startsWith('/'))
      const cache = await caches.open(CACHE_NAME)
      await cache.put('/', response)
      await Promise.all(assets.map(async (path) => {
        try {
          const asset = await fetch(path)
          if (asset.ok) await cache.put(path, asset)
        } catch {
          // The application shell remains available if an optional asset fails.
        }
      }))
    })(),
  )
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) => Promise.all(
      names.filter((name) => name.startsWith('gardu-coffee-pos-') && name !== CACHE_NAME).map((name) => caches.delete(name)),
    )),
  )
  self.clients.claim()
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).then((response) => {
        const copy = response.clone()
        void caches.open(CACHE_NAME).then((cache) => cache.put('/', copy))
        return response
      }).catch(async () => (await caches.match('/')) || Response.error()),
    )
    return
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached
      return fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone()
          void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy))
        }
        return response
      })
    }),
  )
})
