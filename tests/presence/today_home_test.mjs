// ── Slice 10: the Today/Home redesign (both sides) — pure helpers + pins ─────
//   deno run --allow-read tests/presence/today_home_test.mjs
// The studio's Lightning Home (today.html) and the portal Home (client.html)
// gained pure helpers that live inline in each page (no bundler to import
// from). This suite lifts them out of the pages as they are (page_fns.mjs). Structural pins lock the deploy-order-tolerant wiring: the
// This-month card renders ONLY from real /analytics/dashboard sections (no
// fake zeros), the schedule reads /bookings/appointments per-row in the SITE's
// timezone with a dormant-vs-transient split (404/403 hides the card; a 5xx
// says couldn't-check), recents render as-cached with data-noscope, and the
// portal's Needs-you queue carries a calm line for any source read that FAILED.

// the shell's shared helpers the pages call (shell-kit.js ddsMoney, ddsDate), loaded as the pages load them
globalThis.window = globalThis;
await import('../../shell-kit.js');
const { ddsMoney, ddsDate } = globalThis;
import { liftFrom } from './page_fns.mjs';

// ── the pure helpers, lifted out of today.html and client.html as the pages have them ──
// Builder item 753 (Dec 13): this suite tested a pasted copy of them, and the copy of moneyState had
// drifted (it knew nothing of refunded, disputed or unsent invoices, which the pages had had for
// weeks). page_fns.mjs takes each one out of the page itself, so the suite tests what the page runs,
// and a helper the page no longer has fails the suite by name.
const SI_KEYS={party:1,warn:1,clock:1,bulb:1,leaf:1,trend:1,book:1,sparkles:1};const si=(k)=>SI_KEYS[k]?'<svg data-ico="'+k+'"></svg>':'';   // the test's stand-in for the page's icon helper
const { greet, dateLine, subLine, money, monthTiles, monthTrend, siteYmd, todaySlots, slotTime, localYmd, safeRecents, daysBetween, ymdParts, todoAt, dueLabel, statTiles, OPEN_STAGES, weekTodos, comingUp, customerRows, initials, setDeckVisits } = liftFrom('today.html', [
  'greet', 'dateLine', 'subLine', 'money', 'DECK_VISITS', 'monthTiles', 'monthTrend', 'siteYmd', 'todaySlots', 'slotTime', 'localYmd', 'safeRecents', 'daysBetween', 'ymdParts', 'todoAt', 'dueLabel', 'statTiles', 'OPEN_STAGES', 'weekTodos', 'comingUp', 'customerRows', 'initials'],
  { scope: { ddsMoney, ddsDate }, extra: 'function setDeckVisits(v){DECK_VISITS=v;}' });   // builder item 459: the page sets DECK_VISITS once the deck shows the visits
const { moneyState, portalTodayYmd, invState, unpaidInvoices, saidPaidOf, portalGreeting, snapWaiting, fmtMoney, projectWord, todoKind, questionnaireOf, needsYouItems, bellSinceLabel, momentIcon } = liftFrom('client.html', [
  'moneyState', 'portalTodayYmd', 'PAID_PENDING', 'invState', 'unpaidInvoices', 'saidPaidOf', 'portalGreeting', 'snapWaiting', 'fmtMoney', 'projectWord', 'todoKind', 'questionnaireOf', 'needsYouItems', 'bellSinceLabel', 'momentIcon'],
  { scope: { si, ddsMoney, ddsDate } });

const results=[];
const ok=(n,p)=>{results.push({n,p});console.log(`${p?'PASS':'FAIL'}  ${n}`);};

// ═══ greet — the studio greeting's time-of-day boundaries (X5 mirror) ═══
// 11:59 is still h=11 (morning) and 12:00 flips to afternoon; 17:59 is h=17
// (afternoon) and 18:00 flips to evening — same frame as portalGreeting.
ok('greet: morning through 11, afternoon from 12 through 17, evening from 18',
  greet(0)==='Good morning.' && greet(11)==='Good morning.'
  && greet(12)==='Good afternoon.' && greet(17)==='Good afternoon.'
  && greet(18)==='Good evening.' && greet(23)==='Good evening.');

// ═══ monthTiles — a tile exists only when its dashboard section does ═══
const FULL_DASH={sales:{
  won:{this_month:{count:2,value_cents:385000},last_month:{count:1,value_cents:145000}},
  pipeline:{open:{count:7,value_cents:1240000},stages:[]},
  enquiries:{count:9,unanswered:3},
},website:{traffic:{visitors:214,has_data:true}}};
{
  const t=monthTiles(FULL_DASH);
  ok('tiles: a full dashboard yields all four (won · pipeline · enquiries · visitors)',
    t.length===4 && t[0][1]==='expected value won' && t[1][1]==='open pipeline'
    && t[2][0]==='9' && t[2][1]==='new enquiries' && t[3][0]==='214' && t[3][1]==='visits this month' && t[3][2]==='visits');
  // builder item 459: one visits number a page — once the website card shows the last 30 days, the month's count stays off
  setDeckVisits(true);
  const u=monthTiles(FULL_DASH);
  ok('tiles: with the website card showing its visits, the month card leaves its own count out', u.length===3 && !u.some((x)=>x[2]==='visits'));
  setDeckVisits(false);
  ok('tiles: money renders from cents with a $ and no decimals',
    t[0][0].replace(/,/g,'')==='$3850' && t[1][0].replace(/,/g,'')==='$12400' && money(0)==='$0');
}
ok('tiles: null sections drop their tiles — never a fake zero',
  monthTiles({sales:{won:null,pipeline:null,enquiries:null},website:{traffic:null}}).length===0
  && monthTiles({})?.length===0 && monthTiles(null).length===0);
ok('tiles: has_data:false traffic drops the visitors tile (slice-8 discipline)',
  monthTiles({sales:{},website:{traffic:{visitors:0,has_data:false}}}).length===0
  && monthTiles({sales:{},website:{traffic:{visitors:0,has_data:true}}}).length===1);
ok('tiles: one enquiry reads singular',
  monthTiles({sales:{enquiries:{count:1}},website:{}})[0][1]==='new enquiry');

// ═══ monthTrend — only from two REAL months ═══
ok('trend: ahead / behind / level from real month pairs',
  monthTrend(FULL_DASH.sales)==='Ahead of last month on won work.'
  && monthTrend({won:{this_month:{value_cents:100},last_month:{value_cents:900}}})==='A quieter month than last, so far.'
  && monthTrend({won:{this_month:{value_cents:500},last_month:{value_cents:500}}})==='Level with last month, so far.');
ok('trend: a missing month (or two silent zeros) says nothing',
  monthTrend(null)==='' && monthTrend({won:{this_month:{value_cents:100}}})===''
  && monthTrend({won:{this_month:{value_cents:0},last_month:{value_cents:0}}})==='');

// ═══ todaySlots / siteYmd — the schedule card's day view, per-row timezone ═══
const NOW=Date.UTC(2026,6,18,12,0,0);   // a fixed instant: 2026-07-18T12:00Z
const ymdIn=(tz)=>new Intl.DateTimeFormat('en-CA',{timeZone:tz}).format(new Date(NOW));
const HERE=localYmd(NOW);               // the host-local calendar date at NOW
const nextDay=(ymd)=>{const d=new Date(ymd+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+1);return d.toISOString().slice(0,10);};
const APPTS=[
  {slot_start_local:HERE+'T14:30',status:'confirmed',type_name:'Strategy call'},
  {slot_start_local:HERE+'T09:00',status:'pending',type_name:'Intro'},
  {slot_start_local:nextDay(HERE)+'T10:00',status:'confirmed',type_name:'Tomorrow'},
  {slot_start_local:HERE+'T11:00',status:'canceled',type_name:'Gone'},
];
{
  const s=todaySlots(APPTS,NOW);
  ok('slots: only today, only pending/confirmed, sorted by start time',
    s.length===2 && s[0].type_name==='Intro' && s[1].type_name==='Strategy call');
  ok('slots: junk input yields an empty day, never a throw',
    todaySlots(null,NOW).length===0 && todaySlots([null,{}],NOW).length===0);
  ok('slots: the day is capped at six rows',
    todaySlots(Array.from({length:9},(_,i)=>({slot_start_local:HERE+'T0'+(i%10)+':00',status:'confirmed'})),NOW).length===6);
  ok('time: 12-hour labels with am/pm, and a blank for malformed input',
    slotTime('2026-07-18T09:05')==='9:05 am' && slotTime('2026-07-18T14:30')==='2:30 pm'
    && slotTime('2026-07-18T00:15')==='12:15 am' && slotTime('2026-07-18T12:00')==='12:00 pm' && slotTime('garbage')==='');
}
// T1: each row is judged in its OWN site timezone. Kiritimati (UTC+14) and
// Etc/GMT+12 (UTC-12) sit 26 hours apart, so no host timezone can share a
// calendar date with both — the site's date decides, never the viewer's.
{
  const KIRI=ymdIn('Pacific/Kiritimati'), WEST=ymdIn('Etc/GMT+12');
  const names=todaySlots([
    {slot_start_local:KIRI+'T10:00',timezone:'Pacific/Kiritimati',status:'confirmed',type_name:'kiri-today'},
    {slot_start_local:nextDay(KIRI)+'T10:00',timezone:'Pacific/Kiritimati',status:'confirmed',type_name:'kiri-tomorrow'},
    {slot_start_local:WEST+'T11:00',timezone:'Etc/GMT+12',status:'confirmed',type_name:'west-today'},
    {slot_start_local:HERE+'T12:00',timezone:'No/Such_Zone',status:'confirmed',type_name:'bad-zone'},
  ],NOW).map(a=>a.type_name);
  ok('slots: a row is "today" by ITS site\'s calendar date, not the viewer\'s',
    names.includes('kiri-today') && names.includes('west-today') && !names.includes('kiri-tomorrow'));
  ok('slots: an invalid timezone falls back to the browser-local date',
    names.includes('bad-zone'));
  ok('siteYmd: real zones format YYYY-MM-DD; missing/invalid fall back to localYmd',
    /^\d{4}-\d{2}-\d{2}$/.test(KIRI) && siteYmd('Pacific/Kiritimati',NOW)===KIRI && KIRI!==WEST
    && siteYmd(undefined,NOW)===localYmd(NOW) && siteYmd('No/Such_Zone',NOW)===localYmd(NOW));
}
ok('ymd/date: localYmd and dateLine are well-formed for any instant',
  /^\d{4}-\d{2}-\d{2}$/.test(localYmd()) && /^[A-Z][a-z]+, [A-Z][a-z]+ \d{1,2}$/.test(dateLine()));

// ═══ safeRecents — the same strict guard shell.js applies on read ═══
ok('recents: same-origin-path hrefs only — protocol-relative and backslash tricks are dropped',
  safeRecents([{label:'A',href:'/crm.html?client=x'},{label:'B',href:'//evil.example'},{label:'C',href:'/\\evil'},{label:'D',href:'https://evil.example'},{label:'',href:'/x'},null]).length===1);
ok('recents: capped at five, non-arrays yield empty',
  safeRecents(Array.from({length:9},(_,i)=>({label:'r'+i,href:'/crm.html?client='+i}))).length===5
  && safeRecents('nope').length===0 && safeRecents(null).length===0);

// ═══ portalGreeting — time-of-day boundaries, name optional ═══
ok('greeting: morning <12, afternoon <18, evening after',
  portalGreeting(0,'')==='Good morning.' && portalGreeting(11,'')==='Good morning.'
  && portalGreeting(12,'')==='Good afternoon.' && portalGreeting(17,'')==='Good afternoon.'
  && portalGreeting(18,'')==='Good evening.' && portalGreeting(23,'')==='Good evening.');
// Oct 2026 (item 2): the Outstanding tile names processing money (on its way, not owed)
ok('statTiles: ar.processing_cents joins the sub-line; outstanding stays what waits',
  statTiles({ar:{outstanding_cents:250000,count:2,overdue_cents:160000,overdue_count:1,processing_cents:40000,processing_count:1}}).find(t=>t.id==='stat-owed').s==='2 invoices · 1 overdue · $400 processing'
  && statTiles({ar:{outstanding_cents:0,count:0,overdue_cents:0,overdue_count:0,processing_cents:40000,processing_count:1}}).find(t=>t.id==='stat-owed').s==='$400 processing'
  && statTiles({ar:{outstanding_cents:0,count:0,overdue_cents:0,overdue_count:0,processing_cents:40000,processing_count:1}}).find(t=>t.id==='stat-owed').tone==='info'
  && statTiles({ar:{outstanding_cents:0,count:0,overdue_cents:0,overdue_count:0}}).find(t=>t.id==='stat-owed').s==='All paid up');
ok('greeting: the first name joins only when we truly have one',
  portalGreeting(9,'Sam')==='Good morning, Sam.' && portalGreeting(9,'')==='Good morning.');

// ═══ snapWaiting — ONE definition of "needs your OK" (tile === card) ═══
ok('snapWaiting: pending approvals + flagged to-dos, defensive on shape',
  snapWaiting({approvals:[1,2],todos:[3]})===3 && snapWaiting({approvals:[1]})===1
  && snapWaiting({})===0 && snapWaiting(null)===0);

// ═══ projectWord — a status in words (the Nov 10 walk read the raw "active") ═══
const FEED={pending_approvals:[{id:'p1'}]};
const SNAPS=[{approvals:[{id:'a1'},{id:'a2'}],todos:[{id:'t1'}]},{approvals:[]}];
const BILLING={invoices:[
  {id:'i1',amount:500,status:'open'},{id:'i2',amount:250,status:'sent'},
  {id:'i3',amount:900,status:'paid'},{id:'i4',amount:100,status:'void'},
]};
ok('projectWord: every known status in words; unknown ones lose their underscores',
  projectWord('active')==='In progress' && projectWord('on_hold')==='On hold'
  && projectWord('complete')==='Done' && projectWord('archived')==='Closed'
  && projectWord('ended')==='Ended'   // builder item 1084: a project under way when their work with the studio ended
  && projectWord('some_new_state')==='some new state');
// ═══ builder item 452: an invoice the client said they paid another way needs nothing more from them ═══
{
  const due={id:'i1',status:'open',due_date:'2099-01-01',amount:90,pay_url:'https://pay.example/i1'};
  const said={...due,id:'i2',said_paid:{on:'2026-11-20',how:'by Zelle',pauses:true,words:'You told us you paid by Zelle on Nov 20, 2026. Thank you; reminders pause while it is checked.'}};
  const notADay={...due,id:'i3',said_paid:{on:'2026-11-20',how:'',words:''}};
  ok('452: a claimed invoice leaves Needs you and the to-pay total; an owed one and a claim with no words stay',
    unpaidInvoices({invoices:[due,said,notADay]}).map(i=>i.id).join()==='i1,i3'
    && needsYouItems(null,[],{invoices:[due,said]}).map(i=>i.kind+':'+i.i.id).join()==='invoice:i1');
}
// ═══ needsYouItems — ONE definition of the queue (PS3 D1a) ═══
{
  const items=needsYouItems(FEED,SNAPS,BILLING);
  ok('needsYou: rows in queue order — feed approvals · per-project approvals/to-dos/surveys · unpaid invoices',
    JSON.stringify(items.map(i=>i.kind))===JSON.stringify(['feed','approval','approval','todo','invoice','invoice']));
  ok('needsYou (item 179): each to-do is its own row with its own verb; surveys get a row each',
    needsYouItems(null,[{approvals:[],todos:[{id:'t1'},{id:'t2'},{id:'t3'}],surveys:[{id:'sv1'},{id:'sv2'}]}],null).map(i=>i.kind).join()==='todo,todo,todo,survey,survey');
  const REVIEW={id:'c3',source:'checklist:client_review'},QUEST={id:'c1',source:'checklist:questionnaire_returned'};
  ok('needsYou (item 179): a draft waiting for an OK stands in for "Review the design draft"',
    needsYouItems(null,[{approvals:[{id:'a9',subject_type:'website'}],todos:[REVIEW]}],null).map(i=>i.kind).join()==='approval'
    && needsYouItems(null,[{approvals:[],todos:[REVIEW]}],null).map(i=>i.kind).join()==='todo');
  ok('needsYou (item 179): the questionnaire\'s survey rides on its to-do, other surveys keep their rows',
    needsYouItems(null,[{approvals:[],todos:[QUEST],surveys:[{id:'q1',title:'Project questionnaire'},{id:'s2',title:'How did we do?'}]}],null).map(i=>i.kind+':'+((i.t&&i.t.id)||(i.sv&&i.sv.id))).join()==='todo:c1,survey:s2');
  ok('todoKind: the three checklist asks by their source, anything else a plain to-do',
    [QUEST,{source:'checklist:content_received'},REVIEW,{source:'checklist:handover'},{source:'manual'},null].map(todoKind).join()==='questionnaire,content,review,task,task,task');
  ok('needsYou: paid/void/canceled invoices add no rows; billing=null adds none (the failed-read contract)',
    needsYouItems(null,[],{invoices:[{id:'x',status:'paid'},{id:'y',status:'void'}]}).length===0
    && needsYouItems(FEED,SNAPS,null).length===4);
  ok('needsYou: defensive on shape — null/empty inputs yield an empty list, never a throw',
    needsYouItems(null,null,null).length===0 && needsYouItems({},[null,{}],{}).length===0);
}
// ═══ bellSinceLabel — the badge's own words (PS3 D1a) ═══
ok('bell label: pluralized "N updates since you last looked", clamped at zero',
  bellSinceLabel(2)==='2 updates since you last looked' && bellSinceLabel(1)==='1 update since you last looked'
  && bellSinceLabel(0)==='0 updates since you last looked' && bellSinceLabel(-3)==='0 updates since you last looked');
// ═══ momentIcon — Recent-updates type icons from the feed's moment_type ═══
ok('moment icon: every schema moment_type maps; unknown/absent stay the neutral sparkle',
  /party/.test(momentIcon('good_news')) && /warn/.test(momentIcon('needs_attention')) && /clock/.test(momentIcon('reminder'))
  && /bulb/.test(momentIcon('opportunity')) && /party/.test(momentIcon('celebration')) && /leaf/.test(momentIcon('seasonal'))
  && /trend/.test(momentIcon('business_health')) && /book/.test(momentIcon('learning'))
  && /sparkles/.test(momentIcon('weird')) && /sparkles/.test(momentIcon(null)) && /sparkles/.test(momentIcon(undefined)) && !/[\u{1F300}-\u{1FAFF}]/u.test(momentIcon('good_news')));
// PS2: the ONE portal money formatter — thousands grouped, whole dollars
// clean, fractional amounts keep both cent digits (never $1,234.5).
ok('fmtMoney: $1,200 (grouped) / $750 (clean) / $1,234.50 (cents kept) / $0 (guarded)',
  fmtMoney(1200)==='$1,200' && fmtMoney(750)==='$750' && fmtMoney(1234.5)==='$1,234.50' && fmtMoney(null)==='$0');

// ═══ structural pins — the wiring both pages must keep ═══
const ROOT=new URL('../../',import.meta.url);
const read=(p)=>Deno.readTextFileSync(new URL(p,ROOT));
const today=read('today.html');
const portal=read('client.html');

// keep the mirrors honest: each page carries the exact same helper definitions
for(const fn of ['greet','dateLine','monthTiles','monthTrend','siteYmd','todaySlots','slotTime','localYmd','safeRecents']){
  const m=String({greet,dateLine,monthTiles,monthTrend,siteYmd,todaySlots,slotTime,localYmd,safeRecents}[fn]);
  ok(`mirror: today.html defines ${fn} verbatim`,today.includes(m));
}
for(const fn of ['portalGreeting','snapWaiting','fmtMoney','projectWord','todoKind','questionnaireOf','needsYouItems','bellSinceLabel','momentIcon','unpaidInvoices','saidPaidOf']){
  const m=String({portalGreeting,snapWaiting,fmtMoney,projectWord,todoKind,questionnaireOf,needsYouItems,bellSinceLabel,momentIcon,unpaidInvoices,saidPaidOf}[fn]);
  ok(`mirror: client.html defines ${fn} verbatim`,portal.includes(m));
}

ok('today: the This-month card is fed by GET /analytics/dashboard, tolerated to null on failure',
  /apiGet\('\/analytics\/dashboard\?tzo='\+[^;]*?\)\.catch\(\(\)=>null\)/.test(today));
ok('today: no tiles → no card (the 404/null-section path renders nothing, never zeros)',
  /function monthCardHtml\(d\)\{\s*const tiles=monthTiles\(d\);\s*if\(!tiles\.length\)return''/.test(today));
ok('today: the schedule read splits dormant (404/403) from transient failure',
  today.includes("apiGet('/bookings/appointments').catch((e)=>e===404||e===403?'dormant':null)"));
ok('today: a dormant bookings route renders NO schedule card (a missing feature is not a hiccup)',
  /function scheduleHtml\(list\)\{\s*if\(list==='dormant'\)return''/.test(today));
ok('today: a transiently-failed bookings read says "couldn\'t check" — it never claims a clear day',
  today.includes('We couldn’t check your bookings just now') && today.includes('Nothing booked for today'));
ok('today: recents render as-cached with data-noscope (the shell\'s scope-carry stays off them)',
  today.includes('data-noscope="1"') && today.includes("localStorage.getItem('dds-recent-records')"));
// D6 refactor: the per-project /report read moved behind the shared REPORTS
// cache (projectReport). The pin still requires the card's DATA SOURCE to be
// /projects + per-project /report — rerouting the card to any other read (or
// bypassing the cache) must redden this.
// Item 86 (Nov 8 2026): one /projects/progress read for every project's count, with the
// per-project /report (through the REPORTS cache) left as the fallback while the server lacks it.
ok('today: Waiting-on-clients uses the Projects roster\'s own source (/projects + /projects/progress, the per-project /report as the fallback)',
  today.includes("apiGet('/projects')") && today.includes("apiGet('/projects/'+id+'/report')")
  && /waitingCard\(\)\{[\s\S]*?apiGet\('\/projects\/progress\?ids='[\s\S]*?projectReport\(p\.id\)/.test(today)
  && today.includes('batch[p.id].pending_approvals') && today.includes('summary?.pending_approvals'));
ok('today: feed rows keep the .moment.todo identity the attention math is pinned on',
  today.includes('class="moment attn todo"'));
{
  // builder item 818: driven, not read. Inside a client the count is Do next's, so until it answers (null) none is said
  const head=greet()+' '+dateLine();
  ok('today: the greeting sub line carries the date before the needs count',
    subLine(2,3)===head+' · 2 things need you · 3 more worth a look.' && subLine(1,0)===head+' · one thing needs you.' && subLine(0,1)===head+' · one more worth a look.');
  ok('818: with the count not known yet the line says nothing of it, and "nothing needs you today" only when it is none',
    subLine(null,3)===head+' · 3 more worth a look.' && subLine(null,0)===head+'.' && subLine(0,0)===head+' · nothing needs you today.');
}
// T3: real headings — section labels are <h2>, feed row headlines <h3>, so a
// screen reader's heading nav sees the page structure, not just the h1.
ok('today: section labels are REAL h2 headings (no styled-div stand-ins remain)',
  today.includes('<h2 class="seclab">') && today.includes('<h2 class="rh">')
  && !today.includes('<div class="seclab"') && !today.includes('<div class="rh">'));
ok('today: feed row headlines are h3 under the "Needs you" h2',
  today.includes('<h3 class="fhead">') && !today.includes('<span class="fhead">'));
// T4: an all-degraded rail collapses — no permanent empty ~30% column.
ok('today: an empty rail drops the aside and lets main span full width (norail)',
  today.includes('.cols.norail{grid-template-columns:minmax(0,1fr)}')
  && today.includes("cols${railEmpty?' norail':''}") && today.includes("railEmpty?' hidden':''"));
ok('today: a late Waiting-on-clients card revives a collapsed rail',
  /host\.hidden=false;[\s\S]{0,200}getElementById\('col-rail'\)[\s\S]{0,120}classList\.remove\('norail'\)/.test(today));

ok('portal: the Home headline is the time-of-day greeting, in the studio-coloured hero (item 179)',
  portal.includes('portalGreeting(new Date().getHours(),clientName())')
  && portal.includes('class="phero" id="home-hero"')
  && portal.includes('Here’s where your website and projects stand.')
  && portal.includes('Everything your studio shares with you, in one place.'));
// builder item 803 (Figma 2:519): what needs them comes first; this month's website card follows the projects in the
// page's own order (a computer still shows it beside them), and the website's line leads from the band
ok('portal (builder 803): Needs you comes before this month’s website card in the page’s order',
  /id="home-needs"[\s\S]*homeDoHtml\(\)[\s\S]*id="home-website" hidden/.test(portal)
  && !/id="home-website" hidden[\s\S]*id="home-needs"/.test(portal));
ok('portal (item 179): the at-a-glance strip is GONE — the heading carries the queue\'s own count instead',
  !portal.includes('home-glance') && !portal.includes('glanceTiles(') && !portal.includes('function glanceData(')
  && portal.includes("nh.textContent='Needs you'+(items.length?' · '+items.length:'')"));
ok('portal: the project cards\' glance line uses snapWaiting (one count, everywhere)',
  portal.includes('const waiting=snapWaiting(s);'));
ok('portal: load() records feed/notification read failures for the strip',
  portal.includes('PORTAL.feedFailed=!feed.ok') && portal.includes('PORTAL.notifsFailed='));
// PS1 review: like projectsFailed, notifsFailed is CLIENT-persona-only — a
// reviewer's GET /client/notifications 403s by contract (reviewerAllowed),
// so their bell must show the calm empty copy, never the couldn't-check line.
ok('portal: load() records a client\'s failed notifications read; a reviewer\'s 403 stays calm',
  portal.includes("PORTAL.notifsFailed=PORTAL.persona==='client'&&!(n&&n.ok)"));
// PS1: a failed /client/projects read is recorded (client persona only — a
// reviewer's 403 is contract, not failure), feeds the glance's failed.snaps,
// and Home's projects section renders the couldn't-load line, never the 🚀 card.
ok('portal: load() records a client\'s failed projects read; a reviewer\'s 403 stays calm',
  portal.includes("PORTAL.projectsFailed=PORTAL.persona==='client'&&!(proj&&proj.ok)"));
ok('portal: a failed projects read renders the couldn\'t-load line instead of the first-run card',
  portal.includes('P.projectsFailed') && portal.includes('We couldn’t load your projects just now.</p>'));
// PS1 review (cosmetic dedupe): the projects SECTION defers with the short
// line; the Needs-you queue is the failure ledger and carries the ONE
// try-again phrasing — the identical sentence never renders twice on Home.
ok('portal: the projects try-again phrasing lives ONLY in the Needs-you queue (no duplicate line)',
  portal.split('We couldn’t load your projects just now — please try again in a moment.').length===2);
ok('portal: the rolebadge derives from persona, never projects.length',
  portal.includes("P.persona==='client'?'Your client portal':'Client view'")
  && !portal.includes("projects.length?'Your workspace':'Client view'"));
// PS1: the Needs-you queue's per-source failure lines — any failed source keeps
// its own calm line, and ONLY all-sources-ok-and-empty earns "all caught up".
ok('portal: ensureBilling records PORTAL.billingFailed on a failed read (B1\'s named flag)',
  portal.includes('PORTAL.billingFailed=true') && portal.includes('PORTAL.billingFailed=false'));
ok('portal: the queue renders per-source couldn\'t-check lines for feed / projects / snaps / billing',
  portal.includes('We couldn’t check on pending approvals just now — please try again in a moment.')
  && portal.includes('We couldn’t check on some of your projects just now — please try again in a moment.')
  && portal.includes('We couldn’t check on invoices just now — please try again in a moment.'));
ok('portal: ONLY an all-sources-ok-and-empty queue may claim "You\'re all caught up."',
  portal.includes('if(!items.length&&!srcFails.length)') && portal.includes('You’re all caught up.'));
ok('portal: the bell panel renders the failed branch and SKIPS the mark-seen POST on it',
  portal.includes('notifPanelHtml(PORTAL.notifs,PORTAL.notifsFailed)')
  && portal.includes('We couldn’t check just now — try again in a moment.')
  && /if\(PORTAL\.notifsFailed\)return;[\s\S]*?api\('\/client\/notifications\/read','POST'/.test(portal));
ok('portal: Recent updates gates its empty copy on feedFailed — the couldn\'t-load line first',
  portal.includes('We couldn’t load recent updates just now — please try again in a moment.')
  && /if\(P\.feedFailed\)html\+=[\s\S]{0,200}else if\(!moments\.length\)html\+=emptyCard\('Nothing new to share/.test(portal));
ok('portal: ensureSnaps marks a FAILED per-project read (failed:true), distinct from an empty one',
  /if\(!r\.ok\)throw 0;/.test(portal) && portal.includes('failed:true,milestones:[]'));
// PS1 (decision D6a): failed snap entries are refetched on the next ensureSnaps
// call — the warm cache stays, so Files'/Home's "try again in a moment" is true.
ok('portal: ensureSnaps refetches FAILED ids on the next call (never session-pins a failure)',
  portal.includes('(s&&s.failed)?fetchSnap(s):Promise.resolve(s)'));
// PS1: the website-stats cache keeps the same rule — only a SUCCESSFUL read
// caches (data or a genuine null); failure resolves false, clears the in-flight
// handle, and leaves wstats undefined so the next Home visit truly retries.
ok('portal: a failed website-stats read is never cached (false sentinel + cleared handle)',
  portal.includes("r.ok?((r.body&&r.body.data)||null):false")
  && portal.includes('if(PORTAL.wstats===false){PORTAL.wstats=undefined;wsSlotOff();return;}')   // item 179: the slot closes too, so Home's other column moves up
  && portal.includes('PORTAL.wstatsFetch=null;   // settled'));
ok('portal: queue rows lead with an aria-hidden type icon (action-feed anatomy)',
  /<span class="qico[^"]*" aria-hidden="true">/.test(portal));
ok('portal: explicit CTAs whose accessible names keep the row title (item 179: one verb a row, and it opens the thing)',
  portal.includes('aria-label="Open — ${esc(ttl)}">Open</button>') && portal.includes('aria-label="${verb} — ${esc(t.title||\'A to-do\')}">${verb}</button>')
  && portal.includes('aria-label="Pay — ') && portal.includes('aria-label="Start — ')
  && !portal.includes('data-qapr') && !portal.includes('Open to-dos'));
ok('portal (item 179): the greeting uses the name on the studio\'s record before the sign-in\'s',
  portal.includes("function clientName(){const n=PORTAL.ctx&&PORTAL.ctx.client_first_name;return (typeof n==='string'&&n.trim())?n.trim():PREVIEW?'':firstName(USER);}"));   // item 232: a preview never says the studio member's name
// PS3 (D1a): the queue renders FROM needsYouItems — the same array whose
// length the heading shows; the bell panel labels the badge's own number in words.
ok('portal (D1a): queue rows come from needsYouItems',
  portal.includes('needsYouItems(PORTAL.feed,snaps,billing)'));
ok('portal (D1a): the bell panel opens with the badge\'s label — bellSinceLabel(PORTAL.unread)',
  portal.includes('bellSinceLabel(PORTAL.unread)'));
// PS3: the bell panel is no longer load-time-only — every open refetches the
// list, gated on persona==='client' so the reviewer's zero-fetch calm holds;
// the boot GET and the mark-seen POST carry the same gate.
ok('portal: opening the bell REFETCHES /client/notifications (client persona only)',
  /const open=async\(\)=>\{[\s\S]{0,700}?if\(PORTAL\.persona==='client'\)\{[\s\S]{0,400}?await api\('\/client\/notifications'\)/.test(portal));
// Item 86 (Nov 8 2026): the notifications and the Google ask go out together, still for a client only.
ok('portal: the boot notifications GET is persona-gated (reviewer boots with zero /client/* reads)',
  /const \[n,a\]=PORTAL\.persona==='client'\?await Promise\.all\(\[\s*nP\|\|api\('\/client\/notifications'\)\.catch\(\(\)=>null\),\s*aP\|\|api\(askPath\)[\s\S]{0,160}?\]\):\[null,null\];/.test(portal)
  // item 179: the same reads may leave a round earlier, but only for someone already known to be a client here
  && portal.includes("const early=rememberedClient();")
  && portal.includes("const nP=early?api('/client/notifications').catch(()=>null):null,aP=early?api(askPath).catch(()=>null):null;")
  && /function rememberedClient\(\)\{if\(PREVIEW\)return false;try\{return !!\(USER&&USER\.id\)&&localStorage\.getItem\(personaKey\(\)\)==='client';/.test(portal));
ok('portal: the mark-seen POST is persona-gated too — after the failed-read skip, before the POST',
  /if\(PORTAL\.notifsFailed\)return;[\s\S]{0,300}?if\(PORTAL\.persona!=='client'\)return;[\s\S]*?api\('\/client\/notifications\/read','POST'/.test(portal));
// PS3: Recent-updates rows share the queue-row anatomy (icon from moment_type,
// neutral "Update" chip, rel(created_at)); the welcome tab-tour is client-only.
ok('portal: Recent-updates rows render momentIcon + the neutral Update chip + their recency',
  portal.includes('momentIcon(m.moment_type)') && portal.includes('<span class="kchip">Update</span>')
  && portal.includes('<span class="qwhen">${esc(rel(m.created_at))}</span>'));
ok('portal: the welcome tab-tour is gated on persona===client (reviewers are never toured)',
  /function welcomeCardHtml\(\)\{\s*if\(welcomed\(\)&&!WELCOME_THIS_VISIT\)return'';[\s\S]{0,300}?if\(PORTAL\.persona!=='client'\)return'';/.test(portal));
// PS3 (D4a + dead clicks): '#support-<rid>' hrefs land the Messages pane, and
// navFromHref ends in the Home fallback — no notification click is ever dead.
ok('portal: navFromHref routes #support-<rid> to the Messages pane and falls back to Home (no dead clicks)',
  portal.includes("href.match(/#support-([0-9a-f-]{8,})/i)")
  && /function navFromHref\(href\)\{[\s\S]*?showTab\('home'\);\n\}/.test(portal));
// PS3: anchor scrolls try the exact element id (#approval-<id> on decided
// history rows too) before the anchor's section.
ok('portal: openProject scrolls the EXACT anchor element first, then the section',
  // PS6 threads the resolved target through a temp so focus management can reuse
  // it (getElementById + h2/exact-element focus) — anchorTarget still resolves
  // exact-element-first, and its result is what scrollToSection receives.
  portal.includes('const t=anchorTarget(focusSection);scrollToSection(t);')
  && portal.includes("function anchorTarget(a){const ex=String(a||'').replace(/^#/,'');return(ex&&document.getElementById(ex))?ex:sectionForAnchor(a);}"));

// ═══ the studio home (2026-10 mockup): money band · stat strip · This week ·
//     Coming up · Customers — pure helpers + structural pins ═══
const HOME_NOW=Date.UTC(2026,9,19,19,0,0);   // Monday 2026-10-19, mid-day for every US zone
const H=localYmd(HOME_NOW);
const addDays=(ymd,n)=>{const d=new Date(ymd+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
ok('daysBetween: whole days either way; junk yields null',
  daysBetween('2026-10-19','2026-10-22')===3 && daysBetween('2026-10-19','2026-10-12')===-7
  && daysBetween('2026-10-31','2026-11-01')===1 && daysBetween('2026-10-19',null)===null && daysBetween('x','2026-10-19')===null);
ok('dueLabel: overdue · today · tomorrow · weekday inside the week · short date beyond · no date',
  dueLabel(addDays(H,-7),HOME_NOW).startsWith('Overdue · ') && dueLabel(H,HOME_NOW)==='Today' && dueLabel(addDays(H,1),HOME_NOW)==='Tomorrow'
  && /^[A-Z][a-z]{2}$/.test(dueLabel(addDays(H,3),HOME_NOW)) && /^[A-Z][a-z]{2} \d{1,2}$/.test(dueLabel(addDays(H,12),HOME_NOW))
  && dueLabel(null,HOME_NOW)==='No date set' && dueLabel('garbage',HOME_NOW)==='No date set');
ok('todoAt: a timed step shows its time; a dated one its day word; today\'s says nothing (the chip does); undated says so',
  todoAt(H+'T14:30',0,HOME_NOW)==='2:30 pm' && todoAt(H,0,HOME_NOW)==='' && todoAt(addDays(H,2),2,HOME_NOW)===dueLabel(addDays(H,2),HOME_NOW)
  && todoAt(addDays(H,-3),-3,HOME_NOW).startsWith('Overdue · ') && todoAt(null,null,HOME_NOW)==='No date set');
ok('today: a This-week row draws the time/day word in .tat and the one "Due today" chip only on a row due today',
  /\$\{r\.days===0\?'<span class="tdue">Due today<\/span>':''\}<span class="tat">\$\{esc\(todoAt\(r\.at,r\.days\)\)\}<\/span><\/a>/.test(today));
// stat strip — one tile per honest read
const SUMMARY={total:3,open:{count:2,value_cents:650000},won_month:{count:1,value_cents:320000},win_rate:{pct:100,won:1,lost:0},by_stage:[],ar:{outstanding_cents:160000,count:1,overdue_cents:0,overdue_count:0}};
{
  const t=statTiles(SUMMARY,[{id:'l1'},{id:'l2'}]);
  ok('statTiles: four tiles in strip order — Outstanding · Won this month · Open deals · New enquiries',
    t.map(x=>x.id).join()==='stat-owed,stat-won,stat-open,stat-enq'
    && t[0].v.replace(/,/g,'')==='$1600' && t[0].s==='1 invoice' && t[0].tone==='warn'
    && t[1].v.replace(/,/g,'')==='$3200' && t[1].s==='1 deal' && t[1].tone==='good'
    && t[2].v==='2' && t[2].s.replace(/,/g,'')==='$6500 in play' && t[3].v==='2' && t[3].s==='Waiting for a reply');
  ok('statTiles: a successful read\'s zeros are REAL and stay visible in calm words',
    (()=>{const z=statTiles({open:{count:0,value_cents:0},won_month:{count:0,value_cents:0},ar:{outstanding_cents:0,count:0,overdue_count:0}},[]);
      return z.length===4 && z[0].s==='All paid up' && z[0].tone==='' && z[1].s==='Nothing closed yet' && z[2].s==='Pipeline is clear' && z[3].v==='0' && z[3].s==='Nothing new';})());
  ok('statTiles: overdue invoices are named on the Outstanding tile',
    statTiles({ar:{outstanding_cents:5000,count:3,overdue_count:2}},undefined)[0].s==='3 invoices · 2 overdue');
  ok('statTiles: a failed/403 summary drops its three tiles; an absent enquiries array drops that one — nothing fakes a zero',
    statTiles(null,[{id:'l1'}]).map(x=>x.id).join()==='stat-enq' && statTiles(SUMMARY,undefined).length===3
    && statTiles(null,undefined).length===0 && statTiles({},null).length===0 && statTiles({ar:null,open:null,won_month:null},undefined).length===0);
}
// This week / Coming up — the next step on each open deal, split by date
const DEALS=[
  {id:'d1',title:'Jordan',stage:'contract',next_step:'Send the kickoff details',next_step_at:H},
  {id:'d2',title:'Larkspur',stage:'proposal',next_step:'Collect content',next_step_at:addDays(H,2)},
  {id:'d3',title:'Marigold',stage:'qualified',next_step:'Chase the gallery photos',next_step_at:addDays(H,10)},
  {id:'d4',title:'Late one',stage:'lead',next_step:'Call back',next_step_at:addDays(H,-3)},
  {id:'d5',title:'No date',stage:'lead',next_step:'Write the proposal',next_step_at:null},
  {id:'d6',title:'Won',stage:'won',next_step:'Open their project',next_step_at:H},
  {id:'d7',title:'Lost',stage:'lost',next_step:'Nothing',next_step_at:H},
  {id:'d8',title:'Blank step',stage:'lead',next_step:'  ',next_step_at:H},
  {id:'d9',title:'Legacy',stage:'converted',next_step:'Old',next_step_at:H},
];
{
  const w=weekTodos(DEALS,HOME_NOW);
  ok('weekTodos: open-stage deals only, due inside the week or undated/overdue — overdue first, then soonest, undated last',
    w.map(r=>r.id).join()==='d4,d1,d2,d5' && w[0].days===-3 && w[3].days===null && w[1].title==='Send the kickoff details' && w[1].deal==='Jordan');
  ok('weekTodos: a step dated beyond the week, a closed deal, a blank step and junk input all stay out',
    !w.some(r=>r.id==='d3'||r.id==='d6'||r.id==='d7'||r.id==='d8'||r.id==='d9') && weekTodos(null,HOME_NOW).length===0 && weekTodos([null,{}],HOME_NOW).length===0);
  ok('weekTodos: capped at six',
    weekTodos(Array.from({length:9},(_,i)=>({id:'x'+i,stage:'lead',next_step:'s',next_step_at:H})),HOME_NOW).length===6);
  const APP=[
    {slot_start_local:addDays(H,3)+'T10:00',status:'pending',type_name:'Menu review',customer_name:'Larkspur'},
    {slot_start_local:H+'T14:30',status:'confirmed',type_name:'Today — the schedule has it'},
    {slot_start_local:addDays(H,1)+'T09:00',status:'canceled',type_name:'Gone'},
    {slot_start_local:addDays(H,40)+'T09:00',status:'confirmed',type_name:'Too far'},
    {slot_start_local:addDays(H,1)+'T09:00',status:'confirmed',type_name:'Tomorrow'},
  ];
  const c=comingUp(DEALS,APP,HOME_NOW);
  ok('comingUp: bookings after today (≤30 days, active) + next steps dated beyond the week, soonest first',
    c.map(x=>x.title).join('|')==='Tomorrow|Menu review · Larkspur|Chase the gallery photos'
    && c[0].kind==='booking' && c[0].days===1 && c[1].sub==='10:00 am · to confirm' && c[1].href==='/presence.html#bookings'
    && c[2].kind==='next_step' && c[2].days===10 && c[2].href==='/crm.html?deal=d3' && c[2].sub==='Marigold · next step on the deal');
  ok('comingUp: today\'s booking, a canceled one and one 40 days out stay out; junk yields empty',
    !c.some(x=>/Today|Gone|Too far/.test(x.title)) && comingUp(null,null,HOME_NOW).length===0 && comingUp([null],[null,{}],HOME_NOW).length===0);
  // a booking is judged in ITS site's calendar: a row dated "tomorrow" on
  // Kiritimati is the day after the SITE's today, whatever the viewer's zone
  const KIRI=new Intl.DateTimeFormat('en-CA',{timeZone:'Pacific/Kiritimati'}).format(new Date(HOME_NOW));
  ok('comingUp: a booking is "after today" by its SITE timezone, never the viewer\'s',
    comingUp([],[{slot_start_local:addDays(KIRI,1)+'T10:00',timezone:'Pacific/Kiritimati',status:'confirmed',type_name:'kiri'}],HOME_NOW).length===1
    && comingUp([],[{slot_start_local:KIRI+'T10:00',timezone:'Pacific/Kiritimati',status:'confirmed',type_name:'kiri-today'}],HOME_NOW).length===0);
}
// Customers — the roster rows, addressed like customers.html's "Open record"
{
  const r=customerRows([
    {client_id:'c1',name:'Larkspur Kitchen',status:'active',customer_site_id:'s1',open_support:0},
    {client_id:'c2',name:'Fennel Street Designs',status:'on_hold',customer_site_id:null,open_support:2},
    null,{name:'no id'},
  ]);
  ok('customerRows: by site when they have one, else by client id; status + open support in words',
    r.length===2 && r[0].href==='/crm.html?client=s1' && r[0].sub==='Active · All clear'
    && r[1].href==='/crm.html?client_id=c2' && r[1].sub==='On hold · 2 requests' && r[1].name==='Fennel Street Designs');
  ok('customerRows: capped at five; junk yields empty',
    customerRows(Array.from({length:8},(_,i)=>({client_id:'c'+i,name:'n'}))).length===5 && customerRows(null).length===0 && customerRows('x').length===0);
  ok('initials: first letters of the first two words, "?" when blank',
    initials('Larkspur Kitchen')==='LK' && initials('Fennel Street Designs')==='FS' && initials('cher')==='C' && initials('')==='?');
  // final pass, batch C: an emoji stays whole and "ß" stays one letter (it upper-cases to "SS")
  ok('initials: a bracket or dash is never a letter ("Eric (test)" → ET, item 71)', initials('Eric (test)')==='ET' && initials('(Acme) Jordan')==='AJ' && initials('- dash')==='D', initials('Eric (test)'));
  ok('initials: an emoji or "ß" stays whole', initials('😀 Bakery')==='😀B' && initials('ßen Ölberg')==='ßÖ', initials('😀 Bakery')+' '+initials('ßen Ölberg'));
  ok('money: whole dollars, or dollars and cents — never rounded away', money(195000)==='$1,950' && money(123450)==='$1,234.50' && money(0)==='$0', money(123450));
}
// structural pins — the wiring the mockup sections must keep
for(const fn of ['daysBetween','ymdParts','dueLabel','todoAt','statTiles','weekTodos','comingUp','customerRows','initials']){
  const m=String({daysBetween,ymdParts,dueLabel,todoAt,statTiles,weekTodos,comingUp,customerRows,initials}[fn]);
  ok(`mirror: today.html defines ${fn} verbatim`,today.includes(m));
}
ok('today: the open-stage allowlist is shared by This week / Coming up (lead · qualified · proposal · contract)',
  today.includes("const OPEN_STAGES=['lead','qualified','proposal','contract'];"));
ok('today: the stat strip and the money band read /sales/summary and /sales/receivables, tolerated to null on failure',
  today.includes("apiGet('/sales/summary?'+dayQ()).catch(()=>null)") && today.includes("apiGet('/sales/receivables?'+dayQ()).catch(()=>null)"));
ok('today: the money band renders NOTHING on an empty list or a failed read (failure ≠ empty)',
  /function alertBandHtml\(rcv\)\{\s*const items=\(rcv&&Array\.isArray\(rcv\.items\)\)\?rcv\.items\.filter\(i=>i&&i\.id\):\[\];\s*if\(!items\.length\)return''/.test(today));
ok('today: Resend on the band opens the deal\'s billing tab; Customer details opens the deal',
  today.includes("'/crm.html?deal='+encodeURIComponent(i.deal_id)+'&tab=billing'") && today.includes("'/crm.html?deal='+encodeURIComponent(i.deal_id))"));
ok('today: the strip renders only the tiles whose read came back honest (statTiles over summary + the feed\'s enquiries)',
  today.includes('statStripHtml(statTiles(facts && !salesActivity(summary) ? null : summary, facts && !(Array.isArray(enq) && enq.length) ? null : enq))') && today.includes('const enq = feed && feed.enquiries;') && /function statStripHtml\(tiles\)\{\s*if\(!tiles\.length\)return''/.test(today));
ok('today: This week / Coming up hide entirely when empty',
  /function weekHtml\(todos\)\{\s*if\(!todos\.length\)return''/.test(today) && /function comingHtml\(items\)\{\s*if\(!items\.length\)return''/.test(today));
ok('today: Done on a This-week row PATCHes the deal\'s next step through the existing per-deal route — the row leaves only after the write succeeds',
  /todoDone\(id, btn\)\{[\s\S]*?await apiSend\('\/sales\/deals\/'\+encodeURIComponent\(id\), 'PATCH', \{ next_step: '', next_step_at: '', step_done: true \}\);[\s\S]*?row\.remove\(\)/.test(today)
  && /catch\(_\)\{ btn\.disabled = false;/.test(today));
ok('today: the Customers card reads /studio/customers for the studio only — never for a drilled-in operator (D7)',
  today.includes("inC?Promise.resolve(null):apiGet('/studio/customers').catch(()=>null)")
  && /function customersCardHtml\(list\)\{\s*const rows=customerRows\(list\);\s*if\(!rows\.length\)return''/.test(today));
ok('today: the stat strip\'s tiles keep the .hl-panel / .hl anatomy crm.html draws (icon tile · label · value · sub)',
  today.includes('<section class="hl-panel" id="stat-strip"') && today.includes('<div class="hl-k">') && today.includes('<div class="hl-v">') && today.includes('<div class="hl-s">'));

const passed=results.filter(r=>r.p).length,failed=results.length-passed;
console.log(`\n════ TODAY/HOME (SLICE 10): ${passed}/${results.length} PASSED ════`);
if(failed)Deno.exit(1);
