// ── Sales item 489: a retainer's receipt writes the work's name as it is ──
//   deno run --allow-read --allow-env --allow-net tests/presence/receipt_name_489_test.mjs
// The name was made safe twice, so the client of "Smith & Sons" read "Smith &amp; Sons" on every receipt. It is made
// safe once now, and a name with < and & in it still can't become markup. The charge is recorded through the real code,
// the mail service and the database are stand-ins. Every name and number is made up.
import { SITE_A, DEAL_NEW, rid, db, net, mod, ok, done, quiet, fresh } from './harbor_world.mjs';
const { recordRetainerCharge } = await mod('commerce/retainers.ts');
const { htmlToPlainText } = await mod('commerce/account.ts');
let n = 0;
/** The receipt their charge sends, when the proposal they accepted has this name (none: no proposal). */
async function receipt(title) {
  fresh(); n++;
  if (title) db.tables.presence_proposals.push({ id: rid('4', n), site_id: SITE_A, deal_id: DEAL_NEW, title, status: 'accepted', line_items: [], page: null, deleted_at: null, created_at: '2026-12-10T18:00:00Z' });
  await quiet(() => recordRetainerCharge({ id: 'in_' + n, amount_paid: 15000, status_transitions: { paid_at: 1798000000 } }, { dealId: DEAL_NEW, siteId: SITE_A, interval: 'month', fallbackCents: 15000 }));
  const mail = net.emails[0];
  return mail ? { ...mail, read: htmlToPlainText(mail.html) } : { html: '', read: '', subject: '' };
}
const cell = (html) => (html.match(/>Retainer<\/td><td[^>]*>([\s\S]*?)<\/td>/) || [])[1] || '';
{
  const r = await receipt('Smith & Sons website');
  ok('the client reads the name as it is', cell(r.html) === 'Smith &amp; Sons website' && r.read.includes('Smith & Sons website') && !r.read.includes('&amp;'), cell(r.html));
}
{
  const r = await receipt('Care <plan> & "extras" <img src=x onerror=alert(1)>');
  ok('a name with < and & in it still can’t become markup', cell(r.html) === 'Care &lt;plan&gt; &amp; &quot;extras&quot; &lt;img src=x onerror=alert(1)&gt;' && !/<img src=x|<plan>/.test(r.html), cell(r.html));
}
{
  const r = await receipt('');
  ok('with no name for the work it says "Retainer", and never the deal’s own title', cell(r.html) === 'Retainer' && !r.html.includes('Pine Street Books website'), cell(r.html));
}
done('A RETAINER’S RECEIPT NAMES THE WORK (sales 489)');
