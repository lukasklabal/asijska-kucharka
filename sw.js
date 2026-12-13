/* Kuchařka – offline cache.
   Při KAŽDÉM nasazení zvednout verzi SHELL, jinak iPhone ukazuje starou verzi. */
const SHELL = 'kucharka-shell-v25';
const IMGS = 'kucharka-img-v1';
const FILES = ['./', 'index.html', 'system.css', 'app.css', 'app.js', 'data.json', 'manifest.webmanifest',
  'icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png',
  'fonts/fraunces-latin.woff2', 'fonts/fraunces-latin-ext.woff2', 'fonts/literata-latin-ext.woff2',
  'fonts/geist-latin.woff2', 'fonts/geist-latin-ext.woff2', 'fonts/geist-vietnamese.woff2'];

/* fotky receptů podle data.json – stáhnou se hned při instalaci */
async function precacheImages() {
  try {
    const d = await (await fetch('data.json', {cache: 'no-store'})).json();
    const urls = d.recipes.map(r => r.img).filter(Boolean)
      .concat(d.recipes.map(r => r.img && r.img.replace(/^img\//, 'img/t/')).filter(Boolean))
      .concat((d.sections || []).map(s => s.hero).filter(Boolean), d.cover ? [d.cover] : [])
      .concat((d.glossary || []).map(g => g.img).filter(Boolean), (d.glossary || []).map(g => g.img && g.img.replace(/^img\/g\//, 'img/g/t/')).filter(Boolean))
      .concat(Object.values(d.emptyImg || {}));
    const c = await caches.open(IMGS);
    await Promise.all(urls.map(async u => {
      if (await c.match(u)) return;
      try { const res = await fetch(u); if (res.ok) await c.put(u, res); } catch (e) {}
    }));
  } catch (e) {}
}

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(SHELL)
      .then(c => c.addAll(FILES.map(f => new Request(f, {cache: 'reload'}))))
      .then(precacheImages)
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks =>
    /* jen vlastní staré cache: na github.io sdílí origin víc projektů */
    Promise.all(ks.filter(k => k.indexOf('kucharka-') === 0 && k !== SHELL && k !== IMGS).map(k => caches.delete(k)))
  ).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  /* fotky: z cache, jinak ze sítě a uložit */
  if (/\.(webp|jpg|jpeg|png)$/i.test(url.pathname)) {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(IMGS).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => new Response('', {status: 504, statusText: 'offline'}))));
    return;
  }

  /* aplikace: z cache verze (rychle a offline), stránka se zkusí i ze sítě */
  if (req.mode === 'navigate') {
    e.respondWith(caches.match('index.html').then(hit => hit || fetch(req)).catch(() => caches.match('./')));
    return;
  }
  e.respondWith(caches.match(req, {ignoreSearch: true}).then(hit => hit || fetch(req).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(SHELL).then(c => c.put(req, copy)); }
    return res;
  })));
});
