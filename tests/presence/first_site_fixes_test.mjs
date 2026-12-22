// "Building a client's site", the faults of Dec 21 2026 that need no browser (builder items 852, 740, 482, 739).
import { installFakePostgrest } from './fake_pgrst.mjs';
globalThis.Deno?.env?.set?.('SUPABASE_URL', 'http://fake.local');
globalThis.Deno?.env?.set?.('SUPABASE_SERVICE_ROLE_KEY', 'test-key');
const db = installFakePostgrest();
const P = '../../supabase/functions/presence';
let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => { if (cond) { pass++; console.log('PASS ', name); } else { fail++; console.log('FAIL ', name, detail ? ` (${detail})` : ''); } };
const SID = '11111111-1111-4111-8111-111111111111';

// ── 852: two fonts added at the same time both stay ──
{
  const { saveOwnFont } = await import(`${P}/lib/own_fonts_store.ts`);
  const { normalizeOwnFonts } = await import(`${P}/lib/own_fonts.ts`);
  const woff2 = btoa(String.fromCharCode(...new TextEncoder().encode('wOF2'), ...new Uint8Array(60)));
  let put = [], gone = [];
  /** Files that all finish uploading at the same moment, so every save has read the list before any writes it. */
  const together = (n, meanwhile = () => {}) => { let open; const gate = new Promise((r) => { open = r; }); return { put: async (path) => { put.push(path); if (put.length >= n) { meanwhile(); open(); } await gate; return true; }, remove: async (paths) => { gone.push(...paths); return true; } }; };
  const font = (family, weight = '400') => ({ own_font: { family, weight, data: woff2, licence: true } });
  const start = (own_fonts = null, more = {}) => { put = []; gone = []; db.reset({ presence_settings: [{ site_id: SID, own_fonts, blocks: [], updated_at: '2026-12-21T18:00:00.000Z', ...more }] }); };
  const row = () => db.tables.presence_settings[0], kept = () => normalizeOwnFonts(row().own_fonts), names = () => kept().map((f) => f.family).sort().join(', ');

  start();
  let deps = together(2);
  let both = await Promise.all([saveOwnFont(SID, font('Acme Sans'), deps), saveOwnFont(SID, font('Second Face'), deps)]);
  ok('852: two fonts added at once: both say so, and both are there', both.every((a) => a.ok) && names() === 'Acme Sans, Second Face', names());
  ok('852: no file of theirs is thrown away', gone.length === 0 && kept().every((f) => put.includes(f.files['400'].path)), JSON.stringify(gone));

  start();
  deps = together(2);
  both = await Promise.all([saveOwnFont(SID, font('Acme Sans', '400'), deps), saveOwnFont(SID, font('Acme Sans', '700'), deps)]);
  ok('852: a family’s regular and bold added at once are one family with both', both.every((a) => a.ok) && kept().length === 1 && !!kept()[0].files['400'] && !!kept()[0].files['700'], JSON.stringify(kept()));

  start([{ id: 'aaaaaaaaaaaaaaaa', family: 'First Face', css: 'Own First Face', files: { 400: { path: `fonts/${SID}/11111111-2222-4333-8444-555555555555.woff2`, ext: 'woff2' } } }]);
  const had = kept().length;
  deps = together(2);
  both = await Promise.all([saveOwnFont(SID, font('Acme Sans'), deps), saveOwnFont(SID, font('Second Face'), deps)]);
  const no = both.find((a) => !a.ok);
  ok('852: with room for one more, one is added and the other is told the site is full', had === 1 && both.filter((a) => a.ok).length === 1 && no?.error === 'full' && kept().length === 2 && names().includes('First Face'), `${had} ${names()} ${JSON.stringify(no)}`);
  ok('852: the refused font’s file is taken away again', gone.length === 1 && put.includes(gone[0]) && !kept().some((f) => Object.values(f.files).some((x) => x.path === gone[0])), JSON.stringify(gone));

  start();
  deps = together(1, () => { Object.assign(row(), { blocks: [{ type: 'title', title: 'Typed meanwhile' }], updated_at: '2026-12-21T18:00:05.000Z' }); });
  const one = await saveOwnFont(SID, font('Acme Sans'), deps);
  ok('852: a section saved while the file uploads: the font lands, and so does the section', one.ok && names() === 'Acme Sans' && row().blocks[0]?.title === 'Typed meanwhile', JSON.stringify(row()));

  db.reset({ presence_settings: [] }); put = [];
  const fresh = await saveOwnFont(SID, font('Acme Sans'), together(1));
  ok('852: a site with no settings yet gets its first font', fresh.ok && names() === 'Acme Sans', JSON.stringify(fresh));
}

// ── 482: "What you can book" on a new site's Book a visit page holds their own services, never the layout's words ──
{
  const { bookingPageBlocks } = await import(`${P}/lib/new_site_answers.ts`);
  const { layoutLineIn } = await import(`${P}/lib/sample_words_check.ts`);
  const cardsOf = (blocks) => blocks.find((b) => b.type === 'cards')?.cards ?? null;
  const same = (name, a, b) => ok(name, JSON.stringify(a) === JSON.stringify(b), JSON.stringify(a));
  same('482: services just typed go by their names, with no line telling the owner what to write', cardsOf(bookingPageBlocks(['Leak repair', 'Water heaters'])), [{ heading: 'Leak repair' }, { heading: 'Water heaters' }]);
  same('482: a booking service that is switched on says its own length and price; one still switched off, its name alone', cardsOf(bookingPageBlocks([
    { name: 'Lawn care', duration_min: 90, price_cents: 8950, active: true }, { name: 'Hedge trimming', duration_min: 45, price_cents: null, active: true }, { name: 'Planting', duration_min: 60, price_cents: 5000, active: false },
  ])), [{ heading: 'Lawn care', text: '1 hour 30 minutes · $89.50' }, { heading: 'Hedge trimming', text: '45 minutes' }, { heading: 'Planting' }]);
  for (const [what, blocks] of [['nothing typed', bookingPageBlocks([])], ['nothing typed, for one that goes to its customers', bookingPageBlocks(['  '], { goesOut: true })]]) {
    ok(`482: ${what}: the section is left out, and the rest of the page stays`, cardsOf(blocks) === null && blocks.map((b) => b.type).join() === 'title,booking,accordion', blocks.map((b) => b.type).join());
  }
  ok('482: no card holds a layout’s own line', !layoutLineIn(cardsOf(bookingPageBlocks(['Leak repair']))) && layoutLineIn({ text: 'How long it takes, and the price.' }) !== '');
}

console.log(`\nfirst_site_fixes: ${pass} passed, ${fail} failed`);
if (fail) { globalThis.Deno ? Deno.exit(1) : process.exit(1); }
