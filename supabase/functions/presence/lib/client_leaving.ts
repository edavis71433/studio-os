// ── Builder item 534: a client who is leaving, said goodbye to in order ───────────────────
// Until now a client leaving meant five separate chores, and the one on Sites, Move to trash,
// took their website offline the moment it was pressed, before their new host was ready (and
// with Google told to forget it). Now the studio says "Client is leaving" on the site, with a
// last day:
//   - the client gets their hand-over pack at once: an email that says their website stays up
//     until that day and the pack is in their portal, drawn from the live site, not the draft
//     (routes/handover_pack.ts);
//   - the website stays up. Every day (ops/client_leaving.ts) the studio's watch looks at where
//     the client's domain points, and tells the studio once when it has moved to its new host,
//     and once when the last day comes: "nothing points here now, move it to the Trash", or
//     "their domain still points here, so it stays up until it moves";
//   - nothing is ever deleted while the domain still points here (lib/hosting_guard.ts).
// The billing side is sales item 262. Everything here is pure but studioToday, which reads the
// studio's time zone.
import { todayIn } from './special_dates.ts';
import { studioZone } from './studio_clock.ts';

/** The furthest a last day can be set. */
export const LEAVING_MAX_DAYS = 365;

const DAY_MS = 86_400_000;
/** The YYYY-MM-DD day of an instant, in UTC. */
export const dayOf = (iso: string) => String(iso).slice(0, 10);

/** Builder 668: the studio's own calendar day, from its location's time zone (Pacific when it has
 *  none, or the read fails). A last day is a day on the studio's calendar: London's day turned at
 *  4 PM in Burbank, so "today" was refused, the card said the day had come and the watch emailed
 *  "move it to the Trash" a day early. */
export async function studioToday(nowIso: string, studioSiteId: string | null | undefined): Promise<string> {
  const zone = studioSiteId ? await studioZone(String(studioSiteId)).catch(() => '') : '';
  return todayIn(nowIso, zone) || dayOf(nowIso);
}

/** Why a last day can't be kept, in a sentence, or null when it can. `today` is YYYY-MM-DD. */
export function leavingDateProblem(until: unknown, today: string): string | null {
  const d = String(until ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !Number.isFinite(Date.parse(d + 'T00:00:00Z'))) return 'Pick the last day their website stays up here.';
  if (d < today) return 'Pick a day from today on.';
  if (Date.parse(d + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z') > LEAVING_MAX_DAYS * DAY_MS) return 'Pick a day within a year.';
  return null;
}

/** What the studio's watch has said about one leaving client. */
export interface LeavingTold { moved_at?: string | null; due_at?: string | null; held_at?: string | null }

/** Pure: what the daily watch says today, if anything. `held` is whether the client's domain
 *  still points here (lib/hosting_guard.ts); `hasDomain` whether the site has one of its own.
 *    moved  their domain points elsewhere now, before the last day: said once
 *    due    the last day has come and nothing points here: move it to the Trash, said once
 *    held   the last day has come but the domain still points here: it stays up, said once */
export function leavingStep(p: { until: string; today: string; held: boolean; hasDomain: boolean; told: LeavingTold | null | undefined }): 'moved' | 'due' | 'held' | null {
  const told = p.told || {};
  const due = p.today >= p.until;
  if (!due) return p.hasDomain && !p.held && !told.moved_at ? 'moved' : null;
  if (!p.held) return told.due_at ? null : 'due';
  return told.held_at ? null : 'held';
}

/** Pure: the words on the site's card on Sites. */
export function leavingChip(p: { until: string; today: string; held: boolean | null; hasDomain: boolean; told: LeavingTold | null | undefined }): { words: string; tone: 'calm' | 'due' } {
  const told = p.told || {};
  const when = shortDay(p.until);
  if (p.today >= p.until) {
    // what the watch saw last decides, when the list doesn't look itself (held is null there)
    const dueT = Date.parse(String(told.due_at || '')), heldT = Date.parse(String(told.held_at || ''));
    const clear = p.held === false || !p.hasDomain || (p.held === null && Number.isFinite(dueT) && (!Number.isFinite(heldT) || dueT >= heldT));
    if (clear) return { words: `Leaving: ${when} has come and nothing points here. Move it to the Trash`, tone: 'due' };
    if (p.held === true || Number.isFinite(heldT)) return { words: `Leaving: ${when} has passed, their domain still points here`, tone: 'due' };
    return { words: `Leaving: ${when} has come`, tone: 'due' };
  }
  if (p.hasDomain && told.moved_at) return { words: `Leaving: their domain has moved, stays up until ${when}`, tone: 'calm' };
  return { words: `Leaving: stays up until ${when}`, tone: 'calm' };
}

/** "Dec 31" for a YYYY-MM-DD day. */
export function shortDay(day: string): string {
  const t = Date.parse(String(day).slice(0, 10) + 'T12:00:00Z');
  return Number.isFinite(t) ? new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : String(day);
}
/** "Thursday, December 31" for a YYYY-MM-DD day. */
export function longDay(day: string): string {
  const t = Date.parse(String(day).slice(0, 10) + 'T12:00:00Z');
  return Number.isFinite(t) ? new Date(t).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' }) : String(day);
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));

/** Pure: the client's email. Their website stays up until the last day, the pack is in their
 *  portal, and what to do with their domain, in plain words. */
export function leavingEmail(p: { first: string; studio: string; until: string; domain: string | null; portal: string; accent?: string }): { subject: string; html: string } {
  const when = longDay(p.until);
  const domain = p.domain
    ? `<p>Your domain, <strong>${esc(p.domain)}</strong>, is yours. When your new host is ready, change its records at the company where you bought it so it points there. Your website stays here until it does, even past ${esc(when)}, so it never goes dark in between.</p>`
    : '<p>Your website has no domain of its own, so there is nothing to move: put the pack on your new host whenever you like.</p>';
  return {
    subject: `Your website stays up until ${shortDay(p.until)}, and your hand-over pack is ready`,
    html: `<p>${p.first ? `Hi ${esc(p.first)},` : 'Hello,'}</p>`
      + `<p>${esc(p.studio)} will keep your website up and running until <strong>${esc(when)}</strong>, so you have time to move it.</p>`
      + `<p>Everything you need to run it on your own is ready in one download, drawn from your website as it is live now: every page as plain files, your photos and files, your domain and the records that keep your email working, your customers' enquiries, bookings and reviews, and your invoices. Sign in to your portal, open <strong>Account</strong>, and press <strong>Download your hand-over pack</strong>.</p>`   // builder 803: the pack is on the portal's Account page
      + domain
      + `<p class="cta"><a href="${esc(p.portal)}" style="display:inline-block;background:${esc(p.accent || '#5b3fa0')};color:#fff;padding:10px 18px;border-radius:999px;text-decoration:none">Open your portal</a></p>`,
  };
}

/** Pure: the studio's email from the daily watch, for one step. */
export function leavingStudioEmail(step: 'moved' | 'due' | 'held', p: { client: string; until: string; domain: string | null }): { subject: string; html: string } {
  const when = longDay(p.until), who = esc(p.client);
  if (step === 'moved') return {
    subject: `${p.client}: their domain has moved to its new host`,
    html: `<p><strong>${who}</strong>'s domain${p.domain ? `, ${esc(p.domain)},` : ''} points to their new host now, so their visitors see the new website.</p><p>Their site here stays up until ${esc(when)}, as you said. On that day you'll get one more email to move it to the Trash.</p>`,
  };
  if (step === 'due') return {
    subject: `${p.client}: their last day is here, and nothing points at their site`,
    html: `<p>${esc(when)} has come for <strong>${who}</strong>${p.domain ? `, and ${esc(p.domain)} points to their new host` : ''}.</p><p>Move their site to the Trash on Sites when you're ready. Nothing is lost: you can restore it from the Trash for 90 days.</p>`,
  };
  return {
    subject: `${p.client}: their last day has passed, but their domain still points here`,
    html: `<p>${esc(when)} has passed for <strong>${who}</strong>, but ${p.domain ? esc(p.domain) : 'their domain'} still points to their website here, so it stays up: taking it down would leave their visitors on an error page, and a domain left pointing at removed hosting can be taken over by a stranger.</p><p>Ask them to point the domain to their new host. You'll get one email when it moves, and the hosting is never removed while it points here.</p>`,
  };
}
