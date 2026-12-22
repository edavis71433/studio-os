// Builder item 980's walk: does everything on the page fit the window?
// The finger-size walk (tap-walk.ts) scrolls each control into view first and passes over whatever is still
// off the page, so a button past the right edge of a phone was never looked at. This one never scrolls. It
// works out, box by box around each control, whether a person could bring all of it onto the screen: a strip
// that slides is fine, a box that cuts what sticks out is not, and neither is the edge of the window.
import type { Page } from '@playwright/test';

/** Two frames on, with every movement at its end. A button that takes 120 ms to move into place, or a sheet still
 *  sliding in, isn't yet where a person will see it. */
export const drawn = (page: Page) => page.evaluate(async () => {
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  for (const a of document.getAnimations()) try { a.finish(); } catch (_) { /* a spinner has no end */ }
});

/** Every control in `within` that is partly off the screen, or cut, with no way to scroll to the rest of it, or
 *  whose words run out of it over what is beside it; and first, a line for the page itself when it slides sideways. */
export async function misfits(page: Page, within = 'body'): Promise<string[]> {
  return page.evaluate((within) => {
    const SEL = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="tab"], [role="switch"], [role="checkbox"], [role="radio"], [role="menuitem"], [role="option"], [contenteditable="true"]';
    const root = document.documentElement, vw = root.clientWidth, vh = window.innerHeight, px = Math.round, out: string[] = [];
    const tag = (el: Element) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '');
    const words = (el: Element) => (el.getAttribute('aria-label') || (el as HTMLElement).innerText || (el as HTMLInputElement).placeholder || (el as HTMLInputElement).value || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    const shown = (el: Element) => {
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
      if (r.width < 2 || r.height < 2 || cs.visibility === 'hidden' || Number(cs.opacity) === 0 || cs.pointerEvents === 'none') return false;
      if (el.closest('[inert], [aria-hidden="true"], dialog:not([open]), [hidden]')) return false;
      if (r.bottom <= 0 && el.matches('a[href^="#"]')) return false;   // "Skip to content", parked above the screen until the keyboard reaches it
      const d = el.closest('details');   // inside a closed section WebKit still gives it a box
      return !(d && !(d as HTMLDetailsElement).open && !el.closest('summary'));
    };
    const held = (cs: CSSStyleDeclaration) => cs.transform !== 'none' || cs.filter !== 'none' || cs.perspective !== 'none' || /paint|layout|strict|content/.test(cs.contain);
    /** '' when all of it can be seen, null when it is folded away, else what is wrong. */
    const wrong = (el: Element): string | null => {
      const r = el.getBoundingClientRect();
      let l = r.left, right = r.right, t = r.top, b = r.bottom, pos = getComputedStyle(el).position;
      for (let p = el.parentElement; p && p !== document.body && p !== root; p = p.parentElement) {
        const cs = getComputedStyle(p);
        if (pos === 'absolute' && cs.position === 'static' && !held(cs)) continue;   // a box that doesn't hold it can't cut it
        if (pos === 'fixed' && !held(cs)) continue;
        const c = p.getBoundingClientRect(), cl = c.left + p.clientLeft, cr = cl + p.clientWidth, ct = c.top + p.clientTop, cb = ct + p.clientHeight;
        if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') {
          if (p.clientWidth < 3 || p.clientHeight < 3) return null;   // folded shut
          if (/auto|scroll/.test(cs.overflowY) && p.scrollHeight > p.clientHeight + 1) {
            if (t - ct + p.scrollTop < -1) return `above the top of ${tag(p)}, which can’t scroll that far`;
            const h = Math.min(b - t, cb - ct); t = ct; b = ct + h;
          } else if (cs.overflowY !== 'visible' && (t < ct - 1 || b > cb + 1)) {
            if (b <= ct + 1 || t >= cb - 1) return null;   // wholly inside a part that is folded away
            return `cut by ${tag(p)}, ${px(t)} to ${px(b)} down in ${px(ct)} to ${px(cb)}`;
          }
          if (/auto|scroll/.test(cs.overflowX) && p.scrollWidth > p.clientWidth + 1) {
            if (l - cl + p.scrollLeft < -1) return `past the left end of ${tag(p)}, which can’t scroll that far: ${px(l)} to ${px(right)}`;
            const w = Math.min(right - l, cr - cl); l = cl; right = cl + w;   // it can be slid into its strip's own window
          } else if (cs.textOverflow === 'ellipsis' && l >= cl - 1 && cr - l >= 40) right = Math.min(right, cr);   // its words run out in "…", and what shows is there to press
          else if (cs.overflowX !== 'visible' && (l < cl - 1 || right > cr + 1)) return `cut by ${tag(p)}, ${px(l)} to ${px(right)} in ${px(cl)} to ${px(cr)}`;
        }
        pos = cs.position;
      }
      if (l < -1 || right > vw + 1) return `off the screen, ${px(l)} to ${px(right)} of ${vw}`;
      if (pos === 'fixed' && (t < -1 || b > vh + 1)) return `off the screen, ${px(t)} to ${px(b)} down of ${vh}`;
      if (pos !== 'fixed' && t + window.scrollY < -1) return `above the top of the page, ${px(t + window.scrollY)}`;
      return '';
    };
    /** How far its words run past its own edges. A picture, a badge or a part of its own that cuts them is left out. */
    const spill = (el: Element): number => {
      const cs = getComputedStyle(el), r = el.getBoundingClientRect();
      if (cs.overflowX !== 'visible' || cs.display === 'inline') return 0;
      let far = 0;
      for (let walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), n = walk.nextNode(); n; n = walk.nextNode()) {
        if (!(n.nodeValue || '').trim()) continue;
        let p = n.parentElement;
        while (p && p !== el) { const c = getComputedStyle(p); if (c.overflowX !== 'visible' || c.position === 'absolute' || c.visibility === 'hidden') break; p = p.parentElement; }
        if (p !== el) continue;
        const g = document.createRange(); g.selectNodeContents(n);
        for (const b of Array.from(g.getClientRects())) if (b.width) far = Math.max(far, b.right - r.right, r.left - b.left);
      }
      return far;
    };
    const still = /hidden|clip/, slide = root.scrollWidth - vw;
    const slides = slide > 1 && !still.test(getComputedStyle(root).overflowX) && !still.test(getComputedStyle(document.body).overflowX);
    if (slides) {
      // the innermost things that stick out, widest first: they are what to fix. What a box of its own holds back pushes nothing
      const sticks = (el: Element) => el.getClientRects().length > 0 && el.getBoundingClientRect().right > vw + 1;
      const free = (el: Element) => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (getComputedStyle(p).overflowX !== 'visible' && !sticks(p)) return false; return true; };
      const past = Array.from(document.body.querySelectorAll('*')).filter((el) => sticks(el) && free(el) && !Array.from(el.children).some(sticks))
        .sort((x, y) => y.getBoundingClientRect().right - x.getBoundingClientRect().right).slice(0, 3);
      out.push(`the page slides ${px(slide)} px sideways: ${past.map((el) => `${tag(el)} "${words(el)}" ends at ${px(el.getBoundingClientRect().right)}`).join(', ')}`);
    }
    // a count in one of the bars hangs over its button on purpose, so spill() passes it by there; its figures stay on its own ground
    for (const el of within === 'body' ? Array.from(document.querySelectorAll('#dds-shell span, #dds-mbar span')) : []) {
      if (/^\d+\+?$/.test(el.textContent || '') && !el.children.length && spill(el) > 0.5) out.push(`the count ${tag(el)}: “${el.textContent}” runs ${spill(el).toFixed(1)} px past its own ground`);
    }
    for (const el of Array.from(document.querySelector(within)?.querySelectorAll(SEL) || [])) {
      if (!shown(el)) continue;
      const w = wrong(el);
      if (w === null) continue;
      if (w && !(slides && w.startsWith('off the screen'))) out.push(`${tag(el)} "${words(el)}" is ${w}`);   // the slide says that one already
      else if (!w && spill(el) > 2) out.push(`${tag(el)} "${words(el)}": its words run ${px(spill(el))} px out of it`);
    }
    return out;
  }, within);
}

/** Opens the phone's Menu and shuts it again, and says what is wrong in it: a place narrower than its column, or a word
 *  broken in two. The Menu is the same everywhere, but a page's own rule for a name the frame uses too can reach it. */
export const barMenu = (page: Page): Promise<string[]> => page.evaluate(() => {
  const press = document.getElementById('dds-mbar-menu'), out: string[] = [];
  if (!press || !press.getClientRects().length) return out;
  press.click();
  if (parseFloat(getComputedStyle(document.getElementById('dds-drawer')!).borderBottomLeftRadius) > 0) out.push('its corners are cut off round');
  for (const place of Array.from(document.querySelectorAll('#dds-drawer .tgrid > a'))) {
    const column = parseFloat(getComputedStyle(place.parentElement!).gridTemplateColumns), wide = place.getBoundingClientRect().width;
    if (Math.abs(wide - column) > 1) out.push(`“${place.textContent}” is ${Math.round(wide)} wide in a column of ${Math.round(column)}`);
    const words = place.querySelector('.dl')!.firstChild!, one = document.createRange();
    for (const w of (words.nodeValue || '').matchAll(/\S+/g)) {
      one.setStart(words, w.index!); one.setEnd(words, w.index! + w[0].length);
      const lines = new Set(Array.from(one.getClientRects()).map((r) => Math.round(r.top))).size;
      if (lines > 1) out.push(`“${w[0]}” stands on ${lines} lines`);
    }
  }
  press.click();
  window.scrollTo(0, 0);
  return out;
});

const MENUS = '[aria-haspopup="true"], [aria-haspopup="menu"], [aria-haspopup="listbox"], [popovertarget]';
/** Presses the page's nth button that opens a menu, one of each kind, and says what it is called; null when there are
 *  no more at this width. The shared bars' own are phone-top-bar-980's. */
export async function pressMenu(page: Page, nth: number): Promise<string | null> {
  return page.evaluate(([MENUS, nth]) => {
    const kinds = new Map<string, HTMLElement>();
    for (const b of Array.from(document.querySelectorAll<HTMLElement>(MENUS))) {
      const kind = b.id || b.className;
      if (!kinds.has(kind) && b.getClientRects().length && !b.closest('#dds-shell, #dds-mbar, dialog, [inert]') && !(b as HTMLButtonElement).disabled) kinds.set(kind, b);
    }
    const b = Array.from(kinds.values())[nth];
    if (!b) return null;
    b.scrollIntoView({ block: 'center' });
    b.click();
    return (b.getAttribute('aria-label') || b.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  }, [MENUS, nth] as const);
}
/** Closes whatever pressMenu opened, and goes back to the top of the page. Its own button closes it: Escape would close
 *  the record a page has open as well, so that is only for a menu that stays. */
export async function closeMenus(page: Page): Promise<void> {
  const stays = await page.evaluate((MENUS) => {
    const open = () => Array.from(document.querySelectorAll<HTMLElement>(MENUS)).filter((b) => b.getAttribute('aria-expanded') === 'true' && !b.closest('#dds-shell, #dds-mbar'));
    for (const p of Array.from(document.querySelectorAll<HTMLElement>('[popover]'))) try { p.hidePopover(); } catch (_) { /* it was shut */ }
    for (const b of open()) b.click();
    window.scrollTo(0, 0);
    return open().length > 0;
  }, MENUS);
  if (stays) await page.keyboard.press('Escape');
}

/** How each of these pills on the page is drawn, as the browser works it out: the height of its colour, how far each corner
 *  reaches across and down, and the whole box a finger may press. A clear border is room, not colour. A switch: on and off. */
export const pills = (page: Page, of: string) => page.locator(`${of}:visible`).evaluateAll((list) => list.flatMap((el) => {
  const was = el.getAttribute('aria-checked'), px = (v: string) => parseFloat(v) || 0;
  const seen = (was === null ? [''] : ['true', 'false']).map((on) => {
    if (on) el.setAttribute('aria-checked', on);
    const s = getComputedStyle(el), box = el.getBoundingClientRect(), clear = s.backgroundClip === 'padding-box';
    const [rx, ry = rx] = s.borderTopLeftRadius.split(' ').map(px);   // one number when both are the same
    const fit = Math.min(1, box.width / (2 * rx), box.height / (2 * ry));   // corners too big for the box are made smaller together
    const side = clear ? px(s.borderLeftWidth) : 0, top = clear ? px(s.borderTopWidth) : 0;
    return { name: `${el.getAttribute('aria-label') || el.id || el.textContent}${on && (on === 'true' ? ' on' : ' off')}`, high: box.height - 2 * top, across: rx * fit - side, down: ry * fit - top, room: Math.min(box.width, box.height) };
  });
  if (was !== null) el.setAttribute('aria-checked', was);
  return seen;
}));

// ── made-up data with the longest names people really have ──
const LONG = 'Whitcombe & Featherstonehaugh Landscape Architecture and Garden Design';
const NAMES = /^(name|business_name|client_name|client|customer|person|person_name|company|business|title|project|project_name|subject|for_name|deal|deal_title|from_name|collection|site_name|contact_name|job_title|city|headline|question|context)$/;
/** The same made-up answer with every name, email and web address in it as long as a real one gets. */
export function longNames<T>(v: T, key = ''): T {
  if (typeof v === 'function') return ((sent: unknown) => longNames((v as unknown as (s: unknown) => unknown)(sent))) as unknown as T;
  if (Array.isArray(v)) return v.map((x) => longNames(x, key)) as unknown as T;
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, longNames(x, k)])) as T;
  if (typeof v !== 'string' || !v) return v;
  if (/(^|_)email$/.test(key) && v.includes('@')) return v.replace('@', '.featherstonehaugh-whitcombe@whitcombe-and-featherstonehaugh.') as unknown as T;
  if (/^(domain|address|url|site_url)$/.test(key) && /^(https:\/\/)?[\w-]+(\.[\w-]+)*\.(example|com)$/.test(v)) return v.replace(/^(https:\/\/)?/, '$1whitcombe-and-featherstonehaugh-landscape-architecture-') as unknown as T;
  return (NAMES.test(key) ? `${v} ${LONG}` : v) as T;
}
