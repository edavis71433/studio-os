// ── The project survey, on the main server (builder items 392 and 497) ─────────
// project-survey.html is the short "how did it go?" form a studio can send a client. It posted
// to the old server (clever-api's survey_response), one of the last public doors there. It now
// posts here, with the same rules: the answer is kept first (survey_responses), then the
// studio is told by email, and the page hears truthfully whether each happened.
// PUBLIC: no sign-in. The link carries no name (never a name in a web address).
//
// Builder item 497: the link is signed (lib/survey_link.ts). Only a signed link files the
// answer under its client and tells that client's studio, the one that looks after the
// client's site (Studio profile email, else its owner's). Before, any id that was sent was
// believed, and the alert always went to one fixed address. An older link (a bare id, only
// ever sent by the platform's own old nightly job) still works: the answer is kept but not
// filed under the id it names, its name isn't looked up, and the platform's address hears it
// with a line saying so. Anything else (no link, a wrong signature) is kept the same way.
import { json } from '../../_shared/http.ts';
import { svc } from '../lib/db.ts';
import { clientIp, rateAllow } from '../lib/ratelimit.ts';
import { appBase } from '../../_shared/app_url.ts';
import { readSurveyLink } from '../lib/survey_link.ts';

/** A sender may send this many an hour, and all senders together this many a day. A signed link has the
 *  same two for itself (builder item 735, review F343). */
export const SURVEY_LIMITS = { perSenderHour: 10, allDay: 50 };

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
const clip = (v: unknown, n: number) => String(v ?? '').trim().slice(0, n);
const rows = (r: { ok?: boolean; json?: unknown } | null) => (r && r.ok !== false && Array.isArray(r.json) ? r.json as any[] : []);

/** What the form sent, trimmed to size; null when there is nothing to keep. `link` is the
 *  link's ?c= exactly as the page sent it: nothing in it is believed until it is checked. Pure. */
export interface SurveyAnswer { name: string; email: string; subject: string; message: string; link: string }
export function readSurvey(body: unknown): SurveyAnswer | null {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const meta = (b.meta && typeof b.meta === 'object' ? b.meta : {}) as Record<string, unknown>;
  const message = clip(b.message, 4000);
  if (!message) return null;
  return { name: clip(b.clientName, 200), email: clip(b.clientEmail, 200), subject: clip(b.subject, 200), message, link: clip(meta.client_id, 120) };
}

/** The line an answer from a link we can't check carries, so nobody takes its name as proven. */
export const UNCHECKED_LINE = 'This came from an older survey link or one we couldn’t check, so it isn’t tied to a customer record. The name is what they typed.';

/** The studio's email: who wrote, then each line they wrote. Every word is theirs, so all of
 *  it is escaped. `unchecked` adds the line above. Pure. */
export function surveyEmail(a: Pick<SurveyAnswer, 'name' | 'email' | 'subject' | 'message'>, unchecked = false): { subject: string; html: string } {
  const who = a.name || 'A client';
  const subject = a.subject ? (a.name && !a.subject.includes(a.name) ? `${a.subject} from ${a.name}` : a.subject) : `New project survey answer${a.name ? ': ' + a.name : ''}`;
  const lines = a.message.split('\n').map((l) => l.trim()).filter(Boolean);
  const html = `<h1 style="font-size:20px;margin:0 0 12px">New project survey answer</h1>`
    + `<p style="margin:0 0 12px;color:#55526a">From ${esc(who)}${a.email ? ` · ${esc(a.email)}` : ''}</p>`
    + (unchecked ? `<p style="margin:0 0 12px;color:#55526a">${esc(UNCHECKED_LINE)}</p>` : '')
    + lines.map((l) => `<p style="margin:0 0 8px">${esc(l)}</p>`).join('')
    + `<p class="cta"><a href="${appBase()}/studio.html" style="display:inline-block;margin-top:10px;background:#5b3fa0;color:#fff;padding:9px 16px;border-radius:999px;text-decoration:none">Open Studio OS</a></p>`;
  return { subject: subject.slice(0, 200), html };
}

/** A signed link's client: their name and the address of the studio that looks after them (the
 *  first of their sites a studio lists). to '' when no studio can be reached: the answer is still
 *  kept, and nobody else's inbox is used. Never throws. */
export async function surveyClient(clientId: string): Promise<{ name: string; to: string }> {
  try {
    const [c, s] = await Promise.all([
      svc(`clients?id=eq.${clientId}&select=name&limit=1`).catch(() => null),
      svc(`presence_sites?client_id=eq.${clientId}&select=id&order=created_at.asc&limit=10`).catch(() => null),
    ]);
    const name = clip(rows(c)[0]?.name, 200);
    const siteIds = rows(s).map((r) => String(r.id || '')).filter((x) => /^[0-9a-f-]{36}$/.test(x));
    if (!siteIds.length) return { name, to: '' };
    const listed = rows(await svc(`presence_agency_clients?site_id=in.(${siteIds.join(',')})&status=eq.active&select=site_id&limit=10`).catch(() => null));
    const { studioAlertFor } = await import('../lib/service_bridge.ts');
    for (const id of siteIds.filter((x) => listed.some((l) => String(l.site_id) === x))) {
      const st = await studioAlertFor(id);
      if (st.to) return { name, to: st.to };
    }
    return { name, to: '' };
  } catch { return { name: '', to: '' }; }
}

export async function handleSurveyResponse(req: Request, cors: Record<string, string>): Promise<Response> {
  let body: unknown = null; try { body = await req.json(); } catch { /* answered below */ }
  const a = readSurvey(body);
  if (!a) return json({ error: 'bad_request', message: 'Write a few words first.' }, 400, cors);
  // item 497: only a link the server signed names a client, and only its studio hears
  const link = await readSurveyLink(a.link);
  // builder item 735 (review F343): five strangers could use up the day for everybody, so a customer's own link is counted
  // by itself. The day's ceiling is counted only for a sender still inside their own hour
  const [sender, day] = link.kind === 'signed' ? [`survey:hour:${link.clientId}`, `survey:day:${link.clientId}`] : [`survey:ip:${clientIp(req)}`, 'survey:day'];
  const ok = (await rateAllow(sender, SURVEY_LIMITS.perSenderHour, 3600)) && (await rateAllow(day, SURVEY_LIMITS.allDay, 86400));
  if (!ok) return json({ error: 'rate_limited', message: 'Thanks! We’ve had a lot of answers just now. Please try again later.' }, 429, cors);

  let clientId: string | null = null, name = a.name, to = '';
  if (link.kind === 'signed') {
    clientId = link.clientId;
    const c = await surveyClient(clientId);
    name = c.name || a.name;   // the record's name first: the link proves who it's for
    to = c.to;
  } else {
    to = Deno.env.get('OPS_ALERT_EMAIL') || 'eric@davisdigitalstudio.com';   // only the platform's old job sent unsigned links
  }

  // keep it first: email is a way to hear about it, not where it lives. Builder item 883: with the address it came from,
  // since the client may have another owner by the time somebody asks for what is kept about them
  let email = a.email.toLowerCase();
  if (!email && clientId) { const { answersFrom } = await import('../lib/survey_answers.ts'); email = await answersFrom(clientId, new Date().toISOString()).catch(() => ''); }
  const ins = await svc('survey_responses', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ client_id: clientId, client_name: name || null, client_email: email || null, message: a.message }) }).catch(() => null);
  const saved = !!ins?.ok;

  let emailed = false;
  if (to) {
    try {
      const { subject, html } = surveyEmail({ ...a, name }, link.kind !== 'signed');
      const { sendEmail } = await import('../commerce/account.ts');
      // the studio's own alert: critical, and it keeps the platform's reply-to
      emailed = await sendEmail(to, subject, html, undefined, { critical: true });
    } catch { emailed = false; }
  }
  return json({ ok: true, saved, emailed }, 200, cors);
}

// ── Builder item 710 (review 21 #9): the studio's own name, email and review link ──
// project-survey.html wrote in one studio's Google review link and email, though any studio can
// send it. The page now asks here, with the link it was opened from: a signed link answers that
// client's studio's name, its public email (Business details) and its Google listing's own review
// link. A link that finds no studio (the older unsigned links already in clients' inboxes, which
// only the platform's own job sent) answers the platform's own studio (AGENCY_SITE_ID) the same
// way; with that unset, nothing, and the page shows no review link and no address.
/** A Google review link the page may show: Google's own hosts only. Pure. */
export function googleReviewUrl(v: unknown): string {
  const s = String(v ?? '').trim();
  try {
    const u = new URL(s);
    return u.protocol === 'https:' && /^(g\.page|search\.google\.com|www\.google\.com|maps\.google\.com|maps\.app\.goo\.gl)$/.test(u.hostname) ? u.href : '';
  } catch { return ''; }
}
/** The studio that looks after this client: the first of their sites a studio lists. */
async function surveyStudioSite(clientId: string): Promise<string | null> {
  const s = rows(await svc(`presence_sites?client_id=eq.${clientId}&select=id&order=created_at.asc&limit=10`).catch(() => null));
  const ids = s.map((r) => String(r.id || '')).filter((x) => /^[0-9a-f-]{36}$/.test(x));
  if (!ids.length) return null;
  const listed = rows(await svc(`presence_agency_clients?site_id=in.(${ids.join(',')})&status=eq.active&select=site_id&limit=10`).catch(() => null));
  const { studioSiteFor } = await import('../lib/client_reach.ts');
  for (const id of ids.filter((x) => listed.some((l) => String(l.site_id) === x))) {
    const st = await studioSiteFor(id).catch(() => null);
    if (st && st !== id) return st;
  }
  return null;
}
export async function handleSurveyStudio(req: Request, cors: Record<string, string>): Promise<Response> {
  if (!(await rateAllow(`survey:studio:ip:${clientIp(req)}`, 60, 600))) return json({ error: 'rate_limited' }, 429, cors);
  const none = json({ data: { name: '', email: '', review_url: '' } }, 200, cors);
  const link = await readSurveyLink(new URL(req.url).searchParams.get('c') || '');
  const own = link.kind === 'signed' ? await surveyStudioSite(link.clientId).catch(() => null) : null;
  const platform = String(Deno.env.get('AGENCY_SITE_ID') || '').trim();
  const studio = own || (/^[0-9a-f-]{36}$/.test(platform) ? platform : null);
  if (!studio) return none;
  const [brand, ident, gbp] = await Promise.all([
    import('../lib/email_brand.ts').then((m) => m.loadEmailBrand(studio)).catch(() => null),
    svc(`presence_identity?site_id=eq.${studio}&select=email&limit=1`).catch(() => null),
    svc(`presence_connected_data?site_id=eq.${studio}&provider_key=eq.google_business_profile&select=data&limit=1`).catch(() => null),
  ]);
  const email = clip(rows(ident)[0]?.email, 200);
  return json({ data: {
    name: clip(brand?.name, 120),
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '',
    review_url: googleReviewUrl(rows(gbp)[0]?.data?.listing_review_uri),
  } }, 200, cors);
}
