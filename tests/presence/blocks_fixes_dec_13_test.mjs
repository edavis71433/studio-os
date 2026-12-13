// ── The sixth full review (Dec 13 2026), round eight, report 25: sections and templates ────────────
//   deno run --allow-read --allow-env tests/presence/blocks_fixes_dec_13_test.mjs
//
//   #5: sections past the 32nd were saved (a page saves 64), shown "empty" in the editor, left off the site.
//   #3: words past a section's limit were cut mid-word ("…what you se"), and a privacy policy didn't fit.
//   #4: the booking button said "Order", "Shop", "Donate", "Visit" or "Join" for those kinds of business.
//   #8: "Full width" made a section narrower than Normal on six of the eight templates.
// (#6, the accent band's icons and bars, is measured in tests/presence/accent_band_test.mjs.)
const P = '../../supabase/functions/presence';
const { renderSnapshot, listTemplates } = await import(`${P}/lib/render.ts`);
const { esc, attr, safeHref } = await import(`${P}/lib/markdown.ts`);
const { validateBlocks, renderSiteBlocks, resolveBlockMedia } = await import(`${P}/lib/site_blocks.ts`);
const { fullFixture } = await import('./full_fixture.mjs');

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const SITE = { baseUrl: 'https://example-site.example', siteId: '11111111-1111-4111-8111-111111111111' };
const draw = (blocks) => renderSiteBlocks(validateBlocks(blocks), { esc, attr, safeHref });

// ═══ #5 · every section a page saves is drawn ═══
{
  const forty = Array.from({ length: 40 }, (_, i) => ({ type: 'richtext', title: `Part ${i + 1}`, body: `Words for part ${i + 1}.` }));
  const drawn = draw(forty);
  ok('#5: forty sections, as a page saves them, are forty on the page', drawn.length === 40 && drawn[39].html.includes('Part 40'), `${drawn.length} drawn`);
  ok('#5: the most a page draws is the 64 it saves', draw(Array.from({ length: 70 }, () => ({ type: 'richtext', body: 'x' }))).length === 64);
}

// ═══ #3 · a long Text section is drawn whole, and words past a limit end cleanly ═══
{
  const para = (i) => `Paragraph ${i}. We collect only what you send us through the forms on this site, and we keep it only as long as we need it to answer you.`;
  const policy = Array.from({ length: 52 }, (_, i) => para(i + 1)).join('\n\n');   // about 7,400 characters, the review's policy
  const body = (b) => (/<div class="prose"[^>]*>([\s\S]*?)<\/div>/.exec(b[0]?.html || '') || [])[1] || b[0]?.html || '';
  ok(`#3: a ${policy.length}-character privacy policy in a Text section is drawn whole`, validateBlocks([{ type: 'richtext', body: policy }])[0]?.body === policy && body(draw([{ type: 'richtext', body: policy }])).includes('Paragraph 52.'), `kept ${validateBlocks([{ type: 'richtext', body: policy }])[0]?.body.length}`);
  const huge = Array.from({ length: 200 }, (_, i) => para(i + 1)).join(' ');
  const kept = validateBlocks([{ type: 'richtext', body: huge }])[0]?.body || '';
  ok('#3: one far past the limit ends at the end of a sentence, not mid-word', kept.length > 0 && kept.length < huge.length && /\.$/.test(kept) && huge.startsWith(kept), kept.slice(-60));
  const line = 'Licensed and insured in California for twenty years. We clean up after every job and leave the place as we found it, or better than we found it, every single time we come out to your home, whatever the weather, whatever the hour, and whoever is home';
  const f = validateBlocks([{ type: 'features', items: [{ title: 'Careful', text: line }] }])[0];
  const t = f?.items?.[0]?.text || '';
  ok('#3: a feature’s line past its 240 characters ends at a word, with “…”, or at a sentence', t.length <= 240 && (t.endsWith('…') || t.endsWith('.')) && line.startsWith(t.replace(/…$/, '')) && !/\s…$/.test(t), JSON.stringify(t.slice(-40)));
  const bio = validateBlocks([{ type: 'team', members: [{ name: 'Jo', bio: 'x'.repeat(320) }] }])[0]?.members?.[0]?.bio || '';
  ok('#3: one long word is still cut to its limit, with “…”', bio.length === 300 && bio.endsWith('…'), `${bio.length}`);
}

// ═══ #4 · the booking button's words, by kind of business ═══
{
  const WANT = [['restaurant', 'Reserve a table'], ['cafe', 'Reserve a table'], ['bakery', 'Reserve a table'], ['catering', 'Book an event'], ['food_truck', 'Book an event'],
    ['florist', 'Book a visit'], ['boutique', 'Book a visit'], ['gym', 'Book a class'], ['fitness', 'Book a class'], ['nonprofit', 'Book a visit'], ['church', 'Plan a visit'],
    ['salon', 'Book'], ['dental', 'Book an appointment'], ['plumber', 'Get a quote']];
  const wrong = [];
  for (const [kind, want] of WANT) {
    const snap = fullFixture('aurora');
    snap.content.settings = { ...snap.content.settings, industry: kind };
    snap.content.identity = { ...snap.content.identity, booking_url: 'https://book.example/shop', booking_label: '' };
    const home = String((await renderSnapshot(snap, SITE))['index.html']);
    const words = [...home.matchAll(/<a class="btn"[^>]*href="https:\/\/book\.example\/shop"[^>]*>([^<]*)<\/a>/g)].map((m) => m[1]);
    if (!words.length || words.some((w) => w !== want)) wrong.push(`${kind}: ${[...new Set(words)].join(' / ') || 'no button'} (want ${want})`);
  }
  ok('#4: a button to the booking link says a booking word for every kind of business: a table, an event, a visit, a class', !wrong.length, wrong.join(' | '));
  const snap = fullFixture('aurora');
  snap.content.settings = { ...snap.content.settings, industry: 'restaurant' };
  snap.content.identity = { ...snap.content.identity, booking_url: 'https://book.example/shop', booking_label: 'Join the waitlist' };
  ok('#4: the owner’s own words for the button still win', String((await renderSnapshot(snap, SITE))['index.html']).includes('>Join the waitlist</a>'));
}

// ═══ #8 · Full width is at least as wide as Normal, and its photos and grids run wide ═══
{
  const narrower = [], notWide = [];
  for (const { slug } of listTemplates()) {
    const snap = fullFixture(slug);
    snap.content.settings = { ...snap.content.settings, blocks: [...(snap.content.settings.blocks || []), { type: 'columns', title: 'Our work', look: { width: 'full' }, columns: [{ body: 'One' }, { body: 'Two' }] }] };
    const files = await renderSnapshot(snap, SITE);
    const css = String(files[Object.keys(files).find((k) => k.startsWith('assets/') && k.endsWith('.css'))]);
    const px = (decl, name) => Number((new RegExp(`${name}:(\\d+)px`).exec(decl) || [])[1] || 0);
    const pad = (decl) => { const m = /padding:0 (\d+)px/.exec(decl); return m ? Number(m[1]) : px(decl, 'padding-left'); };
    const wrapDecl = (/\.wrap\{([^}]*max-width:\d+px[^}]*)\}/.exec(css) || [])[1] || '';
    const fullDecl = (/\.block--full>\*\{([^}]*)\}/.exec(css) || [])[1] || '';
    const normal = px(wrapDecl, 'max-width') - 2 * pad(wrapDecl), full = px(fullDecl, 'max-width') - 2 * pad(fullDecl);
    if (!normal || !full || full < normal) narrower.push(`${slug}: Normal ${normal} px, Full width ${full} px`);
    if (!/\.block--full>:is\([^)]*\.cols[^)]*\)\{max-width:none/.test(css)) notWide.push(slug);
  }
  ok('#8: on every template the words of a Full width section are at least as wide as a Normal one’s', !narrower.length, narrower.join(' | '));
  ok('#8: and its columns, gallery, cards and tables reach nearly to the page’s edges', !notWide.length, notWide.join(', '));
}

// ═══ #8 again (review of PR 699): in a Full width section, carousel and column photos ask for the width they're drawn at ═══
{
  const pic = () => ({ alt: 'A room', variants: { w400: '/img/r-400.webp', w800: '/img/r-800.webp', w1600: '/img/r-1600.webp' }, width: 2400, height: 1600 });
  const sizesOf = (html) => [...html.matchAll(/<source type="image\/webp" srcset="[^"]*" sizes="([^"]*)"/g)].map((m) => m[1]);
  const id = (n) => `00000000-0000-4000-8000-00000000132${n}`;
  const draw2 = (blocks) => renderSiteBlocks(resolveBlockMedia(validateBlocks(blocks), pic), { esc, attr, safeHref }).map((r) => r.html).join('');
  const car = sizesOf(draw2([{ type: 'carousel', look: { width: 'full' }, slides: [{ image_id: id(1) }, { image_id: id(2) }] }]));
  const cols = sizesOf(draw2([{ type: 'columns', look: { width: 'full' }, columns: [{ body: 'One', image_id: id(3) }, { body: 'Two', image_id: id(4) }, { body: 'Three', image_id: id(5) }] }]));
  const normal = sizesOf(draw2([{ type: 'carousel', slides: [{ image_id: id(1) }] }, { type: 'columns', columns: [{ body: 'One', image_id: id(3) }, { body: 'Two' }] }]));
  ok('#8: a Full width carousel’s photos ask for the whole width, its three columns’ for a third each', car.length === 2 && car.every((x) => /(^|, )100vw$/.test(x)) && cols.length === 3 && cols.every((x) => x.endsWith('(max-width:620px) 100vw, 33vw')), JSON.stringify({ car, cols }));
  ok('#8: a Normal one asks as before', normal.length === 2 && normal[0].endsWith('(max-width:760px) 100vw, 900px') && normal[1].endsWith('(max-width:620px) 100vw, 320px'), JSON.stringify(normal));
}

// ═══ #10 · a Before and after section with no title ═══
{
  const pic = () => ({ alt: 'A kitchen', variants: { w400: '/img/k-400.webp', w800: '/img/k-800.webp' }, width: 800, height: 600 });
  const ba = renderSiteBlocks(resolveBlockMedia(validateBlocks([{ type: 'before_after', items: [{ before_id: '00000000-0000-4000-8000-000000001310', after_id: '00000000-0000-4000-8000-000000001311' }] }]), pic), { esc, attr, safeHref })[0]?.html || '';
  ok('#10: a Before and after section with no title is headed "Before & after", escaped once', ba.includes('>Before &amp; after</h2>') && !ba.includes('&amp;amp;'), (/<h2[^>]*>[^<]*<\/h2>/.exec(ba) || [''])[0]);
}

const fails = results.filter((r) => !r.p);
console.log(`\n════ SECTIONS AND TEMPLATES (review Dec 13, report 25): ${results.length - fails.length}/${results.length} PASSED ════`);
if (fails.length) { for (const f of fails) console.log(' FAIL:', f.n); Deno.exit(1); }
