// ── A Call button on a visitor's phone, when the business next opens, a trade's emergency line (builder list item 469) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/call_button_469_test.mjs
// Nov 29 review, files 13 and 14: on a phone the header was the name and Menu, the menu had no
// number, the first number sat a screen and a half down beside "Closed now", and a plumber's
// emergency line sat under the booking form. A. every template: a Call button beside Menu and a
// Call row at the top of the menu, whenever there's a number to dial, unless the owner turns
// them off. B. the emergency line in the strip under the welcome, its number a tap to call.
// C. the field: its rule, its save before and after APPLY-0312, what a publish says, what the
// published content carries. (When it next opens is in special_dates_432_test.mjs, H6 to H9.)
const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const eq = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);

Deno.env.set('SUPABASE_URL', 'https://example.supabase.co');
Deno.env.set('SERVICE_ROLE_KEY', 'svc-key');
Deno.env.set('SUPABASE_ANON_KEY', 'anon-key');

const P = '../../supabase/functions/presence';
const { renderSnapshot } = await import(`${P}/lib/render.ts`);
const { emergencyLine } = await import(`${P}/lib/template_kit.ts`);
const { TEMPLATES, fixture } = await import('./full_fixture.mjs');
const SITE = { baseUrl: 'https://copper.example' };
const draw = async (fx) => { const r = await renderSnapshot(fx, SITE); return r.files || r; };
const withTokens = (fx, tokens) => ({ ...fx, dev_customization: { theme_tokens: tokens, custom_css: '', custom_html: '' } });
const header = (html) => (String(html).match(/<header class="site">[\s\S]*?<\/header>/) || [''])[0];
const callBtns = (html) => (header(html).match(/<a class="btn call-btn" href="tel:[^"]+">Call<\/a>/g) || []);

// ═══ A. the Call button and the menu's Call row, every template ═══
for (const slug of TEMPLATES) {
  const fx = fixture(slug);
  const loc = fx.content.locations[0];
  const shown = (loc.phone || fx.content.identity.phone || '').trim();
  const dial = shown.replace(/\s*(?:ext\.?|extension|x|#)\s*\d+\s*$/i, '').replace(/[^\d+]/g, '');
  const files = await draw(fx);
  const pages = Object.keys(files).filter((k) => k.endsWith('.html') && String(files[k]).includes('<header class="site">'));
  ok(`A1 [${slug}]: every page's header has one Call button, dialling the business's number, just before Menu`,
    pages.length > 5 && pages.every((k) => callBtns(files[k]).length === 1 && header(files[k]).includes(`<a class="btn call-btn" href="tel:${dial}">Call</a><button class="menu-btn"`)), shown);
  ok(`A2 [${slug}]: …and the menu's first line is a Call row with the number as written`,
    pages.every((k) => header(files[k]).includes(`<nav class="primary" aria-label="Main"><ul><li class="menu-call"><a href="tel:${dial}">Call ${shown.replace(/&/g, '&amp;')}</a></li>`)));
  const off = await draw(withTokens(fx, { call_button: 'off' }));
  const drawn = (html) => /class="btn call-btn"|class="menu-call"/.test(String(html || ''));   // (the page's first-paint rules name both classes)
  ok(`A3 [${slug}]: turned off, neither is drawn`, pages.every((k) => !drawn(off[k])));
  const none = structuredClone(fx); none.content.identity.phone = ''; none.content.locations = none.content.locations.map((l) => ({ ...l, phone: '' }));
  const nf = await draw(none);
  ok(`A4 [${slug}]: with no number to dial, neither is drawn`, pages.every((k) => !drawn(nf[k])));
  const css = String(Object.entries(files).find(([k]) => /^assets\/site-[0-9a-f]+\.css$/.test(k))?.[1] || '');
  const head = String(files['index.html']).slice(0, String(files['index.html']).indexOf('</head>'));
  ok(`A5 [${slug}]: on a wide screen neither shows, from the first paint; on a phone the button sits at the right, 44px tall, and the row shows in the menu`,
    head.includes('header.site .call-btn,.menu-call{display:none}') && /@media \(max-width:(?:7[2-9]\d|[89]\d\d|\d{4,5})px\)\{[^}]*\}[^@]*header\.site \.call-btn\{display:inline-flex;align-items:center;min-height:44px;margin-left:auto;padding:0 16px\}/.test(head)   // builder item 470: at the site's own fold width, never under a phone's
      && css.includes('.site-menu .menu-call{display:block}'));
}
{
  const fx = fixture('harbor');
  fx.content.locations[0] = { ...fx.content.locations[0], phone: '(818) 555-0123 ext. 4' };
  fx.content.identity.phone = '(818) 555-0100';
  const home = String((await draw(fx))['index.html']);
  ok('A6: the location’s own number comes first, and an extension, which a phone can’t dial, is left off the call (not off the words)',
    home.includes('<a class="btn call-btn" href="tel:8185550123">Call</a>') && home.includes('<li class="menu-call"><a href="tel:8185550123">Call (818) 555-0123 ext. 4</a></li>'));
  const { validateThemeTokens } = await import(`${P}/lib/devmode.ts`);
  eq('A7: the style setting takes on or off and nothing else', ['on', 'off', 'maybe'].map((v) => validateThemeTokens({ call_button: v }).tokens.call_button ?? null), ['on', 'off', null]);
}

// ═══ B. the emergency line in the strip ═══
{
  const id = (line) => ({ identity: { business_name: 'Copper Line', emergency_line: line } });
  eq('B1: none set, nothing drawn', [emergencyLine(id('')), emergencyLine(id('   ')), emergencyLine({ identity: { business_name: 'x' } })], ['', '', '']);
  eq('B2: the number in it is a tap to call, the rest stays words',
    emergencyLine(id('Burst pipe? Call (818) 555-0199, day or night')), '<span class="em-line">Burst pipe? Call <a href="tel:8185550199">(818) 555-0199</a>, day or night</span>');
  eq('B3: two numbers, a +1 and dots; 24/7 and a year aren’t numbers to call',
    emergencyLine(id('24/7 since 2009: +1 818.555.0199 or 555-0100')), '<span class="em-line">24/7 since 2009: <a href="tel:+18185550199">+1 818.555.0199</a> or <a href="tel:5550100">555-0100</a></span>');
  eq('B4: words are made safe, and runs of spaces are one', emergencyLine(id('No  water? <b>Call</b> "now" & we\'ll come')), '<span class="em-line">No water? &lt;b&gt;Call&lt;/b&gt; &quot;now&quot; &amp; we&#39;ll come</span>');
  for (const slug of TEMPLATES) {
    const fx = fixture(slug);
    fx.content.identity.emergency_line = 'Burst pipe? Call (818) 555-0199, day or night';
    const home = String((await draw(fx))['index.html']);
    const strip = (home.match(/<div class="strip">[\s\S]*?<\/div><\/div>/) || [''])[0];
    ok(`B5 [${slug}]: the line is in the strip under the welcome${strip.includes('id="open-now"') ? ', right after Open now' : ''}`,
      strip.includes('<span class="em-line">Burst pipe? Call <a href="tel:8185550199">(818) 555-0199</a>, day or night</span>')
        && (!strip.includes('id="open-now"') || strip.includes('aria-live="polite"></span><span class="em-line">')), strip.slice(0, 300));
    const plain = String((await draw(fixture(slug)))['index.html']);
    ok(`B6 [${slug}]: without one, the strip is as it was`, !plain.includes('em-line'));
  }
}

// ═══ C. the field ═══
{
  const { validateIdentity } = await import(`${P}/lib/validate.ts`);
  ok('C1: up to 90 characters saves; 91 is refused', validateIdentity({ emergency_line: 'x'.repeat(90) }).ok && !validateIdentity({ emergency_line: 'x'.repeat(91) }).ok);
  const { handleGetIdentity, handlePutIdentity } = await import(`${P}/routes/identity.ts`);
  const site = { id: '00000000-0000-4000-8000-000000000001', client_id: '00000000-0000-4000-8000-000000000002', status: 'live' };
  const principal = { kind: 'owner', userId: 'u1', tenantId: null, role: null, email: 'o@example.com', jwt: 'j', requestId: 'r' };
  let calls = [], before0312 = false;
  const db = async (path, init = {}) => {
    calls.push({ path, method: (init.method || 'GET').toUpperCase(), body: init.body ? JSON.parse(init.body) : null });
    if (before0312 && (path.includes('emergency_line') || (init.body || '').includes('emergency_line'))) return { ok: false, status: 400, json: { code: '42703', message: 'column does not exist' } };
    return { ok: true, status: 200, json: [{ site_id: site.id, ...(init.body ? JSON.parse(init.body) : {}) }] };
  };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
  const put = async (body) => { calls = []; const r = await handlePutIdentity(new Request('https://x.example/i', { method: 'PUT', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }), db, site, principal, {}); return { status: r.status, body: await r.json() }; };
  try {
    let r = await put({ emergency_line: 'Burst pipe? Call (818) 555-0199' });
    ok('C2: it saves, and Business details reads it back', r.status === 200 && calls[0].body.emergency_line === 'Burst pipe? Call (818) 555-0199' && calls[0].path.includes(',emergency_line'));
    before0312 = true;
    calls = [];
    const g = await handleGetIdentity(db, site, {});
    // (builder item 619 put a step first: without 0400's two columns, which a database before 0312 lacks too)
    ok('C3: before APPLY-0312 Business details is read again without it, the short description kept', g.status === 200 && calls.length === 3 && !calls[2].path.includes('emergency_line') && calls[2].path.includes('short_description'));
    r = await put({ tagline: 'Plumbing, day or night' });
    ok('C4: …a save that doesn’t set it still lands', r.status === 200 && calls.length === 3 && !calls[2].path.includes('emergency_line'));
    r = await put({ emergency_line: 'Burst pipe? Call us' });
    ok('C5: …and one that does says, in plain words, that this one field can’t be saved yet', r.status === 409 && r.body.error === 'not_ready' && /emergency line can’t be saved just yet/.test(r.body.message));
  } finally { globalThis.fetch = realFetch; }
  const { describeChanges } = await import(`${P}/lib/diff.ts`);
  const base = { identity: { business_name: 'M', description: 'D', phone: '', email: '' }, locations: [], settings: {}, offerings: [], testimonials: [], faqs: [], posts: [], redirects: [] };
  const said = (draft, live) => describeChanges(draft, live).changes.map((c) => c.sentence);
  ok('C6: a publish says what the line will read, and when it goes', said({ ...base, identity: { ...base.identity, emergency_line: 'Call (818) 555-0199' } }, base).includes('Your emergency line beside Open now reads “Call (818) 555-0199”.')
    && said(base, { ...base, identity: { ...base.identity, emergency_line: 'x' } }).includes('Your emergency line is removed.'));
  const { buildSnapshot } = await import(`${P}/lib/serializer.ts`);
  const manifest = JSON.parse(await Deno.readTextFile(new URL('../../supabase/functions/presence/templates/harbor/1.0.0/manifest.json', import.meta.url)));
  const MAIN = { address_line1: '12 Main St', address_line2: '', city: 'Burbank', region: 'CA', postal_code: '91502', country: 'US', phone: '', timezone: 'America/Los_Angeles', hours: [], holiday_exceptions: [], temporarily_closed: false, temporarily_closed_note: '' };
  const rows = (ident) => ({ presence_identity: [{ business_name: 'Copper Line', description: 'Plumbing.', ...ident }], presence_locations: [MAIN], presence_offerings: [], presence_testimonials: [], presence_faqs: [], presence_posts: [], presence_media: [], presence_redirects: [], presence_settings: [{}], presence_dev_customizations: [], presence_reviews: [], presence_content_library: [] });
  const opts = { templateSlug: 'harbor', templateVersion: '1.0.0', now: '2026-11-29T00:00:00.000Z' };
  const snap = (ident) => buildSnapshot(rows(ident), manifest, opts).snapshot.content.identity;
  ok('C8: the published content carries the line, its spaces tidied; a business without one is unchanged',
    snap({ emergency_line: '  Burst   pipe? Call (818) 555-0199 ' }).emergency_line === 'Burst pipe? Call (818) 555-0199' && !('emergency_line' in snap({})) && !('emergency_line' in snap({ emergency_line: '   ' })));
  const { CODE_NEWEST_CHANGE } = await import(`${P}/lib/schema_ledger.ts`);
  const mig = await Deno.readTextFile(new URL('../../supabase/migrations/0312_emergency_line.sql', import.meta.url));
  ok('C7: the column is text, empty by default, 90 at most, and the code asks for change 0312 at least',
    /add column if not exists emergency_line text not null default ''/.test(mig) && /check \(char_length\(emergency_line\) <= 90\)/.test(mig) && CODE_NEWEST_CHANGE >= 312);
}

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) Deno.exit(1);
