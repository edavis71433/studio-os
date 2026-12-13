const CACHE_NAME = 'dds-v19'; // bumped (builder item 264): the install list lost the pages that forward to the marketing site
// Builder item 264 (Nov 22 review): the install step stores these pages, and the whole
// install fails if any one can't be fetched. /about, /services, /work and /contact now
// forward to the Squarespace site (_redirects), whose answer a worker may not read, so
// in a new browser the worker never installed: no "install the app", no phone alerts.
// Only the app's own "not found" page is stored now. tests/presence/sw_precache_test.mjs
// reads this list and refuses any entry that forwards off this site.
const PRECACHE = [
  '/404.html'
];

// The marketing pages still served here, and nothing else (list item 64). The worker used
// to cache every page that wasn't on a hand-written list of app pages, so Settings,
// Customers and Send an update were served stale for one load after each deploy, and so
// would every new app page have been. Now a page is handled only if it is listed here:
// fresh from the network, the cached copy only when there is no connection. An unlisted
// page, every app page included, goes straight to the network. Paths _redirects sends off
// this site stay off this list (item 264: a forwarded page can't be read by the worker).
const NETWORK_FIRST = ['/', '/privacy', '/terms', '/accessibility', '/ai-disclaimer'];
// The Free Tools report page carries private data and versioned scripts: never from this cache.
const NEVER_CACHE = /^\/(report\/|site-review|ai-visibility)/;
// Pictures, icons and fonts keep their meaning across a deploy: served from the cache and
// refreshed behind it. Scripts and styles are not cached: a page and its script must come
// from the same deploy.
const STATIC_FILE = /\.(png|jpe?g|webp|avif|gif|svg|ico|woff2?)$/i;

self.addEventListener('install', function(e) {
  e.waitUntil(
    caches.open(CACHE_NAME).then(function(cache) {
      return cache.addAll(PRECACHE);
    }).then(function() {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function(e) {
  e.waitUntil(
    caches.keys().then(function(keys) {
      return Promise.all(
        keys.filter(function(k) { return k !== CACHE_NAME; })
            .map(function(k) { return caches.delete(k); })
      );
    }).then(function() {
      return self.clients.claim();
    })
  );
});

function keep(request, response) {
  if (response.ok) {
    var clone = response.clone();
    caches.open(CACHE_NAME).then(function(cache) { cache.put(request, clone); });
  }
  return response;
}

self.addEventListener('fetch', function(e) {
  if (e.request.method !== 'GET') return;
  var url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  if (NEVER_CACHE.test(url.pathname)) return;   // plain network, no cache lookups or puts

  var page = url.pathname.replace(/\.html$/, '').replace(/(.)\/$/, '$1');
  if (NETWORK_FIRST.indexOf(page) >= 0) {
    e.respondWith(
      fetch(e.request).then(function(response) { return keep(e.request, response); })
        .catch(function() { return caches.match(e.request); })
    );
    return;
  }
  if (STATIC_FILE.test(url.pathname)) {
    e.respondWith(
      caches.match(e.request).then(function(cached) {
        var fresh = fetch(e.request).then(function(response) { return keep(e.request, response); });
        return cached || fresh;
      })
    );
  }
  // anything else, every app page and script included: the network, untouched
});

// ── Web Push (Studio OS notifications) ───────────────────────────────────────
// Shows a notification when the platform pushes one (a lead waiting, an approval,
// a payment). Tapping it focuses/open the page that resolves it. Best-effort:
// if a push arrives without a body, we still show a calm generic notice.
self.addEventListener('push', function (e) {
  var data = {};
  try { data = e.data ? e.data.json() : {}; } catch (_) { try { data = { body: e.data.text() }; } catch (__) { data = {}; } }
  // builder item 488: a client's tap (a portal address) never says the platform's name; the server
  // titles it with their studio's name, and this is only the stand-in when a push comes without one
  var portal = /\/client\.html|\/portal(\.html)?(\/|\?|$)/.test(String(data.url || ''));
  var title = data.title || (portal ? 'Your client portal' : 'Studio OS');
  var opts = {
    body: data.body || 'Something needs a look.',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: data.tag || undefined,
    data: { url: data.url || (portal ? '/client.html' : '/today.html') },
  };
  e.waitUntil(self.registration.showNotification(title, opts));
});
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var url = (e.notification.data && e.notification.data.url) || '/today.html';
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
      // builder 728 (review 21 #1): a tab already on that page comes forward; any other tab is left as it
      // is (it may hold a half-written reply or the editor) and the page opens in a new one
      var want = new URL(url, self.location.origin).href;
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        if (c.url === want && 'focus' in c) return c.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(url);
    })
  );
});
