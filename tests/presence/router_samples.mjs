// ── Every route the presence router names, as sample addresses (not a test itself) ──────────
// The router's own way of writing a route: route === '…', route.startsWith('…') and its regular
// expressions, each turned into addresses a request can be sent to (an id becomes a real uuid).
// The sampler is tests/presence/designer_role_test.mjs's (builder item 220), shared here so a suite
// can walk the real router with every route it holds, not a list kept by hand (round eight: the
// coordinator's review of PR 697 asked the domain holds be checked that way).
const ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
function expand(src) {
  let i = 0;
  const cls = (c, n) => (/0-9a-f-/.test(c) && n === 36 ? ID : (/a-z/.test(c) ? 'a' : /A-Z/.test(c) ? 'A' : '1').repeat(Math.max(1, n)));
  function seq() {
    let outs = [''];
    while (i < src.length && src[i] !== ')' && src[i] !== '|') {
      let atom;
      const c = src[i];
      if (c === '(') { i++; if (src.startsWith('?:', i)) i += 2; atom = alt(); if (src[i] !== ')') throw new Error('unbalanced: ' + src); i++; }
      else if (c === '[') { const j = src.indexOf(']', i); const k = src.slice(i, j + 1); i = j + 1; let n = 1; if (src[i] === '{') { const e = src.indexOf('}', i); n = Number(src.slice(i + 1, e).split(',')[0]); i = e + 1; } else if (src[i] === '+') { i++; n = 6; } atom = [cls(k, n)]; }
      else if (c === '\\') { const e = src[i + 1]; i += 2; atom = [e === 'd' ? '1' : e === 'w' ? 'a' : e]; if (src[i] === '+') i++; }
      else { i++; atom = [c]; }
      if (src[i] === '?') { i++; atom = ['', ...atom]; }
      const next = []; for (const a of outs) for (const b of atom) next.push(a + b); outs = next.slice(0, 400);
    }
    return outs;
  }
  function alt() { const out = [...seq()]; while (src[i] === '|') { i++; out.push(...seq()); } return out; }
  return alt();
}

/** Every sample address after `fromLine` in index.ts, to the router's "No route" answer. */
export function routerSamples(fromLine) {
  const idx = Deno.readTextFileSync(new URL('../../supabase/functions/presence/index.ts', import.meta.url));
  const at = idx.indexOf(fromLine);
  const end = idx.indexOf('return json({ error: \'not_found\', message: `No route for ${method} ${route}.` }, 404, cors);');
  if (at < 0 || end < at) throw new Error('router_samples: the router region was not found');
  const region = idx.slice(at, end);
  const out = new Set();
  for (const m of region.matchAll(/route === '([^']+)'/g)) out.add(m[1]);
  for (const m of region.matchAll(/route\.startsWith\('([^']+)'\)/g)) { out.add(m[1]); out.add(m[1].replace(/\/$/, '') + '/' + ID); }
  for (const m of region.matchAll(/(?:route\.match\(|^|[^\w.])\/\^((?:\\\/|[^/\n])+)\$\/(?:\.test\(route\)|\))/gm)) for (const p of expand(m[1])) if (p.startsWith('/')) out.add(p);
  return [...out];
}
