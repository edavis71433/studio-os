// ── + New site's answers, as words and sections (builder list items 481 and 482) ──────────────
// What the sheet's questions become on a new site, before any AI: the answers made safe, a description
// joined from their own words, the Book a visit page with what can be booked, and a blog's first post from
// their answers alone. Used where the site is made (agency/site_start.ts) and where the draft is drawn
// beside the questions (lib/draft_preview.ts), so what is shown is what is made.
// Pure: no I/O.
import { readyPagesFor } from './page_layouts.ts';
import { UUID_RE } from './uuid.ts';
import { LONG_HEADLINE } from './head_fit.ts';
import type { StoredBlock } from './site_blocks.ts';

export interface StartAbout { services: string[]; town: string; different: string }
export interface StartMake { booking: boolean; blog: boolean; draft: boolean }
/** Builder item 809: what Publish demands (lib/manifest_validate.ts), asked once in + New site: a phone or an email,
 *  where the business is (a street address, or the towns it serves when it goes to its customers) and the hours
 *  (Monday to Friday 9 to 5 in one press, by appointment, or open 24 hours). '' is "not said". */
export interface StartFacts {
  phone: string; email: string;
  where: '' | 'shop' | 'goes';
  street: string; city: string; region: string; zip: string;
  area: string;
  hours: '' | 'typical' | 'appointment' | 'always';
}
export interface StartAsk { about: StartAbout; make: StartMake; photos: string[]; facts: StartFacts }
const NO_FACTS: StartFacts = { phone: '', email: '', where: '', street: '', city: '', region: '', zip: '', area: '', hours: '' };
/** The longest each fact may be: as Business details takes them (lib/validate.ts, routes/content.ts LOCATION_FIELDS). */
export const FACTS_MAX = { phone: 32, email: 254, street: 160, city: 80, region: 40, zip: 16, area: 200 } as const;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** The facts as + New site sent them, made safe. A bad email is dropped, never saved. Pure. */
export function cleanFacts(v: unknown): StartFacts {
  const o = (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as Record<string, unknown>;
  const email = line(o.email, FACTS_MAX.email);
  const where = o.where === 'shop' || o.where === 'goes' ? o.where : '';
  const hours = o.hours === 'typical' || o.hours === 'appointment' || o.hours === 'always' ? o.hours : '';
  return {
    phone: line(o.phone, FACTS_MAX.phone), email: EMAIL_RE.test(email) ? email : '',
    where,
    street: where === 'shop' ? line(o.street, FACTS_MAX.street) : '', city: where === 'shop' ? line(o.city, FACTS_MAX.city) : '',
    region: where === 'shop' ? line(o.region, FACTS_MAX.region) : '', zip: where === 'shop' ? line(o.zip, FACTS_MAX.zip) : '',
    area: where === 'goes' ? line(o.area, FACTS_MAX.area) : '',
    hours,
  };
}
/** True when the facts say anything at all. Pure. */
export const factsSaid = (f: StartFacts): boolean => Object.values(f).some((x) => !!x);

/** The longest an answer may be: a service and a town as + New site's boxes take them, their own words a little more. */
export const START_MAX = { service: 80, town: 80, different: 300 } as const;
/** Their photos, at most: one to open the home page, one on each of the three services. */
export const START_PHOTOS_MAX = 4;
/** The length every booking service made here starts at, for the owner to confirm in Bookings. */
export const START_BOOKING_MIN = 60;

const line = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** The answers as + New site sent them, made safe: up to three services (no repeats), a town, their words, the
 *  ticks and up to four photo ids. Pure. */
export function cleanStart(b: unknown): StartAsk {
  const o = (b && typeof b === 'object' ? b : {}) as Record<string, unknown>;
  const about = (o.about && typeof o.about === 'object' ? o.about : {}) as Record<string, unknown>;
  const make = (o.make && typeof o.make === 'object' ? o.make : {}) as Record<string, unknown>;
  const seen = new Set<string>();
  const services = (Array.isArray(about.services) ? about.services : []).map((s) => line(s, START_MAX.service)).filter((s) => {
    const k = s.toLowerCase(); if (!s || seen.has(k)) return false; seen.add(k); return true;
  }).slice(0, 3);
  const photos = [...new Set((Array.isArray(o.photos) ? o.photos : []).map((x) => String(x || '').toLowerCase()).filter((x) => UUID_RE.test(x)))].slice(0, START_PHOTOS_MAX);
  return {
    about: { services, town: line(about.town, START_MAX.town), different: line(about.different, START_MAX.different) },
    make: { booking: make.booking === true, blog: make.blog === true, draft: make.draft === true },
    photos,
    facts: o.facts === undefined ? { ...NO_FACTS } : cleanFacts(o.facts),
  };
}

/** The opening's second line holds 300 characters (builder item 619). */
export const OPENING_MORE_MAX = 300;
/** Where their own words go at the top of Home: the line under the name when they are short, else whole as the opening's
 *  second line, so nothing they said is cut. In the newer openings the line under the name is the page's big headline, and
 *  a whole sentence filled five lines of it (builder item 969). Pure. */
export function ownWordsPlace(words: unknown): { tagline?: string; opening_more?: string } {
  const w = String(words ?? '').replace(/\s+/g, ' ').trim();
  if (!w) return {};
  return [...w].length <= LONG_HEADLINE ? { tagline: w } : { opening_more: w.slice(0, OPENING_MORE_MAX) };
}

/** "A, B and C". Pure. */
export function listWords(xs: readonly string[]): string {
  return xs.length <= 1 ? (xs[0] || '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}

/** A service as it reads inside a sentence: as the owner typed it. Builder item 772 (review Dec 13, 25 #13, L07
 *  #13): lower-casing a first capital turned names into "brazilian wax", "botox" and "invisalign" on the first
 *  page a client sees, and a plain word can't be told from a name, so their own capitals stay. Pure. */
export function midSentence(s: string): string {
  return String(s ?? '');
}

/** The site's description from their answers alone, or '' without a service: "Leak repair, water heaters and drain
 *  cleaning in Burbank, CA." Only their own words, joined; nothing added. Pure. */
export function startDescription(a: StartAbout): string {
  if (!a.services.length) return '';
  const words = listWords(a.services.map((s, i) => (i ? midSentence(s) : s)));
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}${a.town ? ` in ${a.town}` : ''}.`.slice(0, 500);
}

/** A booking service's length and price, as its card says them: "1 hour 30 minutes · $89" (the editor's Add a page says
 *  them the same way, presence-edit.js dcFillBookable). The price is written here rather than with lib/booking.ts's
 *  priceText, since that file would then load at every wake. Pure. */
export function lengthAndPrice(min?: number | null, cents?: number | null): string {
  const m = Math.max(0, Math.round(Number(min) || 0)), h = Math.floor(m / 60), r = m % 60;
  const price = cents == null || !Number.isFinite(cents) ? '' : `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
  return [[h ? `${h} hour${h === 1 ? '' : 's'}` : '', r ? `${r} minute${r === 1 ? '' : 's'}` : ''].filter(Boolean).join(' '), price].filter(Boolean).join(' · ');
}

/** Item 482: the Book a visit page's sections, with "What you can book" naming their own services in place of "A
 *  service, Another service, One more". A booking service that is switched on says its length and price. One still
 *  switched off, or a service just typed, goes by its name alone: nobody has set its length yet. With nothing to book
 *  the section is left out. Live check, Dec 21: each card kept the ready-made page's "How long it takes, and the
 *  price.", a line for the owner to replace, so a new site couldn't be published until every one was written. Pure. */
export function bookingPageBlocks(services: ReadonlyArray<string | { name: string; duration_min?: number | null; price_cents?: number | null; active?: boolean | null }>, o: { goesOut?: boolean; health?: boolean } = {}): StoredBlock[] {
  const page = readyPagesFor(o).find((p) => p.key === 'book_a_visit');   // builder item 704: a visit at their place, for one that goes to them
  const cards = services.map((x) => {
    const t = typeof x === 'string' ? { name: x } : x;
    const heading = String(t.name || '').trim().slice(0, 120), text = t.active === true ? lengthAndPrice(t.duration_min, t.price_cents) : '';
    return text ? { heading, text } : { heading };
  }).filter((c) => c.heading).slice(0, 12);
  const bookable = (b: Record<string, unknown>) => b.type === 'cards' && b.id === 'bookable';
  // builder item 555: a health practice's page names no treatment, so it has no "What you can book" (the picker names visits by length)
  return (structuredClone(page ? page.blocks : []) as unknown as Array<Record<string, unknown>>)
    .filter((b) => !bookable(b) || (!o.health && cards.length > 0))
    .map((b) => ({ ...b, ...(bookable(b) ? { cards } : {}), ...(typeof b.id === 'string' ? { id: `${b.type}_${b.id}` } : {}) })) as unknown as StoredBlock[];   // the editor's own ids for a page it adds
}

/** Item 482: a blog's first post from their answers alone, when there's no first draft to write one, or the draft
 *  came without one (builder item 739). Null with nothing typed. Pure. */
export function welcomePost(name: string, a: StartAbout): { title: string; slug: string; body_md: string; excerpt: string } | null {
  const biz = line(name, 120);
  if (!biz || (!a.services.length && !a.different && !a.town)) return null;
  const parts = [
    `Welcome to ${biz}’s new website.`,
    a.services.length ? `We offer ${listWords(a.services.map(midSentence))}${a.town ? ` in ${a.town}` : ''}.` : a.town ? `We’re in ${a.town}.` : '',
    a.different ? a.different.replace(/([^.!?])$/, '$1.') : '',
    'Have a look around, and get in touch any time.',
  ].filter(Boolean);
  return { title: 'Welcome to our new website', slug: 'welcome-to-our-new-website', body_md: parts.join('\n\n'), excerpt: parts.slice(0, 2).join(' ').slice(0, 300) };
}
