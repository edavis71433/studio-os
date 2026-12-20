// ── Builder item 325: a dozen short how-tos, four steps and one picture each ─────────────────────
// A client editing their own site had nowhere to learn "add a page", "change a photo" or "schedule
// a post": Help had two answers about the website and the editor had one tip. These are written
// once, here, in the editor's own words (each label as it reads on screen, checked against
// presence.html, presence-core.js, presence-edit.js and blog-studio.js on Dec 7 2026):
//   · Help's Ask box finds them (routes/help.ts: matchHowto), and Help lists them under "Step by step"
//   · the "?" in the editor's top bar opens them (howtos.js, a copy scripts/howtos/write.ts makes)
//   · each picture, thumbs/howtos/<id>.jpg, is taken on sample data, never a client's site, by
//     scripts/howtos/shoot.spec.ts
// tests/presence/howtos_test.mjs keeps the copy, the pictures and the words in step. Plain words:
// four steps, no step over 140 characters. Hiding a section is left out on purpose: on a page
// other than Home the site may still draw a hidden section, so it isn't promised here.
/** `here`: the words inside the editor's own How-to dialog, where "Open the editor" made no sense (builder item 657). */
export interface HowtoLink { href: string; label: string; here?: string }
export interface Howto {
  id: string;
  title: string;
  /** The heading it sits under in a list. */
  group: string;
  steps: [string, string, string, string];
  /** Lowercase words a question may use for it (Help's Ask box, and Find a how-to). */
  kw: string[];
  /** What its picture shows, for someone who can't see it. */
  alt: string;
  /** Where it is done. */
  go: HowtoLink;
}

export const HOWTOS: Howto[] = [
  {
    id: 'add-page', title: 'Add a page', group: 'Pages and sections',
    steps: [
      'Press Edit site, then Pages in the editor’s tools. The page’s name at the top opens it too.',
      'In the Pages card, press ＋ Add page.',
      'Type the page’s name, then pick a ready-made page or a blank one.',
      'Press Add the page. It opens for your words; publish when it’s ready.',
    ],
    kw: ['add a page', 'new page', 'another page', 'create a page', 'make a page', 'extra page', 'add page'],
    alt: 'The Pages card in the editor, with the ＋ Add page button at its top.',
    go: { href: '/presence.html#addpage', label: 'Add a page now' },
  },
  {
    id: 'change-photo', title: 'Change a photo', group: 'Words and photos',
    steps: [
      'Press Edit site, then double-click the photo. On a phone, tap its section, then the pencil.',
      'The section’s card opens. Press Change image.',
      'Pick one of your photos, search Stock photos, or press ＋ Upload photos.',
      'It goes in at once. Press Done, then publish to show it.',
    ],
    kw: ['change a photo', 'change the photo', 'replace a photo', 'change a picture', 'replace a picture', 'change an image', 'photo', 'picture', 'image', 'swap'],
    alt: 'Choose a photograph, with your photos, Stock photos and the ＋ Upload photos button.',
    go: { href: '/presence.html#design', label: 'Open the editor', here: 'Go to Edit site' },
  },
  {
    id: 'schedule-post', title: 'Schedule a blog post', group: 'Blog',
    steps: [
      'Open Blog, then press + New post, or Keep writing on a draft.',
      'Give it a title, and write the post.',
      'In Post settings, under When it goes out, press Pick a day and time, and set them.',
      'Press Publish, then Schedule for that time. It goes up within 15 minutes of it.',
    ],
    kw: ['schedule a post', 'schedule', 'blog', 'post', 'later', 'future', 'new post', 'article', 'news'],
    alt: 'Post settings in the blog writer, with a day and time set under When it goes out.',
    go: { href: '/presence.html#updates', label: 'Open Blog' },
  },
  {
    id: 'edit-words', title: 'Change the words on a page', group: 'Words and photos',
    steps: [
      'Press Edit site, and open the page with its name at the top.',
      'Double-click the words. On a phone, tap their section, then the words.',
      'Type. Where the words allow it, the text tools that appear add bold, italic and links.',
      'Click away and it saves by itself. Publish to show it on your site.',
    ],
    kw: ['change the words', 'edit text', 'change text', 'edit the words', 'words', 'wording', 'typo', 'spelling', 'heading'],
    alt: 'Words being changed on a page in the editor, outlined, with the text tools beside them.',
    go: { href: '/presence.html#design', label: 'Open the editor', here: 'Go to Edit site' },
  },
  {
    id: 'add-section', title: 'Add a section', group: 'Pages and sections',
    steps: [
      'Press Edit site, then Add in the editor’s tools.',
      'Find one with Find a section, or a group such as Build trust or Get contacted.',
      'Tap a tile to add it at the end of the page, or drag it to the spot you want.',
      'Fill it in. It saves by itself; publish to show it.',
    ],
    kw: ['add a section', 'new section', 'another section', 'add a gallery', 'add reviews', 'add a form', 'add a map', 'block'],
    alt: 'The Add a section card in the editor, with its search box and section tiles.',
    go: { href: '/presence.html#design', label: 'Open the editor', here: 'Go to Edit site' },
  },
  {
    id: 'move-section', title: 'Move or remove a section', group: 'Pages and sections',
    steps: [
      'Press Edit site, then point at the section. On a phone, tap it.',
      'To move it, drag its grip, or press More, then Move up or Move down.',
      'To take it off the page, press × Delete this section, then Delete.',
      'Changed your mind? Press Undo at the top. Publish when it looks right.',
    ],
    kw: ['move a section', 'move section', 'reorder', 'order of sections', 'delete a section', 'delete section', 'remove a section', 'remove section', 'take a section off', 'up or down'],
    alt: 'A section on the page in the editor, with its own tools: the grip, More, and Delete this section.',
    go: { href: '/presence.html#design', label: 'Open the editor', here: 'Go to Edit site' },
  },
  {
    id: 'colours-fonts', title: 'Change your colours and fonts', group: 'The look',
    steps: [
      'Press Edit site, then Styles in the editor’s tools.',
      'Pick a tab: Looks for a ready-made look, Colours, or Fonts.',
      'Tap a choice. The page shows it at once, and it saves by itself.',
      'Nothing goes live until you publish.',
    ],
    kw: ['change colours', 'change colors', 'change the colours', 'change the colors', 'change the font', 'change fonts', 'colours', 'colour', 'colors', 'color', 'font', 'fonts', 'style', 'look', 'theme', 'typeface'],
    alt: 'The Styles card in the editor, open on its Colours tab.',
    go: { href: '/presence.html#styles', label: 'Open Styles' },
  },
  {
    id: 'hours', title: 'Change your opening hours', group: 'Hours',
    steps: [
      'Open Business details, and find the Hours card.',
      'Set each day’s opening and closing times, or tick Closed.',
      'Open twice a day, such as around a lunch break? Press ＋ Add another opening.',
      'It saves as you go. Publish to show the new hours on your site.',
    ],
    kw: ['opening hours', 'change my hours', 'my hours', 'business hours', 'store hours', 'hours', 'open time', 'closing time', 'lunch break', 'split shift', 'when we are open', 'closed on'],
    alt: 'The Hours card, with a day that has two openings and ＋ Add another opening under them.',
    go: { href: '/presence.html#hours', label: 'Open your hours' },
  },
  {
    id: 'special-date', title: 'Set holiday hours or a day off', group: 'Hours',
    steps: [
      'In Business details, find Special dates under your week’s hours.',
      'Press Add a date, and pick the date.',
      'Leave Closed all day ticked for a day off, or untick it and set the times.',
      'Add a short note if you like, press Add this date, then publish.',
    ],
    kw: ['holiday hours', 'holiday', 'special date', 'day off', 'christmas', 'thanksgiving', 'closed for', 'vacation', 'half day', 'special hours'],
    alt: 'The Special dates form, with a date picked, Closed all day, and the times.',
    go: { href: '/presence.html#hours', label: 'Open your hours' },
  },
  {
    id: 'publish', title: 'Publish your changes', group: 'Publishing',
    steps: [
      'Press Publish at the top right. It may say how many changes are waiting.',
      'Read the list under Here’s what changes. Anything to fix first has a Fix link.',
      'Press its Publish button, such as Publish these 3 changes, or Not yet to keep them in your draft.',
      'When it’s done, press See your live site to look at it.',
    ],
    kw: ['publish my changes', 'publish changes', 'publish the changes', 'publish', 'go live', 'put it live', 'make it live', 'update my site', 'changes not showing', 'live site'],
    alt: 'The publish review in the editor, listing what changes, with its Publish button.',
    go: { href: '/presence.html#publish', label: 'Review and publish' },
  },
  {
    id: 'undo', title: 'Undo a change or go back', group: 'Publishing',
    steps: [
      'Press Undo at the top of the editor, or Ctrl or ⌘ and Z. Redo puts it back.',
      'Undo lasts while you’re here. For an older version, open Versions.',
      'Pick a version, press Look to check it, then Bring back to draft.',
      'Press Bring back to my draft, look it over, then publish.',
    ],
    kw: ['undo a change', 'undo changes', 'undo', 'go back', 'earlier version', 'old version', 'older version', 'restore', 'revert', 'mistake', 'by accident', 'roll back'],
    alt: 'The Versions page, with a version’s Look and Bring back to draft buttons.',
    go: { href: '/presence.html#versions', label: 'Open Versions' },
  },
  {
    id: 'logo', title: 'Add or change your logo', group: 'The look',
    steps: [
      'Press Edit site, then Styles, and open the Colours tab.',
      'Under Logo and brand colour, press Choose logo, or Change logo.',
      'Pick your logo from your photos, or press ＋ Upload photos.',
      'It saves at once. Publish to show it on your site.',
    ],
    kw: ['logo', 'my logo', 'upload a logo', 'change the logo', 'brand mark', 'emblem'],
    alt: 'Logo and brand colour in the Styles card, with the Choose logo button.',
    go: { href: '/presence.html#design', label: 'Open the editor', here: 'Go to Edit site' },
  },
];

const norm = (s: unknown): string => String(s ?? '').toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();

/** The how-to a question asks for, or null. A phrase is worth two, a word one, and it takes two
 *  to count, so one passing word ("photo" in a question about invoices) finds nothing. Pure. */
export function matchHowto(question: unknown): Howto | null {
  const q = ' ' + norm(question) + ' ';
  if (q.trim().length < 3) return null;
  let best: Howto | null = null, bestScore = 0;
  for (const h of HOWTOS) {
    let score = 0;
    for (const term of h.kw) if (q.includes(' ' + term + ' ') || q.includes(' ' + term + 's ')) score += term.includes(' ') ? 2 : 1;
    if (score > bestScore) { bestScore = score; best = h; }
  }
  return bestScore >= 2 ? best : null;
}

/** Its own place in Help, where its picture is. */
export const howtoLink = (h: Howto): HowtoLink => ({ href: `/help.html#how-${h.id}`, label: `Step by step, with a picture: ${h.title}` });

/** Its four steps as one answer, numbered. */
export const howtoAnswer = (h: Howto): string => h.steps.map((s, i) => `${i + 1}. ${s}`).join(' ');
