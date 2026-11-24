// First-party click tracking (only loaded when TRACKING_ENABLED=true). Sends a tiny beacon to /api/sa/click
// for phone/email clicks, Apply buttons, any [data-track] element and outbound links. Also mirrors to GA4 if present.
(function () {
  function send(kind, label, href) {
    var body = JSON.stringify({ kind: kind, label: label, href: href, path: location.pathname });
    try {
      if (navigator.sendBeacon) navigator.sendBeacon('/api/sa/click', new Blob([body], { type: 'application/json' }));
      else fetch('/api/sa/click', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body, keepalive: true, credentials: 'same-origin' });
    } catch (e) {}
    if (window.gtag) gtag('event', kind === 'phone' ? 'phone_click' : kind === 'apply' ? 'apply_click' : 'click', { label: label, page_path: location.pathname });
  }
  document.addEventListener('click', function (e) {
    var el = e.target.closest && e.target.closest('a, button, [data-track]');
    if (!el) return;
    var href = el.getAttribute('href') || '';
    var t = el.getAttribute('data-track');
    var label = el.getAttribute('data-track-label') || (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 80);
    var kind;
    if (href.indexOf('tel:') === 0) kind = 'phone';
    else if (href.indexOf('mailto:') === 0) kind = 'email';
    else if (t) kind = ['phone', 'email', 'apply'].indexOf(t) !== -1 ? t : 'cta';
    else if (/^\/apply/.test(href)) kind = 'apply';
    else if (/^https?:/i.test(href) && el.hostname && el.hostname !== location.hostname) kind = 'outbound';
    else if (el.closest('nav.main, .dd-menu, footer.site')) kind = 'nav';
    else if (el.classList.contains('btn')) kind = 'cta';
    if (kind) send(kind, label, href);
  }, true);
})();
