// ── The form a visitor filled in (builder item 923) ──
// A site's form posts its name, and the form route looked that name up in the draft. So a form
// taken off a page, cut and pasted back, or placed with "Link" took no messages on the live site,
// days before anyone published the change, and a question changed in the draft refused the answers
// to the one visitors still saw. The form is now looked for in the version that is live, and read
// by that version's own questions, its thank-you words and its own services. The draft is asked
// next: it is all a site has before its first publish, and a page going live this minute is in it
// before its version is marked live. A read that fails is never "no such form": it stops here
// (ReadFailed), and the route asks the visitor to try again.
// Loaded when a form is sent (routes/commercial.ts), not at every wake of the server.
import { svc, mustRows } from './db.ts';
import { validateBlocks } from './site_blocks.ts';
import { linkedRefIds, resolveLinkedBlocks } from './linked_sections.ts';
import { formsIn, withServiceChoices, hasStarterServiceChoices, CALL_BACK_FORM, QUOTE_SERVICE_CHOICES, type FormDefinition } from './forms.ts';
import { isHealthPractice } from './health_practice.ts';

/** What a read found; one refused, or that ran out of time, stops the look-up. */
const rows = async (path: string, what: string): Promise<any[]> => mustRows(await svc(path).catch(() => null), what);
/** A site's lists of sections: its home page's, then each of its own pages' (builder item 57). */
const listsOf = (s: any): unknown[] => [s?.blocks, ...(Array.isArray(s?.pages) ? s.pages.map((p: any) => p?.blocks) : [])];
const formIn = (lists: unknown[], id: string): FormDefinition | undefined => lists.flatMap((l) => formsIn(l)).find((f) => f.id === id);

/** What a form needs of the newest version that went live: the copy kept of it is the live site, linked
 *  sections and all. Null before a first publish. */
async function liveVersion(siteId: string): Promise<any | null> {
  const [pub] = await rows(`presence_publishes?site_id=eq.${siteId}&status=eq.live&snapshot_id=not.is.null&select=snapshot_id&order=created_at.desc&limit=1`, 'the live version');
  if (!pub?.snapshot_id) return null;
  const [kept] = await rows(`presence_snapshots?id=eq.${pub.snapshot_id}&site_id=eq.${siteId}&select=blocks:content->settings->blocks,pages:content->settings->pages,industry:content->settings->industry,offerings:content->offerings&limit=1`, 'the live version');
  return kept ?? null;
}

/** The form as the draft has it. A linked section is read from the saved sections first, as a publish does. */
async function draftForm(siteId: string, formId: string): Promise<FormDefinition | undefined> {
  const [draft] = await rows(`presence_settings?site_id=eq.${siteId}&select=blocks,pages&limit=1`, 'the draft');
  const lists = listsOf(draft), refs = [...new Set(lists.flatMap((l) => linkedRefIds(l)))];
  const saved = new Map<string, unknown>();
  if (refs.length) for (const r of await rows(`presence_content_library?site_id=eq.${siteId}&id=in.(${refs.join(',')})&select=id,payload`, 'the saved sections')) saved.set(r.id, r.payload);
  return formIn(lists.map((l) => validateBlocks(resolveLinkedBlocks(l, (id) => saved.get(id)))), formId);
}

/** The form a visitor's message came from, ready to read it by, or null when the site has none of that name. */
export async function formSentFrom(siteId: string, formId: string): Promise<FormDefinition | null> {
  const [live, draft] = await Promise.all([liveVersion(siteId), draftForm(siteId, formId)]);
  const seen = live ? formIn(listsOf(live), formId) : undefined;
  if (seen) {
    // builder item 589: a quote form's page offers the services of its own version, in their order; one
    // published before that offers the starter's four, so either is taken
    const services = [...(Array.isArray(live.offerings) ? live.offerings : [])].sort((a, b) => (a?.sort_order ?? 0) - (b?.sort_order ?? 0)).map((o) => o?.name);
    // builder item 543: its alerts go where the owner says now, published or not; a form the draft has lost keeps its own
    return { ...withServiceChoices(seen, [...services, ...QUOTE_SERVICE_CHOICES]), notify: draft ? draft.notify : seen.notify };
  }
  // builder item 555: the built-in call back form, which a health practice's live pages carry whatever the draft holds,
  // and which any site has when it keeps no form of that name
  if (formId === CALL_BACK_FORM.id && (!draft || isHealthPractice(live?.industry))) return CALL_BACK_FORM;
  if (!draft || !hasStarterServiceChoices(draft)) return draft ?? null;
  const services = await rows(`presence_offerings?site_id=eq.${siteId}&deleted_at=is.null&is_visible=is.true&select=name&order=sort_order.asc,created_at.asc&limit=200`, 'the services');
  return withServiceChoices(draft, [...services.map((o) => o?.name), ...QUOTE_SERVICE_CHOICES]);
}
