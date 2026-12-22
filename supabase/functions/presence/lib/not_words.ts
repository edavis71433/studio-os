// ── Builder item 776: words on a photo that describe nothing ─────────────────
// A photo always has words (the database refuses fewer than three letters), so a page could say
// every photo was described while they read "IMG_2034", "Placeholder" or "Photo". This one rule
// says what doesn't count, for the list of photos to describe, for Files' line about them, for a
// Save, and for a post that copied a photo's file name into its text.
// Pure, and imports nothing: the published pages' renderer reads it too.

/** One line of plain words: no control characters, single spaces. */
export const plain = (v: unknown): string => String(v ?? '').replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim();

const ENDING = /\.(?:jpe?g|jfif|png|webp|gif|hei[cf]|avif|tiff?|bmp|svg|pdf)$/i;
const COPY_MARK = /\s*\((?:copy|edited|\d{1,3})\)$/i;   // what Files adds to a copy's name
/** A file's name without its ending and the marks a copy carries. */
function bareName(words: string): { name: string; ended: boolean } {
  let name = words, ended = false;
  for (let was = ''; was !== name;) {
    was = name;
    name = name.replace(COPY_MARK, '').trim();
    if (ENDING.test(name)) { ended = true; name = name.replace(ENDING, '').trim(); }
  }
  return { name, ended };
}

const HOLDERS = new Set(['placeholder', 'placeholder image', 'placeholder photo', 'placeholder picture', 'image placeholder', 'photo placeholder',
  'photo', 'image', 'picture', 'pic', 'img', 'photograph', 'stock photo', 'stock image', 'file', 'upload', 'untitled', 'untitled photo', 'untitled image',
  'unnamed', 'description', 'no description', 'photo description', 'image description', 'alt', 'alt text', 'none', 'n/a', 'null', 'undefined', 'test', 'tbd',
  'hero', 'hero image', 'hero photo', 'cover', 'cover image', 'cover photo', 'banner', 'banner image', 'background', 'background image', 'header image', 'header photo', 'featured image', 'featured photo', 'thumbnail',
  'photo from the old website']);
const CAMERA = /^(?:img|dsc[nf]?|pxl|mvimg|imgp|dji|gopr|inshot|vsco|fb[\s_-]?img|received)[\s_.-]*\d/i;
const SHORT_CODE = /^[a-z]{1,4}\d{4,}$/i;               // P1010001, SAM1234
const NUMBERED = /^(?:photo|image|picture|pic|file|screen[\s_-]?shot|whatsapp image|unnamed|untitled|download|capture|scan|snapchat)[\s_.:#-]*\(?\d[\d\s_.:()-]*(?:at\s+[\d.:\s]+)?(?:[ap]\.?m\.?)?$/i;
const DIGITS = /^[\d\s_.:()-]+$/;
const CODE = /^(?=\S*\d)(?=\S*[a-z])\S{10,}$/i;          // a long run of letters and digits, no space
const SMALL_WORD = /-(?:of|and|the|to|in|on|me|a|by|for|de|la)-/i;
/** "kitchen-counter-2", "team_photo_final": words joined the way files are named, not written. */
function joined(name: string): boolean {
  if (name.includes('_')) return true;
  if (/\s/.test(name)) return false;
  if (/^[a-z]+-\d+$/.test(name)) return true;
  return (name.match(/-/g) || []).length >= 2 && (/\d/.test(name) || name === name.toLowerCase() || !SMALL_WORD.test(name));
}

export type NotWords = 'empty' | 'placeholder' | 'file_name';
/** Why these words are no description, or null when they may be one. Never judges a sentence:
 *  only an empty line, a stand-in word such as "Placeholder", and a file's name. Pure. */
export function notWords(v: unknown): NotWords | null {
  const words = plain(v);
  if (!words) return 'empty';
  const { name, ended } = bareName(words);
  if (CAMERA.test(name)) return 'file_name';
  if (HOLDERS.has(name.toLowerCase().replace(/[\s#_.:()-]*\d*[\s.…!?]*$/, '').replace(/^(?:an?|the|your|my|new|sample|example)\s+/, ''))) return 'placeholder';
  if (ended || !name || SHORT_CODE.test(name) || NUMBERED.test(name) || DIGITS.test(name) || CODE.test(name) || joined(name)) return 'file_name';
  return null;
}
