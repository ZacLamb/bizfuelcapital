(function () {
  var form = document.getElementById('apply-form');
  if (!form) return;
  var steps = [].slice.call(form.querySelectorAll('fieldset.step'));
  var stepperItems = [].slice.call(document.querySelectorAll('#stepper li')).filter(function (li) { return !li.classList.contains('secure'); });
  var back = document.getElementById('back'), next = document.getElementById('next'), submit = document.getElementById('submit');
  var msg = document.getElementById('apply-msg'), prog = document.getElementById('prog');
  var cur = 0, files = [];
  var KEY = 'bf_apply_draft_v1';
  var $ = function (n) { return form.elements[n]; };
  var val = function (n) { var e = $(n); if (!e) return ''; if (e.length && !e.tagName) { for (var i = 0; i < e.length; i++) if (e[i].checked) return e[i].value; return ''; } return (e.value || '').trim(); };

  // ---------- masks ----------
  function digits(s) { return String(s || '').replace(/\D/g, ''); }
  var masks = {
    phone: function (v) { var d = digits(v).replace(/^1(?=\d{10})/, '').slice(0, 10); if (d.length < 4) return d; if (d.length < 7) return '(' + d.slice(0, 3) + ') ' + d.slice(3); return '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6); },
    ssn: function (v) { var d = digits(v).slice(0, 9); if (d.length < 4) return d; if (d.length < 6) return d.slice(0, 3) + '-' + d.slice(3); return d.slice(0, 3) + '-' + d.slice(3, 5) + '-' + d.slice(5); },
    ein: function (v) { var d = digits(v).slice(0, 9); return d.length < 3 ? d : d.slice(0, 2) + '-' + d.slice(2); },
    money: function (v) { var s = String(v || '').replace(/[^0-9.]/g, ''); if (!s) return ''; var p = s.split('.'); return Number(p[0] || 0).toLocaleString('en-US') + (p.length > 1 ? '.' + p[1].slice(0, 2) : ''); },
  };
  form.querySelectorAll('[data-mask]').forEach(function (el) {
    el.addEventListener('input', function () { var m = masks[el.dataset.mask]; if (m) el.value = m(el.value); });
  });

  // ---------- draft save (never sensitive fields) ----------
  function save() {
    try {
      var d = {};
      [].forEach.call(form.elements, function (e) {
        if (!e.name || e.type === 'file' || e.dataset.sensitive || e.name === 'company_url') return;
        if (e.type === 'radio') { if (e.checked) d[e.name] = e.value; }
        else if (e.type === 'checkbox') d[e.name] = e.checked;
        else d[e.name] = e.value;
      });
      d._step = cur;
      localStorage.setItem(KEY, JSON.stringify(d));
    } catch (e) {}
  }
  function restore() {
    try {
      var d = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (!d) return;
      Object.keys(d).forEach(function (k) {
        if (k === '_step') return;
        var e = $(k);
        if (!e) return;
        if (e.length && !e.tagName) { for (var i = 0; i < e.length; i++) e[i].checked = e[i].value === d[k]; }
        else if (e.type === 'checkbox') e.checked = !!d[k];
        else if (!e.value || e.tagName === 'SELECT') e.value = d[k];
      });
    } catch (e) {}
  }
  restore();
  form.addEventListener('input', debounce(save, 400));
  form.addEventListener('change', save);
  function debounce(fn, ms) { var t; return function () { clearTimeout(t); t = setTimeout(fn, ms); }; }

  // ---------- conditional sections ----------
  var mailingSame = document.getElementById('mailing_same'), mailingFields = document.getElementById('mailing-fields');
  function syncMailing() { mailingFields.hidden = mailingSame.checked; }
  mailingSame.addEventListener('change', syncMailing); syncMailing();
  var partnerFields = document.getElementById('partner-fields'), coSign = document.getElementById('co-sign');
  function syncPartner() { var yes = val('has_partner_choice') === 'Yes'; partnerFields.hidden = !yes; coSign.hidden = !yes; }
  form.querySelectorAll('[name=has_partner_choice]').forEach(function (r) { r.addEventListener('change', syncPartner); }); syncPartner();
  function prefillOwnerAddr() {
    var e = $('owner_business_address');
    if (e && !e.value && val('business_address')) e.value = [val('business_address'), val('business_city'), (val('business_state') + ' ' + val('business_zip')).trim()].filter(Boolean).join(', ');
    var p = $('partner_business_address');
    if (p && !p.value && e && e.value) p.value = e.value;
    var s = $('signer_name'); if (s && !s.value && val('owner_name')) s.value = val('owner_name');
    var c = $('co_signer_name'); if (c && !c.value && val('partner_name')) c.value = val('partner_name');
  }

  // ---------- validation ----------
  var RULES = {
    owner_email: function (v) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) || 'Enter a valid email'; },
    business_email: function (v) { return !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) || 'Enter a valid email'; },
    partner_email: function (v) { return !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) || 'Enter a valid email'; },
    owner_ssn: function (v) { return digits(v).length === 9 || 'SSN must be 9 digits'; },
    partner_ssn: function (v) { return !v || digits(v).length === 9 || 'SSN must be 9 digits'; },
    federal_tax_id: function (v) { return digits(v).length === 9 || 'EIN must be 9 digits'; },
    owner_cell: function (v) { return digits(v).length >= 10 || 'Enter a 10-digit phone'; },
    business_phone: function (v) { return digits(v).length >= 10 || 'Enter a 10-digit phone'; },
    owner_ownership: function (v) { var n = Number(v); return (n > 0 && n <= 100) || 'Enter 1–100'; },
    business_zip: function (v) { return /^\d{5}(-?\d{4})?$/.test(v) || 'Enter a 5-digit zip'; },
    owner_zip: function (v) { return /^\d{5}(-?\d{4})?$/.test(v) || 'Enter a 5-digit zip'; },
    owner_dob: function (v) { var d = new Date(v); var age = (Date.now() - d) / 31557600000; return (age >= 18 && age < 110) || 'Enter a valid date of birth'; },
    business_start_date: function (v) { return new Date(v) <= new Date() || 'Start date can’t be in the future'; },
  };
  function setErr(el, text) {
    var box = el.closest('.f'); if (!box) return;
    var err = box.querySelector('.err');
    if (err) err.textContent = text || '';
    if (el.tagName) el.setAttribute('aria-invalid', text ? 'true' : 'false');
  }
  function validateStep(i) {
    var ok = true, first = null;
    var fs = steps[i];
    var seen = {};
    fs.querySelectorAll('input, select, textarea').forEach(function (el) {
      if (!el.name || el.type === 'file' || el.closest('[hidden]') || seen[el.name]) return;
      seen[el.name] = 1;
      var v = val(el.name), msg = '';
      if (el.required && !v) msg = 'Required';
      else if (v && RULES[el.name]) { var r = RULES[el.name](v); if (r !== true) msg = r; }
      if (el.name === 'partner_name' && val('has_partner_choice') === 'Yes' && !v) msg = 'Required';
      setErr(el, msg);
      if (msg) { ok = false; if (!first) first = el; }
    });
    if (i === steps.length - 1) {
      var agree = document.getElementById('agree');
      setErr(agree, agree.checked ? '' : 'Please check this box to submit');
      if (!agree.checked) { ok = false; first = first || agree; }
      var pad = pads.signature;
      var sigBox = form.querySelector('[data-sig="signature"]').closest('.f');
      sigBox.querySelector('.err').textContent = pad && pad.empty ? 'Please sign here' : '';
      if (pad && pad.empty) { ok = false; first = first || sigBox; }
    }
    if (first) { first.scrollIntoView({ behavior: 'smooth', block: 'center' }); if (first.focus) setTimeout(function () { first.focus({ preventScroll: true }); }, 250); }
    return ok;
  }
  form.addEventListener('input', function (e) { if (e.target.getAttribute('aria-invalid') === 'true') setErr(e.target, ''); });

  // ---------- step navigation ----------
  function show(i) {
    cur = i;
    steps.forEach(function (s, k) { s.hidden = k !== i; });
    stepperItems.forEach(function (li, k) { li.classList.toggle('on', k === i); li.classList.toggle('done', k < i); });
    back.hidden = i === 0;
    next.hidden = i === steps.length - 1;
    submit.hidden = i !== steps.length - 1;
    prog.style.width = ((i + 1) / steps.length * 100) + '%';
    if (i === steps.length - 1) { prefillOwnerAddr(); buildReview(); setTimeout(function () { Object.keys(pads).forEach(function (k) { pads[k].resize(); }); }, 30); }
    if (i === 2) prefillOwnerAddr();
    var top = form.getBoundingClientRect().top + window.scrollY - 100;
    if (window.scrollY > top) window.scrollTo({ top: top, behavior: 'smooth' });
    save();
  }
  next.addEventListener('click', function () { if (validateStep(cur)) show(cur + 1); });
  back.addEventListener('click', function () { show(cur - 1); });

  // ---------- files ----------
  var input = document.getElementById('statements'), list = document.getElementById('file-list'), drop = document.getElementById('drop');
  function renderFiles() {
    list.innerHTML = '';
    files.forEach(function (f, i) {
      var li = document.createElement('li');
      var name = document.createElement('span'); name.textContent = f.name + ' · ' + (f.size / 1048576).toFixed(1) + ' MB';
      var rm = document.createElement('button'); rm.type = 'button'; rm.textContent = 'Remove'; rm.setAttribute('aria-label', 'Remove ' + f.name);
      rm.onclick = function () { files.splice(i, 1); renderFiles(); };
      li.appendChild(name); li.appendChild(rm); list.appendChild(li);
    });
  }
  function addFiles(fl) {
    [].forEach.call(fl, function (f) {
      if (files.length >= 6) return alert('Up to 6 files, please.');
      if (f.size > 15 * 1048576) return alert(f.name + ' is over 15 MB.');
      if (!/pdf|png|jpe?g|heic|heif/i.test(f.type + f.name)) return alert(f.name + ' must be a PDF or photo.');
      files.push(f);
    });
    renderFiles();
  }
  input.addEventListener('change', function () { addFiles(input.files); input.value = ''; });
  ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
  ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
  drop.addEventListener('drop', function (e) { addFiles(e.dataTransfer.files); });

  // ---------- signature pads ----------
  var pads = {};
  form.querySelectorAll('.sig').forEach(function (box) {
    var c = box.querySelector('canvas'), ctx = c.getContext('2d'), drawing = false, last = null;
    var pad = { empty: true, canvas: c };
    pad.resize = function () {
      var r = c.getBoundingClientRect(); if (!r.width) return;
      var data = pad.empty ? null : c.toDataURL();
      var dpr = Math.max(1, window.devicePixelRatio || 1);
      c.width = r.width * dpr; c.height = r.height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0E1430';
      if (data) { var img = new Image(); img.onload = function () { ctx.drawImage(img, 0, 0, r.width, r.height); }; img.src = data; }
    };
    function pos(e) { var r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
    c.addEventListener('pointerdown', function (e) { drawing = true; last = pos(e); c.setPointerCapture(e.pointerId); ctx.beginPath(); ctx.arc(last.x, last.y, 1.1, 0, Math.PI * 2); ctx.fillStyle = '#0E1430'; ctx.fill(); pad.empty = false; });
    c.addEventListener('pointermove', function (e) { if (!drawing) return; var p = pos(e); ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke(); last = p; });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (ev) { c.addEventListener(ev, function () { drawing = false; }); });
    box.querySelector('.clear').addEventListener('click', function () { ctx.clearRect(0, 0, c.width, c.height); pad.empty = true; });
    pad.data = function () {
      if (pad.empty) return '';
      // crop to ink + transparent background so it sits cleanly on the PDF line
      var w = c.width, h = c.height, px = ctx.getImageData(0, 0, w, h).data, x0 = w, y0 = h, x1 = 0, y1 = 0;
      for (var y = 0; y < h; y += 2) for (var x = 0; x < w; x += 2) if (px[(y * w + x) * 4 + 3] > 0) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (x1 <= x0) return '';
      var o = document.createElement('canvas'); o.width = x1 - x0 + 8; o.height = y1 - y0 + 8;
      o.getContext('2d').drawImage(c, x0 - 4, y0 - 4, o.width, o.height, 0, 0, o.width, o.height);
      return o.toDataURL('image/png');
    };
    pads[box.dataset.sig] = pad;
  });
  window.addEventListener('resize', debounce(function () { Object.keys(pads).forEach(function (k) { pads[k].resize(); }); }, 200));

  // ---------- review ----------
  var LABELS = [
    ['Business', [['business_legal_name', 'Legal name'], ['dba', 'DBA'], ['legal_entity', 'Entity'], ['state_of_registration', 'State of registration'], ['federal_tax_id', 'EIN', 'mask'], ['business_start_date', 'Start date'], ['business_phone', 'Phone'], ['business_address', 'Address']]],
    ['Owner', [['owner_name', 'Name'], ['owner_ownership', 'Ownership %'], ['owner_cell', 'Cell'], ['owner_email', 'Email'], ['owner_ssn', 'SSN', 'mask'], ['owner_home_address', 'Home address']]],
    ['Funding', [['requested_amount', 'Requested', 'usd'], ['use_of_funds', 'Use of funds'], ['monthly_revenue', 'Avg monthly revenue', 'usd'], ['gross_annual_sales', 'Gross annual sales', 'usd']]],
  ];
  function buildReview() {
    var el = document.getElementById('review'); el.innerHTML = '';
    LABELS.forEach(function (sec) {
      var h = document.createElement('b'); h.textContent = sec[0]; h.style.cssText = 'display:block;color:var(--red);font-family:var(--display);letter-spacing:.1em;text-transform:uppercase;margin:6px 0 8px';
      var dl = document.createElement('dl');
      sec[1].forEach(function (f) {
        var v = val(f[0]); if (!v) return;
        if (f[2] === 'mask') v = '•••-' + digits(v).slice(-4);
        if (f[2] === 'usd') v = '$' + v;
        var dt = document.createElement('dt'); dt.textContent = f[1];
        var dd = document.createElement('dd'); dd.textContent = v;
        dl.appendChild(dt); dl.appendChild(dd);
      });
      el.appendChild(h); el.appendChild(dl);
    });
    if (val('has_partner_choice') === 'Yes') { var p = document.createElement('p'); p.style.margin = '6px 0 0'; p.textContent = '2nd owner: ' + val('partner_name') + (val('partner_ownership') ? ' (' + val('partner_ownership') + '%)' : ''); el.appendChild(p); }
    var f = document.createElement('p'); f.style.margin = '6px 0 0'; f.textContent = files.length ? files.length + ' bank statement file(s) attached' : 'No bank statements attached — you can send them after.'; el.appendChild(f);
    var edit = document.createElement('p'); edit.style.margin = '10px 0 0'; edit.innerHTML = '<a href="#" id="edit-start">Edit answers</a>';
    el.appendChild(edit);
    document.getElementById('edit-start').onclick = function (e) { e.preventDefault(); show(0); };
  }

  // ---------- submit ----------
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (!validateStep(cur)) return;
    msg.className = 'form-msg'; msg.textContent = '';
    var fd = new FormData();
    [].forEach.call(form.elements, function (el) {
      if (!el.name || el.type === 'file' || el.closest('[hidden]') && el.name.indexOf('partner_') === 0) return;
      if ((el.type === 'radio' || el.type === 'checkbox') && !el.checked) return;
      var v = el.value;
      if (el.dataset.mask === 'money') v = v.replace(/,/g, '');
      fd.append(el.name, v);
    });
    fd.set('has_partner', val('has_partner_choice') === 'Yes' ? 'yes' : '');
    fd.set('signature', pads.signature ? pads.signature.data() : '');
    if (pads.co_signature && val('has_partner_choice') === 'Yes') fd.set('co_signature', pads.co_signature.data());
    files.forEach(function (f) { fd.append('statements', f, f.name); });
    submit.disabled = true; submit.querySelector('.label').hidden = true; submit.querySelector('.sending').classList.add('on');
    fetch('/api/apply', { method: 'POST', body: fd, credentials: 'same-origin' })
      .then(function (r) { return r.json().catch(function () { return { ok: false, errors: ['Unexpected server response.'] }; }); })
      .then(function (j) {
        if (j.ok) {
          try { localStorage.removeItem(KEY); } catch (e) {}
          if (window.gtag) gtag('event', 'generate_lead', { form: 'application' });
          if (window.fbq) fbq('track', 'Lead');
          location.href = j.redirect || '/thank-you';
          return;
        }
        throw new Error((j.errors || ['Something went wrong.']).join(' · '));
      })
      .catch(function (err) {
        msg.className = 'form-msg bad'; msg.textContent = err.message || 'Network error — please try again.';
        submit.disabled = false; submit.querySelector('.label').hidden = false; submit.querySelector('.sending').classList.remove('on');
      });
  });

  show(0);
})();
