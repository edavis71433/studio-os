// ── The ring round the keyboard's place, on a site in colours of its own (builder item 981) ──
// Every design draws the ring in --dds-ring: its accent on the page, and whatever stands on another colour names its
// own (an accent section, the announcement, the top strip, the footer). They show at 3 to 1 or better in each
// design's own colours and under every palette, look and brand colour. A studio can type any colour on the
// developer page, though, and a pale accent hid the ring on the page and on its own sections. This reads the
// site's colours as its pages draw them and, only where a ring would be under 3 to 1, names one that shows: the
// words' colour on the page, white or near-black on a band. lib/render.ts loads it for a site with colours of its own.
import { contrast, resolve, siteVars } from './site_buttons.ts';
import { lookStyle } from './site_looks.ts';
type FileMap = Record<string, string | Uint8Array>;

const WHITE = '#ffffff', NEAR_BLACK = '#1a1622';
/** The rules that name a ring that shows, or '' when every one does already. `css` is the site's stylesheet and
 *  its look's rules, in the order a page has them. Pure. */
export function ringStyle(css: string, tokens: Record<string, string>): string {
  const { rules, vars } = siteVars(css, tokens);
  const colour = (v: string | undefined) => (v ? resolve(v, vars) : null);
  // what a part of the page last says of a property, by its own selector
  const said = (sel: string, prop: RegExp) => colour(rules.reduce((v: string | undefined, r) =>
    (r.sels.some((s) => s.replace(/^:root /, '') === sel) ? prop.exec(r.decl)?.[1] : undefined) ?? v, undefined));
  let out = '';
  /** The ring on these grounds: the one it has where that shows, else the first of the others that does. */
  const on = (sel: string, ring: string | null, grounds: Array<string | null>, others: Array<string | null>): string | null => {
    const shows = (c: string | null): c is string => !!c && grounds.every((g) => !g || contrast(c, g) >= 3);
    const other = ring && !shows(ring) ? others.find(shows) : null;
    if (other) out += `${sel}{--dds-ring:${other}}`;
    return other || ring;
  };
  const any = [colour(vars.ink), WHITE, NEAR_BLACK];
  const page = on(':root', colour(vars['dds-ring']), [colour('var(--paper,var(--cream,var(--bg)))'), colour(vars.card), colour(vars.wash)], any);
  on(':root .block.block--bg-accent,:root .op-type:not(.op-page)', WHITE, [colour('var(--accent-band,var(--accent-dark,var(--accent)))')], any);
  for (const sel of ['.annbar', '.strip', 'footer.site']) on(`:root ${sel}`, said(sel, /(?:^|;)--dds-ring:([^;]+)/) || page, [said(sel, /(?:^|;)background(?:-color)?:([^;]+)/)], any);
  return out;
}

/** Every page of a site, with that style in its head when it needs one; the same files when it doesn't. Pure. */
export function applyRing(fileMap: FileMap, tokens: Record<string, string>, template: string): FileMap {
  const css = Object.entries(fileMap).find(([k, v]) => /^assets\/.*\.css$/.test(k) && typeof v === 'string')?.[1];
  const rules = css ? ringStyle(css + lookStyle(tokens, { template }).replace(/<\/?style[^>]*>/g, ''), tokens) : '';
  if (!rules) return fileMap;
  return Object.fromEntries(Object.entries(fileMap).map(([path, html]) =>
    [path, typeof html === 'string' && path.endsWith('.html') ? html.replace('</head>', () => `<style id="dds-ring">${rules}</style></head>`) : html]));
}
