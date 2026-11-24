// First-party visitor analytics storage (same design as fundara.co / RGS: ported from ZacLamb/dumpdogs).
// Postgres via DATABASE_URL. Tables are prefixed sa_. Views/clicks kept 180 days. No IP addresses stored.
const { Pool } = require('pg');

const KEEP_DAYS = 180;
let pool = null;
const configured = () => Boolean(process.env.DATABASE_URL);
function q(text, params) {
  if (!pool) {
    const url = process.env.DATABASE_URL;
    pool = new Pool({ connectionString: url, ssl: /localhost|127\.0\.0\.1|\.railway\.internal/.test(url) ? false : { rejectUnauthorized: false }, max: 5 });
  }
  return pool.query(text, params);
}

async function init() {
  await q(`CREATE TABLE IF NOT EXISTS sa_views (
    id BIGSERIAL PRIMARY KEY, vid TEXT NOT NULL, sid TEXT NOT NULL, path TEXT NOT NULL,
    source TEXT, device TEXT, ts TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`CREATE INDEX IF NOT EXISTS sa_views_ts ON sa_views (ts)`);
  await q(`CREATE INDEX IF NOT EXISTS sa_views_vid ON sa_views (vid, ts)`);
  await q(`CREATE INDEX IF NOT EXISTS sa_views_sid ON sa_views (sid)`);
  await q(`CREATE TABLE IF NOT EXISTS sa_clicks (
    id BIGSERIAL PRIMARY KEY, vid TEXT NOT NULL, sid TEXT, path TEXT NOT NULL, kind TEXT NOT NULL,
    label TEXT, href TEXT, ts TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`CREATE INDEX IF NOT EXISTS sa_clicks_ts ON sa_clicks (ts)`);
  await q(`CREATE TABLE IF NOT EXISTS sa_leads (
    vid TEXT PRIMARY KEY, name TEXT, phone TEXT, email TEXT, company TEXT, amount TEXT,
    first_source TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    applied_at TIMESTAMPTZ, contact_at TIMESTAMPTZ, last_alert TIMESTAMPTZ)`);
  await q(`CREATE TABLE IF NOT EXISTS sa_settings (k TEXT PRIMARY KEY, v TEXT)`);
  await prune();
}
async function prune() {
  await q(`DELETE FROM sa_views WHERE ts < now() - interval '${KEEP_DAYS} days'`);
  await q(`DELETE FROM sa_clicks WHERE ts < now() - interval '${KEEP_DAYS} days'`);
}

const insertView = (v) => q(`INSERT INTO sa_views (vid, sid, path, source, device, ts) VALUES ($1,$2,$3,$4,$5,$6)`, [v.vid, v.sid, v.path, v.source, v.device, v.ts]);
const insertClick = (c) => q(`INSERT INTO sa_clicks (vid, sid, path, kind, label, href) VALUES ($1,$2,$3,$4,$5,$6)`, [c.vid, c.sid, c.path, c.kind, c.label, c.href]);
async function lastView(vid) { return (await q(`SELECT * FROM sa_views WHERE vid=$1 ORDER BY ts DESC LIMIT 1`, [vid])).rows[0] || null; }
async function firstView(vid) { return (await q(`SELECT * FROM sa_views WHERE vid=$1 ORDER BY ts ASC LIMIT 1`, [vid])).rows[0] || null; }
async function sessionViews(sid) { return (await q(`SELECT * FROM sa_views WHERE sid=$1 ORDER BY ts ASC`, [sid])).rows; }
async function viewsSince(d) { return (await q(`SELECT vid, sid, path, source, device, ts FROM sa_views WHERE ts >= $1 ORDER BY ts DESC`, [d])).rows; }
async function clicksSince(d) { return (await q(`SELECT vid, sid, path, kind, label, href, ts FROM sa_clicks WHERE ts >= $1 ORDER BY ts DESC`, [d])).rows; }

async function upsertLead(l) {
  await q(
    `INSERT INTO sa_leads (vid, name, phone, email, company, amount, first_source, created_at, applied_at, contact_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,now(),$8,$9)
     ON CONFLICT (vid) DO UPDATE SET
       name = COALESCE(NULLIF($2,''), sa_leads.name), phone = COALESCE(NULLIF($3,''), sa_leads.phone),
       email = COALESCE(NULLIF($4,''), sa_leads.email), company = COALESCE(NULLIF($5,''), sa_leads.company),
       amount = COALESCE(NULLIF($6,''), sa_leads.amount),
       applied_at = COALESCE(sa_leads.applied_at, $8), contact_at = COALESCE(sa_leads.contact_at, $9)`,
    [l.vid, l.name || '', l.phone || '', l.email || '', l.company || '', l.amount || '', l.first_source,
      l.kind === 'application' ? new Date() : null, l.kind === 'contact' ? new Date() : null]
  );
}
async function leadByVid(vid) { return (await q(`SELECT * FROM sa_leads WHERE vid=$1`, [vid])).rows[0] || null; }
async function leads() { return (await q(`SELECT * FROM sa_leads ORDER BY created_at DESC LIMIT 500`)).rows; }
const markAlerted = (vid, ts) => q(`UPDATE sa_leads SET last_alert=$2 WHERE vid=$1`, [vid, ts]);
async function getSetting(k) { const r = await q(`SELECT v FROM sa_settings WHERE k=$1`, [k]); return r.rows[0] ? r.rows[0].v : null; }
const setSetting = (k, v) => q(`INSERT INTO sa_settings (k, v) VALUES ($1,$2) ON CONFLICT (k) DO UPDATE SET v=$2`, [k, v]);
async function deleteTestLeads() {
  const r = await q(`DELETE FROM sa_leads WHERE email ILIKE '%@example.com' RETURNING vid`);
  if (r.rows.length) {
    const ids = r.rows.map((x) => x.vid);
    await q(`DELETE FROM sa_views WHERE vid = ANY($1)`, [ids]);
    await q(`DELETE FROM sa_clicks WHERE vid = ANY($1)`, [ids]);
  }
  return r.rows.length;
}

module.exports = { KEEP_DAYS, configured, init, prune, insertView, insertClick, lastView, firstView, sessionViews, viewsSince, clicksSince, upsertLead, leadByVid, leads, markAlerted, getSetting, setSetting, deleteTestLeads };
