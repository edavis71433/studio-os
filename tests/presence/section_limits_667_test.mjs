// Builder item 667: words past a section's limit were cut on the live page while its panel showed them all.
//   deno run --allow-read --allow-env --allow-net tests/presence/section_limits_667_test.mjs
// The editor's panel counts against one table (IPE_CAPS in presence-edit.js). This asks the server's own section check
// where it really cuts, field by field, with one very long word, so the two can't drift apart. Made-up words only.
import { editorSource } from './editor_source.mjs';
const P = '../../supabase/functions/presence';
let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => { if (cond) { pass++; console.log('PASS ', name); } else { fail++; console.log('FAIL ', name, detail ? ` (${detail})` : ''); } };
const { validateBlocks, REALIZED_BLOCK_TYPES } = await import(`${P}/lib/site_blocks.ts`);
const src = editorSource();
const piece = (head, end) => { const i = src.indexOf(head); return i < 0 ? '' : src.slice(i, src.indexOf(end, i) + end.length); };
const { ipeCapFor } = new Function(`${piece('const IPE_CAPS = {', '\n};')}\n${piece('function ipeCapFor(', '\n}')}\nreturn { ipeCapFor };`)();

const ID = '99999999-0000-4000-8000-000000000001', ID2 = '99999999-0000-4000-8000-000000000002', LINK = 'https://example.com/page';
const button = { label: 'Go', url: LINK };
/** One whole section of each kind, with something in every field a person can type words into. */
const WHOLE = {
  features: { items: [{ title: 'A', text: 'B' }] }, stats: { items: [{ value: '1', label: 'A' }] },
  team: { members: [{ name: 'A', role: 'B', bio: 'C' }] }, process: { steps: [{ step: 'A', detail: 'B' }] },
  pricing: { tiers: [{ name: 'A', price_text: '$1', features: ['x'] }] }, certifications: { items: [{ name: 'A', issuer: 'B' }] },
  service_areas: { areas: ['A'] }, cta: { text: 'A', button: 'B', url: LINK },
  gallery: { image_ids: [ID], captions: ['A'] }, before_after: { items: [{ before_id: ID, after_id: ID2, caption: 'A' }] },
  video: { url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', caption: 'A' }, partners: { image_ids: [ID] },
  reviews: { rating: 4.9, count: 12, source: 'A' }, reviews_wall: { max: 12 }, appointment: { text: 'A', button: 'B', url: LINK },
  booking: { intro: 'A' }, newsletter: { text: 'A', button: 'B', url: LINK }, social: { links: [{ network: 'instagram', url: LINK }] },
  events: { items: [{ name: 'A', date: '2027-01-01', time: 'B', detail: 'C', place: 'D' }] }, map: { address: 'A' },
  richtext: { body: 'A' }, image: { image_id: ID, caption: 'A', alt: 'B' },
  image_text: { image_id: ID, body: 'A', button, number: '1', number_label: 'B' }, accordion: { items: [{ summary: 'A', body: 'B' }], intro: 'C' },
  tabs: { tabs: [{ label: 'A', body: 'B' }, { label: 'C', body: 'D' }] }, carousel: { slides: [{ image_id: ID, caption: 'A' }, { image_id: ID2, caption: 'B' }] },
  progress: { items: [{ label: 'A', percent: 50 }] }, buttons: { buttons: [button] }, divider: {},
  form: { id: 'ask', kind: 'contact', submit_label: 'A', confirmation_text: 'B', fields: [{ key: 'email', label: 'C', type: 'email', help: 'D' }, { key: 'pick', label: 'E', type: 'select', choices: ['F', 'G'] }] },
  columns: { columns: [{ body: 'A', button }, { body: 'B' }] }, cards: { cards: [{ heading: 'A', text: 'B' }] },
  download: { file_id: ID, label: 'A' }, toc: {}, title: { subtitle: 'B' }, link_list: { links: [button] }, table: { headers: ['A', 'B'], rows: [['C', 'D']] },
  spotlight: { image_id: ID, eyebrow: 'B', body: 'C', button }, tool: { name: 'A', url: LINK, intro: 'B', button: 'C' },
  stack: { items: [{ kind: 'heading', text: 'A' }, { kind: 'text', body: 'B' }, { kind: 'image', image_id: ID, caption: 'C', alt: 'D' }, { kind: 'button', buttons: [button] }, { kind: 'video', url: LINK, caption: 'E' }, { kind: 'map', address: 'F' }] },
};
const sample = (type) => ({ type, title: 'T', ...structuredClone(WHOLE[type]) });
const missing = REALIZED_BLOCK_TYPES.filter((t) => !WHOLE[t] && t !== 'freeform');   // the editor has no panel for a free-form one
ok('667: every kind of section the page can draw is tried here', !missing.length, missing.join(', '));

// not words: ids, dates, a link's address, a form question's own key and kind. A tool's name is the studio's own entry.
const SKIP = /(^|\.)(type|kind|key|network|date|url|id|[a-z]*_ids?|image_ids\.\d+)$|^name$/;
const leaves = (x, at = []) => (typeof x === 'string' ? [at.join('.')] : x && typeof x === 'object' ? Object.entries(x).flatMap(([k, v]) => leaves(v, [...at, k])) : []);
const get = (x, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), x);
const put = (x, path, v) => { const ks = path.split('.'), last = ks.pop(); ks.reduce((o, k) => o[k], x)[last] = v; return x; };
const drawn = (raw) => { const r = validateBlocks([raw]); return (r.blocks || r)[0]; };
/** Where the page cuts this field: the check's own answer. Null for a field it never shows. */
const pageCap = (type, path) => { const v = get(drawn(put(sample(type), path, 'x'.repeat(30000))), path); return typeof v === 'string' && /^x+…?$/.test(v) ? v.length : null; };
const wrong = [], none = [];
let tried = 0;
for (const type of Object.keys(WHOLE)) {
  for (const path of leaves(sample(type)).filter((p) => !SKIP.test(p))) {
    const cap = pageCap(type, path), here = ipeCapFor(type, path); tried++;
    if (cap === null) { if (here !== null && path !== 'title') none.push(`${type}.${path}: the editor says ${here}, the page never shows it`); }
    else if (cap !== here) wrong.push(`${type}.${path}: the page cuts at ${cap}, the editor says ${here}`);
  }
}
ok(`667: the editor counts against the limit the page is cut at (${tried} fields)`, tried > 80 && !wrong.length, wrong.join('; '));
ok('667: and against none for words the page never shows', !none.length, none.join('; '));

// ═══ a cut never ends inside an emoji (review of Dec 22, 16): the page shows half of one as a box, and the database refuses it ═══
{
  const half = [];
  let asked = 0;
  for (const type of Object.keys(WHOLE)) {
    for (const path of leaves(sample(type)).filter((p) => !SKIP.test(p))) {
      const cap = pageCap(type, path);
      if (cap === null) continue;
      // the emoji's first half as the last letter kept, where words end plainly and where they end with "…"
      for (const at of [cap - 1, cap - 2]) {
        const got = get(drawn(put(sample(type), path, 'x'.repeat(at) + '\u{1F600}'.repeat(30))), path); asked++;
        if (typeof got !== 'string' || !got.isWellFormed() || !got.startsWith('x'.repeat(at)) || got.length > cap) half.push(`${type}.${path}: ${JSON.stringify(String(got).slice(-4))}`);
      }
    }
  }
  ok(`a cut never ends inside an emoji, in any of the boxes (${asked} tried)`, asked > 160 && !half.length, half.join('; '));
  const pair = '\u{1F469}\u{1F3FD}\u200D\u2764\uFE0F\u200D\u{1F48B}\u200D\u{1F468}\u{1F3FF}';   // one emoji of 15 letters: an icon is 12
  const icon = drawn({ type: 'features', items: [{ title: 'A', icon: pair }] }).items[0].icon;
  ok('and neither does an icon that is one long emoji', icon.isWellFormed() && icon.length > 0 && pair.startsWith(icon), JSON.stringify(icon));
}

// ═══ the count itself: spaces and blank lines count the way the page's own check counts them ═══
{
  const { capLen, capSays } = new Function(`${piece('function capLen(', '\n}')}\n${piece('function capSays(', '\n}')}\nreturn { capLen: typeof capLen === 'function' ? capLen : () => -1, capSays: typeof capSays === 'function' ? capSays : () => [] };`)();
  const messy = '  Two   spaces,\ta tab \r\n\r\n\r\n\r\nthree blank lines  \n and an end.  ';
  ok('667: a box of paragraphs counts as the page does', capLen(messy, true) === drawn({ type: 'richtext', body: messy }).body.length, `${capLen(messy, true)} here, ${drawn({ type: 'richtext', body: messy }).body.length} on the page`);
  ok('667: and so does a box of one line', capLen(messy, false) === drawn({ type: 'cta', text: messy }).text.length, `${capLen(messy, false)} here, ${drawn({ type: 'cta', text: messy }).text.length} on the page`);
  ok('667: far from its limit a box says nothing', JSON.stringify(capSays(17999, 20000)) === '["",""]', JSON.stringify(capSays(17999, 20000)));
  ok('667: close to it, how much is used', JSON.stringify(capSays(18000, 20000)) === '["18,000 of 20,000 characters used.","Almost full."]', JSON.stringify(capSays(18000, 20000)));
  ok('667: at it, that it’s full', JSON.stringify(capSays(40, 40)) === '["40 of 40 characters used.","Full."]', JSON.stringify(capSays(40, 40)));
  ok('667: past it, what happens to the rest', JSON.stringify(capSays(20412, 20000)) === '["20,412 of 20,000 characters used.","The last words are left off your page."]', JSON.stringify(capSays(20412, 20000)));
}

// ═══ a link is an address: cut short it leads nowhere, so a long one is kept whole ═══
{
  const long = 'https://maps.example.com/dir/?api=1&destination=' + 'a'.repeat(1500);
  const cut = [];
  for (const type of Object.keys(WHOLE)) {
    const s = sample(type);
    const paths = [...leaves(s).filter((p) => /(^|\.)url$/.test(p)), ...({ image: ['link'], map: ['directions_url'], cards: ['cards.0.link'], partners: ['links.0'], gallery: ['follow'], events: ['items.0.url'], stack: ['items.2.link', 'items.5.directions_url'] }[type] || [])];
    if (type === 'partners') s.links = [''];
    for (const path of paths) {
      if (type === 'tool' || (type === 'video' && path === 'url')) continue;   // the studio's own list, and a video's page: each is held to its own shape
      const got = get(drawn(put(structuredClone(s), path, long)), path);
      if (got !== long) cut.push(`${type}.${path}: ${typeof got === 'string' ? `kept ${got.length} of ${long.length}` : 'dropped'}`);
    }
  }
  ok('667: a long link reaches the page whole, wherever a section has one', !cut.length, cut.join('; '));
}

// ═══ the publish check calls a section with no heading by its name, never its code word ═══
{
  const { composeBlocks } = await import(`${P}/lib/serializer.ts`);
  const { validateSnapshot } = await import(`${P}/lib/manifest_validate.ts`);
  const { getTemplate } = await import(`${P}/lib/render.ts`);
  const { fullFixture } = await import('./full_fixture.mjs');
  const c = composeBlocks([{ type: 'cta', text: 'Come and see us, any day of the week. '.repeat(12) }], () => null, () => null);
  const fx = structuredClone(fullFixture('aurora'));
  Object.assign(fx.content.settings, { blocks: c.blocks, blocks_src: c.src, blocks_cut: c.cut });
  const w = validateSnapshot(fx, getTemplate('aurora', '1.0.0').manifest).warnings.find((x) => x.field === 'blocks.0');
  ok('667: a banner past its limit is called what the editor calls it', !!w && /^The call-to-action banner section on your home page is longer than it can show/.test(w.message), JSON.stringify(w && w.message));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
