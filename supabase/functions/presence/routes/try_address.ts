import { suppressionDetail } from '../../_shared/email_infra.ts';
import { forgetBounces } from '../lib/bounces.ts';
import { svc } from '../lib/db.ts';
import { rateAllow } from '../lib/ratelimit.ts';

/** Builder item 1380, POST /sales/contacts/:id/try-address: email goes to this person's address again after it bounced.
 *  A person at the studio presses it, twice a day at most for one address; a spam report and an unsubscribe stay. */
export async function handleTryAddress(site: { id: string }, contactId: string, cors: Record<string, string>): Promise<Response> {
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
  const failed = () => reply({ error: 'not_saved', message: 'That didn’t go through. Try again in a moment.' }, 502);
  const r = await svc(`presence_contacts?id=eq.${contactId}&site_id=eq.${site.id}&deleted_at=is.null&select=email&limit=1`);
  if (!r.ok) return failed();
  const email = String((Array.isArray(r.json) && r.json[0]?.email) || '').trim().toLowerCase();
  if (!email) return reply({ error: 'not_found', message: 'There is no email address on this person’s record.' }, 404);
  const now = await suppressionDetail(email, site.id);
  if (now && now.reason !== 'bounce') return reply({ error: 'stopped', message: now.reason === 'complaint' ? 'They marked an email as spam, so this address stays stopped.' : 'They unsubscribed, so only they can start these emails again.' }, 409);
  if (!(await rateAllow(`try-address:${site.id}:${email}`, 2, 86_400, site.id))) return reply({ error: 'too_many', message: 'You tried this address twice today already. Try again tomorrow, or use another address.' }, 429);
  if (!(await forgetBounces(email, 'all'))) return failed();
  return reply({ data: { message: 'Emails go to this address again. If the next one comes back, we’ll tell you.' } });
}
