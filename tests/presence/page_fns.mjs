// ── A page's own functions, lifted out of the page to be tested (builder item 753) ──────────
// Not a test itself (the sweep runs *_test.mjs only). Pages have no build step, so a suite that
// wants to call a page's helper can't import it. Until Dec 13 three suites pasted the helpers into
// the test "word for word" and tested the paste; the pages moved on and the pastes didn't
// (today_home's moneyState knew nothing of refunds or disputes). This reads the page as it is,
// takes each named function or constant out by matching its braces (skipping strings, template
// text, comments and regular expressions), and runs them together, so a suite always tests the
// code the page runs. A name the page no longer has throws, naming it, and fails the suite.
//
//   import { liftFrom } from './page_fns.mjs';
//   const { moneyState, invState } = liftFrom('client.html', ['moneyState', 'invState', 'PAID_PENDING'],
//     { scope: { ddsDate }, extra: 'function setPending(v){PAID_PENDING=v;}' });
//
// `scope` gives the page's globals the lifted code calls (shell-kit's ddsMoney, a stand-in icon
// helper); `extra` is code run beside the lifted code, for a setter of a page `let`. Each name
// lifted, and each function `extra` declares, comes back.

const ROOT = new URL('../../', import.meta.url);

// The page's code: a .js file whole, an .html page's inline scripts in order.
export function pageCode(file, root = ROOT) {
  const text = Deno.readTextFileSync(new URL(file, root));
  if (!/\.html?$/.test(file)) return text;
  const out = [];
  for (const m of text.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/g)) {
    const attrs = m[1] || '';
    if (/\ssrc=/.test(attrs) || /type="application\/(ld\+)?json"/.test(attrs)) continue;
    out.push(m[2]);
  }
  return out.join('\n;\n');
}

// Where the code at `i` stops being one token we must not look inside: a string, a template, a
// comment or a regular expression. Returns the index just after it, or -1 if `i` starts none.
function skipOpaque(code, i, prevSig) {
  const c = code[i], d = code[i + 1];
  if (c === '/' && d === '/') { const e = code.indexOf('\n', i); return e < 0 ? code.length : e; }
  if (c === '/' && d === '*') { const e = code.indexOf('*/', i + 2); return e < 0 ? code.length : e + 2; }
  if (c === '"' || c === "'") {
    for (let j = i + 1; j < code.length; j++) {
      if (code[j] === '\\') { j++; continue; }
      if (code[j] === c || code[j] === '\n') return j + 1;
    }
    return code.length;
  }
  if (c === '`') {
    for (let j = i + 1; j < code.length; j++) {
      if (code[j] === '\\') { j++; continue; }
      if (code[j] === '`') return j + 1;
      if (code[j] === '$' && code[j + 1] === '{') j = matchClose(code, j + 1) ;
    }
    return code.length;
  }
  // A slash starts a regular expression where a value is expected: after an operator, an opening
  // bracket, a comma, or a keyword such as return.
  if (c === '/' && (prevSig === '' || /[(,=:[!&|?{};+\-*%<>~^]$/.test(prevSig) || /\b(return|typeof|case|in|of|void)$/.test(prevSig))) {
    let inClass = false;
    for (let j = i + 1; j < code.length; j++) {
      const ch = code[j];
      if (ch === '\\') { j++; continue; }
      if (ch === '\n') return -1;   // not a regular expression after all: a division
      if (inClass) { if (ch === ']') inClass = false; continue; }
      if (ch === '[') { inClass = true; continue; }
      if (ch === '/') { let k = j + 1; while (/[a-z]/i.test(code[k] || '')) k++; return k; }
    }
    return -1;
  }
  return -1;
}

// The index of the bracket that closes the one at `open` ({, ( or [).
function matchClose(code, open) {
  const pairs = { '{': '}', '(': ')', '[': ']' };
  const stack = [];
  let prevSig = '';
  for (let i = open; i < code.length; i++) {
    const after = skipOpaque(code, i, prevSig);
    if (after >= 0) { i = after - 1; prevSig = 'x'; continue; }
    const c = code[i];
    if (pairs[c]) stack.push(pairs[c]);
    else if (c === '}' || c === ')' || c === ']') {
      if (stack.pop() !== c) throw new Error(`page_fns: unbalanced ${c} at ${i}`);
      if (!stack.length) return i;
    }
    if (!/\s/.test(c)) prevSig = /[A-Za-z0-9_$]/.test(c) ? (prevSig + c).slice(-8) : c;
  }
  throw new Error('page_fns: no closing bracket');
}

// One declaration's source: `function name(...) {...}`, `async function`, or a
// `const|let|var name = ...` up to its end (a semicolon or a line end outside any bracket).
export function declSource(code, name) {
  const esc = name.replace(/[$]/g, '\\$');
  const fn = new RegExp(`(^|[\\n;}\\s])((?:async\\s+)?function\\s+${esc}\\s*\\()`).exec(code);
  if (fn) {
    const start = fn.index + fn[1].length;
    const paramsOpen = code.indexOf('(', start + fn[2].length - 1);
    const paramsClose = matchClose(code, paramsOpen);
    const bodyOpen = code.indexOf('{', paramsClose);
    return code.slice(start, matchClose(code, bodyOpen) + 1);
  }
  const v = new RegExp(`(^|[\\n;}])\\s*((?:const|let|var)\\s+${esc}\\s*=)`).exec(code);
  if (!v) throw new Error(`page_fns: the page has no function or constant named ${name}`);
  const start = code.indexOf(v[2], v.index);
  let prevSig = '=';
  for (let i = start + v[2].length; i < code.length; i++) {
    const after = skipOpaque(code, i, prevSig);
    if (after >= 0) { i = after - 1; prevSig = 'x'; continue; }
    const c = code[i];
    if (c === '{' || c === '(' || c === '[') { i = matchClose(code, i); prevSig = ')'; continue; }
    if (c === ';') return code.slice(start, i + 1);
    if (c === '\n' && prevSig !== '=' && !/[,+\-*/?:&|.]$/.test(prevSig)) {
      // a line end ends the statement unless the next line carries on with an operator or a dot
      const next = /\S/.exec(code.slice(i));
      if (!next || !/^[.?:+\-*/&|,)]/.test(code.slice(i + next.index))) return code.slice(start, i) + ';';
    }
    if (!/\s/.test(c)) prevSig = /[A-Za-z0-9_$]/.test(c) ? (prevSig + c).slice(-8) : c;
  }
  return code.slice(start) + ';';
}

// The named declarations from one page, run together, with `scope` as their globals.
export function liftFrom(file, names, { scope = {}, extra = '', root = ROOT } = {}) {
  const code = pageCode(file, root);
  const parts = names.map((n) => declSource(code, n));
  const extraFns = [...extra.matchAll(/function\s+([A-Za-z0-9_$]+)\s*\(/g)].map((m) => m[1]);
  const body = `${parts.join('\n')}\n${extra}\nreturn { ${[...names, ...extraFns].join(', ')} };`;
  const keys = Object.keys(scope);
  return new Function(...keys, body)(...keys.map((k) => scope[k]));
}

// The source of each named declaration, for a suite that also pins the page's text.
export function sourcesFrom(file, names, root = ROOT) {
  const code = pageCode(file, root);
  return Object.fromEntries(names.map((n) => [n, declSource(code, n)]));
}
