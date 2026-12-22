// ── Three small truths (builder item 957) ──
// · The number of documents the helper may read is counted before another is kept, and when it can't be
//   counted nothing is added and the page says so.
// · Each client's latest check of its website is found, however many checks the busy sites had since.
// · A website made elsewhere writes its tags in its own order, with its own quotes: the checks read them as
//   they read ours, and say "none" only when there is none.
// The real handler, the real gather behind Home, the real checks. Made-up names.
//   deno run --allow-read --allow-env --allow-net tests/presence/small_truths_957_test.mjs
import { installFakePostgrest } from './fake_pgrst.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const uuid = (c, n = 0) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${String(n).padStart(12, '0')}`;
const quiet = async (fn) => { const e = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = e; } };
const db = installFakePostgrest({ maxRows: 1000 });
const inner = globalThis.fetch;
let down = null;   // a table that can't be read just now; writes to it go through
globalThis.fetch = (url, init = {}) => (down && String(url).includes(`/rest/v1/${down}?`) && ['GET', 'HEAD'].includes((init.method || 'GET').toUpperCase())
  ? Promise.resolve(new Response('{"message":"boom"}', { status: 500 })) : inner(url, init));

// ═══ how many documents may be kept ═══
{
  const { handleKnowledgeImport, handleKnowledgeDelete } = await import('../../supabase/functions/presence/routes/knowledge.ts');
  const site = { id: uuid('a'), client_id: uuid('c'), status: 'live' }, who = { kind: 'client', userId: uuid('1'), email: 'owner@garden.example' };
  const doc = (i) => ({ id: uuid('d', i), site_id: site.id, filename: `Notes ${i}.txt`, content_text: 'x', extracted: { items: [] }, deleted_at: null });
  const kept = () => db.tables.presence_knowledge_docs.filter((d) => !d.deleted_at).length;
  const add = async () => { const r = await quiet(() => handleKnowledgeImport(new Request('http://x/knowledge/import', { method: 'POST', body: JSON.stringify({ filename: 'Prices.txt', content: 'Lawn care from $40 a visit. Hedges from $60 a visit.' }) }), site, who, {})); return { status: r.status, body: await r.json() }; };
  const world = (n) => db.reset({ presence_knowledge_docs: Array.from({ length: n }, (_, i) => doc(i)), presence_change_events: [] });
  world(9); let r = await add();
  ok('a tenth document is kept', r.status === 200 && kept() === 10, JSON.stringify(r));
  r = await add();
  ok('an eleventh isn\'t, and the page says why', r.status === 400 && r.body.error === 'limit' && kept() === 10, JSON.stringify(r));
  down = 'presence_knowledge_docs'; r = await add(); down = null;
  ok('while they can\'t be counted nothing is added, and the page says so', r.status === 502 && r.body.error === 'read_failed' && /nothing was added/i.test(r.body.message) && kept() === 10, `${JSON.stringify(r)} ${kept()}`);
  world(1); db.failMethod.set('presence_knowledge_docs', 'PATCH');
  const gone = await quiet(() => handleKnowledgeDelete(site, uuid('d', 0), who, {})), said = await gone.json(); db.failMethod.clear();
  ok('a document that couldn\'t be removed is never "not here"', gone.status === 502 && said.error === 'write_failed' && kept() === 1, `${gone.status} ${JSON.stringify(said)}`);
}

// ═══ each client's latest check ═══
{
  const { gather } = await import('../../supabase/functions/presence/agency/routes.ts');
  const { buildPortfolio } = await import('../../supabase/functions/presence/agency/portfolio.ts');
  const AG = uuid('a', 1), BUSY = [uuid('b', 1), uuid('b', 2)], QUIET = uuid('b', 3), NEVER = uuid('b', 4), all = [...BUSY, QUIET, NEVER];
  const at = (min) => new Date(Date.parse('2026-12-01T00:00:00Z') + min * 60_000).toISOString();
  const run = (site_id, id, min, more = {}) => ({ id, site_id, started_at: at(min), finished_at: at(min), error_text: null, ...more });
  const found = (run_id, type, human) => ({ id: uuid('e', Math.floor(Math.random() * 1e9)), run_id, type, severity: 'critical', human });
  const world = (runs, evidence) => db.reset({
    presence_agency_clients: all.map((site_id) => ({ agency_id: AG, site_id, status: 'active', tags: [], owner_email: '', assigned: null, notes: '', onboarded_at: '2026-01-01T00:00:00Z', portal_only: false })),
    presence_sites: all.map((id) => ({ id, client_id: uuid('c', Number(id.slice(-1))), edition: 'presence', status: 'live', last_published_at: at(0), custom_domain: null, netlify_site_id: 'nf', offline_at: null, uptime_fail_streak: 0, last_change_at: null })),
    clients: all.map((id) => ({ id: uuid('c', Number(id.slice(-1))), name: `Client ${id.slice(-1)}` })), presence_entitlements: [], presence_evidence_runs: runs, presence_evidence: evidence,
  });
  // the quiet site was checked once, before 1,300 checks of the two busy ones; its newest check of all broke off
  const runs = [run(QUIET, uuid('f', 9001), 1), run(QUIET, uuid('f', 9000), 0), run(QUIET, uuid('f', 9002), 5000, { finished_at: null }),
    ...Array.from({ length: 1300 }, (_, i) => run(BUSY[i % 2], uuid('f', i), 100 + i))];
  world(runs, [found(uuid('f', 9001), 'website.http_status', 'The website answered with an error.'), found(uuid('f', 9000), 'seo.title_missing', 'An older word.'), found(uuid('f', 1299), 'website.live_fetch_failed', 'It could not be reached.'), found(uuid('f', 3), 'seo.title_missing', 'An older word.')]);
  db.log = [];
  const input = await quiet(() => gather(AG, at(9000))), of = (site) => input.evidence.filter((e) => e.site_id === site).map((e) => e.human);
  ok('a quiet site\'s latest check counts, behind 1,300 of the busy ones', of(QUIET).join() === 'The website answered with an error.', JSON.stringify(input.evidence));
  ok('…as its row on Home shows', buildPortfolio(input).find((r) => r.site_id === QUIET)?.criticals === 1);
  ok('…and each busy one still has its own latest, and only that', of(BUSY[1]).join() === 'It could not be reached.' && of(BUSY[0]).length === 0, JSON.stringify(input.evidence));
  ok('…a site never checked has none', of(NEVER).length === 0);
  const asks = db.reads('presence_evidence_runs?').length;
  ok('…in a few reads, not one for every site', asks >= 2 && asks <= 4, String(asks));
  world(runs.slice(0, 40), []); db.log = []; await quiet(() => gather(AG, at(9000)));
  ok('with few checks one read is enough, as before', db.reads('presence_evidence_runs?').length === 1, String(db.reads('presence_evidence_runs?').length));
}

// ═══ a website made elsewhere, read as it was written ═══
{
  const { PROVIDERS } = await import('../../supabase/functions/presence/evidence/providers.ts');
  const { makeEmit } = await import('../../supabase/functions/presence/evidence/contract.ts');
  const { assessMigrationReadiness } = await import('../../supabase/functions/presence/monitor/readiness.ts');
  const BODY = `<body><nav></nav><main><h1>Lawn care in Pasadena</h1><p>${'We mow, trim and tidy gardens every week. '.repeat(12)}</p></main><footer></footer></body>`;
  const TYPES = ['seo.title_missing', 'seo.description_missing', 'seo.canonical_missing', 'seo.noindex', 'structured_data.schema_missing', 'metadata.og_missing', 'metadata.favicon_missing', 'media.og_image_missing', 'aeo.entity_links_missing'];
  const says = (head) => {
    const out = [];
    const input = { site: { id: uuid('a'), status: 'live', edition: 'monitor' }, now: '2026-12-01T00:00:00Z', external: true, everPublished: false, draft: { identity: { business_name: 'Garden', social: {} }, locations: [], offerings: [], faqs: [], posts: [], testimonials: [], settings: {} }, live: null,
      fileMap: {}, fileMapFrom: 'none', pages: [{ path: '/', html: `<!doctype html><html lang="en"><head>${head}</head>${BODY}</html>` }], mediaRows: [{ id: 'm', mime: 'image/jpeg', bytes: 1000, width: 10, height: 10, alt_text: 'A lawn' }], usedMediaIds: ['m'], unpublishedChangeEvents: 0, connected: [], opt: {} };
    for (const p of PROVIDERS.filter((x) => ['seo', 'structured_data', 'metadata', 'technical_seo', 'aeo', 'visual_assets'].includes(x.name))) p.provide(input, makeEmit(input.site.id, p.name, input.now, out));
    return { types: [...new Set(out.map((i) => i.type))].filter((t) => TYPES.includes(t)).sort(), moved: assessMigrationReadiness([{ path: '/', html: input.pages[0].html }], []).seo };
  };
  const D = 'Weekly lawn and garden care for homes in Pasadena, with a price before we start.', LD = '{"@context":"https://schema.org","@type":"LocalBusiness","name":"Garden","sameAs":["https://social.example/garden"]}';
  const ours = says(`<title>Garden, lawn care in Pasadena</title><meta name="description" content="${D}"><link rel="canonical" href="https://garden.example/"><meta property="og:title" content="Garden"><meta property="og:description" content="${D}"><meta property="og:image" content="https://garden.example/a.jpg"><link rel="icon" href="/favicon.ico"><script type="application/ld+json">${LD}</script>`);
  const theirs = says(`<title data-rh='true'>\n Garden, lawn care in Pasadena </title><meta content='${D}' data-x name='description'/>\n<link href="https://garden.example/" rel='canonical'/><meta content="Garden" property='og:title'><META CONTENT="${D}" PROPERTY="og:description"><meta content=https://garden.example/a.jpg property=og:image><link href='/favicon.ico' type="image/x-icon" rel='shortcut icon'><script id="s" type='application/ld+json' class="x">${LD}</script>`);
  const none = says('<!-- <meta name="description" content="Not yet"> --><meta name="viewport" content="description canonical"><link rel="stylesheet" href="/canonical.css"><meta name="description" content="">');
  const hidden = says(`<title>Garden</title><meta content="noindex, follow" name="robots">`);
  ok('a page written our way has nothing missing', ours.types.length === 0, ours.types.join(' '));
  ok('the same page in another order, with other quotes and other attributes, has nothing missing either', theirs.types.length === 0, theirs.types.join(' '));
  ok('a page with none of them is still told so', none.types.join(' ') === 'media.og_image_missing metadata.favicon_missing metadata.og_missing seo.canonical_missing seo.description_missing seo.title_missing structured_data.schema_missing', none.types.join(' '));
  ok('a page that asks search engines to leave it out is found, whatever the order', hidden.types.includes('seo.noindex'), hidden.types.join(' '));
  ok('what would carry over in a move is counted the same way', theirs.moved.titles_preserved === 1 && theirs.moved.descriptions_preserved === 1 && none.moved.titles_preserved === 0 && none.moved.descriptions_preserved === 0, JSON.stringify([theirs.moved, none.moved]).slice(0, 300));
}

const passed = results.filter(Boolean).length;
console.log(`\n════ THREE SMALL TRUTHS, ITEM 957: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
