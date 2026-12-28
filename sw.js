/* عامل الخدمة: يخزّن هيكل التطبيق والبيانات، ويخزّن صفحات القرآن اللي اتفتحت */
const V = 'th-v4';
const SHELL = [
  './', 'index.html', 'style.css', 'app.js', 'data.json', 'geo.json', 'binaa.json', 'manifest.webmanifest',
  'icon-192.png', 'icon-512.png',
  'AmiriQuran-400-normal.woff2', 'Amiri-400-normal.woff2', 'Amiri-700-normal.woff2',
  'IBMPlexSansArabic-300-normal.woff2', 'IBMPlexSansArabic-400-normal.woff2',
  'IBMPlexSansArabic-500-normal.woff2', 'IBMPlexSansArabic-600-normal.woff2'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== V).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // صفحات القرآن والتفسير: من الكاش الأول، وبعدين الشبكة
  if (url.hostname === 'api.quran.com') {
    e.respondWith(
      caches.open(V + '-api').then(c =>
        c.match(req).then(hit => hit || fetch(req).then(res => {
          if (res && res.ok) c.put(req, res.clone());
          return res;
        }).catch(() => hit))
      )
    );
    return;
  }

  // الصوت: من الشبكة مباشرة
  if (url.hostname === 'everyayah.com') return;

  // صفحات التنقل: الشبكة أولاً عشان التحديثات تبان، والكاش لو مفيش نت
  if (req.mode === 'navigate') {
    e.respondWith(
      caches.open(V).then(c =>
        fetch(req, { cache: 'reload' })
          .then(res => { if (res && res.ok) c.put('index.html', res.clone()); return res; })
          .catch(() => c.match('index.html').then(hit => hit || c.match('./')))
      )
    );
    return;
  }

  // باقي الملفات: كاش أولاً مع تحديث في الخلفية
  e.respondWith(
    caches.open(V).then(c =>
      c.match(req).then(hit => {
        const net = fetch(req, { cache: 'reload' }).then(res => {
          if (res && res.ok && url.origin === location.origin) c.put(req, res.clone());
          return res;
        }).catch(() => hit);
        return hit || net;
      })
    )
  );
});
