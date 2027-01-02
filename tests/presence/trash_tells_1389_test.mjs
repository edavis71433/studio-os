// ── What Delete customer's box says about the email (builder item 1389) ─────────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/trash_tells_1389_test.mjs
// "Move it to the Trash" in Delete customer emails the site's owner at once, when the website was ever published. The customer's
// read carries the words for its box, from the same rule as the email (lib/site_trash.ts). Runs the real door on a made-up studio.
import { A, CU, CUST, PERSON, SITE_C, call, cors, done, fresh, ok, quiet, row } from './harbor_world.mjs';
const note = async () => { const r = await quiet(() => call(CU.handleCustomerRead(A().site, A().principal, CUST, cors))); return r.body?.data?.website?.trash_note; };
const TOLD = ' They’ll get an email right away saying you moved it to your trash, and bringing it back doesn’t undo that.';
const world = (published) => { fresh(); const s = row('presence_sites', SITE_C); s.client_id = CUST; s.last_published_at = published; row('presence_contacts', PERSON).client_id = CUST; };

world('2026-11-10T12:00:00Z');
ok('published, and they have an email: the box says they’ll get an email', await note() === TOLD, JSON.stringify(await note()));
row('clients', CUST).email = null; row('clients', CUST).contact_email = null; row('clients', CUST).contact_id = null;
ok('nobody was ever invited, and only their contact has an email: the press emails nobody, so nothing is said', await note() === '', JSON.stringify(await note()));
world(null);
ok('never published: nobody is emailed, so nothing is said', await note() === '', JSON.stringify(await note()));
done('WHAT DELETE CUSTOMER SAYS (builder 1389)');
