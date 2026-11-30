// ── Builder item 533: every email the studio's code sends is counted, by whose it is ──
// The email service's plan has a monthly allowance shared by every email: the studio's own,
// its clients' websites' and the platform's. Health shows the month against it (lib/health_center.ts
// emailArea), from presence_email_months (migration 0332): one row a month, a count for each kind.
// Settings are read when a count is made, never when this module loads. A count never stops an
// email: it waits at most two seconds, and a failure is ignored.
export type EmailCountKind = 'platform' | 'studio' | 'client';

export async function countEmailSent(kind: EmailCountKind): Promise<void> {
  const url = (Deno.env.get('SUPABASE_URL') || '').replace(/\/$/, '');
  const key = Deno.env.get('SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (!url || !key) return;
  try {
    const r = await fetch(`${url}/rest/v1/rpc/presence_email_count`, {
      method: 'POST', headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_kind: kind }), signal: AbortSignal.timeout(2000),
    });
    await r.body?.cancel();
  } catch { /* a count never stops an email */ }
}
