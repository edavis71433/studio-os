// ── The papers shelf in the client portal (builder list item 179, part four) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/portal_shelf_test.mjs
// The server half: every invoice on the shelf opens as the studio's branded copy,
// a receipt once it's paid; a withdrawn invoice opens nothing.
const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

const AGENCY = '11111111-1111-4111-8111-111111111111';
const CUSTOMER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
Deno.env.set('SUPABASE_URL', 'https://example.supabase.co');
Deno.env.set('SERVICE_ROLE_KEY', 'svc-key');
Deno.env.set('SUPABASE_ANON_KEY', 'anon-key');
Deno.env.set('APPROVAL_SECRET', 'test-secret');
const CD = await import('../../supabase/functions/presence/routes/client_delivery.ts');
const { readDocToken, saidPaidWords } = await import('../../supabase/functions/presence/lib/documents.ts');

const SITE = { id: 'f0f0f0f0-0000-4000-8000-000000000000', client_id: CUSTOMER };
const realFetch = globalThis.fetch;
const jr = (data) => new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });
const inv = (id, status, over = {}) => ({ id, title: 'Invoice ' + id, description: '', amount_cents: 45000, status, due_date: '2099-01-01', paid_at: status === 'paid' ? '2026-10-02T00:00:00Z' : null, stripe_url: 'https://pay.example/x', created_at: '2026-10-01T00:00:00Z', site_id: AGENCY, ...over });
const ids = { paid: '0a000000-0000-4000-8000-000000000001', open: '0a000000-0000-4000-8000-000000000002', voided: '0a000000-0000-4000-8000-000000000003', nosite: '0a000000-0000-4000-8000-000000000004', said: '0a000000-0000-4000-8000-000000000005', saidPaid: '0a000000-0000-4000-8000-000000000006', saidOther: '0a000000-0000-4000-8000-000000000007', saidAgain: '0a000000-0000-4000-8000-000000000008' };
const asked = [];
const claim = (method, more = {}) => ({ client_says_paid: { method, on: '2026-11-20', at: '2026-11-21T09:00:00Z', ...more } });
globalThis.fetch = async (input) => {
  const url = typeof input === 'string' ? input : input.url;
  if (url.includes('presence_invoices')) { asked.push(url); return jr([inv(ids.paid, 'paid'), inv(ids.open, 'open'), inv(ids.voided, 'void'), inv(ids.nosite, 'open', { site_id: null }), inv(ids.said, 'open', claim('zelle')), inv(ids.saidPaid, 'paid', claim('check')), inv(ids.saidOther, 'open', claim('other')), inv(ids.saidAgain, 'open', claim('check', { pauses: false }))]); }
  return jr([]);
};
const res = await CD.handleClientBilling(new Request('https://x/client/billing'), SITE, { kind: 'client' }, {});
const list = (await res.json()).data.invoices;
const by = (id) => list.find((i) => i.id === id);
const tokenOf = (u) => decodeURIComponent(new URL(u).searchParams.get('t') || '');
{
  const paid = by(ids.paid), open = by(ids.open);
  ok('shelf: a paid invoice opens as its receipt, an unpaid one as the invoice (doc.html)', /\/doc\.html\?t=/.test(paid.view_url || '') && /\/doc\.html\?t=/.test(open.view_url || ''));
  const tp = await readDocToken(tokenOf(paid.view_url), (await import('../../supabase/functions/presence/routes/sales.ts')).linkSecret());   // item 394: the server's own key for documents
  ok('shelf: the link names exactly that invoice on the studio’s site', !!tp && tp.k === 'invoice' && tp.id === ids.paid && tp.site_id === AGENCY);
  ok('shelf: a withdrawn invoice opens nothing; one with no studio site opens nothing', by(ids.voided).view_url === null && by(ids.nosite).view_url === null);
  ok('shelf: paying still works as before (Pay only while waiting)', open.pay_url === 'https://pay.example/x' && paid.pay_url === null && by(ids.voided).pay_url === null);
  ok('shelf: the studio’s site id itself never travels', list.every((i) => !('site_id' in i)));
  // builder item 452: "I paid another way", read with the invoices
  ok('452: the read asks for what the client told the studio', decodeURIComponent(asked[0] || '').includes(',client_says_paid&'));
  // the words are the invoice page's own (lib/documents.ts saidPaidWords), so they say what it says, either way
  const z = by(ids.said).said_paid, o = by(ids.saidOther).said_paid, again = by(ids.saidAgain).said_paid;
  ok('452: an open invoice with a claim carries the day, how, and the invoice page’s own words; another way says no how',
    z.on === '2026-11-20' && z.how === 'by Zelle' && z.pauses === true && z.words === saidPaidWords({ method: 'zelle', on: '2026-11-20' }) && /^You told us you paid by Zelle on /.test(z.words)
    && o.how === '' && o.words === saidPaidWords({ method: 'other', on: '2026-11-20' }), JSON.stringify([z, o]));
  ok('452 (sales item 226): a claim after the studio twice found nothing pauses nothing, and its words come from the same place; no key means it pauses',
    again.pauses === false && again.words === saidPaidWords({ method: 'check', on: '2026-11-20', pauses: false }), JSON.stringify(again));
  ok('452: no claim, or a claim left on a paid invoice, carries none', by(ids.open).said_paid === null && by(ids.saidPaid).said_paid === null && by(ids.voided).said_paid === null);
  ok('452: the claim itself, its moment and the raw column never travel', list.every((i) => !('client_says_paid' in i)) && !JSON.stringify(list).includes('2026-11-21T09:00:00Z'));
}
globalThis.fetch = realFetch;

// ── The page half: the shelf's pure helpers, mirrored verbatim from client.html
// (the checks below fail the moment the page's copy drifts). ──
function fmtMoney(n){n=Number(n)||0;return'$'+n.toLocaleString('en-US',{minimumFractionDigits:Number.isInteger(n)?0:2,maximumFractionDigits:2});}
const MONEY_WORD={paid:'Paid',processing:'Processing',upcoming:'Upcoming',overdue:'Overdue',refunded:'Refunded',disputed:'Disputed',lost:'Dispute lost'};
function moneyState(i,todayYmd,pending){
  if(!i)return'';
  const s=String(i.status||'open');
  if(s==='paid'){const d=String(i.dispute_status||'');if(d==='open')return'disputed';if(d==='lost')return'lost';const a=typeof i.amount_cents==='number'?i.amount_cents:Math.round((Number(i.amount)||0)*100);const r=Number(i.refunded_cents)||0;return r>0&&r>=a+(Number(i.parts_cents)||0)?'refunded':'paid';}
  if(s==='void'||s==='canceled')return'';
  if(i.processing_since||(pending&&pending.indexOf(String(i.id))>=0))return'processing';
  if(i.not_sent===true)return'draft';
  const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(String(i.due_date||''));
  return(m&&todayYmd&&m[0]<String(todayYmd))?'overdue':'upcoming';
}
const CLIENT_UPLOAD_NOTE='Uploaded by the client';
function isClientUpload(f){return !!f&&(f.client_upload===true||String(f.note||'').startsWith(CLIENT_UPLOAD_NOTE));}
function approvalForFile(approvals,fid){return (approvals||[]).find(a=>a&&a.subject_type==='deliverable'&&a.subject_id===fid)||null;}
function shelfDate(s){s=String(s||'');const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(s);if(m)return new Date(+m[1],+m[2]-1,+m[3]);const t=Date.parse(s);return isFinite(t)?new Date(t):null;}
function shelfDay(s,now){const d=shelfDate(s);if(!d)return'';return d.toLocaleDateString('en-US',d.getFullYear()===now.getFullYear()?{month:'short',day:'numeric'}:{month:'short',day:'numeric',year:'numeric'});}
function shelfMonth(s,now){const d=shelfDate(s);if(!d)return'Earlier';return d.toLocaleDateString('en-US',d.getFullYear()===now.getFullYear()?{month:'long'}:{month:'long',year:'numeric'});}
function shelfUrl(u){u=String(u||'');return /^(https:\/\/|\/(?!\/))/i.test(u)?u:'';}
function saidPaidOf(i){const c=i&&i.said_paid;return c&&typeof c==='object'&&typeof c.words==='string'&&c.words?c:null;}
function shelfRows(invoices,docs,snaps,reports,todayYmd,pending,now){
  const rows=[];
  let newest=true;
  for(const rp of (reports||[])){
    const m=/^(\d{4})-(0[1-9]|1[0-2])$/.exec(String((rp&&rp.month)||''));if(!m)continue;
    const y=+m[1],mo=+m[2];
    const name=new Date(y,mo-1,1).toLocaleDateString('en-US',y===now.getFullYear()?{month:'long'}:{month:'long',year:'numeric'});
    const out=(mo===12?(y+1)+'-01':y+'-'+String(mo+1).padStart(2,'0'))+'-01';
    rows.push({cat:'reports',kind:'Monthly report',title:name+' report',info:rp.watched?'PDF · the days it answered, its padlock and its domain':'PDF · visitors, searches and what changed',when:out,chip:newest&&!rp.opened?'New':'',tone:'',act:{verb:'Open',rep:m[0]}});
    newest=false;
  }
  for(const i of (invoices||[])){
    if(!i||!i.id)continue;
    const st=moneyState(i,todayYmd,pending);
    // sales item 120: paid in parts, the row says what is left of the whole (or the whole, once paid)
    // and each part sits under it with its own receipt
    const parts=Array.isArray(i.payments)?i.payments.filter(p=>p&&p.id):[];
    const whole=parts.length&&Number(i.total)>0?Number(i.total):0;
    const amt=whole?(st==='paid'?fmtMoney(whole):st?fmtMoney(i.amount)+' left of '+fmtMoney(whole):fmtMoney(i.amount)):i.amount?fmtMoney(i.amount):'';
    const said=(st==='upcoming'||st==='overdue')&&!!saidPaidOf(i);   // item 452: they said they paid another way
    const pay=!said&&(st==='upcoming'||st==='overdue')&&/^https:\/\//.test(String(i.pay_url||''))?i.pay_url:'';
    const view=shelfUrl(i.view_url);
    // sales items 126, 127: a payment that came back keeps its paid day; a part refund says how much went back
    const back=st==='refunded'||st==='disputed'||st==='lost';
    const info=[amt,(st==='paid'||back)?(i.paid_at?'paid '+shelfDay(i.paid_at,now):'paid')+(st==='paid'&&Number(i.refunded_cents)>0?' · '+fmtMoney(Number(i.refunded_cents)/100)+' refunded':''):st==='processing'?'':st?(i.due_date?'due '+shelfDay(i.due_date,now):''):'withdrawn'].filter(Boolean).join(' · ');
    const act=st==='paid'?(view?{verb:'Receipt',href:view}:null):st==='processing'?{note:'processing',inv:i}:!st?null:said?{note:'said',inv:i}:pay?{verb:'Pay',href:pay,pay:true}:view?{verb:'View',href:view}:{note:'details'};
    rows.push({cat:'invoices',kind:i.number?'Invoice '+i.number:'Invoice',title:i.name||'Invoice',info,when:String(i.created_at||i.due_date||''),chip:said?'Checking':st?(st==='lost'?'Returned':MONEY_WORD[st]):'Voided',tone:said?'pr':st==='paid'?'sig':st==='overdue'?'od':st==='processing'?'pr':st?'':'mute',act,
      parts:parts.map(p=>({amount:Number(p.amount)||0,paid_at:p.paid_at,method:String(p.method||''),view:shelfUrl(p.view_url)}))});
  }
  for(const d of (docs||[])){
    if(!d||!d.id)continue;
    const view=shelfUrl(d.view_url);const amt=d.amount?fmtMoney(d.amount):'';
    if(d.kind==='contract'){
      const signed=!!d.signed_at||d.status==='signed';
      rows.push({cat:'agreements',kind:'Agreement',title:d.title||'Agreement',info:signed?'signed '+(d.signed_words||shelfDay(d.signed_at||d.created_at,now)):'waiting for your signature',when:String(d.created_at||''),
        chip:signed?'Signed':'Your signature',tone:signed?'sig':'ask',act:view?{verb:signed?'View':'Look',href:view}:null});
      continue;
    }
    const est=d.kind==='estimate';const st=String(d.status||'sent');
    const yes=est?st==='approved':st==='accepted',no=st==='declined',old=st==='superseded',open=!yes&&!no&&!old;
    // PR 712 (sales 329): a proposal priced by the month or the year carries its plan, worded as the studio's record
    // words it: "$19.99 a month", or "$2,400, then $150 a month" beside a one-time total
    const pl=d.plan&&Number(d.plan.cents)>0?fmtMoney(Number(d.plan.cents)/100)+(d.plan.every==='year'?' a year':' a month'):'';
    const price=pl?(d.amount?amt+', then '+pl:pl):amt;
    rows.push({cat:'proposals',kind:est?'Estimate':'Proposal',title:d.title||(est?'Estimate':'Proposal'),
      info:[price,yes?(est?'approved':'accepted'):no?(est?'not now':'declined'):old?'replaced by a newer one':'waiting for your OK'].filter(Boolean).join(' · '),when:String(d.created_at||''),
      chip:yes?(est?'Approved':'Accepted'):no?(est?'Not now':'Declined'):old?'Replaced':'Your OK',tone:yes?'sig':open?'ask':'mute',act:view?{verb:open?'Look':'View',href:view}:null});
  }
  for(const sn of (snaps||[])){
    if(!sn||sn.failed)continue;
    for(const f of (sn.deliverables||[])){
      if(!f||!f.id)continue;
      const mine=isClientUpload(f);const ap=approvalForFile(sn.approvals,f.id);   // a snapshot keeps only the approvals still waiting
      rows.push({cat:'files',kind:mine?'File you sent':'File from your studio',title:f.title||'File',info:mine?'You sent this':'From your studio',when:String(f.created_at||''),
        chip:ap?'Your OK':mine?'You shared':'',tone:ap?'ask':'you',act:ap?{verb:'Look',apr:ap.id,pid:sn.id}:{verb:'Save',dl:f.id}});
    }
  }
  rows.sort((a,b)=>b.when.localeCompare(a.when));   // newest first, across kinds
  return rows;
}
function shelfGroups(rows,now){const out=[];let cur=null;for(const r of (rows||[])){const m=shelfMonth(r.when,now);if(!cur||cur.month!==m){cur={month:m,rows:[]};out.push(cur);}cur.rows.push(r);}return out;}
function shelfCounts(rows){const c={all:0,invoices:0,proposals:0,agreements:0,files:0};for(const r of (rows||[])){c.all++;c[r.cat]=(c[r.cat]||0)+1;}return c;}
function shelfOwe(unpaid){
  const due=(unpaid||[]).filter(i=>i&&(Number(i.amount)||0)>0);if(!due.length)return null;
  const next=due.slice().sort((a,b)=>String(a.due_date||'9999').localeCompare(String(b.due_date||'9999')))[0];
  return {total:due.reduce((a,i)=>a+(Number(i.amount)||0),0),count:due.length,next};
}
const PAGE = Deno.readTextFileSync(new URL('../../client.html', import.meta.url));
for (const f of [fmtMoney, moneyState, isClientUpload, approvalForFile, shelfDate, shelfDay, shelfMonth, shelfUrl, saidPaidOf, shelfRows, shelfGroups, shelfCounts, shelfOwe]) {
  ok(`mirror: client.html defines ${f.name} verbatim`, PAGE.includes(String(f)));
}
ok('mirror: MONEY_WORD and CLIENT_UPLOAD_NOTE verbatim', PAGE.includes("const MONEY_WORD={paid:'Paid',processing:'Processing',upcoming:'Upcoming',overdue:'Overdue',refunded:'Refunded',disputed:'Disputed',lost:'Dispute lost',draft:'Not sent yet'};") && PAGE.includes("const CLIENT_UPLOAD_NOTE='Uploaded by the client';"));

const NOW = new Date(2026, 10, 11, 12, 0, 0), TODAY = '2026-11-11';
const row = (rows, title) => rows.find((r) => r.title === title);
{
  const invs = [
    { id: 'i1', name: 'Second half', amount: 450, status: 'open', due_date: '2026-11-14', created_at: '2026-11-04T15:00:00Z', pay_url: 'https://pay.example/i1', view_url: 'https://app.example/doc.html?t=1' },
    { id: 'i2', name: 'Late one', amount: 90, status: 'open', due_date: '2026-11-01', created_at: '2026-10-20T15:00:00Z', pay_url: 'https://pay.example/i2' },
    { id: 'i3', name: 'Settling', amount: 150, status: 'open', processing_since: '2026-11-10T00:00:00Z', due_date: '2026-11-20', created_at: '2026-11-02T15:00:00Z', pay_url: 'https://pay.example/i3' },
    { id: 'i4', name: 'Just paid here', amount: 75, status: 'open', due_date: '2026-11-20', created_at: '2026-11-03T15:00:00Z', pay_url: 'https://pay.example/i4' },
    { id: 'i5', name: 'Deposit', amount: 600, status: 'paid', paid_at: '2026-10-02T15:00:00Z', created_at: '2026-10-01T15:00:00Z', view_url: 'https://app.example/doc.html?t=5' },
    { id: 'i6', name: 'Paid, no copy', amount: 20, status: 'paid', created_at: '2026-09-01T15:00:00Z', view_url: 'javascript:alert(1)' },
    { id: 'i7', name: 'Withdrawn', amount: 50, status: 'void', created_at: '2026-09-02T15:00:00Z' },
    { id: 'i8', name: 'No link, a copy', amount: 30, status: 'open', due_date: '2026-12-01', created_at: '2026-09-03T15:00:00Z', pay_url: 'http://pay.example/plain', view_url: '/doc.html?t=8' },
    { id: 'i9', name: 'No link, no copy', amount: 30, status: 'open', due_date: '2026-12-01', created_at: '2026-09-04T15:00:00Z' },
  ];
  const r = shelfRows(invs, [], [], [], TODAY, ['i4'], NOW);
  const a = row(r, 'Second half');
  ok('invoice: waiting → Upcoming, Pay in this tab, "$450 · due Nov 14"', a.chip === 'Upcoming' && a.tone === '' && a.act.verb === 'Pay' && a.act.pay === true && a.act.href === 'https://pay.example/i1' && a.info === '$450 · due Nov 14' && a.kind === 'Invoice' && a.cat === 'invoices');
  ok('invoice: past due → Overdue (the warning tone), still Pay', row(r, 'Late one').chip === 'Overdue' && row(r, 'Late one').tone === 'od' && row(r, 'Late one').act.verb === 'Pay');
  ok('invoice: a payment settling → Processing, never Pay, the confirming note', row(r, 'Settling').chip === 'Processing' && row(r, 'Settling').tone === 'pr' && row(r, 'Settling').act.note === 'processing' && row(r, 'Settling').info === '$150');
  ok('invoice: one this browser just paid → Processing too (no second charge)', row(r, 'Just paid here').chip === 'Processing' && row(r, 'Just paid here').act.note === 'processing');
  const d = row(r, 'Deposit');
  ok('invoice: paid → Paid, the receipt, "$600 · paid Oct 2"', d.chip === 'Paid' && d.tone === 'sig' && d.act.verb === 'Receipt' && d.act.href === 'https://app.example/doc.html?t=5' && !d.act.pay && d.info === '$600 · paid Oct 2');
  ok('invoice: a copy link that is not the studio’s https page opens nothing', row(r, 'Paid, no copy').act === null);
  ok('invoice: withdrawn → Voided, quiet, nothing to do', row(r, 'Withdrawn').chip === 'Voided' && row(r, 'Withdrawn').tone === 'mute' && row(r, 'Withdrawn').act === null && row(r, 'Withdrawn').info === '$50 · withdrawn');
  ok('invoice: no https pay link but a copy → View (a plain-http pay link is never offered)', row(r, 'No link, a copy').act.verb === 'View' && row(r, 'No link, a copy').act.href === '/doc.html?t=8');
  ok('invoice: no pay link and no copy → the payment-details note', row(r, 'No link, no copy').act.note === 'details');
  // builder item 452: the client said they paid another way: Checking, the note in place of Pay
  const said = shelfRows([
    { id: 's1', name: 'Told us', amount: 450, status: 'open', due_date: '2026-11-01', created_at: '2026-11-04T15:00:00Z', pay_url: 'https://pay.example/s1', said_paid: { on: '2026-11-08', how: 'by Zelle', pauses: true, words: 'You told us you paid by Zelle on Nov 8, 2026. Thank you; reminders pause while it is checked.' } },
    { id: 's2', name: 'Settling, told us', amount: 90, status: 'open', processing_since: '2026-11-10T00:00:00Z', created_at: '2026-11-03T15:00:00Z', pay_url: 'https://pay.example/s2', said_paid: { on: '2026-11-08', how: '', words: 'You told us you paid on Nov 8, 2026.' } },
    { id: 's3', name: 'Paid, told us', amount: 60, status: 'paid', paid_at: '2026-11-09T15:00:00Z', created_at: '2026-11-02T15:00:00Z', view_url: 'https://app.example/doc.html?t=s3', said_paid: { on: '2026-11-08', how: '', words: 'You told us you paid on Nov 8, 2026.' } },
  ], [], [], [], TODAY, [], NOW);
  const s1 = row(said, 'Told us');
  ok('452: a claim on a waiting invoice: Checking (the settling tone), the note, never Pay', s1.chip === 'Checking' && s1.tone === 'pr' && s1.act.note === 'said' && s1.act.inv.id === 's1' && !s1.act.pay && s1.info === '$450 · due Nov 1');
  ok('452: settling or paid, the claim changes nothing', row(said, 'Settling, told us').chip === 'Processing' && row(said, 'Settling, told us').act.note === 'processing' && row(said, 'Paid, told us').chip === 'Paid' && row(said, 'Paid, told us').act.verb === 'Receipt');
}
{
  const docs = [
    { kind: 'contract', id: 'c1', title: 'Website agreement', status: 'signed', signed_at: '2026-09-03T18:00:00Z', created_at: '2026-09-03T16:00:00Z', view_url: 'https://app.example/doc.html?t=c1' },
    { kind: 'contract', id: 'c2', title: 'Care agreement', status: 'sent', created_at: '2026-10-10T16:00:00Z', view_url: 'https://app.example/doc.html?t=c2' },
    { kind: 'proposal', id: 'p1', title: 'Your new website', status: 'accepted', amount: 2400, created_at: '2026-09-03T15:00:00Z', view_url: 'https://app.example/doc.html?t=p1' },
    { kind: 'proposal', id: 'p2', title: 'Care plan', status: 'sent', amount: 0, created_at: '2026-10-11T15:00:00Z', view_url: 'https://app.example/doc.html?t=p2' },
    { kind: 'proposal', id: 'p3', title: 'Old idea', status: 'declined', created_at: '2026-08-01T15:00:00Z', view_url: 'https://app.example/doc.html?t=p3' },
    { kind: 'proposal', id: 'p4', title: 'First draft', status: 'superseded', created_at: '2026-08-02T15:00:00Z' },
    { kind: 'estimate', id: 'e1', title: 'Spring refresh', status: 'sent', amount: 1200, created_at: '2026-10-21T15:00:00Z', view_url: 'https://app.example/doc.html?t=e1' },
    { kind: 'estimate', id: 'e2', title: 'Logo', status: 'approved', amount: 300, created_at: '2026-10-22T15:00:00Z', view_url: 'https://app.example/doc.html?t=e2' },
    { kind: 'estimate', id: 'e3', title: 'Signage', status: 'declined', amount: 80, created_at: '2026-10-23T15:00:00Z' },
  ];
  // sales item 120: an invoice paid in parts carries its number, says what is left of the whole, and its parts
  const parted = shelfRows([{ id: 'i13', number: '#0013', name: 'Website build', amount: 1000, status: 'open', due_date: '2099-01-01', created_at: '2026-11-04T15:00:00Z', pay_url: 'https://pay.example/i13', total: 1500, paid_so_far: 500,
    payments: [{ id: 'p1', amount: 500, paid_at: '2026-11-06T15:00:00Z', method: 'Check', view_url: 'https://docs.example/p1' }, { id: '', amount: 9 }] },
    { id: 'i12', number: '#0012', name: 'Deposit', amount: 600, status: 'paid', paid_at: '2026-10-02T15:00:00Z', created_at: '2026-10-01T15:00:00Z', total: 900, payments: [{ id: 'p0', amount: 300, paid_at: '2026-09-20T15:00:00Z', method: '', view_url: 'javascript:alert(1)' }] }], [], [], [], TODAY, [], NOW);
  ok('item 120: the row is named with the invoice number', parted[0].kind === 'Invoice #0013' && parted[1].kind === 'Invoice #0012', JSON.stringify(parted.map((x) => x.kind)));
  ok('item 120: open, it says what is left of the whole', parted[0].info.startsWith('$1,000 left of $1,500 · due '), parted[0].info);
  ok('item 120: paid, it says the whole', parted[1].info.startsWith('$900 · paid '), parted[1].info);
  ok('item 120: its parts ride along, a part with no id is dropped, and only a safe link is kept', parted[0].parts.length === 1 && parted[0].parts[0].view === 'https://docs.example/p1' && parted[0].parts[0].method === 'Check' && parted[1].parts[0].view === '', JSON.stringify(parted.map((x) => x.parts)));
  {
    // sales items 126, 127: money that came back through Stripe, in the client's words
    const back = shelfRows([
      { id: 'r1', number: '#0013', name: 'Website build', amount: 1000, status: 'paid', paid_at: '2026-11-02T15:00:00Z', refunded_cents: 100000, view_url: 'https://docs.example/r1' },
      { id: 'r2', number: '#0014', name: 'Logo set', amount: 500, status: 'paid', paid_at: '2026-11-03T15:00:00Z', refunded_cents: 20000, view_url: 'https://docs.example/r2' },
      { id: 'r3', number: '#0015', name: 'Hosting', amount: 300, status: 'paid', paid_at: '2026-11-04T15:00:00Z', dispute_status: 'lost' },
      { id: 'r4', number: '#0016', name: 'Photos', amount: 400, status: 'paid', paid_at: '2026-11-05T15:00:00Z', dispute_status: 'open' },
    ], [], [], [], TODAY, [], NOW);
    const by = (t) => back.find((x) => x.title === t);
    ok('items 126, 127: Refunded, Paid with what came back, Returned and Disputed, each with its paid day and no Pay',
      by('Website build').chip === 'Refunded' && /paid Nov 2/.test(by('Website build').info)
      && by('Logo set').chip === 'Paid' && /paid Nov 3 · \$200 refunded/.test(by('Logo set').info) && by('Logo set').act.verb === 'Receipt'
      && by('Hosting').chip === 'Returned' && by('Photos').chip === 'Disputed' && back.every((x) => !(x.act && x.act.pay)), JSON.stringify(back.map((x) => [x.title, x.chip, x.info])));
  }
  ok('item 120: an invoice without parts has an empty list', shelfRows([{ id: 'x', name: 'A', amount: 5, status: 'open', created_at: '2026-11-01' }], [], [], [], TODAY, [], NOW)[0].parts.length === 0);
  const r = shelfRows([], docs, [], [], TODAY, [], NOW);
  const s1 = row(r, 'Website agreement'), s2 = row(r, 'Care agreement');
  ok('agreement: signed → Signed, View, "signed Sep 3"', s1.cat === 'agreements' && s1.kind === 'Agreement' && s1.chip === 'Signed' && s1.tone === 'sig' && s1.act.verb === 'View' && s1.info === 'signed Sep 3');
  ok('agreement: the server’s words for when it was signed, in the studio’s time, are used as they come', shelfRows([], [{ ...docs[0], signed_words: 'Sep 3, 2026, 11:00 AM Pacific time' }], [], [], TODAY, [], NOW)[0].info === 'signed Sep 3, 2026, 11:00 AM Pacific time');
  ok('agreement: waiting → Your signature, Look', s2.chip === 'Your signature' && s2.tone === 'ask' && s2.act.verb === 'Look' && s2.info === 'waiting for your signature');
  ok('proposal: accepted → Accepted, "$2,400 · accepted", View', row(r, 'Your new website').chip === 'Accepted' && row(r, 'Your new website').info === '$2,400 · accepted' && row(r, 'Your new website').act.verb === 'View' && row(r, 'Your new website').cat === 'proposals');
  ok('proposal: waiting → Your OK, Look; no amount, no "$0"', row(r, 'Care plan').chip === 'Your OK' && row(r, 'Care plan').tone === 'ask' && row(r, 'Care plan').act.verb === 'Look' && row(r, 'Care plan').info === 'waiting for your OK');
  ok('proposal: declined and replaced read quietly', row(r, 'Old idea').chip === 'Declined' && row(r, 'Old idea').tone === 'mute' && row(r, 'First draft').chip === 'Replaced' && row(r, 'First draft').act === null);
  ok('estimate: waiting → Your OK with its amount; approved → Approved; declined → Not now', row(r, 'Spring refresh').kind === 'Estimate' && row(r, 'Spring refresh').chip === 'Your OK' && row(r, 'Spring refresh').info === '$1,200 · waiting for your OK'
    && row(r, 'Logo').chip === 'Approved' && row(r, 'Logo').tone === 'sig' && row(r, 'Signage').chip === 'Not now' && row(r, 'Signage').info === '$80 · not now');

  // PR 718 review item 2 (PR 712 sends each proposal's plan): the plan reads as the studio's record words it
  const plans = shelfRows([], [
    { kind: 'proposal', id: 'pl1', title: 'Monthly care', status: 'sent', amount: 0, plan: { cents: 1999, every: 'month' }, created_at: '2026-11-04' },
    { kind: 'proposal', id: 'pl2', title: 'New site and care', status: 'accepted', amount: 2400, plan: { cents: 15000, every: 'month' }, created_at: '2026-11-03' },
    { kind: 'proposal', id: 'pl3', title: 'Hosting', status: 'sent', amount: 0, plan: { cents: 24000, every: 'year' }, created_at: '2026-11-02' },
    { kind: 'proposal', id: 'pl4', title: 'No plan', status: 'sent', amount: 0, plan: { cents: 0, every: 'month' }, created_at: '2026-11-01' },
  ], [], [], TODAY, [], NOW);
  ok('plan: "$19.99 a month" alone, "$2,400, then $150 a month" with a total, "$240 a year", and a 0 plan says nothing',
    row(plans, 'Monthly care').info === '$19.99 a month · waiting for your OK' && row(plans, 'New site and care').info === '$2,400, then $150 a month · accepted'
    && row(plans, 'Hosting').info === '$240 a year · waiting for your OK' && row(plans, 'No plan').info === 'waiting for your OK', JSON.stringify(plans.map((x) => [x.title, x.info])));
}
{
  const snaps = [
    { id: 'p1', name: 'Website build', approvals: [{ id: 'ap1', subject_type: 'deliverable', subject_id: 'f3', status: 'pending' }], deliverables: [
      { id: 'f1', title: 'Homepage mockup.png', note: '', created_at: '2026-11-03T15:00:00Z' },
      { id: 'f2', title: 'Kitchen photos.jpg', note: 'Uploaded by the client. Filed.', created_at: '2026-10-15T15:00:00Z' },
      { id: 'f3', title: 'Logo options.pdf', note: '', created_at: '2026-10-16T15:00:00Z' },
    ] },
    { id: 'p2', name: 'Broken', failed: true, approvals: [], deliverables: [{ id: 'fx', title: 'never shown' }] },
  ];
  const r = shelfRows([], [], snaps, [], TODAY, [], NOW);
  ok('file: from the studio → Save (download)', row(r, 'Homepage mockup.png').kind === 'File from your studio' && row(r, 'Homepage mockup.png').act.verb === 'Save' && row(r, 'Homepage mockup.png').act.dl === 'f1' && row(r, 'Homepage mockup.png').chip === '');
  ok('file: one you sent → "File you sent", You shared', row(r, 'Kitchen photos.jpg').kind === 'File you sent' && row(r, 'Kitchen photos.jpg').chip === 'You shared');
  ok('file: waiting for your OK → Your OK, Look opens the approval in place', row(r, 'Logo options.pdf').chip === 'Your OK' && row(r, 'Logo options.pdf').act.apr === 'ap1' && row(r, 'Logo options.pdf').act.pid === 'p1');
  ok('file: a project that failed to load adds nothing (its line says so instead)', !row(r, 'never shown') && r.length === 3);
}
{
  const r = shelfRows(
    [{ id: 'i1', name: 'Nov invoice', amount: 10, status: 'open', due_date: '2026-11-30', created_at: '2026-11-04T15:00:00Z' }],
    [{ kind: 'proposal', id: 'p', title: 'Sep proposal', status: 'sent', created_at: '2026-09-03T15:00:00Z' }, { kind: 'proposal', id: 'q', title: 'Last year', status: 'sent', created_at: '2025-12-20T15:00:00Z' }],
    [{ id: 'p1', name: 'P', approvals: [], deliverables: [{ id: 'f', title: 'Oct file', created_at: '2026-10-05T15:00:00Z' }, { id: 'g', title: 'Undated file' }] }],
    [], TODAY, [], NOW);
  ok('order: newest first across kinds, undated last', r.map((x) => x.title).join('|') === 'Nov invoice|Oct file|Sep proposal|Last year|Undated file');
  const g = shelfGroups(r, NOW);
  ok('months: this year by name, another year with its year, undated under Earlier', g.map((x) => x.month).join('|') === 'November|October|September|December 2025|Earlier' && g[0].rows.length === 1);
  const c = shelfCounts(r);
  ok('counts: per filter and in all', c.all === 5 && c.invoices === 1 && c.proposals === 2 && c.files === 2 && c.agreements === 0);
}
{
  // item 179: the monthly reports that went out, newest first from the server
  const reps = [{ month: '2026-10', label: 'October 2026', opened: false }, { month: '2026-09', label: 'September 2026', opened: false }, { month: '2025-12', label: 'December 2025', opened: false }, { month: 'soon' }];
  const r = shelfRows([], [], [], reps, TODAY, [], NOW);
  const oct = row(r, 'October report');
  ok('report: named for its month, filed under the month it went out, Open to download', oct && oct.cat === 'reports' && oct.kind === 'Monthly report' && oct.when === '2026-11-01' && oct.act.verb === 'Open' && oct.act.rep === '2026-10' && oct.info === 'PDF · visitors, searches and what changed');
  ok('report: only the newest says New, and only until it’s opened', oct.chip === 'New' && row(r, 'September report').chip === '' && shelfRows([], [], [], [{ month: '2026-10', opened: true }], TODAY, [], NOW)[0].chip === '');
  ok('report: a website on its own host says what its report holds, not visitors (builder item 943)', shelfRows([], [], [], [{ month: '2026-10', opened: true, watched: true }], TODAY, [], NOW)[0].info === 'PDF · the days it answered, its padlock and its domain');
  const dec = row(r, 'December 2025 report');
  ok('report: another year’s month names its year; December went out in January', !!dec && dec.when === '2026-01-01');
  ok('report: something that isn’t a month adds nothing', r.length === 3);
  const g = shelfGroups(r, NOW);
  ok('report: October’s report sits under November', g[0].month === 'November' && g[0].rows[0].title === 'October report');
  ok('report: counted under its own filter', shelfCounts(r).reports === 3);
}
{
  ok('owe: nothing unpaid → no card', shelfOwe([]) === null && shelfOwe(null) === null && shelfOwe([{ id: 'z', amount: 0 }]) === null);
  const o = shelfOwe([{ id: 'a', name: 'A', amount: 100, due_date: '2026-12-01' }, { id: 'b', name: 'B', amount: 50.5, due_date: '2026-11-20' }, { id: 'c', name: 'C', amount: 10 }]);
  ok('owe: the total, how many, and the one due first (undated last)', o.total === 160.5 && o.count === 3 && o.next.id === 'b');
}
{
  const d = shelfDate('2026-11-14');
  ok('dates: a bare day is that day on the client’s calendar', d.getFullYear() === 2026 && d.getMonth() === 10 && d.getDate() === 14 && d.getHours() === 0);
  ok('dates: nothing, or nonsense, is no date', shelfDate('') === null && shelfDate('soon') === null && shelfDay('', NOW) === '' && shelfMonth('', NOW) === 'Earlier');
  ok('links: the studio’s https pages and same-site paths only', shelfUrl('https://a.example/x') === 'https://a.example/x' && shelfUrl('/doc.html?t=1') === '/doc.html?t=1'
    && shelfUrl('//evil.example/x') === '' && shelfUrl('http://a.example') === '' && shelfUrl('javascript:alert(1)') === '' && shelfUrl(null) === '');
}
const failed = results.filter((p) => !p).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) Deno.exit(1);
