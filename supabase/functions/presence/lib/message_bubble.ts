// ── Builder item 514: a small "Message us" button on a client's site ─────────
// A round button at the bottom corner of every page. Pressed, it opens a short form in a
// dialog: a name, an email or a phone, and a message, sent like any form on the site (the
// time ticket, the spam checks), so it lands in the Inbox as an enquiry from the page it was
// sent on. A choice per site, off unless switched on, and never a live chat: nobody waits on
// the other end, and the page says so ("we'll get back to you"). On a health practice's site
// (builder item 555) the form asks for a call back instead: a name, a phone and the best time
// to call, with "Please don't include medical details" (lib/health_practice.ts).
//
// Light on every page: the page carries the button, a few lines of style and a short script.
// The dialog and its form are drawn by a small file of the site's own, fetched the first time
// the button is pressed (assets/message-us-<fingerprint>.js), as the booking widget fetches its
// month (lib/site_send.ts BOOKING_MONTH_PATH). That file brings the page's sender too when the
// page has no form of its own (a page with one already carries it, lib/site_send.ts injectSender).
// With scripts off, or before the file arrives, the button is a link to the Contact page.
//
// Pure: no I/O, no clock. The file is named by its own bytes, so a visitor's browser never
// keeps an old one.
import { senderJs, SENDER_CSS } from './site_send.ts';
import { isHealthPractice, HEALTH_LINE, FORM_PRIVACY_LINE, CALL_BACK_ID, CALL_TIMES } from './health_practice.ts';

type FileMap = Record<string, string | Uint8Array>;

/** The words the button may say; the first is the one it says unless another is picked. */
export const BUBBLE_LABELS = ['Message us', 'Ask a question', 'Get in touch'] as const;
export type BubbleLabel = typeof BUBBLE_LABELS[number];
/** The stored setting (presence_settings.message_bubble, migration 0389), made safe. */
export interface MessageBubble { on: true; label: BubbleLabel }

/** The stored setting, made safe; null when it isn't switched on. */
export function normalizeBubble(raw: unknown): MessageBubble | null {
  if (!raw || typeof raw !== 'object' || (raw as { on?: unknown }).on !== true) return null;
  const l = String((raw as { label?: unknown }).label ?? '');
  return { on: true, label: (BUBBLE_LABELS as readonly string[]).includes(l) ? l as BubbleLabel : BUBBLE_LABELS[0] };
}

// The pages it never shows on: where a message lands, the legal pages, search, a missing page,
// and the Contact page, whose own form is already there.
const NEVER = new Set(['thanks/index.html', 'not-sent/index.html', 'privacy/index.html', 'accessibility/index.html', 'search/index.html', '404.html', 'contact/index.html']);
/** Will the button show on this page? */
export function bubbleOnPage(path: string, html: string): boolean {
  return path.endsWith('.html') && !NEVER.has(path) && html.includes('</body>') && !html.includes('http-equiv="refresh"');
}

const jsData = (x: unknown) => JSON.stringify(x).replace(/</g, '\\u003c');
const esc = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
// the same fingerprint the templates name their style sheet with (lib/render.ts), so a file's name changes with its bytes
function fnv(s: string): string {
  let h1 = 0x811c9dc5, h2 = 0xcbf29ce4;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = (h1 ^ c) >>> 0; h1 = (h1 * 0x01000193) >>> 0;
    h2 = (h2 ^ ((c << 1) + 1)) >>> 0; h2 = (h2 * 0x01000193) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

// A speech bubble, drawn in the button's own colour.
const ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.9A8 8 0 1 1 21 12z"/></svg>';
/** The button's rules, on every page it shows on. It takes the site's own button colours (.btn), sits
 *  above the phone bar where there is one (lib/phone_bar.ts: 64px, on a screen up to 720px wide),
 *  under the page's header and its menu, and never on paper. Any section can be under it, so the ring
 *  for somebody on the keyboard is white with near-black round it: one of them shows (builder item 981). */
export const BUBBLE_CSS = 'a.btn.mu-b{position:fixed;right:16px;bottom:calc(16px + env(safe-area-inset-bottom,0px));z-index:19;display:inline-flex;align-items:center;gap:8px;min-height:48px;margin:0;padding:0 18px;border-radius:999px;box-shadow:0 6px 20px rgba(0,0,0,.22);font-size:15px;line-height:1;text-decoration:none;white-space:nowrap}'
  + 'a.btn.mu-b:focus-visible{outline:2px solid #fff;outline-offset:0;box-shadow:0 0 0 4px #1a1622}a.btn.mu-b svg{flex:none}@media screen and (max-width:720px){.dds-phonebar~a.btn.mu-b{bottom:calc(76px + env(safe-area-inset-bottom,0px))}}@media print{a.btn.mu-b{display:none}}';
// The press: the first one fetches the site's file and opens the form; with no script, or no file, the link goes to Contact.
const LOADER = "(function(){var b=document.getElementById('mu-b'),u=b&&b.getAttribute('data-mu'),s;if(!u||!window.fetch)return;"
  + "b.addEventListener('click',function(e){e.preventDefault();if(window.ddsMu)return window.ddsMu(b);if(s)return;s=document.createElement('script');s.src=u;"
  + "s.onload=function(){if(window.ddsMu)window.ddsMu(b);else location.href=b.href};s.onerror=function(){s=0;location.href=b.href};document.head.appendChild(s)})})();";

/** The button as a page carries it: the link, its rules and its short script. `file` is the
 *  site's own file that draws the form (none on the builder's canvas: the link alone). */
export function bubbleTags(b: MessageBubble, file: string | null): string {
  return `<a id="mu-b" class="btn mu-b" href="/contact/"${file ? ` data-mu="/${file}"` : ''} aria-haspopup="dialog">${ICON}<span>${esc(b.label)}</span></a>`
    + `<style>${BUBBLE_CSS}</style><script>${LOADER}</script>`;
}

// The dialog's own rules, put in the page by the file when the button is first pressed.
const DIALOG_CSS = '.mu-d{width:min(420px,calc(100% - 24px));max-height:calc(100% - 24px);margin:auto;padding:0;border:0;border-radius:16px;background:var(--card,var(--paper,#fff));color:var(--ink,#1c1b18);box-shadow:0 18px 48px rgba(0,0,0,.28)}'
  + '.mu-d::backdrop{background:rgba(0,0,0,.4)}.mu-in{position:relative;padding:24px 22px 20px}.mu-d h2{margin:0 44px 6px 0;font-size:1.3rem;line-height:1.25}.mu-sub{margin:0 0 14px}'
  + '.mu-x{position:absolute;top:6px;right:6px;margin:0}.mu-close{width:44px;height:44px;border:0;border-radius:999px;background:transparent;color:inherit;font-size:26px;line-height:1;cursor:pointer}.mu-close:focus-visible{outline:2px solid var(--dds-ring,var(--accent,#5b3fa0))}'
  + '.mu-f p{margin:0 0 12px}.mu-f label,.mu-f legend{display:block;font-weight:600;font-size:.95rem;padding:0}'
  + '.mu-f input:not([type=radio]),.mu-f textarea{display:block;box-sizing:border-box;width:100%;margin-top:5px;padding:11px 12px;border:1px solid var(--line,#ccc);border-radius:9px;font:inherit;font-size:16px;background:var(--paper,#fff);color:inherit}'
  + '.mu-f textarea{min-height:96px;resize:vertical}.mu-f fieldset{border:1px solid var(--line,#ddd);border-radius:9px;padding:12px 14px;margin:0 0 12px}.mu-f fieldset legend{padding:0 6px}.mu-f .mu-opt{display:inline-flex;align-items:center;gap:6px;margin:8px 14px 0 0;min-height:32px;font-weight:400}.mu-f .mu-opt input{width:auto;margin:0}'
  + '.mu-line{font-size:.85rem;color:var(--soft,#666)}.mu-f .hp{position:absolute;left:-9999px;height:1px;overflow:hidden}.mu-f .btn{width:100%}@media (max-width:640px){.mu-d{width:calc(100% - 16px)}}';

/** The file the button fetches: it draws the dialog and its form (the call back form on a health
 *  practice's site) and, on a page with no form of its own, starts the page's sender. All the words
 *  a visitor sees are set as text, never read as HTML. */
export function bubbleFileJs(endpoint: string, b: MessageBubble, health: boolean): string {
  const cfg = {
    ep: endpoint, health, title: health ? 'Request a call back' : b.label,
    sub: health ? 'Leave your name and number and we’ll call you back.' : 'Send a short message and we’ll get back to you.',
    line: health ? HEALTH_LINE : FORM_PRIVACY_LINE, send: health ? 'Call me back' : 'Send', times: CALL_TIMES, id: CALL_BACK_ID,
    css: DIALOG_CSS + SENDER_CSS,
  };
  return `(function(){
var C=${jsData(cfg)},B=null;
function SEND(){${senderJs(endpoint)}}
function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e;}
function hide(f,n,v){var i=el('input');i.type='hidden';i.name=n;i.value=v;f.appendChild(i);return i;}
function box(f,id,lb,inp){var p=el('p'),l=el('label',null,lb);l.htmlFor=id;inp.id=id;p.appendChild(l);p.appendChild(inp);f.appendChild(p);return inp;}
function inp(t,n,max,ac){var i=el('input');i.type=t;i.name=n;i.required=true;i.maxLength=max;if(ac)i.setAttribute('autocomplete',ac);return i;}
function build(){
if(!document.getElementById('mu-css')){var st=el('style');st.id='mu-css';st.textContent=C.css;document.head.appendChild(st);}
var D=el('dialog','mu-d');D.id='mu-d';D.setAttribute('aria-labelledby','mu-h');var w=el('div','mu-in');
var x=el('form','mu-x');x.method='dialog';var xb=el('button','mu-close','×');xb.type='submit';xb.setAttribute('aria-label','Close');x.appendChild(xb);w.appendChild(x);
var h=el('h2',null,C.title);h.id='mu-h';w.appendChild(h);w.appendChild(el('p','mu-sub',C.sub));
var f=el('form','mu-f');f.method='post';f.setAttribute('action',C.ep);f.noValidate=true;
hide(f,'form_kind','contact');hide(f,'source_page',location.pathname.slice(0,300));if(C.health)hide(f,'form_id',C.id);
var hp=el('p','hp');hp.setAttribute('aria-hidden','true');var hl=el('label',null,'Leave this field empty');hl.htmlFor='mu-hp';var hi=el('input');hi.id='mu-hp';hi.name='_hp';hi.tabIndex=-1;hi.setAttribute('autocomplete','off');hp.appendChild(hl);hp.appendChild(hi);f.appendChild(hp);
box(f,'mu-name','Your name',inp('text','name',120,'name'));
if(C.health){var ph=box(f,'mu-phone','Phone',inp('tel','phone',40,'tel'));ph.setAttribute('inputmode','tel');
var fs=el('fieldset');fs.appendChild(el('legend',null,'Best time to call (optional)'));C.times.forEach(function(t,i){var l=el('label','mu-opt'),r=el('input');r.type='radio';r.name='best_time';r.value=t;r.id='mu-time-'+i;l.htmlFor=r.id;l.appendChild(r);l.appendChild(document.createTextNode(' '+t));fs.appendChild(l);});f.appendChild(fs);}
else{box(f,'mu-contact','Email or phone',inp('text','contact',254,'email'));var m=el('textarea');m.name='message';m.required=true;m.maxLength=2000;m.rows=4;box(f,'mu-msg','Message',m);}
f.appendChild(el('p','mu-line',C.line));var sb=el('button','btn',C.send);sb.type='submit';f.appendChild(sb);
w.appendChild(f);D.appendChild(w);document.body.appendChild(D);
D.addEventListener('close',function(){if(B){try{B.focus();}catch(_){}}});
D.addEventListener('click',function(e){if(e.target===D)D.close();});
return D;}
window.ddsMu=function(b){B=b;var had=!!document.querySelector('form[action="'+C.ep+'"]');var D=document.getElementById('mu-d')||build();
if(!had&&!window.ddsMuSend){window.ddsMuSend=1;SEND();}
var o=document.querySelector('dialog[open]');if(o&&o!==D)o.close();
if(typeof D.showModal==='function'){if(!D.open)D.showModal();}else D.setAttribute('open','');
var first=D.querySelector('.mu-f input:not([type=hidden]):not([tabindex="-1"])');if(first){try{first.focus();}catch(_){}}};
})();
`;
}

interface BubbleContent { settings?: { message_bubble?: unknown; industry?: string } }
/** Item 514: the button on every page it shows on, and the site's file it fetches. Runs before
 *  injectSender (lib/site_send.ts), so a page's own forms still get the page's sender. A site
 *  without the button switched on comes back as it was, the same object. */
export function injectBubble(fileMap: FileMap, content: BubbleContent | null | undefined, site: { formEndpoint?: string }): FileMap {
  const b = normalizeBubble(content?.settings?.message_bubble);
  if (!b) return fileMap;
  const js = site.formEndpoint ? bubbleFileJs(site.formEndpoint, b, isHealthPractice(content?.settings?.industry)) : '';
  const file = js ? `assets/message-us-${fnv(js)}.js` : null;
  const tags = bubbleTags(b, file);
  const out: FileMap = { ...fileMap };
  for (const [path, body] of Object.entries(fileMap)) {
    if (typeof body !== 'string' || !bubbleOnPage(path, body)) continue;
    out[path] = body.replace('</body>', () => `${tags}</body>`);   // a function: the owner's words go in as typed (review Dec 13, L08 #5)
  }
  if (file) out[file] = js;
  return out;
}
