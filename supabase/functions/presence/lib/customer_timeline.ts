// ── PT-7: Customer Timeline — the business journey, from EXISTING events ─────
// Milestones the platform can already see: account created, first publish,
// indexed (search verification present), first inquiry (first non-spam form
// submission), first customer (entitlement active), and the upcoming renewal.
// It celebrates what's been reached and shows what's next — a rewarding arc, not
// a scoreboard. AN-2: first-party analytics now measure visitors, so "First
// visitor" is a real, un-faked milestone.

import { GOOGLE_WAITS } from './search_tools.ts';

export interface JourneySignals {
  createdAt: string;
  firstPublishedAt: string | null;
  /** builder item 827: a Google or Bing code is in the version live on the site (not only typed in the draft) */
  searchVerified: boolean;
  /** builder item 827: a code is typed, so the next publish puts it live */
  searchCodeSaved?: boolean;
  /** when the version carrying the code went live */
  searchLiveAt?: string | null;
  firstVisitorAt: string | null;    // AN-2: first recorded website visit (real, not faked)
  firstInquiryAt: string | null;
  firstCustomerAt: string | null;   // entitlement became active / first paid
  renewsAt: string | null;
  /** builder item 309: at its built-in address, so kept out of search until a domain is connected, whatever codes are typed */
  waitsForDomain?: boolean;
}

export interface Milestone {
  key: string;
  label: string;
  achieved: boolean;
  at: string | null;
  note: string;        // plain, celebratory when achieved; anticipatory when not
}

const ORDER: Array<{ key: string; label: string; pick: (s: JourneySignals) => { at: string | null; done: boolean }; done: string; next: string | ((s: JourneySignals) => string) }> = [
  { key: 'created', label: 'Your presence began', pick: (s) => ({ at: s.createdAt, done: true }), done: 'Your workspace was created — the journey starts here.', next: '' },
  { key: 'published', label: 'First published', pick: (s) => ({ at: s.firstPublishedAt, done: !!s.firstPublishedAt }), done: 'Your website went live for the first time. 🎉', next: 'Publish when you’re ready — this is the big one.' },
  // builder item 827 (live check, Dec 21): it ticked as a code was typed, before any publish, while the Google page said
  // "Not listed on search yet". It ticks once the code is on the live site, and until then says what that page says.
  { key: 'indexed', label: 'Findable on search', pick: (s) => ({ at: s.searchVerified ? (s.searchLiveAt || s.firstPublishedAt) : null, done: s.searchVerified }), done: 'Search engines can see your site.',
    next: (s) => (s.searchCodeSaved ? 'Not listed on search yet. Your code goes on your live site with your next publish.' : 'Not listed on search yet. Once you’re verified, search engines start listing you.') },
  { key: 'first_visitor', label: 'First visitor', pick: (s) => ({ at: s.firstVisitorAt, done: !!s.firstVisitorAt }), done: 'Someone visited your website for the first time. 🎉', next: 'Your first visitor will show up here once your site is live and shared.' },
  { key: 'first_inquiry', label: 'First inquiry', pick: (s) => ({ at: s.firstInquiryAt, done: !!s.firstInquiryAt }), done: 'Someone reached out through your website. 🎉', next: 'Your first message from a visitor will land here.' },
  { key: 'first_customer', label: 'First customer', pick: (s) => ({ at: s.firstCustomerAt, done: !!s.firstCustomerAt }), done: 'You’re up and running with Studio OS. 🎉', next: '' },
  { key: 'renewal', label: 'One year strong', pick: (s) => ({ at: s.renewsAt, done: false }), done: '', next: 'Your first renewal — a full year of being found.' },
];

/** Build the ordered milestones + the most recent celebration. Pure. */
export function buildTimeline(s: JourneySignals, _nowIso: string): { milestones: Milestone[]; latestCelebration: Milestone | null } {
  const milestones: Milestone[] = ORDER.map((m) => {
    const { at, done } = m.pick(s);
    return { key: m.key, label: m.label, achieved: done, at: done ? at : null, note: done ? m.done : typeof m.next === 'function' ? m.next(s) : m.next };
  });
  if (s.waitsForDomain) Object.assign(milestones.find((m) => m.key === 'indexed')!, { achieved: false, at: null, note: GOOGLE_WAITS });
  // the most recently achieved milestone that's worth celebrating (has an emoji marker)
  const celebrated = milestones.filter((m) => m.achieved && m.note.includes('🎉') && m.at);
  celebrated.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return { milestones, latestCelebration: celebrated[0] || null };
}
