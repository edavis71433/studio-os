// ── CMS-UX-4 — Website Health: pure adapter ──────────────────────────────────
// "Is my website healthy?" — a calm, plain-English health check a business owner
// with no technical knowledge can read. NOT Lighthouse, NOT a monitoring
// dashboard. It PROJECTS truth the platform already knows into reassuring cards.
//
// Reuse-first: this adapter takes signals that already exist —
//   • the CMS-UX-1 Content Tree (validation → customer-safe content/publish state)
//   • the Launch Assistant checklist (buildLaunchChecklist — honest done/todo/n-a
//     probes for domain, secure connection, search, analytics, email)
//   • presence_connections (connected services + health)
//   • real evidence for the contact form (a received message) and saved versions
// — and re-groups them. It writes no validator and invents no data.
//
// Honesty Rule: a check appears ONLY when the platform can actually verify it.
// Anything n/a or unverifiable is omitted (same standard as SSL / reviews /
// milestones). Categories with no evidence are not shown.
//
// Colour is never the only signal: every check carries a word (`status_label`)
// and the frontend adds an icon — screen-reader and colour-blind complete.

import { speedCheck, type SpeedScore } from './speed_score.ts';
import { GOOGLE_WAITS } from './search_tools.ts';

export interface LaunchItem { step: string; state: 'done' | 'todo' | 'n/a'; how?: string }

export interface WebsiteHealthInput {
  now: string;
  // from the Content Tree
  site_status: 'never_published' | 'live' | 'draft_changes' | 'scheduled' | 'publish_failed';
  has_unpublished_changes: boolean;
  publish_failed: boolean;
  last_published_at: string | null;
  missing_count: number;
  missing_href: string | null;
  scheduled: boolean;
  // from the Launch Assistant checklist (reused verbatim)
  launch: LaunchItem[];
  // from presence_connections
  connections: Array<{ label: string; state: 'ok' | 'attention' }>;
  // real evidence
  contact_form_working: boolean;   // a non-spam submission has been received
  /** builder item 671: the domain's records point straight at the host, not at the site's name on
   *  the studio's domain (lib/hosting_name.ts straightToHost); null or absent when they don't */
  domain_straight?: { name: string; host: string } | null;
  versions_saved: boolean;         // at least one saved version exists
  domain: string | null;
  /** builder item 309: hosted here with no domain of its own yet (lib/site.ts waitsForDomain) */
  waits_for_domain?: boolean;
  // Uptime heartbeat (real, not inferred): the latest live-URL probe. Optional —
  // when absent (never probed / pre-migration) we fall back to the publish-state
  // inference below. `true`=answered, `false`=didn't answer just now.
  online_now?: boolean | null;
  uptime_checked_at?: string | null;
  // Custom-domain TLS certificate expiry (ISO), best-effort from Netlify. Optional:
  // when absent (no custom domain / lookup failed) the secure-connection check stays
  // exactly as before. Netlify auto-renews, so this is reassurance + early warning.
  ssl_expires_at?: string | null;
  // List item 151, all optional (absent before migration 0160, or with too little data):
  // the last 30 days of uptime checks; how fast pages show for real visitors; and, for a
  // new site, the before-you-go-live facts the platform can check for itself.
  uptime_30d?: { days: number; checks: number; ok_checks: number } | null;
  speed?: { verdict: 'fast' | 'a_little_slow' | 'slow' | null; sentence: string | null; phones_ms: number | null; computers_ms: number | null; samples: number } | null;
  speed_check_href?: string | null;
  golive?: { first_published_at: string | null; has_phone: boolean; has_share_picture: boolean; contact_url: string | null } | null;
  // Builder item 380, optional (absent before migration 0530, or before the first test): the newest
  // score from Google's own speed test of the home page, run weekly and after a publish.
  google_speed?: SpeedScore | null;
}

export type CheckState = 'ok' | 'attention' | 'coming' | 'off';
export interface HealthCheck {
  title: string;              // what this is, as a statement
  why: string;                // why it matters
  state: CheckState;
  status_label: string;       // a word, so colour is never the only signal
  action_label?: string;      // what to do (one clear action)
  action_href?: string;
}
export interface HealthCategory { key: string; label: string; checks: HealthCheck[] }
export interface WebsiteHealth {
  overall: 'healthy' | 'attention' | 'new';
  headline: string;
  summary: string;
  ok_count: number;
  attention_count: number;
  categories: HealthCategory[];
}

const STATUS_WORD: Record<CheckState, string> = { ok: 'Working', attention: 'Needs a look', coming: 'Scheduled', off: 'Not set up' };

/** Calm "how long ago" for the last uptime check. PURE. */
/** Builder item 605: the round stamps a site that stays up once an hour, so a stamp under 75 minutes
 *  old means it is being checked every 15 minutes; an older one says when, so a stalled check shows. Pure. */
export function uptimeWords(now: string, checkedAt: string | null | undefined): string {
  const age = Date.parse(now) - Date.parse(String(checkedAt || ''));
  if (checkedAt && Number.isFinite(age) && age < 75 * 60_000) return 'We check it every 15 minutes, around the clock. Visitors can reach it.';
  return `We check it around the clock — last checked ${checkedAgo(now, checkedAt)}. Visitors can reach it.`;
}
function checkedAgo(now: string, checkedAt: string | null | undefined): string {
  if (!checkedAt) return 'just now';
  const mins = Math.max(0, Math.round((Date.parse(now) - Date.parse(checkedAt)) / 60000));
  if (!Number.isFinite(mins) || mins <= 1) return 'less than a minute ago';
  if (mins < 60) return `${mins} minutes ago`;
  const hrs = Math.round(mins / 60);
  return hrs === 1 ? 'about an hour ago' : `${hrs} hours ago`;
}
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Calm, plain-English date ("12 July 2027") from an ISO string. PURE. Returns null
 *  when the input isn't a parseable date, so the caller degrades cleanly (omits it). */
function calmDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  const d = new Date(t);
  return `${d.getUTCDate()} ${MONTHS_LONG[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
export const check = (title: string, why: string, state: CheckState, action?: { label: string; href: string }): HealthCheck =>
  ({ title, why, state, status_label: STATUS_WORD[state], ...(action ? { action_label: action.label, action_href: action.href } : {}) });

/** Build the calm Website Health projection from existing signals. Pure. */
export function buildWebsiteHealth(i: WebsiteHealthInput): WebsiteHealth {
  const cats: HealthCategory[] = [];
  const push = (key: string, label: string, checks: HealthCheck[]) => { if (checks.length) cats.push({ key, label, checks }); };
  const step = (...names: string[]) => i.launch.find((x) => names.includes(x.step));

  // ── Website Status ─────────────────────────────────────────────────────────
  {
    const c: HealthCheck[] = [];
    const online = step('Website published', 'Website connected & verified');
    // builder item 458: a site that was never published has nothing to answer, so an uptime
    // reading from before its first publish says nothing ("isn't responding" read as an outage)
    const neverPublished = i.site_status === 'never_published';
    if (neverPublished) {
      c.push(check('Your website isn’t published yet', 'It won’t be visible to visitors until you publish it.', 'attention', { label: 'Review & publish', href: '/presence.html#history' }));
    } else if (typeof i.online_now === 'boolean') {
      // The REAL signal: a live-URL probe (uptime heartbeat), not an inference.
      // When we've actually fetched the site, that truth replaces the publish-state
      // guess — "is it up right now?" is what an owner actually wants to know.
      c.push(i.online_now
        ? check('Your website is online right now', uptimeWords(i.now, i.uptime_checked_at), 'ok')
        : check('Your website isn’t responding right now', 'We just checked and it didn’t answer. We’re watching closely and will tell you the moment it’s back — often this clears within minutes.', 'attention', { label: 'See what’s happening', href: '/presence.html#foundations' }));
    } else if (online) {
      c.push(online.state === 'done'
        ? check('Your website is online', 'Visitors can reach your site right now.', 'ok')
        : check('Your website isn’t published yet', 'It won’t be visible to visitors until you publish it.', 'attention', { label: 'Review & publish', href: '/presence.html#history' }));
    }
    // List item 151: how much of the month it was up, from the same checks
    const up = neverPublished ? null : i.uptime_30d;
    if (up && up.checks >= 20) {
      const pct = (up.ok_checks / up.checks) * 100;
      const shown = pct >= 99.95 ? '100' : pct >= 99 ? pct.toFixed(1) : pct.toFixed(0);
      c.push(check(`Online ${shown}% of the last ${up.days} days`, `${up.ok_checks} of our ${up.checks} checks found it answering.`, pct >= 99 ? 'ok' : 'attention',
        pct >= 99 ? undefined : { label: 'Ask your studio', href: '/inbox.html' }));
    }
    if (i.domain) c.push(check('Your domain is connected', `Your site answers at ${i.domain}.`, 'ok'));
    // builder item 700 (review L10 #17a): a site never published isn't live anywhere yet
    else c.push(check('No custom domain yet', neverPublished ? 'You can connect your own domain whenever you’re ready, before or after you publish.' : 'Your site is live on its Studio address — you can connect your own domain whenever you’re ready.', 'off', { label: 'Connect a domain', href: '/presence.html#foundations' }));
    // builder item 671 (review 06 #3): said here as on the Domain sheet, with the one change
    if (i.domain && i.domain_straight) c.push(check('Your domain points straight at the host', `It works. One change lets your studio move your site to another host later without asking you: point ${i.domain} at ${i.domain_straight.name} instead of ${i.domain_straight.host}.`, 'off', { label: 'See the records', href: '/presence.html#domain' }));
    if (i.contact_form_working) c.push(check('Your contact form is working', 'You’ve received messages through it, so visitors can reach you.', 'ok'));
    // Always-online reassurance — truthful for any published site (static pages served
    // from a global CDN, not a single always-on server). No new data; a calm fact.
    if (i.site_status !== 'never_published') {
      c.push(check('Your website keeps working even during maintenance',
        'Its pages live on a global network, not one server — so visitors can reach you even while you’re making changes behind the scenes.', 'ok'));
    }
    push('website_status', 'Website status', c);
  }

  // ── Speed (list item 151) ──────────────────────────────────────────────────
  // Real visitors' speed, only once there are enough visits to say; never a guess.
  {
    const c: HealthCheck[] = [];
    const sp = i.speed;
    if (sp && sp.verdict && sp.sentence) {
      const on = (ms: number | null, who: string) => (ms ? `${who} ${(Math.round(ms / 100) / 10).toFixed(1)} s` : '');
      const facts = [on(sp.phones_ms, 'on phones'), on(sp.computers_ms, 'on computers')].filter(Boolean).join(', ');
      const why = `For three visitors in four, the main content showed within ${facts}. Google calls under 2.5 s good. Measured from ${sp.samples} recent visits; Safari doesn't report this, so iPhone visitors aren't in it.`;
      c.push(sp.verdict === 'fast'
        ? check(sp.sentence.replace(/\.$/, ''), why, 'ok')
        : check(sp.sentence.replace(/\.$/, ''), `${why} Big photos are the usual cause.`, 'attention', i.speed_check_href ? { label: 'Find what slows it', href: i.speed_check_href } : undefined));
    }
    // Builder item 380: Google's own score for the home page, which needs no visitors. Only once a
    // test has given one, and never for a site that isn't published.
    if (i.google_speed && i.site_status !== 'never_published' && (i.google_speed.phones !== null || i.google_speed.computers !== null)) {
      const g = speedCheck(i.google_speed);
      c.push(g.state === 'ok' ? check(g.title, g.why, 'ok') : check(g.title, g.why, 'attention', i.speed_check_href ? { label: 'Find what slows it', href: i.speed_check_href } : undefined));
    }
    push('speed', 'Speed', c);
  }

  // ── Before you go live (list item 151) ─────────────────────────────────────
  // For a new site: the things that lose customers, as far as the platform can check
  // them itself. Shown until the site has been live a month, or everything is done.
  {
    const g = i.golive;
    const young = !!g && (!g.first_published_at || Date.parse(i.now) - Date.parse(g.first_published_at) < 30 * 86_400_000);
    if (g && young) {
      const live = i.site_status !== 'never_published';
      const c: HealthCheck[] = [
        i.contact_form_working
          ? check('A message from your contact form reached you', 'So you know visitors’ messages arrive.', 'ok')
          : live
            ? check('Send yourself a test message', 'Fill in your own contact form once, so you know visitors’ messages reach you. It lands in your Inbox.', 'attention', g.contact_url ? { label: 'Open your contact page', href: g.contact_url } : undefined)
            : check('Once it’s live, send yourself a test message', 'Fill in your own contact form once, so you know visitors’ messages reach you.', 'off'),
        g.has_phone
          ? check('Your phone number taps to call', 'Visitors on a phone can call you in one tap.', 'ok')
          : check('Add your phone number', 'Most visitors on a phone want to call. Without a number they can’t.', 'attention', { label: 'Add it', href: '/presence.html#business' }),
        g.has_share_picture
          ? check('Your sharing picture is set', 'When someone shares your site, this picture shows with it.', 'ok')
          : check('Choose your sharing picture', 'When someone shares your site in a message or on Facebook, a picture shows with it. Pick yours, or it may show nothing.', 'attention', { label: 'Choose one', href: '/presence.html#search' }),
      ];
      if (c.some((x) => x.state !== 'ok')) push('golive', 'Before you go live', c);
    }
  }

  // ── Content ────────────────────────────────────────────────────────────────
  {
    const c: HealthCheck[] = [];
    if (i.missing_count > 0) {
      c.push(check('Some content still needs completing',
        'A few required details are needed before your next update can go live.',
        'attention', { label: 'Finish these items', href: i.missing_href || '/presence.html#pages' }));
    } else if (i.site_status !== 'never_published') {
      c.push(check('Your content is complete', 'Every required part of your site is filled in.', 'ok'));
    }
    push('content', 'Content', c);
  }

  // ── Visibility ─────────────────────────────────────────────────────────────
  {
    const c: HealthCheck[] = [];
    const search = step('Search indexing requested');
    // builder item 309: kept out of search until a domain is connected, by design, so it isn't counted as a fault
    if (i.waits_for_domain) c.push(check('Not listed on search yet', GOOGLE_WAITS, 'off', { label: 'Connect a domain', href: '/presence.html#foundations' }));
    else if (search && search.state !== 'n/a') {
      c.push(search.state === 'done'
        ? check('Search engines can find you', 'Your site tells search engines about its pages, so people can discover you.', 'ok')
        : check('Not listed on search yet', 'Asking search engines to list you helps new customers find you.', 'attention', { label: 'See how', href: '/presence.html#foundations' }));
    }
    const analytics = step('Analytics connected');
    if (analytics) {
      c.push(analytics.state === 'done'
        ? check('Visitor insights are on', 'You can see how many people visit and what they look at.', 'ok')
        : check('Visitor insights aren’t set up', 'Without them, visitor trends stay invisible — optional, and easy to add when you’re ready.', 'off', { label: 'Connect', href: '/connections.html' }));
    }
    push('visibility', 'Visibility', c);
  }

  // ── Security ───────────────────────────────────────────────────────────────
  {
    const c: HealthCheck[] = [];
    // only claim a secure connection when we can actually verify the customer's
    // own domain — otherwise omit (the Studio address is secure by default).
    if (i.domain) {
      const ssl = step('Security certificate active');
      if (ssl && ssl.state !== 'n/a') {
        if (ssl.state === 'done') {
          // Surface the expiry as reassurance + early warning. Netlify auto-renews, so
          // this is never an owner chore — the copy makes that explicit. Degrades
          // cleanly to the plain secure-connection line when no date is available.
          const until = calmDate(i.ssl_expires_at);
          c.push(check('Your connection is secure',
            until
              ? `Visitors’ information is protected with a secure (https) connection. Secure until ${until} — renews automatically.`
              : 'Visitors’ information is protected with a secure (https) connection.', 'ok'));
        } else {
          c.push(check('Your secure certificate isn’t active yet', 'A secure connection protects your visitors and is expected by every browser.', 'attention', { label: 'See what’s needed', href: '/presence.html#foundations' }));
        }
      }
    }
    const email = step('Email authenticated');
    if (email && email.state !== 'n/a') {
      c.push(email.state === 'done'
        ? check('Your email is protected', 'Messages from your domain are authenticated, so inboxes trust them.', 'ok')
        : check('Your email isn’t fully protected', 'Without protection, messages from your domain can be marked as spam.', 'attention', { label: 'See what’s needed', href: '/presence.html#foundations' }));
    }
    push('security', 'Security', c);
  }

  // ── Connections ────────────────────────────────────────────────────────────
  {
    const c: HealthCheck[] = i.connections.map((x) => x.state === 'ok'
      ? check(`${x.label} is connected`, 'It’s linked and keeping your information current.', 'ok')
      : check(`${x.label} needs a quick reconnect`, 'It stopped updating — reconnecting keeps your numbers current.', 'attention', { label: 'Reconnect', href: '/connections.html' }));
    push('connections', 'Connections', c);
  }

  // ── Publishing ─────────────────────────────────────────────────────────────
  {
    const c: HealthCheck[] = [];
    if (i.publish_failed) {
      c.push(check('A recent publish didn’t finish', 'Your latest changes may not be visible to visitors yet.', 'attention', { label: 'Try publishing again', href: '/presence.html#history' }));
    } else if (i.has_unpublished_changes && (i.last_published_at || i.site_status === 'draft_changes')) {   // builder item 914: one never published isn't live yet, said above; it has no changes waiting
      c.push(check('You have unpublished changes', 'You’ve made edits that aren’t live yet — publish when you’re happy with them.', 'attention', { label: 'Review & publish', href: '/presence.html#history' }));
    }
    if (i.scheduled) c.push(check('An update is scheduled', 'Your next update will go live automatically — nothing to do.', 'coming', { label: 'View', href: '/presence.html#history' }));
    if (i.last_published_at && !i.publish_failed && !i.has_unpublished_changes) {
      c.push(check('Your website is up to date', 'Everything you’ve approved is live.', 'ok'));
    }
    if (i.versions_saved) c.push(check('Every version of your site is saved', 'You can restore an earlier version anytime — nothing is ever lost.', 'ok'));
    push('publishing', 'Publishing', c);
  }

  // ── overall ────────────────────────────────────────────────────────────────
  const all = cats.flatMap((x) => x.checks);
  const ok_count = all.filter((x) => x.state === 'ok').length;
  const attention_count = all.filter((x) => x.state === 'attention').length;
  const overall: WebsiteHealth['overall'] =
    i.site_status === 'never_published' ? 'new' : (attention_count > 0 ? 'attention' : 'healthy');
  const headline = overall === 'new'
    ? 'Your website is almost ready.'
    : overall === 'healthy'
      ? 'Your website is healthy.'
      : attention_count === 1 ? 'One thing could use a look.' : `${attention_count} things could use a look.`;
  const summary = attention_count > 0
    ? `${ok_count} looking good · ${attention_count} to look at`
    : `${ok_count} check${ok_count === 1 ? '' : 's'} — all looking good`;

  return { overall, headline, summary, ok_count, attention_count, categories: cats };
}
