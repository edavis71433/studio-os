// ── No new day cut on London's clock (builder item 735) ───────────────────────
//   deno run --allow-read --allow-env tests/presence/london_clock_test.mjs
// The server's own day is London's, and so is the day in a moment's text. From 4 PM in Burbank (5 in summer) it is already
// tomorrow there, so a "today" or a date cut from either was wrong every evening: a to-do due that day read "Overdue", a
// report was dated the day after, an invoice due that day was a day late. Item 735 was started four times and there were
// always more, so this reads every server file and every page and refuses a new one.
//
// What to write instead:
//   on the server   studioDay(siteId) for today · dayIn(moment, zone) or dayWords(moment, zone) for the day of a moment
//                   (lib/studio_clock.ts, lib/day_in.ts), or the day the page sent (?today=, ?tzo=)
//   on a page       ddsDate.ymd() for today · ddsDate.ymd(x) or ddsDate.short(x) for the day of a moment (shell-kit.js)
// Where London's day is the right one, raise that file's number below and say why.
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };

// a day or a month cut from now, or from a moment's text; and a moment put in words on London's clock
const CUT = /toISOString\(\) ?\.(?:slice|substring|substr)\(0, ?(?:10|7|16)\)|toISOString\(\) ?\.split\(['"]T['"]\)|\bnow(?:Iso|ISO)?(?:\(\))?\.slice\(0, ?(?:10|7)\)|\b\w+(?:_at|[a-z]At)\)*\.slice\(0, ?(?:10|7)\)|\b\w+(?:_at|[a-z]At) ?(?:\|\||\?\?) ?''\)\.slice\(0, ?(?:10|7)\)|timeZone: ?['"]UTC['"]/g;
const HELPER = /(?:\bymd|localDay|dayOf|dayIn|todayIn|dayFor)\(/g;

/** Right wherever it is written: a sum on a plain day, the reader's own minutes taken off, the last resort after a
 *  better answer, a column that is a plain date, or a moment a helper has already turned into the day there. Pure. */
function fine(line, at, hit) {
  const before = line.slice(0, at), near = before.slice(-220);
  if (/T(?:00|12):00:00(?:\.000)?Z|Date\.UTC\(/.test(near)) return true;
  if (/\* ?60_?000\)$/.test(before.trimEnd().replace(/\.$/, ''))) return true;
  if (/(?:\|\||\?\?) ?(?:new Date\(\)\.)?$/.test(before) || /\S \? [^;?]+ : (?:new Date\(\)\.)?$/.test(near) || /catch(?: ?\([^)]*\))? \{ return new Date\(\w*\)\.$/.test(before)) return true;
  if (/^next_step_at/.test(hit)) return true;
  // inside a helper's own brackets: ddsDate.ymd(d.converted_at).slice(0, 7)
  let last = -1; for (const m of before.matchAll(HELPER)) last = m.index + m[0].length;
  if (last < 0) return false;
  let open = 1; for (const c of before.slice(last)) open += c === '(' ? 1 : c === ')' ? -1 : 0;
  return open > 0;
}
/** The cuts in one file that need a reason: [line number, the text around it]. A comment isn't code. Pure. */
export function cuts(src) {
  const out = [];
  src.split('\n').forEach((line, i) => {
    if (/^\s*(?:\/\/|\*|\/\*)/.test(line)) return;
    const c = line.search(/(?:^|[\s;}])\/\/ /), end = c < 0 ? line.length : c + 1;
    for (const m of line.matchAll(CUT)) if (m.index < end && !fine(line, m.index, m[0])) out.push([i + 1, line.slice(Math.max(0, m.index - 60), m.index + m[0].length).trim()]);
  });
  return out;
}
/** What is wrong with these files against the list, a line each. Pure. */
export function clockWrong(files, keep) {
  const out = [];
  for (const [name, src] of Object.entries(files)) {
    const got = cuts(src), may = keep[name]?.[0] || 0;
    if (got.length > may) out.push(`${name} works out ${got.length} days on London's clock and may have ${may}: ${got.map(([n, t]) => `line ${n} "${t}"`).join('; ')}. Use studioDay, dayIn or dayWords on the server, ddsDate.ymd() on a page. Where London's day is right, say why in london_clock_test.mjs.`);
  }
  return out;
}

// ═══ the check itself ═══
const one = (l) => cuts(l).length;
ok('it sees “today” cut from now, however it is written', ["const today = nowIso.slice(0, 10);", "const today = nowIso().slice(0, 10);", "const d = new Date().toISOString().slice(0, 10);", "const m = now.slice(0, 7);", "x = new Date().toISOString().split('T')[0]", "const d=new Date().toISOString().substring(0,10)"].every((l) => one(l) === 1));
ok('…the day of a moment, and a moment in words', ["on: String(r.created_at || '').slice(0, 10)", "const d = row.sent_at.slice(0, 10);", "String(p.paid_at).slice(0, 7)", "mintLaterParts(site, deal, signedAt.slice(0, 10), c)", "const base=String(signedAt||'').slice(0,10);", "new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })"].every((l) => one(l) === 1));
ok('a sum on a plain day, the reader’s minutes, and the last resort are left alone', ["new Date(Date.parse(day + 'T12:00:00Z') + n * DAY_MS).toISOString().slice(0, 10)", "new Date(t - tzo * 60_000).toISOString().slice(0, 10)", "const today = todayIn(now, zone) || now.slice(0, 10);", "const day = todayYmd && YMD.test(todayYmd) ? todayYmd : nowIso.slice(0, 10);", "String(d.next_step_at).slice(0, 10)"].every((l) => one(l) === 0));
ok('…and so is a moment a helper has already turned into the day there, but not one beside it', one('ddsDate.ymd(d.converted_at || d.updated_at).slice(0, 7)') === 0 && one('x.dayOf(Date.parse(i.paid_at)).slice(0, 7)') === 0 && one('f(ddsDate.ymd(a), b.paid_at.slice(0, 7))') === 1);
ok('a comment isn’t code', one('  // it was nowIso.slice(0, 10)') === 0 && one('const a = 1;   // not nowIso.slice(0, 10)') === 0 && one("const u = 'https://x.example'; const t = nowIso.slice(0, 10);") === 1);
ok('a new one is refused by its line, with what to write instead', /a\.ts works out 1 days .* may have 0: line 2 ".*nowIso\.slice\(0, 10\)".*studioDay/.test(clockWrong({ 'a.ts': 'x;\nconst today = nowIso.slice(0, 10);' }, {})[0] || '') && clockWrong({ 'a.ts': 'const today = nowIso.slice(0, 10);' }, { 'a.ts': [1, 'month'] }).length === 0);

// ═══ the ones that are right on London's day, and why ═══
const WHY = {
  month: 'the platform’s own counts and once-a-month jobs are kept by London’s month, for every studio alike',
  visits: 'visits are counted by London’s day in the database, so the days read back have to be the same ones',
  once: 'a key that only has to change from day to day; nobody reads it',
  wide: 'a read a day wider than it needs to be: a rule on the studio’s own day then judges each row',
  plain: 'a plain day or a plain month with no hour in it, so there is nothing to move',
  theirs: 'days Stripe, the host, Google or a domain company count in UTC themselves',
  shown: 'the page reads it again on its own day before showing it',
  itself: 'the helper that does this right, or its last resort',
  near: 'a made-up example, a “New” mark that goes away one day, or the technical line under a count of weeks: a few hours either way are nothing',
  listed: 'not right yet: a line of its own on the list',
};
const S = 'supabase/functions/presence/';
const KEEP = Object.fromEntries(Object.entries({
  [S + 'agency/portal_ask.ts']: [1, 'month'], [S + 'agency/site_numbers.ts']: [3, 'visits'], [S + 'agency/usage.ts']: [2, 'itself'],
  [S + 'coach/calendar.ts']: [1, 'plain'], [S + 'coach/rules.ts']: [6, 'plain'],   // engine.ts hands the rules the studio's own day
  [S + 'commerce/entitlement_sync.ts']: [1, 'once'], [S + 'commerce/example_data.ts']: [1, 'plain'],
  [S + 'commerce/lifecycle.ts']: [8, 'wide'], [S + 'commerce/studio_notes.ts']: [2, 'wide'], [S + 'commerce/retainer_change.ts']: [1, 'plain'], [S + 'commerce/retainers.ts']: [1, 'plain'],
  [S + 'evidence/engine.ts']: [1, 'visits'], [S + 'evidence/providers.ts']: [4, 'near'], [S + 'lib/ai_watch.ts']: [1, 'month'], [S + 'lib/care_month.ts']: [1, 'plain'], [S + 'lib/client_leaving.ts']: [2, 'plain'],
  [S + 'lib/email_month.ts']: [1, 'month'], [S + 'lib/estimates.ts']: [1, 'itself'], [S + 'lib/export_cover.ts']: [1, 'plain'],
  [S + 'lib/ga4.ts']: [1, 'theirs'], [S + 'lib/google_reviews.ts']: [1, 'listed'], [S + 'lib/gsc.ts']: [1, 'theirs'], [S + 'lib/handover_pack.ts']: [1, 'theirs'],
  [S + 'lib/health_center.ts']: [1, 'theirs'], [S + 'lib/health_memory.ts']: [1, 'plain'], [S + 'lib/holidays.ts']: [1, 'plain'], [S + 'lib/host_credits.ts']: [1, 'theirs'],
  [S + 'lib/money_home.ts']: [1, 'theirs'], [S + 'lib/notice.ts']: [1, 'once'], [S + 'lib/plan_pause.ts']: [1, 'once'], [S + 'lib/portal_ask.ts']: [1, 'wide'],
  [S + 'lib/portal_closing.ts']: [1, 'plain'], [S + 'lib/proposal_schedule.ts']: [1, 'plain'], [S + 'lib/rank_grid.ts']: [3, 'month'], [S + 'lib/reviews.ts']: [1, 'listed'],
  [S + 'lib/sales_ai.ts']: [3, 'itself'], [S + 'lib/stripe_ledger.ts']: [1, 'theirs'], [S + 'lib/studio_clock.ts']: [1, 'itself'], [S + 'lib/template_kit.ts']: [2, 'listed'],
  [S + 'lib/todo_templates.ts']: [1, 'plain'], [S + 'lib/usage_meters.ts']: [4, 'month'], [S + 'lib/visit_drop.ts']: [1, 'visits'],
  [S + 'lib/week_plan.ts']: [2, 'wide'], [S + 'ops/ai_checks.ts']: [1, 'month'], [S + 'ops/chore_cadence.ts']: [1, 'once'], [S + 'ops/hosting_watch.ts']: [1, 'theirs'],
  [S + 'ops/limits_watch.ts']: [1, 'month'], [S + 'ops/monthly_report.ts']: [1, 'visits'], [S + 'ops/own_domain.ts']: [1, 'once'], [S + 'ops/rank_grid_scans.ts']: [1, 'month'],
  [S + 'ops/traffic_spikes.ts']: [1, 'visits'], [S + 'routes/booking.ts']: [1, 'itself'], [S + 'routes/client_retainers.ts']: [1, 'once'], [S + 'routes/customer_ending.ts']: [1, 'plain'],
  [S + 'routes/dispute_proof.ts']: [2, 'theirs'], [S + 'routes/domain_shop.ts']: [2, 'theirs'], [S + 'routes/foundations.ts']: [2, 'theirs'], [S + 'routes/health_page.ts']: [1, 'visits'],
  [S + 'routes/invoice_changes.ts']: [1, 'plain'], [S + 'routes/projects.ts']: [1, 'plain'], [S + 'routes/prospects.ts']: [1, 'listed'], [S + 'routes/recurring_invoices.ts']: [1, 'wide'], [S + 'routes/sales.ts']: [1, 'shown'],
  [S + 'routes/system.ts']: [1, 'month'], [S + 'routes/visit_source.ts']: [1, 'visits'],
  // the pages
  'admin-growth.html': [1, 'plain'], 'people.js': [1, 'near'], 'pipeline.html': [1, 'listed'], 'presence-core.js': [1, 'plain'], 'presence-edit.js': [1, 'near'],
  'usage.html': [2, 'theirs'], 'week.html': [1, 'plain'], 'whats-new.js': [1, 'plain'],
  // on branches not merged yet on Dec 22 2026 (invoice tax and the portal's invoices; the drafts waiting for an OK)
  'crm.html': [1, 'listed'], [S + 'lib/invoice_billing.ts']: [1, 'listed'], [S + 'lib/drafts.ts']: [1, 'plain'], [S + 'routes/drafts.ts']: [1, 'wide'],
}));

const files = {};
const root = new URL('../../', import.meta.url);
const walk = (dir, at) => { for (const e of Deno.readDirSync(dir)) { if (e.isDirectory) walk(new URL(`${e.name}/`, dir), `${at}${e.name}/`); else if (e.name.endsWith('.ts')) files[at + e.name] = Deno.readTextFileSync(new URL(e.name, dir)); } };
walk(new URL('supabase/functions/', root), 'supabase/functions/');
const server = Object.keys(files).length;
for (const e of Deno.readDirSync(root)) if (e.isFile && /\.(?:html|js)$/.test(e.name)) files[e.name] = Deno.readTextFileSync(new URL(e.name, root));
ok('the server’s files and the pages are here to read', server > 300 && Object.keys(files).length - server > 60, `${server} and ${Object.keys(files).length - server}`);
ok('every reason on the list is one of those above', Object.values(KEEP).every(([n, why]) => n > 0 && WHY[why]), Object.entries(KEEP).find(([, [n, why]]) => !(n > 0 && WHY[why])));
const wrong = clockWrong(files, KEEP);
for (const w of wrong) ok(w, false);
ok('no file works out more days on London’s clock than it has a reason for', wrong.length === 0, `${wrong.length} files`);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
