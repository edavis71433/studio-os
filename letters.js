/* ── Studio OS — the letters people type (sales item 413, builder items 970 and 973) ─────────
   A name with or without its accents: what a search compares, and the address made of a name. Every page with a search
   box of its own, and the editor, name this file right after shell-kit.js. The shell fetches it before + Create and when
   one of its own searches opens, so no other visit carries it.
     ddsPlain('Nguyễn, Łukasz')      → 'Nguyen, Lukasz'
     ddsBare('Café Luna’s')          → "cafe luna's", what a search compares, on both sides
     ddsFinds('José Núñez', 'jose')  → true: does this row's text hold what was typed, with or without its accents?
     ddsAddress('Niños y piñatas')   → 'ninos-y-pinatas'
   The pages' copy of supabase/functions/_shared/letters.ts, where the rules are told;
   tests/presence/letters_970_test.mjs holds the two together, letter by letter. */
(function () {
  'use strict';
  if (window.ddsFinds) return;
  var PLAIN = { 'ß': 'ss', 'æ': 'ae', 'œ': 'oe', 'þ': 'th' };
  'đdðdłløoħhŧtŋnıiəeɛeɔoɓbɗdɖdƙkƴyƶzɣgɩiʋvɠgɲnɨiʉu'.replace(/(.)(.)/g, function (_m, a, b) { PLAIN[a] = b; });
  function plain(s) {
    return String(s == null ? '' : s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x00-\x7f]/g, function (c) {
      var low = c.toLowerCase(), p = PLAIN[low];
      return !p ? c : c === low ? p : p.charAt(0).toUpperCase() + p.slice(1);
    }).normalize('NFC');
  }
  function bare(s) {
    return plain(String(s == null ? '' : s).replace(/[‘’ʼ`´]/g, "'")).toLowerCase().replace(/[\u055b\u055c\u055e]/g, '');
  }
  window.ddsPlain = plain;
  window.ddsBare = bare;
  window.ddsAddress = function (name, max) {
    var words = String(name == null ? '' : name).replace(/['‘’ʼ`´]/g, '');
    var a = plain(words).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-/, '');
    return /[a-z]/.test(a) || !/\p{L}/u.test(words) ? a.slice(0, max || 40).replace(/-$/, '') : '';
  };
  window.ddsFinds = function (text, typed) {
    var t = String(text == null ? '' : text), q = String(typed == null ? '' : typed).trim();
    return t.toLowerCase().indexOf(q.toLowerCase()) >= 0 || (/[^\x00-\x7f]/.test(t + q) && bare(t).indexOf(bare(q).trim()) >= 0);
  };
})();
