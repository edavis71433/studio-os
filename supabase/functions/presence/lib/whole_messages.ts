// ── Builder item 1277: an older message, with every answer too ──
// What a form leaves holds every answer since item 1277 (lib/form_answers.ts). One kept before that is completed as it is
// listed; nothing stored changes. A file of its own because it reads the forms' own questions from the database.
import { answerLine, answersIn, bagOf, withAnswers } from './form_answers.ts';

interface Kept { site_id?: unknown; name?: unknown; email?: unknown; phone?: unknown; message?: unknown; fields?: unknown }
/** The answers a message kept before this leaves out: it is one long answer and nothing more, though others were given. */
function leftOut(row: Kept): Array<[string, string]> {
  const m = String(row.message ?? ''), all = answersIn(row.fields);
  if (!m || typeof bagOf(row.fields).__form !== 'string' || !all.some(([, v]) => v === m)) return [];
  const said = new Set([m, ...[row.name, row.email, row.phone].map((x) => String(x ?? ''))]);
  return all.filter(([, v]) => !said.has(v));
}
/** A question by its key, when its form can't be found: "party_size" reads "Party size". A question the owner wrote has a
 *  key that says nothing ("field_7"). Pure. */
const byKey = (k: string): string => (/^field_\d+$/.test(k) ? 'Another answer' : k.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()));

/** Rows as the lists of messages read them, the older ones completed: the form's own questions, in its order, read once
 *  for all of them and only when a row needs it. A read that fails leaves the questions named by their keys. */
export async function wholeMessages<T extends Kept>(rows: T[], siteId = ''): Promise<T[]> {
  const siteOf = (r: Kept) => String(r.site_id || siteId), missing = new Map(rows.map((r) => [r, leftOut(r)] as const).filter(([, l]) => l.length));
  if (!missing.size) return rows;
  const [{ svc }, { formsIn }] = await Promise.all([import('./db.ts'), import('./forms.ts')]);
  const sites = [...new Set([...missing.keys()].map(siteOf))].filter((x) => /^[0-9a-f-]{36}$/i.test(x));
  const read = sites.length ? await svc(`presence_settings?site_id=in.(${sites.join(',')})&select=site_id,blocks,pages&limit=${sites.length}`).catch(() => null) : null;
  const forms = new Map<string, Array<{ key: string; label: string }>>();
  for (const s of (read?.ok && Array.isArray(read.json) ? read.json : [])) for (const p of [s, ...(Array.isArray(s?.pages) ? s.pages : [])]) for (const f of formsIn(p?.blocks)) {
    const at = `${s.site_id}|${f.id}`; if (!forms.has(at)) forms.set(at, f.fields as Array<{ key: string; label: string }>);
  }
  return rows.map((r) => {
    const left = missing.get(r); if (!left) return r;
    const asked = forms.get(`${siteOf(r)}|${bagOf(r.fields).__form}`) || [], place = (k: string) => { const i = asked.findIndex((f) => f?.key === k); return i < 0 ? asked.length : i; };
    const lines = [...left].sort((a, b) => place(a[0]) - place(b[0])).map(([k, v]) => answerLine(String(asked[place(k)]?.label || '').trim() || byKey(k), v));
    return { ...r, message: withAnswers(String(r.message), lines) };
  });
}
