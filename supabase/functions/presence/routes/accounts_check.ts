// ── The outside accounts Studio OS depends on, on the Health page (builder list item 398) ──
// GET  /admin/accounts                 every account on the list, its last tick, and which are due
// POST /admin/accounts/<key>/checked   the platform's owner says they looked at that account today
// Platform staff only (index.ts sends /admin/* here only for staff), and only the owner may tick:
// a tick is the owner's own word that they looked. The list and what to check at each account
// are lib/outside_accounts.ts; the ticks are platform_account_checks (migration 0267). Before
// that migration has run, every account reads as never checked and a tick says it couldn't save.
import { json } from '../../_shared/http.ts';
import type { Principal } from '../../_shared/auth.ts';
import { svc } from '../lib/db.ts';
import { CHECK_EVERY_DAYS, accountLines, isAccountKey, backupLines, isBackupKey, looksLikeCode, BACKUP_TEXT_MAX, type AccountCheck, type BackupRow } from '../lib/outside_accounts.ts';

/** Only the platform's owner ticks an account. Pure. */
export const mayTick = (p: Pick<Principal, 'kind' | 'role'>): boolean => p.kind === 'staff' && p.role === 'owner';

async function readTicks(): Promise<{ ticks: AccountCheck[]; ready: boolean }> {
  const r = await svc('platform_account_checks?select=account,checked_at,checked_by&limit=50').catch(() => null);
  if (!r || !r.ok || !Array.isArray(r.json)) return { ticks: [], ready: false };
  return { ticks: r.json as AccountCheck[], ready: true };
}

export async function handleAccountsList(principal: Principal, cors: Record<string, string>, nowMs: number = Date.now()): Promise<Response> {
  const { ticks, ready } = await readTicks();
  const accounts = accountLines(ticks, nowMs);
  return json({ data: { accounts, due: accounts.filter((a) => a.due).length, every_days: CHECK_EVERY_DAYS, can_tick: mayTick(principal), ready } }, 200, { ...cors, 'Cache-Control': 'no-store' });
}

export async function handleAccountChecked(key: string, principal: Principal, cors: Record<string, string>, nowMs: number = Date.now()): Promise<Response> {
  if (!mayTick(principal)) return json({ error: 'forbidden', message: 'Only the platform’s owner ticks these, after looking at each account.' }, 403, cors);
  if (!isAccountKey(key)) return json({ error: 'not_found', message: 'That account isn’t on the list.' }, 404, cors);
  const w = await svc('platform_account_checks?on_conflict=account', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ account: key, checked_at: new Date(nowMs).toISOString(), checked_by: principal.email || principal.userId || 'owner' }),
  }).catch(() => null);
  if (!w || !w.ok) return json({ error: 'write_failed', message: 'That didn’t save just now. Try again in a moment.' }, 502, cors);
  return handleAccountsList(principal, cors, nowMs);
}

// ── Builder item 548: "If I can't work" ─────────────────────────────────────────────────
// GET /admin/if-i-cant          every account, what stops without it, the second person who can
//                               get in and where the recovery codes are kept
// PUT /admin/if-i-cant/<key>    the owner writes those two lines for one account
// Staff read it; only the platform's owner writes it (mayTick). Never a code: a line that looks
// like one is refused. Before migration 0357 the list shows with nothing written, and a save
// says it couldn't save.
async function readBackups(): Promise<{ rows: BackupRow[]; ready: boolean }> {
  const r = await svc('platform_account_backups?select=account,second_person,codes_kept,updated_at,updated_by&limit=50').catch(() => null);
  if (!r || !r.ok || !Array.isArray(r.json)) return { rows: [], ready: false };
  return { rows: r.json as BackupRow[], ready: true };
}

export async function handleIfICantList(principal: Principal, cors: Record<string, string>): Promise<Response> {
  const { rows, ready } = await readBackups();
  const accounts = backupLines(rows);
  return json({ data: { accounts, covered: accounts.filter((a) => a.second_person.trim()).length, can_edit: mayTick(principal), ready, max: BACKUP_TEXT_MAX } }, 200, { ...cors, 'Cache-Control': 'no-store' });
}

export async function handleIfICantSave(req: Request, key: string, principal: Principal, cors: Record<string, string>, nowMs: number = Date.now()): Promise<Response> {
  if (!mayTick(principal)) return json({ error: 'forbidden', message: 'Only the platform’s owner writes these.' }, 403, cors);
  if (!isBackupKey(key)) return json({ error: 'not_found', message: 'That account isn’t on the list.' }, 404, cors);
  let b: Record<string, unknown> = {};
  try { b = await req.json(); } catch { /* answered below */ }
  const second = String(b.second_person ?? '').replace(/\s+/g, ' ').trim(), codes = String(b.codes_kept ?? '').replace(/\s+/g, ' ').trim();
  if (second.length > BACKUP_TEXT_MAX || codes.length > BACKUP_TEXT_MAX) return json({ error: 'too_long', message: `Keep each line to ${BACKUP_TEXT_MAX} characters.` }, 400, cors);
  if (looksLikeCode(second) || looksLikeCode(codes)) return json({ error: 'looks_like_code', message: 'That looks like a code or a password. Write who can get in and where the codes are kept, never a code itself. A phone number reads fine with spaces in it.' }, 400, cors);
  const w = await svc('platform_account_backups?on_conflict=account', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ account: key, second_person: second, codes_kept: codes, updated_at: new Date(nowMs).toISOString(), updated_by: principal.email || principal.userId || 'owner' }),
  }).catch(() => null);
  if (!w || !w.ok) return json({ error: 'write_failed', message: 'That didn’t save just now. Try again in a moment.' }, 502, cors);
  return handleIfICantList(principal, cors);
}
