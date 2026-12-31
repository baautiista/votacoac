/* VotaCOAC · service worker. Mantiene la web disponible con mala cobertura y recibe los avisos push.
   Nunca guarda en caché las respuestas de /api: los votos y resultados siempre van al servidor. */
const VERSION = 'votacoac-2027-1';
const SHELL = ['/', '/manifest.json', '/icon-192.png', '/badge-96.png'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(VERSION).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const request = event.request; if (request.method !== 'GET') return;
  const url = new URL(request.url); if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') {
    // Primero la red (siempre la versión más reciente); sin conexión, la última portada guardada.
    event.respondWith(fetch(request).then(response => { if (response.ok) { const copy = response.clone(); caches.open(VERSION).then(c => c.put('/', copy)); } return response; }).catch(() => caches.match('/').then(r => r || Response.error())));
    return;
  }
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(caches.match(request).then(hit => hit || fetch(request).then(response => { if (response.ok) { const copy = response.clone(); caches.open(VERSION).then(c => c.put(request, copy)); } return response; })));
    return;
  }
  if (/\.(png|webp|svg|ico|json)$/.test(url.pathname)) {
    event.respondWith(caches.match(request).then(hit => { const network = fetch(request).then(response => { if (response.ok) { const copy = response.clone(); caches.open(VERSION).then(c => c.put(request, copy)); } return response; }).catch(() => hit); return hit || network; }));
  }
});

self.addEventListener('push', event => {
  let data = {}; try { data = event.data ? event.data.json() : {}; } catch { data = { title: 'VotaCOAC', body: event.data ? event.data.text() : '' }; }
  const title = data.title || 'VotaCOAC';
  event.waitUntil(self.registration.showNotification(title, { body: data.body || '', icon: '/icon-192.png', badge: '/badge-96.png', tag: data.tag || 'votacoac', renotify: false, lang: 'es', data: { url: data.url || '/' } }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const open = list.find(c => new URL(c.url).origin === self.location.origin);
    if (open) { open.focus(); return open.navigate ? open.navigate(target).catch(() => undefined) : undefined; }
    return self.clients.openWindow(target);
  }));
});

// Si el navegador renueva la suscripción, se vuelve a registrar con las mismas preferencias.
self.addEventListener('pushsubscriptionchange', event => {
  event.waitUntil((async () => {
    const old = event.oldSubscription; const key = old?.options?.applicationServerKey; if (!key) return;
    const headers = { 'Content-Type': 'application/json', 'X-Requested-With': 'VotaCOAC' };
    let prefs; try { prefs = (await (await fetch('/api/push/subscription', { method: 'POST', headers, credentials: 'same-origin', body: JSON.stringify({ endpoint: old.endpoint }) })).json()).prefs; } catch { prefs = undefined; }
    const fresh = event.newSubscription || await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    await fetch('/api/push/subscription', { method: 'PUT', headers, credentials: 'same-origin', body: JSON.stringify({ subscription: fresh.toJSON(), prefs }) });
    if (fresh.endpoint !== old.endpoint) await fetch('/api/push/subscription', { method: 'DELETE', headers, credentials: 'same-origin', body: JSON.stringify({ endpoint: old.endpoint }) });
  })());
});
