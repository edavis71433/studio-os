// ── Builder item 871: the Prospects list, for "Erase this person" and "Download what we keep" ──
// A business owner the studio wrote to first is on that list and maybe nowhere else, so an address or a phone
// number couldn't find them there. A prospect is a business, not a person, and holds no email of its own, so:
//   sure    its deal is with them, or it carries the person's own name ("Pat Lee's Plumbing" for Pat Lee) AND one more
//           sign: their phone, email, website or address. Names are shared: Kim Lee of Burbank isn't Kim Lee Nails of Oakland;
//   maybe   anything else that points to them: their name in its name, its phone number, its name (their company's), its website (the address
//           they write from), or their address or surname in its notes. Offered as a tick, never taken: a note may say
//           who sent them, and a waiter writes from the restaurant's address (review 2 of Prospects, Dec 21: 2).
// A prospect taken off the list is still kept, so those are read too. Null when a read failed: nothing is guessed.
import { svc, svcPages } from './db.ts';
import { tableMissing } from './table_missing.ts';
import { namesThem } from './customer_time.ts';
import { businessKey, onSharedHost } from './prospect_keys.ts';
import { UUID_RE } from './uuid.ts';

const digits = (p: unknown) => { const d = String(p ?? '').replace(/\D/g, ''); return d.length >= 7 ? d.slice(-10) : ''; };
const norm = (v: unknown) => String(v ?? '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');

/** A pitch pack for another business that names theirs as one nearby. */
export interface NamedPack { id: string; prospect_id: string; for: string; names: string }
export interface ProspectsOf { sure: any[]; maybe: Array<{ row: any; why: string }>; packs: any[]; todos: any[]; namedIn: NamedPack[] }
/** `names`: what their records are called; `own`: the ones that are a person's name (ownNames); `companies`: who they work for. */
export interface ProspectWho { names: string[]; own: string[]; companies: string[]; phones: string[]; emails: string[]; addresses?: any[]; dealIds: string[]; prospectId?: string }

const words = (v: unknown) => ` ${String(v ?? '').normalize('NFKD').replace(/['\u2018\u2019]s(?![\p{L}\p{N}])/giu, '').replace(/\p{M}|['\u2018\u2019]/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
/** Pure: which of their records are called by a person's own name. Not a first name alone, and not a record named after
 *  its business: one "→ Deal" made, one called what its company is, or one whose deal has the same title. */
export function ownNames(cards: any[], dealTitles: unknown[]): string[] {
  const titles = new Set(dealTitles.map(norm));
  return cards.filter((c) => String(c?.came_in || '') !== 'prospect' && norm(c?.name) !== norm(c?.company) && !titles.has(norm(c?.name)))
    .map((c) => String(c?.name || '')).filter((n) => !n.includes('@') && words(n).trim().split(' ').filter((w) => w.length > 1).length > 1);
}

/** Pure: is this address the one on their record? The street, and the town or postcode with it. */
function atTheirs(address: unknown, theirs: any[]): boolean {
  const at = norm(address);
  return theirs.some((a) => { const street = norm(a?.street); return /\d/.test(street) && street.length > 4 && at.startsWith(street) && [a?.city, a?.zip].some((x) => norm(x).length > 2 && at.includes(norm(x))); });
}

/** Pure: is this prospect theirs? '' when nothing says so. `shops`: the names on the list, as norm() keeps them. */
export function prospectIs(p: any, who: ProspectWho, shops: Set<string> = new Set()): { how: 'sure' | 'maybe' | ''; why: string } {
  if (who.prospectId) return { how: String(p.id) === who.prospectId ? 'sure' : '', why: '' };
  if (p.deal_id && who.dealIds.includes(String(p.deal_id))) return { how: 'sure', why: 'it became their deal' };
  // a record named after its business (one made by "→ Deal") has no surname to look for: "diner" is in every diner's notes
  const people = who.names.filter((x) => !shops.has(norm(x)) && !who.companies.some((c) => norm(c) === norm(x)));
  const inNotes = p.notes ? namesThem(String(p.notes), { names: people, emails: who.emails }, false) : '';
  const tel = digits(p.phone), name = norm(p.business_name), site = p.website && !onSharedHost(p.website) ? businessKey(p.website) : '';
  const carries = who.own.some((n) => words(p.business_name).includes(words(n)));
  const hard = [
    tel && who.phones.some((x) => digits(x) === tel) ? 'it has their phone number' : '',
    site && who.emails.some((e) => e.split('@')[1] === site) ? 'its website matches their email address' : '',
    atTheirs(p.address, who.addresses || []) ? 'it is at their address' : '',
    inNotes === 'sure' ? 'its notes have their email address' : '',
  ].filter(Boolean);
  if (carries && hard.length) return { how: 'sure', why: 'it carries their own name' };
  const signs = [
    carries ? 'it carries their own name' : name.length > 2 && [...who.names, ...who.companies].some((x) => norm(x) === name) ? 'it has their name, or their company’s' : '',
    ...hard, inNotes === 'maybe' ? 'its notes have their name' : '',
  ].filter(Boolean);
  return { how: signs.length ? 'maybe' : '', why: signs.join(', and ') };
}

/** Every prospect of this business that is, or may be, theirs, with the pitch packs and call-backs of the sure ones, and
 *  the packs for other businesses that name theirs. `ticked`: ones a person has said are theirs (the download). */
export async function prospectsAbout(siteId: string, who: ProspectWho, bound = '', ticked: string[] = []): Promise<ProspectsOf | null> {
  const none: ProspectsOf = { sure: [], maybe: [], packs: [], todos: [], namedIn: [] };
  const got = await svcPages(`presence_prospects?site_id=eq.${siteId}${bound}&select=*`, 'id');
  if (!got || got.truncated) {
    const r = got ? null : await svc('presence_prospects?select=id&limit=1').catch(() => null);
    return r && !r.ok && tableMissing(r) ? none : null;
  }
  const out = { ...none, sure: [] as any[], maybe: [] as ProspectsOf['maybe'] };
  const shops = new Set(got.rows.map((p) => norm(p.business_name)));
  for (const p of got.rows) {
    if (!UUID_RE.test(String(p.id))) continue;
    const { how, why } = prospectIs(p, who, shops);
    if (how === 'sure' || (how && ticked.includes(String(p.id)))) out.sure.push(p); else if (how) out.maybe.push({ row: p, why });
  }
  // their company may be named as a rival nearby without being on the list itself: Google fills those in (review 2, 9)
  const called = [...who.names, ...who.companies].map(norm).filter((x) => x.length > 3);
  if (!got.rows.length || (!out.sure.length && !out.maybe.length && !called.length)) return out;
  const packs = await svcPages(`presence_pitch_packs?site_id=eq.${siteId}&select=*`, 'id');
  if (!packs || packs.truncated) {
    const r = packs ? null : await svc('presence_pitch_packs?select=id&limit=1').catch(() => null);
    return r && !r.ok && tableMissing(r) ? out : null;
  }
  const mine = new Set(out.sure.map((p) => String(p.id))), named = new Set([...[...out.sure, ...out.maybe.map((m) => m.row)].map((p) => norm(p.business_name)), ...called]);
  const shopOf = new Map(got.rows.map((p) => [String(p.id), String(p.business_name || '')]));
  out.packs = packs.rows.filter((k) => mine.has(String(k.prospect_id)));
  for (const k of packs.rows) {
    const r = mine.has(String(k.prospect_id)) || !UUID_RE.test(String(k.id)) ? null : (Array.isArray(k.pieces?.rivals) ? k.pieces.rivals : []).find((x: any) => named.has(norm(x?.name)));
    if (r) out.namedIn.push({ id: String(k.id), prospect_id: String(k.prospect_id), for: shopOf.get(String(k.prospect_id)) || 'another business', names: String(r.name) });
  }
  for (let i = 0, ids = [...mine]; i < ids.length; i += 100) {
    const t = await svc(`presence_deal_tasks?site_id=eq.${siteId}&prospect_id=in.(${ids.slice(i, i + 100).join(',')})&select=*&limit=1000`).catch(() => null);
    if (t && t.ok && Array.isArray(t.json)) out.todos.push(...t.json);
    else if (!(await noProspectColumn(t))) return null;
  }
  return out;
}
/** Before 0655 a call-back doesn't know its prospect, so there are none to find. */
const noProspectColumn = async (r: any) => (await import('../agency/auth.ts')).lacksColumn(r, 'prospect_id');

const quiet = (path: string, method = 'DELETE', body?: unknown) => svc(path, { method, headers: { Prefer: 'return=minimal' }, ...(body ? { body: JSON.stringify(body) } : {}) }).catch(() => null);
/** The bell's notices filed under any of these ids. */
async function clearBell(siteId: string, ids: string[]): Promise<boolean> {
  for (let i = 0; i < ids.length; i += 20) {
    const d = await quiet(`presence_plan_notices?site_id=eq.${siteId}&or=(${ids.slice(i, i + 20).map((x) => `period.like.*${x}*`).join(',')})`);
    if (!d || !d.ok) return false;
  }
  return true;
}

/** Erase these prospects for good, with their call-backs, their pitch packs, what "→ Deal" wrote in their deals' notes,
 *  and the bell's notices about them and about each call-back ("Overdue: Call back …" is filed under the to-do: review 2
 *  of Prospects, 9). The prospect goes last, so a run that stops is picked up where it was. */
export async function removeProspects(siteId: string, ids: string[]): Promise<boolean> {
  for (let i = 0; i < ids.length; i += 20) {
    const list = ids.slice(i, i + 20).join(',');
    const became = await svc(`presence_prospects?site_id=eq.${siteId}&id=in.(${list})&deal_id=not.is.null&select=deal_id`).catch(() => null);
    if (!became || !became.ok || !(await stripDealFacts(siteId, (became.json as any[] || []).map((x) => String(x.deal_id))))) return false;
    const t = await svcPages(`presence_deal_tasks?site_id=eq.${siteId}&prospect_id=in.(${list})&select=id`, 'id');
    if (!t && !(await noProspectColumn(await svc(`presence_deal_tasks?prospect_id=in.(${list})&select=id&limit=1`).catch(() => null)))) return false;
    if (!(await clearBell(siteId, [...ids.slice(i, i + 20), ...(t?.rows || []).map((x) => String(x.id)).filter((x) => UUID_RE.test(x))]))) return false;
    for (const path of [...(t ? [`presence_deal_tasks?site_id=eq.${siteId}&prospect_id=in.(${list})`] : []), `presence_pitch_packs?site_id=eq.${siteId}&prospect_id=in.(${list})`, `presence_prospects?site_id=eq.${siteId}&id=in.(${list})`]) {
      const d = await quiet(path);
      if (!d || !d.ok) return false;
    }
  }
  return true;
}

/** Delete pitch packs for other businesses that name theirs, with the bell's word that someone looked at one. */
export async function removeNamedPacks(siteId: string, packs: NamedPack[]): Promise<boolean> {
  for (const k of packs) {
    if (!UUID_RE.test(k.id)) return false;
    const n = UUID_RE.test(k.prospect_id) ? await quiet(`presence_plan_notices?site_id=eq.${siteId}&kind=eq.pack_looked&period=eq.pack:${k.prospect_id}`) : { ok: true };
    const d = n && n.ok ? await quiet(`presence_pitch_packs?site_id=eq.${siteId}&id=eq.${k.id}`) : null;
    if (!d || !d.ok) return false;
  }
  return true;
}

/** Pure: a deal's notes without the phone, website and address "→ Deal" wrote in them (handleProspectConvert); every
 *  other line stays as it was typed. */
export function withoutFacts(notes: unknown): string {
  const lines = String(notes ?? '').split('\n'), from = lines.findIndex((l) => l.trim() === 'Prospecting find.');
  return from < 0 ? String(notes ?? '') : lines.filter((l, i) => i <= from || !/^(?:Phone|Website|Address): /.test(l)).join('\n');
}
/** The deal that stays keeps none of those (review 2 of Prospects, 13). */
export async function stripDealFacts(siteId: string, dealIds: string[]): Promise<boolean> {
  const ids = [...new Set(dealIds)].filter((x) => UUID_RE.test(x));
  for (let i = 0; i < ids.length; i += 100) {
    const r = await svc(`presence_deals?site_id=eq.${siteId}&id=in.(${ids.slice(i, i + 100).join(',')})&select=id,notes`).catch(() => null);
    if (!r || !r.ok) return false;
    for (const d of (r.json as any[]) || []) {
      const notes = withoutFacts(d.notes);
      if (notes === String(d.notes ?? '')) continue;
      const u = await quiet(`presence_deals?id=eq.${d.id}&site_id=eq.${siteId}`, 'PATCH', { notes });
      if (!u || !u.ok) return false;
    }
  }
  return true;
}
