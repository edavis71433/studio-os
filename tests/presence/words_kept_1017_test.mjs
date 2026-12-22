// ── Builder item 1017: a long post keeps its end ──
//   deno run --allow-read --allow-env --allow-net tests/presence/words_kept_1017_test.mjs
// A blog post longer than 20,000 characters lost its end when it saved, and nothing said so: the writing screen cut the
// text before it sent it. Now one much higher limit is kept in one place on the server (lib/blog.ts POST_BODY_MAX) and
// once on the page (blog-studio.js), nothing is ever cut to fit it, and a post over it is refused in a sentence.
//   A  the writing screen's own code reads a long post whole, and holds the server's number
//   B  the save: a long post is kept to its last word; one over the limit is refused, and nothing is written
//   C  a post brought in from an old site
//   D  the AI: what it writes, and its edit of a text longer than the part it reads
//   E  the published page, the list, the feed and the search with a post at the limit, in all eight designs
//   F  odd text (a line of brackets) draws in a moment, and links come out as they always have
import { installFakePostgrest } from './fake_pgrst.mjs';

const db = installFakePostgrest({ unique: { presence_redirects: [['site_id', 'from_path']], presence_posts: [['site_id', 'slug']] } });
const { TEMPLATES, fixture } = await import('./full_fixture.mjs');   // after the stand-in: it loads the server's own files
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + String(note).slice(0, 400) : ''}`); };
const P = '../../supabase/functions/presence';
const B = await import(`${P}/lib/blog.ts`);
const LIMIT = B.POST_BODY_MAX || 20_000;
const commas = (n) => Number(n).toLocaleString('en-US');

/** A post of n characters, in paragraphs, ending in words of its own. */
const LAST = 'The very last words of this post.';
const longPost = (n, last = LAST) => {
  const paras = []; let left = n - last.length - 2;
  for (let i = 1; left > 0; i++) { const p = `Paragraph ${i}. ${'We bake before the sun is up, and the first loaves are out by six. '.repeat(6)}`.slice(0, left).trim() || 'So'; paras.push(p); left -= p.length + 2; }
  const all = [...paras, last].join('\n\n');
  return all.length < n ? 'S' + 'o'.repeat(n - all.length - 1) + all : all.length > n ? all.slice(all.length - n) : all;   // to the character
};

// ═══ A. the writing screen's own code, run with just enough of a page around it ═══
const studio = (() => { const win = {}; new Function('window', 'document', Deno.readTextFileSync(new URL('../../blog-studio.js', import.meta.url)))(win, {}); return win.DDSBlogStudio; })();
const E = (tagName, ...kids) => { const childNodes = kids.map((k) => (typeof k === 'string' ? { nodeType: 3, nodeValue: k } : k)); return { nodeType: 1, tagName, childNodes, children: childNodes.filter((n) => n.nodeType === 1), dataset: {}, getAttribute: () => null }; };
const typed = (md) => E('DIV', ...md.split('\n\n').map((p) => E('P', p)));
{
  const post = longPost(30_000);
  const read = studio.htmlToMd(typed(post));
  ok('A1: a post of 30,000 characters is read to its last word', read === post, `${read.length} of ${post.length} characters, ending “${read.slice(-40)}”`);
  const over = longPost(LIMIT + 5_000);
  ok('A2: a post over the limit is read whole too, so nothing is dropped before the writer is told', studio.htmlToMd(typed(over)).endsWith(LAST) && studio.htmlToMd(typed(over)).length > LIMIT);
  ok('A3: the page and the server hold the same number, and it is a much higher one', studio.bodyMax === B.POST_BODY_MAX && LIMIT >= 100_000, `page ${studio.bodyMax}, server ${B.POST_BODY_MAX}`);
}

// ═══ B. saving a post ═══
const SITE = '00000000-0000-4000-8000-000000001017', CLIENT = '00000000-0000-4000-8000-000000001018', POST = '00000000-0000-4000-8000-0000000010a1';
const site = { id: SITE, client_id: CLIENT, edition: 'presence', status: 'live', netlify_site_id: 'nf1', custom_domain: null, last_published_at: null, template_slug: 'harbor', template_version: '1.0.0' };
const owner = { kind: 'client', userId: 'u1', tenantId: null, role: null, email: 'owner@bakery.example', jwt: 'j', requestId: 'r' };
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
{
  const { handleCollection } = await import(`${P}/routes/content.ts`);
  let wrote = [];
  const siteDb = async (path, init = {}) => { const m = (init.method || 'GET').toUpperCase(), body = init.body ? JSON.parse(init.body) : null; if (m !== 'GET') wrote.push({ m, path, body }); return { ok: true, status: 200, json: [{ id: POST, ...(body || {}) }] }; };
  db.reset({ presence_sites: [site], presence_settings: [{ site_id: SITE }], presence_posts: [{ id: POST, site_id: SITE, title: 'Our bread', slug: 'our-bread', body_md: 'Short.', status: 'draft', published_at: null, deleted_at: null }], presence_change_events: [], presence_redirects: [] });
  const save = async (method, body) => { wrote = []; const r = await quiet(() => handleCollection(new Request(`https://x.example/posts${method === 'PATCH' ? '/' + POST : ''}`, { method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }), siteDb, site, owner, 'posts', method === 'PATCH' ? POST : null, {})); return { status: r.status, body: await r.json() }; };
  const saved = () => wrote.find((w) => typeof w.body?.body_md === 'string')?.body?.body_md || '';
  const sixty = longPost(60_000);
  let r = await save('PATCH', { body_md: sixty });
  ok('B1: a post of 60,000 characters saves to its last word', r.status === 200 && saved() === sixty, `${r.status}, ${saved().length} characters: ${r.body?.message || ''}`);
  const full = longPost(LIMIT);
  r = await save('PATCH', { body_md: full });
  ok('B2: a post exactly at the limit saves whole', full.length === LIMIT && r.status === 200 && saved() === full, `${full.length}, ${r.status}`);
  r = await save('PATCH', { title: 'Our bread', body_md: longPost(LIMIT + 12_400) });
  const said = String(r.body?.message || '');
  ok('B3: one over it is refused, and nothing is written', r.status === 422 && !wrote.length, `${r.status}, ${wrote.length} writes`);
  ok('B4: …in a sentence that says how much is over, what a post holds, and that nothing changed', said.includes('12,400 characters too long') && said.includes(commas(LIMIT)) && /nothing was changed/i.test(said), said);
  ok('B5: …short enough for the page to show it as it is', /^[A-Z]/.test(said) && said.length < 160 && !/_/.test(said), `${said.length}: ${said}`);
  r = await save('PATCH', { body_md: longPost(LIMIT + 1) });
  ok('B6: one character over reads as one', /\b1 character too long/.test(String(r.body?.message || '')), r.body?.message);
  r = await save('POST', { title: 'New', body_md: longPost(LIMIT + 1) });
  ok('B7: a new post is held to the same', r.status === 422 && !wrote.length && /too long/.test(String(r.body?.message || '')), `${r.status} ${r.body?.message || ''}`);
}

// ═══ C. a post from an old site ═══
const L = await import(`${P}/lib/site_import.ts`);
const HOST = 'old-bakery.example';
const oldPost = (title, paras) => `<html><head><meta property="og:type" content="article"><title>${title}</title></head><body><main><h1>${title}</h1>${paras.map((p) => `<p>${p}</p>`).join('')}</main></body></html>`;
const PAGES = {
  '/blog/many-lines': oldPost('Many lines', [...Array.from({ length: 700 }, (_, i) => `Line ${i + 1} of our long story about bread and butter.`), LAST]),
  '/blog/long': oldPost('A long story', longPost(60_000).split('\n\n')),
  '/blog/longest': oldPost('The longest story', longPost(LIMIT + 30_000).split('\n\n')),
  '/blog/one-block': oldPost('One block', ['We bake before the sun is up. '.repeat(1_200) + LAST]),
};
let asked = [], answer = '{}';
const inner = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url instanceof Request ? url.url : url));
  if (u.hostname === HOST) return PAGES[u.pathname] ? new Response(PAGES[u.pathname], { status: 200, headers: { 'content-type': 'text/html' } }) : new Response('not here', { status: 404 });
  if (u.hostname === 'api.anthropic.com') { asked.push(JSON.parse(String(init.body))); return new Response(JSON.stringify({ model: 'test-model', content: [{ type: 'text', text: answer }] }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  return inner(url, init);
};
{
  const R = await import(`${P}/routes/site_import.ts`);
  db.reset({ presence_sites: [site], presence_settings: [{ site_id: SITE, pages: [], page_seo: {}, updated_at: '2026-12-06T10:00:00Z' }], presence_posts: [], presence_media: [], presence_redirects: [], presence_change_events: [], presence_dev_customizations: [], presence_sales_templates: [] });
  const bring = async (path) => { const r = await quiet(() => R.handleImportBring(new Request('https://fn.test/x', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from: HOST, urls: [`https://${HOST}${path}`] }) }), { ...site, status: 'ready' }, owner, {})); const res = (await r.json())?.data?.results?.[0] || {}; return { ...res, body: (db.tables.presence_posts || []).find((p) => p.title === res.title)?.body_md || '' }; };
  let p = await bring('/blog/many-lines');
  ok('C1: an old post of 700 lines comes in to its last line', p.state === 'in' && p.body.includes('Line 700 of') && p.body.endsWith(LAST) && !p.cut, `${p.body.split('\n\n').length} lines, cut: ${p.cut}`);
  p = await bring('/blog/long');
  ok('C2: an old post of 60,000 characters comes in whole', p.state === 'in' && p.body === longPost(60_000) && !p.cut, `${p.body.length} characters, cut: ${p.cut}`);
  p = await bring('/blog/one-block');
  ok('C3: one written as a single block of words comes in whole, not as its title', p.state === 'in' && p.body.endsWith(LAST), `${p.body.length} characters: ${p.body.slice(0, 40)}`);
  p = await bring('/blog/longest');
  ok('C4: one past the most a post holds says so, with the number and what to do', p.cut === true && p.body.length <= LIMIT && p.body.length > LIMIT - 1_000 && String(p.message).includes(commas(p.body.length)) && /second post/.test(p.message), `${p.body.length}: ${p.message}`);
  const huge = L.oldPostText([{ kind: 'p', text: 'We bake before the sun is up. '.repeat(Math.ceil(LIMIT / 30) + 100).trim() }], 'x');
  ok('C5: a single block past it brings in as much as fits, and says so', huge.cut === true && huge.body.length <= LIMIT && huge.body.length > LIMIT - 100, `${huge.body.length}`);
  // a page (not a post) that long says what stayed out; it used to stop at the 400th line without a word
  const terms = L.readOldPage(`<html><body><main><h1>Terms</h1>${Array.from({ length: 700 }, (_, i) => `<p>Rule ${i + 1}: the customer agrees to it as it is written here.</p>`).join('')}</main></body></html>`, `https://${HOST}/terms`);
  const made = L.pageSections(terms.nodes, () => null), words = JSON.stringify(made.sections);
  ok('C6: an old page of 700 lines keeps its last line, or says something was left out', words.includes('Rule 700:') || made.leftOut > 0, `${terms.nodes.length} lines read, ${made.leftOut} said left out`);
}

// ═══ D. the AI ═══
{
  const EN = await import(`${P}/writer/engine.ts`), ED = await import(`${P}/writer/editor.ts`), C = await import(`${P}/writer/contract.ts`);
  const facts = { posts_full: [{ id: POST, title: 'Our bread', body_md: 'Short.', excerpt: '', shown: true }], faqs_full: [], offerings: [], industry: '' };
  const sixty = longPost(60_000);
  ok('D1: a post the AI writes keeps every word', EN.sanitizePayload({ post: { title: 'T', body_md: sixty } }, 'post', facts).post?.body_md === sixty);
  ok('D2: …and so does one it improves', ED.sanitizeEditPayload({ posts_edit: [{ id: POST, title: 'T', body_md: sixty }] }, 'edit_post', facts).posts_edit?.[0]?.body_md === sixty);
  ok('D3: the AI’s own limit for a post is the save’s', C.FIELD_CAPS.post_body === B.POST_BODY_MAX, String(C.FIELD_CAPS.post_body));

  // "Improve it with help" on a post longer than the part the AI reads: keeping the draft would lose the rest
  Deno.env.set('ANTHROPIC_KEY', 'test-key');
  const W = await import(`${P}/routes/editor.ts`), RW = await import(`${P}/routes/writer.ts`);
  const seed = (body_md) => { asked = []; db.reset({ presence_sites: [site], presence_identity: [{ site_id: SITE, business_name: 'Bright Bakery' }], presence_posts: [{ id: POST, site_id: SITE, title: 'Our bread', slug: 'our-bread', body_md, excerpt: '', status: 'published', deleted_at: null, updated_at: '2026-12-01T10:00:00Z' }], presence_ai_drafts: [], presence_settings: [{ site_id: SITE }], presence_entitlements: [{ client_id: CLIENT, product: 'presence', plan: 'presence', founder: true }] }); };
  const improve = async () => { const r = await quiet(() => W.handleEditorImprove(new Request('https://x.example/editor/improve', { method: 'POST', body: JSON.stringify({ kind: 'edit_post', action: 'rewrite', target_id: POST }) }), site, {})); return { status: r.status, body: await r.json() }; };
  answer = JSON.stringify({ options: [{ label: 'A', tone: 'warm', payload: { posts_edit: [{ id: POST, title: 'Our bread', body_md: 'We bake before the sun is up.' }] } }], missing_facts: [] });
  seed(longPost(9_000));
  let r = await improve();
  ok('D4: the AI doesn’t rewrite a post it can’t read to the end: it is never asked, and no draft is kept', r.status >= 400 && asked.length === 0 && db.tables.presence_ai_drafts.length === 0, `${r.status}, asked ${asked.length}, drafts ${db.tables.presence_ai_drafts.length}`);
  ok('D5: …and says so in plain words', /too long/i.test(r.body?.message || '') && /nothing was changed/i.test(r.body?.message || '') && r.body.message.length < 160, r.body?.message);
  seed(longPost(3_000));
  r = await improve();
  ok('D6: a post it can read whole is still improved', r.status === 200 && asked.length === 1 && db.tables.presence_ai_drafts.length === 1, `${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);

  // "Write with AI" on a long text box: Shorter or Warmer puts its answer in place of the whole text
  const rewrite = async (text) => { asked = []; const x = await quiet(() => RW.handleWriterRewrite(new Request('https://x.example/writer/rewrite', { method: 'POST', body: JSON.stringify({ action: 'shorten', text, field: 'text' }) }), site, {})); return { status: x.status, body: await x.json() }; };
  answer = JSON.stringify({ text: 'We bake early.' });
  r = await rewrite(longPost(9_000));
  ok('D7: Shorter on a text longer than the AI reads is refused, and it is never asked', r.status >= 400 && asked.length === 0 && /too long/i.test(r.body?.message || '') && r.body.message.length < 160, `${r.status}, asked ${asked.length}: ${r.body?.message || ''}`);
  r = await rewrite(longPost(7_900));
  ok('D8: …one it can read whole goes to it with its last words', r.status === 200 && asked.length === 1 && JSON.stringify(asked[0]).includes(LAST), `${r.status}, asked ${asked.length}`);
  Deno.env.delete('ANTHROPIC_KEY');
}

// ═══ E. the published site with a post at the limit ═══
{
  const { renderSnapshot } = await import(`${P}/lib/render.ts`);
  const SITE_CONFIG = { baseUrl: 'https://bright-bakery.example', brand: { credit: 'Site by Davis Digital Studio' } };
  const withPost = (slug, body_md) => { const s = fixture(slug); s.content.posts = [{ ...s.content.posts[0], id: POST, title: 'Our whole story', slug: 'our-whole-story', body_md, excerpt: '', published_at: '2026-06-01T17:00:00Z' }, ...s.content.posts.slice(1)]; return s; };
  const lost = [], grown = []; let slowest = 0;
  for (const slug of TEMPLATES) {
    const short = await renderSnapshot(withPost(slug, longPost(2_000)), SITE_CONFIG);
    const t0 = performance.now();
    const files = await renderSnapshot(withPost(slug, longPost(LIMIT)), SITE_CONFIG);
    slowest = Math.max(slowest, performance.now() - t0);
    if (!String(files['updates/our-whole-story/index.html'] || '').includes(LAST)) lost.push(slug);
    for (const [k, v] of Object.entries(files)) if (k !== 'updates/our-whole-story/index.html' && String(v).length > String(short[k] || '').length + 500) grown.push(`${slug} ${k}: ${String(short[k] || '').length} to ${String(v).length}`);
  }
  ok(`E1: the post’s own page shows it to its last word, in all ${TEMPLATES.length} designs`, TEMPLATES.length === 8 && !lost.length, lost.join(', '));
  ok('E2: the home page, the list, the feed, the search and every other file stay as small as with a short post', !grown.length, grown.join('; '));
  ok('E3: a whole site with it is drawn in a few seconds at most', slowest < 5_000, `${slowest.toFixed(0)} ms`);
}

// ═══ F. odd text, and links as they were ═══
{
  // run in a worker, so a drawing that takes minutes fails the test instead of holding it up
  const at = (f) => new URL(`${P}/lib/${f}`, import.meta.url).href;
  const code = `import { renderPostBody, postSummary } from '${at('blog.ts')}'; import { plainSnippet } from '${at('search_index.ts')}'; import { plainWords } from '${at('template_kit.ts')}';
    const n = 200000, odd = { brackets: '['.repeat(n), 'brackets, one closed': '['.repeat(n - 2) + '](', 'links never closed': '[a]('.repeat(n / 4), 'open signs': '<'.repeat(n), marks: '[a]{.'.repeat(n / 5) }, took = {};
    for (const [k, v] of Object.entries(odd)) { const t = performance.now(); renderPostBody(v, {}, () => ''); postSummary({ body_md: v }); plainSnippet(v); plainWords(v); took[k] = Math.round(performance.now() - t); }
    postMessage(took);`;
  const w = new Worker(URL.createObjectURL(new Blob([code], { type: 'application/javascript' })), { type: 'module' });
  const took = await new Promise((resolve) => { const t = setTimeout(() => resolve(null), 20_000); w.onmessage = (e) => { clearTimeout(t); resolve(e.data); }; w.onerror = (e) => { clearTimeout(t); e.preventDefault(); resolve({ error: String(e.message) }); }; });
  w.terminate();
  ok('F1: a post of nothing but brackets is drawn, listed and searched in moments', !!took && !took.error && Object.values(took).every((ms) => ms < 5_000), took ? JSON.stringify(took) : 'not done in 20 seconds');

  // the links are found in one pass now; the pattern they were found with stays here, to hold it to the same answer
  const M = await import(`${P}/lib/markdown.ts`);
  const PATTERN = /\[([^\]]+)\]\(((?:[^()\s]|\([^()\s]*\)|\()+)\)/g, tell = (words, to) => `<${words}|${to}>`;
  let seed = 1017; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  const BITS = ['[', ']', '(', ')', '[a](', '](', 'b', ' ', '\n', 'https://x.example/a', '(c)', '**', '[]', '()'];
  const differ = [];
  for (let i = 0; i < 40_000; i++) { let s = ''; for (let k = rnd(14); k >= 0; k--) s += BITS[rnd(BITS.length)]; const was = s.replace(PATTERN, (_m, a, b) => tell(a, b)), now = typeof M.eachLink === 'function' ? M.eachLink(s, tell) : null; if (was !== now && differ.length < 3) differ.push(`${JSON.stringify(s)}: ${JSON.stringify(was)}, now ${JSON.stringify(now)}`); }
  ok('F2: links come out exactly as before, on 40,000 made-up lines', !differ.length, differ.join(' ; '));
}

const failed = results.filter((x) => !x).length;
console.log(`\n════ WORDS KEPT (item 1017): ${results.length - failed}/${results.length} ${failed ? 'FAILED' : 'PASSED'} ════`);
Deno.exit(failed ? 1 : 0);
