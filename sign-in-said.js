// ── What the sign-in service said (builder item 677, finding F252) ────────────
// For the four pages that ask it for an email: the two sign-in doors, the handover page and the client's
// Change password. A file of its own, so the pages that load fresh-code.js and never ask don't carry it.
//
//   window.ddsSaid.codeAsked(send)   asks for an emailed code or link; says whether one is on its way
//   window.ddsSaid.unjudged(error)   why a typed code or password was never checked; '' when it was
//
// When this file doesn't load, each page still asks, and still never takes no answer for a yes.
//
// The doors said "we've sent it a code" whatever became of the request, so somebody with no
// connection, or on a day the mail service said no, waited for an email that was never coming.
// Now a page says one is on its way only when the service took the request, and says so when it
// didn't. No answer at all is never a verdict on a code or a password either.
//
// An address without an account reads the same as one that was just sent a code. The service refuses one
// that can't sign in, and asks only one that can to wait when an email went to it in the last
// minute (the code in that email still works, for signing in and for a new password). Here both
// read as a code that went, with the same minute until the next.
(function () {
  'use strict';
  if (window.ddsSaid) return;
  var NET = 'That didn’t go through. Check your connection and try again.';
  var NEXT_SECS = 60;   // the least wait before "Send a new code" comes back: scripts/service-settings.mjs holds the sign-in service to it
  var BUSY = 'Too many tries just now', LATER = 'Wait a few minutes, then try again.', OURS = 'That’s on our side, not yours. Try again in a minute.';
  function noAnswer(e) { return !e.status && !!e.name && e.name !== 'AuthUnknownError'; }   // it never got there, or nothing came back
  function unjudged(e) {
    if (!e) return '';
    if (noAnswer(e)) return NET;
    if (e.status === 429) return BUSY + '. ' + LATER;
    return e.status >= 500 || e.name === 'AuthUnknownError' ? 'We couldn’t check that just now. ' + OURS : '';
  }
  /** send() asks the sign-in service for the email. { went: true, wait } (seconds until another can be asked for), or
   *  { went: false, message } in plain words, for the page to show beside a button that tries again. */
  function codeAsked(send) {
    var read = function (e) {
      if (!e) return { went: true, wait: NEXT_SECS };
      var said = String(e.message || ''), secs = e.status === 429 && /(\d+) seconds?/.exec(said);
      if (secs || /^(otp_disabled|signup_disabled|user_not_found|user_banned)$/.test(e.code) || /signups not allowed/i.test(said)) return { went: true, wait: Math.max(NEXT_SECS, secs ? Number(secs[1]) : 0) };
      return { went: false, message: noAnswer(e) ? NET : e.status === 429 ? BUSY + ', so no email went out. ' + LATER :
        e.code === 'validation_failed' ? 'That doesn’t look like an email address. Check it and try again.' : 'The email didn’t go out. ' + OURS };
    };
    var slow = new Promise(function (resolve) { setTimeout(function () { resolve({ slow: true }); }, 20000); });
    return Promise.race([Promise.resolve().then(send), slow]).then(function (r) {
      return r && r.slow ? { went: false, message: 'We didn’t hear back, so we can’t tell if the email went out. Check your inbox, or try again.' } : read(r && r.error);
    }, read);
  }

  window.ddsSaid = { codeAsked: codeAsked, unjudged: unjudged };
})();
