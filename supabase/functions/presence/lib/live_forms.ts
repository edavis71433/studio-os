// ── The form a visitor filled in (builder item 923) ──
// A site's form posts its name, and the form route looked that name up in the draft. So a form
// taken off a page, cut and pasted back, or placed with "Link" took no messages on the live site,
// days before anyone published the change, and a question changed in the draft refused the answers
// to the one visitors still saw. The form is now looked for in the version that is live, and read
// by that version's own questions, its thank-you words and its own services. While a new version
// goes up, visitors can have either page in front of them, so both are asked, and what either takes
// is taken (builder item 976). The draft is asked last: it is all a site has before its first
// publish. A read that fails is never "no such form": it stops here (ReadFailed), and the route
// asks the visitor to try again.
// Loaded when a form is sent (routes/commercial.ts), not at every wake of the server.
import { svc, mustRows } from './db.ts';
import { validateBlocks } from './site_blocks.ts';
import { linkedRefIds, resolveLinkedBlocks } from './linked_sections.ts';
import { formsIn, validateFormValues, withServiceChoices, hasStarterServiceChoices, CALL_BACK_FORM, QUOTE_SERVICE_CHOICES, type FormDefinition, type FormValues } from './forms.ts';
import { isHealthPractice } from './health_practice.ts';
import { ABANDON_MS, HOST_GIVE_UP_MS, ageMs } from './deploy_reconcile.ts';

/** What a read found; one refused, or that ran out of time, stops the look-up. */
const rows = async (path: string, what: string): Promise<any[]> => mustRows(await svc(path).catch(() => null), what);
/** A site's lists of sections: its home page's, then each of its own pages' (builder item 57). */
const listsOf = (s: any): unknown[] => [s?.blocks, ...(Array.isArray(s?.pages) ? s.pages.map((p: any) => p?.blocks) : [])];
const formIn = (lists: unknown[], id: string): FormDefinition | undefined => lists.flatMap((l) => formsIn(l)).find((f) => f.id === id);

/** What a form needs of the versions a visitor can have in front of them, the live one first: the newest that
 *  went live (the copy kept of it is the live site, linked sections and all) and, builder item 976, one on its
 *  way up. The host shows the new pages a moment before their publish is marked live, and for longer when the
 *  upload outlasts the wait for it. One that failed isn't here, nor one too old to go live any more
 *  (lib/deploy_reconcile.ts), so its questions go with it. A site sends up one at a time, always its newest. */
async function versionsSeen(siteId: string): Promise<any[]> {
  const pubs = await rows(`presence_publishes?site_id=eq.${siteId}&status=in.(live,deploying)&snapshot_id=not.is.null&select=snapshot_id,status,created_at,netlify_deploy_id&order=created_at.desc&limit=2`, 'the live version');
  const live = pubs.find((p) => p.status === 'live'), up = pubs[0]?.status === 'deploying' ? pubs[0] : null;
  const goingUp = up && ageMs(up.created_at, Date.now()) < (up.netlify_deploy_id ? HOST_GIVE_UP_MS : ABANDON_MS) ? up : null;
  const ids = [...new Set([live, goingUp].filter(Boolean).map((p) => String(p.snapshot_id)))];
  if (!ids.length) return [];
  const kept = await rows(`presence_snapshots?id=in.(${ids.join(',')})&site_id=eq.${siteId}&select=id,blocks:content->settings->blocks,pages:content->settings->pages,industry:content->settings->industry,offerings:content->offerings&limit=2`, 'the live version');
  return ids.map((id) => kept.find((k) => k.id === id)).filter(Boolean);
}

/** The form as the draft has it. A linked section is read from the saved sections first, as a publish does. */
async function draftForm(siteId: string, formId: string): Promise<FormDefinition | undefined> {
  const [draft] = await rows(`presence_settings?site_id=eq.${siteId}&select=blocks,pages&limit=1`, 'the draft');
  const lists = listsOf(draft), refs = [...new Set(lists.flatMap((l) => linkedRefIds(l)))];
  const saved = new Map<string, unknown>();
  if (refs.length) for (const r of await rows(`presence_content_library?site_id=eq.${siteId}&id=in.(${refs.join(',')})&select=id,payload`, 'the saved sections')) saved.set(r.id, r.payload);
  return formIn(lists.map((l) => validateBlocks(resolveLinkedBlocks(l, (id) => saved.get(id)))), formId);
}

/** The form of that name on a version's pages. */
function askedBy(v: any, formId: string): FormDefinition | undefined {
  const own = formIn(listsOf(v), formId);
  // builder item 555: a health practice's pages carry the built-in call back form, whatever the draft holds
  if (!own) return formId === CALL_BACK_FORM.id && isHealthPractice(v?.industry) ? CALL_BACK_FORM : undefined;
  // builder item 589: a quote form's page offers the services of its own version, in their order; one
  // published before that offers the starter's four, so either is taken
  const services = [...(Array.isArray(v.offerings) ? v.offerings : [])].sort((a, b) => (a?.sort_order ?? 0) - (b?.sort_order ?? 0)).map((o) => o?.name);
  return withServiceChoices(own, [...services, ...QUOTE_SERVICE_CHOICES]);
}

/** A message read by one form: the form, its questions that take files, and what the read says. */
export interface FormSent { def: FormDefinition; fileFields: string[]; read: ReturnType<typeof validateFormValues> }
type Raw = Record<string, unknown>;
type Files = Record<string, File[]>;

function readBy(def: FormDefinition, raw: Raw, files: Files): FormSent {
  // item 147: only a file field's own files count; anything else sent as a file is ignored
  const fileFields = def.fields.filter((f) => f.type === 'file').map((f) => f.key), sent = fileFields.filter((k) => files[k]?.length);
  // a show-or-hide rule on a file box reads its files' names, as the page's rules do
  const names = Object.fromEntries(sent.map((k) => [k, files[k].map((f) => f.name).join(', ')]));
  const asSent = Object.fromEntries(sent.map((k) => [k, files[k].map((f) => ({ name: f.name, size: f.size, type: f.type }))]));
  return { def, fileFields, read: validateFormValues(def, { ...raw, ...names } as FormValues, asSent) };
}

/** The kinds of question a page sends nothing for while they are blank; it sends every other one's name, filled in or not. */
const SILENT = new Set(['radio', 'checkbox', 'consent', 'rating', 'file']);
/** Whether these are the questions of the page the message came from: it asks all that was sent (a name that starts
 *  with "_" is the page's own), and nothing is missing that its page would have sent. */
const asksThis = (def: FormDefinition, raw: Raw): boolean =>
  Object.keys(raw).every((k) => k.startsWith('_') || ['form_id', 'form_kind', 'source_page'].includes(k) || def.fields.some((f) => f.key === k))
  && def.fields.every((f) => SILENT.has(f.type) || Object.hasOwn(raw, f.key));

/** Builder item 976: the form to read a message by, of those it can have come from, in order. The ones that ask what
 *  its page asked go first: an answer left blank there is still missing, whatever the other page asks. Of those, one
 *  that takes the answers, and the one that keeps the most of them; when none does, the first says what is wrong. */
function bestRead(forms: FormDefinition[], raw: Raw, files: Files): FormSent {
  const asking = forms.filter((f) => asksThis(f, raw));
  const kept = (r: FormSent) => (r.read.ok ? Object.values(r.read.sub.values).join('').length : -1);
  return (asking.length ? asking : forms).map((f) => readBy(f, raw, files)).reduce((best, r) => (kept(r) > kept(best) ? r : best));
}

/** The form a visitor's message came from, and the message read by it, or null when the site has none of that name. */
export async function formSentFrom(siteId: string, formId: string, raw: Raw, files: Files): Promise<FormSent | null> {
  const [seen, draft] = await Promise.all([versionsSeen(siteId), draftForm(siteId, formId)]);
  const forms = seen.map((v) => askedBy(v, formId)).filter((f): f is FormDefinition => !!f);
  if (forms.length) {
    const best = bestRead(forms, raw, files);
    // builder item 543: its alerts go where the owner says now, published or not; a form the draft has lost keeps its own
    return draft && best.def !== CALL_BACK_FORM ? { ...best, def: { ...best.def, notify: draft.notify } } : best;
  }
  if (!draft) return formId === CALL_BACK_FORM.id ? readBy(CALL_BACK_FORM, raw, files) : null;   // which any site has when it keeps no form of that name
  if (!hasStarterServiceChoices(draft)) return readBy(draft, raw, files);
  const services = await rows(`presence_offerings?site_id=eq.${siteId}&deleted_at=is.null&is_visible=is.true&select=name&order=sort_order.asc,created_at.asc&limit=200`, 'the services');
  return readBy(withServiceChoices(draft, [...services.map((o) => o?.name), ...QUOTE_SERVICE_CHOICES]), raw, files);
}
