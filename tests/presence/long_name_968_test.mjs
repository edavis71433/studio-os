// Builder item 968: a business whose name is its web address ("BurbankPipePros.example") had an opening headline wider than
// a phone in all eight designs, and the whole page slid sideways with it. This draws the real pages; the widths are measured
// in a browser (tests/e2e/looks-and-dates-dec-22.spec.ts).
const P = '../../supabase/functions/presence';
Deno.env.set('PRESENCE_PUBLIC_URL', 'https://example-site.example');
const { renderSnapshot } = await import(`${P}/lib/render.ts`);
const { fullFixture, TEMPLATES } = await import('./full_fixture.mjs');
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) pass++; else { fail++; console.log('FAIL ', n, note); } };
const SITE = { baseUrl: 'https://example-site.example', siteId: '11111111-1111-4111-8111-111111111111' };
const LONG = 'BurbankPipePros.example';
const draw = async (t, over = {}, settings = {}) => {
  const snap = fullFixture(t);
  snap.content.identity = { ...snap.content.identity, ...over };
  snap.content.settings = { ...snap.content.settings, ...settings };
  return await renderSnapshot(snap, SITE);
};
const headline = (html) => (/<h1\b[^>]*>[\s\S]*?<\/h1>/.exec(html) || [''])[0];
/** the shared style file: its name carries a fingerprint, so it is found, never guessed */
const styles = (files) => { const k = Object.keys(files).find((x) => /^\/?assets\/site-[^/]*\.css$/.test(x)); if (!k) throw new Error('no shared style file'); return String(files[k]); };
const words = (html) => html.replace(/<[^>]+>/g, '');

for (const t of TEMPLATES) {
  const usual = await draw(t, { business_name: 'Harbor & Pine Studio' }), long = await draw(t, { business_name: LONG, tagline: 'Drains and water heaters, done right.' });
  const h = headline(String(long['index.html']));
  ok(`${t}: a long name’s headline shrinks with its column`, words(h) === LONG && /container-type:inline-size/.test(h) && /font-size:min\(1em,calc\(100cqw \/ \d+\.\d\)\)/.test(h), h.slice(0, 260));
  ok(`${t}: …and a name with no long word is drawn as it always was`, !/container-type/.test(headline(String(usual['index.html']))), headline(String(usual['index.html'])).slice(0, 200));
  const about = headline(String(long['about/index.html'] ?? ''));
  ok(`${t}: the About page’s heading holds the name, so it shrinks too`, words(about) === `About ${LONG}` && /container-type:inline-size/.test(about), about.slice(0, 200));
  ok(`${t}: …and stays as it was for a name with no long word`, headline(String(usual['about/index.html'] ?? '')) === '<h1>About Harbor &amp; Pine Studio</h1>', headline(String(usual['about/index.html'] ?? '')).slice(0, 200));
  const css = styles(long);
  ok(`${t}: any other word in the opening may break before it leaves the page`, /(?:^|[},\n])\.hero(?:,[^{}]*)?\{overflow-wrap:anywhere\}/.test(css), (/[^}]*\{overflow-wrap:anywhere\}/.exec(css) || [''])[0].slice(0, 160));
  ok(`${t}: …and so may one on About, Services, Contact and the rest, where a table keeps its columns`, /(?:^|[},\n])\.built(?:,[^{}]*)?\{overflow-wrap:break-word\}/.test(css));
  ok(`${t}: no list keeps a column wider than a small phone`, !/minmax\((?:29[0-9]|[3-9][0-9]{2})px/.test(css), (css.match(/[^{}]*\{[^{}]*minmax\((?:29[0-9]|[3-9][0-9]{2})px[^{}]*\}/g) || []).join(' ').slice(0, 200));
}
// a long email runs off a small phone too, and so does the name in the footer: they may wrap after an @ or a dot, and the words stay the same
{
  const EMAIL = 'service@burbankpipefittings.example', files = await draw('harbor', { business_name: LONG, email: EMAIL }), short = await draw('harbor', { business_name: 'Harbor & Pine Studio', email: 'hello@pine.example' });
  const links = (html) => [...html.matchAll(/<a href="mailto:[^"]*">([\s\S]*?)<\/a>/g)].map((m) => m[1]).filter((w) => /@/.test(w));
  for (const at of ['index.html', 'contact/index.html']) {
    const got = links(String(files[at]));
    ok(`${at}: a long email may wrap after its @ and its dots`, got.length > 1 && got.every((w) => w === '<span>service@<wbr>burbankpipefittings.<wbr>example</span>'), JSON.stringify(got));
    ok(`${at}: …and the link still holds the whole address`, String(files[at]).split(`href="mailto:${EMAIL}"`).length - 1 >= got.length);
    ok(`${at}: a short one is drawn as it was`, links(String(short[at])).every((w) => w === 'hello@pine.example'), JSON.stringify(links(String(short[at]))));
  }
  const html = String(files['index.html']);
  ok('the name in the header and in the footer may wrap before a capital and after its dot', /<span class="brand-name">Burbank<wbr>Pipe<wbr>Pros\.<wbr>example<\/span>/.test(html) && /<footer[\s\S]*<h2>Burbank<wbr>Pipe<wbr>Pros\.<wbr>example<\/h2>/.test(html));
  ok('…and on the page for a wrong address, where the button leads back Home', String(files['404.html']).includes('<a class="btn" href="/"><span>Back to Burbank<wbr>Pipe<wbr>Pros.<wbr>example</span></a>') && String(short['404.html']).includes('<a class="btn" href="/">Back to Harbor &amp; Pine Studio</a>'));
  ok('…and one no longer than words are is left alone', /<span class="brand-name">MacGillicuddy’s Place<\/span>/.test(String((await draw('harbor', { business_name: 'MacGillicuddy’s Place' }))['index.html'])));
  ok('the footer’s columns may break a longer word still', /footer\.site \.cols\{overflow-wrap:break-word\}/.test(styles(files)));
}
// the newer openings: the line under the name is the headline there, and the name is when there is none
for (const opening of ['panel', 'editorial', 'type']) {
  const html = String((await draw('aurora', { business_name: LONG, tagline: '' }, { hero_layout: opening }))['index.html']), h = headline(html);
  ok(`the newer opening '${opening}': the same`, words(h) === LONG && /container-type:inline-size/.test(h), h.slice(0, 200));
}
console.log(`\n════ A LONG NAME ON A PHONE (builder item 968): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) Deno.exit(1);
