// Finds publicly published ways to reach a company: emails on the job post, on the company's
// own website (contact/about/team/careers pages, security.txt), its GitHub org's public email,
// founders listed on its YC profile, and official social profiles. Every contact carries the
// URL it was found on. Pattern guesses (first@domain) are labelled as unverified.
import { getText, htmlToText, domainOf, decodeEntities, pool } from './util.mjs';
import { extractEmails } from './enrich.mjs';

// Not a company's website: applicant systems, job boards, and the careers sites of big employers (src/careers.mjs), which
// ask readers to keep to their job pages.
export const NOT_COMPANY_SITES = /(careers\.microsoft\.com|amazon\.jobs|atoz\.amazon|jobs\.apple\.com|applytojob.com|jazzhr|taleo.net|successfactors|oraclecloud.com|paylocity|adp.com|ultipro|ukg|eightfold.ai|phenompeople|avature|pinpointhq|gem.com|comeet|hiringthing|catsone|gusto.com|jobvite|workforcenow|careers-page.com|ycombinator.com|greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|smartrecruiters\.com|recruitee\.com|bamboohr\.com|breezy\.hr|jobvite\.com|myworkdayjobs\.com|workday\.com|icims\.com|ycombinator\.com|workatastartup\.com|startup\.jobs|linkedin\.com|indeed\.|glassdoor\.|wellfound\.com|angel\.co|internshala\.com|naukri\.com|instahyre\.com|cutshort\.io|github\.com|githubusercontent\.com|notion\.site|notion\.so|google\.com|forms\.gle|typeform\.com|remoteok|remotive|weworkremotely|arbeitnow|himalayas|jobicy|lensa|jooble|adzuna|ziprecruiter|monster|careerbuilder|news\.ycombinator\.com|simplify\.jobs|jobright\.ai|internscan|vercel\.app|twitter\.com|x\.com|medium\.com|substack\.com|rippling\.com|dover\.com|teamtailor\.com|personio\.|join\.com|keka\.com|zohorecruit|freshteam)/i;

const PATHS = ['', '/contact', '/contact-us', '/about', '/about-us', '/team', '/company', '/careers', '/jobs', '/.well-known/security.txt'];
const SOCIAL = [
  ['linkedin', /https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/company\/[A-Za-z0-9_\-%.]+/i],
  ['x', /https?:\/\/(?:www\.)?(?:twitter|x)\.com\/(?!intent|share|home|search)[A-Za-z0-9_]{2,15}(?=["'/?#\s])/i],
  ['github', /https?:\/\/(?:www\.)?github\.com\/(?!features|about|pricing|login|sponsors|orgs\/|topics)[A-Za-z0-9-]{2,39}(?=["'/?#\s])/i],
  ['instagram', /https?:\/\/(?:www\.)?instagram\.com\/[A-Za-z0-9_.]{2,30}(?=["'/?#\s])/i],
  // A link to the company's Wellfound (formerly AngelList) page on its own site or in a posting. Wellfound itself is
  // never visited: its terms forbid automated access. The person opens the link in their own browser.
  ['wellfound', /https?:\/\/(?:www\.)?(?:wellfound\.com|angel\.co)\/company\/[A-Za-z0-9_-]{2,80}(?=["'/?#\s])/i],
];
const NOT_A_PERSON = /^(security|vulnerabilit|vuln|abuse|privacy|legal|press|media|pr|noreply|no-reply|donotreply|do-not-reply|dmca|gdpr|dpo|dataprotection|compliance|accessibility|investors?|ir|billing|invoices?|accounts?|payments?|ap|ar|webmaster|postmaster|hostmaster|unsubscribe|bounce|notifications?|alerts?|status|trust|safety|copyright|report|spam|fraud|disclosure|bugbounty|bug-bounty|psirt|cert|soc|incident)\b/;
const ROLE_HINT = [[/^(jobs|careers|hiring|recruit|talent|hr|people|join)/, 'Hiring'], [/^(founders?|ceo|cto|hello|hi|hey)$/, 'Founders / general'], [/^(contact|info|team|support|help|sales|press|media|partners?)$/, 'General'], [/^(security|abuse)$/, 'Security']];

function roleFor(email) {
  const local = email.split('@')[0];
  for (const [re, r] of ROLE_HINT) if (re.test(local)) return r;
  return /^[a-z]+(\.[a-z]+)?$/.test(local) ? 'Person' : 'General';
}

export function websiteFor(job, company) {
  const cands = [company?.website, job.companyUrl, job.companyMeta?.website, job.applyUrl, job.url];
  for (const c of cands) if (c && /^https?:/i.test(c) && !NOT_COMPANY_SITES.test(c)) { try { return new URL(c).origin; } catch { } }
  return '';
}

async function fetchPage(url, companySite = false) {
  try { const r = await getText(url, { timeout: 9000, conditional: false, companySite, headers: { accept: 'text/html,text/plain' } }); return r.body.slice(0, 600000); } catch { return ''; }
}

async function ycFounders(slug) {
  if (!slug) return [];
  const html = await fetchPage(`https://www.ycombinator.com/companies/${encodeURIComponent(slug)}`);
  const m = html.match(/data-page="([^"]+)"/);
  if (!m) return [];
  try {
    const page = JSON.parse(decodeEntities(m[1]));
    const c = page?.props?.company || {};
    return (c.founders || []).map(f => ({ name: f.full_name, role: f.title || 'Founder', linkedin: f.linkedin_url || '', x: f.twitter_url || '', bio: (f.founder_bio || '').slice(0, 300) }));
  } catch { return []; }
}

async function githubOrg(url) {
  const org = url?.match(/github\.com\/([A-Za-z0-9-]+)/)?.[1];
  if (!org) return null;
  try {
    const r = await getText(`https://api.github.com/orgs/${org}`, { timeout: 8000, conditional: false, headers: { accept: 'application/vnd.github+json' } });
    const d = JSON.parse(r.body); return d.email ? { email: d.email.toLowerCase(), url: `https://github.com/${org}` } : null;
  } catch { return null; }
}

function patternGuesses(founders, domain) {
  if (!domain) return [];
  const out = [];
  for (const f of founders.slice(0, 3)) {
    const parts = String(f.name || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z ]/g, '').split(/\s+/).filter(Boolean);
    if (!parts.length) continue;
    const [first, last] = [parts[0], parts[parts.length - 1]];
    out.push({ email: `${first}@${domain}`, name: f.name, role: f.role, confidence: 'pattern', source: 'Common startup pattern (unverified)', alt: last && last !== first ? [`${first}.${last}@${domain}`, `${first[0]}${last}@${domain}`] : [] });
  }
  return out;
}

// ---------- Founders named on the company's own pages ----------
// Two ways, both from pages the company publishes itself:
//   1. structured data: a schema.org "founder" entry the company put in the page for search engines. Taken as stated.
//   2. plain text: a name written next to the word "founder" ("Jane Doe, Co-founder", "founded by Jane Doe").
//      This is pattern reading and can pick up the wrong words, so a name found this way on one page only is
//      marked `caution: true` and the window shows a yellow mark beside it.
// Every founder carries `sources: [{ label, url }]`, the pages it was read from.
const YC_LABEL = 'YC company page';
const FOUNDER_PAGES =/\/(?:about|about-us|team|company)?$/i;
const NAME = String.raw`\p{Lu}[\p{L}'’-]*\p{L}(?: (?:\p{Lu}\.|\p{Lu}[\p{L}'’-]*\p{L})){1,2}`;
const OFFICE = String.raw`(?:CEO|CTO|COO|CPO|President|Chairman|Chairwoman|Chair|Chief [A-Z][a-z]+ Officer)`;
const FTITLE = String.raw`(?:(?:[Cc]o[- ]?)?[Ff]ounder|CO-?FOUNDER|FOUNDER)(?:[ ]?(?:&|and|,|\/)[ ]?${OFFICE})*|${OFFICE}[ ]?(?:&|and|,|\/)[ ]?(?:[Cc]o[- ]?)?[Ff]ounder`;
// What follows the title decides whose founder this is. On real sites most "Jane Doe, Founder" lines are customers
// quoted in testimonials or investors ("Co-founder @ Expo", "Founder and CEO, Chatbase", "Co-founder of Infisical").
// So the title has to end the line, or be followed by this company's own name; anything else is somebody else's company.
const ownTitle = (rest, company) => {
  rest = String(rest).trim(); if (!rest || /^[.;:)\]!?]/.test(rest)) return true;
  const m = rest.match(/^(?:,|of|at|@|[-–—|·])\s*(.+)$/i); const co = String(company).toLowerCase().trim();
  return !!m && !!co && m[1].toLowerCase().startsWith(co);
};
const END = String.raw`(?![\p{L}'’-])`; // the name or title stops at the end of a word
const RE_NAME_TITLE = new RegExp(String.raw`(${NAME})${END}[ \t]*[,|·•–—(-]?[ \t]*(${FTITLE})${END}`, 'gu');
const RE_TITLE_NAME = new RegExp(String.raw`(${FTITLE})${END}[ \t]*[:,|·•–—-]?[ \t]*(${NAME})${END}`, 'gu');
const RE_ONLY_NAME = new RegExp(String.raw`^(${NAME})$`, 'u');
const RE_TITLE_LINE = new RegExp(String.raw`^(${FTITLE})${END}`, 'u');
const RE_FOUNDED_BY = new RegExp(String.raw`[Ff]ounded (?:in \d{4} )?by (${NAME})(?:(?:,| and| &) (${NAME}))?(?:(?:,| and| &) (${NAME}))?`, 'gu');
const NOT_NAME = new Set('our the meet about team story stories read more learn chief officer executive technology head vice president senior lead engineering product design marketing sales company careers contact blog news press investors advisors board mission vision values join us we is and of at in for with by inc ltd llc labs technologies capital ventures partners fund university institute former previously founder founders cofounder cofounders co ceo cto coo cpo letter mode message note led friendly home privacy terms linkedin twitter get started sign log book demo request view see all open roles positions new york san francisco los angeles united states kingdom india hello hi welcome why how what who when where this that these those your my their his her its series seed stage backed combinator'.split(' '));
const goodName = (name, company = '') => {
  const words = String(name).trim().split(/\s+/);
  if (words.length < 2 || words.length > 3 || name.length > 60) return false;
  if (words.some(w => NOT_NAME.has(w.toLowerCase().replace(/[^\p{L}]/gu, '')))) return false;
  const co = new Set(String(company).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean));
  return !words.some(w => co.has(w.toLowerCase()));
};
const cleanTitle = t => String(t).replace(/\s+/g, ' ').replace(/^co[- ]?founder/i, 'Co-founder').replace(/^founder/i, 'Founder').replace(/^FOUNDER/, 'Founder').trim();

function ldFounders(html) {
  const out = [];
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let d; try { d = JSON.parse(m[1]); } catch { continue; }
    const walk = (o, depth) => {
      if (!o || typeof o !== 'object' || depth > 6) return;
      if (Array.isArray(o)) { for (const x of o.slice(0, 50)) walk(x, depth + 1); return; }
      const type = [].concat(o['@type'] || []).join(' ');
      if (!type || /Organization|Corporation|Company|Business|Brand/i.test(type)) for (const k of ['founder', 'founders']) if (Object.hasOwn(o, k)) for (const f of [].concat(o[k]).slice(0, 8)) {
        const name = typeof f === 'string' ? f : f?.name; if (typeof name !== 'string') continue;
        const same = [].concat(f?.sameAs || []).filter(u => typeof u === 'string');
        out.push({ name: name.trim(), role: typeof f?.jobTitle === 'string' ? f.jobTitle.slice(0, 60) : 'Founder', linkedin: same.find(u => /linkedin\.com\/in\//i.test(u)) || '', x: same.find(u => /\/\/(?:www\.)?(?:twitter|x)\.com\//i.test(u)) || '' });
      }
      for (const [k, v] of Object.entries(o)) if (k !== 'founder' && k !== 'founders') walk(v, depth + 1);
    };
    walk(d, 0);
  }
  return out;
}

/**
 * Founders named on the company's own pages. `pages` is [{ url, html }]. Returns
 * [{ name, role, linkedin, x, sources: [{ label, url }], caution }], the certain ones first.
 */
export function foundersFromPages(pages = [], company = '') {
  const found = new Map();
  const add = (name, role, url, label, solid, extra = {}) => {
    name = String(name).replace(/\s+/g, ' ').trim(); if (!goodName(name, company)) return;
    const k = name.toLowerCase(); const f = found.get(k) || { name, role: '', linkedin: '', x: '', sources: [], solid: false, textPages: new Set() };
    if (!f.role || (solid && !f.solid)) f.role = role; f.linkedin ||= extra.linkedin || ''; f.x ||= extra.x || '';
    if (solid) f.solid = true; else f.textPages.add(url);
    if (!f.sources.some(s => s.url === url && s.label === label)) f.sources.push({ label, url });
    found.set(k, f);
  };
  for (const { url, html } of pages) {
    if (!html) continue; let path = '/'; try { path = new URL(url).pathname; } catch { continue; }
    if (!FOUNDER_PAGES.test(path)) continue;
    for (const f of ldFounders(html)) add(f.name, cleanTitle(f.role), url, 'Company website (structured data)', true, f);
    const text = htmlToText(html).slice(0, 200000);
    // Read line by line, so a title is never paired with a name from somebody else's line.
    const lines = text.split('\n').map(l => l.replace(/^[\s•·*\-–—]+/, '').trim()).filter(Boolean);
    // The home page is where testimonials live, so there only a plain "founded by ..." sentence is read.
    const home = path === '/' || path === '';
    lines.forEach((line, i) => {
      if (line.length > 400) line = line.slice(0, 400);
      for (const m of line.matchAll(RE_FOUNDED_BY)) for (const n of m.slice(1)) if (n) add(n, 'Founder', url, 'Company website', false);
      if (home) return;
      // A name written before the title is the usual layout, so it wins: a title already paired with the name in
      // front of it is not paired again with whatever name comes after it (that is usually the next person).
      const used = new Set(); let paired = false;
      for (const m of line.matchAll(RE_NAME_TITLE)) {
        used.add(m.index + m[0].length - m[2].length); paired = true;
        if (ownTitle(line.slice(m.index + m[0].length), company)) add(m[1], cleanTitle(m[2]), url, 'Company website', false);
      }
      for (const m of line.matchAll(RE_TITLE_NAME)) if (!used.has(m.index)) {
        paired = true; const rest = line.slice(m.index + m[0].length).trim();
        if (!rest || /^[.,;:)\]!?]/.test(rest)) add(m[2], cleanTitle(m[1]), url, 'Company website', false);
      }
      // a team grid: the name on one line and "Co-founder" on the next
      if (!paired && i > 0) { const t = line.match(RE_TITLE_LINE); const n = t && ownTitle(line.slice(t[0].length), company) && lines[i - 1].match(RE_ONLY_NAME); if (n) add(n[1], cleanTitle(t[1]), url, 'Company website', false); }
    });
  }
  return [...found.values()].map(f => ({ name: f.name, role: f.role, linkedin: f.linkedin, x: f.x, sources: f.sources, caution: !f.solid && f.textPages.size < 2 }))
    .sort((a, b) => a.caution - b.caution).slice(0, 6);
}

/** Full discovery for one company. Returns { website, emails[], founders[], socials{}, checkedAt, pagesChecked }. */
export async function discoverContacts(job, company = {}, { ycSite = false, closed = '' } = {}) { // ycSite: the experimental switch that lets YC company pages be read; closed: why the company's own website is not read now
  const website = websiteFor(job, company);
  const domain = website ? domainOf(website) : '';
  const found = new Map(); // email -> contact
  const add = (email, source, url, extra = {}) => {
    email = String(email).toLowerCase().trim().replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');
    if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,24}$/.test(email) || /@www\./.test(email)) return; // "more@www.x.com" is a scraping artifact
    if (NOT_A_PERSON.test(email.split('@')[0])) return; // security@, press@, privacy@… are never the right inbox for a job
    if (found.has(email)) return;
    const onDomain = domain && (email.endsWith('@' + domain) || email.endsWith('.' + domain));
    found.set(email, { email, role: roleFor(email), source, url, confidence: onDomain || source === 'Job posting' ? 'published' : 'published-offdomain', ...extra });
  };
  for (const e of job.emails || []) add(e, 'Job posting', job.applyUrl || job.url);

  const socials = { ...(company.socials || {}) };
  for (const [k, re] of SOCIAL) if (!socials[k]) { const m = `${job.description || ''} `.match(re); if (m) socials[k] = m[0]; }
  const pagesChecked = []; let pages = [];
  if (website && !closed) {
    pages = await pool(PATHS, 4, async p => ({ p, url: website + p, html: await fetchPage(website + p, true) }));
    for (const { url, html } of pages) {
      if (!html || html.length < 40) continue;
      pagesChecked.push(url);
      const mailtos = [...html.matchAll(/mailto:([^"'?>\s]+)/gi)].map(m => decodeURIComponent(m[1]));
      for (const e of [...mailtos, ...extractEmails(htmlToText(html))]) if (/@/.test(e)) add(e, url.endsWith('security.txt') ? 'security.txt' : 'Company website', url);
      for (const [k, re] of SOCIAL) if (!socials[k]) { const m = html.match(re); if (m) socials[k] = m[0].replace(/["']$/, ''); }
    }
  }
  if (socials.wellfound) socials.wellfound = socials.wellfound.replace(/^https?:\/\/(?:www\.)?angel\.co\//i, 'https://wellfound.com/').replace(/^http:/, 'https:');
  if (!socials.wellfound) { const w = [job.url, job.applyUrl, ...(job.urls || [])].find(u => /\/\/(?:www\.)?wellfound\.com\/(?:company|jobs)\//i.test(u || '')); const slug = w?.match(/wellfound\.com\/company\/([A-Za-z0-9_-]+)/i)?.[1]; if (slug) socials.wellfound = `https://wellfound.com/company/${slug}`; }
  const gh = await githubOrg(socials.github);
  if (gh) add(gh.email, 'GitHub organization profile', gh.url);

  // Founders: those read earlier from the company's YC page (kept; before sources were recorded, that was the only
  // place founders came from), a fresh YC read when that experimental switch is on, and the company's own pages.
  const ycSlug = company.ycSlug || job.companyMeta?.ycSlug; const ycUrl = ycSlug ? `https://www.ycombinator.com/companies/${ycSlug}` : 'https://www.ycombinator.com/companies';
  const isYc = f => !f.sources?.length || f.sources.some(s => s.label === YC_LABEL);
  let yc = (company.founders || []).filter(isYc);
  if (!yc.length && ycSite) yc = await ycFounders(ycSlug);
  yc = yc.map(f => ({ ...f, sources: f.sources?.length ? f.sources : [{ label: YC_LABEL, url: ycUrl }], caution: false }));
  const seen = new Set(yc.map(f => String(f.name).toLowerCase()));
  const founders = [...yc, ...foundersFromPages(pages, company.name || job.company).filter(f => !seen.has(f.name.toLowerCase()))].slice(0, 6);
  const emails = [...found.values()].filter(c => c.role !== 'Security' && (!domain || c.confidence === 'published' || found.size < 4));
  const guesses = emails.some(c => c.role === 'Person' || c.role === 'Founders / general') ? [] : patternGuesses(founders.filter(f => !f.caution), domain); // never build an address from a name that may be misread
  // Rank: hiring/founder addresses first, then people, then general inboxes.
  const rank = { 'Hiring': 0, 'Founders / general': 1, 'Person': 2, 'General': 3, 'Security': 4 };
  emails.sort((a, b) => (rank[a.role] ?? 5) - (rank[b.role] ?? 5));
  return { v: 2, website, domain, emails, guesses, founders, socials, pagesChecked, ...(closed ? { closed } : {}), checkedAt: new Date().toISOString() };
}
