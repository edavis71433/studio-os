// ── A client's owner gets a sign-in ─────────────────────────────────────────
// Out of commerce/account.ts, which every server loads to send an email. Only an invitation needs this, so it loads when
// one is pressed (account.ts attachOwnerLogin asks for it).
import { savedAfterAll, svc } from '../lib/db.ts';
import { TENANT_ID } from '../../_shared/auth.ts';
import { fetchT } from '../../_shared/fetch_t.ts';
import { authHeaders, createAuthUser, deleteAuthUser, findClientByEmail, pgrstQuoted, SB_URL, validEmail } from './account.ts';

/** Sales item 587: the sign-in this email has, when it belongs to nobody: what an invitation that stopped
 *  halfway leaves behind. 'taken' when anybody uses it: a client or their contact, platform staff, somebody on
 *  a studio's team or on a site. Nor one whose email was never confirmed, since whoever made that one may not
 *  be who reads the mail. 'unread' when any of it couldn't be asked: never "nobody's". Its contact comes along
 *  when no client has that, once it is old enough that the press that made it has surely ended. */
async function strandedSignIn(email: string): Promise<{ id: string; contactId: string | null } | 'taken' | 'unread'> {
  const ask = async (path: string): Promise<Array<Record<string, unknown>> | null> => { const r = await svc(path).catch(() => null); return r?.ok && Array.isArray(r.json) ? r.json : null; };
  let list: unknown = null;
  try {
    const r = await fetchT(`${SB_URL}/auth/v1/admin/users?page=1&per_page=50&filter=${encodeURIComponent(email)}`, { headers: authHeaders });
    const j = await r.json().catch(() => null);
    list = r.ok ? (Array.isArray(j) ? j : j?.users) : null;
  } catch { /* unread */ }
  if (!Array.isArray(list)) return 'unread';
  const user = list.find((u) => String(u?.email || '').trim().toLowerCase() === email);   // the list's filter over-matches
  const id = String(user?.id || '');
  if (!/^[0-9a-f-]{36}$/i.test(id) || !user.email_confirmed_at) return 'taken';
  // whatever its capitals, as the sign-in itself is matched to a record (my_client_ids): a record kept as Ada@… is hers too
  const any = (column: string) => email.includes('*') ? `${column}.eq.${pgrstQuoted(email)}` : `${column}.ilike.${pgrstQuoted(email.replace(/[\\%_]/g, (c) => '\\' + c))}`;
  const [staff, team, seats, clients, contacts] = await Promise.all([
    ask(`memberships?user_id=eq.${id}&select=user_id&limit=1`),
    ask(`presence_agency_members?status=eq.active&or=(user_id.eq.${id},${any('email')})&select=id&limit=1`),
    ask(`presence_site_members?status=neq.revoked&or=(user_id.eq.${id},${any('email')})&select=id&limit=1`),
    ask(`clients?or=(${any('email')},${any('contact_email')})&select=id&limit=1`),
    ask(`contacts?auth_user_id=eq.${id}&select=id,created_at&order=created_at.asc&limit=50`),
  ]);
  if (!staff || !team || !seats || !clients || !contacts) return 'unread';
  if (staff.length || team.length || seats.length || clients.length) return 'taken';
  if (!contacts.length) return { id, contactId: null };
  const theirs = await ask(`clients?contact_id=in.(${contacts.map((c) => String(c.id)).join(',')})&select=id&limit=1`);
  if (!theirs) return 'unread';
  if (theirs.length) return 'taken';
  const ended = contacts.find((c) => Date.parse(String(c.created_at || '')) < Date.now() - 3 * 60_000);
  return { id, contactId: ended ? String(ended.id) : null };
}

// Builder list item 135: a client made with no owner (a studio's "+ New site")
// gets its owner's login later, the same chain createContactAndClient builds:
// auth.users → contacts(auth_user_id) → clients.contact_id, plus the email on
// the client row. Only while the client has no owner, and only for an email
// nobody signs in with yet: an existing account is never attached to someone
// else's site (final pass S1: asked, never taken). Undoes what it made when a
// later step fails.
// Sales item 587: one answer lost on the way left the new sign-in behind, and every press after it
// said the email had an account. A step that didn't surely happen is now a failure like any other:
// what this press made is taken back, and what can't be taken back for sure stays whole for the next
// press, which takes over a sign-in that belongs to nobody (strandedSignIn).
export type AttachOwnerError = 'account_exists' | 'has_owner' | 'auth_failed' | 'contact_failed';
export async function attachOwnerLogin(clientId: string, email: string, name: string): Promise<{ ok: true; contactId: string } | { ok: false; error: AttachOwnerError }> {
  const want = String(email || '').trim().toLowerCase();
  if (!validEmail(want)) return { ok: false, error: 'auth_failed' };
  const theirs = await findClientByEmail(want).catch(() => undefined);
  if (theirs === undefined) return { ok: false, error: 'auth_failed' };   // not read isn't "nobody" (sales item 471)
  if (theirs) return { ok: false, error: 'account_exists' };
  const auth = await createAuthUser(want, crypto.randomUUID() + 'Aa1!');
  const made = 'id' in auth;
  if (!made && auth.error !== 'account_exists') return { ok: false, error: 'auth_failed' };
  const left = made ? null : await strandedSignIn(want);
  if (left === 'taken') return { ok: false, error: 'account_exists' };
  if (left === 'unread') return { ok: false, error: 'auth_failed' };
  const uid = made ? auth.id : left!.id, had = left?.contactId || '', contactId = had || crypto.randomUUID();
  // the contact first, and the sign-in only once that is surely gone: a contact left behind is how the next press knows it.
  // Never a contact a client may have: their record would go with it (clients.contact_id is on delete cascade)
  const takeBack = async () => {
    if (!had && !(await svc(`contacts?id=eq.${contactId}`, { method: 'DELETE' }).catch(() => null))?.ok) return;
    if (!made) return;
    const others = await svc(`contacts?auth_user_id=eq.${uid}&select=id&limit=1`).catch(() => null);   // another press has taken it over meanwhile
    if (others?.ok && Array.isArray(others.json) && !others.json.length) await deleteAuthUser(uid);
  };
  if (!had) {
    const contactIns = await svc('contacts', {
      method: 'POST', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ id: contactId, name: (String(name || '').trim() || want.split('@')[0]).slice(0, 120), email: want, auth_user_id: uid, stage: 'active', tenant_id: TENANT_ID }),
    }).catch(() => null);
    if (!contactIns?.ok || !contactIns.json?.[0]?.id) { await takeBack(); return { ok: false, error: 'contact_failed' }; }
  }
  // still ownerless at the moment of writing, so two invitations at once can't both land
  const w = await svc(`clients?id=eq.${clientId}&email=is.null&contact_id=is.null&select=id`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ email: want, contact_email: want, contact_id: contactId }),
  }).catch(() => null);
  if (!w?.ok || !Array.isArray(w.json) || !w.json.length) {
    const refused = !!w && (w.ok || w.status === 409);   // nothing was written, for sure
    const saved = refused ? false : await savedAfterAll(w || {}, `clients?id=eq.${clientId}&contact_id=eq.${contactId}&select=id`);
    if (saved) return { ok: true, contactId };
    if (saved === false) await takeBack();
    // 409: another client took this email meanwhile (clients_email_key)
    return { ok: false, error: w?.status === 409 ? 'account_exists' : w?.ok ? 'has_owner' : 'contact_failed' };
  }
  return { ok: true, contactId };
}
