const path = require('path');
const crypto = require('crypto');
const express = require('express');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const multer = require('multer');

const site = require('./config/site');
const services = require('./data/services');
const industries = require('./data/industries');
const faqs = require('./data/faqs');
const pseo = require('./lib/pseo');
const analytics = require('./lib/analytics');
const ghl = require('./lib/ghl');
const fmt = require('./lib/format');
const { buildApplicationPdf } = require('./lib/pdf');
const { ENTITY_TYPES, US_STATES } = require('./lib/fields');

const app = express();
app.set('trust proxy', true);
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.disable('x-powered-by');
app.use(compression());
app.use(cookieParser());
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: false, limit: '2mb' }));

// ---------- security headers ----------
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'SAMEORIGIN',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  });
  if (req.secure) res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});

// ---------- canonical host + trailing slashes (old WordPress URLs ended in /) ----------
const CANON = new URL(site.url);
app.use((req, res, next) => {
  if (process.env.FORCE_CANONICAL_HOST === 'true' && req.hostname !== CANON.hostname && !/railway\.app$|localhost/.test(req.hostname)) {
    return res.redirect(301, site.url + req.originalUrl);
  }
  if (req.path.length > 1 && req.path.endsWith('/')) {
    const q = req.originalUrl.slice(req.path.length);
    return res.redirect(301, req.path.replace(/\/+$/, '') + q);
  }
  next();
});
const LEGACY = { '/faq': '/faqs', '/terms': '/terms-conditions', '/privacy': '/privacy-policy', '/application': '/apply', '/apply-now': '/apply', '/home': '/' };
app.use((req, res, next) => (LEGACY[req.path] ? res.redirect(301, LEGACY[req.path]) : next()));

app.get('/healthz', (req, res) => res.json({ ok: true }));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '7d', index: false }));

// ---------- admin auth ----------
const ADMIN_PW = process.env.ADMIN_PASSWORD || '';
const SECRET = process.env.SESSION_SECRET || crypto.createHash('sha256').update('bizfuel:' + ADMIN_PW).digest('hex');
const adminToken = () => crypto.createHmac('sha256', SECRET).update('admin:' + ADMIN_PW).digest('hex');
const isAdmin = (req) => Boolean(ADMIN_PW) && req.cookies?.bf_admin === adminToken();
function requireAdmin(req, res, next) {
  if (isAdmin(req)) return next();
  if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Not signed in' });
  res.redirect('/admin/login?next=' + encodeURIComponent(req.originalUrl));
}

// ---------- tracking (before pages so page views are recorded) ----------
analytics.mount(app);

// ---------- photos (Higgsfield images fetched at build into public/img/photos) ----------
const fs = require('fs');
const PHOTO_DIR = path.join(__dirname, 'public', 'img', 'photos');
const photoCache = {};
const hasPhoto = (n) => (n in photoCache ? photoCache[n] : (photoCache[n] = fs.existsSync(path.join(PHOTO_DIR, `${n}-1600.webp`))));
setInterval(() => { for (const k in photoCache) delete photoCache[k]; }, 10 * 60e3).unref();
const escAttr = (s) => String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
function photo(name, o = {}) {
  if (!name || !hasPhoto(name)) return '';
  const src = `/img/photos/${name}`;
  return `<img class="${o.cls || ''}" src="${src}-1600.webp" srcset="${src}-800.webp 800w, ${src}-1600.webp 1600w" sizes="${o.sizes || '100vw'}" alt="${escAttr(o.alt)}" width="1600" height="900"${o.eager ? ' fetchpriority="high"' : ' loading="lazy"'} decoding="async">`;
}

// ---------- shared view locals ----------
const year = new Date().getFullYear();
app.use((req, res, next) => {
  const p = req.path.replace(/\/+$/, '') || '/';
  Object.assign(res.locals, {
    site, services, industries, allStates: pseo.states, path: p, year, photo, hasPhoto,
    canonical: site.url + (p === '/' ? '/' : p),
    pseoOn: site.features.pseo,
    trackingOn: analytics.enabled(),
    noindex: false,
    meta: {},
    breadcrumbs: [],
    jsonld: [],
  });
  next();
});

const org = {
  '@context': 'https://schema.org', '@type': 'FinancialService', '@id': site.url + '/#org',
  name: site.name, url: site.url, logo: site.url + '/img/logo-full.png', image: site.url + '/img/og.png',
  telephone: '+1-' + site.phone, email: site.email, slogan: site.tagline, areaServed: 'US',
  address: { '@type': 'PostalAddress', streetAddress: site.address.street, addressLocality: site.address.city, addressRegion: site.address.state, postalCode: site.address.zip, addressCountry: 'US' },
};
const faqLd = (items) => ({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: items.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) });
const crumbLd = (items) => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: items.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: site.url + c.href })) });
function render(res, view, data) {
  const crumbs = data.breadcrumbs || [];
  const jsonld = [org, ...(data.jsonld || [])];
  if (crumbs.length) jsonld.push(crumbLd([{ name: 'Home', href: '/' }, ...crumbs]));
  res.render(view, { ...data, breadcrumbs: crumbs, jsonld });
}

// ---------- core pages ----------
app.get('/', (req, res) => render(res, 'home', {
  meta: { title: `${site.name} | Fast Business Funding — Approval in Hours`, description: 'BizFuel Capital provides merchant cash advances, revenue based financing, business lines of credit, term loans and asset based lending. Apply in minutes, funding in as little as 24 hours.' },
  jsonld: [{ '@context': 'https://schema.org', '@type': 'WebSite', name: site.name, url: site.url }],
}));
app.get('/services', (req, res) => render(res, 'services', {
  meta: { title: `Business Funding Services | ${site.name}`, description: 'Compare merchant cash advances, revenue based financing, business lines of credit, term loans and asset based lending — and find the right fit for your business.' },
  breadcrumbs: [{ name: 'Services', href: '/services' }],
}));
app.get('/services/:slug', (req, res, next) => {
  const s = services.find((x) => x.slug === req.params.slug);
  if (!s) return next();
  render(res, 'service', {
    s, related: s.related.map((r) => services.find((x) => x.slug === r)).filter(Boolean),
    meta: { title: s.metaTitle, description: s.metaDescription },
    breadcrumbs: [{ name: 'Services', href: '/services' }, { name: s.name, href: `/services/${s.slug}` }],
    jsonld: [faqLd(s.faqs), { '@context': 'https://schema.org', '@type': 'Service', name: s.name, description: s.short, serviceType: s.name, provider: { '@id': site.url + '/#org' }, areaServed: 'US', url: `${site.url}/services/${s.slug}` }],
    pseoStates: site.features.pseo ? pseo.states : [],
  });
});
app.get('/solutions', (req, res) => render(res, 'solutions', {
  meta: { title: `Funding Solutions by Industry | ${site.name}`, description: 'Working capital for restaurants, retail, construction, trucking, medical practices, auto repair, salons, e-commerce, manufacturing and more.' },
  breadcrumbs: [{ name: 'Solutions', href: '/solutions' }],
}));
app.get('/how-it-works', (req, res) => render(res, 'how-it-works', {
  meta: { title: `How Business Funding Works | ${site.name}`, description: 'Apply online in minutes, get approved in hours, and receive funds in as little as 24 hours. Here’s exactly what to expect.' },
  breadcrumbs: [{ name: 'How it works', href: '/how-it-works' }],
}));
app.get('/about', (req, res) => render(res, 'about', {
  meta: { title: `About ${site.name} | Honest, Transparent Business Funding`, description: `${site.name} helps small businesses nationwide get fast, flexible financing with honesty, trust and integrity.` },
  breadcrumbs: [{ name: 'About', href: '/about' }],
}));
app.get('/faqs', (req, res) => render(res, 'faqs', {
  faqs, meta: { title: `Business Funding FAQs | ${site.name}`, description: 'Answers about applying, approval, funding speed, credit requirements, repayment and security.' },
  breadcrumbs: [{ name: 'FAQs', href: '/faqs' }],
  jsonld: [faqLd(faqs.flatMap((c) => c.items))],
}));
app.get('/contact', (req, res) => render(res, 'contact', {
  meta: { title: `Contact ${site.name} | ${site.phone}`, description: `Talk to a funding specialist at ${site.name}. Call ${site.phone} or send us a message.` },
  breadcrumbs: [{ name: 'Contact', href: '/contact' }],
}));
app.get('/apply', (req, res) => render(res, 'apply', {
  ENTITY_TYPES, US_STATES, preset: { amount: String(req.query.amount || '').replace(/[^0-9]/g, '').slice(0, 9), service: services.find((s) => s.slug === req.query.service)?.name || '' },
  meta: { title: `Apply for Business Funding | ${site.name}`, description: 'Apply for business funding in about 5 minutes. Secure, free, no obligation.' },
  breadcrumbs: [{ name: 'Apply', href: '/apply' }],
}));
app.get('/thank-you', (req, res) => { res.locals.noindex = true; render(res, 'thank-you', { meta: { title: `Application received | ${site.name}` } }); });
app.get('/privacy-policy', (req, res) => render(res, 'legal', { doc: 'privacy', meta: { title: `Privacy Policy | ${site.name}` }, breadcrumbs: [{ name: 'Privacy Policy', href: '/privacy-policy' }] }));
app.get('/terms-conditions', (req, res) => render(res, 'legal', { doc: 'terms', meta: { title: `Terms & Conditions | ${site.name}` }, breadcrumbs: [{ name: 'Terms & Conditions', href: '/terms-conditions' }] }));

// ---------- programmatic SEO (off unless PSEO_ENABLED=true; admins can preview) ----------
function pseoGate(req, res, next) {
  if (site.features.pseo) return next();
  if (isAdmin(req)) { res.locals.noindex = true; res.locals.preview = true; return next(); }
  return res.status(404).render('404', { meta: { title: 'Page not found' }, breadcrumbs: [], jsonld: [] });
}
function renderPseo(res, page, crumbs) {
  if (!page) return res.status(404).render('404', { meta: { title: 'Page not found' }, breadcrumbs: [], jsonld: [] });
  render(res, 'pseo/page', { page, meta: { title: page.title, description: page.description }, breadcrumbs: crumbs, jsonld: page.faqs?.length ? [faqLd(page.faqs)] : [] });
}
app.get('/business-funding', pseoGate, (req, res) => render(res, 'pseo/index', {
  kind: 'states', meta: { title: `Business Funding by State | ${site.name}`, description: `${site.name} funds small businesses in all 50 states. Find business funding options in your state.` },
  breadcrumbs: [{ name: 'Business funding by state', href: '/business-funding' }],
}));
app.get('/business-funding/:state', pseoGate, (req, res) => {
  const p = pseo.statePage(req.params.state);
  renderPseo(res, p, p ? [{ name: 'By state', href: '/business-funding' }, { name: p.state.name, href: p.path }] : []);
});
app.get('/services/:svc/:state', pseoGate, (req, res) => {
  const p = pseo.serviceStatePage(req.params.svc, req.params.state);
  renderPseo(res, p, p ? [{ name: 'Services', href: '/services' }, { name: p.service.name, href: `/services/${p.service.slug}` }, { name: p.state.name, href: p.path }] : []);
});
app.get('/industries', pseoGate, (req, res) => render(res, 'pseo/index', {
  kind: 'industries', meta: { title: `Business Funding by Industry | ${site.name}`, description: 'Industry-specific business funding for restaurants, contractors, trucking, medical practices, retail and more.' },
  breadcrumbs: [{ name: 'Industries', href: '/industries' }],
}));
app.get('/industries/:ind', pseoGate, (req, res) => {
  const p = pseo.industryPage(req.params.ind);
  renderPseo(res, p, p ? [{ name: 'Industries', href: '/industries' }, { name: p.industry.name, href: p.path }] : []);
});
app.get('/industries/:ind/:svc', pseoGate, (req, res) => {
  const p = pseo.industryServicePage(req.params.ind, req.params.svc);
  renderPseo(res, p, p ? [{ name: 'Industries', href: '/industries' }, { name: p.industry.name, href: `/industries/${p.industry.slug}` }, { name: p.service.name, href: p.path }] : []);
});

// ---------- forms ----------
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 6, fieldSize: 600 * 1024 },
  fileFilter: (req, file, cb) => cb(null, /^(application\/pdf|image\/(png|jpe?g|heic|heif))$/i.test(file.mimetype)),
});
const rate = new Map();
function limited(req, max = 5, windowMs = 3600e3) {
  const k = req.ip + req.path, now = Date.now();
  const arr = (rate.get(k) || []).filter((t) => now - t < windowMs);
  arr.push(now); rate.set(k, arr);
  return arr.length > max;
}
const slug = (s) => String(s || '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 60) || 'Business';

app.post('/api/apply', (req, res) => {
  upload.array('statements', 15)(req, res, async (err) => {
    if (err) return res.status(400).json({ ok: false, errors: [err.code === 'LIMIT_FILE_SIZE' ? 'Each bank statement must be under 15 MB.' : 'Upload problem: ' + err.message] });
    if (limited(req, 6)) return res.status(429).json({ ok: false, errors: ['Too many submissions. Please call us at ' + site.phone + '.'] });
    const body = req.body || {};
    if (body.company_url) return res.json({ ok: true }); // honeypot
    const d = fmt.normalize(body);
    const errors = fmt.validate(d);
    if (errors.length) return res.status(400).json({ ok: false, errors });

    const ref = 'BF-' + Date.now().toString(36).toUpperCase().slice(-6);
    const when = new Date().toLocaleString('en-US', { timeZone: site.timezone, dateStyle: 'medium', timeStyle: 'short' }) + ' ET';
    try {
      const pdfBuf = await buildApplicationPdf(d, { site: new URL(site.url).hostname, when, ip: req.ip, ref });
      const pdf = { buffer: pdfBuf, filename: `${slug(d.business_legal_name)}-BizFuel-Application-${new Date().toISOString().slice(0, 10)}.pdf` };
      const statements = (req.files || []).map((f) => ({ buffer: f.buffer, filename: f.originalname.replace(/[^\w.\- ]+/g, '_').slice(0, 120), mimetype: f.mimetype }));

      let trafficSource = null;
      try {
        const r = await analytics.linkLead(req, 'application', { name: d.owner_name, phone: d.owner_cell, email: d.owner_email, company: d.business_legal_name, amount: fmt.usd(d.requested_amount) });
        trafficSource = r?.traffic_source || null;
      } catch (e) { console.error('[apply] linkLead failed', e.message); }

      if (!ghl.configured()) {
        console.error(`[apply] ${ref}: GHL is not configured — application NOT delivered`);
        return res.status(503).json({ ok: false, errors: [`Online applications are being set up. Please call ${site.phone} and reference ${ref}.`] });
      }
      let result;
      try { result = await ghl.pushApplication(d, pdf, statements, { trafficSource, ref, signedAt: when, ip: req.ip }); }
      catch (e) {
        console.error(`[apply] ${ref}: first GHL attempt failed: ${e.message}`);
        await new Promise((r) => setTimeout(r, 2000));
        result = await ghl.pushApplication(d, pdf, statements, { trafficSource, ref, signedAt: when, ip: req.ip });
      }
      console.log(`[apply] ${ref}: delivered to GHL contact ${result.contactId} (pdf: ${result.pdf}, statements: ${result.statements}, opp: ${result.opportunity}${result.createdFields.length ? ', created fields: ' + result.createdFields.join(' | ') : ''})`);
      res.json({ ok: true, ref, redirect: '/thank-you?ref=' + ref });
    } catch (e) {
      console.error(`[apply] ${ref}: FAILED: ${e.message}`);
      res.status(502).json({ ok: false, errors: [`We couldn’t submit your application right now. Please try again in a minute, or call ${site.phone} and reference ${ref}.`] });
    }
  });
});

app.post('/api/contact', async (req, res) => {
  if (limited(req, 8)) return res.status(429).json({ ok: false, error: 'Too many messages. Please call us.' });
  const b = req.body || {};
  if (b.company_url) return res.json({ ok: true });
  const c = { name: fmt.clean(b.name, 120), email: fmt.clean(b.email, 160), phone: fmt.clean(b.phone, 40), company: fmt.clean(b.company, 160), amount: fmt.clean(b.amount, 40), message: fmt.clean(b.message, 2000) };
  if (!c.name || (!c.email && !c.phone)) return res.status(400).json({ ok: false, error: 'Please include your name and a phone or email.' });
  try {
    let trafficSource = null;
    try { trafficSource = (await analytics.linkLead(req, 'contact', c))?.traffic_source || null; } catch {}
    await ghl.pushContact(c, { trafficSource });
    res.json({ ok: true });
  } catch (e) {
    console.error('[contact] failed', e.message);
    res.status(502).json({ ok: false, error: `Something went wrong. Please call ${site.phone}.` });
  }
});

// ---------- admin ----------
app.get('/admin/login', (req, res) => res.render('admin/login', { error: '', next: String(req.query.next || '/admin'), configured: Boolean(ADMIN_PW) }));
app.post('/admin/login', (req, res) => {
  const ok = ADMIN_PW && crypto.timingSafeEqual(crypto.createHash('sha256').update(String(req.body.password || '')).digest(), crypto.createHash('sha256').update(ADMIN_PW).digest());
  if (!ok) return res.status(401).render('admin/login', { error: 'Wrong password', next: String(req.body.next || '/admin'), configured: Boolean(ADMIN_PW) });
  res.cookie('bf_admin', adminToken(), { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: 30 * 864e5 });
  res.cookie('sa_owner', '1', { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: 365 * 864e5 });
  const next = String(req.body.next || '/admin');
  res.redirect(next.startsWith('/') && !next.startsWith('//') ? next : '/admin');
});
app.post('/admin/logout', (req, res) => { res.clearCookie('bf_admin'); res.redirect('/'); });
app.get('/admin', requireAdmin, (req, res) => res.render('admin/home', { tracking: site.features.tracking, trackingReady: analytics.enabled(), pseoOn: site.features.pseo, ghlOn: ghl.configured(), pseoCount: pseo.allPaths().length }));
app.get('/admin/visitors', requireAdmin, (req, res) => res.sendFile(path.join(__dirname, 'views', 'admin', 'visitors.html')));
analytics.registerAdmin(app, requireAdmin);
app.get('/admin/seo', requireAdmin, (req, res) => res.render('admin/seo', { pseoOn: site.features.pseo, paths: pseo.allPaths(), states: pseo.states, industries: pseo.industries }));
app.get('/admin/ghl', requireAdmin, async (req, res) => {
  let rows = [], error = '';
  if (!ghl.configured()) error = 'GHL_API_KEY and GHL_LOCATION_ID are not set in Railway.';
  else { try { rows = await ghl.fieldReport(); } catch (e) { error = e.message; } }
  res.render('admin/ghl', { rows, error });
});
// Sample filled PDF so the layout can be checked without submitting a real application.
app.get('/admin/sample-pdf', requireAdmin, async (req, res) => {
  const sample = require('./lib/sample');
  const buf = await buildApplicationPdf(fmt.normalize(sample), { site: 'bizfuelcapital.com', when: 'sample', ref: 'SAMPLE' });
  res.type('application/pdf').set('Content-Disposition', 'inline; filename="sample-application.pdf"').send(buf);
});

// ---------- robots / sitemap / manifest ----------
app.get('/robots.txt', (req, res) => res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\nDisallow: /thank-you\n\nSitemap: ${site.url}/sitemap.xml\n`));
app.get('/sitemap.xml', (req, res) => {
  const core = ['/', '/services', ...services.map((s) => `/services/${s.slug}`), '/solutions', '/how-it-works', '/about', '/faqs', '/contact', '/apply', '/privacy-policy', '/terms-conditions'];
  const all = site.features.pseo ? core.concat(pseo.allPaths()) : core;
  const today = new Date().toISOString().slice(0, 10);
  const pri = (p) => (p === '/' ? '1.0' : p === '/apply' || /^\/services\/[^/]+$/.test(p) ? '0.9' : p.split('/').length > 3 ? '0.5' : '0.7');
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${all.map((p) => `  <url><loc>${site.url}${p === '/' ? '/' : p}</loc><lastmod>${today}</lastmod><priority>${pri(p)}</priority></url>`).join('\n')}\n</urlset>\n`);
});
app.get('/site.webmanifest', (req, res) => res.json({ name: site.name, short_name: 'BizFuel', icons: [{ src: '/img/icon-512.png', sizes: '512x512', type: 'image/png' }], theme_color: '#0E1430', background_color: '#ffffff', display: 'standalone', start_url: '/' }));

// ---------- 404 ----------
app.use((req, res) => res.status(404).render('404', { meta: { title: 'Page not found | ' + site.name }, breadcrumbs: [], jsonld: [] }));
app.use((err, req, res, next) => { console.error('[error]', err.message); res.status(500).send('Something went wrong. Please call ' + site.phone + '.'); });

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  if (ghl.configured()) {
    ghl.findStage().then((v) => console.log(`[ghl] applications go to ${v.label}`)).catch((e) => console.error('[ghl] pipeline lookup failed:', e.message));
    ghl.backfillOpportunities().catch((e) => console.error('[backfill] failed', e.message));
  }
});
console.log(`${site.name} on :${PORT} · tracking=${site.features.tracking ? (analytics.enabled() ? 'on' : 'on (needs DATABASE_URL)') : 'off'} · pseo=${site.features.pseo ? 'LIVE' : 'off'} · ghl=${ghl.configured() ? 'on' : 'NOT SET'}`);
