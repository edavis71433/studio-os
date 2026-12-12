// ── Builder item 325: copy the how-tos into howtos.js, and set its ?v= where it is loaded ──
//   deno run --allow-read --allow-write scripts/howtos/write.ts
// Run after changing supabase/functions/presence/lib/howtos.ts or howtos.js, then commit what it
// wrote. tests/presence/howtos_test.mjs fails until it has run. The pictures are a separate step:
//   HOWTOS_SHOOT=1 npx playwright test -c scripts/howtos/playwright.config.ts
import { HOWTOS } from '../../supabase/functions/presence/lib/howtos.ts';
import { withBlock, version, LOADERS, REF } from './copy.ts';

const ROOT = new URL('../../', import.meta.url);
const read = (p: string) => Deno.readTextFileSync(new URL(p, ROOT));
const write = (p: string, s: string) => Deno.writeTextFileSync(new URL(p, ROOT), s);

const js = withBlock(read('howtos.js'), HOWTOS);
write('howtos.js', js);
const v = await version(js);
for (const p of LOADERS) {
  const s = read(p);
  if (!s.match(REF)) throw new Error(`${p} doesn’t load /howtos.js?v=…`);   // match, not test: REF is global
  write(p, s.replace(REF, `/howtos.js?v=${v}`));
}
console.log(`howtos.js: ${HOWTOS.length} how-tos, ?v=${v} in ${LOADERS.join(' and ')}`);
