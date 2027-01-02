import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, onAsk } from './helpers/app';
import { PAGE, PAGE_ID, DEAL_ID, editorRead } from './helpers/proposal-page-fixture';

// Sales item 178 (Nov 29 2026 review): the studio writes the proposal right on the page the
// client will see (proposal.html), direction A with C's live total (Figma page 471:2). It saves
// itself, Close keeps the draft, Send asks first. Fake data only; every save is planned here.

type Body = Record<string, any>;
const READ = `GET /sales/proposals/${PAGE_ID}/page`;
const SAVE = `PUT /sales/proposals/${PAGE_ID}/page`;
async function open(page: Page, opts: { read?: unknown; extra?: Record<string, unknown> } = {}) {
  const saves: Body[] = [];
  await installApp(page, { api: {
    [READ]: opts.read || editorRead(),
    [SAVE]: (sent: Body) => { saves.push(sent); return { data: { id: PAGE_ID, title: sent.page.cover.title, status: 'draft' } }; },
    ...(opts.extra || {}),
  } });
  await page.goto(`/proposal.html?id=${PAGE_ID}&deal=${DEAL_ID}`);
  await expect(page.locator('.pp')).toBeVisible();
  return saves;
}
/** Sales item 302: on a phone the bar's Design, the view, Undo and Save draft wait behind ⋯ (#barDots). */
async function inBar(page: Page, sel: string) {
  const el = page.locator(sel);
  if (!(await el.isVisible()) && (await page.locator('#barDots').isVisible())) await page.locator('#barDots').click();
  return el;
}
/** the cursor at the very end of a place to type (End only goes to the end of a wrapped line) */
const caretAtEnd = (page: Page, sel: string) => page.locator(sel).evaluate((el) => { (el as HTMLElement).focus(); const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const s = getSelection()!; s.removeAllRanges(); s.addRange(r); });
const lastSave = async (saves: Body[], n = 1) => { await expect.poll(() => saves.length, { timeout: 8000 }).toBeGreaterThanOrEqual(n); return saves[saves.length - 1]; };

test.describe('The proposal editor, on the page (sales item 178)', () => {
  test('opens the draft as the client will see it, with places to type', async ({ page }) => {
    await open(page);
    await expect(page.locator('#ttl')).toHaveText('A new website for Corner Café');
    await expect(page.locator('[data-path="cover.title"]')).toHaveAttribute('contenteditable', 'plaintext-only');
    await expect(page.locator('#design')).toHaveValue('photo');
    await expect(page.locator('#send')).toHaveText('Send to Sam');
    await expect(page.locator('#close')).toHaveAttribute('href', new RegExp(`/pipeline\\.html\\?deal=${DEAL_ID}&dtab=billing`));
    await expect(page.locator('.pp-project [data-pp-total]')).toHaveText('$3,900');
    await expect(page.locator('input[data-path="price.packages.1.cents"]')).toHaveValue('3900');
    // Save draft and Send sit apart, with a line between them (sales item 302: Send follows the ⋯ that holds the rest on a phone)
    await expect(page.locator('#save + .ed-div')).toHaveCount(1);
    await expect(page.locator('#barMore + #barDots + #send')).toHaveCount(1);
  });

  test('typing on the page saves it by itself', async ({ page }) => {
    const saves = await open(page);
    await expect(page.locator('.pp.edit')).toBeVisible();
    await caretAtEnd(page, '[data-path="cover.title"]');
    await page.keyboard.type(', made for phones');
    const s = await lastSave(saves);
    expect(s.page.cover.title).toBe('A new website for Corner Café, made for phones');
    await expect(page.locator('#ttl')).toHaveText('A new website for Corner Café, made for phones');
    await expect(page.locator('#stateWords')).toHaveText('Saved just now');
  });

  test('a package’s price changes the live card at once', async ({ page }) => {
    const saves = await open(page);
    await page.locator('input[data-path="price.packages.1.cents"]').fill('4100');
    await expect(page.locator('.pp-project [data-pp-total]')).toHaveText('$4,100');
    await expect(page.locator('.pp-project')).toContainText('Part 1 of 2, $2,050');
    const s = await lastSave(saves);
    expect(s.page.price.packages[1].cents).toBe(410000);
    expect(s.schedule).toEqual([{ pct: 50, when: 'sign' }, { pct: 50, when: 'done' }]);
  });

  test('add a package, make it start chosen, remove it, and Undo brings it back', async ({ page }) => {
    const saves = await open(page);
    await page.locator('[data-act="add-pkg"]').click();
    await expect(page.locator('.pp-pkg[data-pkg]')).toHaveCount(4);
    await page.locator('[data-path="price.packages.3.name"]').fill('Care plan');
    await page.locator('[data-act="starts"][data-pkg="3"]').click();
    await expect(page.locator('[data-act="starts"][data-pkg="3"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-act="starts"][data-pkg="1"]')).toHaveAttribute('aria-pressed', 'false');
    let s = await lastSave(saves);
    expect(s.page.price.packages.map((p: Body) => p.starts)).toEqual([false, false, false, true]);
    await page.locator('[data-act="remove-pkg"][data-pkg="3"]').click();
    await expect(page.locator('.pp-pkg[data-pkg]')).toHaveCount(3);
    await (await inBar(page, '#undo')).click();
    await expect(page.locator('.pp-pkg[data-pkg]')).toHaveCount(4);
    s = await lastSave(saves, saves.length + 1);
    expect(s.page.price.packages).toHaveLength(4);
  });

  test('add a ready-made section between two, move it, remove it', async ({ page }) => {
    const saves = await open(page);
    await page.locator('[data-ins="1"]').focus();
    await page.locator('[data-ins="1"]').click();
    const menu = page.getByRole('menu', { name: 'Ready-made sections' });
    await expect(menu).toBeVisible();
    await menu.getByRole('menuitem', { name: /About me/ }).click();
    await expect(page.locator('.pp [data-sec="1"]')).toHaveAttribute('data-kind', 'about');
    await expect(page.locator('[data-path="sections.1.body"]')).toBeFocused();
    await page.keyboard.type('I build sites for cafés and bakeries.');
    let s = await lastSave(saves);
    expect(s.page.sections.map((x: Body) => x.kind)).toEqual(['asked', 'about', 'do', 'when', 'price']);
    await page.locator('[data-path="sections.1.body"]').focus();   // a finger taps into it; a mouse could hover
    await page.locator('.pp [data-sec="1"] > .ed-tools [data-sec-act="down"]').click();
    await expect(page.locator('.pp [data-sec="2"]')).toHaveAttribute('data-kind', 'about');
    await expect(page.locator('.pp [data-sec="2"] > .ed-tools [data-sec-act="down"]')).toBeFocused();
    await page.locator('.pp [data-sec="2"] > .ed-tools [data-sec-act="remove"]').click();
    await expect(page.locator('.pp [data-kind="about"]')).toHaveCount(0);
    s = await lastSave(saves, saves.length + 1);
    expect(s.page.sections.map((x: Body) => x.kind)).toEqual(['asked', 'do', 'when', 'price']);
  });

  test('the price table can’t be removed or copied', async ({ page }) => {
    await open(page);
    await page.locator('.pp [data-kind="price"] [data-path$=".title"]').first().focus();
    const tools = page.locator('.pp [data-kind="price"] > .ed-tools');
    await expect(tools).toBeVisible();
    await expect(tools.locator('[data-sec-act="remove"]')).toBeDisabled();
    await expect(tools.locator('[data-sec-act="copy"]')).toBeDisabled();
  });

  test('Phone shows the client’s phone page; Computer brings back the editing', async ({ page }) => {
    await open(page);
    await (await inBar(page, '#asPhone')).click();
    const frame = page.frameLocator('#phoneView');
    await expect(frame.locator('.pp-title')).toHaveText('A new website for Corner Café');
    await expect(frame.locator('.pp-bar')).toBeVisible();
    await expect(frame.locator('[contenteditable]')).toHaveCount(0);
    await (await inBar(page, '#asComputer')).click();
    await expect(page.locator('[data-path="cover.title"]')).toBeVisible();
  });

  test('a design change redraws the page in that design', async ({ page }) => {
    const saves = await open(page);
    await (await inBar(page, '#design')).selectOption('colour');
    await expect(page.locator('.pp')).toHaveAttribute('data-design', 'colour');
    const s = await lastSave(saves);
    expect(s.page.design).toBe('colour');
  });

  // sales item 537: a page saved before it stopped taking the deal's title for its headline still has it there
  test('Send says when the headline is your own title for the deal; any other headline is not remarked on', async ({ page }) => {
    const asked: string[] = [], own = 'Its headline is your own title for this deal, and they will read it.';
    await open(page, { read: editorRead({ page: { ...PAGE, cover: { ...PAGE.cover, title: 'Corner Café website' } } }) });
    await onAsk(page, (q) => { asked.push(q); return false; });
    await page.locator('#send').click();
    await expect.poll(() => asked.length).toBe(1);
    expect(asked[0]).toContain(own);
    await page.locator('[data-path="cover.title"]').fill('A new website for Corner Café');
    await page.locator('#send').click();
    await expect.poll(() => asked.length).toBe(2);
    expect(asked[1]).not.toContain(own);
    expect(asked[1]).toContain('Once they accept');
  });

  test('Send asks first, saves, then sends', async ({ page }) => {
    const asked: string[] = [];
    const sends: Body[] = [];
    const saves = await open(page, { extra: { [`POST /sales/proposals/${PAGE_ID}/send`]: (b: Body) => { sends.push(b || {}); return { data: { id: PAGE_ID, status: 'sent' }, url: 'https://app.example/sign.html?t=x', emailed: true }; } } });
    await onAsk(page, (q) => { asked.push(q); return true; });
    await page.locator('#send').click();
    await expect.poll(() => sends.length).toBe(1);
    expect(asked[0]).toContain('They get one email at sam@example.com');
    expect(asked[0]).toContain('Once they accept, you send the agreement, priced from what they chose.');
    expect(saves.length).toBeGreaterThanOrEqual(1);
    await page.waitForURL(new RegExp(`/pipeline\\.html\\?deal=${DEAL_ID}`));
  });

  test('Send says no to a page with nothing to accept', async ({ page }) => {
    await open(page, { read: editorRead({ page: { ...PAGE, price: { lines: [], packages: [], addons: [] } } }) });
    await page.locator('#send').click();
    await expect(page.locator('.dds-toast, #toast').filter({ hasText: 'Add a package or a price first' }).first()).toBeVisible();
  });

  // Once it has gone out, the bar and the note say what happened to it and what the deal can do next:
  // Revise while the deal is open, and reopen it first once it is closed. Never "Sent" for a proposal
  // they accepted or declined, or one that was withdrawn, and never "revise it" on a Lost deal (the
  // Nov 30 live check found both). Dates are counted from now, so the checks mean the same any day.
  const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
  const REVISE = 'To change it, revise it from the deal and send the new version.';
  const REOPEN = 'The deal is closed. To send anything new, reopen the deal first.';
  // `client`: the words their link shows where Accept was, once they can no longer accept (sign.html).
  const CLIENT = {
    accepted: 'You’ve accepted this proposal. Your studio has been told.',
    declined: 'You declined this proposal. Changed your mind? Ask your studio to send a fresh one.',
    withdrawn: 'This proposal is closed. Contact Brightline Studio if you have questions.',   // sales item 294
    expired: 'This proposal has expired. Ask your studio to send an updated one. Nothing is lost.',
    replaced: 'Your studio sent an updated version of this proposal. Please use the latest link they gave you.',
  };
  const STANDING: Array<{ name: string; proposal: Body; stage?: string; label: string; text: string; client: string | null }> = [
    { name: 'a sent proposal', proposal: { status: 'sent', expires_at: inDays(30) }, label: 'Sent, waiting for their answer', text: `This was sent, so it stays as it went out. ${REVISE}` , client: null },
    { name: 'an accepted proposal', proposal: { status: 'accepted' }, label: 'Accepted', text: 'They accepted this, so it stays as they accepted it.' , client: CLIENT.accepted },
    { name: 'a declined proposal', proposal: { status: 'declined' }, label: 'Declined', text: `They declined this, so it stays as it went out. ${REVISE}` , client: CLIENT.declined },
    { name: 'a withdrawn proposal', proposal: { status: 'withdrawn' }, label: 'Withdrawn', text: `This was withdrawn, so they can no longer accept it. ${REVISE}` , client: CLIENT.withdrawn },
    { name: 'a withdrawn proposal on a Lost deal', proposal: { status: 'withdrawn' }, stage: 'lost', label: 'Withdrawn', text: `This was withdrawn, so they can no longer accept it. ${REOPEN}` , client: CLIENT.withdrawn },
    { name: 'a declined proposal on a Lost deal', proposal: { status: 'declined' }, stage: 'lost', label: 'Declined', text: `They declined this, so it stays as it went out. ${REOPEN}` , client: CLIENT.declined },
    { name: 'an expired proposal', proposal: { status: 'sent', expires_at: inDays(-2) }, label: 'Expired', text: `This expired before they answered, so they can no longer accept it. ${REVISE}` , client: CLIENT.expired },
    { name: 'a proposal a newer version replaced', proposal: { status: 'sent', line_items: [{ label: 'Growth', qty: 1, unit_cents: 390000 }, { __meta__: { superseded_by: 'next-version' } }] }, label: 'Replaced by a newer version', text: 'A newer version replaced this one, so it stays as it went out. The newest is on the deal.' , client: CLIENT.replaced },
  ];
  for (const c of STANDING) {
    test(`${c.name} says so, and opens as it went out with nothing to change`, async ({ page }) => {
      const base = editorRead().data;
      await open(page, { read: editorRead({ proposal: { ...base.proposal, ...c.proposal }, ...(c.stage ? { deal: { ...base.deal, stage: c.stage } } : {}) }) });
      await expect(page.locator('#stateWords')).toHaveText(c.label);
      await expect(page.locator('.ed-note p')).toHaveText(c.text);
      await expect(page.locator('[contenteditable]')).toHaveCount(0);
      await expect(page.locator('#save')).toBeDisabled();
      await expect(page.locator('#send')).toBeDisabled();
      // the picture of their page is what their link shows now
      const pp = page.locator('#canvas .pp');
      if (c.client) {
        await expect(pp.locator('.pp-state')).toHaveText(c.client);
        await expect(pp.locator('[data-pp-go]')).toHaveCount(0);                  // no Review and accept
        await expect(pp.locator('.pp-answer input')).toHaveCount(0);               // no name to type
        await expect(pp.locator('input[name="pp-pkg"]').first()).toBeDisabled();
      } else {
        await expect(pp.locator('.pp-state')).toHaveCount(0);                     // still theirs to accept
        await expect(pp.locator('.pp-top [data-pp-go]')).toHaveText('Review and accept');
      }
    });
  }

  test('an accepted proposal’s picture shows what they chose, and the steps moved on to Sign', async ({ page }) => {
    const base = editorRead().data;
    const chosen = { ...PAGE, chosen: { package: 'p3', addons: ['a3'], at: inDays(-1) } };
    await open(page, { read: editorRead({ proposal: { ...base.proposal, status: 'accepted' }, page: chosen }) });
    const pp = page.locator('#canvas .pp');
    await expect(pp.locator('input[name="pp-pkg"][value="p3"]')).toBeChecked();
    await expect(pp.locator('input[name="pp-add"][value="a3"]')).toBeChecked();
    await expect(pp.locator('.pp-project [data-pp-total]')).toHaveText('$6,350');
    await expect(pp.locator('.pp-steps li.done')).toHaveText(/Choose/);
    await expect(pp.locator('.pp-steps li.now')).toHaveText(/Sign/);
  });

  test('on the phone, a withdrawn proposal’s picture says so too', async ({ page }) => {
    const base = editorRead().data;
    await open(page, { read: editorRead({ proposal: { ...base.proposal, status: 'withdrawn' } }) });
    await (await inBar(page, '#asPhone')).click();
    const phone = page.frameLocator('#phoneView');
    await expect(phone.locator('.pp-state')).toHaveText(CLIENT.withdrawn);
    await expect(phone.locator('[data-pp-go]')).toHaveCount(0);
    await expect(phone.locator('.pp-bar')).toHaveCount(0);                      // no total bar to accept from
  });

  test('before the database update, it says so and keeps the words on the screen', async ({ page }) => {
    await installApp(page, { api: { [READ]: editorRead({ ready: false }) } });
    await page.goto(`/proposal.html?id=${PAGE_ID}&deal=${DEAL_ID}`);
    await expect(page.locator('.ed-note.warn')).toContainText('quick database update');
    await caretAtEnd(page, '[data-path="cover.title"]');
    await page.keyboard.type('!');
    await (await inBar(page, '#save')).click();
    await expect(page.locator('.dds-toast, #toast').filter({ hasText: 'quick database update' }).first()).toBeVisible();
    await expect(page.locator('[data-path="cover.title"]')).toContainText('Corner Café!');
  });

  test('the AI writes the words that are empty, and never a price', async ({ page }) => {
    const empty = { ...PAGE, sections: PAGE.sections.map((s) => (s.kind === 'asked' ? { ...s, body: '', who: '' } : s.kind === 'do' ? { ...s, items: s.items.map(() => ({ title: '', text: '', date: '' })) } : s.kind === 'when' ? { ...s, items: s.items.map((i) => ({ ...i, text: '' })) } : s)) };
    const asks: Body[] = [];
    const saves = await open(page, { read: editorRead({ page: empty }), extra: { 'POST /sales/ai/draft': (b: Body) => { asks.push(b); return { data: { words: { title: 'Ignored, a title is there', asked: { quote: 'We need a menu we can change.', who: 'Sam Lee, Nov 18' }, do: [{ title: 'Phones first', text: 'Big buttons.' }], when: [{ title: 'Week 1', text: 'Kick-off' }], letter: '' }, from: 'Sam’s messages', cost_cents: 0.4 } }; } } });
    await page.getByRole('button', { name: 'Write the words for me' }).click();
    await expect(page.locator('.pp-quote')).toHaveText('We need a menu we can change.');
    await expect(page.locator('.ed-note')).toContainText('I wrote a first draft of the words from Sam’s messages');
    expect(asks[0]).toMatchObject({ kind: 'proposal', deal: DEAL_ID, design: 'photo' });
    const s = await lastSave(saves);
    expect(s.page.cover.title).toBe('A new website for Corner Café');
    expect(s.page.price.packages.map((p: Body) => p.cents)).toEqual([240000, 390000, 590000]);
    await page.getByRole('button', { name: 'Looks right' }).click();
    await expect(page.locator('.ed-note')).toHaveCount(0);
  });

  test('a cover photo comes from your own photos', async ({ page }) => {
    const pic = '0f8fad5b-d9cb-469f-a165-70867728950e';
    // a real one-dot GIF: since sales item 295 a tile whose picture won't draw leaves the picker
    await page.route('**/storage/v1/object/**', (r) => r.fulfill({ status: 200, contentType: 'image/gif', body: Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64') }));
    // sales item 295: the picker reads /assets, which says whose each photo is
    const saves = await open(page, { extra: { 'GET /assets': { data: { assets: [{ id: pic, kind: 'image', alt_text: 'The café counter', thumb: 'https://qksstlqzbhesadrrofgn.supabase.co/storage/v1/object/sign/presence-media/cafe.jpg?token=t' }] } } } });
    await page.getByRole('button', { name: 'Add a photo' }).click();
    await page.getByRole('button', { name: 'The café counter' }).click();
    await page.getByRole('button', { name: 'Use this photo' }).click();
    const s = await lastSave(saves);
    expect(s.page.cover.photo_id).toBe(pic);
    await expect(page.locator('.pp-cover.has-photo')).toHaveCount(1);
  });

  test('how they’ll pay: the first choice says what it asks for, and all of it when they sign is its own (sales item 634)', async ({ page }) => {
    const pay = page.locator('#edPay');
    await open(page);
    await expect(pay.locator('option', { hasText: 'Half when they sign' })).toHaveCount(1);
    await expect(pay.locator('option', { hasText: 'All of it' })).toHaveCount(0);   // not offered until the agreement's other words about a deposit are settled
    await page.unrouteAll({ behavior: 'wait' });
    const read = editorRead() as { data: Record<string, unknown> }, saves = await open(page, { read: { data: { ...read.data, pay_all: true } } });
    await pay.selectOption('');
    await expect(pay.locator('option:checked')).toHaveText('Half to start, half before launch, as the agreement says');
    await pay.selectOption({ label: 'All of it when they sign' });
    await expect.poll(() => (saves.at(-1) as { schedule?: unknown } | undefined)?.schedule).toEqual([{ pct: 100, when: 'sign' }]);
    await expect(pay).toHaveValue('all');
  });

  // sales item 505: Good to know stood under "Only you see these", and the client's page prints its words
  test('no words typed under “Only you see these” reach the client’s page; Good to know does, and its label says so', async ({ page }) => {
    const saves = await open(page), PRIVATE = 'Kept to myself 7421', READ_BY_THEM = 'We start the week after you sign.';
    const mine = page.locator('.ed-pricing', { hasText: 'Only you see these' }), boxes = mine.locator('select, input, textarea');
    // every box under that heading, by name: a new one has to be looked at here before it can stand there
    expect(await boxes.evaluateAll((els) => els.map((el) => el.id))).toEqual(['edPay', 'edDiscMode', 'edDisc', 'edTax']);
    await page.locator('#edDiscMode').selectOption('percent');
    for (const box of await boxes.all()) if (await box.evaluate((el) => el.tagName !== 'SELECT')) { await box.fill(PRIVATE); await box.blur(); }
    const know = page.getByLabel('Good to know, on their page');
    await expect(know).toHaveValue('Hosting is billed on its own.');
    await expect(know).toHaveAccessibleDescription('They read this under the prices.');
    await know.fill(READ_BY_THEM);
    await know.blur();
    expect((await lastSave(saves)).terms).toBe(READ_BY_THEM);
    await page.locator('#preview').evaluate((b) => (b as HTMLElement).click());   // under 900 px the bar has no Preview; the page it draws is the same
    const theirs = page.locator('.pp');
    await expect(theirs).not.toHaveClass(/edit/);
    await expect(theirs.locator('.pp-know')).toHaveText(READ_BY_THEM);
    await expect(theirs).not.toContainText(PRIVATE);
    await expect(theirs).not.toContainText('Only you see these');
  });

  test('Good to know keeps up to 5,000 characters, as before', async ({ page }) => {
    const saves = await open(page);
    await page.locator('#edTerms').fill('a'.repeat(5001));
    expect((await lastSave(saves)).terms).toBe('a'.repeat(5000));
  });

  // sales item 507: gray on the purple pill, and "Live by Live by a date"
  for (const accent of ['#22306B', '#B4451F']) test(`the hint in the When part’s pill can be read, and says Live by once (${accent})`, async ({ page }) => {
    const sections = PAGE.sections.map((s) => (s.kind === 'when' ? { ...s, live_by: '' } : s));
    await open(page, { read: editorRead({ page: { ...PAGE, sections }, brand: { name: 'Brightline Studio', accent } }) });
    const box = page.getByRole('textbox', { name: 'Live by a date, like January 8' });
    await expect(box).toBeVisible();
    const seen = await box.evaluate((el) => {
      const pill = el.closest('.pp-pill') as HTMLElement, hint = getComputedStyle(el, '::before');
      const rgb = (c: string) => { const x = document.createElement('canvas').getContext('2d')!; x.fillStyle = c; x.fillRect(0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data].slice(0, 3); };
      const light = (c: number[]) => { const [r, g, b] = c.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const back = rgb(getComputedStyle(pill).backgroundColor), ink = rgb(hint.color), o = Number(hint.opacity);
      const [a, b] = [light(ink.map((v, i) => v * o + back[i] * (1 - o))), light(back)].sort((x, y) => y - x);
      return { words: pill.textContent!.trim() + ' ' + hint.content.replace(/"/g, ''), contrast: (a + 0.05) / (b + 0.05) };
    });
    expect(seen.words).toBe('Live by a date, like January 8');
    expect(seen.contrast).toBeGreaterThanOrEqual(4.5);
    await box.fill('February 3');
    await expect(page.locator('.pp-pill')).toHaveText('Live by February 3');
  });

  test('the editor passes the accessibility checks', async ({ page }) => {
    await open(page);
    const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(res.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
  });
});
