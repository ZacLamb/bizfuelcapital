const { FIELDS, BY_KEY } = require('./fields');

const digits = (v) => String(v ?? '').replace(/\D/g, '');
const clean = (v, max = 300) => String(v ?? '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

// Accepts YYYY-MM-DD (date inputs) or MM/DD/YYYY. Returns {y,m,d} or null.
function parseDate(v) {
  const s = String(v || '').trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return { y: +m[1], m: +m[2], d: +m[3] };
  m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/.exec(s);
  if (m) return { y: m[3].length === 2 ? 2000 + +m[3] : +m[3], m: +m[1], d: +m[2] };
  return null;
}
const pad = (n) => String(n).padStart(2, '0');
const isoDate = (v) => { const p = parseDate(v); return p ? `${p.y}-${pad(p.m)}-${pad(p.d)}` : ''; };
const usDate = (v) => { const p = parseDate(v); return p ? `${pad(p.m)}/${pad(p.d)}/${p.y}` : clean(v); };
const money = (v) => { const n = Number(String(v ?? '').replace(/[^0-9.]/g, '')); return Number.isFinite(n) && String(v ?? '').trim() !== '' ? n : null; };
const usd = (v) => { const n = money(v); return n === null ? '' : '$' + n.toLocaleString('en-US', { maximumFractionDigits: 2 }); };
const pct = (v) => { const n = Number(String(v ?? '').replace(/[^0-9.]/g, '')); return String(v ?? '').trim() === '' || !Number.isFinite(n) ? '' : `${n}%`; };
const phone = (v) => { const d = digits(v).replace(/^1(?=\d{10}$)/, ''); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : clean(v, 30); };
const ssn = (v) => { const d = digits(v); return d.length === 9 ? `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}` : clean(v, 20); };
const ein = (v) => { const d = digits(v); return d.length === 9 ? `${d.slice(0, 2)}-${d.slice(2)}` : clean(v, 20); };

/** Raw form body -> cleaned object with only known keys (+ signatures). */
function normalize(body) {
  const out = {};
  for (const f of FIELDS) {
    const max = f.key === 'business_description' || f.key === 'use_of_funds' ? 600 : 200;
    out[f.key] = clean(body[f.key], max);
  }
  out.has_partner = /^(1|true|yes|on)$/i.test(String(body.has_partner || body.has_partner_choice || ''));
  if (!out.has_partner) for (const k of Object.keys(out)) if (k.startsWith('partner_')) out[k] = '';
  out.mailing_same = /^(1|true|yes|on)$/i.test(String(body.mailing_same || ''));
  if (out.mailing_same) {
    out.mailing_address = out.business_address; out.mailing_city = out.business_city;
    out.mailing_state = out.business_state; out.mailing_zip = out.business_zip;
  }
  out.signature = String(body.signature || '').slice(0, 400000);
  out.co_signature = out.has_partner ? String(body.co_signature || '').slice(0, 400000) : '';
  if (!out.signature_date) out.signature_date = new Date().toISOString().slice(0, 10);
  if (out.company_website && !/^https?:\/\//i.test(out.company_website)) out.company_website = 'https://' + out.company_website.replace(/^\/+/, '');
  return out;
}

function validate(d) {
  const errors = [];
  for (const f of FIELDS) if (f.required && !d[f.key]) errors.push(`${f.label} is required`);
  if (d.owner_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.owner_email)) errors.push('Owner email looks invalid');
  if (d.owner_ssn && digits(d.owner_ssn).length !== 9) errors.push('Social Security Number must be 9 digits');
  if (d.federal_tax_id && digits(d.federal_tax_id).length !== 9) errors.push('Federal Tax ID must be 9 digits');
  if (d.has_partner && !d.partner_name) errors.push('2nd owner name is required (or remove the 2nd owner)');
  if (!/^data:image\/png;base64,/.test(d.signature || '')) errors.push('Please sign the application with your finger or mouse');
  return errors;
}

/** Display formatting used on the PDF. */
function forPdf(d) {
  const o = { ...d };
  for (const f of FIELDS) {
    const v = d[f.key];
    if (!v) continue;
    if (f.type === 'date') o[f.key] = usDate(v);
    else if (f.type === 'money') o[f.key] = usd(v);
    else if (f.type === 'percent') o[f.key] = pct(v);
  }
  for (const k of ['business_phone', 'owner_cell', 'partner_cell']) if (d[k]) o[k] = phone(d[k]);
  for (const k of ['owner_ssn', 'partner_ssn']) if (d[k]) o[k] = ssn(d[k]);
  if (d.federal_tax_id) o.federal_tax_id = ein(d.federal_tax_id);
  if (d.company_website) o.company_website = d.company_website.replace(/^https?:\/\//i, '').replace(/\/$/, '');
  return o;
}

module.exports = { normalize, validate, forPdf, isoDate, usDate, money, usd, pct, phone, ssn, ein, digits, clean, BY_KEY };
