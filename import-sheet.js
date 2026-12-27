// ── The import sheet: a list from a spreadsheet or a CSV ───────────────────────────
// Contacts, Customers and Pipeline share it. shell.js (importPanel) fetches this the first time somebody opens the
// sheet, so no visit carries it (builder item 1048); its ?v= there is set by scripts/ask-help/stamp.ts.
//     ddsImportSheet(host, o, kit)   the sheet, drawn into host; o is what the page brings
//     ddsImportSheet.parseCsv(text)  a CSV's rows, as lists of text
// It must go on working with no more than back, pick and esc in kit: a page left open since before a release has its
// old shell.js, and gets the newest of this file by its plain name.
(function () {
  'use strict';
  if (window.ddsImportSheet) return;
  // item 86: the matching step
  var st = document.createElement('style');
  st.textContent = '.dds-csvfile{margin:10px 0 8px;font-size:13px;color:var(--soft,#5c5468)}'
    + '.dds-csvmap{border:1px solid var(--line,#e6e1ee);border-radius:12px;overflow:auto;max-height:min(52vh,520px)}'
    + '.dds-csvmap table{width:100%;border-collapse:collapse;font-size:13.5px;min-width:520px}'
    + '.dds-csvmap thead th{position:sticky;top:0;background:var(--card,#fff);text-align:left;font-size:12px;font-weight:600;color:var(--faint,#6b6478);padding:9px 12px;border-bottom:1px solid var(--line,#e6e1ee)}'
    + '.dds-csvmap tbody th,.dds-csvmap td{text-align:left;font-weight:500;padding:7px 12px;border-bottom:1px solid var(--line,#e6e1ee);vertical-align:middle}'
    + '.dds-csvmap td:nth-child(2){color:var(--soft,#5c5468);max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
    + '.dds-csvmap tr:last-child th,.dds-csvmap tr:last-child td{border-bottom:0}.dds-csvmap tr.off th,.dds-csvmap tr.off td:nth-child(2){color:var(--faint,#6b6478);opacity:.75}'
    + '.dds-csvmap select{font:inherit;font-size:13.5px;min-height:36px;width:100%;max-width:220px;border:1px solid var(--line,#e6e1ee);border-radius:8px;background:var(--card,#fff);color:inherit;padding:4px 8px}'
    + '.dds-csvexist{border:0;margin:14px 0 0;padding:0;display:flex;flex-wrap:wrap;gap:6px 18px;font-size:14px}.dds-csvexist legend{font-weight:600;margin-bottom:6px;padding:0}'
    + '.dds-csvexist label{display:inline-flex;align-items:center;gap:8px;min-height:32px;cursor:pointer}.dds-csvexist input{width:17px;height:17px;accent-color:var(--p,#5b3fa0)}'
    + '.dds-csvmax{display:inline-block;margin:12px 0 0;font-size:12.5px;color:var(--p,#5b3fa0);background:var(--p-soft,#efe9fa);border-radius:999px;padding:4px 12px}'
    + '.dds-csvact{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-top:12px}'
    + '@media (pointer:coarse){.dds-csvmap select,.dds-csvexist label{min-height:44px}}';
  document.head.appendChild(st);

  // ── a CSV's rows ──
  function parseCsv(text) {
    var rows = [], row = [], cell = '', inQ = false;
    // final pass (Nov 8, batch D): Excel starts a "CSV UTF-8" file with a byte-order mark. The
    // importers' header match trims it off, but the first cell kept it, so the reader drops it here
    text = String(text || ''); if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (inQ) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else inQ = false; } else cell += ch; }
      // a quote opens a quoted cell only as its first character: `6" sub` mid-cell is an inch mark,
      // and reading it as an opening quote swallowed every row after it into that one cell
      else if (ch === '"' && cell === '') inQ = true;
      else if (ch === ',') { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some(function (c) { return c.trim() !== ''; })) rows.push(row); row = []; }
      else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); if (row.some(function (c) { return c.trim() !== ''; })) rows.push(row); }
    return rows;
  }
  // Google and Outlook exports put a label, type or display-name column beside each value
  // ("E-mail 1 - Label" · "E-mail 1 - Value", "E-mail Type", "Phonetic First Name", "Surname Yomi").
  // None of those is ever what a key means, so none is read as one.
  // (a heading that is only "Labels" or "Categories" is the person's groups, not a side column: item 86 reads it as tags)
  function csvSideColumn(h) { var t = String(h || '').trim(); if (/^(labels|categories)$/i.test(t)) return false; return /\b(label|labels|type|display name|yomi|phonetic)\b/i.test(t); }
  // One row under the keys. When several columns mean the same key, the first one with a value
  // wins: the last one used to, even when it was empty or held "Home", so a Google or Outlook
  // file came in without its emails, phones and names.
  function csvObject(keys, r) {
    var obj = {};
    keys.forEach(function (k, i) { if (!k) return; var v = String(r[i] || '').trim(); if (v && !obj[k]) obj[k] = v; });
    return obj;
  }
  var IMPORT_MAX = 500;   // one run's worth; the rest of a bigger file is named, never dropped in silence
  // builder item 795: an Excel file goes in as it is. excel-reader.js makes the rows parseCsv makes of the
  // same list, and is fetched the first time someone picks one, so no page carries it for nothing. Its ?v=
  // is its own (scripts/ask-help/stamp.ts)
  var EXCEL_SRC = '/excel-reader.js?v=08de291e', excelLoad = null;
  function loadExcel() {
    if (!excelLoad) excelLoad = new Promise(function (res, rej) {
      var s = document.createElement('script'); s.src = EXCEL_SRC;
      s.onerror = function () { excelLoad = null; s.remove(); rej(new Error('excel-reader')); };   // the next pick asks again
      s.onload = function () { if (window.ddsExcel) res(window.ddsExcel); else s.onerror(); };
      document.head.appendChild(s);
    });
    return excelLoad;
  }
  // a picked file, of either kind → { rows, exact } or { why }, the one sentence that says why it can't be
  // read. exact: its numbers are the cells' own, with a point for the decimals, never 1.200,50
  function fileRows(f) {
    return f.slice(0, 4).arrayBuffer().then(function (b) {
      // whatever it is called, an .xlsx begins PK, and an old .xls, or a file with a password, D0 CF 11 E0
      if (!/\.(xls\w?|numbers)$/i.test(f.name || '') && !/^(80,75,3,4|208,207,17,224)$/.test(new Uint8Array(b).join())) return f.text().then(function (t) { return { rows: parseCsv(t) }; });
      return loadExcel().then(function (x) { return x.read(f); }, function () { return { why: 'The Excel reader didn’t load, so check your connection and choose the file again, or save it as CSV.' }; });
    });
  }
  // host: an element to fill. o: {title, help, mapHeader(h)→key|null, ready(keys)→'' or a message, toItem(obj, exact)→item|null,
  // label(item)→string, noun, send(item)→Promise<'added'|'existed'|'skipped'|'failed'>, summary(counts)→string, done()}
  // own(rows, keys)→{rows, keep(item), say(box, found, items, left)}, a page's own (Pipeline): it reads its columns of money first, keep says
  // which items are brought in (the others are counted, and listed nowhere), and say puts the page's own words in the preview.
  // Sales item 122: a page that can take the whole file at once gives sendAll(items, ctx)→Promise<counts> instead;
  // then the file goes in ONE request (Contacts), not five rows at a time. send stays for the pages without it.
  // kit is what shell.js lends: back (what opened the sheet, found at the press), pick (is it on the screen?) and esc
  function importPanel(host, o, kit) {
    // One run per panel: Import again while rows are going in leaves the running panel as it is
    // (a second run of the same file doubled everyone without an email, who can't be matched)
    if (host.__ddsImport && host.__ddsImport.running) return;
    var run = host.__ddsImport = { running: false, stop: false };
    // builder item 795: display:block, because Pipeline's own .card is a deal's row, which set the sheet's title,
    // words and buttons side by side (two letters a line on a phone). An old .xls and a Numbers file can be picked
    // too, so the sheet can say what to do with them: greyed out in the picker, they would leave a person guessing
    host.innerHTML = '<div class="card" style="display:block;cursor:auto;margin:10px 0;padding:14px 16px"><p style="font-weight:600;margin:0 0 4px"></p><p class="muted" style="margin-top:0"></p>'
      + '<label style="display:block;margin:12px 0 0;font-size:14px;font-weight:600;color:inherit">Choose an Excel file (.xlsx) or a CSV<input type="file" accept=".xlsx,.csv,.xls,.numbers,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" style="display:block;max-width:100%;margin:6px 0 0;font-weight:400"></label>'
      + '<p class="muted" style="margin:6px 0 0">From an Excel file, the first sheet with rows is read.</p>'
      + '<div class="muted dds-csvsay" role="status" style="margin:10px 0 0"></div><div class="dds-csvprev"></div><p class="muted" style="margin:10px 0 0"><button type="button" class="linkbtn dds-csvx" style="font:inherit;color:var(--p,#5b3fa0);background:none;border:none;padding:0;cursor:pointer">Close</button></p></div>';
    host.querySelector('p').textContent = o.title; host.querySelectorAll('p')[1].textContent = o.help;
    var prev = host.querySelector('.dds-csvprev'), say = host.querySelector('.dds-csvsay'), file = host.querySelector('input[type=file]'), closer = host.querySelector('.dds-csvx');
    var opener = kit.back, esc = kit.esc;   // batch C: closing the panel gives focus back (it was left on <body>)
    closer.addEventListener('click', function () {
      // Close (Stop, while it runs) ends the run before its next rows: closing only hid the panel
      // and every row still went in. What already went in stays, and the summary says how far it got.
      run.stop = true; if (host.__ddsImport === run) host.__ddsImport = null;
      host.innerHTML = '';
      // on a phone the button that opened this has gone back into the header's ⋯ sheet: the ⋯ gets the focus
      // (a list drawn again meanwhile has a new button of that name)
      var to = kit.pick(opener) || kit.pick(o.back) || kit.pick('header.dds-ph .dds-ph-dots');
      if (to) try { to.focus(); } catch (_) { /* */ }
    });
    file.addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0]; if (run.running) return;
      if (!f) { say.textContent = ''; return; }   // the picker was opened again and cancelled, perhaps while a file was being read
      prev.innerHTML = ''; say.textContent = 'Reading the file…';   // never the last file's rows beside this one's name
      fileRows(f).catch(function () { return { why: 'That file couldn’t be opened, so check it’s still there and choose it again.' }; }).then(function (got) {
        if (run.stop || run.running || file.files[0] !== f) return;   // closed, started, or another file picked while this one was read
        var rows = got.rows || [], full = rows.length > 1;
        run.exact = !!got.exact;
        say.textContent = got.why || (full ? '' : 'That file looks empty (or has only a header row).');
        var guess = full && rows[0].map(function (h) { return csvSideColumn(h) ? null : o.mapHeader(h); });
        if (full && o.targets) matchStep(rows, guess, f.name || '');   // item 86: a page that names its fields lets you match each column
        else if (full) preview(rows, guess, {});
        // nothing to bring in: the same name, put right and saved again, counts as a new pick (a browser
        // takes it for no change, and the sheet would just sit there)
        if (!prev.querySelector('button')) file.value = '';
      });
    });
    // ── item 86: match the columns. One row per column of the file: its heading, its first
    //    value, and where it goes (the guess first; label and type columns start at "Don't
    //    bring in"). Then, for a page that can update, what to do with people already there.
    function matchStep(rows, guess, fileName) {
      var n = rows.length - 1;
      var first = function (i) { for (var r = 1; r < rows.length && r < 50; r++) { var v = String(rows[r][i] || '').trim(); if (v) return v; } return ''; };
      var opts = o.targets.concat([['', 'Don’t bring in']]);
      var trs = rows[0].map(function (h, i) {
        // a column this sheet doesn't offer isn't one: your own fields, when they answered after it opened without them. The
        // box showed its first choice then, “Full name”, and a birthday went into the names
        var g = opts.some(function (t) { return t[0] === guess[i]; }) ? guess[i] : '';
        var sel = '<select data-col="' + i + '" aria-label="Where ' + esc(h || ('column ' + (i + 1))) + ' goes">' + opts.map(function (t) { return '<option value="' + esc(t[0]) + '"' + (t[0] === g ? ' selected' : '') + '>' + esc(t[1]) + '</option>'; }).join('') + '</select>';
        return '<tr' + (g ? '' : ' class="off"') + '><th scope="row">' + esc(h || ('Column ' + (i + 1))) + '</th><td>' + esc(first(i)) + '</td><td>' + sel + '</td></tr>';
      }).join('');
      var left = Math.max(0, n - IMPORT_MAX);
      prev.innerHTML = '<p class="dds-csvfile">' + esc(fileName ? fileName + ' · ' : '') + n + ' ' + o.noun + (n === 1 ? '' : 's') + ' in the file</p>'
        + '<div class="dds-csvmap"><table><thead><tr><th scope="col">In your file</th><th scope="col">First row</th><th scope="col">Goes to</th></tr></thead><tbody>' + trs + '</tbody></table></div>'
        + (o.existing ? '<fieldset class="dds-csvexist"><legend>' + esc(o.existing.legend) + '</legend>'
          + '<label><input type="radio" name="dds-csvex" value="update" checked> ' + esc(o.existing.update) + '</label>'
          + '<label><input type="radio" name="dds-csvex" value="skip"> ' + esc(o.existing.skip) + '</label></fieldset>' : '')
        + (left ? '<p class="dds-csvmax">' + n + ' in the file. This brings in the first ' + IMPORT_MAX + ' now; run it again for the other ' + left + '.</p>' : '')
        + '<div class="dds-csvact"><button type="button" class="btn dds-csvmatch">Import ' + Math.min(n, IMPORT_MAX) + '</button><span class="muted dds-csvwhy" role="status" aria-live="polite"></span></div>';
      prev.querySelectorAll('select[data-col]').forEach(function (s) { s.addEventListener('change', function () { s.closest('tr').classList.toggle('off', !s.value); }); });
      prev.querySelector('.dds-csvmatch').addEventListener('click', function () {
        var keys = rows[0].map(function (_, i) { var s = prev.querySelector('select[data-col="' + i + '"]'); return s && s.value ? s.value : null; });
        var why = o.ready(keys); if (why) { prev.querySelector('.dds-csvwhy').textContent = why; return; }
        var ex = prev.querySelector('input[name="dds-csvex"]:checked');
        preview(rows, keys, { onExisting: ex ? ex.value : 'skip', fileName: fileName, go: true });
      });
      var fs = prev.querySelector('select[data-col]'); if (fs) fs.focus();
    }
    function preview(rows, keys, how) {
        var why = o.ready(keys); if (why) { prev.innerHTML = '<p class="muted"></p>'; prev.firstChild.textContent = why; return; }
        // counted before the cut: an 800-row file said "500 found", finished "500 imported" and never named the other 300
        var own = o.own && o.own(rows, keys);
        var found = (own ? own.rows : rows).slice(1).map(function (r) { return o.toItem(csvObject(keys, r), run.exact); }).filter(Boolean);
        var all = own ? found.filter(own.keep) : found, out = found.length - all.length;
        var items = all.slice(0, IMPORT_MAX), left = all.length - items.length;
        if (!items.length) { prev.innerHTML = '<p class="muted">None of the rows had what an import needs.</p>'; if (out) own.say(prev, out, items, 0); return; }
        var many = function (n) { return n + ' ' + o.noun + (n === 1 ? '' : 's'); };
        prev.innerHTML = '<p class="muted" style="margin:10px 0 6px"></p><button type="button" class="btn dds-csvgo"></button> <span class="muted dds-csvlive" role="status" aria-live="polite"></span>';
        prev.querySelector('p').textContent = (left ? many(all.length) + ' in the file — this imports the first ' + IMPORT_MAX + '. Put the other ' + left + ' in a second file and import that. First few: ' : many(items.length) + ' found. First few: ')
          + items.slice(0, 3).map(o.label).join(', ') + (items.length > 3 ? '…' : '');
        if (own) own.say(prev, found.length, items, left);
        var go = prev.querySelector('.dds-csvgo'), live = prev.querySelector('.dds-csvlive');
        go.textContent = 'Import ' + items.length;
        go.addEventListener('click', function () {
          if (run.running || run.stop) return;
          run.running = true; go.disabled = true; file.disabled = true; closer.textContent = 'Stop';   // no second file under a running one
          var counts = { added: 0, updated: 0, existed: 0, skipped: out, deleted: 0, failed: 0 }, done = 0, i = 0, ctx = { onExisting: how.onExisting || 'skip', importId: null, fileName: how.fileName || '' };
          function finish(stopped) {
            run.running = false;
            if (host.__ddsImport === run) { host.__ddsImport = null; host.innerHTML = ''; }
            var msg = (stopped ? 'Stopped after ' + done + ' of ' + items.length + ' — ' : '') + o.summary(counts)
              + (left && !stopped ? ' ' + left + ' more in the file weren’t imported — put them in a second file.' : '');
            if (window.ddsToast) window.ddsToast(msg, counts.failed ? 'err' : 'ok');
            if (o.done) o.done(counts, ctx);
          }
          function next() {
            if (run.stop) { finish(true); return; }
            if (i >= items.length) { finish(false); return; }
            var chunk = items.slice(i, i + 5); i += 5;
            Promise.all(chunk.map(function (it) { return Promise.resolve().then(function () { return o.send(it, ctx); }).catch(function () { return 'failed'; }).then(function (k) { counts[k in counts ? k : 'failed']++; done++; }); }))
              .then(function () { go.textContent = 'Importing ' + Math.min(done, items.length) + '/' + items.length + '…'; live.textContent = 'Imported ' + done + ' of ' + items.length; next(); });
          }
          // item 122: the whole file in one request. It can't be stopped halfway, so Close waits for it;
          // what went in is said when it lands, and Undo takes it back for a day
          if (o.sendAll) {
            closer.disabled = true; closer.textContent = 'Close';
            go.textContent = 'Importing ' + items.length + '…'; live.textContent = 'Importing ' + many(items.length) + ' in one go…';
            Promise.resolve().then(function () { return o.sendAll(items, ctx); }).catch(function () { return null; }).then(function (got) {
              if (got && typeof got === 'object') { for (var k in counts) counts[k] = Number(got[k]) || 0; } else counts.failed = items.length;
              done = items.length; finish(false);
            });
            return;
          }
          // item 86: a page that keeps imports starts one first (its id rides on every row, for Undo)
          Promise.resolve(o.start ? o.start({ onExisting: ctx.onExisting, fileName: how.fileName || '' }) : null).then(function (id) { ctx.importId = id || null; }, function () { ctx.importId = null; }).then(next);
        });
        if (how.go) go.click();   // the matching step's Import button already said go
    }
  }
  window.ddsImportSheet = importPanel; importPanel.parseCsv = parseCsv;
})();
