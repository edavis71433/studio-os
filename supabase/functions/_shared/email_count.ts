// ── Builder item 533: every email the studio's code sends is counted, by whose it is ──
// The email service's plan has a monthly allowance shared by every email: the studio's own,
// its clients' websites' and the platform's. Health shows the month against it (lib/health_center.ts
// emailArea), from presence_email_months (migration 0332): one row a month, a count for each kind.
// Settings are read when a count is made, never when this module loads. A count never stops an
// email: it waits at most two seconds, and a failure is ignored.
export type EmailCountKind = 'platform' | 'studio' | 'client';

// Builder item 373: and, for an email sent for one website, that website's count too
// (presence_email_site_months, migration 0437), so Usage can say what each client costs. Both
// counts go at once; before 0437 the second one is refused and ignored.
const SITE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function countEmailSent(kind: EmailCountKind, siteId?: string | null): Promise<void> {
  const url = (Deno.env.get('SUPABASE_URL') || '').replace(/\/$/, '');
  const key = Deno.env.get('SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (!url || !key) return;
  // each function's address is written out (rpc/<name>), so tests/presence/rpc_grants_test.mjs finds it and checks its grants
  const call = async (path: string, body: Record<string, unknown>) => {
    try {
      const r = await fetch(`${url}/rest/v1/${path}`, {
        method: 'POST', headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body), signal: AbortSignal.timeout(2000),
      });
      await r.body?.cancel();
    } catch { /* a count never stops an email */ }
  };
  await Promise.all([
    call('rpc/presence_email_count', { p_kind: kind }),
    siteId && SITE_ID.test(String(siteId)) ? call('rpc/presence_site_email_count', { p_site: String(siteId).toLowerCase() }) : null,
  ]);
}
