import { test, expect, Page } from '@playwright/test';
import { installApp, ALL_FEATURES, STUDIO_NAV } from './helpers/app';

// List item 99 (Nov 8 2026): Slate keeps its own dark colours over the colour tokens, as the
// Styles panel says; Developer Mode let a developer set them with no word that they do nothing.
const files = (slug: string) => ({ data: { files: [{ path: 'theme/tokens.json', kind: 'theme', editable: true }], template: { slug, version: '1.0.0' } } });
const CUSTOMIZATION = { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: ['accent', 'ink', 'font_body'] } };

test.describe('Developer Mode and templates that keep their own colours (item 99)', () => {
  test('on Slate, the colour tokens say they don’t change the site', async ({ page }) => {
    await installApp(page, { api: { '/dev/files': files('slate'), '/dev/customization': CUSTOMIZATION } });
    await page.goto('/developer.html');
    await expect(page.locator('[data-tok="accent"]')).toBeVisible();
    await expect(page.locator('#fixedColors')).toHaveText('Slate keeps its own dark colors, so the color tokens here don’t change your site. Fonts, text size, corners and spacing still do.');
  });

  test('on any other template, no such note', async ({ page }) => {
    await installApp(page, { api: { '/dev/files': files('meadow'), '/dev/customization': CUSTOMIZATION } });
    await page.goto('/developer.html');
    await expect(page.locator('[data-tok="accent"]')).toBeVisible();
    await expect(page.locator('#fixedColors')).toHaveCount(0);
  });
});

// Builder item 1005 (live checks, Dec 22 and 27 2026): with a client's site open the page read the studio's own website and
// saved to it, under a menu that said "Viewing client". Nothing on it said whose website it was.
test.describe('Developer tools work on the site that is open, and say whose it is (item 1005)', () => {
  const CLIENT = 'cccccccc-3333-4333-8333-cccccccccccc';
  const CTX = { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'configure', 'use_developer_mode', 'view_all'], landing: '/agency.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null, businesses: [], business: null };
  const LONG = 'templates/restaurant-classic/1.0.0/render-the-whole-page.ts';
  const FILES = { data: { files: [{ path: 'theme/tokens.json', kind: 'theme', editable: true }, { path: 'styles/custom.css', kind: 'css', editable: true }, { path: 'blocks/custom.html', kind: 'html', editable: true }, { path: LONG, kind: 'template', editable: false }], template: { slug: 'meadow', version: '1.0.0' } } };
  async function open(page: Page, client: string) {
    const asked: Array<{ method: string; path: string; scope: string }> = [];
    page.on('request', (r) => { const at = /\/functions\/v1\/presence(\/(?:dev|preview)[^?]*)/.exec(r.url()); if (at) asked.push({ method: r.method(), path: at[1], scope: r.headers()['x-dds-scope-site'] || '' }); });
    await installApp(page, { api: { '/portal/context': { data: { ...CTX, scope: client ? { site_id: client, name: 'Marlow’s Kitchen' } : null } }, '/dev/files': FILES, '/dev/customization': CUSTOMIZATION } });
    await page.goto('/developer.html' + (client ? `?client=${client}` : ''));
    await expect(page.locator('[data-tok="accent"]')).toBeVisible();
    return asked;
  }

  test('with a client’s site open: it is named, read and saved, and every door keeps the client', async ({ page }) => {
    const asked = await open(page, CLIENT);
    await expect(page.locator('#pagehead')).toHaveText('Developer tools — Marlow’s Kitchen');
    await expect(page.locator('#whoseLine')).toHaveText('Marlow’s Kitchen’s website: its colors and type, its own styles and a block of its own HTML. Changes save as you go.');
    await page.getByRole('button', { name: 'blocks/custom.html' }).click();
    await page.locator('#html').fill('<p>Open on Sundays</p>');
    await page.locator('#html').blur();
    await expect.poll(() => asked.filter((a) => a.method === 'PUT').length).toBe(1);
    await page.locator('#realpv').click();
    await expect.poll(() => asked.some((a) => a.path === '/preview')).toBe(true);
    expect(asked.filter((a) => a.scope !== CLIENT)).toEqual([]);
    await expect(page.locator('.dds-ph-trail a')).toHaveAttribute('href', `/settings.html?client=${CLIENT}`);
  });

  test('with no client open: the studio’s own website, and it says so', async ({ page }) => {
    const asked = await open(page, '');
    await expect(page.locator('#whoseLine')).toHaveText(/^Your studio’s own website: .* For a client’s, open their website, then Look, Custom CSS\./);
    await expect(page.locator('#pagehead')).toHaveText('Developer tools');
    expect(asked.filter((a) => a.scope)).toEqual([]);
  });

  test('a template’s long file names stay inside their card, “read-only” whole @layout', async ({ page }) => {
    await open(page, '');
    const out = await page.locator('.files').evaluate((card) => { const edge = card.getBoundingClientRect().right; return [...card.querySelectorAll('.file, .file span')].filter((e) => e.getBoundingClientRect().right > edge + .5 || (e as HTMLElement).scrollWidth > (e as HTMLElement).clientWidth + 1 && getComputedStyle(e).display !== 'inline').map((e) => e.textContent); });
    expect(out).toEqual([]);
    await expect(page.locator('.file .lock')).toHaveText('read-only');
  });
});
