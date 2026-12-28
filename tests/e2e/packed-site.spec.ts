import { test, expect, Page, Route } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { installApp, settled } from './helpers/app';
import { APP_PAGES } from './helpers/app-pages';
import { editHome, homeLine, lastPut, mountPages, undo } from './helpers/editor';

// ── Builder item 142: the site as Netlify publishes it, packed and fingerprinted, still works ──
// Every other spec runs the repo's own readable files. What ships is scripts/build-public.sh's
// copy: packed by scripts/pack-public.mjs, the app's scripts and styles at /v/<fingerprint>/.
// This builds that copy and serves it in place of the repo's files, so a packing or pointing
// mistake shows here, on every device's own browser engine, and not on the live app.
const ROOT = join(__dirname, '..', '..');
let OUT = '';
test.beforeAll(() => {
  OUT = mkdtempSync(join(tmpdir(), 'packed-site-'));
  execFileSync('bash', ['scripts/build-public.sh'], { cwd: ROOT, env: { ...process.env, BUILD_OUT: OUT }, stdio: 'pipe' });
});
test.afterAll(() => { if (OUT) rmSync(OUT, { recursive: true, force: true }); });

/** Answer the test server's addresses from the built copy, as the app host would. */
async function servePacked(page: Page, baseURL: string | undefined) {
  const origin = new URL(baseURL || 'http://127.0.0.1').origin;
  const asked: string[] = [];
  await page.route((url) => url.origin === origin, (route: Route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname);
    asked.push(path);
    const tries = path === '/' ? ['index.html'] : [path.slice(1), path.slice(1) + '.html'];
    for (const t of tries) {
      const f = join(OUT, t);
      if (f.startsWith(OUT) && existsSync(f) && statSync(f).isFile()) return route.fulfill({ path: f });
    }
    return route.fulfill({ status: 404, contentType: 'text/plain', body: 'not in the build' });
  });
  return asked;
}

test.describe('the packed site (item 142)', () => {
  test('the build packs the code and points the app pages at fingerprinted copies', async () => {
    const page = readFileSync(join(OUT, 'presence.html'), 'utf8');
    const shell = page.match(/src="(\/v\/[0-9a-f]{12}\/shell\.js)"/);
    expect(shell, 'the editor loads a fingerprinted shell.js').not.toBeNull();
    expect(page).toMatch(/href="\/v\/[0-9a-f]{12}\/shell\.css"/);
    expect(page, 'and no plain one').not.toMatch(/["']\/shell\.js["']/);
    // the copy is the packed file, and smaller than the readable one
    const packed = readFileSync(join(OUT, shell![1]), 'utf8');
    expect(packed.length).toBeLessThan(readFileSync(join(ROOT, 'shell.js'), 'utf8').length * 0.7);
    // the tools host's pages keep the plain names that host serves (list item 139)
    expect(readFileSync(join(OUT, 'site-review.html'), 'utf8')).toMatch(/src="\/site-review\.js\?v=\d+"/);
    // the editor's styles are written into its page (data-inline), so it draws without a second request
    expect((page.match(/<style>([\s\S]*?)<\/style>/) || ['', ''])[1].length, 'presence.css written in').toBeGreaterThan(100_000);
    expect(page, 'no request for presence.css').not.toMatch(/presence\.css/);
    // builder item 407: the brand fonts preloaded and their style sheet fingerprinted, on every page that links it
    const brand = page.match(/href="(\/v\/[0-9a-f]{12}\/brand\.css)"/);
    expect(brand, 'the editor links a fingerprinted brand.css').not.toBeNull();
    expect(existsSync(join(OUT, brand![1])), 'and the copy exists').toBe(true);
    expect(page, 'no plain brand.css').not.toMatch(/["']\/fonts\/brand\.css["']/);
    const preloads = page.match(/<link rel="preload" href="\/fonts\/[\w-]+\.woff2" as="font" type="font\/woff2" crossorigin>/g) || [];
    expect(preloads.length, 'two font preloads').toBe(2);
    expect(page.indexOf('rel="preload"'), 'the preloads come before the sheet').toBeLessThan(page.indexOf(brand![1]));
    for (const f of ['sites.html', 'studio.html', 'portal.html', 'client.html', 'index.html']) {
      const html = readFileSync(join(OUT, f), 'utf8');
      expect((html.match(/rel="preload" href="\/fonts\//g) || []).length, `${f} preloads the two fonts`).toBe(2);
      expect(html, `${f} links the fingerprinted sheet`).toMatch(/href="\/v\/[0-9a-f]{12}\/brand\.css"/);
    }
    // the tools host's pages keep the plain sheet (that host serves only the files _redirects lists)
    expect(readFileSync(join(OUT, 'site-review.html'), 'utf8')).toContain('href="/fonts/brand.css"');
    // builder item 412: the legal pages name their files from the root, so they are packed and pointed too
    for (const f of ['accessibility.html', 'ai-disclaimer.html']) {
      const html = readFileSync(join(OUT, f), 'utf8');
      expect(html, `${f} points at the fingerprinted styles and scripts`).toMatch(/href="\/v\/[0-9a-f]{12}\/styles\.css"/);
      expect(html, `${f}: nav.js fingerprinted`).toMatch(/src="\/v\/[0-9a-f]{12}\/nav\.js"/);
    }
    // builder item 349: privacy and terms wear the one public frame (the studio's band), packed and pointed the same way
    for (const f of ['privacy.html', 'terms.html']) {
      const html = readFileSync(join(OUT, f), 'utf8');
      expect(html, `${f} points at the fingerprinted frame styles`).toMatch(/href="\/v\/[0-9a-f]{12}\/public-frame\.css"/);
      expect(html, `${f}: public-frame.js fingerprinted`).toMatch(/src="\/v\/[0-9a-f]{12}\/public-frame\.js"/);
      expect(html, `${f}: no plain frame files`).not.toMatch(/["']\/public-frame\.(css|js)["']/);
    }
  });

  // The editor's core loads the rest of the editor later, by addresses it holds itself. A part whose address the packer
  // doesn't see would stay plain, and one that isn't copied would answer "not found" at the first press for it.
  test('every part the editor loads later is in the build, at the fingerprinted address the core names', async () => {
    const at = readFileSync(join(OUT, 'presence.html'), 'utf8').match(/src="(\/v\/[0-9a-f]{12}\/presence-core\.js)"/);
    expect(at, 'the editor loads a fingerprinted core').not.toBeNull();
    const core = readFileSync(join(OUT, at![1]), 'utf8'), named = [...core.matchAll(/["'`](\/[\w./?=-]*presence-[\w-]+\.js[\w.?=-]*)["'`]/g)].map((m) => m[1]);
    const parts = readdirSync(ROOT).filter((f) => /^presence-[\w-]+\.js$/.test(f) && f !== 'presence-core.js');
    expect(parts).toContain('presence-rank.js');
    expect(parts, 'a name with a second hyphen is seen too').toContain('presence-search-setup.js');
    expect(named.map((a) => a.replace(/^.*\//, '').replace(/\?.*/, '')).sort(), 'the core names each of them once').toEqual(parts.sort());
    for (const a of named) {
      expect(a).toMatch(/^\/v\/[0-9a-f]{12}\/presence-[\w-]+\.js$/);
      expect(existsSync(join(OUT, a)), `${a} is there`).toBe(true);
    }
  });

  // Builder item 461: the tools host serves only what _redirects lists for it (list item 139), and a
  // page there may load only from that host (its content rule is 'self'). Privacy and the AI
  // disclaimer are packed, so they name their files by fingerprint; when those forwarded to the app
  // host both pages showed as bare text. Every file each page the tools host serves names in the
  // build, and every font or picture those style sheets name, must be one the tools host serves.
  test('every file the tools host\'s pages load in the build is served by the tools host (item 461)', () => {
    const TOOLS = 'https://tools.davisdigitalstudio.com';
    const rules = readFileSync(join(OUT, '_redirects'), 'utf8').split('\n').map((l) => l.replace(/#.*$/, '').trim()).filter(Boolean)
      .map((l) => l.split(/\s+/)).filter(([from]) => from.startsWith(TOOLS + '/'));
    const last = rules.findIndex(([from]) => from === `${TOOLS}/*`);
    expect(last, 'the tools host ends with its catch-all forward').toBeGreaterThan(0);
    const before = rules.slice(0, last).filter(([, , code]) => code === '200!');
    const serves = (path: string) => before.some(([from, to]) => (from.endsWith('/*') ? to.endsWith(':splat') && path.startsWith(from.slice(TOOLS.length, -1)) : from === TOOLS + path));
    const pages = before.filter(([, to]) => to.endsWith('.html')).map(([, to]) => to.slice(1));
    expect(pages).toEqual(expect.arrayContaining(['site-review.html', 'ai-visibility.html', 'report.html', 'privacy.html', 'ai-disclaimer.html']));
    for (const f of pages) {
      const html = readFileSync(join(OUT, f), 'utf8');
      const files = [...new Set([...html.matchAll(/(?:src|href)="(\/[a-z0-9][^"#?:]*\.(?:js|css|woff2|png|webp|jpe?g|svg|ico))(?:\?[^"]*)?"/gi)].map((m) => m[1]))];
      expect(files.length, `${f} loads files`).toBeGreaterThan(2);
      for (const file of files) {
        expect(serves(file), `${f} loads ${file}: the tools host must serve it`).toBe(true);
        expect(existsSync(join(OUT, file.slice(1))), `${f} loads ${file}: it is in the build`).toBe(true);
        if (!file.endsWith('.css')) continue;
        for (const m of readFileSync(join(OUT, file.slice(1)), 'utf8').matchAll(/url\(\s*['"]?(\/[^)'"]+)['"]?\s*\)/g)) {
          expect(serves(m[1]), `${f}: ${file} names ${m[1]}, which the tools host must serve`).toBe(true);
        }
      }
    }
  });

  for (const name of APP_PAGES()) {
    test(`${name} runs from the packed copy`, async ({ page, baseURL }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await installApp(page);
      const asked = await servePacked(page, baseURL);
      await page.goto('/' + name);
      await page.waitForLoadState('load');
      await settled(page);
      expect(errors).toEqual([]);
      expect(asked.some((p) => /^\/v\/[0-9a-f]{12}\/shell\.js$/.test(p)), 'the fingerprinted shell.js was loaded').toBe(true);
      expect(asked.filter((p) => /^\/(shell\.(js|css)|fresh-code\.js)$/.test(p)), 'no plain shared file was asked for').toEqual([]);
    });
  }

  test('the packed editor edits, saves and undoes', async ({ page, baseURL }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await servePacked(page, baseURL);   // first, so the editor's own answers (registered after) win
    const { frame, puts } = await mountPages(page);
    await editHome(page, frame, 'Packed and working');
    await expect.poll(() => puts.length, { timeout: 6000 }).toBe(1);
    expect(lastPut(puts).blocks?.[0].subtitle).toBe('Packed and working');
    await undo(page);
    await expect.poll(() => puts.length, { timeout: 6000 }).toBe(2);
    expect(lastPut(puts).blocks?.[0].subtitle).toBe('A quiet sub line');
    await expect(homeLine(frame)).toHaveText('A quiet sub line');
    expect(errors).toEqual([]);
  });

  // Builder item 1048: a script another script fetches later is packed and pointed at like the rest, and so is the one it
  // fetches in turn. A page left open since before a release names a copy the host no longer has: then the sheet is
  // asked for by its plain name, which every build holds, and the same press opens it.
  test('the import sheet opens from its packed copy, and by its plain name once that copy is gone', async ({ page, baseURL }) => {
    const asked = await servePacked(page, baseURL);   // first, so the made-up sign-in and answers (registered after) win
    await installApp(page, { api: { '/studio/customers': { data: [] } } });
    const came = (name: string) => asked.filter((p) => p.endsWith('/' + name));
    const open = async () => { await page.getByRole('button', { name: 'Import', exact: true }).click(); await expect(page.locator('#csvZone input[type=file]')).toBeVisible(); };
    await page.goto('/customers.html');
    await open();
    expect(came('import-sheet.js')).toEqual([expect.stringMatching(/^\/v\/[0-9a-f]{12}\/import-sheet\.js$/)]);
    await page.locator('#csvZone input[type=file]').setInputFiles({ name: 'people.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('PK\u0003\u0004 and nothing more') });
    await expect.poll(() => came('excel-reader.js')).toEqual([expect.stringMatching(/^\/v\/[0-9a-f]{12}\/excel-reader\.js$/)]);

    await page.route(/\/v\/[0-9a-f]{12}\/import-sheet\.js$/, (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '<h1>Not found</h1>' }));
    await page.reload();
    await open();
    expect(came('import-sheet.js').slice(1)).toEqual(['/import-sheet.js']);
  });
});
