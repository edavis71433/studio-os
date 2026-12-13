// Not a test itself (the sweep runs *_test.mjs only). Runs the visit counter that lib/visits.ts
// writes into every page, in a stand-in browser, and says what it did: the visits it sent, every
// write to this browser's storage, and the address it left in the address bar (builder item 377).
//   runTracker(trackerScript(SITE, BASE), { search: '?dds-nocount=1', store: {} })
export function runTracker(tag, { search = '', store = {}, path = '/menu/', hash = '', dnt = false, gpc = false } = {}) {
  const js = String(tag).replace(/^<script[^>]*>/, '').replace(/<\/script>$/, '');
  const sent = [], writes = [];
  let address = null;
  const localStorage = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { writes.push(['set', k, String(v)]); store[k] = String(v); },
    removeItem: (k) => { writes.push(['remove', k]); delete store[k]; },
  };
  const location = { search, pathname: path, hash, host: 'bistro.example' };
  const history = { state: null, replaceState: (_state, _title, url) => { address = url; } };
  const navigator = { doNotTrack: dnt ? '1' : null, globalPrivacyControl: gpc, sendBeacon: (_u, body) => { sent.push(JSON.parse(body)); return true; } };
  const document = { referrer: '', visibilityState: 'visible', addEventListener() {} };
  function PerformanceObserver() { return { observe() {} }; }
  new Function('navigator', 'window', 'location', 'localStorage', 'history', 'document', 'addEventListener', 'PerformanceObserver', js)(
    navigator, { doNotTrack: null }, location, localStorage, history, document, () => {}, PerformanceObserver);
  return { sent, writes, address, store };
}
