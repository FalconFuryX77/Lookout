// Copied from public/filters.mjs by sync-shared.mjs. Edit the original, not this file.
import { skillInfo } from './skills.mjs';
// Shared by the browser UI and the server's alert matcher, so a saved filter set
// behaves identically in the list and in phone alerts.

export const AGE_MS = { '15m': 9e5, '1h': 36e5, '6h': 216e5, '24h': 864e5, '3d': 2592e5, '7d': 6048e5, '30d': 2592e6, all: Infinity };

// The one list of kinds of work (RULES.md R-4.2-01). Every kind is computing work or not: the kinds under "Computing"
// are, every other kind is not. src/taxonomy.mjs reads this list; nothing else defines kinds.
export const FIELDS = {
  'Computing': ['AI / ML', 'Data Science', 'Data Engineering', 'Data Analytics', 'Frontend', 'Backend', 'Full-stack', 'Mobile', 'Software Engineering', 'DevOps / Cloud', 'Security', 'QA / Testing', 'Embedded / Firmware', 'Chip Design', 'Robotics & Autonomy', 'IT & Support', 'Tech Consulting', 'Solutions & Pre-sales', 'Technical Program / Product', 'Quant'],
  'Core Engineering': ['Hardware / Electrical', 'Mechanical', 'Civil / Construction', 'Chemical / Materials', 'Aerospace', 'Manufacturing'],
  'Product & Design': ['Product', 'Design'],
  'Business': ['Sales', 'Marketing', 'Customer Success', 'Operations', 'Finance', 'HR / Recruiting', 'Legal'],
  'Science & Research': ['Research', 'Biotech / Life Sciences'],
  'Other': ['Other'],
};
export const COMPUTING_KINDS = new Set(FIELDS.Computing);
// Names used before the field was renamed (RULES.md D5, 2026-12-11): read wherever a saved value may still hold them
export const RENAMED = { 'Software & IT': 'Computing', Robotics: 'Robotics & Autonomy' };
export const renamed = v => (Object.hasOwn(RENAMED, v) ? RENAMED[v] : v);
const renameAll = a => (Array.isArray(a) ? [...new Set(a.map(renamed))] : a);
// One either/or list instead of separate type and level filters (which were ANDed and cancelled each other out).
export const STAGES = ['Internship', 'Apprenticeship', 'Entry', 'Mid', 'Senior', 'Senior+', 'Part-time', 'Contract'];
// the stages that are levels: a role whose level the posting does not state ("Not stated", R-4.1-10) has none of them
export const LEVEL_STAGES = ['Entry', 'Mid', 'Senior', 'Senior+'];
/** Every stage tag a job carries: its career stage (none when its level is not stated), plus Part-time / Contract when that applies. */
export function stagesOf(job) {
  const stage = job.type === 'Internship' || job.level === 'Intern' ? 'Internship' : job.type === 'Apprenticeship' ? 'Apprenticeship' : LEVEL_STAGES.includes(job.level) ? job.level : '';
  const out = stage ? [stage] : [];
  return job.type === 'Part-time' || job.type === 'Contract' ? [...out, job.type] : out;
}
/** Is the role's level unknown: not an internship or apprenticeship, and no level stated? */
export const levelUnknown = job => !stagesOf(job).some(s => s === 'Internship' || s === 'Apprenticeship' || LEVEL_STAGES.includes(s));
export const VISA = ['Sponsors visa', 'No sponsorship', 'Citizens only', 'US persons only', 'Security clearance', 'Not stated'];
// "Not stated" is not an option here: the work-mode filter's own switch says whether roles that do not say are included
export const WORK_MODES = ['Remote', 'Hybrid', 'On-site'];
export const DEGREES = ["Bachelor's", "Master's", 'PhD', 'No degree required'];
export const FUND_STAGES = ['YC', 'Pre-seed / Seed', 'Series A', 'Series B+', 'Raised (undisclosed)'];

export const EMPTY_FILTERS = {
  q: '', excludeQ: '', includeQ: '', age: 'all',
  fields: [], excludeFields: [], specialties: [], stages: [], stageUnknown: true,
  expMin: null, expMax: null, expUnknown: true,
  visa: [], workModes: [], modeUnknown: true, countries: [], placeUnknown: true, degrees: [],
  payMin: null, payUnknown: true, terms: [],
  fundedOnly: false, fundStages: [], hasContact: false, hideTracked: false,
  sources: [], multiSource: false, skills: [], skillsAll: false, excludeCompanies: [], hideAgencies: false,
  showDoubtful: false, // listings that may not be a real opening (talent pools, re-posted, long-open) are hidden unless asked for
  // the "exclude" side of every option list (Field keeps its older name, excludeFields)
  notSpecialties: [], notStages: [], notVisa: [], notWorkModes: [], notCountries: [], notDegrees: [], notTerms: [], notFundStages: [], notSkills: [], notSources: [],
};
/** Option list -> the key holding its excluded values. Click once to include, again to exclude, again to clear. */
export const NOT_KEY = { fields: 'excludeFields', specialties: 'notSpecialties', stages: 'notStages', visa: 'notVisa', workModes: 'notWorkModes', countries: 'notCountries', degrees: 'notDegrees', terms: 'notTerms', fundStages: 'notFundStages', skills: 'notSkills', sources: 'notSources' };

/** A saved view's filters with old field and kind names read as today's ("Software & IT" is "Computing"). Changes nothing else. */
export function renameFilters(f = {}) {
  const out = { ...f };
  for (const k of ['fields', 'excludeFields', 'specialties', 'notSpecialties']) if (Array.isArray(out[k])) out[k] = renameAll(out[k]);
  // "Citizens / clearance only" is now three values (R-4.1-12): a view that named it names all three
  for (const k of ['visa', 'notVisa']) if (Array.isArray(out[k]) && out[k].includes('Citizens / clearance only')) out[k] = [...new Set(out[k].flatMap(v => (v === 'Citizens / clearance only' ? ['Citizens only', 'US persons only', 'Security clearance'] : [v])))];
  return out;
}
// The older reading of a role's place (`country`) knows many countries only as a part of the world. Saved views may still name
// those three; the filter's list names them only for a role whose place says no more than that.
const PART_OF_WORLD = { 'Europe (other)': 'Europe, country not named', 'Latin America': 'Latin America, country not named', 'Southeast Asia': 'Southeast Asia, country not named' };
/** What a role stands under in the Location filter (R-4.1-15): every country its place names, or what is known without one. */
export const placeNames = j => (j.countries?.length ? j.countries : [PART_OF_WORLD[j.country] || j.country || 'Unknown']);
const remoteAnywhere = j => j.country === 'Remote (global)' || (j.workMode === 'Remote' && j.country === 'Unknown');
/** ...and everything it is counted under: with "Remote (global)", and a part of the world when these filters name one (`chosen`). */
export const placeOptions = (j, chosen = []) => [...new Set([...placeNames(j), ...(remoteAnywhere(j) ? ['Remote (global)'] : []), ...(PART_OF_WORLD[j.country] && chosen.includes(j.country) ? [j.country] : [])])];

export function normalizeFilters(f = {}) {
  const out = { ...EMPTY_FILTERS, ...renameFilters(f) };
  // migrate v1 keys
  if (f.remoteOnly && !out.workModes.length) out.workModes = ['Remote'];
  if (f.categories?.length && !out.specialties.length && !out.fields.length) {
    const MAP = { 'AI / ML': ['AI / ML'], Data: ['Data Science', 'Data Engineering', 'Data Analytics'], Product: ['Product'], Design: ['Design'], 'Sales / Growth': ['Sales', 'Marketing'], Operations: ['Operations', 'Finance', 'HR / Recruiting'] };
    for (const c of f.categories) { if (c === 'Engineering') out.fields = [...new Set([...out.fields, 'Computing'])]; else out.specialties.push(...(MAP[c] || [])); }
  }
  // "Not stated" was an option of the work-mode list; it is now the list's "include roles that don't say" switch
  if (out.workModes.includes('Not stated')) { out.workModes = out.workModes.filter(x => x !== 'Not stated'); out.modeUnknown = true; }
  if (out.notWorkModes.includes('Not stated')) { out.notWorkModes = out.notWorkModes.filter(x => x !== 'Not stated'); out.modeUnknown = false; }
  // "include roles that don't say where they are" (R-4.6-15) is on by default; a view saved before the switch existed
  // that names countries keeps what it showed then (only roles that name them), so its bell rings for the same roles
  if (!('placeUnknown' in f) && out.countries.length) out.placeUnknown = false;
  // older saved views had separate type + level lists; fold them into the single either/or list
  const legacy = [...(f.types || []), ...(f.levels || [])].filter(x => x !== 'Full-time').map(x => x === 'Intern' ? 'Internship' : x);
  out.stages = [...new Set([...(out.stages || []), ...legacy])].filter(x => STAGES.includes(x));
  delete out.types; delete out.levels;
  delete out.remoteOnly; delete out.categories;
  for (const k of ['expMin', 'expMax', 'payMin']) { const v = out[k]; out[k] = v === '' || v === undefined || v === null || !Number.isFinite(Number(v)) ? null : Number(v); }
  return out;
}

/**
 * One freshness model for sort, labels, filters and counts:
 *  - exact source timestamp  → that time
 *  - date-only               → noon of that date (never "minutes ago")
 *  - undated, seen on a later poll → when Lookout first saw it, minus a day (ranks below dated roles)
 *  - undated, imported on a source's first pass → unknown (30 days back)
 */
export function freshness(job) {
  const m = freshMemo.get(job); if (m && m.p === job.postedAt && m.f === job.firstSeen && m.x === job.precision && m.b === job.backfill) return m.r;
  const r = freshnessNow(job); freshMemo.set(job, { p: job.postedAt, f: job.firstSeen, x: job.precision, b: job.backfill, r }); return r;
}
// it does not read the clock, and every sort, count and label asks for it: kept while the fields it is made of are the same
const freshMemo = new WeakMap();
function freshnessNow(job) {
  const p = Date.parse(job.postedAt || '');
  const f = Date.parse(job.firstSeen || '');
  if (Number.isFinite(p) && job.precision === 'minute') return { t: Math.min(p, Number.isFinite(f) ? f : p), kind: 'exact' };
  if (Number.isFinite(p)) return { t: Math.min(p + 12 * 36e5, Number.isFinite(f) ? Math.max(f, p) : p + 12 * 36e5), kind: 'date' };
  if (job.backfill) return { t: f - 30 * 864e5, kind: 'unknown' };
  return { t: f - 864e5, kind: 'seen' };
}
export const effectiveTime = job => freshness(job).t;

export function fundStageOf(job) {
  const l = job.funding?.label || '';
  if (!job.funded) return null;
  if (/^YC\b/.test(l)) return 'YC';
  if (/seed|angel/i.test(l)) return 'Pre-seed / Seed';
  if (/series a\b|pre-series/i.test(l)) return 'Series A';
  if (/series [b-f]|growth/i.test(l)) return 'Series B+';
  return 'Raised (undisclosed)';
}

// Tokens: "exact phrase", -not, a|b (spaces around | allowed).
function textClauses(q) {
  return (q.toLowerCase().replace(/\s*\|\s*/g, '|').match(/-?"[^"]+"(?:\|"[^"]+"|\|\S+)*|\S+/g) || []);
}
const skillName = s => (typeof s === 'string' ? s : s?.name) || '';
// Same haystack on server (alerts) and client (list): never the full description, which the client doesn't have.
const hayCache = new WeakMap();
function hayOf(job) { let h = hayCache.get(job); if (!h) { h = buildHay(job); hayCache.set(job, h); } return h; }
function buildHay(job) { return ` ${job.title} ${job.company} ${job.location} ${job.specialty} ${(job.skills || []).map(skillName).join(' ')} ${(job.tags || []).join(' ')} ${job.snippet ?? (job.description || '').slice(0, 220)} `.toLowerCase(); }
const reCache = new Map();
function wordRe(term) {
  let re = reCache.get(term);
  if (!re) { const e = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); re = new RegExp(`(?:^|[^a-z0-9+#])${e}(?:s|es|ship|ships|ing|ed|er|ers|al)?(?![a-z0-9+#])`, 'i'); reCache.set(term, re); if (reCache.size > 500) reCache.clear(); }
  return re;
}
const has = (hay, term) => wordRe(term).test(hay);
/** Does this text mention the word (also its plural and -ing/-ed/-ship forms)? */
export const mentionsIn = (text, term) => wordRe(term).test(String(text || ''));
/** The same check against what the list has for a role: title, company, place, role, skills and the opening lines. */
export const mentionsInSummary = (job, term) => has(hayOf(job), term);
const wordsOf = s => String(s || '').toLowerCase().split(/[,\n]/).map(x => x.trim()).filter(Boolean);
/** Every word a filter set searches whole postings for, for fetching full-text matches ahead of time. */
export const filterWords = f => [...new Set([...wordsOf(f?.excludeQ), ...wordsOf(f?.includeQ)])];
const SKILL_ALIAS = { golang: 'go', js: 'javascript', ts: 'typescript', k8s: 'kubernetes', postgres: 'postgresql', 'node': 'node.js', nodejs: 'node.js', reactjs: 'react', 'react.js': 'react', py: 'python', llm: 'llms', 'gcp': 'gcp', 'ml': 'machine learning' };
const skillKey = s => { const k = String(s).toLowerCase().trim(); return SKILL_ALIAS[k] || k; };
// ---------------------------------------------------------------- the company key (RULES.md R-4.3-04)
// One key for one employer, used by lists, grouping, blocking, following, alerts and the records kept per company
// (src/dedupe.mjs normCompany is this key of the company's own name). Step 1, the same after folding: HTML entities
// decoded, accents taken off (the letter stays: "Schrödinger" is "schrodinger"), lower case, trademark marks gone, "&"
// read as "and", spaces and punctuation gone, a leading "the" and only a trailing legal form ignored. Step 2: a
// descriptor word at the end (Technologies, AI, Group, Labs...) is never dropped by the key itself; two names that
// differ by one are joined only with proof (the same website domain or the same careers board), which the store finds
// and hands to setCompanyAliases. Never by prefix: "Relativity" is not "Relativity Space", and divisions ("Honeywell
// Aerospace", "Samsung Research America", RULES.md D23) are companies of their own.
const ENTITY = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', ndash: '-', mdash: '-' };
const decodeEnt = s => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (m, d, h, n) => (d ? String.fromCodePoint(Number(d)) : h ? String.fromCodePoint(parseInt(h, 16)) : ENTITY[n.toLowerCase()] ?? m));
// legal forms, as words, longest first; only ever taken off the end of a name
const LEGAL_TAILS = [['private', 'limited'], ['pvt', 'ltd'], ['pte', 'ltd'], ['pty', 'ltd'], ['co', 'uk'], ['l', 'l', 'c'], ['s', 'a'], ['incorporated'], ['inc'], ['llc'], ['ltd'], ['limited'], ['corporation'], ['corp'], ['company'], ['co'], ['gmbh'], ['ag'], ['sa'], ['se'], ['bv'], ['plc'], ['pvt'], ['oy'], ['ab'], ['srl'], ['spa']];
/** The descriptor words a name may end with that the key never drops by itself (R-4.3-04 step 2). */
export const DESCRIPTORS = new Set(['technologies', 'technology', 'tech', 'labs', 'lab', 'software', 'solutions', 'systems', 'ai', 'group', 'holdings', 'hq']);
/** A company name as words, after folding (step 1 without joining them). */
export function companyWords(name) {
  let s = decodeEnt(String(name ?? '')).normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase()
    .replace(/[™®©℠]|\((?:tm|r|c)\)/g, ' ')
    .replace(/\((?:[swfx]|summer|winter|fall|spring)\s?'?\d{2,4}\)/g, ' ') // YC batch tags like (W24)
    .replace(/&/g, ' and ');
  const w = s.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  // a name that both starts with "the" and ends with a legal form keeps the form: "The Aerospace Corporation" is not
  // "Aerospace" (Honeywell's division, R-4.3-04's own example)
  const the = w.length > 1 && w[0] === 'the'; if (the) w.shift();
  for (let cut = !the; cut && w.length > 1;) {
    cut = false;
    for (const t of LEGAL_TAILS) if (w.length > t.length && t.every((x, i) => w[w.length - t.length + i] === x)) { w.length -= t.length; cut = true; break; }
  }
  return w;
}
let COMPANY_ALIAS = new Map();
/** Proven joins of a name with a descriptor word to the name without it ({ variantKey: baseKey }), from the store. */
export function setCompanyAliases(map) { keyMemo.clear(); COMPANY_ALIAS = new Map(Object.entries(map || {}).filter(([a, b]) => typeof b === 'string' && b && a !== b)); }
export const companyAliases = () => Object.fromEntries(COMPANY_ALIAS);
const keyMemo = new Map(); // name -> its key: a few thousand names, asked for on every screen and with every role
/** The one company key (R-4.3-04). */
export function companyKey(name) {
  const had = keyMemo.get(name); if (had !== undefined) return had;
  const k = companyWords(name).join(''); const key = k ? COMPANY_ALIAS.get(k) || k : String(name ?? '').toLowerCase().trim();
  if (keyMemo.size > 50000) keyMemo.clear(); keyMemo.set(name, key); return key;
}
// (normCo is the name the window and the server used for the block list before; it is the same key now, R-4.3-10)
export const normCo = s => companyKey(s);
/** Is this role blocked: its company, or the employer an agency copy names (R-4.3-10)? `blocked` holds company keys. */
export const blockedBy = (blocked, j) => !!blocked?.size && (blocked.has(companyKey(j.company)) || (!!j.middleman?.employer && blocked.has(companyKey(j.middleman.employer))));
// Staffing agencies / talent marketplaces: no direct line to the hiring team.
export const AGENCY = /\b(raydar|weekday|fuku|clera|jobgether|crossover|turing|toptal|braintrust|andela|cybercoders|robert half|randstad|adecco|insight global|teksystems|kforce|apex systems|jobot|dice|hired|lensa|talentify|recruiting from scratch|launch potato|mercor|outlier|dataannotation|remotehunter|haystack)\b/i;

/** Each check knows which filter key it implements, so facet counts can be computed in one pass. */
function checks(f, ctx) {
  const now = ctx.now || Date.now(); const out = [];
  const add = (key, test) => out.push([key, test]);
  if (f.age && f.age !== 'all') {
    const win = AGE_MS[f.age] ?? Infinity;
    add('age', j => {
      const { t, kind } = freshness(j);
      if (win <= 216e5) return kind === 'exact' && now - t <= win;          // short windows need an exact timestamp
      if (kind === 'unknown') return false;
      return now - t <= win;
    });
  }
  if (f.fields.length) add('fields', j => f.fields.includes(j.field));
  if (f.excludeFields.length) add('fields', j => !f.excludeFields.includes(j.field));
  if (f.specialties.length) add('specialties', j => f.specialties.includes(j.specialty));
  // a role whose level is not stated passes a choice of levels while "include roles that don't say" is on (R-4.1-10);
  // a choice of only Internship, Apprenticeship, Part-time or Contract is about the type, which is always known
  if (f.stages.length) { const asksLevel = f.stages.some(s => LEVEL_STAGES.includes(s)); add('stages', j => stagesOf(j).some(s => f.stages.includes(s)) || (asksLevel && f.stageUnknown && levelUnknown(j))); }
  if (f.expMin !== null || f.expMax !== null) add('exp', j => {
    if (j.yearsMin === null || j.yearsMin === undefined) return f.expUnknown;
    if (f.expMax !== null && j.yearsMin > f.expMax) return false;                  // asks for more than I have
    if (f.expMin !== null && (j.yearsMax ?? j.yearsMin) < f.expMin) return false;  // too junior for what I want
    return true;
  });
  if (f.visa.length) add('visa', j => f.visa.includes(j.visa || 'Not stated'));
  // work mode as stated (R-4.1-14): a role that does not say passes while "include roles that don't say" is on
  const modeSaid = j => (WORK_MODES.includes(j.workMode) ? j.workMode : '');
  if (f.workModes.length) add('workModes', j => (modeSaid(j) ? f.workModes.includes(modeSaid(j)) : f.modeUnknown));
  else if (!f.modeUnknown) add('workModes', j => !!modeSaid(j));
  // every country the location names counts (R-4.1-15), not only the first
  // a role that does not say where it is passes while "include roles that don't say where they are" is on (R-4.6-15)
  const placeSaid = j => (j.countries || []).length > 0 || (!!j.country && j.country !== 'Unknown');
  if (f.countries.length) add('countries', j => placeOptions(j, f.countries).some(c => f.countries.includes(c)) || (!placeSaid(j) && f.placeUnknown));
  else if (!f.placeUnknown) add('countries', placeSaid);
  if (f.degrees.length) add('degrees', j => !j.degrees?.length || j.degrees.some(d => f.degrees.includes(d)));
  if (f.payMin !== null) add('pay', j => !j.pay ? f.payUnknown : (j.pay.max ?? j.pay.min) >= f.payMin);
  if (f.terms.length) add('terms', j => (j.terms || []).some(t => f.terms.includes(t)));
  if (f.fundedOnly) add('fundedOnly', j => !!j.funded);
  if (f.fundStages.length) add('fundStages', j => f.fundStages.includes(fundStageOf(j)));
  if (f.hasContact) add('hasContact', j => !!(j.emails?.length || j.contactCount));
  if (f.hideAgencies) add('hideAgencies', j => !j.middleman && !AGENCY.test(j.company));
  if (!f.showDoubtful) add('doubt', j => !j.doubt);
  add('_closed', j => !j.closedAt); // taken down by the employer: only your pipeline still shows it
  if (f.multiSource) add('sources', j => (j.sources?.length || 1) >= 2);
  if (f.sources.length) add('sources', j => j.sources.some(s => f.sources.includes(s.source)));
  if (f.excludeCompanies.length) { const ex = new Set(f.excludeCompanies.map(normCo)); add('excludeCompanies', j => !blockedBy(ex, j)); }
  if (f.skills.length) {
    const want = f.skills.map(skillKey);
    add('skills', j => { const have = new Set((j.skills || []).map(s => skillKey(skillName(s)))); return f.skillsAll ? want.every(s => have.has(s)) : want.some(s => have.has(s)); });
  }
  // Excluded options. Single-valued facets drop a role that has the value; multi-valued ones (country,
  // degree, term, source) drop it only when every value it has is excluded, since the role is still open to you otherwise.
  { const not = k => new Set(f[k] || []);
    if (f.notSpecialties.length) { const x = not('notSpecialties'); add('specialties', j => !x.has(j.specialty)); }
    if (f.notStages.length) { const x = not('notStages'); add('stages', j => !stagesOf(j).some(s => x.has(s))); }
    if (f.notVisa.length) { const x = not('notVisa'); add('visa', j => !x.has(j.visa || 'Not stated')); }
    if (f.notWorkModes.length) { const x = not('notWorkModes'); add('workModes', j => (modeSaid(j) ? !x.has(modeSaid(j)) : f.modeUnknown)); }
    if (f.notCountries.length) { const x = not('notCountries'); add('countries', j => !placeNames(j).every(c => x.has(c)) && !(PART_OF_WORLD[j.country] && x.has(j.country))); }
    if (f.notDegrees.length) { const x = not('notDegrees'); add('degrees', j => !(j.degrees?.length && j.degrees.every(d => x.has(d)))); }
    if (f.notTerms.length) { const x = not('notTerms'); add('terms', j => !(j.terms?.length && j.terms.every(t => x.has(t)))); }
    if (f.notFundStages.length) { const x = not('notFundStages'); add('fundStages', j => !x.has(fundStageOf(j))); }
    if (f.notSkills.length) { const x = new Set(f.notSkills.map(skillKey)); add('skills', j => !(j.skills || []).some(s => x.has(skillKey(skillName(s))))); }
    if (f.notSources.length) { const x = not('notSources'); add('sources', j => !(j.sources?.length && j.sources.every(s => x.has(s.source)))); } }
  if (f.hideTracked) add('hideTracked', j => !ctx.tracking?.[j.id]);
  if (!f.showHidden) add('_hidden', j => { const t = ctx.tracking?.[j.id]; return !(t?.hidden || t?.status === 'hidden'); });
  if (ctx.blocked?.size) add('_blocked', j => !blockedBy(ctx.blocked, j));
  // (the Jobs list's own experience rule, "hide roles above my experience", is gone: one experience rule, R-4.5-19, in
  // public/outcome.mjs, labels a role in Jobs instead of hiding it)
  if (f.q) {
    const clauses = textClauses(f.q);
    add('q', j => {
      const hay = hayOf(j);
      for (const raw of clauses) {
        if (raw.startsWith('-') && raw.length > 1) { if (has(hay, raw.slice(1).replace(/"/g, ''))) return false; continue; }
        const alts = raw.split('|').map(x => x.replace(/"/g, '')).filter(Boolean);
        if (alts.length && !alts.some(a => has(hay, a))) return false;
      }
      return true;
    });
  }
  // Words to require or rule out are looked for in the whole posting. The server can read every description;
  // the app is handed those answers as ctx.mentions, and falls back to the role's summary for anything newer.
  { const ex = wordsOf(f.excludeQ), inc = wordsOf(f.includeQ); const said = ctx.mentions || mentionsInSummary;
    if (ex.length || inc.length) add('words', j => (!inc.length || inc.some(t => said(j, t))) && !ex.some(t => said(j, t))); }
  return out;
}

/** The test these filters make, to ask about many roles: matcher(f, ctx)(job). */
export function matcher(f, ctx = {}) { const tests = checks(normalizeFilters(f), ctx).map(x => x[1]); return job => { for (const test of tests) if (!test(job)) return false; return true; }; }
export const matches = (job, f, ctx = {}) => matcher(f, ctx)(job);

/**
 * One pass over all jobs: the matching list, plus for each filter key the jobs that would match
 * if that key alone were cleared (what facet counts need).
 */
export function evaluate(jobs, f, ctx = {}) {
  const cs = checks(normalizeFilters(f), ctx);
  const matched = []; const nearMiss = new Map(); // key -> jobs failing only that key
  for (const j of jobs) {
    let failKey = null, fails = 0;
    for (const [key, test] of cs) {
      if (failKey === key) continue;           // same key already failed (e.g. fields include + exclude)
      if (!test(j)) { fails++; if (fails > 1) break; failKey = key; }
    }
    if (!fails) matched.push(j);
    else if (fails === 1) { let a = nearMiss.get(failKey); if (!a) nearMiss.set(failKey, a = []); a.push(j); }
  }
  return { matched, nearMiss };
}

/**
 * Which of the skills a role names are on a profile. Every skill the posting names counts, technical ("Python") and
 * general ("Operations", "Partnerships") alike; a general one is had only when it is on the profile.
 * have and missing hold all of them, technical ones first; general lists the general ones among them; strong, the ones
 * your own work shows (after "Scan my links"). There is no 0 to 100 number (RULES.md D1): a role says "You have h of
 * the n skills it names" (public/outcome.mjs). ratio, h divided by the larger of n and 3, is only a feature for the
 * learned tie-break (public/rank.mjs, R-4.6-12), never shown.
 */
const mineCache = new WeakMap();
const canon = n => skillKey(skillInfo(n).canonical);
// The list asks for every role's fit on every redraw; it only changes with the role or your skills.
const fitMemo = new WeakMap();
export function fit(job, profile = {}) {
  const memo = fitMemo.get(job);
  if (memo && memo.skills === profile.skills && memo.strength === profile.strength && memo.years === profile.yearsExp) return memo.r;
  const r = fitNow(job, profile);
  if (job && typeof job === 'object') fitMemo.set(job, { skills: profile.skills, strength: profile.strength, years: profile.yearsExp, r });
  return r;
}
function fitNow(job, profile = {}) {
  const list = profile.skills || []; let mine = mineCache.get(list);
  if (!mine) { mine = new Set(list.map(canon)); mineCache.set(list, mine); }
  const tech = [], general = [];
  // only skills read as sure count (RULES.md R-4.1-03, R-4.1-04, R-4.1-06): a word that may not mean the skill there,
  // or a board's own tag that names no known or technical skill, is shown but never had or missing
  for (const s of job.skills || []) { const n = skillName(s); if (n && s?.sure !== false) (skillInfo(n).tech ? tech : general).push(n); }
  const has = n => mine.has(canon(n));
  const named = [...tech, ...general];
  const have = named.filter(has), missing = named.filter(n => !has(n)), genHave = general.filter(has);
  // after "Scan my links": the skills your own work shows
  const str = profile.strength && Object.keys(profile.strength).length ? profile.strength : null;
  const strong = str ? have.filter(n => (str[canon(n)] ?? 0) >= 0.75) : [];
  const y = profile.yearsExp, need = job.yearsMin;
  const expGap = typeof y === 'number' && typeof need === 'number' ? Math.max(0, need - y) : 0;
  return { have, missing, general, genHave, expGap, strong, ratio: have.length / Math.max(3, named.length) };
}
