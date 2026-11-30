// ── This month's emails against the email plan (builder item 533) ─────────────────
// Every email leaves through one account at the email service, and its plan has one monthly
// allowance for all of it: clients' websites, the studio's own invoices and every sign-in code.
// When a paid plan with pay-as-you-go switched off reaches it, sending stops for everyone.
// The server counts each email it sends (_shared/email_count.ts, presence_email_months,
// migration 0332); Health shows the month here, in a card of its own, read when the page opens
// (GET /admin/email-month), so the health check itself still reads the database once.
import { json } from '../../_shared/http.ts';
import { svc } from './db.ts';

export interface EmailMonth { sent: number; client: number; allowance: number }
/** At this share of the plan's allowance the card asks for a look. */
export const EMAIL_MONTH_WARN = 0.8;

/** The plan's monthly allowance: EMAIL_MONTH_ALLOWANCE, else 50,000, the plan in use on Nov 29 2026. */
export function emailMonthAllowance(): number {
  const n = Number(Deno.env.get('EMAIL_MONTH_ALLOWANCE') || '');
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 50_000;
}

/** This month's row (UTC), summed: a month with no row yet is 0; null when it can't be read
 *  (before APPLY-0332 too). */
export async function readEmailMonth(nowIso: string): Promise<EmailMonth | null> {
  try {
    const month = `${nowIso.slice(0, 7)}-01`;
    const r = await svc(`presence_email_months?month=eq.${month}&select=platform_sent,studio_sent,client_sent&limit=1`);
    if (!r.ok || !Array.isArray(r.json)) return null;
    const row = (r.json[0] || {}) as Record<string, unknown>;
    const n = (k: string) => Math.max(0, Math.floor(Number(row[k]) || 0));
    return { sent: n('platform_sent') + n('studio_sent') + n('client_sent'), client: n('client_sent'), allowance: emailMonthAllowance() };
  } catch { return null; }
}

/** The month said plainly, and whether it needs a look (80% of the allowance or more). Pure. */
export function emailMonthWords(m: EmailMonth | null): { state: 'ok' | 'attention' | 'unknown'; words: string } {
  if (!m) return { state: 'unknown', words: 'This month’s emails couldn’t be counted just now.' };
  const f = (x: number) => Math.max(0, Math.round(x)).toLocaleString('en-US');
  const share = m.allowance > 0 ? m.sent / m.allowance : 0;
  const from = m.client > 0 ? `, ${f(m.client)} of them from clients’ websites` : '';
  const base = `${f(m.sent)} email${m.sent === 1 ? '' : 's'} this month${from}, of the ${f(m.allowance)} a month the email plan allows.`;
  const note = ' This counts what Studio OS sends; the sign-in service’s own emails aren’t in it.';
  if (share < EMAIL_MONTH_WARN) return { state: 'ok', words: base + note };
  return { state: 'attention', words: `${base} ${share >= 1 ? 'The allowance is used up' : `That is ${Math.floor(share * 100)}% of it`}: when it runs out, email stops for everyone, sign-in codes and invoices too, unless pay-as-you-go is switched on at the email service.${note}` };
}

/** GET /admin/email-month → { month, state, words } (staff only, as every /admin route). */
export async function handleEmailMonth(cors: Record<string, string>, nowIso = new Date().toISOString()): Promise<Response> {
  const month = await readEmailMonth(nowIso);
  return json({ data: { month, ...emailMonthWords(month) } }, 200, { ...cors, 'Cache-Control': 'no-store' });
}
