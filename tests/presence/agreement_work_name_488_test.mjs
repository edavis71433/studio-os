// ── Sales item 488: an agreement started from a standard one names the work as the client knows it ──
//   deno run --allow-read --allow-env --allow-net tests/presence/agreement_work_name_488_test.mjs
// The three standard agreements (and a saved template with the same word in it) said "Project:" and then the deal's own
// title, the studio's private name for the lead, and the client signed that. It is the name their proposal gives the
// work now, or "the project" when nothing names it. The page writes an agreement from the empty form
// (agreement-kit.js) and the server writes one from a saved template (lib/doc_placeholders.ts): both are run here
// against the same deal, and must give the same words. Every name and number is made up.
import { SITE_A, DEAL_NEW, PERSON, S, rid, db, net, mod, ok, done, quiet, fresh, A, req, call, row, cors } from './harbor_world.mjs';
const kit = new Function(`${Deno.readTextFileSync(new URL('../../agreement-kit.js', import.meta.url))}\nreturn { DDS_AGREEMENT_PACKAGES, docPlaceholderValues, fillDocPlaceholders, dealForDocs, agreementTitle: typeof agreementTitle === 'function' ? agreementTitle : () => 'not built' };`)();
const { contractHash } = await mod('lib/sales_lifecycle.ts');
const PRIVATE = 'Nora P., haggles, cheap', TPL = rid('4', 50);
const said = (text) => (String(text || '').match(/Project: +(.*)/) || [])[1] || '';
const line = (label, cents) => ({ label, qty: 1, unit_cents: cents });
let n = 0;
const prop = (title, o = {}) => { n++; return { id: rid('4', 100 + n), site_id: SITE_A, deal_id: DEAL_NEW, title, status: 'accepted', line_items: [line('Website', 240000)], subtotal_cents: 240000, currency: 'USD', terms: '', version: 1, page: null, sent_at: '2026-12-10T18:00:00Z', decided_at: '2026-12-12T18:00:00Z', deleted_at: null, created_at: `2026-12-${String(10 + n % 15).padStart(2, '0')}T18:00:00Z`, ...o }; };
const page = (title) => ({ cover: { title }, sections: [], price: { packages: [], addons: [], lines: [] } });
function deal(...proposals) {
  fresh(); row('presence_deals', DEAL_NEW).title = PRIVATE;
  db.tables.presence_proposals.push(...proposals);
  db.tables.presence_sales_templates = [{ id: TPL, site_id: SITE_A, kind: 'contract', name: 'Ours', title: 'Service agreement', body: kit.DDS_AGREEMENT_PACKAGES.growth.body, line_items: [], deleted_at: null, created_at: '2026-11-02T18:00:00Z', updated_at: '2026-11-02T18:00:00Z' }];
}
const read = async () => (await quiet(() => call(S.handleSalesDeal(req('GET', `/sales/deals/${DEAL_NEW}`), A().site, A().principal, DEAL_NEW, cors)))).body?.data || {};
const make = (b) => quiet(() => call(S.handleSalesContractCreate(req('POST', `/sales/deals/${DEAL_NEW}/contracts`, b), A().site, A().principal, DEAL_NEW, cors)));
// what each side writes for this deal, from the same words
const byServer = async (more = {}) => { const r = await make({ template_id: TPL, ...more }); return r.body?.data?.body || JSON.stringify(r); };
const byPage = (d, agree = d.to_agree || null) => kit.fillDocPlaceholders(kit.DDS_AGREEMENT_PACKAGES.growth.body, kit.docPlaceholderValues(kit.dealForDocs(d.deal, d.proposals, agree), d.contact, 'Studio A', undefined, d.studio_tz));

ok('there are three standard agreements, and each one names the project', Object.keys(kit.DDS_AGREEMENT_PACKAGES).length === 3 && Object.values(kit.DDS_AGREEMENT_PACKAGES).every((p) => /Project: +\{\{deal_title\}\}/.test(p.body)));

// ═══ what the work is called, on both sides ═══
for (const [what, want, ...ps] of [
  ['no proposal at all', 'the project'],
  ['the one they accepted', 'A new website for Pine Street Books', prop('A new website for Pine Street Books')],
  ['one out with them', 'Holiday shop refresh', prop('Holiday shop refresh', { status: 'sent', decided_at: null })],
  ['a page proposal, by its cover', 'A home for the bookshop', prop('Proposal', { page: page('A home for the bookshop') })],
  ['the accepted one before a newer one still out', 'The first one', prop('The first one', { created_at: '2026-12-11T18:00:00Z' }), prop('A later one', { status: 'sent', created_at: '2026-12-20T18:00:00Z' })],
  ['a proposal still a draft, which they never saw', 'the project', prop('Cheap one for Nora', { status: 'draft', sent_at: null, decided_at: null })],
  ['one they declined', 'the project', prop('A new website', { status: 'declined' })],
  ['one a newer version replaced', 'The new one', prop('The old one', { created_at: '2026-12-11T18:00:00Z', line_items: [line('Website', 100), { __meta__: { superseded_by: rid('4', 999) } }] }), prop('The new one', { status: 'sent', created_at: '2026-12-20T18:00:00Z' })],
  ['one with no name of its own', 'the project', prop('Proposal')],
  ['one called only "Estimate"', 'the project', prop('Estimate')],
]) {
  deal(...ps); const d = await read(), server = await byServer(), own = byPage(d);
  ok(`the server names ${what}`, said(server) === want, said(server));
  ok(`…the page names it the same`, said(own) === want, said(own));
  ok(`…and the two write one agreement, word for word`, server === own, [...server].findIndex((c, i) => c !== own[i]) + ` ${server.length} ${own.length}`);
  ok(`…with the studio’s own name for the deal nowhere in it`, !server.includes(PRIVATE) && !own.includes(PRIVATE));
}

// ═══ an agreement for some of what they accepted names those ═══
{
  const one = prop('A new website', { created_at: '2026-12-11T18:00:00Z' }), two = prop('Photo day', { created_at: '2026-12-14T18:00:00Z' }), three = prop('Proposal', { created_at: '2026-12-16T18:00:00Z' });
  deal(one, two);
  let d = await read();
  const both = byPage(d); let server = await byServer();
  ok('an agreement for two accepted proposals names both, oldest first', said(server) === 'A new website and Photo day' && said(both) === said(server) && server === both, `${said(server)} | ${said(both)}`);
  deal(one, two); d = await read();
  const pre = await make({ preview: true, covers: [one.id] });
  server = await byServer({ covers: [one.id] });
  ok('for the older one alone, it names that one, on both sides', said(server) === 'A new website' && said(byPage(d, pre.body?.data?.to_agree)) === 'A new website', `${said(server)} | ${said(byPage(d, pre.body?.data?.to_agree))}`);
  deal(one, two, three); d = await read(); server = await byServer();
  ok('when one of them has no name, none is left out in silence: "the project"', said(server) === 'the project' && said(byPage(d)) === 'the project', `${said(server)} | ${said(byPage(d))}`);
}

// ═══ what can't be read is never the private name ═══
{
  deal(prop('A new website')); net.failWhen = (m, url) => /presence_proposals\?.*title/.test(url);
  const server = await byServer(); net.failWhen = null;
  ok('with the proposal’s name unread, it says "the project"', said(server) === 'the project' && !server.includes(PRIVATE), said(server));
}

// ═══ words already there stay ═══
{
  // the studio's own words, typed on the page or in its template
  deal(prop('A new website'));
  const typed = `Project: Autumn work for Nora\nThe terms we agreed. A 50% deposit is due on signing.`;
  const r = await make({ body: typed, title: 'Service agreement' });
  ok('a name the studio types is kept as typed', r.status === 201 && r.body.data.body === typed, r.text.slice(0, 200));
  db.tables.presence_sales_templates[0].body = `Project: ${PRIVATE}\n{{client_company}}`;
  const t = await make({ template_id: TPL });
  ok('…and so is one it typed into its own template', t.body?.data?.body === `Project: ${PRIVATE}\nPine Street Books`, t.text.slice(0, 200));
}
{
  // an agreement written before this, with the old words in it: sent, read again and sent again as it is
  deal(prop('A new website'));
  const body = kit.DDS_AGREEMENT_PACKAGES.growth.body.replaceAll('{{deal_title}}', PRIVATE).replace(/\{\{\w+\}\}/g, 'x'), terms = { covers: [db.tables.presence_proposals[0].id] };
  const OLD = rid('4', 300), hash = await contractHash(body, terms);
  db.tables.presence_contracts.push({ id: OLD, site_id: SITE_A, deal_id: DEAL_NEW, proposal_id: null, title: 'Service agreement', body, content_hash: hash, terms_snapshot: terms, status: 'draft', version: 1, created_at: '2026-12-13T18:00:00Z', sent_at: null, signed_at: null, deleted_at: null });
  const shown = (await read()).contracts?.[0]?.body;
  const send = () => quiet(() => call(S.handleSalesContractSend(req('POST', `/sales/contracts/${OLD}/send`, {}), A().site, A().principal, OLD, cors)));
  const first = await send(), sent = { ...row('presence_contracts', OLD) }, again = await send(), now = row('presence_contracts', OLD);
  ok('an agreement already saved keeps every word it has', shown === body && first.status === 200 && sent.status === 'sent' && sent.body === body, `${first.status} ${first.text.slice(0, 200)}`);
  ok('…and one already sent, with the hash it was sent with', again.status === 200 && now.body === body && now.content_hash === hash && again.body?.content_hash === hash, `${again.status} ${now.content_hash}`);
  ok('…which still answers to those words', now.content_hash === await contractHash(now.body, terms));
}

// ═══ the agreement's own title, which the client reads too ═══
{
  const t = kit.agreementTitle;
  ok('its title names the person or their business, never the deal', t({ name: 'Nora Pine', company: 'Pine Street Books' }) === 'Service agreement — Nora Pine' && t({ name: '', company: 'Pine Street Books' }) === 'Service agreement — Pine Street Books' && t(null) === 'Service agreement', t(null));
}
// ═══ a draft saved before this still has the deal's title: said before it goes, and changed only on a press ═══
{
  const asked = [], answers = [];
  const kit2 = new Function('ddsConfirm', `${Deno.readTextFileSync(new URL('../../agreement-kit.js', import.meta.url))}\nreturn { ask: typeof askWorkName === 'function' ? askWorkName : async () => 'no such check' };`)(async (q) => { asked.push(q); return answers.shift(); });
  const D = { title: 'Nora P., haggles, cheap' }, C = { name: 'Nora Pine', company: 'Pine Street Books' };
  const old = { title: 'Service agreement — Nora P., haggles, cheap', body: 'SERVICE AGREEMENT\nProject:        Nora P., haggles, cheap\nWe build the project. Nora P., haggles, cheap $& $1.' };
  const run = async (k, d, c, work, yes) => { asked.length = 0; answers.splice(0, 9, yes); let wrote = null; const on = await kit2.ask(k, d, c, work, async (x) => { wrote = x; return true; }); return { on, wrote, q: asked[0] || null, n: asked.length }; };
  let r = await run(old, D, C, 'A new website $&', true);
  ok('before it goes the page shows the line and the heading, and the words they would have', r.n === 1 && r.q.text.includes('“Project: Nora P., haggles, cheap” and “Service agreement — Nora P., haggles, cheap”') && r.q.text.includes('“Project: A new website $&” and “Service agreement — Nora Pine”') && /Nothing is sent yet/.test(r.q.text), JSON.stringify(r.q));
  ok('…one press writes those two and nothing else', r.on === true && r.wrote?.title === 'Service agreement — Nora Pine' && r.wrote?.body === 'SERVICE AGREEMENT\nProject:        A new website $&\nWe build the project. Nora P., haggles, cheap $& $1.', JSON.stringify(r.wrote));
  r = await run(old, D, C, '', false);
  ok('…left as it is, nothing is written and the send goes on to its own question', r.on === true && r.wrote === null && r.n === 1 && r.q.text.includes('“Project: the project”'), JSON.stringify(r));
  for (const [what, k, d, c, work] of [
    ['a draft that names the work as they know it', { title: 'Service agreement — Nora Pine', body: 'Project:   A new website\nx' }, D, C, 'A new website'],
    ['the studio’s own words on that line', { title: 'Service agreement', body: 'Project: Autumn work' }, D, C, 'A new website'],
    ['a deal titled as their proposal is', { title: 'Service agreement', body: 'Project: a  NEW website' }, { title: 'A new website' }, C, 'A new website'],
    ['a deal titled as one of two proposals is', { title: 'Service agreement', body: 'Project: A new website' }, { title: 'A new website' }, C, 'A new website and Photo day'],
    ['a deal titled with their own name', { title: 'Service agreement — Nora Pine', body: 'Project: Pine Street Books' }, { title: 'Pine Street Books' }, C, ''],
    ['an agreement with no such line', { title: 'Service agreement', body: 'The terms we agreed, for Nora P., haggles, cheap.' }, D, C, ''],
    ['a deal with no title', { title: 'Service agreement', body: 'Project: the project' }, { title: '' }, C, ''],
  ]) { r = await run(k, d, c, work, true); ok(`nothing is asked about ${what}`, r.on === true && r.n === 0 && r.wrote === null, JSON.stringify(r)); }
}
{
  // the server writes the words into the same draft, with what it covers and a fingerprint that answers to them
  deal(prop('A new website'));
  const id = rid('4', 301), gone = rid('4', 302), sentId = rid('4', 303), terms = { covers: [db.tables.presence_proposals[0].id] }, body = `Project: ${PRIVATE}\nThe terms we agreed.`;
  const draft = async (over) => ({ id, site_id: SITE_A, deal_id: DEAL_NEW, proposal_id: null, title: `Service agreement — ${PRIVATE}`, body, content_hash: await contractHash(body, terms), terms_snapshot: terms, status: 'draft', version: 1, created_at: '2026-12-13T18:00:00Z', sent_at: null, deleted_at: null, ...over });
  db.tables.presence_contracts.push(await draft({}), await draft({ id: gone, deal_id: rid('4', 777) }), await draft({ id: sentId, status: 'sent', sent_at: '2026-12-14T18:00:00Z' }));
  const good = 'Project: A new website\nThe terms we agreed.', count = db.tables.presence_contracts.length;
  let r = await make({ draft: { id, title: 'Service agreement — Nora Pine', body: good } });
  const now = row('presence_contracts', id);
  ok('the words are written into the same draft, which stays a draft', r.status === 200 && now.body === good && now.title === 'Service agreement — Nora Pine' && now.status === 'draft' && db.tables.presence_contracts.length === count, `${r.status} ${r.text.slice(0, 200)}`);
  ok('…it still covers what it covered, and its fingerprint answers to the new words', JSON.stringify(now.terms_snapshot) === JSON.stringify(terms) && now.content_hash === await contractHash(good, terms));
  r = await quiet(() => call(S.handleSalesContractSend(req('POST', `/sales/contracts/${id}/send`, {}), A().site, A().principal, id, cors)));
  ok('…and it is those words that go out', r.status === 200 && row('presence_contracts', id).status === 'sent' && row('presence_contracts', id).body === good, r.text.slice(0, 200));
  r = await make({ draft: { id: sentId, title: 'x', body: good } });
  ok('one that went out keeps its words, and says why', r.status === 409 && row('presence_contracts', sentId).body === body && /went out already/.test(r.body?.message || ''), `${r.status} ${r.text.slice(0, 200)}`);
  r = await make({ draft: { id: gone, title: 'x', body: good } });
  ok('one on another deal isn’t found', r.status === 404 && row('presence_contracts', gone).body === body, `${r.status}`);
  r = await make({ draft: { id: rid('4', 301), title: 'x', body: '  ' } });
  ok('with no words nothing is written', r.status === 422 && row('presence_contracts', id).body === good, `${r.status}`);
  r = await make({ draft: { id, title: 'x', body: 'x'.repeat(50001) } });
  ok('one too long to keep whole isn’t cut short', r.status === 422 && row('presence_contracts', id).body === good, `${r.status} ${row('presence_contracts', id).body.length}`);
  net.failWhen = (m, url) => m === 'GET' && /presence_contracts\?id=eq/.test(url);
  r = await quiet(() => make({ draft: { id, title: 'x', body } }).catch((e) => ({ status: 502, text: String(e) }))); net.failWhen = null;
  ok('a draft that can’t be read isn’t written over, nor said to be gone', r.status === 502 && row('presence_contracts', id).body === good && db.tables.presence_contracts.length === count, `${r.status} ${r.text}`);
}
done('AN AGREEMENT NAMES THE WORK AS THE CLIENT KNOWS IT (sales 488)');
