// ── Business email presets (M14) — providers as DATA, PURE ──────────────────
// The platform guides email setup and authentication; it is not an email
// service and never becomes one. Each preset is exact records + honest
// notes; DKIM keys always come from the provider's own panel, never
// invented. A new provider is a registry entry — the abstraction principle
// (M12) applied to email.
import type { DnsRecord } from './dns.ts';
import type { InfraPlan, PlanStep } from './plans.ts';
import { validateRecord, explainRecord } from './dns.ts';

export interface EmailProviderPreset {
  slug: string;
  name: string;
  /** builder item 525: mail is forwarded to an address the client already has, not kept in a mailbox */
  forwarding?: { site: string };
  mx: (domain: string) => DnsRecord[];
  /** null: a company we keep no sender record for (builder item 707: never a guessed one) */
  spf: ((domain: string) => DnsRecord) | null;
  dkim_note: string;                       // where the key lives — never invented
  dkim_host_hint: (domain: string) => string;
}

export const EMAIL_PROVIDERS: Record<string, EmailProviderPreset> = {
  // builder item 525: the third route, for a business that wants hello@ to arrive in the inbox it
  // already uses. ImprovMX forwards for free, with records that sit at any domain company.
  improvmx: {
    slug: 'improvmx', name: 'ImprovMX', forwarding: { site: 'https://improvmx.com' },
    mx: (d) => [
      { type: 'MX', name: d, value: 'mx1.improvmx.com', priority: 10, ttl: 3600 },
      { type: 'MX', name: d, value: 'mx2.improvmx.com', priority: 20, ttl: 3600 },
    ],
    spf: (d) => ({ type: 'TXT', name: d, value: 'v=spf1 include:spf.improvmx.com ~all', ttl: 3600 }),
    dkim_note: 'Forwarding needs no signing key of its own.',
    dkim_host_hint: () => '',
  },
  google_workspace: {
    slug: 'google_workspace', name: 'Google Workspace',
    mx: (d) => [{ type: 'MX', name: d, value: 'smtp.google.com', priority: 1, ttl: 3600 }],
    spf: (d) => ({ type: 'TXT', name: d, value: 'v=spf1 include:_spf.google.com ~all', ttl: 3600 }),
    dkim_note: 'Google Admin → Apps → Gmail → Authenticate email → generate the key, then copy it here.',
    dkim_host_hint: (d) => `google._domainkey.${d}`,
  },
  microsoft365: {
    slug: 'microsoft365', name: 'Microsoft 365',
    mx: (d) => [{ type: 'MX', name: d, value: `${d.replace(/\./g, '-')}.mail.protection.outlook.com`, priority: 0, ttl: 3600 }],
    spf: (d) => ({ type: 'TXT', name: d, value: 'v=spf1 include:spf.protection.outlook.com ~all', ttl: 3600 }),
    dkim_note: 'Microsoft 365 Defender → Email authentication settings → DKIM → enable, then add the two CNAMEs it shows.',
    dkim_host_hint: (d) => `selector1._domainkey.${d}`,
  },
  zoho: {
    slug: 'zoho', name: 'Zoho Mail',
    mx: (d) => [
      { type: 'MX', name: d, value: 'mx.zoho.com', priority: 10, ttl: 3600 },
      { type: 'MX', name: d, value: 'mx2.zoho.com', priority: 20, ttl: 3600 },
    ],
    spf: (d) => ({ type: 'TXT', name: d, value: 'v=spf1 include:zohomail.com ~all', ttl: 3600 }),
    dkim_note: 'Zoho Mail Admin → Email Authentication → DKIM → generate, then copy the key here.',
    dkim_host_hint: (d) => `zmail._domainkey.${d}`,
  },
  // GoDaddy's own mailboxes (Workspace Email). GoDaddy also resells Microsoft 365, whose mail
  // servers are Microsoft's and are matched as microsoft365.
  godaddy: {
    slug: 'godaddy', name: 'GoDaddy email',
    mx: (d) => [
      { type: 'MX', name: d, value: 'smtp.secureserver.net', priority: 0, ttl: 3600 },
      { type: 'MX', name: d, value: 'mailstore1.secureserver.net', priority: 10, ttl: 3600 },
    ],
    spf: (d) => ({ type: 'TXT', name: d, value: 'v=spf1 include:secureserver.net -all', ttl: 3600 }),
    dkim_note: 'GoDaddy’s email settings say whether your plan can sign email; if it can, the record to add is shown there.',
    dkim_host_hint: (d) => `selector._domainkey.${d}`,
  },
  other: {
    slug: 'other', name: 'Another provider',
    mx: () => [],
    // builder item 707 (review L11 #16): "v=spf1 ~all" allows nobody, so it marked all of a
    // client's real mail as suspect. Every email company has its own; the plan asks for it.
    spf: null,
    dkim_note: 'Your provider’s admin panel has the MX values and the DKIM key — the platform validates whatever you bring.',
    dkim_host_hint: (d) => `selector._domainkey.${d}`,
  },
};

/** PURE: who runs the email, read from the domain's mail servers (Nov 12 review, finding 14).
 *  null when the servers are nobody we have records for: then no sender record is offered,
 *  because a guessed one sends the client's real mail to spam. */
export function detectEmailProvider(mxHosts: string[]): EmailProviderPreset | null {
  const hosts = (mxHosts || []).map((h) => String(h || '').toLowerCase().replace(/\.$/, ''));
  const any = (re: RegExp) => hosts.some((h) => re.test(h));
  if (any(/(^|\.)google(mail)?\.com$/)) return EMAIL_PROVIDERS.google_workspace;
  if (any(/\.mail\.protection\.outlook\.com$|(^|\.)outlook\.com$/)) return EMAIL_PROVIDERS.microsoft365;
  if (any(/(^|\.)zoho(mail)?\.(com|eu|in|com\.au)$/)) return EMAIL_PROVIDERS.zoho;
  if (any(/(^|\.)secureserver\.net$/)) return EMAIL_PROVIDERS.godaddy;
  return null;
}

/** PURE: what the domain's email looks like from outside, read on the BARE name (finding 15:
 *  mail never lives on "www."). The sender record is the TXT at the bare name that starts
 *  v=spf1; the record for fakes is the TXT at _dmarc.<bare> that starts v=DMARC1. */
export function emailFacts(records: DnsRecord[], bare: string): { hasMail: boolean; mxHost: string | null; provider: EmailProviderPreset | null; hasSpf: boolean; hasDmarc: boolean } {
  const at = (r: DnsRecord, name: string) => String(r.name || '').toLowerCase().replace(/\.$/, '') === name;
  const b = String(bare || '').toLowerCase();
  const mx = (records || []).filter((r) => r.type === 'MX' && at(r, b)).sort((x, y) => (x.priority ?? 0) - (y.priority ?? 0));
  return {
    hasMail: mx.length > 0,
    mxHost: mx.length ? String(mx[0].value).toLowerCase().replace(/\.$/, '') : null,
    provider: detectEmailProvider(mx.map((r) => r.value)),
    hasSpf: (records || []).some((r) => r.type === 'TXT' && at(r, b) && /^v=spf1\b/i.test(String(r.value))),
    hasDmarc: (records || []).some((r) => r.type === 'TXT' && at(r, `_dmarc.${b}`) && /^v=DMARC1\b/i.test(String(r.value))),
  };
}

// Builder item 707 (review L11 #7): no report address. "rua=mailto:postmaster@" asked Google, Yahoo
// and Microsoft to email daily machine reports, as zip files, to the client's own inbox.
export const dmarcRecord = (d: string): DnsRecord => ({ type: 'TXT', name: `_dmarc.${d}`, value: 'v=DMARC1; p=none', ttl: 3600 });
const dmarc = dmarcRecord;

/** A full guided email setup for one provider — MX + SPF + DMARC prepared and
 *  validated; DKIM named honestly. Same plan machinery, same approval law. */
export function planEmailSetup(domain: string, providerSlug: string): InfraPlan {
  const p = (Object.prototype.hasOwnProperty.call(EMAIL_PROVIDERS, providerSlug) && EMAIL_PROVIDERS[providerSlug]) || EMAIL_PROVIDERS.other;
  const mxRecords = p.mx(domain);
  const authRecords = [...(p.spf ? [p.spf(domain)] : []), dmarc(domain)];
  for (const r of [...mxRecords, ...authRecords]) {
    const v = validateRecord(r);
    if (!v.ok) throw new Error(`preset invalid: ${v.problem}`);
  }
  const steps: PlanStep[] = [];
  // builder item 525: forwarding starts with the address mail should arrive at, at the forwarding service
  if (p.forwarding) steps.push({
    what: `Sign up free at ${p.name} (${p.forwarding.site}) with ${domain}, and give it the address the mail should arrive at`,
    why: 'Mail to any address at the domain then arrives in the inbox the business already uses. No new mailbox to pay for or check.',
    automated: false, done: false,
  });
  if (mxRecords.length) steps.push({
    what: `Point the domain's mail at ${p.name}`, why: 'MX records tell the internet where email for your domain should be delivered.',
    automated: false, records: mxRecords, explain: mxRecords.map(explainRecord), done: false,
  });
  // builder item 707: a company we keep no records for gives its own; we never guess one
  if (!p.spf) steps.push({
    what: 'Ask the company that runs your email for its mail server and sender records, and add them',
    why: 'Every email company has its own. We don’t guess: the wrong sender record sends your real mail to spam.',
    automated: false, done: false,
  });
  steps.push({
    what: p.spf ? 'Add the SPF and DMARC records' : 'Add the record that tells inboxes what to do with fakes',
    why: p.spf ? 'They make email from your domain provably yours — inboxes junk unprotected senders.' : 'Big inboxes like Gmail look for it. Set this way, it blocks nothing and sends you no reports.',
    automated: false, records: authRecords, explain: authRecords.map(explainRecord), done: false,
  });
  if (!p.forwarding) steps.push({
    what: `Enable DKIM in ${p.name} and add the key it gives you (${p.dkim_host_hint(domain)})`,
    why: p.dkim_note + ' The platform never invents signing keys.',
    automated: false, done: false,
  });
  steps.push({
    what: 'The platform re-checks MX, SPF, and DMARC and confirms deliverability posture',
    why: 'The email-authentication observer verifies the records answer; mailbox health stays watched from then on.',
    automated: true, done: false,
  });
  return {
    kind: 'email_setup',
    title: p.forwarding ? `Email to ${domain}, forwarded to an address the business already has` : `Business email on ${domain} via ${p.name}`,
    summary: `Everything email needs on the DNS side, prepared and validated. The platform guides and verifies; ${p.name} remains YOUR provider — the platform is not an email service and holds no mail.`,
    steps,
    risk: mxRecords.length ? 'Medium if mail already flows on this domain — changing MX moves delivery. If email already works, skip the MX step and keep only SPF/DKIM/DMARC.' : 'Low — authentication records only.',
    reversible: true,
    rollback_note: 'Remove or restore the previous MX/TXT records (kept in this plan’s zone snapshot); delivery returns exactly as before.',
    requires_approval: true,
  };
}
