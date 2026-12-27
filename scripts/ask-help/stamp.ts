// ── Builder item 797: set the ?v= of show-me.js and ask-help.js wherever they are loaded ─────────
//   deno run --allow-read --allow-write scripts/ask-help/stamp.ts
// A browser keeps a page script for a day (_headers: /*.js), so a changed script needs a new ?v=
// where it is loaded. Each file's ?v= is the first 8 hex of its own SHA-256: show-me.js first,
// because ask-help.js names show-me.js's version inside it. Run after changing any of them, then
// commit what it wrote. tests/presence/help_ask_797_test.mjs fails until it has run.
// The import sheet is stamped here too (builder items 795 and 1048): shell.js fetches import-sheet.js, and that
// fetches excel-reader.js for an Excel file, so excel-reader.js comes first, as show-me.js does.
export const FILES = ['show-me.js', 'ask-help.js', 'excel-reader.js', 'import-sheet.js'] as const;
/** Every file that loads one of them. frame-r10's Ask for help button loads ask-help.js from shell.js. */
export const LOADERS = ['ask-help.js', 'import-sheet.js', 'shell.js', 'help.html'] as const;
const ROOT = new URL('../../', import.meta.url);
const read = (p: string) => Deno.readTextFileSync(new URL(p, ROOT));
const ref = (f: string) => new RegExp(`/${f.replace('.', '\\.')}\\?v=([0-9a-z]+)`, 'g');

export async function digest(text: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...h.slice(0, 4)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
/** The loads whose ?v= isn't the file's own, as "loader: file?v=x, wants y". Reads only. */
export async function behind(): Promise<string[]> {
  const out: string[] = [];
  for (const f of FILES) {
    const want = await digest(read(f));
    for (const p of LOADERS) for (const m of read(p).matchAll(ref(f))) if (m[1] !== want) out.push(`${p}: ${f}?v=${m[1]}, wants ${want}`);
  }
  return out;
}
/** How many places load each file. */
export function loads(f: string): number { return LOADERS.reduce((n, p) => n + [...read(p).matchAll(ref(f))].length, 0); }

if (import.meta.main) {
  for (const f of FILES) {
    const v = await digest(read(f));
    for (const p of LOADERS) {
      const was = read(p), now = was.replace(ref(f), `/${f}?v=${v}`);
      if (now !== was) Deno.writeTextFileSync(new URL(p, ROOT), now);
    }
    console.log(`${f}: ?v=${v} (${loads(f)} loads)`);
  }
}
