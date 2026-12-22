// ── "Ask a question" in the client portal (builder list item 235): the studio's routes ────────
//   GET /agency/portal/ask                  the switch for every client, each client's own choice,
//                                           the two daily limits, today's and this month's use and
//                                           cost, and what it reads and never sees (Settings)
//   PUT /agency/portal/ask                  { all?, client_day?, studio_day? }
//   PUT /agency/portal/ask/clients/:site    { on: true | false | null }: one client's own choice,
//                                           null back to every client's
//   GET /agency/portal/asks?client=&before= the questions the studio's clients asked, newest first,
//                                           with the answers they were shown (Client portal)
// It costs money, so only the studio's owner or an admin turns it on, for everyone or one client,
// and changes the limits; anyone on the team who can read sees the questions. Kept once per studio
// on its own site, as reserved JSON (lib/portal_ask.ts), beside the portal's other choices; the
// questions are read from presence_portal_asks (0378) by the studio's own site, and nothing else.
import { json } from '../../_shared/http.ts';
import { svc, svcCount } from '../lib/db.ts';
import { can, homeReach } from './auth.ts';
import type { AgencyMember, AgencyRole } from './auth.ts';
import type { SiteRow } from '../lib/site.ts';
import { readReservedJsonOrThrow, updateReservedJson, RESERVED_NAMES } from '../lib/reserved_store.ts';
import * as A from '../lib/portal_ask.ts';
import { studioZone, STUDIO_DEFAULT_TZ } from '../lib/studio_clock.ts';
import { usageMonth } from './usage.ts';

type Helpers = { ownSite: () => Promise<SiteRow | null>; clients: () => Promise<Array<{ site_id: string; name: string }>> };
const say = (status: number, error: string, message: string, cors: Record<string, string>) => json({ error, message }, status, cors);
const rows = (r: { ok?: boolean; json?: unknown } | null | undefined) => (r && r.ok && Array.isArray(r.json) ? r.json : []) as any[];
const claudeKey = () => Deno.env.get('ANTHROPIC_KEY') || Deno.env.get('ANTHROPIC_API_KEY') || '';
/** Who may turn it on and change its limits: it costs the studio money. */
export const mayTurnAsk = (role: AgencyRole | string) => role === 'owner' || role === 'admin';
const NO_SITE = 'Ask a question is kept on your studio’s own site, and this sign-in doesn’t have one.';
const PAGE = 30;

/** This month's questions, in the studio's own month, as the Usage page counts it (builder item 735: it was
 *  London's, so December's were gone from 4 PM on Dec 31 in Burbank): how many, what they cost, how many it
 *  couldn't answer and how many went on to the Inbox. Null before 0378 or on a failed read. */
async function monthUse(studio: string, nowIso: string): Promise<{ asked: number; cents: number; unknown: number; sent: number } | null> {
  const tz = await studioZone(studio).catch(() => null);
  if (tz === null) return null;
  const start = usageMonth(null, nowIso, tz || STUDIO_DEFAULT_TZ).startIso;
  const r = await svc(`presence_portal_asks?studio_site_id=eq.${studio}&created_at=gte.${encodeURIComponent(start)}&select=cost_cents,outcome,sent_at&limit=5000`).catch(() => null);
  if (!r || !r.ok) return null;
  const list = rows(r);
  return { asked: list.length, cents: Math.round(list.reduce((a, x) => a + (Number(x.cost_cents) || 0), 0) * 1000) / 1000, unknown: list.filter((x) => x.outcome === 'unknown').length, sent: list.filter((x) => !!x.sent_at).length };
}

export async function handlePortalAskAgency(req: Request, route: string, method: string, member: AgencyMember, cors: Record<string, string>, nowIso: string, h: Helpers): Promise<Response | null> {
  const body = async (): Promise<unknown> => { try { return await req.json(); } catch { return null; } };

  if (route === '/agency/portal/ask' && method === 'GET') {
    if (!can(member.role, 'read')) return say(403, 'forbidden', 'Your role doesn’t include this.', cors);
    const own = await h.ownSite();
    if (!own) return say(409, 'no_studio_site', NO_SITE, cors);
    let stored: unknown;
    try { stored = await readReservedJsonOrThrow(own.id, RESERVED_NAMES.portalAsk); }
    catch { return say(502, 'read_failed', 'Ask a question couldn’t load just now.', cors); }   // never a switch that lies
    const s = A.normalizeAsk(stored);
    const [clients, month, today, ready] = await Promise.all([
      h.clients(), monthUse(own.id, nowIso),
      svcCount(`presence_portal_asks?studio_site_id=eq.${own.id}&created_at=gte.${encodeURIComponent(new Date(Date.parse(nowIso) - 86_400_000).toISOString())}`),
      svc('presence_portal_asks?select=id&limit=1').then((r) => r.ok, () => false),
    ]);
    const list = clients.map((c) => ({ site_id: c.site_id, name: c.name, on: A.askOnFor(s, c.site_id), own: typeof s.clients[String(c.site_id).toLowerCase()] === 'boolean' }));
    return json({ data: {
      all: s.all, client_day: s.client_day, studio_day: s.studio_day, on_at: s.on_at,
      limits: { client: A.CLIENT_DAY, studio: A.STUDIO_DAY }, cents_each: A.ASK_CENTS_SAID,
      clients: list, on_count: list.filter((c) => c.on).length,
      used_today: today, month,
      reads: A.ASK_READS, never: A.NEVER_SEES,
      ready: ready && !!claudeKey(),
      can_edit: mayTurnAsk(member.role),
    } }, 200, cors);
  }

  if (route === '/agency/portal/ask' && method === 'PUT') {
    if (!mayTurnAsk(member.role)) return say(403, 'owner_only', 'Only your studio’s owner or an admin can change Ask a question.', cors);
    const change = A.pickAskChange(await body());
    if ('error' in change) return say(422, 'validation', change.error, cors);
    const own = await h.ownSite();
    if (!own) return say(409, 'no_studio_site', NO_SITE, cors);
    const saved = await updateReservedJson(own.id, RESERVED_NAMES.portalAsk, (cur) => A.applyAskChange(A.normalizeAsk(cur), change, member.email, nowIso), member.email);
    if (!saved) return say(502, 'write_failed', 'That didn’t save. It’s as it was.', cors);
    return json({ data: { all: saved.all, client_day: saved.client_day, studio_day: saved.studio_day, on_at: saved.on_at, clients: saved.clients } }, 200, cors);
  }

  {
    const m = route.match(/^\/agency\/portal\/ask\/clients\/([^/]+)$/);
    if (m && method === 'PUT') {
      if (!mayTurnAsk(member.role)) return say(403, 'owner_only', 'Only your studio’s owner or an admin can change Ask a question.', cors);
      const siteId = decodeURIComponent(m[1]).toLowerCase();
      const b = (await body()) as Record<string, unknown> | null;
      const on = b && typeof b === 'object' && 'on' in b ? b.on : undefined;
      if (!A.isSiteId(siteId) || !(on === null || typeof on === 'boolean')) return say(400, 'bad_request', 'Say which client, and whether Ask a question is on or off for them, or the same as every client.', cors);
      if (!(await h.clients()).some((c) => String(c.site_id).toLowerCase() === siteId)) return say(404, 'not_found', 'That isn’t one of your clients.', cors);
      const own = await h.ownSite();
      if (!own) return say(409, 'no_studio_site', NO_SITE, cors);
      const saved = await updateReservedJson(own.id, RESERVED_NAMES.portalAsk, (cur) => A.applyAskClient(A.normalizeAsk(cur), siteId, on as boolean | null, member.email, nowIso), member.email);
      if (!saved) return say(502, 'write_failed', 'That didn’t save. It’s as it was.', cors);
      return json({ data: { site_id: siteId, on: A.askOnFor(saved, siteId), own: typeof saved.clients[siteId] === 'boolean', all: saved.all } }, 200, cors);
    }
  }

  if (route === '/agency/portal/asks' && method === 'GET') {
    // privacy-r10 (L1): each client's questions and the answers they saw (amounts and due dates among them) are the
    // studio's book, for the roles that reach all of it (plan 2.4)
    if (!can(member.role, 'read') || homeReach(member.role) !== 'full') return say(403, 'forbidden', 'Your role doesn’t include this.', cors);
    const own = await h.ownSite();
    if (!own) return say(409, 'no_studio_site', NO_SITE, cors);
    const u = new URL(req.url);
    const client = String(u.searchParams.get('client') || '').toLowerCase();
    const before = String(u.searchParams.get('before') || '');
    // the studio's own questions only: its own site, then the one client and the page asked for
    const filter = `studio_site_id=eq.${own.id}${A.isSiteId(client) ? `&client_site_id=eq.${client}` : ''}${Number.isFinite(Date.parse(before)) ? `&created_at=lt.${encodeURIComponent(new Date(Date.parse(before)).toISOString())}` : ''}`;
    const [r, clients] = await Promise.all([
      svc(`presence_portal_asks?${filter}&select=id,client_site_id,question,answer,outcome,cost_cents,sent_at,sent_request_id,created_at&order=created_at.desc&limit=${PAGE + 1}`).catch(() => null),
      h.clients(),
    ]);
    if (!r || !r.ok) {
      const missing = r && (r.status === 404 || /42P01|PGRST205|does not exist|Could not find/.test(JSON.stringify((r as { json?: unknown }).json ?? '')));
      return missing ? json({ data: { asks: [], more: false, ready: false } }, 200, cors) : say(502, 'read_failed', 'Your clients’ questions couldn’t load just now.', cors);
    }
    const names = new Map(clients.map((c) => [String(c.site_id).toLowerCase(), c.name]));
    const list = rows(r);
    return json({ data: {
      asks: list.slice(0, PAGE).map((x) => ({
        id: x.id, client_site_id: x.client_site_id, client: names.get(String(x.client_site_id).toLowerCase()) || 'A client you no longer look after',
        question: String(x.question || ''), answer: x.answer == null ? null : String(x.answer), outcome: String(x.outcome || ''),
        cost_cents: Number(x.cost_cents) || 0, sent: !!x.sent_at, sent_at: x.sent_at || null, request_id: x.sent_request_id || null, at: x.created_at,
      })),
      more: list.length > PAGE, ready: true,
    } }, 200, cors);
  }
  return null;
}
