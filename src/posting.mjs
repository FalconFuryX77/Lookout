// What a posting states, read once per posting by fixed rules (no AI), for the rules that compare it with a person
// (public/outcome.mjs). The result is small ("posting facts", pf) so it travels with every role to the window and the
// extension, and the outcome is worked out the same way everywhere.
//
// pf: {
//   rd   1 when Lookout holds at least 300 characters of the posting's text (R-4.1-02); otherwise skills are "not known"
//   pl   the places it names, from the location field: [{ t: text, c: country, g: region, r: 1 remote, a: 1 anywhere }]
//   any  1 when the text says it can be done from anywhere, with no limit named
//   wi   the country it says one must already be allowed to work in ('' when none)
//   gy   the graduation years it takes, or absent
//   cz   a stated citizenship or clearance requirement: { k: 'citizen' | 'usperson' | 'clearance', c: country, q: quote }
//   czs  a softer mention (Public Trust, ITAR without a requirement word, a clearance "preferred"): { k, q }
//   dg   a stated degree requirement: { l: 2 bachelor | 3 master | 4 PhD, q: quote, alt: 1 when "or equivalent experience" }
//   yp   1 when the years it asks for are only preferred ("ideally 8+ years"); yq the quote
//   lg   languages it requires (r) or prefers (p): { r: ['German'], p: ['French'] }
//   up   1 when it says the role is unpaid
//   nice skills named only on "nice to have / a plus / preferred" lines
//   sp   1 when it says it sponsors visas; msp 1 when it only may ("in some cases"); rl 1 when it offers relocation
//   yu   1 when the years were read outside the requirement lines (unsure); yd the years by degree ({ 2: 10, 3: 4 })
//   jr   1 when it states a junior level in a role line, or only a maximum of 2 years or fewer
//   en   1 when it asks that you are still enrolled as a student
//   wl   the language it is written in, when not English
//   gn   1 when the graduation year came only from a "New Grad 2027" title (R-4.5-07)
//   gr   a grade it asks for: { v, s: 4 | 10 | 100, q, p: 1 when only preferred } (R-4.5-15)
//   sn   it asks that you start now ("immediate joiners", "join within 15 days"): { q } (R-4.5-16)
//   pg   a programme for one group: { k: 'return' | 'school' | 'veteran' | 'women', q, x: 1 when it rules out graduates } (R-4.5-18)
// }
// Readers that wait for later work say so beside them (the rule ID they wait for).
import { COUNTRY_PATTERN, countryName, countryOfWord, mayWorkIn } from './countries.mjs';
import { US_STATES, US_STATE_NAMES, inferCountry } from './enrich.mjs';
import { LANGUAGES, languageName } from '../public/outcome.mjs';
import { sectionsOf } from '../public/skills.mjs';
import { maySponsor } from './taxonomy.mjs';
import { readingLanguage, textLanguage, englishLines } from '../public/languages.mjs';
import { foreignPermit, foreignCitizenship, foreignDegree, foreignEnrolled, foreignLanguages, foreignUnpaid } from './foreign.mjs';

export const TEXT_READ = 300;
const clip = (s, n = 160) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t; };
// sentences, not cut after "U.S." or an initial
const sentencesNow = text => String(text || '').slice(0, 12000).split(/(?<=[.!?;])(?<!\b[A-Z]\.)(?<!\be\.g\.)(?<!\bi\.e\.)\s+|\n+|\s•\s/).map(s => s.trim()).filter(Boolean);
const cutMemo = new Map(); // the readers below cut the same lines one after another
function sentences(text) { let r = cutMemo.get(text); if (!r) { r = sentencesNow(text); if (cutMemo.size > 400) cutMemo.clear(); cutMemo.set(text, r); } return r; }

// ---------------------------------------------------------------- places (R-4.1-15, for the location field)
// regions a posting may name instead of countries (public/countries.mjs REGIONS says which countries each holds)
const REGION_RE = [
  [/\b(?:eu|eea|european union)\b/i, 'EU'], [/\bemea\b/i, 'EMEA'], [/\beurope\b|\beuropean\b/i, 'Europe'], [/\bdach\b/i, 'DACH'], [/\bnordics?\b/i, 'Nordics'], [/\bbenelux\b/i, 'Benelux'],
  [/\bapac\b|\basia[- ]?pacific\b/i, 'APAC'], [/\basia\b/i, 'Asia'], [/\bmiddle east\b|\bmena\b/i, 'Middle East'], [/\bafrica\b/i, 'Africa'],
  [/\blatam\b|\blatin america\b|\bsouth america\b/i, 'LATAM'], [/\bnorth america\b/i, 'North America'], [/\bamericas\b/i, 'Americas'],
];
// cities and countries src/enrich.mjs only reads as a region ("Europe (other)"), or not at all
const CITY = [
  ['Spain', /\b(?:spain|madrid|barcelona|valencia|seville|malaga|málaga)\b/i], ['Portugal', /\b(?:portugal|lisbon|lisboa|porto|braga)\b/i], ['Ireland', /\b(?:ireland|dublin|cork|galway|limerick)\b/i],
  ['Poland', /\b(?:poland|warsaw|warszawa|krak[oó]w|wroc[lł]aw|gda[nń]sk|pozna[nń]|[lł][oó]d[zź]|katowice)\b/i], ['Sweden', /\b(?:sweden|stockholm|gothenburg|göteborg|malm[oö])\b/i],
  ['Switzerland', /\b(?:switzerland|zurich|zürich|geneva|genève|lausanne|basel|bern|zug)\b/i], ['Italy', /\b(?:italy|milan|milano|rome|roma|turin|torino|bologna|naples)\b/i],
  ['Austria', /\b(?:austria|vienna|wien|graz|linz)\b/i], ['Denmark', /\b(?:denmark|copenhagen|aarhus)\b/i], ['Estonia', /\b(?:estonia|tallinn|tartu)\b/i], ['Finland', /\b(?:finland|helsinki|espoo|tampere|oulu)\b/i],
  ['Belgium', /\b(?:belgium|brussels|bruxelles|antwerp|ghent)\b/i], ['Czech Republic', /\b(?:czech|czechia|prague|praha|brno)\b/i], ['Norway', /\b(?:norway|oslo|bergen|trondheim)\b/i],
  ['Romania', /\b(?:romania|bucharest|cluj|iasi|iași|timisoara)\b/i], ['Greece', /\b(?:greece|athens|thessaloniki)\b/i], ['Hungary', /\b(?:hungary|budapest|debrecen)\b/i],
  ['Lithuania', /\b(?:lithuania|vilnius|kaunas)\b/i], ['Latvia', /\b(?:latvia|riga)\b/i], ['Luxembourg', /\bluxembourg\b/i], ['Slovakia', /\b(?:slovakia|bratislava)\b/i], ['Slovenia', /\b(?:slovenia|ljubljana)\b/i],
  ['Croatia', /\b(?:croatia|zagreb|split)\b/i], ['Bulgaria', /\b(?:bulgaria|sofia|plovdiv)\b/i], ['Cyprus', /\b(?:cyprus|limassol|nicosia)\b/i], ['Malta', /\bmalta\b/i], ['Iceland', /\b(?:iceland|reykjavik)\b/i],
  ['Serbia', /\b(?:serbia|belgrade|novi sad)\b/i], ['Ukraine', /\b(?:ukraine|kyiv|kiev|lviv|kharkiv|odesa|dnipro)\b/i], ['Georgia', /\btbilisi\b/i], ['Armenia', /\b(?:armenia|yerevan)\b/i], ['Turkey', /\b(?:turkey|türkiye|istanbul|ankara|izmir)\b/i],
  ['Brazil', /\b(?:brazil|brasil|s[aã]o paulo|rio de janeiro|belo horizonte|curitiba|porto alegre|florian[oó]polis|recife|campinas)\b/i], ['Mexico', /\b(?:m[eé]xico|ciudad de m[eé]xico|cdmx|guadalajara|monterrey|quer[eé]taro|puebla|tijuana)\b/i],
  ['Colombia', /\b(?:colombia|bogot[aá]|medell[ií]n|cali|barranquilla)\b/i], ['Argentina', /\b(?:argentina|buenos aires|c[oó]rdoba|rosario)\b/i], ['Chile', /\b(?:chile|santiago de chile)\b/i],
  ['Peru', /\b(?:peru|perú|lima)\b/i], ['Uruguay', /\b(?:uruguay|montevideo)\b/i], ['Costa Rica', /\bcosta rica\b/i],
  ['Philippines', /\b(?:philippines|manila|makati|taguig|cebu|quezon city|pasig)\b/i], ['Malaysia', /\b(?:malaysia|kuala lumpur|penang|cyberjaya)\b/i], ['Thailand', /\b(?:thailand|bangkok)\b/i],
  ['Vietnam', /\b(?:vietnam|viet nam|ho chi minh|hanoi|da nang)\b/i], ['Indonesia', /\b(?:indonesia|jakarta|bandung|surabaya|bali)\b/i], ['Taiwan', /\b(?:taiwan|taipei|hsinchu|taichung)\b/i],
  ['Saudi Arabia', /\b(?:saudi arabia|riyadh|jeddah|dammam|neom)\b/i], ['Qatar', /\b(?:qatar|doha)\b/i], ['New Zealand', /\b(?:new zealand|auckland|wellington|christchurch)\b/i],
  ['Pakistan', /\b(?:pakistan|karachi|lahore|islamabad)\b/i], ['Bangladesh', /\b(?:bangladesh|dhaka)\b/i], ['Sri Lanka', /\b(?:sri lanka|colombo)\b/i], ['Nepal', /\b(?:nepal|kathmandu)\b/i],
  ['Nigeria', /\b(?:nigeria|lagos|abuja)\b/i], ['Kenya', /\b(?:kenya|nairobi)\b/i], ['South Africa', /\b(?:south africa|cape town|johannesburg|pretoria|durban)\b/i], ['Egypt', /\b(?:egypt|cairo|alexandria)\b/i], ['Morocco', /\b(?:morocco|casablanca|rabat)\b/i],
];
const REMOTE_WORD = /\b(?:remote|remotely|work from home|wfh|telecommute|home[- ]based|distributed|anywhere|worldwide)\b/i;
const ANYWHERE_WORD = /\b(?:anywhere|worldwide|world[- ]wide|global(?:ly)?|any country|all countries|international)\b/i;
const US_WORD = /\bU\.?S\.?A?\b(?![a-z])|\bUnited States\b|\bAmerica\b/;
const US_REMOTE_STATE = /\b(?:remote|us|usa)\s*[-–,:]\s*(?:AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC)\b/i;
// Georgia is a country and a US state. The country only where the text makes it plain: a Georgian city, "Georgia (country)",
// "Republic of Georgia", or a place of its own in a list of countries (georgiaAmong). In every other place it is the state.
const GEORGIA = /\b(?:tbilisi|batumi|kutaisi|rustavi|sakartvelo)\b|\bgeorgia\s*\(\s*(?:the\s+)?(?:country|europe|caucasus)\s*\)|\brepublic of georgia\b/i;
const bareCountry = t => countryOfWord(String(t).replace(/^\s*remote\s*[-–,:]?\s*/i, '').trim());
/** Is a bare "Georgia" in this list of places the country? Yes when two others are bare countries too (the United States aside) and none is a US state or city. */
function georgiaAmong(parts) {
  const all = parts.map(p => { const names = p.split(/\s*,\s*/).filter(Boolean); return names.every(bareCountry) ? names.map(bareCountry) : null; }); const named = new Set(all.flat().filter(c => c && c !== 'Georgia' && c !== 'United States'));
  return named.size >= 2 && !parts.some((p, i) => !all[i] && inferCountry(p) === 'United States');
}
/**
 * A city that shares its name with one abroad, by what is written after it: 'us' for one in a US state ("Vienna, VA",
 * "Dublin, Ohio"), 'own' when the letters are the country's own ("Medellín, CO"), '' for all others, also when a country
 * follows the letters ("Barcelona, CT, ES").
 */
const STATE_AFTER = new RegExp(`^\\s*,\\s*(${US_STATES})\\b(?:\\s*,\\s*([A-Za-z.]{2,})\\b)?`), STATE_NAME_AFTER = new RegExp(`^\\s*,\\s*${US_STATE_NAMES.source.replace(/^\\b/, '')}`, 'i');
function cityIn(part, m, name) {
  const next = part.slice(m.index + m[0].length), s = next.match(STATE_AFTER); if (!s) return STATE_NAME_AFTER.test(next) ? 'us' : '';
  const after = s[2] && countryOfWord(s[2]); if (after && after !== 'United States') return ''; return countryOfWord(s[1]) === name && !after ? 'own' : 'us';
}
const COUNTRY_WORDS = new RegExp(`(?:^|[^a-z])(${COUNTRY_PATTERN})(?![a-z])`, 'gi');
/** The countries one part of a location names (most name one). `georgia`: a bare "Georgia" in it is the country. */
function countriesIn(part, georgia = false) {
  const out = new Set(); let own = false;
  if (/\bgeorgia\b/i.test(part) ? GEORGIA.test(part) || georgia : GEORGIA.test(part)) { out.add('Georgia'); part = part.replace(/\b(?:republic of )?georgia\b(?:\s*\([^)]*\))?/gi, ' '); }
  const c = inferCountry(part); part = part.replace(/\bnew (?:south wales|mexico)\b/gi, ' '); // states, not the countries in their names
  const named = countryName(c);
  if (named) out.add(named);
  for (const [name, re] of CITY) { const m = re.exec(part); if (!m) continue; const how = countryOfWord(m[0]) === name ? '' : cityIn(part, m, name); if (how !== 'us') out.add(name); if (how === 'own') own = true; }
  if (own && !US_WORD.test(part)) out.delete('United States'); // ("CO" there is Colombia, not Colorado)
  // "Remote (US/Canada)", "Remote - US or UK": every country named in words
  for (const m of part.matchAll(COUNTRY_WORDS)) {
    const w = m[1]; if (/^(?:us|uk)$/i.test(w) && w !== w.toUpperCase()) continue; // "us" in running words is not the US
    if (/^georgia$/i.test(w) && out.has('United States')) continue; // the US state
    const n = countryOfWord(w); if (n) out.add(n);
  }
  if (US_WORD.test(part)) out.add('United States');
  if (US_REMOTE_STATE.test(part)) out.add('United States'); // "Remote-MO", "US-CA"
  // a lowercase feed code at the end ("Vilnius, lt")
  const iso = part.match(/,\s*([a-z]{2})\s*$/)?.[1]; if (iso && !out.size) { const n = countryOfWord(iso); if (n) out.add(n); }
  return [...out];
}
/** Every place a role names in its location field, each as countries, a region, and whether it is remote. */
export function placesOf(job) {
  const loc = String(job.location || '').trim();
  const parts = loc ? loc.split(/\s*(?:;|\||\s\/\s|\s+or\s+|·|\n)\s*/i).map(s => s.trim()).filter(Boolean) : [];
  const out = [], georgia = /\bgeorgia\b/i.test(loc) && georgiaAmong(parts);
  for (let i = 0; i < parts.length; i++) {
    const t = parts[i];
    // "Gurugram, India · Hybrid", "Israel · Remote": a bare work mode belongs to the place before it
    if (/^(?:remote|hybrid|on-?site|in[- ]office|onsite|wfh)(?:\s+(?:job|role|position|first|friendly|ok))?$/i.test(t) && out.length) {
      if (/remote|wfh/i.test(t)) for (const p of out.filter(p => p.t === parts[i - 1])) p.r = 1;
      continue;
    }
    const r = REMOTE_WORD.test(t) ? 1 : 0;
    const a = r && ANYWHERE_WORD.test(t) && !/\b(?:in|within|from)\s+(?:the\s+)?(?:us|u\.s|usa|united states|uk|canada|europe|eu|india)\b/i.test(t) ? 1 : 0;
    const cs = countriesIn(t.replace(/\bremote\b/ig, ' '), georgia);
    let g = '';
    if (!cs.length) for (const [re, name] of REGION_RE) if (re.test(t)) { g = name; break; }
    if (cs.length > 1) for (const c of cs) out.push({ t, c, r, a: 0 });
    else out.push({ t, c: cs[0] || '', g, r, a: cs.length || g ? 0 : a });
  }
  // no location, but the source marks it remote
  if (!out.length && job.workMode === 'Remote') out.push({ t: 'Remote', c: '', g: '', r: 1, a: 0 });
  return out.map(p => Object.fromEntries(Object.entries(p).filter(([, v]) => v)));
}
/** The countries a role is in, when every place it names is in a country Lookout knows; else none (never a guess). */
export function roleCountries(job) { const pl = placesOf(job || {}); return pl.length && pl.every(p => p.c) ? [...new Set(pl.map(p => p.c))] : []; }
const ANY_TEXT = /\b(?:work from anywhere|work remotely from anywhere|remote from anywhere|from anywhere in the world|anywhere in the world|we hire (?:globally|worldwide|from anywhere)|hire (?:people )?from anywhere|location[- ]independent|open to candidates (?:worldwide|globally|from anywhere|anywhere)|fully remote,? (?:worldwide|global))\b/i;
/** Does the text say the role can be done from anywhere, without naming a limit right after? */
export function anywhereText(text) {
  const s = String(text || '').slice(0, 15000); const m = ANY_TEXT.exec(s); if (!m) return false;
  const after = s.slice(m.index + m[0].length, m.index + m[0].length + 60);
  if (/^\s*,?\s*(?:in|within|across|from)\s+(?:the\s+)?(?:world|globe)\b/i.test(after)) return true; // "anywhere in the world"
  return !/^\s*,?\s*(?:in|within|across|inside|from)\s+[A-Za-z]/i.test(after) && !/^\s*\((?!worldwide|global)/i.test(after);
}

// ---------------------------------------------------------------- what a posting plainly requires (moved from src/fit.mjs)
// Two things a person plainly either has or not, read from the posting's own words: which graduation years it takes,
// and the right to work in a named country. Read conservatively: a year counts only when the posting ties it to
// graduating ("will graduate in 2028", "class of 2028 or 2029", "2028 graduates", "graduating between December 2027
// and June 2028"), never a start date or a posting date, and any wording that widens it ("by", "before", "or earlier",
// "or later", "start") means no years are read at all. (R-4.5-07's further readings wait for step 7.)
const GRAD_WORD = /\b(?:graduat(?:e|es|ing|ion)|class of|grad date|grad year)\b/g;
const GRAD_BEFORE = /\b((?:20\d\d)(?:\s*(?:,|\/|or|and|&|-|–)\s*20\d\d)*)\s+(?:grads?|graduates)\b/g;
const WIDENS = /\b(?:by|before|after|prior to|no later than|or earlier|or later|or sooner|within|since|until|start(?:s|ing)?|between \d+ and \d+ years|ago|last \d+|past \d+)\b/;
const YEAR = /\b20\d\d\b/g;
function yearsIn(seg) {
  const ys = (seg.match(YEAR) || []).map(Number);
  if (ys.length >= 2 && /\bbetween\b|\d\s*[-–]\s*(?:[a-z]+\s+)?20\d\d|\bthrough\b|\bto\b/.test(seg)) { const lo = Math.min(...ys), hi = Math.max(...ys); if (hi - lo <= 4) return Array.from({ length: hi - lo + 1 }, (_, i) => lo + i); }
  return ys;
}
/** The graduation years a posting names, sorted, or null when it names none (or says it in a way that widens them). */
// Indian wording (R-4.5-07): "2026 batch", "batch of 2025", "2025/2026 passouts", "year of passing (YOP): 2026"
const BATCH = /\b((?:20\d\d)(?:\s*(?:,|\/|or|and|&|-|–)\s*20\d\d)*)\s+(?:batch(?:es)?|pass[- ]?outs?|passed[- ]?outs?)\b|\b(?:batch(?:es)?|pass[- ]?outs?|passed[- ]?out|year\s+of\s+passing(?:\s*\(yop\))?|yop)\s*(?:of|in|:|-|–)?\s*((?:20\d\d)(?:\s*(?:,|\/|or|and|&|-|–)\s*20\d\d)*)\b/g;
export function gradYearsOf(text) {
  const s = String(text || '').toLowerCase().replace(/\s+/g, ' ');
  if (!/graduat|class of|grads?\b|batch|pass[- ]?out|passed[- ]?out|year of passing|\byop\b/.test(s)) return null;
  const years = new Set();
  for (const m of s.matchAll(GRAD_WORD)) {
    const word = m[0];
    if (/^graduate$/.test(word) && /^ (?:program|programme|scheme|role|position|engineer|developer|intake|opportunit|student|degree|school|level|hire|trainee)/.test(s.slice(m.index + word.length, m.index + word.length + 14))) continue; // "graduate programme 2026": a scheme's name
    if (word === 'graduates' && !/^ (?:in|of) 20\d\d/.test(s.slice(m.index + word.length, m.index + word.length + 9))) continue; // "recent graduates" alone names no year
    const seg = s.slice(m.index + word.length, m.index + word.length + 70).split(/[.;!?)\n]|, (?!20\d\d|or 20\d\d|and 20\d\d)/)[0];
    const ys = yearsIn(seg); if (!ys.length) continue;
    if (WIDENS.test(seg)) return null;
    // "since graduation in 2019", "after graduating in 2027": a point in time, not the class the posting takes
    if (/\b(?:since|after|before|upon|on|following|post|prior to|from|years? (?:of|since))\s*-?\s*$/.test(s.slice(Math.max(0, m.index - 20), m.index))) return null;
    for (const y of ys) years.add(y);
  }
  for (const m of s.matchAll(GRAD_BEFORE)) { const before = s.slice(Math.max(0, m.index - 25), m.index); if (WIDENS.test(before)) return null; for (const y of yearsIn(m[1])) years.add(y); }
  for (const m of s.matchAll(BATCH)) { const before = s.slice(Math.max(0, m.index - 25), m.index); if (WIDENS.test(before)) return null; for (const y of yearsIn(m[1] || m[2])) years.add(y); }
  const out = [...years].filter(y => y >= 2000 && y <= 2100).sort((a, b) => a - b);
  return out.length ? out : null;
}
// "must be (legally) authorized / eligible to work in the US", "must have the right to work in the UK", "only consider
// candidates who are authorized to work in Canada", "work authorization in Germany is required"
const AUTH_WORDS = String.raw`(?:currently\s+|already\s+|fully\s+|lawfully\s+|legally\s+|permanently\s+|otherwise\s+)*(?:authori[sz]ed|eligible|entitled|permitted|allowed)\s+to\s+(?:legally\s+)?(?:live\s+and\s+)?work\s+(?:(?:full[- ]time|permanently|lawfully|legally)\s+)?in`;
const IN_COUNTRY = `\\s+(?:the\\s+)?(${COUNTRY_PATTERN})(?![a-z])`;
const WORK_RIGHT = [
  new RegExp(String.raw`(?:must|required\s+to|need\s+to|needs\s+to|will\s+need\s+to|have\s+to|has\s+to|should)\s+(?:be\s+)?${AUTH_WORDS}${IN_COUNTRY}`, 'g'),
  new RegExp(String.raw`(?:must|required\s+to|need\s+to|needs\s+to|will\s+need\s+to|should)\s+(?:have|hold|possess)\s+(?:the\s+|a\s+|full\s+|valid\s+|existing\s+|current\s+|unrestricted\s+|permanent\s+)*(?:legal\s+)?(?:right|authori[sz]ation|eligibility)\s+to\s+work\s+in${IN_COUNTRY}`, 'g'),
  new RegExp(String.raw`only\s+(?:consider|accept|hire|employ|able\s+to\s+consider)[^.]{0,60}?(?:${AUTH_WORDS}|(?:right|authori[sz]ation)\s+to\s+work\s+in)${IN_COUNTRY}`, 'g'),
  new RegExp(String.raw`(?:right|authori[sz]ation|eligibility)\s+to\s+work\s+in${IN_COUNTRY}\s+(?:is\s+)?(?:required|essential|mandatory|a\s+must)`, 'g'),
];
const OR_COUNTRY = new RegExp(String.raw`^\s*(?:,|or|and|/)\s*(?:the\s+)?(?:${COUNTRY_PATTERN})(?![a-z])`);
/**
 * The country a posting says one must already be allowed to work in, or ''. A sentence that offers a way round it
 * ("or be willing to be sponsored", "unless", "we sponsor") does not count; nor does any of it when the posting says it
 * sponsors visas. With no such sentence, a posting that says it does not sponsor visas needs the right to work in the
 * country the role is in. (Regions and lists, R-4.5-05's fixes, wait for step 7.)
 */
export function workRightOf(job) {
  const s = String(job.description || '').toLowerCase().replace(/\s+/g, ' ');
  if (job.visa === 'Sponsors visa') return '';
  // a posting in another language (R-4.1-25): the country it names, or the one country the role is in
  const lang = readingLanguage(job.description || ''); const permit = lang ? foreignPermit(lang, job.description) : null;
  if (permit?.v === 'must') { const at = [...new Set(placesOf(job).map(p => p.c).filter(Boolean))]; const c = permit.c || (at.length === 1 ? at[0] : ''); if (c) return c; }
  if (s.includes('work') && /authori[sz]|eligib|right to work|entitled|permitted|allowed to/.test(s)) {
    for (const re of WORK_RIGHT) for (const m of s.matchAll(re)) {
      const a = s.lastIndexOf('. ', m.index); const b = s.indexOf('. ', m.index + m[0].length);
      const sentence = s.slice(a < 0 ? 0 : a, b < 0 ? s.length : b);
      if (/\b(?:or|unless)\b[^.]{0,80}\b(?:sponsor|visa)/.test(sentence) && !/without[^.]{0,40}sponsor/.test(sentence)) continue;
      if (/\b(?:will|can|may|do|does|are able to|happy to|able to) (?:provide |offer )?(?:visa )?sponsor/.test(sentence) && !/\b(?:not|n't|unable|cannot)\b/.test(sentence)) continue;
      // a list of countries ("in the US or Canada") is a choice, not one country
      if (OR_COUNTRY.test(s.slice(m.index + m[0].length, m.index + m[0].length + 30))) continue;
      const c = countryOfWord(m[1]); if (c) return c;
    }
  }
  if (job.visa === 'No sponsorship' && job.country && countryName(job.country)) return countryName(job.country);
  return '';
}

// ---------------------------------------------------------------- citizenship and clearance (R-4.1-12, R-4.5-06)
const NO_CLEARANCE = /\b(?:no|not|without)\s+(?:a\s+|an\s+|any\s+)?(?:active\s+)?(?:security\s+)?clearance\s+(?:is\s+|will be\s+)?(?:required|needed|necessary)|clearance\s+(?:is\s+)?not\s+(?:required|needed|necessary)|does\s+not\s+require\s+(?:a\s+|an\s+|any\s+)?(?:security\s+)?clearance|no\s+(?:security\s+)?clearance\s+needed/gi;
const NOT_CLEARANCE = /\bsecrets?\s+(?:management|manager|store|storage|scanning|detection|vault|rotation)|\bkeep(?:ing)?\s+secrets\b|\bapi\s+secrets?\b|\bcitizen\s+(?:developer|science|data|journalis)|\bbpss\b|\bbackground\s+(?:check|screening|verification)s?\b|\bsecret\s+sauce\b/gi;
const PREFER = /\b(?:prefer(?:red|ably)?|a\s+plus|is\s+a\s+bonus|bonus|nice\s+to\s+have|ideal(?:ly)?|desir(?:ed|able)|advantage(?:ous)?|helpful|beneficial)\b/i;
const REQUIRE = /\b(?:must|required|requires?|requirement|mandatory|need(?:s|ed)?\s+to|only|eligib\w*|able\s+to\s+obtain|ability\s+to\s+obtain|obtain\s+and\s+maintain|active|current(?:ly)?\s+(?:hold|possess)|hold(?:s|ing)?|possess)\b/i;
const CLEARANCES = [
  // [pattern, country, what it is]
  [/\b(?:ts\s*\/\s*sci|top[- ]secret|ts\/sci|sci\s+eligib\w*|full[- ]scope\s+poly(?:graph)?|ci\s+poly(?:graph)?|polygraph)\b/i, 'United States'],
  [/\b(?:secret|confidential)\s+(?:security\s+)?clearance\b|\bclearance\s*(?:level)?\s*:\s*(?:secret|top secret)\b|\b(?:dod|doe|us|u\.s\.)\s+(?:security\s+)?clearance\b|\b(?:q|l)\s+clearance\b|\bactive\s+(?:secret|ts)\b/i, 'United States'],
  [/\b(?:sc|dv)\s+(?:clearance|cleared|level)\b|\b(?:sc|dv)[- ]cleared\b|\bdeveloped\s+vetting\b|\bsecurity\s+check\s+\(sc\)/i, 'United Kingdom'],
  [/\bnv[12]\b|\bnegative\s+vetting\b|\bagsva\b|\bbaseline\s+(?:security\s+)?clearance\b/i, 'Australia'],
  [/\b(?:canadian|government\s+of\s+canada|gc)\s+(?:reliability|secret|enhanced\s+reliability)\b|\breliability\s+(?:status|clearance)\b/i, 'Canada'],
];
const CITIZEN = [
  [/\bu\.?\s?s\.?\s+persons?\b|\b(?:u\.?\s?s\.?\s+)?citizens?\s+or\s+(?:lawful\s+)?permanent\s+residents?\b|\bgreen\s+card\s+holders?\b/i, 'United States', 'usperson'],
  [/\bu\.?\s?s\.?\s+citizen(?:ship|s)?\b|\bunited\s+states\s+citizen(?:ship|s)?\b|\bamerican\s+citizen(?:ship|s)?\b|\bus\s+citizens?\s+only\b/i, 'United States', 'citizen'],
  [/\b(?:uk|british)\s+(?:citizen|national)s?(?:hip)?\b/i, 'United Kingdom', 'citizen'],
  [/\baustralian\s+citizen(?:s|ship)?\b/i, 'Australia', 'citizen'],
  [/\bcanadian\s+citizen(?:s|ship)?\b/i, 'Canada', 'citizen'],
  [/\b(?:german|indian|french|israeli|singapore(?:an)?|japanese)\s+citizen(?:s|ship)?\b/i, null, 'citizen'],
];
const ADJ = { german: 'Germany', indian: 'India', french: 'France', israeli: 'Israel', singapore: 'Singapore', singaporean: 'Singapore', japanese: 'Japan' };
const CZ_WORDS = /clearance|citizen|u\.?\s?s\.?\s+person|itar|export|polygraph|secret|public trust|nv[12]|vetting|green card|reliability/i;
const ITAR = /\bitar\b|\bexport[- ]control(?:led|s)?\b|\bear\b(?=[^a-z]*(?:regulation|controlled|99))/i;
/** A stated citizenship or clearance requirement ({ k, c, q }), or a softer mention ({ soft: { k, q } }), or null. */
export function citizenshipOf(job) {
  const lang = readingLanguage(job.description || ''); if (lang) { const f = foreignCitizenship(lang, job); if (f) return f; } // R-4.1-25
  const raw = `${job.title || ''}. ${job.location || ''}.\n${lang ? englishLines(job.description) : job.description || ''}`;
  if (!CZ_WORDS.test(raw)) return null; // most postings say nothing of the kind: no need to read them by sentence
  const text = raw.replace(NO_CLEARANCE, ' ').replace(NOT_CLEARANCE, ' ');
  let soft = null;
  for (const s of sentences(text)) {
    if (!/clearance|citizen|u\.?\s?s\.?\s+person|itar|export|polygraph|secret|public trust|nv[12]|vetting|green card|reliability/i.test(s)) continue;
    // "US citizenship/visa not required", "citizenship is not a requirement": says no requirement
    if (/\bnot\s+(?:required|needed|necessary|a\s+requirement)\b|\bno\s+(?:\w+\s+){0,2}(?:required|needed)\b|\bregardless\s+of\s+citizenship\b/i.test(s)) continue;
    const pref = PREFER.test(s);
    for (const [re, c] of CLEARANCES) if (re.test(s)) {
      if (pref) soft ||= { k: 'clearance-preferred', q: clip(s) }; else return { k: 'clearance', c, q: clip(s) };
    }
    if (/\bpublic\s+trust\b/i.test(s)) { soft ||= { k: 'trust', q: clip(s) }; continue; }
    // a security clearance with no level named: needs a requirement word
    if (/\bsecurity\s+clearance\b|\bclearance\s+(?:is\s+)?required\b|\bclearable\b|\bclearance\s+eligib/i.test(s)) {
      if (pref) soft ||= { k: 'clearance-preferred', q: clip(s) };
      else if (REQUIRE.test(s)) return { k: 'clearance', c: /\b(?:uk|united kingdom|british)\b/i.test(s) ? 'United Kingdom' : /\baustralia/i.test(s) ? 'Australia' : /\bcanad/i.test(s) ? 'Canada' : 'United States', q: clip(s) };
    }
    for (const [re, c, k] of CITIZEN) if (re.test(s)) {
      const country = c || ADJ[(s.match(/\b(german|indian|french|israeli|singaporean|singapore|japanese)\s+citizen/i)?.[1] || '').toLowerCase()] || '';
      if (!country) continue;
      if (pref) { soft ||= { k: 'citizen-preferred', q: clip(s) }; continue; }
      if (REQUIRE.test(s) || /\bonly\b/i.test(s)) return { k, c: country, q: clip(s) };
    }
    if (ITAR.test(s)) { if (REQUIRE.test(s) && /\bu\.?\s?s\.?\s+person|citizen|permanent resident|green card/i.test(s)) return { k: 'usperson', c: 'United States', q: clip(s) }; soft ||= { k: 'itar', q: clip(s) }; }
  }
  return soft ? { soft } : null;
}

// ---------------------------------------------------------------- degree asked (R-4.1-13, R-4.5-09)
const DEG = [
  [4, /\bph\.?\s?d\b|\bdoctorate\b|\bdoctoral\s+degree\b|\bd\.?phil\b/i],
  [3, /\bmaster'?s?\b(?!\s+(?:data|plan|schedule|service|class|craft|list|key|branch|node))|\bm\.\s?s\.?(?=\s|,|\/|$)|\bms\s+(?:in|degree|or)\b|\bms(?=\s*(?:,|\/)\s*(?:or\s+)?(?:ph\.?\s?d|bs|b\.?sc|ba)\b)|\bm\.?sc\b|\bm\.?eng\b|\bm\.?\s?tech\b|\bmba\b|\bgraduate\s+degree\b|\badvanced\s+degree\b/i],
  [2, /\bbachelor'?s?\b|\bb\.\s?s\.?(?=\s|,|\/|$)|\bbs\s+(?:in|degree|or)\b|\bbs(?=\s*(?:,|\/))|\bb\.?sc\b|\bb\.?\s?tech\b|\bb\.?\s?e\.?(?=\s+(?:in|degree)|\s*\/)|\bb\.?eng\b|\bb\.?a\.?(?=\s+(?:in|degree))|\bundergraduate\s+degree\b|\b(?:4|four)[- ]year\s+degree\b/i],
];
const DEG_REQUIRE = /\b(?:required|require[sd]?|must|minimum|need(?:ed|s)?|mandatory|essential|currently\s+pursuing|currently\s+enrolled|enrolled\s+in|pursuing|you\s+(?:have|hold)|holds?\s+a|completed)\b/i;
const DEG_NOT_ROLE = /\b(?:our\s+team|founders?|founded|we\s+are|our\s+(?:engineers|researchers|people)|alumni|backed\s+by|team\s+of|graduates?\s+from)\b/i;
const OR_EXPERIENCE = /\bor\s+(?:equivalent|comparable|related)\s+(?:practical\s+|professional\s+|work\s+|industry\s+|research\s+)?(?:experience|work)\b|\bor\s+equivalent\b|\bequivalent\s+(?:practical\s+)?experience\b/i;
const DEG_WORDS = /bachelor|master|ph\.?\s?d|doctor|degree|\bb\.?\s?s\b|\bm\.?\s?s\b|b\.?\s?tech|m\.?\s?tech|\bb\.?\s?e\b|b\.?sc|m\.?sc|mba|undergraduate|graduate/i;
const levelsIn = s => DEG.filter(([, re]) => re.test(s)).map(([l]) => l);
/** The lowest degree a posting states as required ({ l, q, alt }), or null. Preferences and lists of options never count. */
export function degreeOf(job) {
  const title = String(job.title || '');
  // a title that names a bachelor's ("Intern Bachelors Embedded Eng", "BS/MS") is open to one, whatever a list says
  if (/\bbachelor'?s?\b|\bundergrad(?:uate)?\b|\b(?:bs|b\.s\.)\s*(?:\/|,|or)/i.test(title)) return null;
  if (/\(ph\.?\s?d\.?\)|\bph\.?\s?d\.?\s+(?:intern|student|candidate|resident|fellow)|\bpost[- ]?doc(?:toral)?\b/i.test(title) && !/\b(?:ms|m\.s\.|master'?s?|bs|bachelor'?s?)\s*(?:\/|or|,)/i.test(title)) return { l: 4, q: clip(title) };
  if (/\b(?:ms|m\.s\.)\s*\/\s*ph\.?\s?d\b|\(m\.?s\.?\)|\bmaster'?s\s+(?:intern|student)\b/i.test(title)) return { l: 3, q: clip(title) };
  // a posting in another language (R-4.1-25): undefined when it says nothing there, null when training below a degree is enough
  const lang = readingLanguage(job.description || ''); if (lang) { const f = foreignDegree(lang, job); if (f !== undefined) return f; }
  let best = null;
  if (!DEG_WORDS.test(job.description || '')) return null;
  // only the role and requirement lines (R-4.1-13): never the company's text, a team biography or a nice-to-have line
  // (a line under a requirements heading is a requirement; a role line needs a requirement word of its own)
  const said = sectionsOf(job.description, { company: job.company }).filter(x => !x.head && (x.kind === 'required' || x.kind === 'role')).flatMap(x => sentences(x.line).map(s => ({ s, req: x.kind === 'required' })));
  for (const { s, req } of said) {
    if (s.length > 400 || (!req && !DEG_REQUIRE.test(s)) || PREFER.test(s) || DEG_NOT_ROLE.test(s)) continue;
    const ls = levelsIn(s); if (!ls.length) continue;
    if (/\b(?:no|not)\s+(?:a\s+)?degree\b|\bdegree\s+(?:is\s+)?not\s+required\b/i.test(s)) return null;
    const l = Math.min(...ls); const alt = OR_EXPERIENCE.test(s) ? 1 : 0;
    // the lowest level the posting requires anywhere decides
    if (!best || l < best.l) best = { l, q: clip(s), ...(alt ? { alt } : {}) };
  }
  return best;
}

// ---------------------------------------------------------------- years asked only as a preference (R-4.1-09, part)
/** Whether the sentence the stored years came from says they are only preferred, with that sentence. */
export function yearsPreferred(job) {
  if (typeof job.yearsMin !== 'number') return null;
  if (!/year|yrs/i.test(job.description || '')) return null;
  const n = job.yearsMin; const re = new RegExp(String.raw`(?:^|[^0-9])${n}\s*(?:\+|plus|or more)?\s*(?:-|–|to)?\s*(?:\d{1,2}\s*)?\+?\s*(?:years?|yrs?)`, 'i');
  for (const s of sentences(job.description)) if (re.test(s)) return { p: PREFER.test(s) ? 1 : 0, q: clip(s) };
  return null;
}

// ---------------------------------------------------------------- languages (R-4.5-14, with the D15 change)
const LANG_ALT = [...LANGUAGES, 'Chinese', 'Bahasa'].join('|');
const MORE_LANGS = new RegExp(String.raw`^(?:\s*(?:,|and|&|or|/)\s*(?:${LANG_ALT}))+`, 'i'), EACH_LANG = new RegExp(LANG_ALT, 'gi'); // "Fluent German and English"
const LANG_NEED = new RegExp(String.raw`\b(?:(?:fluent|fluency|native|business[- ]level|professional[- ]level|proficien(?:t|cy)|excellent|strong|full)\s+(?:(?:written|verbal|spoken)\s+(?:and\s+(?:written|verbal|spoken)\s+)?)?(?:command\s+of\s+|knowledge\s+of\s+|skills?\s+in\s+|in\s+)?(${LANG_ALT})|(${LANG_ALT})\s*(?:\(|-|–)?\s*(?:speaking|speaker|fluent|native|\(?c1|\(?c2|b2)|bilingual\s*(?:in\s*)?\(?\s*(${LANG_ALT}))\b`, 'gi');
const canonLang = languageName;
const LANG_HINT = /speak|fluen|native|bilingual|proficien|\bc1\b|\bc2\b|\bb2\b|business[- ]level|command of/i;
/** Human languages a posting requires ({ r }) or only prefers ({ p }), from its title and sentences. */
export function languagesOf(job) {
  const r = new Set(), p = new Set();
  const lang = readingLanguage(job.description || ''); if (lang) return foreignLanguages(lang, job); // R-4.1-25 (it reads the English lines of such a posting too)
  if (!LANG_HINT.test(`${job.title || ''}\n${job.description || ''}`)) return null;
  for (const s of [String(job.title || ''), ...sentences(job.description)]) {
    if (!/speak|fluen|native|bilingual|proficien|c1|c2|b2|business[- ]level|command of|written|verbal/i.test(s)) continue;
    if (/\bfor\s+the\s+[A-Za-z]+\s+market\b/i.test(s) && !/speak|fluen|native/i.test(s)) continue;
    LANG_NEED.lastIndex = 0;
    for (const m of s.matchAll(LANG_NEED)) {
      const l = canonLang(m[1] || m[2] || m[3]); if (!l) continue; // "Chinese" reads as Mandarin
      (PREFER.test(s) ? p : r).add(l);
      // a list after it: "Fluent German and English", "native Spanish, Portuguese or Italian"
      const tail = s.slice(m.index + m[0].length).match(MORE_LANGS)?.[0] || '';
      for (const w of tail.match(EACH_LANG) || []) { const x = canonLang(w); if (x) (PREFER.test(s) ? p : r).add(x); }
    }
  }
  for (const x of r) p.delete(x);
  return r.size || p.size ? { ...(r.size ? { r: [...r] } : {}), ...(p.size ? { p: [...p] } : {}) } : null;
}

// ---------------------------------------------------------------- unpaid (R-4.5-17)
const UNPAID = /\(unpaid\)|\bunpaid\s+(?:internship|intern|position|role|opportunity|volunteer|work)\b|\btype:\s*unpaid\b|\bthis\s+(?:is\s+an?\s+|internship\s+is\s+|role\s+is\s+|position\s+is\s+)?unpaid\b|\bno\s+stipend\b|\bwithout\s+(?:a\s+)?stipend\b/i;
export const unpaidOf = job => foreignUnpaid(job, readingLanguage(job.description || '')) || UNPAID.test(`${job.title || ''}\n${String(job.description || '').slice(0, 6000)}`) && !/\bunpaid\s+(?:leave|time off|parental|vacation|break)\b/i.test(String(job.title || '')) ? 1 : 0;

// ---------------------------------------------------------------- nice-to-have skills (only where one line says so)
// A skill is "nice to have" when every line naming it says it is a plus, preferred or nice to have. Reading whole
// sections (a "Nice to have" heading and the lines under it) waits for step 8 (R-4.1-01).
const NICE_LINE = /\b(?:nice[- ]to[- ]have|is\s+a\s+plus|are\s+a\s+plus|a\s+plus\b|bonus|preferred|desirable|ideally|would\s+be\s+great|good\s+to\s+have|not\s+required)\b/i;
const escRe = t => String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function niceSkillsOf(job) {
  if (!(job.skills || []).length || !NICE_LINE.test(job.description || '')) return [];
  const lines = String(job.description || '').split(/\n|(?<=[.!?;])\s+|\s•\s/);
  const nice = lines.filter(l => NICE_LINE.test(l)); if (!nice.length) return [];
  const rest = [String(job.title || ''), ...lines.filter(l => !NICE_LINE.test(l))].join('\n');
  const niceText = nice.join('\n'); const out = [];
  for (const sk of job.skills || []) {
    const n = typeof sk === 'string' ? sk : sk?.name; if (!n || n.length < 2) continue;
    const re = new RegExp(`(?:^|[^a-z0-9+#.])${escRe(n)}(?![a-z0-9+#])`, 'i');
    if (re.test(niceText) && !re.test(rest)) out.push(n);
  }
  return out;
}

const RELOCATION = /\brelocation\s+(?:assistance|support|package|bonus|help|is\s+(?:provided|available|offered))|\bwe\s+(?:will\s+)?(?:help\s+(?:you\s+)?)?relocate\b|\bvisa\s+(?:and|&)\s+relocation\b|\brelocation\s+(?:and|&)\s+visa\b/i;
/** How many characters of its own text Lookout holds for a posting: everything but its company part (R-4.1-02). */
export function ownTextLength(job) {
  const d = String(job.description || ''); if (!d.trim()) return 0;
  return sectionsOf(d, { company: job.company }).filter(x => x.kind !== 'company').reduce((n, x) => n + x.line.length + 1, 0);
}
// "Currently enrolled", "returning to school after the internship" (R-4.5-08): the posting asks that you are still a student
const ENROLLED = /\b(?:currently enrolled|must be (?:currently )?enrolled|enrolled (?:in|at) (?:a|an|your)\b[^.]{0,40}\b(?:degree|program|programme|university|college)|currently pursuing (?:a|an|your)\b|must be (?:currently )?pursuing|returning to (?:school|university|college|your studies)|return to (?:school|university|college) (?:after|following)|continuing (?:your )?(?:studies|education) after|enrolled student|active student status)\b/i;
// (in a posting whose language is not read by itself: a short one, or one mostly in English)
const ENROLLED_ABROAD = /\b(?:convention de stage|immatrikul\w*|eingeschrieben)\b/i;
export function enrolledOf(job) {
  const lang = readingLanguage(job.description || ''); if (lang && foreignEnrolled(lang, job)) return 1; // R-4.1-25
  const own = `${job.title || ''}\n${sectionsOf(job.description || '', { company: job.company }).filter(x => x.kind !== 'company').map(x => x.line).join('\n').slice(0, 12000)}`;
  return ENROLLED.test(own) || (!lang && ENROLLED_ABROAD.test(own)) ? 1 : 0;
}
/**
 * The language a posting is written in, when it is not English (R-4.5-14): by the words of its own part, without the
 * company's story, which is often in English above a job in another language (public/languages.mjs).
 */
export function postingLanguage(job) {
  const own = sectionsOf(job.description || '', { company: job.company }).filter(x => x.kind !== 'company').map(x => x.line).join(' ');
  return own.length < TEXT_READ ? readingLanguage(job.description || '') : textLanguage(own);
}
// ---------------------------------------------------------------- the smaller person rules (R-4.5-07, 15, 16, 18)
// read only from the role's own lines (never the company's part, its benefits or its equal-opportunity paragraph)
// (a short line read as a heading, "Minimum 8.0 CGPA", is kept: it says the thing itself)
const ownLines = job => sectionsOf(job.description || '', { company: job.company }).filter(x => x.kind !== 'company' && x.kind !== 'pay');
/** "New Grad 2027", "2027 New Grad", "New Graduate '27" in a title: that graduation year (never "New Grad (2027 Start)"). */
const NEW_GRAD = /\bnew[- ]?grad(?:uate)?s?\b\s*[-–(,:]?\s*(?:'|’)?(20\d\d|\d\d)\b(?!\s*(?:start|intake|cohort|program))|\b(20\d\d)\s*[-–]?\s*new[- ]?grad(?:uate)?s?\b/i;
export function newGradYearOf(title) { const m = String(title || '').match(NEW_GRAD); if (!m) return null; const y = Number(m[1] || m[2]); return y < 100 ? 2000 + y : y; }
// grades (R-4.5-15): "Minimum 3.0 GPA (required)", "8.0 CGPA and above", "60% throughout", "above 60% marks"; test scores say nothing
const G_REQ = /\b(?:minimum|min\.?|at\s+least|above|over|or\s+(?:above|higher|more|better)|and\s+above|required|requires?|must|cut[- ]?off|no\s+less\s+than|not\s+less\s+than)\b|\+|>=?|≥/i;
const GPA_AFTER = /\b(c\.?\s?g\.?\s?p\.?\s?a\.?|gpa|cpi)\b\s*(?:of|:|-|–|>=?|≥)?\s*(?:at\s+least\s+|minimum\s+(?:of\s+)?|above\s+)?(\d(?:\.\d{1,2})?)(?:\s*(?:\/|out\s+of)\s*(10|4|5)(?:\.0+)?)?/i;
const GPA_BEFORE = /(?<![\d.])(\d(?:\.\d{1,2})?)\s*(\+)?\s*(?:(?:\/|out\s+of)\s*(10|4|5)(?:\.0+)?\s*)?(?:or\s+(?:above|higher|more|better)\s+)?(?:cumulative\s+)?(c\.?\s?g\.?\s?p\.?\s?a\.?|gpa|cpi)\b/i;
// a percentage counts only when it is about marks: "60% throughout", "70% aggregate", "above 60% marks", "marks of 65%"
const PCT_NEAR = /(?<![\d.])(\d{2}(?:\.\d{1,2})?)\s*%\s*(?:\+\s*)?(?:or\s+(?:above|more|higher)\s+)?(?:marks|aggregate|throughout|in\s+(?:all|each|10th|12th|x|xii|graduation|academics|ug|pg|b\.?\s?tech|b\.?e\.?|degree|bachelor'?s|engineering)|and\s+above\s+(?:in|throughout)|cgpa\s+equivalent)\b|\b(?:marks|aggregate|percentage|academics|academic\s+record)\b[^.%]{0,30}?(?<![\d.])(\d{2}(?:\.\d{1,2})?)\s*%/i;
/** The grade a posting asks for: { v, s: 4 | 10 | 100, q, p: 1 when only preferred }, or null. */
export function gradeOf(job) {
  if (!/gpa|cpi|%/i.test(job.description || '')) return null;
  for (const { line, kind } of ownLines(job)) for (const s of sentences(line)) {
    if (s.length > 400) continue;
    const pref = kind === 'optional' || PREFER.test(s);
    let m = s.match(GPA_AFTER), v = 0, sc = 0;
    if (m) { v = Number(m[2]); sc = m[3] ? Number(m[3]) : v <= 4 ? 4 : v <= 10 ? 10 : 0; }
    else if ((m = s.match(GPA_BEFORE))) { v = Number(m[1]); sc = m[3] ? Number(m[3]) : v <= 4 ? 4 : v <= 10 ? 10 : 0; }
    if (m && sc && v > 0 && v <= sc && (G_REQ.test(s) || pref)) return { v, s: sc, q: clip(s), ...(pref ? { p: 1 } : {}) };
    const pm = s.match(PCT_NEAR); const n = pm ? Number(pm[1] || pm[2]) : 0;
    if (n >= 40 && n <= 100 && (G_REQ.test(s) || /throughout|aggregate|cut[- ]?off/i.test(s) || pref)) return { v: n, s: 100, q: clip(s), ...(pref ? { p: 1 } : {}) };
  }
  return null;
}
// start now (R-4.5-16): "immediate joiners", "start ASAP", "join within 15 days", "notice period of 30 days or less"
const START_NOW = /\bimmediate(?:ly)?\s+(?:joiners?|joining|start(?:ers?)?|availability)\b|\bjoin(?:ing)?\s+immediately\b|\bstart\s+(?:asap|immediately|right\s+away)\b|\bavailable\s+to\s+(?:start|join)\s+(?:immediately|asap|right\s+away)\b|\bcan\s+(?:start|join)\s+(?:immediately|asap)\b|\bjoin(?:ing)?\s+within\s+(\d{1,2})\s+days\b|\bnotice\s+period\s+(?:of\s+)?(?:up\s+to\s+|less\s+than\s+|under\s+|max(?:imum)?\s+(?:of\s+)?|<\s*)?(\d{1,2})\s+days?\b/i;
/** A sentence asking that the person start now: { q }, or null. */
export function startNowOf(job) {
  if (!/immediate|asap|join|notice|right away/i.test(job.description || '')) return null;
  for (const { line } of ownLines(job)) for (const s of sentences(line)) { const m = s.match(START_NOW); if (!m) continue; const n = m[1] || m[2]; if (n && Number(n) > 30) continue; return { q: clip(s) }; }
  return null;
}
// programmes for one group (R-4.5-18): a returnship (the title says so, or a sentence says this role is one; a line
// welcoming returners to an ordinary role is not), a programme for school leavers, one for veterans (never the
// equal-opportunity paragraph's "veterans"), one for women
const RETURN_TITLE = /\breturnships?\b|\breturn[- ]to[- ]work\b|\bcareer\s+re-?(?:start|launch|turn)(?:ers?)?\b|\b(?:career|work)\s+returners?\b/i;
const RETURN = /\b(?:this|our|the)\s+(?:\d+[- ](?:week|month)\s+)?(?:paid\s+)?(?:returnship|return[- ]to[- ]work\s+(?:programme|program))\b|\b(?:programme|program|role|position|opportunity)\s+(?:is\s+)?(?:designed\s+)?for\s+(?:people|professionals|candidates|engineers|those)\s+(?:who\s+are\s+)?returning\s+(?:to\s+(?:work|the\s+workforce)\s+)?after\s+a\s+(?:career\s+)?break\b/i;
const VETERAN = /\b(?:veterans?|military)\s+(?:programme|program|fellowship|internship|apprenticeship|hiring\s+program|transition\s+program)\b|\bskillbridge\b|\b(?:programme|program|fellowship|internship|role|position|opportunity)\s+(?:is\s+)?(?:designed\s+|only\s+)?(?:for|open\s+to)\s+(?:transitioning\s+)?(?:service\s+members|veterans|military\s+spouses)\b|\b(?:open|limited|restricted)\s+(?:only\s+)?to\s+(?:military\s+)?veterans\b/i;
const WOMEN = /\b(?:programme|program|fellowship|internship|role|position|opportunity|scholarship)\s+(?:is\s+)?(?:only\s+)?(?:for|open\s+to)\s+women\b|\bwomen[- ]only\b|\bfemale\s+candidates\s+only\b|\bonly\s+(?:for\s+)?women\s+(?:candidates|applicants)\b/i;
const SCHOOL_LEAVER = /\bschool[- ]leavers?\b/i;
const NO_DEGREE = /\bmust\s+not\s+(?:already\s+)?(?:hold|have)\s+a\s+(?:university\s+|bachelor'?s\s+)?degree\b|\bgraduates\s+are\s+not\s+eligible\b|\bnot\s+(?:already\s+)?(?:hold|have)\s+a\s+(?:university\s+)?degree\b|\bnot\s+(?:be\s+)?a\s+(?:university\s+)?graduate\b/i;
const NOT_PROGRAMME = /\bveteran\s+status\b|protected\s+veteran|disabled\s+veteran|affirmative\s+action|individuals\s+with\s+disabilities|equal\s+(?:employment\s+)?opportunit|\beeo\b|regardless\s+of|without\s+regard|vevraa|ofccp|\bwelcome\b/i;
/** A programme for one group: { k: 'return' | 'school' | 'veteran' | 'women', q, x: 1 when it rules out graduates }, or null. */
export function programmeOf(job) {
  const t = String(job.title || ''); const d = String(job.description || '');
  if (!RETURN_TITLE.test(t) && !SCHOOL_LEAVER.test(t) && !/returnship|returning|school[- ]leaver|veteran|military|skillbridge|service members|women|female/i.test(d)) return null;
  const lines = ownLines(job).map(x => x.line);
  const hit = (re, titleRe = re) => { if (titleRe.test(t)) return clip(t); for (const l of lines) for (const s of sentences(l)) if (re.test(s) && !NOT_PROGRAMME.test(s)) return clip(s); return ''; };
  let q;
  if ((q = hit(RETURN, RETURN_TITLE))) return { k: 'return', q };
  if ((q = hit(SCHOOL_LEAVER))) return { k: 'school', q, ...(lines.some(l => NO_DEGREE.test(l)) ? { x: 1 } : {}) };
  if ((q = hit(VETERAN))) return { k: 'veteran', q };
  if ((q = hit(WOMEN))) return { k: 'women', q };
  return null;
}
const memo = new WeakMap();
/** What was read from this role, while the fields it hangs on are the same (the text by its length, the skills by their number). */
const memoOf = job => { const m = memo.get(job); return m && m.n === String(job.description || '').length && m.title === job.title && m.location === job.location && m.visa === job.visa && m.min === job.yearsMin && m.sure === job.yearsSure && m.skills === (job.skills || []).length && m.mode === job.workMode ? m.pf : null; };
/** The facts of a role read at an earlier start (src/readings.mjs), so it is not read again while it stays as it is. */
export const rememberPosting = (job, pf) => { memo.set(job, { n: String(job.description || '').length, title: job.title, location: job.location, visa: job.visa, min: job.yearsMin, sure: job.yearsSure, skills: (job.skills || []).length, mode: job.workMode, pf }); };
/** Does Lookout hold the posting's own text (R-4.1-02)? The same answer as readPosting(job).rd, without reading the rest. */
export const hasOwnText = job => { const pf = memoOf(job); return pf ? pf.rd === 1 : ownTextLength(job) >= TEXT_READ; };
/** Every fact above for one role, read once per posting text (the window asks for it for every role). */
export function readPosting(job) {
  const known = memoOf(job); if (known) return known;
  const d = String(job.description || '');
  const pf = {};
  if (ownTextLength(job) >= TEXT_READ) pf.rd = 1;
  const pl = placesOf(job); if (pl.length) pf.pl = pl;
  if (anywhereText(d)) pf.any = 1;
  const wi = workRightOf(job); if (wi) pf.wi = wi;
  const gy = gradYearsOf(`${job.title || ''}. ${d}`); if (gy) pf.gy = gy;
  else { const ng = newGradYearOf(job.title); if (ng) { pf.gy = [ng]; pf.gn = 1; } } // "New Grad 2027" in the title (R-4.5-07)
  const gr = gradeOf(job); if (gr) pf.gr = gr;
  const sn = startNowOf(job); if (sn) pf.sn = sn;
  const pg = programmeOf(job); if (pg) pf.pg = pg;
  const cz = citizenshipOf(job); if (cz?.soft) pf.czs = cz.soft; else if (cz) pf.cz = cz;
  const dg = degreeOf(job); if (dg) pf.dg = dg;
  // the years asked, as the reader found them (R-4.1-09): only preferred, or unsure (outside the requirement lines)
  if (job.yearsSure) { if (job.yearsSure === 'preferred') pf.yp = 1; else if (job.yearsSure === 'unsure') pf.yu = 1; if (job.yearsQuote) pf.yq = job.yearsQuote; }
  else { const yp = yearsPreferred(job); if (yp?.p) pf.yp = 1; if (yp?.q) pf.yq = yp.q; }
  if (job.yearsByDegree) pf.yd = job.yearsByDegree;
  // a stated maximum with no minimum ("up to 2 years"), or a junior level said in a role line ("entry-level"): the
  // posting says what level it wants (R-4.5-11)
  if ((typeof job.yearsMax === 'number' && job.yearsMax <= 2 && typeof job.yearsMin !== 'number') || (job.yearsImplied && job.yearsImplied.max <= 1)) pf.jr = 1;
  const lg = languagesOf(job); if (lg) pf.lg = lg;
  const wl = postingLanguage(job); if (wl) pf.wl = wl;
  if (unpaidOf(job)) pf.up = 1;
  if (enrolledOf(job)) pf.en = 1;
  // nice-to-have skills: those the reader found only on nice-to-have lines (R-4.1-01, D2)
  const nice = (job.skills || []).some(s => s && typeof s === 'object' && 'where' in s) ? job.skills.filter(s => s?.where === 'optional' && s.sure !== false).map(s => s.name) : niceSkillsOf(job);
  if (nice.length) pf.nice = nice;
  if (job.visa === 'Sponsors visa') pf.sp = 1;
  else if (maySponsor(d)) pf.msp = 1; // "may sponsor in some cases" (R-4.5-05): a check for the person
  if (RELOCATION.test(d)) pf.rl = 1;
  rememberPosting(job, pf);
  return pf;
}
export { mayWorkIn };
