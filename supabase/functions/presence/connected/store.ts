// ── Connected Platform store (L4.1) — service role ──────────────────────────
// The token vault + connection lifecycle, one shape for every provider. Tokens
// are sealed (AES-256-GCM) before insert and never leave here in the clear.
import { svc } from '../lib/db.ts';
import { seal, open } from './crypto.ts';
import type { ConnectionStatus } from './contract.ts';
import { raiseNotice, clearNotice, clearNoticePrefix, connExpiredPeriod, connExpiredPeriodPrefix, connExpiredLegacyPeriod } from '../lib/notice.ts';
import { CONNECTED_PROVIDERS } from './providers.ts';
import { GOOGLE_COPY_DAYS } from '../lib/google_reviews.ts';

// friendly label per provider for the notice copy (the customer never sees a key)
const CONN_LABEL: Record<string, string> = Object.fromEntries(CONNECTED_PROVIDERS.map((p: any) => [p.key, p.name]));

export interface TokenBundle {
  access_token: string;
  refresh_token?: string;
  expires_at?: string | null;   // ISO
  token_type?: string;
  scope?: string;
}

// Seal + upsert the token bundle out-of-row; point the connection at it and mark
// it connected. Returns false if encryption isn't configured (fail closed — we
// never store a token in the clear). A FIRST connect only: a refresh keeps the
// connection record as it is (saveRefreshedTokens below).
export async function saveTokens(siteId: string, providerKey: string, bundle: TokenBundle, scopesGranted: string[]): Promise<boolean> {
  const secretId = await saveSecret(siteId, providerKey, bundle);
  // builder item 724 (review 22 #2b, L03 #15j): a secret that didn't save never reads as connected
  if (!secretId) return false;
  await setConnection(siteId, providerKey, {
    status: 'connected', health: 'ok', scopes_granted: scopesGranted,
    secret_ref: secretId, connected_at: new Date().toISOString(), last_error: '',
  });
  return true;
}

/** The sealed bundle kept, and its row's id; null when it can't be sealed or didn't save. */
async function saveSecret(siteId: string, providerKey: string, bundle: TokenBundle): Promise<string | null> {
  const sealed = await seal(JSON.stringify(bundle));
  if (!sealed) return null;
  const s = await svc('presence_connection_secrets?on_conflict=site_id,provider_key', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
    body: JSON.stringify({ site_id: siteId, provider_key: providerKey, ciphertext: sealed.ciphertext, iv: sealed.iv }),
  }).catch(() => null);
  return s && s.ok && Array.isArray(s.json) && s.json[0]?.id ? String(s.json[0].id) : null;
}

/** Builder item 724 (review 22 #2, L03 #14, L12 #16e): an hourly token refresh rewrote the whole
 *  connection record: "connected since" became that hour, a health that needed a look read healthy
 *  again, and the scopes the client approved were wiped. A refresh keeps only the new secret (the
 *  secret's row keeps its id, so the record still points at it). False when it didn't save. */
export async function saveRefreshedTokens(siteId: string, providerKey: string, bundle: TokenBundle): Promise<boolean> {
  return !!(await saveSecret(siteId, providerKey, bundle));
}

/** Builder item 724 (review 06 #7): a good nightly read is stamped on the connection, as a read through
 *  the Connections page is, so "last read" is the last night's read, not a month-old one. */
export async function stampRead(siteId: string, providerKey: string): Promise<boolean> {
  const r = await svc(`presence_connections?site_id=eq.${encodeURIComponent(siteId)}&provider_key=eq.${encodeURIComponent(providerKey)}`, {
    method: 'PATCH', body: JSON.stringify({ last_sync_at: new Date().toISOString() }),
  }).catch(() => null);
  return !!(r && r.ok);
}

// ── Builder item 724 (review L03 #1, L10 #8): one passing failure is not a broken connection ──
// A read that met Google busy, a rate limit or no answer in time marked the connection "error" for
// good: the nightly reads took only "connected" ones, so that site was never read again, and the
// card said "we'll try again" when nothing would. Now only a lapsed sign-in asks for a reconnect; a
// passing failure keeps the connection connected, marked down, and the client hears of it only once
// no read has worked for PASSING_QUIET_MS; any other failure is an error the nightly reads still try.
export const PASSING_QUIET_MS = 3 * 86_400_000;
/** What a failed read means, from its answer's status (0: no answer, a time-out). Pure. */
export function readFailure(status: number): { status: ConnectionStatus; health: 'attention' | 'down'; passing: boolean } {
  if (status === 401) return { status: 'expired', health: 'attention', passing: false };
  if (!status || status === 408 || status === 429 || status >= 500) return { status: 'connected', health: 'down', passing: true };
  return { status: 'error', health: 'down', passing: false };
}
/** Round nine (PR 702 review M1): did a token refresh fail because the grant is gone, so only a reconnect
 *  helps? Only when Google said so (invalid_grant and the like, or a 401). A time-out, a 5xx, a rate limit or
 *  a refresh that didn't save is a passing failure the next run tries again. Pure. */
export function grantGone(e: unknown): boolean {
  const x = (e || {}) as { status?: unknown; code?: unknown; message?: unknown };
  const code = String(x.code || '').toLowerCase();
  if (['invalid_grant', 'unauthorized_client', 'invalid_client'].includes(code)) return true;
  if (Number(x.status) === 401) return true;
  return /^invalid_grant\b/i.test(String(x.message || ''));
}
/** The statuses the nightly reads take: connected, and an error they try again. */
export const READ_AGAIN_STATUSES = 'connected,error';
/** Mark a failed read on the connection, as readFailure says. */
export async function markReadFailure(siteId: string, providerKey: string, httpStatus: number, note = ''): Promise<void> {
  const f = readFailure(httpStatus);
  await markStatus(siteId, providerKey, f.status, f.health, note || `read ${httpStatus || 0}`, { passing: f.passing });
}

export async function loadTokens(siteId: string, providerKey: string): Promise<TokenBundle | null> {
  const r = await svc(`presence_connection_secrets?site_id=eq.${encodeURIComponent(siteId)}&provider_key=eq.${encodeURIComponent(providerKey)}&select=ciphertext,iv&limit=1`);
  const row = r.json?.[0];
  if (!row) return null;
  const plain = await open({ ciphertext: row.ciphertext, iv: row.iv });
  if (!plain) return null;
  try { return JSON.parse(plain) as TokenBundle; } catch { return null; }
}

export async function getConnection(siteId: string, providerKey: string): Promise<any | null> {
  const r = await svc(`presence_connections?site_id=eq.${encodeURIComponent(siteId)}&provider_key=eq.${encodeURIComponent(providerKey)}&select=provider_key,status,health,scopes_granted,last_sync_at,last_error,connected_at&limit=1`);
  return r.json?.[0] || null;
}

// ── 0128: per-connection provider settings (e.g. the selected GA4 property) ──
// Non-secret facts about HOW to read a provider. Merge-patch semantics: the
// caller sends only the keys it is changing. Falls back to {} on any trouble —
// a missing config is a normal state (nothing chosen yet), never an error.
export async function getConnectionConfig(siteId: string, providerKey: string): Promise<Record<string, unknown>> {
  const r = await svc(`presence_connections?site_id=eq.${encodeURIComponent(siteId)}&provider_key=eq.${encodeURIComponent(providerKey)}&select=config&limit=1`).catch(() => null);
  const cfg = (r as any)?.json?.[0]?.config;
  return (cfg && typeof cfg === 'object' && !Array.isArray(cfg)) ? cfg as Record<string, unknown> : {};
}

export async function setConnectionConfig(siteId: string, providerKey: string, patch: Record<string, unknown>): Promise<void> {
  const current = await getConnectionConfig(siteId, providerKey);
  await svc(`presence_connections?site_id=eq.${encodeURIComponent(siteId)}&provider_key=eq.${encodeURIComponent(providerKey)}`, {
    method: 'PATCH', body: JSON.stringify({ config: { ...current, ...patch } }),
  });
}

export async function setConnection(siteId: string, providerKey: string, patch: Record<string, unknown>): Promise<void> {
  await svc('presence_connections?on_conflict=site_id,provider_key', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ site_id: siteId, provider_key: providerKey, ...patch }),
  });
}

// `quiet`: the reason shows on the connection's own card, and no notice goes out. For
// a wait only the studio can end, where a client could do nothing about a notice.
export async function markStatus(siteId: string, providerKey: string, status: ConnectionStatus, health: 'ok' | 'attention' | 'down' | 'unknown', error = '', opts: { quiet?: boolean; passing?: boolean } = {}): Promise<void> {
  await svc(`presence_connections?site_id=eq.${encodeURIComponent(siteId)}&provider_key=eq.${encodeURIComponent(providerKey)}`, {
    method: 'PATCH', body: JSON.stringify({ status, health, last_error: error.slice(0, 300) }),
  });
  // FIX 2: a degraded connection must reach the ONE notice model (bell + Inbox),
  // not only connections.html — mirroring publish.ts's raise/clear pattern.
  //
  // The period is WEEKLY-BUCKETED per provider (connExpiredPeriod — the
  // supportAgingPeriod idiom), not the bare `conn:<provider>`. The static key
  // was a once-per-lifetime trap: recovery only PATCHes the row dismissed, the
  // row keeps the unique key, so after ONE reconnect every later expiry of the
  // same provider was silent forever — and providers DO expire again (Google
  // revokes refresh tokens routinely). The bucket keeps it calm (send-once
  // within a week, even though markStatus fires on every sync attempt) while a
  // still- or newly-degraded connection speaks up again in a later week.
  // Recovery clears every bucket at once (prefix) plus the legacy exact key.
  // Best-effort; never blocks a read.
  try {
    const degraded = ['expired', 'error', 'revoked'].includes(status) || ['attention', 'down'].includes(health);
    const s = await svc(`presence_sites?id=eq.${encodeURIComponent(siteId)}&select=client_id&limit=1`);
    const clientId = s.json?.[0]?.client_id;
    if (!clientId) return;
    if (degraded && opts.quiet) return;
    // builder item 724: a passing failure (Google busy, a rate limit, no answer in time) is quiet while a
    // read worked in the last PASSING_QUIET_MS; after that the client hears it in plain words, and that
    // reconnecting isn't needed
    if (degraded && opts.passing) {
      const c = await svc(`presence_connections?site_id=eq.${encodeURIComponent(siteId)}&provider_key=eq.${encodeURIComponent(providerKey)}&select=last_sync_at,connected_at&limit=1`);
      const row = c.ok && Array.isArray(c.json) ? c.json[0] : null;
      const lastGood = Date.parse(String(row?.last_sync_at || row?.connected_at || ''));
      if (!row || !Number.isFinite(lastGood) || Date.now() - lastGood < PASSING_QUIET_MS) return;
      const label = CONN_LABEL[providerKey] || 'A connected service';
      await raiseNotice({
        siteId, clientId, kind: 'connection_expired', period: connExpiredPeriod(providerKey, Date.now()),
        headline: `${label} hasn’t updated for a few days`,
        body: `${label} didn’t answer our last few reads. We try again every night, so you don’t need to do anything. Nothing on your website changed.`,
      });
      return;
    }
    if (degraded) {
      const label = CONN_LABEL[providerKey] || 'A connected service';
      // A connected service asking for a human step, in a sentence we wrote ("Choose
      // which listing…", "That account can't see…"): reconnecting wouldn't help, so
      // the notice says what would.
      const needsStep = status === 'connected' && health === 'attention' && /^[A-Z]/.test(error) && /\s/.test(error);
      await raiseNotice({
        siteId, clientId, kind: 'connection_expired', period: connExpiredPeriod(providerKey, Date.now()),
        headline: needsStep ? `${label} needs a look` : `${label} needs a quick reconnect`,
        body: needsStep ? error : 'It stopped updating — reconnecting keeps your numbers current. Nothing on your website changed.',
      });
    } else if (status === 'connected' && health === 'ok') {
      await clearNoticePrefix(clientId, 'connection_expired', connExpiredPeriodPrefix(providerKey));
      await clearNotice(clientId, 'connection_expired', connExpiredLegacyPeriod(providerKey));
    }
  } catch { /* the notice is best-effort — a connection status write must never fail on it */ }
}

// ── The read kept for change (round nine, after builder items 692 and 744) ──────────────────
// The Evidence Engine compares a read with an earlier one (evidence/collect.ts priorForChange): since
// item 744 only reads about a period apart (28 days, each read being the last 28 days), so "Traffic is
// up" isn't said on noise. Every save used to roll the last read into `prev`, and once item 692 read
// the Google listing daily, `prev` was always a day old and nothing was ever compared. Now the older
// read is kept as the base until PREV_BASE_DAYS old (a week to be compared once a period has passed),
// and only then does the last read become the next base. The Google listing's copies are kept at most
// GOOGLE_COPY_DAYS (Google's terms, connected/gbp_reviews.ts dropOldCopies), so its base is replaced a
// day before that and is never a period old: its rating and review counts are compared within 21 days.
export const PREV_BASE_DAYS = 35;
/** The `prev` a save keeps: the base while it is young enough, else the read before this one. Pure. */
export function prevToKeep(providerKey: string, existing: { data?: unknown; fetched_at?: string | null; prev?: unknown; prev_fetched_at?: string | null } | null | undefined, nowMs: number): { prev: unknown; prev_fetched_at: string | null } {
  if (!existing || existing.data === undefined || existing.data === null) return { prev: null, prev_fetched_at: null };
  const maxDays = providerKey === 'google_business_profile' ? GOOGLE_COPY_DAYS - 1 : PREV_BASE_DAYS;
  const base = Date.parse(String(existing.prev_fetched_at || ''));
  if (existing.prev !== undefined && existing.prev !== null && Number.isFinite(base) && nowMs - base < maxDays * 86_400_000) {
    return { prev: existing.prev, prev_fetched_at: String(existing.prev_fetched_at) };
  }
  return { prev: existing.data, prev_fetched_at: existing.fetched_at ? String(existing.fetched_at) : null };
}

export async function saveConnectedData(siteId: string, providerKey: string, data: unknown): Promise<void> {
  // L4.2: keep an earlier read in `prev` beside this one, so the Evidence Engine can observe MEANINGFUL
  // CHANGE (traffic up, rating up, new reviews). One row per provider still: memory of two observations,
  // not history. On the very first read prev stays null. Which earlier read: prevToKeep above.
  const existing = await svc(`presence_connected_data?site_id=eq.${encodeURIComponent(siteId)}&provider_key=eq.${encodeURIComponent(providerKey)}&select=data,fetched_at,prev,prev_fetched_at&limit=1`);
  const read = !!existing.ok && Array.isArray(existing.json);
  const prevRow = read ? existing.json[0] || null : null;
  const now = new Date().toISOString();
  const kept = prevToKeep(providerKey, prevRow, Date.parse(now));
  // the copy says when it was read, so a figure from it can be judged by its age (connected/evidence.ts)
  const stamped = data && typeof data === 'object' && !Array.isArray(data) ? { ...(data as Record<string, unknown>), read_at: now } : data;
  await svc('presence_connected_data?on_conflict=site_id,provider_key', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({
      site_id: siteId, provider_key: providerKey, data: stamped, fetched_at: now,
      // PR 702 review S7: when the copy before couldn't be read, the kept base is left as it is (an upsert
      // that names no column keeps it); read as "none", it wiped the period's base
      ...(read ? { prev: kept.prev, prev_fetched_at: kept.prev_fetched_at } : {}),
    }),
  });
  await svc(`presence_connections?site_id=eq.${encodeURIComponent(siteId)}&provider_key=eq.${encodeURIComponent(providerKey)}`, {
    method: 'PATCH', body: JSON.stringify({ last_sync_at: new Date().toISOString() }),
  });
}

export async function loadAllConnectedData(siteId: string): Promise<Array<{ provider_key: string; data: any; fetched_at: string }>> {
  const r = await svc(`presence_connected_data?site_id=eq.${encodeURIComponent(siteId)}&select=provider_key,data,fetched_at`);
  return (r.ok && Array.isArray(r.json)) ? r.json : [];
}

// Full disconnect: destroy the sealed token, drop the cached data, mark the
// record disconnected, and log it. Always safe; the customer's data at the
// provider is untouched. (Live token revocation at the provider is attempted by
// the caller before this, best-effort.)
export async function disconnect(siteId: string, providerKey: string, actorKind = 'customer'): Promise<void> {
  await svc(`presence_connection_secrets?site_id=eq.${encodeURIComponent(siteId)}&provider_key=eq.${encodeURIComponent(providerKey)}`, { method: 'DELETE' });
  await svc(`presence_connected_data?site_id=eq.${encodeURIComponent(siteId)}&provider_key=eq.${encodeURIComponent(providerKey)}`, { method: 'DELETE' });
  // builder item 545: the Google reviews shown on the site were copies from this connection, and
  // Google's terms ask for them to go when it ends (before migration 0531 there is nothing to delete)
  if (providerKey === 'google_business_profile') await svc(`presence_google_reviews?site_id=eq.${encodeURIComponent(siteId)}`, { method: 'DELETE' }).catch(() => null);
  // config cleared too (0128): a later reconnect may be a DIFFERENT Google
  // account, and a stale property selection would read the wrong business.
  await setConnection(siteId, providerKey, { status: 'disconnected', health: 'unknown', scopes_granted: [], secret_ref: null, connected_at: null, last_error: '', config: {} });
  await svc('presence_connection_events', {
    method: 'POST', headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ site_id: siteId, provider_key: providerKey, action: 'disconnect', detail: 'disconnected; token destroyed, cache cleared', actor_kind: actorKind }),
  });
}
