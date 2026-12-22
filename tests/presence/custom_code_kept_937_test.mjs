// ── Builder item 937: a pick in Look keeps the site's own CSS and HTML ──
//   deno run --allow-read --allow-env --allow-net tests/presence/custom_code_kept_937_test.mjs
// Seen live on a made-up site, Dec 22 2026: one line of custom CSS saved, then one color picked in the
// editor by the studio, and the CSS was gone from the draft while the bar said "Everything saved". The
// editor sends the colors alone, and the server took a field it wasn't sent as empty and wrote it so.
// "Save custom CSS" cleared the custom HTML the same way. An owner's own save was already right
// (round eight, kit_and_dev_reads_test.mjs). Now a save writes the fields it was sent and no others,
// its answer shows what is stored, and a read that failed is never sent to a page as empty boxes.
// Drives routes/dev.ts against the pretend PostgREST, and the editor's own Undo. Made-up names only.
import { installFakePostgrest } from './fake_pgrst.mjs';

const db = installFakePostgrest({ notNull: true });
let pass = 0; const failed = [];
const ok = (n, p, note = '') => { if (p) pass++; else failed.push(n); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' (' + note + ')'}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };

const dev = await import('../../supabase/functions/presence/routes/dev.ts');
const SITE = '93793793-0000-4000-8000-000000000937';
const site = { id: SITE, client_id: 'c1', status: 'live', last_published_at: null, template_slug: 'harbor', template_version: '1.0.0', custom_domain: null, netlify_site_id: null, edition: 'presence' };
const studio = { kind: 'staff', userId: 'u-studio', email: 'studio@example.test' };
const seat = (role) => ({ kind: 'client', userId: 'u-' + role, email: role + '@example.test', member: { site_id: SITE, role } });

const TOKENS = { accent: '#225588', radius: '6px' }, CSS = '.hero h1{letter-spacing:-.02em}', HTML = '<p class="note">Open late on Fridays.</p>';
const stored = () => db.tables.presence_dev_customizations.find((r) => r.site_id === SITE);
const world = (row = {}) => db.reset({ presence_dev_customizations: [{ site_id: SITE, theme_tokens: { ...TOKENS }, custom_css: CSS, custom_html: HTML, ...row }], presence_settings: [{ site_id: SITE }], presence_site_members: [], presence_change_events: [] });
const kept = (tokens, css, html) => { const r = stored(); return same(r?.theme_tokens, tokens) && r?.custom_css === css && r?.custom_html === html; };
const save = async (body, who = studio) => {
  const before = db.writes('presence_dev_customizations').length;
  const res = await quiet(() => dev.handleDevCustomizationPut(new Request('http://stub.local/x', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) }), 'jwt', site, who, {}));
  const j = await res.json().catch(() => ({}));
  return { status: res.status, ...j, data: j.data || {}, wrote: db.writes('presence_dev_customizations').length - before, now: JSON.stringify(stored()) };
};
const shows = (r, tokens, css, html) => same(r.data.saved, { theme_tokens: tokens, custom_css: css, custom_html: html });
const adjusted = (r) => !!(r.data.sanitized?.css || r.data.sanitized?.html || r.data.rejected_tokens?.length || /adjusted/.test(r.data.message || ''));

// ═══ 1. one field at a time: the others stay as they are stored ═══
for (const [who, p] of [['the studio', studio], ['a Developer', seat('developer')]]) {
  world();
  const r = await save({ theme_tokens: { accent: '#23635a', radius: '6px' } }, p);
  ok(`${who} picks a color: it lands, and the site's own CSS and HTML stay (was: both written empty)`, r.status === 200 && kept({ accent: '#23635a', radius: '6px' }, CSS, HTML), r.now);
  ok(`${who} picks a color: the answer shows the CSS and HTML that are stored (was: "")`, shows(r, { accent: '#23635a', radius: '6px' }, CSS, HTML), JSON.stringify(r.data.saved));
  ok(`${who} picks a color: nothing was "adjusted for safety"`, !adjusted(r), JSON.stringify(r.data));
}
{
  world();
  const r = await save({ custom_css: '.a{color:red}' });
  ok('the CSS alone: it lands, the colors and the HTML stay (was: both written empty)', r.status === 200 && kept(TOKENS, '.a{color:red}', HTML), r.now);
  ok('the CSS alone: the answer shows all three as stored', shows(r, TOKENS, '.a{color:red}', HTML), JSON.stringify(r.data.saved));
  world();
  const h = await save({ custom_html: '<p>New hours</p>' });
  ok('the HTML alone: it lands, the colors and the CSS stay', h.status === 200 && kept(TOKENS, CSS, '<p>New hours</p>') && shows(h, TOKENS, CSS, '<p>New hours</p>'), h.now);
  world();
  // what the editor's "Save custom CSS" sent before this, from a tab left open over a release
  const t = await save({ theme_tokens: TOKENS, custom_css: '.a{color:red}' });
  ok('the colors and the CSS together: the HTML stays (was: written empty)', t.status === 200 && kept(TOKENS, '.a{color:red}', HTML), t.now);
  world();
  const all = await save({ theme_tokens: { bg: '#ffffff' }, custom_css: '.b{color:blue}', custom_html: '<p>Hi</p>' });
  ok('all three: all three land', all.status === 200 && kept({ bg: '#ffffff' }, '.b{color:blue}', '<p>Hi</p>') && shows(all, { bg: '#ffffff' }, '.b{color:blue}', '<p>Hi</p>'), all.now);
}

// ═══ 2. an empty field clears itself, a missing one never does ═══
{
  world();
  const c = await save({ custom_css: '' });
  ok('an empty CSS box clears the CSS and nothing else', c.status === 200 && kept(TOKENS, '', HTML) && c.data.saved.custom_css === '', c.now);
  world();
  const h = await save({ custom_html: '' });
  ok('an empty HTML box clears the HTML and nothing else', h.status === 200 && kept(TOKENS, CSS, ''), h.now);
  world();
  const t = await save({ theme_tokens: {} });
  ok('Original, which sets no colors, clears the colors and nothing else', t.status === 200 && kept({}, CSS, HTML) && !adjusted(t), t.now);
  world();
  const n = await save({ theme_tokens: { accent: '#23635a' }, custom_css: null, custom_html: null });
  ok('a null is a field that wasn’t sent', n.status === 200 && kept({ accent: '#23635a' }, CSS, HTML), n.now);
}
for (const [what, body] of [['an empty save', {}], ['a save that was cut off on the way', '{"theme_tokens":{"acc'], ['a save of something else', { colors: { accent: '#000000' } }]]) {
  world();
  const r = await save(body);
  ok(`${what}: nothing is written, and it never says "Saved" (was: the colors, the CSS and the HTML all written empty)`, r.status === 400 && r.wrote === 0 && kept(TOKENS, CSS, HTML) && !/^Saved/.test(r.message || ''), `${r.status} ${r.now}`);
}
{
  // a site with no row yet: the first color makes one, with nothing else in it
  db.reset({ presence_dev_customizations: [], presence_settings: [{ site_id: SITE }], presence_site_members: [], presence_change_events: [] });
  const r = await save({ theme_tokens: { accent: '#23635a' } });
  ok('a site with nothing stored: the first color saves, and the answer’s boxes are empty', r.status === 200 && same(stored()?.theme_tokens, { accent: '#23635a' }) && !stored()?.custom_css && shows(r, { accent: '#23635a' }, '', ''), `${r.status} ${JSON.stringify(r.data)}`);
}

// ═══ 3. "adjusted for safety" is about what was sent ═══
{
  // kept from before a rule changed: the cleaner would take part of it out today
  const OLD_CSS = '@import url(https://fonts.example/x.css);.a{color:red}', OLD_HTML = '<p onclick="x()">Hi</p>';
  world({ custom_css: OLD_CSS, custom_html: OLD_HTML });
  const r = await save({ theme_tokens: { accent: '#23635a' } });
  ok('older code the cleaner would change: a color pick leaves it alone and says nothing about it', r.status === 200 && kept({ accent: '#23635a' }, OLD_CSS, OLD_HTML) && !adjusted(r), JSON.stringify(r.data));
  world();
  const c = await save({ custom_css: '@import url(https://fonts.example/x.css);.a{color:red}' });
  ok('CSS that was adjusted says so, and only the CSS', c.status === 200 && c.data.sanitized?.css === true && c.data.sanitized?.html === false && /adjusted/.test(c.data.message) && !/@import/.test(stored()?.custom_css) && c.data.saved.custom_css === stored()?.custom_css, JSON.stringify(c.data));
  world();
  const h = await save({ custom_html: '<p>Hi</p><script>x()</script>' });
  ok('HTML that was adjusted says so, and only the HTML', h.status === 200 && h.data.sanitized?.html === true && h.data.sanitized?.css === false && !/script/.test(stored()?.custom_html), JSON.stringify(h.data));
  world();
  const t = await save({ theme_tokens: { accent: '#23635a', position: 'fixed' } });
  ok('a color setting that isn’t allowed is named, and the code stays', t.status === 200 && same(t.data.rejected_tokens, ['position']) && t.data.sanitized?.css === false && t.data.sanitized?.html === false && kept({ accent: '#23635a' }, CSS, HTML), JSON.stringify(t.data));
}

// ═══ 4. who may save what ═══
for (const role of ['business_owner', 'designer']) {
  world();
  const r = await save({ theme_tokens: { accent: '#23635a' }, custom_css: 'body{display:none}', custom_html: '' }, seat(role));
  ok(`${role}: colors land, code they may not write is left as it is, and the answer shows it so`, r.status === 200 && kept({ accent: '#23635a' }, CSS, HTML) && shows(r, { accent: '#23635a' }, CSS, HTML), r.now);
  world();
  const c = await save({ custom_css: 'body{display:none}' }, seat(role));
  ok(`${role}: code alone is refused, and their colors stay (was: the colors written empty, and "Saved")`, c.status === 403 && c.wrote === 0 && kept(TOKENS, CSS, HTML), `${c.status} ${c.now}`);
}

// ═══ 5. a read that failed is never "nothing there" ═══
{
  world();
  db.failMethod.set('presence_dev_customizations', 'GET');
  const r = await save({ theme_tokens: { accent: '#23635a' } });
  ok('the rest can’t be read: the save stops, says so, and nothing changes', r.status === 502 && r.wrote === 0 && /didn.t save/.test(r.message || ''), `${r.status} ${r.now}`);
  const all = await save({ theme_tokens: { bg: '#ffffff' }, custom_css: '.b{color:blue}', custom_html: '<p>Hi</p>' });
  ok('all three sent: nothing else needs reading, so it saves', all.status === 200 && kept({ bg: '#ffffff' }, '.b{color:blue}', '<p>Hi</p>'), `${all.status} ${all.now}`);
  // the page's own read: empty boxes from a failed read could be saved over the site's code
  const got = await quiet(() => dev.handleDevCustomizationGet('jwt', site, studio, {}).then(async (res) => ({ status: res.status, data: (await res.json().catch(() => ({}))).data }), (e) => ({ status: e?.name === 'ReadFailed' ? 502 : 500, name: e?.name })));
  ok('GET, read refused: it says so and sends no boxes (was: 200 with every box empty)', got.status === 502 && !got.data, JSON.stringify(got).slice(0, 120));
  db.failMethod.delete('presence_dev_customizations');
  const well = await (await dev.handleDevCustomizationGet('jwt', site, studio, {})).json();
  ok('GET, read working: what is stored', same(well.data.theme_tokens, { bg: '#ffffff' }) && well.data.custom_css === '.b{color:blue}' && well.data.custom_html === '<p>Hi</p>');
  db.reset({ presence_dev_customizations: [], presence_settings: [{ site_id: SITE }], presence_site_members: [] });
  const none = await dev.handleDevCustomizationGet('jwt', site, studio, {});
  const n = (await none.json()).data;
  ok('GET, a site with nothing stored: empty boxes, as before', none.status === 200 && same(n.theme_tokens, {}) && n.custom_css === '' && n.custom_html === '');
}

// ═══ 6. the brand color, and the whole brand, by the studio ═══
{
  world();
  const put = await quiet(() => dev.handleBrandKitPut(new Request('http://stub.local/x', { method: 'PUT', body: JSON.stringify({ brand_kit: { primary: '#2f5d8a' } }) }), 'jwt', site, studio, {}));
  ok('a brand color saved by the studio keeps the CSS and the HTML', put.status === 200 && stored()?.custom_css === CSS && stored()?.custom_html === HTML && stored()?.theme_tokens?.accent === '#2f5d8a', JSON.stringify(stored()));
  const apply = await quiet(() => dev.handleBrandKitApply('jwt', site, studio, {}));
  ok('…and so does Apply my brand', apply.status === 200 && stored()?.custom_css === CSS && stored()?.custom_html === HTML, JSON.stringify(stored()));
}

// ═══ 7. the editor: Undo and Redo of a look carry the colors alone, and saving CSS is no step of theirs ═══
{
  const src = Deno.readTextFileSync(new URL('../../presence-core.js', import.meta.url));
  const at = src.search(/^function undoPlanOf\(/m), fn = src.slice(at, src.indexOf('\n}', at) + 2);
  const names = ['UNDO_QUIET', 'S', 'BK', 'UNDO_BEFORE', 'undoClone', 'DESIGN_TOKENS', 'undoPick', 'identityLoaded', 'undoPagesPlan', 'UNDO_LIST_FIELDS', 'window'];
  const clone = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));
  const plan = new Function(...names, `${fn}\nreturn undoPlanOf;`)(0, { settings: {}, site: {} }, { settings: {} }, null, clone, { ...TOKENS }, () => ({}), () => true, () => null, {}, {});
  const pick = plan('PUT', '/dev/customization', { theme_tokens: { accent: '#23635a' } });
  ok('Undo and Redo of a pick send the colors and nothing else', same(pick?.before, { theme_tokens: TOKENS }) && same(pick?.after, { theme_tokens: { accent: '#23635a' } }), JSON.stringify(pick));
  ok('Save custom CSS leaves no "your colors and fonts" step behind', plan('PUT', '/dev/customization', { custom_css: '.a{color:red}' }) === null);
  // and what Undo sends, through the server, on the site as it is by then
  world({ theme_tokens: { accent: '#23635a' } });
  const back = await save(pick.before);
  ok('Undo puts the colors back and the code stays', back.status === 200 && kept(TOKENS, CSS, HTML), back.now);
  const again = await save(pick.after);
  ok('Redo brings them again and the code stays', again.status === 200 && kept({ accent: '#23635a' }, CSS, HTML), again.now);
}

console.log(`\n════ BUILDER ITEM 937: A PICK KEEPS THE SITE'S OWN CODE: ${pass}/${pass + failed.length} ${failed.length ? 'FAILED' : 'PASSED'} ════`);
if (failed.length) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
