// ── What the owner is told about booking hours that wait for a publish (builder item 978) ──
// A time is offered only when it is open both on the live site and in what was typed since, so until the publish a change to
// the hours counts by halves: a day closed stops at once, a day opened waits. This is the line that says which, made once for
// the Hours card (Business details) and for Bookings. It also names hours that open nothing or run past midnight, so a slip
// like 9 AM to 5 AM is seen. Pure.
import { addDays, hoursApart, humanSlot, nightsIn, slipsIn, type BookingConfig, type HoursDay } from './booking.ts';

const NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const list = (x: string[]) => x.length < 2 ? x.join('') : `${x.slice(0, -1).join(', ')} and ${x[x.length - 1]}`;
/** "02:00" as "2 AM". */
const clock = (hhmm: string) => (humanSlot(`2023-01-01T${hhmm}`) || '').split(' at ')[1].replace(':00', '');
/** Weekdays and dates in words: "Monday to Friday and Sunday", "every day", "Saturday and Jan 14". Five at most, then how many more. */
export function daysSaid(days: HoursDay[]): string {
  const week = [1, 2, 3, 4, 5, 6, 0].filter((d) => days.includes(d)), said: string[] = [];
  if (week.length === 7) said.push('every day');
  else for (let i = 0; i < week.length;) {
    let j = i; while (j + 1 < week.length && week[j + 1] === (week[j] + 1) % 7) j++;
    if (j - i > 1) { said.push(`${NAMES[week[i]]} to ${NAMES[week[j]]}`); i = j + 1; } else said.push(NAMES[week[i++]]);
  }
  for (const d of days) if (typeof d === 'string') said.push((humanSlot(`${d}T00:00`) || d).split(', ').pop()!.split(' at ')[0]);
  return list(said.length > 6 ? [...said.slice(0, 5), `${said.length - 5} more`] : said);
}
/** Days that share a time, together, in the order they come. */
const byTime = (x: Array<[HoursDay, string]>) => [...new Set(x.map(([, at]) => at))].map((at) => ({ at: clock(at), days: x.filter((y) => y[1] === at).map(([d]) => d) }));
const starting = (t: string) => t[0].toUpperCase() + t.slice(1);

const RULE = 'A day you close stops taking bookings at once. A day you open starts when you publish.';
const DATES_RULE = 'A special date you close stops taking bookings at once. One you open starts when you publish.';
const UNREAD = 'We couldn’t check your hours against your live site just now, so this can’t say what waits for a publish. Reload to look again.';
// ── "Temporarily closed right now" and bookings (builder item 1092) ──
// The switch goes up with a publish, like the notice on the pages, and new bookings stop with it. This says beside the switch,
// and in Bookings, what the site does now, what waits, and how many bookings are still to come: they stay, and only the owner
// can tell those customers. With "Keep taking bookings for later" ticked it is Special dates that keep the closed days off.
export interface ClosedNoteInput { typed: boolean; live: boolean | null | undefined; keep: boolean; coming: number | null }   // live as below; coming: null when it couldn't be counted
export function closedNote(i: ClosedNoteInput): string {
  if (!i.typed) return i.live && !i.keep ? 'Your live site still says you’re temporarily closed, so it takes no new bookings until you publish.' : '';
  const now = i.keep ? 'You’re marked temporarily closed, and your site goes on taking bookings for every day you have open. Add the days you’re closed to Special dates.'
    : i.live === undefined ? 'You’re marked temporarily closed. We couldn’t check your live site just now, so this can’t say whether it takes bookings. Reload to look again.'
    : i.live === false ? 'You’re marked temporarily closed. Your site stops taking new bookings when you publish.' : 'You’re marked temporarily closed, so your site takes no new bookings.';
  const coming = i.coming === null ? 'We couldn’t count the bookings still to come just now. Reload to look again.' : i.coming === 0 ? 'Nobody has a booking still to come.'
    : i.coming === 1 ? '1 booking is still to come. It stays as booked, and nobody is told that you’re closed, so move or cancel it if you can’t keep it.'
    : `${i.coming.toLocaleString('en-US')} bookings are still to come. They stay as booked, and nobody is told that you’re closed, so move or cancel the ones you can’t keep.`;
  return `${now} ${coming}`;
}

export interface HoursNoteInput {
  on: boolean;                              // online booking is switched on
  own: boolean;                             // bookings have hours of their own, so only the special dates follow the business
  week: unknown;                            // the week as it was typed, for its slips
  only?: 'unsaved' | 'closed' | '';         // item 1093: nothing typed there opens anything, so the hours from before stay; or every day there is closed
  typed: BookingConfig;
  live: BookingConfig | null | undefined;   // null: never published; undefined: it couldn't be read
  goes: { typed: boolean; live: boolean };  // "We go to our customers"
  today: string;
}
export function hoursNote(i: HoursNoteInput): string {
  const last = addDays(i.today, i.typed.max_days_ahead), out: string[] = [];
  for (const x of byTime(slipsIn(i.week))) out.push(`${starting(daysSaid(x.days))}: ${x.at} to ${x.at} is no time at all${i.only === 'unsaved' ? '' : ', so it takes no bookings'}.`);
  if (i.only === 'unsaved') out.push(`No day here is open, so these hours weren’t saved. ${i.own ? 'Bookings go on with the hours from before.' : 'Bookings still follow your business hours.'}`);
  if (i.only === 'closed') out.push('Every day is closed here, so bookings follow your business hours. To take no bookings at all, switch off “Accept bookings on my website”.');
  for (const x of byTime(nightsIn(i.typed, i.today, last))) { const days = daysSaid(x.days); out.push(`${starting(days)} ${x.days.length === 1 || days === 'every day' ? 'runs' : 'run'} past midnight, to ${x.at}.`); }
  if (!i.on || i.live === null) return out.join(' ');
  if (!i.live) return [...out, UNREAD].join(' ');
  const { more, less } = hoursApart(i.typed, i.live, i.today, last);
  if (more.length) out.push(`Hours you added start taking bookings when you publish: ${daysSaid(more)}.`);
  if (less.length) out.push(`Hours you took away have stopped taking bookings already: ${daysSaid(less)}. Your site shows them until you publish.`);
  if (!more.length && !less.length) out.push(i.own ? DATES_RULE : RULE);
  if (i.goes.typed && !i.goes.live) out.push('Bookings ask for the customer’s address now, as you go to them. Your site says so when you publish.');
  if (!i.goes.typed && i.goes.live) out.push('Bookings ask for the customer’s address until you publish, as your live site says you go to them.');
  return out.join(' ');
}
