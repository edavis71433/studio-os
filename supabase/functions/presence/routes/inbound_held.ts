// ═══ "Didn't land" (sales item 202, Dec 2026) ════════════════════════════════
//   GET  /inbox/held                     the site's emails that didn't land, last 30 days: who, the
//                                        subject, why, the first lines, and a best guess at who it is
//   GET  /inbox/held/people?q=           who it could be: a contact on this site, or a customer of
//                                        this studio, by name or address (8 at most)
//   POST /inbox/held/:id/let-in          { kind: 'contact' | 'client', id } "This is [name], let it in":
//                                        adds the address to that person (unless it's theirs already)
//                                        and lands the email where it would have gone
//   POST /inbox/held/:id/dismiss         "Not someone I know" (sales item 357): it leaves the list and the count
// Studio side, on the site in hand: inside a client it is that client's own mail. Designers and
// reviewers never reach these (index.ts refuses routes their roles don't list); a seat's let-in is
// the Inbox's reply's need (lib/site_roles.ts, 'edit').
import { json } from '../../_shared/http.ts';
import { bareLetters, letterPattern } from '../../_shared/letters.ts';   // sales item 413
import { svc } from '../lib/db.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
import { UUID_RE } from '../lib/uuid.ts';
import { HELD_DAYS, HELD_LIST_MAX, heldRow, guessPerson, listHeld, type HeldPerson } from '../lib/inbound_held.ts';

const rows = (r: { ok?: boolean; json?: unknown } | null) => (r && r.ok && Array.isArray(r.json) ? r.json as any[] : []);
const low = (s: unknown) => String(s ?? '').trim().toLowerCase();
const clean = (s: unknown, max = 80) => String(s ?? '').replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, max);
// PostgREST in.() / ilike values: quoted, with quotes and backslashes taken out (never filter grammar)
const q = (v: string) => `"${String(v).replace(/["\\]/g, '')}"`;

/** This studio's customers (active links from this site), as people the email could be from. */
async function customersOf(siteId: string): Promise<HeldPerson[]> {
  const links = rows(await svc(`presence_service_links?agency_site_id=eq.${siteId}&status=eq.active&select=customer_client_id&limit=500`).catch(() => null));
  const ids = [...new Set(links.map((l) => String(l.customer_client_id || '')).filter((x) => UUID_RE.test(x)))];
  if (!ids.length) return [];
  return rows(await svc(`clients?id=in.(${ids.join(',')})&deleted_at=is.null&select=id,name,email,contact_email&limit=500`).catch(() => null))
    .map((c) => ({ kind: 'client' as const, id: String(c.id), name: String(c.name || '').trim(), email: String(c.contact_email || c.email || '').trim() }));
}

export async function handleHeldList(_req: Request, site: SiteRow, cors: Record<string, string>): Promise<Response> {
  const list = await listHeld(site.id);
  if (!list) return json({ error: 'read_failed', message: 'What didn’t land couldn’t load just now. Try again in a moment.' }, 502, cors);
  const held = list.slice(0, HELD_LIST_MAX).map(heldRow);
  // a best guess at who each one is: the person with that very address (a failed sender check from
  // someone known), else the only one with the sender's name. Two reads for the whole list.
  let guesses: Record<string, HeldPerson | null> = {};
  if (held.length) {
    const names = [...new Set(held.map((h) => h.name).filter((n) => n.length >= 3))].slice(0, 50);
    const emails = [...new Set(held.map((h) => low(h.email)).filter(Boolean))].slice(0, 50);
    const ors = [...names.map((n) => `name.ilike.${q(n)}`), ...emails.map((e) => `email.ilike.${q(e)}`)];
    const [contacts, customers] = await Promise.all([
      ors.length ? svc(`presence_contacts?site_id=eq.${site.id}&deleted_at=is.null&or=(${ors.join(',')})&select=id,name,email&limit=200`).then((r) => rows(r)).catch(() => [] as any[]) : Promise.resolve([] as any[]),
      customersOf(site.id),
    ]);
    const people: HeldPerson[] = [...contacts.map((c) => ({ kind: 'contact' as const, id: String(c.id), name: String(c.name || '').trim(), email: String(c.email || '').trim() })), ...customers];
    guesses = Object.fromEntries(held.map((h) => [h.id, guessPerson(people, h.email, h.name)]));
  }
  return json({ data: { held: held.map((h) => ({ ...h, guess: guesses[h.id] || null })), days: HELD_DAYS, more: list.length > HELD_LIST_MAX } }, 200, { ...cors, 'Cache-Control': 'no-store' });
}

export async function handleHeldPeople(req: Request, site: SiteRow, cors: Record<string, string>): Promise<Response> {
  const term = clean(new URL(req.url).searchParams.get('q'), 60).replace(/[(),"\\*%]/g, ' ').replace(/\s+/g, ' ').trim();
  if (term.length < 2) return json({ data: [] }, 200, cors);
  const like = q(`*${term}*`), near = encodeURIComponent(letterPattern(term)), t = bareLetters(term);   // sales item 413: José, for "jose"
  const [contacts, customers] = await Promise.all([
    svc(`presence_contacts?site_id=eq.${site.id}&deleted_at=is.null&or=(name.ilike.${like},email.ilike.${like}${near ? `,name.imatch.${near}` : ''})&select=id,name,email&order=name.asc&limit=8`).then((r) => rows(r)).catch(() => [] as any[]),
    customersOf(site.id),
  ]);
  const found: HeldPerson[] = [
    ...customers.filter((c) => bareLetters(c.name).includes(t) || bareLetters(c.email).includes(t)),
    ...contacts.map((c) => ({ kind: 'contact' as const, id: String(c.id), name: String(c.name || '').trim(), email: String(c.email || '').trim() })),
  ].slice(0, 8);
  return json({ data: found }, 200, cors);
}

/** The person a let-in names, checked to be on this site (a contact here, or a customer of this studio). */
async function personOnSite(siteId: string, b: any): Promise<HeldPerson | null> {
  const id = String(b?.id || '');
  if (!UUID_RE.test(id)) return null;
  if (b?.kind === 'contact') {
    const c = rows(await svc(`presence_contacts?id=eq.${id}&site_id=eq.${siteId}&deleted_at=is.null&select=id,name,email&limit=1`))[0];
    return c ? { kind: 'contact', id, name: String(c.name || '').trim(), email: String(c.email || '').trim() } : null;
  }
  if (b?.kind === 'client') {
    const link = rows(await svc(`presence_service_links?agency_site_id=eq.${siteId}&status=eq.active&customer_client_id=eq.${id}&select=customer_client_id&limit=1`))[0];
    if (!link) return null;
    const k = rows(await svc(`clients?id=eq.${id}&deleted_at=is.null&select=id,name,email,contact_email&limit=1`))[0];
    return k ? { kind: 'client', id, name: String(k.name || '').trim(), email: String(k.contact_email || k.email || '').trim() } : null;
  }
  return null;
}

/** Sales item 357 (review Dec 13, 03 #3): "Not someone I know". Didn't land could only let an email in, so
 *  a sales pitch to the reply address sat under the chips for 30 days. It is marked dismissed: off the list
 *  and the count; the nightly clean-up removes it at 30 days like the rest. */
export async function handleHeldDismiss(site: SiteRow, principal: Principal, heldId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(heldId)) return json({ error: 'bad_request' }, 400, cors);
  const r = await svc(`presence_inbound_held?id=eq.${heldId}&site_id=eq.${site.id}&status=eq.held&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ status: 'dismissed', let_in_at: new Date().toISOString(), let_in_by: String(principal.email || principal.userId || '').slice(0, 200) }) }).catch(() => null);
  if (r && !r.ok && /23514|status_check/.test(String((r as { text?: string }).text || JSON.stringify(r.json || '')))) return json({ error: 'needs_database_step', message: 'Clearing an email from this list needs one database step first. It’s still here.' }, 503, cors);
  if (!r || !r.ok) return json({ error: 'write_failed', message: 'That didn’t go through. It’s still here. Try again in a moment.' }, 502, cors);
  if (!rows(r).length) return json({ error: 'not_found', message: 'That email isn’t in Didn’t land any more.' }, 404, cors);
  return json({ data: { ok: true, message: 'Cleared. It won’t show here again.' } }, 200, cors);
}

export async function handleHeldLetIn(req: Request, site: SiteRow, principal: Principal, heldId: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(heldId)) return json({ error: 'bad_request' }, 400, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const held = rows(await svc(`presence_inbound_held?id=eq.${heldId}&site_id=eq.${site.id}&select=id,from_email,from_name,subject,body,reason,external_id,refs,status,created_at&limit=1`))[0];
  if (!held) return json({ error: 'not_found', message: 'That email isn’t in Didn’t land any more.' }, 404, cors);
  if (held.status !== 'held') return json({ error: 'already', message: 'That email was let in already.' }, 409, cors);
  const person = await personOnSite(site.id, b);
  if (!person) return json({ error: 'not_found', message: 'Pick someone from your contacts or customers first.' }, 422, cors);
  const email = low(held.from_email);
  const name = person.name || person.email || 'them';
  const { matchSiteIdentity, landInbound } = await import('./inbound_email.ts');
  // the address goes on the person, unless it's theirs already or someone else's. Sales item 346:
  // a check that couldn't be read stops here; it read as "nobody has this address" and put the
  // address on the person picked even when it was someone else's.
  const unchecked = () => json({ error: 'read_failed', message: 'We couldn’t check whose address that is just now. Nothing changed. Try again in a moment.' }, 502, cors);
  let match: Awaited<ReturnType<typeof matchSiteIdentity>>;
  try { match = await matchSiteIdentity(site.id, email); } catch { return unchecked(); }
  if (match && match.id !== person.id) return json({ error: 'someone_else', message: `That address is on ${match.name || 'someone else'}’s record already, so it can’t go on ${name}’s.` }, 409, cors);
  let added = false;
  if (!match) {
    const owner = { contact_id: person.kind === 'contact' ? person.id : null, client_id: person.kind === 'client' ? person.id : null };
    const by = String(principal.email || principal.userId || '').slice(0, 200);
    const ins = await svc('presence_person_emails', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ site_id: site.id, email, [person.kind === 'contact' ? 'contact_id' : 'client_id']: person.id, added_by: by }) });
    if (!ins.ok && ins.status !== 409) return json({ error: 'write_failed', message: 'That didn’t go through. Nothing changed. Try again in a moment.' }, 502, cors);
    if (ins.status === 409) {
      // sales item 357: the address is filed already. When its person is no longer here (merged away or
      // deleted) it moves to the person picked; every let-in for it used to fail, blaming a passing fault.
      // PR 707 review S9: anyone else keeps it (a customer whose link ended still owns their address).
      const held = rows(await svc(`presence_person_emails?site_id=eq.${site.id}&email=eq.${encodeURIComponent(email)}&select=contact_id,client_id&limit=1`).catch(() => null))[0];
      if (!held) return unchecked();
      let gone = false, whose = '';
      if (held.contact_id) {
        const c = await svc(`presence_contacts?id=eq.${held.contact_id}&site_id=eq.${site.id}&select=name,email,deleted_at&limit=1`).catch(() => null);
        if (!c || !c.ok) return unchecked();
        const row = rows(c)[0];
        gone = !row || !!row.deleted_at; whose = row ? String(row.name || row.email || '') : '';
      } else if (held.client_id) {
        const k = await svc(`clients?id=eq.${held.client_id}&select=name,email,deleted_at&limit=1`).catch(() => null);
        if (!k || !k.ok) return unchecked();
        const row = rows(k)[0];
        gone = !row || !!row.deleted_at; whose = row ? String(row.name || row.email || '') : '';
      } else gone = true;
      if (!gone) return json({ error: 'someone_else', message: `That address is on ${whose || 'someone else'}’s record already, so it can’t go on ${name}’s.` }, 409, cors);
      const moved = await svc(`presence_person_emails?site_id=eq.${site.id}&email=eq.${encodeURIComponent(email)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ ...owner, added_by: by }) }).catch(() => null);
      if (!moved || !moved.ok) return json({ error: 'write_failed', message: 'That didn’t go through. Nothing changed. Try again in a moment.' }, 502, cors);
    }
    added = true;
    try { match = await matchSiteIdentity(site.id, email); } catch { return unchecked(); }
    if (!match || match.id !== person.id) return json({ error: 'write_failed', message: `The address is on ${name}’s record now, but the email couldn’t be let in just yet. It’s still here. Try again in a moment.` }, 502, cors);
  }
  // land it where it would have gone, without acknowledging it to them or telling the studio (it just let it in)
  const text = String(held.body || '');
  const { splitQuotedReply } = await import('../lib/inbound_email.ts');
  const out = await landInbound({ siteId: site.id, match, from_email: email, from_name: String(held.from_name || ''), subject: String(held.subject || ''), text, said: splitQuotedReply(text).text,
    externalId: String(held.external_id || `held:${held.id}`), refs: Array.isArray(held.refs) ? held.refs.map(String) : [] }, { notify: false, ack: false });
  if (out.outcome !== 'landed' && out.outcome !== 'duplicate') return json({ error: 'write_failed', message: 'It couldn’t be let in just now. It’s still here. Try again in a moment.' }, 502, cors);
  const landed = out.outcome === 'landed' ? out.landed : null;
  await svc(`presence_inbound_held?id=eq.${heldId}&site_id=eq.${site.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ status: 'let_in', let_in_at: new Date().toISOString(), let_in_by: String(principal.email || principal.userId || '').slice(0, 200), landed: landed ? { ...landed, person } : { duplicate: true, person } }) }).catch(() => {});
  const href = landed ? (landed.project_id ? `/crm.html?project=${landed.project_id}&tab=messages` : `/inbox.html#support`) : '/inbox.html';
  return json({ data: { ok: true, added, landed, href, person: { kind: person.kind, id: person.id, name },
    message: `Let in. It’s with ${name}’s messages now${added ? `, and ${email} is on their record, so their next email lands by itself` : ''}.` } }, 200, cors);
}
