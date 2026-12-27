// ── Import updates, their Undo, and merging two records (sales items 86 + 105) ─
// Pure rules the contact routes share (routes/contacts_more.ts, routes/sales.ts):
//   importChanges  — what an import row changes on someone already there: only the
//                    fields the file fills in, never blanking one; tags are added to
//   undoPatch      — putting an updated person back, field by field, but only where
//                    nobody has changed it again since the import
//   mergeValues    — folding a duplicate into the record you keep: the values you
//                    picked, tags and your own fields from both, notes from both
import { normalizeTags, normalizeAddress, addressLine, ADDRESS_KEYS, MAX_TAGS, type ContactAddress } from './contact_fields.ts';
import { whichReads, readsWell, copiesOf } from './broken_letters.ts';   // sales item 420: a list whose letters some program broke
import { GOOD_TO_KNOW_MAX } from './sales_ai.ts';   // sales item 232: "Good to know" from both

/** The fields an import can fill and a merge lets you pick between. */
export const IMPORT_FIELDS = ['name', 'phone', 'company', 'job_title', 'phone2', 'address', 'found_via', 'notes', 'tags'] as const;
export const MERGE_PICKS = ['name', 'email', 'phone', 'phone2', 'company', 'job_title', 'address', 'found_via'] as const;
export type MergePick = typeof MERGE_PICKS[number];

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '');
const empty = (v: unknown) => v == null || v === '' || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v as object).length);

/** The address after an import. One address is one thing: the file's takes the place of the one here whole, as always, and never
 *  half of each, which is where nobody lives. With a broken letter in it, its parts are taken only when its street is the very
 *  street here; in every other case the address here stays as it is (`stays`), and the import says so. */
function addressAfter(here: ContactAddress, file: ContactAddress): { address: ContactAddress; stays: boolean } {
  if (empty(here)) return { address: file, stays: false };
  const right: ContactAddress = {}; let broken = false, other = false;
  for (const k of ADDRESS_KEYS) {
    const f = file[k], h = here[k];
    if (!f) continue;
    const { keep, twin } = h ? whichReads(h, f) : { keep: 'file', twin: false };
    right[k] = keep === 'here' && twin ? h : f;
    if (keep === 'same' || (keep === 'file' && (twin || readsWell(f)))) continue;
    broken = true; other ||= !!h && !twin;
  }
  if (!broken) return { address: file, stays: false };
  if (other || !here.street || !file.street || !whichReads(here.street, file.street).twin) return { address: here, stays: true };
  // the same street: what the file says of it, its broken letters as they are here. When nothing in it differs it is the same place,
  // and what only one of the two has (a zip code) is kept
  const moved = ADDRESS_KEYS.some((k) => here[k] && right[k] && !whichReads(here[k]!, right[k]!).twin);
  const address = moved ? right : { ...here, ...right };
  return { address, stays: same(address, here) };
}

/** What an import row changes on a contact already there: `patch` to write and
 *  `changes` ({ field: { before, after } }) to keep for Undo. A field the file
 *  leaves empty never blanks one that has a value; tags are added, not replaced;
 *  notes are added under the ones there; your own fields fill in key by key.
 *  `unread` names what stays because the file's letters couldn't be read, for the import to say. */
export function importChanges(existing: Record<string, any>, incoming: Record<string, any>): { patch: Record<string, unknown>; changes: Record<string, { before: unknown; after: unknown }>; noteCut: boolean; unread: string[] } {
  let noteCut = false;   // the file's note isn't all there: cut, or no room for it
  const patch: Record<string, unknown> = {}, changes: Record<string, { before: unknown; after: unknown }> = {}, unread: string[] = [];
  const put = (k: string, after: unknown) => { const before = existing[k] ?? (k === 'tags' ? [] : k === 'address' || k === 'custom' ? {} : ''); if (same(before, after)) return; patch[k] = after; changes[k] = { before, after }; };
  /** Whether the file's value may take the place of the one here; when not, for its letters, that is said. */
  const mayTake = (k: string, was: unknown, now: unknown, words: boolean): boolean => {
    const a = String(was ?? '').trim(), keep = a ? whichReads(a, String(now).trim(), words).keep : 'file';
    if (keep === 'here') unread.push(k);
    return keep === 'file';
  };
  for (const k of ['name', 'phone', 'company', 'job_title', 'phone2', 'found_via']) {
    const v = incoming[k];
    if (typeof v === 'string' && v.trim() && mayTake(k, existing[k], v, k === 'name' || k === 'company' || k === 'job_title')) put(k, v.trim());
  }
  if (incoming.address !== undefined) {
    const file = normalizeAddress(incoming.address);
    if (!empty(file)) { const { address, stays } = addressAfter(normalizeAddress(existing.address), file); if (stays) unread.push('address'); else put('address', address); }
  }
  if (incoming.tags !== undefined) {
    const here = normalizeTags(existing.tags).map((t) => copiesOf(t, true)), add = normalizeTags(incoming.tags).filter((t) => !here.some((copy) => copy(t)));
    if (add.length) put('tags', normalizeTags([...(Array.isArray(existing.tags) ? existing.tags : []), ...add]));
  }
  if (typeof incoming.notes === 'string' && incoming.notes.trim() && !String(existing.notes || '').split('\n\n').some((p) => copiesOf(p)(incoming.notes))) {
    const cur = String(existing.notes || '');
    const add = incoming.notes.trim();
    // sales item 382: only what fits is added, cut at a word and marked "…" as a merge does, so what was there is never cut
    // (a longer note lost its end at the next Edit). The same file again finds its cut part and adds nothing.
    const old = cur.trim() ? cur.trim() + '\n\n' : '', room = MERGE_NOTES_MAX - old.length;
    const from = cur.trim().endsWith('…') ? cur.lastIndexOf(add.slice(0, 12)) : -1;
    const there = cur.includes(add) || (from >= 0 && add.startsWith(cur.trim().slice(from, -1)));
    if (!there && (add.length <= room || room >= 60)) put('notes', old + cutNotes(add, room).text);
    noteCut = !cur.includes(add) && add.length > room;
  }
  if (incoming.custom && typeof incoming.custom === 'object') {
    const cur = existing.custom && typeof existing.custom === 'object' ? existing.custom : {};
    const next: Record<string, unknown> = { ...cur };
    for (const [k, v] of Object.entries(incoming.custom)) if (v != null && String(v).trim() !== '' && mayTake('custom', cur[k], v, false)) next[k] = v;
    put('custom', next);
  }
  return { patch, changes, noteCut, unread };
}

/** What an import says about the details that stay because the file's letters couldn't be read: how many, and whose, so they can be
 *  looked at. "2 names and 1 address had letters we couldn’t read for sure, so they stay as they were: Ana Bell and Marcus Hill." */
export function unreadWords(people: Array<{ who: string; what: string[] }>): string {
  const of = (...keys: string[]) => people.reduce((n, p) => n + p.what.filter((k) => keys.includes(k)).length, 0), and = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0]);
  const names = of('name', 'company'), addresses = of('address'), all = people.reduce((n, p) => n + p.what.length, 0), more = all - names - addresses, one = all === 1;
  const counted = [[names, 'name', 'names'], [addresses, 'address', 'addresses'], [more, 'other detail', 'other details']].filter(([n]) => n).map(([n, a, b]) => `${n} ${n === 1 ? a : b}`);
  const shown = people.slice(0, 3).map((p) => p.who), left = people.length - shown.length;
  return `${and(counted)} had letters we couldn’t read for sure, so ${one ? 'it stays as it was' : 'they stay as they were'}: ${and(left ? [...shown, `${left} more`] : shown)}.`;
}

/** Sales item 268: Add a contact with an email someone already has, then "Add these details to
 *  them". What was typed fills in what they don't have yet (a phone, a company, an address); new
 *  tags join theirs. Nothing of theirs is written over: a field where they already have something
 *  else is named in `kept`, and so is a different name, since theirs stays. */
export function addDetails(existing: Record<string, any>, incoming: Record<string, any>): { patch: Record<string, unknown>; added: string[]; kept: string[] } {
  const patch: Record<string, unknown> = {}, added: string[] = [], kept: string[] = [];
  const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '');
  for (const k of ['phone', 'phone2', 'company', 'job_title', 'found_via']) {
    const v = typeof incoming[k] === 'string' ? incoming[k].trim() : '';
    if (!v) continue;
    const cur = String(existing[k] ?? '').trim();
    if (!cur) { patch[k] = v; added.push(k); continue; }
    const alike = k === 'phone' || k === 'phone2' ? digits(cur) === digits(v) : cur.toLowerCase() === v.toLowerCase();
    if (!alike) kept.push(k);
  }
  if (incoming.address !== undefined) {
    const a = normalizeAddress(incoming.address), cur = normalizeAddress(existing.address);
    if (!empty(a)) { if (empty(cur)) { patch.address = a; added.push('address'); } else if (!same(cur, a)) kept.push('address'); }
  }
  if (incoming.tags !== undefined) {
    const have = normalizeTags(Array.isArray(existing.tags) ? existing.tags : []);
    const all = normalizeTags([...have, ...normalizeTags(incoming.tags)]);
    if (all.length > have.length) { patch.tags = all; added.push('tags'); }
  }
  const nm = typeof incoming.name === 'string' ? incoming.name.trim() : '';
  if (nm && nm.toLowerCase() !== String(existing.name ?? '').trim().toLowerCase()) kept.push('name');
  return { patch, added, kept };
}

/** Putting an updated person back as they were before an import: each field the
 *  import changed goes back, unless it has been changed again since (then it is
 *  left alone and counted). */
export function undoPatch(current: Record<string, any>, changes: Record<string, { before: unknown; after: unknown }>): { patch: Record<string, unknown>; kept: string[] } {
  const patch: Record<string, unknown> = {}, kept: string[] = [];
  for (const [k, c] of Object.entries(changes || {})) {
    if (!c || typeof c !== 'object') continue;
    if (same(current[k] ?? (k === 'tags' ? [] : k === 'address' || k === 'custom' ? {} : ''), c.after)) patch[k] = c.before;
    else kept.push(k);
  }
  return { patch, kept };
}

/** A note line naming an email the merged-away record wrote from, so it stays findable. */
export const otherEmailNote = (email: string) => `Also wrote from ${email}`;

/** Joined notes stop at this, like the notes box itself (routes/sales.ts keeps a contact's notes to 2,000). */
export const MERGE_NOTES_MAX = 2000;
/** Text cut to `max` characters at a word break, with "…" to show it was cut; how much went. */
function cutNotes(text: string, max: number): { text: string; cut: number } {
  if (text.length <= max) return { text, cut: 0 };
  let end = max - 1;
  const space = text.lastIndexOf(' ', end), nl = text.lastIndexOf('\n', end);
  const br = Math.max(space, nl);
  if (br > max - 60) end = br;
  const kept = text.slice(0, end).replace(/\s+$/, '');
  return { text: kept + '…', cut: text.length - kept.length };
}

/** Folding `other` into `keep`. `pick` says, per field, whether the other record's
 *  value wins ('other'); a field the kept record has empty takes the other's
 *  anyway. Tags and your own fields come from both, notes from both, and an email
 *  that isn't kept goes into the notes. Sales item 121: that email line goes FIRST,
 *  so a cut never loses it, and `notesCut` says how many characters didn't fit
 *  (0 when nothing was cut; the full notes stay on the record set aside, for Undo). */
export function mergeValues(keep: Record<string, any>, other: Record<string, any>, pick: Partial<Record<MergePick, 'keep' | 'other'>> = {}): { values: Record<string, unknown>; conflict: string | null; notesCut: number; goodCut: number } {
  const values: Record<string, unknown> = {};
  for (const k of MERGE_PICKS) {
    const mine = k === 'address' ? normalizeAddress(keep.address) : keep[k], theirs = k === 'address' ? normalizeAddress(other.address) : other[k];
    values[k] = (pick[k] === 'other' && !empty(theirs)) || empty(mine) ? (empty(theirs) ? mine ?? '' : theirs) : mine;
  }
  values.tags = normalizeTags([...(Array.isArray(keep.tags) ? keep.tags : []), ...(Array.isArray(other.tags) ? other.tags : [])]).slice(0, MAX_TAGS);
  const ck = keep.custom && typeof keep.custom === 'object' ? keep.custom : {}, co = other.custom && typeof other.custom === 'object' ? other.custom : {};
  const custom: Record<string, unknown> = { ...co };
  for (const [k, v] of Object.entries(ck)) if (v != null && String(v) !== '') custom[k] = v;
  values.custom = custom;
  const notes: string[] = [];
  const kn = String(keep.notes || '').trim(), on = String(other.notes || '').trim();
  if (kn) notes.push(kn);
  if (on && on !== kn) notes.push(on);
  const lostEmail = String(other.email || '').trim() && String(values.email || '').toLowerCase() !== String(other.email || '').toLowerCase() ? String(other.email) : '';
  const lostKept = String(keep.email || '').trim() && String(values.email || '').toLowerCase() !== String(keep.email || '').toLowerCase() ? String(keep.email) : '';
  const emailLines: string[] = [];
  for (const e of [lostEmail, lostKept]) if (e && !notes.join('\n').includes(otherEmailNote(e)) && !emailLines.includes(otherEmailNote(e))) emailLines.push(otherEmailNote(e));
  const joined = cutNotes([...emailLines, ...notes].join('\n\n'), MERGE_NOTES_MAX);
  values.notes = joined.text;
  // sales item 232 (Nov 29 2026 review): "Good to know about them" was left on the record set
  // aside, so AI drafts stopped reading it. One note is kept; two are joined, the kept one first.
  const kg = String(keep.good_to_know || '').trim(), og = String(other.good_to_know || '').trim();
  const good = cutNotes(kg && og && kg !== og ? `${kg}\n\n${og}` : (kg || og), GOOD_TO_KNOW_MAX);
  values.good_to_know = good.text;
  // a person can belong to one customer: two different customers is a merge to refuse
  const kc = keep.client_id ? String(keep.client_id) : '', oc = other.client_id ? String(other.client_id) : '';
  if (kc && oc && kc !== oc) return { values, conflict: 'different_customers', notesCut: joined.cut, goodCut: good.cut };
  values.client_id = kc || oc || null;
  return { values, conflict: null, notesCut: joined.cut, goodCut: good.cut };
}

/** The values a merge view shows for one record, one line each. */
export function mergeShow(c: Record<string, any>): Record<MergePick, string> {
  return {
    name: String(c.name || ''), email: String(c.email || ''), phone: String(c.phone || ''), phone2: String(c.phone2 || ''),
    company: String(c.company || ''), job_title: String(c.job_title || ''), address: addressLine(c.address), found_via: String(c.found_via || ''),
  };
}
