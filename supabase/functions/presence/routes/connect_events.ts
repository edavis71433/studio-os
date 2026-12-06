// ── POST /commerce/connect-event: Stripe's word about a business's own account (builder item 312) ──
// Called by the stripe-webhook function for an event from the Connect endpoint (events on the
// businesses' own Stripe accounts), secret-gated like /commerce/charge-event. The body names the
// account, the event's type and one Stripe id, nothing more: commerce/deposits.ts reads each fresh
// from Stripe on that account, so a leaked secret can't say a deposit was paid.
//   checkout.session.completed / expired       a deposit's payment page: the booking is made, or let go
//   account.updated                            the business's account: can it take payments yet
//   account.application.deauthorized          the business took the platform's access away
//   charge.refunded                            a deposit the business refunded in its own Stripe
// 200 when handled (or not ours); 502 when Stripe or the database didn't answer, so the webhook
// answers 500 and Stripe sends the event again.
import { json } from '../../_shared/http.ts';
import { timingSafeEqual } from '../../_shared/hmac.ts';

export async function handleConnectEvent(req: Request, secret: string, cors: Record<string, string>): Promise<Response> {
  if (!secret || !timingSafeEqual(req.headers.get('x-commerce-secret') || '', secret)) return json({ error: 'forbidden' }, 403, cors);
  let b: { account?: unknown; type?: unknown; session?: unknown; charge?: unknown } | null = null;
  try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const { connectedIdOk } = await import('../commerce/stripe.ts');
  const D = await import('../commerce/deposits.ts');
  const account = String(b?.account || ''), type = String(b?.type || '');
  if (!connectedIdOk(account)) return json({ error: 'bad_request' }, 400, cors);
  let done = true;
  if (type.startsWith('checkout.session.')) done = await D.noteSession(account, String(b?.session || ''));
  else if (type === 'account.updated') done = await D.syncAccount(account);
  else if (type === 'account.application.deauthorized') done = await D.syncAccount(account, { gone: true });
  else if (type === 'charge.refunded') done = await D.noteOwnRefund(account, String(b?.charge || ''));
  return json(done ? { data: { ok: true } } : { error: 'try_again' }, done ? 200 : 502, cors);
}
