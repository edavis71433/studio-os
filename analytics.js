/* Davis Digital Studio — shared, consent-gated analytics + consent banner.
   ONE place for GA + consent across every public page (all legacy inline GA
   snippets have been replaced with this include). Default is deny: nothing
   loads and no analytics cookies are set until the visitor explicitly allows
   it. Idempotent and safe to include anywhere. */
(function () {
  if (window.__ddsAnalytics) return;
  window.__ddsAnalytics = true;

  var GA_ID = 'G-V4WF04NX7F';
  var consent = null;
  try { consent = localStorage.getItem('cookie_consent'); } catch (e) {}

  function loadGA() {
    if (window.gtag && window.__ddsGaLoaded) return;
    window.__ddsGaLoaded = true;
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
    document.head.appendChild(s);
    window.gtag('js', new Date());
    window.gtag('config', GA_ID, { anonymize_ip: true });
  }

  // If a page already loaded GA inline, respect it and only manage consent state.
  var alreadyInline = typeof window.gtag === 'function';

  if (consent === 'declined') {
    window['ga-disable-' + GA_ID] = true;
  } else if (consent === 'accepted' && !alreadyInline) {
    loadGA();
  }

  // Banner only when the visitor hasn't decided yet.
  if (consent) return;

  function showBanner() {
    if (document.getElementById('ddsCookie') || document.getElementById('cookieBanner')) return;
    // Builder item 386: on a phone the bar wrapped to five lines of words over two buttons, about
    // a third of the first screen. Up to 600px wide it is now one line: a short question, the
    // privacy link and two buttons. Its look sits in one style element so that the phone rule
    // can change it; inline styles would win over any media query.
    if (!document.getElementById('ddsCookieCss')) {
      var css = document.createElement('style');
      css.id = 'ddsCookieCss';
      css.textContent =
        '#ddsCookie{position:fixed;bottom:0;left:0;right:0;z-index:99998;background:#2A1B4A;color:#fff;padding:14px 20px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;font-family:Inter,-apple-system,sans-serif;font-size:13px;box-shadow:0 -4px 20px rgba(0,0,0,.15)}' +
        '#ddsCookie .dds-ck-text{flex:1;min-width:200px;color:rgba(255,255,255,.8);line-height:1.5}' +
        '#ddsCookie a{color:#c4aee8;text-decoration:underline}' +
        '#ddsCookie .dds-ck-btns{display:flex;gap:8px;flex-shrink:0}' +
        '#ddsCookie button{font-family:inherit;font-size:13px;border-radius:2px;cursor:pointer}' +
        '#ddsCookieOk{background:#FBFAF7;color:#1B1525;border:none;padding:10px 20px;font-weight:600}' +
        '#ddsCookieNo{background:transparent;color:rgba(255,255,255,.75);border:1px solid rgba(255,255,255,.28);padding:9px 16px}' +
        '#ddsCookie .dds-ck-short{display:none}' +
        '@media (max-width:600px){' +
          '#ddsCookie{flex-wrap:nowrap;padding:4px 12px;gap:10px}' +
          '#ddsCookie .dds-ck-text{min-width:0;line-height:1.3}' +
          '#ddsCookie .dds-ck-long{display:none}' +
          '#ddsCookie .dds-ck-short{display:inline}' +
          '#ddsCookie .dds-ck-btns{gap:6px}' +
          '#ddsCookieOk,#ddsCookieNo{min-height:44px;padding-top:0;padding-bottom:0}' +
          '#ddsCookieOk{padding-left:14px;padding-right:14px}#ddsCookieNo{padding-left:12px;padding-right:12px}' +
        '}';
      document.head.appendChild(css);
    }
    var b = document.createElement('div');
    b.id = 'ddsCookie';
    b.setAttribute('role', 'dialog');
    b.setAttribute('aria-label', 'Cookie consent');
    b.innerHTML =
      '<span class="dds-ck-text"><span class="dds-ck-long">Okay to use privacy-friendly analytics to see which pages help visitors most? Nothing runs unless you say yes &mdash; the site works fine either way. See the </span><span class="dds-ck-short">Okay to use analytics? </span><a href="/privacy">Privacy<span class="dds-ck-long"> Policy</span></a><span class="dds-ck-long">.</span></span>' +
      '<span class="dds-ck-btns">' +
      '<button type="button" id="ddsCookieOk">Allow<span class="dds-ck-long"> analytics</span></button>' +
      '<button type="button" id="ddsCookieNo">No<span class="dds-ck-long"> thanks</span></button>' +
      '</span>';
    document.body.appendChild(b);

    // The full-width banner (z-index 99998) sits on top of the concierge
    // launcher (.dds-cc-launch, fixed bottom:24px, z-index 99995). While the
    // banner is visible, lift the launcher above it; restore on dismiss.
    // The launcher may be injected after the banner (concierge.js loads
    // independently), and the banner's height changes when its text wraps,
    // so re-check on an interval while the banner is on screen.
    // The banner also covers the bottom of the page itself: on a phone the
    // Free Tools form's submit button sits exactly under it (seen on an
    // iPhone, Oct 26). Give the page that much room at the bottom so the
    // visitor can always scroll the content above the banner.
    function shiftLauncher() {
      var h = b.offsetHeight || 0;
      document.body.style.paddingBottom = h ? (h + 16) + 'px' : '';
      var l = document.querySelector('.dds-cc-launch');
      if (!l) return;
      l.style.bottom = (24 + h) + 'px';
    }
    var launcherWatch = setInterval(function () {
      if (!document.body.contains(b)) { clearInterval(launcherWatch); return; }
      shiftLauncher();
    }, 500);
    shiftLauncher();
    function restoreLauncher() {
      clearInterval(launcherWatch);
      document.body.style.paddingBottom = '';
      var l = document.querySelector('.dds-cc-launch');
      if (l) l.style.bottom = '';
    }

    document.getElementById('ddsCookieOk').addEventListener('click', function () {
      try { localStorage.setItem('cookie_consent', 'accepted'); } catch (e) {}
      b.remove();
      restoreLauncher();
      loadGA();
    });
    document.getElementById('ddsCookieNo').addEventListener('click', function () {
      try { localStorage.setItem('cookie_consent', 'declined'); } catch (e) {}
      window['ga-disable-' + GA_ID] = true;
      b.remove();
      restoreLauncher();
    });
  }

  if (document.body) setTimeout(showBanner, 1500);
  else window.addEventListener('DOMContentLoaded', function () { setTimeout(showBanner, 1500); });
})();
