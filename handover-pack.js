// ── Sales item 93: the hand-over pack for a client who leaves ──────────────────
// The box on a customer's record (crm.html), which fetches this file as its More menu opens, so the page itself stays light.
// Download builds the zip now (GET /handover/pack, scoped to the customer's site);
// Email sends the business's owner a note that it waits on their portal's Account page.
// Making it changes nothing: their site stays live until the studio pauses it.
(function(){
'use strict';
if(window.ddsHandover)return;
const $=(id)=>document.getElementById(id);
const esc=(s)=>String(s==null?'':s).replace(/[&<>"']/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const CSS=`#handoverDlg{margin:auto;border:none;border-radius:20px;padding:0;width:min(620px,calc(100% - 32px));max-height:calc(100dvh - 32px);overflow:auto;background:var(--card);color:var(--ink);box-shadow:0 24px 60px rgba(26,13,64,.25)}
#handoverDlg::backdrop{background:rgba(23,21,34,.42)}
#handoverDlg form{padding:24px 24px 20px}
#handoverDlg h2{margin:0 0 4px;font-size:20px;font-weight:700;color:var(--ink);opacity:1}
#handoverDlg h2:focus{outline:none}
#handoverDlg .hosub{margin:0 0 14px;color:var(--soft);font-size:14px}
#handoverDlg ul{list-style:none;margin:0;padding:0;display:grid;gap:10px}
#handoverDlg li{display:grid;grid-template-columns:38px 1fr;gap:12px;align-items:start}
#handoverDlg .hoic{width:38px;height:38px;border-radius:12px;background:var(--p-soft);color:var(--p);display:grid;place-items:center}
#handoverDlg .hoic svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
#handoverDlg b{display:block;font-size:14px}
#handoverDlg li span{font-size:13px;color:var(--soft)}
#handoverDlg .hofoot{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-top:18px}
#handoverDlg .hofoot .note{flex:1 1 180px;font-size:12.5px;color:var(--faint)}
#handoverDlg .hofoot .abtn{height:44px;border-radius:999px;padding:0 18px;font-size:14px}
#handoverDlg .hoerr{color:var(--bad,#b32929);font-size:13.5px;margin:12px 0 0}`;
const ICONS={photos:'<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-8 8"/>',
  domain:'<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  key:'<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3"/>'};
const icon=(k,shared)=>`<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONS[k]||shared[k]||''}</svg>`;
const ITEMS=[['site','Their website, ready to host anywhere','Every page as plain files, with a note on how to put them online with any host.'],
  ['photos','Their photos and files','At full size. A very large file comes as a link that works for 30 days.'],
  ['domain','Their domain','Where it is registered, when it renews, and the records that keep the site and email working.'],
  ['person','Their customers','Enquiries, sign-ups, bookings and reviews, as spreadsheets.'],
  ['paid','Their invoices and receipts from you','Every invoice and what was paid, as a spreadsheet.'],
  ['key','Who owns what','The accounts to hand over: the domain, the Google listing and Search Console, with a step for each.']];
/** o: { name, website (the state their record gives it, '' while that isn't known), scope, icons, toast(words, kind),
 *  back() → what has the keyboard once the box is closed, notify() → { ok, body } } */
function open(o){
  let d=$('handoverDlg');
  if(d&&d.open)return;
  const name=o.name,at=o.website||'';   // one with its own host, or none at all: no website is in the pack. '' while it isn't known, or couldn't be read: nothing is promised about one
  if(!d){
    const st=document.createElement('style');st.textContent=CSS;document.head.appendChild(st);
    d=document.createElement('dialog');d.id='handoverDlg';d.setAttribute('aria-labelledby','hoH');document.body.appendChild(d);
  }
  d.onclose=()=>{const t=o.back();if(t)t.focus();};
  d.innerHTML=`<form method="dialog"><h2 id="hoH" tabindex="-1">Hand-over pack for ${esc(name)}</h2><p class="hosub">Everything they need if they move on, in one download. Making it changes nothing${at==='ours'?': their site stays live until you pause it.':at==='elsewhere'?'. Their website is with its own host, so its pages aren’t in it.':'.'}</p>
    <ul>${ITEMS.filter(([i])=>i!=='site'||!at||at==='ours').map(([i,t,s])=>`<li><span class="hoic" aria-hidden="true">${icon(i,o.icons)}</span><div><b>${esc(i==='site'&&!at?'Their website, if we host it':t)}</b><span>${esc(s)}</span></div></li>`).join('')}</ul>
    <p class="hoerr" id="hoErr" role="alert" hidden></p>
    <div class="hofoot"><span class="note">The email asks them to sign in and download it from Account in their portal.</span><button type="button" class="abtn" id="hoMail">Email them a link</button><button type="button" class="abtn primary" id="hoGet">Download the pack</button></div></form>`;
  const err=(m)=>{const e=$('hoErr');e.textContent=m;e.hidden=false;};
  $('hoGet').addEventListener('click',async()=>{
    const b=$('hoGet');b.disabled=true;b.textContent='Gathering everything…';$('hoErr').hidden=true;
    try{
      const r=await ddsApi.raw('/handover/pack',{scope:o.scope});
      if(!r.ok||!/zip/.test(r.headers.get('Content-Type')||'')){const j=await r.json().catch(()=>({}));throw new Error((j&&j.message)||(r.status===404?'The hand-over pack arrives with the next update.':'The pack didn’t download. Try again.'));}
      const blob=await r.blob();const fname=(/filename="([^"]+)"/.exec(r.headers.get('Content-Disposition')||'')||[])[1]||('hand-over-pack-'+(String(name).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,40)||'customer')+'.zip');
      const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=fname;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove();},0);
      d.close();o.toast('Downloaded '+fname+'.','ok');
    }catch(x){err(x&&x.message?x.message:'The pack didn’t download. Try again.');}
    finally{if(b.isConnected){b.disabled=false;b.textContent='Download the pack';}}
  });
  $('hoMail').addEventListener('click',async()=>{
    const b=$('hoMail');b.disabled=true;$('hoErr').hidden=true;
    const r=await o.notify();
    b.disabled=false;
    if(!r.ok)return err((r.body&&r.body.message)||'That email didn’t go out. Try again.');
    d.close();o.toast('Sent to '+((r.body&&r.body.data&&r.body.data.to)||'them')+'. They download it from Account in their portal.','ok');   // builder 803: the pack is on the portal's Account page
  });
  d.showModal();$('hoH').focus();   // the top of the dialog, read out first, on a phone too
}
window.ddsHandover={open};
})();
