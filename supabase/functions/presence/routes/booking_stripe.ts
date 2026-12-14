// ── /bookings/stripe: the business's own Stripe, for deposits (builder list item 312) ──
// The Bookings view's "Deposits" card. A business connects a Stripe account of its own
// (commerce/deposits.ts startConnect: Stripe makes it and shows its own pages for the
// business's details), and comes back to Bookings, where the card reads the account again.
// Connecting and disconnecting are the owner's (or their studio's, sitting with them): the
// money goes to that account, so a seat on the business can't change it. Reading where
// deposits stand is open to anyone who sees Bookings. Never shows the account's id.
import { json } from '../../_shared/http.ts';
import { appBase } from '../../_shared/app_url.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
import { depositsState, accountView, startConnect, syncAccount, disconnect, accountRow } from '../commerce/deposits.ts';

/** The owner, their studio scoped in, or platform staff: never a seat on the business. */
const mayConnect = (p: Principal) => !p.member;
const notYours = (cors: Record<string, string>) => json({ error: 'forbidden', message: 'Only the business’s owner can connect or disconnect its Stripe account. Their studio can do it with them.' }, 403, cors);
const view = async (siteId: string) => accountView(await depositsState(siteId));

/** GET /bookings/stripe: where deposits stand. */
export async function handleStripeGet(site: SiteRow, cors: Record<string, string>): Promise<Response> {
  return json({ data: await view(site.id) }, 200, cors);
}

/** POST /bookings/stripe/connect: the address of Stripe's own pages for this business (a new
 *  account the first time; the same one after, to finish its details). Stripe sends them back to
 *  Bookings: `stripe=back` when done, `stripe=again` when the address ran out. A studio comes
 *  back inside the client it was in. */
export async function handleStripeConnect(site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  if (!mayConnect(principal)) return notYours(cors);
  const back = `${appBase()}/presence.html?${principal.scope ? `client=${encodeURIComponent(site.id)}&` : ''}stripe=`;
  const r = await startConnect(site.id, String(principal.email || principal.userId || 'owner'), { returnUrl: `${back}back#bookings`, refreshUrl: `${back}again#bookings` });
  return r.ok ? json({ data: { url: r.url } }, 200, cors) : json({ error: r.error, message: r.message }, r.status, cors);
}

/** POST /bookings/stripe/refresh: read the account from Stripe again (the owner is back from
 *  Stripe's pages, or wants to see whether Stripe has finished checking their details). */
export async function handleStripeRefresh(site: SiteRow, cors: Record<string, string>): Promise<Response> {
  const row = await accountRow(site.id);
  if (row && typeof row === 'object' && !row.disconnected_at) await syncAccount(row.account_id);   // sales item 344: 'failed' is a string too
  return json({ data: await view(site.id) }, 200, cors);
}

/** POST /bookings/stripe/disconnect: stop taking deposits with this account. The Stripe account
 *  stays the business's own, untouched; deposits already paid stay paid. */
export async function handleStripeDisconnect(site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  if (!mayConnect(principal)) return notYours(cors);
  if (!(await disconnect(site.id))) return json({ error: 'write_failed', message: 'That didn’t save. Please try again.' }, 502, cors);
  return json({ data: await view(site.id) }, 200, cors);
}
