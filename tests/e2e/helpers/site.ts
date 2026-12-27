import type { Page } from '@playwright/test';
import { build } from 'esbuild';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

// ── A client's whole site, drawn here by the server's own renderer (builder item 968) ──
// The kept copies (tests/presence/golden) are one page a design, with the design's own fonts. A check that needs every opening
// and every look draws the site itself: the renderer is bundled as it stands today and run in the test's own process.
const ROOT = join(__dirname, '..', '..', '..'), RENDER = 'supabase/functions/presence/lib/render.ts';
export const SITE = 'https://example-site.example';
type Snapshot = { template_slug: string; content: { identity: Record<string, unknown>; settings?: Record<string, unknown> }; dev_customization?: { theme_tokens?: Record<string, string> } };
let drawer: Promise<(snapshot: Snapshot, site: { baseUrl: string; siteId: string }) => Promise<Record<string, string | Uint8Array>>> | undefined;

/** Every file of a site, by its path, as a publish writes it. */
export async function drawSite(snapshot: Snapshot): Promise<Record<string, string | Uint8Array>> {
  drawer ??= build({ entryPoints: [join(ROOT, RENDER)], bundle: true, write: false, platform: 'node', format: 'cjs', logLevel: 'silent' }).then((made) => {
    const bundle = { exports: {} as any }, env = { env: { get: (name: string) => (name === 'PRESENCE_PUBLIC_URL' ? SITE : undefined) } };   // the one thing of the server's it asks for
    new Function('module', 'exports', 'require', 'Deno', made.outputFiles[0].text)(bundle, bundle.exports, createRequire(__filename), env);
    return bundle.exports.renderSnapshot;
  });
  return (await drawer)(snapshot, { baseUrl: SITE, siteId: '11111111-1111-4111-8111-111111111111' });
}
/** A design's sample business, as committed: change it freely, it is a copy. */
export const sampleSite = (design: string): Snapshot => JSON.parse(readFileSync(join(ROOT, 'supabase/functions/presence/templates', design, '1.0.0/fixture.json'), 'utf8'));

const PHOTO = '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1067"><rect width="1600" height="1067" fill="#8a9"/></svg>';
/** Opens a drawn site's pages at its address, with the library's fonts and a plain photo wherever one stands. `files` says which site, each time. */
export async function serveSite(page: Page, files: () => Record<string, string | Uint8Array>): Promise<void> {
  await page.route(`${SITE}/**`, (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname), name = path.split('/').pop() || '';
    if (/\.(?:webp|png|jpe?g|avif|svg)$/.test(name)) return route.fulfill({ contentType: 'image/svg+xml', body: PHOTO });
    if (name.endsWith('.woff2')) { const font = join(ROOT, 'fonts', 'library', name); return existsSync(font) ? route.fulfill({ contentType: 'font/woff2', body: readFileSync(font) }) : route.fulfill({ status: 404, body: '' }); }
    const file = files()[(path.endsWith('/') ? `${path}index.html` : path).slice(1)];
    if (file === undefined) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ contentType: name.endsWith('.css') ? 'text/css' : name.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8', body: typeof file === 'string' ? file : Buffer.from(file) });
  });
}
