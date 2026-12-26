// One outcome per role for one person: Fit, Close call or Set aside (roles taken down, or that may not be a real
// opening, are "not open" and counted apart). The rules of RULES.md, sections 4.5 and 4.6, in one place, shared by the
// server (For you, alerts, the agent's tools), the window (Jobs, the role window, the briefing) and the extension, so
// they cannot disagree. It reads only two things: the posting's facts (src/posting.mjs readPosting, sent with every
// role as `pf`) and the person's facts (personOf below). No AI, and no number: the skills are said as "h of n".
import { fit as skillFit, effectiveTime, AGENCY, COMPUTING_KINDS } from './filters.mjs';
import { countryName, mayWorkIn, theCountry, REGIONS } from './countries.mjs';
import { baseNumbers, applyLayer } from './yours.mjs';
import { titleSigns } from './languages.mjs';

export const OUTCOME_WORD = { fit: 'Fits', close: 'Close call', aside: 'Set aside', closed: 'Not open' };
// The rules that set a role aside, in the order they run (RULES.md 3.4), each with the line Settings and For you show
export const RULES = [
  ['place', 'In countries where you may not work'],
  ['gradyear', 'Asked for people graduating in other years than yours'],
  ['workright', 'Needed the right to work in a country where you may not work'],
  ['citizen', 'Needed a citizenship or a security clearance your profile does not name'],
  ['degree', 'Required a higher degree than yours'],
  ['language', 'Asked for a language your profile does not list'],
  ['grades', 'Asked for a higher grade than the one on your profile'],
  ['programme', 'Programmes for a group you are not in'],
  ['years', 'Asked for more years of work than the limit you set'],
  ['senior', 'Senior titles that state no years, above your experience'],
  ['overqualified', 'Internships or entry-level roles, below your experience'],
  ['title', 'Had a title you always hide'],
  ['enrolled', 'Internships that ask you to still be studying'],
  ['kind', 'Kinds of work you removed'],
  ['mykinds', 'Other kinds of computing work, with “Only my kinds” on'],
  ['notcs', 'Roles you marked as not computing work'],
  ['skills', 'Named three or more skills it requires, none of them on your profile'],
  ['unpaid', 'Unpaid roles, which you hide'],
];
export const NOT_OPEN = [['closed', 'Taken down by the employer'], ['doubt', 'May not be a real opening']];
export const RULE_LABEL = Object.fromEntries([...RULES, ...NOT_OPEN, ['keyword', 'Set aside by your keywords'], ['yours', 'Set aside by your rules']]);
// Human languages a person may list and a posting may ask for (R-4.5-14)
export const LANGUAGES = ['English', 'German', 'French', 'Spanish', 'Portuguese', 'Italian', 'Dutch', 'Japanese', 'Mandarin', 'Cantonese', 'Korean', 'Arabic', 'Hindi', 'Polish', 'Swedish', 'Turkish', 'Russian', 'Hebrew', 'Vietnamese', 'Thai', 'Indonesian', 'Danish', 'Norwegian', 'Finnish', 'Czech', 'Slovak', 'Lithuanian', 'Latvian', 'Greek', 'Romanian', 'Hungarian', 'Ukrainian', 'Tamil', 'Telugu', 'Bengali', 'Marathi', 'Kannada', 'Malayalam', 'Urdu', 'Tagalog', 'Malay'];
export const languageName = l => { const s = String(l || '').trim().toLowerCase(); if (s === 'chinese') return 'Mandarin'; if (s === 'bahasa') return 'Indonesian'; return LANGUAGES.find(x => x.toLowerCase() === s) || ''; };
export const DEGREE_RANK = { school: 0, diploma: 1, bachelor: 2, "bachelor's": 2, master: 3, "master's": 3, phd: 4 };
const DEGREE_NAME = { 2: "a bachelor's degree", 3: "a master's degree", 4: 'a PhD' };
const uniq = a => [...new Set(a)];
const num = v => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
const list = a => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
const orList = a => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} or ${a[a.length - 1]}`);
const yrs = n => `${n} year${n === 1 ? '' : 's'}`;
const quote = q => (q ? `: “${q}”` : '');

/** A student: graduating after this year, or this year until the end of July (R-4.4-05). */
export function isStudent(gradYear, now = Date.now()) {
  const g = num(gradYear); if (g === null) return false;
  const d = new Date(now); const y = d.getFullYear();
  return g > y || (g === y && d.getMonth() <= 6);
}
// A grade on the profile (R-4.5-15): from its structured education entries where it has them, else from its education
// lines, the first one about a degree (a school line, "Class XII, CBSE, 92%", is never read), as written: "7.2/10",
// "CGPA 8.1", "GPA 3.4", "78%". Nothing is converted between scales.
const SCHOOL_LINE = /\b(?:class\s+(?:x|xii|10|12)(?:th)?|1[02]th|higher\s+secondary|senior\s+secondary|secondary\s+school|high\s+school|cbse|icse|isc|cisce|hsc|ssc|sslc|igcse|gcses?|a[- ]levels?|intermediate|matriculation)\b/i;
function gradeIn(line) {
  let m = line.match(/(?<![\d.])(\d(?:\.\d{1,2})?)\s*\/\s*(10|4|5)(?:\.0+)?(?![\d.])/); if (m && Number(m[1]) <= Number(m[2])) return { v: Number(m[1]), s: Number(m[2]) };
  m = line.match(/\b(?:c\.?g\.?p\.?a\.?|gpa|cpi)\b\s*[:\-]?\s*(\d(?:\.\d{1,2})?)(?![\d.])/i); if (m) { const v = Number(m[1]); return { v, s: v <= 4 ? 4 : 10 }; }
  m = line.match(/(?<![\d.])(\d{2}(?:\.\d{1,2})?)\s*%/); if (m) return { v: Number(m[1]), s: 100 };
  return null;
}
// the levels of public/person.mjs's education entries (not imported: person.mjs imports this file)
const ENTRY_RANK = { PhD: 5, Master: 4, Bachelor: 3, Diploma: 2, School: 1, '': 0 };
const SCHOOL_LEAVING = /\b(?:school|vidyalaya|vidya mandir|high|secondary|junior college|gymnasium|lyc[ée]e|kendriya)\b/i;
export function gradeOfProfile(p = {}) {
  // the profile's structured education entries (public/person.mjs entriesFor), where it has them: the grade of the
  // highest degree that states one, the later of ties; a school-leaving entry (level School) is never read
  const ents = (Array.isArray(p.entries?.education) ? p.entries.education : []).filter(e => e && typeof e === 'object' && e.level !== 'School');
  if (ents.length) {
    const ranked = [...ents].sort((a, b) => (ENTRY_RANK[b.level || ''] ?? 0) - (ENTRY_RANK[a.level || ''] ?? 0) || (b.end || 0) - (a.end || 0));
    for (const e of ranked) {
      // an entry with no level named after a school (person.mjs's school-leaving test) is not a degree either
      const line = String(e.grade || e.line || ''); if (!line || (!e.level && (SCHOOL_LINE.test(String(e.line || '')) || SCHOOL_LEAVING.test(`${e.school || ''} ${e.degree || ''}`)))) continue;
      const g = gradeIn(line); if (g) return g;
    }
    return null;
  }
  for (const e of Array.isArray(p.education) ? p.education : []) {
    const line = typeof e === 'string' ? e : [e?.degree, e?.school, e?.grade].filter(Boolean).join(', ');
    if (!line || SCHOOL_LINE.test(line)) continue;
    const g = gradeIn(line); if (g) return g;
  }
  return null;
}
const gradeSaid = g => (g.s === 100 ? `${g.v}%` : `a ${g.s === 4 ? 'GPA' : 'CGPA'} of ${g.v} out of ${g.s}`);
const gradeWant = g => (g.s === 100 ? `at least ${g.v}%` : `a ${g.s === 4 ? 'GPA' : 'CGPA'} of at least ${g.v} out of ${g.s}`);
const countries = v => uniq((Array.isArray(v) ? v : String(v || '').split(/[,;\n]/)).map(countryName).filter(Boolean));
/**
 * The facts the rules read about a person: from the profile, and from the fit profile ("How roles are chosen": the
 * person's limits and switches). Nothing here is guessed; a fact the profile does not give is empty, and the rule
 * that needs it does not run (R-4.5-21).
 */
export function personOf(profile = {}, fp = null, now = Date.now(), yours = null) {
  const f = fp || {}; const p = profile || {}; const y = yours || {};
  const student = isStudent(p.gradYear, now);
  // years of paid work: the person's own number in How roles are chosen, else the profile's; with neither, someone
  // starting out (a student, or a profile with no jobs listed) counts as 0, and anyone else is not known
  const years = f.source?.yearsHave === 'you' && typeof f.yearsHave === 'number' ? f.yearsHave
    : typeof p.yearsExp === 'number' ? p.yearsExp : (student || !(p.experience || []).length) ? 0 : null;
  const country = countryName(p.country);
  const mayWork = countries(p.mayWorkIn).filter(c => c !== country);
  const langs = uniq((Array.isArray(p.languages) ? p.languages : String(p.languages || '').split(/[,;\n]/)).map(languageName).filter(Boolean));
  return {
    country, mayWork, work: country ? [country, ...mayWork] : [], citizenship: countries(p.citizenship),
    languages: langs.length ? langs : ['English'], langAssumed: !langs.length,
    years, student, gradYear: num(p.gradYear), degree: p.degree || '', degreeRank: DEGREE_RANK[String(p.degree || '').toLowerCase()] ?? null,
    grade: gradeOfProfile(p), // the grade on the profile's degree line (R-4.5-15), or null
    skills: p.skills || [], strength: p.strength || {},
    kinds: Array.isArray(f.roleKinds) ? f.roleKinds : [],
    // a kind hides roles only when the person removed it (never one an AI or a rule guessed)
    removedKinds: f.source?.avoidKinds === 'you' && Array.isArray(f.avoidKinds) ? f.avoidKinds : [],
    yearsAbove: Number.isInteger(f.yearsAbove) ? f.yearsAbove : 0,
    hideTitles: Array.isArray(f.hideTitles) ? f.hideTitles : [],
    onlyMine: f.onlyMine === true, // "Only my kinds" (R-4.6-07): other kinds of computing work are set aside
    wantRemote: f.alwaysRemote !== false, abroad: f.showAbroad === true, internsAnyway: f.internsAnyway === true, hideUnpaid: f.hideUnpaid === true,
    // roles the person marked "Not computing work" (R-4.2-14, D10): set aside for them, each can be undone in Settings
    notCs: (Array.isArray(p.notComputing) ? p.notComputing : []).map(x => x?.id).filter(Boolean),
    // Lookout's own rules the person switched off, and the numbers they use (Settings, Lookout's rules; RULES.md 4.9)
    off: Object.keys(y.base?.off || {}).filter(k => SWITCHABLE.has(k)), num: baseNumbers(y.base?.n),
    // your keywords and your rules (public/yours.mjs), applied after Lookout's own rules
    yours: { also: y.also || [], never: y.never || [], rules: y.rules || [] },
  };
}
/** Lookout's own rules as Settings lists them: the set-aside rules, the computing check, and the two that never switch off. */
export const BASE_RULES = [
  ...RULES.map(([id, label]) => ({ id, label })),
  { id: 'computing', label: 'Not sure it is computing work: a close call' },
  { id: 'start', label: 'Asks to start now while you are studying: a close call' },
];
export const SWITCHABLE = new Set(BASE_RULES.map(r => r.id));
// which rule a close call's open fact belongs to, so switching a rule off removes its close calls too
const FACT_RULE = { place: 'place', remote: 'place', workright: 'workright', citizen: 'citizen', degree: 'degree', language: 'language', term: 'enrolled', years: 'years', level: 'senior', computing: 'computing', gradyear: 'gradyear', grades: 'grades', start: 'start', programme: 'programme' };

// ---------------------------------------------------------------- the skills sentence (R-4.6-01 to R-4.6-04)
/**
 * { state, h, n, have, missing, nice, strong, line }. state: 'unknown' (under 300 characters of the posting's text),
 * 'noskills' (nothing on the profile to compare), 'few' (it names under three), 'known'. Nice-to-have skills are
 * counted and marked (RULES.md D2).
 */
export function skillsOf(job, pf = {}, person = {}) {
  const ft = skillFit(job, { skills: person.skills || [], strength: person.strength, yearsExp: person.years });
  const nice = new Set(pf.nice || []); const mark = n => (nice.has(n) ? `${n} (nice to have)` : n);
  const h = ft.have.length, n = h + ft.missing.length;
  const base = { h, n, have: ft.have, missing: ft.missing, nice: [...nice].filter(x => ft.have.includes(x) || ft.missing.includes(x)), strong: ft.strong || [], required: n - [...nice].filter(x => ft.have.includes(x) || ft.missing.includes(x)).length };
  if (!pf.rd) return { ...base, state: 'unknown', line: 'Skills not known: the posting’s text was not available.' };
  if (!(person.skills || []).length) return { ...base, state: 'noskills', line: 'Add your skills to see how they line up.' };
  const miss = ft.missing.length ? ` Not on your profile: ${ft.missing.map(mark).join(', ')}.` : '';
  if (n < 3) return { ...base, state: 'few', line: n ? `Names few skills: ${h} of ${n}.${miss}` : 'Names no skills.' };
  return { ...base, state: 'known', line: `You have ${h} of the ${n} skills it names.${miss}` };
}

// ---------------------------------------------------------------- level words in a title (R-4.5-11, R-4.1-10)
const TOP = /\b(?:chief(?!\s+of\s+staff)|cto|ceo|cio|cfo|coo|cpo|ciso|vp|svp|evp|vice[- ]president|director|head\s+of|distinguished|principal|managing\s+partner|general\s+partner)\b|^\s*head\s*[,:-]/i;
const SENIOR = /\b(?:senior|sr\.?|lead|staff|architect|engineering\s+manager|manager,?\s+(?:of\s+)?engineering|iv|avp|associate\s+director|chief\s+of\s+staff)\b|\b(?:engineer|developer|analyst|scientist|designer|specialist)\s+(?:3|4|5)\b/i;
// not level words: "Member of Technical Staff", "Staff Accountant", "Lead Generation", "Lead Associate", "Associate Architect"
const NOT_LEVEL = /\bmember\s+of\s+(?:the\s+)?technical\s+staff\b|\btechnical\s+staff\b|\bstaff\s+(?:accountant|nurse|writer|assistant|auditor|attorney|member|pharmacist|physician)\b|\blead\s+gen(?:eration)?\b|\blead\s+associate\b|\bassociate\s+architect\b/gi;
const JUNIOR = /\b(?:new\s+grad\w*|graduate|entry[- ]level|(?<!re-)entry|junior|jr\.?|early[- ]career|fresher|intern(?:s|ships?)?|apprentice\w*|trainee|campus|working\s+student|co-?op|werkstudent|praktik\w*|stagiaire|estagi\w*)\b|\bmax(?:imum)?\.?\s*\d+\s*(?:years?|yrs?)\b/i;
const ENTRY_TITLE = /\b(?:new\s+grad\w*|graduate|entry[- ]level|(?<!re-)entry|junior|jr\.?|early[- ]career|fresher|campus)\b/i;
const TRAINEE = /\b(?:apprentice\w*|trainee)\b/i;
const hintJunior = h => /\b(?:intern|student|entry|junior|graduate|trainee|no experience)\b/i.test(String(h || ''));
/** What a title says about level: { top, senior, junior, word } (stated words only; the stored level is never used alone). */
export function titleLevel(job) {
  const own = titleSigns(job.title); // the level words of the other languages (R-4.1-25), shown as the title has them
  const t = (own?.text ?? String(job.title || '')).replace(NOT_LEVEL, ' ');
  const top = TOP.exec(t)?.[0], sen = top ? '' : SENIOR.exec(t)?.[0];
  const junior = JUNIOR.test(t) || job.type === 'Internship' || job.type === 'Apprenticeship' || hintJunior(job.levelHint);
  return { top: !!top, senior: !!sen, junior, word: own?.said.get((top || sen || '').trim()) || (top || sen || '').trim(), founding: /\bfounding\b/i.test(t) };
}
const isIntern = job => job.type === 'Internship' || job.level === 'Intern' || job.type === 'Apprenticeship' || TRAINEE.test(job.title || '');
const esc = t => String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const titleHas = (title, word) => new RegExp(`(^|[^a-z0-9])${esc(String(word).toLowerCase())}($|[^a-z0-9])`).test(String(title || '').toLowerCase());

// ---------------------------------------------------------------- the outcome
/**
 * The outcome of one role for one person: { o, rule, why, also, open, cautions, outside, placeIn, abroadShown, mine,
 * skills, unpaid, need }. o: 'fit' | 'close' | 'aside' | 'closed'. rule/why: the first set-aside reason (RULES.md 3.4);
 * also: the others. open: the facts that make a Close call ({ f, line, unsure }); two or more is "Not settled".
 * need: profile facts a rule needed and did not have (one banner each, never a line per role).
 */
export function outcomeOf(job, pf = {}, P = personOf()) {
  pf ||= {};
  const sk = skillsOf(job, pf, P);
  const base = { skills: sk, mine: !!job.specialty && P.kinds.includes(job.specialty), unpaid: !!pf.up, need: [], cautions: [], open: [], also: [] };
  if (job.closedAt) return { ...base, o: 'closed', rule: 'closed', why: 'The employer took this role down.' };
  if (job.doubt?.level === 'strong') return { ...base, o: 'closed', rule: 'doubt', why: `It may not be a real opening: ${job.doubt.reasons?.[0] || 'a talent pool or general application'}.` };
  const aside = []; const open = []; const need = new Set(); const cautions = [];
  const off = new Set(P.off || []); const N = P.num || baseNumbers();
  const setAside = (rule, why) => { if (!off.has(rule)) aside.push({ rule, why }); };
  const check = (f, line, unsure = false) => { if (!off.has(FACT_RULE[f] || f)) open.push({ f, line, ...(unsure ? { unsure: true } : {}) }); };
  const intern = isIntern(job); const t = String(job.title || '');
  const entryTitle = (ENTRY_TITLE.test(t) || !!titleSigns(t)?.said.has('junior')) && !intern;
  const may = c => P.work.some(h => mayWorkIn(h, c));
  const workList = list(P.work);

  // 1. place (R-4.5-04): only with a country on the profile
  let placeIn = null, outside = '', abroadShown = false;
  const pl = pf.pl || [];
  if (P.country) {
    // "work from anywhere" in the text counts only for a role listed as remote (or with no place): on an office role it
    // is usually a perk ("work from anywhere for 4 weeks a year") or the company's own story
    let inside = false, anywhere = !!pf.any && pl.every(p => p.r), unscoped = false, unknown = false; const abroad = [];
    for (const p of pl) {
      if (p.c) { if (may(p.c)) inside = true; else abroad.push(p); }
      else if (p.g) { if ((REGIONS[p.g] || []).some(may)) inside = true; else abroad.push(p); }
      else if (p.a) anywhere = true;
      else if (p.r) unscoped = true;
      else unknown = true;
    }
    if (inside) placeIn = true;
    else if (anywhere && P.wantRemote) placeIn = true;
    else if (anywhere && !pl.some(p => p.c || p.g)) { placeIn = false; setAside('place', 'It can be done from anywhere, and you switched off “I want remote roles”.'); }
    else if (abroad.length && !unscoped && !unknown) {
      placeIn = false; outside = `Outside ${P.country}`;
      const names = uniq(abroad.map(p => p.c || p.g));
      const remoteOnly = abroad.every(p => p.r);
      const where = remoteOnly ? `Remote, but only from ${orList(names.map(theCountry))}` : `In ${abroad[0].t}${abroad.length > 1 ? ` and ${abroad.length - 1} more place${abroad.length > 2 ? 's' : ''}` : ''}${names.length === 1 && !abroad[0].t.includes(names[0]) ? `, ${names[0]}` : names.length > 1 ? ` (${list(names)})` : ''}`;
      if (P.abroad) abroadShown = true;
      else if ((pf.sp || pf.rl || pf.msp) && !remoteOnly && !intern) check('place', `${where}; it says it ${pf.sp ? 'sponsors visas' : pf.msp ? 'may sponsor visas in some cases' : 'helps with relocation'}. You live in ${P.country}.`);
      else setAside('place', `${where}. You may work in ${workList}.`);
    } else if (unscoped) check('remote', 'Remote; the posting does not say from which countries.', true);
    else cautions.push(pl.length ? 'Place: Lookout could not read where this role is.' : 'Place not stated.');
  } else if (pl.some(p => p.c || p.g)) need.add('country');

  // 2. who may apply (R-4.5-07, R-4.5-05, R-4.5-06, R-4.5-09, R-4.5-14)
  if (pf.gy) { if (!P.gradYear) need.add('gradYear'); else if (!pf.gy.includes(P.gradYear)) {
    // a "New Grad 2027" title for someone who graduated the year before: a check, not a set-aside (R-4.5-07)
    if (pf.gn && pf.gy.length === 1 && pf.gy[0] === P.gradYear + 1) check('gradyear', `A ${pf.gy[0]} new-grad role; you ${P.student ? 'graduate' : 'graduated'} in ${P.gradYear}.`);
    else setAside('gradyear', `Asks for people graduating in ${orList(pf.gy.map(String))}. Your profile says ${P.gradYear}.`);
  } }
  if (pf.wi) {
    if (!P.country) need.add('country');
    else if (!may(pf.wi) && placeIn !== true) {
      // "may sponsor for exceptional candidates" or "case by case" is a way round: a check for the person (R-4.5-05)
      if (pf.msp) check('workright', `Asks for the right to work in ${theCountry(pf.wi)}, and says it may sponsor visas in some cases. You may work in ${workList}.`);
      else setAside('workright', `Needs the right to work in ${theCountry(pf.wi)} without sponsorship. You may work in ${workList}.`);
    }
  }
  if (pf.cz) {
    const standIn = !P.citizenship.length; const cits = standIn ? (P.country ? [P.country] : []) : P.citizenship;
    if (!cits.length) need.add('country');
    else if (!cits.includes(pf.cz.c)) {
      const what = pf.cz.k === 'clearance' ? `Needs a security clearance from ${theCountry(pf.cz.c)}, which usually means its citizens only` : pf.cz.k === 'usperson' ? 'Open to US citizens and permanent residents only' : `Needs ${theCountry(pf.cz.c)} citizenship`;
      setAside('citizen', `${what}${quote(pf.cz.q)}. ${standIn ? `Your profile says you live in ${P.country} and names no citizenship: add it in Profile if you are a citizen of ${theCountry(pf.cz.c)}.` : `Your profile names ${list(P.citizenship)}.`}`);
    }
  } else if (pf.czs) check('citizen', { trust: `It asks for a US Public Trust clearance${quote(pf.czs.q)}.`, itar: `It mentions ITAR or export control, which usually means US persons only${quote(pf.czs.q)}.`, 'clearance-preferred': `A security clearance is preferred${quote(pf.czs.q)}.`, 'citizen-preferred': `A citizenship is preferred${quote(pf.czs.q)}.`, vetting: `It mentions an official security check of the person hired${quote(pf.czs.q)}.` }[pf.czs.k] || `It mentions a clearance or citizenship${quote(pf.czs.q)}.`);
  if (pf.dg) {
    if (P.degreeRank === null) need.add('degree');
    else if (P.degreeRank < pf.dg.l) {
      const mineIs = `Your profile's degree is ${P.degree}${P.student ? ', in progress' : ''}.`;
      if (pf.dg.alt) check('degree', `Asks for ${DEGREE_NAME[pf.dg.l]} or equivalent experience${quote(pf.dg.q)}. ${mineIs}`);
      else if (pf.dg.l === 2 && P.degreeRank === 1) check('degree', `Asks for ${DEGREE_NAME[2]}${quote(pf.dg.q)}. ${mineIs}`);
      else setAside('degree', `Requires ${DEGREE_NAME[pf.dg.l]}${quote(pf.dg.q)}. ${mineIs}`);
    }
  }
  if (pf.lg) {
    const mine = P.languages; const said = `your profile lists ${list(mine)}${P.langAssumed ? ' (assumed: add your languages in Profile)' : ''}`;
    const req = pf.lg.r || []; const lacking = req.filter(l => !mine.includes(l)); const pref = (pf.lg.p || []).filter(l => !mine.includes(l));
    if (req.length && lacking.length === req.length) setAside('language', `Asks for ${list(req)} speakers; ${said}.`);
    else if (lacking.length) check('language', `Asks for ${list(req)}; ${said}.`);
    else if (pref.length) check('language', `${list(pref)} ${pref.length > 1 ? 'are' : 'is'} a plus; ${said}.`);
  }
  // a posting written in another language (R-4.5-14, D15): a check for someone who does not list that language
  if (pf.wl && !P.languages.includes(pf.wl) && !(pf.lg?.r || []).length) check('language', `The posting is written in ${pf.wl}; your profile lists ${list(P.languages)}${P.langAssumed ? ' (assumed: add your languages in Profile)' : ''}.`);
  // grades (R-4.5-15): set aside only when both the posting and the profile state one, on the same scale, and the
  // person's is below a requirement; different scales (never converted) or a grade only preferred: a check
  if (pf.gr) {
    if (!P.grade) need.add('grade');
    else if (P.grade.s !== pf.gr.s) check('grades', `${pf.gr.p ? 'Prefers' : 'Asks for'} ${gradeWant(pf.gr)}${quote(pf.gr.q)}; your profile shows ${gradeSaid(P.grade)}.`);
    else if (P.grade.v < pf.gr.v) {
      if (pf.gr.p) check('grades', `Prefers ${gradeWant(pf.gr)}${quote(pf.gr.q)}; your profile shows ${gradeSaid(P.grade)}.`);
      else setAside('grades', `Asks for ${gradeWant(pf.gr)}${quote(pf.gr.q)}. Your profile shows ${gradeSaid(P.grade)}.`);
    }
  }
  // programmes for one group (R-4.5-18): a returnship for someone with no paid work yet; a school-leaver programme that
  // rules out graduates, for someone who holds a degree (a check when it does not say so); a veterans' programme is a
  // check; a programme for women is a caution only. Nothing when the profile does not give the fact.
  if (pf.pg) {
    const g = pf.pg;
    if (g.k === 'return' && P.years === 0) setAside('programme', `A returnship, for people coming back after a career break${quote(g.q)}. You have 0 years of paid work.`);
    else if (g.k === 'school' && P.degreeRank !== null && P.degreeRank >= 2 && !P.student) {
      const said = `A programme for school leavers${quote(g.q)}; your profile's degree is ${P.degree}.`;
      if (g.x) setAside('programme', said); else check('programme', said);
    } else if (g.k === 'veteran') check('programme', `A programme for veterans${quote(g.q)}.`);
    else if (g.k === 'women') cautions.push('This programme is for women.');
  }

  // 3. level and years, both sides (R-4.5-10 to R-4.5-12, D4, D13, D24)
  const have = P.years; const tl = titleLevel(job);
  if (have !== null && !P.student) {
    if (intern && have >= N.internFrom && !P.internsAnyway) setAside('overqualified', `${job.type === 'Apprenticeship' || TRAINEE.test(t) ? 'A trainee or apprentice role' : 'An internship'}; you have ${yrs(have)} of paid work.`);
    else if (entryTitle && have >= N.entryFrom) setAside('overqualified', `An entry-level role; you have ${yrs(have)} of paid work.`);
  }
  // internships and enrolment (R-4.5-08): never for apprenticeships or "graduate trainee" roles
  const internship = job.type === 'Internship' || job.level === 'Intern';
  if (internship && P.gradYear !== null) {
    const term = (s, y) => `${s[0].toUpperCase()}${s.slice(1).toLowerCase()} ${y}`;
    // "Summer 2027" or "2027 Summer" in the title (Samsung Research America, "2027 Summer Intern, Computational Designer")
    const terms = [...(job.terms || []), ...[...t.matchAll(/\b(summer|fall|winter|spring)\s+(20\d\d)\b/gi)].map(m => term(m[1], m[2])), ...[...t.matchAll(/\b(20\d\d)\s+(summer|fall|winter|spring)\b/gi)].map(m => term(m[2], m[1]))];
    const after = terms.find(x => Number(x.split(' ')[1]) > P.gradYear);
    if (!P.student && pf.en) setAside('enrolled', `It asks that you are still enrolled as a student; you graduated in ${P.gradYear}.`);
    else if (P.student && after && pf.en) setAside('enrolled', `A ${after} internship that asks that you are still enrolled; you graduate in ${P.gradYear}.`);
    else if (P.student && after) check('term', `A ${after} internship; you graduate in ${P.gradYear}. Check that it takes people who have graduated.`);
    else if (P.student) {
      const term = terms.find(x => /^(?:Summer|Fall) /.test(x) && Number(x.split(' ')[1]) === P.gradYear);
      if (term) check('term', `A ${term} internship; you graduate in ${P.gradYear}. Many of these want people still studying afterwards.`);
    }
  }
  // a role that wants someone now, for a person still studying (R-4.5-16): a check only, never a set-aside
  if (pf.sn && !intern && P.student) check('start', `Asks to start now${quote(pf.sn.q)}; you graduate in ${P.gradYear}.`);
  // stated years beat every title word; years the reader is not sure of (read outside the requirement lines) or that are
  // only preferred are not stated requirements (RULES.md 1: "years only ideally" is an unsure fact), so the title's level
  // words are read as well (R-4.5-11) and the stronger answer stands
  const yearsSoft = typeof job.yearsMin === 'number' && (pf.yu || pf.yp);
  const softSaid = pf.yu ? 'the years it names are not in its requirements' : `it only prefers ${job.yearsMin}+ years${quote(pf.yq)}`;
  const titleTier = yearsSoft && !tl.founding && (tl.top || tl.senior) && !tl.junior && have !== null;
  if (titleTier && have < (tl.top ? N.topFrom : N.seniorFrom)) setAside('senior', `The title says ${tl.word}, and ${softSaid}; you have ${yrs(have)} of paid work.`);
  else if (titleTier && have <(tl.top ? N.topTo : N.seniorTo)) check('level', `The title says ${tl.word}, and ${softSaid}; you have ${yrs(have)} of paid work.`);
  else if (typeof job.yearsMin === 'number') {
    if (have === null) need.add('years');
    else {
      // options by degree ("10+ with a Bachelor's, or 4+ with a Master's"): the person's degree, else the lowest
      const m = pf.yd && P.degreeRank !== null && pf.yd[Math.min(4, Math.max(2, P.degreeRank))] !== undefined ? pf.yd[Math.min(4, Math.max(2, P.degreeRank))] : job.yearsMin;
      const gap = m - have, above = P.yearsAbove;
      // a role asking a full year or more beyond what the person has is never a plain fit: a close call up to the limit, set aside past it
      let step = gap >= 1 && gap > above ? 2 : gap >= 1 ? 1 : 0;
      if (pf.yp) step = Math.max(0, step - 1);                // preferred years count one step softer
      if (pf.yu && step === 2) step = 1;                        // years read outside the requirement lines never set aside
      if ((intern || entryTitle) && step === 2) step = 1;       // most such figures on an internship or entry title are misreads
      if (step === 2) setAside('years', `Asks for at least ${yrs(m)}${quote(pf.yq)}. You have ${yrs(have)}${above > 0 ? `, and you set aside roles asking more than ${yrs(above)} above yours` : ''}.`);
      else if (step === 1) check('years', pf.yp ? `Prefers ${m}+ years, not a requirement${quote(pf.yq)}. You have ${yrs(have)}.` : `Asks for more experience than you have: ${m}+ years${quote(pf.yq)}. You have ${yrs(have)}.`);
    }
  } else if (typeof job.yearsMax === 'number') {
    // only a maximum is stated ("up to 2 years"): the posting says what it wants, and it is not more than the person has
  } else if (!tl.founding) {
    if ((tl.top || tl.senior) && tl.junior) check('level', `The title mixes senior and junior words (“${t}”).`);
    else if (tl.top || tl.senior) {
      const [low, high] = tl.top ? [N.topFrom, N.topTo] : [N.seniorFrom, N.seniorTo];
      const said = `The title says ${tl.word} and states no years`;
      if (have === null) need.add('years');
      else if (have < low) setAside('senior', `${said}; you have ${yrs(have)} of paid work.`);
      else if (have < high) check('level', `${said}; you have ${yrs(have)} of paid work.`);
    } else if (!tl.junior && !pf.jr) cautions.push('Level not stated.');
    // nothing states the level: never an open fact by itself, so a Fit when everything else lines up (decided 2026-12-11)
  }

  // 4. the person's own words and kinds, and skills (R-4.5-13, R-4.6-07, R-4.6-04, R-4.5-17)
  const hidden = P.hideTitles.find(w => titleHas(t, w));
  if (hidden) setAside('title', `The title “${t}” has “${hidden}”, a title you always hide.`);
  if (job.specialty && P.removedKinds.includes(job.specialty) && job.cs !== null) setAside('kind', `${/^([AEIOU]|HR\b)/.test(job.specialty) ? 'An' : 'A'} ${job.specialty} role; you removed this kind.`);
  // "Only my kinds" (R-4.6-07, off by default): a computing role of a kind that is not the person's leaves For you. Roles
  // not surely computing are not judged by kind; with no kinds on the profile the switch does nothing.
  else if (P.onlyMine && P.kinds.length && job.cs === true && job.specialty && COMPUTING_KINDS.has(job.specialty) && !P.kinds.includes(job.specialty)) setAside('mykinds', `${/^([AEIOU])/.test(job.specialty) ? 'An' : 'A'} ${job.specialty} role; you show only your kinds of work (${list(P.kinds)}).`);
  if ((P.notCs || []).includes(job.id)) setAside('notcs', 'You marked this as not computing work.');
  // computing work, not sure (R-4.2-11): one open fact, never a reason to set aside (unsure roles are not judged by kind)
  else if (job.cs === null) check('computing', job.csWhy || 'Not sure this is computing work: the title does not say what kind of work, and the posting does not settle it.', true);
  if (sk.state === 'known' && sk.h === 0 && sk.required >= Math.max(1, N.skillsMin) && !intern && !entryTitle && !tl.junior) setAside('skills', `Names ${sk.required} skills it requires and you list none of them.`);
  if (pf.up && P.hideUnpaid) setAside('unpaid', 'It says it is unpaid, and you hide unpaid roles.');

  const out = { ...base, placeIn, outside, abroadShown, cautions, need: [...need], closeDays: N.closeDays };
  if (aside.length) return { ...out, o: 'aside', rule: aside[0].rule, why: aside[0].why, also: aside.slice(1).map(a => a.why), rules: aside.map(a => a.rule) };
  if (open.length) return { ...out, o: 'close', open, notSettled: open.length > 1 };
  return { ...out, o: 'fit' };
}

// ---------------------------------------------------------------- words
/** The short tag a row carries. */
export function outcomeTag(r) {
  if (!r) return null;
  if (r.o === 'closed') return { cls: '', text: r.rule === 'doubt' ? 'May not be a real opening' : 'Taken down' };
  if (r.o === 'aside') return { cls: '', text: r.rule === 'place' && r.outside ? r.outside : 'Set aside' };
  if (r.o === 'close') return { cls: 'warn', text: r.notSettled ? 'Not settled' : 'Close call' };
  return { cls: 'good', text: r.abroadShown ? `Fits, ${r.outside.toLowerCase()}` : 'Fits' };
}
/** The one line under the tag: the set-aside reason, or the open fact(s). */
export function outcomeLine(r) {
  if (!r) return '';
  if (r.o === 'aside' || r.o === 'closed') return r.why;
  if (r.o === 'close') return r.notSettled ? `Not settled: ${r.open.map(x => x.line).join(' ')}` : r.open[0].line;
  return r.lines?.join(' ') || '';
}
/** Every reason your keywords and rules gave a role, in words (the role window, alerts, the agent's tools). */
export const yoursLines = r => r?.lines || [];

// ---------------------------------------------------------------- order (R-4.6-10, with RULES.md D1)
const DAY = 864e5;
/** The For you section: 0 fits of the last 14 days, 1 close calls of the last 14 days, 2 older or undated fits, 3 not settled; -1 not in For you. */
export function sectionOf(job, r, now = Date.now()) {
  const t = effectiveTime(job); const recent = Number.isFinite(t) && now - t <= (r.closeDays ?? 14) * DAY && !job.backfill;
  if (r.o === 'fit') return recent ? 0 : 2;
  if (r.o === 'close') return !recent ? -1 : r.notSettled ? 3 : 1;
  return -1;
}
const SKILL_KNOWN = { known: 0, few: 0, noskills: 1, unknown: 1 };
/**
 * The key For you and Jobs' Best match sort by, ascending. `done`: already applied to (goes to the bottom). For you
 * goes by its sections first (R-4.6-10: recent fits, recent close calls, older fits, not settled); Jobs' Best match by
 * the outcome first (R-4.6-12: fits, close calls, set aside, not open), then the same keys.
 */
export function orderKey(job, r, now = Date.now(), done = false, mode = 'foryou') {
  const t = effectiveTime(job);
  const outcomeRank = { fit: 0, close: 1, aside: 2, closed: 3 }[r.o] ?? 4;
  const sec = sectionOf(job, r, now);
  // "put it first / last" by your rule: first or last inside its own section, never above a better outcome
  return [done ? 1 : 0, mode === 'jobs' ? outcomeRank : sec < 0 ? 9 : sec, mode === 'jobs' ? (sec < 0 ? 9 : sec) : outcomeRank, r.order === 'first' ? 0 : r.order === 'last' ? 2 : 1, r.mine ? 0 : 1, r.abroadShown ? 2 : r.placeIn === true ? 0 : 1, SKILL_KNOWN[r.skills.state] ?? 1,
    now - t <= 3 * DAY ? 0 : 1, -Math.min(8, r.skills.h), -(r.skills.strong?.length || 0), job.middleman || AGENCY.test(job.company || '') ? 1 : 0, -(Number.isFinite(t) ? t : 0)];
}
export function compareKeys(a, b) { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; }
/** May Lookout's own alerts push this role? A Fit, in a place the person may work, computing work (R-4.8-01, R-4.8-05). */
// Your keywords and rules (RULES.md 4.9): "never alert" always holds; "alert me" pushes any open role; a role a rule
// made a Fit alerts as a Fit wherever it is (the rule decided); an "Also look for" keyword lets a role that is not
// computing work, or not surely, alert, and every other check still holds.
export const alertable = (job, r, P) => {
  if (r.o === 'closed' || r.alert?.never) return false;
  if (r.alert?.loud) return true;
  if (r.o !== 'fit') return false;
  if (r.byRule) return true;
  return r.placeIn === true && !!P.country && (job.cs === true || !!r.kwAlso?.length);
};
/** Lookout's own outcome with your keywords and rules on top (public/yours.mjs); hits come from the server. */
export const withYours = (r, hits, P) => applyLayer(r, hits, P);
