// ── The two stops Publish adds to the template's checks, in one place (builder item 680) ──────
// Review L14 #7 (Dec 13): Publish and the publish sheet stop on two things beyond the template's
// own checks: words and photos still exactly as Duplicate or a template copied them in (item 145),
// and a password page with no password on this site (item 196). The content map and the Health
// page ran the template's checks only, so they said "ready" and then Publish listed things to fix.
// Each of the three now adds the stops here. Changes the validation it is given, and returns it.
import { copiedBlockerFor } from './copied_record.ts';
import { postLinksLost } from './copied_words.ts';
import { pageLockBlockers, lockIdsIn } from './page_access.ts';
import { pageLocksFound } from '../routes/page_locks.ts';
import { siteVocab } from './industry_vocab.ts';

/** `loose`: a stop here can go without a change to the draft (copied set-up words, item 1205), so a count isn't kept. */
type Validation = { ok: boolean; blockers: unknown[]; warnings?: unknown[]; loose?: true };

export async function addPublishStops<V extends Validation>(siteId: string, content: unknown, mediaManifest: unknown[], v: V, hosts: string[] = [], templateSlug?: string | null): Promise<V> {
  // item 145: nothing copied from another site goes live untouched unless the studio kept it
  const copied = await copiedBlockerFor(siteId, content as never, mediaManifest as never, hosts);
  if (copied.stop) { v.blockers.push(copied.stop); v.ok = false; }
  if (copied.setup) v.loose = true;
  // builder item 1235: a button to a post that didn't come along, or was taken down, is said; it stops nothing
  v.warnings?.push(...postLinksLost(content));
  // item 196: a password page with no password on this site would be left off without a word
  const found = await pageLocksFound(siteId, lockIdsIn(content as never));
  if (found) for (const b of pageLockBlockers(content as never, found)) { v.blockers.push(b); v.ok = false; }
  // builder item 529: a footer link or own privacy page it can't use stops it; a missing page, or an own page that is
  // this website now (`hosts`), is said (lib/footer_words.ts, loaded only for a site that has them)
  const s = (content as { settings?: { footer?: { links?: unknown[] }; privacy?: { url?: string }; industry?: string; llms_txt?: string } })?.settings;
  if (s?.footer?.links?.length || s?.privacy?.url) {
    const fw = (await import('./footer_words.ts')).footerStops(content as never, siteVocab(s.industry, templateSlug).offeringPath, hosts);
    for (const b of fw.stop) { v.blockers.push(b); v.ok = false; }
    for (const n of fw.note) v.warnings?.push(n);
  }
  // builder item 1244: the owner's own text for AI tools goes out as they wrote it, so a page it names that not everyone can
  // open (gone, private, behind a password) is said here, never taken out of their words
  if (s?.llms_txt) {
    const { closedLinks, closedLinkWords } = await import('./footer_words.ts');
    const words = closedLinkWords(closedLinks(s.llms_txt, content as never, siteVocab(s.industry, templateSlug).offeringPath, hosts));
    if (words) v.warnings?.push({ field: 'settings.llms_txt', message: `Your text for AI tools ${words} Change it on the Google tab, under llms.txt.` });
  }
  return v;
}
