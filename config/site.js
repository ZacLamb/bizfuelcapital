// Everything brand-specific lives here, so this site can be cloned for another broker by editing one file.
// Plan features are switched with Railway environment variables (see README "Plans").
const flag = (v, def = false) => (v === undefined || v === '' ? def : /^(1|true|yes|on)$/i.test(String(v)));

module.exports = {
  name: 'BizFuel Capital',
  legalName: 'BizFuel Capital',
  url: (process.env.SITE_URL || 'https://bizfuelcapital.com').replace(/\/+$/, ''),
  tagline: 'Fueling Business Growth with Flexible Financing',
  slogan: 'An Unparalleled Service That Stands Above The Competition',
  phone: '201-904-6778',
  phoneHref: 'tel:+12019046778',
  email: 'Info@bizfuelcapital.com',
  address: {
    street: '111 Town Square Pl, Ste 1238',
    city: 'Jersey City',
    state: 'NJ',
    zip: '07310',
  },
  hours: 'Mon–Fri, 9:00am–6:00pm ET',
  areaServed: 'United States',
  social: {}, // e.g. { facebook: 'https://facebook.com/...', instagram: '...', linkedin: '...' }

  // Speed claims shown on the site. Keep these to what the business can stand behind.
  promises: [
    { big: 'Hours', small: 'Typical approval turnaround' },
    { big: '24 hrs', small: 'Funding in as little as' },
    { big: '50', small: 'States served' },
    { big: '$0', small: 'Cost to apply' },
  ],

  // ---- Plan features ($249 site vs $499 site + SEO + tracking) ----
  features: {
    // Visitor + click tracking, admin dashboard, returning-lead alerts. Needs DATABASE_URL.
    tracking: flag(process.env.TRACKING_ENABLED, false),
    // Programmatic SEO pages (states, industries, service x state). Built but OFF until set true.
    pseo: flag(process.env.PSEO_ENABLED, false),
  },

  analytics: {
    ga4: process.env.GA4_ID || '',          // e.g. G-XXXXXXX (only loaded when set)
    metaPixel: process.env.META_PIXEL_ID || '',
  },

  timezone: process.env.SITE_TZ || 'America/New_York',
};
