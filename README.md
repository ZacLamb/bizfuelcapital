# BizFuel Capital — bizfuelcapital.com

Node/Express + EJS site on Railway (auto-deploys from `main`).

## What's in it
- **Core pages:** home, 5 service pages (`/services/<slug>`), services compare, solutions (12 industries), how it works, about, FAQs, contact, privacy, terms. Old WordPress URLs (`/about/`, `/faqs/`, `/terms-conditions/`…) are kept and trailing slashes 301.
- **Interlinking:** every service page links to all other services (sidebar + related cards + compare table + footer), to industries, FAQs, how-it-works and the application. Breadcrumbs + JSON-LD (FinancialService, Service, FAQPage, BreadcrumbList) everywhere.
- **Application (`/apply`):** 6-step form that collects every field on BizFuel's paper application, signature pad, optional bank statements. On submit it:
  1. fills BizFuel's own PDF (`assets/application-template.pdf`) so it looks identical to the paper form,
  2. upserts the contact in the BizFuel GHL sub-account with all fields (matches existing fields by name, Fundara snapshot names first; creates missing ones),
  3. uploads the PDF into the **Application** file field (same `/forms/upload-custom-files` method as Survey-to-App) and statements into **Bank Statements** (or media library + note),
  4. adds a summary note (no SSN/DOB/EIN) and optionally an opportunity.
  SSNs, DOBs and EINs are never logged or stored by the site, and never saved in the browser draft.
- **Admin (`/admin`):** GHL field-mapping check, sample PDF preview, visitors dashboard, SEO page preview.

## Plans
| | $249/mo | $499/mo |
|---|---|---|
| Site, service pages, application → GHL + PDF | ✅ | ✅ |
| Visitor + click tracking dashboard, returning-lead alerts, daily digest | — | `TRACKING_ENABLED=true` + Postgres |
| Programmatic SEO (365 pages: 50 states, 250 service×state, 12 industries, 36 industry×service) | — | `PSEO_ENABLED=true` |

Tracking is the same first-party system as fundara.co / RGS (no third-party scripts, no IPs). With `TRACKING_ENABLED=true` it also loads `/js/track.js`, which logs phone/email clicks, Apply buttons, CTAs and outbound links.
Programmatic SEO is built but **off**: those URLs 404 for the public, aren't linked and aren't in the sitemap. Logged-in admins can preview them (noindex) at `/admin/seo`.

## Env vars
See `.env.example`. Minimum to take applications: `GHL_API_KEY`, `GHL_LOCATION_ID`, `ADMIN_PASSWORD`, `SITE_URL`.

## Photos
Site photography was generated in Higgsfield (nano banana). `data/images.json` lists the image URLs; `npm install` (Railway build) runs `scripts/fetch-images.js`, which downloads them into `public/img/photos/` as WebP (1600w + 800w). Any missing photo falls back to the navy gradient, so a failed download never breaks the site. To make them permanent, download the files once and commit them to `public/img/photos/` — the script skips files that already exist.

## Editing content
- Contact info, promises, plan flags: `config/site.js`
- Services: `data/services.js` · Industries: `data/industries.js` · States/cities: `data/states.js` · FAQs: `data/faqs.js`
- Application fields + GHL names: `lib/fields.js` · PDF coordinates: `lib/pdf.js`

## Reuse for another broker
Copy the repo, replace `config/site.js`, the logo in `public/img/`, and the PDF template + coordinates in `lib/pdf.js`.
