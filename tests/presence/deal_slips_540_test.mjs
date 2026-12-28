// ── Sales items 540, 541 and 543: a deleted deal's drafts, a deposit that waits, and the charts' count ──
//   deno run --allow-read --allow-env --allow-net tests/presence/deal_slips_540_test.mjs
// 540: a proposal or an agreement whose deal is in Recently deleted can't be sent, its page says so, and Files says why a
//      photo on such a proposal can't be found. 541: Home says what the deal says while the deposit waits. 543: Pipeline's
//      chart counts a customer's deal as won, as the figures above it do. Every name and number is made up.
import { SITE_A, CLIENT_A, DEAL_NEW, S, rid, db, net, mod, ok, done, quiet, fresh, A, req, call, row, cors } from './harbor_world.mjs';
const PP = await mod('routes/proposal_pages.ts'), F = await mod('lib/file_places.ts'), AG = await mod('agency/routes.ts'), N = await mod('agency/needs_you.ts');
const PROP = rid('4', 1), CON = rid('4', 2), PHOTO = rid('e', 7), DEP = rid('b', 7);
const LINES = [{ label: 'Website', qty: 1, unit_cents: 300000 }];
const made = { deleted_at: null, created_at: '2026-12-20T18:00:00Z', updated_at: '2026-12-20T18:00:00Z' };
function start(o = {}) {
  fresh(); Object.assign(row('presence_deals', DEAL_NEW), { title: 'Bakery site', stage: 'proposal', expected_value_cents: 300000, deleted_at: null, ...o.deal });
  db.tables.presence_proposals = [{ id: PROP, site_id: SITE_A, deal_id: DEAL_NEW, title: 'A new website', status: 'draft', line_items: LINES, subtotal_cents: 300000, currency: 'usd', terms: '', version: 1, page: { v: 1, design: 'letter', cover: { title: 'A new website', photo_id: PHOTO }, sections: [], price: { packages: [], addons: [], lines: [{ id: 'l1', label: 'Website', cents: 300000 }] } }, sent_at: null, decided_at: null, expires_at: null, first_viewed_at: null, ...made, ...o.proposal }];
  db.tables.presence_contracts = [{ id: CON, site_id: SITE_A, deal_id: DEAL_NEW, proposal_id: null, title: 'Service agreement', body: 'A 50% deposit of $1,500 is due when you sign.', content_hash: 'h', terms_snapshot: {}, status: 'draft', version: 1, sent_at: null, signed_at: null, ...made, ...o.contract }];
  db.tables.presence_invoices = o.invoices || []; net.emails.length = 0; net.failWhen = null;
}
const DELETED = '2026-12-21T18:00:00Z';
const go = (f) => quiet(() => call(f));
const sendP = (b = {}) => go(S.handleSalesProposalSend(req('POST', `/sales/proposals/${PROP}/send`, b), A().site, A().principal, PROP, cors));
const sendC = (b = {}) => go(S.handleSalesContractSend(req('POST', `/sales/contracts/${CON}/send`, b), A().site, A().principal, CON, cors));
const page = () => go(PP.handleProposalPageGet(A().site, PROP, cors));
const same = (r) => r.status === 409 && r.body.error === 'deal_gone' && /Recently deleted/.test(r.body.message) && /bring/i.test(r.body.message);

// ═══ 540: a deleted deal ═══
{
  start({ deal: { deleted_at: DELETED } });
  let r = await sendP();
  ok('540: a draft proposal of a deleted deal isn’t sent, and the answer says where the deal is', same(r), `${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
  ok('540: …it stays a draft, and nobody is emailed', row('presence_proposals', PROP).status === 'draft' && !row('presence_proposals', PROP).sent_at && net.emails.length === 0, JSON.stringify([row('presence_proposals', PROP).status, net.emails.length]));
  r = await sendC();
  ok('540: a draft agreement of a deleted deal isn’t either', same(r), `${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
  ok('540: …it stays a draft, with no deposit invoice made and no email', row('presence_contracts', CON).status === 'draft' && db.tables.presence_invoices.length === 0 && net.emails.length === 0);
  r = await page();
  ok('540: the proposal’s page is told its deal is deleted', r.status === 200 && r.body.data.deal_gone === true && r.body.data.deal === null, JSON.stringify(r.body?.data?.deal_gone));
  start({ deal: { deleted_at: DELETED }, proposal: { status: 'sent', sent_at: '2026-12-20T18:00:00Z' }, contract: { status: 'sent', sent_at: '2026-12-20T18:00:00Z' } });
  r = await sendP(); const c = await sendC();
  ok('540: one that went out before gives no link either: it would open nothing', same(r) && same(c) && !r.body.url && !c.body.url, `${r.status} ${c.status}`);
}
{
  start(); net.failWhen = (m, u) => m === 'GET' && /presence_deals\?/.test(u);
  let r = await sendP(); const c = await sendC();
  ok('540: when the deal can’t be read, neither is sent, and it says to try again', r.status === 503 && c.status === 503 && /try again/i.test(r.body.message) && row('presence_proposals', PROP).status === 'draft' && row('presence_contracts', CON).status === 'draft', `${r.status} ${c.status}`);
  r = await page(); net.failWhen = null;
  ok('540: …and the page doesn’t say it was deleted when that isn’t known', r.status === 200 && r.body.data.deal_gone === false, JSON.stringify([r.status, r.body?.data?.deal_gone]));
  r = await page();
  ok('540: a deal that is there: the page says nothing of it', r.body.data.deal_gone === false && r.body.data.deal?.id === DEAL_NEW);
  r = await sendP();
  ok('540: …and its proposal goes as before', r.status === 200 && row('presence_proposals', PROP).status === 'sent', `${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
}
{
  start({ deal: { deleted_at: DELETED } });
  const at = async () => (await F.filePlaces(SITE_A, PHOTO)).find((p) => p.surface === 'proposal');
  let p = await at();
  ok('540: Files says the proposal that uses a photo is on a deleted deal, so it can be found', p?.label === 'the cover of the proposal “A new website” (draft, and its deal is in Recently deleted)' && p.holds === true, JSON.stringify(p));
  row('presence_deals', DEAL_NEW).deleted_at = null; p = await at();
  ok('540: …and says nothing of the deal when it is there', p?.label === 'the cover of the proposal “A new website” (draft)', JSON.stringify(p));
}

// ═══ 541: signed, and the deposit waits ═══
{
  const paid = (o) => ({ id: DEP, site_id: SITE_A, deal_id: DEAL_NEW, number: 7, title: 'Deposit', purpose: 'deposit', status: 'open', amount_cents: 150000, processing_since: null, due_date: '2026-12-30', payment_for: null, recurring_id: null, stripe_url: 'https://pay.example/x', first_sent_at: '2026-12-20T18:00:00Z', link_gen: 1, created_by: 'x', send_on_due: null, ...made, ...o });
  const signed = { status: 'signed', signed_at: '2026-12-22T18:00:00Z', sent_at: '2026-12-20T18:00:00Z' };
  const notice = { id: 'n1', kind: 'deal_signed', period: `signed:${DEAL_NEW}`, tier: 'needs_you', headline: 'Agreement signed — ready to start building Bakery site', created_at: '2026-12-22T18:00:00Z' };
  const home = (jobs) => N.buildNeedsYou({ nowIso: '2026-12-22T20:00:00Z', today: '2026-12-22', sites: [], nextJobs: jobs, own: { site_id: SITE_A, notices: [notice], deals: { [DEAL_NEW]: { stage: 'contract', contact_name: 'Pine Street Books', converted_client_id: null } } } }).filter((r) => r.kind === 'deal');
  const read = async (invoices, contract = signed) => { start({ deal: { stage: 'contract' }, contract, invoices }); return quiet(() => AG.readNextJobs(SITE_A, '2026-12-22', '2026-12-22T20:00:00Z')); };
  const card = async () => (await quiet(() => AG.readNextJobs(SITE_A, '2026-12-22', '2026-12-22T20:00:00Z', [DEAL_NEW])))[0];
  let h = home(await read([paid()])), said = (await card()).title;
  ok('541: while the deposit waits, Home has one row for the deal, in the deal’s own words', h.length === 1 && said === 'They signed. The deposit invoice is waiting for them.' && h[0].what === 'they signed. The deposit invoice is waiting for them.' && h[0].name === 'Pine Street Books', JSON.stringify(h));
  ok('541: …and its button shows the invoice instead of Start building', h[0]?.verb === 'See the invoice' && h[0].href === `/pipeline.html?deal=${DEAL_NEW}&dtab=billing`, JSON.stringify(h[0]));
  h = home(await read([paid({ processing_since: '2026-12-22T19:00:00Z' })]));
  ok('541: a payment on its way says that', h.length === 1 && h[0].what === 'they signed. Their deposit payment is on its way.' && h[0].verb === 'See the invoice', JSON.stringify(h));
  h = home(await read([paid({ status: 'paid', paid_at: '2026-12-22T19:30:00Z' })]));
  ok('541: once it is paid, Start building is Home’s row again', h.length === 1 && h[0].what === 'they paid the deposit. Start building.' && h[0].verb === 'Start building', JSON.stringify(h));
  h = home(await read([]));
  ok('541: …and where no deposit was asked for, as before', (await read([], { ...signed, body: 'No deposit is due.' }), h = home(await quiet(() => AG.readNextJobs(SITE_A, '2026-12-22', '2026-12-22T20:00:00Z'))), h.length === 1 && h[0].verb === 'Start building'), JSON.stringify(h));
  h = home(await read([paid({ due_date: '2026-12-21' })]));
  ok('541: an overdue deposit is Home’s own row for that invoice, so the signature doesn’t say Start building beside it', /overdue/.test((await card()).title) && h.length === 0, JSON.stringify([(await card()).title, h]));
  h = home(null);
  ok('541: when the deals’ next steps couldn’t be read, the row says what is known: they signed', h.length === 1 && h[0].what === 'signed the agreement' && h[0].verb === 'Open deal' && !/#convert/.test(h[0].href), JSON.stringify(h));
}

// ═══ 543: the charts count as the figures above them ═══
{
  const html = Deno.readTextFileSync(new URL('../../pipeline.html', import.meta.url));
  const line = /\n  const stages=STAGES\.map\(.*\n/.exec(html)?.[0] || '', rule = /\nconst wonOr=.*\n/.exec(html)?.[0] || '';
  const list = [{ stage: 'contract', w: 140000 }, { stage: 'contract', w: 0, converted_client_id: 'c1' }, { stage: 'won', w: 5, converted_client_id: 'c2' }, { stage: 'lost', w: 0 }];
  const stages = new Function('list', `const STAGES=['contract','won','lost'],stageLabel=(s)=>s,money0=(n)=>n,worthOf=(d)=>d.w;${rule}${line};return stages;`)(list);
  const { summarizePipeline } = await mod('lib/sales_lifecycle.ts');
  const above = summarizePipeline(list.map((d) => ({ ...d, updated_at: '2026-12-20T18:00:00Z' })), '2026-12-22T20:00:00Z').by_stage.find((s) => s.stage === 'contract').count;
  ok('543: “Deals by stage” says Agreement out 1, as the figure above it does, and Won 2', above === 1 && stages.map((s) => `${s.label} ${s.n}`).join(', ') === 'contract 1, won 2, lost 1', JSON.stringify([above, stages]));
  const cells = /\n    rows:(list\.map\(d=>\[.*\]\)),\n/.exec(html)?.[1] || '[]';
  const printed = new Function('list', `const CONTACT_NAME=null,stageLabel=(s)=>s,money0=(n)=>n,worthOf=(d)=>d.w,niceDay=(d)=>d,shownStep=()=>'';${rule};return ${cells};`)(list).map((c) => c[2]).join(', ');
  ok('543: the printed and downloaded list names its stage the same way', printed === 'contract, won, won, lost', printed);
}
done('DEAL SLIPS 540, 541, 543');
