// ── /push/* — Web Push subscription management + the owner-notify helper ──────
import { json } from '../../_shared/http.ts';
import { svc } from '../lib/db.ts';
import { resolveSite } from '../lib/site.ts';
import { sendPush, pushConfigured, PUSH_BAD_KEYS, type PushSub } from '../lib/webpush.ts';
import type { Principal } from '../../_shared/auth.ts';
import { assertPublicHttpUrl } from '../../_shared/tools/url_guard.ts';   // builder item 204

const clean = (s: unknown, max = 2000) => String(s ?? '').replace(/[\x00-\x1F\x7F]/g, '').trim().slice(0, max);

export async function handlePushSubscribe(req: Request, principal: Principal, cors: Record<string, string>): Promise<Response> {
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const sub = b.subscription || b;
  const endpoint = clean(sub.endpoint, 1000);
  const keys = sub.keys || {};
  const p256dh = clean(keys.p256dh, 200);
  const auth = clean(keys.auth, 200);
  if (!/^https:\/\//.test(endpoint) || !p256dh || !auth) return json({ error: 'validation', message: 'Invalid push subscription.' }, 422, cors);
  const jwt = principal.jwt || '';
  // builder 728 (review 05 #7): the site the person owns, else the site they have a seat on (a Co-owner
  // added from People on your account owns none, so their phone was filed under no site and the
  // client's taps, sent by site, never reached it)
  const site = (jwt ? await resolveSite(jwt).catch(() => null) : null) || await seatSiteOf(principal);
  // builder 729 (review of PR 705, M2): a past client's phone isn't added once their portal is read-only or closed
  if (site) {
    const { portalClosingRefusal } = await import('../lib/portal_closing.ts');
    const shut = await portalClosingRefusal(site, 'POST', '/push/subscribe');
    if (shut) return json(shut, 403, cors);
  }
  // builder item 204: a browser hands us this address, and we post to it later, so it must be a public one
  try { await assertPublicHttpUrl(endpoint); } catch { return json({ error: 'validation', message: 'Invalid push subscription.' }, 422, cors); }
  const w = await svc('presence_push_subscriptions?on_conflict=endpoint', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({
      endpoint, p256dh, auth,
      user_id: /^[0-9a-f-]{36}$/i.test(principal.userId || '') ? principal.userId : null,
      email: (principal.email || '').toLowerCase(),
      site_id: site?.id || null,
      user_agent: clean(req.headers.get('user-agent') || '', 300),
      failures: 0, last_used_at: new Date().toISOString(),
    }),
  }).catch(() => ({ ok: false }));
  // builder 728 (review L14 #13): "on" only when the phone was saved
  if (!w || !w.ok) return json({ error: 'not_saved', message: 'We couldn’t turn alerts on just now. Try again in a moment.' }, 502, cors);
  return json({ data: { ok: true, enabled: pushConfigured(), site_id: site?.id || null } }, 200, cors);
}

/** The site this person has an active seat on, oldest first, or null. */
async function seatSiteOf(principal: Principal): Promise<{ id: string; client_id?: string | null } | null> {
  try {
    const { seatFilter } = await import('../lib/workspace.ts');
    const or = seatFilter(principal);
    if (!or) return null;
    // review of PR 705, S2: only a Co-owner's seat (the client's own account); a reviewer's, a Designer's or a
    // Developer's phone never gets the owner's alerts
    const m = await svc(`presence_site_members?status=eq.active&role=eq.business_owner&${or}&select=site_id&order=created_at.asc&limit=1`);
    const id = m.ok && Array.isArray(m.json) ? String(m.json[0]?.site_id || '') : '';
    if (!UUID.test(id)) return null;
    const s = await svc(`presence_sites?id=eq.${id}&select=id,client_id&limit=1`).catch(() => null);
    const row = s && s.ok && Array.isArray(s.json) ? s.json[0] : null;
    return row ? { id, client_id: row.client_id || null } : { id, client_id: null };
  } catch { return null; }
}

export async function handlePushUnsubscribe(req: Request, principal: Principal, cors: Record<string, string>): Promise<Response> {
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const endpoint = clean(b.endpoint, 1000);
  // builder 728 (review L14 #13): only this person's own phone. It was deleted by its address alone, for
  // any signed-in person who knew it. A row from before user ids were kept is matched by its email.
  if (endpoint) {
    const at = `presence_push_subscriptions?endpoint=eq.${encodeURIComponent(endpoint)}`;
    const uid = UUID.test(String(principal.userId || '')) ? String(principal.userId).toLowerCase() : '';
    const email = String(principal.email || '').trim().toLowerCase();
    const gone = await Promise.all([
      uid ? svc(`${at}&user_id=eq.${uid}`, { method: 'DELETE' }).catch(() => ({ ok: false })) : Promise.resolve({ ok: true }),
      email ? svc(`${at}&user_id=is.null&email=eq.${encodeURIComponent(email)}`, { method: 'DELETE' }).catch(() => ({ ok: false })) : Promise.resolve({ ok: true }),
    ]);
    if (gone.some((g) => !g.ok)) return json({ error: 'not_saved', message: 'We couldn’t turn alerts off just now. Try again in a moment.' }, 502, cors);
  }
  return json({ data: { ok: true } }, 200, cors);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Builder 728: does the answer say something is wrong with this phone's subscription (400 malformed,
 *  403 made for another key, or keys that can't be used at all)? 401, 413, 429, 5xx and no answer are
 *  the server's own trouble or the service's, and never count against the phone. Pure. */
export const namesThePhone = (status: number): boolean => status === 400 || status === 403 || status === PUSH_BAD_KEYS;
/** Notify a site's opted-in owners with a push (best-effort; prunes dead subs).
 *  Called from the notice/attention paths — never blocks or throws on the caller.
 *  A device is filed under the site its person signed in to (routes/push.ts handlePushSubscribe:
 *  resolveSite), so these are the business's own phones. */
export async function pushToSite(siteId: string, msg: { title?: string; body?: string; url?: string; tag?: string }): Promise<void> {
  if (!pushConfigured() || !siteId) return;
  await pushToDevices(`site_id=eq.${siteId}`, msg);
}

/** Sales item 214: one person's own devices (presence_push_subscriptions.user_id), wherever they turned taps on. */
export async function pushToPerson(userId: string, msg: { title?: string; body?: string; url?: string; tag?: string }): Promise<void> {
  if (!pushConfigured() || !UUID.test(String(userId || ''))) return;
  await pushToDevices(`user_id=eq.${String(userId).toLowerCase()}`, msg);
}

async function pushToDevices(filter: string, msg: { title?: string; body?: string; url?: string; tag?: string }): Promise<void> {
  try {
    const rows = ((await svc(`presence_push_subscriptions?${filter}&select=id,endpoint,p256dh,auth,failures&limit=20`)).json as any[]) || [];
    for (const r of rows) {
      const sub: PushSub = { endpoint: r.endpoint, p256dh: r.p256dh, auth: r.auth };
      let status = 0;
      try { status = await sendPush(sub, msg); } catch { status = 0; }
      if (status === 404 || status === 410) {
        // gone/expired at the push service — prune immediately
        await svc(`presence_push_subscriptions?id=eq.${r.id}`, { method: 'DELETE' }).catch(() => {});
      } else if (namesThePhone(status)) {
        // the 0090 contract: CONSECUTIVE failures prune at 5. Builder 728 (review L14 #13): only an answer
        // about this phone counts; the server's own fault (its key, the push service down, too many at
        // once) counted too, so five such alerts removed every owner's phone
        await svc(`presence_push_subscriptions?id=eq.${r.id}`, { method: 'PATCH', body: JSON.stringify({ failures: (Number(r.failures) || 0) + 1 }) }).catch(() => {});
      } else if (status >= 400 || status === 0) {
        // not the phone's fault: it keeps its count
      } else {
        await svc(`presence_push_subscriptions?id=eq.${r.id}`, { method: 'PATCH', body: JSON.stringify({ last_used_at: new Date().toISOString(), failures: 0 }) }).catch(() => {});
      }
    }
    await svc(`presence_push_subscriptions?${filter}&failures=gte.5`, { method: 'DELETE' }).catch(() => {});
  } catch { /* push is best-effort */ }
}
