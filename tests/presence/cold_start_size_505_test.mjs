// ── Builder item 505: the code the server loads at every wake, held to a figure ──────────
//   deno run --allow-read tests/presence/cold_start_size_505_test.mjs
// The Nov 29 review (file 15, finding 13): the presence function loaded 5.46 MB of code on every
// cold start, 10% more than a week before, 379 times a day; by Dec 6 it was 6.13 MB in 413 files.
// The sales, documents and reminders code now loads when first needed: index.ts asks for those
// routes through lazyRoutes, the studio's routes import the sales code where they call it, and
// the three small things the always-loaded routes needed from it have files of their own
// (lib/connect_intent.ts, lib/invoice_no.ts, lib/table_missing.ts). After it: 5.00 MB in 377 files.
//
// This suite walks index.ts's static imports the way the runtime does (an `import type` loads
// nothing; an `import()` waits until it runs) and fails when what loads at every wake grows past
// MAX_COLD_START_BYTES, or when one of the modules below is loaded at every wake again. Growing it
// is sometimes right: raise the figure in the same change, so the reason is in its review.
// Bytes are counted with line endings as LF, so a checkout's line endings don't change the figure.
// Dec 13: round seven's eight pull requests together load about 5.28 MB at every wake (Google speed score and reviews, the Inbox's held mail and email files, the owner's helpers, money in this week), so the figure went to 5.30 MB.
// Dec 13, round eight: the sites fixes (PR 699) add about 14 kB at every wake (the booking routes' checks and
// paging, the one Call rule, each photo at its real width, the page sender's photo upload and retry, words that
// end at a sentence): 5.314 MB beside the money fixes (PR 696), against main's 5.300. The figure is 5.33 MB.
// Dec 13, round nine: the sites fixes (PR 703) add about 28 kB at every wake (the publish check reading seeds line
// by line and naming cut sections, the map's draft read and its section rules, the form, SVG, link and banner
// checks, the forward window, the zone read): 5.338 MB against main's 5.310 (f02914d4). The map's drawing
// (lib/map_picture.ts, lib/place_map.ts, the icon writer) and the form check (lib/forms_contact.ts) load only
// when used. The figure is 5.35 MB.
// Dec 13, round nine: the money fixes (PR 704) grew the billing helpers by about 17 kB. The Inbox's money in this
// week was the only every-wake route that loaded them, so it now asks for lib/invoice_billing.ts and
// lib/money_returns.ts when it counts: about 5.334 MB against main's 5.338 (960c44fd). The figure stays 5.35 MB.
// Dec 13, round nine (tests-db-r9): merged with main at 73923f67, 5.336 MB loads at every wake in 387 files (main
// alone 5.334 MB in 385; the one live rule and the publish stops are two small files of their own, about 2 kB).
// The figure stays 5.35 MB, 14 kB over what loads, so the next growth has to say what grew here.
// Dec 13, round nine's last merge (tests-db-r9 with main at 81a34ecc): the sales fixes (PR 707) added about 16 kB
// at every wake, 11 kB of it lib/broadcast.ts, leaving main 415 bytes under 5.35 MB; with this branch's two small
// files the merged tree loads 5.352 MB in 387 files. The figure is 5.37 MB, 18 kB over. To bring it back down,
// look first at whether lib/broadcast.ts can load when first needed.
// Dec 19, round ten (people-r10, builders 783b to 784b): main loads 5.359 MB; the branch loads 5.372 MB in 387 files.
// What grew, about 13 kB at every wake: agency/auth.ts reads every membership once and picks the studio a tab asked
// for (studioWant, studioMember, the last-used order), lib/who_asks.ts gives a teammate their seat on the studio's
// home, index.ts checks x-dds-studio once, and _shared/auth.ts signs a teammate with no business in. The studio-home
// code itself (lib/studio_home.ts: the home on record, the studio-only frame, the team list) loads when first
// needed. The figure is 5.38 MB, 7.5 kB over what loads.
// Dec 19, round ten (home-r10): Home's list builder (agency/needs_you.ts, 66 kB with round ten's rows) loads when
// Home's list or a snooze is asked for; Sites and Health take three small date helpers from agency/needs_dates.ts.
// 5.32 MB against main's 5.36 (0b479c62).
// Dec 20, both in, rebased on main a979e4c0 (711, 713, 715 and 716 merged): 5.35 MB in 384 files, main 5.38 MB in 385. One
// figure, 711's 5.38 MB, 30 kB over what loads.
// Dec 20, builder item 529 (the footer's own line and links, the privacy page's own words and own page): lib/footer_words.ts
// (16 kB) loads when first used, by a save that has those words, the drawing and the publish check of a site with them,
// so a wake gains only the few lines that carry them, about 4.8 kB: 5.358 MB in 384 files against main 50eece2c's 5.353
// (with the file loaded at every wake it was 22.5 kB). The figure stays 5.38 MB.
// Dec 21, builder item 309 (a site with no domain of its own waits for Google) with round eleven's fixes on main: together they
// passed the figure by 1 kB (main f39b1fe7 5.379 MB, 309 adds 2 kB). lib/broadcast.ts (47 kB, and routes/email_infra.ts with it)
// loaded at every wake only for two text functions that lib/update_templates.ts borrows; they have a file of their own now
// (lib/update_words.ts). 5.314 MB in 382 files. The figure stays 5.38 MB.
// Dec 21, builder item 761: every route group loads the first time it is asked for, so a wake reads the router and the
// small helpers every call uses: 0.313 MB in 19 files, against 5.287 MB in 379 before (deaf3d84). The wake's figure is
// 0.33 MB. What the everyday routes load together, held to 5.38 MB until now, has a figure of its own: 5.283 MB today and
// about 5.31 MB with the four branches waiting to merge, so 5.33 MB.
const MAX_COLD_START_BYTES = 330_000;
const MAX_EVERYDAY_BYTES = 5_330_000;
const LOADED_WHEN_NEEDED = ['lib/broadcast.ts', 'lib/footer_words.ts', 'routes/assets.ts', 'routes/sales.ts', 'commerce/lifecycle.ts', 'lib/documents.ts', 'routes/estimates.ts', 'routes/client_delivery.ts', 'routes/recurring_invoices.ts', 'lib/client_reminders.ts', 'lib/invoice_billing.ts', 'lib/money_returns.ts', 'agency/needs_you.ts'];
// builder item 776: photo descriptions load when Files opens their screen or reads its health line
LOADED_WHEN_NEEDED.push('routes/photo_words.ts', 'lib/photo_words.ts', 'lib/photo_look.ts');

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

// Dec 21 evening (builders 850, 851 and 853): with PRs 731, 732 and 733 in, 5.379 MB loaded at every wake, 1.4 kB under
// the figure, and these three add 4.8 kB (whose day a section, an event or a line on Home's list goes by, and a post's
// links to the site's own pages). A client's Do next (agency/do_next.ts and lib/do_next.ts, 19 kB) loads when it is
// asked for now, as the monthly report already loaded it: 5.364 MB in 384 files, and 5.30 MB in 380 with the line above.
// The figure stays 5.38 MB.
LOADED_WHEN_NEEDED.push('agency/do_next.ts', 'lib/do_next.ts');
// Dec 22, builder item 761: the seven engines of the studio's bulk actions loaded with every studio page, though none needs one.
// They load when their action is asked for (bulk_engines_761_test.mjs takes each away in turn): the everyday routes are 4.96 MB
// in 357 files, 5.28 in 381 before. The figure stays 5.33 MB, for the branches waiting to merge.
const ENGINES = ['evidence', 'judgment', 'recommendation', 'moments', 'coach', 'reviewer', 'guardian'].map((e) => `${e}/engine.ts`);
LOADED_WHEN_NEEDED.push(...ENGINES);
// Dec 27, five sets joined: together they came 13 kB over the everyday routes' figure, none by itself. Three big files loaded
// there for one small name each: the uptime watch, 33 kB, for how many misses make a site down, which lib/site_live.ts has;
// the writing of the legal pages for the word of a message that didn't send (lib/not_sent.ts now); and an update's photos and
// buttons for how a photo's line reads (lib/update_words.ts). 5.275 MB in 380 files, 5.343 in 384 before. The figure stays 5.33 MB.
LOADED_WHEN_NEEDED.push('monitor/heartbeat.ts', 'lib/legal_pages.ts', 'lib/update_media.ts');

const FN = new URL('../../supabase/functions/', import.meta.url);
const ENTRY = new URL('presence/index.ts', FN);
const STATIC = /^\s*(?:import|export)\s+(type\s+)?([^;]*?)from\s+['"](\.[^'"]+)['"]/gm;
const BARE = /^\s*import\s+['"](\.[^'"]+)['"]/gm;
// `const { x } = await import('./x.ts')` on a line of the file's own runs as the file loads, so it counts as an import; behind a function it waits
// (a statement is a line of the file's own with the indented and closing lines under it: a list over several lines, an `if`, a `try`)
const atOnce = (src) => src.split(/\n(?=[^\s)\]}])/).filter((s) => !/^(?:\/|(?:export )?(?:type|interface|declare)\b)/.test(s))
  .flatMap((s) => [...s.replace(/^\s*(?:\/\/|\/?\*).*$/gm, '').split(/=>|\b(?:function|typeof|async|class)\b/, 1)[0].matchAll(/\bimport\(\s*['"](\.[^'"]+)['"]/g)].map((m) => m[1]));
const text = (u) => { try { return Deno.readTextFileSync(u); } catch { return null; } };
const bytes = (s) => new TextEncoder().encode(s.replace(/\r\n/g, '\n')).length;
const exists = (href) => { try { return Deno.statSync(new URL(href)).isFile; } catch { return false; } };

/** The files these entries load by themselves: each one and everything its static imports reach. */
function staticClosure(...entries) {
  const seen = new Map();   // href → bytes
  const stack = [...entries];
  while (stack.length) {
    const u = stack.pop();
    if (seen.has(u.href)) continue;
    const src = text(u);
    if (src === null) continue;
    seen.set(u.href, bytes(src));
    for (const m of src.matchAll(STATIC)) if (!m[1]) stack.push(new URL(m[3], u));
    for (const to of [...[...src.matchAll(BARE)].map((m) => m[1]), ...atOnce(src)]) stack.push(new URL(to, u));
  }
  return seen;
}

const closure = staticClosure(ENTRY);
const total = [...closure.values()].reduce((a, b) => a + b, 0);
const rel = (href) => href.slice(new URL('presence/', FN).href.length);
const biggest = [...closure].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([h, n]) => `${rel(h)} ${(n / 1000).toFixed(0)} kB`).join(', ');
console.log(`loaded at every wake: ${closure.size} files, ${(total / 1e6).toFixed(2)} MB (the figure is ${(MAX_COLD_START_BYTES / 1e6).toFixed(2)} MB)`);

// The route files a day's ordinary calls ask for: the ones that loaded at every wake before item 761
const EVERYDAY = ['agency/routes.ts', ...['analytics', 'blog', 'collect', 'commerce', 'commerce_scoped', 'commercial', 'content', 'crm', 'deleted_pages', 'email_log', 'identity', 'media', 'monitor',
  'page_locks', 'preview', 'preview_env', 'project_comms', 'project_delivery', 'projects', 'publish', 'publish_lock', 'room', 'search', 'service_edges', 'service_intake', 'site', 'visit_source', 'workspace'].map((r) => `routes/${r}.ts`)];
const presence = (m) => new URL(`presence/${m}`, FN);
const size = (map) => [...map.values()].reduce((a, b) => a + b, 0);
const everyday = staticClosure(ENTRY, presence('lib/gates.ts'), ...EVERYDAY.map(presence));
ok('the walk reads the function (guard against an empty walk)', everyday.size > 200 && closure.has(ENTRY.href) && EVERYDAY.every((m) => exists(presence(m).href)) && size(everyday) > 2_000_000, `${everyday.size} files`);
const loadsAtOnce = atOnce(["const { a } = await import('./a.ts');", "await import('./b.ts');", "export const c = (await import('./c.ts')).c;", "const [d, e] = await Promise.all([import('./d.ts'), import('./e.ts')]);",
  "const later = () => import('./no1.ts');", "const { x } = lazyRoutes(() => import('./no2.ts'));", "export async function f() { return await import('./no3.ts'); }", "  const { y } = await import('./no4.ts');", "type T = typeof import('./no5.ts');", "// await import('./no6.ts')", "export type U = import('./no7.ts').U;", "const { h } = lazyRoutes(\n  () => import('./no8.ts'));",
  "const [f, g] = await Promise.all([\n  import('./f.ts'),\n  import('./g.ts'),\n]);", "const { h2 } =\n  await import('./h.ts');", "if (here) {\n  // import('./no9.ts')\n  await import('./i.ts');\n}", "try {\n  await import('./j.ts');\n} catch { /* */ }"].join('\n')).join(' ');
ok('…and a file asked for on a line of its own, outside any function, counts as loaded with the file that asks', loadsAtOnce === 'abcdefghij'.split('').map((x) => `./${x}.ts`).join(' '), loadsAtOnce);
ok(`what loads at every wake stays under ${(MAX_COLD_START_BYTES / 1e6).toFixed(2)} MB`, total <= MAX_COLD_START_BYTES, `${(total / 1e6).toFixed(2)} MB in ${closure.size} files; biggest: ${biggest}`);
// item 761: no route file loads at the start, however small. The figure alone let three through (routes/identity.ts,
// routes/usable.ts and routes/knowledge.ts are 7 to 19 kB each, and it has 21 kB to spare), and one more is how it grew before
const routeFiles = (files) => [...files.keys()].map(rel).filter((m) => /(?:^|\/)routes(?:\/|\.ts$)/.test(m));
ok('no route file loads at the start: each is asked for with lazyRoutes', routeFiles(closure).length === 0, `loaded at every wake: ${routeFiles(closure).join(', ')}`);
// builder item 852 (Dec 21): the store of a site's own fonts too; a site that has some needs it, or someone managing them
LOADED_WHEN_NEEDED.push('lib/site_motion.ts', 'lib/site_ring.ts');   // builder items 940 and 981: read only for a site that has a motion, or colours of its own
for (const m of [...LOADED_WHEN_NEEDED, 'lib/own_fonts_store.ts', 'agency/kit_send.ts']) {
  const href = new URL(`presence/${m}`, FN).href;
  ok(`${m} loads when first needed, not at every wake`, exists(href) && !closure.has(href) && !everyday.has(href));
}
// the three small files the always-loaded routes use, and the old names still answering
const has = (m) => everyday.has(new URL(`presence/${m}`, FN).href);
ok('the Customers record and the page locks load the small files, not the sales code', has('lib/connect_intent.ts') && has('lib/invoice_no.ts') && has('lib/table_missing.ts') && has('routes/crm.ts') && has('routes/page_locks.ts'));
const { CONNECT_INTENT_TAG } = await import('../../supabase/functions/presence/lib/connect_intent.ts');
const sales = await import('../../supabase/functions/presence/routes/sales.ts');
const docs = await import('../../supabase/functions/presence/lib/documents.ts');
const est = await import('../../supabase/functions/presence/routes/estimates.ts');
const { invoiceNo } = await import('../../supabase/functions/presence/lib/invoice_no.ts');
const { tableMissing } = await import('../../supabase/functions/presence/lib/table_missing.ts');
ok('the moved names still answer where they were, the same', sales.CONNECT_INTENT_TAG === CONNECT_INTENT_TAG && CONNECT_INTENT_TAG === '[[connect-on-signup]]' && docs.invoiceNo === invoiceNo && invoiceNo(42) === '#0042' && invoiceNo(0) === '' && est.tableMissing === tableMissing && tableMissing({ status: 404 }) && !tableMissing({ status: 200, json: [] }));

// ── Builder item 761: each kind of call loads its own part, and no more ──────────────────
// The Dec 13 review (reports 08 and 22): the 5-minute alarm check took 4.2 s and began on a fresh server every time,
// which read all of the above and 2.2 MB more, 7.5 MB in 488 files, to make one database call; the 15-minute job read
// every chore's file, due or not. A figure for each, held here. Lower one when something is won; never raise one to fit.
// Measured on the real router with a pretend database, the files that really start: /status and the alarm check 7.46 MB
// to 0.63, the job with nothing hourly or daily due 7.53 to 2.15, with every chore due 7.57 to 4.14, a visit counted 5.26 to 0.35.
const call = (name, files, max) => { const n = size(files); console.log(`${name}: ${files.size} files, ${(n / 1e6).toFixed(2)} MB (the figure is ${(max / 1e6).toFixed(2)} MB)`); ok(`${name} loads under ${(max / 1e6).toFixed(2)} MB`, n <= max, `${(n / 1e6).toFixed(2)} MB`); };
call('the everyday routes together', everyday, MAX_EVERYDAY_BYTES);
// The review of Dec 21: four files that read the hosting, the plans' limits and GitHub loaded with routes/system.ts, so one
// that couldn't load stopped the alarm check, /status and the whole 15-minute job. Now the alarm check asks for three of
// them, each with a catch, and the fourth only when there is something to tell (start_up_761_test.mjs breaks them in turn).
const WATCHES = ['ops/limits_watch.ts', 'ops/outside_copies.ts', 'ops/outside_reads.ts', 'ops/hosting_watch.ts'];
const STRIPE = 'commerce/stripe.ts';   // Dec 22: 58 kB for the kind of key, which only Health's card says; the alarm check asks for it, /status doesn't
const gates = staticClosure(ENTRY, presence('lib/gates.ts')), status = staticClosure(ENTRY, presence('routes/system.ts')), alarm = staticClosure(ENTRY, presence('routes/system.ts'), ...[...WATCHES.slice(0, 3), STRIPE].map(presence));
call('/status, on a fresh server', status, 610_000);
call('the alarm check, on a fresh server', alarm, 640_000);
call('a signed-in call, before its own route', gates, 460_000);
for (const m of [...WATCHES, STRIPE]) ok(`${m} loads after routes/system.ts, so it can't stop it from loading`, exists(presence(m).href) && !status.has(presence(m).href));
ok('…and the three the alarm check asks for never bring the fourth', !alarm.has(presence(WATCHES[3]).href));
ok('no route file loads with a signed-in call\'s gates, and only its own with the alarm check', routeFiles(gates).length === 0 && routeFiles(alarm).join() === 'routes/system.ts', `with the gates: ${routeFiles(gates).join(', ') || 'none'}; with the alarm check: ${routeFiles(alarm).join(', ')}`);
for (const m of ['lib/render.ts', 'lib/site_blocks.ts', 'commerce/account.ts', 'lib/plan_pause.ts']) ok(`neither the alarm check nor /status loads ${m}`, exists(presence(m).href) && !alarm.has(presence(m).href));
// builder item 914: before the first publish the notes go by what is still missing, which takes the drawing code to count
for (const m of ['routes/moments.ts', 'routes/concierge.ts']) ok(`${m} loads the drawing code only to count what a site that never went live is missing`, exists(presence('moments/standing.ts').href) && staticClosure(presence(m)).has(presence('moments/standing.ts').href) && !staticClosure(presence(m)).has(presence('lib/render.ts').href));

// the 15-minute job: each chore's file is asked for when the chore's turn comes, never at the top of routes/system.ts
const SYS = text(presence('routes/system.ts'));
const late = new Map([...SYS.matchAll(/^const \{([^}]+)\} = lazyRoutes\(\(\) => import\('([^']+)'\)\);/gm)].flatMap((m) => m[1].split(',').map((n) => [n.trim(), new URL(m[2], presence('routes/system.ts'))])));
const steps = [...SYS.matchAll(/await step\('(\w+)', \(\) => (?:import\('([^']+)'\)|(\w+)\()/g)].map((m) => ({ name: m[1], fn: m[3], file: m[2] ? new URL(m[2], presence('routes/system.ts')) : late.get(m[3]) }));
const light = ['customer_trash'];   // two sweeps in one, both asked for late
const { CHORE_CADENCE } = await import('../../supabase/functions/presence/ops/chore_cadence.ts');
ok('every chore of the job is read here (guard against an empty list)', steps.length >= 50 && Object.keys(CHORE_CADENCE).every((n) => steps.some((s) => s.name === n)), `${steps.length} chores`);
ok('each chore loads when its turn comes', steps.every((s) => s.file || light.includes(s.name)), steps.filter((s) => !s.file && !light.includes(s.name)).map((s) => s.name).join(', '));
const due = (cadences) => staticClosure(ENTRY, presence('routes/system.ts'), ...steps.filter((s) => s.file && cadences.includes(CHORE_CADENCE[s.name])).map((s) => s.file));
call('the 15-minute job, with only what runs every time and nothing to do', due(['tick']), 2_140_000);
ok('the emails about a domain load once one is looked at, not with every round', exists(presence('lib/domain_notify.ts').href) && !due(['tick']).has(presence('lib/domain_notify.ts').href));   // Dec 22: 19 kB
call('the 15-minute job, with every chore due', due(['tick', 'hour', 'day']), 3_100_000);
const SCAN = new URL('_shared/tools/ai_visibility/scan.ts', FN);
ok('…and the AI check\'s scan only once a client is due one', exists(SCAN.href) && !due(['tick', 'hour', 'day']).has(SCAN.href));
// Dec 26, builder item 978: hours that run past midnight added 5 kB to the booking engine, and the job had 2.5 left. It loaded
// the whole engine, 36 kB, for a price, a time in words and the reminders' rules; those are in lib/booking_words.ts now: 2.111 MB.
ok('…and never the booking engine, for a price, a time in words and the reminders\' rules (lib/booking_words.ts)', exists(presence('lib/booking.ts').href) && due(['tick']).has(presence('lib/booking_words.ts').href) && !due(['tick', 'hour', 'day']).has(presence('lib/booking.ts').href));
// Dec 27: the repeat invoices need routes/sales.ts, and it loaded the whole import of contacts with it, 62 kB with the rules for
// broken letters (sales item 420), for the one route that takes a row of a file. It asks for them there now: 3.86 MB, 3.92 before.
for (const m of ['routes/contacts_more.ts', 'lib/contact_merge.ts', 'lib/broken_letters.ts']) ok(`…nor, for its repeat invoices, the import of contacts (${m})`, exists(presence(m).href) && staticClosure(presence('routes/contacts_more.ts')).has(presence(m).href) && !due(['tick', 'hour', 'day']).has(presence(m).href));
// Dec 22, builder item 984: once the seven engines and that scan loaded late, 36 of their files, 471 kB, were in no figure
// above and could grow unseen. What they load over the everyday routes has a figure of its own: 0.51 MB in 42 files today,
// 0.52 with the branches waiting to merge.
call('the seven engines and the AI scan, over the everyday routes', new Map([...staticClosure(...ENGINES.map(presence), SCAN)].filter(([h]) => !everyday.has(h))), 530_000);
ok('the job with nothing to do doesn\'t load all a deal\'s activity for its four kinds (crm/deal_kinds.ts)', exists(presence('crm/deal_activity.ts').href) && !due(['tick']).has(presence('crm/deal_activity.ts').href));
ok('…nor, with every chore due, all a template\'s set-up for the words of what waits (lib/setup_waiting.ts)', exists(presence('lib/kit_setup.ts').href) && !due(['tick', 'hour', 'day']).has(presence('lib/kit_setup.ts').href));
// Dec 26, five sets joined: builder item 1010's clean-up asks who names a file before it goes, 4 kB more, and the job had 2.5 kB
// left. It loaded all of the media library, 70 kB with what that loads, for the store's name and what a photo is; those have a
// file of their own now, and an email's photo asks for the library when somebody opens it.
ok('…nor, with nothing to do, the media library for the store\'s name and what a photo is (lib/media_facts.ts)', exists(presence('lib/media.ts').href) && !due(['tick']).has(presence('lib/media.ts').href));
// The same day: with the small-faults set joined, the job with every chore due came 6 kB over its figure. It loaded the drawing
// of a document as a PDF, 30 kB, with the sales routes; those ask for it at the moment a PDF is made.
ok('…nor, with every chore due, the drawing of a document as a PDF (lib/doc_pdf.ts)', exists(presence('lib/doc_pdf.ts').href) && !due(['tick', 'hour', 'day']).has(presence('lib/doc_pdf.ts').href));
// Dec 27: the job with every chore due had 50 kB left on main, and the five sets above take 42 of them. The monthly invoice's file
// loaded all of the sales code, 1.05 MB with routes/estimates.ts, on every round. A date that has come asks for it now, or a press
// (recurring_sales_late_505_test.mjs takes it away): 2.99 MB with today's main, and the figure goes from 4.05 to 3.10. What
// such a round loads over the job has a figure of its own, so it can't grow unseen (item 984): 1.01 MB today.
const wholeJob = due(['tick', 'hour', 'day']);
ok('…nor, with every chore due and no invoice to send, the sales code (routes/sales.ts)', ['routes/sales.ts', 'routes/estimates.ts', 'lib/documents.ts'].every((m) => exists(presence(m).href) && !wholeJob.has(presence(m).href)));
call('the sales code, on a round with a monthly invoice to send', new Map([...staticClosure(presence('routes/sales.ts'))].filter(([h]) => !wholeJob.has(h))), 1_080_000);

// ── Builder item 761: a list one file keeps and another fills as it loads ────────────────
// industry/compose.ts puts the kinds of business on industry/registry.ts's list as it loads. While every file loaded at
// the start, whoever read that list found it full. Now any file asked for late can be a fresh server's first, so one that
// reaches such a list must reach the file that fills it too; routes/marketplace.ts didn't, and answered wrongly until
// some other call had loaded it (fresh_server_761_test.mjs asks it). A new pair needs no entry here, it is found by
// reading what runs as a file loads, by itself, in a loop or for a const: a change to a list from another file, or a call
// to another file's function that changes something its own file keeps.
const CHANGE = String.raw`(?:\.(?:set|add|push|unshift|splice|delete|clear)\(|(?:\.\w+|\[[^\]]+\])? ?(?:=(?![=>])|\+=|\?\?=|\|\|=)|\+\+)`;
// a statement at the left margin, down to the next one; not a declaration, and not serve(async …), whose part runs later
const RUNS = /^(?!(?:import|export|const|let|var|function|async|type|interface|class|declare|enum|abstract|\w+\(async)\b)[\w$[({].*(?:\n(?![\w$[({/]).*)*/gm;
/** Every [the file that fills, the file that keeps, the list], from what each of `files` does as it loads. */
function filledAtLoad(files, read) {
  const found = new Map();
  for (const u of files) {
    const src = read(u) || '', from = new Map();   // the names this file has from others: [the name there, the file]
    for (const m of src.matchAll(/^\s*import\s+\{([^}]*)\}\s*from\s+['"](\.[^'"]+)['"]/gm)) for (const n of m[1].split(',')) { const [name, as] = n.trim().split(/\s+as\s+/); if (name && !/^type\s/.test(name)) from.set(as || name, [name, new URL(m[2], u)]); }
    const fills = (home, list) => found.set(`${u.href} ${home.href} ${list}`, [u.href, home.href, list]);
    const called = (name) => {
      const [fn, home] = from.get(name) || []; if (!fn) return;
      const there = read(home) || '', at = there.search(new RegExp(`^(?:export )?(?:async )?(?:function|const) ${fn}\\b`, 'm')); if (at < 0) return;
      const body = there.slice(at).split(/\n(?=[^\s)}])/, 1)[0];   // to the next line at the margin
      for (const k of there.matchAll(/^(?:export )?(?:const|let|var) (\w+)/gm)) if (k[1] !== fn && new RegExp(`(?<![\\w.])${k[1]}${CHANGE}`).test(body)) fills(home, k[1]);
    };
    for (const m of src.matchAll(/^(?:export )?(?:const|let|var) [^=\n]+= ?(?:await )?(\w+)\(/gm)) called(m[1]);
    for (const [run] of src.matchAll(RUNS)) {
      for (const m of run.matchAll(/(?<![\w.])\w+(?=[()])/g)) called(m[0]);
      for (const m of run.matchAll(new RegExp(`(?<![\\w.])(\\w+)${CHANGE}`, 'g'))) if (from.has(m[1])) fills(from.get(m[1])[1], from.get(m[1])[0]);
    }
  }
  return [...found.values()];
}
const made = {
  'list.ts': 'const LIST = new Map();\nexport const NAMES = [];\nexport function put(x: X): void { if (LIST.has(x.key)) return; LIST.set(x.key, x); }\nexport function plain(\n  x,\n) {\n  const out = [];\n  out.push(x, LIST.size);\n  return out;\n}\n',
  'alone.ts': "import { put } from './list.ts';\nput({ key: 'one' });\n",
  'const.ts': "import { put as add } from './list.ts';\nexport const two = add({ key: 'two' });\n",
  'loop.ts': "import { put } from './list.ts';\nfor (const key of ['a', 'b']) {\n  put({ key });\n}\n",
  'each.ts': "import { put } from './list.ts';\nconst ALL = [{ key: 'c' }];\nALL.forEach(put);\n",
  'straight.ts': "import { NAMES } from './list.ts';\nNAMES.push('three');\n",
  'not.ts': "import { NAMES, plain, put } from './list.ts';\nexport const four = plain(4);\nexport function later() {\n  put({ key: 'later' });\n  NAMES.push('later');\n}\nserve(async (req) => {\n  put(req);\n});\n",
};
const seen = filledAtLoad(Object.keys(made).map((f) => new URL(`file:///a/${f}`)), (u) => made[u.pathname.slice(3)]).map(([a, b, list]) => `${a.slice(10)} fills ${list} of ${b.slice(10)}`);
ok('a file that fills another\'s list as it loads is seen each way it can be written, and one that only might later isn\'t', seen.join('; ') === [...['alone', 'const', 'loop', 'each'].map((f) => `${f}.ts fills LIST of list.ts`), 'straight.ts fills NAMES of list.ts'].join('; '), seen.join('; '));

const everyFile = [], loadedBy = new Map(), askedLate = new Set();   // who loads whom by itself, each file read once
(function gather(dir) { for (const e of Deno.readDirSync(dir)) { if (e.isDirectory) gather(new URL(`${e.name}/`, dir)); else if (e.name.endsWith('.ts')) everyFile.push(new URL(e.name, dir)); } })(FN);
const source = new Map(everyFile.map((u) => [u.href, text(u) || '']));
for (const u of everyFile) {
  const src = source.get(u.href), loads = [...[...src.matchAll(STATIC)].filter((m) => !m[1]).map((m) => m[3]), ...[...src.matchAll(BARE)].map((m) => m[1]), ...atOnce(src)];
  for (const to of loads) { const h = new URL(to, u).href; loadedBy.set(h, [...(loadedBy.get(h) || []), u.href]); }
  for (const m of src.matchAll(/import\(\s*['"](\.[^'"]+)['"]\s*\)/g)) { const h = new URL(m[1], u).href; if (source.has(h)) askedLate.add(h); }
}
/** Every file that has `href` loaded once it is: its importers, theirs, and so on. */
const loaders = (href) => { const all = new Set([href]), stack = [href]; while (stack.length) for (const by of loadedBy.get(stack.pop()) || []) if (!all.has(by)) { all.add(by); stack.push(by); } return all; };
const filled = filledAtLoad(everyFile, (u) => source.get(u.href)), name = (h) => h.slice(FN.href.length).replace(/^presence\//, '');
console.log(`lists another file fills as it loads: ${filled.map(([a, b, list]) => `${name(a)} fills ${list} of ${name(b)}`).join('; ')}`);
ok('the one there is today is found (guard against finding none)', everyFile.length > 600 && filled.some(([a, b]) => name(a) === 'industry/compose.ts' && name(b) === 'industry/registry.ts'), `${everyFile.length} files`);
const unfilled = filled.flatMap(([filler, home, list]) => { const full = loaders(filler), reads = loaders(home); return closure.has(filler) ? [] : [...askedLate].filter((h) => reads.has(h) && !full.has(h)).map((h) => `${name(h)} reaches ${list} and never loads ${name(filler)}`); });
ok('every file asked for late that reaches such a list loads the file that fills it', askedLate.size > 200 && unfilled.length === 0, unfilled.join('; ') || `${askedLate.size} files`);

const passed = results.filter(Boolean).length;
console.log(`\n════ COLD START SIZE, ITEM 505: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
