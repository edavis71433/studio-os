// ── The project survey's answers, found again (builder item 863, Dec 21 2026) ────────────────
// "How did it go?" (project-survey.html, routes/project_survey.ts) keeps each answer in
// survey_responses: an old table that names the client and nothing else, no studio and no project.
// Nothing read it, so an answer lived on only in the email to the studio. This says whose each
// answer is, from what is already on record, with no change to the table:
//   the studio's own links say which projects were ever done for a client (presence_service_links,
//   made by the server, ended ones too), and Wrap up's "Ask for a review", the one place the survey
//   goes out from, leaves a review_asked event on its project with the address it went to
//   (routes/project_wrap.ts).
// An answer belongs to the project asked about last before it came. With no ask on record (a link
// made by hand), it belongs to the client's newest project by then. One answer, one project, one
// studio: a client two studios have worked for never shows one studio's answer to the other.
// An answer from a link that couldn't be checked names no client. Those were only ever the
// platform's own (project_survey.ts), so only the platform's own studio (AGENCY_SITE_ID) has them.
// Read by the project's page, both downloads, Erase this person and closing an account.
import { svc, readAll } from './db.ts';
import { UUID_RE } from './uuid.ts';

export interface SurveyAnswer {
  id: string;
  /** null: it came from a link we couldn't check */
  client_id: string | null; project_id: string | null;
  /** the name on the record when it came, or what they typed */
  name: string;
  /** whose it is: the address they typed, else the one the ask went to, else the client's own */
  email: string;
  message: string;
  asked_at: string | null; at: string | null;
}
type Link = { agency_site_id?: unknown; project_id?: unknown; customer_client_id?: unknown; created_at?: unknown };
type Asked = { project_id?: unknown; created_at?: unknown; detail?: { to?: unknown } | null };
type Row = { id?: unknown; client_id?: unknown; client_name?: unknown; client_email?: unknown; message?: unknown; created_at?: unknown };
type Client = { id?: unknown; name?: unknown; email?: unknown; contact_email?: unknown };

const s = (v: unknown) => String(v ?? '').trim();
const lower = (v: unknown) => s(v).toLowerCase();
const ms = (v: unknown) => { const t = Date.parse(s(v)); return Number.isFinite(t) ? t : 0; };
/** The last of a list by its date. Pure. */
const last = <T extends { created_at?: unknown }>(xs: T[]): T | undefined => xs.reduce<T | undefined>((a, x) => (!a || ms(x.created_at) >= ms(a.created_at) ? x : a), undefined);

/** The project an answer belongs to, among every link its client has, and the ask it answers. Pure. */
export function belongsTo(row: Row, links: Link[], asks: Asked[]): { link: Link; ask: Asked | null } | null {
  const mine = links.filter((l) => s(l.customer_client_id) === s(row.client_id) && s(row.client_id));
  if (!mine.length) return null;
  const by = ms(row.created_at);
  const ask = last(asks.filter((a) => ms(a.created_at) <= by && mine.some((l) => s(l.project_id) === s(a.project_id))));
  if (ask) return { link: mine.find((l) => s(l.project_id) === s(ask.project_id))!, ask };
  const then = last(mine.filter((l) => ms(l.created_at) <= by));
  return { link: then || mine.reduce((a, l) => (ms(l.created_at) < ms(a.created_at) ? l : a)), ask: null };
}

const chunks = (xs: string[], n = 80) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
async function readIn<T>(ids: string[], path: (list: string) => string): Promise<T[]> {
  const got = await Promise.all(chunks(ids).map((c) => readAll<T>(path(c.join(',')), { order: 'created_at.asc', max: 50_000 })));
  return got.flatMap((g) => g.rows);
}

/** Every survey answer that is this studio's, oldest first; one client's with `clientId`. null when
 *  a read failed: never "no answers". */
export async function surveyAnswersFor(studioSiteId: string, clientId = ''): Promise<SurveyAnswer[] | null> {
  if (!UUID_RE.test(studioSiteId) || (clientId && !UUID_RE.test(clientId))) return [];
  try {
    const own = await readAll<Link>(`presence_service_links?agency_site_id=eq.${studioSiteId}${clientId ? `&customer_client_id=eq.${clientId}` : ''}&select=customer_client_id`, { order: 'created_at.asc', max: 50_000 });
    const ids = [...new Set(own.rows.map((l) => s(l.customer_client_id)).filter((x) => UUID_RE.test(x)))];
    const kept = await readIn<Row>(ids, (l) => `survey_responses?client_id=in.(${l})&select=id,client_id,client_name,client_email,message,created_at`);
    const out: SurveyAnswer[] = [];
    if (kept.length) {
      // every studio's link to these clients, so an answer about another studio's project is seen as theirs
      const who = [...new Set(kept.map((r) => s(r.client_id)))];
      const [links, people] = await Promise.all([
        readIn<Link>(who, (l) => `presence_service_links?customer_client_id=in.(${l})&select=agency_site_id,project_id,customer_client_id,created_at`),
        readIn<Client>(who, (l) => `clients?id=in.(${l})&select=id,name,email,contact_email`),
      ]);
      const asks = await readIn<Asked>([...new Set(links.map((l) => s(l.project_id)).filter((x) => UUID_RE.test(x)))], (l) => `presence_project_events?project_id=in.(${l})&kind=eq.review_asked&select=project_id,created_at,detail`);
      const client = new Map(people.map((c) => [s(c.id), c]));
      for (const r of kept) {
        const b = belongsTo(r, links, asks);
        if (!b || s(b.link.agency_site_id) !== studioSiteId) continue;
        const c = client.get(s(r.client_id));
        out.push({
          id: s(r.id), client_id: s(r.client_id), project_id: s(b.link.project_id), name: s(r.client_name) || s(c?.name),
          email: lower(r.client_email) || lower(b.ask?.detail?.to) || lower(c?.email) || lower(c?.contact_email),
          message: s(r.message), asked_at: b.ask ? s(b.ask.created_at) : null, at: s(r.created_at) || null,
        });
      }
    }
    if (!clientId && studioSiteId === s(Deno.env.get('AGENCY_SITE_ID'))) {
      const loose = await readAll<Row>('survey_responses?client_id=is.null&select=id,client_name,client_email,message,created_at', { order: 'created_at.asc', max: 50_000 });
      for (const r of loose.rows) out.push({ id: s(r.id), client_id: null, project_id: null, name: s(r.client_name), email: lower(r.client_email), message: s(r.message), asked_at: null, at: s(r.created_at) || null });
    }
    return out.sort((a, b) => ms(a.at) - ms(b.at));
  } catch { return null; }
}

/** Answers gone for good, by their ids: only ever ids surveyAnswersFor gave this studio. False when one didn't go. */
export async function removeSurveyAnswers(ids: string[]): Promise<boolean> {
  for (const c of chunks(ids.filter((x) => /^\d{1,18}$/.test(x)))) {
    const d = await svc(`survey_responses?id=in.(${c.join(',')})`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }).catch(() => null);
    if (!d || !d.ok) return false;
  }
  return true;
}

// ── the words ────────────────────────────────────────────────────────────────
// The form sends its questions and answers as one text ("Rating: 5/5", "What worked: …"), kept as it came.
const PARTS: Array<[string, string]> = [
  ['Rating', 'Rating'], ['What worked', 'What worked'], ['Improve', 'What could be better'],
  ['Quote', 'In their own words'], ['Testimonial consent', 'May you quote them'],
];
/** What they wrote, question by question; an answer in any other shape comes back whole, under no question. Pure. */
export function surveySaid(message: unknown): Array<{ label: string; text: string }> {
  const out: Array<{ label: string; text: string }> = [];
  let next = 0;   // the form's questions come once each, in this order: the same words inside an answer stay in it
  for (const line of s(message).split('\n')) {
    const i = PARTS.findIndex(([k], at) => at >= next && line.startsWith(`${k}:`));
    if (i >= 0) { next = i + 1; out.push({ label: PARTS[i][1], text: line.slice(PARTS[i][0].length + 1) }); }
    else if (out.length) out[out.length - 1].text += `\n${line}`;
    else out.push({ label: '', text: line });
  }
  return out.map((p) => ({ label: p.label, text: p.label === 'May you quote them' ? (/^yes$/i.test(p.text.trim()) ? 'Yes' : 'No') : p.text.trim() })).filter((p) => p.text);
}
/** An answer in two cells: the stars, and everything else, a line for each question. Pure. */
export function surveyCells(message: unknown): { rating: string; words: string } {
  const said = surveySaid(message);
  return { rating: said.find((p) => p.label === 'Rating')?.text || '', words: said.filter((p) => p.label !== 'Rating').map((p) => (p.label ? `${p.label}: ${p.text}` : p.text)).join('\n') };
}
