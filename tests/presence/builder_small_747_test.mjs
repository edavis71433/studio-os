// ── Builder item 747: small builder bugs from the line readers (review Dec 13) ───────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/builder_small_747_test.mjs
//
// One check for each slip on item 747's line; each failed on main db350e9e. Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
const db = installFakePostgrest({ unique: { presence_monitor_connections: [['site_id']] } });
const P = '../../supabase/functions/presence';
const { forwardGroups } = await import(`${P}/lib/forward_watch.ts`);
const forms = await import(`${P}/lib/forms.ts`);
const { validateSnapshot } = await import(`${P}/lib/manifest_validate.ts`);
const { normalizeFooterColumns } = await import(`${P}/lib/footer_columns.ts`);
const { normalizeCategories } = await import(`${P}/lib/blog.ts`);
const { copySlug, PAGE_SLUG_RE } = await import(`${P}/lib/page_ops.ts`);
const OA = await import(`${P}/lib/old_addresses.ts`);
const { validateRecord } = await import(`${P}/platform/dns.ts`);
const { validateBlocks, renderSiteBlocks } = await import(`${P}/lib/site_blocks.ts`);
const { esc, attr, safeHref } = await import(`${P}/lib/markdown.ts`);
const { generateSlots, normalizeBookingConfig } = await import(`${P}/lib/booking.ts`);
const { popupTags, normalizePopup } = await import(`${P}/lib/site_send.ts`).then(async (m) => ({ ...m, ...(await import(`${P}/lib/popup.ts`)) }));
const { studioZone, studioZones } = await import(`${P}/lib/studio_clock.ts`);
const { renderSnapshot } = await import(`${P}/lib/render.ts`);
const { fullFixture } = await import('./full_fixture.mjs');

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const draw = (blocks) => renderSiteBlocks(validateBlocks(blocks), { esc, attr, safeHref });

// L06 #13: every forwarding domain is watched in turn
{
  const names = ['a.example', 'b.example', 'c.example', 'd.example', 'e.example', 'f.example', 'g.example'];
  const seen = new Set();
  for (let day = 0; day < 4; day++) for (const g of forwardGroups(names, 5, day * 5)) seen.add(g.domain);
  ok('L06 #13: over a few days, the sixth and seventh forwarding domains are watched too', seen.size === 7, [...seen].join());
  ok('L06 #13: five or fewer are all watched every day, as before', forwardGroups(names.slice(0, 5), 5, 3).length === 5);
}

// L06 #14: forms take only real dates, opening times only real times, keys stay 40, the right name box
{
  const def = forms.normalizeFormDefinition({ id: 'visit', fields: [{ key: 'email', label: 'Email', type: 'email', required: true }, { key: 'day', label: 'Preferred date', type: 'date' }] });
  const d = def.ok ? def.def || def.form || def.value : null;
  const fd = d || (def.ok && Object.values(def).find((x) => x && x.fields));
  const v = (day) => forms.validateFormValues(fd, { email: 'jo@customer.example', day });
  ok('L06 #14a: a form refuses Feb 31 and month 99', !!fd && v('2026-02-31').ok === false && v('2026-99-99').ok === false && v('2026-02-28').ok === true, JSON.stringify(v('2026-02-31')));
  ok('992: 12/24/26 typed into a form arrives as the year 0026: it asks for the four digits and never guesses the century; a birthday in 1985 goes in', v('0026-12-24').ok === false && /four digits of the year/.test(v('0026-12-24').error) && v('0202-12-24').ok === false && v('1985-12-24').ok === true, JSON.stringify(v('0026-12-24')));
  const { getTemplate } = await import(`${P}/lib/render.ts`);
  const man = getTemplate('aurora', '1.0.0').manifest;
  const hours = (close) => { const c = structuredClone(fullFixture('aurora')); c.content.locations[0].hours = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => (day === 'mon' ? { day, closed: false, intervals: [{ open: '09:00', close }] } : { day, closed: true, intervals: [] })); return validateSnapshot(c, man); };
  const bad = hours('24:59'), good = hours('17:00'), midnight = hours('24:00');
  const hb = (r) => r.blockers.some((x) => /hours/.test(x.field));
  ok('L06 #14b: opening hours refuse 24:59, and still take 17:00 and 24:00', hb(bad) && !hb(good) && !hb(midnight), JSON.stringify(bad.blockers.filter((x) => /hours/.test(x.field))));
  const long = 'x'.repeat(40);
  const two = forms.normalizeFormDefinition({ id: 'k', fields: [{ key: long, label: 'One', type: 'text' }, { key: long, label: 'Two', type: 'text' }, { key: 'email', label: 'Email', type: 'email' }] });
  const keys = (two.def || two.form || two.value || Object.values(two).find((x) => x && x.fields))?.fields?.map((f) => f.key) || [];
  ok('L06 #14e: a repeated key stays within 40 characters', keys.length === 3 && keys.every((k) => k.length <= 40) && new Set(keys).size === 3, JSON.stringify(keys.map((k) => k.length)));
  const pet = forms.normalizeFormDefinition({ id: 'p', fields: [{ key: 'pet_name', label: 'Pet’s name', type: 'text' }, { key: 'business_name', label: 'Business name', type: 'text' }, { key: 'your_name', label: 'Your name', type: 'text' }, { key: 'email', label: 'Email', type: 'email' }] });
  const pd = pet.def || pet.form || pet.value || Object.values(pet).find((x) => x && x.fields);
  const sub = forms.validateFormValues(pd, { pet_name: 'Biscuit', business_name: 'Acme Plumbing', your_name: 'Jo Rivera', email: 'jo@customer.example' });
  ok('L06 #14f: the sender is the "Your name" box, not "Pet’s name" or "Business name"', sub.ok && sub.sub.name === 'Jo Rivera', JSON.stringify(sub.sub && sub.sub.name));
}

// L05 #15j: item 622 draws no column without a link on purpose (its title stays saved for the
// editor, footer_columns being stored as typed); the comment that said otherwise now matches
ok('L05 #15j: a footer column is drawn once it has a link, its title with it', normalizeFooterColumns([{ title: 'Visit us', links: [] }]).length === 0 && normalizeFooterColumns([{ title: 'Visit us', links: [{ label: 'Map', href: '/contact/' }] }])[0]?.title === 'Visit us');

// L05 #15f: a text file holding "<svg" somewhere is a text file
{
  const { fileKinds } = await import(`${P}/lib/client_files.ts`).then((m) => ({ fileKinds: m.sniffKinds || m.detectKinds || m.kindsOf || m.contentKinds }));
  const { looksLikeSvg } = await import(`${P}/lib/client_files.ts`);
  ok('L05 #15f: notes that mention "<svg " are not taken for a drawing', !looksLikeSvg('Notes for the web team:\nthe logo is an <svg width="10"> in the header.') && looksLikeSvg('<?xml version="1.0"?>\n<!-- logo -->\n<svg xmlns="http://www.w3.org/2000/svg"></svg>') && looksLikeSvg('<svg viewBox="0 0 1 1"/>'));
  ok('L05 #15f: a doctype and a byte-order mark before the drawing are fine; an unclosed note is not a drawing', looksLikeSvg('\uFEFF<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "x.dtd">\n<svg/>') && !looksLikeSvg('<!-- never closed <svg/>'));
  // PR 703 review M3: the first version backtracked without end on repeated notes; this must return at once
  const t0 = performance.now();
  const hostile = [looksLikeSvg('<!---->'.repeat(9400) + 'x'), looksLikeSvg('<!--' + '-'.repeat(65000)), looksLikeSvg(' '.repeat(65000) + '<svg/>'), looksLikeSvg('<?xml' + ' '.repeat(65000))];
  const ms = performance.now() - t0;
  ok('L05 #15f: 64 kB of hostile notes, spaces or an open prolog are answered in well under 50 ms', ms < 50 && JSON.stringify(hostile) === '[false,false,true,false]', `${ms.toFixed(1)} ms ${JSON.stringify(hostile)}`);
}

// L04 #17d: two blog categories with one id both stay
{
  const cats = normalizeCategories([{ name: 'Events' }, { name: 'Events!' }, { name: 'events' }]);
  ok('L04 #17d: "Events" and "Events!" are two categories; "events" again is the first', cats.length === 2 && cats[0].id !== cats[1].id, JSON.stringify(cats));
}

// L07 #12: a copy of a page whose name has a hyphen at the cut
{
  const src = 'our-guide-to-kitchen-remodeling-fees-in-burbank'.slice(0, 40);
  const slug = copySlug(src.slice(0, 32) + '-x', new Set());
  ok('L07 #12: copying a long page name makes an address the site takes', PAGE_SLUG_RE.test(slug) && !/--/.test(slug), slug);
}

// L07 #16d: an unreadable switch date does not break the launch list
{
  const f = { host: 'old.example', domain: 'new.example', switched: true, switchedAt: 'not a date', nowIso: '2026-12-13T00:00:00Z', listing: { connected: false, website: null }, old: { read: true, google: [], bing: [], tags: [], platform: 'wix' }, codes: { google: '', bing: '', tag: '' }, marks: {}, mail: { has: false, provider: null, mx: [] }, recordsAt: '' };
  let threw = '';
  try { (OA.outsideSteps || OA.launchSteps || OA.afterSwitchSteps)(f); } catch (e) { threw = String(e && e.message || e); }
  ok('L07 #16d: an unreadable switch date leaves the steps standing', !threw, threw);
}

// L11 #18d: the CNAME check knows a bare domain from a name inside one
{
  const cn = (name) => validateRecord({ type: 'CNAME', name, value: 'example.netlify.app' }).ok;
  ok('L11 #18d: a CNAME on example.co.uk (a bare domain) is refused', !cn('example.co.uk'));
  ok('L11 #18d: a CNAME on "shop" (a name inside the domain) is allowed', cn('shop'));
  ok('L11 #18d: as before, www and shop.example.com are allowed and example.com and @ refused', cn('www') && cn('shop.example.com') && !cn('example.com') && !cn('@'));
}

// L13 #9: Connect again on a verified website leaves it verified
{
  const SITE = 'eeee1111-2222-4333-8444-555566667777';
  db.reset({ presence_monitor_connections: [{ site_id: SITE, url: 'https://old-shop.example/', domain: 'old-shop.example', platform: 'wix', method: 'meta', token: 'dds-abc', status: 'verified', verified_at: '2026-12-01T00:00:00Z', last_check_note: '' }], presence_change_events: [] });
  const M = await import(`${P}/routes/monitor.ts`);
  const site = { id: SITE, client_id: 'c1', edition: 'monitor', status: 'live', last_published_at: null };
  const r = await M.handleMonitorConnect(new Request('https://fn.test/x', { method: 'POST', body: JSON.stringify({ url: 'https://old-shop.example/', method: 'meta' }) }), site, { kind: 'client', userId: 'u1', email: 'o@x.example' }, {});
  const row = db.tables.presence_monitor_connections[0];
  ok('L13 #9: pressing Connect again on the same verified website keeps it verified', r.status === 200 && row.status === 'verified' && row.token === 'dds-abc', JSON.stringify({ status: r.status, row: row && row.status }));
}

// 25 #20b: a banner button typed "contact" or "www.example.com"
{
  const a = draw([{ type: 'cta', text: 'Ready when you are.', button: 'Talk to us', url: 'contact' }]);
  const b = draw([{ type: 'cta', text: 'See our partner.', button: 'Visit', url: 'www.partner-shop.example' }]);
  ok('25 #20b: a banner link typed "contact" goes to the Contact page', /href="\/contact\/"/.test(a[0]?.html || ''), a[0]?.html);
  ok('25 #20b: one typed "www.partner-shop.example" goes there over https', /href="https:\/\/www\.partner-shop\.example"/.test(b[0]?.html || ''), b[0]?.html);
}

// 25 #20e: nested tabs have names of their own
{
  const tabs = { type: 'tabs', tabs: [{ label: 'One', body: 'A' }, { label: 'Two', body: 'B' }] };
  const out = draw([tabs, { type: 'columns', id: 'c1', columns: [{ block: tabs }, { body: 'Words' }] }]).map((x) => x.html).join('');
  const names = [...out.matchAll(/name="(site-tabs[^"]*)"/g)].map((m) => m[1]);
  ok('25 #20e: a tabs set inside a column has its own name', new Set(names).size === 2, JSON.stringify([...new Set(names)]));
}

// 25 #20g: a space divider can be hidden on phones
{
  const h = draw([{ type: 'divider', style: 'space', size: 'medium', look: { hideOn: 'mobile' } }])[0]?.html || '';
  ok('25 #20g: a space divider set to hide on phones carries the class', /block--hide-mobile/.test(h), h);
}

// 25 #20i: a reviews wall on its own page tells Google the reviews
{
  const fx = fullFixture('aurora');
  const wall = (fx.content.settings.blocks || []).find((b) => b.type === 'reviews_wall');
  if (wall) {
    const content = { ...fx.content, settings: { ...fx.content.settings, blocks: fx.content.settings.blocks.filter((b) => b.type !== 'reviews_wall'), pages: [...(fx.content.settings.pages || []), { slug: 'reviews', title: 'Reviews', blocks: [wall] }] } };
    const out = await renderSnapshot({ ...fx, content }, { baseUrl: 'https://example-site.example', siteId: '11111111-1111-4111-8111-111111111111' });
    const page = String(out['reviews/index.html'] || '');
    ok('25 #20i: the Reviews page carries the reviews for Google', /AggregateRating/.test(page), page ? 'no AggregateRating on the page' : 'no reviews page drawn');
  } else ok('25 #20i: the full sample has a reviews wall to move', false, 'no wall in the sample');
}

// L04 #9: overlapping opening hours offer each time once
{
  const config = normalizeBookingConfig({ weekly: [[], [{ start: '09:00', end: '12:00' }, { start: '11:00', end: '14:00' }], [], [], [], [], []], slot_interval_min: 30, lead_time_hours: 0, max_days_ahead: 60, buffer_min: 0 });
  const slots = generateSlots({ date: '2026-12-14', config, duration_min: 30, now_local: '2026-12-13T08:00', booked: [] });
  ok('L04 #9: overlapping hours offer each time once', slots.length === new Set(slots).size && slots.length > 0, `${slots.length} times, ${new Set(slots).size} different`);
}

// L09 #14: the pop-up waits for the cookie bar, and its dates are the business's
{
  const p = normalizePopup({ on: true, heading: 'Spring sale', text: 'Ten percent off.', action: 'buttons', buttons: [{ label: 'Shop', url: 'https://shop.example/' }], after: 'seconds', seconds: 3, pages: 'all', again: 'week', phones: true, from: '2026-12-01', until: '2026-12-31' });
  const html = p ? popupTags(p, undefined, 'America/Los_Angeles') : '';
  const js = (/<script>([\s\S]*?)<\/script>/.exec(html) || [])[1] || '';
  ok('L09 #14: a pop-up blocked by the cookie bar tries again, instead of giving up for the visit', !!js && !/done=true;off\(\);var cc/.test(js) && /setTimeout\(/.test(js.split('function show')[1] || ''), js.slice(0, 120));
  ok('L09 #14: its start and end days are read on the business’s clock', /America\/Los_Angeles/.test(js) && /timeZone/.test(js));
}

// L09 #13: a site with two locations has one zone
{
  const SITE = 'ffff1111-2222-4333-8444-555566667777';
  // the real columns (PR 703 review M2): the main location is the first row by created_at, as the draft reads it
  db.reset({ presence_locations: [{ id: 'b2', site_id: SITE, created_at: '2026-06-01T00:00:00Z', timezone: 'America/New_York' }, { id: 'b1', site_id: SITE, created_at: '2026-01-01T00:00:00Z', timezone: 'America/Los_Angeles', second_location: { city: 'Glendale' } }] });
  const z = await studioZone(SITE), zs = await studioZones([SITE]);
  ok('L09 #13: the main location’s zone is the site’s, every time', z === 'America/Los_Angeles' && zs.get(SITE) === 'America/Los_Angeles', `${z} ${zs.get(SITE)}`);
  const asked = db.log.filter((c) => c.url.includes('presence_locations')).map((c) => decodeURIComponent(c.url));
  ok('L09 #13: it orders by columns the table has (created_at), not an invented one', asked.length === 2 && asked.every((u) => /order=created_at\.asc/.test(u) && !/sort_order/.test(u)), JSON.stringify(asked));
  const keep = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => (String(url).includes('presence_locations') ? new Response('{"message":"timeout"}', { status: 500 }) : keep(url, init));
  let threw = 0; try { await studioZone(SITE); } catch { threw++; } try { await studioZones([SITE]); } catch { threw++; }
  globalThis.fetch = keep;
  ok('L09 #13: a failed read throws, so the caller decides, never quietly the default zone', threw === 2);
}

const failed = results.filter((r) => !r.p);
console.log(`\n════ SMALL BUILDER BUGS, ITEM 747: ${results.length - failed.length}/${results.length} ${failed.length ? 'FAILED' : 'PASSED'} ════`);
if (failed.length) Deno.exit(1);
