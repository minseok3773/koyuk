/* 새희망둥지 직원 교육 수강처(edu.html) 전용 서비스 워커
   - 범위(scope)는 ./edu.html 하나. 같은 폴더의 koyuk.html(직원교육관리)은 범위 밖이라 앱 창으로 잡히지 않는다.
   - edu.html, edu.webmanifest, 아이콘만 다룬다.
   - koyuk.html·외부 교육 사이트 등 그 밖의 요청에는 전혀 관여하지 않는다(응답을 가로채지 않음).
   - 네트워크 우선: 온라인이면 새 파일을 받아 캐시를 갱신하고, 오프라인일 때만 캐시를 쓴다. */
var EDU_CACHE_PREFIX = 'saehope-edu-';
var EDU_CACHE_NAME = EDU_CACHE_PREFIX + 'v1';
var EDU_ASSETS = [
  './edu.html',
  './edu.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];
var EDU_ASSET_KEYS = EDU_ASSETS.map(function (p) {
  var u = new URL(p, self.location.href);
  return u.origin + u.pathname;
});

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(EDU_CACHE_NAME)
      .then(function (cache) { return cache.addAll(EDU_ASSETS); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.filter(function (k) {
          return k.indexOf(EDU_CACHE_PREFIX) === 0 && k !== EDU_CACHE_NAME;
        }).map(function (k) { return caches.delete(k); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;
  if (EDU_ASSET_KEYS.indexOf(url.origin + url.pathname) < 0) return; /* 우리 목록이 아니면 손대지 않음 */

  event.respondWith(
    fetch(req)
      .then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(EDU_CACHE_NAME).then(function (cache) {
            cache.put(new Request(url.origin + url.pathname), copy);
          }).catch(function () {});
        }
        return res;
      })
      .catch(function () {
        return caches.open(EDU_CACHE_NAME).then(function (cache) {
          return cache.match(url.origin + url.pathname, { ignoreSearch: true });
        }).then(function (hit) {
          if (hit) return hit;
          return new Response('오프라인 상태입니다. 인터넷에 연결되면 다시 열 수 있습니다.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          });
        });
      })
  );
});
