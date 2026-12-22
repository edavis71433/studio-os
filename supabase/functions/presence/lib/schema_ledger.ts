// ── Which database changes this code needs (builder list item 420) ──────────────
// Database changes reach production by hand, from an apply pack. From migration 0260 on,
// each one writes its number into presence_change_ledger when it runs, so the database
// can say which it has. This is the other half: the newest change THIS code was written
// with, which is the newest file in supabase/migrations. The health answer and the Health
// page compare the two, and the release refuses to go out while production's ledger
// doesn't have it (deploy.yml, "Database changes are in place").
//
// Adding a migration? Raise this number to the migration's own number in the same pull
// request; tests/presence/change_ledger_420_test.mjs fails until it is at least the newest
// file, and until the migration and its apply pack both end by writing their number down.
// It may name a change whose file is still in another pull request when that change is
// already on production and in APPLY-0260's backfill list: 0265 to 0267 ran before the
// ledger existed (Nov 22 2026).

export const CODE_NEWEST_CHANGE = 705;   // builder item 905 (0705, two kinds of notice the studio never got); builder item 883 (0685, a project event may say a review was asked for); sales item 199 (0675, time logged on a customer); builder item 839 (0670, sales tax on an invoice); sales items 253, 255 and 354 (0655, a pitch pack's looks and the prospect a call-back is about); builder item 629 (0650, a site marked as the studio's own); builder item 529 (0645, the footer and privacy words); builder item 794 (0640, an erase keeps fingerprints so Erase again finds who a restore brought back: a lower number, so its pack is run by hand before its release); round ten: projects-r10 (0637, one progress list), people-r10 (0610, each studio's home site; 0611, the studio last used: lower numbers that merge after 0633, so their packs are run by hand in order), ask-r10 (0618, Ask for help keeps the questions it is asked, builder 797: a lower number that merges after 0637, so its pack is run by hand), site-r10 (0633, one services list: a booking service names its service); round nine: sales-r9 (0605, Didn't land can be cleared), money-r9 (0600, a paid deposit told once; 0601, once-only keys; 0602, the settling payment), sites-r9 (0590, stock photo sizes), portal-signin-r9 (0580, one row per sharing switch) and tests-db-r9 (0575, old tables take no browser writes; 0576, old tables dropped; 0577, links for loose ids: lower numbers merged after the higher ones, so their packs are run by hand); round eight's sites-fixes-dec-13 (0560) and the safety fixes (0555, 0556) are older; 0570 to 0574, 0578, 0579, 0581 to 0589, 0591 to 0599, 0603, 0604 and 0606 to 0609 belong to the other round-nine sessions or are unused

/** The Health page's "Database changes" area, from the ledger's newest number. Pure. */
export function changesArea(newest: number | null | undefined, expected = CODE_NEWEST_CHANGE): { state: 'ok' | 'attention' | 'off'; detail: string } {
  const pad = (n: number) => String(n).padStart(4, '0');
  if (newest === null || newest === undefined) {
    return { state: 'attention', detail: `This database doesn't say which changes it has yet. Run APPLY-0260 (the ledger) and every pack after it, in order.` };
  }
  if (newest < expected) {
    return { state: 'attention', detail: `The newest database change here is ${pad(newest)}; this code needs ${pad(expected)}. Run the apply packs after ${pad(newest)}, in order, then release.` };
  }
  if (newest > expected) {
    return { state: 'ok', detail: `The newest database change here is ${pad(newest)}, ahead of this code's ${pad(expected)}: a change went in before its release.` };
  }
  return { state: 'ok', detail: `Every database change this code needs is in, up to ${pad(newest)}.` };
}
