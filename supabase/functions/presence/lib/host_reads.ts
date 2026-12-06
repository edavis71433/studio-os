// ── Builder list item 374: who reads a site, from the host's own counts ─────────────────────
// Full review of Nov 22, 2026, file 10, finding 13. Item 223 (how often ChatGPT, Perplexity and
// the rest read a client's site) was parked because it seemed to need code in front of every
// site, paid on every visit. It doesn't: the host already sorts every request a site answers by
// its reader and keeps the counts for a week (lib/netlify.ts observabilityQuery). When someone
// opens the site's Analytics, and at most once a day, Studio OS asks the host five questions
// about the last week and keeps the answers (RESERVED_NAMES.hostReads):
//   1. the requests by kind of reader: people's browsers, AI tools, crawlers, link previews,
//      tools and scripts;
//   2. the AI tools by name: the host's "ai-agent" kind, a tool reading a page for someone's
//      question (ChatGPT, Claude, Perplexity…);
//   3. the crawlers by name: an AI company's crawler (GPTBot, ClaudeBot, Common Crawl…) counts as
//      an AI tool, a search engine's by its name, and the rest (SEO tools, link checkers) as
//      other robots;
//   4. and 5. the addresses that answered "not found", asked by people's browsers and by robots.
// Nothing runs on a visit, and reading costs no credits. This file is the pure part: what is
// asked, what each answer means, what is kept and what the page is told. routes/host_reads.ts
// does the asking and keeping. Nothing here fetches, writes or reads the clock.
import type { ObsQuery } from './netlify.ts';
import { AI_CRAWLERS } from './ai_crawlers.ts';
import { isProbe, paperState } from './old_addresses.ts';

const DAY_MS = 86_400_000;
/** How far back a read asks. The host keeps 7 days on Pro (24 hours on Free and Personal) and
 *  answers for what it has; the answer says which window it covered. */
export const HOST_READS_DAYS = 7;
/** A new read at most this often: "once a day", with room for a morning habit. */
export const READ_EVERY_MS = 20 * 3_600_000;
/** After a read that failed, the next try waits this long. */
export const RETRY_MS = 3_600_000;
/** How many readers' names, and how many "not found" addresses, each question asks for. */
export const TOP_READERS = 100;
export const TOP_ADDRESSES = 50;
/** How many missing addresses are kept, and how many the page shows. */
export const MISSING_KEEP = 40;
export const MISSING_SHOW = 8;
/** How many AI tools the page names before the rest go under "Others". */
export const AI_NAMED = 5;

export type ReadKey = 'kinds' | 'ai' | 'crawlers' | 'missing_people' | 'missing_robots';
export type ReadWhy = 'no_token' | 'refused' | 'unreadable' | 'out_of_window';
export interface Question { key: ReadKey; kind: 'counts' | 'topk'; query: ObsQuery }
const kindIs = (value: string) => ({ field: 'UserAgentCategory', op: '=' as const, value });
const notFound = { field: 'StatusCode', op: '=' as const, value: 404 };
/** The five questions one read asks, in the host's own words. Filters on one field are ORed
 *  by the host, filters on different fields ANDed. Pure. */
export function hostQuestions(): Question[] {
  return [
    { key: 'kinds', kind: 'counts', query: { name: 'user_agent_categories' } },
    { key: 'ai', kind: 'topk', query: { name: 'user_agents', filters: [kindIs('ai-agent')], per_page: TOP_READERS } },
    { key: 'crawlers', kind: 'topk', query: { name: 'user_agents', filters: [kindIs('crawler')], per_page: TOP_READERS } },
    { key: 'missing_people', kind: 'topk', query: { name: 'urls', filters: [notFound, kindIs('browser')], per_page: TOP_ADDRESSES } },
    { key: 'missing_robots', kind: 'topk', query: { name: 'urls', filters: [notFound, kindIs('crawler'), kindIs('ai-agent')], per_page: TOP_ADDRESSES } },
  ];
}

export interface Item { key: string; count: number }
/** The items of a counts or topk answer. Null for an answer of any other shape, so a changed
 *  answer reads as "couldn't read", never as nobody. Pure. */
export function answerItems(json: unknown): Item[] | null {
  const d = (json as { data?: unknown } | null)?.data;
  const items = Array.isArray(d) ? (d[0] as { attributes?: { items?: unknown } } | undefined)?.attributes?.items : undefined;
  if (!Array.isArray(items)) return null;
  const out: Item[] = [];
  for (const x of items) {
    const count = Number((x as { count?: unknown })?.count);
    if (Number.isFinite(count) && count > 0) out.push({ key: String((x as { key?: unknown })?.key ?? ''), count: Math.round(count) });
  }
  return out;
}
/** The window an answer covers, from its meta (the host's plan may keep less than was asked). Pure. */
export function answerWindow(json: unknown): { from: number; to: number } | null {
  const m = (json as { meta?: { responses?: Array<{ from?: unknown; to?: unknown }> } } | null)?.meta?.responses?.[0];
  const from = Number(m?.from), to = Number(m?.to);
  return Number.isFinite(from) && Number.isFinite(to) && to > from ? { from, to } : null;
}

// ── Names: who a reader is, from what it calls itself ──
// The AI tools by the company behind them. Each crawler and fetcher of lib/ai_crawlers.ts (the
// list the "Let AI assistants read this site" switch names in robots.txt) is an AI tool here
// too, under "Other AI tools" when no name below catches it.
const AI_NAMES: Array<[string, RegExp]> = [
  ['ChatGPT', /gptbot|oai-searchbot|chatgpt/],
  ['Claude', /claudebot|claude-searchbot|claude-user|claude-web|anthropic-ai/],
  ['Perplexity', /perplexity/],
  ['Gemini', /gemini|google-extended|google-cloudvertexbot|googleagent|notebooklm/],
  ['Meta AI', /meta-externalagent|meta-externalfetcher|meta-webindexer|facebookbot/],
  ['Copilot', /copilot/],
  ['Amazon', /amazonbot|amzn-searchbot|amzn-user/],
  ['ByteDance', /bytespider|tiktokspider/],
  ['Common Crawl', /ccbot/],
  ['DuckDuckGo AI', /duckassistbot/],
  ['Mistral', /mistralai/],
  ['Cohere', /cohere-ai|cohere-training/],
  ['You.com', /youbot/],
  ['Exa', /exabot|exasearchbot|crawler\.exa\.ai/],
  ['DeepSeek', /deepseek/],
];
export const OTHER_AI = 'Other AI tools';
const SEARCH_NAMES: Array<[string, RegExp]> = [
  ['Google', /googlebot|google-inspectiontool|googleother|adsbot-google|mediapartners-google|storebot-google|feedfetcher-google|google-site-verification|google favicon/],
  ['Bing', /bingbot|bingpreview|msnbot|adidxbot/],
  ['Apple', /applebot/],
  ['DuckDuckGo', /duckduckbot|duckduckgo-favicons-bot/],
  ['Yahoo', /slurp/],
  ['Yandex', /yandex/],
  ['Baidu', /baiduspider/],
  ['Seznam', /seznambot/],
  ['Petal', /petalbot/],
];
/** The AI tool a reader is, by name; null when it isn't one of the known AI tools. Pure. */
export function aiToolOf(userAgent: string): string | null {
  const ua = String(userAgent || '').toLowerCase();
  if (!ua) return null;
  for (const [name, re] of AI_NAMES) if (re.test(ua)) return name;
  return AI_CRAWLERS.some((token) => ua.includes(token)) ? OTHER_AI : null;
}
/** The search engine a crawler is, by name; null for any other robot. Pure. */
export function searchEngineOf(userAgent: string): string | null {
  const ua = String(userAgent || '').toLowerCase();
  if (!ua) return null;
  for (const [name, re] of SEARCH_NAMES) if (re.test(ua)) return name;
  return null;
}

export interface NamedCount { name: string; n: number }
const byCount = (m: Map<string, number>): NamedCount[] =>
  [...m.entries()].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n || (a.name === OTHER_AI ? 1 : b.name === OTHER_AI ? -1 : a.name.localeCompare(b.name)));
const add = (m: Map<string, number>, name: string, n: number) => { if (n > 0) m.set(name, (m.get(name) || 0) + n); };

// ── The addresses asked for that aren't there ──
// What a browser or a robot asks for by itself, not a page anyone looks for: icons, the robots
// and ads files, a phone's home-screen picture, an app's worker, and a script's broken "null".
const AUTOMATIC = /^\/(favicon[^/]*\.(ico|png|svg)|apple-touch-icon[^/]*\.png|android-chrome[^/]*\.png|mstile[^/]*\.png|browserconfig\.xml|site\.webmanifest|manifest\.json|robots\.txt|ads\.txt|app-ads\.txt|sellers\.json|humans\.txt|security\.txt|crossdomain\.xml|clientaccesspolicy\.xml|sitemap[^/]*\.xml|sw\.js|service-worker\.js|null|undefined|cdn-cgi\/.*)$/i;
/** Does a browser or robot ask for this address by itself, whatever site it reads? Pure. */
export function isAutomaticAsk(path: string): boolean { return AUTOMATIC.test(String(path || '')); }
/** The address a "not found" was asked at: its path, decoded where it can be (the host reports
 *  whole addresses, on every name the site answers to). Null when it isn't a web address. Pure. */
export function askedPath(key: string): string | null {
  let u: URL;
  try { u = new URL(String(key || '')); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  let p = u.pathname;
  try { p = decodeURI(p); } catch { /* kept as the host reported it */ }
  return p.startsWith('/') && !p.startsWith('//') && p.length <= 300 ? p : null;
}
export interface MissingAsk { path: string; people: number; robots: number }
/** One line per missing address with how often people's browsers and robots asked for it, the
 *  most asked by people first. Robots' probes (wp-login.php, .env…) and the automatic asks
 *  are left out. Pure. */
export function missingAsks(people: Item[] | null, robots: Item[] | null, max = MISSING_KEEP): MissingAsk[] {
  const by = new Map<string, MissingAsk>();
  const count = (items: Item[] | null, who: 'people' | 'robots') => {
    for (const it of items || []) {
      const path = askedPath(it.key);
      if (!path || path === '/' || isProbe(path) || isAutomaticAsk(path)) continue;
      const e = by.get(path) || { path, people: 0, robots: 0 };
      e[who] += it.count;
      by.set(path, e);
    }
  };
  count(people, 'people');
  count(robots, 'robots');
  return [...by.values()].sort((a, b) => b.people - a.people || b.robots - a.robots || a.path.localeCompare(b.path)).slice(0, max);
}

// ── One read, and what is kept ──
export interface HostRead {
  at: string;                          // when the host answered
  from: string;                        // the window it answered for
  to: string;
  kinds: Record<string, number>;       // requests by the host's kind of reader ('' reads as 'none')
  ai_total: number;                    // AI tools: the host's ai-agent kind plus the AI companies' crawlers
  ai: NamedCount[];                    // …by name, the most first
  search_total: number;                // search engines' crawlers
  search: NamedCount[];
  other_robots: number;                // the other crawlers: SEO tools, link checkers, unnamed robots
  missing: MissingAsk[];
  partial: boolean;                    // a name list or a missing list couldn't be read this time
}
export interface HostReadsKept {
  v: 1;
  tried_at: string;                    // the last time the host was asked
  why: ReadWhy | null;                 // why that ask failed; null when it worked
  read: HostRead | null;               // the last good read, kept through a failed ask
}
export type Answers = Partial<Record<ReadKey, { ok: boolean; json: unknown; why: ReadWhy | null }>>;

/** One read from the host's five answers. Without the first (the kinds of reader) there is no
 *  read: `why` says what went wrong. Any other answer missing leaves its part empty, and the
 *  read says it's partial. Pure. */
export function composeRead(answers: Answers, atIso: string): { read: HostRead | null; why: ReadWhy | null } {
  const first = answers.kinds;
  const kindItems = first?.ok ? answerItems(first.json) : null;
  if (!kindItems) return { read: null, why: first?.why || 'unreadable' };
  const win = answerWindow(first?.json);
  const kinds: Record<string, number> = {};
  for (const it of kindItems) kinds[it.key || 'none'] = (kinds[it.key || 'none'] || 0) + it.count;
  const agentTotal = kinds['ai-agent'] || 0;
  const crawlerTotal = kinds['crawler'] || 0;
  const part = (k: ReadKey) => (answers[k]?.ok ? answerItems(answers[k]!.json) : null);
  const agents = part('ai'), crawlers = part('crawlers'), people = part('missing_people'), robots = part('missing_robots');
  const ai = new Map<string, number>(), search = new Map<string, number>();
  // the AI tools reading for someone's question: named where they can be, the rest as other AI tools
  let named = 0;
  for (const it of agents || []) { add(ai, aiToolOf(it.key) || OTHER_AI, it.count); named += it.count; }
  if (agents) add(ai, OTHER_AI, agentTotal - named);
  // the crawlers: an AI company's is an AI tool, a search engine's is search, the rest other robots
  let crawlAi = 0, crawlSearch = 0;
  for (const it of crawlers || []) {
    const tool = aiToolOf(it.key);
    if (tool) { add(ai, tool, it.count); crawlAi += it.count; continue; }
    const engine = searchEngineOf(it.key);
    if (engine) { add(search, engine, it.count); crawlSearch += it.count; }
  }
  const read: HostRead = {
    at: atIso,
    from: new Date(win ? win.from : Date.parse(atIso) - HOST_READS_DAYS * DAY_MS).toISOString(),
    to: new Date(win ? win.to : Date.parse(atIso)).toISOString(),
    kinds,
    ai_total: agentTotal + crawlAi,
    ai: byCount(ai),
    search_total: crawlSearch,
    search: byCount(search),
    other_robots: Math.max(0, crawlerTotal - crawlAi - crawlSearch),
    missing: missingAsks(people, robots),
    partial: !agents || !crawlers || !people || !robots,
  };
  return { read, why: null };
}

/** What is kept after an ask: the new read when it worked, else the last good one with why the
 *  newest ask failed. Pure. */
export function keepAsk(prev: HostReadsKept | null, result: { read: HostRead | null; why: ReadWhy | null }, triedAtIso: string): HostReadsKept {
  if (result.read) return { v: 1, tried_at: triedAtIso, why: null, read: result.read };
  return { v: 1, tried_at: triedAtIso, why: result.why || 'unreadable', read: prev?.read || null };
}

/** A kept value as this version reads it; null for anything else. Pure. */
export function asKept(v: unknown): HostReadsKept | null {
  const k = v as HostReadsKept | null;
  if (!k || typeof k !== 'object' || k.v !== 1 || typeof k.tried_at !== 'string') return null;
  const r = k.read;
  const okRead = !r || (typeof r === 'object' && typeof r.at === 'string' && Array.isArray(r.ai) && Array.isArray(r.search) && Array.isArray(r.missing) && r.kinds && typeof r.kinds === 'object');
  return okRead ? { v: 1, tried_at: k.tried_at, why: k.why || null, read: r || null } : null;
}

/** Is it time to ask the host again? Never asked, a day since the last good ask, or an hour
 *  since one that failed. Pure. */
export function needsRead(kept: HostReadsKept | null, nowMs: number): boolean {
  if (!kept) return true;
  const since = nowMs - Date.parse(kept.tried_at);
  return !(since < (kept.why ? RETRY_MS : READ_EVERY_MS));
}

export type ViewState = 'ok' | 'not_live' | 'elsewhere' | 'off' | 'refused' | 'unavailable';
export interface HostReadsView {
  state: ViewState;
  at?: string; from?: string; to?: string; days?: number;
  ai?: { total: number; tools: NamedCount[] };
  search?: { total: number; engines: NamedCount[] };
  other_robots?: number;
  previews?: number;                   // link previews: someone shared a link and an app drew its card
  tools?: number;                      // monitoring tools and scripts, the studio's own checks among them
  missing?: MissingAsk[];
  missing_more?: number;
  partial?: boolean;
  stale?: boolean;                     // the newest ask failed; these are the last good counts
  tried_at?: string | null;
  ai_allowed?: boolean;                // the site's "Let AI assistants read this site" switch
}
/** The AI tools as the page names them: the first few by name, the rest together. Pure. */
export function foldTools(tools: NamedCount[], named = AI_NAMED): NamedCount[] {
  const own = tools.filter((t) => t.name !== OTHER_AI);
  const rest = own.slice(named).reduce((s, t) => s + t.n, 0) + tools.filter((t) => t.name === OTHER_AI).reduce((s, t) => s + t.n, 0);
  return rest > 0 ? [...own.slice(0, named), { name: 'Others', n: rest }] : own.slice(0, named);
}
/** What the page is told. A missing address that is now one of the site's pages, or that a
 *  forward catches, is left out (`own` and `forwards` are read when the page asks, so a forward
 *  added a minute ago counts at once). Pure. */
export function hostReadsView(kept: HostReadsKept | null, own: ReadonlySet<string>, forwards: ReadonlyArray<{ from_path: string; to_path: string }>, aiAllowed: boolean): HostReadsView {
  const r = kept?.read;
  if (!r) return { state: kept?.why === 'refused' ? 'refused' : kept?.why === 'no_token' ? 'off' : 'unavailable', tried_at: kept?.tried_at || null, ai_allowed: aiAllowed };
  const open = r.missing.filter((m) => paperState(m.path, own, forwards).state === 'none');
  const days = Math.max(1, Math.round((Date.parse(r.to) - Date.parse(r.from)) / DAY_MS));
  return {
    state: 'ok', at: r.at, from: r.from, to: r.to, days,
    ai: { total: r.ai_total, tools: foldTools(r.ai) },
    search: { total: r.search_total, engines: r.search.slice(0, 4) },
    other_robots: r.other_robots,
    previews: r.kinds['page-preview'] || 0,
    tools: r.kinds['tooling'] || 0,
    missing: open.slice(0, MISSING_SHOW),
    missing_more: Math.max(0, open.length - MISSING_SHOW),
    partial: r.partial,
    stale: !!kept?.why,
    tried_at: kept?.tried_at || null,
    ai_allowed: aiAllowed,
  };
}
