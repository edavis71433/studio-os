// ── Builder 728 (review Dec 13, 21 #1): tapping a phone alert never takes over a tab in use ──
//   deno run --allow-read tests/presence/sw_tap_728_test.mjs
// Runs the real sw.js against a stand-in for the browser's service-worker world: the tap's
// handler is called with tabs open, and what it does to each tab is recorded.
const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const src = Deno.readTextFileSync(new URL('../../sw.js', import.meta.url));

function world(tabs) {
  const handlers = {}, did = [];
  const mk = (url) => ({ url, focus: () => { did.push(['focus', url]); return Promise.resolve(); }, navigate: (to) => { did.push(['navigate', url, to]); return Promise.resolve(); } });
  const self = {
    location: { origin: 'https://app.test' },
    addEventListener: (k, f) => { handlers[k] = f; },
    skipWaiting: () => {}, clients: { claim: () => Promise.resolve(), matchAll: () => Promise.resolve(tabs.map(mk)), openWindow: (u) => { did.push(['open', u]); return Promise.resolve(); } },
    registration: { showNotification: () => Promise.resolve() },
  };
  const caches = { open: () => Promise.resolve({ addAll: () => Promise.resolve(), put: () => Promise.resolve(), match: () => Promise.resolve(null) }), keys: () => Promise.resolve([]), delete: () => Promise.resolve(true), match: () => Promise.resolve(null) };
  new Function('self', 'caches', 'fetch', 'URL', src)(self, caches, () => Promise.reject(new Error('no network')), URL);
  return { tap: async (url) => { let p = null; handlers.notificationclick({ notification: { close() {}, data: { url } }, waitUntil: (x) => { p = x; } }); await p; return did; } };
}

{
  const did = await world(['https://app.test/presence.html', 'https://app.test/inbox.html']).tap('/client.html#messages');
  ok('1: no tab on that page: a new one opens, and no tab in use is sent elsewhere', JSON.stringify(did) === JSON.stringify([['open', '/client.html#messages']]), JSON.stringify(did));
}
{
  const did = await world(['https://app.test/presence.html', 'https://app.test/client.html#messages']).tap('/client.html#messages');
  ok('2: a tab already on that page comes forward, nothing else moves', JSON.stringify(did) === JSON.stringify([['focus', 'https://app.test/client.html#messages']]), JSON.stringify(did));
}

const passed = results.filter(Boolean).length;
console.log(`\n════ THE TAP (builder 728): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
