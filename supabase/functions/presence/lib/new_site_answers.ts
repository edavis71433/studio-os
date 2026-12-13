// ── + New site's answers, as words and sections (builder list items 481 and 482) ──────────────
// What the sheet's questions become on a new site, before any AI: the answers made safe, a description
// joined from their own words, the Book a visit page with what can be booked, and a blog's first post from
// their answers alone. Used where the site is made (agency/site_start.ts) and where the draft is drawn
// beside the questions (lib/draft_preview.ts), so what is shown is what is made.
// Pure: no I/O.
import { listReadyPages } from './page_layouts.ts';
import { UUID_RE } from './uuid.ts';
import type { StoredBlock } from './site_blocks.ts';

export interface StartAbout { services: string[]; town: string; different: string }
export interface StartMake { booking: boolean; blog: boolean; draft: boolean }
export interface StartAsk { about: StartAbout; make: StartMake; photos: string[] }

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
  };
}

/** "A, B and C". Pure. */
export function listWords(xs: readonly string[]): string {
  return xs.length <= 1 ? (xs[0] || '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}

/** A service as it reads inside a sentence: "Drain cleaning" becomes "drain cleaning", but a name keeps its capitals
 *  ("LED lighting", "Sunday Brunch"). Pure. */
export function midSentence(s: string): string {
  return /^[A-Z][a-z']*(\s+[a-z0-9].*)?$/.test(s) || /^[A-Z][a-z']*$/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s;
}

/** The site's description from their answers alone, or '' without a service: "Leak repair, water heaters and drain
 *  cleaning in Burbank, CA." Only their own words, joined; nothing added. Pure. */
export function startDescription(a: StartAbout): string {
  if (!a.services.length) return '';
  const words = listWords(a.services.map((s, i) => (i ? midSentence(s) : s)));
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}${a.town ? ` in ${a.town}` : ''}.`.slice(0, 500);
}

/** A booking service's length in words: "1 hour", "45 minutes", "1 hour 30 minutes". Pure. */
export function lengthWords(min: number): string {
  const m = Math.max(0, Math.round(Number(min) || 0)), h = Math.floor(m / 60), r = m % 60;
  const hours = h ? `${h} hour${h === 1 ? '' : 's'}` : '', mins = r ? `${r} minute${r === 1 ? '' : 's'}` : '';
  return [hours, mins].filter(Boolean).join(' ') || '0 minutes';
}

/** Item 482: the Book a visit page's sections with "What you can book" filled from the services to book, each with
 *  its length (and its price when it has one), in place of "A service, Another service, One more". The rest of the
 *  ready-made page as Add a page brings it. With nothing to book, the page as it is. Pure. */
export function bookingPageBlocks(bookable: ReadonlyArray<{ name: string; duration_min: number; price_text?: string | null }>): StoredBlock[] {
  const page = listReadyPages().find((p) => p.key === 'book_a_visit');
  const blocks = structuredClone(page ? page.blocks : []) as unknown as Array<Record<string, unknown>>;
  const items = bookable.filter((t) => String(t.name || '').trim()).slice(0, 12);
  return blocks.map((b) => {
    const out = { ...b };
    if (typeof out.id === 'string') out.id = `${out.type}_${out.id}`;   // the editor's own ids for a page it adds
    if (b.type === 'cards' && b.id === 'bookable' && items.length) {
      out.cards = items.map((t) => ({ heading: String(t.name).trim().slice(0, 120), text: [lengthWords(t.duration_min), String(t.price_text || '').trim()].filter(Boolean).join(' · ') }));
    }
    return out;
  }) as unknown as StoredBlock[];
}

/** Item 482: a blog's first post from their answers alone, when there's no first draft to write one. Null with
 *  nothing to say. Pure. */
export function welcomePost(name: string, a: StartAbout): { title: string; slug: string; body_md: string; excerpt: string } | null {
  const biz = line(name, 120);
  if (!biz || (!a.services.length && !a.different)) return null;
  const parts = [
    `Welcome to ${biz}’s new website.`,
    a.services.length ? `We offer ${listWords(a.services.map(midSentence))}${a.town ? ` in ${a.town}` : ''}.` : '',
    a.different ? a.different.replace(/([^.!?])$/, '$1.') : '',
    'Have a look around, and get in touch any time.',
  ].filter(Boolean);
  return { title: 'Welcome to our new website', slug: 'welcome-to-our-new-website', body_md: parts.join('\n\n'), excerpt: parts.slice(0, 2).join(' ').slice(0, 300) };
}
