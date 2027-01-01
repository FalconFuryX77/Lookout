// Which roles are worth showing a person (For you) and telling them about (alerts).
//
// Every role gets one outcome for a person, decided by fixed rules only (RULES.md, approved 2026-12-11): Fit, Close
// call (one fact is open, named in plain words) or Set aside (a stated fact rules it out, quoted). Roles the employer
// took down, or that may not be a real opening, are "not open" and counted apart. The rules live in
// public/outcome.mjs, shared with the window and the extension; what a posting states is read once by
// src/posting.mjs. There is no 0 to 100 match number any more (RULES.md D1): a role says "You have h of the n
// skills it names".
//
// Each Lookout profile still has a "fit profile" (How roles are chosen): the person's own limits and switches (years
// of work, how many years above them a role may ask, titles always hidden, I want remote roles, also show roles in
// other countries, show internships anyway, hide unpaid roles) and the kinds of work it orders by. Every field records
// who wrote it (rules, default or you; "ai" on a field an older version's AI wrote); a field you edit stays yours when
// it is rebuilt. The fit profile is built by fixed rules only.
//
// No AI judges roles (RULES.md R-4.7-08): a role the rules cannot settle is a Close call, with its open fact named.
import { FIELDS, matches, placeNames, renamed, AGENCY } from '../public/filters.mjs';
import { outcomeOf, personOf, alertable, RULE_LABEL, skillsOf } from '../public/outcome.mjs';
import { readPosting } from './posting.mjs';
import { kindsOf } from '../public/person.mjs';
import { matchLayer, applyLayer } from '../public/yours.mjs';
import { sha, dayKey } from './ai.mjs';
export { gradYearsOf, workRightOf, readPosting, roleCountries } from './posting.mjs';
export { outcomeOf, personOf } from '../public/outcome.mjs';

export const LEVELS = ['fresher', 'junior', 'mid', 'senior'];
export const KINDS = Object.values(FIELDS).flat();
export const FIELD_NAMES = Object.keys(FIELDS);
export const WORK_MODES = ['Remote', 'Hybrid', 'On-site'];
// The person's limits and switches, with their defaults (RULES.md: years table D24, hidden titles R-4.5-13, D3, D4, D12)
// onlyMine: "Only my kinds" (R-4.6-07, off); followRoles: what "From companies you follow" in For you holds (D16)
export const DEFAULT_LIMITS = { yearsAbove: 0, hideTitles: [], alwaysRemote: true, showAbroad: false, internsAnyway: false, hideUnpaid: false, onlyMine: false, followRoles: 'all' };
export const FIT_FIELDS = ['level', 'yearsHave', 'yearsAbove', 'hideTitles', 'roleKinds', 'avoidKinds', 'fields', 'places', 'alwaysRemote', 'showAbroad', 'internsAnyway', 'hideUnpaid', 'workModes', 'summary', 'onlyMine', 'followRoles'];
const FIT_VERSION = 5; // 2026-12-13: years above yours starts at 0 (a stated requirement above the person's years sets the role aside). 4: // 2026-12-11: kinds, fields and places filled by rules from the profile (build step 14)
const DESC_CHARS = 1200;
/** What each rule set aside, as Settings and For you say it. */
export const RULE_SAID = Object.fromEntries(Object.entries(RULE_LABEL).map(([k, v]) => [k, v.charAt(0).toLowerCase() + v.slice(1)]));

// ---------------------------------------------------------------- what may be sent: never contact details
const EMAIL = /[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,}/gi;
const URL_RE = /\b(?:https?:\/\/|www\.)\S+|\b[\w-]+(?:\.[\w-]+)*\.(?:com|io|dev|app|ai|co|in|org|net|me|xyz|tech|so|sh|page|site|github\.io)\/\S*/gi;
const PHONE = /\+?\d[\d\s().-]{6,}\d/g;
/** Take contact details out of one string: the profile's own email, phone and links, and anything shaped like one. */
export function scrub(text, profile = {}) {
  let s = String(text ?? '');
  for (const v of [profile.email, profile.phone, profile.github, profile.linkedin, profile.portfolio, profile.link, ...(profile.links || []), ...(profile.otherLinks || [])]) if (v && String(v).length > 3) s = s.split(String(v)).join(' ');
  s = s.replace(EMAIL, ' ').replace(URL_RE, ' ');
  // a run of 9+ digits is a phone number; a year range ("2019 - 2023") has 8 and stays
  s = s.replace(PHONE, m => (m.replace(/\D/g, '').length >= 9 ? ' ' : m));
  return s.replace(/[ \t]{2,}/g, ' ').replace(/\s*[|·•]\s*(?=[|·•]|$)/g, '').trim();
}
const list = (v, n, len) => (Array.isArray(v) ? v : []).map(x => scrub(typeof x === 'string' ? x : x?.name || '', {})).map(x => x.slice(0, len)).filter(Boolean).slice(0, n);
/** The profile's facts an AI may see: headline, skills, education, experience, projects, years, degree, graduation. */
export function profileFacts(p = {}) {
  const sc = s => scrub(s, p);
  return {
    headline: sc(p.headline || '').slice(0, 160),
    yearsExp: typeof p.yearsExp === 'number' ? p.yearsExp : null, degree: sc(p.degree || '') || null, gradYear: typeof p.gradYear === 'number' ? p.gradYear : null,
    skills: list(p.skills, 1000, 40), // every skill: a change to any of them builds the fit profile again (no silent cap)
    education: (p.education || []).map(sc).filter(Boolean).slice(0, 20).map(x => x.slice(0, 220)),
    experience: (p.experience || []).map(sc).filter(Boolean).slice(0, 40).map(x => x.slice(0, 220)),
    projects: (p.projects || []).map(sc).filter(Boolean).slice(0, 60).map(x => x.slice(0, 400)),
    // where the person lives and may work: a change rebuilds the fit profile's places (R-4.4-06)
    country: String(p.country || '').slice(0, 60), mayWorkIn: (Array.isArray(p.mayWorkIn) ? p.mayWorkIn : []).map(String).slice(0, 100),
  };
}
// A saved profile is a new object each time it changes, so the hash is kept per object.
const factsMemo = new WeakMap();
export const factsHash = p => { if (p && typeof p === 'object' && factsMemo.has(p)) return factsMemo.get(p); const h = sha(JSON.stringify(profileFacts(p))); if (p && typeof p === 'object') factsMemo.set(p, h); return h; };
export const fitHash = fp => sha(JSON.stringify(FIT_FIELDS.map(k => fp?.[k] ?? null)));

// ---------------------------------------------------------------- the fit profile
const uniq = a => [...new Set(a)];
/** Keep only well-formed values. Returns { value, error }. Used for the AI's answer and for your edits alike. */
export function tidyField(k, v) {
  // a field or kind named the old way ("Software & IT", "Robotics") is read as today's name (RULES.md D5)
  if (['fields', 'roleKinds', 'avoidKinds'].includes(k) && Array.isArray(v)) v = v.map(x => (typeof x === 'string' ? renamed(x.trim()) : x));
  const strs = (n, len) => Array.isArray(v) ? uniq(v.filter(x => typeof x === 'string').map(x => x.trim().slice(0, len)).filter(Boolean)).slice(0, n) : null;
  const of = (allowed, n) => { const a = strs(n, 60); return a && a.every(x => allowed.includes(x)) ? a : null; };
  switch (k) {
    case 'level': return LEVELS.includes(v) ? { value: v } : { error: `level must be one of ${LEVELS.join(', ')}` };
    case 'yearsHave': return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 50 ? { value: Math.round(v * 10) / 10 } : { error: 'Years of experience is a number from 0 to 50.' };
    case 'yearsAbove': return Number.isInteger(v) && v >= 0 && v <= 40 ? { value: v } : { error: 'Years above yours is a whole number from 0 to 40.' };
    case 'hideTitles': { const a = strs(20, 40); return a ? { value: a } : { error: 'hideTitles must be a list of short texts' }; }
    case 'followRoles': return ['all', 'fits'].includes(v) ? { value: v } : { error: 'followRoles is all or fits' };
    case 'alwaysRemote': case 'showAbroad': case 'internsAnyway': case 'hideUnpaid': case 'onlyMine': return typeof v === 'boolean' ? { value: v } : { error: `${k} must be true or false` };
    case 'roleKinds': case 'avoidKinds': { const a = of(KINDS, KINDS.length); return a ? { value: a } : { error: `Kinds of work are taken from: ${KINDS.join(', ')}` }; }
    case 'fields': { const a = of(FIELD_NAMES, 6); return a ? { value: a } : { error: `fields must be a list taken from: ${FIELD_NAMES.join(', ')}` }; }
    case 'workModes': { const a = of(WORK_MODES, 3); return a ? { value: a } : { error: `workModes must be a list taken from: ${WORK_MODES.join(', ')}` }; }
    case 'places': { const a = strs(12, 60); return a ? { value: a } : { error: `${k} must be a list of short texts` }; }
    case 'summary': return typeof v === 'string' && v.trim() ? { value: v.trim().slice(0, 500) } : { error: 'summary must be a short text' };
    default: return { error: `unknown field ${k}` };
  }
}

/**
 * A fit profile from fixed rules alone (RULES.md R-4.4-07, R-4.4-08): the level as a label (no rule reads it), years
 * of work, the kinds of work the profile shows (public/person.mjs kindsOf, each with its evidence in `why`), their
 * fields, and places (the country lived in and the countries the person may also work in). Never inferred: work modes,
 * kinds to avoid, wishes of any kind (R-4.4-09).
 */
export function rulesFit(p = {}, now = Date.now()) {
  const P = personOf(p, null, now); const y = P.years;
  // fresher under 1 year, or a student under 2; junior under 2, or a student with 2 or more; mid under 5; never senior while studying
  const level = y === null ? 'junior' : P.student ? (y < 2 ? 'fresher' : 'junior') : y < 1 ? 'fresher' : y < 2 ? 'junior' : y < 5 ? 'mid' : 'senior';
  const K = kindsOf(p, now);
  const what = [y === null ? 'no years of work stated' : `${y} year${y === 1 ? '' : 's'} of work`, p.degree ? `${p.degree} degree` : '', p.gradYear ? `${P.student ? 'graduating' : 'graduated'} ${p.gradYear}` : ''].filter(Boolean).join(', ');
  const said = [`Chosen from your profile: ${level} (${what})`,
    K.kinds.length ? K.kinds.join(', ') : 'Lookout could not tell what kind of work you do: add your kinds of work from the list',
    K.fields.length ? K.fields.join(', ') : '',
    P.country ? `living in ${P.country}${P.mayWork.length ? `, may also work in ${P.mayWork.join(', ')}` : ''}` : 'no country yet'].filter(Boolean).join('; ');
  const interns = P.student ? ' Internships are shown, because you are a student.' : y !== null && y < 2 ? ' Internships are shown, because you have under 2 years of work.' : '';
  return { level, yearsHave: y ?? 0, ...structuredClone(DEFAULT_LIMITS), roleKinds: K.kinds, avoidKinds: [], fields: K.fields, places: P.work, workModes: [],
    summary: `${said}.${interns} Lookout did not guess your work mode or anything you want. Change anything here.`.slice(0, 500), why: K.why, fieldWhy: K.fieldWhy };
}

/** Combine a new build with what was there: fields you edited stay yours unless `full`. The limits are 'default'. */
function merge(built, by, prev, full) {
  const out = { source: {}, v: FIT_VERSION };
  for (const k of FIT_FIELDS) {
    if (!full && prev?.source?.[k] === 'you') { out[k] = prev[k]; out.source[k] = 'you'; }
    else { out[k] = built[k]; out.source[k] = k in DEFAULT_LIMITS ? 'default' : k === 'avoidKinds' ? 'rules' : by; }
  }
  out.auto = Object.fromEntries(FIT_FIELDS.map(k => [k, built[k]])); out.autoBy = by;
  return out;
}
/**
 * A fit profile saved before the approved rule book (or by Lookout 2.5, with a ceiling, maxYears) in today's shape, in
 * place. What it does to a person's saved values:
 *   - "Years above mine": a value you set is kept, with its meaning (set aside beyond it); the default moves from 3 to 2.
 *   - "Always hide these titles": the old default list (Director, VP, Head of, Principal) is emptied, because those
 *     titles are now read by the seniority table; a list you edited is kept.
 *   - Senior titles and Internships (Hide / Let AI decide / Show), must-haves and deal-breakers are dropped (D19).
 *   - Kinds an AI marked to avoid are dropped (a kind hides roles only when you removed it); kinds you removed stay.
 *   - The new switches start off: also show roles in other countries, show internships anyway, hide unpaid roles.
 * Every other edit of yours is kept. Returns true when something changed.
 */
export function migrateFit(fp, profile = {}) {
  if (!fp || typeof fp !== 'object' || fp.v === FIT_VERSION) return false;
  fp.source ||= {};
  // Version 5: the default for years above yours is 0. A number the person set themselves stays.
  const zeroAbove = () => { if (fp.source.yearsAbove !== 'you') { fp.yearsAbove = DEFAULT_LIMITS.yearsAbove; fp.source.yearsAbove = 'default'; if (fp.auto) fp.auto.yearsAbove = DEFAULT_LIMITS.yearsAbove; } };
  if (fp.v === 4) { zeroAbove(); fp.v = FIT_VERSION; fp.hash = fitHash(fp); return true; }
  // Version 4 (build step 14): kinds, fields and places are filled by rules. The fit profile is built again once, on
  // load (builtFrom is cleared), and every value the person edited or removed stays theirs (merge keeps source 'you').
  fp.builtFrom = '';
  if (fp.v === 3) {
    for (const [k, v] of Object.entries(DEFAULT_LIMITS)) if (!(k in fp)) { fp[k] = structuredClone(v); fp.source[k] = 'default'; if (fp.auto) fp.auto[k] = structuredClone(v); }
    zeroAbove(); fp.v = FIT_VERSION; fp.hash = fitHash(fp); return true;
  }
  const have = typeof fp.yearsHave === 'number' ? fp.yearsHave : typeof profile.yearsExp === 'number' ? profile.yearsExp : 0;
  if (!('yearsHave' in fp)) { fp.yearsHave = have; fp.source.yearsHave ||= fp.builtWith === 'rules' ? 'rules' : 'ai'; }
  if ('maxYears' in fp && !('yearsAbove' in fp) && fp.source.maxYears === 'you') { fp.yearsAbove = fp.maxYears === null || fp.maxYears === undefined ? 40 : Math.max(0, Math.min(40, Math.round(fp.maxYears - Math.floor(have)))); fp.source.yearsAbove = 'you'; }
  if (fp.source.yearsAbove !== 'you') { fp.yearsAbove = DEFAULT_LIMITS.yearsAbove; fp.source.yearsAbove = 'default'; }
  if (fp.source.hideTitles !== 'you') { fp.hideTitles = []; fp.source.hideTitles = 'default'; }
  if (fp.source.avoidKinds !== 'you') { fp.avoidKinds = []; fp.source.avoidKinds = 'rules'; }
  for (const k of ['seniorTitles', 'internships', 'mustHaves', 'dealBreakers', 'maxYears']) { delete fp[k]; delete fp.source[k]; if (fp.auto) delete fp.auto[k]; }
  for (const [k, v] of Object.entries(DEFAULT_LIMITS)) if (!(k in fp)) { fp[k] = structuredClone(v); fp.source[k] = 'default'; }
  for (const k of FIT_FIELDS) if (!(k in fp)) fp[k] = k === 'summary' ? 'Moved from an older fit profile.' : k === 'level' ? 'fresher' : [];
  if (fp.auto) { fp.auto = { ...Object.fromEntries(FIT_FIELDS.map(k => [k, fp[k]])), ...Object.fromEntries(Object.entries(fp.auto).filter(([k]) => FIT_FIELDS.includes(k))) }; for (const [k, v] of Object.entries(DEFAULT_LIMITS)) fp.auto[k] = structuredClone(v); fp.auto.avoidKinds = []; }
  fp.v = FIT_VERSION; fp.hash = fitHash(fp);
  return true;
}

/** Build a profile's fit profile by fixed rules (fields you edited stay yours unless `full`). Never throws. */
export function buildFit({ profile, prev = null, full = false, now = Date.now() }) {
  const built = rulesFit(profile, now);
  const out = merge(built, 'rules', prev, full);
  // a kind you put in "Not for me" is never one of your kinds again; kinds the profile now shows that your own edited
  // list lacks are offered ("Your new résumé also suggests: …"), never added silently (R-4.4-07)
  const removed = out.source.avoidKinds === 'you' ? out.avoidKinds : [];
  if (out.source.roleKinds !== 'you') out.roleKinds = out.roleKinds.filter(k => !removed.includes(k));
  const suggest = out.source.roleKinds === 'you' ? built.roleKinds.filter(k => !out.roleKinds.includes(k) && !removed.includes(k)) : [];
  Object.assign(out, { why: built.why, fieldWhy: built.fieldWhy, suggest, builtAt: new Date(now).toISOString(), builtFrom: factsHash(profile), builtWith: 'rules', note: '' });
  out.hash = fitHash(out);
  return out;
}
/** Your edits: each named field is checked and becomes yours. `reset` gives fields back to the last build. */
export function editFit(prev, { set = {}, reset = [] } = {}) {
  const out = structuredClone(prev); const errors = [];
  for (const [k, v] of Object.entries(set || {})) { if (!FIT_FIELDS.includes(k)) { errors.push(`unknown field ${k}`); continue; } const t = tidyField(k, v); if (t.error) errors.push(t.error); else { out[k] = t.value; out.source[k] = 'you'; } }
  for (const k of Array.isArray(reset) ? reset : []) if (FIT_FIELDS.includes(k) && out.auto) { out[k] = out.auto[k]; out.source[k] = k in DEFAULT_LIMITS ? 'default' : out.autoBy || 'rules'; }
  if (Array.isArray(out.suggest)) out.suggest = out.suggest.filter(k => !(out.roleKinds || []).includes(k) && !(out.avoidKinds || []).includes(k));
  out.hash = fitHash(out); out.editedAt = new Date().toISOString();
  return { fit: out, errors };
}

// ---------------------------------------------------------------- one outcome per role
/** The outcome of a role for a person's profile and fit profile (public/outcome.mjs), with the posting's facts read once. */
export const judge = (job, profile, fp, now = Date.now()) => outcomeOf(job, readPosting(job), personOf(profile, fp, now));

// ---------------------------------------------------------------- what of a role an AI may be shown
// How AI is used is being redesigned: a periodic batch review that suggests changes to the rules, never a verdict
// on one role. That review attaches here, reading roles through roleFacts; nothing calls it yet.
/** The facts of a role that may be sent: title, company, place, work mode, experience asked, skills and the opening of the posting. */
export function roleFacts(job) {
  const exp = typeof job.yearsMin === 'number' ? (typeof job.yearsMax === 'number' && job.yearsMax !== job.yearsMin ? `${job.yearsMin}-${job.yearsMax} years` : `${job.yearsMin}+ years`) : 'not stated';
  return {
    title: String(job.title || '').slice(0, 200), company: String(job.company || '').slice(0, 120),
    place: String(job.location || (job.country && job.country !== 'Unknown' ? job.country : '') || 'not stated').slice(0, 160),
    workMode: job.workMode && job.workMode !== 'Not stated' ? job.workMode : 'not stated', experience: exp,
    skills: (job.skills || []).map(x => (typeof x === 'string' ? x : x?.name)).filter(Boolean).slice(0, 25),
    description: scrub(String(job.description || '').replace(/\s+/g, ' '), {}).slice(0, DESC_CHARS),
  };
}

// ---------------------------------------------------------------- the engine
export class FitEngine {
  /**
   * state: the saved state (fitCounts lives there). profiles(): every Lookout profile as { id, label, profile, own,
   * entry } where entry is its S.profiles item (the fit profile is kept on it).
   */
  constructor({ state, profiles, onChange = () => { }, now = Date.now, layerCtx = () => ({}) }) {
    Object.assign(this, { S: state, profiles, onChange, now, layerCtx });
    state.fitCounts ||= {};
    this.people = new WeakMap();
  }
  /** The profile's fit profile, rebuilt by rules at once when its facts changed. */
  ensureFit(p) {
    const e = p.entry; const from = factsHash(p.profile || {});
    if (migrateFit(e.fit, p.profile || {})) this.onChange();
    if (!e.fit || e.fit.builtFrom !== from) { e.fit = buildFit({ profile: p.profile || {}, prev: e.fit, now: this.now() }); this.onChange(); }
    return e.fit;
  }
  /** The person's facts for this profile, worked out once per profile and fit profile (For you asks for every role). */
  personFor(p) {
    const fp = this.ensureFit(p); const prof = p.profile || {};
    const day = dayKey(this.now()); const hit = this.people.get(prof); const yours = p.entry?.yours || null;
    if (hit && hit.fp === fp && hit.day === day && hit.country === prof.country && hit.yours === yours) return hit.P;
    const P = personOf(prof, fp, this.now(), yours); this.people.set(prof, { fp, day, country: prof.country, yours, P }); return P;
  }
  /** Lookout's own outcome, before your keywords and rules. */
  judgeBase(p, job) { return outcomeOf(job, job.pf || readPosting(job), this.personFor(p)); }
  /** The keywords and rules a role matches for this profile (public/yours.mjs), or null. */
  hitsFor(p, job, base = this.judgeBase(p, job), P = this.personFor(p), ctx = () => this.layerCtx(p)) {
    const y = P.yours; if (!y.also.length && !y.never.length && !y.rules.length) return null;
    // kept a minute per role (For you asks for every role on each request): a change of keywords or rules, of the
    // person, or of Lookout's own outcome works it out again at once
    const memo = (this.hitMemo ||= new WeakMap()); const sig = `${p.id}|${base.o}|${base.rule || ''}|${(base.rules || []).join()}|${base.skills?.h}|${base.skills?.n}`; const now = this.now();
    const m = memo.get(job); if (m && m.y === y && m.sig === sig && now - m.at < 60e3) return m.h;
    const h = matchLayer(job, job.pf || readPosting(job), base, P, typeof ctx === 'function' ? ctx() : ctx); memo.set(job, { y, sig, at: now, h }); return h;
  }
  /** Build the fit profile again by rules (keeping your edits unless full). Returns the record. */
  rebuild(pid, { full = false } = {}) {
    const p = this.profiles().find(x => x.id === pid); if (!p) throw new Error('No such profile.');
    p.entry.fit = buildFit({ profile: p.profile || {}, prev: p.entry.fit, full, now: this.now() }); this.onChange();
    return p.entry.fit;
  }
  /** The outcome of one role for one profile, now (public/outcome.mjs). For many roles in a row, give the person's facts (personFor) once. */
  judgeNow(p, job, P = this.personFor(p)) {
    const base = outcomeOf(job, job.pf || readPosting(job), P);
    const hits = this.hitsFor(p, job, base, P); return hits ? applyLayer(base, hits, P) : base;
  }
  count(pid, fn) { const d = dayKey(this.now()); const day = (this.S.fitCounts[d] ||= {}); fn(day[pid] ||= { seen: 0, passed: 0, rules: {}, alerts: 0 }); const days = Object.keys(this.S.fitCounts).sort(); for (const k of days.slice(0, Math.max(0, days.length - 30))) delete this.S.fitCounts[k]; this.onChange(); }
  /** New roles: count, per profile, what each rule set aside as they arrived. Never throws. */
  async run(jobs) {
    for (const p of this.profiles()) {
      for (const j of jobs) {
        const r = this.judgeNow(p, j);
        this.count(p.id, c => { c.seen++; if (r.o === 'aside' || r.o === 'closed') c.rules[r.rule] = (c.rules[r.rule] || 0) + 1; else c.passed++; });
      }
    }
  }
}

// ---------------------------------------------------------------- alerts
/** A copy that a recruiter or job site re-posted (R-4.3-08): never pushes; the employer's own posting is the one that can. */
export const agencyCopy = job => !!job.middleman || AGENCY.test(job.company || '');
/** Why a Fit alerts, as facts (R-4.8-09): "Fits your profile by Lookout's rules: an internship in Backend work." */
export function fitWhy(job) {
  const what = job.type === 'Internship' || job.level === 'Intern' ? 'an internship' : job.type === 'Apprenticeship' ? 'an apprenticeship' : job.level === 'Entry' ? 'an entry-level role' : 'a role';
  const kind = job.specialty && job.specialty !== 'Other' ? ` in ${job.specialty} work` : '';
  return `${job.funded ? 'Just funded. ' : ''}Fits your profile by Lookout's rules: ${what}${kind}.`;
}
/**
 * Which roles set off an alert, per profile (R-4.8-01). Pure: the caller paces and sends. `outcomeFor(scope, job)` gives
 * the role's outcome for that scope's profile (your keywords and rules on top), `personFor(scope)` its person.
 * Three ways in, merged per role: (1) Lookout's own: a Fit by the rules, in a place the person may work, computing work
 * (no country on the profile: none, R-4.8-05); (2) "alert me" by one of your rules; (3) a saved view whose bell is on,
 * by the view's own filters, still obeying every set-aside rule (a view that names a country shows that place's roles,
 * D3). Never: a Close call, a role set aside or not open, "never alert" by your rule, an agency or job-site copy, a
 * blocked company (or an agency copy naming one), a role the person hid, saved or applied to, a role not surely
 * computing work (unless an "Also look for" keyword found it).
 * Each set: { pid, name, channel, loud, own, open, fit, view, why, skills, check }.
 */
export function decideAlerts({ jobs, scopes, outcomeFor, personFor }) {
  const items = [];
  for (const v of jobs) {
    if (agencyCopy(v) || v.closedAt) continue;
    const sets = [];
    for (const sc of scopes) {
      const label = n => (sc.label ? `${n} (${sc.label})` : n);
      if (sc.ctx?.tracking?.[v.id]) continue;                // already hidden, saved or applied to
      if (!matches(v, {}, sc.ctx)) continue;                 // blocked company, hidden, doubtful, closed
      const r = outcomeFor(sc, v);
      if (r.o === 'closed' || r.alert?.never) continue;      // "never alert" by your rule holds for every kind of alert
      // your keywords' and rules' reasons come first in the alert's words (RULES.md 4.9)
      const mine = (r.lines || []).join(' '); const loud = r.alert?.loud || '';
      const base = { pid: sc.id, own: sc.own, open: sc.open, skills: r.skills?.line || '', check: (r.cautions || [])[0] || '' };
      const computing = v.cs === true || !!r.kwAlso?.length || !!r.byRule;
      if (alertable(v, r, personFor(sc))) {
        const fit = r.o === 'fit';
        sets.push({ ...base, name: label(loud ? `Your rule “${r.alert.rule}”` : r.kwAlso?.length ? 'Your keywords' : 'Fits your profile'), channel: '', loud, fit, why: [mine, fit && !loud ? fitWhy(v) : ''].filter(Boolean).join(' ') });
      }
      if (r.o === 'close' || !computing) continue;           // a bell never pushes a Close call, or a role not surely computing work
      for (const fs of (sc.filterSets || []).filter(f => f.alert)) {
        if (!matches(v, fs.filters, sc.ctx)) continue;
        const named = (fs.filters?.countries || []).some(c => c === v.country || placeNames(v).includes(c));
        if (r.o === 'aside' && !(named && (r.rules || [r.rule]).every(x => x === 'place'))) continue;
        sets.push({ ...base, name: label(fs.name), channel: fs.channel || '', loud: loud || fs.loud || '', fit: r.o === 'fit', view: fs.name, why: [mine, r.o === 'fit' && !loud ? fitWhy(v) : ''].filter(Boolean).join(' ') });
      }
    }
    if (sets.length) items.push({ job: v, sets });
  }
  return items;
}

export { skillsOf };
