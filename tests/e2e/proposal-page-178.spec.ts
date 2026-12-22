import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { PAGE, PAGE_PROPOSAL, PAGE_ID } from './helpers/proposal-page-fixture';
import { pinClock } from './helpers/clock';

// Sales item 178 (Nov 29 2026 review): the client's proposal as a page, direction A with C's
// live total (Figma page 471:2). The page is PUBLIC (sign.html, the deal's one link), so only
// the presence function is mocked: GET /sales/p/<token> and the decide POST. Fake data only.

const TOKEN = 'Zmxvdw.abc123';
type Flow = Record<string, unknown>;
const flow = (over: Flow = {}) => ({ data: {
  kind: 'flow', brand: { name: 'Brightline Studio', accent: '#22306B' }, deal: { id: 'd-1', title: 'Corner Café website' },
  proposal: PAGE_PROPOSAL, proposal_pending: false, contract: null, contract_pending: false, contract_withdrawn: false, deposit: null,
  ask: { email: 's***@example.com', needs_email: false }, client: { name: 'Sam Lee', business: 'Corner Café' }, ...over,
} });

async function serve(page: Page, view: () => unknown, decide?: (body: Record<string, unknown>) => { status: number; body: unknown }) {
  const posts: Array<Record<string, unknown>> = [];
  await page.route('**/functions/v1/presence/**', (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
    const reply = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (route.request().method() === 'GET') return reply(200, view());
    const body = route.request().postDataJSON() as Record<string, unknown>;
    posts.push({ path, ...body });
    if (path === `/sales/proposals/${PAGE_ID}/decide` && decide) { const d = decide(body); return reply(d.status, d.body); }
    return reply(501, { error: 'unplanned', message: 'not planned' });
  });
  return posts;
}
const card = (page: Page) => page.locator('.pp-project');

test.describe('A proposal that is a page (sales item 178)', () => {
  test('cover, words, packages and add-ons, with the total following their choices', async ({ page }) => {
    await serve(page, () => flow());
    await page.goto(`/sign.html?t=${TOKEN}`);
    await expect(page.locator('.pp-title')).toHaveText('A new website for Corner Café');
    await expect(page.locator('.pp-eyebrow')).toHaveText('A proposal for Corner Café');
    await expect(page.locator('.pp-quote')).toContainText('hard to use on a phone');
    await expect(page.locator('.pp-glance')).toContainText('From $2,400');
    await expect(page.locator('.pp-track li')).toHaveCount(4);
    await expect(page.locator('input[name="pp-pkg"]')).toHaveCount(3);
    await expect(page.locator('input[name="pp-pkg"][value="p2"]')).toBeChecked();
    await expect(card(page).locator('[data-pp-total]')).toHaveText('$3,900');
    await expect(card(page)).toContainText('Part 1 of 2, $1,950, when you sign the agreement');
    // tick an add-on: the card, the top bar and the parts all follow
    await page.locator('label.pp-add:has(input[value="a1"])').click();
    await expect(card(page).locator('[data-pp-total]')).toHaveText('$4,800');
    await expect(card(page)).toContainText('Online ordering for pickup');
    await expect(card(page)).toContainText('Part 1 of 2, $2,400');
    await expect(page.locator('[data-pp-parts] .pa').first()).toHaveText('$2,400');
    await expect(page.locator('#accept')).toContainText('$4,800');
    // a package that already includes it: never charged twice
    await page.locator('label.pp-pkg:has(input[value="p3"])').click();
    await expect(page.locator('.pp-add.inc').first()).toContainText('Included in Signature');
    await expect(card(page).locator('[data-pp-total]')).toHaveText('$5,900');
    await expect(card(page)).not.toContainText('Online ordering for pickup');
  });

  test('Accept sends their typed name and what they chose; then the agreement is on its way', async ({ page }) => {
    let accepted = false;
    const posts = await serve(page, () => accepted
      ? flow({ proposal: { ...PAGE_PROPOSAL, status: 'accepted', line_items: [{ label: 'Growth', qty: 1, unit_cents: 390000 }, { label: 'Logo tidy-up', qty: 1, unit_cents: 45000 }, { __meta__: { schedule: [{ pct: 50, when: 'sign' }, { pct: 50, when: 'done' }] } }] } })
      : flow(), () => { accepted = true; return { status: 200, body: { data: { status: 'accepted' } } }; });
    await page.goto(`/sign.html?t=${TOKEN}`);
    await page.locator('label.pp-add:has(input[value="a3"])').click();
    await page.locator('#accept').click();
    await expect(page.locator('.err[role="alert"]')).toContainText('Type your full name');
    expect(posts).toHaveLength(0);
    await page.locator('#yesName').fill('Sam Lee');
    await page.locator('#accept').click();
    await expect(page.locator('#step-sign')).toContainText('The agreement is on its way');
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ path: `/sales/proposals/${PAGE_ID}/decide`, decision: 'accepted', name: 'Sam Lee', token: TOKEN, choice: { package: 'p2', addons: ['a3'] } });
    // what they accepted folds away below, in the chosen lines
    await expect(page.locator('#step-choose')).toContainText('$4,350');
  });

  test('a refusal from the server keeps the page and says why', async ({ page }) => {
    await serve(page, () => flow(), () => ({ status: 422, body: { error: 'pick_package', message: 'Pick a package first.' } }));
    await page.goto(`/sign.html?t=${TOKEN}`);
    await page.locator('#yesName').fill('Sam Lee');
    await page.locator('#accept').click();
    await expect(page.locator('.err[role="alert"]')).toHaveText('Pick a package first.');
    await expect(page.locator('#accept')).toBeEnabled();
  });

  for (const [state, words] of [
    [{ status: 'declined' }, 'You declined this proposal'],
    [{ status: 'withdrawn' }, 'This proposal is closed. Contact '],   // sales item 294
    [{ expired: true }, 'This proposal has expired'],
  ] as const) {
    test(`a proposal that is ${Object.keys(state)[0] === 'expired' ? 'expired' : (state as { status: string }).status} shows where it stands, with nothing to accept`, async ({ page }) => {
      await serve(page, () => flow({ proposal: { ...PAGE_PROPOSAL, ...state } }));
      await page.goto(`/sign.html?t=${TOKEN}`);
      await expect(card(page)).toContainText(words);
      await expect(page.locator('#accept')).toHaveCount(0);
      await expect(page.locator('input[name="pp-pkg"]').first()).toBeDisabled();
    });
  }

  test('on a phone the total stays at the bottom, and Review goes to the answer', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await serve(page, () => flow());
    await page.goto(`/sign.html?t=${TOKEN}`);
    const bar = page.locator('.pp-bar');
    await expect(bar).toBeVisible();
    await expect(bar.locator('[data-pp-all]')).toHaveText('$3,900');   // sales item 329: the bar says what is paid, monthly too
    await page.locator('label.pp-add:has(input[value="a3"])').scrollIntoViewIfNeeded();
    await page.locator('label.pp-add:has(input[value="a3"])').click();
    await expect(bar.locator('[data-pp-all]')).toHaveText('$4,350');   // sales item 329: the bar says what is paid, monthly too
    await expect(bar).toContainText('Growth and Logo tidy-up');
    await bar.locator('[data-pp-go]').click();
    await expect(page.locator('#yesName')).toBeInViewport();
    const box = await bar.locator('[data-pp-go]').boundingBox();
    expect(box && box.height).toBeGreaterThanOrEqual(44);
  });

  test('the studio’s words are shown as words, never run as code', async ({ page }) => {
    await serve(page, () => flow({ proposal: { ...PAGE_PROPOSAL, page: { ...PAGE, cover: { ...PAGE.cover, title: '<img src=x onerror="window.__x=1">Hello' } } } }));
    await page.goto(`/sign.html?t=${TOKEN}`);
    await expect(page.locator('.pp-title')).toContainText('<img src=x');
    expect(await page.evaluate(() => (window as unknown as { __x?: number }).__x)).toBeUndefined();
  });

  // sales item 371 (Dec 21 live check): a second proposal, an extra to work already agreed, landed the client on the
  // first agreement once accepted, and asked again for the deposit already paid
  // sales item 379: with no email address on file, the thank-you promised one
  test('with no address for them, the thank-you after an extra proposal promises a link, not an email', async ({ page }) => {
    await pinClock(page);
    let withdrawn = false;
    const done = { ...PAGE_PROPOSAL, status: 'accepted', line_items: [{ label: 'Growth', qty: 1, unit_cents: 390000 }] };
    await serve(page, () => flow({ extra: true, proposal: done, ask: { email: '', needs_email: true }, ...(withdrawn ? { contract_withdrawn: true } : {}) }), () => ({ status: 200, body: {} }));
    await page.goto(`/sign.html?t=${TOKEN}`);
    await expect(page.locator('#step-done')).toContainText('they’ll send you the link to sign it when it’s ready');
    await expect(page.locator('#main')).not.toContainText('email');
    withdrawn = true;
    await page.reload();
    await expect(page.locator('#step-sign')).toContainText('They’ll send you the link to the new one when it’s ready');
    await expect(page.locator('#main')).not.toContainText('email');
  });

  test('an extra proposal promises no agreement, and accepting thanks them instead of opening the first one', async ({ page }) => {
    await pinClock(page);
    let accepted = false;
    const acceptedFlow = { ...PAGE_PROPOSAL, status: 'accepted', line_items: [{ label: 'Growth', qty: 1, unit_cents: 390000 }] };
    await serve(page, () => flow({ extra: true, ...(accepted ? { proposal: acceptedFlow } : {}) }), () => { accepted = true; return { status: 200, body: { data: { status: 'accepted' } } }; });
    await page.goto(`/sign.html?t=${TOKEN}`);
    await expect(page.locator('.pp-title')).toHaveText('A new website for Corner Café');
    await expect(page.locator('#main')).toContainText('Your studio will be in touch about what happens next.');
    await expect(page.locator('#main')).not.toContainText('sends the agreement');
    await page.locator('#yesName').fill('Sam Lee');
    await page.locator('#accept').click();
    await expect(page.locator('#step-done')).toContainText('Thank you. It’s accepted');
    await expect(page.locator('#step-sign')).toHaveCount(0);
    await expect(page.locator('.stepbar .steps li')).toHaveCount(1);
  });

  test('an extra already accepted, with a deposit asked for since: the thank-you says it is waiting', async ({ page }) => {
    let emailed = true;
    const done = { ...PAGE_PROPOSAL, status: 'accepted', line_items: [{ label: 'Growth', qty: 1, unit_cents: 5000 }] };
    await serve(page, () => flow({ extra: true, proposal: done, deposit: { amount_cents: 2500, status: 'open', paid_at: null, url: null, processing: false, emailed } }));
    await page.goto(`/sign.html?t=${TOKEN}`);
    await expect(page.locator('#step-done')).toContainText('Your deposit of $25 is waiting, and the link to pay it is in your email.');
    await expect(page.locator('#step-done')).not.toContainText('Nothing to do now');
    // saved but never sent to them: nothing for them to do yet, and no email to point at
    emailed = false;
    await page.reload();
    await expect(page.locator('#step-done')).toContainText('Nothing to do now.');
    await expect(page.locator('#step-done')).not.toContainText('deposit');
  });

  test('an older proposal never asks for a deposit already paid', async ({ page }) => {
    await pinClock(page);
    const { page: _drop, ...old } = PAGE_PROPOSAL;
    const older = { ...old, line_items: [{ label: 'Design', qty: 1, unit_cents: 200000 }] };
    await serve(page, () => flow({ proposal: older, deposit: { amount_cents: 30000, status: 'paid', paid_at: '2026-11-22T18:00:00Z', url: null, processing: false } }));
    await page.goto(`/sign.html?t=${TOKEN}`);
    await expect(page.locator('#step-choose table.items')).toContainText('Design');
    await expect(page.locator('#main')).not.toContainText('deposit is due');
  });

  test('an older proposal, with no page, opens exactly as before', async ({ page }) => {
    const { page: _drop, ...old } = PAGE_PROPOSAL;
    await serve(page, () => flow({ proposal: { ...old, line_items: [{ label: 'Design', qty: 1, unit_cents: 200000 }, { label: 'Build', qty: 1, unit_cents: 300000 }] } }));
    await page.goto(`/sign.html?t=${TOKEN}`);
    await expect(page.locator('.pp')).toHaveCount(0);
    await expect(page.locator('#step-choose table.items')).toContainText('Design');
    await expect(page.locator('#accept')).toBeVisible();
  });

  test('the page passes the accessibility checks', async ({ page }) => {
    await serve(page, () => flow());
    await page.goto(`/sign.html?t=${TOKEN}`);
    await expect(page.locator('.pp-project')).toBeVisible();
    const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(res.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
  });
});
