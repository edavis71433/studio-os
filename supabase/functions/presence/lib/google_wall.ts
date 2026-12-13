// ── Google reviews on the reviews wall (builder item 545), the published side ─────────
// The owner ticks which Google reviews show (routes/google_reviews.ts). Google's terms for the
// listing connection let what it hands back be kept only for a short while (30 days at most) and
// never changed or combined, so a Google review is never written into a saved version or a
// published page: the wall carries a place for them, and when a visitor nears it the page asks
// our server for the ticked ones as they were read from Google in the last day
// (GET /google-reviews/:siteId). Each is drawn as plain text, as written, with the reviewer's
// name as Google gives it and "From Google" under it, and a link to read every review on Google.
// The stars of Google reviews are never added into the site's own average, nor into the page's
// search markup (Google's review snippet rules don't allow reviews from another site there).
//
// The wall's place for them is drawn only when the site had at least one ticked review when the
// draft was put together (lib/serializer.ts), so a site that shows none asks for none. After that
// a tick or an untick shows within minutes without a publish, and a review Google takes down goes
// with the next daily read.

/** The public address the wall asks, made from the booking address every published site is given
 *  (…/presence/book/<site id> → …/presence/google-reviews/<site id>), so the renderer needs no new
 *  setting. Empty when there is none (the builder's canvas, a local preview). Pure. */
export function googleReviewsEndpoint(bookEndpoint: string | null | undefined): string {
  const m = /^(https:\/\/[^\s"'<>]+\/presence)\/book\/([0-9a-f-]{36})$/i.exec(String(bookEndpoint || ''));
  return m ? `${m[1]}/google-reviews/${m[2]}` : '';
}

/** The wall's place for its Google reviews, inside the wall's box after its own cards. The script
 *  fills it; with no address (the canvas) it says where they will show. Pure. */
export function googleWallPart(variant: string, endpoint: string, attr: (s: string) => string): string {
  if (!endpoint) return '<p class="rw-gnote">Your ticked Google reviews show here on your live site, marked From Google.</p>';
  const v = variant === 'quotes' || variant === 'strip' ? variant : 'cards';
  return `<div class="rw-google" data-dds-greviews="${attr(endpoint)}" data-variant="${v}"></div>`;
}

// The script: first-party and still (the site's content rule names it by its fingerprint,
// lib/site_csp.ts). It asks once the wall is within a screen or so of view, never on load, and
// builds each card with textContent alone, so nothing Google hands back is ever read as markup.
// A wall with none of its own cards is taken off the page when nothing comes back.
export const GOOGLE_WALL_JS = '(function(){var B=document.querySelectorAll(".rw-google[data-dds-greviews]");if(!B.length)return;'
  + 'var MO=["January","February","March","April","May","June","July","August","September","October","November","December"];'
  + 'function day(d){var m=/^(\\d{4})-(\\d{2})-(\\d{2})/.exec(d||"");return m?MO[+m[2]-1]+" "+(+m[3])+", "+m[1]:""}'
  + 'function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e}'
  + 'function stars(n){n=Math.max(0,Math.min(5,Math.round(+n||0)));return "★★★★★".slice(0,n)+"☆☆☆☆☆".slice(0,5-n)}'
  + 'function card(r,q){var f=el("figure",q?"rw-quote rw-g":"rw-card rw-g");var s=el("p","rw-stars",stars(r.rating));s.setAttribute("aria-label",(+r.rating||0)+" out of 5");f.appendChild(s);'
  + 'if(r.text){var b=el("blockquote",q?"rw-quote-body":"rw-body");b.appendChild(el("p",null,String(r.text)));f.appendChild(b)}'
  + 'var a=el("figcaption",q?"rw-quote-author":"rw-author",String(r.author||"A Google user"));var w=day(r.date);if(w){var t=el("time","rw-date",w);t.setAttribute("datetime",String(r.date).slice(0,10));a.appendChild(t)}f.appendChild(a);'
  + 'f.appendChild(el("p","rw-src","From Google"));'
  + 'if(r.reply){var p=el("div","rw-reply");p.appendChild(el("p","rw-reply-lbl","Response from the owner"));p.appendChild(el("p","rw-reply-body",String(r.reply)));f.appendChild(p)}return f}'
  + 'function fill(x,d){var s=x.closest("section"),v=x.getAttribute("data-variant"),l=s&&s.querySelector(v==="quotes"?".rw-quotes":v==="strip"?".rw-strip":".rw-grid"),rs=(d&&d.reviews)||[];'
  + 'if(!l||!rs.length){if(s&&!s.querySelector(".rw-card,.rw-quote"))s.style.display="none";return}'
  + 'for(var i=0;i<rs.length&&i<50;i++)l.appendChild(card(rs[i],v==="quotes"));'
  + 'var u=d&&d.listing_url;if(typeof u==="string"&&u.indexOf("https:")===0){var m=el("p","rw-gmore"),a=el("a",null,"Read all our reviews on Google");a.href=u;a.target="_blank";a.rel="noopener";m.appendChild(a);x.appendChild(m)}}'
  + 'function go(x){fetch(x.getAttribute("data-dds-greviews"),{headers:{accept:"application/json"}}).then(function(r){return r.ok?r.json():null}).then(function(j){fill(x,j&&j.data)},function(){fill(x,null)})}'
  + '[].forEach.call(B,function(x){var s=x.closest("section")||x;if(!("IntersectionObserver" in window)){go(x);return}'
  + 'var o=new IntersectionObserver(function(es){for(var i=0;i<es.length;i++)if(es[i].isIntersecting){o.disconnect();go(x);return}},{rootMargin:"600px 0px"});o.observe(s)})})();';

/** The script, once after the wall that has a Google part. Pure. */
export function googleWallScript(): string {
  return `<script>${GOOGLE_WALL_JS}</script>`;
}

/** The few styles the Google part adds. Every rule needs a class only it draws, so a site with no
 *  Google part keeps exactly the stylesheet it had (lib/site_blocks.ts sectionStyles). */
export const GOOGLE_WALL_CSS = `.rw-src{margin:8px 0 0;font-size:.78rem;font-weight:600;color:var(--soft)}
.rw-g .rw-body p,.rw-g .rw-quote-body p{white-space:pre-line}
.rw-gmore{margin:16px 0 0;text-align:center;font-size:.92rem}
.rw-gmore a{color:var(--accent-dark,var(--accent));font-weight:600}
.rw-gnote{margin:16px 0 0;text-align:center;font-size:.9rem;color:var(--soft)}`;
