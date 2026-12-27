// ── When the picture service says no (builder item 1091) ────────────────────────────────────
// The page said "Please try again" for every no, and the reason the service gave was read and thrown away: a refused key
// looked like a hiccup, with nothing in the error log and Health green. Now a no is one of three things:
//   off      a second try can't cure it: the key, the account, the credit, the model, or a request of ours it won't take
//   this     it won't make this one, or can't read this photo: other words, or another photo, would do
//   hiccup   it is having trouble, or there was no answer: try again
// Its own reason goes in the error log (lib/part_lost.ts, which Health counts), without the key and without what the
// client asked for. The studio is told once when it fails twice in a row, and the line goes when a picture works again.
// A "this" is neither: another ask would do, and nothing is broken.
import { json } from '../../_shared/http.ts';
import { svc } from '../lib/db.ts';
import { partLost } from '../lib/part_lost.ts';
import { afterResponseOrNow } from '../lib/after_response.ts';

export interface Refusal { kind: 'off' | 'this' | 'hiccup'; detail: string }

const wordsOf = (s: unknown): string[] => String(s ?? '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];

/** The service's own words, fit to keep: no key, no account number, and nothing of what was asked for. Pure. */
export function reasonToKeep(message: unknown, key: string, asked: string): string {
  let m = String(message ?? '').replace(/\s+/g, ' ').trim();
  if (key) m = m.split(key).join('[key]');
  m = m.replace(/\bsk-[\w*.-]+/g, '[key]').replace(/\borg-\w+/g, '[account]');
  const first = wordsOf(asked.split('. ')[0]), mine = new Set(first.filter((w) => w.length > 3));
  // what it quotes back stays only when it is one name of its own (a model, a setting), never a word of theirs
  m = m.replace(/(^|[^\p{L}\p{N}])["'`‘“](.+?)["'`’”](?![\p{L}\p{N}])/gu, (all, before, inside) => (/^[\w.:/-]{1,60}$/.test(inside) && !wordsOf(inside).some((w) => mine.has(w)) ? all : `${before}[…]`));
  // three words in a row that the request had, or the whole of a shorter one, are theirs too
  const all = wordsOf(asked), three = new Set(all.slice(2).map((_, i) => all.slice(i, i + 3).join(' '))), said = wordsOf(m);
  const theirs = said.some((_, i) => i + 3 <= said.length && three.has(said.slice(i, i + 3).join(' ')))
    || (first.length > 0 && first.length < 3 && ` ${said.join(' ')} `.includes(` ${first.join(' ')} `));
  return theirs ? 'its words repeat what was asked for, so they aren’t kept' : m.slice(0, 300);
}

/** What the service answered, as one of the three. `status` null: no answer at all. Pure. */
export function refusalOf(a: { status: number | null; error?: { message?: unknown; type?: unknown; code?: unknown; param?: unknown } | null; message?: unknown }, key: string, asked: string, model: string): Refusal {
  const e = a.error || {}, code = [e.code, e.type].filter(Boolean).map(String).join(' '), s = a.status, param = String(e.param ?? '');
  const why = reasonToKeep(e.message ?? a.message ?? '', key, asked);
  const detail = `${model} ${s === null ? 'gave no answer' : `answered ${s}`}${code ? ` (${code.slice(0, 80)})` : ''}: ${why || 'no reason given'}`;
  const kind = /moderation|content_policy/.test(code) || (s !== null && s >= 400 && s < 500 && /^(prompt|image)\b/.test(param)) ? 'this'
    : /insufficient_quota|billing/.test(code) ? 'off'
    : s === null || s < 400 || s >= 500 || [408, 409, 425, 429].includes(s) ? 'hiccup' : 'off';
  return { kind, detail };
}

type Ask = 'make' | 'more' | 'change' | 'cut';
const SAFE: Record<Ask, string> = { make: 'Nothing was saved.', more: 'Your earlier options are untouched.', change: 'Your earlier options are untouched.', cut: 'Your photo is untouched.' };
/** What the page says. "Try again" only where trying again can help. Pure. */
export function refusalWords(kind: Refusal['kind'], ask: Ask): string {
  if (kind === 'off') return `${ask === 'cut' ? 'Removing backgrounds' : 'Making pictures'} isn’t working right now, and trying again won’t help. ${SAFE[ask]}`;
  if (kind === 'hiccup') return `That didn’t come through. ${SAFE[ask]} Please try again in a moment.`;
  return `${ask === 'cut' ? 'The picture service can’t use this photo.' : ask === 'more' ? 'The picture service won’t make more like that one.' : 'The picture service won’t make that one. Change the words and try again.'} ${SAFE[ask]}`;
}

type SiteOf = { id: string; client_id: string };
/** Whose news it is: the studio that looks after the site, or the business itself when nobody does. Null when it can't be
 *  told, so a client never reads what is the studio's. */
async function whoToTell(site: SiteOf): Promise<{ siteId: string; clientId: string } | null> {
  const theirs = await (await import('../lib/sender.ts')).isClientSite(site.id);
  if (theirs === false) return site.client_id ? { siteId: site.id, clientId: site.client_id } : null;
  const studio = theirs ? await (await import('../lib/client_reach.ts')).studioSiteFor(site.id) : null;
  const own = studio ? (await svc(`presence_sites?id=eq.${studio}&select=client_id&limit=1`)).json?.[0]?.client_id : null;
  return studio && own ? { siteId: studio, clientId: String(own) } : null;
}

/** A failure is noted on the studio's own list where nobody sees it (a dismissed line); the next one finds it there, and
 *  that is twice in a row. The note's time names the run, so one run is told once, and the next run is told again. */
async function tellIfTwice(site: SiteOf, kind: 'off' | 'hiccup'): Promise<void> {
  const to = await whoToTell(site); if (!to) return;
  const { raiseNotice, raiseNoticeDetailed, clearNotice } = await import('../lib/notice.ts');
  const headline = 'Making pictures isn’t working';
  const first = await raiseNoticeDetailed({ ...to, kind: 'deal_followup', period: 'pictures:once', status: 'dismissed', headline, body: 'It failed once.' });
  if (first !== 'exists') return;
  const mine = `presence_plan_notices?client_id=eq.${to.clientId}&kind=eq.deal_followup`;
  const run = String((await svc(`${mine}&period=eq.pictures:once&select=created_at&limit=1`)).json?.[0]?.created_at || ''); if (!run) return;
  if (kind === 'off') {
    await clearNotice(to.clientId, 'deal_followup', `pictures:trouble:${run}`);
    await raiseNotice({ ...to, kind: 'deal_followup', period: `pictures:off:${run}`, headline,
      body: 'The picture service has said no twice in a row. Trying again won’t help until that is put right. Nothing was saved or charged. What it said is kept in the error list, for whoever looks after Studio OS.' });
  } else if ((await svc(`${mine}&period=eq.${encodeURIComponent(`pictures:off:${run}`)}&select=id&limit=1`)).json?.length === 0) {
    await raiseNotice({ ...to, kind: 'deal_followup', period: `pictures:trouble:${run}`, headline,
      body: 'The picture service failed twice in a row. Nothing was saved or charged. It may pass by itself, so try again later.' });
  }
}

/** The service said no: its reason is kept, the studio hears when it is the second in a row, and the page gets its words. */
export async function pictureRefused(site: SiteOf, r: Refusal | undefined, ask: Ask, cors: Record<string, string>): Promise<Response> {
  const no: Refusal = r || { kind: 'hiccup', detail: 'no reason given' };
  if (no.kind === 'this') console.warn(`[visual] site=${site.id}: ${no.detail}`);
  else await afterResponseOrNow(Promise.all([partLost(ask === 'cut' ? 'removing a background' : 'making a picture')(no.detail), tellIfTwice(site, no.kind)]));
  return json({ error: no.kind === 'off' ? 'pictures_off' : no.kind === 'this' ? 'not_this_one' : 'failed', message: refusalWords(no.kind, ask) }, 502, cors);
}

/** A picture came: the count starts again, and the line about it goes. */
export async function pictureWorked(site: SiteOf): Promise<void> {
  await afterResponseOrNow((async () => {
    const to = await whoToTell(site); if (!to) return;
    const was = await svc(`presence_plan_notices?client_id=eq.${to.clientId}&kind=eq.deal_followup&period=eq.pictures:once`, { method: 'DELETE', headers: { Prefer: 'return=representation' } });
    if (was.json?.length) await (await import('../lib/notice.ts')).clearNoticePrefix(to.clientId, 'deal_followup', 'pictures:');
  })());
}
