// ── Builder list item 131: a client's site sends its forms from the page ─────
// A visitor's message used to be a plain form post to the server's own address
// (…supabase.co/functions/v1/presence/forms/<site>/submit). When all went well the
// server sent them back to the site's thank-you page; but a slow or sleeping server,
// a busy minute or a lost connection left them on a blank page at a strange address,
// and their words were gone from view.
//
// Now every page that holds one of the site's forms carries one small script that
// sends it from the page: the button says "Sending…", the thank-you shows where the
// form was, and when the server refuses it, or says nothing for 15 seconds, the
// visitor is told plainly that it didn't send and how else to reach the business,
// with everything they typed still in the boxes. With scripts off, the plain form
// post works exactly as before (the server still answers it with a page).
//
// The business's phone and email ride on <body> (data-reach-tel, data-reach-mail) on
// those pages, so the booking widget's script (also here, bookingScript) can say the
// same "call or email" line when booking fails. Both already show on every page.
//
// Pure: no I/O, no clock. Deterministic bytes, so goldens stay stable. All visitor-
// facing text is built with createElement and textContent, never parsed as HTML.
// One import, the Call number's rule (lib/phone_bar.ts, which imports nothing and which e2e.yml
// names too): a browser test (tests/e2e/site-send.spec.ts) drives this very script, and e2e.yml
// runs the browser suite for a change to either file, so nothing this file pulls in goes untested.
import { dialNumber } from './phone_bar.ts';
import { FORM_CSS } from './forms.ts';

/** Builder item 763 (review Dec 13, L06 opt-c): every form carried the same 3 kB style block, so a
 *  page with a form and a pop-up form, or two forms, carried it twice. The first is kept. Pure. */
export function formStylesOnce(html: string): string {
  const at = html.indexOf(FORM_CSS);
  if (at < 0) return html;
  const head = html.slice(0, at + FORM_CSS.length), rest = html.slice(at + FORM_CSS.length);
  return rest.includes(FORM_CSS) ? head + rest.split(FORM_CSS).join('') : html;
}

type FileMap = Record<string, string | Uint8Array>;
/** The parts of a site's content and address this file reads (lib/render_types.ts has the rest). */
interface ReachContent { identity?: { phone?: string; email?: string }; locations?: Array<{ phone?: string }> }
interface SendSite { formEndpoint?: string; bookEndpoint?: string }
// the same escaping as lib/markdown.ts esc() and attr(), which the templates use
const esc = (s: unknown): string => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const attr = esc;

export { VISITOR_ROUTE } from './visitor_route.ts';   // builder item 761: the router asks it of every call

/** How long the page waits for an answer before it says the message didn't send. A form that
 *  carries photos waits this long with nothing moving: every bit of the upload starts it again
 *  (review Dec 13, L09 #1: one timer once covered the whole upload, so two or three phone photos
 *  on an ordinary phone connection never arrived). */
export const SEND_WAIT_MS = 15000;
/** Review Dec 13, 11 #1: a booking that got no answer at all (the connection, not the server) is
 *  sent once more by itself after this pause, before the visitor is told. Review of PR 699: so is a
 *  form's photo send that failed before any of it moved (listening for the upload's progress makes
 *  the browser check with the host first, the check that once failed a booking); nothing reached
 *  the server then, so it can't send twice. */
export const SEND_RETRY_MS = 1500;
/** Builder item 830, review: the booking form asks the server what can be booked, and waits this long for the answer
 *  before it draws the page's own copy (a cold or stuck server never keeps a visitor on "Loading…"); an answer after
 *  that still counts (BOOKING_JS late). */
export const ASK_FIRST_MS = 1000;
/** Item 147: a "Photo or file" field's limit per file (lib/forms.ts FILE_FIELD.mb), checked
 *  in the page so nobody waits for a big upload the server would refuse. */
export const FILE_MAX_MB = 10;
/** Item 140: a send waits until its time ticket is this old (the server wants three
 *  seconds; the half second covers its rounding), and asks for a new one after 20 minutes
 *  (builder item 391: a ticket is good for 30, lib/form_check.ts TICKET_MAX_AGE_S). */
export const TICKET_SETTLE_MS = 3500;
export const TICKET_FRESH_MS = 20 * 60_000;

export interface SiteReach { tel: string; mail: string; dial: string }

/** The phone and email a visitor can use instead: the first location's phone (or the
 *  business's), and the business email when it looks like one. The templates show the same. */
export function siteReach(c: ReachContent | null | undefined): SiteReach {
  const tel = String(c?.locations?.[0]?.phone || c?.identity?.phone || '').trim().slice(0, 40);
  const mail = String(c?.identity?.email || '').trim().slice(0, 254);
  // review Dec 13, 02 #5: the number a Call link dials, by the one rule (lib/phone_bar.ts dialNumber); '' leaves `tel` as words
  return { tel: /\d/.test(tel) ? tel : '', mail: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail) ? mail : '', dial: dialNumber(tel) };
}

const STYLE = `<style>.ps-note{margin:12px 0 0}.ps-note:empty{margin:0}.ps-note.is-err,.ps-why{border-left:3px solid #b42318;padding-left:10px}.ps-why{display:block;margin-top:6px;font-weight:400}.ps-note a{color:inherit;text-decoration:underline}.ps-sent{padding:18px 20px;border:1px solid var(--line,#ddd);border-radius:10px;margin:24px 0 0}.ps-sent:focus{outline:2px solid var(--dds-ring,var(--accent,#5b3fa0));outline-offset:2px}.ps-sent p{margin:0;font-weight:600}</style>`;

/** Builder item 1183: what is wrong, in words, under the box it is about. The browser's own note was the only thing
 *  that said it, and a page that glides (every template's does) closed the note on its way to the box: the cursor stood
 *  there with no words at all. why(box, words, own) writes them under the box (under the question itself when it has
 *  several boxes), ties them to it for a screen reader, and puts the first one of a press in view; unsay(box) takes them
 *  away. `own`: words of ours, which go as soon as somebody types there; the browser's stay until the box is right.
 *  It moves to the box once every reason of the press is written, and at once: Safari stops a glide when words land above
 *  it, and on some pages it stops every glide after they have landed.
 *  Where the box goes: its top 48 (its own name) below the room every page leaves for a header that stays at the top
 *  (scroll-padding-top, lib/site_shell.ts, which scrollIntoView adds by itself); higher when it is so tall that its words
 *  would not fit, with its foot still below the header. The words are looked up when it looks (e.why): Next in a form in
 *  steps asks a box twice, and the second time writes them anew. Nothing moves when box and words stand well already.
 *  98: the bar a phone's page can keep at its foot (64, and 34 more on an iPhone). On a touch screen a box that is typed in
 *  has the upper 45 in 100 only: the keyboard comes, and the page is told of it afterwards. So it looks once more when the
 *  keyboard is there, for a box at the page's end (only then can the page be moved further) and for a dialog, which nothing
 *  moves: it gets the room above the keyboard, and its own place back when the keyboard goes. After that one look the page
 *  is the visitor's.
 *  A keyboard makes what can be seen lower and not narrower; a page made larger (by two fingers, or Safari's Page Zoom,
 *  which Safari also calls a scale) changes both, so it is the shape that tells.
 *  `cls` is the look of the words: the sender's, or the booking form's in the site's own styles. */
const whyJs = (cls: string): string => `var NO=0,ON=0,DB='aria-describedby';
function unsay(e){if(!e.why)return;e.why.remove();e.why=0;e.removeAttribute('aria-invalid');if(e.was)e.setAttribute(DB,e.was);else e.removeAttribute(DB);}
function why(e,t,own){unsay(e);e.own=own;var g=e.closest('fieldset'),b=g&&g.querySelector('legend')||e.closest(e.type==='checkbox'?'label':'.nl-row')||e,s=el('span','${cls}',t);s.id='${cls}-'+(++NO);if(document.activeElement===e)s.setAttribute('role','alert');b.after(s);
e.why=s;e.was=e.getAttribute(DB);e.setAttribute(DB,(e.was?e.was+' ':'')+s.id);e.setAttribute('aria-invalid','true');
if(ON)return;ON=1;e.focus({preventScroll:true});var V=window.visualViewport||{},K,p=b.closest('dialog');
setTimeout(V.onresize=function(){var D=document.documentElement,H=D.clientHeight,m=V.height-60,q=K,P=!p&&parseFloat(getComputedStyle(D).scrollPaddingTop)||0,t=P+48,r,w;ON=0;K=V.height/V.width<H/D.clientWidth*.8;if(K===q)return;
if(p)p.style.cssText=K?'margin-top:8px;max-height:'+m+'px':'';if(q||!(s=e.why))return;
r=b.getBoundingClientRect().top;w=s.getBoundingClientRect().bottom;H=K?m:matchMedia('(pointer:coarse)').matches&&/^[^cfrs]/.test(e.type)?H*.45:H-98;
if((r<t-34||w>H)&&document.activeElement===e){b.style.scrollMarginTop=Math.min(48,Math.max(H-w+r,t-4-b.offsetHeight)-P)+'px';b.scrollIntoView({behavior:'instant'});}});}`;
/** The page's sender: one per page, for every form that posts to the site's address. */
export function senderTag(endpoint: string, photos = true): string {
  return `${STYLE}<script>${senderJs(endpoint, photos).replace(/<\//g, '<\\/')}</script>`;
}
/** The sender's style, for a page that loads the sender from a file (builder item 514's button). */
export const SENDER_CSS = STYLE.replace(/^<style>|<\/style>$/g, '');
/** Builder item 474: a form marked data-one-of ("email phone") needs one of those boxes filled, and
 *  says so before anything is sent (the server refuses it too: need_contact, the not-sent page's own words). */
/** The sender's code by itself: the page's own copy (senderTag) or, on a page with no form of its
 *  own, the copy the "Message us" button loads when it is pressed (lib/message_bubble.ts). `photos`: a form on the page
 *  asks for photos or files; a page with none doesn't carry the lines that send them (builder item 1183).
 *  Builder item 1404: a photo over the limit, or an iPhone's own kind, is made smaller on the visitor's device before it goes, as
 *  the editor's photo-shrink.js does it; with more than 20 MB in all, every photo over 3 MB is. What can't be made smaller is
 *  named, with what to do. One at a time: ten big photos open at once can take all the memory a phone has. An iPhone or iPad isn't
 *  told that its own kind is welcome: it makes the JPEG itself then, and an older one can't open that kind in a page. */
export function senderJs(endpoint: string, photos = true): string {
  const js = `(function(){
if(!window.fetch||!window.FormData)return;
var EP=${JSON.stringify(endpoint).replace(/</g, '\\u003c')},WAIT=${SEND_WAIT_MS},B=document.body;
var TKURL=EP.replace(/\\/submit$/,'/ticket'),TK='',TKAT=0,TKP=null;
function ticket(){if(TK&&Date.now()-TKAT<${TICKET_FRESH_MS})return Promise.resolve(TK);if(TKP)return TKP;
TKP=fetch(TKURL,{headers:{accept:'application/json'}}).then(function(r){if(!r.ok)throw new Error('ticket '+r.status);return r.json();}).then(function(j){TK=(j&&j.data&&j.data.ticket)||'';TKAT=Date.now();TKP=null;return TK;},function(e){TKP=null;throw e;});return TKP;}
function settled(){return new Promise(function(res){setTimeout(res,Math.max(0,TKAT+${TICKET_SETTLE_MS}-Date.now()));});}
var SAY={gone:'Your message didn’t send. What you wrote is still here, so you can try again in a minute.',busy:'A lot of messages were sent from here just now. Wait a minute, then send it again.',closed:'This form isn’t taking messages right now.'};
function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e;}
function txt(p,s){p.append(s);}
function reach(p){var tel=B.getAttribute('data-reach-tel')||'',mail=B.getAttribute('data-reach-mail')||'';if(!tel&&!mail)return;
txt(p,' You can also ');if(tel){txt(p,'call ');var d=B.getAttribute('data-reach-dial'),a=el(d?'a':'span',null,tel);if(d)a.href='tel:'+d;p.appendChild(a);}
if(tel&&mail)txt(p,' or ');if(mail){txt(p,'email ');var m=el('a',null,mail);m.href='mailto:'+mail;p.appendChild(m);}txt(p,'.');}
function note(f){var p=f.querySelector('.ps-note');if(!p){p=el('p','ps-note');p.setAttribute('aria-live','polite');f.appendChild(p);}return p;}
function btnOf(f){return f.querySelector('button[type=submit],input[type=submit]');}
function busy(f,on){var b=btnOf(f),k=b&&b.tagName==='INPUT'?'value':'textContent';if(on){f.setAttribute('data-sending','1');f.setAttribute('aria-busy','true');if(b){b.setAttribute('data-label',b[k]);b.disabled=true;b[k]='Sending…';}}
else{f.removeAttribute('data-sending');f.removeAttribute('aria-busy');if(b){var l=b.getAttribute('data-label');if(l!=null)b[k]=l;b.disabled=false;}}}
${photos ? `function small(f,lim){var h=/^image\\/hei[cf]/i.test(f.type)||!f.type&&/\\.hei[cf]$/i.test(f.name);if(!h&&(f.size<=lim||!/^image\\//.test(f.type)))return Promise.resolve(f);
return new Promise(function(res){var i=new Image(),u=URL.createObjectURL(f);function out(b){URL.revokeObjectURL(u);res(b?new File([b],f.name.replace(/\\.\\w+$/,'')+'.jpg',{type:'image/jpeg'}):h?null:f);}
i.onerror=function(){out();};i.onload=function(){try{var w=i.naturalWidth,t=i.naturalHeight,k=Math.min(1,2400/Math.max(w,t)),c=el('canvas'),g=c.getContext('2d');c.width=Math.round(w*k);c.height=Math.round(t*k);
g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(i,0,0,c.width,c.height);c.toBlob(out,'image/jpeg',.86);}catch(_){out();}};i.src=u;});}
function ready(f,ev){var ins=[].filter.call(f.querySelectorAll('input[type=file]'),function(x){return !x.disabled&&x.files&&x.files.length;}),all=0,no=null,M=1048576;
ins.forEach(function(x){[].forEach.call(x.files,function(y){all+=y.size;});});var lim=all>20*M?3*M:${FILE_MAX_MB}*M;
busy(f,true);var p=note(f);p.className='ps-note';p.textContent='Getting your photos ready…';
var q=Promise.resolve(),fit=[];ins.forEach(function(x){var fs=[];fit.push([x.name,fs]);[].forEach.call(x.files,function(y){q=q.then(function(){return small(y,lim);}).then(function(z){
if(!no&&(!z||z.size>${FILE_MAX_MB}*M))no=[x.name,'“'+y.name+'” '+(!z?'is an iPhone photo this browser can’t open. Add it from your iPhone, or save it as a JPEG first.':'is bigger than ${FILE_MAX_MB} MB'+(/^image/.test(y.type)?', and this browser can’t make it smaller. Open it, take a screenshot, and add that.':'. Try a smaller one.'))];fs.push(z);});});});
q.then(function(){if(no)return fail(f,'check',no[1],no[0]);f.psFit=fit;busy(f,false);send(f,ev);});}
` : ''}${whyJs('ps-why')}
function bad(f){var es=f.elements,n=0,two=(f.getAttribute('data-one-of')||'').split(' '),none=two[0]&&!two.some(function(x){return es[x]&&es[x].value.trim();});for(var i=0;i<es.length;i++){var e=es[i];
if(none&&e.name===two[0]){why(e,'Leave an email or a phone number, so we can reply.',n=1);continue;}if(!e.willValidate)continue;
var w=e.closest('[data-field]');if(w&&w.hidden)continue;var s=e.closest('.ff-step');if(s&&s.hidden)continue;
if(!e.checkValidity())n=1;}return n;}
function fail(f,kind,msg,field){busy(f,false);var p=note(f),e=field&&f.querySelector('[name="'+String(field).replace(/[^a-z0-9_]/gi,'')+'"]');if(e&&e.offsetParent){p.textContent='';why(e,msg,1);return;}
p.className='ps-note is-err';p.textContent=msg||SAY[kind]||SAY.gone;if(kind!=='check')reach(p);}
${photos ? `function hasFiles(f){var ins=f.querySelectorAll('input[type=file]');for(var i=0;i<ins.length;i++)if(ins[i].files&&ins[i].files.length)return true;return false;}
` : ''}function sent(f,msg){try{f.dispatchEvent(new CustomEvent('ps-sent',{bubbles:true}));}catch(_){}var box=el('div','ps-sent');box.setAttribute('role','status');box.setAttribute('tabindex','-1');box.appendChild(el('p',null,msg||'Thank you, your message was sent.'));
f.before(box);f.style.display='none';try{box.focus();}catch(_){}}
function send(f,ev){ev.preventDefault();if(f.getAttribute('data-sending'))return;
if(bad(f))return;
${photos ? `var fit=f.psFit;f.psFit=0;if(!fit&&hasFiles(f))return ready(f,ev);
` : ''}var sp=f.querySelector('input[name=source_page]');if(sp)sp.value=location.pathname.slice(0,300);
var p=note(f);p.className='ps-note';p.textContent='';busy(f,true);
var ac=window.AbortController?new AbortController():null,over=false,${photos ? 'x=null,files=hasFiles(f)&&!!window.XMLHttpRequest,' : ''}cap=0;
var slow=setTimeout(function(){if(!over)p.textContent=${photos ? "files?'Sending your photos…':" : ''}'Still sending…';},6000);
function end(){over=true;clearTimeout(slow);clearTimeout(cap);}
function arm(){clearTimeout(cap);cap=setTimeout(function(){if(over)return;end();if(ac)ac.abort();${photos ? 'if(x)x.abort();' : ''}fail(f,'gone');},WAIT);}
arm();
${photos ? `function up(fd,again){return new Promise(function(res,rej){var moved=false;x=new XMLHttpRequest();x.open('POST',EP);x.setRequestHeader('accept','application/json');
x.upload.onprogress=function(e){if(over)return;moved=true;arm();if(e.lengthComputable&&e.total)p.textContent='Sending your photos… '+Math.min(99,Math.floor(e.loaded*100/e.total))+'%';};
x.upload.onload=function(){if(!over)arm();};x.onload=function(){var j=null;try{j=JSON.parse(x.responseText);}catch(_){}res({s:x.status,j:j});};x.onabort=function(){rej(new Error('send'));};
x.onerror=function(){if(over||moved||again)return rej(new Error('send'));setTimeout(function(){if(over)return rej(new Error('send'));up(fd,true).then(res,rej);},${SEND_RETRY_MS});};x.send(fd);});}
` : ''}ticket().then(settled).then(function(){if(over)return null;var fd=new FormData(f);if(TK)fd.append('_tk',TK);
${photos ? `if(fit)fit.forEach(function(x){fd.delete(x[0]);x[1].forEach(function(y){fd.append(x[0],y);});});
` : ''}${photos ? 'if(files)return up(fd);\n' : ''}return fetch(EP,{method:'POST',body:fd,headers:{accept:'application/json'},signal:ac?ac.signal:undefined})
.then(function(r){return r.json().then(function(j){return {s:r.status,j:j};},function(){return {s:r.status,j:null};});});})
.then(function(o){if(over||!o)return;end();var d=o.j&&o.j.data;
if(o.s>=200&&o.s<300&&d&&d.ok){if(d.redirect){location.href=d.redirect;return;}busy(f,false);sent(f,d.message);return;}
if(o.s===400&&o.j&&o.j.message){fail(f,'check',o.j.message,o.j.field);return;}
fail(f,o.s===429?'busy':(o.s===404?'closed':'gone'));})
.catch(function(){if(over)return;end();fail(f,'gone');});}
document.querySelectorAll('form[action="'+EP+'"]').forEach(function(f){f.noValidate=true;${photos ? `if(!(navigator.maxTouchPoints>1&&/Mac/.test(navigator.userAgent)))f.querySelectorAll('input[type=file]').forEach(function(x){if(/image/.test(x.accept))x.accept+=',image/heic,image/heif,.heic,.heif';});` : ''}});
document.addEventListener('submit',function(ev){var f=ev.target;if(f&&f.getAttribute&&f.getAttribute('action')===EP)send(f,ev);},false);
function mine(ev){var f=ev.target&&ev.target.form;return f&&f.getAttribute('action')===EP?f:0;}
document.addEventListener('focusin',function(ev){if(mine(ev))ticket().catch(function(){});},false);
document.addEventListener('invalid',function(ev){var e=ev.target,f=mine(ev);if(!f)return;ev.preventDefault();if(f.querySelector('[name="'+e.name+'"]')===e)why(e,e.validationMessage);},true);
document.addEventListener('input',function(ev){var f=mine(ev),n=ev.target.name;if(!f)return;var two=' '+f.getAttribute('data-one-of')+' ';function of(x){return two.indexOf(' '+x+' ')>=0;}
f.querySelectorAll('[aria-invalid]').forEach(function(e){if(e.own?e.name===n||of(e.name)&&of(n):e.validity.valid)unsay(e);});},false);
})();`;
  return js;
}

// ── Phase BK: the booking widget's first-party enhancer ──────────────────────
// A minimal, self-contained IIFE (same posture as the form block's inline enhancer:
// scoped to the widget on the page, ZERO external origins). It calls the site's own
// /book/:siteId endpoints (/types, /slots, POST) — read from data-book. All dynamic
// UI is built with createElement + textContent, so owner/customer data is never
// interpolated into HTML. Deterministic string (no clock/random), so goldens stay
// stable. The only HTML-parser hazard in an inline script is the literal "</" that
// could close the tag early — guarded below (the script contains none, but we escape
// defensively). Comparison operators (< >) are safe inside a <script> raw-text element.
// Item 131: every call gives up after SEND_WAIT_MS, so a sleeping server never leaves the
// widget spinning, and when booking can't load or a booking didn't go through it says so
// and offers the business's phone and email (injectSender below puts them on <body>).
// ── Builder item 291: the month a visitor picks a day from ─────────────────────
// The widget's second step shows a month with the days that still have an open time marked,
// "Next opening" and arrows to the months around it, all in the business's own day (the
// server's /days answer says which). It lives in a small file of its own that the widget
// loads when a visitor reaches that step, with its own rules, so a page's first load and
// every site's stylesheet stay as light as before; the date box stays in the page for when
// the file or the list of days can't be had (an older server, a dropped connection).
const BAND = (sel: string) => ['.block.block--bg-accent', '.block.block--bg-dark', '.block.block--bg-photo.veil-dark'].map((b) => `${b} ${sel}`).join(',');
// Kept to this file on purpose: a line that exports a string starting with a dot reads as an
// import path to the local function server, which then stops (tests/workflows/isolation_scope_test.mjs).
const BOOKING_MONTH_CSS = '.bk-next{margin:0 0 12px;font-weight:600}'
  + '.bk-next-btn{min-height:44px;margin-left:4px;padding:8px 14px;border:1px solid var(--accent);border-radius:999px;background:var(--card,#fff);color:inherit;font:inherit;font-weight:700;cursor:pointer}'
  + '.bk-cal-head{display:flex;align-items:center;justify-content:space-between;gap:8px;max-width:360px;margin:0 0 6px}.bk-cal-title{margin:0;font-weight:700}'
  + '.bk-mon{min-width:44px;min-height:44px;border:1px solid var(--line);border-radius:10px;background:var(--card,#fff);color:inherit;font-size:1.25rem;cursor:pointer}.bk-mon:disabled{opacity:.35;cursor:default}'
  + '.bk-cal{display:grid;grid-template-columns:repeat(7,minmax(44px,1fr));gap:4px;max-width:360px}.bk-wd{padding:4px 0;text-align:center;font-size:.8rem;color:var(--soft)}'
  + '.bk-day{min-height:44px;border:1px solid transparent;border-radius:10px;background:none;color:inherit;font:inherit;opacity:.5}'
  + '.bk-day.bk-open{border-color:var(--accent);background:var(--card,#fff);font-weight:700;opacity:1;cursor:pointer}.bk-day.bk-open:hover{border-width:2px}'
  + '.bk-day.bk-today{text-decoration:underline;text-underline-offset:3px}'
  + '.bk-day:focus-visible,.bk-mon:focus-visible,.bk-next-btn:focus-visible{outline:2px solid var(--dds-ring,var(--accent));outline-offset:2px}'
  + '.bk-cal-key{margin:10px 0 0;font-size:.85rem;color:var(--soft)}'
  + `${BAND(':is(.bk-mon,.bk-next-btn)')}{background:var(--band-box,rgba(0,0,0,.08));border-color:rgba(255,255,255,.22)}`
  + `${BAND('.bk-day.bk-open')}{background:var(--band-box,rgba(0,0,0,.08));border-color:rgba(255,255,255,.6)}`;
export const BOOKING_MONTH_JS = `(function(){
var MON=['January','February','March','April','May','June','July','August','September','October','November','December'],WD=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'],WDL=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
function wday(t){var p=t.split('-');return new Date(Date.UTC(+p[0],+p[1]-1,+p[2])).getUTCDay();}
window.ddsBookMonth=function(B){
var S=B.S,el=B.el,pad=B.pad;
if(!document.getElementById('bk-month-css')){var st=document.createElement('style');st.id='bk-month-css';st.textContent=${JSON.stringify(BOOKING_MONTH_CSS)};document.head.appendChild(st);}
function when(t){return WD[wday(t.slice(0,10))]+', '+B.fdate(t.slice(0,10))+' at '+B.ftime(t.split('T')[1]);}
function month(ym,first){var v=B.view(),y=+ym.slice(0,4),m=+ym.slice(5,7),n=new Date(Date.UTC(y,m,0)).getUTCDate();
B.getj(B.EP+'/days?type='+encodeURIComponent(S.type.id)+'&from='+ym+'-01&to='+ym+'-'+pad(n)).then(function(res){if(v!==B.view())return;var d=(res&&res.data)||{};if(d.closed)return B.shut(d.closed);if(!d.today||!d.open)throw 0;var nx=String(d.next||'').slice(0,7),ly=String(d.last||d.today).slice(0,7),late=ym===d.today.slice(0,7)&&+d.today.slice(8,10)>n-7,on=B.plus(ym+'-'+pad(n),1).slice(0,7);if(first&&nx>ym&&!d.open.length){month(nx);return;}if(first&&late&&on<=ly&&(!nx||nx>=ym)){month(on);return;}S.month=ym;cal(ym,y,m,n,d);}).catch(function(){if(v===B.view())B.dateBox();});}
function cal(ym,y,m,n,d){B.head();var stage=B.stage,open={};d.open.forEach(function(x){open[x]=1;});
var nx=el('p','bk-next');if(d.next){nx.appendChild(document.createTextNode('Next opening: '));var nb=el('button','bk-next-btn',when(d.next));nb.type='button';nb.addEventListener('click',function(){S.date=d.next.slice(0,10);S.month=d.next.slice(0,7);B.slots();});nx.appendChild(nb);}else{nx.textContent='No open times right now.';B.reach(nx,'To book,');}stage.appendChild(nx);
var hd=el('div','bk-cal-head');var pv=el('button','bk-mon','‹');pv.type='button';pv.setAttribute('aria-label','Previous month');pv.disabled=ym<=d.today.slice(0,7);var nm=el('button','bk-mon','›');nm.type='button';nm.setAttribute('aria-label','Next month');nm.disabled=ym>=String(d.last||d.today).slice(0,7);
pv.addEventListener('click',function(){month(B.plus(ym+'-01',-1).slice(0,7));});nm.addEventListener('click',function(){month(B.plus(ym+'-'+pad(n),1).slice(0,7));});hd.appendChild(pv);hd.appendChild(el('p','bk-cal-title',MON[m-1]+' '+y));hd.appendChild(nm);stage.appendChild(hd);
var g=el('div','bk-cal');g.setAttribute('role','group');g.setAttribute('aria-label',MON[m-1]+' '+y);WD.forEach(function(w){var h=el('span','bk-wd',w.slice(0,2));h.setAttribute('aria-hidden','true');g.appendChild(h);});
for(var i=0;i<wday(ym+'-01');i++)g.appendChild(el('span','bk-gap'));
for(var k=1;k<=n;k++){(function(t){var on=!!open[t],b=el('button','bk-day'+(on?' bk-open':'')+(t===d.today?' bk-today':''),String(k));b.type='button';b.disabled=!on;
b.setAttribute('aria-label',WDL[wday(t)]+', '+MON[m-1]+' '+(+t.slice(8))+(t===d.today?', today':'')+(on?', open':', no times'));if(on)b.addEventListener('click',function(){S.date=t;B.slots();});g.appendChild(b);})(ym+'-'+pad(k));}
stage.appendChild(g);stage.appendChild(el('p','bk-cal-key','Days with open times are marked.'));}
if(!S.cfg.today)return B.dateBox();month(S.month||S.cfg.today.slice(0,7),!S.month);};
})();
`;
/** Where a published site keeps the month file: named by what it holds, like the site's own. */
export const BOOKING_MONTH_PATH = `/assets/book-month-${fnv1a(BOOKING_MONTH_JS)}.js`;
function fnv1a(s: string): string {
  let h = 0xcbf29ce484222325n;
  for (const b of new TextEncoder().encode(s)) h = BigInt.asUintN(64, (h ^ BigInt(b)) * 0x100000001b3n);
  return h.toString(16).padStart(16, '0');
}

// Builder item 602: a publish writes what the widget offers into each page that has it (routes/booking.ts
// bookingTypesData), as a data block; the time ticket waits until the visitor touches the form. Builder item
// 830: booking turned off after that publish closed on the server at once while the page still listed the
// services, so the widget asks the server first and says when booking is off (with the phone number and the
// contact page). It waits ASK_FIRST_MS for the answer, then draws this copy; a later answer still counts: booking
// off takes over whatever step the visitor is on, a service they picked that is gone is asked for again, one
// still offered is left alone, and before any pick the fresh list is drawn. Pure.
export function withBookingData(html: string, data: unknown): string {
  if (!data || !html.includes('<div class="booking-widget" data-book=')) return html;
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  // a function, not a string: in a string "$1" means the matched text, so a price of $10 to $19, $100 and
  // up, or "$15 deposit to book" pasted the widget's own tag into the data (review Dec 13, L09 #6)
  return html.replace(/(<div class="booking-widget" data-book="[^"]*">)/, (open) => `${open}<script type="application/json" class="bk-data">${json}</script>`);
}

// Builder item 977: a visitor in New York was offered 9:00 AM and never told that it is Burbank's. Where the visitor's own
// clock reads differently from the business's at the days or the time in front of them (`far`), the form says whose clock it
// is in the server's words (routes/booking.ts, `zone`): above the days, above the times, and after the time beside Confirm
// booking. It goes by what the two clocks show then, not by the zones' names: Arizona and California agree from March to
// November and not in winter. A browser that can't tell says it too, as it is true either way.
// Builder items 872 and 992: a date typed by hand in its date box counts once, when the typing stops, Enter is
// pressed or the box is left. Two digits mean this century, and a date that isn't whole is said (booking.html
// dayTyped has the same rule, written out).
// Builder item 581: the welcome line typed in Bookings ("Intro shown above the widget") is read with
// the services, and stands in for the section's own line, which the layout wrote.
// Review Dec 13, 11 #1: a visitor's first Confirm booking failed with "didn't go through" and nothing
// reached the server; the second press booked. The booking was the one request on the page sent as
// JSON, which a browser checks with the host first (a preflight). When the host fails that check once
// (a cold or busy worker), the browser never sends the booking. It now goes as plain text, which needs
// no check (the server reads the same JSON), and a send that got no answer at all is tried once more
// by itself, SEND_RETRY_MS later. A retry can't book twice: the same person on the same time in the
// last ten minutes hears it went through (routes/booking.ts sameBookingAgain).
// Builder item 867: with online booking off, Book a visit still said "Pick a time that suits you." and "Choose a time"
// above the words that booking is off. The ready-made words (lib/page_layouts.ts, and the section's usual heading) follow
// the switch, and the line that introduces the picker goes with it; a heading or a line the owner wrote stays.
export const BOOKING_READY_WORDS = { heads: ['Choose a time', 'Book an appointment'], under: 'Pick a time that suits you.' };
// Builder item 1092: while the live site says the business is temporarily closed, every answer carries the notice's words
// (`closed`), and the form says them in place of its steps, whichever step the visitor is on (`shut`), under a heading that
// asks nobody to choose a time, as with booking off.
export const BOOKING_JS = `(function(){
var W=document.querySelector('.booking-widget[data-book]');if(!W)return;
var EP=W.getAttribute('data-book');var stage=W.querySelector('.bk-stage');
var S={types:[],type:null,date:'',slot:'',cfg:{}},WAIT=${SEND_WAIT_MS};
var MO=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
var NOT_BOOKED='Your booking didn’t go through, so nothing is booked yet. Please try again.';
var TK='',TKAT=0;
function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e;}
var V=0;   // which step the stage shows: an answer that lands after the visitor moved on draws nothing
${whyJs('bk-why')}
function clr(){V++;while(stage.firstChild)stage.removeChild(stage.firstChild);}
function msg(t){clr();var p=el('p','bk-msg',t);stage.appendChild(p);return p;}
function call(u,o){var ac=window.AbortController?new AbortController():null;if(ac)o.signal=ac.signal;var t=setTimeout(function(){if(ac)ac.abort();},WAIT);
return fetch(u,o).then(function(r){clearTimeout(t);return r.json().then(function(j){return {s:r.status,j:j};},function(){return {s:r.status,j:null};});},function(e){clearTimeout(t);throw e;});}
function getj(u){return call(u,{headers:{accept:'application/json'}}).then(function(o){if(o.s<200||o.s>=300)throw new Error('status '+o.s);return o.j;});}
function ticket(){if(TK&&Date.now()-TKAT<${TICKET_FRESH_MS})return Promise.resolve(TK);return getj(EP+'/ticket').then(function(j){TK=((j&&j.data)||{}).ticket||'';TKAT=Date.now();return TK;});}
function settled(){return new Promise(function(res){setTimeout(res,Math.max(0,TKAT+${TICKET_SETTLE_MS}-Date.now()));});}
function reach(p,lead){var B=document.body,tel=B.getAttribute('data-reach-tel')||'',mail=B.getAttribute('data-reach-mail')||'';if(!tel&&!mail)return p;
p.appendChild(document.createTextNode(' '+lead+' '));if(tel){p.appendChild(document.createTextNode('call '));var d=B.getAttribute('data-reach-dial'),a=el(d?'a':'span',null,tel);if(d)a.href='tel:'+d;p.appendChild(a);}
if(tel&&mail)p.appendChild(document.createTextNode(' or '));if(mail){p.appendChild(document.createTextNode('email '));var m=el('a',null,mail);m.href='mailto:'+mail;p.appendChild(m);}
p.appendChild(document.createTextNode('.'));return p;}
function ftime(hm){var p=hm.split(':');var h=+p[0],m=p[1];var ap=h<12?'AM':'PM';var h12=(h%12===0)?12:(h%12);return h12+':'+m+' '+ap;}
function fdate(d){var p=d.split('-');return MO[(+p[1])-1]+' '+(+p[2]);}
function fday(d){var p=d.split('-');return ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][new Date(Date.UTC(+p[0],+p[1]-1,+p[2])).getUTCDay()]+', '+fdate(d);}
function far(t){var u=+new Date(t+':00Z'),x=u,w=function(z){return new Date(x).toLocaleString('sv',z);},o={timeZone:S.cfg.timezone},i=2;while(i--)x+=u-new Date(w(o).replace(' ','T')+'Z');return x!==x||w(o)!==w();}
function zone(a,b){var z=S.cfg.zone;try{return z&&(far(a)||b&&far(b))?z:'';}catch(e){return z;}}
function clock(a,b){var z=zone(a+'T00:00',b+'T00:00'),p;if(z){p=el('p','bk-msg','Times are '+z+'.');p.style.marginBottom='12px';stage.appendChild(p);}}
function back(fn){var b=el('button','bk-back','← Back');b.type='button';b.addEventListener('click',fn);return b;}
function quiet(){var sec=W.closest('.block-booking'),h=sec&&sec.querySelector('h2'),ip=W.querySelector('.bk-intro');if(ip)ip.remove();if(h&&${JSON.stringify(BOOKING_READY_WORDS.heads)}.indexOf(h.textContent)>-1)h.textContent='How to book';
[].forEach.call(document.querySelectorAll('.title-sub'),function(u){if(u.textContent===${JSON.stringify(BOOKING_READY_WORDS.under)})u.remove();});}
function off(){quiet();var p=msg('Online booking is off right now.'),n=p.childNodes.length;reach(p,'To book,');if(location.pathname!=='/contact/'){p.appendChild(document.createTextNode(p.childNodes.length>n?' Or send a message from the ':' To book, send a message from the '));var a=el('a',null,'contact page');a.href='/contact/';p.appendChild(a);p.appendChild(document.createTextNode('.'));}return p;}
function shut(t){quiet();msg(t);}
function use(d){if(d.closed){shut(d.closed);return false;}if(!d.enabled||!d.types||!d.types.length){off();return false;}S.types=d.types;S.cfg=d;if(d.intro){var ip=W.querySelector('.bk-intro');if(!ip){ip=el('p','bk-intro');W.insertBefore(ip,stage);}ip.textContent=d.intro;}return true;}
var IN=W.querySelector('script.bk-data'),D0=null;try{D0=IN&&JSON.parse(IN.textContent);}catch(e){D0=null;}
if(D0&&(D0.enabled||D0.closed)){try{D0.today=new Date().toLocaleDateString('sv',{timeZone:D0.timezone});}catch(e){}
var own=0,early=setTimeout(function(){if(own)return;own=1;if(use(D0))services();},${ASK_FIRST_MS});
function late(d){if(!use(d))return;if(!S.type){services();return;}if(!d.types.some(function(t){return t.id===S.type.id;})){S.type=null;services();stage.insertBefore(el('p','bk-msg','That service has just changed. Please pick again.'),stage.firstChild);}}
getj(EP+'/types').then(function(res){var d=(res&&res.data)||{};if(d.enabled&&!d.today)d.today=D0.today;if(own){late(d);return;}own=1;clearTimeout(early);if(use(d))services();},function(){if(own)return;own=1;clearTimeout(early);if(use(D0))services();});
var touch=function(){['pointerdown','focusin','keydown'].forEach(function(k){W.removeEventListener(k,touch,true);});ticket().catch(function(){});};
['pointerdown','focusin','keydown'].forEach(function(k){W.addEventListener(k,touch,true);});}
else{ticket().catch(function(){});msg('Loading…');
getj(EP+'/types').then(function(res){if(use((res&&res.data)||{}))services();}).catch(function(){reach(msg('Online booking isn’t loading right now.'),'To book,');});}
function services(){clr();stage.appendChild(el('p','bk-step','1. Choose a service'));var list=el('div','bk-services');S.types.forEach(function(t){var b=el('button','bk-service');b.type='button';b.appendChild(el('span','bk-svc-name',t.name));b.appendChild(el('span','bk-svc-meta',t.duration_min+' min'+(t.price_text?(' · '+t.price_text):'')+(t.deposit_text?(' · '+t.deposit_text):'')));if(t.description)b.appendChild(el('span','bk-svc-desc',t.description));b.addEventListener('click',function(){S.type=t;S.month='';pickDate();});list.appendChild(b);});stage.appendChild(list);}
function pad(n){return (n<10?'0':'')+n;}
function ymd(y,m,d){var t=new Date(Date.UTC(y,m-1,d));return t.getUTCFullYear()+'-'+pad(t.getUTCMonth()+1)+'-'+pad(t.getUTCDate());}
function plus(t,n){var p=t.split('-');return ymd(+p[0],+p[1],+p[2]+n);}
function head(){clr();stage.appendChild(back(services));stage.appendChild(el('p','bk-step','2. Pick a day for '+S.type.name));var t=S.cfg.today,f=S.month+'-01';if(t){f=f>t?f:t;clock(f,plus(f.slice(0,8)+'01',31));}}
var B={S:S,EP:EP,el:el,shut:shut,head:head,slots:slots,getj:getj,ftime:ftime,fdate:fdate,reach:reach,pad:pad,plus:plus,stage:stage,view:function(){return V;},dateBox:dateBox},MP=null;
function pickDate(){head();stage.appendChild(el('p','bk-msg','Finding open days…'));var v=V;
MP=MP||new Promise(function(ok,no){var s=document.createElement('script');s.src='${BOOKING_MONTH_PATH}';s.onload=ok;s.onerror=no;document.head.appendChild(s);});
MP.then(function(){if(v!==V)return;if(!window.ddsBookMonth)throw 0;window.ddsBookMonth(B);}).catch(function(){MP=null;if(v===V)dateBox();});}
function dateBox(){head();var inp=el('input','bk-date'),say=el('p','bk-msg'),stop=0,had='';inp.type='date';var d=new Date(),t=S.cfg.today||ymd(d.getFullYear(),d.getMonth()+1,d.getDate());inp.min=t;if(S.cfg.max_days_ahead){inp.max=plus(t,S.cfg.max_days_ahead);}
function read(left){clearTimeout(stop);stop=0;var v=inp.value,f='20'+v.slice(2);if(/^00[1-9]/.test(v)&&(left===true||f>=t.slice(0,4)))inp.value=v=f;if(v>'1'){if(v!==had){S.date=had=v;slots();}}else if(v||inp.validity.badInput)say.textContent='Type the whole date, with the year.';}
inp.addEventListener('keydown',function(e){if(e.key==='Enter')read(true);else if(/^(\\d|Backspace|Delete|ArrowUp|ArrowDown)$/.test(e.key)){clearTimeout(stop);stop=setTimeout(read,700);}});
inp.addEventListener('change',function(){if(!stop)read();});inp.addEventListener('blur',function(){read(true);});stage.appendChild(inp);stage.appendChild(say);}
function slots(){clr();stage.appendChild(back(pickDate));stage.appendChild(el('p','bk-step','3. Choose a time on '+fday(S.date)));var v=V,load=el('p','bk-msg','Finding open times…');stage.appendChild(load);getj(EP+'/slots?type='+encodeURIComponent(S.type.id)+'&date='+encodeURIComponent(S.date)).then(function(res){if(v!==V)return;var d=(res&&res.data)||{},sl=d.slots||[];if(d.closed){shut(d.closed);return;}stage.removeChild(load);if(!sl.length){stage.appendChild(el('p','bk-msg','No open times that day — try another.'));return;}clock(S.date,plus(S.date,1));var grid=el('div','bk-slots');sl.forEach(function(s){var b=el('button','bk-slot',ftime(s.split('T')[1]));b.type='button';b.addEventListener('click',function(){S.slot=s;details();});grid.appendChild(b);});stage.appendChild(grid);}).catch(function(){if(v!==V)return;if(load.parentNode)stage.removeChild(load);stage.appendChild(reach(el('p','bk-msg','We couldn’t load the times for that day. Go back and pick the day again, or try another.'),'You can also'));});}
function field(lb,nm,ty,req){var w=el('label','bk-field');w.appendChild(el('span',null,lb+(req?' *':'')));var i=el(ty==='textarea'?'textarea':'input');if(ty!=='textarea')i.type=ty;i.name=nm;if(req)i.required=true;i.setAttribute('aria-label',lb);w.appendChild(i);return {w:w,i:i};}
function details(){clr();stage.appendChild(back(slots));stage.appendChild(el('p','bk-step','4. Your details'));var f=el('form','bk-form'),z=zone(S.slot);f.appendChild(el('p','bk-summary',S.type.name+' — '+fday(S.date)+' at '+ftime(S.slot.split('T')[1])+(z?' '+z:'')));var nm=field('Your name','name','text',true),ad=S.cfg.goes_out?field('Address for the visit','address','text',true):null,em=field('Email','email','email',false),ph=field('Phone','phone','tel',false),nt=field('Anything we should know?','note','textarea',false);if(ad){ad.i.setAttribute('autocomplete','street-address');ad.i.maxLength=300;}f.appendChild(nm.w);if(ad)f.appendChild(ad.w);f.appendChild(em.w);f.appendChild(ph.w);f.appendChild(el('p','bk-hint','Leave an email for your confirmation, or just a phone number and we’ll call you to confirm.'));if(!S.cfg.no_note)f.appendChild(nt.w);var hp=el('div','bk-hp');hp.setAttribute('aria-hidden','true');var hpi=el('input');hpi.name='_hp';hpi.tabIndex=-1;hpi.setAttribute('autocomplete','off');hp.appendChild(hpi);f.appendChild(hp);var btn=el('button','bk-submit btn','Confirm booking');btn.type='submit';f.appendChild(btn);var err=el('p','bk-err');f.appendChild(err);
function again(t,o){btn.disabled=false;btn.textContent='Confirm booking';err.textContent=t;if(!o||o.s>=500)reach(err,'You can also');}
function send(second,more){return ticket().then(settled).then(function(){return call(EP,{method:'POST',headers:{'content-type':'text/plain;charset=UTF-8',accept:'application/json'},body:JSON.stringify({type_id:S.type.id,slot_start:S.slot,name:nm.i.value,address:ad?ad.i.value:'',email:em.i.value,phone:ph.i.value,note:nt.i.value,_hp:hpi.value,_tk:TK})});}).then(function(o){if(o.s===400&&o.j&&o.j.error==='check'&&!second){TK='';return send(true,more);}return o;},function(e){if(more||(e&&e.name==='AbortError'))throw e;return new Promise(function(r){setTimeout(r,${SEND_RETRY_MS});}).then(function(){return send(second,true);});});}
function has(q){return !!q.i.value.trim();}f.noValidate=true;f.addEventListener('input',function(ev){var t=ev.target===ph.i?em.i:ev.target;if(t.own||t.validity.valid)unsay(t);});
f.addEventListener('submit',function(ev){ev.preventDefault();err.textContent='';if(!has(nm))why(nm.i,'Please add your name.');if(ad&&!has(ad))why(ad.i,'Please add the address for the visit.');if(!has(em)&&!has(ph))why(em.i,'Leave an email or a phone number, so we can confirm.',1);else if(!em.i.validity.valid)why(em.i,em.i.validationMessage);if(f.querySelector('[aria-invalid]'))return;btn.disabled=true;btn.textContent='Booking…';send(false).then(function(o){if(o.s>=200&&o.s<300&&o.j&&o.j.data&&o.j.data.ok){done(o.j.data);}else if(o.j&&o.j.error==='closed')shut(o.j.message);else{again((o.s<500&&o.j&&o.j.message)||NOT_BOOKED,o);if(o.s===409){setTimeout(function(){S.slot='';slots();},1800);}}}).catch(function(){again(NOT_BOOKED,null);});});stage.appendChild(f);}
function link(t,u){var a=el('a',null,t);a.href=u;a.target='_blank';a.rel='noopener';return a;}
function done(r){clr();var d=el('div','bk-done');if(!r||r.status!=='held')d.appendChild(el('p','bk-done-ic','✓'));d.appendChild(el('p','bk-done-msg',(r&&r.message)||'Thanks — your booking request was received.'));
var P=(r&&r.pay)||{};if(String(P.url||'').indexOf('https://')===0){var y=el('p','bk-msg'),z=link(P.label||'Pay online',P.url);z.className='btn bk-pay';y.appendChild(z);d.appendChild(y);}
var L=(r&&r.links)||{},cal=[['Google',L.google],['Outlook',L.outlook],['Apple and others',L.ics]].filter(function(x){return String(x[1]||'').indexOf('https://')===0;});
if(cal.length){var p=el('p','bk-msg','Add it to your calendar: ');cal.forEach(function(x,i){if(i)p.appendChild(document.createTextNode(' · '));p.appendChild(link(x[0],x[1]));});d.appendChild(p);}
if(String(L.manage||'').indexOf('https://')===0){var q=el('p','bk-msg');q.appendChild(link('Change or cancel this booking',L.manage));d.appendChild(q);}
stage.appendChild(d);d.setAttribute('tabindex','-1');try{d.focus({preventScroll:true});}catch(e){}var r=d.getBoundingClientRect();if(r.top<0||r.bottom>innerHeight)d.scrollIntoView({block:'start'});}
})();`;

// Builder item 471 with 602: the widget's script is a file of its own, loaded only when its section comes
// near (about a screen away), at once when the address's # or a link on the page points at it, and on any
// focus or tap inside it, so a page with a booking form starts about 10 kB lighter and a visitor never meets
// a dead form. Until then the widget can take the keyboard itself, and hands it to the first control. The
// file's name carries its contents' mark, so a page never loads an old copy; the site's content rule already
// lets in its own files ('self'), so nothing is loosened.
export const BOOKING_PATH = `/assets/book-${fnv1a(BOOKING_JS)}.js`;
/** Every file the booking widget may load, by its path: the pages' build and the browser specs serve these. */
export const BOOKING_FILES: Record<string, string> = { [BOOKING_PATH]: BOOKING_JS, [BOOKING_MONTH_PATH]: BOOKING_MONTH_JS };
const BOOKING_LOADER = `(function(){var W=document.querySelector('.booking-widget[data-book]');if(!W)return;
var S=W.closest('section')||W,go=0,io=null,F='button,a[href],input,select,textarea';
W.setAttribute('tabindex','0');W.setAttribute('aria-label','Booking form');
function at(h){try{var t=h&&h.length>1&&document.getElementById(decodeURIComponent(h.slice(1)));return!!t&&(t===S||S.contains(t)||t.contains(W));}catch(e){return false;}}
function clk(e){var a=e.target&&e.target.closest&&e.target.closest('a[href*="#"]');if(a&&a.pathname===location.pathname&&at(a.hash))load();}
function hc(){if(at(location.hash))load();}
function load(){if(go)return;go=1;if(io)io.disconnect();S.removeEventListener('focusin',load,true);S.removeEventListener('pointerdown',load,true);document.removeEventListener('click',clk,true);removeEventListener('hashchange',hc);
var s=document.createElement('script');s.src='${BOOKING_PATH}';s.async=true;s.onload=function(){var had=document.activeElement===W;W.setAttribute('tabindex','-1');W.removeAttribute('aria-label');if(!had)return;
var f=W.querySelector(F);if(f){f.focus();return;}var m=new MutationObserver(function(){var g=W.querySelector(F);if(g){m.disconnect();g.focus();}});m.observe(W,{childList:true,subtree:true});};document.head.appendChild(s);}
if('IntersectionObserver' in window){io=new IntersectionObserver(function(es){for(var i=0;i<es.length;i++)if(es[i].isIntersecting)return load();},{rootMargin:'100% 0px'});io.observe(S);}else load();
S.addEventListener('focusin',load,true);S.addEventListener('pointerdown',load,true);document.addEventListener('click',clk,true);addEventListener('hashchange',hc);if(at(location.hash))load();})();`;
/** The booking widget's loader, for the page (its script is BOOKING_PATH). Pure. */
export function bookingScript(): string {
  return `<script>${BOOKING_LOADER.replace(/<\//g, '<\\/')}</script>`;
}

// ── Builder list item 146: the "Join our list" box ───────────────────────────
/** What a visitor agrees to with the box; the contact keeps it as the record of their yes. */
export const SIGNUP_CONSENT = 'Yes, send me updates by email. I can unsubscribe at any time.';
/** The box's form (the Newsletter section draws its heading and words around it). It posts
 *  to the site's form address with form_kind=signup, so the sender above sends it in the
 *  page with its time ticket; with no address (the builder's canvas) it has no action.
 *  `buttonAttrs` carries the in-place editor's stamp for the button's words. */
export function signupForm(id: string, endpoint: string | undefined, button: string, buttonAttrs = ''): string {
  const action = endpoint ? ` action="${attr(endpoint)}"` : '';
  return `<form class="card nl-form" method="post"${action}><input type="hidden" name="form_kind" value="signup"><input type="hidden" name="source_page" value="/">` +
    `<p class="hp" aria-hidden="true"><label for="${attr(id)}-hp">Leave this field empty</label><input id="${attr(id)}-hp" name="_hp" tabindex="-1" autocomplete="off"></p>` +
    `<div class="nl-row"><label class="nl-label" for="${attr(id)}-email">Your email</label><input type="email" id="${attr(id)}-email" name="email" required maxlength="254" autocomplete="email" placeholder="you@example.com"><button class="btn" type="submit"${buttonAttrs}>${esc(button)}</button></div>` +
    `<p class="nl-consent"><label><input type="checkbox" name="consent" value="yes" required> ${esc(SIGNUP_CONSENT)}</label></p>` +
    `<noscript><p class="ff-noscript">Please call or email us; this form needs scripts turned on.</p></noscript></form>`;   // item 305
}

// ── Builder list item 148: the pop-up and the forms a link opens ──────────────
// lib/popup.ts decides whether and where (normalizePopup, injectPopup); what the page
// draws and does lives here, beside the sender, so tests/e2e/popup.spec.ts drives it.
export interface PopupSettings {
  on: boolean;
  heading: string;
  text: string;
  action: 'signup' | 'buttons';
  buttons: Array<{ label: string; url: string }>;
  after: 'seconds' | 'scroll';
  seconds: number;
  scroll: number;
  pages: 'all' | 'home' | 'pick';
  picked: string[];
  again: 'day' | 'week' | 'two_weeks' | 'month';
  phones: boolean;
  from: string;
  until: string;
}
export const POPUP_AGAIN_DAYS: Record<PopupSettings['again'], number> = { day: 1, week: 7, two_weeks: 14, month: 30 };
// a short, stable fingerprint of what the pop-up says: a new pop-up is shown even to
// someone who closed the last one
function fnv(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}
const jsData = (x: unknown) => JSON.stringify(x).replace(/</g, '\\u003c');
const script = (js: string) => `<script>${js.replace(/<\//g, '<\\/')}</script>`;

export const POPUP_STYLE = `<style>.ps-pop{width:min(420px,calc(100% - 32px));max-height:calc(100% - 32px);margin:auto;padding:0;border:0;border-radius:16px;background:var(--card,var(--paper,#fff));color:var(--ink,#1c1b18);box-shadow:0 18px 48px rgba(0,0,0,.28)}.ps-pop::backdrop{background:rgba(0,0,0,.4)}.ps-pop-in{position:relative;padding:28px 24px 22px}.ps-pop h2{margin:0 32px 8px 0;font-size:1.35rem;line-height:1.25}.ps-pop-text{margin:0 0 14px}.ps-pop-x{position:absolute;top:8px;right:8px;margin:0}.ps-pop-close{width:40px;height:40px;border:0;border-radius:999px;background:transparent;color:inherit;font-size:24px;line-height:1;cursor:pointer}.ps-pop-close:focus-visible{outline:2px solid var(--dds-ring,var(--accent,#5b3fa0))}.ps-pop-btns{display:flex;flex-wrap:wrap;gap:10px;margin:6px 0 0;overflow-wrap:anywhere}.ps-pop .nl-form{margin:6px 0 0;box-shadow:none;border:0;padding:0;background:transparent}.ps-pop-form{width:min(560px,calc(100% - 32px))}.ps-pop-form .presence-form{border:0;box-shadow:none;padding:0;background:transparent}@media (max-width:640px){.ps-pop{width:calc(100% - 20px)}}</style>`;
export const POPUP_CLOSE = `<form method="dialog" class="ps-pop-x"><button type="submit" class="ps-pop-close" aria-label="Close">×</button></form>`;

/** The pop-up's dialog and its timing script. */
export function popupTags(p: PopupSettings, formEndpoint?: string, tz?: string): string {
  const action = p.action === 'signup'
    ? signupForm('ps-pop-nl', formEndpoint, 'Sign up')
    : `<p class="ps-pop-btns">${p.buttons.map((b, i) => `<a class="btn${i ? ' ghost' : ''}" href="${attr(b.url)}">${esc(b.label)}</a>`).join('')}</p>`;
  const cfg = { key: `ps-pop-${fnv([p.heading, p.text, p.action, ...p.buttons.map((b) => b.label + b.url)].join('|'))}`, after: p.after, seconds: p.seconds, scroll: p.scroll, againDays: POPUP_AGAIN_DAYS[p.again], phones: p.phones, from: p.from, until: p.until, ...(tz && /^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/.test(tz) ? { tz } : {}) };
  const js = `(function(){
var D=document.getElementById('ps-pop');if(!D||typeof D.showModal!=='function')return;
var C=${jsData(cfg)};
function today(){if(C.tz)try{return new Intl.DateTimeFormat('en-CA',{timeZone:C.tz,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}catch(_){}var d=new Date();return d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2)+'-'+('0'+d.getDate()).slice(-2);}
var t=today();if((C.from&&t<C.from)||(C.until&&t>C.until))return;
if(!C.phones&&window.matchMedia&&matchMedia('(max-width: 640px)').matches)return;
function read(){try{return JSON.parse(localStorage.getItem(C.key)||'null')||{};}catch(_){return {};}}
function write(o){try{localStorage.setItem(C.key,JSON.stringify(o));}catch(_){}}
function joined(){var r=read();r.joined=true;write(r);}
document.addEventListener('ps-sent',function(e){var k=e.target&&e.target.querySelector&&e.target.querySelector('input[name=form_kind]');if(k&&k.value==='signup')joined();});
var m=read();if(m.joined||(m.closed&&Date.now()-m.closed<C.againDays*86400000))return;
var done=false,wait=0;
function off(){window.removeEventListener('scroll',seen);}
function show(){if(done)return;var cc=document.getElementById('presence-consent');if(document.querySelector('dialog[open]')||(cc&&!cc.hidden)){if(!wait)wait=setTimeout(function(){wait=0;show();},2000);return;}done=true;off();try{D.showModal();}catch(_){}}
function seen(){var h=document.documentElement,max=h.scrollHeight-h.clientHeight;if(max>0&&(window.scrollY||h.scrollTop)/max*100>=C.scroll)show();}
if(C.after==='scroll')window.addEventListener('scroll',seen,{passive:true});else setTimeout(show,C.seconds*1000);
D.addEventListener('close',function(){var r=read();if(!r.joined){r.closed=Date.now();write(r);}});
D.addEventListener('click',function(e){if(e.target===D){D.close();return;}if(e.target.closest&&e.target.closest('a[href]')){var r=read();r.closed=Date.now();write(r);}});
})();`;
  return `<dialog id="ps-pop" class="ps-pop" aria-labelledby="ps-pop-h"><div class="ps-pop-in">${POPUP_CLOSE}<h2 id="ps-pop-h">${esc(p.heading)}</h2>${p.text ? `<p class="ps-pop-text">${esc(p.text)}</p>` : ''}${action}</div></dialog>${script(js)}`;
}

/** The one script that opens a form from a "#form-<id>" link (or scrolls to it on its page). */
export const FORM_LINK_SCRIPT = script(`(function(){
document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a[href^="#form-"]');if(!a)return;var id=a.getAttribute('href').slice(6);
var d=document.getElementById('form-'+id);if(d&&typeof d.showModal==='function'){e.preventDefault();var p=document.querySelector('dialog[open]');if(p&&p!==d)p.close();if(!d.open)d.showModal();return;}
var f=document.getElementById('presence-form-'+id);if(f){e.preventDefault();if(f.scrollIntoView)f.scrollIntoView({block:'start'});var i=f.querySelector('input:not([type=hidden]):not([tabindex="-1"]),select,textarea');if(i&&i.focus){try{i.focus({preventScroll:true});}catch(_){}}}});
document.addEventListener('click',function(e){var d=e.target;if(d&&d.tagName==='DIALOG'&&d.id.indexOf('form-')===0)d.close();});
})();`);

/** Item 131: each page that holds a site form gets the sender, and each page with a
 *  site form or the booking widget gets the business's phone and email on <body>.
 *  Pages with neither, and a render with no addresses (the builder's canvas), stay
 *  byte for byte as they were. */
export function injectSender(fileMap: FileMap, content: ReachContent | null | undefined, site: SendSite): FileMap {
  const formMark = site.formEndpoint ? `action="${attr(site.formEndpoint)}"` : '';
  const bookMark = site.bookEndpoint ? `data-book="${attr(site.bookEndpoint)}"` : '';
  if (!formMark && !bookMark) return fileMap;
  const reach = siteReach(content);
  const onBody = (reach.tel ? ` data-reach-tel="${attr(reach.tel)}"` : '') + (reach.dial ? ` data-reach-dial="${attr(reach.dial)}"` : '') + (reach.mail ? ` data-reach-mail="${attr(reach.mail)}"` : '');
  const tag = (html: string) => senderTag(String(site.formEndpoint), html.includes('type="file"'));   // builder item 1183: the lines that send photos, only where a form asks for some
  const out: FileMap = {};
  for (const [path, contents] of Object.entries(fileMap)) {
    const hasForm = typeof contents === 'string' && path.endsWith('.html') && !!formMark && contents.includes(formMark);
    const hasBook = typeof contents === 'string' && path.endsWith('.html') && !!bookMark && contents.includes(bookMark);
    if (!hasForm && !hasBook) { out[path] = contents; continue; }
    let html = contents as string;
    // functions, not strings: a "$&" or "$'" in a phone or email would be read as a pattern (review Dec 13, L09 #6)
    if (onBody) html = html.replace(/<body(?=[\s>])/, () => `<body${onBody}`);
    if (hasForm && html.includes('</body>')) html = html.replace('</body>', () => `${tag(html)}</body>`);
    if (hasForm) html = formStylesOnce(html);   // item 763: one style block a page
    out[path] = html;
  }
  return out;
}
