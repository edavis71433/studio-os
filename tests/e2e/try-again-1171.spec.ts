import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, settled, STUDIO_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 1171: a booking change that hadn't saved stood under "Saved just now" as soon as anything else saved, with
// nothing to press. The bar is one line for every save in the editor; here each save is answered by hand, one by one.
// Every name is made up.
type Body = Record<string, unknown>;
type Row = Body & { id: string };
type Answer = 'yes' | 'no' | 'drop' | 'landed' | 'hold';
const json = (data: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(status < 400 ? { data } : data) });
const CTX = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/today.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null } };

/** The card of a service that can be booked, open. `say[kind]` is what the next saves of that kind hear: yes, no (refused), drop (it
 *  never arrives), landed (it arrives, and its answer never comes back), or hold, and then `go(kind, answer)` answers it. `kept()` is what the server has. */
async function opened(page: Page) {
  await pinClock(page);
  const offerings: Row[] = [['o2', 'Water heaters', 'From $400'], ['o3', 'Bath refit', 'From $900']].map(([id, name, price_text], sort_order) => ({ id, name, price_text, category: 'Services', description: '', is_visible: true, sort_order }));
  const type: Row = { id: 't9', name: 'Water heaters', duration_min: 60, price_cents: 40000, price_text: '$400', description: '', active: true, sort_order: 0, offering_id: 'o2', pay_url: '', pay_host: '', deposit_cents: null, deposit_refund_hours: null, deposit_text: '', deposit_rule: '' };
  let settings: Body = { blocks: [], section_meta: { blocks: [], pages: {} }, pages: [], announcement_text: 'Closed for the holidays', announcement_url: '', announcement_expires_at: null };
  const faqs: Row[] = [['f1', 'Do you do weekends?', 'Yes.'], ['f2', 'Do you do nights?', 'No.']].map(([id, question, answer]) => ({ id, question, answer, is_visible: true }));
  let gone: Row | undefined;
  const say: Record<string, Answer> = {}, sent: string[] = [], held: Array<{ kind: string; go: (a: Answer) => Promise<void> }> = [];
  await installApp(page, { api: {
    '/portal/context': CTX,
    '/site': { data: { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 }, identity: { business_name: 'Maple Lane Gardens', description: 'Hello' }, location: { city: 'Burbank' } } },
    '/settings': { data: settings }, '/offerings': { data: offerings }, '/faqs': { data: faqs }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
    '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
    '/dev/customization': { data: { theme_tokens: { accent: '#111111' }, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
    '/dev/brand-kit': { data: { brand_kit: { logo_media_id: null, primary: '#2f5d8a' } } },
    '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] }, '/bookings/settings': { data: {} }, '/bookings/types': { data: { types: [type] } }, '/bookings/appointments': { data: { appointments: [], scope: 'upcoming', pending: 0, next: null } },
  } as never });
  await page.route(/\/functions\/v1\/presence\/(settings|offerings\/|faqs\/)/, async (route: Route) => {
    if (route.request().method() === 'GET') return route.fallback();
    const path = new URL(route.request().url()).pathname.split('/presence/')[1], body = route.request().postDataJSON() as Body, removes = route.request().method() === 'DELETE';
    const of = removes ? 'removal' : path === 'settings' ? 'settings' : path.startsWith('faqs/') ? 'question' : path.endsWith('/booking') ? 'booking' : path.endsWith('o2') ? 'words' : 'other words';
    const kind = of === 'booking' ? `booking ${body.duration_min}` : of;
    sent.push(kind);
    const answer = (a: Answer) => {
      if (a === 'drop') return route.abort();
      if (a === 'landed') { Object.assign(offerings.find((o) => path.endsWith(o.id))!, body); return route.abort(); }
      if (a === 'no') return route.fulfill(json({ error: 'forbidden', message: 'That was refused.' }, 403));
      if (of === 'settings') { settings = { ...settings, ...body }; return route.fulfill(json(settings)); }
      if (of === 'booking') { Object.assign(type, { active: body.bookable, duration_min: body.duration_min }, 'price_cents' in body ? { price_cents: body.price_cents } : {}); return route.fulfill(json({ offering_id: 'o2', type, future: 0, price_asked: true })); }
      if (removes) { [gone] = faqs.splice(faqs.findIndex((f) => path.endsWith(f.id)), 1); return route.fulfill(json({ id: gone.id })); }
      if (path.endsWith('/restore')) { faqs.push(gone!); return route.fulfill(json(gone)); }
      return route.fulfill(json(Object.assign((of === 'question' ? faqs : offerings).find((o) => path.endsWith(o.id))!, body)));
    };
    const a = say[of] || 'yes';
    if (a !== 'hold') return answer(a);
    await new Promise<void>((done) => held.push({ kind, go: async (x) => { await answer(x); done(); } }));
  });
  await page.goto('/presence.html#offerings');
  const card = (id: string) => page.locator(`[data-offering="${id}"] .editor`), bar = page.locator('#topWhisper'), long = card('o2').getByLabel('How long Water heaters takes');
  await page.locator('[data-offering="o2"] .dish').click();
  await expect(long).toHaveValue('60');
  return {
    say, sent, bar, long, card,
    kept: () => ({ minutes: type.duration_min, words: offerings.map((o) => o.description), answers: faqs.map((f) => f.answer), bar: settings.announcement_text, sections: (settings.blocks as Body[]).map((b) => b.title) }),
    out: () => held.map((h) => h.kind),
    go: async (kind: string, a: Answer) => { await expect.poll(() => held.map((h) => h.kind)).toContain(kind); await held.splice(held.findIndex((h) => h.kind === kind), 1)[0].go(a); },
    words: async (id: string, w: string) => { const d = card(id).getByLabel('Description'); await d.fill(w); await d.press('Tab'); },
    press: async () => { await bar.focus(); await page.keyboard.press('Enter'); },
    /** What waits is said, for good, with leaving asked first; and `Saved just now` isn't taken for the end of it. */
    waits: async () => {
      await settled(page);
      await expect(bar).toHaveText('Not saved · Try again');
      expect(await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; }), 'leaving the page asks').toBe(true);
    },
    allSaved: async () => {
      await settled(page);
      await expect(bar).toHaveText(/^(Saved just now|Everything saved)$/);
      expect(await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; }), 'leaving the page asks nothing').toBe(false);
    },
  };
}

for (const [name, a] of [['refused', 'no'], ['whose answer never came', 'drop']] as const) {
  test(`a booking change ${name} stays said when the card’s words save after it, and Try again sends it`, async ({ page }) => {
    const { say, bar, long, words, press, waits, allSaved, kept } = await opened(page);
    say.booking = a;
    await long.selectOption('45');
    await expect(bar).toHaveText('Not saved · Try again');
    await words('o2', 'Fitted the same day.');
    await expect.poll(() => kept().words[0]).toBe('Fitted the same day.');
    await waits();
    await expect(long).toHaveValue('45');
    say.booking = 'yes';
    await press();
    await expect.poll(() => kept().minutes).toBe(45);
    await allSaved();
  });
}

test('Try again with two that wait: the one that lands last doesn’t speak for the one that failed again', async ({ page }) => {
  const { say, bar, long, words, press, go, waits, allSaved, kept } = await opened(page);
  say.booking = say.words = 'no';
  await long.selectOption('45');
  await words('o2', 'Fitted the same day.');
  await waits();
  say.booking = say.words = 'hold';
  await press();
  await go('booking 45', 'no');
  await expect(bar).toHaveText('Not saved · Try again');
  await go('words', 'yes');
  await expect.poll(() => kept().words[0]).toBe('Fitted the same day.');
  await waits();
  say.booking = 'yes';
  await press();
  await expect.poll(() => kept().minutes).toBe(45);
  await allSaved();
});

for (const how of ['the keyboard', 'a press by hand'] as const) {
  test(`the bar pressed with ${how} as another save has begun: what failed goes right after it, and only once`, async ({ page }, info) => {
    // it said "Saving…" by then, and the press did nothing, without a word
    const { say, sent, bar, long, words, go, allSaved, kept } = await opened(page);
    say.booking = 'no'; say.words = 'hold';
    await long.selectOption('45');
    await expect(bar).toHaveText('Not saved · Try again');
    await words('o2', 'Fitted the same day.');
    await bar.focus();
    await expect(bar).toHaveText('Saving…');
    await expect(bar, 'the keyboard is still on it').toBeFocused();
    say.booking = 'yes';
    for (let i = 0; i < 2; i++) { if (how === 'the keyboard') await page.keyboard.press('Enter'); else if (info.project.use.hasTouch) await bar.tap(); else await bar.click(); }
    await expect(bar).toHaveText('Saving…');
    await go('words', 'yes');   // one save at a time: the booking waits its turn behind them, and nobody presses again
    await expect.poll(() => kept().words[0]).toBe('Fitted the same day.');
    await expect.poll(() => kept().minutes).toBe(45);
    await allSaved();
    expect(sent.filter((x) => x === 'booking 45')).toHaveLength(2);   // the one refused, and the one the press sent
  });
}

test('one service’s words refused, and another’s that save: the first ones stay said', async ({ page }) => {
  const { say, bar, words, press, waits, allSaved, kept } = await opened(page);
  say.words = 'no';
  await words('o2', 'Fitted the same day.');
  await expect(bar).toHaveText('Not saved · Try again');
  await page.locator('[data-offering="o3"] .dish').click();
  await words('o3', 'Tiles and all.');
  await expect.poll(() => kept().words[1]).toBe('Tiles and all.');
  await waits();
  say.words = 'yes';
  await press();
  await expect.poll(() => kept().words).toEqual(['Fitted the same day.', 'Tiles and all.']);
  await allSaved();
});

test('the announcement refused, and a service’s words that save: the announcement stays said, and publishing stops at it', async ({ page }) => {
  const { say, bar, words, press, waits, allSaved, kept } = await opened(page);
  say.settings = 'no';
  await page.evaluate(() => { location.hash = '#updates'; });
  await page.locator('#ann-text').fill('Back on Monday');
  await page.locator('#ann-text').press('Tab');
  await expect(bar).toHaveText('Not saved · Try again');
  await page.evaluate(() => { location.hash = '#offerings'; });
  await words('o2', 'Fitted the same day.');
  await expect.poll(() => kept().words[0]).toBe('Fitted the same day.');
  await waits();
  await page.evaluate(() => (document.getElementById('btnPublish') as HTMLElement).click());   // on a phone it stands in the menu
  await expect(page.locator('#ritTitle')).toHaveText('One change hasn’t saved yet.');
  await page.locator('#ritActions').getByRole('button', { name: 'Back to your website' }).click();
  say.settings = 'yes';
  await press();
  await expect.poll(() => kept().bar).toBe('Back on Monday');
  await allSaved();
});

test('a page’s sections that didn’t reach the server, and a service’s words that save: the page stays said', async ({ page }) => {
  const { say, words, press, waits, allSaved, kept } = await opened(page);
  await page.evaluate(() => { location.hash = '#design'; });
  await page.waitForFunction('typeof dcHistoryInit === "function" && DC_HIST_LAST != null');   // the page is open in the editor, as it was saved
  say.settings = 'drop';
  await page.evaluate(`BLOCKS_WORK = [{ type: 'title', title: 'Open late on Fridays' }]; saveBlocks()`);
  await waits();
  await page.evaluate(() => { location.hash = '#offerings'; });
  await words('o2', 'Fitted the same day.');
  await expect.poll(() => kept().words[0]).toBe('Fitted the same day.');
  await waits();
  expect(kept().sections).toEqual([]);
  say.settings = 'yes';
  await press();
  await expect.poll(() => kept().sections).toEqual(['Open late on Fridays']);
  await allSaved();
});

test('words that save while a booking change is still on its way: the bar says there is more, not that all is saved', async ({ page }) => {
  const { say, bar, long, words, go, allSaved, kept } = await opened(page);
  say.booking = say.words = 'hold';
  await words('o2', 'Fitted the same day.');
  await expect(bar).toHaveText('Saving…');
  await long.selectOption('45');
  await go('words', 'yes');
  await expect.poll(() => kept().words[0]).toBe('Fitted the same day.');
  await expect(bar).toHaveText('Unsaved changes');
  await go('booking 45', 'yes');
  await expect.poll(() => kept().minutes).toBe(45);
  await allSaved();
});

test('the brand colour’s box, entered and left as it was, doesn’t wipe what waits off the bar', async ({ page }) => {
  const { say, bar, long, press, waits, allSaved, kept } = await opened(page);
  say.booking = 'no';
  await long.selectOption('45');
  await expect(bar).toHaveText('Not saved · Try again');
  await page.evaluate(() => { location.hash = '#design'; });
  await page.waitForFunction(() => typeof (window as unknown as { openSettingsPanel?: unknown }).openSettingsPanel === 'function');
  await page.evaluate(`openSettingsPanel('styles')`);
  await page.locator('#stylesSeg [data-stab="colours"]').click();
  const code = page.locator('#brandKitCard input[type="text"]');
  await expect(code).toHaveValue('#111111');   // the colour the design uses
  await code.focus();
  await code.blur();
  await waits();
  await page.evaluate(() => { location.hash = '#offerings'; });
  say.booking = 'yes';
  await press();
  await expect.poll(() => kept().minutes).toBe(45);
  await allSaved();
});

test('a booking change refused, then put back by hand: nothing waits, nothing more is sent, and the bar rests by itself', async ({ page }) => {
  const { say, sent, bar, long, allSaved } = await opened(page);
  say.booking = 'no';
  await long.selectOption('45');
  await expect(bar).toHaveText('Not saved · Try again');
  say.booking = 'yes';
  await long.selectOption('60');
  await expect(bar).toHaveText('Everything saved');
  await allSaved();
  expect(sent).toEqual(['booking 45']);
});

test('words whose connection dropped but that did arrive, then the old words again: those go once more, and only then is everything saved', async ({ page }) => {
  const { say, sent, bar, words, go, out, allSaved, kept } = await opened(page);
  // the draft's version and the tab that made the newest change, as the server keeps them
  let v = 0, tab = '';
  await page.route(/\/presence\/changes/, (route) => route.fulfill(json({ count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' + (v || ''), tabs: true, last_change: { mine: tab === route.request().headers()['x-dds-tab'], actor_kind: 'client', at: '2026-12-27T17:00:00Z' } })));
  await page.route(/\/offerings\/o2$/, (route) => {
    const h = route.request().headers();
    if (route.request().method() === 'GET') return route.fallback();
    if (h['if-match'] && h['if-match'] !== 'h' + (v || '')) return route.fulfill(json({ error: 'stale_draft' }, 409));
    v++; tab = h['x-dds-tab'] || '';
    return route.fallback();
  });
  await page.evaluate('readChanges()');   // the server says it reads the tab's name
  say.words = 'landed';
  await words('o2', 'Fitted the same day.');
  await expect(bar).toHaveText('Not saved · Try again');
  expect(kept().words[0]).toBe('Fitted the same day.');
  say.words = 'hold';
  await words('o2', '');
  await expect.poll(out).toEqual(['words']);
  await expect(bar).toHaveText('Saving…');
  await go('words', 'yes');
  await expect.poll(() => kept().words[0]).toBe('');
  await allSaved();
  expect(sent).toEqual(['words', 'words']);
  await expect(page.getByText('nothing was overwritten')).toHaveCount(0);   // it was this tab's own change
});

test('a price half typed as the words land, then put back, and Done: nothing waits, and the bar rests by itself', async ({ page }) => {
  const { say, bar, words, card, go, allSaved } = await opened(page);
  say.words = 'hold';
  await words('o2', 'Fitted the same day.');
  await card('o2').getByLabel('Price to book Water heaters online').focus();
  await page.keyboard.press('End');
  await page.keyboard.type('5');
  await go('words', 'yes');
  await expect(bar).toHaveText('Unsaved changes');
  await page.keyboard.press('Backspace');
  await card('o2').getByRole('button', { name: 'Done' }).click();
  await expect(card('o2')).toHaveCount(0);
  await expect(bar).toHaveText('Everything saved');
  await allSaved();
});

test('an answer refused, its list drawn again, newer words refused too: the bar pressed by hand sends the newer ones, once', async ({ page }, info) => {
  const { say, sent, bar, waits, allSaved, kept } = await opened(page);
  await page.evaluate(() => { location.hash = '#faqs'; });
  const q = (id: string) => page.locator(`[data-faq="${id}"]`), answer = (id: string) => q(id).locator('[data-k="answer"]');
  await q('f1').getByRole('button', { name: 'edit' }).click();
  say.question = 'no';
  await answer('f1').fill('Saturdays.');
  await answer('f1').press('Tab');
  await expect(bar).toHaveText('Not saved · Try again');
  say.question = 'yes';
  await q('f2').getByRole('button', { name: 'edit' }).click();
  await answer('f2').fill('Till nine.');
  await q('f2').getByRole('button', { name: 'Done' }).click();   // draws every question again
  await expect.poll(() => kept().answers[1]).toBe('Till nine.');
  await waits();
  say.question = 'no';
  await q('f1').getByRole('button', { name: 'edit' }).click();
  await expect(answer('f1')).toHaveValue('Saturdays.');
  await answer('f1').fill('Saturdays till noon.');
  await answer('f1').press('Tab');
  await waits();
  say.question = 'yes';
  const before = sent.length;
  if (info.project.use.hasTouch) await bar.tap(); else await bar.click();
  await expect.poll(() => kept().answers[0]).toBe('Saturdays till noon.');
  await allSaved();
  expect(sent.length - before).toBe(1);
});

for (const [name, reads] of [['', true], [', and the page can’t be read', false]] as const) {
  test(`a booking setting refused, another tab, then Bookings again${name}: it still waits, and Try again sends it once`, async ({ page }) => {
    const { bar, press, waits, allSaved } = await opened(page), gap = page.getByLabel('Gap between appointments (min)'), sent: unknown[] = [];
    let stored: Body = { buffer_min: 0 }, refuse = true, read = true;
    await page.route(/\/functions\/v1\/presence\/bookings\/settings$/, async (route: Route) => {
      if (route.request().method() === 'GET') return read ? route.fulfill(json(stored)) : route.fulfill(json({ message: 'We couldn’t read that just now.' }, 500));
      const body = route.request().postDataJSON() as Body;
      sent.push(body.buffer_min);
      if (refuse) return route.fulfill(json({ error: 'forbidden', message: 'That was refused.' }, 403));
      stored = { ...stored, ...body };
      return route.fulfill(json(stored));
    });
    await page.goto('/presence.html#bookings');
    await gap.fill('15');
    await gap.press('Tab');
    await expect.poll(() => sent).toEqual([15]);
    await waits();
    await page.goto('/presence.html#offerings');
    await expect(gap).toBeHidden();
    read = reads;
    await page.goto('/presence.html#bookings');
    if (reads) await expect(gap).toHaveValue('15'); else await expect(page.locator('#bookingsWrap')).toContainText('We couldn’t read that just now.');
    await waits();
    refuse = false;
    await press();
    await expect.poll(() => sent).toEqual([15, 15]);
    await allSaved();
    await expect(bar).toHaveText('Everything saved');
    expect(stored.buffer_min).toBe(15);
    read = true;
    await page.goto('/presence.html#offerings');
    await page.goto('/presence.html#bookings');
    await expect(gap).toHaveValue('15');
    await allSaved();
  });
}

test('booking settings refused, then an Undo of the review question: they still wait, and Try again saves them', async ({ page }) => {
  const { press, waits, allSaved } = await opened(page), gap = page.getByLabel('Gap between appointments (min)'), monday = page.getByRole('checkbox', { name: 'Monday closed' }), asks = page.locator('#bkReviewAsks');
  let stored: Body = { buffer_min: 0, review_asks: false, weekly: [[], ...Array(5).fill([{ start: '09:00', end: '17:00' }]), []] }, refuse = true;
  const sent: string[] = [];
  await page.route(/\/functions\/v1\/presence\/bookings\/settings$/, async (route: Route) => {
    if (route.request().method() === 'GET') return route.fulfill(json(stored));
    const body = route.request().postDataJSON() as Body, hours = 'weekly' in body;
    sent.push(hours ? 'hours' : `review ${body.review_asks}`);
    if (hours && refuse) return route.fulfill(json({ error: 'forbidden', message: 'That was refused.' }, 403));
    stored = { ...stored, ...body };
    return route.fulfill(json(stored));
  });
  await page.goto('/presence.html#bookings');
  await asks.check();
  await expect.poll(() => sent).toEqual(['review true']);
  await monday.check();
  await expect.poll(() => sent).toEqual(['review true', 'hours']);
  await waits();
  await page.locator('#btnUndoTop').click();
  await expect(asks).not.toBeChecked();
  await expect(monday).toBeChecked();
  await waits();
  refuse = false;
  await press();
  await allSaved();
  await expect(monday).toBeChecked();
  expect([(stored.weekly as unknown[][]).map((d) => d.length), stored.review_asks, stored.buffer_min]).toEqual([[0, 0, 1, 1, 1, 1, 0], false, 0]);
});

// builder item 1267
test('Undo pressed while a removal is still being saved: that question comes back, and the change before it stays', async ({ page }) => {
  const { say, sent, bar, go, allSaved, kept } = await opened(page);
  await page.evaluate(() => { location.hash = '#faqs'; });
  const rows = page.locator('[data-faq]'), q = (id: string) => page.locator(`[data-faq="${id}"]`), undo = page.locator('#btnUndoTop'), answer = q('f1').locator('[data-k="answer"]');
  await q('f1').getByRole('button', { name: 'edit' }).click();
  await answer.fill('Saturdays.');
  await answer.press('Tab');
  await expect.poll(() => kept().answers).toEqual(['Saturdays.', 'No.']);
  await allSaved();
  await q('f2').getByRole('button', { name: 'edit' }).click();
  say.removal = 'hold';
  const remove = q('f2').locator('[data-act="del"]');
  await remove.click();
  await remove.click();
  await expect.poll(() => sent.at(-1)).toBe('removal');
  await undo.click();
  await expect(bar).toHaveText('Saving…');
  await go('removal', 'yes');
  await expect.poll(() => kept().answers).toEqual(['Saturdays.', 'No.']);
  await expect(rows).toHaveCount(2);
  await allSaved();
  await undo.click();   // the next one takes back the change before it
  await expect.poll(() => kept().answers).toEqual(['Yes.', 'No.']);
  await allSaved();
});

test('the same answer changed again while Undo waits for it: the newer words stay, and it says so', async ({ page }) => {
  const { say, bar, go, allSaved, kept } = await opened(page);
  await page.evaluate(() => { location.hash = '#faqs'; });
  const undo = page.locator('#btnUndoTop'), answer = page.locator('[data-faq="f1"] [data-k="answer"]');
  await page.locator('[data-faq="f1"]').getByRole('button', { name: 'edit' }).click();
  await answer.fill('Saturdays.');
  await answer.press('Tab');
  await expect.poll(() => kept().answers).toEqual(['Saturdays.', 'No.']);
  await allSaved();
  say.question = 'hold';
  await answer.fill('Sundays.');
  await answer.press('Tab');
  await expect(bar).toHaveText('Saving…');
  await undo.click();
  await answer.fill('Never.');
  await answer.press('Tab');
  say.question = 'yes';
  await go('question', 'yes');
  await expect.poll(() => kept().answers).toEqual(['Never.', 'No.']);
  await expect(page.locator('.dds-toast').filter({ hasText: 'That was changed again since, so the newer one stays.' })).toBeVisible();
  await allSaved();
  await expect(answer).toHaveValue('Never.');
});

test('Undo pressed straight from the box that was typed in: those words are taken back, not the change before', async ({ page }) => {
  const { sent, allSaved, kept } = await opened(page);
  await page.evaluate(() => { location.hash = '#faqs'; });
  const q = (id: string) => page.locator(`[data-faq="${id}"]`), undo = page.locator('#btnUndoTop');
  await q('f1').getByRole('button', { name: 'edit' }).click();
  await q('f1').locator('[data-k="answer"]').fill('Saturdays.');
  await q('f1').locator('[data-k="answer"]').press('Tab');
  await expect.poll(() => kept().answers).toEqual(['Saturdays.', 'No.']);
  await allSaved();
  await q('f2').getByRole('button', { name: 'edit' }).click();
  await q('f2').locator('[data-k="answer"]').fill('Until ten.');
  await undo.click();
  await expect.poll(() => sent.length).toBe(3);   // the words, and then their Undo
  await expect.poll(() => kept().answers).toEqual(['Saturdays.', 'No.']);
  await allSaved();
});
