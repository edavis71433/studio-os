import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, settled } from './helpers/app';
import { headerAction } from './helpers/page-header';

// ── Editing and removing a contact ───────────────────────────────────────────
// Eric: "i should be able to edit or delete these contacts." His roster carried
// one person twice — "Jordan Ellis / jordan.ellis@example.com / (555) 010-2468"
// and "Jordon Ellis / no email / 5550102468" — and every row's only action was
// "→ New deal". These pin the two new ones.
//
// The delete is the careful half. Jordan is a CONVERTED CUSTOMER: a won deal, a
// signed agreement, a paid deposit and a project hang off him. So:
//   • an unconfirmed DELETE writes NOTHING — it is a dry run that returns the
//     inventory, and the confirm NAMES it,
//   • confirming soft-deletes exactly ONE row: nothing cascades,
//   • a failure says what happened, and never looks like a success.

const ROSTER = [
  { id: 'ct-jordan', name: 'Jordan Ellis', email: 'jordan.ellis@example.com', phone: '(555) 010-2468', company: 'Larkspur Kitchen + Wine Bar', updated_at: new Date(Date.now() - 3 * 86400000).toISOString(),
    possible_duplicate_of: { id: 'ct-jordon', name: 'Jordon Ellis', email: '', phone: '5550102468', reasons: ['same phone number', 'same name'], why: 'same phone number and same name' } },
  { id: 'ct-jordon', name: 'Jordon Ellis', email: '', phone: '5550102468', company: '', updated_at: new Date(Date.now() - 3 * 86400000).toISOString(),
    possible_duplicate_of: { id: 'ct-jordan', name: 'Jordan Ellis', email: 'jordan.ellis@example.com', phone: '(555) 010-2468', reasons: ['same phone number', 'same name'], why: 'same phone number and same name' } },
  { id: 'ct-eric', name: 'Eric Test', email: 'eric.test@example.com', phone: '', company: '', updated_at: new Date(Date.now() - 5 * 86400000).toISOString() },
  { id: 'ct-marigold', name: 'Marigold Smith', email: 'marigold@example.com', phone: '(310) 555-0134', company: 'Smith & Co', updated_at: new Date(Date.now() - 9 * 86400000).toISOString() },
  { id: 'ct-maurice', name: 'Maurice Tobin', email: 'maurice@example.com', phone: '', company: '', updated_at: new Date(Date.now() - 12 * 86400000).toISOString() },
];

// The two shapes the DELETE dry run answers with (the server never writes on an
// unconfirmed DELETE, so BOTH of these are 409s).
const HAS_HISTORY = {
  error: 'has_history', name: 'Jordan Ellis', has_history: true, converted: true,
  items: ['1 deal', '1 signed agreement', '1 paid invoice', '1 project'],
  attachments: { deals: 1, won_deals: 1, projects: 1, signed_contracts: 1, paid_invoices: 1, open_invoices: 0, appointments: 0, reviews: 0 },
  unknown: [],
  message: 'Jordan Ellis has 1 deal, 1 signed agreement, 1 paid invoice and 1 project. They became a customer. Removing them takes them off your contact list only — the deal, the agreement, the invoices and the project all stay exactly where they are, and nothing is deleted with them.',
};
const NO_HISTORY = {
  error: 'confirm_required', name: 'Jordon Ellis', has_history: false, converted: false,
  items: [], attachments: {}, unknown: [],
  message: 'Nothing else in your workspace is attached to Jordon Ellis — no deals, invoices, projects or bookings.',
};

const pinTable = (page: Page) =>
  page.addInitScript(() => { try { if (!localStorage.getItem('dds-display:contacts')) localStorage.setItem('dds-display:contacts', 'table'); } catch { /* denied */ } });

/** Serve the roster, and let a test decide what the per-contact routes answer.
 *  Registered AFTER installApp so it wins (Playwright matches newest first). */
async function mockContacts(page: Page, opts: {
  roster?: unknown[];
  detail?: Record<string, unknown>;
  onDelete?: (id: string, confirmed: boolean) => { status: number; body: unknown };
  onPatch?: (body: unknown) => { status: number; body: unknown };
  writes?: string[];             // every non-GET the page makes, as "METHOD path"
} = {}) {
  let roster = opts.roster || ROSTER;
  await page.route(/\/functions\/v1\/presence\/sales\/contacts/, (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace(/^.*\/functions\/v1\/presence/, '');
    const method = req.method();
    if (method !== 'GET' && opts.writes) opts.writes.push(`${method} ${path}${url.search}`);
    const send = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (path === '/sales/contacts/fields') return send(200, { data: [] });
    const m = path.match(/^\/sales\/contacts\/([^/]+)$/);
    if (m) {
      const id = m[1];
      if (method === 'DELETE') {
        const confirmed = url.searchParams.get('confirm') === '1';
        const out = opts.onDelete ? opts.onDelete(id, confirmed) : { status: 200, body: { data: { ok: true, deleted: true } } };
        if (out.status === 200 && confirmed) roster = (roster as { id: string }[]).filter((c) => c.id !== id);
        return send(out.status, out.body);
      }
      if (method === 'PATCH') {
        const out = opts.onPatch ? opts.onPatch(req.postDataJSON()) : { status: 200, body: { data: { id } } };
        return send(out.status, out.body);
      }
      return send(200, { data: opts.detail || { contact: (roster as { id: string }[]).find((c) => c.id === id) || {}, deals: [], timeline: [], custom_fields: [] } });
    }
    return send(200, { data: roster });
  });
}

test.describe('Contacts — editing a contact from the row', () => {
  test('sales item 357: "Also writes from" shows the addresses let in for them, and Remove takes one off', async ({ page }) => {
    await pinTable(page);
    await installApp(page);
    const writes: string[] = [];
    await mockContacts(page, {
      detail: { contact: { ...ROSTER[3], other_emails: [{ id: 'pe-1', email: 'marigold.home@example.com', added_by: 'owner@studio.example' }] }, deals: [], timeline: [], custom_fields: [] },
      writes,
    });
    await page.goto('/contacts.html');
    await page.locator('[data-edit="ct-marigold"]').click();
    const others = page.locator('#e-others');
    await expect(others).toBeVisible();
    await expect(others).toContainText('Also writes from: marigold.home@example.com');
    await others.getByRole('button', { name: 'Remove marigold.home@example.com from their record' }).click();
    await expect(others).toBeHidden();
    expect(writes).toContain('DELETE /sales/contacts/ct-marigold/other-emails/pe-1');
  });
  test('Edit round-trips: the dialog opens seeded, PATCHes the change, and the roster shows it', async ({ page }) => {
    await pinTable(page);
    await installApp(page);
    const writes: string[] = [];
    let patched: Record<string, unknown> | null = null;
    const roster = ROSTER.map((c) => ({ ...c }));
    await mockContacts(page, {
      roster,
      detail: { contact: { ...ROSTER[3], custom: { referred_by: 'Word of mouth' } }, deals: [], timeline: [],
        custom_fields: [{ key: 'referred_by', label: 'Referred by', type: 'text' }] },
      onPatch: (body) => {
        patched = body as Record<string, unknown>;
        // the persisted roster now carries the edit — the reload after save must show it
        const row = roster.find((c) => c.id === 'ct-marigold')!;
        Object.assign(row, { name: patched.name, email: patched.email, phone: patched.phone, company: patched.company });
        return { status: 200, body: { data: row } };
      },
      writes,
    });
    await page.goto('/contacts.html');
    await expect(page.locator('tbody tr')).toHaveCount(5);

    await page.locator('[data-edit="ct-marigold"]').click();
    await expect(page.locator('#editDlg')).toBeVisible();
    // seeded from the record, custom fields included (Manage fields defines them here)
    await expect(page.locator('#e-name')).toHaveValue('Marigold Smith');
    await expect(page.locator('#e-email')).toHaveValue('marigold@example.com');
    await expect(page.locator('#e-phone')).toHaveValue('(310) 555-0134');
    await expect(page.locator('#e-company')).toHaveValue('Smith & Co');
    await expect(page.locator('#e-custom [data-cf="referred_by"]')).toHaveValue('Word of mouth');
    await expect(page.locator('#e-name')).toBeFocused();   // the form has opened: it puts the cursor in Name 20 ms after it fills in, and typing elsewhere before that went into Name

    await page.locator('#e-name').fill('Marigold Smyth');
    await page.locator('#e-company').fill('Smyth & Co');
    await page.locator('#e-custom [data-cf="referred_by"]').fill('Referral from Jordan');
    await page.locator('#e-save').click();

    await expect(page.locator('#editDlg')).toBeHidden();
    expect(patched).toEqual({
      name: 'Marigold Smyth', email: 'marigold@example.com', phone: '(310) 555-0134', company: 'Smyth & Co',
      custom: { referred_by: 'Referral from Jordan' },
      // item 89: the job title, second phone, address and tags save with the rest (empty here), and
      // "How did they find you?" too, once the record's own read has said what it is
      phone2: '', job_title: '', address: { street: '', city: '', state: '', zip: '' }, tags: [], found_via: '',
    });
    // it PERSISTS: the roster reloads and reads back the saved name
    await expect(page.locator('tbody')).toContainText('Marigold Smyth');
    await expect(page.locator('tbody')).not.toContainText('Marigold Smith');
    expect(writes.filter((w) => w.startsWith('PATCH'))).toHaveLength(1);
  });

  test('a rejected edit NAMES the reason and keeps the dialog open', async ({ page }) => {
    await pinTable(page);
    await installApp(page);
    await mockContacts(page, {
      onPatch: () => ({ status: 409, body: { error: 'email_taken', message: 'Another contact already uses that email.' } }),
    });
    await page.goto('/contacts.html');
    await page.locator('[data-edit="ct-jordon"]').click();
    await expect(page.locator('#editDlg')).toBeVisible();
    await expect(page.locator('#e-name')).toBeFocused();   // the form has opened: it puts the cursor in Name 20 ms after it fills in, and typing elsewhere before that went into Name
    await page.locator('#e-email').fill('jordan.ellis@example.com');
    await page.locator('#e-save').click();
    // the server's own words, not a generic "that didn't save"
    await expect(page.locator('.dds-toast, #toast').filter({ hasText: 'Another contact already uses that email.' }).first()).toBeVisible();
    await expect(page.locator('#editDlg')).toBeVisible();
    await expect(page.locator('#e-save')).toBeEnabled();
  });

  test('a contact with no name and no email is refused before any request', async ({ page }) => {
    await pinTable(page);
    await installApp(page);
    const writes: string[] = [];
    await mockContacts(page, { writes });
    await page.goto('/contacts.html');
    await page.locator('[data-edit="ct-jordon"]').click();
    await expect(page.locator('#e-name')).toBeFocused();   // the form has opened: it puts the cursor in Name 20 ms after it fills in, and typing elsewhere before that went into Name
    await page.locator('#e-name').fill('');
    await page.locator('#e-email').fill('');
    await page.locator('#e-save').click();
    await expect(page.locator('.dds-toast, #toast').filter({ hasText: 'A contact needs a name or an email.' }).first()).toBeVisible();
    expect(writes).toEqual([]);
  });
});

test.describe('Contacts — removing a contact', () => {
  test('a contact with NOTHING attached deletes on a plain confirm', async ({ page }) => {
    await pinTable(page);
    await installApp(page);
    const writes: string[] = [];
    await mockContacts(page, {
      writes,
      onDelete: (_id, confirmed) => confirmed
        ? { status: 200, body: { data: { ok: true, deleted: true, name: 'Jordon Ellis', kept_items: [] } } }
        : { status: 409, body: NO_HISTORY },
    });
    await page.goto('/contacts.html');
    await expect(page.locator('tbody tr')).toHaveCount(5);

    await page.locator('[data-del="ct-jordon"]').click();
    await expect(page.locator('#delDlg')).toBeVisible();
    await expect(page.locator('#delBody')).toContainText('Remove Jordon Ellis?');
    // the confirm still tells the truth about what is (not) attached
    await expect(page.locator('#delBody')).toContainText('Nothing else in your workspace is attached to Jordon Ellis');
    await expect(page.locator('#delBody .delfacts')).toHaveCount(0);

    await page.locator('#del-go').click();
    await expect(page.locator('#delDlg')).toBeHidden();
    // gone from the roster — Eric ends up with ONE Jordan
    await expect(page.locator('tbody tr')).toHaveCount(4);
    await expect(page.locator('tbody')).not.toContainText('Jordon Ellis');
    await expect(page.locator('tbody')).toContainText('Jordan Ellis');
    // exactly two calls: the dry run, then the confirmed delete
    expect(writes).toEqual(['DELETE /sales/contacts/ct-jordon', 'DELETE /sales/contacts/ct-jordon?confirm=1']);
  });

  test('a contact WITH history is warned about by name, and nothing cascades', async ({ page }) => {
    await pinTable(page);
    await installApp(page);
    const writes: string[] = [];
    const allWrites: string[] = [];
    page.on('request', (r) => { if (r.method() !== 'GET' && r.url().includes('/functions/v1/presence')) allWrites.push(`${r.method()} ${new URL(r.url()).pathname.replace(/^.*\/functions\/v1\/presence/, '')}`); });
    await mockContacts(page, {
      writes,
      onDelete: (_id, confirmed) => confirmed
        ? { status: 200, body: { data: { ok: true, deleted: true, name: 'Jordan Ellis', kept_items: ['1 deal', '1 signed agreement', '1 paid invoice', '1 project'] } } }
        : { status: 409, body: HAS_HISTORY },
    });
    await page.goto('/contacts.html');
    await page.locator('[data-del="ct-jordan"]').click();

    await expect(page.locator('#delDlg')).toBeVisible();
    // it names WHAT is attached — not "Are you sure?"
    const facts = page.locator('#delBody .delfacts li');
    await expect(facts).toHaveCount(4);
    await expect(facts.nth(0)).toHaveText('1 deal');
    await expect(facts.nth(1)).toHaveText('1 signed agreement');
    await expect(facts.nth(2)).toHaveText('1 paid invoice');
    await expect(facts.nth(3)).toHaveText('1 project');
    // and it promises the history survives
    await expect(page.locator('#delBody')).toContainText('nothing is deleted with them');
    await expect(page.locator('#delBody')).toContainText('They became a customer');
    // nothing has been written yet — the dry run is a READ in disguise
    expect(writes).toEqual(['DELETE /sales/contacts/ct-jordan']);

    await page.locator('#del-go').click();
    await expect(page.locator('#delDlg')).toBeHidden();
    await expect(page.locator('tbody')).not.toContainText('Jordan Ellis');
    // the toast says what was KEPT
    await expect(page.locator('.dds-toast, #toast').filter({ hasText: 'their 1 deal, 1 signed agreement, 1 paid invoice, 1 project stayed' }).first()).toBeVisible();
    // NOTHING CASCADED: the only writes in the whole flow were the two contact calls
    expect(allWrites).toEqual(['DELETE /sales/contacts/ct-jordan', 'DELETE /sales/contacts/ct-jordan']);
  });

  test('backing out of the confirm writes nothing at all', async ({ page }) => {
    await pinTable(page);
    await installApp(page);
    const writes: string[] = [];
    await mockContacts(page, { writes, onDelete: () => ({ status: 409, body: HAS_HISTORY }) });
    await page.goto('/contacts.html');
    await page.locator('[data-del="ct-jordan"]').click();
    await expect(page.locator('#delDlg')).toBeVisible();
    await page.locator('#del-cancel').click();
    await expect(page.locator('#delDlg')).toBeHidden();
    await expect(page.locator('tbody tr')).toHaveCount(5);
    expect(writes).toEqual(['DELETE /sales/contacts/ct-jordan']);   // the dry run only
  });

  test('a failed delete says what happened and never reads as success', async ({ page }) => {
    await pinTable(page);
    await installApp(page);
    await mockContacts(page, {
      onDelete: (_id, confirmed) => confirmed
        ? { status: 502, body: { error: 'write_failed', message: 'We couldn’t remove Jordan Ellis — the change didn’t reach the database (502). Nothing was deleted; please try again.' } }
        : { status: 409, body: HAS_HISTORY },
    });
    await page.goto('/contacts.html');
    await page.locator('[data-del="ct-jordan"]').click();
    await page.locator('#del-go').click();
    // the dialog STAYS open, carrying the reason — a closed dialog would read as done
    await expect(page.locator('#delDlg')).toBeVisible();
    await expect(page.locator('#delBody [role="alert"]')).toContainText('Jordan Ellis was NOT removed');
    await expect(page.locator('#delBody [role="alert"]')).toContainText('didn’t reach the database (502)');
    await expect(page.locator('#del-go')).toHaveText('Try again');
    await expect(page.locator('tbody')).toContainText('Jordan Ellis');
  });

  test('a removed contact stays gone from the roster AND from search', async ({ page }) => {
    await pinTable(page);
    await installApp(page);
    await mockContacts(page, {
      roster: ROSTER.map((c) => ({ ...c })),
      onDelete: (_id, confirmed) => confirmed
        ? { status: 200, body: { data: { ok: true, deleted: true, kept_items: [] } } }
        : { status: 409, body: NO_HISTORY },
    });
    await page.goto('/contacts.html');
    await page.locator('[data-del="ct-jordon"]').click();
    await page.locator('#del-go').click();
    await expect(page.locator('tbody tr')).toHaveCount(4);
    // search finds the survivor and never the removed row
    await page.locator('#q').pressSequentially('elli');
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await expect(page.locator('tbody tr').first()).toContainText('Jordan Ellis');
    // a full reload re-reads the server, which no longer lists them
    await page.goto('/contacts.html');
    await expect(page.locator('tbody tr')).toHaveCount(4);
    await expect(page.locator('#main')).not.toContainText('Jordon Ellis');
  });
});

test.describe('Contacts — the possible-duplicate hint', () => {
  test('the roster asks for hints and flags the pair, saying why', async ({ page }) => {
    await pinTable(page);
    await installApp(page);
    const asked = page.waitForRequest((r) => r.method() === 'GET' && /\/sales\/contacts\?/.test(r.url()) && r.url().includes('dupes=1'));
    await mockContacts(page);
    await page.goto('/contacts.html');
    await asked;
    const flags = page.locator('.dupflag');
    await expect(flags).toHaveCount(2);            // the two Jordans, nobody else
    await expect(flags.first()).toHaveText('possible duplicate');
    await expect(page.locator('tr[data-open="ct-jordan"] .dupflag')).toHaveAttribute('title', /Jordon Ellis — same phone number and same name/);
    await expect(page.locator('tr[data-open="ct-marigold"] .dupflag')).toHaveCount(0);
  });
});

// ── Eric works from his phone ────────────────────────────────────────────────
// At ≤759px the roster defaults to CARDS (the table would need sideways
// scrolling to reach a last-column action). The viewport is pinned explicitly so
// this holds in every project, not only the mobile one. No display is pinned in
// localStorage here — the default is exactly what's being tested.
test.describe('Contacts — reachable at 390px', { tag: '@touch' }, () => {
  // hasTouch as well as the viewport: the desktop project has no touch context,
  // and these actions have to be TAPPABLE, not merely clickable.
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('Edit and Delete are on the card, inside the viewport, and both work', async ({ page }) => {
    await installApp(page);
    await mockContacts(page, {
      onDelete: (_id, confirmed) => confirmed
        ? { status: 200, body: { data: { ok: true, deleted: true, kept_items: [] } } }
        : { status: 409, body: NO_HISTORY },
    });
    await page.goto('/contacts.html');
    await expect(page.locator('.c[data-open]')).toHaveCount(5);      // cards, not the wide table
    await expect(page.locator('tbody tr')).toHaveCount(0);

    const card = page.locator('.c[data-open="ct-jordon"]');
    const edit = card.locator('[data-edit]');
    const del = card.locator('[data-del]');
    await expect(edit).toBeVisible();
    await expect(del).toBeVisible();
    // genuinely reachable: inside the 390px viewport, and a real tap target
    for (const btn of [edit, del]) {
      const box = (await btn.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
      expect(box.height).toBeGreaterThanOrEqual(40);                 // ≥ the 40px tap-target floor
    }

    // the edit dialog opens and its Save is tappable (the SS6 phone-dialog pin)
    await edit.tap();
    await expect(page.locator('#editDlg')).toBeVisible();
    // the dialog opens on a spinner and swaps in the fields once the contact
    // read lands — Save exists only from then on (boundingBox does not wait)
    await expect(page.locator('#e-save')).toBeVisible();
    const save = (await page.locator('#e-save').boundingBox())!;
    expect(save.y + save.height).toBeLessThanOrEqual(844);
    await page.locator('#e-cancel').tap();

    // and the delete confirm reaches its own button
    await del.tap();
    await expect(page.locator('#delDlg')).toBeVisible();
    const go = (await page.locator('#del-go').boundingBox())!;
    expect(go.y + go.height).toBeLessThanOrEqual(844);
    await page.locator('#del-go').tap();
    await expect(page.locator('.c[data-open]')).toHaveCount(4);
  });
});

// ── Keyboard on a card (Nov 2026) ─────────────────────────────────────────────
// A card opens the contact's record on Enter or Space — and it did that for
// Enter on the email or phone link inside it too, so the link went to crm.html
// instead of starting an email or a call. Links and buttons in a card act for
// themselves now, as the table rows' always have. Keys only. Since sales item 366
// the name is the card's own button, and the card itself is no longer one.
test.describe('Contacts — keyboard on a card', () => {
  test('Enter on the card’s email or phone link follows the link; only their name opens the record', async ({ page }) => {
    await page.addInitScript(() => { try { localStorage.setItem('dds-display:contacts', 'cards'); } catch { /* denied */ } });
    await installApp(page);
    await mockContacts(page);
    const records: string[] = [];
    await page.route(/\/crm\.html\?/, (route) => {
      records.push(route.request().url());
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Record</title>' });
    });
    await page.goto('/contacts.html');
    const card = page.locator('.c[data-open="ct-marigold"]');
    await expect(card).toBeVisible();
    // Note each link click once the card has had its turn — and whether the page
    // stopped it — then stop it here, so mailto: and tel: never reach the
    // computer's own mail and phone apps.
    await page.evaluate(() => {
      const w = window as unknown as { __links: string[] };
      w.__links = [];
      document.addEventListener('click', (e) => {
        const a = (e.target as Element).closest('a');
        if (!a) return;
        w.__links.push((e.defaultPrevented ? 'stopped ' : '') + a.getAttribute('href'));
        e.preventDefault();
      });
    });
    for (const link of [card.locator('.contact a[href^="mailto:"]'), card.locator('.contact a[href^="tel:"]')]) {
      await link.focus();
      await page.keyboard.press('Enter');
      await page.keyboard.press(' ');   // Space doesn't follow a link, and doesn't open the record either
      await expect(link).toBeFocused();
    }
    await expect.poll(() => page.evaluate(() => (window as unknown as { __links: string[] }).__links))
      .toEqual(['mailto:marigold@example.com', 'tel:3105550134']);
    expect(records).toEqual([]);
    await expect(page).toHaveURL(/\/contacts\.html$/);
    // their name opens the record
    await card.getByRole('button', { name: 'Open Marigold Smith' }).focus();
    await page.keyboard.press('Enter');
    await page.waitForURL(/\/crm\.html\?contact=ct-marigold&tab=details/);
  });
});

// A list of fields that couldn't be read counted as "no fields yet": Manage fields opened with one empty row, and saving there
// took away every field of the studio's own, and with them the values each contact had.
test.describe('Contacts — Manage fields', () => {
  const OWN = [{ key: 'birthday', label: 'Birthday', type: 'date', choices: [] }, { key: 'size', label: 'Team size', type: 'number', choices: [] }];
  /** The fields as the server has them. `line.no` answers a read with a fault; `line.hold` keeps it waiting until `go()`. */
  async function opened(page: Page) {
    const line = { no: false, hold: false }, held: (() => void)[] = [], puts: unknown[] = [];
    let list: unknown[] = OWN;
    await pinTable(page); await installApp(page); await mockContacts(page);
    await page.route(/\/functions\/v1\/presence\/sales\/contacts\/fields/, async (route: Route) => {
      const send = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      if (route.request().method() === 'PUT') { const b = route.request().postDataJSON(); puts.push(b); list = b.fields; return send(200, { data: list }); }
      if (line.hold) await new Promise<void>((ok) => held.push(ok));
      return line.no ? send(502, { error: 'read_failed', message: 'We couldn’t load everything we needed just now, so we stopped there. Please try again in a moment.' }) : send(200, { data: list });
    });
    await page.goto('/contacts.html');
    await expect(page.locator('#main [data-edit]').first()).toBeVisible();
    return { line, held, puts, go: () => { line.hold = false; held.splice(0).forEach((f) => f()); } };
  }
  const labels = (page: Page) => page.locator('#fieldsRows .fr-label').evaluateAll((boxes) => boxes.map((b) => (b as HTMLInputElement).value));

  test('fields that can’t be read never open as “none yet”: it says so, and the next press opens them all', async ({ page }) => {
    const { line, puts } = await opened(page);
    line.no = true;
    await (await headerAction(page, '#manageFields')).click();
    await expect(page.locator('.dds-toast')).toContainText('We couldn’t load your fields just now. Try again in a moment.');
    await expect(page.locator('#fieldsDlg')).toBeHidden();
    line.no = false;
    await (await headerAction(page, '#manageFields')).click();
    await expect(page.locator('#fieldsDlg')).toBeVisible();
    expect(await labels(page)).toEqual(['Birthday', 'Team size']);
    // opened once already and then unreadable: the list it had then may be an old one, so that isn't offered either
    await page.locator('#fields-cancel').click();
    line.no = true;
    await (await headerAction(page, '#manageFields')).click();
    await expect(page.locator('.dds-toast').last()).toContainText('We couldn’t load your fields just now.');
    await expect(page.locator('#fieldsDlg')).toBeHidden();
    expect(puts).toEqual([]);
  });

  test('pressed again while a slow line reads them: it opens once, and keeps what is typed by then', async ({ page }) => {
    const { line, held, go } = await opened(page);
    line.hold = true;
    await page.evaluate(() => { const b = document.getElementById('manageFields')!; b.click(); b.click(); });
    await expect.poll(() => held.length).toBe(2);
    held.shift()!();
    await expect(page.locator('#fieldsDlg')).toBeVisible();
    await page.locator('#fieldsRows .fr-label').first().fill('Date of birth');
    const second = page.waitForResponse(/\/sales\/contacts\/fields/);
    go(); await second; await settled(page);
    await expect(page.locator('.dds-toast')).toHaveCount(0);
    expect(await labels(page)).toEqual(['Date of birth', 'Team size']);
  });

  test('read there after an import that couldn’t: the next import has them among its columns, and no longer says they are missing', async ({ page }) => {
    const { line } = await opened(page);
    line.no = true;
    await (await headerAction(page, '#importCsv')).click();
    const sheet = page.locator('#csvZone');
    await expect(sheet).toContainText('Your own fields didn’t load, so they aren’t among the columns');
    await sheet.locator('.dds-csvx').click();
    line.no = false;
    await (await headerAction(page, '#manageFields')).click();
    await page.locator('#fieldsForm').getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('#fieldsDlg')).toBeHidden();
    await (await headerAction(page, '#importCsv')).click();
    await expect(sheet).toContainText('Bring a list from anywhere');
    await expect(sheet).not.toContainText('Your own fields didn’t load');
  });
});

test.describe('Contacts — studio scope is not regressed', () => {
  test('scoped into a client the page still says contacts are studio-level, with no row actions', async ({ page }) => {
    await installApp(page);
    await page.route(/\/functions\/v1\/presence\/sales\/contacts/, (route: Route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [] }) }));
    await page.goto('/contacts.html?client=site-acme');
    await expect(page.locator('#main')).toContainText('Contacts live at the studio level.');
    await expect(page.locator('[data-edit], [data-del]')).toHaveCount(0);
    await expect(page.locator('a[data-noscope]')).toHaveAttribute('href', '/contacts.html');
  });
});

// ── Add a customer saves the customer and nothing else (builder item 241) ──
// The work-type dropdown (and with it Eric's external-client case, "their site being on
// another platform to track") left the box: their website is its own step on their profile,
// where "Their site lives somewhere else?" keeps the address (customers-241.spec.ts).
test.describe('Contacts — Add a customer saves the customer', () => {
  test('no work type, no website address, no plan: the box saves who they are', async ({ page }) => {
    await installApp(page);
    await mockContacts(page);
    let posted: Record<string, unknown> | null = null;
    await page.route(/\/functions\/v1\/presence\/sales\/customers/, (route: Route) => {
      posted = route.request().postDataJSON();
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { mode: 'save', saved: true, created: true, client_id: 'cccccccc-7777-4777-8777-cccccccccccc' } }) });
    });
    await page.goto('/contacts.html');
    await (await headerAction(page, '#addCust')).click();
    await expect(page.locator('#custDlg')).toBeVisible();
    await expect(page.locator('#cu-name')).toBeFocused();
    await expect(page.locator('#cu-edition, #cu-website, #cu-kit')).toHaveCount(0);
    await page.locator('#cu-name').fill('Jane Doe');
    await page.locator('#cu-biz').fill('Acme Bakery');
    await page.locator('#cu-email').fill('jane@acmebakery.com');
    await page.locator('#cu-submit').click();
    await expect(page.locator('#cust-done')).toContainText('Saved to your customers');
    expect(posted).toEqual({ mode: 'connect', save: true, name: 'Jane Doe', business_name: 'Acme Bakery', email: 'jane@acmebakery.com' });
  });
});
