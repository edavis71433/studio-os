// ── Sanitizing markdown → HTML (G1 §7, the XSS contract) ────────────────────
// Strategy: ESCAPE FIRST, then transform. Raw HTML can never survive because
// every < > & " ' is entity-encoded before any markdown rule runs. Output
// element allowlist: p, br, strong, em, ul, ol, li, h2, h3, blockquote, a, and
// span with one of the word marks' own classes (builder item 477, WORD_MARKS).
// Anchors: https/mailto/tel only, rel="noopener". Everything else (images,
// tables, code fences, raw html, footnotes) renders as plain text — stripped
// of meaning, never of content.

export function esc(s: unknown): string {
  return String(s ?? '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

export function attr(s: unknown): string { return esc(s); }

/** A forward's target (a redirect stub page): a path on the site, one leading slash, or an
 *  https link; anything else → null. lib/manifest_validate.ts refuses the rest at publish;
 *  this keeps the drawing safe on its own (found by render_test's hostile pass, Nov 2026). */
export function safeRedirectTo(path: unknown): string | null {
  const u = String(path ?? '').trim();
  return /^\/(?!\/)\S*$/.test(u) || /^https:\/\/\S+$/i.test(u) ? u : null;
}

/** https/mailto/tel URLs only; everything else (javascript:, data:, relative tricks) → null.
 *  And (item 148) "#form-<form id>", which opens one of the site's forms in a dialog. */
export function safeHref(url: string): string | null {
  const u = String(url ?? '').trim();
  if (/^#form-[a-z0-9_]{1,40}$/.test(u)) return u;
  if (/^https:\/\/[^\s]+$/i.test(u)) return u;
  if (/^mailto:[^\s]+@[^\s]+$/i.test(u)) return u;
  if (/^tel:\+?[\d\-().\s]+$/i.test(u)) return u;
  return null;
}
/** Builder item 850: a path on the site itself, as written text may link to: "/", "/book/", "/contact/#map". Exactly one
 *  slash comes first, so "//other.site", which is another site, is refused. So are a backslash, which a browser reads as
 *  a slash, and a space or a control character: browsers drop a tab or a line break inside an address, which could put
 *  two slashes together. The path as given, or null. Pure. */
export function ownPath(url: unknown): string | null {
  const u = String(url ?? '');
  return /^\/(?!\/)[^\s\\\u0000-\u001f\u007f-\u009f]*$/.test(u) ? u : null;
}

// ── Builder item 477: colour and size on the words picked ──
// The editor's text bar puts a colour (the look's accent, a light or a dark of it) or a size on the
// words picked, stored as `[the words]{.accent}` or `[the words]{.accent .l}`: one colour and one
// size at most, never holding a link or a line break. Each mark is a class (lib/site_blocks.ts
// draws them with the look's own colours), so nothing a visitor reads can carry a colour or a
// style of its own. Anything else in that shape stays plain text.
export const WORD_MARKS: readonly string[] = ['accent', 'light', 'dark', 's', 'l', 'xl'];
const MARK_RE = /\[([^\[\]\n]+)\]\{(\.(?:accent|light|dark|s|l|xl)(?: \.(?:accent|light|dark|s|l|xl))?)\}/g;
const markClasses = (spec: string): string[] => {
  const cls = spec.split(' ').map((c) => c.slice(1));
  const colours = cls.filter((c) => c === 'accent' || c === 'light' || c === 'dark'), sizes = cls.filter((c) => c === 's' || c === 'l' || c === 'xl');
  return colours.length > 1 || sizes.length > 1 ? [] : cls;
};
/** Words with their marks taken off, for a plain-text reader (a search index, a summary). Pure. */
export function unmarkWords(text: string): string {
  return String(text ?? '').replace(MARK_RE, (_m, words) => words);
}

// The five entities esc() writes, taken back in one pass, so "&amp;lt;" comes back as "&lt;".
const ESCAPED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
function unesc(s: string): string {
  return s.replace(/&(amp|lt|gt|quot|#39);/g, (_m, e: string) => ESCAPED[e]);
}

/** A short text (a summary, a search result, words for Google) is made from the first part of a long one, as long as a
 *  whole post could be until builder item 1017: reading on for 150 characters takes time and changes nothing. */
export const SHORT_FROM = 20_000;

/** The text with each `[words](address)` put through `fn`. The words run to the next "]"; the address holds no space and
 *  runs to the ")" that closes it, its own brackets in pairs, and one that doesn't pair taken as it is. Found in one pass:
 *  a pattern began again at every "[", and a long line of brackets held the server up for minutes (item 1017). Pure. */
export function eachLink(s: string, fn: (words: string, address: string) => string): string {
  let out = '', done = 0, barren = 0;   // barren: no ")" from here back to the last look
  for (let at = s.indexOf('['); at >= 0;) {
    const end = s.indexOf(']', at + 1), from = end + 2;
    if (end < 0) break;
    let close = -1;
    if (end > at + 1 && s[end + 1] === '(' && from >= barren) {
      let open = false, i = from;
      for (; i < s.length && !/\s/.test(s[i]); i++) {
        if (s[i] === '(') open = true;
        else if (s[i] === ')') { if (i > from) close = i; if (!open) break; open = false; }
      }
      if (close < 0) barren = i;
    }
    if (close >= 0) { out += s.slice(done, at) + fn(s.slice(at + 1, end), s.slice(from, close)); done = close + 1; }
    at = s.indexOf('[', close >= 0 ? done : end + 1);
  }
  return out + s.slice(done);
}

// Builder item 920: stands for a star in a link's address until bold and italics are done, which read two of them as
// their own. renderMarkdown takes control characters out of the text, so none of the writer's can be this one.
const STAR = '\u0001';

// inline rules applied to an ALREADY-ESCAPED line
function inline(escaped: string, ownPages: boolean): string {
  let s = escaped;
  // builder item 477: the word marks first, so a mark's words can be bold or italic inside it
  s = s.replace(MARK_RE, (m, words, spec) => { const cls = markClasses(spec); return cls.length ? `<span class="${cls.map((c) => 'mk-' + c).join(' ')}">${words}</span>` : m; });
  // links: [text](url) — url validated, text already escaped. The address is taken back to what
  // was typed before it is checked and escaped for the attribute, so it is escaped once: escaped
  // twice, "&" reached the browser as "&amp;" and a Maps link lost its second setting (review
  // Dec 13, L06 #1).
  // builder item 773 (review Dec 13): an address with brackets in it (a Wikipedia page, "…/Foo_(bar)")
  // was cut at its first ")", and an http address was dropped; one pair of brackets is kept, and
  // http is asked for over https, as a link box does
  // (PR 703 review M4: and a lone "(", which the editor's own links carry when it writes a ")" as %29)
  s = eachLink(s, (text, url) => {
    const to = unesc(url).replace(/^http:\/\//i, () => 'https://'), href = safeHref(to) ?? (ownPages ? ownPath(to) : null);
    return href ? `<a href="${attr(href).replaceAll('*', STAR)}" rel="noopener">${text}</a>` : text;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  return s.replaceAll(STAR, '*');
}

/** Written text as HTML. `ownPages: false` for an email, where a link to "/book/" leads nowhere: its words are shown alone. */
export function renderMarkdown(md: string, { ownPages = true }: { ownPages?: boolean } = {}): string {
  // strip control chars except \n (NUL lesson), normalize newlines
  let src = '';
  for (const ch of String(md ?? '')) { const c = ch.codePointAt(0)!; if (c === 10 || c >= 32) src += ch; }
  const lines = src.replaceAll('\r\n', '\n').split('\n');

  const out: string[] = [];
  let para: string[] = [];
  let list: { kind: 'ul' | 'ol'; items: string[] } | null = null;
  let quote: string[] = [];

  const flushPara = () => { if (para.length) { out.push(`<p>${para.map((l) => inline(esc(l), ownPages)).join('<br>')}</p>`); para = []; } };
  const flushList = () => { if (list) { out.push(`<${list.kind}>${list.items.map((i) => `<li>${i}</li>`).join('')}</${list.kind}>`); list = null; } };
  const flushQuote = () => { if (quote.length) { out.push(`<blockquote><p>${quote.map((l) => inline(esc(l), ownPages)).join('<br>')}</p></blockquote>`); quote = []; } };
  const flushAll = () => { flushPara(); flushList(); flushQuote(); };

  for (const raw of lines) {
    const line = raw.trimEnd();
    const t = line.trim();
    if (t === '') { flushAll(); continue; }

    const h = t.match(/^(#{2,3})\s+(.*)$/); // h2/h3 only (h1 is the template's)
    if (h) { flushAll(); out.push(`<h${h[1].length}>${inline(esc(h[2]), ownPages)}</h${h[1].length}>`); continue; }
    if (/^#\s/.test(t)) { flushAll(); out.push(`<h2>${inline(esc(t.replace(/^#\s+/, '')), ownPages)}</h2>`); continue; } // demote h1→h2

    const ul = t.match(/^[-*]\s+(.*)$/);
    if (ul) { flushPara(); flushQuote(); if (!list || list.kind !== 'ul') { flushList(); list = { kind: 'ul', items: [] }; } list.items.push(inline(esc(ul[1]), ownPages)); continue; }
    const ol = t.match(/^\d+[.)]\s+(.*)$/);
    if (ol) { flushPara(); flushQuote(); if (!list || list.kind !== 'ol') { flushList(); list = { kind: 'ol', items: [] }; } list.items.push(inline(esc(ol[1]), ownPages)); continue; }

    const q = t.match(/^>\s?(.*)$/);
    if (q) { flushPara(); flushList(); quote.push(q[1]); continue; }

    flushList(); flushQuote(); para.push(t);
  }
  flushAll();
  return out.join('\n');
}
