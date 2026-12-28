// ── The person who wrote in becomes a contact before the studio emails them ──
// The Inbox's inbound address lands mail only from people on file, so a reply
// from a stranger is dropped. A hand-written reply (routes/commercial.ts) has
// always made the writer a contact first; since sales item 142 (Nov 22 2026
// review) the automatic acknowledgement and the two follow-ups do the same, and
// go out with the Inbox as their reply address, so an answer to any of them lands
// on the enquiry and stops the series. Idempotent and best-effort: a contact that
// exists is left alone, and a failed write never stops the email.
import { svc } from './db.ts';
import { normEmail, emailMatch, isUniqueViolation } from './contact_email.ts';

export async function ensureLeadContact(siteId: string, emailIn: string, name: string, phone: string): Promise<void> {
  // item 110 (K1): kept lower-cased and matched whatever the capitals, the way the database's
  // one-contact-per-email rule matches — Jane@Example.com used to block every later add of her
  const email = normEmail(emailIn);
  if (!email) return;
  const hit = await svc(`presence_contacts?site_id=eq.${siteId}&${emailMatch(email)}&deleted_at=is.null&select=id&limit=1`);
  if (Array.isArray(hit.json) && hit.json.length) return;
  await svc('presence_contacts', { method: 'POST', headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ site_id: siteId, name: name || '', email, phone: phone || '' }) }).catch(() => {});
}

/** Builder 832: a phone's digits for matching. Phones often fill in the +1, so an 11-digit number whose first
 *  digit is 1 is the same number without it; nothing else is set aside. */
export const phoneKey = (phone: string): string => { const d = String(phone || '').replace(/\D/g, ''); return d.length === 11 && d[0] === '1' ? d.slice(1) : d; };

/** Builder 832: a visitor who leaves only a phone number becomes a contact too (people were made by email alone).
 *  Found again by all the phone's digits and their name; another name on the same number is another person, so a
 *  household's shared phone never joins two people. Best-effort: the id, or null when nothing could be read or made. */
export async function ensurePhoneContact(siteId: string, phone: string, name: string, id?: string): Promise<string | null> {
  const found = await findPhoneContact(siteId, phone, name);
  return found === 'none' ? await addPhoneContact(siteId, phone, name, id) : found;
}
/** The looking half (builder item 765: a booking looks while it reads the rest): the id, 'none' when nobody
 *  matches, or null when it couldn't be read or the number is too short to go by, and then nobody is made. */
export async function findPhoneContact(siteId: string, phone: string, name: string): Promise<string | 'none' | null> {
  const digits = phoneKey(phone);
  if (digits.length < 7) return null;
  const nm = String(name || '').trim();
  const r = await svc(`presence_contacts?site_id=eq.${siteId}&phone=ilike.*${digits.slice(-4)}*&deleted_at=is.null&select=id,name,phone&limit=50`).catch(() => null);
  if (!r || !r.ok) return null;
  const same = (Array.isArray(r.json) ? r.json : []).find((c: any) => phoneKey(String(c.phone || '')) === digits && String(c.name || '').trim().toLowerCase() === nm.toLowerCase());
  return same ? String(same.id) : 'none';
}
/** The making half, once findPhoneContact said 'none'. Builder item 1299: with `id`, one made for a message under its own
 *  number, two at the same moment make one person. */
export async function addPhoneContact(siteId: string, phone: string, name: string, id?: string): Promise<string | null> {
  const nm = String(name || '').trim();
  const ins = await svc('presence_contacts', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ ...(id ? { id } : {}), site_id: siteId, name: nm, email: '', phone: String(phone).trim() }) }).catch(() => null);
  if (id && ins && isUniqueViolation(ins)) return id;
  return ins && ins.ok && Array.isArray(ins.json) && ins.json[0] ? String(ins.json[0].id) : null;
}
