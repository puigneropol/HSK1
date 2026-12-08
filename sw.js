// Service worker: la app funciona sin conexión.
// App (html, datos, iconos) se precachea; los audios se guardan al escucharlos
// o todos de golpe con el botón «Descargar para usar sin conexión».
const APP = 'hsk1-app-v1';
const AUDIO = 'hsk1-audio-v1';
const CORE = ['./', './index.html', './data.json', './manifest.json', './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(APP).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== APP && k !== AUDIO).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Safari pide el audio por trozos (Range). Respondemos 206 a partir del archivo completo en caché.
async function rangeResponse(req, full) {
  const range = req.headers.get('range');
  const buf = await full.arrayBuffer();
  if (!range) return new Response(buf, { status: 200, headers: { 'Content-Type': 'audio/mpeg', 'Content-Length': buf.byteLength, 'Accept-Ranges': 'bytes' } });
  const m = /bytes=(\d*)-(\d*)/.exec(range);
  let start = m && m[1] ? +m[1] : 0;
  let end = m && m[2] ? +m[2] : buf.byteLength - 1;
  if (m && !m[1] && m[2]) { start = buf.byteLength - +m[2]; end = buf.byteLength - 1; }
  end = Math.min(end, buf.byteLength - 1);
  return new Response(buf.slice(start, end + 1), {
    status: 206,
    headers: { 'Content-Type': 'audio/mpeg', 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${buf.byteLength}`, 'Accept-Ranges': 'bytes' }
  });
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || e.request.method !== 'GET') return;
  if (url.pathname.endsWith('.mp3')) {
    e.respondWith((async () => {
      const key = url.origin + url.pathname;
      const cache = await caches.open(AUDIO);
      let full = await cache.match(key);
      if (!full) {
        try {
          const r = await fetch(key);
          if (r.ok) { await cache.put(key, r.clone()); full = r; }
          else return r;
        } catch (err) { return new Response('', { status: 504 }); }
      }
      return rangeResponse(e.request, full);
    })());
    return;
  }
  // App: primero red (para recibir actualizaciones), si no hay, caché.
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const c = r.clone(); caches.open(APP).then(ca => ca.put(e.request, c)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('./index.html'))));
});
