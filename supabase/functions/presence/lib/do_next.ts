// ── One "do next" list per client (builder list item 184, Nov 2026) ──────────────
// Semrush's Growth Actions is a short daily list for one business with Done and
// Not relevant. Ours joins what already knows about one client into one list, in
// order: Needs you (the studio's own work for them), the health check's problems,
// Search's top tasks, reviews waiting, the AI answers that miss them, and the Growth
// Coach's ideas. Most items tick themselves: they leave the list when the thing is
// done (the enquiry answered, the page fixed). "Done" puts one away for 30 days
// (back if it is still true then); "Not relevant" puts it away for good. Decisions
// are kept on the client's site (reserved JSON `__do_next__`). Pure.
// Builder item 385: in the week before a main holiday, "Thanksgiving is Thursday: are you
// open?" comes right after Needs you, once per holiday (its key carries the year). Item 432:
// its link opens Special dates with the holiday's date filled in, so closing for Thanksgiving
// closes that Thursday, not every one; a holiday the business has set already isn't asked about.
// Builder item 512: a site made from a template lists, right after Needs you, what that
// template had on and is still off here: the replies to enquiries (Settings) and online
// booking (the website's Bookings), each gone once it is on.
import { TYPE_TITLES, HEADINGS, headingOf } from './health_score.ts';
import { holidaySoon, localDay } from './holidays.ts';
import { WEBSITE_SWITCHES, WAITING_WORDS, listWords, type Waiting } from './setup_waiting.ts';

export const DO_NEXT_SHOWN = 8;
export const DONE_HIDES_DAYS = 30;
export const DECISIONS_KEPT = 300;

export type DoNextSource = 'needs' | 'template' | 'holiday' | 'health' | 'search' | 'reviews' | 'ai' | 'idea';
/** home: builder 806 (round ten): a row from Home's Needs you. It is done, snoozed or answered where Home does it, so
 *  this list never hides it on its own and the two never disagree. */
export interface DoNextItem { key: string; source: DoNextSource; title: string; sub: string; verb: string; href: string; home?: true }
/** Builder 806: the keys this list makes itself, the only ones Done and Not relevant may put away here. */
export const DO_NEXT_OWN_KEY_RE = /^(template|holiday|health|search|reviews|ai|idea):/;
export interface Decision { state: 'done' | 'not_relevant'; at: string; by: string | null; title: string }

/** The stored decisions, cleaned and capped (newest kept). Pure. */
export function normalizeDecisions(raw: unknown): { decided: Record<string, Decision> } {
  const src = (raw && typeof raw === 'object' && (raw as { decided?: unknown }).decided && typeof (raw as { decided: unknown }).decided === 'object') ? (raw as { decided: Record<string, any> }).decided : {};
  const rows = Object.entries(src)
    .filter(([k, v]) => /^[a-z_]+:[\w:./@-]{1,200}$/i.test(k) && v && (v.state === 'done' || v.state === 'not_relevant') && typeof v.at === 'string')
    .map(([k, v]) => [k, { state: v.state, at: String(v.at), by: v.by ? String(v.by) : null, title: String(v.title || '').slice(0, 200) }] as const)
    .sort((a, b) => b[1].at.localeCompare(a[1].at)).slice(0, DECISIONS_KEPT);
  return { decided: Object.fromEntries(rows) };
}

/** One decision applied: done, not relevant, or undone. Pure. */
export function applyDecision(cur: { decided: Record<string, Decision> }, key: string, decision: unknown, title: string, who: string | null, nowIso: string): { decided: Record<string, Decision> } | { error: string } {
  if (!/^[a-z_]+:[\w:./@-]{1,200}$/i.test(key)) return { error: 'That item can’t be marked.' };
  // builder 806: a row from Home's list is done where Home does it; hiding it here only made the two lists disagree
  if (decision !== 'undo' && !DO_NEXT_OWN_KEY_RE.test(key)) return { error: 'That one is on Home’s list. Do it, or snooze it, from Home.' };
  const decided = { ...cur.decided };
  if (decision === 'undo') { delete decided[key]; return { decided }; }
  if (decision !== 'done' && decision !== 'not_relevant') return { error: 'Say done, not relevant, or undo.' };
  decided[key] = { state: decision, at: nowIso, by: who, title: String(title || '').slice(0, 200) };
  return normalizeDecisions({ decided });
}

/** Is a decision still keeping its item off the list? Not relevant always; done for 30 days. Pure. */
export function stillDecided(d: Decision | undefined, nowIso: string): boolean {
  if (!d) return false;
  if (d.state === 'not_relevant') return true;
  return Date.parse(nowIso) - Date.parse(d.at) < DONE_HIDES_DAYS * 86_400_000;
}

export interface DoNextFacts {
  siteId: string;
  needs: Array<{ key: string; what: string; when: string; verb: string; href: string }>;
  health: Array<{ type: string; severity: string; n: number }> | null;
  search: Array<{ key: string; priority: string; done: boolean; title: string; sub: string; go: string | null }> | null;
  reviews: { googleUnreplied: number; pending: number } | null;
  ai: { results: Array<{ q: string; kind: string; answers: Array<{ named: boolean | null }> }> } | null;
  ideas: Array<{ id: string; opportunity: string; suggested_next_step: string; timing_phrase?: string | null }>;
  /** item 432: the dates the business has special hours for (lib/special_dates.ts); null or absent: not known */
  special?: string[] | null;
  /** item 512: the template the site was made from, and what it had on that is still off here */
  template?: { name: string; waiting: Waiting[] } | null;
}

const qkey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);

/** The list, in order, with what was decided this month. `needs` is how many of its rows are Home's own (builder item
 *  818): the line at the top of a client's Home says that number, so it never counts one over two of them. Pure. */
export function composeDoNext(f: DoNextFacts, decisions: { decided: Record<string, Decision> }, nowIso: string, today?: string, tzo?: number): { items: DoNextItem[]; more: number; needs: number; decided: Array<{ key: string; title: string; state: Decision['state']; at: string }> } {
  const ws = `/presence.html?client=${f.siteId}`;
  const all: DoNextItem[] = [];
  const add = (it: DoNextItem) => { if (!all.some((x) => x.key === it.key)) all.push(it); };
  // Needs you writes "changes are sitting unpublished" after the site's name; here it stands alone
  for (const n of f.needs) add({ key: n.key, source: 'needs', title: n.what.charAt(0).toUpperCase() + n.what.slice(1), sub: n.when, verb: n.verb || 'Open', href: n.href, home: true });
  // item 512: what the template had on came in switched off; the studio turns each on here.
  // Only the website's own replies: the office's switches are the business owner's to choose.
  const tpl = f.template;
  if (tpl) {
    const whose = tpl.name ? `The “${tpl.name}” template` : 'Its template';
    const replies = WEBSITE_SWITCHES.filter((k) => tpl.waiting.includes(k));
    if (replies.length) {
      const what = listWords(replies.map((k) => WAITING_WORDS[k]));
      add({ key: 'template:replies', source: 'template', title: `Turn on ${what}`, sub: `${whose} had ${replies.length === 1 ? 'it' : 'them'} on. ${replies.length === 1 ? 'It' : 'They'} came in switched off, so nothing goes to their customers until you turn ${replies.length === 1 ? 'it' : 'them'} on.`, verb: 'Turn on', href: `/settings.html?client=${f.siteId}#automations` });
    }
    if (tpl.waiting.includes('booking')) add({ key: 'template:booking', source: 'template', title: 'Turn on online booking', sub: `${whose} took bookings. Its services came in with booking off.`, verb: 'Open', href: `${ws}#bookings` });
  }
  const hol = holidaySoon(today || localDay(nowIso));   // builder item 853: the reader's day, or Burbank's when they don't say
  if (hol && !(f.special || []).includes(hol.date)) add({ key: `holiday:${hol.key}`, source: 'holiday', title: `${hol.name} is ${hol.when}: are you open?`, sub: 'If you close or keep different hours that day, add it to Special dates on the website’s Hours card, so customers know before they come.', verb: 'Set hours', href: `${ws}#hours-${hol.date}` });   // item 432: the editor opens Special dates with that date
  const healthTypes = new Set<string>();
  for (const h of (f.health || []).slice().sort((a, b) => (a.severity === b.severity ? b.n - a.n : a.severity === 'critical' ? -1 : 1)).slice(0, 3)) {
    healthTypes.add(h.type);
    add({ key: `health:${h.type}`, source: 'health', title: TYPE_TITLES[h.type] || 'Something to look at on the site', sub: `${HEADINGS.find((x) => x.key === headingOf(h.type))?.title || 'Website health'}${h.n > 1 ? ` · ${h.n} places` : ''}`, verb: 'Fix', href: `${ws}#health` });
  }
  for (const t of (f.search || []).filter((t) => !t.done && t.priority !== 'medium').slice(0, 3)) {
    if (t.key.startsWith('health:') && healthTypes.has(t.key.slice(7))) continue;
    // builder item 809: a row of the site's one list opens its own place (#hours, #domain, the live contact page)
    add({ key: `search:${t.key}`, source: 'search', title: t.title, sub: t.sub, verb: 'Open', href: /^#[a-z][\w-]*$/.test(String(t.go || '')) ? `${ws}${t.go}` : /^https:\/\//.test(String(t.go || '')) ? String(t.go) : `${ws}#search` });
  }
  if (f.reviews?.googleUnreplied) add({ key: 'reviews:google', source: 'reviews', title: f.reviews.googleUnreplied === 1 ? 'Reply to a Google review' : `Reply to ${f.reviews.googleUnreplied} Google reviews`, sub: 'Replies show under the review on Google.', verb: 'Reply', href: `${ws}#search` });
  if (f.reviews?.pending) add({ key: 'reviews:pending', source: 'reviews', title: f.reviews.pending === 1 ? 'Approve a new review' : `Approve ${f.reviews.pending} new reviews`, sub: 'None shows on their site until you do.', verb: 'Review', href: `${ws}#reviews` });
  const missed = (f.ai?.results || []).find((r) => r.kind === 'unbranded' && r.answers.length && r.answers.every((a) => a.named === false));
  if (missed) add({ key: `ai:${qkey(missed.q)}`, source: 'ai', title: `Claude doesn’t suggest them for “${missed.q}”`, sub: 'A page that answers it, in their words, helps.', verb: 'Plan', href: `${ws}#search` });
  for (const i of f.ideas.slice(0, 3)) add({ key: `idea:${i.id}`, source: 'idea', title: i.opportunity, sub: i.timing_phrase || i.suggested_next_step, verb: 'Open', href: `${ws}#plan` });
  const open = all.filter((it) => it.home || !stillDecided(decisions.decided[it.key], nowIso));   // builder 806: Home's rows go only when Home's list lets them go
  // builder item 735: this month on the reader's own clock, the marks' days with it. London is on the next month from
  // 4 PM of its last day in Burbank, and what was just put away left the list.
  const dayOf = (iso: string) => { const t = Date.parse(iso); return !Number.isFinite(t) ? '' : typeof tzo === 'number' ? new Date(t - tzo * 60_000).toISOString().slice(0, 10) : localDay(iso); };
  const month = (today || localDay(nowIso)).slice(0, 7);
  const decided = Object.entries(decisions.decided).filter(([key, d]) => dayOf(d.at).slice(0, 7) === month && DO_NEXT_OWN_KEY_RE.test(key)).map(([key, d]) => ({ key, title: d.title, state: d.state, at: d.at }));   // builder 806: an old mark on a Home row isn't this list's
  return { items: open.slice(0, DO_NEXT_SHOWN), more: Math.max(0, open.length - DO_NEXT_SHOWN), needs: open.filter((it) => it.home).length, decided };
}
