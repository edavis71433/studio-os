// ── Long names on the papers (sales items 574 and 575) ──
//   deno run --allow-read --allow-env --allow-write tests/presence/pdf_long_names_574_test.mjs [folder to write the PDFs to]
// A signed agreement printed only the first line of a long name over "signed", and every paper printed a longish business name
// over the studio's own in the band at the top. Every paper is drawn here with short, long and very long names, and read back
// with the place of each piece of text. Every name is made up. Pure.
for (const [k, v] of Object.entries({ SUPABASE_URL: 'http://stub.local', SERVICE_ROLE_KEY: 'SERVICE-KEY', SUPABASE_ANON_KEY: 'ANON-KEY' })) Deno.env.set(k, v);
const P = '../../supabase/functions/presence';
const D = await import(`${P}/lib/doc_pdf.ts`);
const { textWidth } = await import(`${P}/lib/pdf.ts`);
let pass = 0, fail = 0;
const ok = (n, c, note) => { if (c) pass++; else fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${note === undefined || c ? '' : ' :: ' + JSON.stringify(note).slice(0, 700)}`); };
const windows = new TextDecoder('windows-1252');
const plain = (s) => windows.decode(Uint8Array.from([...s.matchAll(/\\([0-7]{3})|\\(.)|([^\\])/g)].map((m) => (m[1] ? parseInt(m[1], 8) : (m[2] || m[3]).charCodeAt(0)))));
const pages = (u8) => [...new TextDecoder().decode(u8).matchAll(/stream\n([\s\S]*?)\nendstream/g)].map((p) => [...p[1].matchAll(/^BT .*?\/(F\d) ([\d.]+) Tf ([\d.-]+) ([\d.-]+) Td \((.*)\) Tj ET$/gm)].map((m) => {
  const text = plain(m[5]), x = Number(m[3]), size = Number(m[2]);
  return { text, x, y: Number(m[4]), size, end: x + textWidth(text, m[1] === 'F2' ? 'B' : 'R', size) };
}));
/** Two pieces that touch, or one that runs off the paper's margins (54 to 558). */
const wrong = (u8) => pages(u8).flatMap((l, n) => [...l.flatMap((a, i) => l.slice(i + 1).filter((b) => Math.abs(a.y - b.y) < Math.min(a.size, b.size) * 0.7 && a.x < b.end + 4 && b.x < a.end + 4).map((b) => `page ${n + 1}: "${a.text}" on "${b.text}"`)),
  ...l.filter((t) => t.x < 53 || t.end > 559).map((t) => `page ${n + 1}: "${t.text}" ends at ${Math.round(t.end)}`)]);
const all = (u8) => pages(u8).flat().map((t) => t.text).join(' ');
const out = Deno.args[0], keep = (name, u8) => { if (out) Deno.writeFileSync(`${out}/${name}.pdf`, u8); return u8; };

const NAMES = { short: 'Juniper Floral', long: 'Smith & Daughters Plumbing and Heating, Inc.', longest: 'The Northside Neighborhood Association for Community Gardens, Play Streets and Summer Festivals, Inc.' };
const STUDIOS = { short: 'Brightline Studio', long: 'Brightline Digital Design and Photography Studio of Riverside', longest: 'Brightline Digital Design, Photography, Printing and Motion Picture Studio of Greater Riverside and the Valley' };
const AT = '2026-11-18T18:00:00Z', items = [{ label: 'Website design', qty: 1, unit_cents: 300000 }];
const papers = (studio, who, signer, both = 'Alex Rivera') => {
  const brand = { name: studio, accent: '#5b3fa0', accentDark: '#3d2a6e' }, ctx = { tz: 'America/Los_Angeles', billTo: { name: 'Nora Winter', company: who }, studio: { name: studio, email: 'hello@studio.example' } };
  const invoice = { number: 13, title: 'Website', amount_cents: 300000, purpose: 'service', status: 'open', due_date: '2026-12-01', created_at: AT }, body = 'PROJECT AGREEMENT\n\n1. SCOPE OF WORK\n\nThe studio builds the pages.\n\n' + Array.from({ length: 30 }, (_, i) => `${i + 2}. PART ${i + 2}\n\nBoth sides agree to this part of the work, as it is written here, and to nothing else beside it.`).join('\n\n');
  return {
    invoice: D.invoicePdf(invoice, brand, ctx), deposit: D.invoicePdf({ ...invoice, purpose: 'deposit', title: 'Deposit' }, brand, ctx), receipt: D.invoicePdf({ ...invoice, status: 'paid', paid_at: AT, paid_method: 'zelle' }, brand, ctx),
    proposal: D.proposalPdf({ title: 'Website', line_items: items, status: 'sent', created_at: AT }, brand, ctx), estimate: D.estimatePdf({ title: 'Website', line_items: items, status: 'sent', created_at: AT, number: 4 }, brand, ctx),
    statement: D.statementPdf({ from: '2026-01-01', to: '2026-12-31', opening: '$0.00', closing: '$3,000.00', lines: [], who, studio: ctx.studio, billTo: ctx.billTo, issued: 'Dec 22, 2026' }, brand),
    agreement: D.contractPdf({ title: 'Service agreement', body, status: 'signed', signer_name: signer, signer_email: 'nora@client.example', signed_at: AT, countersigned_name: both, countersigned_title: 'Owner', countersigned_at: AT, content_hash: 'd'.repeat(64) }, brand, ctx),
  };
};
for (const [s, studio] of Object.entries(STUDIOS)) for (const [w, who] of Object.entries(NAMES)) {
  const bad = Object.entries(papers(studio, who, 'Nora Winter')).flatMap(([k, u8]) => wrong(keep(`${k}-${s}-${w}`, u8)).map((x) => `${k}, ${x}`));
  ok(`575 a ${s} studio name and a ${w} client name: on all seven papers nothing stands on anything else, or runs off the page`, !bad.length, bad);
}
{
  const a = papers(STUDIOS.short, NAMES.short, 'Nora Winter'), b = papers(STUDIOS.short, NAMES.longest, 'Nora Winter');
  ok('575 a name that fits stays in the band', ['invoice', 'proposal', 'statement'].every((k) => pages(a[k])[0].some((t) => / FOR JUNIPER FLORAL/.test(t.text))));
  ok('575 one that doesn’t: the kind and the number stand alone, the studio’s name is whole, and the client’s is under Billed to', pages(b.invoice)[0].some((t) => t.text === 'INVOICE  #0013') && pages(b.invoice)[0].some((t) => t.text === STUDIOS.short && t.size === 12.5) && all(b.invoice).includes('The Northside Neighborhood Association'), pages(b.invoice)[0].slice(0, 6));
}
for (const name of ['Nora Winter', 'Maria Fernanda Gutierrez-Rodriguez', 'Alexandrina Wilhelmina Featherstonehaugh-Cholmondeley the Third', 'Bartholomew Maximilian Ferdinand Alexander Montgomery-Fitzgerald of the Northern Valleys, for and on behalf of Nora Ann']) {
  const u8 = keep(`signed-${name.length}`, papers(STUDIOS.short, NAMES.short, name, name).agreement), page = pages(u8).find((l) => l.some((t) => t.text === 'SIGNATURES')) || [];
  const top = page.find((t) => t.text === 'SIGNATURES')?.y ?? 0, mine = page.filter((t) => t.y < top && t.y > top - 54 && !/^FOR /.test(t.text)).sort((p, q) => q.y - p.y);
  const said = (side) => mine.filter((t) => (t.x > 300) === side).map((t) => t.text).join(' ');
  ok(`574 "${name.slice(0, 44)}" (${name.length} letters) is signed with the whole name, on both sides`, said(false) === name && said(true) === name && !wrong(u8).length, [said(false), said(true), wrong(u8)]);
}
console.log(`\n${pass} passed, ${fail} failed`); if (fail) Deno.exit(1);
