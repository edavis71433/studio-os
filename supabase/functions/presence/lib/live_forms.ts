// ── The form a visitor filled in (builder item 923) ──
// A site's form posts its name, and the form route looked that name up in the draft. So a form
// taken off a page, cut and pasted back, or placed with "Link" took no messages on the live site,
// days before anyone published the change, and a question changed in the draft refused the answers
// to the one visitors still saw. The form is now looked for in the version that is live, and read
// by that version's own questions, its thank-you words and its own services. While a new version
// goes up, visitors can have either page in front of them, so both are asked, and what either takes
// is taken (builder item 976). Two pages can have a form of one name, each with questions of its own,
// so the page a message comes from is asked first (item 979). The draft is asked last: it is all a site
// has before its first publish. A read that fails is never "no such form": it stops here (ReadFailed), and the route
// asks the visitor to try again. Its owner's list of answers looks in the same two places (item 979).
// Loaded when a form is sent or its answers are opened (routes/commercial.ts), not at every wake of the server.
import { svc, mustRows } from './db.ts';
import { validateBlocks } from './site_blocks.ts';
import { linkedRefIds, resolveLinkedBlocks } from './linked_sections.ts';
import { formsIn, validateFormValues, withServiceChoices, hasStarterServiceChoices, CALL_BACK_FORM, QUOTE_SERVICE_CHOICES, type FormDefinition, type FormValues } from './forms.ts';
import { isHealthPractice } from './health_practice.ts';
import { companionKind, STAND_IN_KINDS } from './page_access.ts';
import { ABANDON_MS, HOST_GIVE_UP_MS, ageMs } from './deploy_reconcile.ts';

/** What a read found; one refused, or that ran out of time, stops the look-up. */
const rows = async (path: string, what: string): Promise<any[]> => mustRows(await svc(path).catch(() => null), what);
const pagesOf = (s: any): any[] => (Array.isArray(s?.pages) ? s.pages : []).filter(Boolean);
/** A form of the name asked for, and where its page is: its address first ('' is Home), then the name the editor has
 *  for it (sections under Contact's own words are drawn at /contact/), and the written page it stands in for. */
interface FormAt { def: FormDefinition; at: string[] }
/** The forms of one name in a version, or in the draft: its home page's, then each of its own pages' (builder item 57). */
const formsNamed = (s: any, id: string): FormAt[] => [{ blocks: s?.blocks, slug: '' }, ...pagesOf(s)].flatMap((p: any) => {
  const slug = String(p.slug ?? ''), at = [companionKind(p) || slug, slug, ...(!p.access && STAND_IN_KINDS.includes(p.serves) ? [p.serves] : [])];
  return formsIn(p.blocks).filter((f) => f.id === id).map((def) => ({ def, at }));
});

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

/** The draft's pages, as a version has them. A linked section is read from the saved sections first, as a publish does. */
async function theDraft(siteId: string): Promise<{ blocks: unknown; pages: any[] }> {
  const [draft] = await rows(`presence_settings?site_id=eq.${siteId}&select=blocks,pages&limit=1`, 'the draft');
  const pages = pagesOf(draft), refs = [...new Set([draft, ...pages].flatMap((p) => linkedRefIds(p?.blocks)))];
  const saved = new Map<string, unknown>();
  if (refs.length) for (const r of await rows(`presence_content_library?site_id=eq.${siteId}&id=in.(${refs.join(',')})&select=id,payload`, 'the saved sections')) saved.set(r.id, r.payload);
  const read = (l: unknown) => validateBlocks(resolveLinkedBlocks(l, (id) => saved.get(id)));
  return { blocks: read(draft?.blocks), pages: pages.map((p) => ({ ...p, blocks: read(p.blocks) })) };
}

const BUILT_IN: FormAt = { def: CALL_BACK_FORM, at: ['contact'] };
/** The forms of that name on a version's pages. */
function askedBy(v: any, formId: string): FormAt[] {
  // builder item 589: a quote form's page offers the services of its own version, in their order; one
  // published before that offers the starter's four, so either is taken
  const services = [...(Array.isArray(v?.offerings) ? v.offerings : [])].sort((a, b) => (a?.sort_order ?? 0) - (b?.sort_order ?? 0)).map((o) => o?.name);
  const own = formsNamed(v, formId).map((f) => ({ ...f, def: withServiceChoices(f.def, [...services, ...QUOTE_SERVICE_CHOICES]) }));
  // builder item 555: a health practice's pages carry the built-in call back form, beside any of its own of that name (item 979)
  return formId === CALL_BACK_FORM.id && isHealthPractice(v?.industry) ? [...own, BUILT_IN] : own;
}

/** Of a version's forms of one name, the one on the page a message says it is from. From any other page it is the
 *  first: a link to the form opens that one there (lib/popup.ts). "Message us" has the built-in one on every page. */
function onPage(forms: FormAt[], from: unknown): FormAt[] {
  const page = String(from ?? '').replace(/(^|\/)index\.html$/, '').replace(/^\/+|\/+$/g, '');
  const own = forms.filter((f) => f !== BUILT_IN), on = own.filter((f) => f.at.includes(page));
  return [...(on.length ? on : own.slice(0, 1)), ...forms.slice(own.length)];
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
 *  its page asked go first: an answer left blank there is still missing, whatever another page asks. The page it names
 *  is believed first (item 979); a page with scripts off names Home, so then any page's form that asks this will do. Of
 *  those, one that takes the answers, and the one that keeps the most of them; when none does, the first says what is wrong. */
function bestRead(here: FormAt[], all: FormAt[], raw: Raw, files: Files): FormSent & FormAt {
  const asking = [here, all].map((l) => l.filter((f) => asksThis(f.def, raw))).find((l) => l.length) || here;
  const kept = (r: FormSent) => (r.read.ok ? Object.values(r.read.sub.values).join('').length : -1);
  return asking.map((f) => ({ ...f, ...readBy(f.def, raw, files) })).reduce((best, r) => (kept(r) > kept(best) ? r : best));
}

/** The form a visitor's message came from, and the message read by it, or null when the site has none of that name. */
export async function formSentFrom(siteId: string, formId: string, raw: Raw, files: Files): Promise<FormSent | null> {
  const [seen, now] = await Promise.all([versionsSeen(siteId), theDraft(siteId)]);
  const live = seen.map((v) => askedBy(v, formId)), all = live.flat(), from = raw.source_page;
  let mine = formsNamed(now, formId);
  if (all.length) {
    const best = bestRead(live.flatMap((l) => onPage(l, from)), all, raw, files);
    // builder item 543: its alerts go where the owner says now, published or not: as the draft has it on that page, or on
    // one that had none (it was moved). A form the draft has lost keeps its own, and the built-in one has none.
    const is = best.def === CALL_BACK_FORM ? undefined : mine.find((f) => f.at[0] === best.at[0]) || mine.find((f) => !all.some((x) => x !== BUILT_IN && x.at[0] === f.at[0]));
    return is ? { ...best, def: { ...best.def, notify: is.def.notify } } : best;
  }
  if (!mine.length) return formId === CALL_BACK_FORM.id ? readBy(CALL_BACK_FORM, raw, files) : null;   // which any site has when it keeps no form of that name
  if (mine.some((f) => hasStarterServiceChoices(f.def))) {
    const services = await rows(`presence_offerings?site_id=eq.${siteId}&deleted_at=is.null&is_visible=is.true&select=name&order=sort_order.asc,created_at.asc&limit=200`, 'the services');
    mine = mine.map((f) => ({ ...f, def: withServiceChoices(f.def, [...services.map((o) => o?.name), ...QUOTE_SERVICE_CHOICES]) }));
  }
  return bestRead(onPage(mine, from), mine, raw, files);
}

/** Builder item 979: one form, for its owner's list of its answers, or null when it's nowhere: as the page they have
 *  open asks it, then every other question a form of that name asks, in the draft or on the live site, so no answer
 *  visitors can still give is left out. And the pages visitors see it on; a site with no version kept goes by its draft. */
export async function formAnswered(siteId: string, formId: string, page: string): Promise<{ def: FormDefinition; pages: string[] } | null> {
  const [seen, now] = await Promise.all([versionsSeen(siteId), theDraft(siteId)]);
  const mine = formsNamed(now, formId), live = seen.flatMap((v) => askedBy(v, formId)), all = [...mine, ...live];
  const first = all.find((f) => f.at.includes(page)) || all[0];
  if (!first) return null;
  const asked = [first, ...all].flatMap((f) => f.def.fields);
  return { def: { ...first.def, fields: asked.filter((f, i) => asked.findIndex((x) => x.key === f.key) === i) }, pages: [...new Set((seen.length ? live : mine).flatMap((f) => f.at))] };
}
