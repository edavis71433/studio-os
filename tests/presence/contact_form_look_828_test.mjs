// ── Builder item 828 (live checks, Dec 21): the Contact page's own form looks like the site's other forms ───────────
//   deno run --allow-read --allow-env --allow-net tests/presence/contact_form_look_828_test.mjs
// The "Send us a message" form drawn on Contact looked unlike the forms a page's Form sections draw: it had the
// template's bare fields, not the forms' own (the same padding, border, corners and focus ring). It now wears the same
// class as theirs, so the stylesheet's field rules for forms draw its boxes, and so does a health practice's "Request
// a call back". It adds no style block to the page, which keeps the Contact page in its weight (builder item 211).
// Made-up businesses only (the shared fixture).
import { installFakePostgrest } from './fake_pgrst.mjs';

installFakePostgrest();
const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

const { renderSnapshot } = await import('../../supabase/functions/presence/lib/render.ts');
const { FORM_CSS } = await import('../../supabase/functions/presence/lib/forms.ts');
const { fullFixture, TEMPLATES } = await import('./full_fixture.mjs');
const SITE = { baseUrl: 'https://maple.example', formEndpoint: 'https://db.example.supabase.co/functions/v1/presence/forms/5e000000-0000-4000-8000-000000000828' };
const formTag = (html, words) => { const at = html.indexOf(words); const open = html.lastIndexOf('<form', at); return at > 0 && open >= 0 ? html.slice(open, html.indexOf('>', open) + 1) : ''; };
const css = (files) => Object.entries(files).filter(([k]) => /^assets\/site-[0-9a-f]+\.css$/.test(k) || k === 'assets/site.css').map(([, v]) => String(v)).join('\n');

for (const slug of TEMPLATES) {
  const files = await renderSnapshot(fullFixture(slug), SITE);
  const contact = String(files['contact/index.html'] || '');
  const tag = formTag(contact, 'Send us a message');
  ok(`${slug}: the Contact form wears the forms' own class`, /class="card presence-form"/.test(tag), tag);
  ok(`${slug}: …and adds no style block of its own to the page`, !contact.includes(FORM_CSS));
  ok(`${slug}: …and the site's stylesheet has the forms' field rules`, css(files).includes('.presence-form input:not([type=checkbox])'));
  ok(`${slug}: it still posts as the contact form, with its one-of rule`, tag.includes(`action="${SITE.formEndpoint}"`) && tag.includes('data-one-of="email phone"') && contact.includes('name="form_kind" value="contact"'));
}
{
  const fx = fullFixture('aurora'); fx.content.settings = { ...fx.content.settings, industry: 'dental' };
  const contact = String((await renderSnapshot(fx, SITE))['contact/index.html'] || '');
  const tag = formTag(contact, 'Request a call back');
  ok('a health practice’s call back form wears it too', /class="card presence-form"/.test(tag) && !contact.includes(FORM_CSS), tag);
}

const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
if (failed) Deno.exit(1);
