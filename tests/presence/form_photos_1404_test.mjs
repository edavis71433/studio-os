// ── A website form's photos on the visitor's own device (builder item 1404, Jan 1 2027) ──
// The page's real sender runs against a small stand-in for the page. Big photos are opened one at a time, because ten at
// once can take all the memory a phone has; all of them go, in order; and an iPhone isn't told that its own kind of photo
// is welcome, because it makes the JPEG itself then, while an older one can't open that kind in a page.
//   deno run --allow-read --allow-env tests/presence/form_photos_1404_test.mjs
const { senderJs } = await import('../../supabase/functions/presence/lib/site_send.ts');
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const EP = 'https://stub.local/forms/x/submit';

/** One form with one box for photos. Answers with what its box takes, what was sent, and how many photos were open at once. */
async function page({ agent, touch, photos = [] }) {
  const box = { name: 'photos', accept: 'image/jpeg,image/png,image/webp', files: photos, disabled: false }, on = {}, sent = [], seen = { open: 0, most: 0 };
  const node = () => ({ className: '', textContent: '', setAttribute() {}, append() {}, appendChild() {}, focus() {}, getContext: () => ({ fillRect() {}, drawImage() {} }), toBlob: (cb) => setTimeout(() => { seen.open--; cb(new Blob(['small'])); }, 1) });
  const at = { action: EP }, say = node();
  const form = { elements: [], style: {}, getAttribute: (k) => at[k] ?? null, setAttribute: (k, v) => { at[k] = v; }, removeAttribute: (k) => { delete at[k]; }, appendChild() {}, before() {}, dispatchEvent() {},
    querySelector: (q) => (q === '.ps-note' ? say : null), querySelectorAll: (q) => (q === 'input[type=file]' ? [box] : []) };
  const doc = { body: { getAttribute: () => null }, createElement: node, addEventListener: (k, fn) => { on[k] = fn; }, querySelectorAll: () => [form] };
  class Picture { naturalWidth = 4000; naturalHeight = 3000; set src(_v) { seen.open++; seen.most = Math.max(seen.most, seen.open); setTimeout(() => this.onload(), 1); } }
  class Xhr { upload = {}; open() {} setRequestHeader() {} send(fd) { sent.push(fd); this.status = 200; this.responseText = '{"data":{"ok":true}}'; setTimeout(() => this.onload(), 0); } }
  class Words extends FormData { constructor() { super(); } }
  const win = { fetch: () => {}, FormData, XMLHttpRequest: Xhr, AbortController };
  const soon = (fn, ms) => (ms > 10_000 ? 0 : setTimeout(fn, Math.min(ms || 0, 2)));   // the sender's short waits pass at once, and its giving up never comes
  new Function('window', 'document', 'navigator', 'Image', 'XMLHttpRequest', 'FormData', 'fetch', 'location', 'CustomEvent', 'setTimeout', senderJs(EP))(
    win, doc, { userAgent: agent, maxTouchPoints: touch }, Picture, Xhr, Words, async () => new Response('{"data":{"ticket":"t"}}', { status: 200 }), { pathname: '/' }, class {}, soon);
  if (photos.length) {
    on.submit({ target: form, preventDefault() {} });
    for (let i = 0; i < 400 && !sent.length; i++) await new Promise((r) => setTimeout(r, 10));
  }
  return { accept: box.accept, sent: sent[0] ? sent[0].getAll('photos').map((f) => `${f.name} ${f.type} ${f.size}`) : null, most: seen.most, said: say.textContent };
}
const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 Version/16.6 Mobile/15E148 Safari/604.1';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.4 Safari/605.1.15';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36';
const big = (n) => { const f = new File(['x'], `yard-${n}.jpg`, { type: 'image/jpeg' }); Object.defineProperty(f, 'size', { value: 12 * 1024 * 1024 }); return f; };

const five = await page({ agent: PHONE, touch: 5, photos: [1, 2, 3, 4, 5].map(big) });
ok('five big photos are opened one at a time', five.most === 1, `${five.most} at once`);
ok('…and all five go, made smaller, in the order they were picked', JSON.stringify(five.sent) === JSON.stringify([1, 2, 3, 4, 5].map((n) => `yard-${n}.jpg image/jpeg 5`)), JSON.stringify(five));
ok('an iPhone isn’t told that its own kind is welcome, so it makes the JPEG itself', !/hei[cf]/.test((await page({ agent: PHONE, touch: 5 })).accept));
ok('…nor is an iPad, which calls itself a Mac', !/hei[cf]/.test((await page({ agent: MAC, touch: 5 })).accept));
ok('a Mac and a PC may pick one, and it is made a JPEG in the page', /\.heic/.test((await page({ agent: MAC, touch: 0 })).accept) && /\.heic/.test((await page({ agent: WINDOWS, touch: 10 })).accept));

console.log(`\n════ FORM PHOTOS (1404): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) Deno.exit(1);
