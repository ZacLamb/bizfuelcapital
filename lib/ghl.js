// Pushes a website application into the BizFuel GHL sub-account.
//   1. Resolve every application field to a contact custom field by NAME (aliases first, so the
//      Fundara snapshot names map automatically). Missing ones are created (GHL_CREATE_FIELDS=false to stop).
//   2. Upsert the contact (dedupes on the sub-account's email/phone rule) with all values + tags.
//   3. Upload the filled PDF into the "Application" FILE_UPLOAD field (same method as Survey-to-App:
//      POST /forms/upload-custom-files — a PUT of a URL never renders in a file field).
//   4. Upload bank statements one per slot into "Bank Statement 1", "Bank Statement 2", ... (fallback: "Bank Statements").
//   5. Add a note, and put the contact in Pre-Submissions > Applications Received (GHL_PIPELINE_NAME / GHL_STAGE_NAME,
//      or GHL_PIPELINE_ID + GHL_STAGE_ID): moves their open opportunity in that pipeline, or creates one.
const { FIELDS } = require('./fields');
const fmt = require('./format');

const BASE = process.env.GHL_BASE_URL || 'https://services.leadconnectorhq.com';
const env = (k, d = '') => process.env[k] || d;
const configured = () => Boolean(env('GHL_API_KEY') && env('GHL_LOCATION_ID'));
const headers = (extra = {}) => ({ Authorization: `Bearer ${env('GHL_API_KEY')}`, Version: '2021-07-28', Accept: 'application/json', ...extra });
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9%#]+/g, ' ').trim();

async function api(method, path, body, isForm = false) {
  const r = await fetch(BASE + path, {
    method,
    headers: isForm ? headers() : headers({ 'Content-Type': 'application/json' }),
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  });
  const text = await r.text();
  let json; try { json = text ? JSON.parse(text) : {}; } catch { json = { raw: text }; }
  if (!r.ok) {
    const err = new Error(`GHL ${method} ${path.split('?')[0]} -> ${r.status}: ${text.slice(0, 300)}`);
    err.status = r.status; err.body = json;
    throw err;
  }
  return json;
}

// ---------- custom field catalog ----------
let cache = null;
async function catalog(force = false) {
  if (!force && cache && Date.now() - cache.at < 10 * 60e3) return cache.fields;
  const loc = env('GHL_LOCATION_ID');
  const j = await api('GET', `/locations/${loc}/customFields?model=contact`);
  const fields = (j.customFields || []).filter((f) => !f.model || f.model === 'contact');
  cache = { at: Date.now(), fields };
  return fields;
}
function findField(fields, names, dataType) {
  for (const n of names) {
    const hit = fields.find((f) => norm(f.name) === norm(n) && (!dataType || f.dataType === dataType));
    if (hit) return hit;
  }
  return null;
}
const createType = (f) => (f.type === 'money' ? 'MONETORY' : ['business_description', 'use_of_funds'].includes(f.key) ? 'LARGE_TEXT' : 'TEXT');

async function createField(name, dataType, extra = {}) {
  const loc = env('GHL_LOCATION_ID');
  const j = await api('POST', `/locations/${loc}/customFields`, { name, dataType, model: 'contact', ...extra });
  const f = j.customField || j;
  if (cache) cache.fields.push(f);
  console.log(`[ghl] created custom field "${name}" (${dataType})`);
  return f;
}

/** key -> GHL custom field, creating missing ones. Returns { map, created[] }. */
async function resolveFields() {
  const fields = await catalog();
  const map = {}; const created = [];
  const allowCreate = env('GHL_CREATE_FIELDS', 'true') !== 'false';
  for (const f of FIELDS) {
    if (!f.ghl) continue;
    let hit = findField(fields, [...(f.aliases || []), f.ghl]);
    if (!hit && allowCreate) {
      try { hit = await createField(f.ghl, createType(f)); created.push(f.ghl); } catch (e) { console.error('[ghl] create field failed', f.ghl, e.message); }
    }
    if (hit) map[f.key] = hit;
  }
  return { map, created };
}

// Shape a value for the field's data type. Returns undefined to skip (e.g. no matching dropdown option).
function valueFor(field, def, raw) {
  if (raw === '' || raw == null) return undefined;
  const t = field.dataType;
  const opts = (field.picklistOptions || field.options || []).map((o) => (typeof o === 'string' ? o : o.label || o.name || o.key || ''));
  const pick = (v) => {
    const n = norm(v);
    return opts.find((o) => norm(o) === n) || opts.find((o) => norm(o).startsWith(n) || n.startsWith(norm(o)));
  };
  switch (t) {
    case 'FILE_UPLOAD': case 'TEXTBOX_LIST': case 'SIGNATURE': return undefined;
    case 'DATE': return fmt.isoDate(raw) || undefined;
    case 'MONETORY': case 'NUMERICAL': case 'FLOAT': { const n = fmt.money(raw); return n === null ? undefined : n; }
    case 'PHONE': return fmt.phone(raw);
    case 'SINGLE_OPTIONS': case 'RADIO': return pick(raw) || undefined;
    case 'MULTIPLE_OPTIONS': case 'CHECKBOX': { const p = pick(raw); return p ? [p] : undefined; }
    default: {
      if (def.type === 'date') return fmt.usDate(raw);
      if (def.type === 'money') return fmt.usd(raw);
      if (def.type === 'percent') return fmt.pct(raw);
      if (def.key.endsWith('_ssn')) return fmt.ssn(raw);
      if (def.key === 'federal_tax_id') return fmt.ein(raw);
      if (/_cell$|_phone$/.test(def.key)) return fmt.phone(raw);
      return String(raw);
    }
  }
}

function e164(v) { const d = fmt.digits(v); if (d.length === 10) return '+1' + d; if (d.length === 11 && d[0] === '1') return '+' + d; return v || ''; }

function splitName(full) {
  const parts = String(full || '').trim().split(/\s+/);
  if (parts.length < 2) return { firstName: parts[0] || '', lastName: '' };
  return { firstName: parts.slice(0, -1).join(' '), lastName: parts[parts.length - 1] };
}

// ---------- file uploads ----------
async function uploadToFileField(contactId, fieldId, files) {
  const loc = env('GHL_LOCATION_ID');
  const form = new FormData();
  for (const f of files) form.append(fieldId, new Blob([f.buffer], { type: f.mimetype || 'application/pdf' }), f.filename);
  await api('POST', `/forms/upload-custom-files?contactId=${contactId}&locationId=${loc}`, form, true);
  // Verify it rendered as a document (GHL can 200 and store nothing).
  await new Promise((r) => setTimeout(r, 1200));
  const c = await api('GET', `/contacts/${contactId}`);
  const v = (c.contact?.customFields || []).find((x) => x.id === fieldId)?.value;
  return Boolean(v && typeof v === 'object' && Object.values(v).some((e) => e && e.url));
}
async function uploadToMedia(file) {
  const form = new FormData();
  form.append('file', new Blob([file.buffer], { type: file.mimetype || 'application/pdf' }), file.filename);
  form.append('name', file.filename);
  const j = await api('POST', `/medias/upload-file`, form, true);
  return j.url || j.data?.url || '';
}
async function fileField(name, create) {
  const fields = await catalog();
  let f = findField(fields, [name], 'FILE_UPLOAD');
  if (!f && create && env('GHL_CREATE_FIELDS', 'true') !== 'false') {
    try { f = await createField(name, 'FILE_UPLOAD', { acceptedFormat: ['.pdf', '.png', '.jpg', '.jpeg'], isMultipleFile: true, maxNumberOfFiles: 10 }); }
    catch (e) { console.error('[ghl] could not create file field', name, e.message); }
  }
  return f;
}

// ---------- main ----------
/**
 * @param d normalized application
 * @param pdf { buffer, filename }
 * @param statements [{ buffer, filename, mimetype }]
 * @param ctx { trafficSource, ref }
 */
async function pushApplication(d, pdf, statements = [], ctx = {}) {
  if (!configured()) throw new Error('GHL_API_KEY / GHL_LOCATION_ID are not set');
  const loc = env('GHL_LOCATION_ID');
  const { map, created } = await resolveFields();

  const customFields = [];
  for (const def of FIELDS) {
    const field = map[def.key];
    if (!field) continue;
    const v = valueFor(field, def, d[def.key]);
    if (v !== undefined) customFields.push({ id: field.id, field_value: v });
  }

  const tags = env('GHL_TAGS', 'website application,bizfuel website').split(',').map((t) => t.trim()).filter(Boolean);
  const contact = {
    locationId: loc,
    ...splitName(d.owner_name),
    name: d.owner_name,
    email: d.owner_email,
    phone: e164(d.owner_cell),
    companyName: d.business_legal_name,
    address1: d.owner_home_address,
    city: d.owner_city,
    state: d.owner_state,
    postalCode: d.owner_zip,
    country: 'US',
    website: d.company_website || undefined,
    dateOfBirth: fmt.isoDate(d.owner_dob) || undefined,
    source: ctx.trafficSource ? `Website Application (${ctx.trafficSource})` : 'Website Application',
    tags,
    customFields,
  };

  let up;
  try {
    up = await api('POST', '/contacts/upsert', contact);
  } catch (e) {
    // One bad value (e.g. a dropdown option GHL rejects) shouldn't lose the lead: retry without custom fields,
    // then write them one by one so only the bad one is dropped.
    console.error('[ghl] upsert failed, retrying field-by-field:', e.message);
    up = await api('POST', '/contacts/upsert', { ...contact, customFields: [] });
    const id = up.contact?.id;
    for (const cf of customFields) {
      try { await api('PUT', `/contacts/${id}`, { customFields: [cf] }); } catch (err) { console.error('[ghl] field rejected', cf.id, err.message); }
    }
  }
  const contactId = up.contact?.id || up.id;
  if (!contactId) throw new Error('GHL upsert returned no contact id');
  const result = { contactId, createdFields: created, pdf: 'none', statements: 'none', opportunity: 'skipped' };

  // Application PDF
  const links = [];
  try {
    const appField = await fileField(env('GHL_APP_FIELD', 'Application'), true);
    if (appField && (await uploadToFileField(contactId, appField.id, [{ ...pdf, mimetype: 'application/pdf' }]))) result.pdf = 'file field';
    else { const url = await uploadToMedia(pdf); links.push(`Application PDF: ${url}`); result.pdf = 'media library'; }
  } catch (e) {
    console.error('[ghl] PDF upload failed', e.message);
    try { const url = await uploadToMedia(pdf); links.push(`Application PDF: ${url}`); result.pdf = 'media library'; } catch (e2) { result.pdf = 'failed'; }
  }

  // Uploaded documents: file N goes into "Bank Statement N" (slots 1..10).
  // Anything beyond the slots (or a missing slot) goes into the "Extra Files" field,
  // then the combined "Bank Statements" field, then the media library + note link.
  if (statements.length) {
    const prefix = env('GHL_STATEMENT_SLOT_PREFIX', 'Bank Statement');
    const placed = [];
    const extras = [];
    for (let i = 0; i < statements.length; i++) {
      try {
        const slot = await fileField(`${prefix} ${i + 1}`, false);
        if (slot && (await uploadToFileField(contactId, slot.id, [statements[i]]))) { placed.push(`slot ${i + 1}`); continue; }
      } catch (e) { console.log('[ghl] statement slot error:', e.message); }
      extras.push(statements[i]);
    }
    if (extras.length) {
      let where = '';
      try {
        const ex = await fileField(env('GHL_EXTRA_FIELD', 'Extra Files'), false);
        if (ex && (await uploadToFileField(contactId, ex.id, extras))) where = `extra files (${extras.length})`;
        else {
          const bs = await fileField(env('GHL_STATEMENTS_FIELD', 'Bank Statements'), false);
          if (bs && (await uploadToFileField(contactId, bs.id, extras))) where = `combined field (${extras.length})`;
        }
      } catch (e) { console.log('[ghl] extra files error:', e.message); }
      if (!where) {
        for (const s2 of extras) {
          try { links.push(`Document: ${await uploadToMedia(s2)}`); } catch (e2) { links.push(`Document upload failed: ${s2.filename}`); }
        }
        where = `media library (${extras.length})`;
      }
      placed.push(where);
    }
    result.statements = placed.join(', ');
  }

  // Note (no SSN / DOB / EIN in notes)
  const note = [
    `New website application${ctx.ref ? ' · Ref ' + ctx.ref : ''}`,
    ctx.signedAt ? `Signed on the website ${ctx.signedAt}${ctx.ip ? ' from IP ' + ctx.ip : ''}` : null,
    `Business: ${d.business_legal_name}${d.dba ? ' (DBA ' + d.dba + ')' : ''} · ${d.legal_entity} · ${d.state_of_registration}`,
    `Requested: ${fmt.usd(d.requested_amount)} for ${d.use_of_funds}`,
    `Avg monthly revenue: ${fmt.usd(d.monthly_revenue)} · Gross annual sales: ${fmt.usd(d.gross_annual_sales)}`,
    `Started: ${fmt.usDate(d.business_start_date)} · Open bankruptcy: ${d.open_bankruptcy} · ${d.rent_or_own}`,
    d.has_partner ? `2nd owner: ${d.partner_name} (${fmt.pct(d.partner_ownership)})` : null,
    ctx.trafficSource ? `Found us via: ${ctx.trafficSource}` : null,
    statements.length ? `Bank statements attached: ${statements.length}` : 'No bank statements attached yet',
    ...links,
  ].filter(Boolean).join('\n');
  try { await api('POST', `/contacts/${contactId}/notes`, { body: note }); } catch (e) { console.error('[ghl] note failed', e.message); }

  // Opportunity: every application goes into the configured pipeline stage
  // (default: "Pre-Submission(s)" pipeline -> "Application(s) Received" stage, matched by name).
  try {
    result.opportunity = await placeOpportunity(contactId, d.business_legal_name || d.owner_name, fmt.money(d.requested_amount));
  } catch (e) { console.error('[ghl] opportunity failed', e.message); result.opportunity = 'failed: ' + e.message.slice(0, 120); }
  return result;
}

// ---------- pipeline placement ----------
let stageCache = null;
async function findStage() {
  if (stageCache && Date.now() - stageCache.at < 10 * 60e3) return stageCache.v;
  const loc = env('GHL_LOCATION_ID');
  let v;
  if (env('GHL_PIPELINE_ID') && env('GHL_STAGE_ID')) v = { pipelineId: env('GHL_PIPELINE_ID'), stageId: env('GHL_STAGE_ID'), label: 'configured ids' };
  else {
    const j = await api('GET', `/opportunities/pipelines?locationId=${loc}`);
    const pipes = j.pipelines || [];
    const squash = (x) => String(x || '').toLowerCase().replace(/[^a-z]/g, '').replace(/s$/, '');
    const wantP = squash(env('GHL_PIPELINE_NAME', 'Pre Submissions'));
    const wantS = squash(env('GHL_STAGE_NAME', 'Applications Received'));
    const p = pipes.find((x) => squash(x.name) === wantP) || pipes.find((x) => squash(x.name).includes(wantP) || wantP.includes(squash(x.name)));
    if (!p) throw new Error(`pipeline "${env('GHL_PIPELINE_NAME', 'Pre Submissions')}" not found (have: ${pipes.map((x) => x.name).join(', ')})`);
    const stages = p.stages || [];
    const st = stages.find((x) => squash(x.name).replace(/s(?=received)/, '') === wantS.replace(/s(?=received)/, '')) || stages.find((x) => /application/i.test(x.name) && /receiv/i.test(x.name));
    if (!st) throw new Error(`stage "${env('GHL_STAGE_NAME', 'Applications Received')}" not found in "${p.name}" (have: ${stages.map((x) => x.name).join(', ')})`);
    v = { pipelineId: p.id, stageId: st.id, label: `${p.name} > ${st.name}` };
  }
  stageCache = { at: Date.now(), v };
  return v;
}

/** Puts the contact in the stage: moves their existing opportunity in that pipeline, or creates one. */
async function placeOpportunity(contactId, name, amount, { moveExisting = true } = {}) {
  const loc = env('GHL_LOCATION_ID');
  const { pipelineId, stageId, label } = await findStage();
  let existing = null;
  try {
    const q = await api('GET', `/opportunities/search?location_id=${loc}&contact_id=${contactId}&pipeline_id=${pipelineId}&limit=20`);
    existing = (q.opportunities || []).find((o) => o.pipelineId === pipelineId && (o.contactId || o.contact?.id) === contactId && o.status !== 'won' && o.status !== 'lost') || null;
  } catch (e) { console.error('[ghl] opportunity search failed', e.message); }
  if (existing && !moveExisting) return `already in pipeline (left where it is)`;
  if (existing) {
    await api('PUT', `/opportunities/${existing.id}`, { pipelineId, pipelineStageId: stageId, status: 'open', ...(amount ? { monetaryValue: amount } : {}) });
    return `moved to ${label}`;
  }
  await api('POST', '/opportunities/', {
    locationId: loc, contactId, pipelineId, pipelineStageId: stageId, status: 'open',
    name: name || 'Website application', ...(amount ? { monetaryValue: amount } : {}),
  });
  return `created in ${label}`;
}

/** One-time backfill: GHL_BACKFILL_CONTACTS="id1,id2,..." puts each into the stage on startup. Safe to repeat. */
async function backfillOpportunities() {
  const ids = env('GHL_BACKFILL_CONTACTS').split(/[\s,]+/).filter(Boolean);
  if (!ids.length || !configured()) return;
  for (const id of ids) {
    try {
      const c = (await api('GET', `/contacts/${id}`)).contact || {};
      const name = c.companyName || [c.firstName, c.lastName].filter(Boolean).join(' ') || c.name;
      console.log(`[backfill] ${id} (${name || 'unknown'}): ${await placeOpportunity(id, name, null, { moveExisting: false })}`);
    } catch (e) { console.error(`[backfill] ${id} failed: ${e.message}`); }
  }
}

/** Simple contact form -> GHL (contact + note). */
async function pushContact(c, ctx = {}) {
  if (!configured()) throw new Error('GHL not configured');
  const loc = env('GHL_LOCATION_ID');
  const up = await api('POST', '/contacts/upsert', {
    locationId: loc, ...splitName(c.name), name: c.name, email: c.email || undefined, phone: e164(c.phone) || undefined,
    companyName: c.company || undefined, source: ctx.trafficSource ? `Website Contact Form (${ctx.trafficSource})` : 'Website Contact Form',
    tags: ['website contact form'],
  });
  const id = up.contact?.id;
  if (id && c.message) await api('POST', `/contacts/${id}/notes`, { body: `Website contact form${c.amount ? '\nAmount needed: ' + c.amount : ''}\n\n${c.message}` }).catch(() => {});
  return id;
}

/** Admin: shows how every application field maps in this sub-account (no writes). */
async function fieldReport() {
  const fields = await catalog(true);
  return FIELDS.filter((f) => f.ghl || f.std).map((f) => {
    if (f.std) return { key: f.key, label: f.label, target: `Contact: ${f.std}`, status: 'standard' };
    const hit = findField(fields, [...(f.aliases || []), f.ghl]);
    return { key: f.key, label: f.label, target: hit ? `${hit.name} (${hit.dataType})` : f.ghl, status: hit ? 'mapped' : 'will be created' };
  }).concat([
    { key: 'pdf', label: 'Application PDF', target: env('GHL_APP_FIELD', 'Application'), status: findField(fields, [env('GHL_APP_FIELD', 'Application')], 'FILE_UPLOAD') ? 'mapped' : 'will be created' },
    { key: 'statements', label: 'Bank statements', target: 'Bank Statement 1, 2, 3...', status: findField(fields, ['Bank Statement 1'], 'FILE_UPLOAD') ? 'mapped' : (findField(fields, [env('GHL_STATEMENTS_FIELD', 'Bank Statements')], 'FILE_UPLOAD') ? 'combined field' : 'media library + note') },
  ]);
}

module.exports = { configured, pushApplication, pushContact, fieldReport, resolveFields, backfillOpportunities, findStage };
