// ── HELP-1 · In-app "how do I…?" helper — deterministic, grounded, honest ────
// A product-help assistant grounded in OUR OWN help copy (help.html) + the real
// destinations of the workspace shell. It answers "how do I change my hours / send
// a broadcast / set up booking?" by matching the question to a CURATED answer with
// a deep link to the exact screen. This is help ABOUT the product — distinct from
// the customer-facing Concierge (concierge/answer.ts), which speaks about the
// owner's own site/moments.
//
// Deterministic-first: no model is required, and the curated answer IS the product.
// Every answer is written here (never invented), points to a real place, and stays
// calm and honest. A no-match returns an honest fallback (the full Help page + a real
// person), never a guess. Pure: no I/O, no clock, no randomness.
//
// Builder item 797 (Dec 2026), Ask for help: the Dec 15 review's 25 everyday questions got 7
// right answers here, 5 wrong and 13 none, because each answer waited for its own fixed words.
// Now a question is read as plain ideas (lib/help_words.ts: a bill is an invoice, an assistant a
// teammate) and every answer says which ideas it answers (`signals`), so any everyday wording
// finds it; two answers that fit equally, or one that fits by a passing word, is "not sure".
// Each answer also carries its steps, written for who asks: a studio (`studio`), a studio inside
// one client (`client`), or a business with its own website (`site`); each step can name the
// press Show me points at (show-me.js) and the page Take me there opens. Every label below was
// read on the page it names, on Dec 19 2026; tests/presence/help_ask_797_test.mjs holds the
// 25 questions, and tests/e2e/ask-help-797.spec.ts finds every Show me target on its page.
import { conceptsOf, fitScore, pickBest, type Signal } from './help_words.ts';
import { HOWTOS, type Howto, howtoLink, howtoAnswer } from './howtos.ts';

export interface HelpLink { href: string; label: string }
/** Who asks, from the page they ask on: a studio at studio level, a studio inside one client,
 *  or a business running its own website. */
export type HelpWhere = 'studio' | 'client' | 'site';
export const HELP_WHERE: readonly HelpWhere[] = ['studio', 'client', 'site'];
/** One press Show me points at: the page it is on ("*" for any page, the menu being on all of
 *  them), what to ring there, and the tip's words. `press`: only pressing it can go on (it picks
 *  one of several). `inside`: its page is inside a client, which only pressing a client opens. */
export interface HelpMark { page: string; target: string; title: string; tip?: string; press?: true; inside?: true }
/** One step: its words, and the presses Show me walks for it. `named`: the words when the
 *  question names one of the studio's own clients ({name} is put in by the page). */
export interface HelpStep { text: string; marks?: HelpMark[]; named?: string }
/** Take me there. `scoped`: a page inside a client, so it keeps the client the page is in. */
export interface HelpGo { href: string; label: string; scoped?: true }
type ByWhere<T> = Partial<Record<HelpWhere | 'all', T>>;

export interface HelpTopic {
  id: string;
  /** The canonical question this topic answers (shown back to the owner). */
  q: string;
  /** The grounded answer, in the plain, honest voice of help.html. */
  a: string;
  /** Where to go: deep links straight into the right screen (the ? panel's links). */
  links: HelpLink[];
  /** Which ideas, together, this answers (lib/help_words.ts), and ideas that rule it out. */
  signals: readonly Signal[];
  not?: readonly string[];
  /** Its own how-to, whose picture link it offers first and which never makes it unsure. */
  howto?: string;
  steps?: ByWhere<HelpStep[]>;
  go?: ByWhere<HelpGo>;
}

/** Builder item 1385: words that ask to stop, hide or undo something. An answer that says how to do the thing rules them out:
 *  "withdraw a proposal" was told, without a doubt, how to send one, and the AI that would have understood was never asked. */
const STOPS = ['cancel', 'remove', 'restore', 'off', 'undo', 'hide', 'change'] as const;

// ── where things are (read on the pages Dec 19 2026) ─────────────────────────────────────────
/** A link in the menu, on any page: the sidebar, the phone's bar, or the phone's drawer (which
 *  show-me.js opens through its Menu button). */
const MENU = (path: string, bar?: string): string =>
  [`#dds-shell a[data-href="${path}"]`, bar ? `#dds-mbar a[data-mbar="${bar}"]` : '', `#dds-drawer a[href^="${path}"]`].filter(Boolean).join(', ');
/** A line of the website's own menu in the editor (presence.html), in the sidebar or a phone's sheet. */
const WEB = (view: string): string => `#nav button.navitem[data-view="${view}"], #sectionsNav button.navitem[data-view="${view}"]`;
const PUBLISH = '#btnPublish, #dcBtnPublish, #dockPublish';
const EDIT_SITE = '#btnEditSite';
const SITE_CARDS = '#grid';
const CREATE = '#dds-create, #dds-mbar-create';
const SETTINGS_CARD = (card: string): string => `#cards a.setcard[data-card="${card}"], a.setcard[data-card="${card}"]`;

/** Opening a website: for a studio, from Sites; inside a client or for a business, Website. */
const OPEN_FROM_SITES: HelpStep = {
  text: 'Open the client’s website: press Sites, then Website on their card',
  named: 'Open {name}’s website: press Sites, then Website on their card',
  marks: [
    { page: '*', target: MENU('/sites.html', 'sites'), title: 'Press Sites' },
    { page: '/sites.html', target: SITE_CARDS, title: 'Press Website on the client’s card', tip: 'Their website opens, with its own menu.', press: true },
  ],
};
const OPEN_WEBSITE: HelpStep = { text: 'Press Website in the menu', marks: [{ page: '*', target: MENU('/presence.html', 'website'), title: 'Press Website' }] };
/** The steps of a job done on a website, for each kind of asker. */
const onWebsite = (rest: HelpStep[]): ByWhere<HelpStep[]> => ({ studio: [OPEN_FROM_SITES, ...rest], client: [OPEN_WEBSITE, ...rest], site: [OPEN_WEBSITE, ...rest] });
/** Take me there for a job on a website: Sites for a studio, the place itself otherwise. */
const goWebsite = (hash: string, label: string): ByWhere<HelpGo> => ({ studio: { href: '/sites.html', label: 'Open Sites' }, client: { href: `/presence.html${hash}`, label, scoped: true }, site: { href: `/presence.html${hash}`, label, scoped: true } });
/** Where a part of the portal is turned off, for every client or the one that is open (settings.html, #portalParts). */
const PORTAL_STEPS: HelpStep[] = [
  { text: 'Open Settings, then Client portal', marks: [{ page: '*', target: MENU('/settings.html'), title: 'Press Settings' }, { page: '/settings.html', target: SETTINGS_CARD('portal'), title: 'Press Client portal' }] },
  { text: 'Turn off the part they shouldn’t see, such as Invoices', marks: [{ page: '/settings.html', target: '#portalPartsRows', title: 'Turn a part off', tip: 'It saves as you press. For one client only, open them first, then come here.', press: true }] },
];
const PUBLISH_STEP = (tip: string): HelpStep => ({ text: 'Press Publish', marks: [{ page: '/presence.html', target: PUBLISH, title: 'Press Publish', tip }] });

// The curated index. Each answer is grounded in help.html / real features; each
// link lands on a real screen (presence.html hashes route via routeHash()).
export const HELP_TOPICS: HelpTopic[] = [
  {
    id: 'hours',
    q: 'How do I change my opening hours?',
    a: 'Your hours live in Business details, on your website’s own menu. Set each day’s times, or tick Closed, then publish. Your site shows the new hours once you do.',
    links: [{ href: '/presence.html#business', label: 'Open Business details' }],
    signals: [{ all: ['hours'], w: 3 }, { all: ['change', 'hours'] }],
    not: ['holiday'],
    howto: 'hours',
    steps: onWebsite([
      { text: 'Press Business details', marks: [{ page: '/presence.html', target: WEB('business'), title: 'Press Business details', tip: 'Your hours are on that page, in the Hours card.' }] },
      { text: 'Set the times in the Hours card', marks: [{ page: '/presence.html', target: 'section.biz-card[aria-labelledby="bizHoursH"], #hoursGrid', title: 'Change the hours here', tip: 'Set each day’s times, or tick Closed. It saves as you go.' }] },
      PUBLISH_STEP('Your site shows the new hours once it’s published.'),
    ]),
    go: goWebsite('#hours', 'Open the hours'),
  },
  {
    id: 'business_facts',
    q: 'How do I update my business name, address or phone?',
    a: 'Your name, address, phone, email and service area are all in Business details, on your website’s own menu. Fill them in so they agree everywhere, then publish to apply.',
    links: [{ href: '/presence.html#business', label: 'Open Business details' }],
    signals: [{ all: ['business'], w: 3 }, { all: ['change', 'business'] }],
    not: ['domain', 'lost'],
    steps: onWebsite([
      { text: 'Press Business details', marks: [{ page: '/presence.html', target: WEB('business'), title: 'Press Business details' }] },
      { text: 'Change the name, address, phone or email there' },
      PUBLISH_STEP('Your site shows the change once it’s published.'),
    ]),
    go: goWebsite('#business', 'Open Business details'),
  },
  {
    id: 'add_section',
    q: 'How do I add a section to my home page?',
    a: 'On your home page you pick a ready-made section, fill it in, and reorder or hide it. No design is needed. You can also save a section to reuse later, and insert it as a copy or as a link, where changing the saved section changes it everywhere it is linked. Publish to apply.',
    links: [{ href: '/presence.html#design', label: 'Open your home page sections' }],
    signals: [{ all: ['add', 'section'] }, { all: ['make', 'section'] }, { all: ['section'] }],
    not: ['move', 'remove', 'teammate'],
    howto: 'add-section',
  },
  {
    id: 'publish',
    q: 'How do I publish my changes / put them live?',
    a: 'You edit a draft, look it over, then publish in one step. Every publish is kept as a version you can bring back, and your live site never changes until you publish. A failed publish leaves it as it was.',
    links: [{ href: '/presence.html#publish', label: 'Review & publish' }],
    signals: [{ all: ['publish'], w: 3 }],
    not: ['ready', 'wrong', 'holiday'],
    howto: 'publish',
    steps: onWebsite([
      PUBLISH_STEP('It lists what changes. Anything to fix first has a Fix link.'),
      { text: 'Press the Publish button in the list, such as Publish these 3 changes', marks: [{ page: '/presence.html', target: '#ritActions button.pubbtn', title: 'Press Publish here', tip: 'Or Not yet, to keep them in your draft.' }] },
    ]),
    go: goWebsite('#publish', 'Review and publish'),
  },
  {
    id: 'booking',
    q: 'How do I set up online booking?',
    a: 'In the Bookings tab, set your services and hours, then turn on Accept bookings on my website: it is off until you do. Then add an Online booking section to a page and publish. It shows a calm, phone-friendly booking box on your site, with no outside calendar loaded. Once a booking’s time has come, say how it went under Past appointments there: They came or No-show.',
    links: [{ href: '/presence.html#bookings', label: 'Set up Bookings' }],
    signals: [{ all: ['booking'], w: 3 }],
    not: STOPS,
    steps: onWebsite([
      { text: 'Press Bookings', marks: [{ page: '/presence.html', target: WEB('bookings'), title: 'Press Bookings', tip: 'Your services and hours are on this page.' }] },
      // builder item 1382: the steps never named the switch, so the page went live saying that online booking is off
      { text: 'Set your services and hours' },
      { text: 'Turn on Accept bookings on my website', marks: [{ page: '/presence.html', target: '.bk-enabled', title: 'Turn on Accept bookings on my website', press: true }] },
      { text: 'Add an Online booking section to a page, then publish' },
    ]),
    go: goWebsite('#bookings', 'Open Bookings'),
  },
  {
    id: 'reviews',
    q: 'How do I show customer reviews?',
    a: 'Collect and approve reviews in the Reviews tab, and add a Reviews section to a page. Only reviews you approve appear, with their stars, and nothing shows until you approve one and publish. Google reads them, but it shows no stars in its results for reviews a business collects on its own site.',
    links: [{ href: '/presence.html#reviews', label: 'Collect & approve reviews' }],
    signals: [{ all: ['review'], w: 3 }],
    not: ['publish', 'proposal', 'reply', 'agreement'],
    steps: onWebsite([
      { text: 'Press Reviews', marks: [{ page: '/presence.html', target: WEB('reviews'), title: 'Press Reviews', tip: 'Ask a customer for a review here, and approve the ones that come in.' }] },
      { text: 'Approve the reviews you want to show' },
      { text: 'Add a Reviews section to a page, then publish' },
    ]),
    go: goWebsite('#reviews', 'Open Reviews'),
  },
  {
    id: 'photos',
    q: 'How do I add photos or fix alt text?',
    a: 'Your photographs live in Files, and each can carry a one-sentence description, called alt text, that helps screen readers and search. Add photos there, then use them in image, gallery or team sections. When photos on your site still need a description, Files says so, and Describe photos brings them all to one place to write.',
    links: [{ href: '/presence.html#media', label: 'Open Photographs' }, { href: '/files.html', label: 'Open Files' }],
    signals: [{ all: ['add', 'photo'] }, { all: ['make', 'photo'] }, { all: ['photo'] }],
    not: ['logo'],
    steps: {
      all: [
        { text: 'Press Files in the menu', marks: [{ page: '*', target: MENU('/files.html'), title: 'Press Files' }] },
        { text: 'Press + Add files and pick your photos', marks: [{ page: '/files.html', target: '#add', title: 'Press + Add files', tip: 'Pick photos from your computer or phone.' }] },
        { text: 'Use them in a section: Edit site, then double-click the photo you want to change' },
      ],
    },
    go: { all: { href: '/files.html', label: 'Open Files' } },
  },
  {
    id: 'broadcast',
    q: 'How do I send a broadcast to my customers?',
    a: 'Send an update writes one email to many of your contacts at once: new hours, a holiday, an offer. You choose who gets it and see it before it goes, and every send is recorded so you can see what went out.',
    links: [{ href: '/broadcasts.html', label: 'Open Send an update' }],
    signals: [{ all: ['broadcast'], w: 3 }, { all: ['everyone', 'customer'] }, { all: ['send', 'everyone'] }],
    not: ['sms', 'invoice', 'proposal'],
    steps: {
      all: [
        { text: 'Open Send an update', marks: [{ page: '*', target: CREATE, title: 'Press Create', tip: 'Then Send an update. It is on the Inbox too, under ⋯.' }, { page: '*', target: '#dds-cr .cr-item[data-kind="update"]', title: 'Press Send an update' }] },
        { text: 'Pick who gets it, write it, and look it over' },
        { text: 'Press Send to them, and confirm' },
      ],
    },
    go: { all: { href: '/broadcasts.html', label: 'Open Send an update' } },
  },
  {
    id: 'enquiries',
    q: 'Where do I find my enquiries and contacts?',
    a: 'A new enquiry from your website lands in your Inbox and your email, so nothing depends on you checking in. The people behind them are on Customers, and the deals they become are on Pipeline. For a studio, an enquiry on a client’s site lands in your Inbox too, beside your own, and in that client’s Messages. It is emailed to the business: the email in their Business details, else the customer’s own. With neither, it is emailed to you, so add one in their Business details.',
    // builder item 202: Customers is the list (/crm.html alone opened an empty "Open a client" picker)
    links: [{ href: '/inbox.html#enquiries', label: 'Open your enquiries' }, { href: '/customers.html', label: 'Open Customers' }],
    signals: [{ all: ['enquiry'], w: 3 }, { all: ['form', 'find'] }],
    not: ['add', 'make', 'sms', 'remove'],
    steps: {
      all: [
        { text: 'Press Inbox in the menu', marks: [{ page: '*', target: MENU('/inbox.html', 'inbox'), title: 'Press Inbox' }] },
        { text: 'Press Enquiries', marks: [{ page: '/inbox.html', target: '#vseg [data-vchip="enquiries"]', title: 'Press Enquiries', tip: 'Every form filled in on your websites is here.' }] },
        { text: 'Open one to read it and reply' },
      ],
    },
    go: { all: { href: '/inbox.html#enquiries', label: 'Open your enquiries' } },
  },
  {
    // builder item 860: Contacts, Customers and Pipeline each bring in a list, and Help had no word about it
    id: 'import_list',
    q: 'How do I bring in a list of people or customers?',
    a: 'Contacts brings in a whole list from an Excel file or a CSV, like the one Google Contacts, Outlook or another tool gives you. Press Import and choose the file, and you see what it found before anything is saved. Nobody is emailed, up to 500 go in at a time, and an import can be undone for a day. Customers and Pipeline have an Import too, for customers and for deals.',
    links: [{ href: '/contacts.html', label: 'Open Contacts' }, { href: '/pipeline.html', label: 'Open Pipeline' }],
    // a spreadsheet alone could be for Files, so by itself it is only offered
    signals: [
      ...['sheet', 'peoplelist', 'people', 'customer', 'enquiry', 'deal', 'everyone'].map((c) => ({ all: ['import', c], w: 5 })),
      ...['people', 'customer', 'enquiry'].map((c) => ({ all: ['add', 'sheet', c], w: 4 })),
      { all: ['import', 'undo'], w: 4 }, { all: ['add', 'peoplelist'] }, { all: ['add', 'everyone', 'customer'] }, { all: ['import'], w: 2 }, { all: ['sheet'], w: 2 },
    ],
    not: ['export', 'outward', 'download', 'restore', 'someone', 'teammate', 'portal', 'project', 'site', 'page', 'blog', 'photo', 'invoice', 'proposal', 'estimate', 'agreement', 'documents', 'booking', 'review'],
    steps: {
      all: [
        { text: 'Press Customers in the menu, then People, then Add or edit people', marks: [
          { page: '*', target: MENU('/customers.html'), title: 'Press Customers' },
          { page: '/customers.html', target: '#tabPeople', title: 'Press People' },
          { page: '/customers.html', target: '.dds-ph-acts a[href^="/contacts.html"]', title: 'Press Add or edit people', tip: 'It opens Contacts.' },
        ] },
        { text: 'Press Import', marks: [{ page: '/contacts.html', target: 'header.dds-ph .dds-ph-dots, #importCsv', title: 'Press Import', tip: 'On a phone it is behind the ⋯ at the top.' }] },
        { text: 'Choose the file, and check where each of its columns goes' },
        { text: 'Press the Import button under it' },
      ],
    },
    go: { all: { href: '/contacts.html', label: 'Open Contacts' } },
  },
  {
    // builder item 597: Help had no answer for bringing a deleted customer back
    id: 'deleted',
    q: 'How do I bring back a customer I deleted?',
    a: 'Undo, in the message that follows a delete, brings it straight back. After that, Recently deleted keeps customers, enquiries, deals, projects, contacts and to-dos for 30 days, each with Restore. A customer comes back with their website, if it went to the Trash with them. A website you moved to the Trash waits at the foot of Sites, and a file in the Trash on Files.',
    links: [{ href: '/recently-deleted.html', label: 'Open Recently deleted' }],
    signals: [{ all: ['restore', 'customer'], w: 4 }, { all: ['restore', 'remove'], w: 4 }, { all: ['restore'] }],
    not: ['undo'],
    steps: {
      all: [
        { text: 'Open Settings, then Recently deleted', marks: [{ page: '*', target: MENU('/settings.html'), title: 'Press Settings' }, { page: '/settings.html', target: SETTINGS_CARD('recently_deleted'), title: 'Press Recently deleted' }] },
        { text: 'Press Restore beside the one you want back', marks: [{ page: '/recently-deleted.html', target: 'button[data-restore]', title: 'Press Restore', tip: 'It comes back where it was.', press: true }] },
      ],
    },
    go: { all: { href: '/recently-deleted.html', label: 'Open Recently deleted' } },
  },
  {
    id: 'connect',
    q: 'How do I connect a service?',
    a: 'Connect the tools you already use to read your own data, safely, with only the access you approve. Any change we’d make on your behalf is proposed first and waits for your OK, and you can disconnect any time with your accounts left exactly as they are.',
    links: [{ href: '/connections.html', label: 'Open Connections' }],
    signals: [{ all: ['connect', 'service'] }, { all: ['connect'] }],
    not: ['domain'],
    go: { all: { href: '/connections.html', label: 'Open Connections' } },
  },
  {
    // builder item 202: the Help page asks "How does a client pay an invoice?"; it used to land on
    // "Where is my project with the studio?"
    id: 'invoices',
    q: 'How does a client pay an invoice?',
    a: 'An invoice email carries a Pay button: card or bank, through Stripe. Invoices lists what you’re owed, what’s overdue and what’s paid, and a payment by check, cash or transfer can be recorded by hand. Reminders are a switch in Settings, under Automations.',
    links: [{ href: '/invoices.html', label: 'Open Invoices' }],
    signals: [{ all: ['pay', 'invoice'] }, { all: ['invoice'], w: 2 }],
    not: STOPS,
    go: { all: { href: '/invoices.html', label: 'Open Invoices' } },
  },
  {
    // builder item 202: the Help page asks "What can clients see?"
    id: 'client_view',
    q: 'What can my clients see?',
    a: 'Each client sees their own portal: their website, anything waiting on their OK, messages, documents and invoices. Never your other clients or your studio’s own books. Settings, Client portal has a switch for each part: turn one off and every client stops seeing it. To change it for one client, open them first, then Settings. Sharing & access is for who can sign in, and for reviewer links.',
    links: [{ href: '/settings.html#portalParts', label: 'Open Client portal' }],
    signals: [{ all: ['portal'], w: 3 }],
    not: ['hide', 'off', 'remove'],
    // builder item 1381: the answer and its button opened Sharing & access, whose switches only reach a person invited as a Reviewer
    steps: { studio: PORTAL_STEPS, client: PORTAL_STEPS },
    go: { studio: { href: '/settings.html#portalParts', label: 'Open Client portal' }, client: { href: '/settings.html#portalParts', label: 'Open Client portal', scoped: true }, site: { href: '/sharing.html', label: 'Open Team & access' } },
  },
  {
    id: 'projects',
    q: 'Where is my project with the studio?',
    a: 'When a studio builds for you, your project lives in one place: how far along it is, the day it aims to finish, files to review, things waiting on your OK, messages and invoices. Anything that needs you also arrives in your email.',
    links: [{ href: '/projects.html', label: 'Open Projects' }, { href: '/client.html', label: 'Open your updates page' }],
    signals: [{ all: ['project'], w: 3 }, { all: ['ready', 'site'] }],
    not: ['make'],
    go: { all: { href: '/projects.html', label: 'Open Projects' } },
  },
  {
    id: 'analytics',
    q: 'How is my website doing / where are the stats?',
    a: 'Analytics shows how it’s going in plain terms: visits, and how people find you. For a studio it shows every client too, customer by customer.',
    links: [{ href: '/analytics.html', label: 'Open Analytics' }],
    signals: [{ all: ['visits'], w: 3 }],
    steps: {
      studio: [
        { text: 'Press Analytics in the menu', marks: [{ page: '*', target: MENU('/analytics.html'), title: 'Press Analytics' }] },
        { text: 'Find the client under Customer by customer, and press their name', marks: [{ page: '/analytics.html', target: 'tr[data-drill]', title: 'Press the client', tip: 'Their visits, and how people found them.', press: true }] },
      ],
      client: [{ text: 'Press Visitors in the website’s menu', marks: [{ page: '/presence.html', target: '#nav button.navitem[data-link="analytics"]', title: 'Press Visitors' }] }],
      site: [
        { text: 'Press Analytics in the menu', marks: [{ page: '*', target: MENU('/analytics.html'), title: 'Press Analytics' }] },
        { text: 'Visits is the first number', marks: [{ page: '/analytics.html', target: '#siteStats .stat:first-child', title: 'Your visits', tip: 'Change the days it counts with the buttons above it.' }] },
      ],
    },
    go: { all: { href: '/analytics.html', label: 'Open Analytics' } },
  },
  {
    id: 'billing',
    q: 'How do I change my plan, payment or cancel?',
    a: 'Your plan decides which features you see. Upgrading adds capabilities with nothing reset; downgrading simply hides what you’re not using and keeps your information. Change your plan or payment method, or cancel, in Settings under Your plan. The account’s owner sees it there.',
    // builder item 202: Your plan is a card in Settings (the marketing site's price page was the link)
    links: [{ href: '/settings.html#billing', label: 'Open Your plan' }],
    signals: [{ all: ['subscription'], w: 3 }, { all: ['change', 'plan'] }, { all: ['cancel', 'plan'] }, { all: ['plan'] }],
    not: ['invoice'],
    go: { all: { href: '/settings.html#billing', label: 'Open Your plan' } },
  },
  {
    id: 'data',
    q: 'How do I export my data or is my data mine?',
    a: 'Your data is yours, always. You can export everything you own at any time, connect or disconnect services freely, and leave without penalty. We store business facts and text, never your customers’ card details: billing is handled by Stripe. Download my data, in Settings under Your plan, is one zip of your customers, deals and invoices; your website has its own export.',
    links: [{ href: '/settings.html#billing', label: 'Download my data' }, { href: '/presence.html#export', label: 'Export your website' }],
    signals: [{ all: ['export'], w: 3 }],
    go: { all: { href: '/settings.html#billing', label: 'Open Your plan' } },
  },
  {
    id: 'reliability',
    q: 'Is my website reliable / will it go down?',
    a: 'Your published website is served as plain, fast pages from a global network, and keeps working even if the platform is having a bad day. Every version you publish is kept and can be brought back, and publishing changes nothing until it succeeds. There are no maintenance windows and no downtime for updates.',
    links: [{ href: '/presence.html#publish', label: 'Your website editor' }],
    signals: [{ all: ['reliable'], w: 3 }],
  },
  // ── builder item 797: the everyday jobs the Dec 15 review found no answer for ──
  {
    id: 'invoice_send',
    q: 'How do I send an invoice?',
    a: 'Press Create, then Send an invoice. Say who it’s for and how much, and it goes by email with a Pay button. It needs a deal for them; with none yet, the form starts one as it sends.',
    links: [{ href: '/invoices.html', label: 'Open Invoices' }],
    signals: [{ all: ['send', 'invoice'] }, { all: ['make', 'invoice'] }, { all: ['invoice', 'customer'] }, { all: ['invoice', 'someone'] }],
    not: [...STOPS, 'owe', 'pay'],
    steps: {
      all: [
        { text: 'Press Create', marks: [{ page: '*', target: CREATE, title: 'Press Create' }] },
        { text: 'Press Send an invoice', marks: [{ page: '*', target: '#dds-cr .cr-item[data-kind="invoice"]', title: 'Press Send an invoice' }] },
        { text: 'Pick who it’s for, say what it’s for and how much', marks: [{ page: '*', target: '#cr-who', title: 'Who is it for?', tip: 'Then what it’s for and how much.' }] },
        { text: 'Press Send invoice', marks: [{ page: '*', target: '#dds-cr .cr-go', title: 'Press Send invoice', tip: 'It goes by email, with a Pay button.' }] },
      ],
      site: [
        { text: 'Press Invoices in the menu', marks: [{ page: '*', target: MENU('/invoices.html'), title: 'Press Invoices' }] },
        { text: 'Press Send an invoice', marks: [{ page: '/invoices.html', target: '#sendBtn', title: 'Press Send an invoice' }] },
        { text: 'Say who it’s for and how much, then send it' },
      ],
    },
    go: { all: { href: '/invoices.html#create:invoice', label: 'Start an invoice' }, site: { href: '/invoices.html', label: 'Open Invoices' } },
  },
  {
    id: 'get_paid',
    q: 'How do I get paid?',
    a: 'Send an invoice: its email carries a Pay button, so they can pay by card or bank through Stripe. Paid by check, cash, transfer or Zelle instead? Record it by hand from the invoice’s row on Invoices. Settings, On every invoice, adds your other ways to pay to each invoice.',
    links: [{ href: '/invoices.html', label: 'Open Invoices' }],
    signals: [{ all: ['paid'], w: 3 }],
    steps: {
      all: [
        { text: 'Send an invoice from Invoices', marks: [{ page: '*', target: MENU('/invoices.html'), title: 'Press Invoices' }, { page: '/invoices.html', target: '#sendBtn', title: 'Press Send an invoice', tip: 'It goes by email, with a Pay button.' }] },
        { text: 'Paid another way? Press ⋯ on the invoice’s row, then record the payment', marks: [{ page: '/invoices.html', target: '#ilist button.dots[data-menu]', title: 'Press ⋯ on the invoice', tip: 'Record a payment by check, cash, transfer or Zelle.', press: true }] },
      ],
    },
    go: { all: { href: '/invoices.html', label: 'Open Invoices' } },
  },
  {
    id: 'owed',
    q: 'Who owes me money?',
    a: 'Invoices shows what you’re owed at the top, with what’s overdue, and the customers who owe the most. Press Unpaid to list every invoice still waiting, oldest first by how late.',
    links: [{ href: '/invoices.html', label: 'Open Invoices' }],
    signals: [{ all: ['owe'], w: 3 }, { all: ['owe', 'money'] }],
    steps: {
      all: [
        { text: 'Press Invoices in the menu', marks: [{ page: '*', target: MENU('/invoices.html'), title: 'Press Invoices', tip: 'What you’re owed is at the top.' }] },
        { text: 'Press Unpaid', marks: [{ page: '/invoices.html', target: '.chips [data-show="unpaid"]', title: 'Press Unpaid', tip: 'Every invoice still waiting to be paid.' }] },
      ],
    },
    go: { all: { href: '/invoices.html', label: 'Open Invoices' } },
  },
  {
    id: 'team',
    q: 'How do I give a teammate their own sign-in?',
    a: 'Invite them by email from Settings, Team, and pick what they can do. They get an email to set their own password, and nothing of yours is shared until they accept. A business with its own website does this in Settings, Team & access.',
    links: [{ href: '/settings.html#team', label: 'Open Team' }],
    signals: [{ all: ['teammate'], w: 3 }, { all: ['teammate', 'access'] }, { all: ['add', 'teammate'] }, { all: ['access'] }],
    not: [...STOPS, 'section', 'customer', 'password'],
    steps: {
      studio: [
        { text: 'Open Settings, then Team', marks: [{ page: '*', target: MENU('/settings.html'), title: 'Press Settings' }, { page: '/settings.html', target: SETTINGS_CARD('agency_team'), title: 'Press Team' }] },
        { text: 'Type their email and pick their role', marks: [{ page: '/settings.html', target: '#inv-email', title: 'Type their email', tip: 'Then pick what they can do. Account manager is the usual one.' }] },
        { text: 'Press Invite', marks: [{ page: '/settings.html', target: '#inviteBtn', title: 'Press Invite', tip: 'They get an email to set up their sign-in.' }] },
      ],
      site: [
        { text: 'Open Settings, then Team & access', marks: [{ page: '*', target: MENU('/settings.html'), title: 'Press Settings' }, { page: '/settings.html', target: SETTINGS_CARD('team'), title: 'Press Team & access' }] },
        { text: 'Press + Invite someone', marks: [{ page: '/sharing.html', target: 'button[data-pp="invite"]', title: 'Press + Invite someone' }] },
        { text: 'Type their email, pick what they can see, and press Send invite', marks: [{ page: '/sharing.html', target: '#pp-email', title: 'Type their email', tip: 'Pick Staff for a teammate, then press Send invite.' }] },
      ],
    },
    go: { studio: { href: '/settings.html#team', label: 'Open Team' }, client: { href: '/settings.html#team', label: 'Open Team' }, site: { href: '/sharing.html', label: 'Open Team & access' } },
  },
  {
    // frame-r10 (PR 715): Create's Invite someone asks who, and opens the right invite
    id: 'invite',
    q: 'How do I invite someone?',
    a: 'Press Create, then Invite someone, and pick who: someone on your team, a client to their portal, or someone at a client’s business. It opens the right invite, and nothing is sent until you press its own Send.',
    links: [{ href: '/settings.html#team', label: 'Open Team' }],
    signals: [{ all: ['access', 'someone'], w: 3 }, { all: ['access'] }],
    not: ['teammate', 'customer', 'password'],
    steps: {
      studio: [
        { text: 'Press Create', marks: [{ page: '*', target: CREATE, title: 'Press Create' }] },
        { text: 'Press Invite someone', marks: [{ page: '*', target: '#dds-cr .cr-item[data-kind="invite"]', title: 'Press Invite someone' }] },
        { text: 'Pick who: someone on your team, a client, or someone at a client’s business' },
      ],
      site: [
        { text: 'Open Settings, then Team & access', marks: [{ page: '*', target: MENU('/settings.html'), title: 'Press Settings' }, { page: '/settings.html', target: SETTINGS_CARD('team'), title: 'Press Team & access' }] },
        { text: 'Press + Invite someone, type their email, and send it' },
      ],
    },
    go: { studio: { href: '/agency.html#create:invite', label: 'Invite someone' }, client: { href: '/agency.html#create:invite', label: 'Invite someone' }, site: { href: '/sharing.html', label: 'Open Team & access' } },
  },
  {
    id: 'invite_client',
    q: 'How do I invite a client to their portal?',
    a: 'Open the customer’s page from Customers and press Invite to their portal. They get an email to set up their sign-in, and they see only their own portal: their website, what waits on their OK, messages, documents and invoices.',
    links: [{ href: '/customers.html', label: 'Open Customers' }],
    signals: [{ all: ['access', 'customer'] }, { all: ['access', 'portal'], w: 3 }, { all: ['access'] }],
    not: ['teammate', 'password'],
    steps: {
      all: [
        { text: 'Press Customers in the menu', marks: [{ page: '*', target: MENU('/customers.html'), title: 'Press Customers' }] },
        { text: 'Open the customer’s page' },
        { text: 'Press Invite to their portal', marks: [{ page: '/crm.html', target: '#csInviteBtn', title: 'Press Invite to their portal', tip: 'They get an email to set up their sign-in.' }] },
      ],
    },
    go: { all: { href: '/customers.html', label: 'Open Customers' } },
  },
  {
    id: 'reply',
    q: 'How do I reply to a customer?',
    a: 'Every message that needs a reply is in your Inbox. Open it, write your reply in the box under the conversation, and press Send. It goes as your email, and their answer comes back to the same conversation.',
    links: [{ href: '/inbox.html', label: 'Open Inbox' }],
    signals: [{ all: ['reply'], w: 3 }, { all: ['reply', 'customer'] }],
    not: ['sms', 'review', 'everyone'],
    steps: {
      all: [
        { text: 'Press Inbox in the menu', marks: [{ page: '*', target: MENU('/inbox.html', 'inbox'), title: 'Press Inbox' }] },
        { text: 'Open the conversation', marks: [{ page: '/inbox.html', target: '#rows', title: 'Press the conversation', tip: 'Needs reply, at the top, lists the ones waiting on you.', press: true }] },
        { text: 'Write your reply in the box, and press Send', marks: [{ page: '/inbox.html', target: '#msgBody, #leadBody, #siteSend', title: 'Write your reply here', tip: 'Then press Send.' }] },
      ],
    },
    go: { all: { href: '/inbox.html', label: 'Open Inbox' } },
  },
  {
    id: 'domain',
    q: 'How do I connect my own domain?',
    a: 'A website’s domain is connected from its own menu: Domain & email, under More. Say you already have one, type it, and press Connect it. The steps then show what to change where you bought it. A studio also sees every client’s domain on Sites, Domains.',
    links: [{ href: '/presence.html#domain', label: 'Open Domain & email' }],
    signals: [{ all: ['domain'], w: 3 }, { all: ['connect', 'domain'] }],
    not: ['emails', 'off'],
    steps: {
      studio: [
        { text: 'Open Sites, then the Domains tab', marks: [{ page: '*', target: MENU('/sites.html', 'sites'), title: 'Press Sites' }, { page: '/sites.html', target: '.dds-ph-tabs a[href="/domains.html"]', title: 'Press Domains' }] },
        { text: 'Press Connect a domain on the client’s row', marks: [{ page: '/domains.html', target: 'tr[data-builtin] a.rowact', title: 'Press Connect a domain', tip: 'On the row of the client whose site it is.', press: true }] },
        { text: 'Type the domain, press Connect it, and follow the steps' },
      ],
      client: [
        OPEN_WEBSITE,
        { text: 'Press Domain & email, under More', marks: [{ page: '/presence.html', target: '#nav button.navitem[title^="Your domain"]', title: 'Press Domain & email' }] },
        { text: 'Press I already have a domain, type it, and press Connect it' },
      ],
      site: [
        OPEN_WEBSITE,
        { text: 'Press Domain & email, under More', marks: [{ page: '/presence.html', target: '#nav button.navitem[title^="Your domain"]', title: 'Press Domain & email' }] },
        { text: 'Press I already have a domain, type it, and press Connect it' },
      ],
    },
    go: { studio: { href: '/domains.html', label: 'Open Domains' }, client: { href: '/presence.html#domain', label: 'Open Domain & email', scoped: true }, site: { href: '/presence.html#domain', label: 'Open Domain & email', scoped: true } },
  },
  {
    id: 'proposal',
    q: 'How do I send a proposal?',
    a: 'A proposal goes from a deal. Press Create, then Send a proposal, and pick the deal; it opens ready to fill. No deal yet? Make one first with Create, New deal.',
    links: [{ href: '/pipeline.html', label: 'Open Pipeline' }],
    signals: [{ all: ['proposal'], w: 3 }],
    not: [...STOPS, 'review'],
    steps: {
      all: [
        { text: 'Press Create', marks: [{ page: '*', target: CREATE, title: 'Press Create' }] },
        { text: 'Press Send a proposal', marks: [{ page: '*', target: '#dds-cr .cr-item[data-kind="proposal"]', title: 'Press Send a proposal', tip: 'No deal for them yet? Press New deal first.' }] },
        { text: 'Pick the deal, then press Open the proposal', marks: [{ page: '*', target: '#cr-who', title: 'Pick the deal', tip: 'Then press Open the proposal. It opens ready to fill.' }] },
      ],
      site: [
        { text: 'Press Pipeline in the menu', marks: [{ page: '*', target: MENU('/pipeline.html'), title: 'Press Pipeline' }] },
        { text: 'Open the deal, then press Billing', marks: [{ page: '/pipeline.html', target: '.card[data-id]', title: 'Press the deal', press: true }] },
        { text: 'Press + Proposal', marks: [{ page: '/pipeline.html', target: '#addProp', title: 'Press + Proposal' }] },
      ],
    },
    go: { all: { href: '/pipeline.html#create:proposal', label: 'Start a proposal' }, site: { href: '/pipeline.html', label: 'Open Pipeline' } },
  },
  {
    id: 'documents',
    q: 'Where are my contracts and agreements?',
    a: 'Documents lists every proposal, estimate and agreement, and whether it’s still out, opened, accepted or signed. Press Signed for the ones that are done, or type a customer’s name in the search.',
    links: [{ href: '/documents.html', label: 'Open Documents' }],
    signals: [{ all: ['agreement'], w: 3 }, { all: ['documents'], w: 3 }],
    not: [...STOPS, 'send', 'make'],
    steps: {
      all: [
        { text: 'Press Documents in the menu', marks: [{ page: '*', target: MENU('/documents.html'), title: 'Press Documents' }] },
        { text: 'Press Signed, or search for the customer', marks: [{ page: '/documents.html', target: '[data-show="signed"]', title: 'Press Signed', tip: 'Or type a customer’s name in Find a document.' }] },
      ],
    },
    go: { all: { href: '/documents.html', label: 'Open Documents' } },
  },
  {
    id: 'customer_delete',
    q: 'How do I delete a customer?',
    a: 'Open the customer on Customers and press Delete customer. If money still runs for them, such as a retainer, a recurring invoice or an unpaid invoice, it says what to settle first. You choose whether their website goes to the Trash or stays on Sites. Changed your mind? Recently deleted brings them back for 30 days. Deleting isn’t erasing: if someone asks to be forgotten, use Settings, Someone asks about their data.',
    links: [{ href: '/customers.html', label: 'Open Customers' }],
    signals: [{ all: ['remove', 'customer'], w: 5 }],
    not: ['restore', 'invoice', 'section', 'photo', 'page'],
    steps: {
      all: [
        { text: 'Press Customers in the menu', marks: [{ page: '*', target: MENU('/customers.html'), title: 'Press Customers' }] },
        { text: 'Press the customer', marks: [{ page: '/customers.html', target: 'tr[data-open], .cust[data-row]', title: 'Press the customer', press: true }] },
        { text: 'Press Delete customer, choose what happens to their website, and confirm', marks: [{ page: '/customers.html', target: 'button.cp-del[data-pv-del]', title: 'Press Delete customer', tip: 'You pick whether their website goes to the Trash.' }] },
      ],
    },
    go: { all: { href: '/customers.html', label: 'Open Customers' } },
  },
  {
    id: 'invoice_void',
    q: 'How do I cancel an invoice?',
    a: 'Void it. On Invoices, press ⋯ on the invoice’s row, then Void, then Void invoice. It stops being payable, its reminders stop, and it stays on the list marked Void. Only an invoice that isn’t paid yet can be voided.',
    links: [{ href: '/invoices.html', label: 'Open Invoices' }],
    signals: [{ all: ['cancel', 'invoice'] }, { all: ['remove', 'invoice'] }],
    not: ['plan', 'subscription'],
    steps: {
      all: [
        { text: 'Press Invoices in the menu', marks: [{ page: '*', target: MENU('/invoices.html'), title: 'Press Invoices' }] },
        { text: 'Press ⋯ on the invoice’s row', marks: [{ page: '/invoices.html', target: '#ilist button.dots[data-menu]', title: 'Press ⋯ on the invoice', press: true }] },
        { text: 'Press Void, then Void invoice', marks: [{ page: '/invoices.html', target: '.mlist button[data-act="void"]', title: 'Press Void', tip: 'Then Void invoice to confirm.' }] },
      ],
    },
    go: { all: { href: '/invoices.html', label: 'Open Invoices' } },
  },
  {
    id: 'password',
    q: 'How do I change my password?',
    a: 'There is no Change password button yet. To set a new one, sign out, then on the sign-in page type your email and press Forgot your password? We email you a code; type it with your new password. Two-step sign-in is in Settings, Sign-in and security.',
    links: [{ href: '/settings.html#security', label: 'Open Sign-in and security' }],
    signals: [{ all: ['password'], w: 3 }],
    not: ['add', 'page', 'site', 'hide'],   // a password on a website is site_password's
    steps: {
      all: [
        { text: 'Sign out, from the account menu', marks: [{ page: '*', target: '#dds-profile', title: 'Open the account menu', tip: 'Sign out is at its foot.' }] },
        { text: 'Type your email and press Forgot your password?' },
        { text: 'Type the code we email you, and your new password twice' },
      ],
    },
  },
  {
    id: 'emails_off',
    q: 'How do I turn off emails and notifications?',
    a: 'Settings has a switch for each. Notifications sets the alerts you get, in the bell or by email. Automations sets the emails your clients get by themselves: replies to enquiries, follow-ups, invoice reminders and review requests. Alerts about your account’s safety can’t be turned off.',
    links: [{ href: '/settings.html#notify', label: 'Open Notifications' }, { href: '/settings.html#automations', label: 'Open Automations' }],
    signals: [{ all: ['off', 'emails'], w: 5 }],
    not: ['customer', 'domain', 'one'],
    steps: {
      all: [
        { text: 'Open Settings', marks: [{ page: '*', target: MENU('/settings.html'), title: 'Press Settings' }] },
        { text: 'Press Notifications for your own alerts, or Automations for emails to clients', marks: [{ page: '/settings.html', target: SETTINGS_CARD('notify'), title: 'Press Notifications', tip: 'Automations, beside it, has the emails your clients get.' }] },
        { text: 'Turn off the switches you don’t want' },
      ],
    },
    go: { all: { href: '/settings.html#notify', label: 'Open Notifications' } },
  },
  // ── builder item 1385: the ways back, the six most asked for and two more. Each was read on its page Jan 1 2027 ──
  {
    id: 'portal_hide',
    q: 'How do I hide something from a client in their portal?',
    a: 'In Settings, Client portal, turn off the part they shouldn’t see: messages, booking, services, invoices, proposals, agreements, files, reports or help. It saves as you press, and every client stops seeing it. For one client only, open them first, then Settings.',
    links: [{ href: '/settings.html#portalParts', label: 'Open Client portal' }],
    signals: [{ all: ['hide', 'customer'], w: 5 }, { all: ['hide', 'portal'], w: 5 }, { all: ['off', 'portal'], w: 5 }, { all: ['remove', 'portal'], w: 4 }, { all: ['off', 'invoice', 'one'], w: 5 }],
    not: ['send', 'emails', 'section', 'page', 'photo', 'publish'],
    steps: { studio: PORTAL_STEPS, client: PORTAL_STEPS },
    go: { studio: { href: '/settings.html#portalParts', label: 'Open Client portal' }, client: { href: '/settings.html#portalParts', label: 'Open Client portal', scoped: true } },
  },
  {
    id: 'team_remove',
    q: 'How do I remove a teammate?',
    a: 'In Settings, Team, press Remove beside their name. It says what else they lose, such as their seats on your clients’ sites; press it again to go ahead. They can’t open your studio after that, and their work stays. Restore, beside their name, brings them back to your studio. A business with its own website does this in Settings, Team & access.',
    links: [{ href: '/settings.html#team', label: 'Open Team' }],
    signals: [{ all: ['remove', 'teammate'], w: 5 }, { all: ['off', 'teammate'], w: 5 }, { all: ['cancel', 'teammate'], w: 5 }, { all: ['remove', 'access'], w: 4 }, { all: ['off', 'access'], w: 4 }],
    not: ['section', 'customer', 'password', 'emails', 'restore', 'page'],
    steps: {
      studio: [
        { text: 'Open Settings, then Team', marks: [{ page: '*', target: MENU('/settings.html'), title: 'Press Settings' }, { page: '/settings.html', target: SETTINGS_CARD('agency_team'), title: 'Press Team' }] },
        { text: 'Press Remove beside their name, then press it again', marks: [{ page: '/settings.html', target: '#people [data-revoke]', title: 'Press Remove beside their name', tip: 'It asks first. Press it again to go ahead.', press: true }] },
      ],
      site: [
        { text: 'Open Settings, then Team & access', marks: [{ page: '*', target: MENU('/settings.html'), title: 'Press Settings' }, { page: '/settings.html', target: SETTINGS_CARD('team'), title: 'Press Team & access' }] },
        { text: 'Press Remove beside their name, then press it again', marks: [{ page: '/sharing.html', target: 'button[data-pp="remove"]', title: 'Press Remove beside their name', press: true }] },
      ],
    },
    go: { studio: { href: '/settings.html#team', label: 'Open Team' }, client: { href: '/settings.html#team', label: 'Open Team' }, site: { href: '/sharing.html', label: 'Open Team & access' } },
  },
  {
    id: 'proposal_withdraw',
    q: 'How do I withdraw or change a proposal?',
    a: 'Open the deal from Pipeline and press Billing. Withdraw, beside a proposal that is out, closes it: their link says it’s closed, and it can’t be accepted. To change one, press Revise: it makes a new version you can edit and send, and the one they have is replaced.',
    links: [{ href: '/pipeline.html', label: 'Open Pipeline' }],
    signals: [{ all: ['cancel', 'proposal'], w: 5 }, { all: ['undo', 'proposal'], w: 5 }, { all: ['remove', 'proposal'], w: 5 }, { all: ['change', 'proposal'], w: 5 }, { all: ['off', 'proposal'], w: 4 }],
    not: ['emails', 'hide', 'portal'],
    steps: {
      all: [
        { text: 'Press Pipeline in the menu', marks: [{ page: '*', target: MENU('/pipeline.html'), title: 'Press Pipeline' }] },
        { text: 'Open the deal, then press Billing', marks: [{ page: '/pipeline.html', target: '.card[data-id]', title: 'Press the deal', press: true }] },
        { text: 'Press Withdraw beside the proposal, or Revise to change it', marks: [{ page: '/pipeline.html', target: '[data-withdraw-prop]', title: 'Press Withdraw', tip: 'Or Revise, to send a new version.' }] },
      ],
    },
    go: { all: { href: '/pipeline.html', label: 'Open Pipeline' } },
  },
  {
    id: 'agreement_back',
    q: 'How do I take back an agreement?',
    a: 'Before it is signed, open the deal from Pipeline, press Billing, then Take it back beside the agreement. The client’s link says you’re updating it, and it can’t be signed. A signed agreement can’t be taken back here: agree the change with them, and send a new one.',
    links: [{ href: '/pipeline.html', label: 'Open Pipeline' }],
    signals: [{ all: ['cancel', 'agreement'], w: 5 }, { all: ['undo', 'agreement'], w: 5 }, { all: ['change', 'agreement'], w: 5 }],
    not: ['emails', 'hide', 'portal'],
    steps: {
      all: [
        { text: 'Press Pipeline in the menu', marks: [{ page: '*', target: MENU('/pipeline.html'), title: 'Press Pipeline' }] },
        { text: 'Open the deal, then press Billing', marks: [{ page: '/pipeline.html', target: '.card[data-id]', title: 'Press the deal', press: true }] },
        { text: 'Press Take it back beside the agreement', marks: [{ page: '/pipeline.html', target: '[data-withdraw-con]', title: 'Press Take it back' }] },
      ],
    },
    go: { all: { href: '/pipeline.html', label: 'Open Pipeline' } },
  },
  {
    id: 'payment_undo',
    q: 'How do I undo a payment?',
    a: 'For a payment you recorded by hand, press ⋯ on the invoice’s row in Invoices, then Undo the payment. The invoice goes back to unpaid. A card payment went through Stripe, so it is given back there: on the same ⋯, press Refund a card payment in Stripe.',
    links: [{ href: '/invoices.html', label: 'Open Invoices' }],
    signals: [{ all: ['undo', 'pay'], w: 5 }, { all: ['cancel', 'pay'], w: 5 }, { all: ['remove', 'pay'], w: 5 }],
    not: ['plan', 'subscription', 'paid', 'emails'],
    steps: {
      all: [
        { text: 'Press Invoices in the menu', marks: [{ page: '*', target: MENU('/invoices.html'), title: 'Press Invoices' }] },
        { text: 'Press ⋯ on the invoice’s row', marks: [{ page: '/invoices.html', target: '#ilist button.dots[data-menu]', title: 'Press ⋯ on the invoice', press: true }] },
        { text: 'Press Undo the payment, or Refund a card payment in Stripe', marks: [{ page: '/invoices.html', target: '.mlist button[data-act="undo"], .mlist button[data-act="stripe"]', title: 'Press Undo the payment', tip: 'For a card payment, Refund a card payment in Stripe.' }] },
      ],
    },
    go: { all: { href: '/invoices.html', label: 'Open Invoices' } },
  },
  {
    id: 'booking_cancel',
    q: 'How do I cancel a booking, or stop taking them?',
    a: 'In the website’s Bookings tab, press Cancel beside the booking, then Cancel booking. Before you do, it says whether the customer gets an email and whether a deposit goes back. To stop taking new ones, turn off Accept bookings on my website, at the top of the same tab. The bookings already made stay.',
    links: [{ href: '/presence.html#bookings', label: 'Open Bookings' }],
    signals: [{ all: ['cancel', 'booking'], w: 5 }, { all: ['remove', 'booking'], w: 5 }, { all: ['off', 'booking'], w: 5 }, { all: ['undo', 'booking'], w: 5 }],
    not: ['emails', 'section', 'portal', 'hide'],
    steps: onWebsite([
      { text: 'Press Bookings', marks: [{ page: '/presence.html', target: WEB('bookings'), title: 'Press Bookings' }] },
      { text: 'Press Cancel beside the booking, then Cancel booking' },
      { text: 'Or turn off Accept bookings on my website, to take no new ones', marks: [{ page: '/presence.html', target: '.bk-enabled', title: 'Turn off to take no new ones', press: true }] },
    ]),
    go: goWebsite('#bookings', 'Open Bookings'),
  },
  {
    id: 'site_password',
    q: 'How do I put a password on a website?',
    a: 'Once the website is live, open it and press Add a visitor password. Visitors type it before they see any of it, and the same button changes it or takes it off. For one page only, use the page’s settings in the editor: Who can see it, then Password, then publish.',
    links: [{ href: '/presence.html', label: 'Open Website' }],
    signals: [{ all: ['password', 'site'], w: 5 }, { all: ['password', 'page'], w: 5 }],
    not: ['access', 'customer', 'teammate', 'portal'],
    steps: onWebsite([
      { text: 'Press Add a visitor password, type it, and press Save', marks: [{ page: '/presence.html', target: '#sitePasswordBtn', title: 'Press Add a visitor password', tip: 'It is here once the website is live.' }] },
    ]),
    go: goWebsite('', 'Open Website'),
  },
];

// ── the how-tos (lib/howtos.ts): the ideas each answers, and where Show me points ─────────────
/** Which ideas each how-to answers (its words for Help's box stay in lib/howtos.ts). */
export const HOWTO_FITS: Readonly<Record<string, { signals: readonly Signal[]; not?: readonly string[] }>> = {
  'add-page': { signals: [{ all: ['make', 'page'] }, { all: ['add', 'page'] }], not: ['section', 'photo', 'words', 'logo'] },
  'change-photo': { signals: [{ all: ['change', 'photo'] }, { all: ['photo', 'homepage'] }], not: ['logo'] },
  'schedule-post': { signals: [{ all: ['schedule', 'blog'] }, { all: ['make', 'blog'] }, { all: ['blog'], w: 3 }] },
  'edit-words': { signals: [{ all: ['change', 'words'] }, { all: ['words'], w: 3 }] },
  'add-section': { signals: [{ all: ['add', 'section'] }, { all: ['make', 'section'] }, { all: ['add', 'form'] }], not: ['move', 'remove', 'teammate'] },
  'move-section': { signals: [{ all: ['move', 'section'] }, { all: ['remove', 'section'] }] },
  'colours-fonts': { signals: [{ all: ['look'], w: 3 }, { all: ['change', 'look'] }] },
  hours: { signals: [{ all: ['hours'], w: 3 }, { all: ['change', 'hours'] }], not: ['holiday'] },
  'special-date': { signals: [{ all: ['holiday'], w: 3 }, { all: ['holiday', 'hours'] }] },
  publish: { signals: [{ all: ['publish'], w: 3 }], not: ['ready', 'wrong', 'holiday'] },
  undo: { signals: [{ all: ['undo'], w: 3 }, { all: ['wrong'], w: 3 }], not: ['pay', 'invoice', 'proposal', 'agreement', 'booking', 'teammate'] },
  logo: { signals: [{ all: ['logo'], w: 3 }] },
};
/** Where Show me points for each of a how-to's four steps (lib/howtos.ts), when it can. A how-to's
 *  steps start in the editor, so a website's own opening step goes first. */
const HOWTO_MARKS: Readonly<Record<string, ReadonlyArray<HelpMark[] | null>>> = {
  'add-page': [[{ page: '/presence.html', target: EDIT_SITE, title: 'Press Edit site' }, { page: '/presence.html', target: '#dkPages', title: 'Press Pages' }], [{ page: '/presence.html', target: '#btnPageAdd, #btnPagesAdd', title: 'Press ＋ Add page' }], null, null],
  'change-photo': [[{ page: '/presence.html', target: EDIT_SITE, title: 'Press Edit site' }, { page: '/presence.html', target: '#designPreview', title: 'Double-click the photo', tip: 'On a phone, tap its section, then the pencil.' }], null, null, [{ page: '/presence.html', target: PUBLISH, title: 'Press Publish', tip: 'The new photo shows once it’s published.' }]],
  'schedule-post': [[{ page: '/presence.html', target: WEB('updates'), title: 'Press Blog' }], null, null, null],
  'edit-words': [[{ page: '/presence.html', target: EDIT_SITE, title: 'Press Edit site' }], [{ page: '/presence.html', target: '#designPreview', title: 'Double-click the words' }], null, [{ page: '/presence.html', target: PUBLISH, title: 'Press Publish' }]],
  'add-section': [[{ page: '/presence.html', target: EDIT_SITE, title: 'Press Edit site' }, { page: '/presence.html', target: '#btnTrayOpen', title: 'Press Add' }], null, null, null],
  'move-section': [[{ page: '/presence.html', target: EDIT_SITE, title: 'Press Edit site' }, { page: '/presence.html', target: '#designPreview', title: 'Point at the section', tip: 'On a phone, tap it.' }], null, null, null],
  'colours-fonts': [[{ page: '/presence.html', target: EDIT_SITE, title: 'Press Edit site' }, { page: '/presence.html', target: '#btnSettingsOpen', title: 'Press Look' }], [{ page: '/presence.html', target: '#stylesSeg', title: 'Pick a tab' }], null, null],
  'special-date': [[{ page: '/presence.html', target: WEB('business'), title: 'Press Business details' }, { page: '/presence.html', target: '#specialDates', title: 'Special dates', tip: 'Under your week’s hours.' }], null, null, null],
  undo: [[{ page: '/presence.html', target: '#btnUndo, #btnUndoTop', title: 'Press Undo', tip: 'Or Ctrl or ⌘ and Z.' }], [{ page: '/presence.html', target: WEB('history'), title: 'Press Versions' }], [{ page: '/presence.html', target: '#pubList', title: 'Pick a version', tip: 'Press Look to check it, then Bring back to draft.', press: true }], null],
  logo: [[{ page: '/presence.html', target: EDIT_SITE, title: 'Press Edit site' }, { page: '/presence.html', target: '#btnSettingsOpen', title: 'Press Look' }, { page: '/presence.html', target: '#stylesSeg [data-stab="colours"]', title: 'Press Colours' }], [{ page: '/presence.html', target: '#brandKitCard', title: 'Press Choose logo', tip: 'Or Change logo, if there is one.' }], null, null],
};

// The full-help fallback destination + a real person — used when nothing matches,
// and offered as "more help" alongside every answer. Grounded in help.html.
export const HELP_FALLBACK_LINKS: HelpLink[] = [
  { href: '/help.html', label: 'Open full Help' },
  { href: 'mailto:support@davisdigitalstudio.com', label: 'Email a person' },
];

export interface HelpMatch {
  matched: boolean;
  id: string | null;
  question: string;      // the canonical question (or the owner's, when no match)
  answer: string;
  links: HelpLink[];
  low_confidence: boolean;   // a weak (single-term) match — worth an honest hedge
}

/** Match a free-text question to the best curated help topic. Deterministic:
 *  same question → same answer. Returns an honest fallback (no invented product
 *  feature) when nothing is a real match. The ? panel's answer; Ask for help's is answerHelp. */
export function matchHelp(question: unknown): HelpMatch {
  const raw = String(question ?? '');
  if (!raw.trim()) {
    return {
      matched: false, id: null, question: 'How can we help?',
      answer: 'Ask a "how do I…?" question, like changing your hours, sending a broadcast, or setting up booking, and I’ll point you to the right place. Or open the full Help.',
      links: HELP_FALLBACK_LINKS, low_confidence: false,
    };
  }
  const have = conceptsOf(raw);
  let best: HelpTopic | null = null;
  let bestScore = 0;
  for (const t of HELP_TOPICS) {
    const s = fitScore(t, have);
    if (s > bestScore) { bestScore = s; best = t; }
  }
  if (!best || bestScore === 0) {
    return {
      matched: false, id: null, question: raw.slice(0, 300),
      answer: 'I don’t have a written answer for that one, and I’d rather point you to a real person than guess. Open the full Help, or email us and someone who knows the product will help.',
      links: HELP_FALLBACK_LINKS, low_confidence: false,
    };
  }
  return {
    matched: true, id: best.id, question: best.q, answer: best.a,
    // every answer also offers the full-Help door, without duplicating a link
    links: [...best.links, ...HELP_FALLBACK_LINKS.filter((f) => !best!.links.some((l) => l.href === f.href))],
    low_confidence: bestScore <= 1,   // a single incidental word — hedge honestly
  };
}

/** The plain-text help corpus (every curated answer and how-to) — the grounding an optional
 *  LLM polish is checked against, so a reword can never introduce a claim that
 *  isn't already in our own help copy. */
export function helpCorpus(): string {
  return [...HELP_TOPICS.map((t) => t.q + ' ' + t.a), ...HOWTOS.map((h) => h.title + ' ' + h.steps.join(' '))].join('\n');
}

// ── Ask for help (builder item 797) ──────────────────────────────────────────────────────────
export interface HelpAnswer {
  matched: boolean;
  /** false: the words didn't settle it, so it says so and offers Send my question. */
  sure: boolean;
  id: string | null;
  question: string;
  /** The answer's words. For a how-to, its four steps numbered, as Help's box always showed them. */
  answer: string;
  /** The answer's lead, without its steps ('' for a how-to, whose steps are all of it). */
  lead: string;
  steps: HelpStep[];
  go: HelpGo | null;
  links: HelpLink[];
  low_confidence: boolean;
  /** When not sure: the closest written answers, to offer as "Did you mean". */
  near: Array<{ id: string; q: string }>;
  /** For a studio: Take me there inside one client, for a question that names one of theirs. */
  go_client: HelpGo | null;
}

const howtoById = (id: string): Howto | undefined => HOWTOS.find((h) => h.id === id);
const pickWhere = <T>(m: ByWhere<T> | undefined, where: HelpWhere): T | null => (m ? (m[where] ?? m.all ?? null) : null);
/** Everything Ask for help can answer, by id: each topic, and each how-to as "howto:<id>". */
export function helpChoices(): Array<{ id: string; q: string }> {
  return [...HELP_TOPICS.map((t) => ({ id: t.id, q: t.q })), ...HOWTOS.map((h) => ({ id: 'howto:' + h.id, q: h.title }))];
}

/** One written answer, whole, for who asks. Null when the id isn't one of ours. Pure. */
export function helpAnswerFor(id: string, where: HelpWhere = 'studio'): HelpAnswer | null {
  const t = HELP_TOPICS.find((x) => x.id === id);
  if (t) {
    const h = t.howto ? howtoById(t.howto) : undefined;
    const fromHowto = h && !t.steps ? howtoSteps(h, where) : null;
    const steps = insideFor(where, pickWhere(t.steps, where) || fromHowto || []);
    const goOf = (w: HelpWhere) => pickWhere(t.go, w) || (h ? { href: h.go.href, label: h.go.label, scoped: true as const } : null);
    const links = [...(h ? [howtoLink(h)] : []), ...t.links.filter((l) => !h || l.href !== howtoLink(h).href), ...HELP_FALLBACK_LINKS.filter((f) => !t.links.some((l) => l.href === f.href))];
    return { matched: true, sure: true, id: t.id, question: t.q, answer: t.a, lead: t.a, steps, go: goOf(where), links, low_confidence: false, near: [], go_client: clientGo(where, goOf('client')) };
  }
  const m = /^howto:([a-z0-9-]+)$/.exec(id);
  const h = m ? howtoById(m[1]) : undefined;
  if (!h) return null;
  const go: HelpGo = { href: h.go.href, label: h.go.label, scoped: true };
  return {
    matched: true, sure: true, id: 'howto:' + h.id, question: h.title, answer: howtoAnswer(h), lead: '',
    steps: insideFor(where, howtoSteps(h, where)), go: where === 'studio' ? { href: '/sites.html', label: 'Open Sites' } : go,
    links: [howtoLink(h), h.go, ...HELP_FALLBACK_LINKS], low_confidence: false, near: [], go_client: clientGo(where, go),
  };
}
/** A studio's presses in a website's own pages happen inside a client, which only pressing a
 *  client on Sites opens: Show me never sends them to their own website by mistake. */
function insideFor(where: HelpWhere, steps: HelpStep[]): HelpStep[] {
  if (where !== 'studio') return steps;
  return steps.map((s) => (s.marks ? { ...s, marks: s.marks.map((m) => (m.page === '/presence.html' ? { ...m, inside: true as const } : m)) } : s));
}
/** For a studio, the place inside one client, when it is a page of a client's own. */
const clientGo = (where: HelpWhere, go: HelpGo | null): HelpGo | null => (where === 'studio' && go && go.scoped ? go : null);
/** A how-to's four steps, with where Show me points, after the step that opens the website. */
function howtoSteps(h: Howto, where: HelpWhere): HelpStep[] {
  const marks = HOWTO_MARKS[h.id] || [];
  const own = h.steps.map((text, i) => (marks[i] ? { text, marks: [...marks[i]!] } : { text }));
  return [where === 'studio' ? OPEN_FROM_SITES : OPEN_WEBSITE, ...own];
}

/** The honest "not sure", with the closest answers to offer. */
function unsure(raw: string, near: Array<{ id: string; q: string }>): HelpAnswer {
  return {
    matched: false, sure: false, id: null, question: raw.slice(0, 300),
    answer: near.length
      ? 'I’m not sure which of these you mean. Pick one, ask in other words, or send your question to a person.'
      : 'I don’t have a written answer for that one, and I’d rather send it to a person than guess.',
    lead: '', steps: [], go: null, links: HELP_FALLBACK_LINKS, low_confidence: false, near, go_client: null,
  };
}

/** Ask for help's answer from the written help alone: the one that fits the question's ideas
 *  best, sure or not. Deterministic and pure: same question, same answer. */
export function answerHelp(question: unknown, where: HelpWhere = 'studio'): HelpAnswer {
  const raw = String(question ?? '').replace(/\s+/g, ' ').trim();
  if (!raw) return { ...unsure('How can we help?', []), answer: 'Ask in your own words, like “change my opening hours” or “send someone a bill”, and I’ll show you where it’s done.' };
  const have = conceptsOf(raw);
  const ranked = [
    ...HELP_TOPICS.map((t) => ({ id: t.id, score: fitScore(t, have), family: t.howto ? 'howto:' + t.howto : t.id })),
    ...HOWTOS.map((h) => ({ id: 'howto:' + h.id, score: HOWTO_FITS[h.id] ? fitScore(HOWTO_FITS[h.id], have) : 0, family: 'howto:' + h.id })),
  ];
  const { best, sure, near } = pickBest(ranked);
  const nearQs = near.map((n) => ({ id: n.id, q: (helpChoices().find((c) => c.id === n.id) || { q: '' }).q })).filter((n) => n.q);
  if (!best || !sure) return unsure(raw, nearQs);
  return helpAnswerFor(best.id, where) || unsure(raw, nearQs);
}
