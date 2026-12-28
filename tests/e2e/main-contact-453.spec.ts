import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// A customer's main contact (sales item 453, Dec 26 2026), the record's part: Add a person asks whether they are it, the
// record says who is, More makes it somebody else, and an email goes to the one the record names. The server's part is in
// tests/presence/main_contact_453_test.mjs. Every name is made up.
type Body = Record<string, unknown>;
type Person = { id: string; name: string; email: string; phone: string; good_to_know: string };
const CID = 'cccccccc-4530-4453-8453-cccccccccccc', DEAL = 'eeeeeeee-4530-4453-8453-eeeeeeeeeeee';
const DANA: Person = { id: 'dddddddd-4530-4453-8453-000000000001', name: 'Dana Ortiz', email: 'dana@example.com', phone: '(818) 555-0110', good_to_know: '' };
/** On a job of theirs, and never put on the customer (sales item 533). */
const KIM: Person = { id: 'dddddddd-4530-4453-8453-000000000003', name: 'Kim Vale', email: 'kim@example.com', phone: '(818) 555-0144', good_to_know: '' };
const ROBIN: Person = { id: 'dddddddd-4530-4453-8453-000000000002', name: 'Robin Helper', email: 'robin@example.com', phone: '(818) 555-0172', good_to_know: '' };

/** Oak Bakery's record. `main`: who the main contact is, null for nobody, left out for a server that doesn't say yet. */
async function open(page: Page, start: { people: Person[]; main?: string | null; deal?: boolean; keeps?: boolean; saves?: boolean; jobs?: Person[]; closed?: boolean }) {
  const s = { ...start, people: [...start.people], jobs: [...(start.jobs || [])], sent: [] as Body[], asked: [] as string[], mailed: [] as Body[] };
  const own = () => s.people.find((p) => p.id === s.main) || null;
  const deal = { id: DEAL, title: 'New website', stage: 'proposal', contact_id: ROBIN.id };
  await installApp(page, { api: {
    '/crm/record': () => { const p = own(); return { data: {
      identity: { contact_id: p?.id || null, deal_id: s.deal ? DEAL : null, client_id: CID, customer_site_id: null, project_id: null, person_id: p?.id || s.people[0]?.id || null },
      header: { name: 'Oak Bakery', company: 'Oak Bakery', person: p?.name || '', email: p?.email || '', phone: p?.phone || '', status: 'customer', ...(s.closed ? { closed: true } : {}) },
      highlights: {}, sections: { overview: false, messages: true, deal: !!s.deal, delivery: false, details: !!p }, default_tab: 'details', canonical: { key: 'client_id', value: CID }, related_projects: [], related_deals: [] } }; },
    '/crm/activity': { data: { items: [], upcoming: [], project_id: null, deal_id: s.deal ? DEAL : null, reply_to: start.closed ? '99999999-4530-4000-8000-000000000001' : null, reply_support_to: null } },
    '/sales/stages': { data: { chances: {} } },
    [`/sales/deals/${DEAL}`]: { data: { deal, contact: { name: ROBIN.name, email: ROBIN.email, company: '' }, events: [], proposals: [], contracts: [], invoices: [], tasks: [], allowed_next: [], next_job: null } },
    [`/sales/customers/${CID}`]: () => ({ data: { client_id: CID, business_name: 'Oak Bakery', person: own() && { name: own()!.name, email: own()!.email, company: '' },
      ...(s.main === undefined ? {} : { main_contact: own() && { id: own()!.id, name: own()!.name } }), people: s.people.map(({ phone: _phone, ...p }) => p), ...(start.jobs ? { job_people: s.jobs.map(({ id, name, email }) => ({ id, name, email })) } : {}), open_deals: [], website: { state: 'none' }, portal: { state: 'none', email: '' }, offers: {} } }),
    ...Object.fromEntries([DANA, ROBIN, KIM].map((p) => [`/sales/contacts/${p.id}`, { data: { contact: p, deals: [] } }])),
    [`POST /sales/customers/${CID}/people`]: (b: Body) => {
      s.sent.push(b);
      const job = s.jobs.find((p) => p.id === b.contact_id); if (job) { s.jobs.splice(s.jobs.indexOf(job), 1); s.people.push(job); }
      if (b.contact_id) { s.main = String(b.contact_id); return { data: { id: s.main, name: own()!.name, added: false, main: true } }; }
      const p = [DANA, ROBIN].find((x) => x.name === b.name)!; s.people.push(p);
      if (b.main && s.keeps !== false) s.main = p.id;
      return { data: { id: p.id, name: p.name, added: true, main: !!b.main && s.keeps !== false, ...(b.main && s.keeps === false ? { message: `${p.name} is added, but we couldn’t make them the main contact just now. Try again under More.` } : {}) } };
    },
    '/service/saved-replies': { data: { replies: [] } },
  } as never });
  await page.route((u) => u.pathname.endsWith('/functions/v1/presence/sales/email'), (route) => {
    const r = route.request(), q = new URL(r.url()).searchParams, to = r.method() === 'POST' ? r.postDataJSON().contact_id : q.get('contact_id');
    if (r.method() === 'POST') s.mailed.push(r.postDataJSON()); else s.asked.push(q.toString());
    const p = [DANA, KIM].find((x) => x.id === to) || ROBIN;
    const data = r.method() === 'POST' ? { sent: true, to: p.email, name: p.name, logged: true } : { to: { name: p.name, email: p.email }, stopped: null, unsubscribed: false, as: 'Brightline Studio', from: 'hello@example.test', replies: 'inbox', reply_to: 'inbox@example.test' };
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) });
  });
  if (s.saves === false) await page.route((u) => u.pathname.endsWith(`/sales/customers/${CID}/people`), (route) => { s.sent.push(route.request().postDataJSON()); return route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'write_failed', message: 'That didn’t save just now. Please try again.' }) }); });
  await pinClock(page, '2026-12-26T18:00:00Z');
  await page.goto(`/crm.html?client_id=${CID}`);
  await expect(page.locator('#act-more')).toBeVisible();
  return s;
}
const addPerson = async (page: Page) => { await page.locator('#act-more').click(); await page.locator('#act-person').click(); return page.locator('#perDlg'); };
const head = (page: Page) => page.locator('.rec-who');

test.describe('453: a customer’s main contact', () => {
  test('nobody is on them: the tick is on, and the record is theirs at once', async ({ page }) => {
    const s = await open(page, { people: [], main: null });
    await expect(page.locator('#dcard')).not.toContainText('Main contact');
    const d = await addPerson(page), tick = d.getByLabel('This is their main contact');
    await expect(tick).toBeChecked();
    await expect(d).toContainText('Their name and phone show on this page, and emails greet them by name.');
    await d.getByLabel('Their name', { exact: true }).fill('Dana Ortiz');
    await d.getByRole('button', { name: 'Add them' }).click();
    await expect(head(page)).toContainText('Dana Ortiz');
    await expect(head(page)).toContainText('(818) 555-0110');
    await expect(page.getByText('Dana Ortiz is their main contact.')).toBeVisible();
    await expect(page.locator('#dcard')).toContainText('Main contact: Dana Ortiz');
    await expect(page.locator('#pagehead')).toBeFocused();
    expect(s.sent).toEqual([{ name: 'Dana Ortiz', email: '', phone: '', main: true }]);
  });

  test('somebody is: the tick is off and says who, and the one added changes nothing on the record', async ({ page }) => {
    const s = await open(page, { people: [DANA], main: DANA.id });
    await expect(page.locator('#dcard')).toContainText('Main contact: Dana Ortiz');
    const d = await addPerson(page);
    await expect(d.getByLabel('This is their main contact')).not.toBeChecked();
    await expect(d).toContainText('Now it’s Dana Ortiz.');
    await d.getByLabel('Their name').fill('Robin Helper');
    await d.getByRole('button', { name: 'Add them' }).click();
    await expect(page.getByText('Robin Helper is added.')).toBeVisible();
    expect(s.sent).toEqual([{ name: 'Robin Helper', email: '', phone: '', main: false }]);
    await expect(page.getByRole('heading', { name: 'Good to know about Robin' })).toBeVisible();
    await expect(page.locator('#act-more')).toBeFocused();   // drawn again with Robin's row under it, and the keyboard keeps its place
    await expect(head(page)).toContainText('Dana Ortiz');
    await expect(head(page)).not.toContainText('Robin');
    await expect(page.locator('#dcard')).toContainText('Main contact: Dana Ortiz');
  });

  test('More makes somebody else it: the head, the email box and what you were typing follow', async ({ page }) => {
    const s = await open(page, { people: [DANA, ROBIN], main: DANA.id });
    await page.getByRole('button', { name: 'Add a note', exact: true }).click();
    await page.getByRole('textbox', { name: 'Good to know about Dana' }).fill('Pays on the first');
    await page.locator('#act-more').click();
    await expect(page.getByRole('button', { name: 'Make Dana Ortiz the main contact' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Make Robin Helper the main contact' }).click();
    await expect(head(page)).toContainText('Robin Helper');
    await expect(head(page)).toContainText('robin@example.com');
    await expect(page.getByText('Robin Helper is their main contact.')).toBeVisible();
    expect(s.sent).toEqual([{ contact_id: ROBIN.id, main: true }]);
    await expect(page.locator('#dcard')).toContainText('Main contact: Robin Helper');
    await expect(page.getByRole('textbox', { name: 'Good to know about Dana' })).toHaveValue('Pays on the first');   // still there to save, in Dana's own box
    await expect(page.getByRole('heading', { name: 'Good to know about Robin' })).toBeVisible();
    await expect(page.locator('.dm-to')).toContainText('robin@example.com');
    expect(s.asked[s.asked.length - 1]).toBe('contact_id=' + ROBIN.id);
    await page.locator('#act-more').click();
    await expect(page.getByRole('button', { name: 'Make Dana Ortiz the main contact' })).toBeVisible();
  });

  test('somebody known only from a job of theirs is under More too, and is theirs after the press', async ({ page }) => {
    const s = await open(page, { people: [DANA], main: DANA.id, jobs: [KIM] });
    await page.locator('#act-more').click();
    await page.getByRole('button', { name: 'Make Kim Vale the main contact' }).click();
    await expect(page.getByText('Kim Vale is their main contact.')).toBeVisible();
    await expect(head(page)).toContainText('Kim Vale');
    expect(s.sent).toEqual([{ contact_id: KIM.id, main: true }]);
    await page.locator('#act-more').click();
    await expect(page.getByRole('button', { name: /^Make .* the main contact$/ })).toHaveText(['Make Dana Ortiz the main contact']);
  });

  test('a customer who closed their account: the record says so where it says Customer', async ({ page }) => {
    await open(page, { people: [DANA], main: DANA.id, closed: true });
    const chip = page.locator('.rec-head .statuschip');
    await expect(chip).toHaveText('Account closed');
    // as quiet as Past client, not the green of a customer
    expect(await chip.evaluate((c) => { const g = document.createElement('i'); g.style.color = 'var(--soft)'; c.parentElement!.append(g); const s = [getComputedStyle(c).color, getComputedStyle(g).color]; g.remove(); return s[0] === s[1]; })).toBe(true);
    await expect(page.locator('#custsteps')).toContainText('Their account is closed, and their sign-in with it.');
    await expect(page.locator('#custsteps')).not.toContainText(/In their portal|They’ve signed in|never invited|was made here/i);
    await page.getByRole('tab', { name: 'Message' }).click();
    await expect(page.locator('#msgUnheard')).toHaveText('Their account is closed, so nobody reads it.');
  });

  test('a job that is with somebody else: an email from the record goes to the one it names, kept on the job', async ({ page }) => {
    const s = await open(page, { people: [DANA, ROBIN], main: DANA.id, deal: true });
    await expect(head(page)).toContainText('Dana Ortiz');
    await expect(page.locator('.dm-to')).toContainText('dana@example.com');
    await page.locator('#emSubject').fill('Your launch date');
    await page.locator('#emBody').fill('Hi Dana, we go live on Monday.');
    await page.getByRole('button', { name: 'Send email' }).click();
    await expect(page.getByText('Email sent to Dana.')).toBeVisible();
    expect(s.asked[0]).toBe(`deal_id=${DEAL}&contact_id=${DANA.id}`);
    expect(s.mailed).toEqual([{ deal_id: DEAL, contact_id: DANA.id, subject: 'Your launch date', body: 'Hi Dana, we go live on Monday.' }]);
  });

  test('what didn’t save says so, and the record stays as it was', async ({ page }) => {
    const s = await open(page, { people: [DANA, ROBIN], main: DANA.id, saves: false });
    await page.locator('#act-more').click();
    await page.getByRole('button', { name: 'Make Robin Helper the main contact' }).click();
    await expect(page.getByText('That didn’t save just now. Please try again.')).toBeVisible();
    await expect(head(page)).toContainText('Dana Ortiz');
    expect(s.sent).toHaveLength(1);
  });
  test('…and somebody who was added, but not made it, too', async ({ page }) => {
    await open(page, { people: [], main: null, keeps: false });
    const d = await addPerson(page);
    await d.getByLabel('Their name', { exact: true }).fill('Dana Ortiz');
    await d.getByRole('button', { name: 'Add them' }).click();
    await expect(page.getByText('Dana Ortiz is added, but we couldn’t make them the main contact just now. Try again under More.')).toBeVisible();
    await page.locator('#act-more').click();
    await expect(page.getByRole('button', { name: 'Make Dana Ortiz the main contact' })).toBeVisible();
  });

  test('only a helper is on them: the record names nobody, and the helper’s note is under the helper’s name', async ({ page }) => {
    await open(page, { people: [{ ...ROBIN, good_to_know: 'Answers texts' }], main: null });
    await expect(page.getByRole('heading', { name: 'Good to know about Robin' })).toBeVisible();
    await expect(head(page)).not.toContainText('Robin');
    await expect(page.locator('#dcard')).not.toContainText('Main contact');
  });

  test('before the update: the form doesn’t ask, and nothing is said about it', async ({ page }) => {
    const s = await open(page, { people: [DANA] });
    const d = await addPerson(page);
    await expect(d.getByLabel('This is their main contact')).toHaveCount(0);
    await expect(page.locator('#act-main0')).toHaveCount(0);
    await d.getByLabel('Their name').fill('Robin Helper');
    await d.getByRole('button', { name: 'Add them' }).click();
    await expect(page.getByText('Robin Helper is added.')).toBeVisible();
    expect(s.sent).toEqual([{ name: 'Robin Helper', email: '', phone: '' }]);
  });

  test('the form and the menu fit a phone, down to 320 wide @layout', async ({ page }) => {
    const long = { ...ROBIN, name: 'Maximiliana Featherstonehaugh-Worthington' };
    await open(page, { people: [DANA, long], main: DANA.id });
    if ((page.viewportSize()?.width || 0) < 700) await page.setViewportSize({ width: 320, height: 640 });
    await page.locator('#act-more').click();
    const row = page.getByRole('button', { name: `Make ${long.name} the main contact` });
    await expect(row).toBeVisible();
    const menu = await page.locator('#act-menu').boundingBox(), words = await row.evaluate((b) => { const r = document.createRange(); r.selectNodeContents(b); const t = r.getBoundingClientRect(), box = b.getBoundingClientRect(); return { in: t.left >= box.left - 0.5 && t.right <= box.right + 0.5 && t.top >= box.top - 0.5 && t.bottom <= box.bottom + 0.5 }; });
    const wide = page.viewportSize()!.width;
    expect(menu!.x).toBeGreaterThanOrEqual(0); expect(menu!.x + menu!.width).toBeLessThanOrEqual(wide + 0.5);
    expect(words.in).toBe(true);
    // every row can be read from its first letter to its last: nothing lies over it (on a tablet the frame's own menu did)
    const under = await page.locator('#act-menu .abtn').evaluateAll((els) => els.filter((b) => { b.scrollIntoView({ block: 'center' }); const r = document.createRange(); r.selectNodeContents(b); const t = r.getBoundingClientRect(), y = (t.top + t.bottom) / 2; return [t.left + 1, t.right - 1].some((x) => document.elementFromPoint(x, y)?.closest('.abtn') !== b); }).map((b) => b.textContent));
    expect(under).toEqual([]);
    await page.locator('#act-person').click();
    const form = await page.locator('#perDlg').boundingBox(), tick = await page.locator('#perDlg .pf-rcpt').boundingBox();
    expect(form!.x).toBeGreaterThanOrEqual(0); expect(form!.x + form!.width).toBeLessThanOrEqual(wide + 0.5);
    expect(tick!.height).toBeGreaterThanOrEqual(44);
    expect(await page.locator('#perDlg').evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(true);
  });
});
