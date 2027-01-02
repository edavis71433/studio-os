// ── An agreement signed by somebody else than the person it was sent to (sales item 595) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/signed_by_other_595_test.mjs
// Whoever holds the link can sign. The signed copy went to the address the signer typed, the person it was sent to heard
// nothing, and the studio read "The client signed". Now the studio reads who signed and who it was sent to, and the person it
// was emailed to gets the copy too, once. Made-up names; the clock is pinned; the database and the email service are stand-ins.
import { at, deal, everyWay, events, fault, iso, mail, me, person, press, quiet, req, rows, siteOf, studio, tally } from './lost_answers_world.mjs';
const { ok, done } = tally();
const S = await import('../../supabase/functions/presence/routes/sales.ts');
const MIN = 60_000, DAY = 24 * 60 * MIN, T = Date.parse('2026-11-30T18:00:00Z'), HASH = 'b'.repeat(64);
const NORA = 'nora@pine.example', MALLORY = 'mallory@else.example';
const agreement = (x, over = {}) => ({ id: x.DOC, site_id: x.SITE, deal_id: x.DEAL, proposal_id: null, title: 'Service agreement', body: 'The work.', content_hash: HASH, terms_snapshot: {}, status: 'sent', created_at: iso(T - 3 * DAY), sent_at: iso(T - 2 * DAY), signed_at: null, signer_name: '', signer_email: '', deleted_at: null, updated_at: iso(T - 2 * DAY), ...over });
const wentTo = (x, email, over = {}) => ({ id: x.WHERE, kind: 'agreement', to_email: email, subject: 'Your agreement is ready to sign', site_id: x.SITE, payload: null, status: 'sent', tries: 1, next_try_at: null, created_at: iso(T - 2 * DAY + 1000), sent_at: iso(T - 2 * DAY + 2000), last_error: null, about: { contract_id: x.DOC }, ...over });
const seed = (over = {}) => studio((x) => ({ presence_contacts: [person(x, { name: 'Nora Pine', email: NORA })], presence_deals: [deal(x, { stage: 'contract' })], presence_contracts: [agreement(x)], email_outbox: [wentTo(x, NORA)], ...(typeof over === 'function' ? over(x) : over) }), T);
const sign = async (x, name = 'Mallory Stone', email = MALLORY) => press(async () => S.handleSalesContractSign(req({ token: await S.signSalesToken({ t: 'flow', id: x.DEAL, site_id: x.SITE, exp: Math.floor(T / 1000) + 30 * 86400 }, S.linkSecret()), presented_hash: HASH, signer_name: name, signer_email: email }), x.DOC, {}));
const toWho = (email) => mail.filter((m) => [m.to].flat().includes(email));
const studioMail = () => mail.filter((m) => /^Signed — /.test(m.subject));
const bell = (re) => rows('presence_plan_notices').filter((l) => re.test(l.headline));
const home = () => bell(/^Agreement signed/)[0]?.body || '';

// ═══ A. somebody else signs ═══
{
  const x = seed(), r = await sign(x);
  const nora = toWho(NORA), own = toWho(MALLORY), st = studioMail();
  ok('A1 they can sign: nothing is refused, and their copy goes to them', r.status === 200 && own.length === 1 && /^Your signed copy/.test(own[0].subject), r);
  ok('A2 the person it was sent to is told who signed, once, and to answer if that isn’t right', nora.length === 1 && nora[0].subject === 'Mallory Stone signed the agreement you were sent' && /Mallory Stone<\/strong> signed the agreement you were sent/.test(nora[0].html) && /If that isn’t right, reply to this email\./.test(nora[0].html), nora.map((m) => m.subject));
  ok('A2 …with the signed agreement as a PDF, and by her first name', nora[0]?.files.length === 1 && /\.pdf$/.test(nora[0].files[0]) && /Hi Nora,/.test(nora[0].html), nora[0]?.files);
  ok('A3 the studio’s email says who signed, and who it was sent to', st.length === 1 && /You sent it to Nora Pine, nora@pine\.example\. They were emailed a copy too/.test(st[0].html), st[0]?.html);
  ok('A4 and so does Home', home().startsWith(`Mallory Stone, ${MALLORY}, signed it. You sent it to Nora Pine. `) && !/The client signed/.test(home()), home());
  await sign(x);
  ok('A5 the link pressed again sends nothing more', toWho(NORA).length === 1 && studioMail().length === 1);
}
// ═══ B. the person it was sent to signs ═══
{
  const x = seed(); await sign(x, 'Nora Pine', 'Nora@Pine.example');
  ok('B1 she signs herself: one copy, as before, and nobody is said to be somebody else', toWho(NORA).length === 1 && /^Your signed copy/.test(toWho(NORA)[0].subject) && home().startsWith('The client signed. ') && !/You sent it to/.test(studioMail()[0].html), [mail.map((m) => m.subject), home()]);
}
// ═══ C. only to an address it was emailed to ═══
{
  let x = seed({ email_outbox: [] }); await sign(x);
  ok('C1 the studio gave them the link itself: no email goes to her, and the studio is told so', !toWho(NORA).length && /The deal is with Nora Pine, nora@pine\.example\. They weren’t emailed about it, so check with them\./.test(studioMail()[0].html), mail.map((m) => [m.to, m.subject]));
  x = seed((q) => ({ email_outbox: [wentTo(q, 'nora@old.example')] })); await sign(x);
  ok('C2 it was emailed to another address than the one on her record: neither is emailed', !toWho(NORA).length && !toWho('nora@old.example').length, mail.map((m) => m.to));
  x = seed((q) => ({ email_outbox: [wentTo(q, NORA, { created_at: iso(T - 9 * DAY), sent_at: iso(T - 9 * DAY) })] })); await sign(x);
  ok('C3 an email from before this agreement went out doesn’t count', !toWho(NORA).length);
  x = seed((q) => ({ email_outbox: [wentTo(q, NORA, { kind: 'proposal', subject: 'Your proposal is ready to review', about: null })] })); await sign(x);
  ok('C5 a proposal emailed to her isn’t this agreement', !toWho(NORA).length, toWho(NORA).map((m) => m.subject));
  x = seed((q) => ({ email_outbox: [wentTo(q, NORA, { about: { contract_id: q.WHERE } }), wentTo(q, NORA, { id: q.DEAL, about: null })] })); await sign(x);
  ok('C6 nor is another agreement at the same address, or an email that doesn’t say which one it carried', !toWho(NORA).length && /They weren’t emailed about it, so check with them/.test(studioMail()[0].html), toWho(NORA).map((m) => m.subject));
  x = seed((q) => ({ presence_contacts: [person(q, { name: 'Nora Pine', email: '' })], email_outbox: [] })); await sign(x);
  ok('C4 a record with no address: the studio reads her name', /The deal is with Nora Pine\. They weren’t emailed about it/.test(studioMail()[0].html), studioMail()[0]?.html);
}
// ═══ D. nothing is guessed, and nothing goes twice ═══
{
  const x = seed(); fault({ has: 'presence_deals?id=eq.', body: '', method: 'GET', how: 'refused', times: 40 }); await sign(x);
  ok('D1 who it was sent to can’t be read: nobody is emailed about it', !toWho(NORA).length, mail.map((m) => m.subject));
}
{
  const r = await everyWay({ seed: () => seed(), steps: [[T, sign], [T + 5 * MIN, sign]], check: () => {
    if (rows('presence_contracts')[0].status !== 'signed') return '';
    const n = toWho(NORA).length, more = mail.filter((m) => /signed the agreement you were sent/.test(m.subject) && ![m.to].flat().includes(NORA)).length;
    return n > 1 ? `${n} emails to her` : more ? 'it went to somebody else' : '';
  } });
  ok(`D2 whichever of the ${r.requests} questions goes wrong: never two emails to her, and never to anybody else`, r.tried > 60 && !r.bad.length, r.bad);
}
{
  const x = seed(); await sign(x, 'Win a prize at evil.example', MALLORY);
  ok('D3 an address typed as a name doesn’t go out in the studio’s name', toWho(NORA).length === 1 && toWho(NORA)[0].subject === 'Somebody signed the agreement you were sent' && !/evil\.example/.test(toWho(NORA)[0].html), toWho(NORA)[0]?.subject);
}
// ═══ E. the email that carries the link says what it does ═══
{
  const x = seed((q) => ({ presence_contracts: [agreement(q, { status: 'draft', sent_at: null })], email_outbox: [] }));
  const r = await press(() => S.handleSalesContractSend(req({}), siteOf(x), me(x), x.DOC, {}));
  ok('E1 the agreement’s email says that whoever opens the link can sign', r.status === 200 && toWho(NORA).length === 1 && /Whoever opens this link can sign for you, so only pass it on to somebody who may\./.test(toWho(NORA)[0].html), [r.status, mail.map((m) => m.subject)]);
  at(T + DAY); const n = mail.length; await quiet(() => press(async () => S.handleSalesContractSign(req({ token: await S.signSalesToken({ t: 'flow', id: x.DEAL, site_id: x.SITE, exp: Math.floor(T / 1000) + 30 * 86400 }, S.linkSecret()), presented_hash: rows('presence_contracts')[0].content_hash, signer_name: 'Mallory Stone', signer_email: MALLORY }), x.DOC, {})));
  ok('E2 …and sent and signed in one go, the address it went to is found by itself', mail.slice(n).some((m) => [m.to].flat().includes(NORA) && /signed the agreement you were sent/.test(m.subject)), mail.map((m) => [m.to, m.subject]));
  const y = seed((q) => ({ presence_contracts: [agreement(q, { status: 'draft', sent_at: null })], presence_proposals: [], email_outbox: [] }));
  const both = await press(() => S.handleSalesDealSend(req({}), siteOf(y), me(y), y.DEAL, {}));
  ok('E3 sent with the deal’s own Send, the kept email says which agreement it carries', both.status === 200 && toWho(NORA).length === 1 && rows('email_outbox').some((m) => m.to_email === NORA && m.kind === 'agreement' && m.about?.contract_id === y.DOC), [both, rows('email_outbox').map((m) => [m.kind, m.about])]);
}
// ═══ F. a proposal accepted under another name ═══
{
  const yes = async (x, name) => press(async () => S.handleSalesProposalDecide(req({ token: await S.signSalesToken({ t: 'flow', id: x.DEAL, site_id: x.SITE, exp: Math.floor(T / 1000) + 30 * 86400 }, S.linkSecret()), decision: 'accepted', name }), x.REC, {}));
  const offer = (q) => ({ presence_contracts: [], presence_deals: [deal(q, { stage: 'proposal' })], presence_proposals: [{ id: q.REC, site_id: q.SITE, deal_id: q.DEAL, title: 'Website', line_items: [{ label: 'Design', qty: 1, unit_cents: 200000 }], subtotal_cents: 200000, currency: 'usd', terms: '', status: 'sent', expires_at: iso(T + 20 * DAY), sent_at: iso(T - DAY), deleted_at: null, created_at: iso(T - DAY), updated_at: iso(T - DAY) }] });
  let x = seed(offer); const r = await yes(x, 'Mallory Stone');
  const body = () => bell(/^Proposal accepted/)[0]?.body || '';
  ok('F1 Home says who accepted it, and who it was sent to', r.status === 200 && /Mallory Stone accepted it\. You sent it to Nora Pine\.$/.test(body()), [r, body()]);
  x = seed(offer); await yes(x, 'nora pine');
  ok('F2 …and nothing of the kind when it is her own name', !!body() && !/You sent it to/.test(body()), body());
}
// ═══ G. an email that follows a signature is a copy, never the agreement itself (with sales item 598) ═══
{
  const { takeBack } = await import('../../supabase/functions/presence/lib/came_back.ts'), { cameBackMarks } = await import('../../supabase/functions/presence/lib/came_back_marks.ts');
  const other = (q) => agreement(q, { id: q.INV2, title: 'Second agreement' });   // one more on the same deal, still out
  const back = (x, email) => quiet(() => takeBack({ type: 'email.bounced', data: { bounce: { type: 'Permanent' }, tags: { outbox: rows('email_outbox').find((m) => m.to_email === email && /signed/i.test(m.subject))?.id } } }, email));
  const said = () => bell(/came back$/).map((l) => l.headline);
  for (const [who, name, email, subject] of [['the person it was sent to', 'Mallory Stone', MALLORY, 'Mallory Stone signed the agreement you were sent'], ['the signer', 'Nora Pine', NORA, 'Your signed copy — Service agreement']]) {
    let x = seed((q) => ({ presence_contracts: [agreement(q), other(q)] })); await sign(x, name, email);
    const told = await back(x, NORA), marks = await cameBackMarks(x.SITE);
    ok(`G1 the copy for ${who} came back: the line names that email, and no agreement that is still out reads Came back`, told === true && said().length === 1 && said()[0] === `Your email “${subject}” to Nora Pine came back` && marks?.size === 0, [told, said(), [...(marks || [])]]);
    x = seed((q) => ({ presence_contracts: [agreement(q), other(q)], presence_plan_notices: [{ id: q.REC, site_id: q.SITE, client_id: q.CLIENT, kind: 'email_not_sent', period: `cameback:${q.DEAL}:${q.PERSON}:agreement:-:${q.INV}`, headline: 'Your agreement to Nora Pine came back', body: '', status: 'active', created_at: iso(T - DAY) }] }));
    await sign(x, name, email);
    ok(`G2 …and when it goes out, another agreement that came back still reads so: it never went again`, toWho(NORA).some((m) => m.subject === subject) && said().length === 1 && (await cameBackMarks(x.SITE))?.has(`${x.DEAL}:contract`), [mail.map((m) => m.subject), said()]);
  }
}
done();
