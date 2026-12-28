// ── "Ask a question" in the client portal (builder list item 235): the client's routes ───────
//   GET  /client/ask            whether it is on for this client, how many they may still ask today,
//                               what it reads and never sees, and their own last questions
//   POST /client/ask            { question, today?, tzo? }: an answer, marked as AI, or "I don't
//                               know, ask your studio", with an offer to send it on
//   POST /client/ask/:id/send   { page? }: that question, on to the studio's Inbox as a message from
//                               them, with the portal page it was asked on (builder item 797)
//
// THE WALL. The facts come from the portal's own reads (routes/client_delivery.ts), run here for
// the same caller on the same site as the portal runs them: GET /client/projects and each project,
// /client/billing, /client/documents and /client/reports. Each is scoped to the caller's own client
// (site.client_id) and to the projects linked to them, and the parts the studio turned off are left
// out. The question is never used to choose a read: it goes to the model as data, after the facts
// are gathered, so asking about another client, by name or by id, reads nothing of theirs. Messages
// and project activity are never read. tests/presence/portal_ask_235_test.mjs proves it on the real
// handlers with two clients of one studio.
//
// The rest of Eric's limits: off until the studio turns it on (a setting that can't be read counts
// as off); a daily limit per client and one per studio, over the last 24 hours, plus the tools' own
// daily spend cap; every answer marked as AI; and the list of what it can never see in every
// answer to GET. Each call is kept (presence_portal_asks, 0378) for the studio to read, with what it
// cost, worked or not, and logged in tool_usage_log as AI help's are. The call itself is AI help's
// (routes/sales_ai.ts askClaude): the same model, key, low effort, fallbacks and cost count.
// Before 0378 is in the database, it says it isn't ready and calls nothing.
import { json } from '../../_shared/http.ts';
import type { Principal } from '../../_shared/auth.ts';
import type { SiteRow } from '../lib/site.ts';
import { svc, svcCount } from '../lib/db.ts';
import { readReservedJsonOrThrow, RESERVED_NAMES } from '../lib/reserved_store.ts';
import { linksForCustomer } from '../lib/service_bridge.ts';
import { portalOffFor } from '../lib/portal_settings.ts';
import { logUsage, spendCapReached } from '../../_shared/tools/guard.ts';
import { UUID_RE } from '../lib/uuid.ts';
import { dealsOfCustomer } from '../lib/customer_invoices.ts';
import * as A from '../lib/portal_ask.ts';

const claudeKey = () => Deno.env.get('ANTHROPIC_KEY') || Deno.env.get('ANTHROPIC_API_KEY') || '';
/** Who asks: the same key the portal's own reads use for the caller (client_delivery.ts readerKey). */
const readerKey = (p: Principal) => String(p.userId || p.email || 'anon');
const rows = (r: { ok?: boolean; json?: unknown } | null | undefined) => (r && r.ok && Array.isArray(r.json) ? r.json : []) as any[];
const say = (status: number, error: string, message: string, cors: Record<string, string>, extra: Record<string, unknown> = {}) => json({ error, message, ...extra }, status, cors);
const dayAgo = (nowMs: number) => new Date(nowMs - 86_400_000).toISOString();
const LATER = 'You can still write to your studio in Messages.';

/** The studio that looks after this client: the one their portal's reads find (the newest link,
 *  as the portal's parts read it). Null when there is none. Builder 888: a failed read stops with
 *  "try again"; it said "isn't on for you". */
async function studioOf(site: SiteRow): Promise<string | null> {
  if (!site.client_id) return null;
  const s = (await linksForCustomer(String(site.client_id)))[0]?.agency_site_id;
  return UUID_RE.test(String(s || '')) ? String(s).toLowerCase() : null;
}
/** The studio's setting. Throws when it can't be read, and every caller then treats it as off. */
const readSettings = async (studio: string): Promise<A.AskSettings> => A.normalizeAsk(await readReservedJsonOrThrow(studio, RESERVED_NAMES.portalAsk));
export const askTableReady = async (): Promise<boolean> => { try { return (await svc('presence_portal_asks?select=id&limit=1')).ok; } catch { return false; } };
const countSince = (filter: string, nowMs: number) => svcCount(`presence_portal_asks?${filter}&created_at=gte.${encodeURIComponent(dayAgo(nowMs))}`);

/** When this client may ask again: the moment the oldest question that counts today is a day old. */
async function againAt(clientSiteId: string, used: number, limit: number, nowMs: number): Promise<string | null> {
  const r = await svc(`presence_portal_asks?client_site_id=eq.${clientSiteId}&created_at=gte.${encodeURIComponent(dayAgo(nowMs))}&select=created_at&order=created_at.asc&limit=1&offset=${Math.max(0, used - limit)}`).catch(() => null);
  const t = Date.parse(String(rows(r)[0]?.created_at || ''));
  return Number.isFinite(t) ? new Date(t + 86_400_000).toISOString() : null;
}

/** The caller's own questions, newest first: never anyone else's on the same account. */
async function ownAsks(site: SiteRow, principal: Principal): Promise<any[]> {
  const r = await svc(`presence_portal_asks?client_site_id=eq.${site.id}&asked_by=eq.${encodeURIComponent(readerKey(principal))}&select=id,question,answer,outcome,sent_at,created_at&order=created_at.desc&limit=10`).catch(() => null);
  return rows(r).map((x) => ({ id: x.id, question: String(x.question || ''), answer: x.answer == null ? null : String(x.answer), known: x.outcome === 'answered', outcome: String(x.outcome || ''), sent: !!x.sent_at, at: x.created_at }));
}

// ── GET and POST /client/ask ────────────────────────────────────────────────────────────────
export async function handleClientAsk(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  if (req.method === 'POST') return askNow(req, site, principal, cors);
  const offAnswer = () => json({ data: { on: false } }, 200, cors);
  const studio = await studioOf(site);
  if (!studio || await import('../lib/portal_closing.ts').then((m) => m.workEnded(site))) return offAnswer();   // builder item 1084: a past client's question would only be refused
  let s: A.AskSettings;
  try { s = await readSettings(studio); } catch { return offAnswer(); }   // never on by accident
  if (!A.askOnFor(s, site.id)) return offAnswer();
  const nowMs = Date.now();
  const [ready, used, mine, off] = await Promise.all([
    askTableReady(), countSince(`client_site_id=eq.${site.id}`, nowMs),
    principal.scope ? Promise.resolve([]) : ownAsks(site, principal),   // a studio's preview shows no one's questions
    portalOffFor(site),
  ]);
  return json({ data: {
    on: true, ready: ready && !!claudeKey(), preview: !!principal.scope,
    day_limit: s.client_day, left_today: used === null ? null : Math.max(0, s.client_day - used),
    reads: A.ASK_READS, never: A.NEVER_SEES, mark: A.AI_MARK, dont_know: A.DONT_KNOW,
    can_send: !off.includes('messages'),
    mine,
  } }, 200, cors);
}

async function askNow(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  // the studio inside a client (not a preview, which can't write at all) never asks as them: it
  // would spend their day's questions, and the studio reads every answer on Client portal anyway
  if (principal.scope) return say(403, 'studio_inside', 'Only your client asks here. Their questions and answers are on Client portal.', cors);
  let b: any = {}; try { b = await req.json(); } catch { return say(400, 'bad_json', 'That didn’t come through. Try again.', cors); }
  const q = A.cleanQuestion(b?.question);
  if (q === null) return say(422, 'too_long', `Keep your question under ${A.QUESTION_MAX} characters.`, cors);
  if (!q) return say(422, 'validation', 'Write your question first.', cors);
  const studio = await studioOf(site);
  const offWords = 'Ask a question isn’t on for you. Your studio can turn it on.';
  if (!studio) return say(409, 'off', offWords, cors);
  let s: A.AskSettings;
  try { s = await readSettings(studio); } catch { return say(502, 'read_failed', 'We couldn’t check just now. Try again in a moment.', cors); }
  if (!A.askOnFor(s, site.id)) return say(409, 'off', offWords, cors);
  if (!claudeKey() || !(await askTableReady())) return say(503, 'not_ready', `Ask a question isn’t ready yet. ${LATER}`, cors);
  const nowMs = Date.now();
  const [usedClient, usedStudio] = await Promise.all([countSince(`client_site_id=eq.${site.id}`, nowMs), countSince(`studio_site_id=eq.${studio}`, nowMs)]);
  if (usedClient === null || usedStudio === null) return say(502, 'read_failed', 'We couldn’t check just now. Try again in a moment.', cors);
  if (usedClient >= s.client_day) {
    return say(429, 'day_limit', `That’s ${s.client_day} question${s.client_day === 1 ? '' : 's'} today, the most for one day. You can ask again tomorrow. ${LATER}`, cors, { again_at: await againAt(site.id, usedClient, s.client_day, nowMs), left_today: 0 });
  }
  if (usedStudio >= s.studio_day) return say(429, 'studio_limit', `Questions are resting for today. Try again tomorrow. ${LATER}`, cors, { left_today: 0 });
  if (await spendCapReached()) return say(503, 'resting', `Questions are resting for today. Try again tomorrow. ${LATER}`, cors);

  const nowIso = new Date(nowMs).toISOString();
  const tzo = b?.tzo === null || b?.tzo === undefined || b?.tzo === '' || !Number.isFinite(Number(b.tzo)) ? null : Number(b.tzo);
  const off = await portalOffFor(site);
  const facts = await gatherFacts(site, principal, studio, A.clientDay(b?.today, nowIso), tzo, off);
  if (!facts) return say(502, 'read_failed', 'We couldn’t read your portal just now. Try again in a moment.', cors);
  // builder item 797 (PR 717 review): the password answer only where the portal offers a password, as client.html's passwordWayOn
  facts.password_way = await import('../lib/portal_settings.ts').then((m) => m.readPortalSettings(studio)).then((p) => p.signin.password !== false).catch(() => true);
  const m = A.askMessages(facts, q);
  const { askClaude } = await import('./sales_ai.ts');
  const asked = await askClaude(m.system, m.user, A.ANSWER_TOKENS, 20_000);
  const settled = A.settleAnswer(asked, m.facts);
  const id = await record({ studio, clientSiteId: site.id, askedBy: readerKey(principal), question: q, answer: settled.answer, outcome: settled.outcome, cents: asked.cents, held: settled.held, at: nowIso });
  const left = Math.max(0, s.client_day - usedClient - 1);
  if (settled.outcome === 'failed') return say(502, 'ai_failed', `We couldn’t answer that just now. Try again in a moment. ${LATER}`, cors, { left_today: left });
  return json({ data: {
    id, question: q, answer: settled.answer, known: settled.outcome === 'answered', outcome: settled.outcome,
    ai: true, mark: A.AI_MARK, at: nowIso, left_today: left, day_limit: s.client_day,
    can_send: !!id && !off.includes('messages'),
  } }, 200, cors);
}

/** Every call is kept, worked or not: it counts toward both limits and the month's cost. It is
 *  stamped with the moment it was asked on this server's clock, the one the limits count with. */
async function record(r: { studio: string; clientSiteId: string; askedBy: string; question: string; answer: string | null; outcome: A.AskOutcome; cents: number; held: string; at: string }): Promise<string | null> {
  const [w] = await Promise.all([
    svc('presence_portal_asks', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({
      studio_site_id: r.studio, client_site_id: r.clientSiteId, asked_by: r.askedBy.slice(0, 320), question: r.question, answer: r.answer, outcome: r.outcome,
      cost_cents: Math.round((Number(r.cents) || 0) * 1000) / 1000, created_at: r.at,
    }) }).catch(() => null),
    logUsage({ tool: 'portal_ask', kind: 'scan', cost_usd: Math.round((Number(r.cents) || 0) * 1000) / 100_000, note: `portal ask ${r.outcome}${r.held && r.held !== 'said' ? ` (held: ${r.held})` : ''}` }),
  ]);
  const row = rows(w)[0];
  return row && UUID_RE.test(String(row.id || '')) ? String(row.id) : null;
}

// ── the facts: the portal's own reads, for this caller ──────────────────────────────────────
const portalReq = (path: string) => new Request(`https://presence.local/functions/v1/presence${path}`);
const dataOf = async (res: Response): Promise<any> => (await res.json().catch(() => null))?.data;
/** Can the database answer this count at all? A list that reads as empty is only believed when it can. */
const answers = async (path: string) => (await svcCount(path)) !== null;

/** What this client's portal shows them now, as facts, or null when any part of it couldn't be
 *  read (an answer from half the facts could say "you owe nothing" when the read failed). */
export async function gatherFacts(site: SiteRow, principal: Principal, studio: string, todayYmd: string, tzo: number | null, off: string[]): Promise<A.AskFacts | null> {
  const CD = await import('./client_delivery.ts');
  const me = site.client_id ? String(site.client_id) : '';
  if (!UUID_RE.test(me)) return null;
  const papersOff = off.includes('proposals') && off.includes('agreements');
  const [pr, br, dr, rr, brand] = await Promise.all([
    CD.handleClientProjects(portalReq('/client/projects'), site, principal, {}),
    off.includes('invoices') ? Promise.resolve(null) : CD.handleClientBilling(portalReq('/client/billing'), site, principal, {}),
    papersOff ? Promise.resolve(null) : CD.handleClientDocuments(portalReq('/client/documents'), site, principal, {}),
    off.includes('reports') ? Promise.resolve(null) : import('../ops/monthly_report.ts').then((x) => x.handleClientReports(site, {})),
    import('./studio_brand.ts').then((x) => x.studioBrandOf(studio)).catch(() => null),
  ]);
  if (!pr.ok || (br && !br.ok) || (dr && !dr.ok) || (rr && !rr.ok)) return null;
  const projects = await dataOf(pr);
  const billing = br ? await dataOf(br) : null;
  const documents = dr ? (await dataOf(dr))?.documents : null;
  const reports = rr ? (await dataOf(rr))?.reports : null;
  if (!Array.isArray(projects) || (br && !billing) || (dr && !Array.isArray(documents)) || (rr && !Array.isArray(reports))) return null;
  // the newest projects, each as its own page reads it; one that went away since is left out
  const ids = projects.slice(0, A.PROJECTS_READ).map((p: any) => String(p?.id || '')).filter((id: string) => UUID_RE.test(id));
  const bundles: Record<string, any> = {};
  const one = await Promise.all(ids.map((id: string) => CD.handleClientProject(portalReq(`/client/projects/${id}`), site, principal, id, {})));
  for (let k = 0; k < ids.length; k++) {
    if (one[k].status === 404) continue;
    if (!one[k].ok) return null;
    const d = await dataOf(one[k]);
    if (!d) return null;
    bundles[ids[k]] = d;
  }
  // money and papers that read as none: believed only when the database answers about them at all
  if (billing && !(billing.invoices || []).length && !(await answers(`presence_invoices?customer_client_id=eq.${me}&deleted_at=is.null`))) return null;
  if (documents && !documents.length && !(await dealsOfCustomer(me))) return null;   // sales item 395: asked as the shelf asks
  const studioName = brand && !(brand as { is_default?: boolean }).is_default ? String((brand as { name?: string }).name || '') : '';
  return A.factsFrom({ todayYmd, tzo, studio: studioName, off, projects, bundles, billing, documents, reports });
}

// ── POST /client/ask/:id/send ───────────────────────────────────────────────────────────────
/** The question goes to the studio's Inbox as the client's own message, through Messages' own
 *  route (POST /client/support), so it reaches the studio exactly as a message would: in the
 *  conversation, with the studio's alert. Once per question; only the person who asked sends it. */
export async function handleClientAskSend(req: Request, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (principal.scope) return say(403, 'studio_inside', 'Only your client can send this.', cors);
  if (!UUID_RE.test(id)) return say(400, 'bad_request', 'Say which question.', cors);
  // builder item 797: the page it came from ({ page: "Documents" }) goes with it; an empty body still sends
  let page: string | null = null;
  try { page = A.cleanPortalPage((await req.json())?.page); } catch { /* no body: no page */ }
  const mine = `presence_portal_asks?id=eq.${id}&client_site_id=eq.${site.id}&asked_by=eq.${encodeURIComponent(readerKey(principal))}`;
  const r = await svc(`${mine}&select=id,question,answer,outcome,sent_at,sent_request_id&limit=1`).catch(() => null);
  if (!r || !r.ok) return say(502, 'read_failed', 'We couldn’t send that just now. Try again in a moment.', cors);
  const row = rows(r)[0];
  if (!row) return say(404, 'not_found', 'That question isn’t here any more.', cors);
  if (row.sent_at) return json({ data: { sent: true, already: true, request_id: row.sent_request_id || null } }, 200, cors);
  if ((await portalOffFor(site)).includes('messages')) return say(403, 'hidden', 'Your studio has turned Messages off, so this can’t be sent from here.', cors);
  // claimed first, so two presses send one message
  const claim = await svc(`${mine}&sent_at=is.null&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ sent_at: new Date().toISOString() }) }).catch(() => null);
  if (!claim || !claim.ok) return say(502, 'send_failed', 'That didn’t go through. Try again in a moment.', cors);
  if (!rows(claim).length) return json({ data: { sent: true, already: true } }, 200, cors);
  const { handleClientSupport } = await import('./client_delivery.ts');
  const res = await handleClientSupport(new Request('https://presence.local/functions/v1/presence/client/support', { method: 'POST', body: JSON.stringify(A.sendWords(row, page)) }), site, principal, {}).catch(() => null);   // a read that stopped it is "not sent" too: the mark comes off below
  const d = res && await dataOf(res);
  if (!res || !res.ok || !UUID_RE.test(String(d?.id || ''))) {
    await svc(mine, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ sent_at: null }) }).catch(() => null);   // not sent: it can be pressed again
    return say(502, 'send_failed', 'That didn’t go through. Try again, or write to your studio in Messages.', cors);
  }
  await svc(mine, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ sent_request_id: d.id }) }).catch(() => null);
  return json({ data: { sent: true, request_id: d.id, appended: d.appended === true } }, 200, cors);
}
