// ── Sales item 544: "Save as template" shows its words first ──
// The box on a deal (pipeline.html), fetched on the first press, so the page itself stays light. The server puts the blanks
// back where this client's name, work and price stood (lib/template_words.ts); what nobody can be sure of is listed here,
// one place at a time, and the studio reads the words before anything is kept. The document itself never changes.
(function(){
'use strict';
if(window.ddsTemplateBox)return;
const $=(id)=>document.getElementById(id);
const esc=(s)=>String(s==null?'':s).replace(/[&<>"']/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const CSS=`#tplDlg{max-width:720px;max-height:calc(100dvh - 32px);overflow:auto;border-radius:20px}
#tplDlg form{padding:24px}
#tplDlg h2{margin:0 0 4px;font-size:20px}
#tplDlg h2:focus{outline:none}
#tplDlg h3{margin:18px 0 6px;font-size:15px}
#tplDlg p{margin:0 0 10px;font-size:14px}
#tplDlg label{display:block;margin:12px 0 4px;font-size:13px;font-weight:600}
#tplDlg input,#tplDlg textarea{width:100%;box-sizing:border-box;font-size:16px}
#tplDlg textarea{min-height:240px;line-height:1.5}
#tplDlg ul{list-style:none;margin:0;padding:0}
#tplDlg li{padding:10px 0;border-top:1px solid var(--line,#e9e4dc);font-size:14px}
#tplDlg li b{display:block;font-size:13px}
#tplDlg li q{display:block;overflow-wrap:anywhere;margin:2px 0 8px}
#tplDlg mark{background:var(--warn-soft,#f6ead2);color:inherit;border-radius:4px;padding:0 3px;font-weight:600}
#tplDlg .tb{display:flex;flex-wrap:wrap;gap:8px}
#tplDlg .tb .btn{min-height:44px}
#tplDlg .foot{justify-content:flex-end;margin-top:18px}
#tplDlg .err{color:var(--bad,#b32929);margin:12px 0 0}`;
const WHY={name:'This could be their name.',other:'This is another client of yours.',work:'This could be your name for their work.',sum:'This amount could be theirs alone.',date:'This date could be theirs alone.',contact:'This is a way to reach somebody.'};
/** o: { api(path, method, body), kind: 'proposal' | 'contract', id, toast(words, bad), done() }. Resolves once the box is open. */
async function open(o){
  const from=o.kind==='contract'?{from_contract_id:o.id}:{from_proposal_id:o.id},late=()=>Object.assign(new Error('This is being updated. Try again in a few minutes.'),{status:0});
  // a server from before this answers with a template, or asks for its name
  const t=(await o.api('/sales/templates','POST',{kind:o.kind,check:true,...from}).catch((e)=>{throw e.status===422?late():e;})).data;
  if(!t||!Array.isArray(t.look))throw late();
  const what=o.kind==='contract'?'agreement':'proposal';
  let d=$('tplDlg');
  if(!d){const st=document.createElement('style');st.textContent=CSS;document.head.appendChild(st);d=document.createElement('dialog');d.id='tplDlg';d.setAttribute('aria-labelledby','tbH');document.body.appendChild(d);}
  const changed=t.put||[];
  d.innerHTML=`<form method="dialog" novalidate><h2 id="tbH" tabindex="-1">Save as a template</h2>
    <p>Every new deal can start from it, so this client’s words come out first. The ${what} itself stays as it is.</p>
    <label for="tbName">Template name</label><input id="tbName" maxlength="120" autocomplete="off" placeholder="${what==='agreement'?'Standard service agreement':'Standard website package'}">
    <div id="tbLook"></div>
    <label for="tbTitle">Title</label><input id="tbTitle" maxlength="200" autocomplete="off"${t.title_gone?' aria-describedby="tbGone"':''}>
    ${t.title_gone?'<p class="mut" id="tbGone">Its title named them, so it was left out. Give it one that fits every client, or leave it empty.</p>':''}
    ${(t.lines||[]).map((_l,i)=>`<label for="tbLine${i}">Line ${i+1}</label><input id="tbLine${i}" maxlength="200" autocomplete="off">`).join('')}
    ${t.stays?`<p class="mut">${esc(t.stays)}</p>`:''}
    ${what==='agreement'||t.body?`<label for="tbBody">${what==='agreement'?'Agreement text':'Notes'}</label><textarea id="tbBody" aria-describedby="tbHow"></textarea><p class="mut" id="tbHow">Words in {{ }} are filled in for each client.</p>`:''}
    ${changed.length?`<details><summary>What was taken out (${changed.length})</summary><ul>${changed.map((p)=>`<li>“${esc(p.was)}” is now ${esc(p.now)}${p.times>1?', in '+p.times+' places':''}</li>`).join('')}</ul></details>`:''}
    <p class="err" id="tbErr" role="alert" hidden></p>
    <div class="tb foot"><button type="button" class="btn ghost" id="tbNo">Cancel</button><button type="submit" class="btn" id="tbSave">Save template</button></div></form>`;
  const F={};   // each box, and its words as last seen, so a place is still found after something before it changed
  for(const [key,id,v] of [['title','tbTitle',t.title],['body','tbBody',t.body],...(t.lines||[]).map((l,i)=>['line:'+i,'tbLine'+i,l])]){const el=$(id);if(!el)continue;el.value=v||'';F[key]={el,was:el.value};}
  let look=t.look.filter((l)=>F[l.in]&&F[l.in].was.substr(l.at,l.what.length)===l.what),dirty=false;
  const follow=(key)=>{
    const f=F[key],a=f.was,b=f.el.value;if(a===b)return;
    let i=0;while(i<a.length&&i<b.length&&a[i]===b[i])i++;
    let j=0;while(j<a.length-i&&j<b.length-i&&a[a.length-1-j]===b[b.length-1-j])j++;
    const n=look.length;
    look=look.filter((l)=>{if(l.in!==key||l.at+l.what.length<=i)return true;if(l.at>=a.length-j){l.at+=b.length-a.length;return true;}return false;});
    f.was=b;dirty=true;return n!==look.length;
  };
  const draw=()=>{
    const n=look.length;
    $('tbLook').innerHTML=n?`<h3><span role="status">Look at ${n===1?'this':'these '+n} before you save</span></h3><ul>${look.map((l,i)=>{const w=F[l.in].was,a=l.at,e=a+l.what.length;return `<li><b>${WHY[l.kind]||'Is this theirs alone?'}</b><q>${a>40?'…':''}${esc(w.slice(Math.max(0,a-40),a))}<mark>${esc(l.what)}</mark>${esc(w.slice(e,e+40))}${e+40<w.length?'…':''}</q><div class="tb"><button type="button" class="btn ghost" data-blank="${i}">${l.blank?'Make it a blank':'Take it out'}</button><button type="button" class="btn ghost" data-keep="${i}">Leave it</button></div></li>`;}).join('')}</ul>`:t.look.length?'<h3><span role="status">Everything is looked at</span></h3>':'';
  };
  const next=(i)=>{draw();const b=$('tbLook').querySelector(`[data-blank="${Math.min(i,look.length-1)}"]`);(b||$('tbSave')).focus();};
  $('tbLook').onclick=(e)=>{
    const b=e.target.closest('button');if(!b)return;
    const i=+(b.dataset.blank||b.dataset.keep),l=look[i];
    if(b.dataset.blank!==undefined){const f=F[l.in],w=f.el.value;f.el.value=w.slice(0,l.at)+(l.blank||'')+w.slice(l.at+l.what.length);follow(l.in);look=look.filter((x)=>x!==l);}
    else look.splice(i,1);
    next(i);
  };
  for(const key of Object.keys(F))F[key].el.addEventListener('input',()=>{if(follow(key))draw();});
  draw();
  const shut=async()=>{if(dirty&&!(await ddsConfirm({title:'Close without saving?',text:'The words you changed here are lost.',yes:'Close',no:'Keep editing',danger:true})))return;d.close();};
  d.oncancel=(e)=>{if(e.target!==d)return;e.preventDefault();shut();};
  $('tbNo').onclick=shut;
  d.querySelector('form').onsubmit=async(e)=>{
    e.preventDefault();
    const err=(m)=>{const x=$('tbErr');x.textContent=m;x.hidden=!m;},name=$('tbName').value.trim(),val=(k)=>F[k]?F[k].el.value:'';err('');
    if(!name){err('Give the template a name.');$('tbName').focus();return;}
    $('tbSave').disabled=true;
    try{await o.api('/sales/templates','POST',{kind:o.kind,name,...from,checked:true,title:val('title'),body:val('body'),lines:(t.lines||[]).map((_l,i)=>val('line:'+i))});d.close();o.toast('Template saved. It’s on every deal now.');o.done();}
    catch(x){err(x&&x.message?x.message:'That didn’t save. Try again.');$('tbSave').disabled=false;}
  };
  d.showModal();$('tbH').focus();   // read out first, and the top on a phone
}
window.ddsTemplateBox=open;
})();
