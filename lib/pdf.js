// Fills BizFuel's own paper application (assets/application-template.pdf) with the applicant's answers,
// so the PDF in GHL looks exactly like the form BizFuel already sends to funders.
// Coordinates were measured from the template (612 x 1077.73 pt, origin top-left in the table below).
const fs = require('fs');
const path = require('path');
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const fmt = require('./format');

const TEMPLATE = fs.readFileSync(path.join(__dirname, '..', 'assets', 'application-template.pdf'));
const H = 1077.73;
const INK = rgb(0.07, 0.11, 0.25);
const L_END = 298;  // right edge of left-column boxes
const R_END = 563;  // right edge of right-column / full-width boxes

// [key, labelRightX, labelBottomY, rightEdge]
const LINES = [
  ['business_legal_name', 139.0, 172.7, L_END],
  ['dba', 125.4, 203.9, L_END],
  ['state_of_registration', 177.9, 235.6, L_END],
  ['legal_entity', 94.5, 267.2, L_END],
  ['federal_tax_id', 105.2, 301.9, L_END],
  ['business_start_date', 129.7, 333.9, L_END],
  ['business_address', 117.7, 365.9, L_END],
  ['mailing_address', 114.1, 426.9, L_END],
  ['staffed_by', 86.2, 488.6, L_END],
  ['business_phone', 113.5, 519.4, L_END],
  ['business_email', 106.2, 552.1, L_END],
  ['company_website', 125.6, 585.4, L_END],
  ['business_description', 137.0, 662.5, L_END],
  ['open_bankruptcy', 127.6, 693.4, L_END],
  ['monthly_rent', 207.6, 755.6, L_END],
  ['landlord_contact', 219.8, 786.2, L_END],

  ['owner_name', 424.9, 173.1, R_END],
  ['owner_ownership', 468.1, 203.7, R_END],
  ['owner_business_address', 429.7, 234.8, R_END],
  ['owner_home_address', 417.2, 266.2, R_END],
  ['owner_dob', 408.3, 328.0, R_END],
  ['owner_ssn', 457.3, 358.8, R_END],
  ['owner_contact_info', 443.3, 389.8, R_END],
  ['owner_cell', 398.9, 420.7, R_END],
  ['owner_email', 415.3, 451.6, R_END],

  ['partner_name', 425.5, 522.7, R_END],
  ['partner_ownership', 468.7, 553.3, R_END],
  ['partner_business_address', 430.3, 584.4, R_END],
  ['partner_home_address', 417.8, 615.8, R_END],
  ['partner_dob', 408.8, 677.6, R_END],
  ['partner_ssn', 457.9, 708.4, R_END],
  ['partner_contact_info', 443.9, 739.4, R_END],
  ['partner_cell', 399.5, 770.3, R_END],
  ['partner_email', 415.9, 801.1, R_END],

  ['use_of_funds', 227.7, 863.0, R_END],
  ['requested_amount', 174.5, 892.1, R_END],
  ['gross_annual_sales', 257.2, 922.3, R_END],
];

// City / State / Zip rows: [prefix, bottomY, [cityX0, cityX1], [stateX0, stateX1], [zipX0, zipX1]]
const CSZ = [
  ['business', 396.4, [61, 104], [135, 194], [216, L_END]],
  ['mailing', 457.4, [61, 104], [135, 194], [216, L_END]],
  ['owner', 296.3, [370, 410], [441, 500], [522, R_END]],
  ['partner', 645.8, [371, 411], [442, 501], [523, R_END]],
];

function fit(font, text, maxW, size = 9, min = 6) {
  let s = size;
  while (s > min && font.widthOfTextAtSize(text, s) > maxW) s -= 0.25;
  let t = text;
  while (t.length > 1 && font.widthOfTextAtSize(t, s) > maxW) t = t.slice(0, -2) + '…';
  return { t, s };
}
// pdf-lib's standard fonts are WinAnsi only; drop anything they can't draw.
const safe = (v) => String(v ?? '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/[^\x20-\x7E\xA0-\xFF…]/g, '').trim();

function draw(page, font, text, x, bottom, right) {
  const v = safe(text);
  if (!v) return;
  const { t, s } = fit(font, v, right - x);
  page.drawText(t, { x, y: H - bottom + 1.6, size: s, font, color: INK });
}

async function embedSig(pdf, dataUrl) {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || '');
  if (!m) return null;
  try { return await pdf.embedPng(Buffer.from(m[1], 'base64')); } catch { return null; }
}
function placeSig(page, img, x0, x1, bottom, maxH = 30) {
  const w = x1 - x0;
  const scale = Math.min(w / img.width, maxH / img.height);
  page.drawImage(img, { x: x0 + 2, y: H - bottom + 3, width: img.width * scale, height: img.height * scale });
}

/** @param d normalized application (see lib/format.normalize) */
async function buildApplicationPdf(d, meta = {}) {
  const pdf = await PDFDocument.load(TEMPLATE);
  const page = pdf.getPage(0);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  pdf.setTitle(`Funding Application - ${safe(d.business_legal_name)}`);
  pdf.setAuthor('BizFuel Capital');
  pdf.setSubject('Funding Application');
  pdf.setCreator('bizfuelcapital.com');

  const pretty = fmt.forPdf(d);
  for (const [key, lx, bottom, right] of LINES) draw(page, font, pretty[key], lx + 5, bottom, right);
  for (const [p, bottom, c, s, z] of CSZ) {
    draw(page, font, pretty[`${p}_city`], c[0], bottom, c[1]);
    draw(page, font, pretty[`${p}_state`], s[0], bottom, s[1]);
    draw(page, font, pretty[`${p}_zip`], z[0], bottom, z[1]);
  }

  // Rent / Mortgage / Owned: tick the printed box, or write "Owned" (the form has no box for it).
  const ro = String(d.rent_or_own || '').toLowerCase();
  const tick = (x0, top) => page.drawText('X', { x: x0 + 2.2, y: H - top - 9.2, size: 9, font: bold, color: INK });
  if (ro === 'rent') tick(170, 713.5);
  else if (ro === 'mortgage') tick(222, 713.5);
  else if (ro === 'owned') page.drawText('Owned', { x: 288 - bold.widthOfTextAtSize('Owned', 8), y: H - 723, size: 8, font: bold, color: INK });

  // The 4th funding row on the paper form repeats "Gross Annual Sales" three times (a typo on the
  // original). Re-label it so funders see what's actually there: average monthly revenue.
  page.drawRectangle({ x: 36, y: H - 954.5, width: 470, height: 15, color: rgb(0.906, 0.906, 0.906) });
  const lbl = 'Average Monthly Revenue (Last 3 Months):';
  page.drawText(lbl, { x: 38.8, y: H - 949.6, size: 9.2, font, color: rgb(0.2, 0.2, 0.2) });
  draw(page, font, pretty.monthly_revenue, 38.8 + font.widthOfTextAtSize(lbl, 9.2) + 5, 951.2, R_END);

  // Signatures + date
  const sig1 = await embedSig(pdf, d.signature);
  const sig2 = await embedSig(pdf, d.co_signature);
  if (sig1) placeSig(page, sig1, 134, 228, 1052);
  else draw(page, font, d.signer_name, 136, 1052.5, 228);
  draw(page, font, pretty.signature_date, 259, 1052.5, 330);
  if (sig2) placeSig(page, sig2, 452, 590, 1052);
  else if (d.co_signer_name) draw(page, font, d.co_signer_name, 454, 1052.5, 590);

  // E-sign audit line
  const audit = safe(`Signed electronically via ${meta.site || 'bizfuelcapital.com'} on ${meta.when || new Date().toISOString()}${meta.ip ? ' from IP ' + meta.ip : ''}. Ref ${meta.ref || ''}`);
  page.drawText(audit, { x: 34.5, y: 8, size: 5.5, font, color: rgb(0.45, 0.45, 0.45) });

  return Buffer.from(await pdf.save());
}

module.exports = { buildApplicationPdf };
