// Programmatic SEO page builder. Four page families, all generated from /data:
//   /business-funding                     state index
//   /business-funding/<state>             one per state (50)
//   /services/<service>/<state>           service x state (5 x 50 = 250)
//   /industries                           industry index
//   /industries/<industry>                one per industry (12)
//   /industries/<industry>/<service>      industry x service (12 x 3 = 36)
// OFF by default: routes 404, nothing links to them and they're left out of the sitemap until
// PSEO_ENABLED=true. Admins can preview every page at /admin/seo (served noindex).
const services = require('../data/services');
const industries = require('../data/industries');
const states = require('../data/states');
const site = require('../config/site');

const bySlug = (arr) => Object.fromEntries(arr.map((x) => [x.slug, x]));
const SVC = bySlug(services), IND = bySlug(industries), ST = bySlug(states);

// Deterministic variant picker so each page reads differently but never changes between builds.
function hash(s) { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
const pick = (seed, arr) => arr[hash(seed) % arr.length];
const list = (a) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);

function neighbors(state, n = 6) {
  const i = states.indexOf(state);
  const out = [];
  for (let k = 1; out.length < n && k < states.length; k++) {
    if (states[i - k]) out.push(states[i - k]);
    if (out.length < n && states[i + k]) out.push(states[i + k]);
  }
  return out;
}

function statePage(slug) {
  const s = ST[slug];
  if (!s) return null;
  const opener = pick(slug + 'o', [
    `From ${s.cities[0]} to ${s.cities[s.cities.length - 1]}, ${s.name} business owners use ${site.name} when the bank says “wait” and the opportunity says “now.”`,
    `${s.name} businesses don’t run on a bank’s timeline. ${site.name} helps owners across ${list(s.cities.slice(0, 3))} get working capital in days, not months.`,
    `Whether you run a shop in ${s.cities[0]} or a crew out of ${s.cities[1] || s.cities[0]}, ${site.name} makes funding a ${s.name} business simple, fast and transparent.`,
  ]);
  return {
    kind: 'state', path: `/business-funding/${s.slug}`,
    title: `Business Funding in ${s.name} | Fast Working Capital | ${site.name}`,
    description: `Small business funding in ${s.name}: merchant cash advances, lines of credit, term loans and more. Approval in hours, funding in as little as 24 hours. Serving ${list(s.cities.slice(0, 3))}.`,
    h1: `Business funding for ${s.name} small businesses`,
    eyebrow: `${s.name} (${s.abbr})`,
    intro: [opener, `Apply once and see every option your business qualifies for — ${list(services.map((x) => x.name.toLowerCase()))}. No cost to apply and all credit profiles are considered.`],
    state: s, services, cities: s.cities, neighbors: neighbors(s),
    industries: industries.slice(0, 6),
    faqs: [
      [`How fast can a ${s.name} business get funded?`, `Most complete applications are approved within hours. Once you sign, funds can reach your ${s.name} business bank account in as little as 24 hours.`],
      [`Do you work with businesses in ${s.cities[0]}?`, `Yes. ${site.name} funds businesses throughout ${s.name}, including ${list(s.cities)}.`],
      [`What do I need to apply in ${s.name}?`, 'A short online application, your business tax ID and your last 3–4 months of business bank statements.'],
    ],
  };
}

function serviceStatePage(svcSlug, stateSlug) {
  const v = SVC[svcSlug], s = ST[stateSlug];
  if (!v || !s) return null;
  const opener = pick(svcSlug + stateSlug, [
    `Looking for a ${v.name.toLowerCase()} in ${s.name}? ${v.short}`,
    `${s.name} owners choose ${site.name} for ${v.name.toLowerCase()} because the process is fast, the terms are explained up front, and approval is based on how your business actually performs.`,
    `A ${v.name.toLowerCase()} can put capital in the hands of ${s.name} businesses — from ${s.cities[0]} to ${s.cities[s.cities.length - 1]} — faster than a traditional bank.`,
  ]);
  return {
    kind: 'service-state', path: `/services/${v.slug}/${s.slug}`,
    title: `${v.name} in ${s.name} | ${site.name}`,
    description: `${v.name} for ${s.name} businesses in ${list(s.cities.slice(0, 3))} and statewide. ${v.short}`.slice(0, 300),
    h1: `${v.name} in ${s.name}`,
    eyebrow: `${s.name} · ${v.name}`,
    intro: [opener, ...v.intro.slice(1)],
    service: v, state: s, cities: s.cities, neighbors: neighbors(s, 8),
    otherServices: services.filter((x) => x.slug !== v.slug),
    faqs: [
      [`Who qualifies for ${v.name.toLowerCase()} in ${s.name}?`, `${s.name} businesses that meet these basics: ${v.requirements.slice(0, 2).join('; ').toLowerCase()}.`],
      ...v.faqs.slice(0, 2),
    ],
  };
}

function industryPage(slug) {
  const i = IND[slug];
  if (!i) return null;
  return {
    kind: 'industry', path: `/industries/${i.slug}`,
    title: `${i.short} Business Funding | ${i.name} Financing | ${site.name}`,
    description: `Funding for ${i.name.toLowerCase()}: ${list(i.uses.slice(0, 3)).toLowerCase()}. Approval in hours, funding in as little as 24 hours.`,
    h1: `Business funding for ${i.name.toLowerCase()}`,
    eyebrow: i.name,
    intro: [i.pain + ` ${site.name} gets ${i.short.toLowerCase()} owners the working capital they need without the wait.`, `Most popular with ${i.short.toLowerCase()} owners: ${list(i.services.map((x) => SVC[x].name))}.`],
    industry: i, services: i.services.map((x) => SVC[x]), otherIndustries: industries.filter((x) => x.slug !== i.slug),
    faqs: [
      [`What can a ${i.short.toLowerCase()} business use funding for?`, `${list(i.uses)} — or any other legitimate business purpose.`],
      [`Can a ${i.short.toLowerCase()} business with bad credit get funded?`, 'Yes. Several of our programs focus on consistent revenue rather than credit score.'],
    ],
  };
}

function industryServicePage(indSlug, svcSlug) {
  const i = IND[indSlug], v = SVC[svcSlug];
  if (!i || !v || !i.services.includes(svcSlug)) return null;
  return {
    kind: 'industry-service', path: `/industries/${i.slug}/${v.slug}`,
    title: `${v.name} for ${i.name} | ${site.name}`,
    description: `${v.name} built for ${i.name.toLowerCase()}. ${v.short}`.slice(0, 300),
    h1: `${v.name} for ${i.name.toLowerCase()}`,
    eyebrow: `${i.name} · ${v.name}`,
    intro: [`${i.pain} A ${v.name.toLowerCase()} is one of the most common ways ${i.short.toLowerCase()} owners solve it.`, v.intro[0]],
    industry: i, service: v, services: i.services.map((x) => SVC[x]), otherIndustries: industries.filter((x) => x.slug !== i.slug).slice(0, 6),
    faqs: v.faqs.slice(0, 3),
  };
}

function allPaths() {
  const out = ['/business-funding', '/industries'];
  states.forEach((s) => out.push(`/business-funding/${s.slug}`));
  services.forEach((v) => states.forEach((s) => out.push(`/services/${v.slug}/${s.slug}`)));
  industries.forEach((i) => { out.push(`/industries/${i.slug}`); i.services.forEach((v) => out.push(`/industries/${i.slug}/${v}`)); });
  return out;
}

module.exports = { statePage, serviceStatePage, industryPage, industryServicePage, allPaths, states, industries, services };
