// ── A small made-up page (elements, events, the cursor), for running a page script's own functions without a browser ──
// Not a test itself (the sweep runs *_test.mjs only). As much of a page as the editor's cards need: innerHTML, simple
// selectors, focus and its "change" as a box is left, clicks. Anything else belongs in tests/e2e, in a real browser.
// As much of a page as these cards use: markup read from innerHTML, simple selectors, events that bubble, focus.
export const doc = { body: null, activeElement: null };
const VOID = new Set(['input', 'br', 'img', 'hr']);
const un = (s) => String(s).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const camel = (k) => k.replace(/-([a-z])/g, (_, c) => c.toUpperCase()), dash = (k) => k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
const one = (n, sel) => {
  const not = [...sel.matchAll(/:not\(([^)]*)\)/g)].map((m) => m[1]); let rest = sel.replace(/:not\([^)]*\)/g, '');
  if (not.some((x) => one(n, x))) return false;
  const re = /^(?:([a-z][a-z0-9]*)|\.([\w-]+)|#([\w-]+)|\[([\w-]+)(?:="?([^"\]]*)"?)?\]|:(checked))/i;
  while (rest) {
    const m = re.exec(rest); if (!m) throw new Error('selector ' + sel);
    if (m[1] && n.tagName !== m[1].toLowerCase()) return false;
    if (m[2] && !n.className.split(/\s+/).includes(m[2])) return false;
    if (m[3] && n.id !== m[3]) return false;
    if (m[4] && (!(m[4] in n.attrs) || (m[5] !== undefined && n.attrs[m[4]] !== m[5]))) return false;
    if (m[6] && !n.checked) return false;
    rest = rest.slice(m[0].length);
  }
  return true;
};
const hit = (n, sel) => sel.split(',').some((s) => { const parts = s.trim().split(/\s+/); if (!one(n, parts.pop())) return false; let up = n.parentNode; while (parts.length) { while (up && !(up.nodeType === 1 && one(up, parts[parts.length - 1]))) up = up.parentNode; if (!up) return false; parts.pop(); up = up.parentNode; } return true; });
export class El {
  constructor(tag, data) { this.tagName = tag; this.data = data; this.nodeType = tag ? 1 : 3; this.childNodes = []; this.parentNode = null; this.attrs = {}; this.on = {}; this.style = {}; }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; } setAttribute(k, v) { this.attrs[k] = String(v); } removeAttribute(k) { delete this.attrs[k]; } hasAttribute(k) { return k in this.attrs; }
  get dataset() { const a = this.attrs; return new Proxy({}, { get: (_, k) => a['data-' + dash(String(k))], set: (_, k, v) => { a['data-' + dash(String(k))] = String(v); return true; }, has: (_, k) => 'data-' + dash(String(k)) in a, deleteProperty: (_, k) => delete a['data-' + dash(String(k))] }); }
  get className() { return this.attrs.class || ''; } set className(v) { this.attrs.class = v; } get id() { return this.attrs.id || ''; } set id(v) { this.attrs.id = v; }
  get hidden() { return 'hidden' in this.attrs; } set hidden(v) { if (v) this.attrs.hidden = ''; else delete this.attrs.hidden; } get disabled() { return 'disabled' in this.attrs; } set disabled(v) { if (v) this.attrs.disabled = ''; else delete this.attrs.disabled; }
  get checked() { return this._c ?? 'checked' in this.attrs; } set checked(v) { this._c = !!v; }
  get defaultValue() { return this.attrs.value ?? ''; } set defaultValue(v) { this.attrs.value = String(v); }
  get value() { if (this._v !== undefined) return this._v; if (this.tagName === 'select') { const o = this.querySelectorAll('option'); const s = o.find((x) => 'selected' in x.attrs) || o[0]; return s ? s.attrs.value ?? s.textContent : ''; } if (this.tagName === 'textarea') return this.textContent; return this.attrs.value || ''; } set value(v) { this._v = String(v); }
  get isConnected() { let n = this; while (n.parentNode) n = n.parentNode; return n === doc.body; } get offsetParent() { if (!this.isConnected) return null; for (let n = this; n; n = n.parentNode) if (n.hidden) return null; return doc.body; }
  get textContent() { return this.nodeType === 3 ? this.data : this.childNodes.map((n) => n.textContent).join(''); } set textContent(t) { [...this.childNodes].forEach((n) => n.remove()); if (t) this.append(String(t)); }
  set innerHTML(h) { this.textContent = ''; for (const n of parse(h)) this.insertBefore(n, null); } get innerHTML() { return '(markup)'; }
  insertAdjacentHTML(where, h) { const list = parse(h); if (where === 'beforebegin') list.forEach((n) => this.parentNode.insertBefore(n, this)); else if (where === 'beforeend') list.forEach((n) => this.insertBefore(n, null)); else throw new Error(where); }
  append(...l) { l.forEach((n) => this.insertBefore(n instanceof El ? n : new El('', String(n)), null)); } prepend(...l) { const f = this.childNodes[0] || null; l.forEach((n) => this.insertBefore(n instanceof El ? n : new El('', String(n)), f)); } appendChild(n) { return this.insertBefore(n, null); }
  insertBefore(n, at) { n.remove(); const i = at ? this.childNodes.indexOf(at) : this.childNodes.length; if (i < 0) throw new Error('not a child'); this.childNodes.splice(i, 0, n); n.parentNode = this; return n; }
  after(n) { const p = this.parentNode, i = p.childNodes.indexOf(this); p.insertBefore(n, p.childNodes[i + 1] || null); } before(n) { this.parentNode.insertBefore(n, this); }
  remove() { if (doc.activeElement && doc.activeElement !== doc.body && this.contains(doc.activeElement)) doc.activeElement = doc.body; if (this.parentNode) this.parentNode.childNodes.splice(this.parentNode.childNodes.indexOf(this), 1); this.parentNode = null; }
  contains(n) { for (; n; n = n.parentNode) if (n === this) return true; return false; } get firstChild() { return this.childNodes[0] || null; }
  get below() { return this.childNodes.flatMap((n) => (n.nodeType === 1 ? [n, ...n.below] : [])); }
  querySelectorAll(s) { const l = this.below.filter((n) => hit(n, s)); return l; } querySelector(s) { return this.querySelectorAll(s)[0] || null; } matches(s) { return hit(this, s); } closest(s) { for (let n = this; n && n.nodeType === 1; n = n.parentNode) if (hit(n, s)) return n; return null; }
  get classList() { const c = () => this.className.split(/\s+/).filter(Boolean), t = this; return { add: (...x) => { t.className = [...new Set([...c(), ...x])].join(' '); }, remove: (...x) => { t.className = c().filter((y) => !x.includes(y)).join(' '); }, contains: (x) => c().includes(x), toggle: (x, on) => { if (on ?? !c().includes(x)) t.classList.add(x); else t.classList.remove(x); } }; }
  addEventListener(k, f) { (this.on[k] ||= []).push(f); }
  fire(type) { const e = { type, target: this, preventDefault() {} }; for (let n = this; n; n = n.parentNode) for (const f of n.on[type] || []) f(e); }
  focus() { doc.activeElement = this; this._was = this.tagName === 'button' ? undefined : this.value; } getClientRects() { return [1]; }
}
export function parse(html) {
  const root = new El('div'), stack = [root]; const re = /<!--[\s\S]*?-->|<\/([a-z0-9]+)\s*>|<([a-z0-9]+)((?:\s+[\w:-]+(?:=(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*\/?>|([^<]+)/gi; let m;
  while ((m = re.exec(html))) {
    const top = stack[stack.length - 1];
    if (m[1]) { const t = m[1].toLowerCase(); while (stack.length > 1 && stack.pop().tagName !== t); }
    else if (m[2]) { const n = new El(m[2].toLowerCase()); for (const a of m[3].matchAll(/([\w:-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) n.attrs[a[1]] = un(a[2] ?? a[3] ?? a[4] ?? ''); n.parentNode = top; top.childNodes.push(n); if (!VOID.has(n.tagName)) stack.push(n); }
    else if (m[4] && m[4].trim()) { const n = new El('', un(m[4])); n.parentNode = top; top.childNodes.push(n); }
  }
  const out = [...root.childNodes]; out.forEach((n) => { n.parentNode = null; }); return out;
}
// what a hand does: leaving a box says "change" when its words changed
export const leave = () => { const a = doc.activeElement; if (a && a !== doc.body && a._was !== undefined && a.isConnected && a.value !== a._was) { a._was = a.value; a.fire('change'); } doc.activeElement = doc.body; };
export const type = (n, v) => { if (doc.activeElement !== n) { leave(); n.focus(); } n.value = v; n.fire('input'); };
export const press = (n) => { if (doc.activeElement !== n) leave(); if (n.disabled) return false; if (n.attrs.type === 'checkbox') { n.checked = !n.checked; n.focus(); n.fire('change'); } else { n.focus(); n.fire('click'); } return true; };
export const pick = (sel, v) => { leave(); sel.focus(); sel.value = v; sel._was = v; sel.fire('change'); doc.activeElement = doc.body; };
