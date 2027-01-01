// Deep job attributes used by the filters: kind of work and whether it is computing (src/kind.mjs), years of
// experience, visa sponsorship, work mode, degree, normalized pay and internship term.
import { FIELDS } from '../public/filters.mjs';
import { sectionsOf } from '../public/skills.mjs';
import { readingLanguage, englishLines } from '../public/languages.mjs';
import { foreignYears, foreignPermit, foreignCitizenship, foreignMode, foreignModeWord, plainAmounts } from './foreign.mjs';
import { classify, FIELD_OF, CS_RULES, COMPUTING_KINDS, titleRulesOut, setVocab, addComputingWords, setCompanyLean, companyLeaning, vocabWords, cleanTitle } from './kind.mjs';
export { FIELDS, FIELD_OF, CS_RULES, titleRulesOut, setVocab, addComputingWords, setCompanyLean, companyLeaning, vocabWords, classify, cleanTitle };
/** Every computing kind (public/filters.mjs FIELDS.Computing). */
export const COMPUTING_SPECIALTIES = COMPUTING_KINDS;
/** The kind of work a title (and posting text) names. */
export const classifyRole = (title = '', text = '') => classify({ title, description: text }).kind;
/** Computing work: true, false, or null when the rules cannot tell (R-4.2-11). */
export const isComputingRole = job => classify(job).cs;

const NUM_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15 };
const normYears = s => String(s || '').toLowerCase().replace(/–|—|‑/g, '-').replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen)\b(?=\s*(?:\+|or more|plus)?\s*(?:-|to)?\s*(?:\d+\s*)?(?:years?|yrs?))/g, w => NUM_WORDS[w]);
// a number of years is experience only with an experience word in its sentence, and no word about the company
const EXP_WORD = /\b(?:experience|experienced|industry|professional(?:ly)?|working|work(?:ed)?|hands-on|in a (?:\w+ )?role|as an? \w+|building|shipping|developing|years? of (?!age|study|school|education|coursework)\w+|yrs? of \w+|exp\b)/;
const COMPANY_FACT = /\b(?:founded|since|history|customers|clients|anniversary|legacy|heritage|track record|in business|old|ago|of age|runway|funding|warranty|contract term|lease|for over|serving|trusted by)\b/;
// "we" and "our" are about the company unless the sentence is about the person ("we're looking for 3+ years")
const COMPANY_WORD = { test: s => COMPANY_FACT.test(s) || (/\b(?:we|we're|we've|our|us)\b/.test(s) && !/\b(?:you|your|candidates?|looking for|seeking|requires?|required|must|should|need|ideal|bring|have|has|ask(?:s|ing)? for|expect)\b/.test(s)) };
const STUDY = /\b(?:studying|of school|of coursework|years? of (?:study|education|college|university|school)|year (?:of )?(?:study|student|undergraduate)|(?:first|second|third|final|fourth|pre-final)[- ]year|year \d of|\d(?:st|nd|rd|th) year)\b/;
// ("The ideal candidate will have at least two years" is a requirement, not a preference: "ideal" before candidate,
// applicant, profile... is the posting's way of describing who it wants)
const PREFER_Y = /\b(?:prefer(?:red|ably)?|ideally|ideal(?!\s+(?:candidates?|applicants?|persons?|people|profiles?|hires?|fit|match|teammates?)\b)|a plus|nice to have|bonus|desir(?:ed|able)|would be (?:great|nice)|is an advantage|an asset)\b/;
// A preference word inside brackets about something else does not make the years a preference (R-4.1-09):
// "2+ years of backend development experience (Node.js/TypeScript preferred, but other backend languages are
// considered as well)" asks for 2 years. A bracket that is only the preference ("3+ years (preferred)") or that holds
// the years itself still counts.
const PREFER_ONLY = /^(?:strongly\s+|highly\s+)?(?:prefer(?:red|ably)?|ideal(?:ly)?|a plus|nice to have|bonus|desir(?:ed|able)|an asset|is an advantage)\.?$/;
const prefersYears = n => PREFER_Y.test(String(n).replace(/\([^()]*\)/g, m => { const inner = m.slice(1, -1).trim(); return /\d\s*\+?\s*(?:years?|yrs?)\b/.test(inner) || PREFER_ONLY.test(inner) ? m : ' '; }));
const REQ_WORD = /\b(?:required|requires?|requirements?|must|minimum|at least|need(?:ed|s)?|you(?:'ll| will)? (?:have|bring|need)|looking for|seeking|should have|qualifications?|mandatory|essential|ask(?:s|ing)? for|expect(?:s|ed)?)\b/;
const MAX_WORDS =/\b(?:up to|less than|fewer than|no more than|not more than|under|maximum(?: of)?|max\.?|at most)\s*$/;
const Y = String.raw`(?:years?|yrs?)`;
const PATTERNS = [
  [new RegExp(String.raw`(?<![\d.])(\d{1,2})\s*(?:\+|plus)?\s*(?:-|to)\s*(\d{1,2})\s*\+?\s*${Y}`, 'g'), m => (+m[1] <= +m[2] ? { min: +m[1], max: +m[2] } : null)],
  [new RegExp(String.raw`(?:minimum(?: of)?|at least|min\.?)\s*(\d{1,2})\s*\+?\s*${Y}`, 'g'), m => ({ min: +m[1], max: null })],
  [new RegExp(String.raw`(?<![\d.])(\d{1,2})\s*(?:\+|or more|plus)\s*${Y}`, 'g'), m => ({ min: +m[1], max: null })],
  [new RegExp(String.raw`(?<![\d.])\+\s*(\d{1,2})\s*${Y}`, 'g'), m => ({ min: +m[1], max: null })],
  [new RegExp(String.raw`(?<![\d.])(\d{1,2})\s*${Y}(?:'|’)?\s*(?:of\s+)?(?:[\w,/&-]+\s+){0,5}?(?:experience|exp\b)`, 'g'), m => ({ min: +m[1], max: null })],
  // "up to 4 years (in total)": a ceiling, never a minimum; beside a minimum in the same line it is only the maximum
  [new RegExp(String.raw`\b(?:up to|no more than|not more than|at most)\s*(\d{1,2})\s*\+?\s*${Y}`, 'g'), m => ({ min: +m[1], max: +m[1], maxOnly: true })],
];
const DEGREE_IN = [[2, /\bbachelor'?s?|\bb\.?\s?s\.?c?\b|\bb\.?\s?tech|\bundergraduate|\bb\.?\s?e\b/], [3, /\bmaster'?s?|\bm\.?\s?s\.?c?\b|\bm\.?\s?tech|\bmba\b|\bgraduate degree/], [4, /\bph\.?\s?d|\bdoctora/]];
/** The figures in one sentence that are years of experience: [{ min, max, at, maxOnly, deg }]. */
function figuresIn(s) {
  if (!/\d/.test(s) || !/year|yrs/.test(s) || STUDY.test(s)) return [];
  if (!EXP_WORD.test(s) || COMPANY_WORD.test(s)) return [];
  const out = [];
  for (const [re, mk] of PATTERNS) {
    re.lastIndex = 0;
    for (const m of s.matchAll(re)) {
      if (+m[1] > 25 || (m[2] && +m[2] > 25)) continue;
      if (out.some(o => Math.abs(o.at - m.index) < 4)) continue;
      const r = mk(m); if (!r) continue;
      const before = s.slice(Math.max(0, m.index - 25), m.index);
      const maxOnly = !!r.maxOnly || MAX_WORDS.test(before);
      // the degree this figure goes with ("10+ years with a Bachelor's, or 4+ with a Master's")
      const near = s.slice(m.index, m.index + m[0].length + 45);
      const deg = DEGREE_IN.find(([, dre]) => dre.test(near.slice(m[0].length)))?.[0] || 0;
      const { maxOnly: _m, ...fig } = r; out.push({ ...fig, at: m.index, maxOnly, deg });
    }
  }
  // "...or 4+ with a Master's": a bare "N+ with a <degree>" after the first figure
  for (const m of s.matchAll(/(?:,|\bor)\s*(\d{1,2})\s*\+?\s*(?:years?\s*)?(?:with|and)\s+an?\s+([a-z.']+)/g)) {
    const deg = DEGREE_IN.find(([, dre]) => dre.test(m[2]))?.[0]; if (!deg || out.some(o => Math.abs(o.at - m.index) < 6)) continue;
    out.push({ min: +m[1], max: null, at: m.index, maxOnly: false, deg });
  }
  return out.sort((a, b) => a.at - b.at);
}
const sentencesOf = l => l.split(/(?<=[.!?;])\s+(?=[A-Z0-9])/).map(x => x.trim()).filter(Boolean);
/**
 * The years of experience a posting asks for (R-4.1-09): { min, max, sure, quote, byDegree } or null when not stated.
 * Read only from the title, the requirement and role lines and a YC "Experience:" line, never the company's own text or
 * its benefits. sure: 'stated' (a requirement line), 'preferred' ("ideally", "a plus", or a nice-to-have line) or
 * 'unsure' (found only in role lines, or two different figures in the requirement lines). "Up to N", "less than N" and
 * "no more than N" are a maximum, never a minimum; options by degree keep the lowest as the minimum and each in
 * byDegree. Years only implied by the level are not here (yearsImplied).
 */
export function yearsOf(title = '', text = '') {
  const lang = readingLanguage(text); if (lang) { const y = foreignYears(lang, title, text); if (y) return y; } // R-4.1-25
  const exp = String(text).match(/^\s*Experience:\s*([^\n]+)/im)?.[1] || '';
  if (/any \(new grads ok\)|new grads? ok|^\s*any\b/i.test(exp)) return { min: 0, max: null, sure: 'stated', quote: `Experience: ${exp.trim()}`.slice(0, 160) };
  const ent = String(text).match(/entry[- ]level to (\d+)\s*(?:years?|yrs?)/i); if (ent) return { min: 0, max: +ent[1], sure: 'stated', quote: ent[0] };
  // "No prior experience needed" states 0 years (in the title, role or requirement lines, never the company's text)
  const none = sectionsOf(text).find(s => !s.head && s.kind !== 'company' && /\bno (?:prior |previous |professional |work )?experience (?:is )?(?:needed|required|necessary)\b/i.test(s.line));
  if (none) return { min: 0, max: null, sure: 'stated', quote: clipQ(none.line) };
  const groups = [['title', [title]], ['exp', exp ? [`${exp} experience`] : []], ['required', []], ['role', []], ['optional', []]];
  const G = Object.fromEntries(groups);
  for (const s of sectionsOf(text)) {
    if (s.head) continue;
    // a requirement line made "optional" by a plus word somewhere in it: only the sentences with that word are preferences
    // ("With at least 2 years of experience ... and up to 4 years in total. ... GCP is a plus.")
    if (s.kind === 'optional' && s.was) { for (const x of sentencesOf(s.line)) (prefersYears(normYears(x)) || /\bnot required\b/i.test(x) ? G.optional : G[s.was]).push(x); continue; }
    if (s.kind === 'required') G.required.push(s.line); else if (s.kind === 'role') G.role.push(s.line); else if (s.kind === 'optional') G.optional.push(s.line);
  }
  for (const [where, lines] of groups) {
    const found = [];
    for (const l of lines) for (const s of sentencesOf(l)) { const n = normYears(s); for (const f of figuresIn(n)) found.push({ ...f, s, pref: prefersYears(n) }); }
    if (!found.length) continue;
    const mins = found.filter(f => !f.maxOnly);
    if (!mins.length) { const f = found[0]; return { min: null, max: f.max ?? f.min, sure: where === 'required' || where === 'exp' || where === 'title' ? 'stated' : 'unsure', quote: clipQ(f.s) }; }
    const byDegree = {}; for (const f of mins) if (f.deg && !(f.deg in byDegree)) byDegree[f.deg] = f.min;
    const first = mins[0];
    const min = Object.keys(byDegree).length > 1 ? Math.min(...Object.values(byDegree)) : first.min;
    const max = first.max ?? found.find(f => f.maxOnly)?.max ?? null;
    // a role line (or a posting with no headings) states a requirement only with a requirement word of its own (R-4.5-03)
    let sure = where === 'optional' || first.pref ? 'preferred' : where === 'role' && !REQ_WORD.test(normYears(first.s)) ? 'unsure' : 'stated';
    // two different overall figures in the requirement lines (not options by degree): unsure which one is meant
    if (sure === 'stated' && where === 'required' && Object.keys(byDegree).length < 2 && new Set(mins.filter(f => !f.pref && !f.deg).map(f => f.min)).size > 1 && mins.filter(f => !f.pref).every(f => f.s !== first.s)) sure = 'unsure';
    return { min, max: max !== null && max < min ? null : max, sure, quote: clipQ(first.s), ...(Object.keys(byDegree).length > 1 ? { byDegree } : {}) };
  }
  return null;
}
const clipQ = s => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > 160 ? `${t.slice(0, 159).trimEnd()}…` : t; };
/** Years only implied by the level (an internship: 0 to 0; entry level or "new grad" in a role or requirement line: 0 to 1). */
export function yearsImplied(title = '', text = '', level = '') {
  if (level === 'Intern') return { min: 0, max: 0 };
  const lines = `${title}\n${sectionsOf(text).filter(s => !s.head && (s.kind === 'role' || s.kind === 'required')).map(s => s.line).join('\n')}`.toLowerCase();
  if (level === 'Entry' || /\b(new grads?|fresher|no experience required|entry[- ]level|recent graduates?)\b/.test(lines)) return { min: 0, max: 1 };
  return null;
}

export const VISA = ['Sponsors visa', 'No sponsorship', 'Citizens only', 'US persons only', 'Security clearance', 'Not stated'];
// "No clearance required" and the like say there is no requirement (R-4.1-12)
const NO_CLEARANCE_SAID = /\b(?:no|not|without)\s+(?:a\s+|an\s+|any\s+)?(?:active\s+)?(?:security\s+)?clearance\s+(?:is\s+|will be\s+)?(?:required|needed|necessary)|clearance\s+(?:is\s+)?not\s+(?:required|needed|necessary)|does\s+not\s+require\s+(?:a\s+|an\s+|any\s+)?(?:security\s+)?clearance|no\s+(?:security\s+)?clearance\s+needed|u\.?s\.? citizenship\/visa not required/g;
/**
 * What a posting says about who may apply (R-4.1-12): 'Sponsors visa', 'No sponsorship', 'Citizens only',
 * 'US persons only', 'Security clearance' or 'Not stated'. A heading alone ("Visa Sponsorship") is never a statement:
 * the sentence under it decides.
 */
const VISA_WORDS = /sponsor|citizen|clearance|visa|itar|secret|export control|u\.?s\.? person|green card|permanent resident|authori[sz]|vetting|nv[12]|reliability status/i;
export function visaOf(text = '') {
  if (!VISA_WORDS.test(text)) return 'Not stated'; // most postings say nothing of the kind
  const s = String(text).toLowerCase().replace(NO_CLEARANCE_SAID, ' ');
  // YC Work at a Startup structured lines
  if (/^us citizenship\/visa not required$/m.test(String(text).toLowerCase())) return 'Sponsors visa';
  if (/^us citizen\/visa only$/m.test(s)) return 'No sponsorship';
  if (/^sponsorship: offers sponsorship$/m.test(s)) return 'Sponsors visa';
  if (/^sponsorship: does not offer sponsorship$/m.test(s)) return 'No sponsorship';
  if (/^sponsorship: u\.s\. citizenship is required$/m.test(s)) return 'Citizens only';
  if (/^will sponsor/m.test(s)) return 'Sponsors visa';
  if (/(security clearance|clearance (?:is )?required|active (?:secret|ts|top secret) clearance|ts\/sci|top secret|\bsc clearance|\bdv clearance|developed vetting|\bnv[12]\b|baseline clearance|reliability status|clearance eligib)/.test(s) && !/\bclearance\b[^.]{0,40}\b(?:preferred|a plus|nice to have)\b/.test(s)) return 'Security clearance';
  if (/((?:must|required to|need to|to) (?:be|qualify as|meet the definition of) an? u\.?s\.? person|u\.?s\.? persons? only|(?:\bitar\b|export control)[^.]{0,80}(?:u\.?s\.? persons?|citizen|permanent resident|green card)|(?:u\.?s\.? persons?|green card)[^.]{0,80}(?:\bitar\b|export control)|u\.?s\.? citizens? or (?:lawful )?permanent residents?)/.test(s)) return 'US persons only';
  if (/(u\.?s\.? citizenship (?:is )?required|must be an? (?:u\.?s\.?|united states|uk|british|canadian|australian) citizen|(?:us|u\.s\.|uk|british|canadian|australian) citizens? only|citizens only|citizenship (?:is )?(?:required|mandatory)|must (?:hold|have|possess) (?:u\.?s\.?|uk|british|canadian|australian) citizenship)/.test(s)) return 'Citizens only';
  const noSponsor = /(does not offer (?:visa |immigration )?sponsorship|(?:does|do) not (?:offer|provide) (?:visa |immigration )?sponsorship|not (?:currently )?(?:able|in a position) to (?:offer |provide )?(?:visa |immigration )?sponsor|unable to (?:offer |provide )?(?:visa |work )?sponsor|unable to support[^.]{0,60}(?:h-?1b|visa|sponsor)|cannot (?:offer |provide )?(?:employment )?(?:visa )?sponsor|can't sponsor|no (?:visa )?sponsorship|ineligible for[^.]{0,30}sponsorship|not require[^.]{0,30}sponsorship|without (?:requiring |the need for |needing )?(?:current or future |now or in the future )?(?:visa |employer |immigration )?sponsorship(?! for an export)|(?:we|employer|company|[a-z]+) (?:can't|cannot|do not|don't|will not|won't|does not) sponsor|will not sponsor|not sponsor applicants|sponsorship is not available|(?:visa )?sponsorship (?:is )?not (?:available|offered|provided)|not eligible for (?:visa |employer[- ]sponsored )?(?:sponsorship|immigration)|h-?1b[^.]{0,40}(?:cannot|can't|not) be supported|do not provide visa (?:assistance|support)|must be (?:legally )?authori[sz]ed to work .{0,60}without|not sponsor(?:ing)? (?:visas|work authorization)|not able to sponsor)/;
  if (noSponsor.test(s)) return 'No sponsorship';
  if (/(offers sponsorship|visa sponsorship (?:is |are )?(?:available|provided|offered)|will sponsor|we (?:do )?sponsor visas|we sponsor|sponsorship (?:is )?available|h-?1b sponsor|open to sponsor|can sponsor|relocation and visa|visa support (?:is )?(?:available|provided|offered)|(?:provide|offer)s? visa support)/m.test(s)) return 'Sponsors visa';
  return 'Not stated';
}
/** "May sponsor" wording (R-4.1-12, unsure): sponsorship in some cases only. */
export const maySponsor = (text = '') => /\b(?:may|might|could) (?:be able to )?(?:offer |provide |consider )?(?:visa )?sponsor|sponsorship (?:may|might|could) be (?:available|offered|considered|provided)|sponsorship[^.]{0,40}\b(?:case[- ]by[- ]case|exceptional candidates|for some roles|in some cases)\b|\b(?:case[- ]by[- ]case|exceptional candidates)[^.]{0,40}sponsor/i.test(String(text).slice(0, 15000));

/**
 * Where the work is done, only as stated (R-4.1-14, RULES.md D20): a title tag ("(Remote)", "Hybrid"), then the
 * location field's words, then a sentence about this role in its role, requirement or location lines ("This role is
 * hybrid", "3 days a week in the office"), then the source's own remote flag. A higher one beats a lower one. Never
 * "On-site" only because a location exists, and never from the company's own text ("remote-first company").
 * Otherwise "Not stated".
 */
const MODE_OF = s => (/\bhybrid\b/.test(s) ? 'Hybrid' : /\b(remote|remotely|anywhere|work from home|wfh|telecommute)\b/.test(s) ? 'Remote' : /\b(on-?site|in[- ]office|in[- ]person|office[- ]based)\b/.test(s) ? 'On-site' : '');
const MODE_LINE = [
  ['Hybrid', /\b(?:this (?:is a )?(?:role|position|job) is hybrid|hybrid (?:role|position|work|schedule|model|working)|(?:\d|one|two|three|four) days? (?:a|per) week (?:in|at|from) (?:the |our )?office|(?:\d|one|two|three|four) days? in (?:the |our )?office|in[- ]office (?:\d|one|two|three|four) days|\(hybrid\)|work(?:ing)? hybrid)\b/],
  ['Remote', /\b(?:(?:this|the) (?:role|position|job) is (?:fully |100% )?remote|(?:fully|100%) remote (?:role|position|job)|remote (?:role|position|job)\b(?! (?:within|in) )|you (?:can|will) work (?:fully )?remotely|work from anywhere)\b/],
  ['On-site', /\b(?:(?:this|the) (?:role|position|job) is (?:fully |100% )?(?:on-?site|in[- ]office|in[- ]person)|(?:on-?site|in[- ]office|in[- ]person) (?:role|position|job)|(?:fully|5 days|five days) (?:on-?site|in[- ]office|in the office)|work(?:ing)? (?:on-?site|in[- ]person|from (?:our|the) office) (?:full[- ]time|every day|5 days)|location\s*:\s*on-?site)\b/],
];
export function workModeOf(location = '', text = '', remote, title = '') {
  const tag = String(title).toLowerCase().match(/\((hybrid|remote|on-?site|in[- ]office)\)|\b(hybrid|remote|onsite|on-site)\b/)?.[0];
  if (tag) return MODE_OF(tag) || 'Not stated';
  const said = foreignModeWord(title); if (said) return said; // "(híbrido)", "Télétravail" (R-4.1-25)
  const l = String(location).toLowerCase();
  const fromLoc = MODE_OF(l) || foreignModeWord(location); if (fromLoc) return fromLoc;
  // sentences in the role, requirement and location lines (never the company's own text or benefits)
  if (text) {
    const lang = readingLanguage(text); const own = lang && foreignMode(lang, text); if (own) return own;
    const lines = sectionsOf(text).filter(x => x.kind === 'role' || x.kind === 'required' || x.kind === 'optional' || /^\s*(?:location|work(?:place)? (?:type|mode|model)|where)\s*:/i.test(x.line)).map(x => x.line.toLowerCase()).join('\n').slice(0, 15000);
    for (const [mode, re] of MODE_LINE) if (re.test(lines)) return mode;
    const loc = lines.match(/^\s*(?:location|work(?:place)? (?:type|mode|model))\s*:\s*([^\n]+)/m)?.[1]; if (loc && MODE_OF(loc)) return MODE_OF(loc);
  }
  if (remote === true) return 'Remote';
  return 'Not stated';
}

export function degreesOf(text = '') {
  const hint = text.match(/Degrees?:\s*([^\n]+)/i)?.[1] || '';
  const s = (hint + ' ' + text.slice(0, 8000)).toLowerCase();
  const out = new Set();
  if (/\b(bachelor'?s?|b\.s\.|b\.sc|bsc\b|b\.tech|btech\b|b\.e\.|undergraduate degree|4-year degree|four-year degree)/.test(s)) out.add("Bachelor's");
  if (/\b(master'?s(?! of none)|m\.s\.|\bms (?:in|degree|\/)|m\.tech|mtech\b|msc\b|m\.sc|mba\b|graduate degree)/.test(s) && !/scrum master|master (?:data|plan|schedule|service)/.test(s.match(/.{0,20}master.{0,20}/)?.[0] || '')) out.add("Master's");
  if (/\b(ph\.?d|doctorate|doctoral)/.test(s)) out.add('PhD');
  if (/\b(no degree (?:required|needed|necessary)|degree (?:is )?not required|without a degree|don'?t need a degree|self-taught (?:engineers )?welcome|bootcamp grads? welcome)/.test(s)) out.add('No degree required');
  return [...out];
}

// Rough FX to USD so pay can be filtered on one scale. Displayed values stay in original currency.
const FX = { usd: 1, '$': 1, eur: 1.08, '€': 1.08, gbp: 1.27, '£': 1.27, inr: 0.012, '₹': 0.012, rs: 0.012, cad: 0.73, aud: 0.66, sgd: 0.75, chf: 1.13, php: 0.017, zar: 0.055, jpy: 0.0067, pln: 0.25, sek: 0.095, nok: 0.095, dkk: 0.145, nzd: 0.6, aed: 0.27 };
// A currency written as a word: "42.000 Euro", "4 808 zł". '' = a name that several currencies share (kroner, francs, pesos),
// or one there is no rate for here: no pay is counted then, where an amount with no currency at all is taken for dollars.
const MONEY = new Map();
for (const [code, words] of [
  ['eur', 'euro|euros'], ['pln', 'zł|zl|złoty|złotych|złote|zloty|zlotych|zlote'], ['gbp', 'pound|pounds|pounds sterling|pound sterling|british pounds|sterling|livres sterling|libras esterlinas'],
  ['chf', 'franken|schweizer franken|zwitserse frank|swiss francs|swiss franc|francs suisses|franchi svizzeri|francos suizos|francos suíços|sfr'], ['sek', 'kronor|svenska kronor|swedish kronor|swedish krona|swedish kroner|schwedische kronen'],
  ['nok', 'norske kroner|norwegian kroner|norwegian krone|norwegische kronen'], ['dkk', 'danske kroner|danish kroner|danish krone|dänische kronen'], ['inr', 'rupees|indian rupees|rupee'], ['cad', 'canadian dollars'], ['aud', 'australian dollars'], ['sgd', 'singapore dollars'], ['nzd', 'new zealand dollars'],
  ['', 'kr|kroner|kronen|krone|krona|couronnes|frank|franc|francs|franchi|francos|peso|pesos|reais|kč|korun|forint|lei|yen|yuan|rubles|ringgit|baht|dirham|dirhams|riyals|naira|shillings|egyptian pounds|pakistani rupees|sri lankan rupees|hong kong dollars|taiwan dollars'],
]) for (const w of words.split('|')) MONEY.set(w, code);
// A dollar sign with a country's letters before it ("CA$150K", "MX$640K"); null: no rate here. "US$" and a bare "$" are US dollars.
const DOLLARS = { us: 'usd', c: 'cad', ca: 'cad', can: 'cad', cdn: 'cad', a: 'aud', au: 'aud', aus: 'aud', nz: 'nzd', s: 'sgd', sg: 'sgd', mx: null, mex: null, hk: null, nt: null, tw: null, r: null, cl: null, clp: null, col: null, cop: null, ar: null, ars: null, rd: null };
const MONEY_WORD = new RegExp(`(?<![a-z\u00c0-\u017f])(?:${[...MONEY.keys()].sort((a, b) => b.length - a.length).join('|')})(?![a-z\u00c0-\u017f])`);
// Codes with no rate here whose pay is not shown either; pay in any other currency without a rate is shown as the posting writes it.
const NOT_SHOWN = new Set('sar qar kwd hkd cny brl mxn krw myr thb idr vnd ngn kes egp try'.split(' '));
/**
 * -> { min, max } in USD thousands per year, or null. `toShow`: only asked whether this is pay worth showing as written
 * (src/enrich.mjs cleanSalary), which it can be in a currency that no rate here can turn into dollars.
 */
export function payOf(salary = '', intern = false, toShow = false) {
  if (!salary) return null;
  let s = plainAmounts(salary).toLowerCase().replace(/,/g, '').replace(/\s+/g, ' ');
  if (/(\d\s*(?:m|b|bn|billion|trillion)\b(?! ?per)|raised|funding|aum|valuation)/.test(s) && !/(lakh|lpa|crore|cr\b)/.test(s)) return null;
  const code = s.match(/\b(usd|eur|gbp|inr|cad|aud|sgd|chf|php|zar|jpy|pln|sek|nok|dkk|nzd|aed|sar|qar|kwd|hkd|cny|brl|mxn|krw|myr|thb|idr|vnd|ngn|kes|egp|try|czk|huf|ron|isk|bgn|uah|pkr|lkr|bdt|clp|cop|ars|twd|ils)\b/)?.[1];
  if (code && !(code in FX) && (!toShow || NOT_SHOWN.has(code))) return null; // a currency we can't convert: don't guess
  const letters = code ? '' : s.match(/(?:\b([a-z]{1,3}))?\$/)?.[1], dollar = DOLLARS[letters]; // the first sign's letters: the first amounts are the ones read
  if (dollar === null && (!toShow || letters === 'r')) return null; // reais, Mexican pesos: no rate here
  let cur = code || dollar || s.match(/(\brs\b\.?|[$€£₹])/)?.[1]?.replace('.', '') || '';
  if (!cur) { const w = s.match(MONEY_WORD)?.[0]; if (w && !(cur = MONEY.get(w)) && (!toShow || w === 'reais')) return null; }
  if (/\d(?:euro|z[łl])/.test(s)) s = s.replace(/(\d)(euros?|z[łl])/g, '$1 $2'); // "1000euro", "31.40zł"
  cur ||= '$';
  if (/\b(lpa|lakhs?|crores?|cr)\b/.test(s)) cur = 'inr';
  const unitRe = /(\d+(?:\.\d+)?)[ \t]?(k|lpa|lakhs?|l|crores?|cr|mn|million)?\b/g;
  let nums = [...s.matchAll(unitRe)].map(m => ({ v: parseFloat(m[1]), u: m[2] || '' })).filter(x => x.v >= 1);
  const lastUnit = [...nums].reverse().find(x => x.u)?.u || '';
  nums = nums.map(x => ({ ...x, u: x.u || (x.v < 1000 ? lastUnit : '') })); // "12-18 LPA", "$120-150k"
  const val = ({ v, u }) => u === 'k' ? v * 1e3 : /^(l|lpa|lakh|lakhs)$/.test(u) ? v * 1e5 : /^(cr|crore|crores)$/.test(u) ? v * 1e7 : /^(mn|million)$/.test(u) ? v * 1e6 : v;
  const vals = nums.map(val).filter(v => v >= 10).slice(0, 2);
  if (!vals.length) return null;
  let mult = 1;
  if (/(\/|per|an?)\s*(hour|hr)\b|hourly|\/h\b/.test(s)) mult = 2080; else if (/(\/|per|an?)\s*(month|mo)\b|monthly|p\.?m\.?\b/.test(s)) mult = 12; else if (/(\/|per|an?)\s*week|weekly/.test(s)) mult = 52;
  const fx = FX[cur] ?? 1;
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (lo > 0 && hi / lo >= 6) return null; // placeholder ranges like "$1K–$100K"
  if (mult === 1 && hi < 1000) { if (lo >= 15 && hi <= 150 && FX[cur] >= 0.5 && vals.length === 2) mult = 2080; else return null; } // "$45 - $60" reads as hourly; a bare "$180" or "$15" is ambiguous
  if (mult === 1 && !intern && hi * (FX[cur] ?? 1) < 10000) return null; // a bare "$1,500" with no period isn't a salary we can trust
  if (mult === 1 && intern && hi >= 1000 && hi * (FX[cur] ?? 1) <= 15000) mult = 12; // intern stipends like "$5K–$7.5K" are monthly
  const toK = v => Math.round(v * mult * fx / 1000);
  const r = { min: toK(lo), max: toK(hi) };
  return r.min > 0 && r.max < 1500 ? r : null;
}

export function termsOf(text = '') {
  const hint = text.match(/Terms?:\s*([^\n]+)/i)?.[1];
  const src = hint || text.slice(0, 400);
  return [...new Set([...src.matchAll(/\b(Summer|Fall|Winter|Spring)\s*(20\d\d)/gi)].map(m => `${m[1][0].toUpperCase()}${m[1].slice(1).toLowerCase()} ${m[2]}`))];
}

/** Compute all deep attributes for a job record (always recomputed; cheap). */
export function deepAttributes(job) {
  const text = job.description || '';
  const k = classify(job);
  const yrs = yearsOf(job.title, text);
  // what a posting in another language says about who may apply (R-4.1-25); the English words are looked for as well
  const lang = readingLanguage(text); const permit = lang ? foreignPermit(lang, text) : null;
  const visa = lang && foreignCitizenship(lang, job)?.k === 'citizen' ? 'Citizens only' : permit && permit.v !== 'must' ? permit.v : visaOf(`${job.title}\n${lang ? englishLines(text) : text}`);
  return {
    specialty: k.kind, field: k.field, cs: k.cs, csWhy: k.why,
    yearsMin: yrs?.min ?? null, yearsMax: yrs?.max ?? null, yearsSure: yrs?.sure || null, yearsQuote: yrs?.quote || '', yearsByDegree: yrs?.byDegree || null,
    yearsImplied: yrs ? null : yearsImplied(job.title, text, job.level),
    visa,
    workMode: workModeOf(job.location || '', text, job.remoteBy === 'source' ? job.remote : undefined, job.title),
    degrees: degreesOf(text),
    pay: payOf(job.salary, job.type === 'Internship'),
    terms: termsOf(text),
  };
}
