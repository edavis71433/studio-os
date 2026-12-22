// ── The mailing address at the foot of marketing email (builder item 531) ────────────
// The US law on commercial email asks each one for a valid physical postal address: a street
// address or a registered box (what counts as valid is the lawyer's call). The platform's own
// line was a town, a business that travels kept no street address, and nothing stopped Send an
// update without one. Now an email in a business's name that people can unsubscribe from ends
// with a full address, found in this order:
//   1. the business's own mailing address (Settings, Studio profile: presence_settings.mailing_address, 0333);
//   2. its Business details address, when it is a full one (street or box, town, state and ZIP);
//   3. the studio that looks after it, the same two ways: its own mailing address, else its full
//      Business details address ("Sent through <studio> · <address>");
//   4. the platform's own (PLATFORM_POSTAL_ADDRESS, _shared/postal.ts), once it is set.
// Send an update refuses to go without one (routes/broadcasts.ts). Kept a minute per site, so an
// update to 300 people reads it once ("none" ten seconds).
import { svc } from './db.ts';
import { platformPostalAddress } from '../../_shared/postal.ts';

export type MailingFrom = 'own' | 'business' | 'studio' | 'platform' | 'none';
/** `line` is the address on one line; `via` names whose it is when it isn't the business's own. */
export interface Mailing { line: string; from: MailingFrom; via: string }

/** A typed mailing address made safe for one line: no line breaks or controls, single spaces, at most 200 characters. Pure. */
export function cleanMailing(v: unknown): string {
  return String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ', ').replace(/\s*,\s*(,\s*)+/g, ', ').replace(/\s+/g, ' ').replace(/^[,\s]+|[,\s]+$/g, '').slice(0, 200);
}

/** Does a typed mailing address look like a full one: a street or box number and a ZIP, so a town
 *  alone ("Burbank, CA") can't pass? The lawyer says what counts as valid; this only catches the
 *  obvious gap. Pure. */
export function mailingLooksFull(line: string): boolean {
  const s = cleanMailing(line);
  return s.length >= 10 && /\d/.test(s.replace(/\b\d{5}(?:-\d{4})?\b\s*$/, '')) && /\b\d{5}(?:-\d{4})?\b/.test(s);
}

/** A Business details address on one line, only when it is a full postal address: a street or a
 *  box, the town, the state and the ZIP. A town alone ("Burbank, CA") is not one. Pure. */
export function fullPostal(loc: { address_line1?: unknown; address_line2?: unknown; city?: unknown; region?: unknown; postal_code?: unknown } | null | undefined): string {
  const t = (x: unknown) => String(x ?? '').replace(/\s+/g, ' ').trim();
  const line1 = t(loc?.address_line1), line2 = t(loc?.address_line2), city = t(loc?.city), region = t(loc?.region), zip = t(loc?.postal_code);
  if (!line1 || !city || !region || !zip) return '';
  return cleanMailing([line1, line2, city, `${region} ${zip}`].filter(Boolean).join(', '));
}

const KEEP_MS = 60_000, KEEP_NONE_MS = 10_000;   // a found address a minute; "none" only ten seconds, so one saved a moment ago counts soon
const kept = new Map<string, { at: number; m: Mailing }>();
/** Tests: forget what was kept. */
export function forgetMailing(): void { kept.clear(); }

/** One site's own address: its mailing address, else its full Business details address, and its
 *  name. Null when a read failed (never "none" by mistake). */
async function ownOf(siteId: string): Promise<{ own: string; business: string; name: string } | null> {
  const [s, l, i] = await Promise.all([
    svc(`presence_settings?site_id=eq.${siteId}&select=mailing_address&limit=1`),
    svc(`presence_locations?site_id=eq.${siteId}&select=address_line1,address_line2,city,region,postal_code&limit=1`),
    svc(`presence_identity?site_id=eq.${siteId}&select=business_name&limit=1`),
  ]);
  // before APPLY-0333 there is no mailing_address column: that read answers 400, which means "none yet"
  const settingsOk = s.ok || (s.status === 400 && /mailing_address/.test(String((s as { text?: unknown }).text ?? '')));
  if (!settingsOk || !l.ok) return null;
  const row = (x: { json?: unknown }) => (Array.isArray(x.json) ? (x.json[0] || null) : null) as Record<string, unknown> | null;
  const own = s.ok ? cleanMailing(row(s)?.mailing_address) : '';
  return { own: own && mailingLooksFull(own) ? own : '', business: fullPostal(row(l)), name: String(row(i)?.business_name || '').replace(/\s+/g, ' ').trim() };
}

/** The address at the foot of this business's marketing email, and whose it is. Null when it
 *  couldn't be read (Send an update then says so and waits). Builder item 905: `askAgain` doesn't take
 *  a kept "none" for an answer, so an address saved a moment ago counts at once. */
export async function mailingAddressOf(siteId: string | null | undefined, opts: { askAgain?: boolean } = {}): Promise<Mailing | null> {
  const id = String(siteId || '').toLowerCase();
  const platform = (): Mailing => {
    const p = platformPostalAddress();
    return p ? { line: p, from: 'platform', via: '' } : { line: '', from: 'none', via: '' };
  };
  if (!/^[0-9a-f-]{36}$/.test(id)) return platform();
  const k = kept.get(id);
  if (k && (k.m.line || !opts.askAgain) && Date.now() - k.at < (k.m.line ? KEEP_MS : KEEP_NONE_MS)) return k.m;
  try {
    const me = await ownOf(id);
    if (!me) return null;
    let m: Mailing | null = me.own ? { line: me.own, from: 'own', via: '' } : me.business ? { line: me.business, from: 'business', via: '' } : null;
    if (!m) {
      const { studioSiteFor } = await import('./client_reach.ts');
      const studio = await studioSiteFor(id);
      const st = studio ? await ownOf(studio) : null;
      if (studio && !st) return null;   // the studio's couldn't be read: unsure, not none
      const line = st ? (st.own || st.business) : '';
      m = line ? { line, from: 'studio', via: st!.name } : platform();
    }
    kept.set(id, { at: Date.now(), m });
    return m;
  } catch { return null; }
}

/** The words Send an update says when there is no address to put at the foot. Builder item 929: they name the box, not
 *  the part of Settings it is in: a studio reads "Studio profile" there, an owner "Business profile". Pure. */
export const NO_MAILING_WORDS = 'Add a mailing address first. The law asks every update to carry one at its foot: a street address or a P.O. box. It goes in Settings, under “Mailing address for emails”.';
