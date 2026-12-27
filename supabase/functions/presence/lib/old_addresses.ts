// ── Moving a website over, and the old addresses on launch day (builder items 522 and 524) ──
// Nov 29 2026 whole-product check, going-live gaps 2 and 4. A client marked Hosted
// elsewhere could not get a site here (Create website refused them), and on launch day
// nothing caught an old page address that landed nowhere: the old site's page list was read
// live and never kept, so once the domain moved it could no longer be read; nothing tested
// each old address after the switch; and the visits to the "not found" page were counted as
// ordinary page views, so nothing listed the addresses people tried that weren't there.
//
// This file is the pure part: which old addresses are kept and how they are written, what
// each one does on the new site from the site's own pages and forwards ("on paper"), what a
// live check of one found, which "not found" visits are worth showing, what the old home page
// carries that the new one needs (Google's and Bing's proof codes, the analytics tags), and
// the steps of a move in the order they happen. routes/old_addresses.ts does the reading and
// writing. Nothing here fetches, writes or reads the clock.
import { normalizeOldPath, forwardShape, folderHolds, OWN_FOLDERS } from './redirect_import.ts';
import { dayWords } from './day_in.ts';

/** The most old page addresses one site keeps (an old blog can be long; forwards stay at 500). */
export const OLD_PAGES_MAX = 2000;
/** How many old addresses one press of "Check every old address" asks about at once. */
export const CHECK_BATCH = 25;
/** "Addresses people tried last week": how many days back. */
export const MISSED_DAYS = 7;

/** An old page's address as it is kept: its path and "?" part exactly as the old site wrote
 *  them (the host matches capital letters and all), with no fragment, at most 300 characters.
 *  The old home page is never kept: the new home page answers at the same address. Null when
 *  it isn't an address on a site. Pure. */
export function keptAddress(raw: unknown): string | null {
  const s = String(raw ?? '').trim();
  if (!s || s.length > 600 || /\s/.test(s)) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^https?:\/\//i.test(s)) return null;   // mailto:, tel:, javascript:
  let u: URL;
  try { u = /^https?:\/\//i.test(s) ? new URL(s) : new URL(s.startsWith('/') ? s : '/' + s, 'https://old.invalid'); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const out = u.pathname + (u.search.length > 1 ? u.search : '');
  if (out === '/' || out.length > 300 || !out.startsWith('/') || out.startsWith('//')) return null;
  return out;
}

export type PaperState = 'page' | 'forward' | 'none';
/** What an old address does on the new site, from the site's own pages and forwards, without
 *  asking the host: it is one of the site's pages, a forward sends it on, or nothing answers.
 *  The live check (checkVerdict) is the proof; this is the answer before anything is published.
 *  `own` holds the site's page addresses as the host serves them (lower case, with a slash).
 *  Pure. */
export function paperState(oldAddress: string, own: ReadonlySet<string>, forwards: ReadonlyArray<{ from_path: string; to_path: string }>): { state: PaperState; to: string | null } {
  const n = normalizeOldPath(oldAddress);
  if (!n.ok) return { state: oldAddress === '/' ? 'page' : 'none', to: null };
  const shape = forwardShape(n.path);
  const exact = forwards.find((f) => f.from_path === n.path);
  if (exact) return { state: 'forward', to: exact.to_path };
  if (shape.names.length) {
    // a "?" forward for other names doesn't catch it; the plain address answers as it would
    const plain = forwards.find((f) => f.from_path === shape.path);
    if (plain) return { state: 'forward', to: plain.to_path };
    if (own.has(shape.path)) return { state: 'page', to: shape.path };
  } else if (own.has(n.path)) return { state: 'page', to: n.path };
  const folder = forwards.find((f) => { const fd = forwardShape(f.from_path).folder; return !!fd && folderHolds(fd, shape.path); });
  if (folder) return { state: 'forward', to: folder.to_path };
  return { state: 'none', to: null };
}

export type CheckState = 'page' | 'forwards' | 'missing' | 'error';
export interface Hop { url: string; status: number; location: string | null }
/** What the live check of one old address found, from the answers it got (each hop of a
 *  redirect, in order; the last one is where it stopped). A page that answered at once is a
 *  page; an answer after a redirect is a forward, landing where it stopped (a forward to
 *  another website stops at its first hop there, which is never fetched); "not found" is a
 *  miss; anything else (a server error, no answer) is said as such. Pure. */
export function checkVerdict(hops: ReadonlyArray<Hop>, ownHosts: ReadonlyArray<string>): { state: CheckState; lands_at: string } {
  if (!hops.length) return { state: 'error', lands_at: '' };
  const last = hops[hops.length - 1];
  const mine = new Set(ownHosts.map((h) => h.toLowerCase()));
  const where = (url: string) => { try { const u = new URL(url); return mine.has(u.hostname.toLowerCase()) ? u.pathname + u.search : u.href; } catch { return url; } };
  if (last.status >= 300 && last.status < 400 && last.location) {
    let next = '';
    try { next = new URL(last.location, last.url).href; } catch { return { state: 'error', lands_at: '' }; }
    let host = ''; try { host = new URL(next).hostname.toLowerCase(); } catch { /* */ }
    return mine.has(host) ? { state: 'error', lands_at: where(next) } : { state: 'forwards', lands_at: next };
  }
  if (last.status === 404 || last.status === 410) return { state: 'missing', lands_at: hops.length > 1 ? where(last.url) : '' };
  if (last.status >= 200 && last.status < 300) return hops.length > 1 ? { state: 'forwards', lands_at: where(last.url) } : { state: 'page', lands_at: where(last.url) };
  return { state: 'error', lands_at: '' };
}

// Addresses that robots and attackers try on every website, not old pages of this one.
const PROBE = /(^|\/)(wp-admin|wp-login\.php|xmlrpc\.php|wp-config|wp-json|wp-includes|phpmyadmin|pma|cgi-bin|\.env|\.git|\.aws|\.ds_store|\.well-known|server-status|actuator|vendor\/phpunit|phpinfo|shell\.php|config\.php|admin\.php|setup\.php|install\.php|autodiscover|ecp|owa|remote\/login|boaform)(\/|$|\.)/i;
/** Is a "not found" visit a robot's probe (wp-login.php, .env, …) rather than an old page? Pure. */
export function isProbe(path: string): boolean {
  const p = String(path || '');
  return !p.startsWith('/') || p.length > 200 || PROBE.test(p) || /\.(php|asp|aspx|jsp|cgi|sql|bak|ini|log|yml|yaml|zip|tar|gz)$/i.test(p) && !/^\/index\.php$/i.test(p);
}

export interface Missed { path: string; tries: number; people: number; last_at: string }
/** "Addresses people tried last week that are not here": the "not found" visits of the week,
 *  one line per address with how many tries and how many people, the most tried first. An
 *  address that now has a forward, or that is a page again, is left out, and so are robots'
 *  probes. At most `max`. Pure. */
export function missedAddresses(rows: ReadonlyArray<{ path: string; visitor_hash?: string | null; ts: string }>, own: ReadonlySet<string>, forwards: ReadonlyArray<{ from_path: string; to_path: string }>, max = 50): Missed[] {
  const by = new Map<string, { tries: number; people: Set<string>; last: string }>();
  for (const r of rows) {
    const path = String(r.path || '');
    if (!path || isProbe(path)) continue;
    const e = by.get(path) || { tries: 0, people: new Set<string>(), last: '' };
    e.tries++; if (r.visitor_hash) e.people.add(String(r.visitor_hash));
    if (String(r.ts) > e.last) e.last = String(r.ts);
    by.set(path, e);
  }
  const out: Missed[] = [];
  for (const [path, e] of by) {
    if (paperState(path, own, forwards).state !== 'none') continue;
    out.push({ path, tries: e.tries, people: Math.max(1, e.people.size), last_at: e.last });
  }
  return out.sort((a, b) => b.people - a.people || b.tries - a.tries || (a.last_at < b.last_at ? 1 : -1)).slice(0, max);
}

/** "Every blog post needs its own line" (item 524): five or more suggested lines under the same
 *  old folder that all go to the same place become one folder rule (/blog/* to /updates/),
 *  marked unsure so it is looked at before it is brought in. A folder that holds one of this
 *  site's own pages or folders, or whose addresses go to different places, stays line by line.
 *  Pure. */
export function foldFolders<L extends { from: string; to: string; sure: boolean }>(lines: L[], own: ReadonlySet<string> = new Set(), min = 5): Array<L | { from: string; to: string; sure: boolean; folds: number }> {
  const groups = new Map<string, number[]>();
  lines.forEach((l, i) => {
    const sh = forwardShape(l.from);
    if (sh.names.length || sh.folder) return;
    const segs = sh.path.split('/').filter(Boolean);
    if (segs.length < 2) return;
    const dir = '/' + segs[0] + '/';
    if (!groups.has(dir)) groups.set(dir, []);
    groups.get(dir)!.push(i);
  });
  const drop = new Set<number>();
  const put = new Map<number, { from: string; to: string; sure: boolean; folds: number }>();
  for (const [dir, idx] of groups) {
    if (idx.length < min) continue;
    const to = lines[idx[0]].to;
    if (!idx.every((i) => lines[i].to === to) || to.startsWith(dir)) continue;
    const low = dir.toLowerCase();
    if (OWN_FOLDERS.some((o) => o.startsWith(low) || low.startsWith(o)) || [...own].some((p) => p !== '/' && p.startsWith(low))) continue;
    idx.forEach((i) => drop.add(i));
    put.set(idx[0], { from: dir + '*', to, sure: false, folds: idx.length });
  }
  const out: Array<L | { from: string; to: string; sure: boolean; folds: number }> = [];
  lines.forEach((l, i) => { const f = put.get(i); if (f) out.push(f); else if (!drop.has(i)) out.push(l); });
  return out;
}

/** What the old home page carries that the new site needs (item 525 shows them on the launch
 *  list): Google's and Bing's proof that the site is the owner's, and the analytics and ads
 *  tags. Read when the old page list is kept, since after the switch the old home page can't
 *  be read. Each kind once, at most four of each. Pure. */
export function oldHomeFacts(html: string): { google: string[]; bing: string[]; tags: string[] } {
  const s = String(html || '').slice(0, 400_000);
  const metaContent = (name: RegExp) => {
    const out: string[] = [];
    for (const m of s.matchAll(/<meta\b[^>]*>/gi)) {
      const tag = m[0];
      const nm = /\bname\s*=\s*["']?([^"'\s>]+)/i.exec(tag)?.[1] || '';
      const ct = /\bcontent\s*=\s*["']([^"']{4,120})["']/i.exec(tag)?.[1] || '';
      if (name.test(nm) && /^[A-Za-z0-9_\-+=/.]+$/.test(ct) && !out.includes(ct)) out.push(ct);
    }
    return out.slice(0, 4);
  };
  const tags: string[] = [];
  // builder item 707 (review L07 #6): Google tag ids (GT-) too, which were never read
  for (const m of s.matchAll(/\b(G-[A-Z0-9]{6,12}|GT-[A-Z0-9]{6,12}|GTM-[A-Z0-9]{4,10}|UA-\d{4,10}-\d{1,4}|AW-\d{6,12})\b/g)) if (!tags.includes(m[1]) && tags.length < 8) tags.push(m[1]);
  return { google: metaContent(/^google-site-verification$/i), bing: metaContent(/^msvalidate\.01$/i), tags };
}

export type StepState = 'done' | 'todo' | 'waiting';
export interface MoveStep { key: string; state: StepState; title: string; words: string; group?: 'outside' }
export interface MoveFacts {
  host: string;                           // the old site's address, as on file
  kept: number;                           // old page addresses kept
  keptAt: string | null;
  paperNone: number;                      // kept addresses that land nowhere yet, on paper
  published: boolean;                     // the new site has been published
  domain: string | null;                  // the domain this site answers on now, if any
  switched: boolean;                      // that domain is the old site's own (or its twin)
  checkedAt: string | null;               // the newest live check
  checkMissing: number;                   // addresses that check found landing nowhere
  checkedAfterSwitch: boolean;
  missedWeek: number;                     // addresses people tried last week that aren't here
  tz?: string | null;                     // the site's zone, for the days in the words
}
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const dayOn = (tz?: string | null) => (iso: string | null | undefined) => dayWords(iso, tz);   // builder item 735: on the site's own clock
/** The steps of moving a website here, in the order they happen, each from facts: keep the old
 *  page list, forward every old address, publish and look it over at the built-in address,
 *  switch the domain, check every old address, and watch the addresses people try. Pure. */
export function moveSteps(f: MoveFacts): { steps: MoveStep[]; done: number; total: number } {
  const steps: MoveStep[] = [], day = dayOn(f.tz);
  steps.push(f.kept
    ? { key: 'list', state: 'done', title: 'Keep the old site’s page list', words: `${plural(f.kept, 'page address', 'page addresses')} kept${f.keptAt ? ' on ' + day(f.keptAt) : ''}.` }
    : f.switched
      ? { key: 'list', state: 'todo', title: 'Keep the old site’s page list', words: `${f.host} points here now, so the old pages can’t be read any more. Paste the old addresses instead: Google Search Console’s Pages report lists them.` }
      : { key: 'list', state: 'todo', title: 'Keep the old site’s page list', words: `Read it now, while ${f.host} still shows the old site. After the switch it can’t be read.` });
  steps.push(!f.kept
    ? { key: 'forwards', state: 'waiting', title: 'Send every old address somewhere', words: 'Once the page list is kept, each old address shows where it will go.' }
    : f.paperNone
      ? { key: 'forwards', state: 'todo', title: 'Send every old address somewhere', words: `${plural(f.paperNone, 'old address has', 'old addresses have')} nowhere to go yet.` }
      : { key: 'forwards', state: 'done', title: 'Send every old address somewhere', words: 'Each old address lands on a page or a forward.' });
  steps.push(f.published
    ? { key: 'publish', state: 'done', title: 'Publish, and look it over at the built-in address', words: 'Published. The old site stays up until the switch.' }
    : { key: 'publish', state: 'todo', title: 'Publish, and look it over at the built-in address', words: 'Nobody finds the built-in address by chance. The old site stays up until the switch.' });
  steps.push(f.switched
    ? { key: 'switch', state: 'done', title: `Switch ${f.host} over`, words: `${f.domain || f.host} is connected here.` }
    : f.domain
      ? { key: 'switch', state: 'todo', title: `Switch ${f.host} over`, words: `This site answers on ${f.domain}, not ${f.host}. Connect ${f.host} when the client is ready.` }
      : { key: 'switch', state: f.published ? 'todo' : 'waiting', title: `Switch ${f.host} over`, words: `When the client says yes, connect ${f.host} on Domain & email. Until then nothing changes for their visitors.` });
  steps.push(!f.published || !f.kept
    ? { key: 'check', state: 'waiting', title: 'Check every old address', words: 'After publishing, each kept address is asked for, one by one, on the live site.' }
    : f.checkedAt && f.checkMissing
      ? { key: 'check', state: 'todo', title: 'Check every old address', words: `The check on ${day(f.checkedAt)} found ${plural(f.checkMissing, 'address', 'addresses')} landing nowhere.` }
      : f.checkedAt && (f.checkedAfterSwitch || !f.switched)
        ? { key: 'check', state: f.switched ? 'done' : 'todo', title: 'Check every old address', words: f.switched ? `Every old address lands on a page. Checked ${day(f.checkedAt)}.` : `Every old address lands on a page at the built-in address. Checked ${day(f.checkedAt)}. Check again on the day of the switch.` }
        : { key: 'check', state: 'todo', title: 'Check every old address', words: f.switched ? 'Check again now that the domain points here.' : 'Ask for each kept address on the live site, before the switch and again on the day.' });
  steps.push(!f.switched
    ? { key: 'tried', state: 'waiting', title: 'Watch the addresses people try', words: 'After the switch, the addresses visitors try that aren’t here are listed, each with Add a forward.' }
    : f.missedWeek
      ? { key: 'tried', state: 'todo', title: 'Watch the addresses people try', words: `${plural(f.missedWeek, 'address', 'addresses')} people tried last week ${f.missedWeek === 1 ? 'isn’t' : 'aren’t'} here.` }
      : { key: 'tried', state: 'done', title: 'Watch the addresses people try', words: 'Nobody tried an address that isn’t here last week.' });
  const done = steps.filter((s) => s.state === 'done').length;
  return { steps, done, total: steps.length };
}

/** Is the domain this site answers on the old site's own (the same name, or its "www." twin)? Pure. */
export function sameSiteName(a: string | null | undefined, b: string | null | undefined): boolean {
  const bare = (x: string | null | undefined) => String(x || '').toLowerCase().replace(/^https?:\/\//, '').replace(/[/?#].*$/, '').replace(/\.$/, '').replace(/^www\./, '');
  return !!bare(a) && bare(a) === bare(b);
}

// ── Builder item 525: what a launch has to do outside the site ──────────────────────────────
// The launch list never checked that the Google listing points at the new address, never
// carried over the old site's Google proof and analytics tags, never handed the new sitemap to
// Google and Bing, never looked at whether the client's mailboxes live at the old web host, and
// never said when the old host can be cancelled. Cancelling a host that holds the mailboxes or the
// domain's records takes the client's email down weeks after a launch that looked fine.
export const OLD_HOST_KEEP_DAYS = 30;
/** The builders an old site can be made with, by name (monitor/adapters.ts detects them). */
const PLATFORM_NAMES: Record<string, string> = { squarespace: 'Squarespace', wix: 'Wix', shopify: 'Shopify', webflow: 'Webflow', framer: 'Framer', wordpress: 'WordPress' };
export const platformName = (slug: unknown) => PLATFORM_NAMES[String(slug || '').toLowerCase()] || '';
export interface OutsideFacts {
  host: string;                              // the old site's address
  domain: string | null;                     // the domain this site answers on now
  switched: boolean; switchedAt: string | null; nowIso: string;
  listing: { connected: boolean; website: string | null };
  old: { read: boolean; google: string[]; bing: string[]; tags: string[]; platform: string };
  codes: { google: string; bing: string; tag: string };   // what this site carries now
  marks: { sitemap?: string | null; cancel?: string | null };
  mail: { has: boolean; provider: string | null; mx: string[] } | null;   // null: couldn't be read
  recordsAt: string;                         // the company that keeps the domain's records
  tz?: string | null;                        // the site's zone, for the days in the words
}
const hostOf = (u: string | null | undefined) => { try { return u ? new URL(/^https?:\/\//i.test(u) ? u : 'https://' + u).hostname.toLowerCase() : ''; } catch { return ''; } };
const bareOf = (d: string) => String(d || '').toLowerCase().replace(/^www\./, '');
/** The five lines outside the site, in the order they come up, each from facts. Pure. */
/** Builder item 633: mail companies the move card knows by their mail servers, beside the ones
 *  Studio OS keeps records for (platform/email_providers.ts). Only their names are said here: a
 *  mailbox at one of them is apart from the old web host. mx1.privateemail.com read as "may be the
 *  old web host". Null for a server we don't know. Pure. */
const MAIL_COMPANIES: ReadonlyArray<[RegExp, string]> = [
  [/(^|\.)privateemail\.com$/, 'Namecheap Private Email'],
  [/(^|\.)registrar-servers\.com$/, 'Namecheap’s email forwarding'],
  [/(^|\.)messagingengine\.com$/, 'Fastmail'],
  [/(^|\.)mail\.icloud\.com$/, 'iCloud Mail'],
  [/(^|\.)protonmail\.ch$/, 'Proton Mail'],
  [/(^|\.)yahoodns\.net$/, 'Yahoo Mail'],
  [/(^|\.)emailsrvr\.com$/, 'Rackspace Email'],
  [/(^|\.)improvmx\.com$/, 'ImprovMX'],
  [/(^|\.)forwardemail\.net$/, 'Forward Email'],
  [/(^|\.)mxroute\.com$/, 'MXroute'],
  [/(^|\.)migadu\.com$/, 'Migadu'],
];
export function mailCompany(mx: ReadonlyArray<string>): string | null {
  for (const h of mx) for (const [re, name] of MAIL_COMPANIES) if (re.test(String(h).toLowerCase().replace(/\.$/, ''))) return name;
  return null;
}

export function outsideSteps(f: OutsideFacts): MoveStep[] {
  const target = f.domain || f.host, bare = bareOf(target), day = dayOn(f.tz);
  const out: MoveStep[] = [];
  // 1. the Google listing's website link
  const lw = hostOf(f.listing.website);
  out.push(!f.listing.connected
    ? { key: 'listing', state: 'todo', title: 'Point the Google listing at the new site', words: 'Connect the Google listing on Connections to see where it points. Nearby customers find a local business there more than in search.' }
    : !lw ? { key: 'listing', state: 'todo', title: 'Point the Google listing at the new site', words: `The Google listing has no website. Add ${target} in Google Business Profile.` }
    : sameSiteName(lw, target) ? { key: 'listing', state: 'done', title: 'Point the Google listing at the new site', words: `The Google listing points at ${target}.` }
    : { key: 'listing', state: 'todo', title: 'Point the Google listing at the new site', words: `The Google listing points at ${lw}. Change it to ${target} in Google Business Profile.` });
  // 2. the old site's proof codes and analytics tags. Builder item 707 (review L07 #6): the two
  // patterns agree now. A Tag Manager tag (GTM-) can't be carried over, as a container can load
  // any code, so it is named with what to do instead; it used to fall through to "The old site's
  // proof codes are on the new site" when there were none. An old Universal Analytics tag (UA-)
  // stopped counting when Google switched those off, so there is nothing to carry over.
  const needG = f.old.google.filter((c) => c !== f.codes.google), needB = f.old.bing.filter((c) => c !== f.codes.bing);
  const tags = f.old.tags.filter((t) => /^(G|GT|AW)-/.test(t) && t !== f.codes.tag);
  const gtm = f.old.tags.filter((t) => /^GTM-/.test(t));
  const ua = f.old.tags.filter((t) => /^UA-/.test(t));
  const had = f.old.google.length + f.old.bing.length + f.old.tags.length;
  const parts = [needG.length ? 'Google' : '', needB.length ? 'Bing' : ''].filter(Boolean);
  const proofsHere = f.old.google.length + f.old.bing.length > 0, tagHere = f.old.tags.some((t) => t === f.codes.tag && !!t);
  const uaWords = ua.length ? `Its old Universal Analytics tag ${ua[0]} stopped counting when Google switched those off, so there’s nothing to carry over.` : '';
  out.push(!f.old.read
    ? { key: 'proof', state: 'waiting', title: 'Carry over the old site’s codes', words: 'Keeping the old page list reads the old home page’s codes too.' }
    : !had ? { key: 'proof', state: 'done', title: 'Carry over the old site’s codes', words: 'The old site had no proof code and no analytics tag to carry over.' }
    : !parts.length && !tags.length && !gtm.length ? { key: 'proof', state: 'done', title: 'Carry over the old site’s codes', words: [
        proofsHere ? `The old site’s proof ${f.old.google.length + f.old.bing.length === 1 ? 'code is' : 'codes are'} on the new site.` : '',
        tagHere ? `Its analytics tag ${f.codes.tag} is on the new site.` : '',
        uaWords ? (proofsHere || tagHere ? uaWords : `The old site’s only tag was an old Universal Analytics one, ${ua[0]}, which stopped counting when Google switched those off. There’s nothing to carry over.`) : '',
      ].filter(Boolean).join(' ') }
    : { key: 'proof', state: 'todo', title: 'Carry over the old site’s codes', words: [
        parts.length ? `The old site proved itself to ${parts.join(' and ')} with a code. Carry it over, so Search Console keeps its history.` : '',
        tags.length ? `It also had the analytics tag ${tags[0]}. If the client wants it, add it in Settings under ads and analytics tags.` : '',
        gtm.length ? `It also ran Google Tag Manager, ${gtm[0]}, which the new site can’t run, as a Tag Manager container can load any code. Ask the client which Google tags it held, and add those in Settings under ads and analytics tags.` : '',
      ].filter(Boolean).join(' ') });
  // 3. the new sitemap, handed to Google and Bing
  out.push(!f.switched
    ? { key: 'sitemap', state: 'waiting', title: 'Hand the sitemap to Google and Bing', words: 'After the switch, give both the new sitemap, so they read the new pages sooner.' }
    : f.marks.sitemap ? { key: 'sitemap', state: 'done', title: 'Hand the sitemap to Google and Bing', words: `Handed over on ${day(f.marks.sitemap)}.` }
    : { key: 'sitemap', state: 'todo', title: 'Hand the sitemap to Google and Bing', words: `In Search Console, add https://${target}/sitemap.xml under Sitemaps. In Bing Webmaster Tools, import the site from Search Console.` });
  // 4. where the mailboxes live
  const mxs = (f.mail?.mx || []).map((m) => m.toLowerCase().replace(/\.$/, ''));
  const atOwn = mxs.some((m) => m === `mail.${bare}` || m.endsWith(`.${bare}`) || m === bare);
  const company = f.mail?.provider || mailCompany(mxs);   // builder item 633
  out.push(!f.mail
    ? { key: 'mail', state: 'todo', title: 'Check where the mailboxes live', words: `${bare}’s email records couldn’t be read just now. Look again before the old host is cancelled.` }
    : !f.mail.has ? { key: 'mail', state: 'done', title: 'Check where the mailboxes live', words: `No email runs on ${bare}, so nothing there can stop.` }
    : company && !atOwn ? { key: 'mail', state: 'done', title: 'Check where the mailboxes live', words: `Their email runs at ${company}, apart from the old web host. Leave its MX records alone at the switch.` }
    : { key: 'mail', state: 'todo', title: 'Check where the mailboxes live', words: `Their mail goes to ${mxs[0] || 'a server we don’t know'}, which may be the old web host. Before cancelling it, move the email, or keep that plan.` });
  // 5. when the old host can be cancelled, and what to keep
  const old = platformName(f.old.platform);
  const sameCo = !!old && !!f.recordsAt && f.recordsAt.toLowerCase().includes(old.toLowerCase());
  const switchedMs = f.switchedAt ? Date.parse(f.switchedAt) : NaN;   // item 747: an unreadable date threw and broke the list
  const keepUntil = Number.isFinite(switchedMs) ? new Date(switchedMs + OLD_HOST_KEEP_DAYS * 86_400_000).toISOString() : null;
  const records = sameCo ? ` Its domain’s records are kept at ${old} too: move them before cancelling that plan, or the site and email stop answering.` : '';
  out.push(!f.switched || !keepUntil
    ? { key: 'cancel', state: 'waiting', title: `Cancel the old ${old || 'site’s'} plan`, words: `Keep it paid for ${OLD_HOST_KEEP_DAYS} days after the switch, as the way back.${records}` }
    : f.marks.cancel ? { key: 'cancel', state: 'done', title: `Cancel the old ${old || 'site’s'} plan`, words: `Marked done on ${day(f.marks.cancel)}.` }
    : f.nowIso < keepUntil ? { key: 'cancel', state: 'waiting', title: `Cancel the old ${old || 'site’s'} plan`, words: `Keep it until ${day(keepUntil)}, ${OLD_HOST_KEEP_DAYS} days after the switch. A to-do waits on the studio’s list for that day.${records}` }
    : { key: 'cancel', state: 'todo', title: `Cancel the old ${old || 'site’s'} plan`, words: `It can be cancelled now. Keep the domain itself.${records}` });
  return out.map((s) => ({ ...s, group: 'outside' }));
}
