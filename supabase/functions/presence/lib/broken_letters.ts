// ── Two spellings of one thing, one of them with broken letters (sales item 420) ─────────────────
// An import may write over what is here, and a list can hold letters some program broke on the way: "Jos�", "Nguy?n", or the
// right bytes read as another program's letters ("Mu–oz" and "JosÃ©" for Muñoz and José). This says which of the two stays.
// It guesses at no name and has no list of them. What reads well takes the place of what doesn't; where both read well and one
// is the other with other signs, nobody here can tell which is right, so the one already here stays and the import says so
// (contact_merge.ts). A right name lost is worse than a broken one left standing, and both are worse than telling the studio.

// The four ways bytes come to be read as other letters, all seen in real lists: a Mac's older letters read as Windows' and the
// other way round, and UTF-8 read as either.
const above = (as: string) => [...new TextDecoder(as).decode(Uint8Array.from({ length: 128 }, (_, i) => i + 128))];
const MAC = above('macintosh'), WIN = above('windows-1252'), OLDER = new Set([...MAC, ...WIN]);
const swap = (s: string, from: string[], to: string[]) => [...s].map((c) => (c < '\x80' ? c : to[from.indexOf(c)] || '?')).join('');
const utf8As = (s: string, as: string) => new TextDecoder(as).decode(new TextEncoder().encode(s));
/** UTF-8 that was read as one of the two older sets, read right again; '' when it never was that. */
const utf8From = (s: string, set: string[]) => {
  const b = [...s].map((c) => (c < '\x80' ? c.charCodeAt(0) : set.indexOf(c) + 128));
  try { return b.includes(127) ? '' : new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(b)); } catch (_) { return ''; }
};
const nfc = (s: string) => s.normalize('NFC');
/** As it is compared: signs with no print get dropped on the way, and a space more or less. */
const plain = (s: string) => nfc(s).replace(/[\x80-\x9f\xad]/g, '').replace(/\s+/g, ' ').trim();

const LOST = /[?\ufffd]/, NONE_LEFT = /(?<![\p{L}?\ufffd])[?\ufffd]+(?![\p{L}?\ufffd])/u;
/** `now` is `was` with letters lost: "�", one for a letter or for each of its bytes, or the "?" Excel writes (after its plain
 *  letter, for an accent that is a sign of its own). `sure`: it can be nothing else. A plain letter is never lost, and a word with
 *  none of its letters left ("7 ??? ???") may be any word. */
function lost(was: string, now: string, sure = false): boolean {
  if (was === now || !LOST.test(now) || (sure && NONE_LEFT.test(now))) return false;
  const out = (j: number) => LOST.test(now[j] || '');
  // one sign for a letter (two for an emoji, in Excel), or one for each of its bytes: the same through the whole text
  return [() => 1, (c: string) => c.length, (c: string) => (c < '\u0800' ? 2 : c.length > 1 ? 4 : 3)].some((signs) => {
    let at = [0];   // how far into `now` the letters of `was` so far may reach
    for (const c of was) {
      const next = new Set<number>(), n = c < '\x80' ? (sure ? 0 : 1) : signs(c);
      for (const j of at) {
        if (now.startsWith(c, j)) next.add(j + c.length);
        if (n) { let k = 0; while (k < n && out(j + k)) k++; if (k === n) next.add(j + n); }
        if (c > '\x7f' && now[j] === c.normalize('NFD')[0] && out(j + 1)) next.add(j + 2);
      }
      if (!next.size) return false;
      at = [...next];
    }
    return at.includes(now.length);
  });
}
const isOr = (image: string, now: string) => plain(image) === now || lost(plain(image), now, true);
/** All of it, or some of its words with the others the same ("Mar’a García"). */
const inWords = (broke: (was: string, now: string) => boolean) => (was: string, now: string) => {
  if (broke(was, now)) return true;
  const a = was.split(' '), b = now.split(' ');
  return a.length === b.length && a.some((w, i) => w === b[i]) && a.every((w, i) => w === b[i] || broke(w, b[i]));
};
const misread = inWords((was, now) => ['windows-1252', 'macintosh'].some((as) => isOr(utf8As(was, as), now)));
const swapped = inWords((a, b) => isOr(swap(a, MAC, WIN), b) || isOr(swap(a, WIN, MAC), b));

// Where a sign stands in words that read well: a capital first in its word, or in a word of capitals; a small letter beside a small
// one, or alone ("Maison à louer", never "Smith ñ Jones" or "Smith Ð Jones"); an apostrophe at a letter; quotes around words; a dash
// between spaces, or between two names ("Smith–Jones"); a mark or a unit where they go. Broken signs mostly don't: "JosŽ", "GARCêA",
// "Mu–oz", "N˙Òez". A word is looked at 40 letters far: Chinese and Thai notes are one word of thousands.
const STANDS = new RegExp([
  '(?<!\\p{L})\\p{Lu}(?=\\p{Ll})', '(?<!\\p{Ll}\\p{L}{0,40})(?!(?<!\\S)Ð(?!\\S))\\p{Lu}(?!\\p{L}{0,40}\\p{Ll})',
  '(?![ƒﬁﬂ])(?:\\p{Ll}(?=\\p{Ll})|(?<=\\p{Ll})\\p{Ll}|(?<=(?<!\\p{L})\\p{Lu})\\p{Ll}(?!\\p{L}))', '(?<!\\S)(?![ñíìîëïƒﬁﬂ])\\p{Ll}(?!\\S)',
  '(?![ªºˆˇ])[\\p{Lo}\\p{Lt}\\p{Lm}]', '(?<=\\d|(?<!\\p{L})\\p{L})[ªº]',
  '(?<=[\\p{L}\\d.])’', '(?<!\\S)’(?=[\\p{L}\\d])', '(?<=\\p{L})‘(?=\\p{L})', '(?<![^\\s(])[“‘](?=[\\p{L}\\d])', '(?<=[\\p{L}\\d.!?,])”(?!\\p{L})',
  '(?<!\\S)[–—]', '[–—](?!\\S)', '(?<=[\\p{L}\\d])[–—](?=[\\p{Lu}\\p{Lo}\\d])', '(?<=(?<!\\p{L})\\p{Ll}{1,40})[–—](?=\\p{Ll})', '(?<!\\S)[•·×†](?!\\S)', '(?<=l)·(?=l)|(?<=L)·(?=L)',
  '(?<![\\p{L}\\d])[¡¿](?=\\p{Lu})', '(?<![^\\s(])«(?=\\s?[\\p{L}\\d])', '(?<=[\\p{L}\\d.!?]\\s?)»(?!\\p{L})',
  '[…™®©](?!\\p{L})', '(?<!\\p{L})[½¼¾]', '(?<=\\d\\s?)[°€£¥¢]', '[€£¥§](?=\\s?\\d)', '(?<=[\\p{L}\\d])[¹²³](?!\\p{L})',
].join('|'), 'gu');
const stands = (s: string) => ![...s.replace(/\xa0/g, ' ').replace(STANDS, '')].some((c) => OLDER.has(c));

/** A word that is UTF-8 read as older letters. None is that by chance, whatever comes of it: read so twice ("JosÃƒÂ©"), it is
 *  still broken after one step back. An "à" at the end can leave its "Ã" alone. */
const undone = (w: string, set: string[]) => { const r = utf8From(w, set); return r !== w && r; };
const wrongWord = (w: string) => /\p{Ll}[ÃÂ]/u.test(w) || !!(undone(w, WIN) || undone(w, MAC));
/** …and in capitals, where the wrong signs can all stand where signs do ("MUÃ‘OZ", "ÃšRSULA"). There every letter that comes of it
 *  has to be one of ours, for "JOSÉ’S" gives one too; and "IRMÃ’S" is a name. */
const wrongCaps = (w: string) => /[ÂÃÅÆ][^\x00-\x7f]|Ëœ/.test(w) && !/’S(?!\p{L})/u.test(w) && [...(undone(w, WIN) || '\ufffd')].every((c) => c < '\x80' || OLDER.has(c));

/** How a value reads: 2 well; 1 a sign stands where none does, and the same bytes read the other way give words that do read well,
 *  as a few right names do too ("DeÁngelo"); 0 a letter was lost, or it is UTF-8 read wrongly. `words`: a name or a street, where a
 *  "?" before a letter was one ("Nguy?n"). */
function reads(value: string, words: boolean): number {
  const s = nfc(value);
  if (s.includes('\ufffd') || (words && /\?(?=\p{L})|(?<![\p{L}?])\?\?/u.test(s))) return 0;
  if (!/[^\x00-\x7f]/.test(s)) return 2;
  // word by word: one can be broken beside a right one
  const odd = s.split(/[ \n]+/).filter((w) => /[^\x00-\x7f]/.test(w)), out = odd.filter((w) => !stands(w));
  if (odd.some((w) => (out.includes(w) ? wrongWord(w) : wrongCaps(w)))) return 0;
  return out.map(plain).some((w) => [swap(w, MAC, WIN), swap(w, WIN, MAC)].some((r) => r !== w && !r.includes('?') && stands(r))) && !stands(plain(s)) ? 1 : 2;
}
export const readsWell = (value: string, words = true): boolean => reads(value, words) === 2;

/** What to do with the file's value beside the one here: 'same' (one text), 'file' or 'here'. `twin`: the two are surely one text,
 *  one of them with broken signs. Only an answer of 'here' is worth telling somebody. Pure. */
export function whichReads(here: string, file: string, words = true): { keep: 'same' | 'file' | 'here'; twin: boolean } {
  if (nfc(here) === nfc(file)) return { keep: 'same', twin: true };
  const h = plain(here), f = plain(file);
  if (h === f) return { keep: 'file', twin: true };   // the same words, a space more or less
  if (!/[^\x00-\x7f]|\?/.test(h + f)) return { keep: 'file', twin: false };
  if (lost(h, f) || misread(h, f)) return { keep: 'here', twin: lost(h, f, true) || misread(h, f) };
  if (lost(f, h) || misread(f, h)) return { keep: 'file', twin: lost(f, h, true) || misread(f, h) };
  const twin = swapped(h, f), a = reads(here, words), b = reads(file, words);
  return { keep: a !== b ? (b > a ? 'file' : 'here') : twin ? 'here' : 'file', twin };
}

/** Tells whether something to add (a tag, a note) is only a broken copy of `here`. Adding loses nothing, so only a sure copy counts.
 *  Worked out once for what is here: a person has up to twelve tags, and so has a row of the file. */
export function copiesOf(here: string, small = false): (add: string) => boolean {
  const h = plain(here), as = (s: string) => plain(small ? s.toLowerCase() : s), odd = /[^\x00-\x7f]/.test(h);
  const sure = odd ? ['windows-1252', 'macintosh'].map((x) => as(utf8As(h, x))) : [], mac = odd ? as(swap(h, MAC, WIN)) : '', right = !odd || stands(h);
  const is = (image: string, a: string) => image === a || lost(image, a);
  return (add) => { const a = plain(add); return is(h, a) || (odd && /[^\x00-\x7f]/.test(a) && (sure.some((r) => is(r, a)) || (is(mac, a) && (right || !stands(a))))); };
}
