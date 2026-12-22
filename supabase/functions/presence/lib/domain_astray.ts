// ── "Your domain isn't pointing at your site", said to its owner (builder item 972, Dec 22 2026) ──
// The monthly email read "an ALIAS/CNAME-flattening record where your host supports it", with nothing to
// press and no word of what happens next. A bakery's owner needs three things: what happened, what it means
// for the people who type the address, and who puts it right. With a studio looking after the site that is
// the studio (its Home says "is showing something else, not the site · Fix" the same day); without one, the
// page that shows what to change. No records and no addresses here: both of those pages have them.
// Loaded late, by runApexDriftWatch (commerce/lifecycle.ts), only when a domain has gone astray.
import { appBase } from '../../_shared/app_url.ts';
import { sendEmail } from '../commerce/account.ts';
import { EMAIL_BRAND_DEFAULT, loadEmailBrand } from './email_brand.ts';
import { ownerReplyTo } from './service_bridge.ts';
import { escHtml } from './domain_notify.ts';

/** The bell's line. Pure. */
export const astrayBell = (domain: string, hasStudio: boolean): string => `People who type ${domain} may land in the wrong place. ${hasStudio ? 'Your studio looks after your website and will put it right.' : 'Domain & email shows what to change, and where.'}`;

/** The email. `studio` is the name of the studio that looks after the site, '' when nobody does. Pure. */
export function astrayEmail(o: { domain: string; studio: string; link: string; accent: string }): { subject: string; html: string } {
  const who = escHtml(o.studio);
  const what = `<p><strong>${escHtml(o.domain)}</strong> isn’t pointing at your website right now. People who type it may land in the wrong place.</p>`;
  return who ? {
    subject: `${o.domain} isn’t pointing at your site right now`,
    html: `${what}<p>You don’t need to do anything: ${who} looks after your website and will put it right.</p><p>If you changed something about the domain lately, reply to this email and tell them.</p>`,
  } : {
    subject: `Action needed: ${o.domain} isn’t pointing at your site`,
    html: `${what}<p>This usually happens when the domain’s settings are changed, or when it moves to another company. Domain &amp; email shows what to change, and where.</p><p class="cta"><a href="${escHtml(o.link)}" style="display:inline-block;margin-top:6px;background:${o.accent};color:#fff;padding:9px 16px;border-radius:999px;text-decoration:none">See what to change →</a></p>`,
  };
}

/** Send it: on the business's own brand, and with a studio, its name in the words and its address for the
 *  reply. Critical, since the domain is broken now: an unsubscribe never stops it. */
export async function tellAstray(person: string, site: { id: string; custom_domain: string }, studioSiteId: string | null): Promise<boolean> {
  const [brand, studio, replyTo] = await Promise.all([loadEmailBrand(site.id), studioSiteId ? loadEmailBrand(studioSiteId) : null, studioSiteId ? ownerReplyTo(studioSiteId) : '']);
  const mail = astrayEmail({ domain: site.custom_domain, studio: !studio ? '' : studio.name === EMAIL_BRAND_DEFAULT.name ? 'your studio' : studio.name, link: `${appBase()}/presence.html#domain`, accent: brand.accent });
  return await sendEmail(person, mail.subject, mail.html, brand, { critical: true, ...(replyTo ? { replyTo } : {}) }).catch(() => false);
}
