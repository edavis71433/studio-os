// ── Builder item 871: the Prospects list, for "Erase this person" and "Download what we keep" ──
// A business owner the studio wrote to first is on that list and maybe nowhere else, so an address or a phone
// number couldn't find them there. A prospect is a business, not a person, and holds no email of its own, so:
//   sure    its deal is with them; their address is in its notes; or two of these are theirs: its phone number,
//           its name (as theirs or their company's), its website (the address they write from);
//   maybe   one of those alone, or their surname in its notes. Named, for a person to tick, never taken on a guess.
// A prospect taken off the list is still kept, so those are read too. Null when a read failed: nothing is guessed.
import { svc, svcPages } from './db.ts';
import { tableMissing } from './table_missing.ts';
import { namesThem } from './customer_time.ts';
import { businessKey, onSharedHost } from './prospect_keys.ts';
import { UUID_RE } from './uuid.ts';

const digits = (p: unknown) => { const d = String(p ?? '').replace(/\D/g, ''); return d.length >= 7 ? d.slice(-10) : ''; };
const norm = (v: unknown) => String(v ?? '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');

export interface ProspectsOf { sure: any[]; maybe: Array<{ row: any; why: string }>; packs: any[]; todos: any[]; namedIn: number }
/** `names`: the person's own; `companies`: who they work for. */
export interface ProspectWho { names: string[]; companies: string[]; phones: string[]; emails: string[]; dealIds: string[]; prospectId?: string }

/** Pure: is this prospect theirs? '' when nothing says so. `shops`: the names on the list, as norm() keeps them. */
export function prospectIs(p: any, who: ProspectWho, shops: Set<string> = new Set()): { how: 'sure' | 'maybe' | ''; why: string } {
  if (who.prospectId) return { how: String(p.id) === who.prospectId ? 'sure' : '', why: '' };
  if (p.deal_id && who.dealIds.includes(String(p.deal_id))) return { how: 'sure', why: 'it became their deal' };
  // a record named after its business (one made by "→ Deal") has no surname to look for: "diner" is in every diner's notes
  const people = who.names.filter((x) => !shops.has(norm(x)) && !who.companies.some((c) => norm(c) === norm(x)));
  const inNotes = p.notes ? namesThem(String(p.notes), { names: people, emails: who.emails }, false) : '';
  if (inNotes === 'sure') return { how: 'sure', why: 'its notes have their address' };
  const tel = digits(p.phone), name = norm(p.business_name), site = p.website && !onSharedHost(p.website) ? businessKey(p.website) : '';
  const signs = [
    tel && who.phones.some((x) => digits(x) === tel) ? 'it has their phone number' : '',
    name.length > 2 && [...who.names, ...who.companies].some((x) => norm(x) === name) ? 'it has their name, or their company’s' : '',
    site && who.emails.some((e) => e.split('@')[1] === site) ? 'its website matches their email address' : '',
  ].filter(Boolean);
  if (signs.length > 1) return { how: 'sure', why: signs.join(' and ') };
  if (inNotes) signs.push('its notes have their name');
  return { how: signs.length ? 'maybe' : '', why: signs.join(', and ') };
}

/** Every prospect of this business that is, or may be, theirs, with the pitch packs and call-backs of the sure ones. */
export async function prospectsAbout(siteId: string, who: ProspectWho, bound = ''): Promise<ProspectsOf | null> {
  const none: ProspectsOf = { sure: [], maybe: [], packs: [], todos: [], namedIn: 0 };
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
    if (how === 'sure') out.sure.push(p); else if (how) out.maybe.push({ row: p, why });
  }
  if (!out.sure.length && !out.maybe.length) return out;
  const packs = await svcPages(`presence_pitch_packs?site_id=eq.${siteId}&select=*`, 'id');
  if (!packs || packs.truncated) return null;
  const mine = new Set(out.sure.map((p) => String(p.id))), named = new Set([...out.sure, ...out.maybe.map((m) => m.row)].map((p) => norm(p.business_name)));
  out.packs = packs.rows.filter((k) => mine.has(String(k.prospect_id)));
  out.namedIn = packs.rows.filter((k) => !mine.has(String(k.prospect_id)) && (Array.isArray(k.pieces?.rivals) ? k.pieces.rivals : []).some((r: any) => named.has(norm(r?.name)))).length;
  for (let i = 0, ids = [...mine]; i < ids.length; i += 100) {
    const t = await svc(`presence_deal_tasks?site_id=eq.${siteId}&prospect_id=in.(${ids.slice(i, i + 100).join(',')})&select=*&limit=1000`).catch(() => null);
    if (t && t.ok && Array.isArray(t.json)) out.todos.push(...t.json);
    else if (!(await noProspectColumn(t))) return null;
  }
  return out;
}
/** Before 0655 a call-back doesn't know its prospect, so there are none to find. */
const noProspectColumn = async (r: any) => (await import('../agency/auth.ts')).lacksColumn(r, 'prospect_id');

/** Erase these prospects for good, with their call-backs, their pitch packs and the bell's notices about them.
 *  The prospect goes last, so a run that stops is picked up where it was. */
export async function removeProspects(siteId: string, ids: string[]): Promise<boolean> {
  for (let i = 0; i < ids.length; i += 20) {
    const some = ids.slice(i, i + 20), list = some.join(',');
    const del = (path: string) => svc(path, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }).catch(() => null);
    const t = await del(`presence_deal_tasks?site_id=eq.${siteId}&prospect_id=in.(${list})`);
    if (!t || (!t.ok && !(await noProspectColumn(t)))) return false;
    for (const path of [`presence_plan_notices?site_id=eq.${siteId}&or=(${some.map((x) => `period.like.*${x}*`).join(',')})`, `presence_pitch_packs?site_id=eq.${siteId}&prospect_id=in.(${list})`, `presence_prospects?site_id=eq.${siteId}&id=in.(${list})`]) {
      const d = await del(path);
      if (!d || !d.ok) return false;
    }
  }
  return true;
}
