// ── Builder item 363: the studio's own domain is watched, as its clients' are ──
// Health said "No custom domains to watch", and the app itself lives on the studio's own domain:
// the domain watch (commerce/lifecycle.ts runDomainWatch) reads only domains connected to a site
// Studio OS hosts, and the studio's own site is elsewhere. Once a day this reads the app's own
// registered name (from its address, app.<domain>): when it expires and where, and which email
// records answer. It sends the same reminders as a client's domain (30, 15, 7 and 1 day before,
// and after) to the platform's own alerts address, each once per expiry date, and keeps what it
// saw on the ops row (migration 0435, presence_ops_state.own_domain) for Health to show.
// Never throws; before 0435 it does nothing.
import { readOpsState, writeOpsState } from '../lib/ops_state.ts';
import { rdapLookupDetailed, expiryRung, expiryWords, withStop } from '../lib/rdap.ts';
import { dnsRecords, dnsRecordsSure, guessRegistered, mailHosts } from '../lib/domain_health.ts';
import { appBase } from '../../_shared/app_url.ts';
import { daysLeft } from '../agency/needs_dates.ts';   // builder item 860: the one count of days left, on Pacific's calendar here
import { dayWords } from '../lib/day_in.ts';

export interface OwnDomain {
  domain: string; checked_at: string; lookup: 'ok' | 'not_found' | 'failed';
  expires_at: string | null; registrar: string;
  mail: { has: boolean; spf: boolean; dmarc: boolean; words: string } | null;
  told: Record<string, string>;
}

/** The studio's own registered name, from the app's address: app.studio.com is studio.com. Pure. */
export function ownDomainName(base: string): string | null {
  try {
    const host = new URL(base).hostname.toLowerCase();
    if (!host.includes('.') || /^(localhost|127\.|\[)/.test(host) || /\.(netlify\.app|supabase\.co)$/.test(host)) return null;
    return guessRegistered(host);
  } catch { return null; }
}

/** What the domain's email records say, in one line (the Domains side panel's words). Pure. */
export function mailWords(mx: string[], txt: string[], dmarcTxt: string[]): { has: boolean; spf: boolean; dmarc: boolean; words: string } {
  const spf = txt.some((v) => /^v=spf1\b/i.test(v)), dmarc = dmarcTxt.some((v) => /^v=dmarc1\b/i.test(v));
  const missing = [!spf && 'no SPF record, which says who may send its email', !dmarc && 'no DMARC record, which tells inboxes what to do with fakes'].filter(Boolean) as string[];
  const takes = mailHosts(mx).length > 0;   // a null mail record says the domain takes no email
  return { has: takes, spf, dmarc,
    words: !takes ? 'No email runs on this domain.' : !missing.length ? 'Email runs here and is protected: SPF and DMARC are both set.' : `Email runs here, but it has ${missing.join(', and ')}.` };
}

/** Health's line for it: when it renews, or the reminder's own words inside 30 days. Pure. */
export function ownDomainLine(d: OwnDomain | null | undefined, nowIso: string): { words: string; soon: boolean } | null {
  if (!d || !d.domain) return null;
  if (!d.expires_at) return { words: `${d.domain}, the studio’s own: ${d.lookup === 'failed' ? 'its registry didn’t answer at the last check' : 'its renewal date isn’t public'}.`, soon: false };
  const days = daysLeft(d.expires_at, nowIso);
  if (days !== null && days <= 30) return { words: withStop(`${d.domain}, the studio’s own, ${expiryWords(d.domain, days, d.registrar).when}${d.registrar ? ' at ' + d.registrar : ''}`), soon: true };
  const on = dayWords(d.expires_at, null, { month: 'short', day: 'numeric', year: 'numeric' });
  return { words: withStop(`${d.domain}, the studio’s own, renews ${on}${d.registrar ? ' at ' + d.registrar : ''}`), soon: false };   // builder item 657: "NameCheap, Inc.." had two stops
}

/** Once a day: read it, remind once per rung, keep what was seen. How many reminders went. */
export async function runOwnDomainWatch(nowIso = new Date().toISOString(), send?: (subject: string, html: string) => Promise<boolean>): Promise<number> {
  try {
    const row = await readOpsState('own_domain');
    if (!row) return 0;   // before migration 0435
    const prev = (row.own_domain || null) as OwnDomain | null;
    if (prev && prev.checked_at && Date.parse(nowIso) - Date.parse(prev.checked_at) < 20 * 3600_000) return 0;
    const domain = ownDomainName(appBase());
    if (!domain) return 0;
    const look = await rdapLookupDetailed(domain);
    const [mx, txt, dm] = await Promise.all([dnsRecordsSure(domain, 'MX'), dnsRecords(domain, 'TXT').catch(() => []), dnsRecords(`_dmarc.${domain}`, 'TXT').catch(() => [])]);
    const same = prev && prev.domain === domain ? prev : null;
    const next: OwnDomain = {
      domain, checked_at: nowIso, lookup: look.status,
      expires_at: look.status === 'ok' ? look.info.expires_at : same?.expires_at || null,
      registrar: look.status === 'ok' ? look.info.registrar : same?.registrar || '',
      mail: mx === null ? same?.mail || null : mailWords(mx, txt, dm),   // a blip keeps the last answer
      told: { ...(same?.told || {}) },
    };
    let sent = 0;
    if (next.expires_at) {
      const days = daysLeft(next.expires_at, nowIso), rung = expiryRung(days);
      const period = rung ? `own:${domain}:${next.expires_at.slice(0, 10)}:${rung}` : '';
      if (rung && days !== null && !next.told[period]) {
        const w = expiryWords(domain, days, next.registrar);
        const html = `<p>${w.body}</p><p>This is the studio’s own domain: the app and its email live on it.</p>`;
        const go = send || (async (subject: string, body: string) => {
          const to = String(Deno.env.get('OPS_ALERT_EMAIL') || '').trim();
          if (!to) return false;
          const { sendEmail } = await import('../commerce/account.ts');
          return await sendEmail(to, subject, body, undefined, { critical: true }).catch(() => false);
        });
        if (await go(`${domain} ${w.when}`, html)) { next.told[period] = nowIso; sent++; }
      }
    }
    await writeOpsState({ own_domain: next } as never);
    return sent;
  } catch { return 0; }
}
