// Watching investors' public portfolio pages for newly added companies: an early sign that a startup has money and
// will hire. Each site is read once a day, under Lookout's own name, and only two things are kept per company: its
// name and, where the page gives it, its own website. Descriptions, logos and people are never kept.
//
// `experimental: true` marks sites whose terms of use forbid automated reading. Those are off unless switched on in
// Settings (EXPERIMENTAL.md quotes each site's terms). The others had no such rule when checked on 7 December 2026.
// The first read of a site only records what is there; a company counts as "added" from the second read on.
import { getText } from './util.mjs';

const unescape = s => s.replace(/\\"/g, '"').replace(/\\\\/g, '\\');
const decode = s => String(s || '').replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').trim();
const site = u => { try { const x = new URL(String(u).replace(/^(https?:\/\/)\/+/, '$1')); return /^https?:$/.test(x.protocol) ? x.origin : ''; } catch { return ''; } };
const pretty = slug => decodeURIComponent(slug).replace(/[-_]+/g, ' ').replace(/\b\p{L}/gu, c => c.toUpperCase()).trim();
/** The JSON value that starts at text[i] ('[' or '{'), found by matching brackets outside strings. */
function jsonAt(text, i) {
  let depth = 0, inStr = false;
  for (let k = i; k < text.length; k++) {
    const c = text[k];
    if (inStr) { if (c === '\\') k++; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true; else if (c === '[' || c === '{') depth++; else if (c === ']' || c === '}') { if (--depth === 0) return JSON.parse(text.slice(i, k + 1)); }
  }
  throw new Error('unfinished list');
}
/** Company pages listed in a sitemap: one entry per link matching `re` (its first group is the slug). The name is made from the slug. */
const fromSitemap = re => xml => [...String(xml).matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map(m => m[1].match(re)?.[1]).filter(Boolean).map(slug => ({ slug: slug.toLowerCase(), name: pretty(slug), nameFromSlug: true }));

// Each parser turns the page's text into [{ slug, name, website? }].
export const PARSE = {
  a16z: html => { const i = html.indexOf('window.a16z_portfolio_companies'); if (i < 0) return []; return jsonAt(html, html.indexOf('[', i)).map(c => ({ slug: String(c.id || c.title), name: decode(c.title), website: site(c.web || c.url || c.external_url) })); },
  usv: html => [...unescape(html).matchAll(/\{"_id":"company-[^"]*","name":"([^"]+)","slug":"([^"]+)"[^{}]*?"website":"([^"]*)"/g)].map(m => ({ slug: m[2], name: decode(m[1]), website: site(m[3]) })),
  svangel: html => { const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/); if (!m) return []; return (JSON.parse(m[1])?.props?.pageProps?.data?.investmentsListCollection?.items || []).map(c => ({ slug: String(c.internalTitle).toLowerCase(), name: decode(c.internalTitle), website: site(c.url) })); },
  greylock: html => [...unescape(html).matchAll(/"name":"([^"]+)","slug":"([^"]+)","status":"[^"]*","tagline"/g)].map(m => ({ slug: m[2], name: decode(m[1]) })),
  khosla: html => [...html.matchAll(/<a[^>]*href="(https?:\/\/[^"]+)"[^>]*class="company-card-wrapper[^"]*"[\s\S]*?<div class="back-company-title">([^<]+)<\/div>/g)].map(m => ({ slug: decode(m[2]).toLowerCase(), name: decode(m[2]), website: site(m[1]) })),
  foundersfund: json => JSON.parse(json).map(c => ({ slug: c.slug, name: decode(c.title?.rendered), website: site(String(c.profiles || '').match(/href="([^"]+)"[^>]*>\s*Website/i)?.[1] || '') })),
  spc: html => { const m = html.match(/<script type="application\/json" id="company-data"[^>]*>([\s\S]*?)<\/script>/); if (!m) return []; const d = JSON.parse(m[1]); return (Array.isArray(d) ? d : d.companies || []).map(c => ({ slug: c.slug || String(c.id), name: decode(c.name) })); },
  sequoia: fromSitemap(/sequoiacap\.com\/companies\/([^/?#]+)\/?$/),
  accel: fromSitemap(/accel\.com\/companies\/([^/?#]+)\/?$/),
  index: fromSitemap(/indexventures\.com\/companies\/([^/?#]+)\/?$/),
  // experimental (terms forbid automated reading)
  bessemer: html => [...unescape(html).matchAll(/"name":"([^"]+)","sectors":(?:null|\[[^\]]*\]),"slug":"([^"]+)"/g)].map(m => ({ slug: m[2], name: decode(m[1]) })),
  crv: html => [...html.matchAll(/<h3 id="company-accordion-heading-([^"]+)"[^>]*>([^<]+)<\/h3>([\s\S]*?)(?=<h3 id="company-accordion-heading-|$)/g)].map(m => ({ slug: m[1], name: decode(m[2]), website: site(m[3].match(/<a target="_blank"[^>]*href="(https?:\/\/[^"]+)"/)?.[1] || '') })),
  peakxv: fromSitemap(/peakxv\.com\/companies\/([^/?#]+)\/?$/),
};

export const INVESTORS = [
  { id: 'spc', name: 'South Park Commons', url: 'https://www.southparkcommons.com/companies' },
  { id: 'a16z', name: 'Andreessen Horowitz', url: 'https://a16z.com/portfolio/' },
  { id: 'sequoia', name: 'Sequoia Capital', url: 'https://sequoiacap.com/sitemap.xml', page: 'https://sequoiacap.com/our-companies' },
  { id: 'accel', name: 'Accel', url: 'https://accel.com/sitemap.xml', page: 'https://www.accel.com/companies' },
  { id: 'index', name: 'Index Ventures', url: 'https://www.indexventures.com/sitemap-companies.xml', page: 'https://www.indexventures.com/companies/' },
  { id: 'greylock', name: 'Greylock', url: 'https://greylock.com/portfolio/' },
  { id: 'usv', name: 'Union Square Ventures', url: 'https://www.usv.com/portfolio' },
  { id: 'svangel', name: 'SV Angel', url: 'https://svangel.com/portfolio' },
  { id: 'khosla', name: 'Khosla Ventures', url: 'https://www.khoslaventures.com/portfolio' },
  { id: 'foundersfund', name: 'Founders Fund', url: 'https://foundersfund.com/wp-json/wp/v2/company?per_page=100&_fields=id,slug,title,profiles', page: 'https://foundersfund.com/portfolio/' },
  { id: 'bessemer', name: 'Bessemer Venture Partners', url: 'https://www.bvp.com/portfolio', experimental: true },
  { id: 'crv', name: 'CRV', url: 'https://www.crv.com/companies', experimental: true },
  { id: 'peakxv', name: 'Peak XV Partners', url: 'https://www.peakxv.com/sitemap.xml', page: 'https://www.peakxv.com/our-companies', experimental: true },
];
export const EXPERIMENTAL_INVESTORS = INVESTORS.filter(v => v.experimental).map(v => v.id);
export const INVESTOR_EVERY = 24 * 36e5, INVESTOR_GAP = 15e3; // each site once a day; never two sites within 15 seconds (Founders Fund asks for 10)

/** May this investor's page be read, given the experimental switches? */
export const investorAllowed = (v, experimental = {}) => !v.experimental || experimental?.[v.id] === true;

/** Read one investor's list now. One request. Throws if the page is not what Lookout expects (including a bot check). */
export async function readInvestor(v, get = getText) {
  const { body } = await get(v.url, { timeout: 30000, conditional: false, headers: { accept: 'text/html,application/xml,application/json' } });
  const list = PARSE[v.id](body); const seen = new Set(); const out = [];
  for (const c of list) { if (!c.name || !c.slug || seen.has(c.slug)) continue; seen.add(c.slug); out.push(c); }
  if (out.length < 10) throw new Error(`${v.name}'s page did not hold a company list Lookout understands (${out.length} found)`); // a changed layout or a bot check: decide nothing
  return out;
}

/**
 * Compare a fresh list with what was seen before. `state` is the saved record for this investor ({ seen: [slugs] }).
 * Returns the companies that are new since last time; on the very first read, none (there is nothing to compare with).
 * A list that lost more than a third of its companies is treated as a broken read and changes nothing.
 */
export function newCompanies(state, list) {
  const before = new Set(state.seen || []);
  if (!before.size) { state.seen = list.map(c => c.slug); return []; }
  const now = new Set(list.map(c => c.slug));
  const kept = [...before].filter(s => now.has(s)).length;
  if (kept < before.size * 2 / 3) throw new Error('the list changed too much to trust (layout change?)');
  const added = list.filter(c => !before.has(c.slug));
  state.seen = [...new Set([...before, ...now])].slice(-20000); // never forgets, so a company that drops off and returns is not "new"
  return added.length > 40 ? [] : added; // dozens at once is a site redesign, not forty investments
}
