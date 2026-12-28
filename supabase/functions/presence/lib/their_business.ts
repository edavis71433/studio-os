// ── The business a new person is put down for (sales item 533) ──────────────────────────────────────────────────────────
// "Add a person" on a customer fills their company in, and it was the customer's own name. A customer who is a person, or one
// a won deal left under its person's name, is called Dana Ortiz, and their helper then worked for a company of that name.
//
// It is the business on their website or on their main contact, else the name they are kept under, unless that is the name of
// one of their people (whoever is being added now, too) and reads as a person's. Nothing then: a box left empty can be filled
// in. A name nobody on file has can't be told apart from a business's, and is used as it was.
import { svc, mustRows } from './db.ts';
import { ownPeople, rowsOrThrow } from './own_person.ts';
import type { ReadRows } from './own_person.ts';
import { CLOSED_NAME, loadCustomerNames } from './customer_names.ts';

const words = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
const bare = (v: unknown) => words(v).toLowerCase();
/** shell-kit.js has the same list, for "Hi …," and the headings (people_slips_533_test holds the two together). */
export const BUSINESS_WORD = /^(llc|inc|co|corp|ltd|company|group|studio|studios|agency|services|shop|store|cafe|café|bakery|salon|spa|restaurant|kitchen|bar|grill|dental|clinic|law|realty|plumbing|construction|design|media|customer|client|lead|test|team|the|and|of|&)$/i;
const readsAsAPerson = (name: string) => { const w = name.split(' '); return w.length <= 4 && w.every((x) => /^\p{L}[\p{L}'’.\-]*$/u.test(x) && !BUSINESS_WORD.test(x.replace(/\.$/, ''))); };

/** '' when there is none to go by, or it couldn't be read: the person is put on either way. */
export async function businessToPutDown(studioSiteId: string, clientId: string, adding: string): Promise<string> {
  try {
    const asked = new Map<string, Promise<any[]>>(), read: ReadRows = (path) => { const was = asked.get(path) || rowsOrThrow(path); asked.set(path, was); return was; };
    const [client, link] = await Promise.all([
      svc(`clients?id=eq.${clientId}&select=name&limit=1`).then((r) => mustRows<any>(r, 'the customer')[0]),
      svc(`presence_service_links?agency_site_id=eq.${studioSiteId}&customer_client_id=eq.${clientId}&customer_site_id=not.is.null&status=eq.active&select=customer_site_id&order=created_at.desc&limit=1`).then((r) => mustRows<any>(r, 'their website')[0]),
    ]);
    const kept = words(client?.name), [names, people] = await Promise.all([
      loadCustomerNames(studioSiteId, [{ clientId, clientName: kept, customerSiteId: link?.customer_site_id || null }], read),
      ownPeople(studioSiteId, [clientId], read).then((x) => x.of.get(clientId)?.people || []),
    ]);
    const theirs = new Set([adding, ...people.map((p) => p.name)].map(bare));
    return [names[clientId]?.business_name || '', kept].map(words).find((n) => n && n !== CLOSED_NAME && !(theirs.has(bare(n)) && readsAsAPerson(n)))?.slice(0, 160) || '';
  } catch { return ''; }
}
