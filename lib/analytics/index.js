// First-party visitor + click tracking, admin Visitors dashboard, returning-lead alerts and daily digest.
// Same system as fundara.co / RGS (ported from ZacLamb/dumpdogs), adapted to a funding-broker site.
// Only runs when TRACKING_ENABLED=true AND DATABASE_URL is set (the $499 plan).
// No third-party scripts, no IP addresses. A visitor is an anonymous first-party cookie ID until they
// apply or use the contact form; then their visits are tied to the name/phone/email they gave.
const crypto = require('crypto');
const store = require('./store');
const site = require('../../config/site');
const services = require('../../data/services');
const industries = require('../../data/industries');
const states = require('../../data/states');

const TZ = site.timezone;
const SESSION_GAP_MS = 30 * 60 * 1000;
const ALERT_COOLDOWN_MS = Number(process.env.ALERT_COOLDOWN_HOURS || 6) * 3600 * 1000;
const ALERT_DELAY_MS = Number(process.env.ALERT_DELAY_MINUTES || 3) * 60 * 1000;
const DIGEST_HOUR = Number(process.env.DIGEST_HOUR || 7);
const COOKIE = 'sa_vid';
const OWNER_COOKIE = 'sa_owner';
const host = new URL(site.url).hostname.replace(/^www\./, '');

const BOT_RE = /bot|crawl|spider|slurp|preview|monitor|uptime|curl|wget|python|node-fetch|axios|go-http|java\/|headless|lighthouse|pagespeed|facebookexternalhit|whatsapp|semrush|ahrefs|bingpreview|google-inspectiontool|gptbot|chatgpt-user|oai-searchbot|claudebot|claude-user|perplexity|bytespider|ccbot|amazonbot|applebot/i;
const SKIP_RE = /^\/(admin|api\/|css\/|js\/|img\/|healthz|robots\.txt|sitemap|favicon|site\.webmanifest)/;
const AI_RE = /chatgpt|openai|perplexity|claude|anthropic|gemini|bard|copilot|you\.com|phind|deepseek|grok|meta\.ai/i;

const HIGH_INTENT = [/^\/apply/, /^\/contact/, /^\/thank-you/, /^\/services\/./];
const isHighIntent = (p) => HIGH_INTENT.some((re) => re.test(p));
const enabled = () => site.features.tracking && store.configured();

// ---------- helpers ----------
function setCookie(res, req, name, value, maxAgeSec) {
  const secure = req.secure || req.get('x-forwarded-proto') === 'https' ? '; Secure' : '';
  res.append('Set-Cookie', `${name}=${encodeURIComponent(value)}; Max-Age=${maxAgeSec}; Path=/; SameSite=Lax; HttpOnly${secure}`);
}
const deviceOf = (ua) => (/ipad|tablet/i.test(ua) ? 'Tablet' : /mobi|iphone|android/i.test(ua) ? 'Mobile' : 'Desktop');
function sourceOf(req) {
  const u = new URL(req.originalUrl, site.url);
  const p = u.searchParams;
  if (p.get('gclid') || p.get('gbraid') || p.get('wbraid')) return 'Google Ads';
  if (p.get('fbclid')) return 'Facebook / Instagram';
  if (p.get('utm_source')) {
    const s = p.get('utm_source');
    if (AI_RE.test(s)) return 'ChatGPT & AI assistants';
    const m = p.get('utm_medium');
    return (m ? `${s} / ${m}` : s).slice(0, 80);
  }
  const ref = req.get('referer');
  if (!ref) return 'Direct';
  let h;
  try { h = new URL(ref).hostname.replace(/^www\./, ''); } catch { return 'Direct'; }
  if (h === host || h.endsWith('.' + host) || h === (req.hostname || '').replace(/^www\./, '')) return null;
  if (AI_RE.test(h)) return 'ChatGPT & AI assistants';
  if (/google\./.test(h)) return 'Google';
  if (/bing\.com/.test(h)) return 'Bing';
  if (/yahoo\./.test(h)) return 'Yahoo';
  if (/duckduckgo/.test(h)) return 'DuckDuckGo';
  if (/facebook|fb\.com|instagram/.test(h)) return 'Facebook / Instagram';
  if (/linkedin|lnkd\.in/.test(h)) return 'LinkedIn';
  if (/t\.co$|twitter|x\.com/.test(h)) return 'X / Twitter';
  if (/youtube|youtu\.be/.test(h)) return 'YouTube';
  return h.slice(0, 80);
}
const fmtTime = (d) => new Date(d).toLocaleString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const dayKey = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: TZ });
function startOfLocalDay(daysAgo = 0) {
  const now = new Date();
  const local = new Date(now.toLocaleString('en-US', { timeZone: TZ }));
  const offset = now.getTime() - local.getTime();
  local.setHours(0, 0, 0, 0);
  local.setDate(local.getDate() - daysAgo);
  return new Date(local.getTime() + offset);
}
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const titleize = (slug) => slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const svc = Object.fromEntries(services.map((s) => [s.slug, s.name]));
const ind = Object.fromEntries(industries.map((s) => [s.slug, s.name]));
const st = Object.fromEntries(states.map((s) => [s.slug, s.name]));

function groupOf(p) {
  if (p === '/') return 'Home';
  if (/^\/apply|^\/thank-you/.test(p)) return 'Application';
  if (/^\/services\/[^/]+\/[^/]+/.test(p)) return 'SEO: service × state';
  if (/^\/services/.test(p)) return 'Services';
  if (/^\/business-funding/.test(p)) return 'SEO: state pages';
  if (/^\/industries/.test(p)) return 'SEO: industry pages';
  if (/^\/solutions/.test(p)) return 'Solutions';
  if (/^\/(faqs|how-it-works)/.test(p)) return 'FAQ & how it works';
  if (/^\/(about|contact)/.test(p)) return 'About & contact';
  return 'Other';
}
function labelFor(p) {
  if (p === '/') return 'Home page';
  let m;
  if ((m = p.match(/^\/services\/([^/]+)\/([^/]+)$/))) return `${svc[m[1]] || titleize(m[1])} in ${st[m[2]] || titleize(m[2])}`;
  if ((m = p.match(/^\/services\/([^/]+)$/))) return `Service: ${svc[m[1]] || titleize(m[1])}`;
  if ((m = p.match(/^\/business-funding\/([^/]+)$/))) return `State: ${st[m[1]] || titleize(m[1])}`;
  if ((m = p.match(/^\/industries\/([^/]+)\/([^/]+)$/))) return `${svc[m[2]] || titleize(m[2])} for ${ind[m[1]] || titleize(m[1])}`;
  if ((m = p.match(/^\/industries\/([^/]+)$/))) return `Industry: ${ind[m[1]] || titleize(m[1])}`;
  const named = { '/apply': 'Application', '/thank-you': 'Thank-you (applied)', '/services': 'Services', '/solutions': 'Solutions', '/faqs': 'FAQs',
    '/how-it-works': 'How it works', '/about': 'About', '/contact': 'Contact', '/business-funding': 'States (all)', '/industries': 'Industries (all)',
    '/privacy-policy': 'Privacy', '/terms-conditions': 'Terms' };
  return named[p] || p;
}

// ---------- alerts ----------
async function sendAlert(payload) {
  const url = process.env.ALERT_WEBHOOK_URL;
  if (!url) { console.log('[analytics] alert (no ALERT_WEBHOOK_URL):', payload.subject); return false; }
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ site: host, ...payload }) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return true;
  } catch (e) { console.error('[analytics] alert failed', e.message); return false; }
}
const leadKinds = (l) => [l.applied_at && 'application', l.contact_at && 'contact form'].filter(Boolean).join(' + ') || 'lead';

const pendingAlerts = new Map();
async function scheduleReturnAlert(lead, sid) {
  if (pendingAlerts.has(lead.vid)) return;
  if (lead.last_alert && Date.now() - new Date(lead.last_alert).getTime() < ALERT_COOLDOWN_MS) return;
  await store.markAlerted(lead.vid, new Date());
  const t = setTimeout(async () => {
    pendingAlerts.delete(lead.vid);
    try { await sendReturnAlert(lead, sid); } catch (e) { console.error('[analytics] return alert error', e.message); }
  }, ALERT_DELAY_MS);
  pendingAlerts.set(lead.vid, t);
}
async function sendReturnAlert(lead, sid) {
  const views = await store.sessionViews(sid);
  const paths = [...new Set(views.map((v) => v.path))];
  const pages = paths.map(labelFor);
  const hot = paths.filter(isHighIntent).map(labelFor);
  const since = Math.round((Date.now() - new Date(lead.created_at).getTime()) / 864e5);
  const name = lead.name || lead.email || 'A past lead';
  const subject = `${hot.length ? '🔥 ' : ''}${name} is back on ${host}${hot.length ? ` (viewing ${hot[0]})` : ''}`;
  const entry = views[0];
  const lines = [
    `${name} just came back to ${host}.`, '',
    hot.length ? `HIGH-INTENT PAGES: ${hot.join(', ')}` : null,
    `Pages viewed this visit: ${pages.join(' → ')}`,
    `Came in via: ${entry?.source || 'Direct'} · ${entry?.device || ''}`, '',
    `Phone: ${lead.phone || '-'}`, `Email: ${lead.email || '-'}`,
    lead.company ? `Business: ${lead.company}` : null,
    lead.amount ? `Requested: ${lead.amount}` : null,
    `Known from: ${leadKinds(lead)}, first seen ${since === 0 ? 'today' : since + ' day(s) ago'} (found us via ${lead.first_source || 'Direct'}).`, '',
    hot.length ? 'They are on the application/services pages: call or text now.' : 'Good time to reach out.',
    `Dashboard: ${site.url}/admin/visitors`,
  ].filter((l) => l !== null);
  return sendAlert({
    type: 'returning_lead', subject, body: lines.join('\n'),
    body_html: lines.map((l) => (!l ? '&nbsp;' : l.startsWith('HIGH-INTENT') ? `<b style="color:#B42318">${esc(l)}</b>` : esc(l))).join('<br>'),
    lead_name: name, lead_phone: lead.phone || '', lead_email: lead.email || '', pages: pages.join(', '), high_intent: hot.length > 0,
  });
}

// ---------- tracking ----------
const isOwner = (req) => Boolean(req.cookies?.[OWNER_COOKIE]);
function track() {
  return (req, res, next) => {
    try {
      if (req.method !== 'GET' || SKIP_RE.test(req.path) || /\.[a-z0-9]{2,5}$/i.test(req.path)) return next();
      const ua = req.get('user-agent') || '';
      if (!ua || BOT_RE.test(ua) || isOwner(req)) return next();
      let vid = req.cookies?.[COOKIE];
      if (!vid || !/^[a-f0-9]{24}$/.test(vid)) vid = crypto.randomBytes(12).toString('hex');
      setCookie(res, req, COOKIE, vid, 365 * 86400);
      req.visitorId = vid;
      const path = req.path.replace(/\/+$/, '') || '/';
      res.on('finish', async () => {
        if (res.statusCode >= 400) return;
        try {
          await ready;
          const now = new Date();
          const last = await store.lastView(vid);
          const newSession = !last || now - new Date(last.ts) > SESSION_GAP_MS;
          const sid = newSession ? crypto.randomBytes(8).toString('hex') : last.sid;
          const src = sourceOf(req);
          await store.insertView({ vid, sid, path, source: newSession ? src || 'Direct' : src || last.source, device: deviceOf(ua), ts: now });
          if (newSession && last) { const lead = await store.leadByVid(vid); if (lead) scheduleReturnAlert(lead, sid); }
        } catch (e) { console.error('[analytics] track error', e.message); }
      });
    } catch (e) { console.error('[analytics] middleware error', e.message); }
    next();
  };
}

/** Ties this browser to the person who applied / used the contact form. Returns first-touch source. */
async function linkLead(req, kind, lead) {
  if (!enabled()) return null;
  await ready;
  const vid = req.visitorId || req.cookies?.[COOKIE];
  if (!vid || !/^[a-f0-9]{24}$/.test(vid)) return null;
  const first = await store.firstView(vid);
  const rec = {
    vid, kind,
    name: String(lead.name || '').slice(0, 120), phone: String(lead.phone || '').slice(0, 40),
    email: String(lead.email || '').slice(0, 160).toLowerCase(), company: String(lead.company || '').slice(0, 160),
    amount: String(lead.amount || '').slice(0, 40), first_source: first ? first.source : 'Direct',
  };
  await store.upsertLead(rec);
  return { traffic_source: rec.first_source };
}
async function firstSource(req) {
  if (!enabled()) return null;
  const vid = req.cookies?.[COOKIE];
  if (!vid) return null;
  try { await ready; const f = await store.firstView(vid); return f ? f.source : null; } catch { return null; }
}

// ---------- stats ----------
async function stats(days) {
  const since = startOfLocalDay(days - 1);
  const [views, clicks, leads] = await Promise.all([store.viewsSince(since), store.clicksSince(since), store.leads()]);
  const leadByVid = Object.fromEntries(leads.map((l) => [l.vid, l]));
  const count = (arr, key) => { const m = new Map(); arr.forEach((x) => { const k = key(x); if (k != null) m.set(k, (m.get(k) || 0) + 1); }); return [...m.entries()].sort((a, b) => b[1] - a[1]); };
  const entry = new Map();
  for (let i = views.length - 1; i >= 0; i--) if (!entry.has(views[i].sid)) entry.set(views[i].sid, views[i]);
  const byDay = new Map();
  for (let i = days - 1; i >= 0; i--) byDay.set(dayKey(startOfLocalDay(i).getTime() + 12 * 3600e3), { visits: new Set(), views: 0 });
  views.forEach((v) => { const d = byDay.get(dayKey(v.ts)); if (d) { d.views++; d.visits.add(v.sid); } });
  const inRange = (d) => d && new Date(d) >= since;
  const apps = leads.filter((l) => inRange(l.applied_at));
  const contacts = leads.filter((l) => inRange(l.contact_at));
  const newLeads = leads.filter((l) => inRange(l.created_at));
  const returning = [...entry.values()].filter((e) => { const l = leadByVid[e.vid]; return l && new Date(e.ts) > new Date(l.created_at); });
  const uniq = new Set(views.map((v) => v.vid)).size;
  const leadVisits = {};
  [...entry.values()].forEach((e) => { if (leadByVid[e.vid]) leadVisits[e.vid] = (leadVisits[e.vid] || 0) + 1; });
  const lastSeen = {};
  views.forEach((v) => { if (!lastSeen[v.vid]) lastSeen[v.vid] = v.ts; });
  const clicksBySid = {};
  clicks.forEach((c) => { (clicksBySid[c.sid] = clicksBySid[c.sid] || []).push(c); });

  const feed = []; const seen = new Set();
  for (const v of views) {
    if (seen.has(v.sid)) continue;
    seen.add(v.sid);
    const sv = views.filter((x) => x.sid === v.sid).reverse();
    const lead = leadByVid[v.vid];
    feed.push({
      who: lead ? lead.name || lead.email || 'Lead' : 'Visitor ' + v.vid.slice(0, 5).toUpperCase(),
      isLead: !!lead, when: fmtTime(sv[0].ts), live: Date.now() - new Date(v.ts).getTime() < 5 * 60e3,
      source: entry.get(v.sid).source, device: v.device, hot: sv.some((x) => isHighIntent(x.path)),
      pages: sv.map((x) => ({ label: labelFor(x.path), hot: isHighIntent(x.path) })),
      clicks: (clicksBySid[v.sid] || []).reverse().map((c) => c.label || c.kind),
    });
    if (feed.length >= 50) break;
  }
  const clickLabel = (c) => `${c.label || c.kind} — on ${labelFor(c.path)}`;
  return {
    days, tz: TZ,
    alertsConfigured: Boolean(process.env.ALERT_WEBHOOK_URL),
    totals: {
      visits: entry.size, visitors: uniq, views: views.length, applications: apps.length, contacts: contacts.length,
      calls: clicks.filter((c) => c.kind === 'phone').length, clicks: clicks.length,
      conversion: uniq ? ((newLeads.length / uniq) * 100).toFixed(1) : '0.0',
      returning: new Set(returning.map((e) => e.vid)).size,
      live: new Set(views.filter((v) => Date.now() - new Date(v.ts).getTime() < 5 * 60e3).map((v) => v.vid)).size,
    },
    daily: [...byDay.entries()].map(([d, o]) => ({ day: d, visits: o.visits.size, views: o.views })),
    pages: count(views, (v) => labelFor(v.path)).slice(0, 15),
    groups: count(views, (v) => groupOf(v.path)),
    sources: count([...entry.values()], (v) => v.source || 'Direct').slice(0, 12),
    devices: count([...entry.values()], (v) => v.device),
    clickTypes: count(clicks, (c) => ({ phone: 'Phone calls', email: 'Email clicks', apply: 'Apply buttons', cta: 'Other buttons', outbound: 'Outbound links', nav: 'Menu links' }[c.kind] || c.kind)),
    topClicks: count(clicks, clickLabel).slice(0, 15),
    feed,
    leads: leads.slice(0, 100).map((l) => ({
      name: l.name, phone: l.phone, email: l.email, company: l.company, amount: l.amount, kinds: leadKinds(l), source: l.first_source,
      created: fmtTime(l.created_at), visits: leadVisits[l.vid] || 0, lastSeen: lastSeen[l.vid] ? fmtTime(lastSeen[l.vid]) : '—',
    })),
  };
}

// ---------- daily digest ----------
async function sendDigest(force) {
  const today = dayKey(new Date());
  if (!force && (await store.getSetting('last_digest')) === today) return false;
  const from = startOfLocalDay(1), to = startOfLocalDay(0);
  const views = (await store.viewsSince(from)).filter((v) => new Date(v.ts) < to);
  const clicks = (await store.clicksSince(from)).filter((v) => new Date(v.ts) < to);
  const leads = await store.leads();
  const between = (d) => d && new Date(d) >= from && new Date(d) < to;
  const apps = leads.filter((l) => between(l.applied_at));
  const sessions = new Map();
  for (let i = views.length - 1; i >= 0; i--) if (!sessions.has(views[i].sid)) sessions.set(views[i].sid, views[i]);
  const tally = (arr, key, n = 5) => { const m = new Map(); arr.forEach((x) => m.set(key(x), (m.get(key(x)) || 0) + 1)); return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n); };
  const dayLabel = from.toLocaleDateString('en-US', { timeZone: TZ, weekday: 'long', month: 'short', day: 'numeric' });
  const lines = [
    `${host} — ${dayLabel}`, '',
    `Visits: ${sessions.size}   |   Unique visitors: ${new Set(views.map((v) => v.vid)).size}   |   Page views: ${views.length}`,
    `Applications: ${apps.length}${apps.length ? ' — ' + apps.map((l) => `${l.name || l.email}${l.company ? ' (' + l.company + ')' : ''}`).join(', ') : ''}`,
    `Phone-number clicks: ${clicks.filter((c) => c.kind === 'phone').length}   |   Apply-button clicks: ${clicks.filter((c) => c.kind === 'apply').length}`, '',
    'Where visitors came from:', ...(sessions.size ? tally([...sessions.values()], (v) => v.source || 'Direct').map(([k, n]) => `  • ${k} — ${n}`) : ['  • no visits']), '',
    'Top pages:', ...(views.length ? tally(views, (v) => labelFor(v.path)).map(([k, n]) => `  • ${k} — ${n}`) : ['  • no visits']), '',
    `Full dashboard: ${site.url}/admin/visitors`,
  ];
  const ok = await sendAlert({
    type: 'daily_digest',
    subject: `${host}: ${sessions.size} visits, ${apps.length} application${apps.length === 1 ? '' : 's'} yesterday`,
    body: lines.join('\n'), body_html: lines.map((l) => (l ? esc(l).replace(/^ {2}/, '&nbsp;&nbsp;') : '&nbsp;')).join('<br>'),
    lead_name: '', lead_phone: '', lead_email: '', pages: '',
  });
  if (ok || !process.env.ALERT_WEBHOOK_URL) await store.setSetting('last_digest', today);
  return ok;
}
function startDigestScheduler() {
  if (process.env.DIGEST_ENABLED === 'false') return;
  const tick = async () => {
    try {
      const hour = Number(new Date().toLocaleString('en-US', { timeZone: TZ, hour: 'numeric', hour12: false }));
      if (hour >= DIGEST_HOUR) await sendDigest(false);
    } catch (e) { console.error('[analytics] digest error', e.message); }
  };
  setTimeout(tick, 60e3);
  setInterval(tick, 10 * 60e3);
  setInterval(() => store.prune().catch(() => {}), 24 * 3600e3);
}

// ---------- mount ----------
let ready = Promise.resolve();
const hits = new Map();
function mount(app) {
  if (!site.features.tracking) { console.log('[analytics] TRACKING_ENABLED is off'); return; }
  if (!store.configured()) { console.log('[analytics] TRACKING_ENABLED but DATABASE_URL not set -- tracking is off'); return; }
  ready = store.init().catch((e) => console.error('[analytics] store init failed', e.message));
  // Click beacons from /js/track.js (phone, email, apply buttons, CTAs, outbound links).
  app.post('/api/sa/click', async (req, res) => {
    res.status(204).end();
    try {
      const ua = req.get('user-agent') || '';
      const vid = req.cookies?.[COOKIE];
      if (!vid || !/^[a-f0-9]{24}$/.test(vid) || BOT_RE.test(ua) || isOwner(req)) return;
      const now = Date.now(), arr = (hits.get(vid) || []).filter((t) => now - t < 60e3);
      arr.push(now); hits.set(vid, arr);
      if (arr.length > 30) return;
      const b = req.body || {};
      const kind = ['phone', 'email', 'apply', 'cta', 'outbound', 'nav'].includes(b.kind) ? b.kind : 'cta';
      await ready;
      const last = await store.lastView(vid);
      await store.insertClick({ vid, sid: last?.sid || null, path: String(b.path || '/').slice(0, 200), kind, label: String(b.label || '').slice(0, 120), href: String(b.href || '').slice(0, 300) });
    } catch (e) { console.error('[analytics] click error', e.message); }
  });
  app.use(track());
  ready.then(() => { startDigestScheduler(); console.log('[analytics] ready (postgres)'); });
}
function registerAdmin(router, guard) {
  router.get('/api/admin/visitors', guard, async (req, res) => {
    if (!enabled()) return res.status(503).json({ error: site.features.tracking ? 'DATABASE_URL is not set — add a Postgres database in Railway.' : 'Tracking is not enabled on this plan. Set TRACKING_ENABLED=true (and add Postgres) in Railway.' });
    await ready;
    const days = [1, 7, 30, 90, 180].includes(Number(req.query.days)) ? Number(req.query.days) : 7;
    setCookie(res, req, OWNER_COOKIE, '1', 365 * 86400);
    res.set('Cache-Control', 'no-store').json(await stats(days));
  });
  router.post('/api/admin/visitors/send-digest', guard, async (req, res) => { if (!enabled()) return res.json({ ok: false }); await ready; res.json({ ok: await sendDigest(true), configured: Boolean(process.env.ALERT_WEBHOOK_URL) }); });
  router.post('/api/admin/visitors/test-alert', guard, async (req, res) => {
    const ok = await sendAlert({ type: 'returning_lead', subject: `🔥 TEST Lead is back on ${host} (viewing Application)`, body: `TEST Lead just came back.\n\nHIGH-INTENT PAGES: Application\nPhone: 555-0100\nEmail: test@example.com`, body_html: 'TEST Lead just came back.<br><b style="color:#B42318">HIGH-INTENT PAGES: Application</b><br>Phone: 555-0100<br>Email: test@example.com', lead_name: 'TEST Lead', lead_phone: '555-0100', lead_email: 'test@example.com', pages: 'Home page, Application', high_intent: true });
    res.json({ ok, configured: Boolean(process.env.ALERT_WEBHOOK_URL) });
  });
  router.post('/api/admin/visitors/delete-test-leads', guard, async (req, res) => res.json({ deleted: enabled() ? await store.deleteTestLeads() : 0 }));
}

module.exports = { mount, registerAdmin, linkLead, firstSource, enabled, labelFor, groupOf };
