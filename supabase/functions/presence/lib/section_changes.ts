// ── What changed in a page's sections, by name (builder item 857) ──
// The publish check only counted them ("1 section changed on your home page"), told them apart by their
// place, so one added at the top made every one below it "added" and "removed", and called a section
// "removed" when it had only stopped showing: "We go to our customers" takes the map off Contact, and the
// section is still there. The live list and the draft's are matched first, then each change is said by
// name. Pure. The draft names the stored sections that draw nothing (blocks_off, lib/serializer.ts).
import { sectionNoun, sectionTitle } from './section_words.ts';

/** A stored section that draws nothing as the site stands: its kind, and its heading when it has one. */
export interface OffSection { type: string; title?: string }
type Sec = Record<string, unknown>;
export interface SectionChanges { added: Sec[]; removed: Sec[]; stopped: Sec[]; started: Sec[]; moved: Sec[]; changed: Array<[Sec, Sec]> }

const kind = (b: Sec): string => String(b?.type || '');
/** What is in `a` once each row of `b` has been taken from it. */
const less = (a: OffSection[], b: OffSection[]): OffSection[] => {
  const left = b.map((o) => JSON.stringify([o.type, o.title || '']));
  return a.filter((o) => { const i = left.indexOf(JSON.stringify([o.type, o.title || ''])); if (i >= 0) left.splice(i, 1); return i < 0; });
};
/** The longest run of the same sections in the same order, as [place in a, place in b]. */
function inOrder(a: string[], b: string[]): Array<[number, number]> {
  const n = a.map(() => new Array(b.length + 1).fill(0)); n.push(new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) n[i][j] = a[i] === b[j] ? n[i + 1][j + 1] + 1 : Math.max(n[i + 1][j], n[i][j + 1]);
  const out: Array<[number, number]> = [];
  for (let i = 0, j = 0; i < a.length && j < b.length;) { if (a[i] === b[j]) out.push([i++, j++]); else if (n[i + 1][j] >= n[i][j + 1]) i++; else j++; }
  return out;
}

/** The two lists matched: the same section in its place, the same one somewhere else, one that changed
 *  (its id, its heading, its place or, with no heading to go by, its kind), and what is left on each side.
 *  `key` writes a value the same way whatever order its keys were saved in (lib/diff.ts canon). */
export function sectionChanges(live: Sec[], draft: Sec[], off: { live?: OffSection[]; draft?: OffSection[] }, key: (v: unknown) => string): SectionChanges {
  const same = (b: Sec) => key(kind(b) === 'form' ? b : { ...b, id: undefined });   // an id says which one it is, never what it shows, but for a form's: its messages come in under it
  const a = live.map(same), b = draft.map(same), kept = inOrder(a, b);
  const was = new Set(live.keys()), now = new Set(draft.keys());
  for (const [i, j] of kept) { was.delete(i); now.delete(j); }
  const moved: Sec[] = [], changed: Array<[number, number]> = [];
  for (const j of [...now]) { const i = [...was].find((x) => a[x] === b[j]); if (i !== undefined) { moved.push(draft[j]); was.delete(i); now.delete(j); } }
  const gap = (at: number, side: 0 | 1) => kept.filter((k) => k[side] < at).length;
  const match = (test: (x: Sec, y: Sec, i: number, j: number) => boolean) => {
    for (const j of [...now]) { const i = [...was].find((x) => kind(live[x]) === kind(draft[j]) && test(live[x], draft[j], x, j)); if (i !== undefined) { changed.push([i, j]); if (gap(i, 0) !== gap(j, 1)) moved.push(draft[j]); was.delete(i); now.delete(j); } }
  };
  match((x, y) => !!x.id && x.id === y.id && (!sectionTitle(x) || !sectionTitle(y) || sectionTitle(x) === sectionTitle(y)));
  match((x, y) => !!sectionTitle(x) && sectionTitle(x) === sectionTitle(y));
  match((_x, _y, i, j) => gap(i, 0) === gap(j, 1));
  match((x, y) => !sectionTitle(x) || !sectionTitle(y));
  // a section still kept but drawing nothing has stopped showing; one that drew nothing before has started
  const split = (left: Sec[], rows: OffSection[]) => {
    const quiet: Sec[] = [], gone: Sec[] = [];
    for (const s of left) {
      const t = sectionTitle(s).slice(0, 80), of = rows.filter((o) => o.type === kind(s));
      const hit = of.find((o) => (o.title || '') === t) || of.find((o) => !o.title || !t) || rows.find((o) => o.type === 'linked');   // a saved section goes by what it held
      if (hit) { rows.splice(rows.indexOf(hit), 1); quiet.push(s); } else gone.push(s);
    }
    return [quiet, gone];
  };
  const [stopped, removed] = split([...was].map((i) => live[i]), less(off.draft || [], off.live || []));
  const [started, added] = split([...now].map((j) => draft[j]), less(off.live || [], off.draft || []));
  return { added, removed, stopped, started, moved, changed: changed.sort((x, y) => x[1] - y[1]).map(([i, j]) => [live[i], draft[j]]) };
}

// ── what is different inside one section ──
const LOOK = new Set(['look', 'style', 'variant', 'side', 'aspect', 'size', 'align', 'width', 'gap', 'column', 'zoom', 'span', 'x', 'y', 'w', 'h', 'z', 'hide_on_phone', 'focal', 'icon']);
const SETS = new Set(['type', 'kind', 'min', 'max']);
const LINK = new Set(['url', 'link', 'links', 'href', 'directions_url', 'follow']);
const pic = (v: unknown): boolean => !!v && typeof v === 'object' && !Array.isArray(v) && ('variants' in v || 'original' in v);
/** The parts of a section that differ, with how many of its photos or links there are to change. */
export function sectionParts(a: Sec, b: Sec, key: (v: unknown) => string): Map<string, number> {
  const out = new Map<string, number>(), add = (k: string) => { out.set(k, (out.get(k) || 0) + 1); };
  const obj = (v: unknown): Sec => (v && typeof v === 'object' ? v as Sec : {});
  const walk = (x: unknown, y: unknown, k: string): void => {
    if (key(x) === key(y)) return;
    if (LOOK.has(k)) return add('look');
    // the read of PR 739: a question's kind changed on its own was passed over, so there was nothing to publish. With one
    // side only, its row came or went, and the rest of the row says so
    if (SETS.has(k)) { if (x != null && y != null) add('settings'); return; }
    if (LINK.has(k)) return add('link');
    if (k === 'reviews' || k === 'aggregate') return add('reviews');
    if (k === 'alt' || pic(x) || pic(y)) return add('photo');
    if (Array.isArray(x) || Array.isArray(y)) { const n = Math.max((x as unknown[] | null)?.length || 0, (y as unknown[] | null)?.length || 0); for (let i = 0; i < n; i++) walk(obj(x)[i], obj(y)[i], k); return; }
    if ((x && typeof x === 'object') || (y && typeof y === 'object')) { for (const n of new Set([...Object.keys(obj(x)), ...Object.keys(obj(y))])) if (n !== 'id') walk(obj(x)[n], obj(y)[n], n); return; }
    add(typeof (y ?? x) === 'string' || typeof (y ?? x) === 'number' ? 'words' : 'settings');
  };
  for (const n of new Set([...Object.keys(a), ...Object.keys(b)])) if (!['id', 'type', 'title', 'show_from', 'show_until'].includes(n)) walk(a[n], b[n], n);
  if (!sectionTitle(a) !== !sectionTitle(b)) add('words');   // a heading given or taken; one put in another's words is a new name
  if (kind(b) === 'form' && a.id !== b.id) add('settings');
  return out;
}

/** A value less every id in it: which one a thing is, never what it shows. */
const shown = (v: unknown): unknown => (Array.isArray(v) ? v.map(shown) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'id').map(([k, x]) => [k, shown(x)])) : v);

// ── the sentences ──
const join = (list: string[]): string => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list[0] || '');
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
/** Sections by name: headings quoted, the rest by kind, one of each kind counted once, five at most. */
function names(list: Sec[], quote: (s: string) => string, max = 5): string {
  const said: string[] = [], plain = new Map<string, number>();
  for (const s of list) { const t = sectionTitle(s); if (t) said.push(quote(t)); else { const n = kind(s); if (!plain.has(n)) said.push(`\u0000${n}`); plain.set(n, (plain.get(n) || 0) + 1); } }
  const words = said.map((s) => (s[0] === '\u0000' ? (plain.get(s.slice(1)) === 1 ? `the ${sectionNoun(s.slice(1))}` : `${plain.get(s.slice(1))} ${sectionNoun(s.slice(1), true)}`) : s));
  return join(words.length > max ? [...words.slice(0, max), `${words.length - max} more`] : words);
}
/** One page's section changes, each in a sentence. `page` is how the page is named: "your home page" or
 *  “Contact”. `stack` says what changed inside a Blocks section (lib/diff.ts stackChange). */
export function sectionSentences(c: SectionChanges, page: string, say: { quote: (s: string) => string; key: (v: unknown) => string; stack: (a: Sec, b: Sec) => string }): string[] {
  const out: string[] = [], N = (l: Sec[]) => names(l, say.quote);
  const line = (l: Sec[], one: string, more: string, rest: string) => { if (l.length) out.push(`${cap(N(l))} ${l.length === 1 ? one : more} ${rest} ${page}.`); };
  line(c.added, 'is', 'are', 'added to');
  line(c.started, 'now shows', 'now show', 'on');
  const alike = new Map<string, { parts: string[]; list: Sec[] }>(), days: Sec[] = [];
  for (const [a, b] of c.changed) {
    const ta = sectionTitle(a), tb = sectionTitle(b), stack = kind(b) === 'stack', before = out.length + days.length;
    if (['show_from', 'show_until'].some((k) => (a[k] || '') !== (b[k] || ''))) days.push(b);
    if (stack) { if (say.key({ ...a, id: 0, show_from: 0, show_until: 0 }) !== say.key({ ...b, id: 0, show_from: 0, show_until: 0 })) out.push(say.stack(a, b)); continue; }
    if (ta && tb && ta !== tb) out.push(`${say.quote(ta)} is renamed ${say.quote(tb)} on ${page}.`);
    const found = sectionParts(a, b, say.key), parts: string[] = [];
    const count = (v: unknown, test: (k: string, x: unknown) => boolean, k = ''): number => (test(k, v) ? 1 : v && typeof v === 'object' ? Object.entries(v).reduce((n, [q, x]) => n + count(x, test, Array.isArray(v) ? k : q), 0) : 0);
    const many = (test: (k: string, x: unknown) => boolean) => Math.max(count(a, test), count(b, test)) > 1;
    if (found.has('words')) parts.push('words');
    if (found.has('photo')) parts.push(many((_k, x) => pic(x)) ? 'photos' : 'photo');
    if (found.has('link')) parts.push(many((k, x) => LINK.has(k) && typeof x === 'string' && !!x) ? 'links' : 'link');
    for (const p of ['reviews', 'settings', 'look']) if (found.has(p)) parts.push(p);
    // two that differ are never passed over: with no part to name, and nothing said of them yet, the section "changes"
    if (!parts.length && (out.length + days.length > before || say.key(shown(a)) === say.key(shown(b)))) continue;
    const g = alike.get(parts.join()) || { parts, list: [] }; g.list.push(b); alike.set(parts.join(), g);
  }
  for (const { parts, list } of alike.values()) {
    if (!parts.length) { line(list, 'changes', 'change', 'on'); continue; }
    const one = parts.length === 1 && ['look', 'photo', 'link'].includes(parts[0]);
    out.push(`The ${join(parts)} ${parts.includes('look') || parts.includes('settings') ? 'of' : 'in'} ${N(list)} ${one ? 'changes' : 'change'} on ${page}.`);
  }
  if (days.length) out.push(`When ${N(days)} ${days.length === 1 ? 'shows' : 'show'} on ${page} changes.`);
  line(c.moved, 'moves', 'move', 'to another place on');
  line(c.stopped, 'no longer shows', 'no longer show', 'on');
  line(c.removed, 'is', 'are', 'removed from');
  return out;
}
