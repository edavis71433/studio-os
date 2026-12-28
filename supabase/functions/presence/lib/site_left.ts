// ── One list of what's left for a site (builder item 809) ───────────────────────────────────
// Six lists said what was left on one site, each its own way, and they disagreed: the website's
// "Set up your site" ticked the address once a town was typed while Publish still wanted the
// street, state and ZIP; "Before you can go live" counted the same things again; the publish card
// said them a third time with a fourth line of prose above; the Google tab listed Publish and the
// domain; the health card had its own "Before you go live"; the client's Do next took the Google
// tab's whole list. (The Dec 15 whole-app trace, reports/ease-of-use-2026-12-15/WHOLE-APP-PLAN.md.)
//
// Now one rule says what is left, here, and every place draws these rows or points to them:
//   1. what Publish refuses without (the publish check's own blockers, lib/manifest_validate.ts,
//      grouped by the one fix each needs: how to reach them, where they are, their hours, ...),
//   2. the first publish,
//   3. then a domain of their own and Google,
//   4. then the nice-to-haves that never stop a publish: a logo, a real photo at the top, the
//      services.
// Whether a fact is in place is the publish check's answer, never a second guess at it, so the list
// and Publish can't disagree. Pure; GET /changes (routes/room.ts) carries the rows as `left`.
import { siteVocab, tradeWords } from './industry_vocab.ts';

export type LeftStage = 'golive' | 'publish' | 'after' | 'polish';
/** A one-press fix the row's place offers, as the new site's ready card does (builder item 566). */
export type LeftFix = 'goes_to_customers' | 'typical_hours';
export interface LeftRow {
  /** stable: contact, place, hours, name, about, check:<n>, publish, domain, google, logo, picture, offerings */
  key: string;
  stage: LeftStage;
  title: string;
  why: string;
  done: boolean;
  /** Publish refuses until it is done */
  blocks: boolean;
  /** the button's words */
  action: string;
  /** where it is done, inside the website: '#business', '#hours', '#publish', '#domain', '#google', '#cover', '#media', '#offerings' */
  href: string;
  /** the publish check's field and place, so the editor's Fix opens the very place (presence-core.js blockerOpen) */
  field?: string;
  at?: { page: string; index: number };
  /** builder item 1205: a copied service, question or part of the set-up, where it is changed */
  go?: string;
  fix?: LeftFix[];
}
export interface LeftCheck { field: string; message: string; at?: { page: string; index: number }; go?: string }
export interface LeftFacts {
  /** the publish check's blockers and warnings on the draft (validateSnapshot plus the publish stops) */
  blockers: readonly LeftCheck[];
  warnings: readonly LeftCheck[];
  /** went live at least once */
  published: boolean;
  customDomain: string | null;
  /** Google's two connections; null when the plan doesn't offer them or the read failed, and then no row is drawn */
  google: { console: boolean; listing: boolean } | null;
  logo: boolean;
  /** the photo at the top of the home page: none, the kind's stand-in, or a real one */
  cover: 'none' | 'stand_in' | 'photo';
  offerings: number;
  /** a watched site lives elsewhere: there is nothing here to build */
  monitor: boolean;
  /** a message has come in through the live site's contact form; null when unknown, and then no row is drawn */
  formMessage?: boolean | null;
  /** the live site's contact page, once it is live */
  contactUrl?: string | null;
  industry?: string | null;
  templateSlug?: string | null;
}
export interface LeftList {
  rows: LeftRow[];
  /** rows not done */
  left: number;
  total: number;
  /** rows not done that stop a publish */
  blocking: number;
}

// The publish check's fields, by the one fix each needs.
const CONTACT = /^identity\.(phone|email)$/;
const PLACE = /^location(\.(address_line1|city|region|postal_code|timezone))?$|^identity\.service_area$/;
const HOURS = /^location\.hours(\..*)?$/;
const groupOf = (field: string): 'contact' | 'place' | 'hours' | 'name' | 'about' | null => {
  if (CONTACT.test(field)) return 'contact';
  if (field === 'location') return 'place';   // no location at all: where they are, and the hours with it (below)
  if (PLACE.test(field)) return 'place';
  if (HOURS.test(field)) return 'hours';
  if (field === 'identity.business_name') return 'name';
  if (field === 'identity.description') return 'about';
  return null;
};

const PLACE_PART: Record<string, string> = { 'location.address_line1': 'the street address', 'location.city': 'the city', 'location.region': 'the state', 'location.postal_code': 'the ZIP code', 'location.timezone': 'the time zone', 'identity.service_area': 'the towns it serves' };
const DAY_NAME: Record<string, string> = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
const listOf = (xs: readonly string[]) => (xs.length <= 1 ? (xs[0] || '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** The list, in its one order. Pure. */
export function siteLeft(f: LeftFacts): LeftList {
  if (f.monitor) return { rows: [], left: 0, total: 0, blocking: 0 };
  const tw = tradeWords(siteVocab(f.industry || null, f.templateSlug || null));
  const blockers = (f.blockers || []).filter((b) => b && b.message);
  const fields = blockers.map((b) => String(b.field || ''));
  const has = (g: string) => fields.some((x) => groupOf(x) === g) || (g === 'hours' && fields.includes('location'));
  const rows: LeftRow[] = [];
  const add = (r: LeftRow) => rows.push(r);
  // 1. what Publish needs. The three facts every site needs always show, ticked when in place; a rarer one
  // shows only while it is missing.
  if (has('name')) add({ key: 'name', stage: 'golive', title: 'Add the business name', why: 'It heads every page. Publish needs it.', done: false, blocks: true, action: 'Add it', href: '#business', field: 'identity.business_name' });
  add({ key: 'contact', stage: 'golive', title: 'Add a phone number or an email', why: 'So customers can get in touch. Publish needs one of them.', done: !has('contact'), blocks: has('contact'), action: 'Add it', href: '#business', field: 'identity.phone' });
  const placeField = fields.find((x) => groupOf(x) === 'place') || 'location.address_line1';
  // what exactly is missing, when the check says: "Still missing: the state and the ZIP code."
  const parts = [...new Set(fields.map((x) => PLACE_PART[x]).filter(Boolean))];
  const placeWhy = has('place') && parts.length && !fields.includes('location') ? `Still missing: ${listOf(parts)}.` : 'A street address, or the towns it serves when it goes to its customers.';
  add({ key: 'place', stage: 'golive', title: 'Say where the business is', why: placeWhy, done: !has('place'), blocks: has('place'), action: 'Add it', href: '#business', field: placeField === 'location' ? 'location.address_line1' : placeField, ...(has('place') && !fields.includes('identity.service_area') ? { fix: ['goes_to_customers'] as LeftFix[] } : {}) });
  // the days with no hours yet: "Monday and Tuesday need hours, or to be marked closed."
  const days = [...new Set(fields.map((x) => /^location\.hours\.(mon|tue|wed|thu|fri|sat|sun)$/.exec(x)?.[1]).filter((d): d is string => !!d))].map((d) => DAY_NAME[d]);
  const hoursWhy = days.length ? `${listOf(days)} ${days.length === 1 ? 'needs' : 'need'} hours, or to be marked closed.` : 'Shown on the site, so nobody comes to a locked door.';
  add({ key: 'hours', stage: 'golive', title: 'Add opening hours', why: hoursWhy, done: !has('hours'), blocks: has('hours'), action: 'Add them', href: '#hours', field: 'location.hours', ...(has('hours') && !days.length ? { fix: ['typical_hours'] as LeftFix[] } : {}) });
  if (has('about')) add({ key: 'about', stage: 'golive', title: 'Write a line about the business', why: 'It becomes the About section. Publish needs it.', done: false, blocks: true, action: 'Write it', href: '#business', field: 'identity.description' });
  // anything else the check refuses, each in its own words, once
  const seen = new Set<string>();
  let n = 0;
  for (const b of blockers) {
    if (groupOf(String(b.field || '')) || seen.has(b.message)) continue;
    seen.add(b.message);
    add({ key: `check:${n++}`, stage: 'golive', title: b.message, why: '', done: false, blocks: true, action: 'Fix', href: '#publish', field: String(b.field || ''), ...(b.at ? { at: b.at } : {}), ...(b.go ? { go: b.go } : {}) });
  }
  // 2. the first publish
  const stopped = rows.some((r) => r.blocks && !r.done);
  add({ key: 'publish', stage: 'publish', title: f.published ? 'Published' : 'Publish the website', why: f.published ? 'It is live.' : stopped ? 'Once the rows above are done, it can go live.' : 'Look it over, then put it live.', done: f.published, blocks: false, action: 'Publish', href: '#publish' });
  // 3. a domain of their own, and Google
  add({ key: 'domain', stage: 'after', title: 'Connect a domain', why: 'A name of their own, like yourbusiness.com, in place of the built-in address. Google starts once it is connected.', done: !!String(f.customDomain || '').trim(), blocks: false, action: 'Connect a domain', href: '#domain' });
  if (f.google) {
    const both = f.google.console && f.google.listing;
    add({ key: 'google', stage: 'after', title: 'Connect Google', why: both ? 'Search Console and the Google listing are connected.'
      : f.google.console ? 'Search Console is connected. The Google listing brings reviews, calls and directions here.'
      : f.google.listing ? 'The Google listing is connected. Search Console shows what people search to find the site.'
      : 'Search Console shows what people search to find the site, and the Google listing brings reviews, calls and directions.',
      done: both, blocks: false, action: 'Connect Google', href: '#google' });
  }
  // once it is live: a message through its own contact form, so they know messages arrive (the health card's go-live list had it)
  if (f.published && f.contactUrl && typeof f.formMessage === 'boolean') {
    add({ key: 'test_message', stage: 'after', title: 'Send yourself a test message', why: f.formMessage ? 'A message from the contact form has come in.' : 'Fill in the site’s contact form once, so you know messages reach the Inbox.', done: f.formMessage, blocks: false, action: 'Open the contact page', href: f.contactUrl });
  }
  // 4. never stops a publish
  add({ key: 'logo', stage: 'polish', title: 'Add a logo', why: 'It shows at the top of every page.', done: f.logo, blocks: false, action: 'Add it', href: '#media' });
  add({ key: 'picture', stage: 'polish', title: f.cover === 'stand_in' ? 'Swap the stand-in photo at the top of the home page' : 'Choose a photo for the top of the home page', why: f.cover === 'stand_in' ? 'It is a stand-in picture of this kind of business, not of theirs.' : 'The big photo visitors see first.', done: f.cover === 'photo', blocks: false, action: 'Choose a photo', href: '#cover' });
  add({ key: 'offerings', stage: 'polish', title: `Add the ${tw.many}`, why: `What they offer, with prices if they like. The ${tw.page} says it is being updated until then.`, done: f.offerings > 0, blocks: false, action: 'Add them', href: '#offerings' });
  const left = rows.filter((r) => !r.done).length;
  return { rows, left, total: rows.length, blocking: rows.filter((r) => r.blocks && !r.done).length };
}

/** Builder item 809: the rows as the client's Do next takes them (lib/do_next.ts `search`): the open ones in the list's
 *  order, what stops a publish and Publish itself first, the nice-to-haves left for the website's own list, each with
 *  its door (`go`: the place inside the website, or the live contact page). Pure. */
export function leftForDoNext(rows: readonly LeftRow[]): Array<{ key: string; priority: 'critical' | 'high' | 'medium'; done: boolean; title: string; sub: string; go: string; stage: LeftStage }> {
  return rows.filter((r) => !r.done).map((r) => ({
    key: r.key, priority: r.blocks || r.stage === 'publish' ? 'critical' : r.stage === 'after' ? 'high' : 'medium',
    done: false, title: r.title, sub: r.why, go: r.href, stage: r.stage,
  }));
}
/** Review of PR 720 (M2): what a client's monthly report may suggest from the list: what comes after going live and the
 *  nice-to-haves, never what Publish needs or Publish itself, which are the studio's work. Pure. */
export function forClientReport<T extends { stage?: unknown }>(rows: readonly T[] | null | undefined): T[] | null {
  return rows ? rows.filter((r) => r && (r.stage === 'after' || r.stage === 'polish')) : null;
}

/** Typical hours, one press: Monday to Friday, 9 to 5, the weekend closed (Business details' hours shape). Pure. */
export const TYPICAL_HOURS: ReadonlyArray<{ day: string; closed: boolean; intervals: Array<{ open: string; close: string }> }> =
  ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => (day === 'sat' || day === 'sun'
    ? { day, closed: true, intervals: [] }
    : { day, closed: false, intervals: [{ open: '09:00', close: '17:00' }] }));
