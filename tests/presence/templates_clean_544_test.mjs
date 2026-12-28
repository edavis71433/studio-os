// ── Sales item 544: a template saved from one client's deal carries none of their words to the next ──
//   deno run --allow-read --allow-env --allow-net tests/presence/templates_clean_544_test.mjs
// "Save as template" kept the finished agreement: the client's name, company, email, work and price. Use on the next
// client's deal, and "+ Agreement" by itself, drafted from that text. Here the real routes save, draft and send for made-up
// clients. Which words are whose is lib/template_words.ts (template_words_544_test.mjs). Every name and number is made up.
import { SITE_A, SITE_B, DEAL_NEW, DEAL_ONE, PERSON, S, rid, db, net, mod, ok, done, quiet, fresh, A, person as signedIn, req, call, row, cors } from './harbor_world.mjs';
const kit = new Function(`${Deno.readTextFileSync(new URL('../../agreement-kit.js', import.meta.url))}\nreturn { DDS_AGREEMENT_PACKAGES };`)();
const B = () => ({ site: { id: SITE_B, client_id: 'b', edition: 'presence' }, principal: signedIn('jwt-b') });
const { contractHash } = await mod('lib/sales_lifecycle.ts');
const CON = rid('4', 1), PROP = rid('4', 2), OLD = rid('4', 3), DRAFT = rid('4', 4), PDRAFT = rid('4', 5), DEAL_MAY = rid('d', 7), MAY = rid('c', 7), DEAL_IVY = rid('d', 8), IVY = rid('c', 8);
const THEIRS = /pine|nora|3,450|1,725/i;
const LINES = [{ label: 'Website for Pine Street Books', qty: 1, unit_cents: 300000 }, { label: 'Photo day', qty: 1, unit_cents: 45000 }];
const PARTS = [{ pct: 40, when: 'sign' }, { pct: 60, when: 'done' }];
const contract = (id, deal_id, title, body, o = {}) => ({ id, site_id: SITE_A, deal_id, proposal_id: null, title, body, content_hash: 'as-it-was', terms_snapshot: {}, status: 'draft', version: 1, sent_at: null, signed_at: null, deleted_at: null, created_at: '2026-12-20T18:00:00Z', updated_at: '2026-12-20T18:00:00Z', ...o });
const proposal = (id, deal_id, title, o = {}) => ({ id, site_id: SITE_A, deal_id, title, status: 'accepted', line_items: LINES, subtotal_cents: 345000, currency: 'usd', terms: '', version: 1, page: null, sent_at: '2026-12-10T18:00:00Z', decided_at: '2026-12-12T18:00:00Z', deleted_at: null, created_at: '2026-12-10T18:00:00Z', updated_at: '2026-12-10T18:00:00Z', ...o });
const template = (kind, name, title, body, line_items = []) => ({ id: OLD, site_id: SITE_A, kind, name, title, body, line_items, created_by: 'x', deleted_at: null, created_at: '2026-12-01T18:00:00Z', updated_at: '2026-12-01T18:00:00Z' });
const person = (id, name, company, email) => ({ ...structuredClone(db.tables.presence_contacts[0]), id, name, company, email, client_id: null });
function start() {
  fresh(); const d = row('presence_deals', DEAL_NEW); d.title = 'Nora, slow payer'; d.expected_value_cents = 345000;
  db.tables.presence_contacts.push(person(MAY, 'May', '', 'may@tulips.example'), person(IVY, 'Ivy Chen', 'Bloom', 'ivy@bloom.example'), person(rid('c', 9), 'Reader Riley', 'Quiet Newsletter', 'riley@quiet.example'));
  db.tables.presence_deals.push({ ...structuredClone(d), id: DEAL_MAY, title: 'May', contact_id: MAY, stage: 'proposal', expected_value_cents: 90000 }, { ...structuredClone(d), id: DEAL_IVY, title: 'Bloom', contact_id: IVY, stage: 'proposal', expected_value_cents: 200000 });
  db.tables.presence_proposals.push(proposal(PROP, DEAL_NEW, 'A new website for Pine Street Books', { terms: 'We start when Nora Pine sends the photos. Write to nora@pine.example.' }));
  db.tables.presence_contracts = []; db.tables.presence_sales_templates = []; net.emails.length = 0; net.failWhen = null;
}
const go = (f) => quiet(() => call(f));
const templates = (b, who = A()) => go(S.handleSalesTemplates(req('POST', '/sales/templates', b), who.site, who.principal, cors));
const newest = (q) => go(S.handleSalesTemplates(req('GET', `/sales/templates?with_body=contract${q}`), A().site, A().principal, cors));
const agree = (deal, b) => go(S.handleSalesContractCreate(req('POST', `/sales/deals/${deal}/contracts`, b), A().site, A().principal, deal, cors));
const propose = (deal, b) => go(S.handleSalesProposalCreate(req('POST', `/sales/deals/${deal}/proposals`, b), A().site, A().principal, deal, cors));
const kept = () => db.tables.presence_sales_templates, text = (x) => JSON.stringify([x?.title, x?.body, x?.terms, x?.line_items]);
const written = async (deal, body) => { const r = await agree(deal, { title: 'Service agreement — Pine Street Books', body }); return r.body.data; };
// the agreement as the deal really writes it: the studio's own standard words, filled in by the server for Pine Street Books
async function pine() { start(); db.tables.presence_sales_templates.push(template('contract', 'std', 'Service agreement', kit.DDS_AGREEMENT_PACKAGES.growth.body)); const r = await agree(DEAL_NEW, { template_id: OLD, title: 'Service agreement — Pine Street Books' }); db.tables.presence_sales_templates = []; return r.body.data; }

// ═══ an agreement ═══
{
  const c = await pine();
  ok('the agreement itself names the client, their work and their price', /Pine Street Books/.test(c.body) && /\$3,450/.test(c.body), String(c.body).slice(0, 200));
  let r = await templates({ kind: 'contract', from_contract_id: c.id, check: true });
  ok('Save as template first shows the words, with the blanks back and none of theirs', r.status === 200 && !THEIRS.test(text(r.body.data)) && r.body.data.title === 'Service agreement — {{client_company}}' && /Client: +\{\{client_company\}\}/.test(r.body.data.body) && /\{\{deal_value\}\}/.test(r.body.data.body), `${r.status} ${text(r.body?.data).slice(0, 400)}`);
  ok('…says what it changed, each once, and that nothing is left to look at', r.body.data?.put?.some((p) => p.was === 'Pine Street Books' && p.times > 1) && new Set(r.body.data.put.map((p) => p.was + p.now)).size === r.body.data.put.length && r.body.data?.look?.length === 0, JSON.stringify([r.body.data?.put, r.body.data?.look]).slice(0, 500));
  ok('…and keeps nothing yet', kept().length === 0);
  r = await templates({ kind: 'contract', name: 'Ours', from_contract_id: c.id });
  ok('a page that was open before this saves the blanks too, when nothing needs a look', r.status === 201 && !THEIRS.test(text(kept()[0])), `${r.status} ${text(kept()[0]).slice(0, 300)}`);
  ok('…and the agreement it came from has not changed by one letter', row('presence_contracts', c.id).body === c.body && row('presence_contracts', c.id).title === 'Service agreement — Pine Street Books' && row('presence_contracts', c.id).content_hash === await contractHash(c.body, row('presence_contracts', c.id).terms_snapshot));
  const next = (await agree(DEAL_IVY, { template_id: kept()[0].id })).body.data;
  ok('the next client’s agreement from it names them, their work and their price, and nobody else', !THEIRS.test(text(next)) && next.title === 'Service agreement — Bloom' && /Client: +Bloom/.test(next.body) && /\$2,000/.test(next.body) && !/\{\{/.test(next.body), text(next).slice(0, 500));
}
{
  start(); const c = await written(DEAL_NEW, 'Pine Street Books pays $3,450 in all. Nora picks the photos by January 9, 2027.');
  let r = await templates({ kind: 'contract', name: 'Ours', from_contract_id: c.id });
  ok('with words nobody can be sure of, a page that can’t show them is told to refresh, and nothing is kept', r.status === 409 && r.body.error === 'check_first' && kept().length === 0 && /refresh/i.test(r.body.message), `${r.status} ${JSON.stringify(r.body)}`);
  r = await templates({ kind: 'contract', from_contract_id: c.id, check: true });
  ok('…the box gets each one, with where it stands', r.body.data?.look?.map((l) => `${l.in}:${l.what}`).join('|') === 'body:Nora|body:January 9, 2027' && r.body.data.look.every((l) => r.body.data.body.slice(l.at, l.at + l.what.length) === l.what), JSON.stringify(r.body?.data));
  r = await templates({ kind: 'contract', name: 'Ours', from_contract_id: c.id, checked: true, title: 'Service agreement', body: '{{client_company}} picks the photos by [DATE].' });
  ok('what the studio read and pressed Save on is what is kept', r.status === 201 && kept()[0].body === '{{client_company}} picks the photos by [DATE].' && kept()[0].title === 'Service agreement', text(kept()[0]));
  r = await templates({ kind: 'contract', name: 'Ours', from_contract_id: c.id, checked: true, title: '', body: '' });
  ok('an emptied agreement is refused in a sentence', r.status === 422 && kept().length === 1);
  r = await templates({ kind: 'contract', name: 'Ours', from_contract_id: c.id, checked: true, title: '', body: 'x'.repeat(50001) });
  ok('…and one that is too long is refused, never cut', r.status === 422 && kept().length === 1 && /long/i.test(r.body.message), JSON.stringify(r.body));
}

// ═══ a proposal ═══
{
  start(); row('presence_proposals', PROP).line_items = [...LINES, { __meta__: { schedule: PARTS } }];
  let r = await templates({ kind: 'proposal', from_proposal_id: PROP, check: true });
  const d = r.body.data || {};
  ok('a proposal’s own title goes when it names them, and its notes and lines get their blanks', d.title === '' && d.body === 'We start when {{client_name}} sends the photos. Write to your email address.' && d.lines?.join('|') === 'Website for {{client_company}}|Photo day', JSON.stringify(d));
  ok('…and the box is told that its prices come along', d.stays === 'Its prices come along.', d.stays);
  row('presence_proposals', PROP).line_items = [...LINES, { __meta__: { discount: { mode: 'percent', value: 20 }, tax_pct: 9.5, schedule: [{ pct: 40, when: 'sign' }, { pct: 60, when: 'date', date: '2027-01-09', auto: true }] } }];
  const told = (await templates({ kind: 'proposal', from_proposal_id: PROP, check: true })).body.data?.stays;
  ok('…with a discount, a tax and a payment day that may be this client’s alone, and that its invoice goes by itself', told === 'Its prices come along, with 20% off and 9.5% sales tax. So does its payment day, January 9, 2027: change it on each new proposal. “Send each dated part by itself” stays ticked.', told);
  row('presence_proposals', PROP).line_items = [...LINES, { __meta__: { schedule: PARTS } }];
  r = await templates({ kind: 'proposal', name: 'Site and photos', from_proposal_id: PROP, checked: true, title: '', body: d.body, lines: d.lines });
  const t = kept()[0];
  ok('…its prices and its parts stay: they are what the template is for', r.status === 201 && t.line_items[0].unit_cents === 300000 && t.line_items[1].label === 'Photo day' && JSON.stringify(t.line_items.at(-1)).includes('"pct":40') && !THEIRS.test(text(t).replace(/300000|45000/g, '')), text(t));
  ok('…and the proposal it came from has not changed', row('presence_proposals', PROP).title === 'A new website for Pine Street Books' && row('presence_proposals', PROP).line_items[0].label === 'Website for Pine Street Books');
  const next = (await propose(DEAL_IVY, { template_id: t.id })).body.data;
  ok('the next proposal has no name in its title and theirs in its words', next.title === 'Proposal' && next.line_items[0].label === 'Website for Bloom' && next.terms === 'We start when Ivy Chen sends the photos. Write to your email address.', text(next));
  const typed = (await propose(DEAL_IVY, { template_id: t.id, line_items: [{ label: 'Website for {{client_company}}, two pages', qty: 1, unit_cents: 100 }] })).body.data;
  ok('…and so do lines the editor sends back with a blank still in them', typed.line_items[0].label === 'Website for Bloom, two pages', text(typed));
  r = await templates({ kind: 'proposal', name: 'Named', from_proposal_id: PROP, checked: true, title: 'Website and photos', body: '', lines: ['Website', ''] });
  ok('a line emptied in the box is refused in a sentence', r.status === 422 && kept().length === 1, JSON.stringify(r.body));
}
{
  start(); row('presence_proposals', PROP).title = 'Website and photos';
  const r = await templates({ kind: 'proposal', from_proposal_id: PROP, check: true });
  ok('a title that names nobody stays', r.body.data?.title === 'Website and photos', JSON.stringify(r.body?.data));
}

// ═══ a template saved before this ═══
const WILLOW = `SERVICE AGREEMENT\n\nClient:         Willow Spa\nProject:        A calmer website\n\nWe build the website for Willow Spa.`;
for (const [what, deal, o] of [['Pine Street Books', DEAL_NEW, {}], ['May, whose name is a month', DEAL_MAY, {}]]) {
  start(); db.tables.presence_proposals = []; db.tables.presence_sales_templates.push(template('contract', 'Spa one', 'Service agreement — Willow Spa', WILLOW)); const was = JSON.stringify(kept());
  let r = await agree(deal, { template_id: OLD, ...o });
  ok(`Use for ${what}: a template that names another client says who, and writes nothing`, r.status === 409 && r.body.error === 'names_another' && r.body.names?.join() === 'Willow Spa' && /Willow Spa/.test(r.body.message) && r.body.ask?.title && db.tables.presence_contracts.length === 0, `${r.status} ${JSON.stringify(r.body).slice(0, 400)}`);
  ok('…the template itself is left as it was saved', JSON.stringify(kept()) === was);
  r = await newest(`&deal=${deal}`);
  ok('…"+ Agreement" doesn’t start from it by itself, and says whose name is in it', r.status === 200 && r.body.data.length === 0 && r.body.named?.names.join() === 'Willow Spa' && r.body.named.template === 'Spa one', JSON.stringify(r.body).slice(0, 300));
  r = await newest('');
  ok('…and a page that doesn’t say which deal gets no template with a client’s name in it', r.status === 200 && r.body.data.length === 0);
  r = await newest(`&deal=${deal}&id=${OLD}`);
  ok('…asked for by name, its words come to be changed, with who they name', r.body.data?.[0]?.body === WILLOW && r.body.named?.names.join() === 'Willow Spa', JSON.stringify(r.body).slice(0, 300));
}
{
  start(); db.tables.presence_sales_templates.push(template('contract', 'Spa one', 'Service agreement — Willow Spa', WILLOW));
  const r = await agree(DEAL_ONE, { template_id: OLD }), g = await newest(`&deal=${DEAL_ONE}`);
  ok('on that client’s own deal nothing is asked', r.status === 201 && g.body.data.length === 1 && !g.body.named, `${r.status} ${JSON.stringify(g.body).slice(0, 200)}`);
}
for (const [what, body, who] of [['by their email', 'We write to sam@willow.example.', 'Willow Spa'], ['by their street', 'Photos are taken at 9 Willow Road.', 'Willow Spa'], ['who has nobody in Contacts', 'Client: Harbor Bakery', 'Harbor Bakery']]) {
  start(); row('presence_contacts', db.tables.presence_contacts.find((c) => c.company === 'Willow Spa').id).address = { street: '9 Willow Road' }; db.tables.presence_sales_templates.push(template('contract', 'Old one', 'Service agreement', body));
  const g = await newest(`&deal=${DEAL_NEW}`), r = await agree(DEAL_NEW, { template_id: OLD });
  ok(`a template that names another client ${what} isn’t started from, and Use asks`, g.body.data.length === 0 && g.body.named?.names.join() === who && r.status === 409 && r.body.names?.join() === who, JSON.stringify([g.body, r.status]).slice(0, 300));
}
{
  start(); row('presence_contacts', PERSON).address = { street: '412 Ocean Avenue', city: 'Monterey', state: 'CA', zip: '93940' };
  const c = await written(DEAL_NEW, 'Between Studio A and Pine Street Books, of 412 Ocean Avenue, Monterey, CA 93940.'), r = await templates({ kind: 'contract', name: 'Ours', from_contract_id: c.id });
  ok('the address on the client’s record isn’t kept', r.status === 201 && kept()[0].body === 'Between Studio A and {{client_company}}, of [CLIENT ADDRESS].', text(kept()[0]));
}
{
  start(); db.tables.presence_sales_templates.push(template('proposal', 'Spa one', 'A calmer website for Willow Spa', '', [{ label: 'Website', qty: 1, unit_cents: 100000 }]));
  let r = await propose(DEAL_NEW, { template_id: OLD });
  ok('a saved proposal that names another client asks too', r.status === 409 && r.body.names?.join() === 'Willow Spa' && db.tables.presence_proposals.length === 1, `${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
  r = await propose(DEAL_NEW, { template_id: OLD, names_ok: true });
  ok('…and with a yes it is drafted as it stands', r.status === 201 && r.body.data.title === 'A calmer website for Willow Spa');
}
{
  start(); db.tables.presence_sales_templates.push(template('contract', 'For the shy ones, keep price low', '', 'We build the website for {{client_company}}. Reader Riley and Quiet Newsletter get our letter.'));
  const r = await agree(DEAL_IVY, { template_id: OLD });
  ok('a template’s own name, the studio’s private word for it, is never the title a client reads', r.status === 201 && r.body.data.title === 'Service agreement', JSON.stringify(r.body).slice(0, 300));
}

// ═══ the last net: Send ═══
const sendOne = (id, b = {}) => go(S.handleSalesContractSend(req('POST', `/sales/contracts/${id}/send`, b), A().site, A().principal, id, cors));
const sendProp = (id, b = {}) => go(S.handleSalesProposalSend(req('POST', `/sales/proposals/${id}/send`, b), A().site, A().principal, id, cors));
const sendBoth = (deal, b = {}) => go(S.handleSalesDealSend(req('POST', `/sales/deals/${deal}/send`, b), A().site, A().principal, deal, cors));
const drafts = (body, title = 'A website', terms = '') => { start(); db.tables.presence_proposals = [proposal(PDRAFT, DEAL_NEW, title, { status: 'draft', sent_at: null, decided_at: null, terms, line_items: [{ label: 'Website', qty: 1, unit_cents: 345000 }] })]; db.tables.presence_contracts = [contract(DRAFT, DEAL_NEW, 'Service agreement — Pine Street Books', body)]; };
const still = () => row('presence_contracts', DRAFT).status === 'draft' && row('presence_proposals', PDRAFT).status === 'draft' && net.emails.length === 0;
{
  drafts('We build the website for Willow Spa.'); row('presence_proposals', PDRAFT).status = 'accepted';
  let r = await sendOne(DRAFT);
  ok('an agreement that names another client is not sent: it says which one, and asks', r.status === 409 && r.body.error === 'names_another' && r.body.names?.join() === 'Willow Spa' && /for Willow Spa/.test(r.body.ask?.text) && row('presence_contracts', DRAFT).status === 'draft' && !net.emails.length, `${r.status} ${JSON.stringify(r.body).slice(0, 400)}`);
  r = await sendOne(DRAFT, { names_ok: true });
  ok('…and a yes sends it, as it stands', r.status === 200 && row('presence_contracts', DRAFT).status === 'sent' && row('presence_contracts', DRAFT).body === 'We build the website for Willow Spa.', JSON.stringify(r.body).slice(0, 300));
  r = await sendOne(DRAFT);
  ok('…and one already with them gives its link without asking', r.status === 200 && r.body.already_sent === true);
}
for (const [what, title, terms, lines, page] of [
  ['title', 'As we did for Willow Spa', '', null], ['notes', 'A website', 'The same terms as Willow Spa.', null], ['lines', 'A website', '', [{ label: 'Website like Willow Spa', qty: 1, unit_cents: 100 }]],
  ['page', 'A website', '', null, { design: 'photo', cover: { title: 'A website' }, sections: [{ kind: 'about', text: 'We made one for Willow Spa.' }], price: { packages: [], addons: [], lines: [] } }],
]) {
  drafts('Nothing here.', title, terms); const p = row('presence_proposals', PDRAFT); if (lines) p.line_items = lines; if (page) p.page = page;
  const r = await sendProp(PDRAFT);
  ok(`a proposal that names another client in its ${what} is not sent before a yes`, r.status === 409 && r.body.names?.join() === 'Willow Spa' && still(), `${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
}
{
  drafts('We build the website for Bloom.', 'A website', 'As for Willow Spa.');
  let r = await sendBoth(DEAL_NEW);
  ok('both in one link: one question for the two of them, and neither goes', r.status === 409 && r.body.names?.slice().sort().join() === 'Bloom,Willow Spa' && still(), `${r.status} ${JSON.stringify(r.body).slice(0, 400)}`);
  r = await sendBoth(DEAL_NEW, { names_ok: true });
  ok('…and a yes sends both', r.status === 200 && r.body.sent?.proposal && r.body.sent?.contract, JSON.stringify(r.body).slice(0, 300));
}
for (const [what, body] of [
  ['its own client', 'We build the website for Pine Street Books, and Nora Pine signs.'], ['the month of May, and a bloom', 'You may cancel in May. May is busy. Orders bloom in spring.'],
  ['the studio itself', 'Studio A builds the website.'], ['somebody who only gets the letters', 'As we wrote to Quiet Newsletter.'], ['another studio’s client', 'As Lantern Cafe did.'],
]) {
  drafts(body); row('presence_proposals', PDRAFT).status = 'accepted';
  db.tables.presence_contacts.push({ ...person(rid('c', 20), 'Lana Tern', 'Lantern Cafe', 'lana@lantern.example'), site_id: SITE_B }); db.tables.presence_deals.push({ ...structuredClone(row('presence_deals', DEAL_NEW)), id: rid('d', 20), site_id: SITE_B, contact_id: rid('c', 20) });
  const r = await sendOne(DRAFT);
  ok(`an agreement with ${what} in it goes without a question`, r.status === 200 && row('presence_contracts', DRAFT).status === 'sent', `${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
}
{
  drafts('We build the website for Fern and Finch.'); row('presence_proposals', PDRAFT).status = 'accepted';
  db.tables.presence_identity.push({ site_id: db.tables.presence_service_links[2].customer_site_id, business_name: 'Fern and Finch', email: '' });
  ok('a client is known by the name on their own website too', (await sendOne(DRAFT)).body.names?.join() === 'Fern and Finch');
  row('presence_deals', DEAL_NEW).converted_client_id = db.tables.presence_service_links[2].customer_client_id;
  ok('…and it is no other client’s name on their own deal', (await sendOne(DRAFT)).status === 200);
}

{
  // who signs for the studio is in every agreement it writes: their own test contact makes no question of it, and two clients
  // with one number or one address give nobody away
  const own = db.tables.presence_contacts.find((c) => c.id === PERSON), test = { ...person(rid('c', 21), 'Olive Owner', 'Trial Bakery', 'olive@home.example'), phone: '(213) 555-0177' }, spa = db.tables.presence_contacts.find((c) => c.company === 'Willow Spa');
  const setup = (body) => { drafts(body); row('presence_proposals', PDRAFT).status = 'accepted'; db.tables.presence_settings = [{ site_id: SITE_A, signs_as_name: 'Olive Owner', signs_as_title: 'Owner' }]; db.tables.presence_contacts.push(structuredClone(test)); db.tables.presence_deals.push({ ...structuredClone(row('presence_deals', DEAL_NEW)), id: rid('d', 21), contact_id: test.id }); };
  setup('Signed for Studio A by Olive Owner, (213) 555-0177.');
  let r = await sendOne(DRAFT);
  ok('the name that signs for the studio is no client’s, though the owner has a test contact', r.status === 200, `${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
  setup('As we did for Trial Bakery.'); r = await sendOne(DRAFT);
  ok('…but the business on that contact still is', r.body.names?.join() === 'Trial Bakery', JSON.stringify(r.body).slice(0, 300));
  const two = (body) => { setup(body); Object.assign(row('presence_contacts', own.id), { phone: '(213) 555-0144', address: { street: '9 Willow Road' } }); Object.assign(row('presence_contacts', spa.id), { phone: '213-555-0144', address: { street: '9 Willow Road' } }); };
  two('Pine Street Books, 9 Willow Road, 213 555 0144.'); r = await sendOne(DRAFT);
  ok('a number or an address this client has too gives nobody else away', r.status === 200, `${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
  // two people with the same words in Company are two clients: only the business is both of theirs
  const agents = (body, ana = {}) => { setup(body); Object.assign(row('presence_contacts', own.id), { company: 'Keller Williams' }); db.tables.presence_contacts.push({ ...person(rid('c', 22), 'Ana Ruiz', 'Keller Williams', 'ana@ruiz.example'), phone: '(818) 555-0101', address: { street: '9 Pine Road' }, ...ana }); db.tables.presence_deals.push({ ...structuredClone(row('presence_deals', DEAL_NEW)), id: rid('d', 22), contact_id: rid('c', 22) }); };
  const asked = []; for (const body of ['As we did for Ana Ruiz.', 'Write to ana@ruiz.example.', 'Call (818) 555-0101.', 'Photos at 9 Pine Road.']) { agents(body); r = await sendOne(DRAFT); asked.push(`${r.status} ${r.body.names?.join()}`); }
  ok('another client with the same words in Company is asked about by name, email, phone and street', asked.join('|') === Array(4).fill('409 Ana Ruiz').join('|'), asked.join('|'));
  agents('For Keller Williams.'); r = await sendOne(DRAFT);
  ok('…and the business they share is not', r.status === 200, `${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
  agents('Write to ana@ruiz.example.', { name: row('presence_contacts', own.id).name }); r = await sendOne(DRAFT);
  ok('…nor is this client’s own second record, with another email', r.status === 200, `${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
  setup('Signed for Studio A by Olive Owner.'); db.tables.clients.push({ ...structuredClone(db.tables.clients[0]), id: rid('9', 22), name: 'Olive Owner' }); db.tables.presence_service_links.push({ ...structuredClone(db.tables.presence_service_links[0]), id: rid('8', 22), customer_client_id: rid('9', 22), customer_site_id: null }); r = await sendOne(DRAFT);
  ok('…nor the name that signs for the studio, when their test customer’s account has it', r.status === 200, `${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
}

// ═══ what can't be read is never "nobody" ═══
for (const table of ['presence_contacts\\?site_id', 'presence_deals\\?site_id', 'presence_service_links']) {
  drafts('We build the website for Willow Spa.'); db.tables.presence_sales_templates.push(template('contract', 'Spa one', '', WILLOW));
  net.failWhen = (m, url) => m === 'GET' && new RegExp(table).test(url);
  const [s, b, u, g] = [await sendOne(DRAFT), await sendBoth(DEAL_NEW), await agree(DEAL_NEW, { template_id: OLD }), await newest(`&deal=${DEAL_NEW}`)]; net.failWhen = null;
  ok(`when ${table.replace(/\\\?.*/, '')} can’t be read, nothing is sent, drafted or handed over, and it says so`, [s, b, u].every((r) => r.status === 503 && r.body.message) && g.status === 502 && still() && db.tables.presence_contracts.length === 1, [s, b, u, g].map((r) => `${r.status} ${JSON.stringify(r.body).slice(0, 120)}`).join(' | '));
}
{
  const c = await pine(); net.failWhen = (m, url) => m === 'GET' && /presence_contacts\?/.test(url);
  const r = await templates({ kind: 'contract', name: 'Ours', from_contract_id: c.id }), k = await templates({ kind: 'contract', from_contract_id: c.id, check: true }); net.failWhen = null;
  ok('…nor is a template kept while it can’t be told whose words are in it', r.status === 503 && k.status === 503 && kept().length === 0, `${r.status} ${k.status}`);
}
{
  const c = await pine();
  const r = await templates({ kind: 'contract', name: 'Theirs', from_contract_id: c.id, check: true }, B());
  ok('another studio can’t read an agreement through this', r.status === 404, `${r.status}`);
}
{
  // sales item 178: with a proposal they choose from, the agreement stays here, so only what goes is asked about
  drafts('We build the website for Willow Spa.');
  row('presence_proposals', PDRAFT).page = { design: 'photo', cover: { title: 'A website' }, sections: [], price: { packages: [{ id: 'a', name: 'Small', price_cents: 100000 }, { id: 'b', name: 'Large', price_cents: 200000 }], addons: [], lines: [] } };
  const r = await sendBoth(DEAL_NEW);
  ok('an agreement that waits for their choice is not asked about, and the proposal goes', r.status === 200 && r.body.sent?.proposal === true && r.body.sent?.contract === false && !!r.body.agreement_waits && row('presence_contracts', DRAFT).status === 'draft', `${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
}
{
  // how their proposal is paid can't be read: no agreement, no template from one, and a proposal needs none of it
  const c = await pine(), before = db.tables.presence_contracts.length; db.tables.presence_sales_templates.push(template('contract', 'Ours', 'Service agreement', 'For {{client_company}}.'));
  net.failWhen = (m, url) => m === 'GET' && /select=id,status,line_items,created_at&order=created_at\.desc&limit=100/.test(decodeURIComponent(url));
  const u = await agree(DEAL_NEW, { template_id: OLD }).catch((e) => e), k = await templates({ kind: 'contract', from_contract_id: c.id, check: true });
  row('presence_sales_templates', OLD).kind = 'proposal'; row('presence_sales_templates', OLD).line_items = [{ label: 'Website for {{client_company}}', qty: 1, unit_cents: 100 }];
  const q = await propose(DEAL_NEW, { template_id: OLD }); net.failWhen = null;
  ok('their proposal’s parts unread: no agreement is written, and it says so', u.name === 'ReadFailed' && /how their proposal is paid/.test(u.say) && db.tables.presence_contracts.length === before, JSON.stringify([u.name, u.say, u.status, u.body]));
  ok('…no template is made from one either, in the words for a template', k.status === 503 && /nothing was kept/.test(k.body.message), `${k.status} ${JSON.stringify(k.body).slice(0, 200)}`);
  ok('…and a proposal from a template is still written', q.status === 201 && q.body.data.line_items[0].label === 'Website for Pine Street Books', `${q.status} ${JSON.stringify(q.body).slice(0, 200)}`);
}
done('TEMPLATES CLEAN (544)');
