// ── Builder item 707 (full review Dec 13: reports L07 #6, L11 #15, L11 #7, L11 #16) ──
//   deno run --allow-read --allow-env tests/presence/setup_advice_707_test.mjs
// Set-up advice that would be wrong for a client can break their email or their site, so
// each case runs on the shapes real records and pages have:
//   • the move list never says the old site's codes "are on the new site" when a Google Tag
//     Manager tag was left behind, and reads Google tag ids (GT-) too;
//   • "Move my domain" names where the domain is really kept: the studio's Name.com account,
//     the company that sold it, or "where it was bought", never "here";
//   • the record for fakes sends no machine reports to the client's own inbox;
//   • an email company we have no records for gets no sender record (v=spf1 ~all allows nobody),
//     only the step to ask that company for theirs.
import { pinClock } from './clock.mjs';
const restoreClock = pinClock('2026-12-13T18:00:00Z');   // the move list's dates (a switch on Dec 1) are read against today
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); if (!p) console.log(`FAIL  ${n}${note ? ' — ' + note : ''}`); };

const P = '../../supabase/functions/presence';
const { oldHomeFacts, outsideSteps } = await import(`${P}/lib/old_addresses.ts`);
const { planTransferOut, planTransferIn } = await import(`${P}/platform/transfer.ts`);
const EP = await import(`${P}/platform/email_providers.ts`);
const { planEmailAuth } = await import(`${P}/platform/plans.ts`);
const { validateRecord } = await import(`${P}/platform/dns.ts`);

// ── L07 #6: Tag Manager and Google tag ids on the old home page ──
const GTM_HOME = `<!doctype html><html><head>
<!-- Google Tag Manager -->
<script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','GTM-K7Q2XZP');</script>
<!-- End Google Tag Manager -->
</head><body><noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-K7Q2XZP" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript><h1>Cedar Salon</h1></body></html>`;
const GT_HOME = `<html><head><script async src="https://www.googletagmanager.com/gtag/js?id=GT-WKXD3P9S"></script><script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','GT-WKXD3P9S');</script></head><body></body></html>`;
const UA_HOME = `<html><head><script>(function(i,s,o,g,r,a,m){i['GoogleAnalyticsObject']=r;})(window,document,'script','https://www.google-analytics.com/analytics.js','ga');ga('create', 'UA-48291037-1', 'auto');ga('send', 'pageview');</script></head><body></body></html>`;
const base = { host: 'old-cedar.example', domain: 'cedar.example', switched: true, switchedAt: '2026-12-01T18:00:00Z', nowIso: '2026-12-13T18:00:00Z', listing: { connected: false, website: null },
  codes: { google: '', bing: '', tag: '' }, marks: {}, mail: null, recordsAt: 'GoDaddy' };
const proof = (html, codes = base.codes) => outsideSteps({ ...base, codes, old: { read: true, platform: 'squarespace', ...oldHomeFacts(html) } }).find((s) => s.key === 'proof');
{
  const facts = oldHomeFacts(GTM_HOME);
  ok('the Tag Manager tag is read from a real snippet', facts.tags.includes('GTM-K7Q2XZP'), JSON.stringify(facts));
  const p = proof(GTM_HOME);
  ok('a Tag Manager tag left behind is never "on the new site"', p.state === 'todo' && !/are on the new site/.test(p.words), JSON.stringify(p));
  ok('…the line names it and says the new site can’t run it, and what to do instead', /GTM-K7Q2XZP/.test(p.words) && /Tag Manager/.test(p.words) && /Settings/.test(p.words), p.words);
  ok('a Google tag id (GT-) is read', oldHomeFacts(GT_HOME).tags.includes('GT-WKXD3P9S'), JSON.stringify(oldHomeFacts(GT_HOME)));
  const gt = proof(GT_HOME);
  ok('…and is one to carry over', gt.state === 'todo' && /GT-WKXD3P9S/.test(gt.words), JSON.stringify(gt));
  ok('…until the new site carries it', proof(GT_HOME, { google: '', bing: '', tag: 'GT-WKXD3P9S' }).state === 'done');
  const ua = proof(UA_HOME);
  ok('an old Universal Analytics tag alone: nothing to carry over, said plainly', ua.state === 'done' && !/are on the new site/.test(ua.words) && /nothing to carry over/i.test(ua.words), JSON.stringify(ua));
  const proofCodes = proof('<html><head><meta name="google-site-verification" content="abcDEF123456_xyz"></head></html>', { google: 'abcDEF123456_xyz', bing: '', tag: '' });
  ok('proof codes that are on the new site are still said to be', proofCodes.state === 'done' && /proof code/i.test(proofCodes.words), JSON.stringify(proofCodes));
}

// ── L11 #15: "Move my domain" names where the domain is kept ──
{
  const at = (plan) => plan.steps.map((s) => `${s.what} ${s.why}`).join(' | ');
  const kept = planTransferOut('cedar.example', { studioKeeps: true, seller: null });
  ok('kept on the studio’s Name.com account: the studio is asked for the code', /studio/i.test(kept.steps[0].what) && /Name\.com/.test(at(kept)) && !/ here /.test(` ${kept.steps[0].what} `), at(kept));
  const godaddy = planTransferOut('cedar.example', { studioKeeps: false, seller: { company: 'GoDaddy', sign_in: 'https://sso.godaddy.com/' } });
  ok('bought at GoDaddy: unlock and ask for the code at GoDaddy, not "here"', /GoDaddy/.test(godaddy.steps[0].what) && !/ here /.test(` ${godaddy.steps[0].what} `), godaddy.steps[0].what);
  const unknown = planTransferOut('cedar.example');
  ok('seller unknown: "where it was bought"', /where cedar\.example was bought|where it was bought/.test(unknown.steps[0].what) && !/ here /.test(` ${unknown.steps[0].what} `), unknown.steps[0].what);
  ok('no step promises the platform keeps the records answering', ![kept, godaddy, unknown].some((p) => p.steps.some((s) => s.automated && /DNS|records/i.test(s.what))), at(unknown));
  ok('…the records are a step of the client’s own, before the move finishes', unknown.steps.some((s) => !s.automated && /records/i.test(s.what)), at(unknown));
  const into = planTransferIn('cedar.example', { namecomReady: true });
  ok('moving in names Name.com on the studio’s account, not "the registrar the platform manages"', /Name\.com/.test(into.summary) && !/the registrar the platform manages/.test(into.summary), into.summary);
  ok('…and with no Name.com set-up there is no plan to move in', (() => { try { planTransferIn('cedar.example', { namecomReady: false }); return false; } catch { return true; } })());
}

// ── L11 #7: the record for fakes sends no reports to the client's inbox ──
{
  const rec = EP.dmarcRecord('cedar.example');
  ok('the record is v=DMARC1; p=none with no report address', rec.type === 'TXT' && rec.name === '_dmarc.cedar.example' && /^v=DMARC1; p=none$/.test(rec.value) && !/rua=/.test(rec.value), rec.value);
  ok('…and it is a valid record', validateRecord(rec).ok);
  // Protect email, for a domain on Google Workspace with neither record, read from real records
  const records = [
    { type: 'MX', name: 'cedar.example', value: 'aspmx.l.google.com.', priority: 1, ttl: 3600 },
    { type: 'MX', name: 'cedar.example', value: 'alt1.aspmx.l.google.com.', priority: 5, ttl: 3600 },
    { type: 'TXT', name: 'cedar.example', value: 'google-site-verification=abc123', ttl: 3600 },
  ];
  const facts = EP.emailFacts(records, 'cedar.example');
  const plan = planEmailAuth('cedar.example', facts);
  const all = JSON.stringify(plan);
  ok('Protect email hands out no report address', !/rua=|postmaster@/.test(all), all.slice(0, 400));
  const why = plan.steps.map((s) => s.why).join(' ');
  ok('…and its words don’t promise reports, they say none come', !/asks inboxes to report|report email/i.test(why) && /no reports/.test(why), why);
  const forwarding = JSON.stringify(EP.planEmailSetup('cedar.example', Object.keys(EP.EMAIL_PROVIDERS).find((k) => EP.EMAIL_PROVIDERS[k].forwarding) || 'improvmx'));
  ok('the forwarding set-up hands out no report address either', !/rua=|postmaster@/.test(forwarding), forwarding.slice(0, 300));
}

// ── L11 #16: an email company we have no records for ──
{
  // Fastmail's real mail servers: a company we keep no records for
  const records = [
    { type: 'MX', name: 'cedar.example', value: 'in1-smtp.messagingengine.com.', priority: 10, ttl: 3600 },
    { type: 'MX', name: 'cedar.example', value: 'in2-smtp.messagingengine.com.', priority: 20, ttl: 3600 },
  ];
  const facts = EP.emailFacts(records, 'cedar.example');
  ok('Fastmail is nobody we have records for', facts.hasMail && facts.provider === null, JSON.stringify(facts));
  const auth = planEmailAuth('cedar.example', facts);
  ok('Protect email: no sender record, the step asks their email company', !JSON.stringify(auth).includes('v=spf1') && auth.steps.some((s) => /Ask the company that runs your email/.test(s.what) && /messagingengine/.test(s.what)), JSON.stringify(auth.steps.map((s) => s.what)));
  for (const slug of ['other', 'fastmail', '']) {
    const plan = EP.planEmailSetup('cedar.example', slug);
    const all = JSON.stringify(plan);
    ok(`email set-up for "${slug || 'nothing named'}": no sender record that allows nobody`, !/v=spf1 ~all/.test(all) && !/v=spf1/.test(all), all.slice(0, 300));
    ok(`…it asks their email company for its records`, plan.steps.some((s) => !s.automated && /Ask the company that runs your email/i.test(s.what)), JSON.stringify(plan.steps.map((s) => s.what)));
  }
  ok('no preset anywhere hands out v=spf1 ~all', Object.values(EP.EMAIL_PROVIDERS).every((p) => !p.spf || !/^v=spf1 ~all$/.test(p.spf('cedar.example').value)));
  ok('a known company still gets its own sender record', /v=spf1 include:_spf\.google\.com/.test(JSON.stringify(EP.planEmailSetup('cedar.example', 'google_workspace'))));
}

restoreClock();
const passed = results.filter((r) => r.p).length;
console.log(`${passed}/${results.length} passed`);
if (passed !== results.length) Deno.exit(1);
