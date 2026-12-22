// ── The other ways a day is cut on London's clock (builder item 735) ─────────
//   deno run --allow-read --allow-env tests/presence/london_clock_shapes_test.mjs
// The server's own day is London's, and so is the day written at the front of a moment's text. From 4 PM in Burbank (5 in
// summer) it is already tomorrow there. london_clock_test.mjs refuses the plain way of getting it wrong, a day cut straight
// from now or from a moment. The last places put right, on Dec 22 2026, were written in seven other ways, and this reads every
// server file and every page and refuses a new one of each:
//   front   a helper that reads the front of a text, handed a moment    dayOf(proposal.expires_at)
//   iso     a moment's text cut at its day, on the server               month.endIso.slice(0, 10)
//   words   a moment put in words with no time zone, on the server      new Date(x).toDateString()
//   utc     …or in London's by name, unless the line makes a plain day  new Date(x).toLocaleDateString('en-US', { …, timeZone: 'UTC' })
//   now     this year, month or day from the server's own clock         now.getUTCMonth()
//   start   where a day or a month starts, by a sum or by hand          Math.floor(ms / DAY) * DAY, `${month}-01T00:00:00Z`
//   limit   a day's limit that doesn't say whose day it counts          rateAllow(bucket, 3, 86_400)
//
// What to write instead:
//   the day of a moment        todayIn(moment, zone), lib/special_dates.ts · on a page ddsDate.ymd(moment) or ddsDate.short(moment)
//   a moment in words          toLocaleDateString('en-US', { …, timeZone: zone }) · lib/documents.ts dayLabel(moment, zone)
//   this month, and its ends   agency/usage.ts usageMonth(null, now, zone) · ops/monthly_report.ts monthWindow(month, zone)
//   a day's start or its end   lib/zoned_time.ts wallToUtc · lib/content_window.ts dayEndIn(day, zone)
//   a day's limit              rateAllow(bucket, 3, 86_400, site.id): it then turns at midnight where that site is
//   the zone                   lib/studio_clock.ts studioZone(siteId), which throws when it can't be read
// Where London's day is the right one, put the file on the list below with the reason.
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };

// a moment by its name: every column ending in _at but next_step_at (a plain date), and three that don't
const MOMENT = String.raw`(?![\w$.?!\[\]]*next_step_at)[\w$.?!\[\]]*(?:_at|[a-z]At|current_period_(?:start|end)|due_by)\b`;
const SHAPES = {
  iso: /\b(?!(?:[\w$]+\??\.)*nowIso\b)(?:[\w$]+\??\.)*(?:[\w$]*[a-z]Iso|iso)\)?\.(?:slice|substring)\(0, ?(?:10|7|4)\)/g,   // nowIso is london_clock_test.mjs's
  words: /\.toDateString\(\)|\.toLocale(?:Date|Time)String\((?![^\n]{0,260}?timeZone)|\.toLocaleString\((?![^\n]{0,260}?timeZone)(?=[^\n]{0,200}?(?:month|weekday|day|hour|dateStyle|timeStyle):)|new Intl\.DateTimeFormat\((?![^\n]{0,260}?timeZone)/g,
  utc: /(?<!(?:Date\.UTC\(|T(?:12|00):00:00Z)[^\n]*)timeZone: ?'UTC'/g,
  now: /(?:\bnow|new Date\((?:now(?:Iso|Ms)?|Date\.now\(\))?\))\.getUTC(?:FullYear|Month|Date|Day)\(\)/g,
  start: /Math\.(?:floor|trunc)\((?!utcToWall\()[^;\n]{1,80}?\/ ?(?:DAY(?:_MS|MS)?|86_?400_?000|864e5)\) ?\* ?(?:DAY|86)|setUTCHours\(0|\}-01T00:00:00/g,
  limit: /\brate(?:Allow|Check)\([^\n]{1,120}?, ?86_?400\)/g,
};
/** The helpers on one line of a file that read a day off the front of whatever text they are given, by name. One that
 *  knows of a zone, or reads the text as a moment, isn't one of them. Pure. */
export function frontReaders(src) {
  const out = new Set();
  for (const line of src.split('\n')) {
    for (const m of line.matchAll(/(?:\b(?:const|let|var) (\w+) ?= ?(?:async )?\(?|\bfunction (\w+)\()/g)) {
      const body = line.slice(m.index + m[0].length, m.index + m[0].length + 300);
      if (/\.slice\(0, ?10\)|\/\^\(?\(?\\d\{4\}/.test(body) && /=>|\)[^=;]{0,60}\{/.test(body.slice(0, 120)) && !/todayIn\(|dayIn\(|dayWords\(|localClock\(|timeZone|tzo?\b|Date\.parse\(|new Date\((?:v|s|x|iso)\)/.test(body)) out.add(m[1] || m[2]);
    }
  }
  return out;
}
const code = (line) => { if (/^\s*(?:\/\/|\*|\/\*)/.test(line)) return ''; const c = line.search(/(?:^|[\s;}])\/\/ /); return c < 0 ? line : line.slice(0, c + 1); };
/** Every cut of these shapes in one file: { shape: [[line, the text around it]] }. `borrowed` are front-reading helpers it
 *  imports. A page's words are the reader's own day, so only `front` is looked for there. Pure. */
export function shapesIn(src, { page = false, borrowed = [] } = {}) {
  const out = { front: [], iso: [], words: [], utc: [], now: [], start: [], limit: [] };
  const names = [...new Set([...frontReaders(src), ...borrowed])];
  const calls = names.length ? new RegExp(String.raw`(?<![\w.$])(?:${names.join('|')})\((?:String\()?${MOMENT}`, 'g') : null;
  src.split('\n').forEach((raw, i) => {
    const line = code(raw);
    if (!line) return;
    const add = (k, m) => out[k].push([i + 1, line.slice(Math.max(0, m.index - 40), m.index + m[0].length + 20).trim()]);
    if (calls) for (const m of line.matchAll(calls)) add('front', m);
    if (!page) for (const [k, re] of Object.entries(SHAPES)) for (const m of line.matchAll(re)) add(k, m);
  });
  return out;
}
/** What is wrong with these files against the list, a line each. Pure. */
export function shapesWrong(files, keep) {
  const out = [], readers = {};
  for (const [name, src] of Object.entries(files)) readers[name] = frontReaders(src);
  for (const [name, src] of Object.entries(files)) {
    const borrowed = [];
    for (const m of src.matchAll(/^import \{([^}]*)\} from '(\.[^']+)'/gm)) {
      const from = new URL(m[2], `file:///${name}`).pathname.slice(1);
      for (const part of m[1].split(',')) { const [was, as] = part.trim().split(/ as /); if (readers[from]?.has(was)) borrowed.push(as || was); }
    }
    for (const [shape, got] of Object.entries(shapesIn(src, { page: !name.endsWith('.ts'), borrowed }))) {
      const may = keep[shape]?.[name]?.[0] || 0;
      if (got.length > may) out.push(`${name} has ${got.length} of the shape "${shape}" and may have ${may}: ${got.map(([n, t]) => `line ${n} "${t}"`).join('; ')}. The top of london_clock_shapes_test.mjs says what to write instead. Where London's day is right, say why there.`);
    }
  }
  return out;
}

// ═══ the check itself: the lines it was made for, as they were written on Dec 21 ═══
const one = (l, k, o) => shapesIn(l, o)[k].length;
const DAYOF = "const dayOf = (v: unknown): string => { const m = /^(\\d{4}-\\d{2}-\\d{2})/.exec(str(v)); return m ? m[1] : ''; };\n";
ok('a day read off the front of a moment, by a helper in the file', one(`${DAYOF}    const exp = dayOf(sent.expires_at);`, 'front') === 1
  && one("const day=(v)=>invDueLabel(String(v||'').slice(0,10));\n h='Ends '+day(r.current_period_end)", 'front', { page: true }) === 1);
ok('…or by one it borrows', shapesWrong({ 'a/x.ts': `export ${DAYOF}`, 'b/y.ts': "import { dayOf as front } from '../a/x.ts';\nconst d = front(e.expires_at)!;" }, {}).length === 1);
ok('…but not off a plain day, a moment handed a zone, or by a helper that reads the moment', one(`${DAYOF}const d = dayOf(i.due_date), n = dayOf(d.next_step_at);`, 'front') === 0
  && one("const niceDay=(s,tz)=>{const v=String(s||''),t=/^\\d{4}-\\d{2}-\\d{2}[T ]/.test(v)?new Date(v):null;}\nniceDay(p.decided_at,tz)", 'front', { page: true }) === 0
  && one("const localDay=(iso)=>{const t=Date.parse(iso||'');return isFinite(t)?ymd(t):String(iso||'').slice(0,10);};\nlocalDay(i.paid_at)", 'front', { page: true }) === 0);
ok('a day cut from a moment that is named one; not from now, which the other test has', one('day=lt.${win.endIso.slice(0, 10)}', 'iso') === 1 && one('String(iso).slice(0, 7)', 'iso') === 1 && one('const month = i.nowIso.slice(0, 7);', 'iso') === 0 && one('isolate.slice(0, 10)', 'iso') === 0);
ok('a moment in words with no zone, on the server; not with one, not a number, not on a page', one('(on or after ${new Date(reqd.scheduled_for).toDateString()})', 'words') === 1 && one("new Date(x).toLocaleDateString('en-US', { month: 'long' })", 'words') === 1 && one("new Date(x).toLocaleString('en-US', { dateStyle: 'medium' })", 'words') === 1
  && one("new Date(x).toLocaleDateString('en-US', { month: 'long', timeZone: tz })", 'words') === 0 && one("(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })", 'words') === 0 && one("new Date(x).toLocaleDateString('en-US', { month: 'long' })", 'words', { page: true }) === 0);
ok('a moment in words on London’s clock by name; not a plain day made on that line', one("return new Date(renewalIso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });", 'utc') === 1
  && one("return new Date(ymd + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });", 'utc') === 0 && one("new Date(Date.UTC(y, m, 1)).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' })", 'utc') === 0 && one("{ month: 'short', timeZone: bare ? 'UTC' : zone }", 'utc') === 0);
ok('this month from the server’s own clock; not from a day already worked out', one('const m = now.getUTCMonth();', 'now') === 1 && one('const y = new Date().getUTCFullYear();', 'now') === 1 && one('const y = wall.getUTCFullYear();', 'now') === 0);
ok('the start of a day by a sum, or of a month by hand', one('const from = Math.floor(nowMs / DAY_MS) * DAY_MS;', 'start') === 1 && one('d.setUTCHours(0, 0, 0, 0);', 'start') === 1 && one('`scanned_at=gte.${month}-01T00:00:00Z`', 'start') === 1
  && one('wallToUtc(Math.floor(utcToWall(nowMs, tz) / DAY_MS) * DAY_MS, tz)', 'start') === 0);   // on the clock there: the right way
ok('a day’s limit with no site; not one that names it, nor an hour’s', one('if (!(await rateAllow(`find:${site.id}`, 25, 86_400)))', 'limit') === 1 && one('rateAllow(`find:${site.id}`, 25, 86_400, site.id)', 'limit') === 0 && one('rateAllow(`find:${ip}`, 10, 3600)', 'limit') === 0);
ok('a comment isn’t code', one('  // it was Math.floor(ms / DAY) * DAY', 'start') === 0 && one('const a = 1;   // not now.getUTCMonth()', 'now') === 0);
ok('a new one is refused by its line; one on the list isn’t', /x\.ts has 1 of the shape "now" and may have 0: line 2 "const m = now\.getUTCMonth\(\)/.test(shapesWrong({ 'x.ts': 'y;\nconst m = now.getUTCMonth();' }, {})[0] || '') && shapesWrong({ 'x.ts': 'const m = now.getUTCMonth();' }, { now: { 'x.ts': [1, 'platform'] } }).length === 0);

// ═══ the ones that are right, or left, and why ═══
const WHY = {
  itself: 'the helper that does this right, or its last resort',
  plain: 'a plain day, a plain month or a clock already read where the business is',
  theirs: 'days or months Google, a host or a domain company count themselves, or a deadline kept to the second',
  key: 'a name something is kept under so it isn’t made twice: nobody reads it as a day',
  yesno: 'only whether there is one, or how many days ago to the nearest few hours',
  noon: 'only payments recorded by hand, which are kept at noon of the day that was picked (lib/invoice_billing.ts paidAtOf)',
  platform: 'the platform’s own day or month, the same for every studio, kept that way in the database (review F520 for the replies)',
  visits: 'visits and searches are counted by London’s day in the database, so the months read back have to be the same ones',
  quiet: 'a limit whose answer never says today or tomorrow',
  year: 'a year, wrong for the last evening of December only',
  operator: 'a note only the platform’s own operator makes and reads',
  unseen: 'an answer no page shows: the page words the hour itself',
  another: 'put right on a branch that wasn’t in yet on Dec 22 2026 (claude/small-faults-868 or claude/after-537-dec-22): take the line out when it is',
};
const P = 'supabase/functions/presence/';
const KEEP = {
  front: {
    [P + 'lib/follow_ups.ts']: [1, 'itself'], [P + 'lib/next_step.ts']: [1, 'yesno'], [P + 'lib/week_plan.ts']: [2, 'yesno'],
    [P + 'commerce/lifecycle.ts']: [2, 'another'], [P + 'lib/person_copy.ts']: [1, 'another'], [P + 'lib/handover_pack.ts']: [5, 'another'], 'pipeline.html': [1, 'another'],
    'recently-deleted.html': [1, 'another'], 'invoices.html': [1, 'noon'],
  },
  iso: {
    [P + 'commerce/lifecycle.ts']: [3, 'plain'], [P + 'lib/client_leaving.ts']: [1, 'itself'], [P + 'crm/activity.ts']: [1, 'plain'], [P + 'lib/commercial.ts']: [1, 'key'], [P + 'routes/change_log.ts']: [1, 'itself'],
    [P + 'coach/calendar.ts']: [1, 'another'], [P + 'coach/rules.ts']: [1, 'another'], [P + 'lib/health_memory.ts']: [2, 'another'], [P + 'lib/person_copy.ts']: [1, 'another'], [P + 'lib/website_timeline.ts']: [1, 'another'],
  },
  words: { [P + 'lib/zoned_time.ts']: [1, 'itself'], [P + 'routes/foundations.ts']: [1, 'theirs'], [P + 'routes/commercial.ts']: [1, 'unseen'], [P + 'routes/admin.ts']: [1, 'operator'], 'supabase/functions/_shared/tools/pdf.ts': [1, 'another'] },
  utc: {
    [P + 'commerce/retainer_change.ts']: [1, 'plain'], [P + 'commerce/retainers.ts']: [1, 'plain'], [P + 'lib/care_month.ts']: [1, 'plain'], [P + 'lib/client_leaving.ts']: [2, 'plain'], [P + 'lib/health_memory.ts']: [1, 'plain'], [P + 'lib/portal_closing.ts']: [1, 'plain'],
    [P + 'lib/record_search.ts']: [1, 'plain'], [P + 'lib/sales_ai.ts']: [2, 'plain'], [P + 'agency/site_numbers.ts']: [1, 'visits'], [P + 'lib/visit_drop.ts']: [1, 'visits'], [P + 'lib/usage_meters.ts']: [1, 'platform'],
    [P + 'lib/health_center.ts']: [1, 'theirs'], [P + 'lib/host_credits.ts']: [1, 'theirs'], [P + 'ops/hosting_watch.ts']: [1, 'theirs'], [P + 'ops/own_domain.ts']: [1, 'theirs'], [P + 'routes/domain_shop.ts']: [1, 'theirs'], [P + 'routes/foundations.ts']: [1, 'theirs'],
    [P + 'lib/commercial.ts']: [1, 'another'], [P + 'lib/old_addresses.ts']: [1, 'another'], [P + 'lib/publish_lock.ts']: [1, 'another'], [P + 'lib/report_pdf.ts']: [1, 'another'], [P + 'lib/site_trash.ts']: [1, 'another'],
  },
  now: {
    [P + 'commerce/charge_returns.ts']: [1, 'itself'], [P + 'agency/usage.ts']: [2, 'itself'], [P + 'commerce/capacity.ts']: [2, 'platform'], [P + 'agency/site_numbers.ts']: [2, 'visits'], [P + 'lib/visit_drop.ts']: [2, 'visits'],
    [P + 'lib/gsc.ts']: [4, 'theirs'], [P + 'ops/retention.ts']: [2, 'platform'], [P + 'writer/guard.ts']: [1, 'year'], [P + 'lib/coming_soon.ts']: [1, 'year'],
  },
  start: {
    [P + 'lib/busy_calendar.ts']: [2, 'plain'], [P + 'analytics/compose.ts']: [1, 'itself'], [P + 'routes/analytics.ts']: [1, 'theirs'], [P + 'lib/auto_reply.ts']: [1, 'platform'],
    [P + 'lib/usage_meters.ts']: [1, 'platform'], 'supabase/functions/_shared/tools/guard.ts': [1, 'platform'], 'supabase/functions/clever-api/index.ts': [1, 'platform'],
  },
  limit: {
    [P + 'ops/scheduler.ts']: [1, 'quiet'], [P + 'routes/visibility.ts']: [1, 'quiet'], [P + 'routes/assets.ts']: [1, 'quiet'], [P + 'routes/proposal_answers.ts']: [1, 'quiet'], [P + 'routes/reviews.ts']: [2, 'quiet'],
    [P + 'routes/project_survey.ts']: [1, 'quiet'],
  },
};

// Lines that branches still waiting on Dec 22 2026 bring with them. When one is in, move its count up into the list.
const COMING = {
  words: { [P + 'routes/schedule.ts']: [1, 'unseen'] },        // claude/after-537-dec-22 moves commercial.ts's line into it
  now: { [P + 'ops/retention.ts']: [2, 'platform'] },          // claude/server-leftovers-dec-22: a clean-up by whole months
  front: { [P + 'lib/next_step.ts']: [1, 'yesno'],             // claude/next-step-truths-dec-22: a later part is asked for so many days after it was made
    [P + 'lib/person_copy.ts']: [3, 'another'] },              // claude/people-and-prospects-dec-21: a prospect's dates, right once claude/small-faults-868 is in too
};
const ALLOWED = Object.fromEntries(Object.entries(KEEP).map(([shape, l]) => {
  const all = { ...l };
  for (const [name, [n, why]] of Object.entries(COMING[shape] || {})) all[name] = [(l[name]?.[0] || 0) + n, why];
  return [shape, all];
}));

const files = {};
const root = new URL('../../', import.meta.url);
const walk = (dir, at) => { for (const e of Deno.readDirSync(dir)) { if (e.isDirectory) walk(new URL(`${e.name}/`, dir), `${at}${e.name}/`); else if (e.name.endsWith('.ts')) files[at + e.name] = Deno.readTextFileSync(new URL(e.name, dir)); } };
walk(new URL('supabase/functions/', root), 'supabase/functions/');
const server = Object.keys(files).length;
for (const e of Deno.readDirSync(root)) if (e.isFile && /\.(?:html|js)$/.test(e.name)) files[e.name] = Deno.readTextFileSync(new URL(e.name, root));
ok('the server’s files and the pages are here to read', server > 300 && Object.keys(files).length - server > 60, `${server} and ${Object.keys(files).length - server}`);
const listed = Object.entries(KEEP).flatMap(([shape, l]) => Object.entries(l).map(([name, [n, why]]) => ({ shape, name, n, why })));
const odd = listed.find((x) => !(x.n > 0 && WHY[x.why] && files[x.name] !== undefined));
ok('every line on the list has a file and one of the reasons above', !odd, JSON.stringify(odd));
const wrong = shapesWrong(files, ALLOWED);
for (const w of wrong) ok(w, false);
ok('no file cuts more days on London’s clock in these ways than it has a reason for', wrong.length === 0, `${wrong.length} files`);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
