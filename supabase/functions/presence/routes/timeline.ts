// ── /website-timeline (CMS-UX-2) — the Website Timeline ──────────────────────
// A calm, chronological story of the customer's website: "what's been happening".
// This route GATHERS from EXISTING event tables only (the same ones the CRM feed,
// the room, and the P2-D delivery bridge already read) and hands the raw rows to
// the pure buildWebsiteTimeline adapter. No new store, no new business logic.
//
// Two surfaces, ONE timeline (the merge the product wants):
//   • the customer's OWN site — publishes, content edits, scheduled publishes,
//     releases, domain, connections, insights, enquiries (site_id-scoped)
//   • their linked project (if any) — client-visible delivery/milestone/support
//     events reached through the Agency–Client Bridge (client_visible only)
import { json } from '../../_shared/http.ts';
import { svc } from '../lib/db.ts';
import type { SiteRow } from '../lib/site.ts';
import { CONNECTED_PROVIDERS } from '../connected/providers.ts';
import { linksForCustomer, shownProjects } from '../lib/service_bridge.ts';
import { buildWebsiteTimeline } from '../lib/website_timeline.ts';
import { studioZone } from '../lib/studio_clock.ts';   // builder item 735

const PROVIDER_LABEL: Record<string, string> = Object.fromEntries(CONNECTED_PROVIDERS.map((p: any) => [p.key, p.name]));
const arr = (r: { json: unknown }): any[] => (Array.isArray(r.json) ? r.json : []);

// builder item 220: a Designer's timeline is the website's own story. Enquiries, the
// business notes, the studio's project and support messages, and any change that isn't
// website work (a contact, a deal, a customer) stay with the owner and the studio.
export const WEBSITE_CHANGE_TYPES = ['identity', 'location', 'offering', 'testimonial', 'faq', 'post', 'media', 'voice', 'redirect', 'settings', 'publish', 'restore', 'site', 'domain', 'launch', 'preview', 'content_library'];

export async function handleWebsiteTimeline(site: SiteRow, cors: Record<string, string>, opts: { websiteOnly?: boolean } = {}) {
  const now = new Date().toISOString();
  const websiteOnly = opts.websiteOnly === true;
  const skip = Promise.resolve({ ok: true, json: [] });
  const changeTypes = websiteOnly ? `&entity_type=in.(${WEBSITE_CHANGE_TYPES.join(',')})` : '';

  // ── the customer's OWN site: one bounded parallel gather ───────────────────
  // The last three probes (asc, limit 1) find the EARLIEST live publish / enquiry
  // / testimonial — the real evidence behind the "first …" milestones (CMS-UX-2.1).
  const [pubs, changes, conns, moments, enquiries, scheduled, launches, domain, firstPub, firstEnq, firstTest, tz] = await Promise.all([
    svc(`presence_publishes?site_id=eq.${site.id}&select=id,kind,status,change_summary,actor_kind,created_at,completed_at&order=created_at.desc&limit=25`),
    svc(`presence_change_events?site_id=eq.${site.id}${changeTypes}&select=id,entity_type,action,summary,actor_kind,created_at&order=created_at.desc&limit=40`),
    svc(`presence_connection_events?site_id=eq.${site.id}&select=id,provider_key,action,actor_kind,created_at&order=created_at.desc&limit=15`),
    websiteOnly ? skip : svc(`presence_moments?site_id=eq.${site.id}&status=neq.suppressed&select=id,moment_key,status,headline,summary,created_at,first_seen_at&order=created_at.desc&limit=60`),   // folded to one per note by the builder
    websiteOnly ? skip : svc(`presence_form_submissions?site_id=eq.${site.id}&spam=eq.false&select=id,form_kind,name,email,message,created_at&order=created_at.desc&limit=15`),
    svc(`presence_scheduled_publishes?site_id=eq.${site.id}&status=eq.pending&select=id,scheduled_for,summary,kind,created_at&order=scheduled_for.asc&limit=5`),
    svc(`presence_launches?site_id=eq.${site.id}&select=id,name,status,created_at,updated_at,approved_at&order=created_at.desc&limit=15`),
    svc(`presence_infra_plans?site_id=eq.${site.id}&kind=eq.connect_domain&status=eq.applied&select=id,title,applied_at,created_at&order=created_at.desc&limit=5`),
    svc(`presence_publishes?site_id=eq.${site.id}&status=eq.live&kind=eq.publish&select=id,created_at,completed_at&order=created_at.asc&limit=1`),
    websiteOnly ? skip : svc(`presence_form_submissions?site_id=eq.${site.id}&spam=eq.false&select=id,created_at&order=created_at.asc&limit=1`),
    svc(`presence_change_events?site_id=eq.${site.id}&entity_type=eq.testimonial&action=eq.create&select=id,created_at&order=created_at.asc&limit=1`),
    studioZone(site.id).catch(() => ''),
  ]);

  // builder item 677 (F487): a part of the story that couldn't be read is never left out as if it hadn't happened. The
  // three "first" probes only mark a milestone, and the studio's project is beside the story, so those may go without.
  if ([pubs, changes, conns, moments, enquiries, scheduled, launches, domain].some((r) => !r.ok || !Array.isArray(r.json))) {
    return json({ error: 'read_failed', message: 'We couldn’t load what happened on this site just now. Try again in a moment.' }, 502, cors);
  }

  // provider display names, resolved server-side (never the raw key on screen)
  const connections = arr(conns).map((r) => ({ ...r, provider_label: PROVIDER_LABEL[r.provider_key] }));

  // first-of-a-kind signals — only present when a real row backs them
  const fp = arr(firstPub)[0], fe = arr(firstEnq)[0], ft = arr(firstTest)[0];
  const milestones = {
    firstPublishId: fp?.id, firstPublishAt: fp ? (fp.completed_at || fp.created_at) : undefined,
    firstEnquiryId: fe?.id, firstEnquiryAt: fe?.created_at,
    firstTestimonialId: ft?.id, firstTestimonialAt: ft?.created_at,
    onlineSince: fp ? (fp.completed_at || fp.created_at) : undefined,
  };

  // ── their linked project(s), if bridged: client-visible events only ────────
  let projectEvents: any[] = [];
  try {
    if (site.client_id && !websiteOnly) {
      const all = await linksForCustomer(site.client_id), shown = await shownProjects(all.map((l) => l.project_id), '');   // builder 954: never one hidden from them
      const links = all.filter((l) => shown.includes(String(l.project_id)));
      if (links.length) {
        const { newsNow } = await import('../lib/news_now.ts');   // builder item 1039: nothing hidden or taken off is still named
        // group linked project ids by the agency site their data lives on
        const bySite = new Map<string, string[]>();
        for (const l of links) { const a = bySite.get(l.agency_site_id) || []; a.push(l.project_id); bySite.set(l.agency_site_id, a); }
        const batches = await Promise.all([...bySite.entries()].map(([agencySite, ids]) =>
          svc(`presence_project_events?site_id=eq.${agencySite}&project_id=in.(${ids.join(',')})&client_visible=is.true&select=id,kind,actor_kind,detail,created_at&order=created_at.desc&limit=40`)
            .then((r) => newsNow(agencySite, arr(r)))
        ));
        projectEvents = batches.flat();
      }
    }
  } catch { /* best-effort — the timeline still stands on the site's own events */ }

  const timeline = buildWebsiteTimeline({
    now, tz,
    publishes: arr(pubs),
    changes: arr(changes),
    connections,
    moments: arr(moments),
    enquiries: arr(enquiries),
    scheduled: arr(scheduled),
    launches: arr(launches),
    domainActions: arr(domain),
    projectEvents,
    milestones,
  });

  return json({ data: timeline }, 200, cors);
}
