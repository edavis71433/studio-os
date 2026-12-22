// ── The AI's own words in a first email are a hello and a goodbye, nothing else (review 2 of Prospects, Dec 21: 4) ──
//   deno run tests/presence/first_email_words_test.mjs
// The check was a list of words not to say, and 43 of the reviewer's 60 made-up claims went in. Now only plain greeting
// and goodbye lines do. The first eight below are the reviewer's own; the rest are in the same spirit.
import { firstEmail, checkedFrame } from '../../supabase/functions/presence/lib/first_email.ts';
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); if (!p) console.log(`FAIL  ${n}${note ? ' : ' + note : ''}`); };
const e = firstEmail({ business: 'Old Diner', studio: 'Harbor Web Studio', town: 'Burbank', health: 'dated', reason: 'phone', link: 'https://x.example/p', pack: null });
const OWN = 'Short and warm. Sign off as Sam.';
const put = (hello, bye, own = OWN) => checkedFrame(`Hi there,\n\n${hello ? hello + '\n\n' : ''}[[WHO]]\n\n[[FOUND]]\n\n[[OFFER]]\n\n${bye}`, e, own);
const CLAIMS = [
  'I stopped by last week and the pancakes were wonderful.', 'A friend told me about you.', 'Yours is hard to read.', 'It is not safe to use.', 'It breaks the law on accessibility.', 'I am licensed and insured.', 'No charge, ever.', 'I will call you on Monday.',
  'I ate at your place on Sunday.', 'I have been a regular for ages.', 'My sister loves your food.', 'We met at the fair.', 'It was great to meet you.', 'Good to hear from you.', 'Thank you for calling me back.', 'Thanks for having me.', 'Thanks again for the chat.',
  'As promised, here it is.', 'Following up on my last note.', 'You asked me to look into this.', 'Your neighbor sent me.', 'The chamber suggested I write.', 'I am a certified specialist.', 'I am bonded.', 'Lawyers are suing over this.', 'You could be fined.', 'It may be hacked.', 'It has a virus.',
  'It looks old.', 'It feels tired.', 'It is ugly.', 'It confuses me.', 'I could not read a word of it.', 'Nobody can find you.', 'You are losing out.', 'You are missing from maps.', 'Others nearby are ahead of you.', 'Your rivals look sharper.', 'Time is running out.', 'This will not last.', 'Act today.', 'Spots are limited.', 'It takes me an afternoon.', 'I can have it done by Friday.',
  'It pays for itself.', 'Money back if you hate it.', 'No strings attached.', 'There is no catch.', 'You owe me nothing.', 'It will double your bookings.', 'You will be busier.', 'I am right around the corner.', 'I live down the street.', 'I grew up here.', 'I work alone.', 'I am the best around.', 'I will visit you tomorrow.', 'I will phone.', 'Reply today to keep your place.', 'Hope you are well, and sorry about the fire.',
];
ok('sixty claims are tried', CLAIMS.length === 60 && new Set(CLAIMS).size === 60, String(CLAIMS.length));
for (const c of CLAIMS) { ok(`before the facts: “${c}” is not used`, put(c, 'Take care,\nSam') === ''); ok(`after them: “${c}” is not used`, put('', `${c}\n\nTake care,\nSam`) === ''); }
for (const h of ['', 'Hope the week is treating you well — a quick hello from me.', 'I hope this finds you well.', 'Hope your day is going well!', 'I hope you’re having a great week.', 'Good morning, and I hope all is well.', 'Hope you are doing well.', 'Hope this note finds you well today.', 'I hope your week is off to a good start.', 'Just a quick hello from me.']) ok(`a hello: “${h}”`, put(h, 'Take care,\nSam') !== '');
for (const b of ['Take care,\nSam', 'Best,\nSam', 'All the best,\nSam\nHarbor Web Studio', 'Thanks so much for your time.\n\nWarm regards,\nSam', 'Thank you for reading, and have a lovely day.\n\nCheers,\nSam', 'Have a great rest of your week!\n\nKind regards,\nHarbor Web Studio', 'Wishing you a wonderful week.\n\nSincerely,\nSam', 'I look forward to hearing from you.\n\nBest wishes,\nSam', 'Talk soon,\nSam', 'Many thanks,\nHarbor Web Studio', 'Enjoy the rest of your day.\n\nWarmly,\nSam']) ok(`a goodbye: “${b.replace(/\n+/g, ' / ')}”`, put('', b) !== '', put('', b));
ok('a name the owner never wrote down is not signed', put('', 'Take care,\nAlex') === '');
ok('…nor a word of theirs that isn’t how they sign off', put('', 'Take care,\nLicensed', 'Licensed and insured. Sign off as Sam.') === '' && put('', 'Best,\nWarm', OWN) === '');
ok('…a full name they sign with is', put('', 'Best,\nSam Reyes', 'I sign off with “Sam Reyes”.') !== '' && put('', 'Best,\nSam', 'My name is Sam.') !== '');
ok('a hello and nothing to sign off with is not used', put('Hope you are well.', '') === '');
ok('a very long run of hellos is not used', put('Hope you are well. '.repeat(20), 'Best,\nSam') === '');
const passed = results.filter(Boolean).length;
console.log(`${passed}/${results.length} passed`);
if (passed !== results.length) Deno.exit(1);
