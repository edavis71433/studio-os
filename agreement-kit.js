// ── The agreement kit: one copy for the Pipeline and the client's page (round ten, builder item 807) ──
// Moved here from pipeline.html word for word, so the client's page (crm.html) can draft the agreement from
// the proposal they accepted, check it and send it where the job started, with the same guards. Pipeline
// loads it before its own script; the client's page loads it on the first Check and send. Plain top-level
// declarations, as they were on the Pipeline, so its code reads them unchanged. The pure suites that run
// these mirrors read this file with pipeline.html (agreement_packages, doc_placeholders, proposal_schedule…).
// Nothing here sends or saves: the page posts the draft and sends it with its own confirm.

// the shell's one money format (shell-kit.js ddsMoney): "$1,250", "$1,234.50". A deal's value is 0 until
// someone sets it, so money() leaves zero blank and a total that can really be nothing says '$0' itself
const money=(c)=>c?ddsMoney(c):'';

// A proposal's optional discount/tax + revise trail ride ONE reserved element in
// its line_items (see lib/sales_lifecycle.ts). Split it out and mirror the pure
// computeProposalTotals so the drawer's total/breakdown match the document + the
// client's public view exactly (subtotal − discount + tax, never negative).
const PROP_META='__meta__';
const splitPropLI=(raw)=>{const a=Array.isArray(raw)?raw:[];const items=a.filter(el=>!(el&&typeof el==='object'&&PROP_META in el));const me=a.find(el=>el&&typeof el==='object'&&PROP_META in el);return{items,meta:(me&&me[PROP_META])||{}};};
// sales item 185 (mirrors lib/sales_lifecycle.ts quarterQty and lineCents): halves and quarters, each line rounded to the cent once
const qtyQ=(v)=>{if(v===''||v==null)return null;const n=Number(v);if(!isFinite(n))return null;const q=Math.round(n*4);return Math.abs(n*4-q)>1e-6?null:q/4;};
const lineC=(q,u)=>Math.max(0,Math.round(Math.max(0,qtyQ(q)??(Math.round((Number(q)||0)*4)/4))*Math.max(0,Math.trunc(Number(u))||0)));
const propTotals=(raw)=>{const {items,meta}=splitPropLI(raw);const sub=items.reduce((n,i)=>n+lineC(i.qty,i.unit_cents),0);let disc=0;if(meta.discount){disc=meta.discount.mode==='percent'?Math.round(sub*Math.min(100,Math.max(0,meta.discount.value))/100):Math.trunc(meta.discount.value);}disc=Math.max(0,Math.min(disc,sub));const post=sub-disc;const tp=(meta.tax_pct!=null&&isFinite(+meta.tax_pct))?Math.min(100,Math.max(0,+meta.tax_pct)):0;const tax=Math.round(post*tp/100);return{items,meta,subtotal:sub,discount:disc,tax:tax,total:Math.max(0,post+tax)};};
// sales item 106: a proposal paid in parts (mirrors lib/proposal_schedule.ts scheduleAmounts and partWhen by hand;
// tests/presence/proposal_schedule_test.mjs runs both against each other)
function schedAmounts(parts,total){if(parts.length&&parts.every(p=>Number.isInteger(p.cents)))return parts.map(p=>p.cents);const t=Math.max(0,Math.trunc(Number(total))||0);const out=parts.map(p=>Math.floor(t*p.pct/100));if(out.length)out[out.length-1]=t-out.slice(0,-1).reduce((n,x)=>n+x,0);return out;}
const PART_MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function partWhen(p){if(p.when==='sign')return 'When you sign the agreement';if(p.when==='date'&&p.date){const [y,m,d]=p.date.split('-').map(Number);return 'Due '+PART_MONTHS[(m||1)-1]+' '+d+', '+y;}if(p.when==='days'&&p.days)return 'Due '+p.days+' day'+(p.days===1?'':'s')+' after you sign';return 'Due when the work is done';}
// sales item 106: the agreement says the same as the parts. Mirrors lib/proposal_schedule.ts partsIntoAgreement;
// tests/presence/proposal_schedule_test.mjs runs both on every package and compares them.
const HALF_PASSAGES={cover:'Payment:        50% deposit ({{deposit_amount}}) to begin · 50% ({{balance_amount}}) due before launch',table:'Deposit due at signing, 50 percent                      {{deposit_amount}}\nBalance due at launch, 50 percent                       {{balance_amount}}',fee:'The project fee of {{deal_value}} is paid in two parts. Fifty percent, or {{deposit_amount}} , is due at signing and before work begins. The remaining fifty percent, or {{balance_amount}} , is due at launch. The site goes live once the balance is received.',terms:'A non-refundable deposit of 50% of the total project fee is due before work begins. The remaining 50% is due upon project completion, prior to live site launch, DNS transfer, or handoff of final files.'};
const HALF_AND_HALF_RE=/50% deposit|deposit of 50%|Fifty percent, or|Deposit due at signing, 50 percent|Balance due at launch, 50 percent/;
function partPhrases(p){if(p.when==='sign')return{short:'when you sign',clause:'at signing and before work begins',terms:'upon signing'};if(p.when==='date'&&p.date){const d='by '+new Date(p.date+'T00:00:00Z').toLocaleDateString('en-US',{year:'numeric',month:'long',day:'numeric',timeZone:'UTC'});return{short:d,clause:d,terms:d};}if(p.when==='days'&&p.days){const n=p.days+' day'+(p.days===1?'':'s');return{short:n+' after you sign',clause:n+' after signing',terms:n+' after signing'};}return{short:'when the work is done',clause:'at launch',terms:'upon project completion, prior to live site launch, DNS transfer, or handoff of final files'};}
function partsPassages(parts,totalCents){const total=Math.max(0,Math.trunc(Number(totalCents))||0);const amounts=schedAmounts(parts,total);const wc=[total,...amounts].some(c=>c%100!==0);const m=c=>docMoney(c,wc);const n=parts.length;const ph=parts.map(partPhrases);const pad=l=>l+' '.repeat(Math.max(2,56-l.length));const sums=parts.length>0&&parts.every(p=>Number.isInteger(p.cents));const terms=parts.map((p,i)=>(sums?m(amounts[i]):p.pct+'%')+' '+ph[i].terms);const sep=terms.some(t=>t.includes(','))?'; ':', ';const words=['','one','two','three','four','five','six'];if(n===1)return{cover:'Payment:        '+m(total)+' in full when you sign',table:pad('Paid in full at signing')+m(total),fee:'The project fee of '+m(total)+' is paid in full at signing and before work begins.',terms:'The total project fee is due in full upon signing, before work begins.'};
  return{cover:'Payment:        In '+n+' parts: '+parts.map((p,i)=>(sums?m(amounts[i]):p.pct+'% ('+m(amounts[i])+')')+' '+ph[i].short).join(' · '),table:parts.map((p,i)=>pad('Part '+(i+1)+' of '+n+', '+ph[i].short+(sums?'':', '+p.pct+' percent'))+m(amounts[i])).join('\n'),fee:'The project fee of '+m(total)+' is paid in '+(words[n]||n)+' parts. '+parts.map((p,i)=>'Part '+(i+1)+', '+(sums?'':p.pct+' percent or ')+m(amounts[i])+', is due '+ph[i].clause+'.').join(' ')+' The site goes live once every part due by launch is received.',terms:'The total project fee is paid in '+n+' parts: '+(n===2?terms.join(' and '):terms.slice(0,-1).join(sep)+sep+'and '+terms[n-1])+'.'+(parts[0].when==='sign'?' The first part is a non-refundable deposit due before work begins.':'')};}
// sales item 349: a plan by the month or year, in the agreement. Mirrors lib/proposal_schedule.ts planIntoAgreement
function planIntoAgreement(text,plan,oneTimeCents){let out=String(text==null?'':text);const c=Math.max(0,Math.round(Number(plan&&plan.cents)||0)),every=plan&&plan.every==='year'?'year':plan&&plan.every==='month'?'month':'';if(!c||!every)return{text:out,changed:0};const yr=Math.max(0,Math.round(Number(plan.also&&plan.also.cents)||0)),each=yr?'month and year':every,m=docMoney(c,c%100!==0)+(yr?' a month and '+docMoney(yr,yr%100!==0)+' a year':''),label=String((plan&&plan.label)||'').replace(/\s+/g,' ').trim().slice(0,80)||(every==='year'?'yearly plan':'monthly plan'),Label=label.charAt(0).toUpperCase()+label.slice(1),the='the '+label.replace(/^the\s+/i,''),The='T'+the.slice(1),per=yr?m:m+' a '+every,pad=(l)=>l+' '.repeat(Math.max(2,56-l.length));let changed=0;const swap=(a,b)=>{const was=out;out=typeof a==='string'?out.split(a).join(b(a)):out.replace(a,(hit)=>b(hit));if(out!==was)changed++;};
  if(!(Math.round(Number(oneTimeCents)||0)>0)){swap(/^Project fee: {4}\{\{deal_value\}\} \(flat\)$/m,()=>`Plan:           ${per} (${label})`);swap(HALF_PASSAGES.cover,()=>`Payment:        ${per}, from when the plan starts. No deposit.`);swap(HALF_PASSAGES.table,()=>pad(`${Label}, each ${each}`)+m);swap(HALF_PASSAGES.fee,()=>`There is no one-time project fee and no deposit. ${The} is ${per}, paid each ${each} from when it starts.`);swap(HALF_PASSAGES.terms,()=>`There is no deposit. ${The} of ${per} is paid each ${each} in advance.`);swap(/^Project fee {2,}\$0(\.00)?$/m,()=>pad(`${Label}, each ${each}`)+m);
    // sales item 370 (money-r10): the ending terms and the kickoff named a deposit too; "The The project" (as lib/proposal_schedule.ts)
    swap('(b) the initial deposit is non-refundable;',()=>'(b) plan payments already made are non-refundable;');swap(' If Studio terminates without cause, Client receives a pro-rata refund of any unused deposit.',()=>` If Studio terminates without cause, Client receives a pro-rata refund of the plan payment for the rest of the current ${yr?'month or year':every}.`);swap(/Agreement signed, deposit received,/g,()=>'Agreement signed, plan started,');}
  else{swap(/^Project fee: {4}\{\{deal_value\}\} \(flat\)$/m,(hit)=>`${hit}, then ${per}`);swap(' The site goes live once the balance is received.',(hit)=>`${hit} Then ${the} is ${per}, paid each ${each} from when it starts.`);swap(' is paid in full at signing and before work begins.',(hit)=>`${hit} Then ${the} is ${per}, paid each ${each} from when it starts.`);swap(' The site goes live once every part due by launch is received.',(hit)=>`${hit} Then ${the} is ${per}, paid each ${each} from when it starts.`);}
  return{text:out,changed};}
function partsIntoAgreement(text,parts,totalCents){let out=String(text==null?'':text);if(!parts||!parts.length||!(Math.trunc(Number(totalCents))>0))return{text:out,changed:0,left:false};const next=partsPassages(parts,totalCents);let changed=0;for(const k of Object.keys(HALF_PASSAGES)){if(out.includes(HALF_PASSAGES[k])){out=out.split(HALF_PASSAGES[k]).join(next[k]);changed++;}}return{text:out,changed,left:HALF_AND_HALF_RE.test(out)};}
// the parts of the proposal an agreement goes with: the accepted one, else the newest sent or drafted (the server's proposalSchedule)
function dealParts(proposals,agree){if(agree)return Array.isArray(agree.parts)&&agree.parts.length?{parts:agree.parts,total:agree.total_cents,many:agree.count>1}:null;const list=(proposals||[]).filter(p=>!splitPropLI(p.line_items).meta.superseded_by).sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||'')));const p=list.find(x=>x.status==='accepted')||list.find(x=>x.status==='sent')||list.find(x=>x.status==='draft');const sch=p&&splitPropLI(p.line_items).meta.schedule;return Array.isArray(sch)&&sch.length?{parts:sch,total:propTotals(p.line_items).total}:null;}

// "2026-08-01" → "Aug 1, 2026" — people read dates, not database strings
// A date with no time is the day it says. A moment (an accept, a withdrawal, an estimate's last minute) is kept in UTC, so
// it is told as the studio's own day (docTz; Pacific when there is none, as the Effective date is): at 4:12 PM in Burbank
// its first ten characters are already tomorrow, and an agreement to sign said "accepted on Dec 22" on Dec 21 (sales item 345)
const niceDay=(s,tz)=>{const v=String(s||''),t=/^\d{4}-\d{2}-\d{2}[T ]\d{2}:/.test(v)?new Date(v):null;
  if(t&&isFinite(t)){const f=(z)=>t.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:z});try{return f(String(tz||'').trim()||'America/Los_Angeles');}catch(_){return f('America/Los_Angeles');}}
  const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(v);return m?new Date(+m[1],+m[2]-1,+m[3]).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}):String(s||'');};

// ── Document placeholders — the CLIENT-SIDE mirror of lib/doc_placeholders.ts ─
// Kept in sync by hand, exactly like PIPELINE_GUIDANCE above. This matters: the
// agreement form posts its body VERBATIM (the server only fills placeholders on
// the draft-from-a-saved-template path), so anything seeded into the textarea
// must ALREADY be filled — otherwise a client receives literal {{tokens}} in a
// document they're being asked to sign. Missing data degrades to a readable
// bracket ("[project fee]"), never to a misleading $0.
// There is NO deliberate difference from the server copy — the two must agree
// output-for-output, and tests/presence/doc_placeholders_test.mjs §7 EXECUTES
// this mirror and compares it against buildPlaceholderValues() to keep it that
// way. {{today}} is the contract's Effective date, so both tell it on the studio's own day, in
// the zone the deal read names (studio_tz; Pacific when the studio has none): the same deal
// drafted from the empty form (this code) and from a saved template (the server) carry one date.
// It was UTC on both, and at 10:30 PM on Nov 29 in Burbank that was November 30 (sales item 270).
// A server from before studio_tz: the browser's own zone, the owner's, better than London's.
const docMoney=(cents,forceCents)=>{const v=cents/100;return '$'+v.toLocaleString('en-US',(!forceCents&&Number.isInteger(v))?{minimumFractionDigits:0}:{minimumFractionDigits:2,maximumFractionDigits:2});};
function docPlaceholderValues(d,c,biz,now,tz){
  const name=((c&&c.name)||'').trim(), company=((c&&c.company)||'').trim();
  const cents=Math.trunc(Number(d&&d.expected_value_cents))||0, has=cents>0;
  const dep=Math.round(cents/2), bal=cents-dep;
  const wc=[cents,dep,bal].some(x=>x%100!==0);   // the trio agrees on precision
  const studio=String(biz||'').trim()||'Davis Digital Studio';   // ONE identity, two casings
  return {
    client_name:name||'the client',
    client_company:company||name||'the client',
    deal_title:String((d&&d.work)||'').trim()||'the project',   // sales item 488: the client's name for the work (workOf), never the deal's title
    deal_value:has?docMoney(cents,wc):'[project fee]',
    deposit_amount:has?docMoney(dep,wc):'[50% deposit]',
    balance_amount:has?docMoney(bal,wc):'[50% balance]',
    today:(()=>{const f=(z)=>(now||new Date()).toLocaleDateString('en-US',{year:'numeric',month:'long',day:'numeric',timeZone:z});try{return f(String(tz||'').trim()||'America/Los_Angeles');}catch(_){return f('America/Los_Angeles');}})(),
    studio_name:studio,
    studio_name_upper:studio.toUpperCase(),
  };
}
const docTz=(data)=>(data&&typeof data.studio_tz==='string')?data.studio_tz:((()=>{try{return Intl.DateTimeFormat().resolvedOptions().timeZone||'';}catch(_){return '';}})());   // sales item 270
const fillDocPlaceholders=(text,vals)=>{let out=String(text==null?'':text);for(const k of Object.keys(vals)){out=out.replace(new RegExp('\\{\\{\\s*'+k+'\\s*\\}\\}','g'),()=>vals[k]);}return out;};
// Sales item 144 (Nov 22 2026 review): the price the agreement prints is the proposal the client
// has seen (accepted first, else sent; never a draft or a revised-away one), the same rule the
// server's dealPriceCents uses; the deal's typed value only when there is no such proposal. The
// deal typed at $3,000 with a proposal accepted at $3,450 got an agreement for $3,000.
function proposalOf(proposals){
  const list=(proposals||[]).filter(p=>p&&!splitPropLI(p.line_items).meta.superseded_by).sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||'')));
  return list.find(x=>x.status==='accepted')||list.find(x=>x.status==='sent')||null;
}
// sales item 331: the first year of a plan that follows a proposal's price (12 months, or one year), which accepting
// adds to the deal's value; 0 with no plan
function planYearCents(p){const r=p&&splitPropLI(p.line_items).meta.recurring,c=r?Math.trunc(Number(r.cents))||0:0;return c>0?(r.every==='year'?c:c*12):0;}
function proposalPriceCents(proposals,agree){
  if(agree)return agree.total_cents>0?agree.total_cents:null;   // sales item 373
  const p=proposalOf(proposals);
  if(!p)return null;
  const t=Math.trunc(Number(propTotals(p.line_items).total))||0;
  return t>0?t:null;
}
// the deal as the filler should see it: its value replaced by the proposal's total when there is one
function dealForDocs(d,proposals,agree){d=Object.assign({},d,{work:workOf(proposals,agree)});const c=proposalPriceCents(proposals,agree);if(c)return Object.assign({},d,{expected_value_cents:c});return agree||planYearCents(proposalOf(proposals))?Object.assign({},d,{expected_value_cents:0}):d;}   // sales item 331: a plan alone is no project fee
// Before Send: the deal's typed value differs from the proposal the agreement is priced from
async function confirmPriceMismatch(d,proposals,agree){
  const c=proposalPriceCents(proposals,agree);const typed=Math.trunc(Number(d&&d.expected_value_cents))||0;
  const fy=agree?agree.value_cents-agree.total_cents:planYearCents(proposalOf(proposals));   // sales item 331: the value an accept set counts the plan's first year
  if(!c||!typed||typed===c||typed===c+fy)return true;
  // sales items 371, 373: accepting sets the value from every accepted proposal on the deal, and this agreement may be for some of them
  if(typed===(proposals||[]).filter(p=>p&&p.status==='accepted'&&!splitPropLI(p.line_items).meta.superseded_by).reduce((n,p)=>n+propTotals(p.line_items).total+planYearCents(p),0))return true;
  // sales item 234: accepting sets the deal's value and its history keeps the old one, so the value follows
  // while the proposal is out; once they have accepted it, the value was changed after that and stays as typed
  const yes=(proposals||[]).some(p=>p&&p.status==='accepted'&&!splitPropLI(p.line_items).meta.superseded_by);
  return ddsConfirm({title:'The deal’s value doesn’t match the proposal',text:'The agreement and its deposit are priced from the '+(agree&&agree.count>1?agree.count+' proposals they accepted':'proposal the client saw')+' ('+money(c)+'). The deal’s value in Details says '+money(typed)+'.\n\n'+(yes?'They accepted the '+(agree&&agree.count>1?'proposals':'proposal')+' at '+money(c)+'. If that is right, send it as it is.':'If the proposal is right, send it as it is. When they accept, the deal’s value becomes '+money(c+fy)+(fy?', the first year of its plan included':'')+', and its history keeps the old one.')+' If the deal is right, send a revised proposal first.',yes:'Send at '+money(c),danger:true});
}

/* ==== agreement packages: start (extracted + EXECUTED by tests/presence/agreement_packages_test.mjs) ==== */
// ── The studio's standard agreement — ONE PER PACKAGE ───────────────────
// There used to be exactly one agreement, and its cover page hardcoded
// "Package: Custom + Photography" along with that package's what's-included and
// not-included lists. Every deal got that document whatever was actually sold,
// so a Growth client signed a page promising art-directed photography they were
// never buying. The fix is one agreement PER PACKAGE, and the scope of work
// lives INSIDE it: cover page → scope of work → legal terms. One document, one
// signature — there is no second scope PDF to lose.
//
// The LEGAL TERMS (sections 1-19) are this ONE const, spliced into every
// package. Never copied. Two packages whose §12 kill fee differs by a word are
// two different contracts and nobody chose the difference;
// tests/presence/agreement_packages_test.mjs demands byte-identity.
//
// It's plain text on purpose — sign.html, lib/documents.ts and the Document of
// Record all render an escaped body under `pre-wrap`, and sign.html is bound to
// content_hash integrity, so ALL formatting lives in this text and nowhere else.
// Every word stays editable in the form before anything is saved or sent.
const DDS_AGREEMENT_LEGAL=`PROJECT AGREEMENT

This Project Agreement ("Agreement") is entered into between {{studio_name}} ("Studio") and the client identified in the project portal ("Client") (individually and collectively referred to as “Party” or “Parties”). By signing this Agreement in the client portal, Client agrees to be bound by its terms.

1. SCOPE OF WORK

Studio agrees to provide web design, search engine optimization (SEO) strategy, and related digital services as described in the project proposal or scope of work document provided to Client. The proposal specifies the exact page count and deliverables included in the project.
Included copywriting: Clear, SEO-aware website copy for the number of core pages stated in the proposal (typically up to seven (7) pages for a custom build, such as Home, About, Services, Contact, and related core pages). Copy is written from the Client's intake questionnaire, existing materials, and the discovery conversation.
Copywriting quoted separately: Blog posts or article programs, long-form sales pages, product descriptions for e-commerce catalogs, email or advertising campaigns, scripts, customer-interview-based case studies, and substantial rewrites of Client-supplied copy beyond light editing.
Any services, features, or deliverables not expressly included in the agreed scope constitute "out-of-scope work" and will be quoted separately in writing before proceeding. Studio reserves the right to decline out-of-scope requests.

2. PAYMENT TERMS

A non-refundable deposit of 50% of the total project fee is due before work begins. The remaining 50% is due upon project completion, prior to live site launch, DNS transfer, or handoff of final files. All payments are due within 7 days of invoice. Invoices unpaid after 14 days will result in a pause in work. Invoices unpaid after 30 days accrue interest at 1.5% per month (18% per annum). Client is responsible for any collection costs or attorney fees incurred by Studio to recover unpaid amounts.

3. REVISIONS

Each project includes two (2) rounds of revisions per major deliverable. For purposes of this Agreement, the "major deliverables" are: (a) the initial design concept or mockup; (b) the built-out pages prior to launch; and (c) the final pre-launch site. Each of these may be revised up to two (2) times. Revisions are defined as reasonable modifications within the original scope — not new features, new pages, or changes in creative direction. Additional revision rounds, or revisions requested after final approval of a deliverable, are billed at $95/hour. All revision requests must be submitted through the client portal within 7 calendar days of delivery. Requests submitted after this window may be treated as new work.

4. TIMELINE & DELAYS

Project timelines are estimates based on timely Client participation. Studio's timeline obligations are contingent on Client providing required content, feedback, approvals, and access within 5 business days of each request. Client-caused delays extending the project by more than 14 calendar days will result in a revised delivery date. Projects inactive for 30 or more days due to Client non-response will be closed and restarted upon request and at Studio's discretion, subject to a restart fee.

5. CLIENT RESPONSIBILITIES

Client agrees to: (a) provide all required content, assets, brand materials, and login credentials in a timely manner; (b) ensure all content provided is accurate and does not infringe on third-party rights; (c) designate one point of contact for approvals; (d) respond to requests within 5 business days. Studio is not responsible for errors, omissions, or delays caused by incomplete or inaccurate client-provided content.

6. INTELLECTUAL PROPERTY

Upon receipt of full and final payment, Client owns all custom design and an irrevocable license to use Studio’s copy and code created specifically for this project. Studio retains the right to display completed work in its portfolio and marketing materials unless Client requests otherwise in writing. Studio retains ownership of all pre-existing tools, frameworks, methodologies, and templates used in the project.
Client agrees to assign to the Studio, for no additional consideration, the rights, title, and interest to all documents, work product, and other materials that are delivered under this Agreement (collectively, the "Deliverables") and all other writings, technology, inventions, discoveries, processes, techniques, methods, ideas, concepts, research, proposals, and materials, and all other work product of any nature whatsoever, that are created, prepared, produced, authored, edited, modified, conceived, or reduced to practice in the course of performing the Services (collectively, and including the Deliverables, "Work Product"), and all patents, copyrights, trademarks (together with the goodwill symbolized thereby), trade secrets, know-how, and other confidential or proprietary information, and other intellectual property rights (collectively "Intellectual Property Rights") therein, including the right to sue, counterclaim, and recover for all past, present, and future infringement, misappropriation, or dilution thereof.
The Studio is and will remain, the sole and exclusive owner of all right, title, and interest in and to any documents, specifications, data, know-how, methodologies, software, and other materials provided to you by the Studio ("Studio Materials"), and all Intellectual Property Rights therein. Client has no right or license to reproduce or use any Studio Materials except solely during the Term to the extent necessary to perform obligations under this Agreement. All other rights in and to the Studio Materials are expressly reserved by the Studio.
Client Data. Client retains ownership of its pre-existing data and materials (“Client Data”), and grants Studio a worldwide, royalty-free, non-exclusive license to use, reproduce, modify, analyze, and create derivative works from Client Data as necessary to perform the Services, to improve or enhance Studio’s service offerings, and for internal analytics, quality assurance, and recordkeeping. Studio will maintain commercially reasonable administrative, technical, and physical safeguards to protect Client Data. Client acknowledges that Services involve communications, digital tools, and third-party platforms outside Studio’s control, and Studio does not guarantee absolute security, uninterrupted availability, or error-free transmission of Client Data. Client is solely responsible for ensuring it has all rights, permissions, and consents necessary to provide Client Data to Studio and all such Client Data does not infringe, misappropriate, or violate any rights of third parties and is accurate, complete, and lawful for the intended use.

7. THIRD-PARTY TOOLS & PLATFORMS

Client's project may rely on third-party platforms including but not limited to web hosting, payment processors, form services, email providers, analytics tools, and content management systems. Studio is not responsible for downtime, pricing changes, feature removals, data loss, or policy changes by any third party. Additional work required due to third-party changes is subject to separate billing.

8. RESULTS DISCLAIMER

Studio makes no guarantees of specific search engine rankings, traffic levels, lead volumes, or revenue outcomes. SEO and digital marketing results vary based on industry competition, geographic market, content quality, client business factors, and Google algorithm changes. Any projections shared are illustrative only and do not constitute financial forecasts or guarantees.

9. CONFIDENTIALITY

Both parties agree to keep the other's proprietary business information, pricing, and client data confidential. Studio will not share Client logins, business data, or confidential information with third parties, except as required to deliver the project (e.g., hosting platforms). Each Party agrees to use the Confidential Information of the other Party solely for the purposes of this Agreement. "Confidential Information" excludes information that was already known, becomes publicly available, is lawfully obtained from another source, or is independently developed. The receiving Party will restrict access to Confidential Information to those with a need to know and will ensure they are bound by confidentiality obligations as protective as those in this Agreement. The receiving Party will not disclose Confidential Information to third parties without the disclosing Party's written consent, except when required by law, in which case prior notice will be provided. The confidentiality obligations will survive the termination or expiration of this Agreement and apply to all discussions concerning potential business arrangements, including proposals, quotes, and negotiations.

10. LIMITATION OF LIABILITY

In no event shall studio be liable to client or to any third party for any loss of use, revenue, or profit or loss of data or diminution in value, or for any consequential, incidental, indirect, exemplary, special, or punitive damages whether arising out of breach of contract, tort (including negligence), or otherwise, regardless of whether such damage was foreseeable and whether or not company has been advised of the possibility of such damages, and notwithstanding the failure of any agreed or other remedy of its essential purpose. in no event shall studio’s total liability exceed the fees paid by client to studio under this agreement in the twelve (12) months immediately preceding the event giving rise to the claim; provided however such limitation shall not apply to damages arising out of a party’s indemnification obligations.

11. Severability.  If any provision in this Agreement is held invalid or unenforceable, in whole or in part, the remainder of the provisions or enforceable parts of this Agreement shall not be affected, and shall be enforced to the fullest extent permitted by law.

12. TERMINATION & KILL FEE

Either party may terminate this Agreement with 7 days written notice. If Client terminates after work has begun: (a) all work completed to date will be invoiced at the pro-rata project rate or hourly rate of $95/hour, whichever is greater; (b) the initial deposit is non-refundable; (c) a kill fee equal to 25% of the remaining unbilled balance is due upon termination to cover lost scheduling and opportunity cost. If Studio terminates without cause, Client receives a pro-rata refund of any unused deposit. Completed deliverables will be provided to Client upon payment of all outstanding amounts.

13. INDEPENDENT CONTRACTOR RELATIONSHIP

In the performance of this Agreement, Studio will act as, and for all purposes hereunder shall be considered, an independent contractor, and neither Studio nor any of its employees or agents shall be considered an employee or agent of Client.

14. FORCE MAJEURE

Neither party shall be in default if performance is delayed or prevented by circumstances beyond reasonable control, including illness, family emergency, natural disaster, government action, or internet infrastructure failure. The affected party shall notify the other within 5 business days and make reasonable efforts to resume performance.

15. INDEMNIFICATION

Client Indemnification. Client shall indemnify, defend, and hold harmless Studio and its officers, directors, employees, agents, successors, and assigns from and against any and all losses, damages, liabilities, deficiencies, claims, actions, judgments, settlements, interest, awards, penalties, fines, costs, or expenses of whatever kind, including reasonable attorneys’ fees (collectively, "Losses"), arising out of or relating to: (i) any materials or information provided by Client to Studio for use in connection with the Services, including any allegation that such materials infringe or misappropriate the intellectual property rights of a third party or are false, misleading, or otherwise unlawful; (ii) any subpoena, discovery request, investigation, inquiry, enforcement action, or other legal or governmental process relating to Client, its business, products, services, or public communications; (iii) Client’s gross negligence, willful misconduct, or breach of this Agreement; (iv) any public statements, disclosures, claims, content, or messaging created, approved, or supplied by Client; or (v) any reputational, publicity, crisis, or media-related fallout arising from strategies or tactics approved by Client.
Studio Indemnification. Studio shall indemnify, defend, and hold harmless Client and its officers, directors, employees, agents, successors, and assigns from and against any and all Losses arising out of or relating to: (i) any Deliverables or Services that, as provided by Studio and without Client modification, infringe the intellectual property rights of a third party; provided that the Deliverables were used by Client strictly in accordance with this Agreement or (ii) Studio’s gross negligence, willful misconduct, or breach of this Agreement.

16. NOTICE OF INDEMNIFICATION

Party seeking indemnification hereunder (the "Indemnified Party") shall promptly notify the other Party (the "Indemnifying Party") in writing of any claim, action, or demand for which indemnity is sought within thirty (30) days of its receipt thereof.  The provisions of this section will survive the termination of this Agreement.

17. DISPUTE RESOLUTION

The parties agree to attempt to resolve any dispute amicably and to meet and confer through good-faith negotiation for a minimum period of thirty (30) days from the initial notice of any alleged loss or claim before pursuing formal remedies. If negotiation fails, disputes shall be resolved by binding arbitration in Los Angeles County, California, under the rules of the American Arbitration Association, unless the amount in dispute qualifies for California Small Claims Court in which case either party may elect small claims jurisdiction.

18. GOVERNING LAW

This Agreement is governed by the laws of the State of California, without regard to its conflict of law provisions. Venue for any proceedings shall be Los Angeles County, California.

19. ENTIRE AGREEMENT

This Agreement, together with any project proposal or scope of work document, constitutes the entire agreement between the parties regarding the project and supersedes all prior discussions and representations. Modifications must be in writing and agreed to by both parties. Signed acknowledgment in the client portal constitutes a legally binding and valid electronic signature in accordance with applicable law.

ACKNOWLEDGMENT

IN WITNESS WHEREOF, the parties have signed this Agreement as of the date set forth below:

________________________________               ________________________________
{{studio_name}}                                         [Client Name / Title]
Date: ____________                                         Date: ____________`;

// ── The packages, in offer order ──────────────────────────────────
// Each entry is { label, cover, scope } — the cover page (whose "Package:" line
// must read the label) and, where the package has one, the scope of work that
// goes between the cover and the legal terms. `body` is ASSEMBLED below.
//
// Every scope is Eric's standard skeleton: general prose verbatim from his own
// documents, with the industry-specific parts left as [BRACKETED] fill-in
// points he completes per client. That is deliberate and load-bearing — a salon
// must never receive a contract promising Tock reservations and a wine club.
// unfilledBlanks() below counts what's still unfilled, and the deal page warns
// before sending. Every money figure prints through {{deal_value}} /
// {{deposit_amount}} / {{balance_amount}} (depositSplit is the one source of
// the 50/50 split) — never a typed-in number.
//
// Provenance — every promise traces to a document Eric published:
//   growth ............ a real client's Growth scope of work, generalized
//   custom_photography  his Custom + Photography agreement docx (cover lists +
//                       §1 copywriting), plus the tier as published on
//                       pricing-estimator.html (shot list, GA4, keyword research)
//   template_build .... the published tier: pricing.html (web design card) and
//                       pricing-estimator.html's Template/starter tier. The SEO
//                       Strategy add-on is still an OPEN decision with Eric, so
//                       the scope carries it only as a bracketed optional block
//                       — never a baked-in promise.
//
// EXTENSION POINT — adding a package is adding one entry here: a label, a cover
// page whose "Package:" line matches it, and (optionally) a scope. Nothing else
// changes: the chooser, the seeding and the tests all read this map.
const DDS_AGREEMENT_PACKAGES={
  growth:{label:'Growth',cover:`{{studio_name_upper}}
Project Agreement & Scope of Work

PROJECT SUMMARY

Studio:         {{studio_name}}
Client:         {{client_company}}
Project:        {{deal_title}}
Package:        Growth
Project fee:    {{deal_value}} (flat)
Payment:        50% deposit ({{deposit_amount}}) to begin · 50% ({{balance_amount}}) due before launch
Revisions:      2 rounds included — see Scope of Work §6 and Agreement §3
Timeline:       Estimate confirmed at discovery; depends on timely client input
Effective date: {{today}}

This is one document and one signature. The scope of work below says exactly what is being built; the Project Agreement that follows it sets the terms that govern the work.`,scope:`SCOPE OF WORK — GROWTH PACKAGE

This document defines exactly what is being built, what it costs, what each of us is responsible for, and how the project runs from start to finish. It replaces the proposal for the purpose of describing the work, and it is the reference we both come back to if a question comes up later.

Please read it before signing. If anything here does not match what you expected, tell me now rather than after we start. Changing scope on paper is easy. Changing it mid build is not.

1. THE PACKAGE

Growth package, as presented in the [MONTH YEAR] proposal.

Growth package, one time project fee                    {{deal_value}}
Deposit due at signing, 50 percent                      {{deposit_amount}}
Balance due at launch, 50 percent                       {{balance_amount}}

The project fee is fixed. It does not change based on how many hours the work takes. It changes only if you and I agree in writing to add something that is not described in this document.

2. WHAT GETS BUILT

Everything below is included in the Growth package fee.

THE SITE BUILD

New website — Built on [PLATFORM] . Set up and configured by me. You can update it yourself afterward without touching code.

Your branding applied — Your colors, fonts, and logo applied across every page so the site does not look like the stock template.

Five core pages — [LIST THE FIVE CORE PAGES] . Written and built specifically for you.

[KEY CONTENT ITEM — e.g. a real text menu, a services list, a treatment list] — Presented as live, readable text rather than photo scans, so Google can read and rank it.

[BOOKING OR ENQUIRY INTEGRATION — e.g. Tock, Calendly, your booking system] — Placed on every page and wired to your account so customers can act from anywhere on the site.

Contact form — A form block, configured and tested so inquiries reach the inbox you specify.

Custom 404 page — A branded page when someone hits a broken link, designed to keep visitors on the site rather than dumping them on the platform default.

Two revision rounds — Two rounds of consolidated feedback before launch. See section 6.

Launch walkthrough video — A recorded video showing you how to update your own content after launch.

Included automatically through the platform, with no setup required: mobile responsiveness, SSL padlock, XML sitemap and robots file, and fast load speed through a global content delivery network.

REVENUE PAGES

These are the pages built around how this business actually makes money. They are specific to you.

[REVENUE PAGE 1] — [WHAT IT MEANS]

[REVENUE PAGE 2] — [WHAT IT MEANS]

[REVENUE PAGE 3] — [WHAT IT MEANS]

[ANY IMPORTANT CLARIFICATION ON WHAT A REVENUE PAGE DOES NOT INCLUDE — for example, a signup and email capture flow does not include recurring billing, subscription payment processing, member account management, or shipping logistics. If a feature like that is wanted, say plainly that it is a separate project and will be quoted separately.]

SEO AND VISIBILITY

Page titles and meta descriptions — Written for every page and targeted to real keywords, not filled with placeholder text.

Keyword research with SEMrush — Research into what [CITY OR MARKET] customers actually search for, such as [EXAMPLE SEARCH TERM] or [EXAMPLE SEARCH TERM] , and the site built around those terms.

Google Search Console setup — Tells Google the site exists, submits the sitemap, and sets up monitoring for crawl errors going forward.

Google Business Profile optimization — The listing that appears in Maps for searches like [CATEGORY] near me. Hours, photos, and key links all updated and made consistent with the site.

Google Analytics 4 with event tracking — Installed and configured so you can see who visits, where they come from, what they look at, and which forms they complete.

REPORTING

Monthly traffic and lead report — A plain English summary sent each month for three months after launch: visitors, what they looked at, and how many filled out a form.

Reporting runs for three months following the launch date and then ends. Ongoing reporting after that point is available under a separate monthly arrangement if you want it.

3. SITE MAP

The site launches with [NUMBER] pages.

[LIST EVERY PAGE, NUMBERED]

Additional pages beyond these are not included. If you want more, they can be added by written change order as described in section 6.

4. WHAT IS NOT INCLUDED

Being specific here protects both of us. If something you assumed was included appears on this list, raise it now.

- Photography and videography of any kind.
- Logo design, rebranding, or creation of new brand assets. I apply your existing branding. I do not create it.
- Custom code or custom development of any kind. These are quoted separately.
- Online store, e-commerce checkout, product sales, or gift card sales through the website.
- Recurring billing, subscription payment processing, or member account management.
- Event ticketing or ticket sales through the website.
- Business email setup or migration of existing email accounts.
- Ongoing SEO work, content updates, blog writing, or link building after launch.
- Social media management or paid advertising of any kind.
- Ongoing site maintenance, content changes, or calendar updates after launch and handoff.
- Copywriting beyond the pages listed in section 3.
- Third party subscription costs. See section 8.
[ADD ANY EXCLUSION SPECIFIC TO THIS CLIENT]

Anything on this list can be added to the project, or handled later under a separate arrangement. It simply is not covered by the fee in section 1.

5. WHAT YOU PROVIDE

The project cannot move without these. They are listed below.

- All written content and business information: hours, address, phone, service details, and the story behind the business.
- All photography, including images of the space, the work, and the team.
- Logo files and any existing brand guidelines, colors, or fonts.
- An active [PLATFORM] account in your name, with me added as a contributor.
- [ANY OTHER ACCOUNT NEEDED FOR AN INTEGRATION — e.g. an active booking or reservation account]
- Access to your Google Business Profile, or authorization for me to claim it on your behalf.
- Timely review and feedback at each revision round.
- A single named person authorized to approve work and give final sign off.

Content delivery is the single most common cause of delay on projects like this. If content is more than fourteen days late, the launch date moves accordingly. This is not a penalty. It is simply what happens when there is nothing to build with.

6. REVISIONS AND CHANGES

REVISION ROUNDS

Two revision rounds are included. A round is one consolidated set of feedback delivered after reviewing the full site, not a series of individual messages sent over several days. Please gather your notes, and any notes from anyone else whose opinion matters, and send them together.

Feedback sent piecemeal after a round has closed counts toward the next round. Additional rounds beyond the two included are billable and will be quoted and approved in writing before any work begins.

CHANGES TO SCOPE

Anything not described in this document is out of scope. If you decide you want it, it does not simply get absorbed into the project. It gets handled through a written change order that states what is being added, what it costs, and how it affects the timeline. Nothing gets built and nothing gets billed until you approve that in writing.

This is not me being rigid. It is how the fixed fee stays fixed and the launch date stays real.

7. PROCESS AND TIMELINE

The estimate below assumes content arrives on schedule. It is a plan, not a guarantee.

Kickoff — Agreement signed, deposit received, questionnaire and checklist returned, domain transfer started. Week 1.

Content — You send content and photography. I review it and flag gaps. Weeks 1 to 2.

Build — Site built on a private preview link. Your current site stays live and untouched. Weeks 2 to 5.

Review — You review the preview and send one consolidated round of feedback. Week 5.

Revisions — Round one and round two applied. Weeks 5 to 6.

Launch — Final approval, balance paid, domain pointed to the new site, everything verified. Week 6 or 7.

Handoff — Walkthrough video delivered, old site cancelled once stable. Week 7.

Reporting — Three monthly traffic and lead reports. Months 1 to 3 after launch.

8. PAYMENT AND THIRD PARTY COSTS

PROJECT FEE

The project fee of {{deal_value}} is paid in two parts. Fifty percent, or {{deposit_amount}} , is due at signing and before work begins. The remaining fifty percent, or {{balance_amount}} , is due at launch. The site goes live once the balance is received.

COSTS YOU PAY DIRECTLY

These are not part of the project fee. They are billed to you by the providers, in your name, on your own payment method.

[PLATFORM] subscription — [APPROXIMATE COST] . Covers hosting, SSL, sitemap, mobile responsiveness, and all platform features marked as included above.

Domain registration — Annual, varies. Billed by the registrar.

[ANY OTHER THIRD PARTY SERVICE] — [APPROXIMATE COST] . [NOTE]

Every account is created in your name and remains under your control. I am added as a collaborator so I can do the work, and you can remove my access at any time.

9. LAUNCH, ACCEPTANCE, AND SUPPORT

The site is considered accepted when it goes live with your approval. For fourteen days after launch I will fix, at no charge, anything that is broken or does not work as described in this document. Broken means broken. It does not mean new requests or changes of mind, which are handled as change orders.

After that fourteen day window, the site is yours to run. The walkthrough video shows you how to update your content yourself. If you would rather I handle ongoing updates, SEO, and reporting, that is a separate monthly arrangement and we can talk about it whenever you are ready.

10. ABOUT SEARCH RESULTS

Worth stating plainly, in writing, before we start.

The site will be significantly better than the current one on day one. It will be faster, readable by Google, correctly structured, and built around real keywords. That part is immediate.

Actually climbing in search results is not immediate. Realistically it takes about six months before you see a meaningful change in how much traffic search brings you, and that assumes the site stays current and your Google Business Profile stays accurate. Anyone who promises you faster than that is not being straight with you.

11. SCOPE ACKNOWLEDGMENT

By signing this agreement, both parties confirm they have read this scope of work and agree that it accurately describes the project, the fee, and the responsibilities of each side. The legal terms that govern the work follow below.`},
  custom_photography:{label:'Custom + Photography',cover:`{{studio_name_upper}}
Project Agreement & Scope of Work

PROJECT SUMMARY

Studio:         {{studio_name}}
Client:         {{client_company}}
Project:        {{deal_title}}
Package:        Custom + Photography
Project fee:    {{deal_value}} (flat)
Payment:        50% deposit ({{deposit_amount}}) to begin · 50% ({{balance_amount}}) due before launch
Revisions:      2 rounds per major deliverable included
Timeline:       Estimate confirmed at discovery; depends on timely client input
Effective date: {{today}}

WHAT'S INCLUDED IN THIS PACKAGE

Bespoke custom website design (not a template), art-directed to the brand
Art-directed photography direction for a distinctive, professional look
Mobile-first, fast-loading build with on-page SEO foundations
Google Business Profile setup/optimization and local SEO basics
Title tags, meta descriptions, headings, sitemap, and indexing setup
Private client portal: progress tracking, approvals, files, messages, invoices
Two rounds of revisions per major deliverable
30-day post-launch check-in

NOT INCLUDED (QUOTED SEPARATELY IF NEEDED)

Ongoing website support / maintenance (available as a monthly plan)
Paid advertising management (Google Ads, social ads)
Custom photography shoot costs (photographer fees, location, talent)
Copywriting beyond standard page content, e-commerce, or custom integrations

This is one document and one signature. The scope of work below says exactly what is being built; the Project Agreement that follows it sets the terms that govern the work.`,scope:`SCOPE OF WORK — CUSTOM + PHOTOGRAPHY PACKAGE

This document defines exactly what is being built, what it costs, what each of us is responsible for, and how the project runs from start to finish. It replaces the proposal for the purpose of describing the work, and it is the reference we both come back to if a question comes up later.

Please read it before signing. If anything here does not match what you expected, tell me now rather than after we start. Changing scope on paper is easy. Changing it mid build is not.

1. THE PACKAGE

Custom + Photography package, as presented in the [MONTH YEAR] proposal.

Custom + Photography package, one time project fee      {{deal_value}}
Deposit due at signing, 50 percent                      {{deposit_amount}}
Balance due at launch, 50 percent                       {{balance_amount}}

The project fee is fixed. It does not change based on how many hours the work takes. It changes only if you and I agree in writing to add something that is not described in this document.

2. WHAT GETS BUILT

Everything below is included in the Custom + Photography package fee.

THE DESIGN AND BUILD

Bespoke custom website design — Designed for your brand from scratch, not a template, and art-directed so the site looks like the business you actually run.

Website copy for your core pages — Clear, SEO-aware copy for the core pages stated in the proposal, typically up to seven pages, such as Home, About, Services, Contact, and related core pages. Written from your intake questionnaire, your existing materials, and our discovery conversation. See Agreement §1 for what counts as standard page content.

Mobile-first, fast-loading build — Built for phones first, with on-page SEO foundations in place from day one.

Private client portal — Progress tracking, approvals, files, messages, and invoices, all in one place from kickoff to launch.

[ANY INDUSTRY-SPECIFIC PAGE OR FEATURE FROM THE PROPOSAL] — [WHAT IT MEANS]

Two rounds of revisions per major deliverable — The major deliverables are the initial design concept, the built-out pages before launch, and the final pre-launch site. See section 6.

30-day post-launch check-in — See section 9.

PHOTOGRAPHY DIRECTION

Art-directed photography direction — Art direction and a shot list for a distinctive, professional look, so the photography matches the design instead of fighting it.

Important clarification on photography. This scope covers photography direction: the art direction and the shot list. It does not include the shoot itself. Photographer fees, location, and talent are not part of the project fee — they are quoted separately if needed.

SEO AND VISIBILITY

On-page SEO — Title tags, meta descriptions, headings, XML sitemap, and indexing setup, written for every page and targeted to real keywords, not filled with placeholder text.

Keyword research — Research into what [CITY OR MARKET] customers actually search for, such as [EXAMPLE SEARCH TERM] or [EXAMPLE SEARCH TERM] , and the site built around those terms.

Google Business Profile setup and optimization — The listing that appears in Maps for searches like [CATEGORY] near me. Set up or optimized, with local SEO basics, and made consistent with the site.

Google Analytics 4 with conversion events — Installed and configured so you can see who visits, where they come from, what they look at, and which forms they complete.

3. SITE MAP

The site launches with [NUMBER] pages.

[LIST EVERY PAGE, NUMBERED]

Included copywriting covers the core pages stated in the proposal, typically up to seven. Additional pages beyond these are not included. If you want more, they can be added by written change order as described in section 6.

4. WHAT IS NOT INCLUDED

Being specific here protects both of us. If something you assumed was included appears on this list, raise it now.

- Photography shoot costs of any kind: photographer fees, location, and talent. Direction and the shot list are included; the shoot itself is not.
- Ongoing website support or maintenance after launch. Available as a separate monthly plan.
- Paid advertising management of any kind, including Google Ads and social ads.
- Copywriting beyond standard page content: blog posts or article programs, long-form sales pages, product descriptions for e-commerce catalogs, email or advertising campaigns, scripts, customer-interview-based case studies, and substantial rewrites of copy you supply beyond light editing.
- E-commerce and custom integrations. These are quoted separately.
- Third party subscription costs. See section 8.
[ADD ANY EXCLUSION SPECIFIC TO THIS CLIENT]

Anything on this list can be added to the project, or handled later under a separate arrangement. It simply is not covered by the fee in section 1.

5. WHAT YOU PROVIDE

The project cannot move without these.

- All required content, assets, brand materials, and login credentials.
- Your intake questionnaire, completed — the copy is written from it, your existing materials, and our discovery conversation.
- Logo files and any existing brand guidelines, colors, or fonts.
- Access to your Google Business Profile, or authorization for me to claim it on your behalf.
- [ANY OTHER ACCOUNT OR ACCESS NEEDED — e.g. hosting, the domain registrar, or a booking system]
- Timely review and feedback at each revision round.
- A single named person authorized to approve work and give final sign off.

Content delivery is the single most common cause of delay on projects like this. If content is more than fourteen days late, the launch date moves accordingly. This is not a penalty. It is simply what happens when there is nothing to build with.

6. REVISIONS AND CHANGES

REVISION ROUNDS

Two rounds of revisions per major deliverable are included. The major deliverables are the initial design concept, the built-out pages before launch, and the final pre-launch site — each may be revised up to two times. A round is one consolidated set of feedback, not a series of individual messages sent over several days. Please gather your notes, and any notes from anyone else whose opinion matters, and send them together.

Feedback sent piecemeal after a round has closed counts toward the next round. Additional rounds beyond those included are billable and will be quoted and approved in writing before any work begins.

CHANGES TO SCOPE

Anything not described in this document is out of scope. If you decide you want it, it does not simply get absorbed into the project. It gets handled through a written change order that states what is being added, what it costs, and how it affects the timeline. Nothing gets built and nothing gets billed until you approve that in writing.

This is not me being rigid. It is how the fixed fee stays fixed and the launch date stays real.

7. PROCESS AND TIMELINE

The estimate below assumes content arrives on schedule. It is a plan, not a guarantee.

Kickoff — Agreement signed, deposit received, questionnaire returned. [WEEK]

Content and discovery — You send content and brand materials. I review them, flag gaps, and we set the creative direction. [WEEKS]

Design concept — The initial design concept delivered for review; concept revision rounds applied. [WEEKS]

Photography direction — Art direction and the shot list delivered, so any shoot can be scheduled. [WEEKS]

Build — Pages built out on a private preview link. Your current site stays live and untouched. [WEEKS]

Review and revisions — You review the built-out pages and the final pre-launch site; revision rounds applied. [WEEKS]

Launch — Final approval, balance paid, domain pointed to the new site, everything verified. [WEEK]

Check-in — 30-day post-launch check-in. Month 1 after launch.

8. PAYMENT AND THIRD PARTY COSTS

PROJECT FEE

The project fee of {{deal_value}} is paid in two parts. Fifty percent, or {{deposit_amount}} , is due at signing and before work begins. The remaining fifty percent, or {{balance_amount}} , is due at launch. The site goes live once the balance is received.

COSTS YOU PAY DIRECTLY

These are not part of the project fee. They are billed to you by the providers, in your name, on your own payment method.

[HOSTING OR PLATFORM SUBSCRIPTION] — [APPROXIMATE COST] . [NOTE]

Domain registration — Annual, varies. Billed by the registrar.

Photography shoot costs — Photographer fees, location, and talent, if a shoot is wanted. Quoted separately and approved by you before anything is booked.

[ANY OTHER THIRD PARTY SERVICE] — [APPROXIMATE COST] . [NOTE]

Every account is created in your name and remains under your control. I am added as a collaborator so I can do the work, and you can remove my access at any time.

9. LAUNCH, ACCEPTANCE, AND SUPPORT

The site is considered accepted when it goes live with your approval. A 30-day post-launch check-in is included.

Ongoing website support and maintenance after launch is not included in the project fee. It is available as a separate monthly plan, and we can talk about it whenever you are ready.

10. ABOUT SEARCH RESULTS

Worth stating plainly, in writing, before we start.

The site will be significantly better than the current one on day one. It will be faster, readable by Google, correctly structured, and built around real keywords. That part is immediate.

Actually climbing in search results is not immediate. Realistically it takes about six months before you see a meaningful change in how much traffic search brings you, and that assumes the site stays current and your Google Business Profile stays accurate. Anyone who promises you faster than that is not being straight with you.

11. SCOPE ACKNOWLEDGMENT

By signing this agreement, both parties confirm they have read this scope of work and agree that it accurately describes the project, the fee, and the responsibilities of each side. The legal terms that govern the work follow below.`},
  template_build:{label:'Template build',cover:`{{studio_name_upper}}
Project Agreement & Scope of Work

PROJECT SUMMARY

Studio:         {{studio_name}}
Client:         {{client_company}}
Project:        {{deal_title}}
Package:        Template build
Project fee:    {{deal_value}} (flat)
Payment:        50% deposit ({{deposit_amount}}) to begin · 50% ({{balance_amount}}) due before launch
Revisions:      1 round included — see Scope of Work §6 and Agreement §3
Timeline:       Typically 2 to 4 weeks; confirmed at discovery and depends on timely client input
Effective date: {{today}}

This is one document and one signature. The scope of work below says exactly what is being built; the Project Agreement that follows it sets the terms that govern the work.`,scope:`SCOPE OF WORK — TEMPLATE BUILD PACKAGE

This document defines exactly what is being built, what it costs, what each of us is responsible for, and how the project runs from start to finish. It replaces the proposal for the purpose of describing the work, and it is the reference we both come back to if a question comes up later.

Please read it before signing. If anything here does not match what you expected, tell me now rather than after we start. Changing scope on paper is easy. Changing it mid build is not.

1. THE PACKAGE

Template build package, as presented in the [MONTH YEAR] proposal.

Template build package, one time project fee            {{deal_value}}
Deposit due at signing, 50 percent                      {{deposit_amount}}
Balance due at launch, 50 percent                       {{balance_amount}}

The project fee is fixed. It does not change based on how many hours the work takes. It changes only if you and I agree in writing to add something that is not described in this document.

2. WHAT GETS BUILT

Everything below is included in the Template build package fee.

THE SITE BUILD

New website — A template build on [PLATFORM — the platform that fits your business] . Set up and configured by me. You can update it yourself afterward without touching code.

Your branding applied — Your colors, fonts, and logo applied across every page so the site does not look like the stock template.

Up to five pages — [LIST THE PAGES — up to five] . Mobile-optimized.

[WHO WRITES THE PAGE COPY — the proposal states whether copywriting is included or the text is supplied by you]

Contact form — A form block, configured and tested so inquiries reach the inbox you specify.

One revision round — One round of consolidated feedback before launch. See section 6.

Launch walkthrough video — A recorded video showing you how to update your own content after launch.

Included automatically through the platform, with no setup required: mobile responsiveness, SSL padlock, XML sitemap and robots file, and fast load speed through a global content delivery network.

SEO AND VISIBILITY

Basic on-page SEO — Page titles and meta descriptions set up on every page.

Google Analytics setup — Installed so you can see who visits and where they come from.

Google Search Console setup — Tells Google the site exists, submits the sitemap, and sets up monitoring for crawl errors going forward.

[OPTIONAL SEO STRATEGY ADD-ON — only if the proposal includes it: keyword research, competitor analysis, and a content roadmap. Delete this line if it was not part of the proposal.]

3. SITE MAP

The site launches with [NUMBER] pages.

[LIST EVERY PAGE, NUMBERED]

Additional pages beyond these are not included. If you want more, they can be added by written change order as described in section 6.

4. WHAT IS NOT INCLUDED

Being specific here protects both of us. If something you assumed was included appears on this list, raise it now.

- Photography and videography of any kind.
- Logo design, rebranding, or creation of new brand assets. I apply your existing branding. I do not create it.
- Custom design or custom code of any kind. This is a template build; bespoke design is its own package and is quoted separately.
- Keyword research, competitor analysis, or an SEO content roadmap, unless the proposal includes the SEO strategy add-on named in section 2.
- Online store, e-commerce checkout, product sales, or gift card sales through the website.
- Recurring billing, subscription payment processing, or member account management.
- Event ticketing or ticket sales through the website.
- Business email setup or migration of existing email accounts.
- Ongoing SEO work, content updates, blog writing, or link building after launch.
- Social media management or paid advertising of any kind.
- Ongoing site maintenance, content changes, or calendar updates after launch and handoff.
- Copywriting beyond the pages listed in section 3.
- Third party subscription costs. See section 8.
[ADD ANY EXCLUSION SPECIFIC TO THIS CLIENT]

Anything on this list can be added to the project, or handled later under a separate arrangement. It simply is not covered by the fee in section 1.

5. WHAT YOU PROVIDE

The project cannot move without these.

- All written content and business information: hours, address, phone, service details, and the story behind the business.
- All photography and imagery you want on the site.
- Logo files and any existing brand guidelines, colors, or fonts.
- An active [PLATFORM] account in your name, with me added as a contributor.
- [ANY OTHER ACCOUNT NEEDED FOR AN INTEGRATION — e.g. a booking or scheduling account]
- Timely review and feedback at the revision round.
- A single named person authorized to approve work and give final sign off.

Content delivery is the single most common cause of delay on projects like this. If content is more than fourteen days late, the launch date moves accordingly. This is not a penalty. It is simply what happens when there is nothing to build with.

6. REVISIONS AND CHANGES

REVISION ROUNDS

One revision round is included. A round is one consolidated set of feedback delivered after reviewing the full site, not a series of individual messages sent over several days. Please gather your notes, and any notes from anyone else whose opinion matters, and send them together.

Feedback sent piecemeal after the round has closed counts toward an additional round. Additional rounds beyond the one included are billable and will be quoted and approved in writing before any work begins.

CHANGES TO SCOPE

Anything not described in this document is out of scope. If you decide you want it, it does not simply get absorbed into the project. It gets handled through a written change order that states what is being added, what it costs, and how it affects the timeline. Nothing gets built and nothing gets billed until you approve that in writing.

This is not me being rigid. It is how the fixed fee stays fixed and the launch date stays real.

7. PROCESS AND TIMELINE

The estimate below assumes content arrives on schedule. It is a plan, not a guarantee. A template build typically runs two to four weeks end to end.

Kickoff — Agreement signed, deposit received, questionnaire and checklist returned. [WEEK]

Content — You send content and photography. I review it and flag gaps. [WEEKS]

Build — Site built on a private preview link. Your current site stays live and untouched. [WEEKS]

Review — You review the preview and send one consolidated round of feedback. [WEEK]

Revisions — The included round applied. [WEEK]

Launch — Final approval, balance paid, domain pointed to the new site, everything verified. [WEEK]

Handoff — Walkthrough video delivered, old site cancelled once stable. [WEEK]

8. PAYMENT AND THIRD PARTY COSTS

PROJECT FEE

The project fee of {{deal_value}} is paid in two parts. Fifty percent, or {{deposit_amount}} , is due at signing and before work begins. The remaining fifty percent, or {{balance_amount}} , is due at launch. The site goes live once the balance is received.

COSTS YOU PAY DIRECTLY

These are not part of the project fee. They are billed to you by the providers, in your name, on your own payment method.

[PLATFORM] subscription — [APPROXIMATE COST] . Covers hosting, SSL, sitemap, mobile responsiveness, and all platform features marked as included above.

Domain registration — Annual, varies. Billed by the registrar.

[ANY OTHER THIRD PARTY SERVICE] — [APPROXIMATE COST] . [NOTE]

Every account is created in your name and remains under your control. I am added as a collaborator so I can do the work, and you can remove my access at any time.

9. LAUNCH, ACCEPTANCE, AND SUPPORT

The site is considered accepted when it goes live with your approval. [POST-LAUNCH FIX WINDOW — state it here if offered, e.g. for fourteen days after launch anything broken or not working as described in this document is fixed at no charge. Broken means broken, not new requests or changes of mind, which are handled as change orders.]

After launch, the site is yours to run. The walkthrough video shows you how to update your own content — no code needed. If you would rather I handle ongoing updates, that is a separate monthly arrangement and we can talk about it whenever you are ready.

10. ABOUT SEARCH RESULTS

Worth stating plainly, in writing, before we start.

The site will be significantly better than the current one on day one. It will be faster, readable by Google, and correctly structured. That part is immediate.

Actually climbing in search results is not immediate. Realistically it takes about six months before you see a meaningful change in how much traffic search brings you, and that assumes the site stays current and your Google Business Profile stays accurate. Anyone who promises you faster than that is not being straight with you.

11. SCOPE ACKNOWLEDGMENT

By signing this agreement, both parties confirm they have read this scope of work and agree that it accurately describes the project, the fee, and the responsibilities of each side. The legal terms that govern the work follow below.`},
};
// ONE assembly, so the legal terms cannot drift between packages: cover, then
// the scope if the package has one, then the shared §1-19 — always last, so the
// document a client reads ends at the signature block.
Object.keys(DDS_AGREEMENT_PACKAGES).forEach((k)=>{const p=DDS_AGREEMENT_PACKAGES[k];p.body=[p.cover,p.scope,DDS_AGREEMENT_LEGAL].filter(Boolean).join('\n\n');});
const DDS_PACKAGE_KEYS=Object.keys(DDS_AGREEMENT_PACKAGES);

// ── Fill-in blanks ──────────────────────────────────────────
// An ALL-CAPS bracketed marker — [PLATFORM], [LIST THE FIVE CORE PAGES] — is a
// blank the operator still has to complete. Deliberately NOT the placeholder
// filler's own honest degradations ([project fee], [50% deposit]) nor the
// signature block's [Client Name / Title]: those are lower/mixed case, they are
// correct as they stand, and nagging about them would train him to click past
// the warning that matters. A bracket that never closes on its line is not a
// blank either.
const DDS_BLANK_RE=/\[[A-Z]{2}[^\]\n]*\]/g;
const unfilledBlanks=(text)=>String(text==null?'':text).match(DDS_BLANK_RE)||[];
/* ==== agreement packages: end ==== */

// ── Sales item 277: the agreement from the proposal they accepted ─────────────
// The standard agreements describe one of the studio's own packages (Growth, Custom + Photography,
// Template build) with 16 to 19 kinds of [BLANKS] to fill by hand, whatever the client picked. Once a
// proposal is accepted, the agreement describes what they chose: its headline, the package and its
// points, the add-ons, what is always included, what the studio will do and when, and the price as
// accepted; then the same Project Agreement terms. What is left to fill is the signature line.
// Sales item 373: the accepted proposals an agreement covers. `agree` is the server's word for which they are and what
// they come to: the deal read's to_agree for one written now, a draft's own agrees for one already written. It is there
// only when that isn't simply the newest accepted proposal, and this page never adds the figures up itself.
function coveredProposals(proposals,agree){
  if(agree&&Array.isArray(agree.ids)){const l=(proposals||[]).filter(p=>p&&agree.ids.includes(p.id));if(l.length===agree.ids.length)return l;}
  const p=acceptedProposal(proposals);return p?[p]:[];
}
// The newest accepted proposal that no newer version replaced (the deal read lists newest first).
function acceptedProposal(proposals){return (proposals||[]).find(p=>p&&p.status==='accepted'&&!splitPropLI(p.line_items).meta.superseded_by)||null;}
function proposalHeadOf(p){const h=p&&p.page&&p.page.cover?String(p.page.cover.title||'').trim():'';if(h)return h;const t=String((p&&p.title)||'').trim();return t&&!/^(proposal|estimate|agreement|service agreement|invoice)$/i.test(t)?t:'';}
const andList=(l)=>l.length<3?l.join(' and '):l.slice(0,-1).join(', ')+' and '+l[l.length-1];
// Sales item 488: what an agreement calls the work, by the same rule as the server's clientWorkName: the name their proposal gives
// it, or the names of all it covers, oldest first; one without a name and it says "the project". The deal's title is the studio's own.
function workOf(proposals,agree){const l=(agree?coveredProposals(proposals,agree).slice().reverse():[proposalOf(proposals)]).map(p=>proposalHeadOf(p).slice(0,200));return l.every(Boolean)?andList(l):'';}
const agreementTitle=(c)=>{const w=String((c&&(c.name||c.company))||'').trim();return w?'Service agreement — '+w:'Service agreement';};
// Sales item 373: `ps` is one accepted proposal, or every one the agreement covers (coveredProposals), newest first.
function agreementFromProposal(ps,tz){
  const all=(Array.isArray(ps)?ps.slice().reverse():[ps]), many=all.length>1;
  const said=(x)=>String(x||'').trim(), sec=(page,k)=>page?(page.sections||[]).find(x=>x.kind===k):null;
  const each=all.map(p=>{
    const page=p.page&&p.page.price?p.page:null,T=propTotals(p.line_items),items=T.items;
    const ch=page&&page.chosen&&page.chosen.package?page.chosen:null;
    const pk=ch?(page.price.packages||[]).find(x=>x.id===ch.package)||null:null;
    const adds=ch?(page.price.addons||[]).filter(a=>(ch.addons||[]).includes(a.id)):[];
    const inPk=pk?(page.price.addons||[]).filter(a=>(a.in||[]).includes(pk.id)):[];
    const always=page?(page.price.lines||[]).filter(l=>said(l.label)):[];
    const doS=sec(page,'do'),whenS=sec(page,'when');
    const pkgLine=pk?said(pk.name)+(adds.length?', with '+adds.map(a=>said(a.name)).join(' and '):''):(items.length===1?said(items[0].label):'The work in the accepted proposal');
    const built=[];
    if(pk){built.push(said(pk.name)+(said(pk.blurb)?': '+said(pk.blurb):''));for(const t of (pk.points||[]))if(said(t))built.push('  - '+said(t));}
    for(const a of adds)built.push(said(a.name)+(said(a.detail)?': '+said(a.detail):''));
    for(const a of inPk)built.push(said(a.name)+(said(a.detail)?': '+said(a.detail):'')+' (included in '+said(pk.name)+')');
    for(const l of always)built.push(said(l.label)+' (always included)');
    if(!page)for(const i of items)built.push(said(i.label));
    const plan=T.meta.recurring&&Number(T.meta.recurring.cents)>0?T.meta.recurring:null;
    return {p,T,items,pkgLine,built,plan,head:proposalHeadOf(p),dos:doS?(doS.items||[]).filter(i=>said(i.title)||said(i.text)):[],steps:whenS?(whenS.items||[]).filter(i=>said(i.text)||said(i.date)):[],liveBy:whenS?said(whenS.live_by):''};
  });
  const one=each[0], total=each.reduce((n,x)=>n+x.T.total,0), name=(x)=>x.head||x.pkgLine;
  const weeks=many?0:one.steps.length, liveBy=many?'':one.liveBy;
  const cents=each.flatMap(({T,items,plan})=>[...items.map(i=>lineC(i.qty,i.unit_cents)),T.discount,T.tax,T.total,many&&plan?plan.cents:0]).concat(total).some(c=>c%100!==0);
  const row=(label,c)=>{const l=said(label);return (l.length>46?l.slice(0,45)+'…':l).padEnd(48,' ')+(c<0?'-':'')+docMoney(Math.abs(c),cents);};
  const and=andList;
  const days=[...new Set(all.filter(p=>p.decided_at).map(p=>niceDay(p.decided_at,tz)))];
  const out=[];
  out.push(`{{studio_name_upper}}
Project Agreement & Scope of Work

PROJECT SUMMARY

Studio:         {{studio_name}}
Client:         {{client_company}}
Project:        ${many?and(each.map(name)):one.head||'The project described below'}
Package:        ${many?'The work in the '+all.length+' accepted proposals':one.pkgLine}
Project fee:    {{deal_value}} (flat)
Payment:        50% deposit ({{deposit_amount}}) to begin · 50% ({{balance_amount}}) due before launch
Revisions:      2 rounds included, see Agreement §3
Timeline:       ${liveBy?'Live by '+liveBy+', as set out below':weeks?weeks+' weeks, as set out below':'As set out below; it depends on timely client input'}
Effective date: {{today}}

This is one document and one signature. The scope of work below is what {{client_name}} chose in the ${many?all.length+' proposals':'proposal'} they accepted${days.length?' on '+and(days):''}; the Project Agreement that follows it sets the terms that govern the work.`);
  const sc=['SCOPE OF WORK',''];let n=0;
  // with several proposals, each part of the scope says which one it is from
  const under=(x,lines)=>many?[name(x)+':',...lines,'']:lines;
  const part=(title,of)=>{const has=each.filter(x=>of(x).length);if(has.length)sc.push(`${++n}. ${title}`,'',...has.flatMap(x=>under(x,of(x))),...(many?[]:['']));};
  sc.push(`${++n}. THE PRICE, AS ACCEPTED`,'');
  for(const x of each){
    const T=x.T,lines=x.items.map(i=>row(said(i.label)+(Math.round(Number(i.qty)*100)!==100?' × '+(+i.qty):''),lineC(i.qty,i.unit_cents)));
    if(T.discount>0)lines.push(row('Discount',-T.discount));
    if(T.tax>0)lines.push(row('Tax'+(T.meta.tax_pct!=null?' ('+(+T.meta.tax_pct)+'%)':''),T.tax));
    if(many&&x.plan)lines.push(row((said(x.plan.label)||'Plan')+', each '+(x.plan.every==='year'?'year':'month'),Math.round(Number(x.plan.cents))));
    sc.push(...under(x,lines));
  }
  // the standard payment passages, word for word, so a proposal paid in parts rewrites them (partsIntoAgreement)
  sc.push(row('Project fee',total),HALF_PASSAGES.table,'',HALF_PASSAGES.fee,'','The project fee is fixed. It changes only if we both agree in writing to add something that is not described in this document.','');
  part('WHAT GETS BUILT',x=>x.built);
  part('WHAT THE STUDIO WILL DO',x=>x.dos.map(i=>[said(i.title),said(i.text)].filter(Boolean).join(': ')));
  const plans=each.filter(x=>x.steps.length||x.liveBy);
  if(plans.length)sc.push(`${++n}. TIMELINE`,'',...plans.flatMap(x=>under(x,[...x.steps.map(i=>[said(i.title),said(i.date)].filter(Boolean).join(', ')+(said(i.text)?': '+said(i.text):'')),...(x.liveBy?['Live by '+x.liveBy+'.']:[])])),'The timeline depends on timely client input: content, feedback and approvals.','');
  part('GOOD TO KNOW',x=>said(x.p.terms)?[said(x.p.terms)]:[]);
  out.push(sc.join('\n').trim());
  out.push(DDS_AGREEMENT_LEGAL);
  return out.join('\n\n');
}

// The send-time editorial guard. NOT a block, and deliberately not a server
// refusal: sending a half-filled draft to himself to read on a phone is a real
// thing he does, and the server's job is contract integrity, not proofreading.
// It just refuses to let [LIST THE FIVE CORE PAGES] reach a client unnoticed —
// so it counts what's left and names the first few, in the page's own confirm
// idiom. Returns true when it's fine to send.
async function confirmBlanks(text){
  const b=unfilledBlanks(text);
  if(!b.length)return true;
  const shown=b.slice(0,3).map(x=>x.length>46?x.slice(0,44)+'…]':x).join(', ');
  return ddsConfirm({title:'Send it anyway?',text:'This agreement still has '+b.length+' fill-in '+(b.length===1?'blank':'blanks')+' — '+shown+(b.length>3?', and '+(b.length-3)+' more':'')+'.\n\nThe client will see them exactly as written.',yes:'Send anyway',danger:true});
}

// The money half of the same guard. When the deal has no value, the agreement's
// fee/deposit placeholders print as the filler's honest lowercase brackets
// ([project fee] / [50% deposit] / [50% balance] — lib/doc_placeholders.ts),
// which confirmBlanks deliberately ignores (they're ALL-CAPS-only). But SENDING
// one of those means the signed page promises a deposit nobody computed — and
// the server skips the automatic deposit request (no value → nothing honest to
// mint), so the sign page won't land on pay. Same confirm idiom: warn, name the
// fix, let him decide. Returns true when it's fine to send.
const MONEY_BLANK_RE=/\[(?:project fee|50% deposit|50% balance)\]/;
async function confirmMoneyBlanks(text){
  if(!MONEY_BLANK_RE.test(String(text==null?'':text)))return true;
  return ddsConfirm({title:'Send it with the blanks as written?',text:'This agreement prints the project fee and deposit as unfilled brackets — the deal has no value set.\n\nSet the deal value in Details first (then re-draft or edit the amounts in), and the deposit request will make itself when you send.',yes:'Send with the blanks',danger:true});
}

// sales item 228: sending the corrected agreement after Take it back says what happens to its deposit: a
// fresh one from the new price when the old one was voided, or the open one as it is. Moved here from the
// Pipeline in round ten (review M2) so the client's page asks it too. next: the deal read's deposit_next;
// conId: the agreement being sent. True when it's fine to send. sales item 373: a fresh one is also made when the
// agreement covers work accepted after the last deposit was (fresh_after_void), and promised only then: a deposit
// voided with nothing new to agree stays voided. agree: a saved draft's own figures, which say what was invoiced since.
async function askCorrectedDeposit(next,conId,agree){
  if(agree&&agree.billed_since&&!(await ddsConfirm({title:'Is some of this billed already?',text:agree.billed_since+' If it is for the same work, choose Not now, remove this draft, and write the agreement again without that proposal.',yes:'Send it as it is',no:'Not now'})))return false;
  const n=next;if(!n||n.contract_id!==conId)return true;
  const title=n.corrected!==false?'Send the corrected agreement?':'Send this agreement?';
  if(n.mint&&n.fresh)return await ddsConfirm({title,text:'The old deposit request was voided, so a fresh one for '+money(n.amount_cents)+', from the new price, goes with it. They can pay it the moment they sign.',yes:'Send it',no:'Not now'});
  if(n.open&&n.none)return await ddsConfirm({title,text:'This agreement asks for no deposit, and the deposit request already open, '+money(n.open.amount_cents)+', stays open. They are asked to pay it when they sign. If they shouldn’t, choose Not now and void it first.',yes:'Send it as it is',no:'Not now'});
  if(n.open&&n.new_cents&&n.open.amount_cents!==n.new_cents)return await ddsConfirm({title,text:'The deposit request already open, '+money(n.open.amount_cents)+', goes with it as it is. This agreement’s price makes it '+money(n.new_cents)+'. To ask for that instead, choose Not now, void the open one, then '+(n.fresh_after_void||n.corrected!==false?'send: a fresh one is made from the new price.':'request the new amount yourself before you send.'),yes:'Send it as it is',no:'Not now'});
  return true;
}
// Sales item 373: which accepted proposals this agreement is for, a tick on each, on the Pipeline and the client's page.
// The server says which start ticked (never work already billed), each price and what the ticked ones come to; a changed
// tick asks it again, and nothing is added up here. o: {agree, proposals, tz, ask(ids) the server's answer, may() is it
// fine to write the words again, set(answer) the page takes it, busy(on) its Send and Save wait, note}. Null with one or none.
function agreementTicks(o){
  const list=o.agree&&Array.isArray(o.agree.choices)?o.agree.choices:[];if(list.length<2)return null;
  const el=(t,css,text)=>{const x=document.createElement(t);if(css)x.style.cssText=css;if(text)x.textContent=text;return x;};
  const box=el('fieldset','border:1px solid var(--line);border-radius:10px;padding:6px 12px 10px;margin:0 0 8px;min-width:0');box.id='conTicks';
  box.appendChild(el('legend','font-size:13px;font-weight:600;padding:0 4px','What this agreement covers'));
  const say=el('p','margin:4px 0 0;font-size:13.5px');say.id='conTicksSay';say.setAttribute('role','status');
  const total=(a)=>a.count+' of '+list.length+' ticked, '+a.price+' in this agreement.';
  const marks=[];
  for(const c of list){
    const p=(o.proposals||[]).find(x=>x&&x.id===c.id),when=p&&p.decided_at?niceDay(p.decided_at,o.tz):'';
    const row=el('label','display:flex;gap:10px;align-items:flex-start;min-height:44px;padding:10px 0;box-sizing:border-box;cursor:pointer;font-size:14.5px;font-weight:400;color:var(--ink)');
    const i=el('input','width:20px;height:20px;min-height:0;margin:1px 0 0;flex:none');i.type='checkbox';i.value=c.id;i.checked=!!c.ticked;
    const t=el('span','min-width:0;overflow-wrap:anywhere');
    t.appendChild(el('b','',(p&&proposalHeadOf(p))||'Proposal'));t.appendChild(document.createTextNode(', '+c.price+(when?', accepted '+when:'')));
    if(c.billed)t.appendChild(el('span','display:block;color:var(--soft);font-size:13px',c.billed));
    row.appendChild(i);row.appendChild(t);box.appendChild(row);marks.push(i);
    i.addEventListener('change',async()=>{
      const ids=marks.filter(m=>m.checked).map(m=>m.value);
      if(!ids.length){i.checked=true;say.textContent='At least one has to stay ticked.';return;}
      if(!(await o.may())){i.checked=!i.checked;return;}
      marks.forEach(m=>{m.disabled=true;});o.busy(true);say.textContent='Working out the price…';
      try{const r=await o.ask(ids);if(!r||!r.to_agree)throw new Error('');await o.set(r);say.textContent=total(r.to_agree);}
      catch(e){i.checked=!i.checked;say.textContent=(e&&e.message)||'That didn’t go through, so nothing changed. Try again in a moment.';}
      marks.forEach(m=>{m.disabled=false;});o.busy(false);if(box.isConnected)i.focus();
    });
  }
  say.textContent=total(o.agree);box.appendChild(say);
  if(o.note)box.appendChild(el('p','margin:4px 0 0;font-size:13px;color:var(--soft)',o.note));
  return box;
}

// Sales item 488: an agreement saved before its Project line took the client's name for the work still has the deal's own title
// there, and may have it in its heading. Before it goes out the page shows both, with the words they would have now. k: {title,
// body}; work: workOf's. write({title, body}) changes them, on that press only, and answers whether it did. True: go on.
const PROJECT_LINE=/^([ \t]*Project:[ \t]*)(\S.*?)(?=[ \t]*$)/m;
async function askWorkName(k,d,c,work,write){
  const flat=(x)=>String(x||'').replace(/\s+/g,' ').trim().toLowerCase(),own=flat(d&&d.title),to=work||'the project',body=String(k.body||''),put=[];
  if(!own||[to,c&&c.name,c&&c.company].some(x=>flat(x).includes(own)))return true;   // words they know anyway
  const line=(PROJECT_LINE.exec(body)||[])[2],inBody=flat(line)===own,inTitle=flat(k.title)==='service agreement — '+own;
  if(inBody)put.push(['Project: '+line,'Project: '+to]);
  if(inTitle)put.push([String(k.title).trim(),agreementTitle(c)]);
  if(!put.length)return true;
  const said=(i)=>andList(put.map(p=>'“'+p[i]+'”'));
  if(!(await ddsConfirm({title:'Your own title for this deal is in the agreement',text:'It says '+said(0)+', and they would read that and sign it.\n\nChange it to '+said(1)+', or leave it as it is? Nothing is sent yet.',yes:'Change it',no:'Leave it as it is'})))return true;
  return write({title:inTitle?agreementTitle(c):k.title,body:inBody?body.replace(PROJECT_LINE,(m,label)=>label+to):body});
}

// Sales item 106: the third guard. The proposal the agreement goes with is paid in parts,
// and the invoices follow the parts, so an agreement still saying half and half would
// promise the client something else. Same confirm idiom. Returns true when it's fine to send.
async function confirmHalfAndHalf(text,plan){
  if(!plan||!HALF_AND_HALF_RE.test(String(text==null?'':text)))return true;
  return ddsConfirm({title:'Send the agreement as it stands?',text:'The '+(plan.many?'proposals are':'proposal is')+' paid in '+plan.parts.length+' parts, but this agreement still says half to begin and half before launch.\n\nThe invoices will follow the '+plan.parts.length+' parts.',yes:'Send as it stands',danger:true});
}
