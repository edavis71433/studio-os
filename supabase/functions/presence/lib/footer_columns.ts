// ── Columns of links in the footer (builder item 622) ───────────────────────────────────────────
// A site's footer held its name, address, phone, email, hours and social links, and nothing else:
// the studio's own site has three columns of links there (its services, its free tools, the
// studio), and they had nowhere to go. Now a footer can hold up to three titled columns, each a
// short list of links to the site's own pages or to another website, an email or a phone number.
//
// Stored on presence_settings.footer_columns (migration 0401) as the editor sends it, and made
// safe here, the one place, for the draft and the publish: a title of 40 characters at most, up to
// eight links a column, each with words of its own and an address that is one of the site's own
// pages ("/", "/about/"), an https address, an email or a phone number. Nothing else is kept, so a
// column can't carry a script or a page on another site that isn't https. Pure; imports nothing.

export const FOOTER_COLUMNS_MAX = 3;
export const FOOTER_LINKS_MAX = 8;
const TITLE_MAX = 40, LABEL_MAX = 40, HREF_MAX = 500;

export interface FooterLink { label: string; href: string }
export interface FooterColumn { title: string; links: FooterLink[] }

const words = (v: unknown, max: number): string => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';

/** A link's address as the site may use it, or '' when it can't be used. Pure. */
export function footerHref(raw: unknown): string {
  const v = typeof raw === 'string' ? raw.trim() : '';
  if (!v || v.length > HREF_MAX) return '';
  if (/^\/(?:[a-z0-9_-]+\/)*(?:#[a-z0-9_-]{1,60})?$/i.test(v)) return v;   // one of the site's own pages, maybe a part of it
  if (/^https:\/\/[^\s"'<>`]+$/i.test(v)) return v;
  if (/^mailto:[^\s"'<>`@]+@[^\s"'<>`@]+\.[^\s"'<>`@]+$/i.test(v)) return v;
  if (/^tel:\+?[0-9() .-]{3,30}$/i.test(v)) return v.replace(/\s+/g, '');
  return '';
}

/** The columns as they can be drawn: at most three, each with at least one link (a title with no
 *  links stays in the editor, as saved, and is drawn once it has one: builder item 747, the review
 *  found this line said otherwise), every link with its words and a usable address. [] when there
 *  are none. Pure. */
export function normalizeFooterColumns(raw: unknown): FooterColumn[] {
  if (!Array.isArray(raw)) return [];
  const out: FooterColumn[] = [];
  for (const c of raw) {
    if (out.length >= FOOTER_COLUMNS_MAX) break;
    if (!c || typeof c !== 'object' || Array.isArray(c)) continue;
    const x = c as Record<string, unknown>;
    const links: FooterLink[] = [];
    for (const l of Array.isArray(x.links) ? x.links : []) {
      if (links.length >= FOOTER_LINKS_MAX) break;
      if (!l || typeof l !== 'object') continue;
      const label = words((l as Record<string, unknown>).label, LABEL_MAX), href = footerHref((l as Record<string, unknown>).href);
      if (label && href) links.push({ label, href });
    }
    const title = words(x.title, TITLE_MAX);
    if (links.length) out.push({ title, links });
  }
  return out;
}
