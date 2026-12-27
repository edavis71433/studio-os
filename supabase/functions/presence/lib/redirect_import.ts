// ── Builder list item 156: bring in a whole list of old page addresses at once ──
// Moving a client from Wix, Squarespace or WordPress used to mean typing every old
// address and its new home one at a time. Now a pasted list (or a spreadsheet saved as
// CSV) comes in at once, each line read as "old address, where it goes now", and the
// old website's own page list (its sitemap) can be read to suggest the matches. Every
// line says what will happen before anything is saved. Pure: no I/O here.
//
// The rules publishing already keeps (lib/manifest_validate.ts) are kept here too, so an
// import can never leave a site that won't publish: at most 500 forwards, no forward that
// points at itself, and no chains (a forward never lands on another forward's old
// address; an import that would make one goes straight to the final page instead).

import { forwardsInForce, REDIRECT_CAP } from './forwards.ts';

export { REDIRECT_CAP };
export const IMPORT_MAX_LINES = 1000;
// Builder item 524: the host matches an address exactly as it is written (its paths are
// case-sensitive), so an old address keeps its capital letters: /About-Us is not /about-us.
const OLD_OK = /^\/[A-Za-z0-9\-/_.~%]{0,200}$/;
const NEW_OK = /^\/[a-z0-9\-/_.~%#]{0,200}$/;
/** Item 524: an old address with a "?" part is forwarded by the names before each "=" (the
 *  host matches a name, not its value), at most four of them. */
export const QUERY_NAMES_MAX = 4;
const QUERY_NAME = /^[A-Za-z0-9_-]{1,40}$/;
/** Item 524: folders that hold this site's own files and posts. A folder rule over one of them
 *  would send real pages away, since every forward is forced past the files there. */
export const OWN_FOLDERS = ['/updates/', '/img/', '/files/', '/fonts/', '/assets/', '/v/', '/.well-known/'];

export interface ImportPair { line: number; from: string; to: string }
export interface ParseProblem { line: number; text: string; reason: string }

/** One CSV row's cells, quotes and doubled quotes understood. */
function csvCells(line: string): string[] {
  const out: string[] = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',' || c === ';') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out.map((x) => x.trim());
}
/** The two addresses on one line: tab, comma or semicolon (a spreadsheet), an arrow, or spaces. */
export function splitLine(line: string): string[] {
  const s = line.trim();
  if (s.includes('\t')) return s.split('\t').map((x) => x.trim()).filter(Boolean);
  if (/[,;]/.test(s)) return csvCells(s).filter(Boolean);
  if (/→|->|=>/.test(s)) return s.split(/\s*(?:→|->|=>)\s*/).map((x) => x.trim()).filter(Boolean);
  return s.split(/\s+/).filter(Boolean);
}
const looksLikeAddress = (v: string) => /^(https?:\/\/|\/|www\.)/i.test(v) || /^[a-z0-9-]+(\.[a-z0-9-]+)+\//i.test(v);
/** Builder item 732 (review Dec 13, L08 #9): a first line is a heading only when it reads like one:
 *  no slash, dot, hyphen or underscore in either cell, and a heading's word in one ("Old URL",
 *  "from", "Where it goes"). "about-us, about" is a pair of bare names, old addresses everywhere else. */
const HEADING_WORD = /\b(?:old|new|url|urls|from|to|address|addresses|link|links|path|paths|page|pages|redirect|redirects|forward|forwards|source|destination|target|before|after|where|goes)\b/i;
// (PR 703 review S8: both cells must read as a heading's words, and a line left out says so in the plan)
const looksLikeHeading = (cells: string[]) => cells.length >= 2 && cells.slice(0, 2).every((c) => !looksLikeAddress(c) && !/[/.\-_]/.test(c) && HEADING_WORD.test(c));

/** Read a pasted list or a CSV file's text. A first line that reads as a heading ("Old URL,
 *  New URL") is left out; a line starting with # is a note. Past IMPORT_MAX_LINES, the lines not
 *  read are counted in one problem row, so the plan says so (item 732). */
export function parseRedirectList(text: unknown): { pairs: ImportPair[]; problems: ParseProblem[] } {
  const pairs: ImportPair[] = [], problems: ParseProblem[] = [];
  const all = String(text ?? '').replace(/^﻿/, '').split(/\r?\n/);
  const lines = all.slice(0, IMPORT_MAX_LINES);
  const unread = all.slice(IMPORT_MAX_LINES).filter((x) => x.trim() && !x.trim().startsWith('#')).length;
  let first = true;
  lines.forEach((raw, i) => {
    const t = raw.trim();
    if (!t || t.startsWith('#')) return;
    const cells = splitLine(t);
    if (first) { first = false; if (looksLikeHeading(cells)) { problems.push({ line: i + 1, text: t.slice(0, 200), reason: 'Read as the list’s heading and left out. If it is an old address and where it goes, put a heading line above it.' }); return; } }
    if (cells.length < 2) { problems.push({ line: i + 1, text: t.slice(0, 200), reason: 'Needs two addresses: the old one, then where it goes now.' }); return; }
    pairs.push({ line: i + 1, from: cells[0], to: cells[1] });
  });
  if (unread) problems.push({ line: IMPORT_MAX_LINES + 1, text: `Lines ${IMPORT_MAX_LINES + 1} on`, reason: `${unread} more ${unread === 1 ? 'line was' : 'lines were'} not read: a list takes ${IMPORT_MAX_LINES.toLocaleString('en-US')} lines at most. Add the rest as a second list.` });
  return { pairs, problems };
}

/** The names in a "?" part, in order and once each; null when one can't be forwarded. */
function queryNames(search: string): string[] | null {
  const q = String(search || '').replace(/^\?/, '');
  if (!q) return [];
  const names: string[] = [];
  for (const part of q.split('&')) {
    if (!part) continue;
    let name = part.split('=')[0];
    try { name = decodeURIComponent(name); } catch { return null; }
    if (!QUERY_NAME.test(name)) return null;
    if (!names.includes(name)) names.push(name);
  }
  return names.length <= QUERY_NAMES_MAX ? names : null;
}

/** An old address, cleaned to what the forward listens on: a full address keeps only its path,
 *  and a page (not a file like /menu.pdf) ends in a slash. Item 524 (Nov 30 2026): the letters
 *  keep their case, since the host matches an address exactly as written; an address with a
 *  "?" part listens on its path and the names after the "?" (/?p=12 becomes /?p: the host
 *  can't tell /?p=12 from /?p=13); and an address ending in /* is a folder rule, one line for
 *  every address under that folder (/blog/*). */
export function normalizeOldPath(raw: unknown): { ok: true; path: string } | { ok: false; reason: string } {
  let s = String(raw ?? '').trim();
  if (!s) return { ok: false, reason: 'The old address is empty.' };
  if (/^www\./i.test(s) || /^[a-z0-9-]+(\.[a-z0-9-]+)+[/?]/i.test(s)) s = 'https://' + s;
  if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^https?:\/\//i.test(s)) return { ok: false, reason: 'That isn’t a web address.' };
  let u: URL;
  try { u = /^https?:\/\//i.test(s) ? new URL(s) : new URL(s.startsWith('/') ? s : '/' + s, 'https://old.invalid'); } catch { return { ok: false, reason: 'That address can’t be read.' }; }
  let p = u.pathname;
  const names = queryNames(u.search);
  if (names === null) return { ok: false, reason: `An address with a ? part can be forwarded when the words before each = are letters and numbers, at most ${QUERY_NAMES_MAX} of them.` };
  if (/\/\*$/.test(p)) {
    if (names.length) return { ok: false, reason: 'A folder rule can’t have a ? part.' };
    const dir = p.slice(0, -1);
    if (dir === '/') return { ok: false, reason: 'That would forward every address on the site. Name the old folder, like /blog/*.' };
    if (dir.includes('*') || /\/\/|\/\.\.?(\/|$)/.test(dir) || !OLD_OK.test(dir)) return { ok: false, reason: 'Old addresses use letters, numbers, dashes, underscores and dots.' };
    return { ok: true, path: dir + '*' };
  }
  if (p.includes('*')) return { ok: false, reason: 'A * works only at the end, after a folder: /blog/* forwards every address under /blog/.' };
  if (p === '/' && !names.length) return { ok: false, reason: 'The old home page needs no forward: the new one is at the same address.' };
  if (/\/\/|\/\.\.?(\/|$)/.test(p)) return { ok: false, reason: 'That address has an empty or a dot part.' };
  if (!/\.[A-Za-z0-9]{1,5}$/.test(p) && !p.endsWith('/')) p += '/';
  if (!OLD_OK.test(p)) return { ok: false, reason: 'Old addresses use letters, numbers, dashes, underscores and dots.' };
  return { ok: true, path: names.length ? `${p}?${names.join('&')}` : p };
}

/** The parts of a forward's old address (item 524): its path, the names after the "?", and the
 *  folder when it is a folder rule (/blog/* has the folder /blog/). Pure. */
export function forwardShape(from: string): { path: string; names: string[]; folder: string | null } {
  const s = String(from || '');
  const q = s.indexOf('?');
  const path = q >= 0 ? s.slice(0, q) : s;
  const names = q >= 0 ? s.slice(q + 1).split('&').filter(Boolean) : [];
  return { path, names, folder: path.endsWith('/*') ? path.slice(0, -1) : null };
}
/** Does a folder rule's folder (/blog/) hold this address? Only addresses under it, not the
 *  folder's own address: the host doesn't promise that /blog/* answers /blog/ itself. */
export function folderHolds(folder: string, path: string): boolean {
  const p = String(path || '').split('?')[0].split('#')[0];
  return p.startsWith(folder) && p.length > folder.length;
}
/** One line of the site's _redirects file, in the host's own words (item 524). A plain forward
 *  is the line it always was; a "?" forward names each word after the "?" (id=:q1); a folder
 *  rule sends everything under it to one page, or to the same name under another folder
 *  (/updates/* becomes /updates/:splat). Every forward is forced (the "!"), as item 270 set. */
export function forwardLine(from: string, to: string): string {
  const f = forwardShape(from);
  const dest = f.folder && to.endsWith('/*') ? to.slice(0, -1) + ':splat' : to;
  if (f.folder) return `${f.path}  ${dest}  301!`;
  if (f.names.length) return `${f.path}  ${f.names.map((n, i) => `${n}=:q${i + 1}`).join(' ')}  ${dest}  301!`;
  return `${from}  ${dest}  301!`;
}
/** The order the host reads them in (the first that matches wins): "?" forwards first, since a
 *  plain forward of the same path would also catch them; then plain forwards; then folder
 *  rules, the deepest folder first. The order within each kind is kept. Pure. */
export function orderForwards<T extends { from_path: string }>(rows: T[]): T[] {
  const rank = (r: T) => { const f = forwardShape(r.from_path); return f.folder ? 2 : f.names.length ? 0 : 1; };
  return rows.map((r, i) => ({ r, i, k: rank(r) }))
    .sort((a, b) => a.k - b.k || (a.k === 2 ? b.r.from_path.length - a.r.from_path.length : 0) || a.i - b.i)
    .map((x) => x.r);
}

/** Where it goes now: a page here (/services/), or a full https:// address. A full address
 *  on this site's own hosts becomes its path, so it keeps working if the domain changes.
 *  Item 524: a folder rule may end its target in /* ("the same name under /updates/"). */
export function normalizeNewTarget(raw: unknown, ownHosts: string[] = []): { ok: true; to: string } | { ok: false; reason: string } {
  let s = String(raw ?? '').trim();
  if (!s) return { ok: false, reason: 'Where it goes now is empty.' };
  if (/^www\./i.test(s)) s = 'https://' + s;
  if (/^https?:\/\//i.test(s)) {
    let u: URL; try { u = new URL(s); } catch { return { ok: false, reason: 'That new address can’t be read.' }; }
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    if (ownHosts.map((h) => h.toLowerCase().replace(/^www\./, '')).includes(host)) s = u.pathname + u.hash;
    else if (u.protocol !== 'https:') return { ok: false, reason: 'Send visitors to an https:// address, or to one of your pages.' };
    else return { ok: true, to: u.toString() };
  }
  if (!s.startsWith('/')) s = '/' + s;
  if (/^\/[^*#]*\/\*$/.test(s)) {
    const dir = s.slice(0, -1).toLowerCase();
    if (dir === '/' || /\/\/|\/\.\.?(\/|$)/.test(dir) || !NEW_OK.test(dir)) return { ok: false, reason: 'Send visitors to one of your pages (like /services/) or a full https:// address.' };
    return { ok: true, to: dir + '*' };
  }
  const [p, hash] = s.split('#');
  let path = p.toLowerCase();
  if (!/\.[a-z0-9]{1,5}$/.test(path) && !path.endsWith('/')) path += '/';
  const to = hash ? `${path}#${hash}` : path;
  if (/\/\/|\/\.\.?(\/|$)/.test(path) || !NEW_OK.test(to)) return { ok: false, reason: 'Send visitors to one of your pages (like /services/) or a full https:// address.' };
  return { ok: true, to };
}

export type Verdict = 'add' | 'replace' | 'same' | 'skip';
export interface PlanRow { line: number; from: string; to: string; verdict: Verdict; reason?: string; note?: string }
export interface ImportPlan {
  rows: PlanRow[];
  add: number; replace: number; same: number; skipped: number;
  /** forwards already there whose page is now itself forwarded: they point straight at the final page */
  repoint: Array<{ id: string; from: string; to: string }>;
  total_after: number;
}

/** What each line will do, before anything is saved. `existing` are the site's forwards;
 *  `ownPages` the addresses of its own pages (a forward from one would hide it). Item 524: a
 *  folder rule (/blog/*) may not cover one of the site's own pages or folders, and nothing may
 *  land on an address a folder rule forwards again; a "?" forward may sit on a page's own
 *  address (/?p catches only addresses that carry ?p), but never sends visitors back to it. */
export function planImport(input: {
  pairs: ImportPair[]; problems?: ParseProblem[];
  existing: Array<{ id: string; from_path: string; to_path: string }>;
  ownPages: Iterable<string>; ownHosts?: string[]; cap?: number;
  /** builder item 963: where the site's own pages are now (lib/forwards.ts pageAddresses). A forward from one of them waits, so nothing is sent on by it */
  pagesNow?: Iterable<string>;
}): ImportPlan {
  const cap = input.cap ?? REDIRECT_CAP;
  const own = new Set([...input.ownPages].map((p) => String(p).toLowerCase()));
  const rows: PlanRow[] = (input.problems || []).map((p) => ({ line: p.line, from: p.text, to: '', verdict: 'skip' as Verdict, reason: p.reason }));
  const firstLine = new Map<string, number>();
  const fresh: PlanRow[] = [];
  for (const p of input.pairs) {
    const f = normalizeOldPath(p.from);
    if (!f.ok) { rows.push({ line: p.line, from: String(p.from), to: String(p.to), verdict: 'skip', reason: f.reason }); continue; }
    const t = normalizeNewTarget(p.to, input.ownHosts || []);
    if (!t.ok) { rows.push({ line: p.line, from: f.path, to: String(p.to), verdict: 'skip', reason: t.reason }); continue; }
    const shape = forwardShape(f.path);
    if (t.to.endsWith('/*') && !shape.folder) { rows.push({ line: p.line, from: f.path, to: t.to, verdict: 'skip', reason: 'Only a folder rule (an old address ending in /*) can send visitors to the same name in another folder.' }); continue; }
    if (shape.folder) {
      const dir = shape.folder.toLowerCase();
      const hidden = [...own].find((pg) => pg !== '/' && (pg === dir || pg.startsWith(dir))) || OWN_FOLDERS.find((o) => o.startsWith(dir) || dir.startsWith(o));
      if (hidden) { rows.push({ line: p.line, from: f.path, to: t.to, verdict: 'skip', reason: `That folder holds ${hidden === dir ? 'a page' : 'pages'} on this site (${hidden}); a folder rule would send ${hidden === dir ? 'it' : 'them'} away.` }); continue; }
      const toDir = t.to.endsWith('/*') ? t.to.slice(0, -1) : t.to.split('#')[0];
      if (t.to.startsWith('/') && toDir.startsWith(shape.folder)) { rows.push({ line: p.line, from: f.path, to: t.to, verdict: 'skip', reason: 'It would send visitors round in a circle inside the same folder.' }); continue; }
    } else if (!shape.names.length && own.has(f.path)) { rows.push({ line: p.line, from: f.path, to: t.to, verdict: 'skip', reason: 'That’s the address of a page on this site; a forward would hide it.' }); continue; }
    const back = shape.names.length ? shape.path : f.path;
    if (t.to === back || t.to.split('#')[0] === back) { rows.push({ line: p.line, from: f.path, to: t.to, verdict: 'skip', reason: shape.names.length ? 'It would send visitors back to the same address.' : 'It points at itself.' }); continue; }
    if (firstLine.has(f.path)) { rows.push({ line: p.line, from: f.path, to: t.to, verdict: 'skip', reason: `Listed twice; line ${firstLine.get(f.path)} keeps it.` }); continue; }
    firstLine.set(f.path, p.line);
    fresh.push({ line: p.line, from: f.path, to: t.to, verdict: 'add' });
  }
  // the whole set as it would stand: what's there, with this list on top
  const map = new Map<string, string>();
  for (const e of forwardsInForce(input.existing, input.pagesNow || [])) map.set(String(e.from_path), String(e.to_path));
  for (const r of fresh) map.set(r.from, r.to);
  const finalOf = (to: string): string | null => {
    let cur = to; const seen = new Set<string>();
    while (map.has(cur.split('#')[0])) {
      if (seen.has(cur)) return null;
      seen.add(cur); cur = map.get(cur.split('#')[0]) as string;
    }
    return cur;
  };
  // item 524: the folders forwarded once this list is in (what's there and what's new)
  const folders = [...map.keys()].map((k) => forwardShape(k).folder).filter((x): x is string => !!x);
  const forwardedAgain = (to: string, from: string) => {
    if (!to.startsWith('/')) return null;
    const own0 = forwardShape(from).folder;
    const probe = to.endsWith('/*') ? to.slice(0, -1) + 'x' : to;
    return folders.find((fd) => fd !== own0 && folderHolds(fd, probe)) || null;
  };
  const existingByFrom = new Map(input.existing.map((e) => [String(e.from_path), e]));
  let adds = 0;
  const room = Math.max(0, cap - input.existing.length);
  for (const r of fresh) {
    const end = finalOf(r.to);
    if (end === null || end.split('#')[0] === r.from) { rows.push({ ...r, verdict: 'skip', reason: 'It would go round in a circle with another forward.' }); map.delete(r.from); continue; }
    if (end !== r.to) { r.note = `Goes straight to ${end}: a forward already sends ${r.to.split('#')[0]} there.`; r.to = end; }
    const again = forwardedAgain(r.to, r.from);
    if (again) { rows.push({ ...r, verdict: 'skip', reason: `${r.to.split('#')[0]} is under the folder rule ${again}*, which forwards it again. Send it to the final page.` }); map.delete(r.from); continue; }
    const fd = forwardShape(r.from).folder;
    const into = fd ? input.existing.filter((e) => !forwardShape(String(e.from_path)).folder && folderHolds(fd, String(e.to_path))).length : 0;
    if (into) { rows.push({ ...r, verdict: 'skip', reason: `${into} forward${into === 1 ? '' : 's'} already send${into === 1 ? 's' : ''} visitors into ${fd}; a folder rule there would forward them twice. Change ${into === 1 ? 'it' : 'them'} first.` }); map.delete(r.from); continue; }
    const was = existingByFrom.get(r.from);
    if (was) {
      if (String(was.to_path) === r.to) rows.push({ ...r, verdict: 'same', note: 'Already forwards there.' });
      else rows.push({ ...r, verdict: 'replace', note: `Replaces the forward to ${was.to_path}.` });
      continue;
    }
    if (adds >= room) { rows.push({ ...r, verdict: 'skip', reason: `A site keeps at most ${cap} forwards.` }); map.delete(r.from); continue; }
    if (r.to.startsWith('/') && !r.to.endsWith('/*') && !own.has(r.to.split('#')[0]) && r.to !== '/') r.note = r.note || 'Not a page on this site yet.';
    adds++;
    rows.push(r);
  }
  // forwards already there that land on an address this list now forwards: straight to the end
  const repoint: ImportPlan['repoint'] = [];
  for (const e of input.existing) {
    if (fresh.some((r) => r.from === String(e.from_path))) continue;
    const to = String(e.to_path);
    if (!to.startsWith('/') || !fresh.some((r) => r.from === to.split('#')[0])) continue;
    const end = finalOf(to);
    if (end && end !== to && end.split('#')[0] !== String(e.from_path)) repoint.push({ id: e.id, from: String(e.from_path), to: end });
  }
  rows.sort((a, b) => a.line - b.line);
  const count = (v: Verdict) => rows.filter((r) => r.verdict === v).length;
  return { rows, add: count('add'), replace: count('replace'), same: count('same'), skipped: count('skip'), repoint, total_after: input.existing.length + count('add') };
}

// ── suggestions from the old website's own page list ──
const SAME: Record<string, string> = {
  'about-us': 'about', 'about-me': 'about', 'our-story': 'about', 'who-we-are': 'about', 'contact-us': 'contact', 'get-in-touch': 'contact',
  'our-team': 'team', 'meet-the-team': 'team', 'our-services': 'services', 'what-we-do': 'services', 'faqs': 'faq', 'frequently-asked-questions': 'faq',
  'our-menu': 'menu', 'menus': 'menu', 'book': 'booking', 'book-now': 'booking', 'book-online': 'booking', 'blog': 'updates', 'news': 'updates',
  'gallery': 'photos', 'portfolio': 'work', 'testimonials': 'reviews',
};
const BLOGGY = /^\/(blog|post|posts|news|articles|journal|updates)\//;
const tokens = (s: string) => String(s || '').toLowerCase().replace(/\.[a-z0-9]{1,5}$/, '').split(/[^a-z0-9]+/).filter((t) => t && !['the', 'and', 'a', 'of', 'our', 'us', 'page', 'html', 'php', 'index'].includes(t));

/** For each old address, the closest page here (by its words), the updates page for an old
 *  blog post, or the home page; with how sure the match is. Old addresses this site already
 *  has are left out: they keep working without a forward. */
export function suggestTargets(oldPaths: string[], pages: Array<{ path: string; title?: string }>): Array<{ from: string; to: string; sure: boolean }> {
  const ownPaths = new Set(pages.map((p) => p.path.toLowerCase()));
  const hasUpdates = ownPaths.has('/updates/');
  const out: Array<{ from: string; to: string; sure: boolean }> = [];
  const seen = new Set<string>();
  for (const raw of oldPaths) {
    const f = normalizeOldPath(raw);
    if (!f.ok || ownPaths.has(f.path) || seen.has(f.path) || forwardShape(f.path).folder) continue;
    seen.add(f.path);
    const segs = forwardShape(f.path).path.split('/').filter(Boolean);
    const last = segs[segs.length - 1] || '';
    const alias = SAME[last.replace(/\.[a-z0-9]{1,5}$/, '')];
    let best: { path: string; score: number } | null = null;
    for (const p of pages) {
      if (p.path === '/') continue;
      const slug = p.path.split('/').filter(Boolean).pop() || '';
      if (alias && slug === alias) { best = { path: p.path, score: 1 }; break; }
      const a = new Set(tokens(last)), b = new Set([...tokens(slug), ...tokens(p.title || '')]);
      if (!a.size || !b.size) continue;
      const shared = [...a].filter((t) => b.has(t)).length;
      const score = shared / Math.max(a.size, Math.min(b.size, 3));
      if (!best || score > best.score) best = { path: p.path, score };
    }
    if (best && best.score >= 0.5) out.push({ from: f.path, to: best.path, sure: best.score >= 0.99 || !!alias });
    else if (BLOGGY.test(f.path) && hasUpdates) out.push({ from: f.path, to: '/updates/', sure: false });
    else out.push({ from: f.path, to: '/', sure: false });
  }
  return out;
}

// An old website's own files can be broken, or made to be slow, so each of these reads its text once, whatever is in it.
/** The page lists a robots.txt names. Line by line: looked for across lines, a file of empty ones took minutes. */
export const robotsLists = (txt: string): string[] => [...txt.matchAll(/^[ \t\uFEFF]*sitemap:[ \t]*(\S+)/gim)].map((m) => m[1]);
/** What stands in each <url> of a page list. Cut at every </url>: openings that never end were each looked for to the last letter. */
export const sitemapEntries = (xml: string): string[] => xml.split(/<\/url>/i).slice(0, -1).flatMap((x) => (/<url>([\s\S]*)$/i.exec(x) || []).slice(1));
/** The page addresses in a sitemap (or the child sitemaps of a sitemap index). */
export function sitemapLocs(xml: string): { pages: string[]; children: string[] } {
  const locs = [...String(xml || '').matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1].replace(/&amp;/g, '&'));
  return /<sitemapindex[\s>]/i.test(xml) ? { pages: [], children: locs } : { pages: locs, children: [] };
}
