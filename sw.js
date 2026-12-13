/* Service worker : met en cache l'application elle-même (jamais les données) pour un usage hors ligne. */
const CACHE = 'desserte-app-v10';
const ASSETS = [
  './', 'index.html', 'styles.css', 'app.js', 'lib/core.js', 'lib/store.js',
  'vendor/xlsx.full.min.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png', 'referentiels/correspondance_proposee_A_VALIDER.xlsx'
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  // réseau d'abord (mises à jour), cache en secours (hors ligne)
  e.respondWith(
    // no-cache : toujours revalider auprès du serveur, pour ne jamais mélanger d'anciens et de nouveaux fichiers.
    fetch(e.request, { cache: 'no-cache' }).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});
