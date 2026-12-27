// ── What a monthly report says about a website on its own host (builder item 943) ─────────────
// Nothing here counts that website's visits or its enquiries, and nothing is published to it, so its
// report used to tell the owner "Visits 0", "Enquiries 0", "A quiet month for visitors" and "nothing
// was published". It now says what is watched: how many days the website answered, its padlock, and the
// day its domain renews. A fact nobody could read is said as not known, never as 0. The words are here
// once, for the email (ops/monthly_report.ts reportHtml) and the PDF (lib/report_pdf.ts); the reads are
// in ops/report_watched.ts. Pure.
import { dayWords } from './day_in.ts';

export interface WatchedMonth {
  /** the website's name: harborbakery.example */
  host: string;
  /** The month's checks (every 15 minutes, monitor/watched_uptime.ts): the days in the month, the days it was looked at, the
   *  days it answered, the looks made and answered, and whether it answered on the last day looked at. Null: not read. */
  checks: { days: number; looked: number; answered: number; made: number; ok: number; last: boolean } | null;
  /** it is looked at over https, so an answer means its padlock works */
  secure: boolean;
  /** The day its domain renews on the studio's own calendar, as Domains and the reminders date it, and with whom. Null:
   *  not known. Left out of a month drawn long after, since today's date says nothing about it. */
  renews?: { on: string; past: boolean; name: string; registrar: string } | null;
}

/** A day it answered: a single missed check is a blip, as the alarms count it (monitor/heartbeat.ts). Pure. */
const answeredDay = (d: { checks: number; ok_checks: number }) => d.ok_checks > 0 && d.checks - d.ok_checks <= 1;
/** The month's days, folded. Pure. */
export function foldChecks(rows: Array<{ day: string; checks: number; ok_checks: number }>, month: string): WatchedMonth['checks'] {
  const [y, m] = month.split('-').map(Number);
  const looked = rows.filter((d) => String(d.day).startsWith(month) && Number(d.checks) > 0).sort((a, b) => a.day.localeCompare(b.day));
  return {
    days: new Date(Date.UTC(y, m, 0)).getUTCDate(), looked: looked.length, answered: looked.filter(answeredDay).length,
    made: looked.reduce((n, d) => n + Number(d.checks), 0), ok: looked.reduce((n, d) => n + Number(d.ok_checks), 0), last: looked.length > 0 && Number(looked[looked.length - 1].ok_checks) > 0,
  };
}

const n1 = (n: number) => n.toLocaleString('en-US');
const stop = (s: string) => (/[.!?]$/.test(s) ? s : s + '.');
/** The lines, each a name, an answer and a sentence, for the email and the PDF alike. Pure. */
export function watchedLines(w: WatchedMonth, monthLabel: string): Array<{ label: string; value: string; say: string }> {
  const c = w.checks, name = monthLabel.replace(/ \d{4}$/, ''), missed = c ? c.looked - c.answered : 0;
  const unread = !c ? 'We couldn’t read our checks this time.' : !c.looked ? `We didn’t check it in ${name}.` : '';
  // the share is cut, never rounded up: one missed look in a thousand isn't 100%
  const told = !c || !c.looked ? '' : c.made === 1 ? (c.ok ? 'It answered the one check we made.' : 'It didn’t answer the one check we made.')
    : c.ok === c.made ? `It answered every one of our ${n1(c.made)} checks.` : !c.ok ? `It answered none of our ${n1(c.made)} checks.`
    : `${missed ? `On ${missed} day${missed === 1 ? '' : 's'} it missed more than one check. ` : ''}It answered ${n1(c.ok)} of our ${n1(c.made)} checks, ${Math.floor((c.ok * 1000) / c.made) / 10}%.`;
  const out = [
    c && c.looked ? { label: 'Answered', value: `${c.answered} of ${c.looked} day${c.looked === 1 ? '' : 's'}`, say: told + (c.looked < c.days ? ` We checked it on ${c.looked} of the month’s ${c.days} days.` : '') } : { label: 'Answered', value: 'Not known', say: unread },
    !unread && c?.last && w.secure ? { label: 'Padlock', value: 'On', say: 'Each time it answered, the connection was secure.' }
      : { label: 'Padlock', value: 'Not known', say: unread || (w.secure ? 'It wasn’t answering when we last checked that month.' : 'We check its plain address, which has no padlock.') },
  ];
  if (w.renews === undefined) return out;
  const r = w.renews;
  return [...out, r ? { label: r.past ? 'Domain ran out' : 'Domain renews', value: dayWords(r.on, null, { month: 'short', day: 'numeric', year: 'numeric' }), say: r.registrar ? stop(`${r.name}, at ${r.registrar}`) : r.name }
    : { label: 'Domain renews', value: 'Not known', say: `We couldn’t read when ${w.host || 'it'} renews.` }];
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
/** The email's part: a line each, its answer on the right, so a phone has room for the sentence. Pure. */
export function watchedHtml(w: WatchedMonth, monthLabel: string): string {
  const top = 'border-top:1px solid #eee9e0;padding:10px 0 0';
  return `<p style="margin:0 0 8px"><strong>What we watched</strong></p><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 8px">${watchedLines(w, monthLabel).map((l) =>
    `<tr><td style="${top}">${esc(l.label)}</td><td style="${top};text-align:right;font-weight:700;white-space:nowrap">${esc(l.value)}</td></tr><tr><td colspan="2" style="padding:2px 0 10px;font-size:13px;color:#6b6478">${esc(l.say)}</td></tr>`).join('')}</table>`;
}
