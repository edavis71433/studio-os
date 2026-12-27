import { expect, Frame, Page, Route } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { installApp } from './app';
import { API as EDITOR } from './editor';
import { injectPreviewBadge, signPreviewImages } from '../../../supabase/functions/presence/lib/preview_env';
import { pageInOne, linksInside, onlyItsOwnScripts, type PageUse } from '../../../supabase/functions/presence/lib/page_in_one';

// ── A website's draft, opened in each place that shows one, for the specs that press it (draft-looks-879,
//    draft-presses-918): the app's Preview, a private link and the client portal, with the app's real security
//    header on, at a phone's width and a computer's ──

const HEADER = (readFileSync('_headers', 'utf8').match(/^\/\*\n(?:\s+.*\n)*?\s+Content-Security-Policy:\s*(.+)$/m) || [])[1] || '';
/** The app's pages, with the header the live app sends with them. */
export async function withTheAppsHeader(page: Page, baseURL: string | undefined) {
  expect(HEADER).toContain('script-src');
  const origin = new URL(baseURL!).origin;
  await page.route((u) => u.origin === origin, async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    const res = await route.fetch();
    await route.fulfill({ response: res, headers: { ...res.headers(), 'content-security-policy': HEADER, 'x-frame-options': 'DENY' } });
  });
}

// ── the draft: a menu with a list in it, a jump down the page, a gallery whose photos open and a slideshow; a form,
//    a sign-up, a file and the search box; a form in a box of its own; and links to a part of another page ──
// Three pages and the two files they name, drawn by the site's own renderer and kept by
// tests/presence/draft_scripts_879_test.mjs (G), which fails when they are no longer what it draws, and says how to
// write them again.
const KEPT = ['index.html', 'our-work/index.html', 'contact/index.html', 'assets/site-879.css', 'assets/site-879.js'];
let FILES: Record<string, string> | null = null;
const files = () => (FILES ||= Object.fromEntries(KEPT.map((name) => [name, readFileSync('tests/e2e/fixtures/draft-looks-879/' + name, 'utf8')])));
const fileOf = (page: string) => page.replace(/^\/|\/$/g, '').replace(/(.)$/, '$1/') + 'index.html';
/** One page of the draft, as the server hands it over for that use (routes/preview.ts, routes/preview_env.ts): `nav` is
 *  what a link to another page starts with there, and `live` a site that has been published. `signed`: the addresses
 *  that open for a few minutes, which the server puts in the place of the draft's own photos and files. */
export function drawn(use: PageUse, page = '/', nav = '', live = false, signed: Record<string, string> = {}) {
  const html = pageInOne(signPreviewImages(files()[fileOf(page)], signed).replaceAll('https://preview.invalid', ''), files(), use, live);
  return injectPreviewBadge(nav ? linksInside(html, nav, page) : html, 'Marlow');
}
export const asHtml = (r: Route, body: string) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', headers: { 'access-control-allow-origin': '*' }, body });
export const asJson = (r: Route, data: unknown, status = 200) => r.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(status < 400 ? { data } : data) });

export const PHONE = 390, COMPUTER = 1280, WIDTHS = [PHONE, COMPUTER];
export const at = (page: Page, width: number) => page.setViewportSize({ width, height: 800 });
export const frameOf = async (page: Page, sel: string): Promise<Frame> => {
  await expect(page.frameLocator(sel).locator('header.site')).toBeVisible();
  return (await (await page.locator(sel).elementHandle())!.contentFrame())!;
};

/** The website editor on an address, answering each ask for a page with that page. Returns what was asked for.
 *  `ready`: how far the page has come when this goes on (a test that holds one of its files can't wait for them all). */
export async function editor(page: Page, address: string, over: Record<string, unknown> = {}, signed: Record<string, string> = {}, live = false, ready: 'load' | 'domcontentloaded' = 'load') {
  const asked: string[] = [];
  await installApp(page, { api: { ...EDITOR, '/settings': { data: { blocks: [], pages: [{ slug: 'our-work', title: 'Our work', blocks: [] }], section_meta: { blocks: [], pages: {} } } }, '/redirects': { data: [] }, ...over } as never });
  await page.route('**/functions/v1/presence/preview**', (r) => {
    const q = new URL(r.request().url()).searchParams, p = q.get('page') || '/';
    asked.push([...q].filter(([k]) => k !== 'page').map(([k, v]) => `${k}=${v}`).join('&') + ' ' + q.get('page'));
    return asHtml(r, drawn('frame', KEPT.includes(fileOf(p)) ? p : '/', '', live, signed));
  });
  await page.goto(address, { waitUntil: ready });
  return asked;
}

/** A private link, the timed kind or the lasting one ("s=…" or "t=…"), each page drawn as it is asked for. Returns the pages asked for. */
export async function privateLink(page: Page, baseURL: string | undefined, door: string, live = false, signed: Record<string, string> = {}) {
  const asked: string[] = [], nav = `${new URL(baseURL!).origin}/draft.html?${door}&page=`;
  await page.unroute('**/functions/v1/presence/p/**');
  await page.route('**/functions/v1/presence/p/**', (r) => {
    const req = r.request(), lasting = req.method() === 'POST', p = String((lasting ? req.postDataJSON() : Object.fromEntries(new URL(req.url()).searchParams)).page || '/');
    asked.push(p);
    return lasting ? asJson(r, { html: drawn('page', p, nav, live, signed) }) : asHtml(r, drawn('page', p, nav, live, signed));
  });
  await page.goto('/draft.html?' + door);
  await expect(page.locator('header.site')).toBeVisible();
  return asked;
}

const PID = '11111111-1111-4111-8111-111111111111', AW = 'a0a0a0a0-0000-4000-8000-000000000001';
export interface PortalDraft { pages?: Array<{ slug: string; title: string }>; also?: string; drawAs?: Record<string, string> }
/** The client portal with a website draft waiting for an answer, opened full screen. `pages` are the ones it lists,
 *  `also` goes into every page, and `drawAs` says which kept page stands in for one that isn't; a page in none of them
 *  isn't in the draft. Returns the pages asked for. */
export async function portalDraft(page: Page, { pages = [{ slug: '', title: 'Home' }, { slug: 'our-work', title: 'Our work' }], also = '', drawAs = {} }: PortalDraft = {}) {
  const asked: string[] = [];
  await installApp(page, { api: {
    '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ['website', 'client_portal'], is_agency: false, is_operator: false, sees_full_workspace: true, is_client_portal: false, is_managed_client: true, capabilities: ['view_all'], landing: '/client.html', attention_count: 0, nav: [], studio: { name: 'Marlow & Co', logo_url: null, accent: '#8c3b2e', is_default: false }, client_first_name: 'Maria' } },
    '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null } },
    '/client/notifications': { data: [], unread_count: 0 }, '/client/projects': { data: [{ id: PID, name: 'Website build', status: 'active' }] },
    [`/client/projects/${PID}`]: { data: { project: { id: PID, name: 'Website build', status: 'active' }, milestones: [], tasks: [], events: [], deliverables: [], surveys: [], progress: { total: 10, done: 2, pct: 20 },
      approvals: [{ id: AW, subject_type: 'website', subject_id: 'e0e0e0e0-0000-4000-8000-000000000000', title: 'Your website draft', summary: 'Does this feel right?', content_hash: 'hw1', status: 'pending' }] } },
    [`/client/projects/${PID}/report`]: { data: { summary: null } }, [`/client/projects/${PID}/messages`]: { data: [] }, '/client/support': { data: [] }, '/client/billing': { data: { invoices: [] } },
  } as never });
  await page.route(`**/functions/v1/presence/client/approvals/${AW}/draft*`, async (r) => {
    const slug = new URL(r.request().url()).searchParams.get('page') || '', kept = drawAs[slug] ?? slug; asked.push(slug);
    if (!KEPT.includes(fileOf(kept))) return asJson(r, { error: 'not_found', message: 'That page isn’t in this draft.' }, 404);
    const html = drawn('sealed', `/${kept}/`.replace('//', '/'), '#dds-draft-page=').replace(/<main[^>]*>/, (m) => m + also);
    return asJson(r, { approval: { id: AW, status: 'pending' }, page: slug, pages, sections: [], notes: [], html: await onlyItsOwnScripts(html, files()) });
  });
  await page.goto('/client.html');
  await page.getByRole('button', { name: 'Open — Your website draft' }).click();
  await page.getByRole('button', { name: 'Full screen ↗' }).click();
  return asked;
}
