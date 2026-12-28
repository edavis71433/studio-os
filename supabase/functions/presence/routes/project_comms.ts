// ── Communication routes (Presence CMS Phase 2, P2-D-3) ──────────────────────
// A project-scoped thread (audience internal|client) + notifications DERIVED from
// the ONE activity log. The studio side sees internal + client; the client side
// sees only client messages and can reply. Notifications never become a second
// log — they're a view over presence_project_events + a per-reader last-seen mark.
import { json } from '../../_shared/http.ts';
import { svc } from '../lib/db.ts';
import { isStudioSide, loadProject, projectEvent, hiddenFromClient } from './projects.ts';
import { clampLimit, clampOffset } from '../lib/service_delivery.ts';
import { isAudience, notifHref, notifLabel, isRead } from '../lib/notifications.ts';
import { emailBridgedCustomer, healUnstampedSupport } from '../lib/service_bridge.ts';
import { cleanThreadKey, cleanThreadKeys, markThreadRead, markThreadsRead } from '../lib/thread_reads.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
import { UUID_RE } from '../lib/uuid.ts';
import { messageSide, sidesFrom } from '../lib/message_side.ts';

const clean = (s: unknown, max = 500) => String(s ?? '').replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim().slice(0, max);
const nowIso = () => new Date().toISOString();
const rows = (r: { json?: unknown }) => (Array.isArray((r as any).json) ? (r as any).json : []) as any[];
const readerKey = (p: Principal) => String(p.userId || p.email || 'anon');

/** Sales item 466: what a message to the client reached: 'email' when one went, else the 'portal' they sign in to, else
 *  'nobody'. '' when that can't be read, so nobody is told that no one can get it on a guess. */
async function messageReached(siteId: string, projectId: string, emailed: boolean): Promise<'email' | 'portal' | 'nobody' | ''> {
  if (emailed) return 'email';
  try {
    const link = await svc(`presence_service_links?project_id=eq.${projectId}&agency_site_id=eq.${siteId}&status=eq.active&select=customer_client_id&limit=1`);
    if (!link.ok) return '';
    const cid = String(rows(link)[0]?.customer_client_id || '');
    if (!UUID_RE.test(cid)) return 'nobody';
    const client = await svc(`clients?id=eq.${cid}&select=email,contact_id,status&limit=1`);
    if (!client.ok) return '';
    const c = rows(client)[0];
    if (c?.status === 'deleted') return 'nobody';   // sales item 532: their account is closed, and the sign-in with it
    return c?.contact_id ? 'portal' : c?.email ? '' : 'nobody';
  } catch { return ''; }
}

// ═══ PROJECT MESSAGES (one thread; audience internal|client) ═══
export async function handleMessages(req: Request, jwt: string, site: SiteRow, principal: Principal, projectId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(projectId)) return json({ error: 'bad_request' }, 400, cors);
  const studio = await isStudioSide(jwt, site, principal);
  const project = await loadProject(site.id, projectId);
  if (!project || (!studio && !project.client_visible)) return json({ error: 'not_found', message: 'That project isn’t here.' }, 404, cors);

  if (req.method === 'GET') {
    const u = new URL(req.url);
    const limit = clampLimit(u.searchParams.get('limit'));
    const offset = clampOffset(u.searchParams.get('offset'));
    let path = `presence_project_messages?project_id=eq.${projectId}&site_id=eq.${site.id}&deleted_at=is.null&select=id,audience,body,author,author_kind,attachment_media_id,created_at&order=created_at.desc&limit=${limit}&offset=${offset}`;
    if (!studio) path += `&audience=eq.client`;                     // the client never sees internal notes
    // builder item 1041: each message says whose it is; its writer's kind of sign-in can't (lib/message_side.ts)
    const [r, wrote] = await Promise.all([svc(path), svc(`presence_project_events?project_id=eq.${projectId}&site_id=eq.${site.id}&kind=eq.message&select=detail&order=created_at.desc&limit=300`).then(rows).catch(() => [])]);
    if (!r.ok) return json({ error: 'read_failed', message: 'We couldn’t load messages just now.' }, 502, cors);
    const sides = sidesFrom(wrote);
    return json({ data: rows(r).map((m: any) => ({ ...m, from: messageSide(m, sides, studio ? readerKey(principal) : '') })), limit, offset, is_studio_view: studio }, 200, cors);
  }
  if (req.method === 'POST') {
    let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
    const body = clean(b.body, 5000);
    if (!body) return json({ error: 'validation', message: 'Write a message first.' }, 400, cors);
    // the client can only post to the shared (client) thread; the studio may post internal notes too
    const audience = studio && isAudience(b.audience) ? b.audience : 'client';
    const hidden = studio && audience === 'client' ? hiddenFromClient(project, cors) : null; if (hidden) return hidden;   // builder 954
    let attachment: string | null = UUID_RE.test(b.attachment_media_id || '') ? b.attachment_media_id : null;
    if (attachment) { const m = rows(await svc(`presence_media?id=eq.${attachment}&site_id=eq.${site.id}&deleted_at=is.null&select=id&limit=1`))[0]; if (!m) attachment = null; }
    const ins = await svc('presence_project_messages', { method: 'POST', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ site_id: site.id, project_id: projectId, audience, body, author: readerKey(principal), author_kind: principal.kind, attachment_media_id: attachment }) });
    if (!ins.ok || !rows(ins)[0]) return json({ error: 'write_failed', message: 'That message didn’t send — please try again.' }, 502, cors);
    // a client-audience message participates in the ONE activity log (feeds notifications)
    await projectEvent(site.id, projectId, 'message', principal, audience === 'client', { message_id: rows(ins)[0].id, from: studio ? 'studio' : 'client' });
    // A studio→client message must reach the client's EMAIL, not only a portal
    // they may not be watching. Throttled: if another client-audience message went
    // out in the last 15 minutes, the earlier email already carries them to the
    // full thread — don't stack one email per line of a conversation.
    let reached: { reached?: string } = {};
    if (studio && audience === 'client') {
      let emailed = false;
      try {
        // builder 708 (review L14 #11): fifteen minutes from the last EMAIL, not the last message. Messages
        // at 0, 12, 24 and 36 minutes each saw one under 15 minutes old, so only the first ever went.
        const { rateAllow } = await import('../lib/ratelimit.ts');
        const recent = !(await rateAllow(`project:mail:${projectId}`, 1, 15 * 60));
        if (!recent) {
          const safe = body.slice(0, 500).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] as string));
          // sales item 92: the studio by name, not "your studio"
          const { loadEmailBrand, EMAIL_BRAND_DEFAULT } = await import('../lib/email_brand.ts');
          const b = await loadEmailBrand(site.id).catch(() => EMAIL_BRAND_DEFAULT);
          const who = b.name !== EMAIL_BRAND_DEFAULT.name ? b.name : '';
          const whoHtml = who.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
          // waited for (review Dec 13, root cause R3): an email started and left could be cut off
          emailed = await emailBridgedCustomer(site.id, projectId, who ? `A message from ${who}` : 'A message about your project',
            `<p>${whoHtml || 'We'} wrote to you about your project:</p><blockquote style="margin:8px 0;padding:8px 14px;border-left:3px solid #ccc">${safe}</blockquote>`).catch(() => false);
        }
      } catch { /* best-effort */ }
      reached = { reached: await messageReached(site.id, projectId, emailed) };
    }
    return json({ data: rows(ins)[0], ...reached }, 201, cors);
  }
  return json({ error: 'method_not_allowed' }, 405, cors);
}

// ═══ A CUSTOMER'S GENERAL (project-less) MESSAGES ═══════════════════════════
// The studio-wide "Client messages" list shows every project-less support
// request. But the owner also expects a specific customer's general messages to
// live INSIDE that customer's delivery view. Resolve the open project → its
// Agency–Client Bridge → the customer, then return that customer's project-less
// support requests — matched by the same requester key their tickets are filed
// under (their auth user id, email, or contact email). Studio-side only; every
// query is scoped to the studio's OWN site (tenant isolation). Read-only: the
// operator still opens each request through the existing reply/resolve flow.
export async function handleProjectClientMessages(req: Request, jwt: string, site: SiteRow, principal: Principal, projectId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(projectId)) return json({ error: 'bad_request' }, 400, cors);
  if (req.method !== 'GET') return json({ error: 'method_not_allowed' }, 405, cors);
  const studio = await isStudioSide(jwt, site, principal);
  if (!studio) return json({ error: 'forbidden', message: 'Only your studio can see a customer’s messages.' }, 403, cors);
  const project = await loadProject(site.id, projectId);
  if (!project) return json({ error: 'not_found', message: 'That project isn’t here.' }, 404, cors);
  // project → bridge → customer. The link must live on THIS studio's site.
  const link = rows(await svc(`presence_service_links?project_id=eq.${projectId}&agency_site_id=eq.${site.id}&status=eq.active&select=customer_client_id&limit=1`))[0];
  const custId = link?.customer_client_id ? String(link.customer_client_id) : '';
  if (!custId) return json({ data: [], customer: null, is_studio_view: true }, 200, cors);
  const client = rows(await svc(`clients?id=eq.${custId}&select=id,name,email,contact_email,contact_id&limit=1`))[0];
  if (!client) return json({ data: [], customer: null, is_studio_view: true }, 200, cors);
  const customer = { id: client.id, name: client.name || client.email || null };
  // A customer's tickets are filed under readerKey(principal) = their auth user id
  // OR email. `clients` has no auth_user_id column — the customer's auth identity
  // lives on their linked contact (clients.contact_id -> contacts.auth_user_id), the
  // same linkage the RLS uses. Match every identity they could have used so none is
  // missed (a request filed while signed in carries the auth uuid, not the email).
  let authId: string | null = null;
  if (client.contact_id) { const ct = rows(await svc(`contacts?id=eq.${client.contact_id}&select=auth_user_id&limit=1`))[0]; authId = ct?.auth_user_id ? String(ct.auth_user_id) : null; }
  const keys = [authId, client.email, client.contact_email]
    .filter((k) => k != null && String(k).trim() !== '')
    .map((k) => encodeURIComponent(`"${String(k).replace(/"/g, '')}"`));
  // F3: PREFER the write-time client_id stamp (0115) — additive + best-effort
  // (pre-0115 the filter 400s → the stamped list is simply empty); the
  // key-matched read below remains the fallback for legacy unstamped rows.
  const sel = 'id,subject,status,priority,project_id,requester,assigned_to,resolved_at,updated_at';
  await healUnstampedSupport(site.id);   // sales review B2: old unstamped requests get their stamp first
  let stamped: any[] = [];
  try { stamped = rows(await svc(`presence_support_requests?site_id=eq.${site.id}&project_id=is.null&client_id=eq.${custId}&deleted_at=is.null&select=${sel}&order=updated_at.desc&limit=100`)); } catch { stamped = []; }
  if (!keys.length && !stamped.length) return json({ data: [], customer, is_studio_view: true }, 200, cors);
  let keyed: any[] = [];
  if (keys.length) {
    const r = await svc(`presence_support_requests?site_id=eq.${site.id}&project_id=is.null&deleted_at=is.null&requester=in.(${keys.join(',')})&select=${sel}&order=updated_at.desc&limit=100`);
    if (!r.ok) return json({ error: 'read_failed', message: 'We couldn’t load that customer’s messages just now.' }, 502, cors);
    keyed = rows(r);
  }
  const seen = new Set<string>();
  const merged = [...stamped, ...keyed].filter((x) => { const id = String(x.id); if (seen.has(id)) return false; seen.add(id); return true; })
    .sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || ''))).slice(0, 100);
  return json({ data: merged, customer, is_studio_view: true }, 200, cors);
}

// ═══ NOTIFICATIONS (derived view over the activity log + a per-reader last-seen) ═══
export async function handleNotifications(req: Request, jwt: string, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  const studio = await isStudioSide(jwt, site, principal);
  const u = new URL(req.url);
  const limit = clampLimit(u.searchParams.get('limit'));

  // the client only sees events on client-visible projects
  let projectFilter = '';
  if (!studio) {
    const vis = rows(await svc(`presence_projects?site_id=eq.${site.id}&deleted_at=is.null&client_visible=is.true&select=id&limit=500`)).map((p) => p.id);
    if (!vis.length) return json({ data: [], unread_count: 0, is_studio_view: false }, 200, cors);
    projectFilter = `&project_id=in.(${vis.join(',')})&client_visible=is.true`;
  }
  const [evR, supR, seenR] = await Promise.all([
    svc(`presence_project_events?site_id=eq.${site.id}${projectFilter}&select=kind,detail,project_id,client_visible,created_at&order=created_at.desc&limit=${limit}`),
    // B3: support requests also notify (esp. project-less ones, which emit no project event).
    // Studio sees all open/active tickets; a client caller sees only its own.
    svc(`presence_support_requests?site_id=eq.${site.id}&deleted_at=is.null${studio ? '' : `&requester=eq.${encodeURIComponent(readerKey(principal))}`}&select=id,subject,status,project_id,updated_at&order=updated_at.desc&limit=25`),
    svc(`presence_activity_reads?site_id=eq.${site.id}&reader=eq.${encodeURIComponent(readerKey(principal))}&select=last_seen_at&limit=1`),
  ]);
  const lastSeen = rows(seenR)[0]?.last_seen_at || null;
  const items = [
    // #181: for the STUDIO, a client message belongs on the Client Record (Messages
    // tab), not a project page. The client side keeps the /projects/:id href shape —
    // client.html's deep-link parser depends on it.
    ...rows(evR).map((e) => ({ kind: e.kind, label: notifLabel(e.kind, e.detail), href: (studio && e.kind === 'message' && e.project_id) ? `/crm.html?project=${e.project_id}&tab=messages` : notifHref(e.kind, e.project_id, e.detail || {}), project_id: e.project_id, created_at: e.created_at, read: isRead(e.created_at, lastSeen) })),
    // W5 (3rd copy): the /support#… page doesn't exist. Studio-side, support lands on
    // the Client Record (project-scoped) or the Inbox's grouped conversations
    // (project-less). Client-side keeps the project deep-link / list fallback.
    ...rows(supR).map((r) => ({ kind: 'support_message', label: `Support: ${String(r.subject || '').slice(0, 60)}`, href: studio ? (r.project_id ? `/crm.html?project=${r.project_id}&tab=messages` : '/inbox.html') : (r.project_id ? `/projects/${r.project_id}#support-${r.id}` : '/projects.html'), project_id: r.project_id || null, created_at: r.updated_at, read: isRead(r.updated_at, lastSeen) })),
  ].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, limit);
  const unread_count = items.filter((i) => !i.read).length;
  return json({ data: items, unread_count, is_studio_view: studio }, 200, cors);
}

// Sales item 206: { through } is the moment the Inbox's list was read (the feed's seen_through): the
// mark moves there, never past now, so a client event that came in after the list was read still
// rings. The mark only moves forward: a second tab with an older list never takes it back.
export async function handleNotificationsRead(req: Request, _jwt: string, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  let b: any = {}; try { b = await req.json(); } catch { b = {}; }
  const now = nowIso(), want = Date.parse(String(b?.through || ''));
  const at = isFinite(want) && want < Date.parse(now) ? new Date(want).toISOString() : now;
  const reader = readerKey(principal);
  const cur = await svc(`presence_activity_reads?site_id=eq.${site.id}&reader=eq.${encodeURIComponent(reader)}&select=last_seen_at&limit=1`).catch(() => null);
  const was = cur && cur.ok && Array.isArray(cur.json) ? String((cur.json as any[])[0]?.last_seen_at || '') : '';
  if (was && Date.parse(was) >= Date.parse(at)) return json({ data: { ok: true } }, 200, cors);
  const up = await svc('presence_activity_reads?on_conflict=site_id,reader', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ site_id: site.id, reader, last_seen_at: at }) });
  return up.ok ? json({ data: { ok: true } }, 200, cors) : json({ error: 'write_failed' }, 502, cors);
}

// ═══ PER-THREAD READ MARK (Inbox split view, slice 2 · migration 0113) ════════
// POST /threads/read { thread_key } — opening a conversation row in the Inbox
// records THIS reader's last-seen for THAT thread, so its unread dot clears
// without bulk-clearing anything else (the section-level /notifications/read
// above stays what it is). thread_key is UUID-free, so it is validated hard
// (clean + length cap + allowlisted prefix — cleanThreadKey). Deploy-order
// tolerant: on a pre-0113 database the upsert quietly fails and we still answer
// 200 { ok:true } — the Inbox keeps its heuristic dots until the table lands.
export async function handleThreadRead(req: Request, _jwt: string, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  // sales item 206: { thread_keys: [...] } marks several at once (the notices scrolled past together)
  if (b && b.thread_keys !== undefined) {
    const keys = cleanThreadKeys(b.thread_keys);
    if (!keys) return json({ error: 'validation', message: 'Those aren’t conversation keys.' }, 422, cors);
    await markThreadsRead(site.id, readerKey(principal), keys);   // best-effort by contract
    return json({ data: { ok: true, marked: keys.length } }, 200, cors);
  }
  const key = cleanThreadKey(b.thread_key);
  if (!key) return json({ error: 'validation', message: 'That isn’t a conversation key.' }, 422, cors);
  await markThreadRead(site.id, readerKey(principal), key);   // best-effort by contract
  return json({ data: { ok: true } }, 200, cors);
}
