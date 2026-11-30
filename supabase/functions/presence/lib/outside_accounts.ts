// ── The outside accounts Studio OS depends on (builder list item 398) ──────────
// The settings that keep Studio OS safe live in other companies' dashboards: new sign-ups
// off and confirm email on at Supabase, the leaked-password check, two-step sign-in on
// every account. None of them is in the code, so a rebuild wouldn't bring them back and a
// switch flipped by mistake would go unnoticed. The Health page lists them here, with
// where to look, and the platform's owner ticks each account once a quarter after looking.
// The ticks are kept in platform_account_checks (migration 0267); this list is the card.

export interface OutsideAccount { key: string; name: string; why: string; checks: string[]; where: string }

export const OUTSIDE_ACCOUNTS: OutsideAccount[] = [
  {
    key: 'supabase', name: 'Supabase', why: 'The database, sign-in and the server.',
    checks: [
      'New sign-ups are off: Authentication, Sign In / Providers, “Allow new users to sign up” is off.',
      'Email: “Confirm email” is on, and “Allow unverified email sign-ins” is off.',
      'The leaked-password check is on: Authentication, Attack Protection.',
      'Two-step sign-in is on for your own Supabase account.',
    ],
    where: 'https://supabase.com/dashboard/project/qksstlqzbhesadrrofgn/auth/providers',
  },
  {
    key: 'github', name: 'GitHub', why: 'The code and every release.',
    checks: [
      'Two-step sign-in is on for your account.',
      'Secret scanning, push protection and Dependabot alerts are on: the repository’s Settings, Advanced Security.',
      'The main branch is protected, with “Do not allow bypassing the above settings” ticked.',
    ],
    where: 'https://github.com/edavis71433/studio-os/settings/security_analysis',
  },
  {
    key: 'netlify', name: 'Netlify', why: 'Hosting for the app and every client’s site.',
    checks: [
      'Two-step sign-in is on for your account.',
      'Only the app’s own site is linked to the code. An old second copy is unlinked or deleted.',
      'Credits: auto recharge is set the way you want it, so client sites never pause.',
    ],
    where: 'https://app.netlify.com/user/settings',
  },
  {
    key: 'stripe', name: 'Stripe', why: 'Every payment.',
    checks: [
      'Two-step sign-in is on for your account.',
      'Studio OS holds the limited key: the Stripe key card on this page says so.',
    ],
    where: 'https://dashboard.stripe.com/settings/user',
  },
  {
    key: 'resend', name: 'Resend', why: 'Every email Studio OS sends.',
    checks: [
      'Two-step sign-in is on for your account.',
      'The sending domain shows as verified.',
    ],
    where: 'https://resend.com/settings',
  },
];

/** A tick older than this is due again: a quarter, with a few days' grace. */
export const CHECK_EVERY_DAYS = 92;

export interface AccountCheck { account: string; checked_at: string; checked_by: string }
export interface AccountLine extends OutsideAccount { checked_at: string | null; checked_by: string | null; due: boolean }

/** The card's lines: every account on the list with its last tick, due when it was never
 *  ticked or the tick is over a quarter old. A stored tick for an account that left the
 *  list is dropped. Pure. */
export function accountLines(ticks: AccountCheck[], nowMs: number): AccountLine[] {
  const by = new Map(ticks.filter((t) => t && typeof t.account === 'string').map((t) => [t.account, t]));
  return OUTSIDE_ACCOUNTS.map((a) => {
    const t = by.get(a.key);
    const at = t && !Number.isNaN(Date.parse(t.checked_at)) ? t.checked_at : null;
    const due = !at || nowMs - Date.parse(at) > CHECK_EVERY_DAYS * 86_400_000;
    return { ...a, checked_at: at, checked_by: at ? (t!.checked_by || null) : null, due };
  });
}

export const isAccountKey = (k: unknown): k is string => typeof k === 'string' && OUTSIDE_ACCOUNTS.some((a) => a.key === k);

// ── Builder item 548: "If I can't work" ─────────────────────────────────────────────────
// Whole-product check of Nov 29 2026: every account Studio OS runs on is in one person's name,
// with no second key. Health's "If I can't work" part lists each one, what stops without it, and
// in the owner's own words the second person who can get in and where the recovery codes are kept.
// Never the codes themselves: a line that looks like one is refused (looksLikeCode). Kept in
// platform_account_backups (migration 0357), the server's key only.
export interface BackupAccount { key: string; name: string; runs: string; where: string }
export const BACKUP_ACCOUNTS: BackupAccount[] = [
  ...OUTSIDE_ACCOUNTS.map((a) => ({ key: a.key, name: a.name, runs: a.why, where: a.where })),
  { key: 'domain', name: 'The studio’s domain company', runs: 'The studio’s own address, its email records and the app’s address.', where: '' },
  { key: 'google', name: 'Google', runs: 'Search Console, the Business Profile, and the studio’s mail if it is at Google.', where: 'https://myaccount.google.com/security' },
  { key: 'anthropic', name: 'Anthropic', runs: 'Writing help, the help box and photo descriptions.', where: 'https://console.anthropic.com/settings/members' },
  { key: 'cloudflare', name: 'Cloudflare', runs: 'The bot check on the free tools’ forms.', where: 'https://dash.cloudflare.com/profile' },
  { key: 'passwords', name: 'The password manager', runs: 'Every other sign-in, and where the recovery codes live.', where: '' },
];
export const isBackupKey = (k: unknown): k is string => typeof k === 'string' && BACKUP_ACCOUNTS.some((a) => a.key === k);
/** The longest line kept for each of the two answers. */
export const BACKUP_TEXT_MAX = 200;

/** Pure: does this look like a code or a password rather than where one is kept? Six digits in a
 *  row, two groups of four digits, letter-and-digit groups joined by dashes, or one long word of
 *  letters and digits (an address or an email isn't). */
export function looksLikeCode(s: string): boolean {
  const t = String(s || '');
  if (/\d{6,}/.test(t) || /\b\d{4}\s\d{4}\b/.test(t)) return true;
  for (const m of t.matchAll(/\b[a-z0-9]{4,}(?:-[a-z0-9]{4,})+\b/gi)) if (/\d/.test(m[0])) return true;
  return t.split(/\s+/).some((w) => w.length >= 16 && /\d/.test(w) && /[a-z]/i.test(w) && !/^https?:\/\//i.test(w) && !w.includes('@'));
}

export interface BackupRow { account: string; second_person: string; codes_kept: string; updated_at: string; updated_by: string }
export interface BackupLine extends BackupAccount { second_person: string; codes_kept: string; updated_at: string | null; updated_by: string | null }
/** Pure: every account on the list with what the owner wrote for it. A row for an account that
 *  left the list is dropped. */
export function backupLines(rows: BackupRow[]): BackupLine[] {
  const by = new Map((rows || []).filter((r) => r && typeof r.account === 'string').map((r) => [r.account, r]));
  return BACKUP_ACCOUNTS.map((a) => {
    const r = by.get(a.key);
    return { ...a, second_person: r ? String(r.second_person || '') : '', codes_kept: r ? String(r.codes_kept || '') : '', updated_at: r ? r.updated_at || null : null, updated_by: r ? r.updated_by || null : null };
  });
}
