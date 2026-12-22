/* ── Builder item 795: read an Excel file (.xlsx) as it is ────────────────────────────────────
   The import sheet that Contacts, Customers and Pipeline share (shell.js importPanel) loads this
   file the first time someone picks an Excel file, and never before that.
     ddsExcel.read(file) → { rows, exact }  the first sheet that has rows, as lists of text: what the
                                     CSV reader makes of the same list, so the same checks follow
                                     (exact: a number is the cell's own, with a point for its decimals;
                                     a row's own.<column> says that a cell is such a number, not words)
                         → { why }   the one sentence to show when it can't be read
     (it fails only when the browser can't open the file at all, which the sheet says itself)
   An .xlsx is a zip of XML files. The browser unpacks it (DecompressionStream) and reads the XML
   (DOMParser). A cell is only ever text here: nothing in the file is run, worked out or followed.
   shell.js asks for this file by its ?v=: after a change here run scripts/ask-help/stamp.ts.
   tests/e2e/excel-import-795.spec.ts is its test. */
(function () {
  'use strict';
  if (window.ddsExcel) return;

  // The most that comes out of one file, all the parts that are read together, with the table made from
  // them. It is what Files takes as a spreadsheet, and it is counted as it comes out: a zip can claim any
  // size, and one of a few kilobytes can unpack to gigabytes.
  const MOST = 25 * 1024 * 1024;
  const PIECE = 4 * 1024;   // unpacked this much of the zip at a time: a piece grows up to a thousandfold before anything can stop it
  const WHY = {
    xls: 'That’s an older Excel file (.xls), so save it as .xlsx or CSV and choose it again.',
    numbers: 'That’s a Numbers file, so save it as .xlsx or CSV (File, then Export To) and choose that one.',
    password: 'That file has a password, so save a copy without one as .xlsx or CSV and choose that.',
    damaged: 'That file looks damaged, so open it in Excel, save it again as .xlsx or CSV, and choose the new one.',
    big: 'That file is too big to read here, so copy just the rows you need to a new file and save it as .xlsx or CSV.',
    kind: 'That kind of file can’t be read here, so save it as .xlsx or CSV and choose it again.',
    browser: 'This browser can’t read Excel files, so save it as CSV and choose that.',
  };
  const no = (why) => Object.assign(new Error(why), { why });

  // ── the XML ──
  /** An element's own children of one name. Some tools put a prefix on every name; it makes no difference. */
  const kids = (el, name) => { const out = []; for (let k = el && el.firstElementChild; k; k = k.nextElementSibling) if (k.localName === name) out.push(k); return out; };
  const attr = (el, name) => (el && el.getAttribute(name)) || '';
  const yes = (v) => /^\s*(1|true)\s*$/.test(v);
  /** Excel writes a character XML can't hold as _x000D_. The ones nobody can see are left out. */
  const plain = (s) => s.replace(/_x([0-9a-f]{4})_/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16))).replace(/[\0-\x08\x0b\x0c\x0e-\x1f]/g, '');
  /** The words of a text, its marked-up pieces joined, without the reading aid beside a Japanese name (rPh). */
  const words = (el) => plain([...kids(el, 't'), ...kids(el, 'r').flatMap((r) => kids(r, 't'))].map((t) => t.textContent).join(''));

  // ── numbers ──
  const DIGITS = new Intl.NumberFormat('en-US', { useGrouping: false, maximumSignificantDigits: 15 });
  /** A number as it was typed: every digit, never 8.18555E9, and none of the noise past Excel's 15 digits. */
  const typed = (v) => (/^-?\d+$/.test(v) ? v : DIGITS.format(Number(v)));

  /** What the formats every workbook has without spelling them out are, by number. */
  const known = (n) => (/^(1[4-7]|22|2[7-9]|3[016]|5[0-8])$/.test(n) ? 'd' : /^(1[89]|2[01]|3[2-5]|4[57])$/.test(n) ? 'h' : n === '46' ? '[h]' : /^(9|10)$/.test(n) ? '%' : '');
  /** What a format says its number is: a 'day', a 'time', 'hours' in all, a 'share' of a hundred, a row
   *  of zeros to fill (the format itself), or a plain number (''). Words in quotes, colors and spacing
   *  say nothing about it. */
  function kindOf(code) {
    const part = /^(?:"[^"]*"|\\.|[^;])*/.exec(code)[0];   // what is before the first ; is for numbers above zero
    const bare = part.replace(/"[^"]*"|\\.|[_*]./g, ''), f = bare.replace(/\[[^\]]*\]/g, '').toLowerCase();
    if (/\[(h+|m+|s+)\]/i.test(bare)) return 'hours';
    if (/[dy]/.test(f) || (/m/.test(f) && !/[hs]/.test(f))) return 'day';
    if (/[hs]/.test(f)) return 'time';
    if (f.includes('%')) return 'share';
    return /^[0 ()+-]+$/.test(f) && /0.*0/.test(f) ? part : '';
  }
  /** Digits put in a row of zeros: 00000 keeps a postcode's first 0, and 00000\-0000 its dash. */
  function fill(code, digits) {
    const PIECES = /"([^"]*)"|\\(.)|0/g, holes = [...code.matchAll(PIECES)].filter((m) => m[0] === '0').length;
    const d = digits.padStart(holes, '0'); let at = 0;
    return code.replace(PIECES, (_, quoted, one) => quoted ?? one ?? d.slice(at, at = at ? at + 1 : d.length - holes + 1));
  }
  const clock = (minutes) => String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0');
  /** A number the way its format means it. `mac` is a workbook that counts its days from 1904, not 1900. */
  function number(v, kind, mac) {
    const n = Number(v);
    if (!Number.isFinite(n)) return v;
    if (kind === 'share') return DIGITS.format(n * 100) + '%';
    if (n >= 0 && kind === 'time') return clock(Math.round(n * 1440) % 1440);
    if (n >= 0 && kind === 'hours') return clock(Math.round(n * 1440));
    if (kind === 'day') {
      const day = Math.floor(n + 1e-6) + (mac ? 1462 : 0);   // a sum can land a hair before midnight
      if (n < 0 || day > 2958465) return typed(v);           // past the year 9999: not a day Excel can show either
      // Excel's 1900 has a 29 February that never was (day 60); day 0 is a blank that a formula filled in
      return day ? new Date(Date.UTC(1899, 11, day < 60 ? 31 : 30) + day * 86400000).toISOString().slice(0, 10) : '';
    }
    const s = typed(v);
    return kind && !/^(time|hours)$/.test(kind) && /^\d+$/.test(s) ? fill(kind, s) : s;
  }

  // ── the zip ──
  const CRC = Int32Array.from({ length: 256 }, (_, i) => { let n = i; for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
  const view = async (file, from, to) => new DataView(await file.slice(from, to).arrayBuffer());
  const u16 = (b, i) => b.getUint16(i, true), u32 = (b, i) => b.getUint32(i, true);
  const LONG = 0xffffffff;   // a size that is spelled out further on, in the long form (zip64)

  /** The zip's own list of what is in it (at its end), by name: where each part is and how it is kept. */
  async function contents(file, spend) {
    const end = await view(file, Math.max(0, file.size - 65557));   // its last record, and the longest note a zip can end with
    let i = end.byteLength - 22;
    while (i >= 0 && u32(end, i) !== 0x06054b50) i--;
    if (i < 0) throw no('damaged');
    const size = u32(end, i + 12), from = u32(end, i + 16), parts = new Map();
    spend(size);
    const list = await view(file, from, from + size);
    for (let p = 0; p < size;) {
      if (u32(list, p) !== 0x02014b50) throw no('damaged');
      const name = u16(list, p + 28), extra = u16(list, p + 30), part = { flags: u16(list, p + 8), method: u16(list, p + 10), crc: u32(list, p + 16), packed: u32(list, p + 20), at: u32(list, p + 42) };
      for (let x = p + 46 + name, stop = x + extra; x + 4 <= stop; x += 4 + u16(list, x + 2)) if (u16(list, x) === 1) {
        let q = x + 4; const next = () => { q += 8; return Number(list.getBigUint64(q - 8, true)); };
        if (u32(list, p + 24) === LONG) next();
        if (part.packed === LONG) part.packed = next();
        if (part.at === LONG) part.at = next();
      }
      parts.set(new TextDecoder().decode(new Uint8Array(list.buffer, p + 46, name)).replace(/\\/g, '/').replace(/^\//, '').toLowerCase(), part);
      p += 46 + name + extra + u16(list, p + 32);
    }
    return parts;
  }
  /** One part's text, counted as it comes out and checked against the zip's own sum of it, so a damaged
   *  file is never read as a good one with a digit wrong. */
  async function unpack(file, part, spend) {
    if (part.flags & 1) throw no('password');
    const head = await view(file, part.at, part.at + 30);
    if (u32(head, 0) !== 0x04034b50 || (part.method && part.method !== 8)) throw no('damaged');
    if (part.packed > MOST) throw no('big');
    const from = part.at + 30 + u16(head, 26) + u16(head, 28), packed = new Uint8Array(await file.slice(from, from + part.packed).arrayBuffer());
    let i = 0, out = new ReadableStream({ pull(c) { if (i < packed.length) { c.enqueue(packed.slice(i, i + PIECE)); i += PIECE; } else c.close(); } });
    if (part.method) out = out.pipeThrough(new DecompressionStream('deflate-raw'));
    const reader = out.getReader(), utf8 = new TextDecoder('utf-8', { fatal: true });
    let text = '', crc = -1;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        spend(value.length);
        for (let k = 0; k < value.length; k++) crc = CRC[(crc ^ value[k]) & 255] ^ (crc >>> 8);
        text += utf8.decode(value, { stream: true });
      }
    } catch (e) { reader.cancel().catch(() => { /* it had stopped already */ }); throw e; }
    if (~crc >>> 0 !== part.crc) throw no('damaged');
    return text + utf8.decode();
  }

  // ── the workbook ──
  /** A cell's column from its address ("C5" is 2); without one it follows the cell before it. */
  function column(ref, next) {
    if (!ref) return next;
    const m = /^([a-z]{1,3})\d+$/i.exec(ref), i = m ? [...m[1].toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1 : 16384;
    if (i > 16383) throw no('damaged');   // no sheet is wider than XFD
    return i;
  }
  async function open(file) {
    const named = (end) => end.test(file.name || '');
    if (named(/\.numbers$/i)) throw no('numbers');
    const mark = String.fromCharCode(...new Uint8Array(await file.slice(0, 4).arrayBuffer()));
    if (mark === '\xd0\xcf\x11\xe0') {   // one kind of container holds an old .xls and any file with a password
      if (file.size > MOST) throw no('big');
      throw no(new TextDecoder('utf-16le').decode(await file.arrayBuffer()).includes('EncryptedPackage') ? 'password' : 'xls');
    }
    if (mark !== 'PK\x03\x04') throw no(named(/\.xls$/i) ? 'xls' : 'damaged');   // some websites call a page of HTML .xls
    try { new DecompressionStream('deflate-raw'); } catch (_) { throw no('browser'); }

    let left = MOST;
    const spend = (n) => { left -= n; if (left < 0) throw no('big'); };
    const parts = await contents(file, spend);
    const xml = async (name) => {
      const part = parts.get(name.toLowerCase()); if (!part) return null;
      const text = await unpack(file, part, spend);
      if (text.includes('<!DOCTYPE')) throw no('damaged');   // no Excel file has one, and what it defines can grow without end
      const doc = new DOMParser().parseFromString(text, 'application/xml');
      if (doc.getElementsByTagName('parsererror').length) throw no('damaged');
      return doc.documentElement;
    };
    // a part names the others it needs in a file of links beside it, each with its kind
    const links = async (name) => { const i = name.lastIndexOf('/') + 1; return kids(await xml(name.slice(0, i) + '_rels/' + name.slice(i) + '.rels'), 'Relationship'); };
    const isA = (kind) => (link) => attr(link, 'Type').endsWith('/' + kind);
    const target = (name, link) => decodeURIComponent(new URL(attr(link, 'Target'), 'https://x/' + name).pathname.slice(1));

    if ([...parts.keys()].some((n) => /^index\.zip$|\.iwa$/.test(n))) throw no('numbers');   // a Numbers file under another name
    const main = (await links('')).find(isA('officeDocument')), name = main ? target('', main) : 'xl/workbook.xml';
    const book = /\.xml$/i.test(name) ? await xml(name) : null;
    if (!book || book.localName !== 'workbook') throw no('kind');
    // a part that is named but isn't in the zip is damage too: without it, words would come in blank and dates as bare numbers
    const linked = async (link) => { const x = await xml(target(name, link)); if (!x) throw no('damaged'); return x; };
    const to = await links(name), sole = async (kind) => { const link = to.find(isA(kind)); return link ? linked(link) : null; };
    if (!to.length) throw no('damaged');

    const shared = kids(await sole('sharedStrings'), 'si').map(words);
    const styles = await sole('styles'), codes = new Map(kids(kids(styles, 'numFmts')[0], 'numFmt').map((f) => [attr(f, 'numFmtId'), attr(f, 'formatCode')]));
    const kinds = kids(kids(styles, 'cellXfs')[0], 'xf').map((x) => { const id = attr(x, 'numFmtId'); return kindOf(codes.get(id) || known(id)); });
    const mac = yes(attr(kids(book, 'workbookPr')[0], 'date1904'));

    /** What a cell shows, as text. A formula gives the value saved with it; one in error gives nothing. */
    const show = (c) => {
      const type = attr(c, 't'), v = kids(c, 'v')[0], raw = v ? v.textContent.trim() : '';
      if (type === 'inlineStr') return words(kids(c, 'is')[0]);
      if (!raw || type === 'e') return '';
      if (type === 's') { if (typeof shared[raw] !== 'string') throw no('damaged'); return shared[raw]; }
      if (type === 'str') return plain(v.textContent);
      if (type === 'b') return yes(raw) ? 'TRUE' : 'FALSE';
      if (type === 'd') return /^\d{4}-\d\d-\d\d/.test(raw) ? raw.slice(0, 10) : raw;
      return number(raw, kinds[attr(c, 's') || 0] || '', mac);
    };
    /** A sheet's rows, each as wide as the widest, blank ones left out. */
    const table = (sheet) => {
      const rows = []; let width = 0;
      for (const row of kids(kids(sheet, 'sheetData')[0], 'row')) {
        const cells = []; let at = -1;
        for (const c of kids(row, 'c')) {
          at = column(attr(c, 'r'), at + 1);
          const text = show(c);
          if (text.trim()) { cells.push([at, text, /^n?$/.test(attr(c, 't'))]); width = Math.max(width, at + 1); }
        }
        if (cells.length) rows.push(cells);
      }
      spend(rows.length * width * 8);   // two cells far apart make a wide table out of a tiny file
      return rows.map((cells) => { const r = Array(width).fill(''); r.own = {}; for (const [i, text, own] of cells) { r[i] = text; r.own[i] = own; } return r; });
    };

    // The first sheet with a heading row and something under it. A hidden sheet (a list for a drop-down,
    // usually) and the page of notes Numbers puts in front of what it exports come after all the others.
    const late = (s) => /hidden/i.test(attr(s, 'state')) || attr(s, 'name') === 'Export Summary';
    const all = kids(kids(book, 'sheets')[0], 'sheet');
    let lone = [];
    for (const s of [...all.filter((x) => !late(x)), ...all.filter(late)]) {
      const id = [...s.attributes].find((a) => a.localName === 'id').value, link = to.find((l) => attr(l, 'Id') === id);
      if (!link || !isA('worksheet')(link)) continue;   // a chart with a sheet to itself
      const rows = table(await linked(link));
      if (rows.length > 1) return rows;
      if (!lone.length) lone = rows;
    }
    return lone;
  }

  async function read(file) {
    try { return { rows: await open(file), exact: true }; }
    catch (e) {
      if (e && /^Not(Readable|Found)Error$/.test(e.name)) throw e;   // the browser couldn't open it: the sheet says so
      return { why: WHY[e && e.why] || WHY.damaged };
    }
  }
  window.ddsExcel = { read };
})();
