// ── Who an email is from, and where its replies go (builder item 533) ──────────
// Every client site's email went out from the studio's own address, with one reputation and one
// monthly allowance, so one client who imports a bad list could hurt delivery for every client,
// sign-in codes and Eric's own invoices included. This is the first step:
//   • a client business's mail is in its own name (commerce/account.ts fromFor, sales item 78),
//     from a sending address kept for clients' websites when one is set up (CLIENT_EMAIL_FROM,
//     on a domain of the studio's own with its own signing), else from the studio's address;
//     the studio stays the sender of record either way: the address is always the studio's;
//   • its replies go to the business (its Inbox, or its own address), and to the platform's
//     mailbox only when the business has no address at all (commerce/account.ts replyToForSend);
//   • every email is counted by whose it is (lib/email_count.ts), so Health shows the month
//     against the plan.
// The separate address is only used once the email service says its domain is verified, read
// from the service's domain list (routes/email_sending.ts, kept ten minutes): setting it early
// can never stop an email. Nothing here changes anything at the email service.
// docs/presence/CLIENT-SENDING.md is the path from here to a client's own sending domain.
import { svc } from './db.ts';
import { parseAddress } from './inbound_email.ts';

/** platform: the product's own mail · studio: a studio's own business mail (its proposals,
 *  invoices, reports) · client: mail in the name of a business a studio looks after. */
export type SenderKind = 'platform' | 'studio' | 'client';

/** The address kept for clients' websites (CLIENT_EMAIL_FROM), or '' when none is set. Pure on the environment. */
export function clientFromAddress(): string {
  return parseAddress(Deno.env.get('CLIENT_EMAIL_FROM') || '').email;
}

const KEEP_MS = 10 * 60_000;
const kept = new Map<string, { at: number; client: boolean }>();
/** Tests: forget what was kept. */
export function forgetClientSites(): void { kept.clear(); }

/** Is this site a business that a studio looks after (on a studio's list of sites, or the customer
 *  side of an active service link)? A studio's own site never is. False when it can't be read:
 *  its mail then keeps the studio's address, which always works. Kept ten minutes. */
export async function isClientSite(siteId: string | null | undefined): Promise<boolean> {
  const id = String(siteId || '').toLowerCase();
  if (!/^[0-9a-f-]{36}$/.test(id)) return false;
  const k = kept.get(id);
  if (k && Date.now() - k.at < KEEP_MS) return k.client;
  try {
    const [link, listed] = await Promise.all([
      svc(`presence_service_links?customer_site_id=eq.${id}&status=eq.active&select=id&limit=1`),
      svc(`presence_agency_clients?site_id=eq.${id}&status=eq.active&select=site_id&limit=1`),
    ]);
    if (!link.ok || !listed.ok) return false;   // unsure: not kept, asked again next time
    const client = (Array.isArray(link.json) && link.json.length > 0) || (Array.isArray(listed.json) && listed.json.length > 0);
    kept.set(id, { at: Date.now(), client });
    return client;
  } catch { return false; }
}

/** Whose mail this is. `asBusiness` mail with a business's brand is the studio's or a client's; the rest is the platform's. */
export async function senderKind(brandSiteId: string | null | undefined, asBusiness: boolean): Promise<SenderKind> {
  if (!asBusiness || !brandSiteId) return 'platform';
  return (await isClientSite(brandSiteId)) ? 'client' : 'studio';
}

/** The address a send goes out from: a client's mail uses the clients' address once its domain is
 *  verified at the email service, every other mail the studio's (EMAIL_FROM's). `state` says why. */
export async function sendingAddressFor(kind: SenderKind, studioAddress: string): Promise<{ address: string; state: 'studio' | 'client' | 'client_not_verified' | 'client_unknown' }> {
  const own = clientFromAddress();
  if (kind !== 'client' || !own) return { address: studioAddress, state: 'studio' };
  const { providerDomains, domainState } = await import('../routes/email_sending.ts');
  const st = domainState(own.slice(own.lastIndexOf('@') + 1), await providerDomains());
  if (st === 'verified') return { address: own, state: 'client' };
  return { address: studioAddress, state: st === 'not_verified' ? 'client_not_verified' : 'client_unknown' };
}
