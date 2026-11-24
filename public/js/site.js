(function () {
  // reveal on scroll
  var els = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    els.forEach(function (el, i) { el.style.transitionDelay = (i % 3) * 70 + 'ms'; io.observe(el); });
  } else els.forEach(function (el) { el.classList.add('in'); });
  // mobile menu
  var btn = document.querySelector('.menu-btn');
  if (btn) btn.addEventListener('click', function () {
    var open = document.body.classList.toggle('nav-open');
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  // services dropdown (click/keyboard; hover handled in CSS on desktop)
  document.querySelectorAll('.has-dd > button.dd').forEach(function (b) {
    b.addEventListener('click', function () {
      var li = b.parentElement, open = li.classList.toggle('open');
      b.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    document.querySelectorAll('.has-dd.open').forEach(function (li) { li.classList.remove('open'); li.querySelector('button').setAttribute('aria-expanded', 'false'); });
    document.body.classList.remove('nav-open');
  });
  // quick-start amount output
  var amt = document.getElementById('qs-amt'), out = document.getElementById('qs-out');
  if (amt && out) {
    var fmt = function () { var v = Number(amt.value); out.textContent = '$' + v.toLocaleString('en-US') + (v >= 500000 ? '+' : ''); };
    amt.addEventListener('input', fmt); fmt();
  }
  // contact form
  var cf = document.getElementById('contact-form');
  if (cf) cf.addEventListener('submit', function (e) {
    e.preventDefault();
    var msg = cf.querySelector('.form-msg'), b = cf.querySelector('button[type=submit]');
    var data = {}; new FormData(cf).forEach(function (v, k) { data[k] = v; });
    if (!data.name || (!data.email && !data.phone)) { msg.className = 'form-msg bad'; msg.textContent = 'Please add your name and a phone number or email.'; return; }
    b.disabled = true; b.textContent = 'Sending…';
    fetch('/api/contact', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data), credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j.ok) throw new Error(j.error || 'Something went wrong.');
        cf.reset(); msg.className = 'form-msg ok'; msg.textContent = 'Thanks! A funding specialist will reach out shortly.';
        if (window.gtag) gtag('event', 'generate_lead', { form: 'contact' });
        if (window.fbq) fbq('track', 'Contact');
      })
      .catch(function (err) { msg.className = 'form-msg bad'; msg.textContent = err.message; })
      .finally(function () { b.disabled = false; b.textContent = 'Send Message'; });
  });
})();
