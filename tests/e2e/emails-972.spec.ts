import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Builder item 972: the emails on a phone. A map link pasted into a message made the email far wider than the
// phone, and the small print was too pale. Drawn here at the width of a phone and of a small one: nothing wider
// than the screen, no short word cut in two ("Servic" with an "e" under it), and small print that can be read.
// The emails are tests/e2e/fixtures/emails-972/*.html, written by tests/presence/emails_972_test.mjs from the
// app's own senders, which fails when one of them is no longer what the app writes.
const FIX = (name: string) => readFileSync(join(__dirname, 'fixtures/emails-972', `${name}.html`), 'utf8');
const EMAILS = {
  message: 'a client’s message with a map link in it',
  records: 'the records to add, with a long value beside a short label',
  invitation: 'an invitation',
  alert: 'a security alert, with a long address beside its label',
  tools: 'the free tools’ alert, with a map link typed into the form',
};

for (const [name, what] of Object.entries(EMAILS)) {
  test(`${what}: as wide as the phone, no short word cut, small print that can be read`, async ({ page }) => {
    for (const width of [375, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await page.setContent(FIX(name));
      const seen = await page.evaluate(() => {
        const cut: string[] = [];
        const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let node = walk.nextNode(); node; node = walk.nextNode()) {
          for (const m of (node.textContent || '').matchAll(/[^\s\-–—/]+/g)) {
            if (m[0].length >= 20) continue;   // a long word may break: that is what keeps the email in the phone
            const r = document.createRange();
            r.setStart(node, m.index!); r.setEnd(node, m.index! + m[0].length);
            const lines = new Set([...r.getClientRects()].filter((b) => b.width > 0).map((b) => Math.round(b.top)));
            const before = (node.textContent || '')[m.index! - 1], after = (node.textContent || '')[m.index! + m[0].length];
            const partOfLong = [before, after].some((c) => c && /[\-–—/]/.test(c));   // "https://maps.example/…": a piece of a long word
            if (lines.size > 1 && !partOfLong) cut.push(m[0]);
          }
        }
        return { page: document.documentElement.scrollWidth, screen: window.innerWidth, cut };
      });
      expect(seen.page, `${name} at ${width}`).toBeLessThanOrEqual(seen.screen);
      expect(seen.cut, `${name} at ${width}: words cut in two`).toEqual([]);
    }
    const pale = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
    expect(pale.violations.flatMap((v) => v.nodes.map((n) => n.html.slice(0, 160)))).toEqual([]);
  });
}
