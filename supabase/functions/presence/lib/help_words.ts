// ── Builder item 797: everyday words to the help a question means ──────────────────────────────
// The Dec 15 review asked the help box 25 everyday questions ("send someone a bill", "give my
// assistant access", "swap the picture on my homepage") and it got 7 right: it looked for its own
// fixed phrases, so a bill wasn't an invoice and an assistant wasn't a teammate. Here a question is
// read as a set of plain ideas (CONCEPTS: "bill" and "invoice" are one idea, "assistant",
// "employee" and "bookkeeper" another), and each written answer says which ideas, together, it
// answers (`signals`). The answer whose ideas fit best wins; two that fit equally well, or one
// that fits only by a passing word, is "not sure", never a guess. Pure: no I/O, no clock.

/** Each idea and the words that carry it. A word also matches its plural and past forms ("photos",
 *  "billed"), never other endings ("billing" is the plan, not a bill). Lowercase, plain letters. */
export const CONCEPTS: Readonly<Record<string, readonly string[]>> = {
  // doing
  change: ['change', 'swap', 'replace', 'update', 'edit', 'switch', 'modify', 'adjust', 'alter', 'fix', 'correct', 'redo'],
  add: ['add', 'upload', 'put', 'insert', 'include', 'attach'],
  make: ['make', 'create', 'new', 'start', 'build', 'set up', 'setup', 'another'],
  remove: ['delete', 'remove', 'get rid of', 'erase', 'trash', 'take off', 'take down'],
  cancel: ['cancel', 'void', 'withdraw', 'annul', 'call off', 'take back', 'taking back'],
  send: ['send', 'sending', 'email', 'emailing', 'e mail', 'mail', 'give', 'issue', 'write to'],
  find: ['where', 'find', 'see', 'locate', 'show me', 'view', 'look at', 'check'],
  restore: ['bring back', 'get back', 'restore', 'recover', 'undelete', 'recently deleted', 'by mistake', 'accidentally'],
  undo: ['undo', 'revert', 'go back', 'roll back', 'rollback', 'previous version', 'older version', 'earlier version', 'last version', 'old version', 'put it back', 'versions', 'before i changed'],
  wrong: ['looks wrong', 'look wrong', 'is wrong', 'went wrong', 'broke', 'broken', 'messed up', 'mess up', 'looks off', 'looks weird', 'looks bad', 'looks strange'],
  off: ['turn off', 'switch off', 'stop', 'pause', 'unsubscribe', 'disable', 'mute', 'silence', 'too many', 'no more', 'fewer', 'opt out', 'not get', 'dont want', 'do not want', 'turn them off'],
  // builder item 1385: keeping something out of somebody's sight; one thing only, not all of its kind; and what is lost
  hide: ['hide', 'hiding', 'hidden', 'client seeing', 'customer seeing', 'client from seeing', 'customer from seeing', 'clients from seeing', 'customers from seeing', 'them seeing', 'not see', 'cant see', 'shouldnt see', 'stop showing'],
  one: ['one invoice', 'one client', 'one customer', 'one person', 'this invoice', 'this client', 'this customer', 'a single', 'just one', 'only one'],
  lost: ['lost', 'stolen'],
  reply: ['reply', 'replying', 'respond', 'responding', 'answer', 'write back', 'get back to', 'message back'],
  move: ['move', 'reorder', 'rearrange', 'up or down', 'order of'],
  schedule: ['schedule', 'later', 'future', 'set a time'],
  connect: ['connect', 'link', 'hook up', 'integrate', 'connection'],
  // things
  photo: ['photo', 'picture', 'image', 'pic', 'img', 'photograph', 'headshot', 'hero image', 'banner image', 'gallery'],
  homepage: ['homepage', 'home page', 'front page', 'main page', 'landing page', 'first page'],
  page: ['page'],
  section: ['section', 'block'],
  words: ['words', 'wording', 'typo', 'spelling', 'heading', 'headline', 'the text', 'some text'],
  look: ['colour', 'color', 'font', 'theme', 'typeface', 'the look', 'new look', 'style'],
  logo: ['logo', 'brand mark', 'emblem', 'wordmark'],
  hours: ['hours', 'hour', 'opening times', 'opening time', 'open time', 'closing time', 'when we are open', 'when we open', 'when we close', 'we open', 'we close', 'open on', 'closed on'],
  holiday: ['holiday', 'day off', 'special date', 'special hours', 'christmas', 'thanksgiving', 'vacation', 'closed for'],
  business: ['business name', 'address', 'phone number', 'phone', 'contact details', 'business details', 'business info', 'email address', 'service area', 'location'],
  invoice: ['invoice', 'bill'],
  pay: ['pay', 'paying', 'payment'],
  paid: ['get paid', 'getting paid', 'take payments', 'take payment', 'accept payments', 'accept payment', 'accept cards', 'take cards', 'card payments', 'payout', 'stripe', 'receive money', 'receive payments', 'pay me', 'paying me', 'pays me', 'collect payment', 'collect money', 'paid out'],
  owe: ['owe', 'owes', 'owing', 'unpaid', 'outstanding', 'overdue', 'late payment', 'hasnt paid', 'havent paid', 'not paid', 'still owe'],
  money: ['money', 'cash', 'dollars'],
  teammate: ['employee', 'assistant', 'staff', 'staff member', 'teammate', 'team member', 'team', 'coworker', 'co worker', 'colleague', 'bookkeeper', 'accountant', 'manager', 'virtual assistant', 'receptionist', 'designer', 'partner'],
  access: ['access', 'log in', 'login', 'sign in', 'signin', 'log on', 'logon', 'seat', 'permission', 'invite', 'let in', 'their own account', 'own account', 'own sign in', 'own login'],
  enquiry: ['enquiry', 'inquiry', 'lead', 'contact form', 'website messages', 'website message', 'messages from my website', 'messages from the website', 'messages from my site', 'site messages', 'form submission', 'submission', 'filled out', 'filled in'],
  form: ['form'],
  customer: ['customer', 'client'],
  someone: ['someone', 'somebody'],
  everyone: ['all', 'everyone', 'everybody', 'whole list', 'mailing list', 'every customer', 'every client'],
  publish: ['publish', 'go live', 'put live', 'live', 'launch', 'public', 'push live', 'put online', 'go online', 'put it online'],
  domain: ['domain', 'domain name', 'web address', 'website address', 'url', 'dns', 'dot com', 'own address', 'custom address'],
  visits: ['visited', 'visitor', 'visit', 'traffic', 'views', 'page views', 'how many people', 'analytics', 'stats', 'statistics', 'how is my site doing', 'how my site is doing', 'how many hits'],
  proposal: ['proposal', 'quote', 'pitch', 'bid'],
  estimate: ['estimate'],
  agreement: ['contract', 'agreement', 'signed agreement', 'signed contract', 'signed copy', 'signature', 'e sign', 'esign'],
  documents: ['document', 'papers', 'paperwork'],
  password: ['password', 'passcode', 'pass code', 'pass word', 'passwd'],
  broadcast: ['newsletter', 'mass email', 'email blast', 'blast', 'broadcast', 'announcement', 'send an update', 'email everyone', 'email all'],
  review: ['testimonial', 'review', 'rating', 'stars', 'star rating', 'feedback'],
  ready: ['ready', 'finished', 'how long', 'eta', 'timeline', 'launch date'],
  site: ['site', 'website', 'web site'],
  emails: ['emails', 'email', 'e mails', 'notifications', 'notification', 'alerts', 'alert', 'notify', 'reminders', 'reminder'],
  booking: ['booking', 'appointment', 'reservation', 'book online'],
  plan: ['plan'],
  subscription: ['subscription', 'billing', 'upgrade', 'downgrade', 'my plan', 'your plan', 'payment method', 'card on file'],
  export: ['export', 'download my data', 'my data', 'take my data', 'backup of my data'],
  // builder item 860: bringing in a list: the act, the file it is in, the people in it
  import: ['import', 'importing', 'bring in my', 'bring in a list', 'bring in the list', 'bring over my', 'bring my customer over', 'bring my client over', 'bring my contact over', 'transfer my customer', 'transfer my client', 'transfer my contact'],
  // …and a list on its way out, which the words above also match: "transfer my customer to another studio"
  outward: ['to another', 'to a new', 'to a different', 'contact out', 'customer out', 'client out', 'list out', 'contact away', 'customer away', 'client away'],
  sheet: ['spreadsheet', 'excel', 'csv', 'xlsx', 'xls'],
  peoplelist: ['list of people', 'bring in a list', 'bring in the list', 'bring in my list', 'list of customer', 'list of client', 'list of contact', 'list of lead', 'contact list', 'customer list', 'client list', 'people list', 'google contact', 'address book'],
  people: ['contact', 'people'],
  deal: ['deal'],
  download: ['download'],
  portal: ['portal', 'clients see', 'client see', 'client view', 'share with my client', 'what clients can see'],
  project: ['project', 'progress', 'work in progress'],
  reliable: ['reliable', 'reliability', 'uptime', 'go down', 'goes down', 'downtime', 'is it safe', 'outage'],
  service: ['service', 'tool', 'app'],
  blog: ['blog', 'post', 'article', 'news'],
  sms: ['text message', 'sms', 'texting', 'whatsapp', 'text my', 'send a text', 'a text to'],
};

/** A question as plain words: lowercase, apostrophes dropped ("don't" is "dont"), anything that
 *  isn't a letter or digit a space. Pure. */
export function plainWords(q: unknown): string[] {
  return String(q ?? '').toLowerCase().replace(/[’'`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
}

/** Does one written word match the question's word? The same, or its plural or past form. Pure. */
function sameWord(term: string, word: string): boolean {
  if (word === term) return true;
  if (word === term + 's' || word === term + 'es' || word === term + 'ed' || word === term + 'd') return true;
  if (term.endsWith('y') && word === term.slice(0, -1) + 'ies') return true;
  return false;
}

/** Is this term (one word or a phrase) in the question, word by word? Pure. */
function hasTerm(words: string[], term: string): boolean {
  const t = term.split(' ');
  for (let i = 0; i + t.length <= words.length; i++) {
    let all = true;
    for (let k = 0; k < t.length; k++) if (!sameWord(t[k], words[i + k])) { all = false; break; }
    if (all) return true;
  }
  return false;
}

/** The ideas a question carries. Pure. */
export function conceptsOf(q: unknown): Set<string> {
  const words = plainWords(q);
  const out = new Set<string>();
  if (!words.length) return out;
  for (const [c, terms] of Object.entries(CONCEPTS)) if (terms.some((t) => hasTerm(words, t))) out.add(c);
  return out;
}

/** What an answer says it answers: every idea in `all`, together, worth `w` (default: one idea 1,
 *  two 3, three 5, so ideas found together count for more than ideas found apart). */
export interface Signal { all: readonly string[]; w?: number }
export interface Fits { signals: readonly Signal[]; not?: readonly string[] }

/** How well an answer fits the ideas: the worth of every signal whose ideas are all there; 0 when
 *  the question carries an idea the answer rules out. Pure. */
export function fitScore(f: Fits, have: Set<string>): number {
  if (f.not && f.not.some((c) => have.has(c))) return 0;
  let score = 0;
  for (const s of f.signals) if (s.all.length && s.all.every((c) => have.has(c))) score += s.w ?? (2 * s.all.length - 1);
  return score;
}

/** The score an answer needs to be given as sure. */
export const SURE_SCORE = 3;

export interface Ranked { id: string; score: number; family?: string }
/** The best answer, sure or not, and the close ones to offer when it isn't sure. Two answers of one
 *  family (a topic and its own how-to) never make each other unsure; the first listed wins. Pure. */
export function pickBest(ranked: Ranked[]): { best: Ranked | null; sure: boolean; near: Ranked[] } {
  const r = ranked.filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
  if (!r.length) return { best: null, sure: false, near: [] };
  const best = r[0];
  const fam = (x: Ranked) => x.family || x.id;
  const rival = r.find((x) => x !== best && fam(x) !== fam(best) && x.score >= best.score);
  const sure = best.score >= SURE_SCORE && !rival;
  const near: Ranked[] = [];
  for (const x of r) { if (near.length >= 3) break; if (!near.some((n) => fam(n) === fam(x))) near.push(x); }
  return { best, sure, near };
}
