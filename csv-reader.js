/* ── Studio OS — a picked list that is words: a CSV, whatever program saved it (sales item 420) ─────────
   excel-reader.js's companion. The import sheet of Contacts, Customers and Pipeline (shell.js) and the editor's list of
   old addresses fetch it the first time somebody picks such a file, so no visit carries it.
     ddsCsv.read(file) → Promise<{ rows, look }>, or { why }, the one sentence that says why it can't be read. look(guess)
                         gives { say, guess }: what to say about a list that may not have come in whole, and the guess to keep
     ddsCsv.text(file) → Promise<{ text, older }>, or null for a photo or anything else that isn't words
     ddsCsv.rows(text) → its rows, as lists of text */
(function () {
  'use strict';
  if (window.ddsCsv) return;
  // UTF-8 when its bytes are that, and UTF-16 when it starts with its mark (Excel's "Unicode Text"). Any other is `older`:
  // the Windows letters Outlook and Excel's plain CSV save, or a Mac's, when small letters are followed by signs that never
  // follow one in Windows' ("JosŽ"). One letter cut in half in a UTF-8 file costs that letter, never the whole list.
  function fileText(file) {
    return file.arrayBuffer().then(function (b) {
      var u = new Uint8Array(b), mark = u[0] * 256 + u[1], older = false, text;
      function read(kind, strict) { text = new TextDecoder(kind, { fatal: !!strict }).decode(b); }
      function many(re) { return (text.match(re) || []).length; }
      if (mark === 0xFFFE || mark === 0xFEFF) read(mark === 0xFFFE ? 'utf-16le' : 'utf-16be');
      else try { read('utf-8', true); } catch (_) {
        read('utf-8'); older = many(/\ufffd/g) > many(/[^\x00-\x7f\ufffd]/g);
        if (older) read('windows-1252');
        if (older && many(/[a-z][\u2021\u02c6\u2030\u0160\u2039\u0152\u008d\u017d\u008f\u0090\u02dc\u203a\u009d\u0178]/g) > many(/[a-z][\u00df-\u00ff]/g)) read('macintosh');
      }
      return text.indexOf('\0') < 0 ? { text: text, older: older } : null;
    });
  }
  function rowsOf(text, sep) {
    var rows = [], row = [], cell = '', inQ = false;
    // final pass (Nov 8, batch D): Excel starts a "CSV UTF-8" file with a byte-order mark. The
    // importers' header match trims it off, but the first cell kept it, so the reader drops it here
    text = String(text || ''); if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    // what splits the columns. Excel in much of the world writes a semicolon, its "Text" a tab: the one that gives the
    // heading row several columns, and most of the rows under it as many. None does: one column a line
    if (sep === undefined) text = text.replace(/^sep=(.)\r?\n/i, function (_, s) { sep = s; return ''; });   // Excel's own first line, naming it
    if (sep === undefined) {
      var most = 1; sep = '';
      [',', ';', '\t'].forEach(function (s) {
        var top = rowsOf(text.slice(0, 20000), s).slice(0, 20), n = top.length ? top[0].length : 0, v = n * top.filter(function (r) { return r.length === n; }).length;
        if (n > 1 && v > most) { most = v; sep = s; }
      });
    }
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (inQ) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else inQ = false; } else cell += ch; }
      // a quote opens a quoted cell only as its first character: `6" sub` mid-cell is an inch mark,
      // and reading it as an opening quote swallowed every row after it into that one cell
      else if (ch === '"' && cell === '') inQ = true;
      else if (ch === sep) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some(function (c) { return c.trim() !== ''; })) rows.push(row); row = []; }
      else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); if (row.some(function (c) { return c.trim() !== ''; })) rows.push(row); }
    return rows;
  }
  // One column is said, never guessed to be the email ("name;email;phone" was, whole). Letters read as older ones are
  // shown once, to check
  function look(rows, guess, older) {
    var one = rows[0].length < 2, lost = '', odd = '', q = function (c) { return '“' + [...c.trim()].slice(0, 60).join('') + '”'; };
    if (one && !(guess[0] === 'email' ? /^[\w.+'-]+@[\w.-]+$/.test(rows[1][0].trim()) : /^[\w .-]+$/.test(rows[0][0]))) guess = [null];
    rows.slice(1).forEach(function (r) {
      r.forEach(function (c, i) {
        if (!lost && (/\ufffd/.test(c) || /^(name|first|last|company|business|title)$/.test(guess[i] || '') && /\?[\p{L}?]/u.test(c))) lost = c;
        if (!odd && /[^\x00-\x7f]/.test(c)) odd = c;
      });
    });
    return { guess: guess, say: one ? 'Only one column was found. The first row needs a heading for each column, like Name and Email. If yours has them, save the file as .xlsx and choose that one.'
      : lost ? 'Some letters were already lost when this file was saved, as in ' + q(lost) + '. Save the list again as .xlsx and choose that one.'
      : older && odd ? 'This file was saved in an older way. Check that this reads right: ' + q(odd) + '. If not, save the list as .xlsx and choose that one.' : '' };
  }
  window.ddsCsv = {
    text: fileText, rows: rowsOf,
    read: function (file) {
      return fileText(file).then(function (t) {
        if (!t) return { why: 'That file isn’t a list that can be read here, so choose an Excel file (.xlsx) or a CSV.' };
        var rows = rowsOf(t.text);
        return { rows: rows, look: function (guess) { return look(rows, guess, t.older); } };
      });
    }
  };
})();
