// ── Builder item 1380: a full mailbox is not a dead address ──
// The mail service says "bounced" for an address that doesn't exist and for a mailbox that is full this week, and both
// went on the list for good, for every business. Only an address that can never take email does now. The others are
// counted on the address's own row, behind its source: the third in a row rests the address for three days from the
// last one, and then email goes again by itself. An email that arrived, or two weeks without a bounce, starts the count
// over. The rule is read beside every send, in _shared/email_infra.ts; this counts, and loads only when the mail service
// tells of a bounce or a person presses "Try this address again". Nothing here sends.
import { restsUntil, rowScope, rowsOf, SCOPE_ALL, SOFT, softOf, STAYS_OUT } from '../../_shared/email_infra.ts';
import { svc } from './db.ts';

export const IN_A_ROW_DAYS = 14;
const saved = (path: string, method: string, body?: Record<string, unknown>, prefer = 'return=minimal'): Promise<boolean> =>
  svc(`suppressed_emails?${path}`, { method, headers: { Prefer: prefer }, ...(body ? { body: JSON.stringify(body) } : {}) }).then((r) => r.ok, () => false);

/** One more bounce that passes (a full mailbox, or no reason given). Counted once for each email, however
 *  often the mail service tells it. `until`: the address rests till then. An address on the list for good
 *  stays there, and an unsubscribe keeps its own row, with the count on it. */
export async function countSoftBounce(email: string, emailId = '', nowMs: number = Date.now()): Promise<{ saved: boolean; until: string | null }> {
  const e = email.trim().toLowerCase(), at = new Date(nowMs).toISOString(), mine = emailId.replace(/[^\w-]/g, '').slice(0, 64);
  const rows = await rowsOf(e) as any[] | null;
  if (!rows) return { saved: false, until: null };
  const row = rows.find((r) => rowScope(r?.scope) === SCOPE_ALL), was = softOf(row?.source);
  if (row && !was && row.reason !== 'opt_out') return { saved: true, until: null };
  if (was && mine && was.email === mine) return { saved: true, until: restsUntil(was, nowMs) };
  const now = { n: was && nowMs - Date.parse(was.at) < IN_A_ROW_DAYS * 86_400_000 ? was.n + 1 : 1, at };
  const source = `${String(row?.source ?? 'resend_webhook').replace(SOFT, '')};soft:${now.n}@${at}#${mine}`;
  const ok = row
    ? await saved(`email=eq.${encodeURIComponent(e)}&scope=eq.all&reason=eq.${row.reason || 'opt_out'}`, 'PATCH', { source, ...(row.reason === 'bounce' ? { created_at: at } : {}) })
    : await saved('on_conflict=email,scope', 'POST', { email: e, reason: 'bounce', source, scope: SCOPE_ALL, created_at: at }, 'resolution=ignore-duplicates,return=minimal');
  return { saved: ok, until: ok ? restsUntil(now, nowMs) : null };
}

/** An address that can never take email goes on the list for good. Its row holds one reason, so a spam report is
 *  never written over, and an unsubscribe from everyone is remembered behind the source (STAYS_OUT): "Try this
 *  address again" gives it back. False: it couldn't be read or saved, or somebody else wrote the row meanwhile. */
export async function stopForGood(email: string): Promise<boolean> {
  const e = email.trim().toLowerCase(), at = new Date().toISOString();
  const rows = await rowsOf(e) as any[] | null;
  if (!rows) return false;
  const row = rows.find((r) => rowScope(r?.scope) === SCOPE_ALL);
  if (row && row.reason !== 'bounce' && row.reason !== 'opt_out') return true;
  const source = row?.reason === 'opt_out' ? `resend_webhook;was:opt_out@${row.created_at || at}` : String(row?.source ?? 'resend_webhook').replace(SOFT, '');
  const r = await svc(`suppressed_emails?${row ? `email=eq.${encodeURIComponent(e)}&scope=eq.all&reason=eq.${row.reason}` : 'on_conflict=email,scope'}`, {
    method: row ? 'PATCH' : 'POST', headers: { Prefer: `${row ? '' : 'resolution=ignore-duplicates,'}return=representation` },
    body: JSON.stringify({ ...(row ? {} : { email: e, scope: SCOPE_ALL }), reason: 'bounce', source, created_at: at }),
  }).catch(() => null);
  return !!r?.ok && Array.isArray(r.json) && r.json.length > 0;
}

/** Email goes to this address again. An email to it arrived (`only` 'soft': the count of passing bounces
 *  goes), or a person pressed "Try this address again" ('all': a bounce for good goes too). Never a spam
 *  report, and an unsubscribe stays. True when it saved. */
export async function forgetBounces(email: string, only: 'soft' | 'all'): Promise<boolean> {
  const e = email.trim().toLowerCase(), rows = await rowsOf(e) as any[] | null;
  if (!rows) return false;
  let done = true;
  for (const r of rows) {
    if (!softOf(r?.source) && !(only === 'all' && r?.reason === 'bounce')) continue;
    const one = `email=eq.${encodeURIComponent(e)}&scope=eq.${rowScope(r?.scope)}&reason=eq.${r?.reason || 'opt_out'}`;
    const out = r?.reason === 'bounce' ? STAYS_OUT.exec(String(r?.source ?? '')) : null;
    done = (out ? await saved(one, 'PATCH', { reason: 'opt_out', source: 'unsubscribe_page', created_at: out[1] }) : r?.reason === 'bounce' ? await saved(one, 'DELETE') : await saved(one, 'PATCH', { source: String(r.source).replace(SOFT, '') })) && done;
  }
  return done;
}
