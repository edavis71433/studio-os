// ── The fact sheet (M9.5A) — ALL the truth the Writer may use ────────────────
// The Fact Law's positive half: everything the model is allowed to say comes
// from here — the client's own structured content, their voice profile, and
// the industry pack. If a fact isn't on this sheet, the Writer must ask or
// leave a placeholder; the guard enforces it either way.
import { svc } from '../lib/db.ts';
import type { SiteRow } from '../lib/site.ts';
import { isAllDay } from '../lib/phone_bar.ts';

export interface FactSheet {
  business_name: string;
  tagline: string;
  description: string;
  story: string;
  service_area: string;
  phone: string;
  email: string;
  booking_url: string;
  ordering_url: string;
  address: string;             // one line, or ''
  hours_text: string;          // compact truthful summary, or ''
  offerings: Array<{ id: string; name: string; category: string; price_text: string; description: string; visible: boolean }>;
  faq_questions: string[];
  faqs_full: Array<{ id: string; question: string; answer: string; visible: boolean }>;   // M9.5B: the editor's before-text
  posts_full: Array<{ id: string; title: string; body_md: string; excerpt: string; shown: boolean; /** body_md is only its first part */ cut?: true }>;
  post_titles: string[];
  testimonial_count: number;
  voice: { tone_notes: string; preferred_vocabulary: string; never_claim: string };
  /** Builder item 464: the kind of business (lib/industry_vocab.ts key), so the writer speaks
   *  its trade's words, never a restaurant's for a plumber. '' when the site names none. */
  industry: string;
}

/** How much of a post the AI reads. A longer one says it is cut, and is never rewritten (builder item 1017): its draft takes
 *  the place of the whole post, so the part it didn't read would be gone. */
export const POST_READ = 4000;
const DAYS: Record<string, string> = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };

export async function buildFactSheet(site: SiteRow): Promise<FactSheet> {
  const [ident, loc, voice, offs, faqs, posts, tes, setQ] = await Promise.all([
    svc(`presence_identity?site_id=eq.${site.id}&select=business_name,tagline,description,story,service_area,phone,email,booking_url,ordering_url&limit=1`),
    // every column (*): reads the same before and after 0255 adds goes_to_customers
    svc(`presence_locations?site_id=eq.${site.id}&select=*&limit=1`),
    // M9.5G: the Brand Profile is the ONE canonical voice source (presence_voice retired)
    svc(`presence_brand_profile?site_id=eq.${site.id}&select=voice_characteristics,personality,preferred_vocabulary,never_claims&limit=1`),
    svc(`presence_offerings?site_id=eq.${site.id}&deleted_at=is.null&select=id,name,category,price_text,description,is_visible&order=sort_order.asc&limit=100`),
    svc(`presence_faqs?site_id=eq.${site.id}&deleted_at=is.null&select=id,question,answer,is_visible&order=sort_order.asc&limit=30`),
    svc(`presence_posts?site_id=eq.${site.id}&deleted_at=is.null&select=id,title,body_md,excerpt,status&order=updated_at.desc&limit=10`),
    svc(`presence_testimonials?site_id=eq.${site.id}&deleted_at=is.null&select=id&limit=1`),
    svc(`presence_settings?site_id=eq.${site.id}&select=industry_key,pages&limit=1`).catch(() => null),
  ]);
  // builder item 772 (review Dec 13, 11 #20g, 11 d3): a site with its own Book a visit page books there. With no
  // booking link written, the writer asked "What is the online booking link?" and the first draft's answers said
  // "get in touch", though the page was there.
  const pagesNow = (setQ && setQ.ok && Array.isArray(setQ.json) ? setQ.json[0]?.pages : null) as Array<{ slug?: string }> | null;
  const ownBookPage = Array.isArray(pagesNow) && pagesNow.some((p) => p && p.slug === 'book-a-visit') ? '/book-a-visit/' : '';
  const i = ident.json?.[0] ?? {};
  const l = loc.json?.[0] ?? {};
  const v = voice.json?.[0] ?? {};
  const hours = Array.isArray(l.hours)
    ? l.hours.filter((d: { closed: boolean; intervals: unknown[] }) => !d.closed && (d.intervals || []).length)
        .map((d: { day: string; intervals: Array<{ open: string; close: string }> }) => `${DAYS[d.day] || d.day} ${d.intervals.some(isAllDay) ? 'open 24 hours' : d.intervals.map((x) => `${x.open}-${x.close}`).join(',')}`).join('; ')   // builder item 867
    : '';
  return {
    business_name: i.business_name || '',
    tagline: i.tagline || '', description: i.description || '', story: i.story || '',
    service_area: i.service_area || '', phone: i.phone || '', email: i.email || '',
    booking_url: i.booking_url || ownBookPage, ordering_url: i.ordering_url || '',
    // builder list item 334: a business that goes to its customers shows no street, so the writer never writes one
    address: l.goes_to_customers === true ? '' : [l.address_line1, l.city, l.region, l.postal_code].filter(Boolean).join(', '),
    hours_text: hours,
    offerings: (offs.json ?? []).map((o: Record<string, unknown>) => ({
      id: o.id, name: o.name, category: o.category, price_text: o.price_text || '',
      description: o.description || '', visible: o.is_visible !== false,
    })),
    faq_questions: (faqs.json ?? []).map((f: { question: string }) => f.question),
    faqs_full: (faqs.json ?? []).map((f: Record<string, unknown>) => ({
      id: f.id, question: f.question, answer: f.answer || '', visible: f.is_visible !== false,
    })) as FactSheet['faqs_full'],
    posts_full: (posts.json ?? []).map((p: Record<string, unknown>) => ({
      id: p.id, title: p.title, body_md: String(p.body_md || '').slice(0, POST_READ), excerpt: p.excerpt || '', shown: p.status === 'published',
      ...(String(p.body_md || '').length > POST_READ ? { cut: true } : {}),
    })) as FactSheet['posts_full'],
    post_titles: (posts.json ?? []).map((p: { title: string }) => p.title),
    testimonial_count: (tes.json ?? []).length,
    voice: {
      tone_notes: v.voice_characteristics || v.personality || '',
      preferred_vocabulary: v.preferred_vocabulary || '',
      never_claim: v.never_claims || '',
    },
    industry: String((Array.isArray(setQ?.json) && setQ!.json[0]?.industry_key) || ''),
  };
}
