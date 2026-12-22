// ── The pitch pack's build box on Prospects (sales items 113, 119, 342) ─────────
// One call per piece, with honest progress. prospects.html loads this on the first press of a pitch pack
// button and calls packBox(); the box itself and the page's helpers ($, esc, api, toast, load, SAVED) are the page's.
let PACK_ID='',PACK_BUSY=false,PACK_REBUILD=false,PACK_RUN=0;   // sales item 342: each build knows its own prospect, and stops when the box closes
// item 119: Rebuild starts a finished pack over; the link already sent keeps working and shows the new results
function packBox(id,rebuild){
  PACK_ID=id;PACK_BUSY=false;PACK_REBUILD=!!rebuild;PACK_RUN++;
  const p=SAVED.find(x=>x.id===id);
  $('packSteps').innerHTML='';
  $('pk-go').hidden=false;$('pk-go').disabled=false;$('pk-go').textContent=rebuild?'Rebuild it':(p&&p.pack_status==='building')?'Carry on building':'Build it';
  $('pk-copy').hidden=true;$('pk-open').hidden=true;$('pk-open').style.display='none';
  $('packNote').textContent=rebuild
    ?'This checks their website, two nearby businesses and AI visibility again. The link you already sent keeps working and shows the new results. Each check takes up to a minute.'
    :'Their website score and AI visibility, beside two nearby businesses — one link you can send them. Each check takes up to a minute; this can run for a few minutes in all.';
  $('packDlg').showModal();
}
async function buildPack(){
  if(PACK_BUSY)return;PACK_BUSY=true;
  const steps=$('packSteps');const go=$('pk-go');go.disabled=true;go.textContent='Building…';
  const id=PACK_ID,run=PACK_RUN,mine=()=>run===PACK_RUN&&$('packDlg').open;   // a box closed or opened for another business stops this build
  let guard=0,res=null,waits=0;
  while(guard++<8){
    if(!mine())return;
    steps.innerHTML=`<p>Working — piece ${Math.min(guard,4)} of 4… keep this open.</p>`;
    let r;try{r=await api('/sales/prospects/'+id+'/pack','POST',PACK_REBUILD?{rebuild:true}:{});}catch(_){r={ok:false,body:{}};}
    if(!mine())return;
    if(r.ok)PACK_REBUILD=false;   // the pack started over; the next calls carry on building it
    if(!r.ok){PACK_BUSY=false;go.disabled=false;go.textContent='Try again';steps.innerHTML=`<p>${esc((r.body&&r.body.message)||'That didn’t work — try again.')}</p>`;return;}
    res=r.body.data;
    // another tab or press is building this pack's next piece: wait for it, never run the same check twice
    if(res&&res.busy&&waits++<30){guard--;steps.innerHTML=`<p>${res.done} of ${res.total} pieces done… another window is working on the next one.</p>`;await new Promise(ok=>setTimeout(ok,4000));continue;}
    steps.innerHTML=`<p>${res.done} of ${res.total} pieces done…</p>`;
    if(res.state==='ready')break;
  }
  PACK_BUSY=false;
  if(res&&res.state==='ready'){
    const notes=Array.isArray(res.notes)?res.notes:[];
    steps.innerHTML='<p>Done. The link below is public but unguessable — send it in your email.</p>'
      +(notes.length?`<div class="pnotes" style="margin-top:10px"><b>What the pack couldn’t check</b>, only you see this:<ul>${notes.map(x=>`<li>${esc(x)}</li>`).join('')}</ul></div>`:'');
    go.hidden=true;
    const url=location.origin+res.share_url;
    $('pk-copy').hidden=false;$('pk-copy').onclick=async()=>{try{await navigator.clipboard.writeText(url);toast('Link copied.');}catch(_){toast(url,'err');}};   // it couldn't copy: the link itself, to copy by hand
    const op=$('pk-open');op.hidden=false;op.style.display='inline-flex';op.href=res.share_url;
    load();
  }else{
    go.disabled=false;go.textContent='Carry on building';
    steps.innerHTML+='<p>Still going — press “Carry on building” to finish.</p>';
  }
}
$('pk-close').addEventListener('click',()=>$('packDlg').close());
$('pk-go').addEventListener('click',buildPack);
