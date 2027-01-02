// ── Site-level roles (A7) — the audience WITHIN one site ─────────────────────
// Distinct from the agency principal (spans a portfolio) and the operator
// (`staff`). A site's owning client is always the business_owner; additional
// people are granted a role via presence_site_members. Permissions as DATA, one
// place, pure. ADDITIVE: with no members assigned, the owner sees everything —
// exactly today's behavior — so nothing regresses. Deny-by-default.
//
// This is the foundation the client-portal differentiation, the read-only
// stakeholder, business staff, and Developer-Mode prep all build on. It does NOT
// change tenant isolation (which site) — only the audience within a site.

export type SiteRole = 'business_owner' | 'business_staff' | 'client_reviewer' | 'developer' | 'designer';

export const SITE_ROLES: readonly SiteRole[] = ['business_owner', 'business_staff', 'client_reviewer', 'developer', 'designer'];
export function isSiteRole(r: string): r is SiteRole { return (SITE_ROLES as readonly string[]).includes(r); }

export type SiteCapability =
  | 'view_all'             // see the full business-owner workspace
  | 'view_shared'          // see only items shared to the client (the client portal)
  | 'view_site'            // builder item 220: see the website itself (its words, pages, styles and files), never the business
  | 'edit'                 // edit content/drafts
  | 'approve'              // approve plans / drafts (the sign-off)
  | 'publish'              // publish to the live site
  | 'connect'              // manage connected services
  | 'configure'            // settings
  | 'delete'
  | 'export'               // download everything you can see (ownership)
  | 'invite'               // invite / manage site members
  | 'comment'              // leave comments on shared items
  | 'design'               // builder item 220: restyle the site (colours, fonts, the brand kit), never custom code
  | 'use_developer_mode';  // A8 prep — off unless the role grants it

// The one capability table. Business owner = full; business staff = operate but
// not delete/configure/invite; client reviewer = the client portal (review,
// approve, comment, export shared); designer = the website and nothing else (builder
// item 220), with 'publish' coming from their seat's switch (seatCan), never the role;
// developer = a Designer plus the code tools (builder item 495). A Developer used to
// hold everything Staff holds plus settings: customers, messages, money, connections
// and the whole download, which a client adding someone for one widget never meant.
// Someone who needs that reach gets the Staff seat.
const CAPS: Record<SiteRole, SiteCapability[]> = {
  business_owner: ['view_all', 'edit', 'approve', 'publish', 'connect', 'configure', 'delete', 'export', 'invite', 'comment', 'design'],
  business_staff: ['view_all', 'edit', 'approve', 'publish', 'connect', 'export', 'comment'],
  client_reviewer: ['view_shared', 'approve', 'export', 'comment'],
  developer: ['view_site', 'edit', 'comment', 'design', 'use_developer_mode'],
  designer: ['view_site', 'edit', 'comment', 'design'],
};

export function siteCan(role: SiteRole, cap: SiteCapability): boolean {
  return (CAPS[role] || []).includes(cap);
}

export function capabilitiesOf(role: SiteRole): SiteCapability[] {
  return [...(CAPS[role] || [])];
}

/** A reviewer is the "client" audience — sees only shared items. Everyone else
 *  (owner/staff/developer, and the operator) sees the full workspace. A Designer
 *  sees the website alone (seesSite). */
export function seesFullWorkspace(role: SiteRole): boolean {
  return siteCan(role, 'view_all');
}

/** Builder item 220: whoever sees the website's own content (lib/db.ts siteDb): the full
 *  workspace, or a Designer's website. A reviewer stays under RLS. */
export function seesSite(role: SiteRole): boolean {
  return siteCan(role, 'view_all') || siteCan(role, 'view_site');
}

/** Builder items 220 and 495: a seat on the website alone, a Designer or a Developer. It
 *  reaches only its listed routes (siteSeatAllowed), reads included, sees the website's
 *  surfaces and none of the business, and publishes only when its seat's switch says so. */
/** Builder 783d (reports/people-access-plan-2026-12-13.md, 2.4): the seat a studio role gives a teammate on the
 *  studio's home (its own website and back office), derived from their team row on every request, never stored.
 *  Owner (not the owner of record, who owns it) and Admin: Co-owner. Account manager: Staff. Content strategist,
 *  Designer and Developer: none yet, because the studio's Files and the editor's photos hold its clients' files
 *  and their wall (plan 2.7, point 3) isn't built; they work in clients' sites through their own Designer or
 *  Developer seats there. Support and Read only: none (decision 1). Pure. */
export function homeSeatRole(studioRole: string | null | undefined): SiteRole | null {
  if (studioRole === 'owner' || studioRole === 'admin') return 'business_owner';
  if (studioRole === 'account_manager') return 'business_staff';
  return null;
}

export function websiteOnly(role: string | null | undefined): boolean {
  return isSiteRole(String(role || '')) && siteCan(role as SiteRole, 'view_site') && !siteCan(role as SiteRole, 'view_all');
}

// ── Builder item 220: one seat, as it stands ──────────────────────────────────
// A role says what a seat may do, except for one thing a Designer's seat says for
// itself: whether they publish. Publishing is "as the owner or the studio allows", a
// switch on the seat (presence_site_members.can_publish, migration 0223), off unless
// someone who manages people turns it on. Every other role ignores the switch.
export interface Seat { role: string; can_publish?: boolean | null }
export function seatCan(seat: Seat, cap: SiteCapability): boolean {
  if (!isSiteRole(seat.role)) return false;
  if (cap === 'publish' && websiteOnly(seat.role)) return seat.can_publish === true;   // item 495: a Developer's seat too
  return siteCan(seat.role, cap);
}
export function seatCapabilities(seat: Seat): SiteCapability[] {
  if (!isSiteRole(seat.role)) return [];
  const caps = capabilitiesOf(seat.role);
  return websiteOnly(seat.role) && seat.can_publish === true ? [...caps, 'publish'] : caps;
}

// ── Builder item 220: each role in one sentence, what it sees and never sees ──
// Wix's Manage Roles says plainly what each role can't reach (Nov 12 review, file 02,
// finding 4). These are the words a person reads wherever a role is picked or shown:
// the invite email (lib/workspace.ts), the People list (GET /portal/members) and the
// member's own screen (GET /portal/context, `you`). people.js keeps its own copy for
// the invite sheet; tests/presence/designer_role_test.mjs keeps the two the same.
export const SEAT_WORDS: Record<SiteRole, { name: string; sees: string; you: string }> = {
  business_owner: { name: 'Co-owner', sees: 'Sees everything the owner sees, customers, messages and money included, and can do anything except hand the site over.', you: 'You see everything the owner sees, customers, messages and money included, and can do anything except hand the site over.' },
  business_staff: { name: 'Staff', sees: 'Sees the website, customers, messages and invoices, but can’t delete anything or change settings.', you: 'You see the website, customers, messages and invoices; deleting things and settings stay with the owner.' },
  developer: { name: 'Developer', sees: 'Sees only the website, its pages, styles and photos, plus the code tools, and never customers, contacts, deals, invoices or messages.', you: 'You see the website, its pages, styles and photos, and the code tools. Customers, contacts, deals, invoices and messages stay with the owner and the studio.' },
  designer: { name: 'Designer', sees: 'Sees only the website, its pages, styles and photos, and never customers, contacts, deals, invoices or messages.', you: 'You see the website, its pages, styles and photos. Customers, contacts, deals, invoices and messages stay with the owner and the studio.' },
  client_reviewer: { name: 'Reviewer', sees: 'Sees only what you share with them, to approve and leave notes, and nothing else.', you: 'You see what the business shares with you, to approve and leave notes.' },
};

/** Who publishes a Designer's (or a Developer's, item 495) work, in a line under their role. */
export function publishWords(seat: Seat, you = true): string {
  if (!websiteOnly(seat.role)) return '';
  if (seat.can_publish === true) return you ? 'You can publish your changes when they’re ready.' : 'Can publish their changes to the live site.';
  return you ? 'The owner or the studio publishes your changes.' : 'Their changes wait in the draft until the owner or the studio publishes.';
}

// ── What a member's write on the content data path needs ─────────────────────
// A member reaches content through the service role (lib/db.ts siteDb), so RLS
// can't hold them to the table above: routes/workspace.ts memberWriteGate does,
// with this. Owners and a studio scoped in never pass through it.
//
// presence_settings is one row holding two kinds of thing. These fields are the
// website itself, so 'edit' covers them. Anything else, including a field added
// later, is account configuration (verification codes, automation switches) and
// needs 'configure'.
export const SETTINGS_CONTENT_FIELDS: ReadonlySet<string> = new Set([
  'category_order', 'cover_media_id', 'logo_media_id', 'og_media_id',
  'icon_media_id',   // builder list item 158: the site's own small icon, part of the look like the logo
  'announcement_text', 'announcement_url', 'announcement_expires_at',
  'popup',   // builder list item 148: the site's pop-up is content, like the announcement bar
  'message_bubble',   // builder item 514: the "Message us" button is content, like the pop-up
  'hero_layout', 'nav_style', 'sections_hidden', 'sections_order', 'footer_hours', 'footer_social',
  'footer_columns',   // builder item 622: the footer's columns of links are content, like the menu
  'footer_line', 'footer_links', 'privacy_words', 'privacy_url',   // builder item 529: edit, as the business details
  'pages_noindex', 'page_seo', 'blocks', 'pages', 'nav',
  'post_categories', 'post_authors',   // builder list item 40: the blog's categories and authors are content
]);

/** The capability this write needs, or null when it isn't a write on the content
 *  data path. Pure. `settingsFields` is the body's keys, for PUT /settings and PUT /location only. */
export function contentWriteNeeds(route: string, method: string, settingsFields: string[] = []): SiteCapability | null {
  if (method === 'PUT' && route === '/location' && settingsFields.includes('timezone')) return 'configure';   // builder item 998: it moves what Bookings offers at once, and takes what Bookings' own settings take
  if (method === 'PUT' && (route === '/identity' || route === '/location' || route === '/brand/profile')) return 'edit';
  if (method === 'POST' && route === '/pages/duplicate') return 'edit';
  if (method === 'POST' && /^\/pages\/deleted\/[0-9a-f-]{36}\/restore$/.test(route)) return 'edit';   // item 154: putting a deleted page back is an edit of the pages
  if (method === 'PUT' && route === '/settings') return settingsFields.every((f) => SETTINGS_CONTENT_FIELDS.has(f)) ? 'edit' : 'configure';
  if (method === 'POST' && /^\/(?:offerings|testimonials|faqs|posts)\/[0-9a-f-]{36}\/restore$/.test(route)) return 'edit';   // builder item 921: so is putting back a removed post, service, review or question
  const m = route.match(/^\/(?:offerings|testimonials|faqs|posts)(\/[0-9a-f-]{36})?$/);
  if (!m) return null;
  if (method === 'POST' && !m[1]) return 'edit';
  if ((method === 'PUT' || method === 'PATCH') && m[1]) return 'edit';
  if (method === 'DELETE' && m[1]) return 'delete';
  return null;
}

// ── What a member's write anywhere else needs ────────────────────────────────
// Every other route writes with the service role whoever calls it, so this list is
// what holds a member to the table above. Owners, a studio scoped in and platform
// staff never pass through it. Audited route by route and decided 2026-11-05.
//
// Only delete and configure refuse staff and owner seats; they hold the rest. A reviewer
// stops at reviewerAllowed first, and a Designer or a Developer at their own route lists
// (siteSeatAllowed), before this. A write that isn't listed is refused, so a new route is
// closed to members until it is decided.
//
// 'open' needs no capability: a mark on the caller's own reading, a question that
// writes nothing, or a route that checks the role itself and says why in its answer.
export type MemberWriteNeed = SiteCapability | 'open';

const ID = '[0-9a-f-]{36}';
const KEY = '[a-z0-9_]+';
const MEMBER_WRITES: Array<[MemberWriteNeed, string[]]> = [
  ['delete', [
    `POST /client/retainers/${ID}/cancel`,   // sales item 117: stopping the business's own recurring payment is the owner's call
    `DELETE /(media|assets|redirects|content-library|publishes/checkpoints|bookings/types|knowledge/docs)/${ID}`,
    `DELETE /assets/${ID}/forever`,   // builder list item 218: a file in the Trash deleted for good, like the Delete that put it there
    `DELETE /sales/(contacts|deals|proposals|contracts|templates|estimates)/${ID}`,
    `DELETE /sales/prospects/${ID}`,   // sales review item 112: taking a prospect off the list
    `DELETE /forms/inbox/${ID}`,   // builder list item 203: an enquiry and its files go to Recently deleted (builder item 546)
    `POST /sales/contacts/${ID}/erase`,   // builder item 546: erasing a person for good; the route also refuses any seat but a co-owner
    'POST /people/erase',   // builder item 794: the same erase, found by their record or by an email alone
    `POST /people/erasures/${ID}/again`,   // builder item 794: erasing again the people a restore brought back
    `DELETE /projects/${ID}/deliverables/${ID}`,
    `DELETE /projects/${ID}`,   // builder item 954: a project made by mistake leaves Projects and their portal (nothing on it is deleted)
    `DELETE /projects/templates/${ID}`,   // sales item 106: removing a saved project template, like a saved proposal template
    `DELETE /sales/todo-templates/${ID}`,   // sales item 106: removing a saved to-do list, the same
    `POST /comments/${ID}/delete`,
    `POST /sales/invoices/${ID}/void`,
    `POST /sales/contracts/${ID}/withdraw`,   // sales item 181: taking back a sent agreement, like voiding an invoice
    `POST /sales/proposals/${ID}/withdraw`,   // sales item 321: withdrawing a sent proposal, like taking back an agreement
    `POST /sales/invoices/${ID}/payment/undo`,   // sales review item 77: taking back a recorded payment changes the books, like a void
    `POST /sales/invoices/${ID}/money-back`,   // sales item 165: money given back by hand changes the books, like an undo
    `POST /sales/invoices/${ID}/money-back/undo`,   // sales item 225: taking money given back off changes the books the same way
    `DELETE /sales/costs/${ID}`,   // sales item 176: removing a cost changes the books
    `POST /sales/deals/${ID}/retainer/cancel`,
    `POST /sales/recurring/${ID}/stop`,   // sales review item 47: stopping a recurring invoice ends its billing, like cancelling a retainer
    'DELETE /broadcasts/lists/[A-Za-z0-9-]{6,40}',   // sales review items 31 + 39: removing a picked list
    `DELETE /broadcasts/${ID}`,   // sales item 375: a saved update nobody was sent
    `POST /sales/contacts/imports/${ID}/undo`,   // sales review item 86: undoing an import takes the people it added off the list
    `POST /sales/contacts/${ID}/(merge|unmerge)`,   // items 86 + 105: a merge folds one record away (and its undo brings it back)
    `POST /sales/customers/${ID}/delete`,   // builder item 241: a customer added by mistake leaves Customers (their website to the Trash or kept)
    `POST /sales/customers/${ID}/ending/(retainer|recurring)`,   // sales item 262: ending a client's retainer or recurring invoices stops their billing, like Cancel retainer and Stop
  ]],
  ['configure', [
    'PUT /sales/stages',   // sales review item 38: renaming the studio's deal stages is a setting
    '(POST|DELETE) /calendar/link',   // sales review item 46: making or turning off the private calendar link is a setting
    '(POST|DELETE) /email/log-address',   // sales review item 69: the private log-this-email address is a setting too
    'POST /reviews/google-link',   // sales review item 115: where Google review requests send people is a setting
    'POST /sales/setup',   // sales item 105: hiding Home's setup strip is the studio's setting
    'PUT /sales/auto-reminders',   // sales item 390: whether clients get the one reminder about a document out three days
    'PUT /sales/goal-ai',   // sales item 94: the month's goal is the studio's setting (the AI help switch in it is the owner's alone, said by the route)
    'PUT /sales/time/report',   // sales item 199: whether a customer's monthly report shows the time, a report setting
    'PUT /report/monthly', 'POST /report/monthly/preview',   // builder list item 58: the client's monthly report is a setting; its preview emails the caller
    `POST /sales/customers/${ID}/ending/report`,   // sales item 262: a leaving client's report and reminders off, the same settings
    'PUT /broadcasts/welcome', 'POST /broadcasts/welcome/test',   // builder list item 221: the list's automatic welcome email is a setting, like the auto-reply; its test emails the caller
    '(POST|DELETE) /foundations/domain',
    '(POST|DELETE) /foundations/domain/forward',   // builder list item 174: another domain forwarding here is a domain setting
    'POST /foundations/records',   // builder item 550: a domain's records, on a domain the studio runs, are a domain setting
    'POST /domains/shop/(buy|settings|renew|owner|nameservers|auth-code|forwarding|transfer|transfer/cancel)', 'DELETE /domains/shop/forwarding', 'PUT /domains/shop/price',   // builder item 519: a domain bought or kept here is a domain setting
    'POST /foundations/prepare',
    'POST /preview/settings',
    'POST /site/(offline|online|password|coming-soon)',   // list item 175: a visitor password is a setting, like taking the site offline; item 158: so is a Coming soon page
    'PUT /bookings/settings',
    'PUT /sales/contacts/fields',
  ]],
  ['approve', [
    `POST /foundations/plans/${ID}/decide`,
    `POST /connections/${KEY}/write/${ID}/decide`,
    `POST /launches/${ID}/decide`,
    `POST /assets/${ID}/status`,
    `POST /visual/plans/${ID}/decide`,
    `POST /(client/)?approvals/${ID}/decide`,
  ]],
  ['connect', [
    'POST /connections/ask',
    `POST /connections/${KEY}/(connect|callback|refresh|disconnect|property)`,
    `POST /connections/${KEY}/write/(prepare(/(decide|execute|rollback))?|${ID}/(execute|rollback))`,
    'POST /monitor/(connect|verify)',
    'DELETE /monitor/connection',
  ]],
  ['publish', [
    'POST /(publish|restore|preview/promote|schedule)',
    `POST /posts/${ID}/(publish|unpublish)`,   // builder list item 40: one blog post onto (or off) the live site, on its own
    `POST /schedule/${ID}/cancel`,
    `POST /launches/${ID}/(schedule|promote|rollback)`,
    `POST /broadcasts/${ID}/send`,
  ]],
  ['comment', [
    'POST /comments',
    `POST /comments/${ID}/resolve`,
    `POST /client/approvals/${ID}/notes`,   // builder list item 179: a note on one part of the website draft
    `POST /(client/)?projects/${ID}/messages`,
    `POST /(client/)?support/${ID}/messages`,
    'POST /client/support',
    `POST /(client/)?surveys/${ID}/respond`,
    'POST /client/ask',   // builder list item 235: a question to the portal's AI, as a message to the studio is
    `POST /client/ask/${ID}/send`,   // …and sending it on to the studio's Inbox, which is one
  ]],
  ['edit', [
    'POST /redirects',
    'POST /redirects/old(/check)?',   // builder item 524: keeping the old site's page list and checking each old address, as forwarding them is
    'POST /move/mark',   // builder item 525: marking a move's outside step done (sitemap handed over, old plan cancelled)
    'POST /import/old-site/(plan|bring)',   // builder item 535: bringing an old website's pages and posts into the draft, as writing them is
    'POST /visibility/check',
    'PUT /visibility/follow',   // builder item 181: the searches the site follows on Google
    'PUT /visibility/phrases',   // builder item 160: the two or three phrases the business wants to be found for
    'PUT /site/usable',   // builder item 150: the Usable by everyone ticks, and what its last check found
    'PUT /visibility/ai/questions',   // builder item 182: the questions its monthly AI check asks (the switch is configure)
    'POST /preview/(publish|share-link|section)',   // section: draws one unsaved section for the canvas, stores nothing
    'POST /publishes/checkpoints',
    'POST /page-locks',   // builder items 48 and 120: a page's password, as editing the page's settings is
    `POST /publishes/checkpoints/${ID}/restore`,
    `POST /publishes/${ID}/label`,
    'PUT /publishes/stars',   // builder item 158: star a version, as naming one is
    'POST /restore-to-draft',
    'POST /launches',
    `POST /launches/${ID}/(recapture|cancel)`,
    'POST /media/upload-url',
    `PUT /media/${ID}`,
    'POST /assets/words', 'POST /media/words',   // builder item 776: draft and save the photos' descriptions
    'POST /stock/import',
    'POST /content-library',
    `PUT /content-library/${ID}`,
    'POST /assets/bulk',
    'POST /assets/folders/move',   // item 56: rename a folder, or take its files out — no file is deleted
    `PATCH /assets/${ID}`,
    `POST /assets/${ID}/(replace|rollback|duplicate|suggest|remove-background|cutout)`,
    `POST /assets/${ID}/put-back`,   // builder list item 218: taking a file out of the Trash deletes nothing
    'POST /visual/generate',
    `POST /visual/plans/${ID}/(vary|edit)`,
    `POST /moments/${ID}/dismiss`,
    'POST /broadcasts',
    'POST /broadcasts/lists',   // sales review items 31 + 39: keep the people picked for an update
    'PUT /sales/views',         // sales review item 31: the team's saved list views
    'POST /broadcasts/draft-assist',
    `PATCH /broadcasts/${ID}`,
    `POST /broadcasts/${ID}/cancel`,
    `POST /broadcasts/${ID}/test`,   // bold redesign: "Send me a test" — only ever to the member's own address, so edit, not publish
    'POST /sales/invoices/test',   // builder item 175: a sample invoice email to the member's own address; nothing is made or charged
    'POST /sales/(contacts|customers|deals|templates)',
    'POST /sales/(tasks|people/activity)',   // sales items 85 and 106: a to-do for anyone, a call logged for a person with no deal
    'POST /sales/email',   // sales item 80: one email to one person on file, like the Inbox's reply to an enquiry
    'POST /sales/ai/(draft|summary)',   // sales item 94: a draft only fills the box (nothing sends); a summary is kept on the record. Each costs about 1 cent
    'POST /handover/notify',   // sales item 93: the studio tells a business its hand-over pack is ready (the route itself refuses anyone but the studio)
    'POST /sales/contacts/imports',   // sales review item 86: starting an import (each row is a POST /sales/contacts)
    'POST /sales/prospects(/discover)?',   // sales review item 112: find businesses, save the ticked ones
    `POST /sales/prospects/${ID}/(convert|draft|pack)`,   // item 112: start the deal; a draft only returns words — nothing sends; item 113: pack builds a share link
    `PATCH /sales/prospects/${ID}`,
    `PATCH /sales/(contacts|deals|deal-tasks)/${ID}`,
    `PATCH /sales/logs/${ID}`,   // sales item 186: correcting or removing a call, email, meeting or note you logged (only your own: the route checks)
    `POST /sales/(contacts|deals)/${ID}/restore`,   // sales item 83: bringing back a deleted deal loses nothing, like a contact
    `POST /sales/enquiries/${ID}/restore`,   // builder item 546: an enquiry back from Recently deleted, like a contact
    `POST /sales/customers/${ID}/(restore|invite|website|people|owner)`,   // builder item 241: a deleted customer comes back; their portal invite, like the deal's resend-invite; the address of a site they keep elsewhere
    `(POST|DELETE) /sales/customers/${ID}/ending`,   // sales item 262: their last day, and They're staying; nothing is sent or cancelled by it
    `POST /sales/customers/${ID}/ending/(invoice|pack|site|portal)`,   // sales item 262: nothing more to bill, the hand-over pack email (like the record's own), the website's last day, the portal's 30 days
    'PUT /sales/services',
    `POST /sales/deals/${ID}/(stage|activity|tasks|proposals|contracts|convert|resend-invite|invoice|schedule|retainer|send|estimates|recurring)`,
    `POST /sales/deals/${ID}/retainer/card-link`,   // sales item 129: emailing the client Stripe's page for a new card is like sending an invoice
    `(POST|DELETE) /sales/deals/${ID}/retainer/amount`,   // sales item 260: a retainer's new amount from a day on, like setting one up
    `PUT /sales/care/${ID}`,   // sales item 261: what the studio did for a retainer client this month, shown to the client
    `POST /client/retainers/${ID}/card`,   // sales item 129: a new card keeps the business's retainer paid; it stops and changes nothing owed
    `POST /sales/estimates/${ID}/(send|proposal|invoice|revise)`,   // sales review item 47: send an estimate, or turn it into a proposal or an invoice (drafts); item 183: its next version
    `PATCH /sales/(proposals|estimates)/${ID}`,   // sales item 183: changing a draft before it goes out
    `PUT /sales/proposals/${ID}/page`,   // sales item 178: a draft proposal's page, changed before it goes out, like the PATCH above
    `POST /sales/deals/${ID}/proposals/page`,   // sales item 178: a new draft proposal from a saved design, like + Proposal
    `PATCH /sales/recurring/${ID}`,
    `POST /sales/recurring/${ID}/(pause|resume|skip)`,
    `POST /sales/invoices/${ID}/(send|payment|remind)`,   // item 77: recording a check, cash, transfer or Zelle payment is everyday bookkeeping; item 166: a reminder now
    `PATCH /sales/invoices/${ID}`,   // sales item 162: changing an unpaid invoice is everyday bookkeeping, like sending it
    `POST /sales/invoices/${ID}/waive-late-fee`,   // sales item 224: taking a late fee off an unpaid invoice is a change to it, like Change
    `POST /sales/invoices/${ID}/not-paid`,   // sales item 172: "Not received" puts the reminders back
    'POST /sales/time', `(PATCH|DELETE) /sales/time/${ID}`,   // sales item 199: time logged on a customer; the route lets only its maker or the owner change an entry
    `POST /sales/deals/${ID}/costs`, `PATCH /sales/costs/${ID}`,   // sales item 176: a cost paid for a customer
    'POST /sales/statement/email',   // sales item 171: emailing a customer their statement
    'POST /sales/documents/remind',   // sales item 180: re-sending a client's link, once, like an invoice reminder
    'POST /sales/drafts/send',   // sales item 210: one drafted follow-up, sent on one press, like a reminder now (the route also asks for the studio's own team, at Account manager or above)
    `POST /sales/contracts/${ID}/(term|send)`,
    `POST /sales/proposals/${ID}/(send|revise)`,
    'POST /projects',
    'POST /projects/templates',   // sales item 106: saving a project as a template
    'POST /projects/names',   // sales item 476: the list of projects that carry their deal's title, looked at
    'POST /sales/todo-templates',   // sales item 106: saving a deal's to-dos as a list
    `POST /sales/deals/${ID}/tasks/from-template`,   // sales item 106: adding a saved list's to-dos to a deal
    `PATCH /projects/${ID}`,
    `POST /projects/${ID}/restore`,   // builder item 954: bringing a deleted project back, like a deal or a contact
    `POST /projects/${ID}/(status|tasks|checklist|milestones|approvals|surveys|deliverables|deliverables/upload-url|asks|wrap/review)`,   // builder item 810: Ask the client, and Wrap up's review ask (the same email as POST /reviews/request)
    `PATCH /projects/${ID}/(tasks|milestones|deliverables|asks)/${ID}`,   // builder item 1062: asks, taking one back, as asking is
    `POST /client/projects/${ID}/tasks/${ID}/done`,
    `POST /client/projects/${ID}/(upload-url|uploads)`,
    'POST /support',
    `PATCH /support/${ID}`,
    'PUT /service/(saved-replies|faq)',
    `POST /forms/inbox/${ID}(/reply)?`,
    `POST /inbox/held/${ID}/(let-in|dismiss)`,   // sales items 202, 357: letting in (or clearing) an email that didn't land is answering the Inbox, like a reply
    `DELETE /sales/contacts/${ID}/other-emails/${ID}`,   // sales item 357: taking back a let-in (an address let in by mistake comes off their record)
    `POST /sales/contacts/${ID}/try-address`,   // builder item 1380: like changing the address
    'POST /approve/send',
    'POST /bookings/types',
    `PATCH /bookings/types/${ID}`,
    `PUT /offerings/${ID}/booking`,   // builder item 740: "Can be booked online" on a service, like changing a booking service
    `POST /bookings/appointments/${ID}/(confirm|cancel|complete|no_show|move)`,
  'POST /bookings/appointments',   // builder item 544: the business adds a phone booking itself, and moves one, like confirming it
    'POST /reviews/request',
    `POST /reviews/${ID}/(approve|hide|reply)`,
    'POST /reviews/google/[A-Za-z0-9_-]{4,300}/(show|reply)',   // builder items 545 and 378: a Google review on the site's wall, and a reply on Google, as approving and replying to the site's own reviews are
    'POST /writer/(generate|rewrite)',
    `POST /writer/drafts/${ID}/(accept|discard)`,
    'POST /editor/improve',
    'POST /(review/run|brand/review|coach/run|knowledge/import)',
    `POST /(review|brand)/reports/${ID}/dismiss`,
    `POST /coach/opportunities/${ID}/decide`,
  ]],
  ['open', [
    'POST /(client/)?notifications/read',
    'POST /people/(find|data)',   // builder item 794: a look and a download that write nothing; the routes check the role themselves (mayCopy)
    'POST /threads/read',
    'POST /concierge/ask',
    // these check the role themselves: the owner, a developer, or a studio
    'POST /portal/(members|shares)',
    `POST /portal/members/${ID}/(revoke|role)`,   // builder item 53: changing a seat's role is managing people, like the invite
    'POST /portal/transfer(/cancel)?',   // builder item 53: only the owner, or their studio asking the owner; the route refuses anyone else and says why
    'PUT /site/publish-lock',   // builder list item 214: only the studio, platform staff, or the owner of a site no studio looks after; the route refuses anyone else and says why
    'PUT /dev/(customization|brand-kit)',
    'POST /dev/brand-kit/apply',
    'PUT /site/template',
    // sales review final pass (S1): only the site's owner answers a studio's request; the route refuses anyone else and says why
    `POST /portal/studio-requests/${ID}/(accept|decline)`,
    // builder item 193: only the studio marks an approved plan finished; the route refuses anyone else and says why
    `POST /foundations/plans/${ID}/done`,
    // builder item 216: only the studio adds one of its saved pages; the route refuses anyone else and says why
    'POST /pages/from-saved',
    // builder item 312: the business's own Stripe, for deposits. Connecting and disconnecting are the owner's (or their
    // studio's) alone: the route refuses a seat and says why. Reading it again from Stripe writes only what Stripe says.
    'POST /bookings/stripe/(connect|refresh|disconnect)',
    'POST /crm/notes',
    `POST /crm/notes/${ID}/pin`,
    `DELETE /crm/notes/${ID}`,
  ]],
];
const MEMBER_WRITE_RULES = MEMBER_WRITES.flatMap(([need, patterns]) => patterns.map((p) => [new RegExp(`^${p}$`), need] as const));

/** What a member's write off the content path needs, or null when it isn't listed.
 *  Pure. Content routes answer from contentWriteNeeds, not here. */
export function memberWriteNeeds(route: string, method: string): MemberWriteNeed | null {
  const asked = `${method} ${route}`;
  return MEMBER_WRITE_RULES.find(([rule]) => rule.test(asked))?.[1] ?? null;
}

// ── Builder item 220: everything a Designer may reach ────────────────────────
// A Designer works on the website: its words, pages, styles and photos, and the
// draft's versions and notes. They never read the business behind it: customers,
// contacts, deals, invoices, messages, bookings, reviews, numbers or settings.
// index.ts refuses every route that isn't listed here before any handler runs,
// reads included, the way reviewerAllowed holds a reviewer, so a page that forgets
// to hide something still hands a Designer nothing. A write listed here then meets
// memberWriteGate like any seat's: publishing passes only when their seat may publish,
// deleting and approving never do. Nothing that emails the business's customers,
// touches its money or connections, or saves custom code is listed.
const DESIGNER_ROUTES: string[] = [
  // the shell's own read, and the website's content (the draft)
  'GET /portal/context',
  'GET /site(/templates)?',
  '(GET|PUT) /(identity|location|settings|brand/profile)',   // PUT /settings past the website's own fields needs configure (contentWriteNeeds)
  'GET /brand/studio',
  '(GET|POST) /(offerings|testimonials|faqs|posts)',
  `(GET|PUT|PATCH) /(offerings|testimonials|faqs|posts)/${ID}`,
  `POST /posts/${ID}/(publish|unpublish)`,
  // pages
  'GET /pages/(ready|refs|deleted)', 'POST /pages/duplicate', `POST /pages/deleted/${ID}/restore`,
  'GET /posts/deleted', `POST /(offerings|testimonials|faqs|posts)/${ID}/restore`,   // builder item 921: putting one back, as with a page
  '(GET|POST) /page-locks', 'GET /blocks/suggested', 'GET /content-tree',
  '(GET|POST) /redirects', 'GET /redirects/suggest',   // a moved page's old address, in the page's own settings
  '(GET|POST) /redirects/old', 'POST /redirects/old/check', 'GET /redirects/missed',   // builder item 524: the old site's page list, the check, the addresses people tried
  'POST /import/old-site/(plan|bring)',   // builder item 535: an old website's pages and posts, into the draft
  // photos and files
  'GET /media', 'POST /media/(upload-url|words)', `PUT /media/${ID}`,
  'GET /assets(/collections|/health|/match|/trash|/words)?', 'POST /assets/(bulk|folders/move|words)',
  `(GET|PATCH) /assets/${ID}`, `GET /assets/${ID}/(download|social|cards)`,
  `POST /assets/${ID}/(replace|rollback|duplicate|suggest|remove-background|cutout)`,
  `POST /assets/${ID}/put-back`,   // builder item 218: the Trash, as staff have it: putting a file back deletes nothing; deleting for good stays with delete
  'GET /assets/cutout/[a-z0-9]{10,64}\\.[A-Za-z0-9_-]{32}',
  'GET /stock/search', 'POST /stock/import',
  '(GET|POST) /content-library', `PUT /content-library/${ID}`,
  // no Visual Studio: an AI image costs money and is kept only by approving it, which stays with the owner and the studio
  // looks and words: routes/dev.ts keeps custom code to a developer, so a Designer saves colours and fonts only
  '(GET|PUT) /dev/(customization|brand-kit)', 'POST /dev/brand-kit/apply',
  'POST /writer/(generate|rewrite)', 'GET /writer/drafts', `GET /writer/drafts/${ID}`, `POST /writer/drafts/${ID}/(accept|discard)`,
  'POST /editor/improve',
  'POST /(review/run|brand/review)', 'GET /(review|brand)/reports', `GET /(review|brand)/reports/${ID}`, `POST /(review|brand)/reports/${ID}/dismiss`,
  // the draft, its preview and its versions
  'GET /(preview|preview/status|changes|health|website-timeline)',
  'POST /preview/(section|share-link|publish)',
  'GET /publishes(/compare|/timewarp|/checkpoints)?', 'POST /publishes/checkpoints', `POST /publishes/checkpoints/${ID}/restore`,
  `POST /publishes/${ID}/label`, 'PUT /publishes/stars', 'POST /restore-to-draft',
  '(GET|POST) /launches', `GET /launches/${ID}`, `POST /launches/${ID}/(recapture|cancel)`,
  // going live: listed, and memberWriteGate passes it only for a seat that may publish
  'POST /(publish|restore|preview/promote)', '(GET|POST) /schedule', `POST /schedule/${ID}/cancel`, `POST /launches/${ID}/(schedule|promote|rollback)`,
  'GET /site/publish-lock',   // builder item 214: whether publishing is locked, and why; locking stays the studio's
  // notes on the draft
  '(GET|POST) /comments', `POST /comments/${ID}/resolve`,
];
const DESIGNER_RULES = DESIGNER_ROUTES.map((p) => new RegExp(`^${p}$`));

/** May a Designer reach this route at all? Pure. A route not listed is refused, so a
 *  new route stays closed to Designers until someone decides it is website work. */
export function designerAllowed(route: string, method: string): boolean {
  const asked = `${method} ${route}`;
  return DESIGNER_RULES.some((rule) => rule.test(asked));
}

// ── Builder item 495: a Developer is a Designer plus the code tools ──────────
// Everything a Designer reaches, and the code tools' own read: the site's files
// (GET /dev/files). Styles, your own CSS and a block of your own HTML are the Designer's
// routes already (PUT /dev/customization), where routes/dev.ts keeps the code itself to
// use_developer_mode. Nothing of the business, no settings, connections or download.
const DEVELOPER_EXTRA: string[] = [
  'GET /dev/files',
];
const DEVELOPER_RULES = DEVELOPER_EXTRA.map((p) => new RegExp(`^${p}$`));

/** May a Developer reach this route at all? Pure. A Designer's list, plus the code tools. */
export function developerAllowed(route: string, method: string): boolean {
  const asked = `${method} ${route}`;
  return designerAllowed(route, method) || DEVELOPER_RULES.some((rule) => rule.test(asked));
}

/** The route list a website-only seat keeps to: true for every other role. Pure. */
export function siteSeatAllowed(role: string | null | undefined, route: string, method: string): boolean {
  if (role === 'designer') return designerAllowed(route, method);
  if (role === 'developer') return developerAllowed(route, method);
  return true;
}
