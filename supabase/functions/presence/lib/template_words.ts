// ── One client's words, out of a saved template (sales item 544, Dec 27 2026) ──
// "Save as template" kept an agreement as it stood: filled in with that client's name, company, email, work and price.
// The next client's agreement was then drafted in their name. Here the blanks go back where those words stand: the same
// blanks lib/doc_placeholders.ts fills in again on the next deal, so there is one list of them.
//   • What is surely theirs becomes a blank: their full names, the lines that say Client, Project and Effective date,
//     and the price where the words around it say it is the price.
//   • What can't be told is never guessed. It comes back in `look`, for the person to read before the template is kept: a
//     name that is a word too ("May", "Bloom"), half of a name, another sum, a date, an address.
//   • The same reader looks for another client's name in a draft before it goes out, and in a template saved before this.
// Everything but the last part is pure.
import { applyPlaceholders, depositSplit, PLACEHOLDER_TOKENS } from './doc_placeholders.ts';
import { HALF_PASSAGES, partsIntoAgreement, planIntoAgreement } from './agreement_words.ts';

type Token = typeof PLACEHOLDER_TOKENS[number];
const blank = (t: Token) => `{{${t}}}`;

export interface Theirs {
  names: Array<{ name: string; as: 'client_name' | 'client_company' }>;
  works: string[];            // their name for the work, and the deal's own title
  emails: string[]; phones: string[];
  /** the street address on their record (lib/contact_fields.ts) */
  places?: Array<{ street?: string; city?: string; state?: string; zip?: string; country?: string }>;
  prices: number[];           // cents: what the document was priced at, then what else the deal said
  studio: string;             // never taken for a client's, whatever word it shares with one
  others: string[];           // the studio's other clients
  /** what each price of this deal would have filled in, the document's own price first */
  passages?: Array<{ parts?: any[] | null; total: number; plan?: any; values: Record<string, string> }>;
}
export interface Put { was: string; now: string; times: number }
/** `at`: where `what` stands in the cleaned text; `blank`: what would stand there, '' when a person has to say. */
export interface Look { kind: 'name' | 'other' | 'work' | 'sum' | 'date' | 'contact' | 'place'; what: string; at: number; blank: string }

const flat = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
const same = (a: unknown, b: unknown) => !!flat(a) && flat(a).toLowerCase() === flat(b).toLowerCase();
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/['’]/g, "['’]").replace(/\s+/g, '\\s+');
const whole = (s: string, flags = 'giu') => new RegExp(`(?<![\\p{L}\\p{N}])${s}(?![\\p{L}\\p{N}])`, flags);

// ── is this a name, or a word? ──
// Words an agreement and a calendar are full of. A client called one of them is only sure on a line that says who the client is.
const ORDINARY = new Set(('january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec '
  + 'monday tuesday wednesday thursday friday saturday sunday spring summer autumn fall winter today '
  + 'the a an and of for by in on to our your my we it client clients studio agreement project site website web work works service services design deposit balance package '
  + 'page pages home shop store company business team owner party parties content launch care plan proposal invoice payment support').split(' '));
// what half the deals in the world are called: "Website redesign" says nothing about whose it is
const DULL = new Set('new full custom basic standard redesign refresh rebuild build branding brand logo identity seo photography photo photos marketing hosting maintenance monthly landing ecommerce online local small growth template premium starter complete one two three four five'.split(' '));
const SUFFIX = '(?:,?\\s+(?:LLC|L\\.L\\.C\\.|Inc\\.?|Ltd\\.?|Corp\\.?|LLP|PLLC|Co\\.))?';
const SUFFIX_END = /,?\s+(?:LLC|L\.L\.C\.|Inc\.?|Ltd\.?|Corp\.?|LLP|PLLC|Co\.)$/i;
const words = (name: string) => flat(name).split(/[\s/&,+-]+/).map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')).filter(Boolean);
const wordy = (name: string) => { const w = words(name); return !w.length || flat(name).length < 3 || w.every((x) => ORDINARY.has(x.toLowerCase())); };
const dull = (work: string) => { const w = words(work); return !w.length || w.every((x) => ORDINARY.has(x.toLowerCase()) || DULL.has(x.toLowerCase())); };
const WHO = /(?:^|[\s(])(?:client|customer|company|business|business name|client name|prepared for|attention|attn|bill to)\s*:\s*$/i;

/** The words around a place, whole words only: "… the website for Harbor Bakery. Rosa …". Pure. */
export function around(text: string, at: number, to: number, room = 34): string {
  const a = text.slice(Math.max(0, at - room), at), b = text.slice(to, to + room);
  const pre = at > room ? '…' + a.replace(/^\S*\s/, '') : a, post = to + room < text.length ? b.replace(/\s\S*$/, '') + '…' : b;
  return flat(pre + text.slice(at, to) + post);
}

/** Every place `name` stands in `text`, and whether it is surely the name there. Pure. */
export function namePlaces(text: string, name: string): Array<{ at: number; to: number; sure: boolean }> {
  const own = flat(name), core = own.replace(SUFFIX_END, '') || own, one = words(core).length < 2, ordinary = wordy(core);
  if (!own) return [];
  const out: Array<{ at: number; to: number; sure: boolean }> = [];
  for (const m of text.matchAll(whole(esc(core) + SUFFIX))) {
    const at = m.index!, to = at + m[0].length, hit = m[0].slice(0, core.length + 2), start = text.lastIndexOf('\n', at - 1) + 1;
    const end = text.indexOf('\n', to) < 0 ? text.length : text.indexOf('\n', to), line = text.slice(start, at), rest = text.slice(to, end);
    const labelled = (WHO.test(line) || /[—–]\s*$/.test(line)) && /^[\s.,;)”"]*$/.test(rest);
    const low = hit === hit.toLowerCase() && core !== core.toLowerCase();
    if (one || ordinary) {
      if (low) continue;   // "may", "bloom": the word, not the client
      const opens = /^[\s\d.)•*“"‘(-]*$/.test(line) || /[.!?:—–]["”’)]*\s*$/.test(line);
      const loud = /\p{L}/u.test(text.slice(start, end)) && text.slice(start, end) === text.slice(start, end).toUpperCase() && core !== core.toUpperCase();
      out.push({ at, to, sure: labelled || (!ordinary && !opens && !loud) });
    } else out.push({ at, to, sure: labelled || !low });
  }
  return out;
}

export interface Named { name: string; near: string; by?: 'email' | 'phone number' | 'address' | 'web address' }
/** Which of `others` a text surely names, each with the words around the first place. Its own client's names and the studio's are never another's, and the longest name is
 *  read first: "Harbor Bakery Downtown" isn't "Harbor Bakery", and the other way round. Pure. */
export function clientsNamed(text: string, others: string[], own: string[]): Named[] {
  const plain = (s: string) => flat(s).toLowerCase().replace(/’/g, "'");
  const mine = own.map(flat).filter(Boolean), seen = new Set(mine.map((x) => x.toLowerCase()));
  const list = [...mine.map((name) => ({ name, other: false })), ...others.map(flat).filter((o) => o && !seen.has(o.toLowerCase()) && !!seen.add(o.toLowerCase())).map((name) => ({ name, other: true }))]
    .sort((a, b) => b.name.length - a.name.length);
  let left = String(text || ''); const all = left, lower = plain(left), found: Named[] = [];
  for (const { name, other } of list) {
    if (!lower.includes(plain(name.replace(SUFFIX_END, '')))) continue;   // most aren't there at all
    const at = namePlaces(left, name).filter((p) => p.sure || !other);
    if (!at.length) continue;
    if (other) { const p = at[0]; found.push({ name, near: around(all, p.at, p.to) }); }
    for (const p of at.reverse()) left = left.slice(0, p.at) + '\u0000'.repeat(p.to - p.at) + left.slice(p.to);
  }
  return found;
}

export interface Reach { name: string; emails: string[]; phones: string[]; street: string; webs?: string[] }
// a mailbox at one of these says nothing about whose it is
const EVERYBODYS = new Set('gmail.com googlemail.com yahoo.com ymail.com outlook.com hotmail.com live.com msn.com icloud.com me.com mac.com aol.com proton.me protonmail.com comcast.net att.net sbcglobal.net verizon.net cox.net'.split(' '));
/** The web address in what somebody typed: a website, or an email at a domain of their own. Pure. */
export function webOf(v: unknown): string {
  const s = String(v ?? '').trim().toLowerCase(), d = s.replace(/^https?:\/\//, '').replace(/^.*@/, '').replace(/^www\./, '').split(/[/?#:]/)[0];
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d) && !EVERYBODYS.has(d) ? d : '';
}
/** Which other clients a text gives away without their name: by their email, their phone number, their street or their web address. Pure. */
export function clientsReached(text: string, others: Reach[]): Named[] {
  const all = String(text || ''), low = all.toLowerCase(), found: Named[] = [], calls = new Map<string, [number, number]>();
  for (const m of all.matchAll(/(?<!\d)(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}(?!\d)/g)) calls.set(m[0].replace(/\D/g, '').slice(-10), [m.index!, m.index! + m[0].length]);
  const at = (what: string): [number, number] | null => { const w = flat(what).toLowerCase(); if (!w || !low.includes(w)) return null; const m = whole(esc(w)).exec(all); return m ? [m.index, m.index + m[0].length] : null; };
  for (const o of others) {
    const e = o.emails.map(at).find(Boolean), p = o.phones.map((x) => calls.get(String(x || '').replace(/\D/g, '').slice(-10).padStart(10, '-'))).find(Boolean), s = /\d/.test(o.street) && flat(o.street).length > 7 ? at(o.street) : null, w = (o.webs || []).map(at).find(Boolean);   // sales item 611: and their website
    const hit = e || p || s || w; if (hit) found.push({ name: o.name, near: around(all, hit[0], hit[1]), by: e ? 'email' : p ? 'phone number' : s ? 'address' : 'web address' });
  }
  return found;
}

// ── sums, in figures and in words ──
const ONES = ' one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = '  twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
function say(n: number): string[] {
  if (n < 20) return n ? [ONES[n]] : [];
  if (n < 100) return [TENS[Math.floor(n / 10)], ...say(n % 10)];
  if (n < 1000) return [ONES[Math.floor(n / 100)], 'hundred', ...say(n % 100)];
  return n < 1_000_000 ? [...say(Math.floor(n / 1000)), 'thousand', ...say(n % 1000)] : [...say(Math.floor(n / 1_000_000)), 'million', ...say(n % 1_000_000)];
}
const GAP = '[\\s-]+(?:and[\\s-]+)?', NUM = `(?:${[...ONES, ...TENS].filter(Boolean).join('|')}|hundred|thousand|million)`;
const IN_WORDS = `${NUM}(?:${GAP}${NUM})*(?:\\s+and\\s+(?:\\d{1,2}|no)/100)?\\s+(?:U\\.?S\\.?\\s+)?dollars`;
/** A sum as a pattern: "$3,450", "$3,450.00", "3450 USD", "three thousand four hundred and fifty dollars". */
function sumPattern(cents: number): string {
  const d = Math.floor(cents / 100), c = cents % 100, fig = `${d.toLocaleString('en-US').replace(/,/g, ',?')}${c ? `\\.${String(c).padStart(2, '0')}` : '(?:\\.00)?'}`;
  const ways = [say(d)]; if (d >= 1100 && d < 10_000 && d % 1000 >= 100) ways.push([...say(Math.floor(d / 100)), 'hundred', ...say(d % 100)]);
  const after = c ? `(?:\\s+and\\s+${c}/100)` : '(?:\\s+and\\s+(?:00|0|no)/100)?';
  return `(?:(?:US)?\\$\\s?${fig}(?![,.]?\\d)|${fig}\\s+(?:USD|dollars)|(?:${ways.map((w) => w.join(GAP)).join('|')})${after}\\s+(?:U\\.?S\\.?\\s+)?dollars)`;
}
const ANY_SUM = `(?:(?:US)?\\$\\s?\\d[\\d,]*(?:\\.\\d{1,2})?|\\d[\\d,]*(?:\\.\\d\\d)?\\s+(?:USD|dollars)|${IN_WORDS})`;
const MONTH = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?';
const ANY_DATE = `(?:${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}(?:,?\\s+\\d{4})?|${MONTH}\\s+\\d{4}|\\d{4}-\\d\\d-\\d\\d|\\d{1,2}/\\d{1,2}/\\d{2,4})`;
const ANY_REACH = `(?:[\\w.+-]+@[\\w-]+(?:\\.[\\w-]+)+|(?:https?://|www\\.)[^\\s)]*[^\\s).,;:!?]|[a-z\\d-]+\\.(?:com|net|org|co|io|biz|shop|studio|store|us)(?:/[^\\s)]*)?|(?:\\+?1[\\s.-]?)?\\(?\\d{3}\\)?[\\s.-]\\d{3}[\\s.-]\\d{4})`;

// a street address, a post box, or a state with its ZIP; on one line, as an address is typed
const ROAD = '(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Drive|Dr|Lane|Ln|Way|Court|Ct|Place|Pl|Highway|Hwy|Parkway|Pkwy|Terrace|Circle|Cir|Square|Plaza)';
const STATE_ZIP = '[A-Z]{2}[ \\t]+\\d{5}(?:-\\d{4})?', ROOM = '(?:,?[ \\t]+(?:Suite|Ste|Unit|Apt|Floor|#)\\.?[ \\t]*[\\w-]+)';
const ANY_PLACE = `(?:\\d{1,6}[A-Za-z]?[ \\t]+(?:[\\p{Lu}\\d][\\p{L}\\d'’.-]*[ \\t]+){1,4}${ROAD}(?![\\p{L}\\d])\\.?${ROOM}?(?:,[ \\t]*\\p{Lu}[\\p{L}'’.-]*(?:[ \\t]+\\p{Lu}[\\p{L}'’.-]*){0,3})?(?:,?[ \\t]+${STATE_ZIP})?|P\\.?[ \\t]?O\\.?[ \\t]+Box[ \\t]+\\d+|${STATE_ZIP})`;

const FREE_MAIL = /^(?:gmail|googlemail|yahoo|ymail|outlook|hotmail|live|msn|icloud|me|mac|aol|proton|protonmail)\./i;

// which of the three sums the words around it say it is; '' when they don't
const FIRST = /deposit|to begin|at signing|due at signing|up ?front|when you sign|to start|first half/gi, LAST = /balance|remaining|before launch|at launch|due at launch|second half|on completion/gi, ALL = /project fee|flat fee|fixed fee|total|in all|altogether|fee of|price of|sum of|\bprice\b/gi;
function whichSum(text: string, at: number, to: number): 'first' | 'last' | 'all' | '' {
  // the same sentence only: the deposit in the next one says nothing about this sum
  const before = text.slice(Math.max(0, at - 90), at).split(/\n|[.;!?]\s/).pop()!, after = text.slice(to, to + 40).split(/\n|[.;!?](?:\s|$)/)[0];
  const near = before + text.slice(at, to) + after, i = before.length, j = i + to - at;
  let best: { k: 'first' | 'last' | 'all'; d: number } | null = null;
  for (const [k, re] of [['first', FIRST], ['last', LAST], ['all', ALL]] as const) for (const m of near.matchAll(re)) {
    const e = m.index! + m[0].length, d = e <= i ? i - e : m.index! >= j ? (m.index! - j) + 3 : 0;   // a word before it says more than one after
    if (!best || d < best.d) best = { k, d };
  }
  return best?.k || '';
}

/** The blanks put back in a text. `agreement` false: a proposal, whose drafts have no fill-in blanks to stop at before a send. Pure. */
export function blanksBack(raw: string, who: Theirs, agreement = true): { text: string; put: Put[]; look: Look[] } {
  let text = String(raw ?? ''); const kept: string[] = [], put: Put[] = [];
  const hold = (s: string) => { kept.push(s); return `\uE000${kept.length - 1}\uE001`; };
  const swap = (at: number, to: number, now: string) => {
    const was = flat(text.slice(at, to)); text = text.slice(0, at) + hold(now) + text.slice(to);
    const p = put.find((x) => x.was === was && x.now === now); if (p) p.times++; else put.push({ was, now, times: 1 });
  };
  const each = (re: RegExp, f: (m: RegExpMatchArray) => string | null) => { for (const m of [...text.matchAll(re)].reverse()) { const now = f(m); if (now !== null) swap(m.index!, m.index! + m[0].length, now); } };

  // what is a blank already, and the studio's own name, stay as they are
  text = text.replace(/\{\{\s*\w+\s*\}\}|\[[A-Z]{2}[^\]\n]*\]/g, hold);
  if (flat(who.studio)) text = text.replace(whole(esc(flat(who.studio))), hold);

  // 1. the standard payment passages, exactly as this deal filled them in: in parts, with a plan, or half and half
  for (const P of who.passages || []) for (const std of [...Object.values(HALF_PASSAGES), 'Project fee:    {{deal_value}} (flat)', '(b) the initial deposit is non-refundable;', ' If Studio terminates without cause, Client receives a pro-rata refund of any unused deposit.', 'Agreement signed, deposit received,'] as string[]) {
    const parts = (s: string) => partsIntoAgreement(s, P.parts, P.total).text, plan = (s: string) => (P.plan ? planIntoAgreement(s, P.plan, P.total).text : s);
    for (const way of new Set([plan(parts(std)), parts(std), plan(std), std])) {
      const filled = applyPlaceholders(way, P.values).replace(/\{\{\s*\w+\s*\}\}/g, '');
      if (filled === std || !text.includes(filled)) continue;
      const n = text.split(filled).length - 1; text = text.split(filled).join(hold(std));
      put.push({ was: flat(filled).slice(0, 160), now: 'the standard words', times: n });
    }
  }

  // 2. the lines that say who, what and when: what stands there is this deal's, whatever it says
  const line = (label: string, now: string) => each(new RegExp(`(?<=^[ \\t]*(?:${label}):[ \\t]*)[^\\s\\uE000][^\\n\\uE000]*?(?=[ \\t]*$)`, 'gimu'), () => now);
  line('client|customer', blank('client_company')); line('project|project name', blank('deal_title')); line('effective date|date of agreement', blank('today'));
  each(new RegExp(`(?<=^[ \\t]*(?:project fee|total fee|total price|total|fee):[ \\t]*)${ANY_SUM}`, 'gim'), () => blank('deal_value'));   // whatever it was then

  // 3. how they are reached
  for (const e of who.emails.map(flat).filter(Boolean)) each(whole(esc(e)), () => (agreement ? '[CLIENT EMAIL]' : 'your email address'));
  for (const p of who.phones) { const d = String(p || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''); if (d.length >= 7) each(new RegExp(`(?<!\\d)(?:\\+?1[\\s.-]?)?\\(?${d.split('').join('[\\s().-]{0,2}')}(?!\\d)`, 'g'), () => (agreement ? '[CLIENT PHONE]' : 'your phone number')); }

  for (const a of who.places || []) { const street = flat(a?.street); if (/\d/.test(street) && /\p{L}/u.test(street)) each(whole(esc(street) + ROOM + '?' + [a.city, a.state, a.zip, a.country].map(flat).filter(Boolean).map((x) => `(?:[,\\s]+${esc(x)})?`).join('')), () => (agreement ? '[CLIENT ADDRESS]' : 'your address')); }

  // what the page could not fill in for this deal stands in the text as a hint, "[project fee]": the blank goes back there too
  for (const P of who.passages || []) for (const [k, v] of Object.entries(P.values)) if (/^\[.*\]$/.test(v) && text.includes(v)) text = text.split(v).join(hold(`{{${k}}}`));

  // 4. the work and the names, the longest first: "A new website for Harbor Bakery" before "Harbor Bakery" before "Harbor"
  const names = who.names.map((n) => ({ ...n, name: flat(n.name) })).filter((n, i, l) => n.name && l.findIndex((x) => same(x.name, n.name)) === i);
  const inWork = (w: string) => names.some((n) => namePlaces(w, n.name).length) || words(w).length > 3;   // else it is asked about
  const unsure: Look[] = [];
  const places = [...names.map((n) => ({ text: n.name, now: blank(n.as), work: false })), ...who.works.map(flat).filter((w, i, l) => w && !dull(w) && l.indexOf(w) === i && !names.some((n) => same(n.name, w))).map((w) => ({ text: w, now: blank('deal_title'), work: true }))].sort((a, b) => b.text.length - a.text.length);
  for (const p of places) for (const at of namePlaces(text, p.text).reverse()) if (at.sure && (!p.work || inWork(p.text))) swap(at.at, at.to, p.now);

  // 5. the price, where the words around it say so
  const cents = [...new Set(who.prices.map((c) => Math.max(0, Math.trunc(Number(c) || 0))).filter((c) => c > 0))];
  for (const c of cents) {
    const { deposit_cents: d, balance_cents: b } = depositSplit(c);
    for (const m of [...text.matchAll(whole(sumPattern(c)))].reverse()) if (whichSum(text, m.index!, m.index! + m[0].length) === 'all') swap(m.index!, m.index! + m[0].length, blank('deal_value'));
    for (const [sum, k, t] of [[d, 'first', 'deposit_amount'], [b, 'last', 'balance_amount']] as const) if (sum > 0) for (const m of [...text.matchAll(whole(sumPattern(sum)))].reverse()) if (whichSum(text, m.index!, m.index! + m[0].length) === k) swap(m.index!, m.index! + m[0].length, blank(t));
  }

  // 6. what can't be told, one entry for each place
  const taken: Array<[number, number]> = [];
  const see = (kind: Look['kind'], at: number, to: number, now: string) => {
    if (taken.some(([a, b]) => at < b && to > a)) return;
    taken.push([at, to]); unsure.push({ kind, what: text.slice(at, to), at, blank: now });
  };
  for (const o of clientsNamed(text, who.others, names.map((n) => n.name))) for (const p of namePlaces(text, o.name)) if (p.sure) see('other', p.at, p.to, blank('client_company'));
  for (const p of places) for (const at of namePlaces(text, p.text)) see(p.work ? 'work' : 'name', at.at, at.to, p.now);
  const webs = who.emails.map((e) => flat(e).split('@')[1] || '').filter((d) => d && !FREE_MAIL.test(d)).map((d) => `(?:[\\w-]+\\.)*${esc(d)}(?:/[^\\s),;]*[^\\s).,;:!?])?`);   // their own web address
  for (const m of text.matchAll(new RegExp([...webs, ANY_REACH].join('|'), 'gi'))) see('contact', m.index!, m.index! + m[0].length, agreement ? '[CONTACT DETAILS]' : '');
  for (const m of text.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${ANY_PLACE}(?![\\p{L}\\p{N}])`, 'gu'))) see('place', m.index!, m.index! + m[0].length, agreement ? '[CLIENT ADDRESS]' : '');
  for (const n of names) if (words(n.name).length > 1) for (const m of text.matchAll(whole('@?' + words(n.name).map(esc).join('[_.-]?')))) see('name', m.index!, m.index! + m[0].length, blank(n.as));   // "@harborbakery"
  for (const n of names) for (const w of words(n.name)) if (w.length > 2 && !/^(the|and|for|llc|inc|ltd|corp|llp|pllc)$/i.test(w)) for (const m of text.matchAll(whole(esc(w)))) if (m[0] !== m[0].toLowerCase()) see('name', m.index!, m.index! + m[0].length, blank(n.as));
  // (what an hour costs is the studio's own rate, not this client's price)
  for (const m of text.matchAll(new RegExp(`(?<![\\w$])${ANY_SUM}(?!\\w)`, 'gi'))) if (!/^\s*(?:\/|an?\s|per\s)\s*(?:hour|hr)/i.test(text.slice(m.index! + m[0].length))) see('sum', m.index!, m.index! + m[0].length, agreement ? '[AMOUNT]' : '');
  for (const m of text.matchAll(new RegExp(`(?<![\\w/])${ANY_DATE}(?![\\w/])`, 'g'))) see('date', m.index!, m.index! + m[0].length, agreement ? '[DATE]' : '');

  const open = (s: string) => { let t = s; for (let i = 0; i < 4 && t.includes('\uE000'); i++) t = t.replace(/\uE000(\d+)\uE001/g, (_m, n) => kept[Number(n)]); return t; };
  const look = unsure.sort((a, b) => a.at - b.at).map((l) => ({ ...l, at: open(text.slice(0, l.at)).length }));
  return { text: open(text), put: put.sort((a, b) => b.times - a.times), look };
}

/** Whether a proposal's own title may ride along: only when it names nobody. Half of this client's name counts, and so does the
 *  deal's private title. Pure. */
export function titleNamesNobody(title: string, who: Theirs, dealTitle = ''): boolean {
  if (!flat(title)) return true;
  if (same(title, dealTitle)) return false;
  const r = blanksBack(title, { ...who, works: [], prices: [], passages: undefined }, false);
  return !r.put.length && !r.look.some((l) => l.kind === 'name' || l.kind === 'other' || l.kind === 'contact' || l.kind === 'place');
}

/** The same change in two places of a document, said once. Pure. */
export function putTogether(all: Put[]): Put[] {
  const out: Put[] = [];
  for (const p of all) { const x = out.find((o) => o.was === p.was && o.now === p.now); if (x) x.times += p.times; else out.push({ ...p }); }
  return out;
}

/** Every word a proposal's page shows, for the reader above; ids and addresses of pictures are none. Pure. */
export function wordsOf(x: unknown, key = ''): string[] {
  if (typeof x === 'string') return /(^|_)(id|kind|url|design|when|every|mode)$/.test(key) ? [] : [x];
  if (!x || typeof x !== 'object') return [];
  return Array.isArray(x) ? x.flatMap((v) => wordsOf(v, key)) : Object.entries(x).flatMap(([k, v]) => wordsOf(v, k));
}
