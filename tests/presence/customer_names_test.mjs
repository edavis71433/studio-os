// ── A customer's two names (sales review item 22, second half, Nov 2026) ─────
//   deno run --allow-read --allow-env --allow-net tests/presence/customer_names_test.mjs
// Live: "Larkspur Kitchen" on the deal, "Jordan Ellis" on the customer — the two
// never met. A customer now leads with the business and names the person.
const N = await import('../../supabase/functions/presence/lib/customer_names.ts');
let pass = 0, fail = 0; const failed = [];
const ok = (n, c) => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n); } };
const eq = (n, a, b) => ok(`${n} (got ${JSON.stringify(a)})`, JSON.stringify(a) === JSON.stringify(b));
const ROOT = new URL('../../', import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, ROOT));

eq('converted from a deal: the person is on the customer, the business on their site', N.customerNames({ clientName: 'Jordan Ellis', siteBusinessName: 'Larkspur Kitchen', contactName: 'Jordan Ellis', contactCompany: '' }), { name: 'Larkspur Kitchen', business_name: 'Larkspur Kitchen', person_name: 'Jordan Ellis' });
eq('no site yet: the contact\'s company is the business', N.customerNames({ clientName: 'Sam Rivera', contactName: 'Sam Rivera', contactCompany: 'Harbor Lane Bakery' }), { name: 'Harbor Lane Bakery', business_name: 'Harbor Lane Bakery', person_name: 'Sam Rivera' });
eq('added as a business with no contact: the customer\'s own name, no person invented', N.customerNames({ clientName: 'Northside Dental' }), { name: 'Northside Dental', business_name: '', person_name: '' });
eq('the person is never the same words as the business', N.customerNames({ clientName: 'Maple Street Studio', siteBusinessName: 'Maple Street Studio', contactName: '' , contactCompany: 'maple street studio' }), { name: 'Maple Street Studio', business_name: 'Maple Street Studio', person_name: '' });
// item 49 (Nov 8): a site name that only repeats the contact's name is a copy made at conversion, not a business
eq('a site name that repeats the contact is not a business', N.customerNames({ clientName: 'Maple Street Studio', siteBusinessName: 'Maple Street Studio', contactName: 'maple street studio' }), { name: 'Maple Street Studio', business_name: '', person_name: '' });
eq('a business on the site, a different name on the customer, no contact: that name is the person', N.customerNames({ clientName: 'Dana Lee', siteBusinessName: 'Willow Day Spa' }), { name: 'Willow Day Spa', business_name: 'Willow Day Spa', person_name: 'Dana Lee' });
eq('nothing known', N.customerNames({}), { name: 'Customer', business_name: '', person_name: '' });

// builder list item 179: the portal greets the person by their first name, from the studio's record
eq('greeting: the person on the record, first name only', N.greetingName(N.customerNames({ clientName: 'Jordan Ellis', siteBusinessName: 'Larkspur Kitchen', contactName: 'Jordan Ellis' })), 'Jordan');
eq('greeting: a record named for a person, with no business, is that person', N.greetingName(N.customerNames({ clientName: 'eric test' })), 'Eric');
eq('greeting: a business with no person behind it gets no name (Home just says good afternoon)', N.greetingName(N.customerNames({ clientName: 'Northside Dental', siteBusinessName: 'Northside Dental' })), '');
eq('greeting: an initial, an address or nothing is never a name', [N.greetingName({ person_name: 'j. smith' }), N.greetingName({ person_name: 'maria@example.com' }), N.greetingName({ name: 'Customer' }), N.greetingName(null)], ['', '', '', '']);
eq('greeting: a name already in capitals keeps them', N.greetingName({ person_name: 'McKenna Ruiz' }), 'McKenna');
const ws = read('supabase/functions/presence/routes/workspace.ts');
ok('greeting: /portal/context reads it beside the studio brand and hands it over', /const \[studio, clientFirstName, portalSettings\] = await Promise\.all\(/.test(ws) && /client_first_name: clientFirstName \|\| null/.test(ws) && /loadCustomerNames\(agencySiteId, \[\{ clientId, clientName: c\?\.name, customerSiteId: siteId \}\], read\)/.test(ws));

const cd = read('supabase/functions/presence/routes/client_delivery.ts');
// item 49 moved the reads into lib/customer_names.ts (loadCustomerNames) — see sales_batch11_test.mjs
ok('Customers reads the names through the shared reader and serves both', /loadCustomerNames\(String\(site\.id\)/.test(cd) && /business_name: clean\(names\.business_name, 200\),\s*person_name: clean\(names\.person_name, 200\),/.test(cd));
ok('the record header leads with the business and names the person', /header = \{ \.\.\.header, name: nm\.name \|\| header\.name, company: nm\.business_name, person: nm\.person_name/.test(read('supabase/functions/presence/routes/crm.ts')) && /if\(hd\.person\)bits\.push\(esc\(hd\.person\)\);/.test(read('crm.html')));
ok('Customers shows the person under the business, and search finds either', /c\.person_name\?`<span class="pn">/.test(read('customers.html')) && /String\(c\.person_name\|\|''\)\.toLowerCase\(\)\.includes\(q\)/.test(read('customers.html')));

// ── sales item 285: one name per customer site, for Changes and Monthly reports ──
// Live: one customer was "msp" on Changes and "f" on Home; another "Claud Beltran" and "Bacchus
// Kitchen + Wine Bar". Every page now names a customer's site the way Home and Customers do.
{
  const STUDIO = '11111111-1111-4111-8111-111111111111', S1 = '22222222-2222-4222-8222-222222222222', S2 = '33333333-3333-4333-8333-333333333333', OWN = '44444444-4444-4444-8444-444444444444';
  const C1 = 'aaaaaaaa-0000-4000-8000-000000000001', C2 = 'aaaaaaaa-0000-4000-8000-000000000002', K1 = 'bbbbbbbb-0000-4000-8000-000000000001', K2 = 'bbbbbbbb-0000-4000-8000-000000000002';
  const asked = [];
  const fake = async (path) => {
    asked.push(path.split('?')[0]);
    if (path.startsWith('presence_service_links?')) return [{ agency_site_id: STUDIO, customer_site_id: S1, customer_client_id: C1 }, { agency_site_id: STUDIO, customer_site_id: S2, customer_client_id: C2 }];
    if (path.startsWith('clients?')) return [{ id: C1, name: 'f' }, { id: C2, name: 'Claud Beltran' }];
    if (path.startsWith('presence_identity?')) return [{ site_id: S1, business_name: 'msp' }, { site_id: S2, business_name: 'Claud Beltran' }];
    if (path.startsWith('presence_deals?')) return [{ converted_client_id: C2, contact_id: K2 }];
    if (path.startsWith('presence_contacts?') && path.includes('client_id=in.')) return [{ id: K1, client_id: C1, name: 'f', company: '' }];
    if (path.startsWith('presence_contacts?')) return [{ id: K2, client_id: C2, name: 'Claud Beltran', company: 'Bacchus Kitchen + Wine Bar' }];
    return [];
  };
  const names = await N.customerNamesBySite([S1, S2, OWN], fake);
  eq('285: each customer site by the name Home gives it: the business first', names, { [S1]: 'msp', [S2]: 'Bacchus Kitchen + Wine Bar' });
  ok('285: a site with no customer behind it (the studio\'s own) is left to its own name', !(OWN in names));
  eq('285: nothing asked for, nothing read', await N.customerNamesBySite([], async () => { throw new Error('no read'); }), {});
  eq('285: a failed read leaves every site to its own name', await N.customerNamesBySite([S1], async () => { throw new Error('down'); }), {});
  const R = await import('../../supabase/functions/presence/agency/monthly_reports.ts');
  const rows = R.reportRows({ ids: [S1, S2], sites: [{ id: S1, client_id: C1, status: 'live', last_published_at: '2026-11-01T00:00:00Z' }, { id: S2, client_id: C2, status: 'live', last_published_at: '2026-11-01T00:00:00Z' }],
    names: [{ site_id: S1, business_name: 'msp' }, { site_id: S2, business_name: 'Claud Beltran' }], display: names, clients: [{ id: C1, name: 'f' }, { id: C2, name: 'Claud Beltran' }], settings: [], suppressed: {} });
  eq('285: Monthly reports lists them by the same names', rows.map((r) => r.name), ['Bacchus Kitchen + Wine Bar', 'msp']);
  const cl = read('supabase/functions/presence/routes/change_log.ts');
  ok('285: the change log names sites through the same reader', /customerNamesBySite\(siteIds,/.test(cl) && /for \(const \[id, n\] of Object\.entries\(display\)\) if \(n\) name\.set\(id, n\);/.test(cl));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log('Failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
