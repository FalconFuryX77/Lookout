// Cross-source deduplication. Two postings are the same job when either
//  (a) their canonical apply/listing URLs match, or
//  (b) normalized company + normalized title match and their locations don't conflict.
import { canonicalUrl } from './util.mjs';
import { bestLink, linkRank } from './root.mjs';
import { companyKey } from '../public/filters.mjs';
import { otherOpening } from './careers.mjs';

const COMPANY_NOISE = /\b(inc|incorporated|llc|l\.l\.c|ltd|limited|pvt|private|corp|corporation|co|company|gmbh|s\.a|sa|plc|bv|ag|technologies|technology|tech|labs?|software|solutions|systems|ai|hq|group|holdings|the)\b/g;
// A careers board's name is often the company's name with a recruiting phrase after it ("Smartsheet Job Ads", "Acme
// Careers", "Acme - External", "Acme (Careers Page)"). Only a trailing phrase is taken off, and only when a real name
// is left: "Jobs for Humanity" and "The Careers Company" stay as they are. Words that are also plain words of a name
// ("Hiring", "External", "Recruiting") go only after a dash, bar or colon, or in brackets.
// (a lone trailing "Job" is part of a name: "Talent to Job", seen in real data, stays whole)
const BARE_TAIL = '(?:job ads?|job (?:board|page|site|portal)|jobs(?: board| page| site| portal)?|careers?(?: page| site| portal| board)?|career opportunities)';
const SEP_TAIL = `(?:${BARE_TAIL.slice(3, -1)}|external(?: careers?(?: page| site)?)?|hiring|recruiting|recruitment|talent acquisition|openings|job openings|open (?:positions|roles))`;
const TAILS = [new RegExp(`\\s*[([]\\s*${SEP_TAIL}\\s*[)\\]]\\s*$`, 'i'), new RegExp(`\\s*\\s[-–—|:]\\s*${SEP_TAIL}\\s*$`, 'i'), new RegExp(`\\s+${BARE_TAIL}\\s*$`, 'i')];
// what is left must be a name: not empty, not a lone article, and not a plain word that a jobs site is named after
// ("Remote Jobs", "Startup Jobs" are names of their own)
const NOT_A_NAME = /^(?:the|a|an|our|my|your|remote|startup|startups|tech|crypto|web3|ai|green|climate|design|dev|developer|data|python|rust|golang|java|music|game|games|gaming|health|fintech|nonprofit|non-profit|government|federal|state|local|city|university|college|student|graduate|intern|internship|summer|global|world|europe|india|us|usa|uk|all|top|best|new|hot|daily|weekly|free|open|indie|hn|ycombinator|y combinator)$/i;
/** A company's own name from a careers board's display name. Returns the name unchanged when in doubt. */
export function cleanCompany(name = '') {
  const s = String(name ?? '').trim();
  for (const re of TAILS) {
    if (!re.test(s)) continue;
    const left = s.replace(re, '').replace(/[\s,\-–—|:]+$/, '').trim();
    if (left.replace(/[^\p{L}\p{N}]/gu, '').length >= 2 && !NOT_A_NAME.test(left)) return left;
    return s;
  }
  return s;
}
/** The key of the company before the rule book's one key (kept to re-key records saved under it, and for measuring). */
export function oldNormCompany(name = '') {
  name = cleanCompany(name);
  return String(name).toLowerCase()
    .replace(/\((?:[swfx]|summer|winter|fall|spring)\s?'?\d{2,4}\)/gi, '') // YC batch tags like (W24)
    .replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ').replace(COMPANY_NOISE, ' ')
    .replace(/\s+/g, ' ').trim() || String(name).toLowerCase().trim();
}
/** The one company key (R-4.3-04, public/filters.mjs companyKey) of a company's own name (a careers board's name cleaned first). */
export function normCompany(name = '') { return companyKey(cleanCompany(name)); }

const TITLE_NOISE = /\b(summer|winter|fall|spring|autumn|20\d\d|remote|hybrid|onsite|on-site|in-office|immediate joiner|urgent|hiring|new|m\/f\/d|f\/m\/d|w\/m\/d|x\/f\/m|f\/m\/x|f\/h|h\/f|the|of|and|a|an|for|in|to|with)\b/g;
const TITLE_SYNONYMS = [[/\bsr\b\.?/g, 'senior'], [/\bjr\b\.?/g, 'junior'], [/\bswe\b/g, 'software engineer'], [/\bsde\b/g, 'software engineer'], [/\bml\b/g, 'machine learning'], [/\bfront[\s-]?end\b/g, 'frontend'], [/\bback[\s-]?end\b/g, 'backend'], [/\bfull[\s-]?stack\b/g, 'fullstack'], [/\bdeveloper\b/g, 'engineer'], [/\binternship\b/g, 'intern'], [/\bengineering\b/g, 'engineer'], [/\bengg?\b/g, 'engineer'], [/\bco-?op\b/g, 'coop'], [/\bph\.?d\.?\b/g, 'phd']];
// Suffix / parenthetical segments that only describe where or when — safe to drop.
const PLACE_OR_TIME = /^(remote|hybrid|on-?site|in-office|anywhere|global|worldwide|us|usa|uk|eu|emea|apac|latam|canada|india|europe|united states|united kingdom|multiple locations|\d+ locations?|(?:summer|winter|fall|spring|autumn)(?: ?20\d\d)?(?: start)?|20\d\d|(?:start(?:ing)? )?(?:january|february|march|april|may|june|july|august|september|october|november|december)(?: 20\d\d)?|new grad|immediate joiner|urgent|full[- ]time|part[- ]time|contract)$/;
const PLACE_WORD = /^(san francisco|sf|new york|nyc|seattle|austin|boston|chicago|los angeles|london|berlin|paris|toronto|vancouver|bengaluru|bangalore|hyderabad|pune|mumbai|delhi|gurugram|gurgaon|noida|chennai|singapore|dubai|amsterdam|munich|sydney|remote,? .*|.*, [a-z]{2}|.*, (?:usa|us|uk|india|canada))$/;
/** The title key before the rule book (kept for measuring). */
export function oldNormTitle(title = '') {
  const raw = String(title).toLowerCase();
  const segs = [];
  let main = raw.replace(/\(([^)]*)\)|\[([^\]]*)\]/g, (_, a, b) => { segs.push((a ?? b).trim()); return ' '; });
  const parts = main.split(/\s[-–—|@]\s|\s+at\s+/); main = parts.shift();
  segs.push(...parts.map(p => p.trim()));
  // keep descriptive segments ("Intern - Software" vs "Intern - Mechanical"), drop place/time ones
  const kept = segs.filter(sg => sg && !PLACE_OR_TIME.test(sg) && !PLACE_WORD.test(sg) && !/^\d+$/.test(sg) && !/^(?:req|ref|job)[ .#:-]/.test(sg));
  let s = [main, ...kept].join(' ');
  for (const [re, to] of TITLE_SYNONYMS) s = s.replace(re, to);
  const words = s.replace(/[^a-z0-9 ]+/g, ' ').replace(TITLE_NOISE, ' ').split(/\s+/).filter(Boolean);
  return [...new Set(words)].sort().join(' '); // word order doesn't matter ("Intern, System Architecture")
}

// ---------------------------------------------------------------- the title key (RULES.md R-4.3-02, R-4.3-03)
// Kept from before: lower case, the synonyms, articles and gender tags out, word order ignored, segments that only say
// where or when dropped, bracket content kept ("(Starship)" and "(Super Heavy Booster)" stay apart). Four fixes:
// (1) a dash segment is a place only when it is exactly "Name, ST" with a known US state, Canadian province or country
// ("Python, AWS, AI" and "Software Engineer, AI" stay in the key); (2) a year or season goes to the cohort (cohortOf), so
// 2027 and 2028 programmes are two roles; (3) APAC, EMEA, LATAM, US, UK, EU, India, Europe stay in the key unless the
// place field states them; (4) a requisition number leaves the key but is kept (reqOf).
const NO_PLACE_OR_TIME = /^(remote|hybrid|on-?site|in-office|anywhere|global|worldwide|multiple locations|\d+ locations?|(?:summer|winter|fall|spring|autumn)(?: ?20\d\d)?(?: start)?|20\d\d(?: start)?|(?:start(?:ing)? )?(?:january|february|march|april|may|june|july|august|september|october|november|december)(?: 20\d\d)?|new grad|immediate joiner|urgent|full[- ]time|part[- ]time|contract)$/;
const CITY_SEG = /^(san francisco|sf|new york|nyc|seattle|austin|boston|chicago|los angeles|london|berlin|paris|toronto|vancouver|bengaluru|bangalore|hyderabad|pune|mumbai|delhi|gurugram|gurgaon|noida|chennai|singapore|dubai|amsterdam|munich|sydney|remote,? .*)$/;
const STATE_CODES = new Set('al ak az ar ca co ct de fl ga hi id il in ia ks ky la me md ma mi mn ms mo mt ne nv nh nj nm ny nc nd oh ok or pa ri sc sd tn tx ut vt va wa wv wi wy dc pr ab bc mb nb nl ns nt nu on pe qc sk yt'.split(' '));
const COUNTRY_TAIL = /^(?:usa|us|u\.s\.a?\.?|uk|united states|united kingdom|india|canada|germany|france|spain|italy|netherlands|ireland|poland|portugal|mexico|brazil|japan|singapore|australia|uae|israel|switzerland|sweden)$/;
/** "Austin, TX", "Leeds, UK": one to three words of a name, a comma, and a known state, province or country. */
const isNamePlace = seg => { const m = seg.match(/^([a-z][a-z.' ]*?),\s*([a-z. ]+)$/); if (!m) return false; const words = m[1].trim().split(/\s+/); return words.length <= 3 && (STATE_CODES.has(m[2].trim()) || COUNTRY_TAIL.test(m[2].trim())); };
// region words: in the key unless the role's own place says them (fix 3)
const REGIONS = { us: /\b(?:us|usa|u\.s\.|united states)\b|, [a-z]{2}\b/, usa: /\b(?:us|usa|u\.s\.|united states)\b/, 'united states': /\b(?:us|usa|united states)\b/, uk: /\b(?:uk|united kingdom|england|scotland|wales|london)\b/, 'united kingdom': /\b(?:uk|united kingdom|england|scotland|wales)\b/, eu: /\b(?:eu|europe)\b/, europe: /\beurope\b/, emea: /\bemea\b/, apac: /\bapac\b/, latam: /\b(?:latam|latin america)\b/, india: /\bindia\b/, canada: /\bcanada\b/ };
// a bare number, or one to three letters and at least four digits ("R01574551", "A26456"; "M365" is a product, not one)
const isReq = seg => /^(?:(?:req(?:uisition)?|ref|job(?: id)?)\b[ .#:-]*)?(?:\d{3,}|[a-z]{1,3}-?\d{4,})$/.test(seg) || /^(?:req|ref|job)[ .#:-]/.test(seg);
function titleParts(title = '') {
  const raw = String(title).toLowerCase();
  const segs = [];
  let main = raw.replace(/\(([^)]*)\)|\[([^\]]*)\]/g, (_, a, b) => { segs.push((a ?? b).trim()); return ' '; });
  const parts = main.split(/\s[-–—|@]\s|\s+at\s+/); main = parts.shift();
  segs.push(...parts.map(p => p.trim()));
  return { main, segs: segs.filter(Boolean) };
}
/** The title key (R-4.3-02). `place`: the role's location and country, to tell a region word the place already states. */
export function normTitle(title = '', place = '') {
  const { main, segs } = titleParts(title); const where = String(place || '').toLowerCase();
  const kept = segs.filter(sg => !NO_PLACE_OR_TIME.test(sg) && !CITY_SEG.test(sg) && !isNamePlace(sg) && !isReq(sg) && !(Object.hasOwn(REGIONS, sg) && REGIONS[sg].test(where)));
  let s = [main, ...kept].join(' ');
  for (const [re, to] of TITLE_SYNONYMS) s = s.replace(re, to);
  const words = s.replace(/[^a-z0-9 ]+/g, ' ').replace(TITLE_NOISE, ' ').split(/\s+/).filter(Boolean);
  return [...new Set(words)].sort().join(' ');
}
/** The cohort a title names (R-4.3-03): its year(s) and season, '' when none. "Summer 2027" is "summer 2027". */
export function cohortOf(title = '') {
  const t = String(title).toLowerCase();
  const years = [...new Set(t.match(/\b20\d\d\b/g) || [])].sort().join('-');
  const season = (t.match(/\b(summer|winter|fall|autumn|spring)\b/) || [])[1]?.replace('autumn', 'fall') || '';
  return [season, years].filter(Boolean).join(' ');
}
/** The requisition or job number a title carries ("Sr. Engineer, CAD | 10084" is "10084"), '' when none. */
export function reqOf(title = '') {
  for (const sg of titleParts(title).segs) if (isReq(sg)) return (sg.match(/\d{3,}/) || [''])[0];
  return '';
}
const placeOf = j => `${j.location || ''} ${j.country && j.country !== 'Unknown' ? j.country : ''}`;
export function fingerprint(job) { return `${normCompany(job.company)}|${normTitle(job.title, placeOf(job))}`; }
/** The alert unit (R-4.8-03): company key, title key and cohort; the places are listed, not part of it. */
export function unitKey(job) { return `${fingerprint(job)}|${cohortOf(job.title)}`; }
const LEVEL_KNOWN = l => !!l && !/not stated|unknown/i.test(l);
const samePlace = (a, b) => String(a.location || '').trim().toLowerCase() === String(b.location || '').trim().toLowerCase();
/**
 * Can these two postings with one fingerprint be one role (R-4.3-01, R-4.3-03)? Places must not conflict; two cohorts
 * never merge (a posting with a cohort and one without merge only when the one without lists no terms and is in the same
 * place); two different requisition numbers never merge, in the title or in a Google, Microsoft, Amazon or Apple careers link; two
 * stated levels that differ never merge.
 */
export function sameRole(a, b) {
  if (locationsConflict(a, b)) return false;
  if (a.terms?.length && b.terms?.length && !a.terms.some(t => b.terms.includes(t))) return false; // Summer vs Winter internship
  const ca = cohortOf(a.title), cb = cohortOf(b.title);
  if (ca !== cb) {
    if (ca && cb) {
      const [ya, yb] = [ca.match(/20\d\d.*/)?.[0] || '', cb.match(/20\d\d.*/)?.[0] || ''], [sa, sb] = [ca.match(/^[a-z]+/)?.[0] || '', cb.match(/^[a-z]+/)?.[0] || ''];
      if ((ya && yb && ya !== yb) || (sa && sb && sa !== sb) || !(ya && yb) && !(sa && sb)) return false;
    } else { const without = ca ? b : a; if (without.terms?.length || !samePlace(a, b)) return false; }
  }
  const ra = reqOf(a.title), rb = reqOf(b.title); if ((ra && rb && ra !== rb) || otherOpening(a, b)) return false;
  if (LEVEL_KNOWN(a.level) && LEVEL_KNOWN(b.level) && a.level !== b.level) return false;
  return true;
}

const CITY_ALIAS = { sf: 'san francisco', 'san francisco bay area': 'san francisco', nyc: 'new york', 'new york city': 'new york', bangalore: 'bengaluru', gurgaon: 'gurugram', 'washington dc': 'washington', 'washington d.c.': 'washington' };
function cities(loc = '') {
  return new Set(String(loc).toLowerCase().split(/;|\||\/| or /).map(x => x.split(',')[0].trim()).map(x => CITY_ALIAS[x] || x)
    .filter(x => x && x.length > 1 && !/\b(?:remote|anywhere|multiple|locations?|hybrid|united states|usa|india|canada|uk|europe|worldwide)\b/.test(x)));
}
export function locationsConflict(a, b) {
  const ca = a.country, cb = b.country;
  const vague = c => !c || c === 'Unknown' || c.startsWith('Remote');
  if (!vague(ca) && !vague(cb) && ca !== cb) return true;
  const A = cities(a.location), B = cities(b.location);
  if (!A.size || !B.size) return false;
  for (const c of A) if (B.has(c)) return false;
  return true;
}

const REPOST_GAP_DAYS = 21;

export class Deduper {
  constructor() { this.byUrl = new Map(); this.byFp = new Map(); }
  index(job) {
    for (const u of job.urls || [job.url]) if (u) this.byUrl.set(canonicalUrl(u), job.id);
    const fp = fingerprint(job);
    const list = this.byFp.get(fp) || []; if (!list.includes(job.id)) list.push(job.id); this.byFp.set(fp, list);
  }
  unindex(job) {
    for (const u of job.urls || [job.url]) if (u && this.byUrl.get(canonicalUrl(u)) === job.id) this.byUrl.delete(canonicalUrl(u));
    const fp = fingerprint(job); const list = (this.byFp.get(fp) || []).filter(id => id !== job.id);
    list.length ? this.byFp.set(fp, list) : this.byFp.delete(fp);
  }
  /** Returns the id of an existing job this posting duplicates, or null. */
  match(posting, getJob) {
    for (const u of [posting.url, posting.applyUrl]) { const id = u && this.byUrl.get(canonicalUrl(u)); if (id) return id; }
    // Same title at the same company weeks later is a new opening (or a re-post worth seeing again), not the old one.
    const farApart = (a, b) => a.postedAt && b.postedAt && Math.abs(Date.parse(a.postedAt) - Date.parse(b.postedAt)) > REPOST_GAP_DAYS * 864e5;
    if (!String(posting.title || '').trim()) return null; // an empty title never matches anything
    for (const id of this.byFp.get(fingerprint(posting)) || []) { const j = getJob(id); if (j && sameRole(j, posting) && !farApart(j, posting)) return id; }
    return null;
  }
}

/** Merge a new sighting of a job into an existing record (mutates and returns `job`). */
export function mergeInto(job, p) {
  const src = { source: p.source, url: p.url, postedAt: p.postedAt, precision: p.precision, seenAt: new Date().toISOString() };
  if (!job.sources.some(s => s.source === p.source)) job.sources.push(src);
  job.urls = [...new Set([...(job.urls || []), p.url, p.applyUrl].filter(Boolean))];
  // Prefer the most precise / earliest posting time across sources.
  // (R-4.1-18) the earliest wins only at equal precision; an exact time beats a date only when it falls on or after
  // that date (a copy stamped earlier than the day the role was dated is not more exact, it is a different reading)
  const onOrAfter = !job.postedAt || String(p.postedAt || '').slice(0, 10) >= String(job.postedAt).slice(0, 10);
  const better = (p.precision === 'minute' && job.precision !== 'minute' && onOrAfter) || (p.postedAt && (!job.postedAt || (p.precision === job.precision && p.postedAt < job.postedAt)));
  if (better && p.postedAt) { job.postedAt = p.postedAt; job.precision = p.precision; }
  if ((p.description || '').length > (job.description || '').length) { job.description = p.description; job.requirements = p.requirements; }
  if (!job.applyUrl && p.applyUrl) job.applyUrl = p.applyUrl;
  // Apply opens the most direct link on file: the employer's own listing beats any board's copy of it.
  { const best = bestLink(job.urls, job.company); if (best && linkRank(best, job.company) > linkRank(job.applyUrl || job.url, job.company)) job.applyUrl = best; }
  if (!job.levelHint && p.levelHint) job.levelHint = p.levelHint;
  if (p.type === 'Internship' && job.type !== 'Internship' && job.level !== 'Senior' && job.level !== 'Senior+') { job.type = 'Internship'; job.level = 'Intern'; }
  if (!job.salary && p.salary) job.salary = p.salary;
  if ((!job.companyUrl) && p.companyUrl) job.companyUrl = p.companyUrl;
  if (!job.companyMeta && p.companyMeta) job.companyMeta = p.companyMeta;
  if (p.companyMeta && job.companyMeta) job.companyMeta = { ...p.companyMeta, ...job.companyMeta };
  const names = new Set(job.skills.map(s => s.name.toLowerCase()));
  for (const s of p.skills || []) if (!names.has(s.name.toLowerCase())) job.skills.push(s);
  job.emails = [...new Set([...(job.emails || []), ...(p.emails || [])])];
  if (job.country === 'Unknown' && p.country !== 'Unknown') { job.country = p.country; job.location = p.location; }
  job.lastSeen = new Date().toISOString();
  return job;
}
