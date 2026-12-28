# Studio OS run sheet

The one page for running Studio OS: how a release goes out, how to undo one, how a database change goes in, how the pages go live, what to do when something is down, how to change a secret, and how the data is backed up and brought back. Written Nov 22 2026 (builder items 400, 415 to 420 and 422). If another page disagrees with this one, this one is right. The older pages it replaces are in `docs/archive/`: `DISASTER-RECOVERY.md`, `INCIDENT-RUNBOOK.md`, `DEPLOYMENT-AND-OPERATIONS.md`, `SECRETS-INVENTORY.md` and `ENVIRONMENTS.md`.

## Where things are

- **Pages** (the app, the client portal, the free tools): Netlify, site `studio-os-dds`, at app.davisdigitalstudio.com and tools.davisdigitalstudio.com. Built from this repository by `scripts/build-public.sh`; every build writes the commit it came from into `/version.json`.
- **The server**: the Supabase function `presence` (plus `clever-api`, `stripe-webhook` and the five Free Tools functions) on the production project `davis-digital-studio` (qksstlqzbhesadrrofgn, Oregon).
- **The database and the uploaded files**: the same production project.
- **Published client sites**: Netlify, one site each. They don't read the database when a visitor comes, so they stay up when Supabase is down; their forms and bookings don't.
- **Scheduled jobs** on production (Integrations, Cron; `supabase/ops/schedule-presence-cron.sql` is their source): `presence-cycle` every 15 minutes (the 15-minute job), no keep-awake job (builder item 404's every-minute ping was switched off Nov 30 2026 by migration 0339, item 498: it kept nothing warm), and the daily Search Console and GA4 syncs.
- **The staging project** `studio-os-staging` (wjlpursnwbmlcdwbeowv, Ohio): runs only the 5-minute watchdog. Nothing deploys to it.

## Release

Release in batches: **at most two releases a day**, late morning and evening Pacific, never one per merge. Each release costs the same 15 hosting credits as a client's publish (builder item 565: six releases in nine hours on Nov 29 and 30 used 90 credits, against 60 for four client publishes in a whole day). Each release carries everything merged before it, and its summary lists those commits.

**One urgent fix may go alone, as a third release that day,** only for a fault people meet now: a page or form that's broken for clients or their customers, money (a payment, an invoice, a refund), sign-in, a site that's down, or a safety leak. Polish, words and speed wait for the next batch. Tick "Urgent fix" for it (below), and say in one line why it couldn't wait.

1. Merge the pull requests for the batch. Each merge runs the fast checks and the browser check on main: about 25 minutes since builder item 419 (it was 52 to 75). Main's runs take turns, one running and one waiting for each check, and a newer merge replaces the waiting one (builder item 640, Dec 6), so a batch of merges ends with its newest commit checked, the one a release ships. Start the release once the merges have stopped: it counts a run waiting its turn as on its way, and if a merge lands after it starts, it stops and says to run it again.
2. Apply any database changes the batch carries, **before** releasing (next section but one). The release checks, and stops if one is missing.
3. Start it: Actions, "Deploy Edge Functions", Run workflow, type `deploy-production`. Or: `gh workflow run deploy.yml --repo edavis71433/studio-os --ref main -f confirm=deploy-production`.
4. The release runs the fast checks again, the walls between studios on a scratch database, waits for main's browser check (since builder item 767, not when a full browser run already passed on these same files, as a pull request's has when it was tested with the main it's merged onto: the release's summary names that run), asks production whether it has every database change in the code from 0260 on (up to three tries, so one bad answer doesn't stop it), and tries the deploy key and the pages key (builder item 508). Any one red: nothing is deployed, and the run says why; a key that doesn't work is named, with where to make a new one. A walls check that stops on the machine itself, before testing anything ("address already in use", or a Docker download), isn't the code: `gh run rerun <run id> --failed` runs it again and the release follows. Since Nov 23 the scratch database keeps off the ports the machine's own connections use and tries a start once more by itself (`scripts/scratch-stack.sh`), so this should be rare.
5. It deploys every function, checks the server says it runs this release (its public status, `/status`, names the commit; builder item 508), smoke-tests them, publishes the pages (see "Pages"), waits until the live site says it carries this commit, and checks the free tools' pages: both tools, a report, and Privacy and the AI disclaimer with every file those two load from the tools address. Builder item 461.
6. When the batch changes how published sites look or work, republish one test site once the release is live and look at it on a phone: the iPhone simulator on this Mac, or a real phone. Check the menu, the phone bar, the hours and Open now, and one form. A publish uses hosting credits, so do it once per batch, and only on Eric's yes. A list item ticked "seen on the test site" means seen this way, after the change went live. The files that change published sites: `lib/site_shell.ts`, `lib/template_kit.ts`, `lib/site_blocks.ts`, `lib/phone_bar.ts`, `lib/site_motion.ts`, `lib/template_openings.ts`, `lib/render.ts`, `lib/site_send.ts`, `lib/markdown.ts`, `lib/popup.ts`, `lib/message_bubble.ts`, `lib/forms.ts`, `lib/booking.ts` and the eight templates. Builder item 734 (Dec 13): write the test site's publish time beside the release's own, where the release is noted ("Release 3:58 PM, landscaper test site republished 4:12 PM, seen on a phone"), so a later look can tell which pages a site carries. The landscaper site is the test site; the plumber site answers "Not Found" and is not one. The Google speed score needs its key: the `PSI_KEY` secret must stay set on production (a call without it is refused with 429, so every score would read "busy"). Builder item 468: on Nov 29 the bakery test site still carried the pages of Nov 22, so two ticks said "seen" for things only seen in the editor's phone view.

**An urgent fix** (a live fault, and the browser check is slow or jammed): tick "Urgent fix" when starting the release, or add `-f urgent=true`. It doesn't wait for the browser check; the fast checks, the walls test and the database check still have to pass. Watch main's browser check finish afterwards, and use the undo below if it fails.

Releases wait their turn: a second one waits for the first. A waiting run that GitHub cancels was replaced by a newer one carrying the same code: don't rerun it.

- Every Monday: add a short entry to `whats-new.json` for each change that went live the week before, newest first, in words for the studio (an entry gets `client` words only when it changes the portal, and never names a client). Builder item 429.

## Undo a release

Actions, "Rollback Functions", Run workflow: the commit to go back to, and type `rollback-production`. Or: `gh workflow run rollback.yml --repo edavis71433/studio-os -f ref=<commit> -f confirm=rollback-production`.

- `ref` may be `live`: it puts back the commit the last green release shipped. Running that once on a quiet day proves the undo works while nothing changes for anyone (builder item 418). It refuses `live` when a rollback went out after the last release; give the commit then.
- `ref` may be `before`: it puts back the commit the release before the last one shipped, for when the last release is the fault (builder item 509). A release run again on the same commit doesn't count as the one before. It refuses `before` when a rollback went out after the last release; give the commit then.
- It runs from main only. `live` and `before` read main's own releases, and put back only a commit that is on main. When they find none, or GitHub doesn't answer, they ask for the commit.
- It redeploys every function at that commit and smoke-tests them, then puts the pages back too, once the release publishes them (see "Pages"; until then it says how to do it at Netlify).
- It doesn't undo database changes. Changes only add (new tables, columns, functions), so an older server runs on a newer database.
- To take a database change back, run its undo by hand, and only when that change is the problem: the lines after `-- rollback:` in its migration (in its pack, when the migration has none), all in one go, without the dashes in front. Put the older server back first if the new one reads what goes away.
- The undo's last line takes the change's number out of the change ledger (builder item 881), so the next release that still carries the change stops and asks for it: run its pack again first, or take the change out of main. The pack puts back that change alone, as it was then. Where later changes built on the same table, list or function, run their packs again after it too: the undo names them, because their numbers stay in the ledger and the release can't tell you.

## Release from the Mac when GitHub is down

Builder item 552. Only for a fix that can't wait, when GitHub's status page shows Actions down. It skips the walls test and the browser check that GitHub runs, so the fast checks run here first. Once, ahead of time: when you make the Netlify token for releases (see "Pages"), keep a copy in the Keychain too: `security add-generic-password -U -a studio-os -s netlify-token -w`, then paste the token.

1. Open a clean checkout of main at the commit to release: `git status` shows nothing to commit, and `git log -1` names the commit.
2. Put Node and Deno on the path: `export PATH=$HOME/.local/node/bin:$HOME/.deno/bin:$PATH`.
3. Run the fast checks: `DENO=deno bash scripts/ci-pure-tests.sh`. Anything red, stop.
4. Check production has every database change this commit needs: Health's "Database changes" card, or the ledger query under "Apply a database change", shows at least the number in `supabase/functions/presence/lib/schema_ledger.ts`.
5. Sign the Supabase command line in, once on this Mac: `npx --yes supabase@2.122.0 login`.
6. Deploy every function, with the code bundled at Supabase so the Mac needs no Docker: `for f in clever-api stripe-webhook presence tool-report unlock-report send-lead-alert site-review ai-visibility; do npx --yes supabase@2.122.0 functions deploy "$f" --no-verify-jwt --use-api --project-ref qksstlqzbhesadrrofgn || break; done`.
7. Check the server: `curl -s https://qksstlqzbhesadrrofgn.supabase.co/functions/v1/presence/status` answers with `"ok":true`.
8. The pages, when `scripts/pages-go-live.txt` says `release`: `NETLIFY_AUTH_TOKEN="$(security find-generic-password -a studio-os -s netlify-token -w)" NETLIFY_SITE_ID=<the app site's ID from Netlify> bash scripts/publish-pages.sh "$(git rev-parse HEAD)"`. When it says `merge`, Netlify builds main by itself and there's nothing to do.
9. Check the pages carry this commit: `curl -s https://app.davisdigitalstudio.com/version.json` names it.
10. Write down that this release went out from the Mac and when. Once GitHub is back, run "Deploy Edge Functions" at the same commit, so the release record and the "Undo a release" `live` choice match what is running.

## Apply a database change

Every change is a file in `supabase/migrations` and an apply pack, `docs/presence/APPLY-NNNN-prod.sql`, that is safe to run twice.

1. Open the SQL editor for **production**: https://supabase.com/dashboard/project/qksstlqzbhesadrrofgn/sql/new. Check the top bar says `davis-digital-studio`. (On Nov 9 a pack ran in the wrong project.)
2. Run the packs in number order, one at a time. Read each one's answer: the verify lines at its end say what to expect. "Success. No rows returned" can be an empty tab; read the verify answer.
3. From 0260 on, each pack ends by writing its number into the change ledger. The Health page shows the newest number ("Database changes"), and the release refuses to go out while the code's newest change isn't there.

To see what production has: `select number, name, how, last_at from public.presence_change_ledger order by number desc limit 10;` (`how` is `pack` for a change that wrote itself down, `backfill` for one that was there before the ledger).

Every pull request rehearses its changes for free: "Database changes rehearsal" builds a scratch database from every migration in order, runs each pack from 0260 on twice, and checks the ledger. A red rehearsal means the change won't apply cleanly on production.

Writing a new change: take the next free number, end both the migration and its pack with `select public.presence_ledger_note(NNNN, 'short_name');`, and raise `CODE_NEWEST_CHANGE` in `supabase/functions/presence/lib/schema_ledger.ts` to the same number. End its undo with `delete from public.presence_change_ledger where number = NNNN;`. `tests/presence/change_ledger_420_test.mjs` fails until all of them agree. The changes that ran before the ledger existed (through 0247, 0249 to 0255, and 0265 to 0267) are written down once by APPLY-0260's backfill and don't write themselves; the packs of 0265 to 0267 do now, for a run after an undo.

## Pages

Builder item 400. A merge that changes no published file (server code, tests, docs, database changes: 22% of November's) builds nothing at Netlify (`netlify.toml`'s ignore rule, `scripts/netlify-ignore.sh`). Every production deploy costs 15 credits, a release of the app the same as a client's publish, and visits spend credits too: 20 for each GB sent and 2 for each 10,000 requests. The plan's credits for the billing period are on Usage and Health (5,000 a period in November 2026). Builder item 526: running out does not only stop publishing. With auto recharge off, the host pauses every site on the team, client sites included, and visitors see the host's "Site not available" page until credits are added or the period renews. Keep auto recharge on at Netlify.

Who publishes the pages is one word in `scripts/pages-go-live.txt`:

- `merge`: Netlify builds main on every merge. Pages go live at merge; the server goes live at release.
- `release` (since Nov 23 2026): the release builds this commit's pages on GitHub's machine and uploads them to Netlify as one deploy, right after the functions (`scripts/publish-pages.sh`), and Netlify's own builds of merges are skipped. Pages and server go live together, once per release, and the host's cache is emptied once per release instead of every merge.

Switching to `release` (Eric, about 5 minutes, then one small pull request). The token must come from the Netlify login that owns the app's site, `studio-os-dds`. A token from any other login gets HTTP 404 and the pages stay as they were: the first try, on Nov 23 2026, did exactly that, and the word went back to `merge` until Eric made the token again from the right login (06:49 UTC). To switch back at any time, a pull request that changes the word to `merge`; Netlify builds main again on the next merge.
1. Netlify, signed in to the login that owns `studio-os-dds`: User settings, Applications, Personal access tokens, New access token (name it "Studio OS releases"). Copy it.
2. GitHub, the repository's Settings, Secrets and variables, Actions: add the secret `NETLIFY_AUTH_TOKEN` (the token) and the variable `NETLIFY_SITE_ID` (Netlify, site `studio-os-dds`, Site configuration, General, Site ID).
3. A pull request that changes `scripts/pages-go-live.txt` to `release`. The next release publishes the pages; check `https://app.davisdigitalstudio.com/version.json` names its commit.

Deploy previews of pull requests don't change: they always build, and cost nothing.

## When something is down

Two alarms watch production, by two routes that don't depend on each other:

- **The watchdog** on the staging project asks production's full health answer every 5 minutes and emails "[Studio OS ops] Production health check is failing" through Resend, at most every 6 hours, with a "Why:" line.
- **The outside check** (`.github/workflows/uptime.yml`, builder item 417) asks from GitHub every 15 minutes: the app's pages, the free tools, the server, its public status read, and that the health answer is still locked. A failed run is the alarm: GitHub emails it, and the run's page says what was down. It doesn't go through Supabase or Resend.

Production's health turns red when: the database doesn't answer; no 15-minute run has finished in 45 minutes; 10 or more scheduled runs failed in a day, or one is stuck for two hours; a setting the server can't run without is missing; or more than 5 requests crashed in an hour (builder item 416). The Health page (`admin-health.html`, operators only) shows each area and the newest ten crashes.

First steps:
1. Read the reason: the email's "Why:" line, or the failed run's summary.
2. Check the supplier's status page below. If it's theirs, wait; nothing here fixes it.
3. If it's ours: the Health page says which area. A crash spike names the route; a release that just went out is the first suspect, and the undo above is the way back.

| Supplier | Status page | What stops working when it's down |
|---|---|---|
| Supabase | https://status.supabase.com | Everything signed in: the app, the portal, the editor, sign-in, uploads, the scheduler, client sites' forms and bookings. Published client sites stay up. Releases can't deploy. |
| Netlify | https://www.netlifystatus.com | The app's pages, the free tools, and every published client site. Publishing. |
| Stripe | https://status.stripe.com | Paying an invoice online, retainer cards, the daily check against Stripe. Everything else works. |
| Resend | https://resend-status.com | Every email: notices, receipts, invitations, the watchdog's alarm. The outside check still emails through GitHub. |
| GitHub | https://www.githubstatus.com | Releases, rollbacks, backups, the outside check, the browser check. The product keeps working. |
| Cloudflare (Turnstile) | https://www.cloudflarestatus.com | The free tools' forms (site review, AI visibility) refuse to start. |
| Anthropic | https://status.claude.com | Writing help, the help box, photo descriptions, the monthly AI checks. |

### Hosting credits and most sites down at once (builder item 526)

- **"Most client sites aren't answering: N of M".** Sent once, to the studio and the platform's address, when most of the sites in one uptime round fail two rounds in a row. While most are down, no client is emailed and no site sends its own alarm. The cause is almost always the hosting account: open Netlify's Usage & billing first (at zero credits every site pauses unless auto recharge is on), then its status page. One more email says when the sites answer again; a site still down then gets its own alarm as usual.
- **"Hosting credits: ..." or "Act now: the hosting credits ...".** The credits watch looks every 6 hours and emails once for each level in a billing period: amber at 75% used or when this week's pace runs out before the renewal, red at 90% or a run-out within 7 days, and "Every client site is paused" when the host says they are used up. Health's Hosting card turns the same colour and says the forecast. Turn on auto recharge or add credits at Netlify; fewer releases in a day also slows the spend.
- **Busiest site this week.** Once a week each live site's page views are read against its usual week. A site far above its usual week is named on the Hosting card and in the credits email. It counts page views Studio OS sees, so robots that don't run a page's script are not in it: if the credits go fast and no site looks busy, look at Netlify's own usage page for the project.

### A notice to every client

Builder item 548. When something is wrong for every client at once, an outage, a leak or the email service down, email may be the thing that's broken. Health, "Notice to every client": write what is wrong and that you're on it, in plain words, pick Information or Warning, and put it up. It shows at the top of every client's portal, on every tab, within a minute, until you take it down or the end time you set passes. Say only what you know; update it as you learn more.

### An outside monitor that calls or texts

Builder items 548 and 628. Both alarms above end as an email, so an outage at 11 pm is found at 8 am. One more monitor, outside GitHub and Supabase, that rings your phone:

1. Make a free account at UptimeRobot and install its phone app. Its free plan checks every 5 minutes and alerts through the app. A text or a phone call needs SMS or voice credits, bought once there; check its pricing page for the current price.
2. Add an HTTP monitor for `https://qksstlqzbhesadrrofgn.supabase.co/functions/v1/presence/status?alarm=1`, every 5 minutes. That address answers 503 whenever any part of the public status read is red: the database, the 15-minute job, repeated failures, crashes, email or a missing setting. It answers 200 when all is well, and says nothing else.
3. Add a second HTTP monitor for the studio sign-in page, `https://app.davisdigitalstudio.com/studio`, every 5 minutes. The server can be well while the app's pages are down: Netlify serves those pages, and it pauses every site when the team's credits run out. The page answers 200 while it is served.
4. Alert contacts, on both monitors: the phone app, and text or call if you bought credits. Send its test alert once and check your phone rings.

GitHub's own outside check, `.github/workflows/uptime.yml`, stays on as a slower third check. It is set to run every 15 minutes, but GitHub starts it only two or three times a day here, builder item 628, so it can't be the one that wakes you.

GitHub switches a public repository's schedules off after 60 days with no commits; if the outside check or the backups stop running, that's why (Actions, the workflow, Enable workflow). GitHub emails a failed scheduled run to whoever last changed its schedule: check GitHub, Settings, Notifications, Actions, "Failed workflows only", is on for email.

## A data leak

Builder item 548. A leak is anyone seeing a client's records who shouldn't: one client seeing another's, a signed-in laptop that was lost, a key that got out, someone breaking in. Work through it in order, and write down the time of each step as you go: the notes become the record.

**The first hour**

1. Write down when and how you found it, and what you saw. Take screenshots. Delete nothing: the logs and the rows are the evidence.
2. Stop it going on. A key that got out: make a new one at its company, put it in Supabase's secrets (see "Change a secret"), then delete the old one there. A lost device that was signed in: Supabase, Authentication, Users, that person: ban them for now, which stops their sign-in from renewing, so it ends within the hour. Lift the ban once they have a new password. A release that shows one client another's records: undo it (see "Undo a release").
3. If clients can see something is wrong, or email is affected, put up the notice to every client on Health. Say what you know and that you're on it, nothing more.
4. Call the lawyer before telling clients what happened.
5. Card and bank details live at Stripe, never in Studio OS. If the Stripe key got out, make a new restricted key and tell Stripe's support, since a key can refund and pay out.

**The first day**

1. Find out what was seen: which clients, which kinds of records, from when to when. Each site's History, the server crashes on Health, and Supabase's logs show who asked for what.
2. Decide with the lawyer who must be told and by when. For records the studio keeps for a client, such as their enquiries and bookings, California asks the studio to tell that client right away; telling their own customers is then the client's to do. For the studio's own records, such as its clients' contact details, the studio tells the people affected in "the most expedient time possible and without unreasonable delay", under set headings, and sends a copy to the Attorney General when more than 500 Californians are told. Other states have their own rules.
3. Send each affected client the note below, from your own address, filled in with what you know. Their customers are theirs to tell: give them the facts they need for it.
4. Write down what happened, what was done and what changes so it can't happen again, and keep it with the release that fixed it.

**A ready note to clients**

    Subject: Notice of a data incident

    Hello [first name],

    What happened: On [date], we found that [what happened, in one or two plain sentences]. We stopped it on [date and time].

    What information was involved: [Which of your records: for example your customers' names and email addresses from your enquiry form, between these dates.] [What was not involved: for example no payment details, which we never hold.]

    What we are doing: [What was fixed, and what changes so it can't happen again.] We have told [who else, if anyone].

    What you can do: [Anything they should do, for example warn their customers to be careful with emails that ask for payment.] If your customers ask, we can give you the facts you need to answer them.

    For more information: reply to this email or call me at [number]. I'm sorry this happened.

    [Your name]
    Davis Digital Studio

## If you can't work

Builder item 548. Health, "If I can't work", lists every account Studio OS runs on, what stops without it, the second person who can get in and where the recovery codes are kept. It never holds the codes themselves, and refuses a line that looks like one. Fill it in once, print it with its button, and keep the paper where your second person can find it. Check it when you do the quarterly account ticks.

## Change a secret

- **The server's secrets** (Supabase, Edge Functions, Secrets, production): every name it reads, and what each turns on, is on `/system/health` and in `docs/presence/ENV-AND-SECRETS.md`. A new value takes effect on the next request; no release needed.
- **`SCHEDULER_SECRET`**: the 15-minute job and the watchdog both send it. After changing it, update the copy in production's Vault (`presence_scheduler_secret`) and in staging's Vault (`watchdog_target_secret`), vault to vault, never pasted into SQL text.
- **GitHub's** (Settings, Secrets and variables, Actions): `SUPABASE_ACCESS_TOKEN` (releases and rollbacks deploy with it; the release's database check and the daily file copy read with it), `SUPABASE_PROJECT_REF_PROD`, `SUPABASE_DB_URL` (the schema copy and the database copy read production's database with it; the restore drill never does), `BACKUP_PASSPHRASE` (opens every copy), `COPY_BUCKET`, `COPY_ACCESS_KEY_ID`, `COPY_SECRET_ACCESS_KEY`, `COPY_ENDPOINT` and, for Amazon, `COPY_REGION` (the second place, builder item 552), `NETLIFY_AUTH_TOKEN` and the variable `NETLIFY_SITE_ID` (once the release publishes the pages), and `DRILL_DB_URL` only while a restore drill runs. Every Sunday the schema copy also tries `SUPABASE_ACCESS_TOKEN` and `NETLIFY_AUTH_TOKEN` (builder item 508): a red `keys` job there means one stopped working, and its line says which and where to make a new one, before a release or an undo needs it. The release tries both before anything goes out.
- Never put a secret in a job's text or an address: they land in logs.

## The server's public address

Builder item 549. Published sites (forms, booking, reviews, the visit counter) and email links (unsubscribe, open pixel, images, logo, documents, calendar feeds) name the server by one address, `_shared/public_base.ts`: the server's `PUBLIC_API_BASE` when set, else the database project's own `SUPABASE_URL`. While it is the project's own, losing the project would mean publishing every client site again, and links in emails already sent would stop working.

- **Move to an address the studio owns** (once, after the custom domain is set up in Supabase and its DNS record is in place, and `https://<that address>/functions/v1/presence/status` answers): set the server's `PUBLIC_API_BASE` to `https://<that address>` (an https address, nothing after the host). New emails use it at once. Each client site takes it the next time it is published, so publish each live site once (Sites, Publish), or let their next ordinary publish carry it. Old emails keep working while the project's own address does.
- **Re-point it** (a new project after a lost one): restore into the new project (Restore, below), set its secrets, then point the custom domain at the new project in Supabase and DNS. Sites and emails already out reach the new project with no publish.
- **Check**: a live site's page source shows the address in its form and visit-counter calls, and an email's unsubscribe link starts with it.

## Backups

- **The database**: Supabase backs up production every day and keeps 7 days (Pro plan). Check the plan, that daily backups are on, and whether point-in-time recovery is on, in Supabase, the project, Database, Backups.
- **The database's rows, a copy of our own**: Supabase's backups stay inside Supabase, so a day that loses the project could lose them too. Every day, "Database copy (daily, encrypted)" copies every table's rows, with the structure and the roles, into one encrypted file and keeps it 35 days on the run's page. The rows are encrypted as they are read, so no readable copy exists anywhere outside the database. Builder item 507. One table's rows are left out on purpose: the copies of Google reviews owners ticked to show on their sites. Google lets those be kept 30 days at most, so they never go into a copy kept 35 days (builder item 545).
- **The uploaded files** (photos, PDFs, deliverables, form uploads): Supabase's backups don't include them. Every day, "Copy of uploaded files (daily, encrypted)" copies every file in every bucket into one encrypted archive and keeps it 35 days on the run's page (`scripts/storage-copy.sh`, builder item 415; daily since builder item 552, it was Sundays only).
- **The database's shape**: "Schema copy (weekly, encrypted)" saves the structure (no rows) every Sunday, kept 35 days.

All three run from main only (builder item 1024). They start by themselves every day or week. To make one by hand: Actions, its name, Run workflow, and leave the branch on main; from any other it stops at its first step and says so.

**Proved every week.** Builder item 952. Every week, "Restore rehearsal (weekly, scratch database)" loads the newest database copy into an empty database on GitHub's own machine, checks that every table came back whole and that the rules between studios are on, asks the app's server for one client, and removes it all. Health's Backups card says when a copy last passed, and asks for a look after 10 days without a pass, the first one included. A try somebody stopped, or that ran out of its 30 minutes, reads as stopped, not as failed. It doesn't prove moving to a new project, the uploaded files, that people can sign in, or a project's own settings, so the restore drill below, by hand, keeps its place.

**When Supabase moves on.** Supabase changes its own sign-in and file tables when it likes, and production has a change before the version our tools start does. The first run by hand, on December 27 2026, stopped there. Now a table or a column of Supabase's own that the scratch database doesn't have yet is left out of the load, and the run passes with a warning beside it on its page: "Passed, but Supabase has moved on in production: raise SUPABASE_CLI_VERSION", and the names. Everything of ours still has to come back whole: a table or a column of ours that is missing fails the run and is named, and so is anything missing that nothing works without, the people who sign in and the list of the files. A right to change a setting that Supabase gave one of its own roles is passed over as well, and counted: every project's Supabase gives those itself, and a project's owner may give nobody one. What the warning says the copy holds something in was copied, but not proved to come back, so raise the version soon after. That is a pull request of its own, with a release behind it: the release, the undo, the copies, the walls check and the rehearsals all use one version, and all change together. Version 3, which has everything production had that day, asks before it changes a project and stops when nobody is there to answer, so look at the release's and the undo's own commands first.

**Tried before a merge.** A pull request that touches the daily copy, the rehearsal, the drill's script or the database's structure runs "Restore rehearsal, checked with a made-up copy": a made-up production with every database change, from a newer Supabase than our tools start, copied and loaded by the same steps. A red run there means the real copy may not come back after the merge.

**A second place.** Builder item 552. GitHub's run pages are the only home of the copies until a bucket the studio owns is set up; after that, each copy also goes there as it is, still encrypted (`scripts/copy-elsewhere.sh`): the database copy under `database/`, the files under `uploaded-files/` and the shape under `schema/`. Until then each run says "No second place is set up yet". Setting it up, Eric, about 10 minutes, with Cloudflare R2, whose free allowance holds this many copies:

1. Cloudflare, R2, Create bucket: name it `studio-os-copies`. In its Settings, add an object lifecycle rule that deletes objects 35 days after they are made.
2. R2, Manage API tokens, Create token: "Object Read & Write", for that one bucket only. Copy the Access Key ID, the Secret Access Key and the address it shows, `https://<account id>.r2.cloudflarestorage.com`.
3. GitHub, the repository's Settings, Secrets and variables, Actions: add `COPY_BUCKET` (the bucket's name), `COPY_ACCESS_KEY_ID`, `COPY_SECRET_ACCESS_KEY` and `COPY_ENDPOINT` (that address).
4. Actions, "Database copy (daily, encrypted)", Run workflow, then the same for "Copy of uploaded files (daily, encrypted)". Each one's second job, `elsewhere`, ends with "In the second place too" and the file's name; the bucket's page shows them.

On a day GitHub is down, download the newest copy from the bucket's page at Cloudflare (the bucket, Objects, the file, Download) and open it as below. Amazon S3 or Backblaze B2 work the same way: leave `COPY_ENDPOINT` empty for Amazon and set `COPY_REGION` to the bucket's region.

Every copy is encrypted, because anyone signed in to GitHub can download a public repository's artifacts. They need the repository secret `BACKUP_PASSPHRASE`, 32 characters or more; without it each one refuses before reading anything. Setting it once, on a Mac, keeping a copy in the Keychain:

    P=$(openssl rand -hex 32) && security add-generic-password -U -a studio-os -s backup-passphrase -w "$P" && printf '%s' "$P" | gh secret set BACKUP_PASSPHRASE --repo edavis71433/studio-os; unset P

Lose the passphrase and the copies can't be opened: keep the Keychain entry and a copy in the password manager too, so it isn't on one Mac only, and say where on Health's "If I can't work" list. Opening a copy (download it from the run's page first):

    BACKUP_PASSPHRASE="$(security find-generic-password -a studio-os -s backup-passphrase -w)" openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -pass env:BACKUP_PASSPHRASE -in uploaded-files-YYYY-MM-DD.tar.gz.enc | tar -xzf -

The files come out under `files/<bucket>/`, with `manifest.tsv` listing each one's size and fingerprint. The schema copy opens the same way to `00-schema-foundation.sql`. Don't open the database copy on a laptop: it holds every client's records. The restore drill below loads it straight into a Supabase project, which is the one place it should go.

## Restore

Nobody had brought the data back before builder item 415. The drill proves it, into a throwaway project, never production. Since builder item 507 it loads from the copies and never reads production, so the same steps work on the day production is lost. It costs money while the project exists (Supabase's smallest size is about 1.4 cents an hour; a drill takes about an hour), so it runs only with Eric's yes.

1. Supabase, New project, in the same organization: name it `restore-drill-<date>`, the smallest size, any region. Wait until it's ready.
2. Its database address: the new project, Connect, the session pooler address with its password. Add it to GitHub as the repository secret `DRILL_DB_URL`.
3. Actions, "Restore drill (into a throwaway project)", Run workflow: the new project's ref (Project Settings, General), leave both copies blank for the newest, type `restore-drill`.
4. The drill (`scripts/restore-drill.sh`) refuses production and any project that isn't empty, then: loads the newest database copy into the new project in one go and checks that every table holds as many rows as the copy says, makes sure no scheduled job is on there so the new project calls nothing, opens the newest copy of the files and puts every file back in its bucket, reads each one back and checks its fingerprint, and opens the newest live client site there, every file its pages show. The run's summary says what came back, in counts.
   A new project's Supabase can be older or newer than the one the copy came from. Where it doesn't have a table or a column of Supabase's own that the copy has, the drill goes on without it, and the summary names it and says in how many rows the copy held something there. In a throwaway project there is nothing to do about that. If the drill stops instead, it names the table and the column. "Which come with a column the copy's structure doesn't have" means a database change went in while that copy was made: run it again with the copy of the day before, its run id in the box for the database copy.
5. Delete the new project (its Settings, General, Delete project) and the `DRILL_DB_URL` secret. Write down the date and the summary's lines here.

If production itself is lost: first try Supabase's own daily backups, on production's Database, Backups page, which can restore into a new project where Supabase offers it. If they are gone too, our own copies are not: make a new project the same way and run the drill into it, steps 1 to 4. It loads the newest database copy and the newest copy of the files, so with the daily copies running at most a day of changes is missing, and it reads nothing from production. Keep that project: it is the new production. If the summary names something of Supabase's own that was left out, note the names and ask for help with them before anyone signs in: the copy still holds it, so keep that copy's file past its 35 days. Then add its Vault entry `presence_scheduler_secret` and set the scheduled jobs again with `supabase/ops/schedule-presence-cron.sql` and the new ref, since the copy holds neither the jobs nor the Vault's entries. It holds no copies of Google reviews either: each owner ticks the Google reviews their site shows again, on Reviews. Set the server's secrets again (`docs/presence/ENV-AND-SECRETS.md`), point the release at the new project with the repository secrets `SUPABASE_PROJECT_REF_PROD` and `SUPABASE_DB_URL`, delete `DRILL_DB_URL`, release, and check `/system/health`. Published client sites keep running on Netlify meanwhile. On a day GitHub is down too, both copies can be downloaded from the second place, but the drill itself runs on GitHub.

Erase again anyone erased since the copy was made (builder item 794): their rows come back with the copy, and the list of erases stops at the copy's day, so it can't find them. Tell each studio, and each business that runs its own, the day the copy was made, so they erase again anyone they erased after it, from Settings, Someone asks about their data.

### One site's rows, brought back

When one site has lost rows, like its pages, posts or bookings, and every other site is fine, bring back that site's rows alone from a daily copy. Nobody else is rolled back. Builder item 614. It only adds rows production is missing: a row that is still here, even one changed since or marked deleted, stays as it is. It covers every table with a site column and the site's own row. It doesn't cover the customer records, the sign-ins, a studio's links to its customers, the emails waiting to go, or the uploaded files.

1. Pick the day: the newest daily copy made before the rows went. "Database copy (daily, encrypted)", the run of that day: its id is the number at the end of its page's address.
2. Make a throwaway project and add `DRILL_DB_URL`, as in steps 1 and 2 above.
3. Actions, "Restore drill (into a throwaway project)", Run workflow: the new project's ref, that day's run id as the database copy, `restore-drill`, and the site's id in the last box. The site's id: open the site from Sites, and it is the part after `client=` in the page's address. The drill brings back the database only, writes that one site's rows into a file of their own, encrypted, and keeps it 7 days on the run's page. Its summary says how many rows, table by table.
4. Delete the throwaway project and the `DRILL_DB_URL` secret now: the file is all that is needed.
5. The dry run. Actions, "Bring back one site's rows (by hand, into production)", Run workflow from main: the drill run's id, the phrase `bring back` and the site's id, and the code left blank. It adds nothing. Its summary says how many rows it would add to each table, and gives a code like `3F9A-0C21`. If it says something can't be added as it is, stop there and ask for help: nothing was kept.
6. Eric reads the counts and says yes, or no.
7. The add, only on that yes: the same workflow, the same drill run and phrase, and the code. It adds exactly what the dry run showed, all in one go or not at all. If anything about the site changed since the dry run, the code no longer fits and it asks for a new dry run. A line in the site's history says how many rows came back.
8. Open the site in the studio and check the rows are back. Then delete the drill run's file: on that run's page, under Artifacts, the delete button beside `site-rows-encrypted`. It goes by itself after 7 days anyway.
9. Erase again anyone erased since the copy was made (builder item 794): the site's Settings, Someone asks about their data, and under Erased so far, Erase again on each erase dated on or after the copy's day. It finds what came back by the fingerprints each erase keeps, says what it is in counts, never who, and erases it once you type erase.
