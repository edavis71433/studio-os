// ── Client-portal UX helpers — pure logic (client.html) ──────────────────────
//   deno run --allow-read tests/presence/portal_ux_test.mjs
// These functions are defined inline in client.html (the end-client portal SPA)
// where there is no bundler to import from. They are lifted out of the page (page_fns.mjs) so the
// chip-visibility, notification-bucketing/grouping, anchor→section mapping,
// name-derivation, milestone-Path, queue-unread, and timeline-attribution rules
// are locked by tests. Keep both copies in sync.

// ── the pure helpers, lifted out of client.html as the page has them ──
// Builder item 753 (Dec 13): this suite tested a pasted copy of them, and the copy had drifted from
// the page. page_fns.mjs takes each one out of the page itself, so the suite tests what the page
// runs, and a helper the page no longer has fails the suite by name.
import { liftFrom } from './page_fns.mjs';
const { chipsFor, notifBucket, groupNotifs, sectionForAnchor, firstName, esc, rel, notifPanelHtml, pathSteps, pathStepText, pathSummary, pathChevrons, miniPathHtml, unreadKeysFrom, projectTitle, convRows, convCompare, supportThreadItems, subjectFromMessage, msgFromMap, projMsgItem, projEventItem, niceDay } = liftFrom('client.html', [
  'chipsFor', 'notifBucket', 'groupNotifs', 'sectionForAnchor', 'firstName', 'esc', 'rel', 'notifPanelHtml', 'pathSteps', 'pathStepText', 'pathSummary', 'pathChevrons', 'miniPathHtml', 'unreadKeysFrom', 'projectTitle', 'convRows', 'convCompare', 'supportThreadItems', 'subjectFromMessage', 'msgFromMap', 'projMsgItem', 'projEventItem', 'niceDay']);

const results=[];
const ok=(n,p)=>{results.push({n,p});console.log(`${p?'PASS':'FAIL'}  ${n}`);};
const idsOf=(cs)=>cs.map(c=>c.id);

// ═══ chipsFor — content-gated section chips ═══
ok('chips: Messages always present (the composer); no Support chip since requests live in Messages (item 179 part three)',
  JSON.stringify(idsOf(chipsFor({hasMessages:true})))===JSON.stringify(['sec-messages']));
ok('chips: Overview only when there is a summary',
  idsOf(chipsFor({hasOverview:true,hasMessages:true}))[0]==='sec-overview');
ok('chips: Approvals only when at least one is pending',
  idsOf(chipsFor({approvals:[{status:'pending'}],hasMessages:true})).includes('sec-approvals')
  && !idsOf(chipsFor({approvals:[{status:'approved'}],hasMessages:true})).includes('sec-approvals'));
ok('chips: Files only when a deliverable exists',
  idsOf(chipsFor({deliverables:[{id:'x'}],hasMessages:true})).includes('sec-files')
  && !idsOf(chipsFor({deliverables:[],hasMessages:true})).includes('sec-files'));
ok('chips: full set is in canonical order Overview·Approvals·Files·Messages',
  JSON.stringify(idsOf(chipsFor({hasOverview:true,approvals:[{status:'pending'}],deliverables:[{id:'d'}],hasMessages:true})))
  ===JSON.stringify(['sec-overview','sec-approvals','sec-files','sec-messages']));
ok('chips: null/empty bundle yields no chips (no crash)', chipsFor().length===0 && chipsFor(null).length===0);

// ═══ notifBucket — calm recency buckets ═══
const NOW=Date.parse('2026-07-13T12:00:00Z');
ok('bucket: same day → Today', notifBucket('2026-07-13T01:00:00Z',NOW)==='Today');
ok('bucket: 3 days ago → This week', notifBucket('2026-07-10T12:00:00Z',NOW)==='This week');
ok('bucket: 20 days ago → Earlier', notifBucket('2026-06-23T12:00:00Z',NOW)==='Earlier');
ok('bucket: unparseable date → Earlier (never throws)', notifBucket('not-a-date',NOW)==='Earlier');

// ═══ groupNotifs — ordered, non-empty groups, order preserved within ═══
const G=groupNotifs([
  {label:'a',created_at:'2026-07-13T09:00:00Z'},
  {label:'b',created_at:'2026-07-11T09:00:00Z'},
  {label:'c',created_at:'2026-06-01T09:00:00Z'},
  {label:'d',created_at:'2026-07-13T08:00:00Z'},
],NOW);
ok('group: three buckets in Today→This week→Earlier order',
  JSON.stringify(G.map(g=>g.bucket))===JSON.stringify(['Today','This week','Earlier']));
ok('group: items keep their input order within a bucket',
  G[0].items.length===2 && G[0].items[0].label==='a' && G[0].items[1].label==='d');
ok('group: empty input → no groups', groupNotifs([],NOW).length===0 && groupNotifs(null,NOW).length===0);

// ═══ notifPanelHtml — PS1: a failed read never reads as "all caught up" ═══
ok('panel: a FAILED notifications read renders the honest couldn\'t-check copy',
  notifPanelHtml([],true)==='<p class="nempty">We couldn’t check just now — try again in a moment.</p>');
ok('panel: failed wins even when stale items are still around — no half-truth list',
  notifPanelHtml([{label:'stale',created_at:'2026-07-13T09:00:00Z'}],true).includes('We couldn’t check just now'));
ok('panel: only a SUCCESSFUL empty read may claim "You\'re all caught up"',
  notifPanelHtml([],false)==='<p class="nempty">You’re all caught up — nothing new right now.</p>');
ok('panel: a successful read renders grouped items with their nav hrefs',
  (()=>{const h=notifPanelHtml([{label:'New message',href:'/client.html?support=s1',created_at:new Date().toISOString(),read:false}],false);
    return h.includes('class="ngroup"')&&h.includes('data-nav="/client.html?support=s1"')&&h.includes('New message')&&h.includes('nitem unread');})());

// ═══ sectionForAnchor — notification href anchor → chip section id ═══
ok('anchor: #approvals / #approval-123 → sec-approvals',
  sectionForAnchor('#approvals')==='sec-approvals' && sectionForAnchor('approval-123')==='sec-approvals');
ok('anchor: #files & #deliverable → sec-files',
  sectionForAnchor('#files')==='sec-files' && sectionForAnchor('deliverable-1')==='sec-files');
ok('anchor: #messages → sec-messages', sectionForAnchor('#messages')==='sec-messages');
ok('anchor: #support-99 is not a record section any more → sec-overview (navFromHref opens it in Messages first)', sectionForAnchor('#support-99')==='sec-overview');
ok('anchor: #task-7 → sec-todos, #milestones → sec-milestones, #surveys → sec-surveys',
  sectionForAnchor('#task-7')==='sec-todos' && sectionForAnchor('#milestones')==='sec-milestones' && sectionForAnchor('#surveys')==='sec-surveys');
ok('anchor: unknown / empty → sec-overview', sectionForAnchor('')==='sec-overview' && sectionForAnchor('#whatever')==='sec-overview');

// ═══ firstName — friendly, never guessy ═══
ok('name: user_metadata.name wins', firstName({user_metadata:{name:'Ada Lovelace'},email:'x@y.com'})==='Ada');
ok('name: full_name fallback', firstName({user_metadata:{full_name:'Grace Hopper'}})==='Grace');
ok('name: clean email local-part is capitalized', firstName({email:'maria@shop.com'})==='Maria');
ok('name: dotted email uses first token', firstName({email:'john.doe@shop.com'})==='John');
ok('name: numeric/opaque email → empty (no guessing)', firstName({email:'a1b2c3@shop.com'})==='');
ok('name: no user → empty', firstName(null)==='' && firstName(undefined)==='');
// Nov 10 walk: the greeting read "Good morning, j." — one letter is an initial, not a name
ok('name: a one-letter metadata name falls through to the email', firstName({user_metadata:{name:'j'},email:'maria@shop.com'})==='Maria');
ok('name: an initial with a dot falls through too, and a one-letter email part is no name', firstName({user_metadata:{name:'J.'},email:'j.doe@shop.com'})==='');
ok('name: an all-lowercase name gets its capital; a cased one is left alone', firstName({user_metadata:{name:'ada lovelace'}})==='Ada' && firstName({user_metadata:{name:'McKenzie'}})==='McKenzie');

// ═══ pathSteps — done / current (first open) / upcoming ═══
const MS=[
  {id:'m1',title:'Design',status:'complete',completed_at:'2026-07-01T12:00:00Z'},
  {id:'m2',title:'Build',status:'open',due_date:'2026-07-20'},
  {id:'m3',title:'Launch',status:'open'},
];
const PS=pathSteps(MS);
ok('path: complete → done, first open → current, rest → upcoming',
  JSON.stringify(PS.map(s=>s.state))===JSON.stringify(['done','current','upcoming']));
ok('path: single open milestone → one current step',
  JSON.stringify(pathSteps([{title:'Kickoff',status:'open'}]).map(s=>s.state))===JSON.stringify(['current']));
ok('path: single complete milestone → one done step',
  JSON.stringify(pathSteps([{title:'Kickoff',status:'complete'}]).map(s=>s.state))===JSON.stringify(['done']));
ok('path: empty / null / untitled entries → no steps',
  pathSteps([]).length===0 && pathSteps(null).length===0 && pathSteps([{status:'open'},null]).length===0);

// ═══ pathChevrons — chevron markup, tooltips with dates, aria per variant ═══
const FULL=pathChevrons(PS,false), MINI=pathChevrons(PS,true);
ok('chevrons: one .pstep per step with its state class',
  (FULL.match(/class="pstep /g)||[]).length===3 && FULL.includes('pstep done') && FULL.includes('pstep current') && FULL.includes('pstep upcoming'));
ok('chevrons: full Path narrates itself (role=img + milestone label)',
  FULL.includes('role="img"') && FULL.includes('aria-label="Milestones: '));
// The due date reads as a person writes it, "Jul 20, 2026" (Oct 2026 experience review); the pasted
// copy this suite tested until Dec 13 still gave "2026-07-20".
ok('chevrons: aria narration + tooltips carry the dates (done <date> / due <date>)',
  FULL.includes('Design — done ') && FULL.includes('Build — current, due Jul 20, 2026')
  && MINI.includes('title="Design — done ') && MINI.includes('title="Build — current, due Jul 20, 2026"'));
ok('chevrons: the mini Path is decorative (aria-hidden, no role=img) — F15',
  MINI.includes('aria-hidden="true"') && !MINI.includes('role="img"'));
ok('chevrons: a single milestone renders exactly one chevron (both variants)',
  (pathChevrons(pathSteps([{title:'Kickoff',status:'open'}]),false).match(/class="pstep /g)||[]).length===1
  && (pathChevrons(pathSteps([{title:'Kickoff',status:'open'}]),true).match(/class="pstep /g)||[]).length===1);
ok('chevrons: no steps → an empty full Path with no chevrons', !pathChevrons([],false).includes('pstep'));
ok('mini path html: sr-only progress phrase accompanies the hidden chevrons; empty → \'\'',
  miniPathHtml(MS).includes('class="sr-only"') && miniPathHtml(MS).includes('Milestones: 1 of 3 complete, now at Build.')
  && miniPathHtml([])==='');

// ═══ unreadKeysFrom — Home queue dots from the notifications read-state ═══
const PIDX='11111111-1111-4111-8111-111111111111';
const KEYS=unreadKeysFrom([
  {kind:'approval_requested',href:`/projects/${PIDX}#approval-a1`,read:false},
  {kind:'task_created',href:`/projects/${PIDX}#task-t9`,read:false},
  {kind:'survey_requested',href:`/projects/${PIDX}#surveys`,read:false},
  {kind:'client_action',href:`/projects/${PIDX}`,read:false},
  {kind:'approval_requested',href:`/projects/${PIDX}#approval-a2`,read:true},
  null,
]);
ok('unread: approval / task / surveys anchors produce their row keys',
  KEYS.has('approval-a1') && KEYS.has('task-t9') && KEYS.has('surveys-'+PIDX));
ok('unread: client_action (no task anchor in its href) lights the PROJECT’s to-dos',
  KEYS.has('todos-'+PIDX));
ok('unread: read + null notifications add nothing',
  !KEYS.has('approval-a2') && KEYS.size===4 && unreadKeysFrom(null).size===0);
ok('unread: a read client_action adds no project key',
  !unreadKeysFrom([{kind:'client_action',href:`/projects/${PIDX}`,read:true}]).has('todos-'+PIDX));

// ═══ unreadKeysFrom — slice 5's per-conversation keys (Messages split view) ═══
const MKEYS=unreadKeysFrom([
  {kind:'message',href:`/projects/${PIDX}#messages`,read:false},
  {kind:'support_message',href:'/client.html?support=s-gen',read:false},
  {kind:'support_message',href:`/projects/${PIDX}#support-s-prj`,read:false},
  {kind:'message',href:`/projects/${PIDX}#messages`,read:true},
  {kind:'deliverable_added',href:`/projects/${PIDX}#messages`,read:false},   // wrong kind — no key
]);
ok('unread: a message notification lights its project thread row',
  MKEYS.has('msgs-'+PIDX));
ok('unread: support_message lights its request row from either href shape',
  MKEYS.has('support-s-gen') && MKEYS.has('support-s-prj'));
ok('unread: the conversation keys are kind-gated and skip read items',
  MKEYS.size===3);

// ═══ convRows — the Messages tab's conversation list ═══
// `latest` semantics: a message = fetched with messages; null = fetched, thread
// CONFIRMED empty; key absent = unfetched (beyond the preview cap / fetch failed).
const CPROJ=[{id:'p1',name:'Website redesign'},{id:'p2',name:'Brand refresh'},{id:'p3',name:'Retainer'},null];
const CSUP=[
  {id:'s1',subject:'Logo tweak',status:'open',project_id:null,updated_at:'2026-07-06T00:00:00Z'},
  {id:'s2',subject:'Copy fixes',status:'in_progress',project_id:'p1',updated_at:'2026-07-08T00:00:00Z'},
  null,{},
];
const CROWS=convRows(CPROJ,CSUP,{p1:{created_at:'2026-07-07T00:00:00Z',body:'Welcome aboard!'},p2:null});
ok('conv: one row per project + one per support request; null/id-less entries skipped',
  CROWS.length===5);
ok('conv: sorted newest-activity first; timestamp-less rows sink — fetched-empty before unfetched',
  JSON.stringify(CROWS.map(r=>r.id))===JSON.stringify(['sup:s2','proj:p1','sup:s1','proj:p2','proj:p3']));
ok('conv: a project row carries the latest message as preview + its recency, and no chip (item 179 part three)',
  (()=>{const r=CROWS.find(x=>x.id==='proj:p1');return r.title==='Website redesign'&&r.preview==='Welcome aboard!'&&r.when==='2026-07-07T00:00:00Z'&&r.chip===''&&r.unreadKey==='msgs-p1';})());
ok('conv: only a FETCHED-and-empty thread claims "No messages yet"',
  (()=>{const r=CROWS.find(x=>x.id==='proj:p2');return r.preview==='No messages yet — say hello any time.'&&r.when===''&&r.unfetched===false;})());
ok('conv: an unfetched row (beyond the cap / failed fetch) gets the neutral preview, claims nothing',
  (()=>{const r=CROWS.find(x=>x.id==='proj:p3');return r.preview==='Open this conversation'&&r.when===''&&r.unfetched===true;})());
ok('conv (item 179 part three): a request in progress carries no chip; anything handled says Done',
  (()=>{const r=CROWS.find(x=>x.id==='sup:s2');return r.chip===''&&r.kind==='support'&&r.unreadKey==='support-s2';})()
  && convRows([],[{id:'s3',subject:'Old question',status:'closed',project_id:null,updated_at:'2026-07-01T00:00:00Z'}],{})[0].chip==='Done');
ok('conv (item 179 part three): a service ask reads as the service, Asked until it is handled',
  (()=>{const r=convRows([],[{id:'s4',subject:'Service request: Extra page',status:'open',project_id:null,updated_at:'2026-07-01T00:00:00Z'}],{})[0];return r.kind==='service'&&r.title==='Extra page'&&r.chip==='Asked';})()
  && convRows([],[{id:'s4',subject:'Service request: Extra page',status:'resolved',project_id:null,updated_at:'2026-07-01T00:00:00Z'}],{})[0].chip==='Done');
ok('conv (item 179 part three): each line says who wrote it — you, or the studio by name',
  convRows([],[{id:'s5',subject:'Q',status:'open',project_id:null,updated_at:'2026-07-01T00:00:00Z',last_message:{from:'studio',text:'Done, have a look.'}}],{},'Marlow & Co')[0].preview==='Marlow & Co: Done, have a look.'
  && convRows([],[{id:'s6',subject:'Q',status:'open',project_id:null,updated_at:'2026-07-01T00:00:00Z',last_message:{from:'you',text:'Thanks!'}}],{},'Marlow & Co')[0].preview==='You: Thanks!'
  && convRows([],[{id:'s7',subject:'Q',status:'open',project_id:null,updated_at:'2026-07-01T00:00:00Z',last_message:{from:'studio',text:'Hi'}}],{})[0].preview==='Your studio: Hi');
ok('conv: project-scoped support previews its project name; general previews the studio line',
  CROWS.find(x=>x.id==='sup:s2').preview==='Website redesign'
  && CROWS.find(x=>x.id==='sup:s1').preview==='A conversation with your studio');
ok('conv: support recency prefers last_activity_at (replies never bump updated_at) over updated_at',
  convRows([],[{id:'s9',subject:'X',status:'open',project_id:null,updated_at:'2026-07-01T00:00:00Z',last_activity_at:'2026-07-09T00:00:00Z'}],{})[0].when==='2026-07-09T00:00:00Z'
  && convRows([],[{id:'s9',subject:'X',status:'open',project_id:null,updated_at:'2026-07-01T00:00:00Z'}],{})[0].when==='2026-07-01T00:00:00Z');
ok('conv: empty/null inputs → no rows (no crash)', convRows(null,null,null).length===0);
ok('a bare #support link opens the Messages list, an id opens that conversation', (()=>{const t=Deno.readTextFileSync(new URL('../../client.html', import.meta.url));
  return t.includes("if(sup){openMessagesTo(sup[1]);return;}\n  if(/#support$/i.test(href)){showTab('messages');return;}");})());

// ═══ supportThreadItems — attribution: server `from` field first, author_kind fallback ═══
const STI=supportThreadItems(
  {body:'Could we nudge the logo left?',created_at:'2026-07-05T00:00:00Z',status:'open'},
  [
    {body:'On it — new version tomorrow.',author_kind:'staff',created_at:'2026-07-06T00:00:00Z'},
    {body:'Thanks!',author_kind:'client',created_at:'2026-07-07T00:00:00Z'},
    {body:'ghost',author_kind:'client'},   // no created_at → skipped
  ]);
ok('support thread: the request body is always the requester\'s ("You opened this request")',
  STI.some(i=>i.title==='You opened this request'&&i.body==='Could we nudge the logo left?'));
ok('support thread: staff/system replies attribute to the studio; other kinds to you',
  STI.some(i=>i.title==='Your studio replied'&&i.body==='On it — new version tomorrow.')
  && STI.some(i=>i.title==='You replied'&&i.body==='Thanks!'));
ok('support thread: newest first; dateless replies are skipped',
  STI.length===3 && STI[0].body==='Thanks!' && STI[2].title==='You opened this request');
ok('support thread: a body-less request adds no item; empty msgs fine',
  supportThreadItems({created_at:'2026-07-05T00:00:00Z'},[]).length===0
  && supportThreadItems(null,null).length===0);
ok('support thread: the server’s from field wins over author_kind (the operator IS kind client)',
  (()=>{const it=supportThreadItems({body:'b',created_at:'2026-07-01T00:00:00Z'},[
    {body:'from the studio',author_kind:'client',from:'studio',created_at:'2026-07-02T00:00:00Z'},
    {body:'from me',author_kind:'client',from:'client',created_at:'2026-07-03T00:00:00Z'},
    {body:'old build',author_kind:'staff',created_at:'2026-07-04T00:00:00Z'},
  ]);return it.some(i=>i.title==='Your studio replied'&&i.body==='from the studio')
    &&it.some(i=>i.title==='You replied'&&i.body==='from me')
    &&it.some(i=>i.title==='Your studio replied'&&i.body==='old build');})());
ok('support thread: an unrecognized from falls back to the author_kind heuristic',
  supportThreadItems(null,[{body:'x',author_kind:'staff',from:'bogus',created_at:'2026-07-02T00:00:00Z'}])[0].title==='Your studio replied'
  && supportThreadItems(null,[{body:'y',author_kind:'client',from:'bogus',created_at:'2026-07-02T00:00:00Z'}])[0].title==='You replied');

// ═══ subjectFromMessage — the general composer's first-line-subject rule ═══
ok('subject: the first line becomes the subject',
  subjectFromMessage('Logo question\nWhere is the source file?')==='Logo question');
ok('subject: capped at 60 chars', subjectFromMessage('x'.repeat(80)).length===60);
ok('subject: empty → "New message"', subjectFromMessage('')==='New message' && subjectFromMessage(null)==='New message');

// ═══ msgFromMap + projMsgItem — event-map attribution (author_kind can’t tell sides) ═══
const EVMAP=msgFromMap([
  {kind:'message',detail:{message_id:'mg1',from:'studio'},created_at:'2026-07-05T00:00:00Z'},
  {kind:'message',detail:{message_id:'mg2',from:'client'},created_at:'2026-07-06T00:00:00Z'},
  {kind:'deliverable_added',detail:{title:'x'},created_at:'2026-07-06T00:00:00Z'},
  {kind:'message',detail:{message_id:'mg9',from:'bogus'},created_at:'2026-07-06T00:00:00Z'},
]);
ok('msg map: only message events with a valid from land in the map',
  EVMAP.mg1==='studio' && EVMAP.mg2==='client' && !('mg9' in EVMAP) && Object.keys(EVMAP).length===2);
ok('msg: detail.from=studio wins over author_kind=client (the operator IS kind client)',
  projMsgItem({id:'mg1',author_kind:'client',body:'hi',created_at:'2026-07-05T00:00:00Z'},EVMAP).title==='Your studio sent a message');
ok('msg: detail.from=client → "You sent a message"',
  projMsgItem({id:'mg2',author_kind:'client',body:'hi',created_at:'2026-07-06T00:00:00Z'},EVMAP).title==='You sent a message');
ok('msg: no matching event → the old author_kind heuristic (staff→studio, else you)',
  projMsgItem({id:'zz',author_kind:'staff',body:'hi',created_at:'2026-07-06T00:00:00Z'},EVMAP).title==='Your studio sent a message'
  && projMsgItem({id:'zz',author_kind:'client',body:'hi',created_at:'2026-07-06T00:00:00Z'},EVMAP).title==='You sent a message');
ok('msg: null / missing created_at → null (never a phantom item)',
  projMsgItem(null,EVMAP)===null && projMsgItem({id:'mg1',body:'x'},EVMAP)===null);

// ═══ projEventItem — typed timeline items from bundle events ═══
ok('event: kind=message events are skipped (the real message bodies render instead)',
  projEventItem({kind:'message',detail:{message_id:'mg1',from:'studio'},created_at:'2026-07-05T00:00:00Z'})===null);
ok('event: approval_decided narrates the decision + the side (detail.from)',
  projEventItem({kind:'approval_decided',detail:{decision:'approved',from:'client'},created_at:'2026-07-05T00:00:00Z'}).title==='You approved a change'
  && projEventItem({kind:'approval_decided',detail:{decision:'changes_requested'},created_at:'2026-07-05T00:00:00Z'}).title==='Someone requested changes');
ok('event: deliverable_added → typed file item with the title appended',
  (()=>{const it=projEventItem({kind:'deliverable_added',detail:{title:'Homepage mockup'},created_at:'2026-07-06T00:00:00Z'});return it.type==='file'&&it.title==='Your studio shared a file — Homepage mockup';})());
ok('event: unknown kinds degrade to a capitalized system item; no created_at → null',
  (()=>{const it=projEventItem({kind:'weird_thing',created_at:'2026-07-06T00:00:00Z'});return it.type==='system'&&it.title==='Weird thing';})()
  && projEventItem({kind:'note'})===null);

const passed=results.filter(r=>r.p).length, failed=results.length-passed;
console.log(`\n════ PORTAL UX HELPERS: ${passed}/${results.length} PASSED ════`);
if(failed) Deno.exit(1);
