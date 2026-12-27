// ── Builder item 1277: every answer a form got, in the message it leaves ──
// A form with a box for a longer text left that text alone as its message, so Messages, the alert
// email, a deal's notes and every list of enquiries said nothing of the service, the budget, the date
// or a tick; only the form's own table of answers had them. The message is now the visitor's own
// words and, under them, every other question they answered, each with its label (lib/forms.ts
// validateFormValues). What goes back to a visitor quotes their own words alone (ownWords), as before,
// and a message kept before this is completed where it is listed (wholeMessages); nothing stored changes.

type Bag = Record<string, unknown>;
const bagOf = (x: unknown): Bag => (x && typeof x === 'object' && !Array.isArray(x) ? x as Bag : {});

/** One answered question, as a line: "Rough budget: $1,000–$5,000", "How many lamps? 7". Pure. */
export function answerLine(label: string, value: string): string {
  const l = label.trim(), v = value.trim();
  return `${l}${/[?!.:…]$/.test(l) ? '' : ':'}${v.includes('\n') ? '\n' : ' '}${v}`;
}
/** The visitor's own words, and under them the other answers, a line each. Pure. */
export const withAnswers = (words: string, lines: string[]): string => [words, lines.join('\n')].filter(Boolean).join('\n\n');

/** What a form kept as answers: its own bag, without the business's own keys ("__…"). */
const answersIn = (fields: unknown): Array<[string, string]> => Object.entries(bagOf(fields)).filter((e): e is [string, string] => !e[0].startsWith('__') && typeof e[1] === 'string' && e[1].trim() !== '');

/** The visitor's own words in a stored message, without the answers under them: what an automatic reply, a follow-up and
 *  the quote under a reply send back. A message that is only a list of answers comes back whole, as it always did. Pure. */
export function ownWords(message: unknown, fields: unknown): string {
  const m = String(message ?? '');
  return answersIn(fields).map(([, v]) => v).filter((v) => m.startsWith(`${v}\n\n`)).sort((a, b) => b.length - a.length)[0] ?? m;
}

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
