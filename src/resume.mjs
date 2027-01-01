// Résumé import, entirely on this computer: file -> lines (src/doctext.mjs) -> profile fields.
// The lines arrive with what the page showed about them (size, bold, list item, columns, a gap above), and this
// file decides what they are: which are section headings, where one job or project ends and the next begins, and
// which part of an entry is the title, the employer, the dates. Fixed rules, no AI; nothing is uploaded anywhere.
import { extractSkills } from './enrich.mjs';
import { skillInfo, SKILLS, SKILL_ALIASES } from '../public/skills.mjs';
import { readDoc, textDoc } from './doctext.mjs';
import { countryFromPhone, countryName } from './countries.mjs';
import { DEGREES, monthIndex, NOW_WORDS, topEducation, entriesFor, subjectOf, roleLine, eduLine, projectLine, isStudent } from '../public/person.mjs';

export { readDoc };
export function resumeText(buf, filename = '') { return readDoc(buf, filename).text; }

// ───────────────────────────────────────────── section headings
const HEADINGS = {
  education: /^(education|education (?:&|and) (?:training|qualifications?|certifications?|honou?rs|awards|coursework|background|research)|academics?|academic (?:background|details|qualifications?|profile|record|history|credentials)|educational (?:background|qualifications?|details|history)|qualifications?|scholastic achievements?|studies|schooling|formal education|degrees?)$/,
  experience: /^((?:(?:work|professional|relevant|industry|industrial|research|teaching|employment|job|career|technical|engineering|software|internship|academic|other|additional|related|selected|practical|freelance|recent|volunteer (?:&|and) work) ){0,2}(?:(?:&|and) (?:research|teaching|professional|work|leadership) )?experiences?|experience (?:&|and) (?:projects|internships?|employment|leadership)|employment(?: history| record)?|work history|professional history|career (?:history|summary)|internships?|internship experience|internships? (?:&|and) (?:work )?experience|professional background|positions? held|professional appointments?|appointments|work|jobs?|research|teaching|research (?:&|and) teaching)$/,
  skills: /^((?:technical|core|key|relevant|computer|programming|top|professional|it|software|hard|other|additional|language|digital|specialized|specialised)? ?skills?(?: (?:&|and) (?:tools|technologies|interests|abilities|expertise|competenc(?:ies|es)|languages|qualifications|certifications|strengths))?|skills? summary|summary of skills|technical (?:proficienc(?:y|ies)|expertise|stack|summary|strengths|knowledge|background|competenc(?:ies|es))|technologies|tech stack|tools(?: (?:&|and) technologies)?|areas? of expertise|competenc(?:ies|es)|core competenc(?:ies|es)|programming languages?|languages (?:&|and) (?:technologies|tools|frameworks)|technologies (?:&|and) (?:languages|tools)|expertise|proficienc(?:y|ies)|software|toolbox|stack|technical)$/,
  summary: /^(summary|professional summary|executive summary|career summary|profile|professional profile|personal profile|objective|career objective|about(?: me)?|overview|introduction|personal statement|bio|biography|statement|summary of qualifications|career profile)$/,
  projects: /^((?:personal|academic|key|selected|notable|side|technical|course|class|research|major|recent|independent|relevant|software|engineering|featured|other|university|college|hobby|design)? ?projects?(?: (?:&|and) (?:hackathons|research|activities|open source|achievements))?|(?:(?:relevant|academic|selected|technical|personal|other|additional|engineering|software) )?projects? (?:experience|work|highlights)|open[- ]source(?: (?:projects|contributions|work|software))?|side projects|hackathons?|portfolio)$/,
  other: /^(achievements?|accomplishments|awards?(?: (?:&|and) (?:honou?rs|achievements|scholarships|recognitions?|certifications|distinctions))?|honou?rs(?: (?:&|and) awards)?|scholarships?(?: (?:&|and) awards)?|certifications?|certificates|licenses(?: (?:&|and) certifications)?|publications?|selected publications|papers|positions? of responsibility|leadership(?: experience| (?:&|and) (?:activities|involvement|service))?|extra-?curriculars?(?: activities)?|activities|volunteer(?:ing)?(?: experience| work)?|community (?:service|involvement)|coursework|relevant coursework|courses|languages?|interests|hobbies|hobbies (?:&|and) interests|interests (?:&|and) hobbies|references|referees|contact|contact (?:details|information|info)|personal (?:details|information|data|info)|co-?curriculars?|research interests|patents|talks|presentations|conferences|memberships?|affiliations|professional (?:affiliations|memberships|development)|training|trainings|additional information|miscellaneous|misc|strengths|declaration|links|social|profiles|test scores|grants|service|invited talks|press|recognition|involvement|organizations|organisations|clubs|workshops|seminars|key achievements|activities (?:&|and) interests|communication|other|additional|campus involvement|honors|distinctions|fellowships?|what i do|selected data science writing)$/,
};
const HEAD_WORDS = /(experiences?|education|skills?|projects?|summary|history|profile|background|qualifications?|activities|awards?|interests|languages|certifications?|publications?|objective|technical|work|professional|personal|employment|research|teaching|leadership|and)/g;
// a heading with a note after it: "Personal projects (in active development: July 2026 – present)"
const bare = t => String(t).replace(/\s*\([^()]*\)\s*$/, '').trim() || String(t);
/** The kind of section a heading names (education, experience, skills, summary, projects, other), or null. */
export function headingOf(line) {
  let t = bare(line).replace(/[:•|_\-–—=*#]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  // "E D U C A T I O N", set wide: close it up, then put the word breaks back
  if (/^(?:[a-z&] ){3,}[a-z]$/.test(t)) t = t.replace(/ /g, '').replace(HEAD_WORDS, ' $1 ').replace(/\s+/g, ' ').trim();
  if (!t || t.length > 46 || /\d{4}/.test(t)) return null;
  for (const [k, re] of Object.entries(HEADINGS)) if (re.test(t)) return k;
  // some files lose the joined letters "fi" and "fl": "Certi cations", "Pro le"
  if (/[a-z] [a-z]/.test(t)) for (const lig of ['fi', 'fl', 'ff']) { const fixed = t.replace(/([a-z]) ([a-z])/, `$1${lig}$2`); for (const [k, re] of Object.entries(HEADINGS)) if (re.test(fixed)) return k; }
  // "Achievements & Positions of Responsibility", "Skills and Interests": a heading made of two
  const parts = t.split(/\s*(?:&|\/|,|\band\b)\s*/).map(p => p.trim()).filter(Boolean);
  // ...or a known one with something added: "Work Experience & OJT", "Projects & Awards"
  if (parts.length > 1 && parts.length <= 3) { const kinds = parts.map(p => Object.entries(HEADINGS).find(([, re]) => re.test(p))?.[0]); if (kinds.every(Boolean) || (kinds[0] && kinds[0] !== 'other')) return kinds[0]; }
  return null;
}

// ───────────────────────────────────────────── dates
const MON = '\\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b\\.?';
const YEAR = '(?:19|20)\\d{2}';
// "14 May 2025", "May 14, 2025", "May 2025", "Summer 2024", "05/2025", "2025.05", "2025"
const DATE = `(?:(?:(?<![\\d.])[0-3]?\\d(?:st|nd|rd|th)?[ .]+)?${MON}[ ,'’]*(?:[0-3]?\\d(?:st|nd|rd|th)?,? +)?${YEAR}|${YEAR}[ ,]+${MON}|\\b(?:spring|summer|fall|autumn|winter) ${YEAR}|(?<![\\d/.])(?:0?[1-9]|1[0-2])[/.]${YEAR}|${YEAR}[./-](?:0[1-9]|1[0-2])(?!\\d)|(?<![\\d.$€£#])${YEAR}(?![\\d%]|\\.\\d))`;
const NOW = NOW_WORDS;
const RANGE = new RegExp(`(${DATE})\\s*(?:-|–|—|‐|‑|−|~|\\bto\\b|\\btill\\b|\\buntil\\b|\\bthrough\\b)\\s*(${DATE}|${NOW})`, 'i');
const ONE_DATE = new RegExp(DATE, 'i');
const DATE_G = new RegExp(DATE, 'gi');
// (monthIndex: a date as a month count, shared with the profile's own entries in public/person.mjs)
// The dates an entry's heading line carries: a range anywhere, or a single date that ends a column of the line.
function datesIn(l) {
  for (const c of l.cols?.length ? l.cols : [l.t]) { const r = c.match(RANGE); if (r) return { from: r[1], to: r[2], text: r[0] }; }
  for (const c of [...(l.cols?.length ? l.cols : [l.t])].reverse()) {
    const all = [...c.matchAll(DATE_G)]; const m = all.at(-1); if (!m) continue;
    const after = c.slice(m.index + m[0].length).replace(/[\s).,\]]+/g, ''), before = c.slice(0, m.index).replace(/[\s(,\[|·•–—-]+$/, '');
    if (!after && (before.length === 0 || (l.cols?.length || 0) > 1 || /[,|·•–—(-]\s*$/.test(c.slice(0, m.index)) || before.split(/\s+/).length >= 2)) return { from: m[0], to: m[0], text: m[0], single: true };
  }
  return null;
}

// ───────────────────────────────────────────── small helpers
const wordsIn = t => t.split(/\s+/).filter(Boolean).length;
const unbullet = t => String(t).replace(/^•\s*/, '');
function splitList(s, seps = ',') { const out = []; let depth = 0, cur = ''; for (const ch of s) { if (ch === '(' || ch === '[') depth++; else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1); if (!depth && seps.includes(ch)) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out.map(x => x.trim()).filter(Boolean); }
const STACK_LABEL = /^(?:tech(?:nolog(?:y|ies))?(?: stack| used)?|stack|tools?(?: used)?|built (?:with|using)|skills?(?: used)?|frameworks?|environment|keywords|key technologies|languages?(?: used)?)\s*[:–-]\s*/i;
// names the skills vocabulary actually lists (its guesses about unknown words are not used here)
const KNOWN = new Set([...Object.values(SKILLS).flat(), ...Object.keys(SKILL_ALIASES), ...Object.values(SKILL_ALIASES)].map(s => String(s).toLowerCase()));
const techy = x => { const t = x.replace(/\(.*?\)/g, '').trim().toLowerCase(); return KNOWN.has(t) || KNOWN.has(t.replace(/\.js$/, '')) || KNOWN.has(skillInfo(t).canonical.toLowerCase()); };
/** A bound against a runaway file, far above any real résumé: the reader reports when it cut (`cut`), never silently. */
export const SKILL_BOUND = 1000;
// a bare list of technologies under a project or a job: "Flutter, Kotlin, FastAPI, AES-256-GCM"
function isStack(t) {
  if (!t || t.length > 170 || /[.!?]$/.test(t)) return false;
  const items = splitList(t.replace(STACK_LABEL, ''), ',;|·•'); if (items.length < 2) return false;
  if (!items.every(x => x.length <= 34 && wordsIn(x) <= 4)) return false;
  const n = items.filter(techy).length; return n >= 2 && n * 2 >= items.length;
}
// "Pocket Budget | Flutter, Dart, Firebase", "Order API – Kotlin, FastAPI | 2025": a project's (or a job's) name and
// what it was built with on one line (R-4.4-02). The line splits at its first " | ", " - " or spaced dash into a name of
// 1 to 9 words that is not itself a technology, and a list of technologies; a year at the end is the project's year.
// "React | Node.js" and "Flutter, Dart, Firebase" are stack lines, not this. Returns { name, stack, year } or null.
const YEAR_TAIL = /\s*(?:[|·•,–—-]\s*)?\(?((?:19|20)\d{2})(?:\s*[-–—]\s*(?:(?:19|20)\d{2}|present|now))?\)?\s*$/i;
function projHead(t0) {
  const t = unbullet(String(t0 || '')).trim(); if (!t || t.length > 200 || /[.!?]$/.test(t)) return null;
  const ym = t.match(YEAR_TAIL); const body = ym ? t.slice(0, ym.index).trim() : t;
  const m = body.match(/^(.+?)(?:\s*\|\s*|\s+[-–—]\s+)(.+)$/); if (!m) return null;
  const name = m[1].replace(/^[\s,;:|•·–—-]+|[\s,;:|•·–—-]+$/g, '').trim(); const right = m[2].replace(STACK_LABEL, '').trim();
  if (!name || /,/.test(name) || wordsIn(name) > 9 || !/^[A-Z0-9]/.test(name) || techy(name)) return null;
  const items = splitList(right, ',;|·•');
  if (!(isStack(right) || (items.length === 1 && techy(items[0]) && wordsIn(items[0]) <= 3))) return null;
  return { name, stack: items, year: ym ? ym[1] : '' };
}
const ROLE = /\b(creator|maker|governess|engineer|developer|intern|internship|manager|analyst|scientist|researcher|assistant|associate|consultant|designer|lead|leader|director|founder|co-?founder|president|officer|architect|administrator|specialist|coordinator|teacher|instructor|fellow|trainee|programmer|tester|head|vp|chief|cto|ceo|coo|cfo|freelancer?|contractor|technician|tutor|mentor|representative|executive|advisor|adviser|editor|writer|apprentice|postdoc|postdoctoral|professor|lecturer|sde|swe|staff|principal|partner|owner|supervisor|clerk|cashier|server|barista|nurse|accountant|attorney|lawyer|paralegal|recruiter|strategist|planner|producer|operator|agent|ambassador|volunteer|captain|secretary|treasurer|chair|organizer|organiser|maintainer|contributor|student|grader|devops|sre|qa|admin|member|employee|worker|labou?rer|attendant|receptionist|scholar|investigator|ojt|trainer|counsel(?:l)?or|librarian|guard|driver|cook|chef|host|bartender|waiter|waitress|aide|helper|officer|marketer|salesperson|seller|buyer|merchandiser|auditor|bookkeeper|controller|curator|drafter|estimator|inspector|machinist|mechanic|electrician|plumber|welder|carpenter|pilot|surveyor|therapist|pharmacist|physician|doctor|dentist|veterinarian|paramedic|counsel|judge|translator|interpreter|journalist|reporter|photographer|videographer|animator|illustrator|artist|musician|coach|referee|lifeguard|nanny|babysitter|caregiver|janitor|custodian|housekeeper|landscaper|farmer|fisher|miner|soldier|sailor|marine|airman|firefighter|detective)s?\b/i;
const ACTION = /^(?:[A-Z][a-z]+(?:ed|ing)|Led|Built|Wrote|Ran|Won|Made|Grew|Taught|Drove|Oversaw|Spoke|Sold|Held|Kept|Gave|Took|Lead|Responsible|Helped|Use[ds]?|Works?|Create[ds]?|Build|Design|Develop|Manage|Maintain|Implement|Write|Provide[ds]?)\b/;
const DID = /^(?!Certified|Registered|Licensed|Chartered|Accredited|Advanced|Applied|Distributed|Embedded|Integrated|United|Associated|Limited|Unified)(?:[A-Z][a-z]+ed|Led|Built|Wrote|Ran|Won|Made|Grew|Taught|Drove|Oversaw|Spoke|Sold|Held|Kept|Gave|Took)\b/;
const PLACE_END = /(?:,\s*(?:[A-Z]{2}|USA?|U\.S\.A?\.?|UK|U\.K\.|UAE|India|Canada|Germany|France|China|Japan|Singapore|Australia|Netherlands|Ireland|Spain|Italy|Brazil|Mexico|Sweden|Norway|Denmark|Finland|Switzerland|Austria|Belgium|Poland|Portugal|Israel|Korea|South Korea|Taiwan|Hong Kong|New Zealand|South Africa|Nigeria|Kenya|Egypt|Turkey|Russia|Pakistan|Bangladesh|Sri Lanka|Nepal|Indonesia|Malaysia|Thailand|Vietnam|Philippines|Argentina|Chile|Colombia|United States|United Kingdom|England|Scotland|Wales|Remote|Türkiye|S\.? ?Korea|Republic of Korea|Czechia|Greece|Hungary|Romania|Ukraine|Saudi Arabia|Qatar|Peru|Ghana|Morocco|Luxembourg|Estonia|Latvia|Lithuania|Maharashtra|Karnataka|Tamil Nadu|Telangana|Delhi|Gujarat|Kerala|Uttar Pradesh|West Bengal|Rajasthan|Punjab|Haryana|Goa|Assam|Bihar|Odisha|Andhra Pradesh|Madhya Pradesh|California|New York|Texas|Washington|Massachusetts|Ontario|Quebec|British Columbia|[A-Z][a-z]+ (?:Region|Area|Province|County)))$/;
// "Mountain View, CA", "Pune, India": a town and then a state code or a country we know. ("Northwind Cloud, Seattle" is not.)
const isPlace = t => /^(?:remote|hybrid|on-?site)$/i.test(t) || (/^[A-ZÀ-Þ][\wÀ-ÿ.'’-]*(?: [A-ZÀ-Þ][\wÀ-ÿ.'’-]*){0,3}(?:,\s*[A-ZÀ-Þ][\wÀ-ÿ.'’ -]*)?$/.test(t) && !ROLE.test(t) && PLACE_END.test(t) && wordsIn(t) <= 6 && !/\b(?:inc|llc|ltd|corp|university|college|institute|school|labs?|technologies|solutions|systems|group|company|co)\b\.?/i.test(t));

// ───────────────────────────────────────────── links
// Written out ("https://…", "www.…"), or a bare address on a host résumés use ("github.com/…", "asha.dev").
// (Not inside an email address: the lookbehind keeps "asha@mail.dev" from giving "mail.dev".)
const URL_RE = /(?:https?:\/\/|www\.)[^\s|,;)>\]"'<]+|(?<![@\w.-])(?:github\.com|linkedin\.com\/in|gitlab\.com|leetcode\.com|kaggle\.com|behance\.net|dribbble\.com|medium\.com\/@?|(?:[a-z0-9-]+\.)+(?:dev|io|me|app|tech|xyz))\/?[^\s|,;)>\]"'<]*/gi;
const SITE_WORD = '(?:portfolio|website|web site|personal (?:site|website|page|homepage)|home ?page|blog)';
const LABEL_BEFORE = new RegExp(`(?:^|[\\s|•·,(])(?:my )?${SITE_WORD}\\s*(?:[:\\-–—|]\\s*)?\\(?\\s*$`, 'i'); // "Portfolio: asha.dev"
const LABEL_AFTER = new RegExp(`^\\s*\\(\\s*${SITE_WORD}\\s*\\)`, 'i'); // "asha.dev (Portfolio)"
const LABEL_ANY = new RegExp(`\\b${SITE_WORD}\\b`, 'i');
/** One address as the profile keeps it; '' for what is not a link (an email address, a fragment). */
function normUrl(u0) {
  const u = String(u0 || '').trim().replace(/[.,:;!?'"’”]+$/, '');
  if (u.length <= 6 || /^[^/]*@/.test(u.replace(/^https?:\/\//i, ''))) return '';
  const w = /^https?:/i.test(u) ? u : `https://${u}`;
  // LinkedIn adds tracking to the profile link it puts in the file (?lipi=...&licu=...): keep the plain address
  return /linkedin\.com\/in\//i.test(w) ? w.replace(/[?#].*$/, '').replace(/\/$/, '').replace(/^https:\/\/(?!www\.)/i, 'https://www.') : w;
}
export { normUrl };
export const urlKey = u => u.toLowerCase().replace(/^https?:\/\/(?:www\.)?/, '').replace(/\/+$/, '');
/** The links on one line: written in its text, or the file's hyperlinks drawn over it. labelled: the line calls it a site. */
function linkUrlsOf(l) {
  const out = new Map(); const t = l.t || '';
  for (const m of t.matchAll(URL_RE)) {
    // a technology written like an address ("Socket.io") is not a link
    if (!/^(?:https?:\/\/|www\.)/i.test(m[0]) && !m[0].includes('/') && KNOWN.has(m[0].toLowerCase())) continue;
    const url = normUrl(m[0]); if (!url) continue; const key = urlKey(url);
    const labelled = LABEL_BEFORE.test(t.slice(0, m.index)) || LABEL_AFTER.test(t.slice(m.index + m[0].length));
    if (!out.has(key)) out.set(key, { url, key, labelled }); else if (labelled) out.get(key).labelled = true;
  }
  const written = out.size;
  for (const h of l.links || []) {
    const url = normUrl(h); if (!url) continue; const key = urlKey(url);
    // a hyperlink's own words are not known, only its line's: a short line that names a site and shows no address
    if (!out.has(key)) out.set(key, { url, key, labelled: !written && wordsIn(t) <= 8 && LABEL_ANY.test(t) });
  }
  return [...out.values()];
}

// (DEGREES, the levels a degree's words name in order PhD, Master, Bachelor, Diploma, School: public/person.mjs)
/** The level a degree's own words name ("B.Tech in Computer Science" is Bachelor), or '' when they name none. */
export const degreeLevel = t => DEGREES.find(([, re]) => re.test(String(t || '')))?.[0] || '';
const SCHOOL = /(?<![A-Za-zÀ-ÿ])(universit[yé]|universität|université|universidad|università|universiteit|institute|institut|college|school|academy|polytechnic|iit|nit|iiit|bits|iisc|iim|vit|srm|mit|eth|epfl|vidyalaya|vidyapeeth|vidya mandir|hochschule|gymnasium|école|ecole|lycée|lycee|politecnico|conservatory|seminary|caltech|\w+ tech|ucla|ucsd|ucsb|uc berkeley|cmu|nyu|usc|lse|ucl|cbse board|icse board|state board)(?![A-Za-zÀ-ÿ])/i;
const FIELD = /^(?:computer|information|electrical|electronic|mechanical|civil|chemical|software|data|applied|pure|business|economics|mathematics|maths?|physics|chemistry|biology|finance|accounting|marketing|psychology|english|history|philosophy|engineering|science|arts|technology|management|statistics|law|medicine|nursing|design|architecture|communications?|political|international|environmental|industrial|aerospace|biomedical|materials)\b/i;
// a table of education has a row of column labels: which column is which
const EDU_COL = { degree: /^(?:degree|degree ?\/ ?certificate|program(?:me)?|course|qualification|examination|exam|class|certificate|education|standard)s?$/i, school: /^(?:institute|institution|institute ?\/ ?board|board|university|school|college|institute ?\/ ?university|board ?\/ ?university|university ?\/ ?board|school ?\/ ?college|institute ?\/ ?school|name of (?:the )?institut(?:e|ion))s?$/i, grade: /^(?:cgpa|cpi|gpa|%|percentage|marks|grade|score|cgpa ?\/ ?percentage|cgpa ?\/ ?%|% ?\/ ?cgpa|percentage ?\/ ?cgpa|performance|result|aggregate)s?$/i, year: /^(?:year|years|completion|year of passing|passing year|duration|session|period|year of completion|graduation)$/i };

/** A PDF made with LinkedIn's "Save to PDF": a sidebar (Contact, Top Skills, Languages, Certifications) and a main column. */
export const isLinkedInPdf = text => /linkedin\.com\/in\/\S+\s*\(LinkedIn\)/i.test(text) || (/^Top Skills$/m.test(text) && /^Page \d+ of \d+$/m.test(text));

/** @param input the text of a résumé, or what readDoc() returned for its file */
export function parseResume(input) {
  const doc = typeof input === 'string' ? textDoc(input) : input;
  let text = doc.text; const linkedin = isLinkedInPdf(text);
  let L = doc.lines.filter(l => !/^(?:page\s*)?\d+\s*(?:of|\/)\s*\d+$/i.test(l.t) && !/^page \d+$/i.test(l.t)
    && !/^\(?\d+\s+(?:years?|yrs?|months?|mos?)(?:,?\s+(?:and\s+)?\d+\s+(?:months?|mos?))?\)?$/i.test(l.t)); // "2 years 10 months" printed under a job's dates
  // Page furniture: the first or last line of a page that ends in a page count ("John Doe, 1/2") or that comes
  // back, digits aside, at the edge of another page.
  if (L.some(l => l.page > 1)) {
    const edge = new Set(); L.forEach((l, i) => { if (l.page && (L[i - 1]?.page !== l.page || L[i + 1]?.page !== l.page)) edge.add(l); });
    const keyOf = l => l.t.toLowerCase().replace(/\d+/g, '#'); const seen = new Map(); for (const l of edge) { const k = keyOf(l); if (!seen.has(k)) seen.set(k, new Set()); seen.get(k).add(l.page); }
    L = L.filter(l => !(edge.has(l) && !l.bullet && l.t.split(/\s+/).length <= 8 && (/(?:^|[\s,·|-])(?:page\s*)?\d+\s*(?:\/|of)\s*\d+$/i.test(l.t) || seen.get(keyOf(l)).size >= 2)));
  }
  if (linkedin) {
    // LinkedIn labels each link in its Contact list: "asha.example (Portfolio)". The label is kept on the line
    // (lab), since it says whether the link is the person's own site; it may sit on a line of its own below.
    const LAB = /^\((LinkedIn|Portfolio|Personal|Company|Blog|Other)\)$/, LAB_END = /\s*\((LinkedIn|Portfolio|Personal|Company|Blog|Other)\)$/;
    L = L.map((l, i) => (!LAB.test(l.t) && LAB.test(L[i + 1]?.t || '') ? { ...l, lab: L[i + 1].t.slice(1, -1) } : l))
      .filter(l => !LAB.test(l.t)).map(l => { const m = l.t.match(LAB_END); return m ? { ...l, t: l.t.replace(LAB_END, ''), lab: m[1] } : l; });
    // LinkedIn wraps long names over two lines ("... Management &" / "Engineering"): put them back together
    for (let i = L.length - 2; i >= 0; i--) if (/(?:&|,|\b(?:of|and|for|with|using|in|the|to))$/i.test(L[i].t) && L[i + 1] && !headingOf(L[i + 1].t)) L.splice(i, 2, { ...L[i], t: `${L[i].t} ${L[i + 1].t}`, cols: [`${L[i].t} ${L[i + 1].t}`], links: [...(L[i].links || []), ...(L[i + 1].links || [])], lab: L[i].lab || L[i + 1].lab });
    // the sidebar usually comes out first; the name, headline and place sit just above Summary / Experience
    const main = L.findIndex(l => /^(summary|experience)$/i.test(l.t));
    if (main > 0) {
      let start = main; for (let i = main - 1; i >= Math.max(0, main - 5); i--) if (/^[A-Za-zÀ-ÿ.'’-]+(?: [A-Za-zÀ-ÿ.'’-]+){1,3}$/.test(L[i].t) && !/^(top skills|languages|certifications|honors-awards|publications|contact)$/i.test(L[i].t)) { start = i; break; }
      if (start < main) L = [...L.slice(start, main), ...L.slice(0, start), ...L.slice(main)];
    }
    text = L.map(l => l.t).join('\n');
  }
  // what ordinary text looks like in this file: its most common size
  const sizes = new Map(); for (const l of L) if (l.size) sizes.set(l.size, (sizes.get(l.size) || 0) + l.t.length);
  const body = [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] || 0;
  const rel = l => (body && l.size ? l.size / body : 1);
  const allCaps = t => /[A-Z]/.test(t) && !/[a-z]/.test(t);
  const look = l => `${Math.round(rel(l) * 20)}|${l.bold ? 'b' : ''}|${allCaps(l.t) ? 'c' : ''}`;

  // ── sections. A heading is a line whose words say so. Lines that LOOK like this file's known headings (same
  // size, weight and capitals) and are short are headings too, even with words we have no name for, so that their
  // lines do not leak into the section above.
  // (the row of labels over a table of education, "Degree | Institute | CGPA | Year", is not a heading)
  const labelRow = l => (l.cols?.length || 0) >= 3 && l.cols.filter(c => Object.values(EDU_COL).some(re => re.test(c.trim()))).length >= 2;
  const known = L.map(l => (l.bullet || wordsIn(bare(l.t)) > 6 || labelRow(l) ? null : headingOf(l.cols?.length > 1 ? l.cols[0] : l.t)));
  const headLooks = new Map(); L.forEach((l, i) => { if (known[i]) headLooks.set(look(l), (headLooks.get(look(l)) || 0) + 1); });
  // a look only marks headings if it is not also how ordinary lines of this file look
  const looksOf = new Map(); for (const l of L) looksOf.set(look(l), (looksOf.get(look(l)) || 0) + 1);
  // ...and only when lines of that look are mostly headings we do know: an employer's name set like a heading is not one
  const marking = new Set([...headLooks].filter(([k, n]) => { const [sz, b, c] = k.split('|'); return n >= 2 && looksOf.get(k) <= n * 2 && (Number(sz) >= 22 || c === 'c' || b === 'b'); }).map(([k]) => k));
  const sections = []; let cur = { kind: 'top', title: '', lines: [] }; sections.push(cur); let seenHead = false;
  const secOf = new Map(); // each line -> the section it is in (a heading line: the section it opens)
  L.forEach((l, i) => {
    let kind = known[i];
    // a heading we have no name for is still words only: "CGPA: 3.41/4" in capitals is not one
    const short = !l.bullet && wordsIn(l.t) <= 6 && l.t.length <= 60 && /^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ &/+'’()-]*$/.test(l.t) && (l.cols?.length || 1) <= 1;
    if (!kind && short && seenHead && (l.style === 'heading' || marking.has(look(l)) || (!body && !linkedin && l.t.length >= 4 && /^[A-Z][A-Z &/,'’-]+$/.test(l.t)))) kind = 'other';
    if (kind) {
      seenHead = true; cur = { kind, title: l.t, lines: [] }; sections.push(cur); secOf.set(l, cur);
      // "EDUCATION   First American University" : the heading sits in a left column, with content beside it
      if (l.cols?.length > 1 && known[i]) cur.lines.push({ ...l, t: l.cols.slice(1).join(' '), cols: l.cols.slice(1) });
      return;
    }
    cur.lines.push(l); secOf.set(l, cur);
  });
  const sec = k => sections.filter(s => s.kind === k).flatMap(s => s.lines);
  // ── contact details and links
  const email = text.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i)?.[0] || '';
  const phone = (text.match(/(?:\+\d{1,3}[ -]?)?(?:\(?\d{3,5}\)?[ -]?)?\d{3,5}[ -]?\d{4,6}/g) || []).map(p => p.trim()).find(p => p.replace(/\D/g, '').length >= 10 && p.replace(/\D/g, '').length <= 13 && !/^(19|20)\d{2}\s*[-–]\s*(19|20)\d{2}$/.test(p)) || '';
  // Every link, and where it was found. A link is the person's own site only when it sits in the contact block
  // (the lines above the first heading, or a Contact / Links section) or is labelled as one ("Portfolio: …");
  // one found under Projects, Experience and the like belongs to that project or job. linkPlaces says which:
  // place 'site' (labelled), 'contact', the section's kind ('projects', 'experience', …), or 'unplaced' for a
  // hyperlink of the file that lies on no line we read.
  const contactish = s => s && (s.kind === 'top' || (s.kind === 'other' && /\b(?:contact|links|social|profiles?|personal (?:details|information|data|info))\b/i.test(bare(s.title))));
  // sections where a link labelled "Portfolio" is still the person's own; under awards or publications it is not
  const WORKISH = /publication|paper|patent|talk|presentation|conference|award|honou?r|achievement|accomplishment|certif|licen|scholarship|grant|fellowship|volunteer|leadership|activit|responsibilit|hackathon|workshop|seminar|training|course|club|organi[sz]ation|involvement|curricular|press|recognition|distinction|service|writing|research/i;
  const labelOk = s => s && (contactish(s) || s.kind === 'summary' || s.kind === 'skills' || (s.kind === 'other' && !WORKISH.test(s.title)));
  const noHeads = sections.length === 1; // no heading found at all: only the first few lines are the contact block
  const RANK = { site: 3, contact: 2, unplaced: 0 }; const rankOf = p => RANK[p] ?? 1;
  const hits = new Map(); // key -> { url, place }
  L.forEach((l, i) => {
    const s = secOf.get(l);
    for (const f of linkUrlsOf(l)) {
      let place;
      if (l.lab) place = /^(?:Portfolio|Personal|Blog)$/.test(l.lab) ? 'site' : 'other'; // LinkedIn says what it is
      else if (labelOk(s) && f.labelled) place = 'site';
      else if (contactish(s) && !(noHeads && i >= 8)) place = 'contact';
      else place = s?.kind === 'top' ? 'other' : s?.kind || 'other';
      const h = hits.get(f.key); if (!h) hits.set(f.key, { url: f.url, place }); else if (rankOf(place) > rankOf(h.place)) h.place = place;
    }
  });
  // the file's hyperlinks that lie on no line we read: listed, never taken for the person's site
  for (const u0 of doc.links || []) { const u = normUrl(u0); if (u && !hits.has(urlKey(u))) hits.set(urlKey(u), { url: u, place: 'unplaced' }); }
  const linkPlaces = [...hits.values()].slice(0, 100); // a bound against a runaway file, not a limit anyone should meet
  const links = linkPlaces.map(x => x.url);

  // ── name and headline. The name is a few capitalised words: the biggest such line near the start, else the first.
  // A name set in the file's biggest type is taken on its size (even one word, even "Erica Engineer"); a name in
  // ordinary type must be among the first lines, before any heading, and must not read like a title or an address.
  const NOT_NAME = /resume|résumé|curriculum|vitae|engineer|developer|student|intern\b|university|college|institute|experience|education|skills|profile|summary|objective|contact|address|street|avenue|road|email|phone|linkedin|github|portfolio|references|page\b/i;
  const NEVER_NAME = /resume|résumé|curriculum|vitae|\bcv\b|\bpage\b|college|university|institute|\bseries\b/i;
  const nameText = l => (l.cols?.[0] || l.t).replace(/^(?:personal information|name)\s*:?\s+/i, '').replace(/\b(?:resume|résumé|curriculum vitae|cv)\b/gi, ' ').replace(/\s+/g, ' ').replace(/^[^A-Za-zÀ-ÿ]+/, '').replace(/,\s*(?:ph\.?d\.?|m\.?d\.?|mba|p\.?e\.?|e\.?i\.?t\.?|cpa|jr\.?|sr\.?|i{2,3})\.?$/i, '').replace(/\s*[|·•–—]\s.*$/, '').replace(/\s+-\s.*$/, '').trim();
  const asName = (l, bySize) => { const t = nameText(l); const n = wordsIn(t); return !l.bullet && t.length <= 45 && n <= 5 && n >= (bySize === 'alone' ? 1 : 2) && /^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ.'’-]*(?: [A-Za-zÀ-ÿ][A-Za-zÀ-ÿ.'’-]*)*$/.test(t) && !NEVER_NAME.test(t) && (bySize || (!NOT_NAME.test(t) && /^[A-ZÀ-Þ]/.test(t))) && !headingOf(t) ? t : ''; };
  const early = L.slice(0, 60).filter(l => (l.page || 1) <= 1);
  const top1 = Math.max(1, ...early.map(rel)); const biggest = early.filter(l => rel(l) >= top1 * 0.9);
  const big = top1 >= 1.2 ? biggest.find(l => asName(l, true)) || (top1 >= 1.5 && biggest.length === 1 && asName(biggest[0], 'alone') ? biggest[0] : null) : null;
  const nameLine = big || sections[0].lines.slice(0, 8).find(l => asName(l)) || null;
  let name = nameLine ? asName(nameLine, nameLine === big ? (wordsIn(nameText(nameLine)) === 1 ? 'alone' : true) : false) : '';
  if (name && allCaps(name)) name = name.toLowerCase().replace(/(^|[\s'’-])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase());
  const at = nameLine ? L.indexOf(nameLine) : -1;
  const near = at >= 0 ? L.slice(at + 1, at + 4) : sections[0].lines.slice(0, 8);
  const headline = [nameLine?.cols?.[1] || '', ...near.map(l => l.t)].find(t => t && t !== name && t.length <= 90 && !/@|https?:|www\.|\d{5}|\+\d/.test(t) && !headingOf(t) && (ROLE.test(t) || /undergraduate|graduate|student|candidate|enthusiast|major\b/i.test(t)) && wordsIn(t) <= 14 && !/[.!?]$/.test(t)) || '';

  // ── skills: everything the vocabulary recognises anywhere, plus what the résumé itself lists under Skills
  const found = new Map(); const add = raw0 => {
    // "Express.js" is the vocabulary's "Express"
    const raw = /\.js$/i.test(raw0) && !KNOWN.has(raw0.toLowerCase()) && KNOWN.has(raw0.slice(0, -3).toLowerCase()) ? raw0.slice(0, -3) : raw0;
    const info = skillInfo(raw); const key = info.canonical.toLowerCase(); if (!found.has(key)) found.set(key, { name: info.canonical, group: info.group, tech: info.tech });
    if (tag) (srcs.get(key) || srcs.set(key, new Set()).get(key)).add(tag); // where it was listed, for "What Lookout read"
  };
  let tag = ''; const srcs = new Map();
  for (const s of extractSkills(text, '')) add(s.name);
  // A skill is a short name, never a clause: "gamified learning modules" and "a full-stack disaster" are prose.
  const has = t => found.has(skillInfo(t).canonical.toLowerCase());
  // Brackets in a list of skills. "Flutter (Dart)" names two; "AI harnesses (Cursor, Claude Code)" is a kind of
  // thing and then the things, so the kind is kept only when it is itself a skill we know; "Python (advanced)"
  // is one skill and a level. A bracket left open at the end of a line is read the same way.
  const LEVEL = /^(?:basic|intermediate|advanced|proficient|familiar|beginner|expert|learning|fluent|native|conversational|working knowledge|programming language|software|framework|library|tool|platform|certified|\d)/i;
  const openBrackets = s => s.replace(/([^,;|•·●▪()]*?)\s*\(([^()]*)(?:\)|$)/g, (m, head, inner) => {
    const items = inner.split(/[,;]/).map(x => x.trim()).filter(Boolean);
    if (!items.length || (items.length === 1 && LEVEL.test(items[0]))) return m;
    if (items.length === 1) return `${head}, ${items[0]}`;
    return `${techy(head) ? `${head}, ` : ''}${items.join(', ')}`;
  });
  const addListed = (bodyText, listed) => {
    for (let tok of openBrackets(bodyText).split(/[,;|•·●▪]|\s{3,}|\s\/\s/)) {
      tok = tok.replace(/\((?:basic|intermediate|advanced|proficient|familiar|beginner|expert|learning|fluent|native|conversational|certified|\d)[^)]*\)/i, '').replace(/\s*\((?:programming language|software|framework|library|tool|platform)\)\s*$/i, '').replace(/^[\s\-–•*]+|[\s.]+$/g, '').replace(/^and\s+/i, '').trim();
      const n = tok.split(/\s+/).length;
      if (tok.length < 2 || tok.length > 36 || n > 4 || /[.!?:]$/.test(tok) || /^(etc|others?|and more|skills?|tools?|languages?|frameworks?|libraries|databases?|technologies|familiar with|proficient in)$/i.test(tok)) continue;
      if (/^(a|an|the|with|for|to|of|in|on|by|using|built|developed|worked|experience)\b/i.test(tok)) continue;
      if (!listed && n > 3) continue;
      if (/^[\d\s./–-]+$/.test(tok)) continue; // a year or a number is never a skill (R-4.4-02)
      // "Data Structures & Algorithms" when both halves are already there
      const halves = tok.split(/\s*(?:&|\band\b)\s*/).filter(Boolean); if (halves.length > 1 && halves.every(has)) continue;
      add(tok);
    }
  };
  // 1. the Skills section: "Label: a, b, c" lines, and one-skill-per-line lists
  tag = 'list';
  for (const l of sec('skills')) { const t = unbullet(l.t); if (wordsIn(t) > 14 && !/[,;|•·]/.test(t)) continue; for (const c of (l.cols?.length > 1 ? l.cols : [t])) addListed(unbullet(c).replace(/^[A-Za-z &/+-]{2,36}:\s*/, ''), true); }
  // 2. tech-stack lines under a project or a job
  // (a project's or a job's own line, "Pocket Budget | Flutter, Dart", gives its stack and never its name or year)
  for (const k of ['projects', 'experience']) for (const l of sec(k)) { if (l.bullet) continue; tag = k; const ph = projHead(l.t); if (ph) addListed(ph.stack.join(', '), true); else if (isStack(l.t)) addListed(l.t.replace(STACK_LABEL, ''), true); }
  // every skill found is kept (no silent cap, R-4.4-02); SKILL_BOUND only guards against a runaway file, and says so
  tag = '';
  const allSkills = [...found.values()].sort((a, b) => b.tech - a.tech);
  const skills = allSkills.slice(0, SKILL_BOUND);

  // ── entries: a section's lines -> blocks of (heading lines, description lines)
  const kindOf = (l, lv) => {
    if (l.bullet) {
      // some layouts make every entry a list item, with its details as an inner list: there the outer items are
      // the headings. So is a short item that carries its dates in a column of their own.
      const t = unbullet(l.t), n = wordsIn(t), outer = l.x == null || lv.min === null || l.x <= lv.min + 3;
      if (lv.deep && outer && n <= 14 && !/[.!?]$/.test(t)) return 'H';
      if (l.cols?.length > 1 && n <= 16 && datesIn({ ...l, t, cols: l.cols.map(unbullet) })) return 'H';
      return 'B';
    }
    const t = l.t, n = wordsIn(t);
    if (STACK_LABEL.test(t) || (isStack(t) && !projHead(t))) return 'S';
    // a sentence set in from the section's left edge, with no bullet drawn as text, is a heading's description
    // ("Campus Market | FastAPI 2025" at the edge, "Search with PostgreSQL full-text indexes; ..." set in under it):
    // it must not open an entry of its own, or the next heading line is run into it
    if (lv.left != null && l.x != null && l.x > lv.left + 6 && n >= 6 && (l.cols?.length || 1) <= 1 && !datesIn(l)) return 'D';
    if (/^[a-z]/.test(t) && n >= 4) return 'D';
    // a sentence about what was done ("Developed and shipped a ...") is description even with no bullet before it
    // (a title can open with "Marketing ..." or "Lead ...", so those need no title word close behind; "Developed ..." cannot)
    if (n >= 6 && (l.cols?.length || 1) <= 1 && !datesIn(l) && (DID.test(t) || (ACTION.test(t) && !ROLE.test(t.split(/\s+/).slice(0, 5).join(' '))))) return 'D';
    if (n >= 20 && !datesIn(l)) return 'D';
    if (/[.!?]$/.test(t) && n >= 8 && !datesIn(l)) return 'D';
    return 'H';
  };
  const entriesOf = lines => {
    const out = []; let e = null; const spaced = lines.filter((l, i) => i > 0 && l.sp).length >= 2; // gaps separate things in this section
    const bx = lines.filter(l => l.bullet && l.x != null).map(l => l.x); const min = bx.length ? Math.min(...bx) : null;
    // left: where the section's plain lines start, when the file says where lines are (a PDF; pasted text has no x)
    const px = lines.filter(l => !l.bullet && l.x != null).map(l => l.x);
    const lv = { min, deep: min !== null && bx.some(x => x > min + 6), left: px.length ? Math.min(...px) : null };
    const start = () => { e = { head: [], body: [], dated: false }; out.push(e); };
    for (const l0 of lines) {
      const k = kindOf(l0, lv); const l = k === 'H' && l0.bullet ? { ...l0, bullet: false, t: unbullet(l0.t), cols: (l0.cols || []).map(unbullet) } : l0;
      if (k !== 'H') { if (!e) start(); e.body.push(l); continue; }
      const d = !!datesIn(l);
      if (!e || e.body.length) start();
      else if (d && e.dated) start();
      else if (l.sp && (e.dated || e.head.length >= 2)) start();
      else if (!l.sp && !spaced && e.dated && e.head.length >= 2 && !isPlace(l.t)) start();
      else if (e.head.length >= (spaced ? 5 : 3)) start();
      e.head.push(l); if (d) e.dated = true;
    }
    return out;
  };
  // the parts of an entry's heading lines, with dates, durations and places taken out
  const partsOf = e => {
    let when = null; const segs = []; let place = '';
    for (const l of e.head) {
      const d = datesIn(l); if (d && !when) when = d;
      (l.cols?.length ? l.cols : [l.t]).forEach((c0, ci) => {
        let c = d ? c0.replace(d.text, ' ') : c0;
        c = c.replace(/\(\s*\d+\s+(?:years?|yrs?|months?|mos?)(?:\s+\d+\s+(?:months?|mos?))?\s*\)/i, ' ').replace(/\(\s*\)/g, ' ').replace(/https?:\/\/\S+/g, ' ');
        for (let s of c.split(/\s+[|•·–—]\s+|\s+-\s+|\s+@\s+|\s+at\s+(?=[A-Z])|\s{2,}|\s*\|\s*/)) {
          s = s.replace(/^[\s,;:|•·–—-]+|[\s,;:|•·–—-]+$/g, '').trim(); if (!s) continue;
          // "City, Region" set off to the right of a line is where the job was
          if (isPlace(s) || (ci > 0 && /^[A-Z][\w.'’-]*(?:[ -][\w.'’-]+){0,3},\s*[A-Z][\w.'’ -]{1,24}$/.test(s) && !ROLE.test(s) && wordsIn(s) <= 6)) { place ||= s; continue; }
          segs.push(s);
        }
      });
    }
    return { when, segs, place };
  };

  // ── experience
  const experience = []; const spans = []; const atWork = new Map(); // section -> named pieces of work listed under its jobs
  const SUBHEAD = /^(?:(?:key |main |major |notable |selected )?(?:achievements?|accomplishments|responsibilities|highlights|contributions|duties|projects?|results|impact|tasks|deliverables)|tech(?:nolog(?:y|ies))?(?: stack| used)?|tools(?: used)?|environment|clients?|summary|description|role|overview)\s*:?$/i;
  for (const s of sections.filter(x => x.kind === 'experience')) {
    let lastOrg = '', job = null; // job: the last entry that had dates and a title or an employer
    for (const e of entriesOf(s.lines)) {
      if (!e.head.length) continue;
      const { when, segs } = partsOf(e); if (!segs.length) continue;
      // Under a job, a named piece of work and what was done on it ("Timesheet System — internal platform", then
      // its points): no dates, no title word, set differently from the line that names the job. It is something
      // built in that job, so it goes with the projects and says where; it is not another job.
      if (job && !when && e.body.some(l => l.bullet) && !segs.some(p => ROLE.test(p)) && look(e.head[0]) !== job.look) {
        if (!(segs.length === 1 && SUBHEAD.test(segs[0]))) { if (!atWork.has(s)) atWork.set(s, []); atWork.get(s).push({ e, at: job.org }); }
        continue;
      }
      // a title and an employer may share a line with only a comma between them
      let parts = segs.length === 1 && segs[0].includes(',') ? splitList(segs[0], ',') : segs;
      // "..., Mountain View, CA": a state or country that ends a list of three or more is where, not who
      if (parts.length >= 3 && /^(?:[A-Z]{2}|USA?|UK|India|Remote)$/.test(parts[parts.length - 1])) parts = parts.slice(0, -2);
      if (!parts.length) parts = segs;
      const roleAt = parts.findIndex(p => ROLE.test(p));
      let role = roleAt >= 0 ? parts[roleAt] : parts[0];
      // the employer is the part next to the title: the one before it when there is one, else the one after
      const before = parts.slice(0, Math.max(0, roleAt)).filter(p => !ROLE.test(p)), after = parts.slice(Math.max(0, roleAt) + 1).filter(p => !ROLE.test(p));
      let org = roleAt > 0 && before.length ? before[before.length - 1] : after[0] || before[0] || '';
      // a stray line, not a job: no title word, no dates, and either nothing under it or a single word
      if (roleAt < 0 && !when && (!e.body.length || wordsIn(parts.join(' ')) < 2)) continue;
      if (roleAt < 0 && parts.length === 1 && wordsIn(parts[0]) < 2 && !e.body.length) continue;
      // several titles under one employer: the employer is named once, above the first
      if (!org && roleAt >= 0 && lastOrg && parts.length === 1) org = lastOrg; else if (org && e.head.length >= 2) lastOrg = org; else if (!ROLE.test(parts[0]) && parts.length === 1 && e.body.length === 0) lastOrg = parts[0];
      role = role.slice(0, 90); org = org.slice(0, 80);
      const title = (org && !role.includes(org) ? `${role}, ${org}` : role).slice(0, 140);
      const a = when ? monthIndex(when.from) : null, b = when ? monthIndex(when.to, true) : null; const ok = a !== null && b !== null && b >= a;
      const internship = /\bintern(ship)?\b|trainee|co-?op\b|\bojt\b/i.test(title);
      // a club, student chapter or society post: listed, but it isn't a job either
      const activity = !internship && /\b(club|society|chapter|student|committee|council|fest|volunteer|ambassador|ACM|IEEE|GDSC|GDG|NSS|NCC|e-?cell|hackathon|association)\b/i.test(title);
      // "14 May – 14 July" is two months, "May – July" is three
      const dayToDay = ok && /^\d{1,2}\D/.test(when.from.trim()) && /^\d{1,2}\D/.test(when.to.trim());
      experience.push({ title, role, org, from: when ? when.from : '', to: when ? (when.single ? when.from : when.to) : '', months: ok ? Math.max(1, b - a + (dayToDay ? 0 : 1)) : 0, internship, activity, counted: ok && !when.single && !internship && !activity });
      if (when && (roleAt >= 0 || org)) job = { org: org || '', look: look(e.head[0]) };
      if (ok && !when.single && !internship && !activity) spans.push([a, b]); // years of experience means jobs held; internships and club posts are listed, not counted
    }
  }
  spans.sort((x, y) => x[0] - y[0]); let months = 0, endAt = -1;
  for (const [a, b] of spans) { const s = Math.max(a, endAt + 1); if (b >= s) { months += b - s + 1; endAt = b; } }

  // ── projects: a title line, then its stack line or its description
  const projects = []; const LINKWORD = /\s*[|·•–—(\[-]\s*\(?(?:website|web ?site|link|github|git ?hub repo(?:sitory)?|code|source(?: code)?|demo|live(?: demo)?|repo(?:sitory)?|paper|video|app|play store|app store|devpost|docs|pdf|slides|site|url)\)?\]?\s*$/i;
  // (a link drawn after the name, "Name ↗ site.com/page", is not part of the name)
  const cleanName = t => { let n = unbullet(t).replace(/https?:\/\/\S+|www\.\S+/g, ' ').replace(/\s*[↗➚⤴↪→]\s*[\w-]+(?:\.[\w@-]+)+(?:\/\S*)?\s*$/, ' ').replace(/\s*[↗➚⤴]\s*$/, ' '); for (let i = 0; i < 3; i++) n = n.replace(LINKWORD, ''); return n.replace(/\s+/g, ' ').replace(/^[\s,;:|•·–—-]+|[\s,;:|•·–—-]+$/g, '').trim(); };
  // "Name — Internal Reporting Platform": what follows the dash is part of the title when it is set like one
  // (a few capitalised words), and a description when it reads like a sentence
  const titleLike = t => { const w = t.replace(/[()[\]]/g, ' ').split(/\s+/).filter(Boolean); return w.length <= 9 && !/[.!?]$/.test(t) && w.every(x => /^[A-Z0-9&+/]/.test(x) || /^(?:of|and|for|the|in|on|to|a|an|with|by|at|or|vs\.?)$/.test(x)); };
  // What a project's own lines name: skills from the vocabulary, and any skill this résumé lists under Skills,
  // in the order they come up. Used when the project has no line of its own that lists what it was built with.
  const reEsc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const namedIn = txt => {
    const at = new Map(); const low = txt.toLowerCase();
    for (const sk of extractSkills(txt, '')) { const info = skillInfo(sk.name); if (!info.tech) continue; const i = low.indexOf(sk.name.toLowerCase()); at.set(info.canonical, i < 0 ? 1e9 : i); }
    for (const sk of found.values()) {
      if (at.has(sk.name) || KNOWN.has(sk.name.toLowerCase()) || sk.name.length < 3) continue;
      // a listed name that is also an everyday word ("Teams", "Notion") counts only as it is written
      const plain = /^[A-Z][a-z]+$/.test(sk.name); const m = new RegExp(`(?<![A-Za-z0-9])${reEsc(sk.name)}(?![A-Za-z0-9])`, plain ? '' : 'i').exec(txt);
      if (m) at.set(sk.name, m.index);
    }
    return [...at].sort((a, b) => a[1] - b[1]).map(([n]) => n);
  };
  for (const s of sections.filter(x => x.kind === 'projects' || atWork.has(x))) {
    for (const { e, at } of (s.kind === 'projects' ? entriesOf(s.lines).map(e => ({ e, at: '' })) : atWork.get(s))) {
      if (!e.head.length) {
        // a plain list: every item is a project, "Name: what it does" or "Name - what it does"
        for (const l of e.body.filter(x => x.bullet)) { const t = unbullet(l.t); const m = t.match(/^(.{2,70}?)(?:\s*[:–—]\s+|\s+-\s+|\s*\((?=[^)]*\)\s*[:–—-]))/); const nm = cleanName(m ? m[1] : ''); if (nm && wordsIn(nm) <= 9 && /^[A-Z0-9]/.test(nm)) projects.push({ name: nm.slice(0, 120), at: at || '', year: t.match(/\b((?:19|20)\d{2})\b/)?.[1] || '', stack: namedIn(t.slice(m[0].length)).slice(0, 20), link: linkUrlsOf(l)[0]?.url || '' }); }
        continue;
      }
      const first = e.head[0]; const when = e.head.map(datesIn).find(Boolean);
      let nameText = first.cols?.length > 1 ? first.cols.filter(c => !(when && c.includes(when.text) && c.replace(when.text, '').trim().length < 3))[0] || first.t : first.t;
      if (when) nameText = nameText.replace(when.text, ' ');
      let stack = [];
      // "Name | Flutter, Dart, Firebase | 2025": the name, its stack and its year (R-4.4-02)
      const ph = projHead(nameText.replace(/[\s|·•–—-]+$/, ''));
      if (ph) { nameText = ph.name; stack = ph.stack; }
      // "Name | Python, React" or "Name (Python, React)": the list after the name is the stack
      const tail = ph ? null : nameText.match(/^(.*?)(?:\s*[|–—]\s*|\s+-\s+|\s*\()([^|()]{3,150}?)\)?\s*$/);
      if (tail && isStack(tail[2]) && tail[1].trim()) { nameText = tail[1]; stack = splitList(tail[2], ',;|·•'); }
      // "Name — a one-line description"
      nameText = cleanName(nameText);
      const desc = nameText.match(/^(.{2,80}?)\s+[–—-]\s+(.{12,})$/); if (desc && wordsIn(desc[2]) >= 4 && !ROLE.test(desc[1]) && !titleLike(desc[2])) nameText = desc[1];
      const nm = cleanName(nameText); if (!nm || wordsIn(nm) > 16 || !/^[A-Z0-9"“'(\[]/.test(nm) || /[.!?]$/.test(nm) && wordsIn(nm) > 3) continue;
      // a bare link, a link's label, or a blank form's "Month/Year" is not a project's name
      if (/^(?:github|gitlab|website|link|demo|code|portfolio|source)$/i.test(nm) || /^[\w.-]+\.[a-z]{2,}(?:\/\S*)?$/i.test(nm) || /^month\/year/i.test(nm)) continue;
      const stackLine = [...e.head.slice(1), ...e.body].find(l => !l.bullet && (STACK_LABEL.test(l.t) || isStack(l.t)));
      if (!stack.length && stackLine) stack = splitList(stackLine.t.replace(STACK_LABEL, ''), ',;|·•');
      if (!e.body.length && !when && !stack.length && e.head.length === 1 && (wordsIn(nm) > 10 || /[.!?]$/.test(nm))) continue; // a stray sentence
      if (!stack.length) stack = namedIn([...e.head.slice(1), ...e.body].map(l => unbullet(l.t)).join('\n'));
      // its link: the first one on its heading lines, else the first in its description
      const link = [...e.head, ...e.body].flatMap(linkUrlsOf)[0]?.url || '';
      projects.push({ name: nm.slice(0, 140), at: at || '', year: when ? String(when.to).match(/(?:19|20)\d{2}/)?.[0] || String(when.from).match(/(?:19|20)\d{2}/)?.[0] || '' : ph?.year || '', stack: stack.map(x => x.trim()).filter(Boolean).slice(0, 20), link });
    }
  }

  // ── education: one entry per school or degree
  const education = []; let e = null, schoolFirst = null, lastSchool = '';
  const GRADE = /\b(?:c\.?g\.?p\.?a\.?|gpa|cpi|sgpa|percentage|score|marks|grade|aggregate)\b[:.\s-]*(\d[\d.]*\s*(?:\/\s*[\d.]+)?%?)|\b(?:cbse|icse|isc|cisce|hsc|ssc|sslc)\)?\s*:\s*([\d.]+%?)|\b(\d(?:\.\d{1,2})?\s*\/\s*(?:10|4|5)(?:\.0+)?)\b|\b(\d{2}(?:\.\d+)?\s?%)/i;
  // a degree with no school of its own takes the one above it only when both are degrees ("Northwind University" over
  // "B.S. 2019" and "M.S. 2021"); a school row never takes another row's school, and nothing else is ever borrowed
  let lastLevel = '';
  const pushE = () => { if (e) { if (!e.school && e.other) e.school = e.other; if (!e.school && lastSchool && schoolFirst && e.level && e.level !== 'School' && lastLevel && lastLevel !== 'School') e.school = lastSchool; delete e.other; if (e.school || e.degree) { education.push(e); if (e.school) { lastSchool = e.school; lastLevel = e.level; } } } e = null; };
  // a bare "8.6" keeps the word it stood beside ("CGPA 8.6"): without one nobody can tell which scale it is on
  const gradeText = (value, label = '') => { const v = String(value || '').match(/[\d.]+\s*(?:\/\s*[\d.]+)?%?/)?.[0]?.replace(/\s+/g, '') || ''; const w = `${value || ''} ${label || ''}`.match(/\b(c\.?g\.?p\.?a|gpa|cpi)\b/i); return w && /^\d(?:\.\d{1,2})?$/.test(v) ? `${w[1].replace(/\./g, '').toUpperCase()} ${v}` : v; };
  const fresh = () => ({ school: '', degree: '', level: '', start: null, end: null, grade: '', other: '' });
  let table = null; // { degree, school, grade, year: column numbers, n: how many columns }
  for (const l0 of sec('education')) {
    // a table typed with runs of spaces between its columns reads as columns too
    const spaced = (l0.cols?.length || 0) <= 1 && (l0.t.match(/\S\s{3,}(?=\S)/g) || []).length >= 1 ? l0.t.split(/\s{3,}/) : null;
    const l = { ...l0, t: unbullet(l0.t), cols: (l0.cols?.length ? l0.cols : spaced || [l0.t]).map(unbullet) };
    if (/^https?:\/\/\S+$/.test(l.t)) continue;
    // a table: the row of labels says which column holds what, and each later row is one entry
    if (l.cols.length >= 3) {
      const at = {}; l.cols.forEach((c, i) => { for (const [k, re] of Object.entries(EDU_COL)) if (at[k] === undefined && re.test(c.trim())) { at[k] = i; break; } });
      if (Object.keys(at).length >= 2 && (at.degree !== undefined || at.school !== undefined)) { pushE(); table = { ...at, n: l.cols.length, gradeWord: at.grade === undefined ? '' : l.cols[at.grade] }; continue; }
    }
    // a row with a cell left empty has fewer columns: each cell is then placed by what it holds (years, a grade, a
    // degree or class, and the rest the school or board), so no row borrows another's values
    const byContent = cols => { const out = {}; const left = [];
      for (const c of cols.map(x => x.trim()).filter(Boolean)) {
        if (out.year === undefined && /^(?:[A-Za-z]{3,9}\.?\s+)?(?:19|20)\d{2}(?:\s*[–—-]\s*(?:(?:[A-Za-z]{3,9}\.?\s+)?(?:19|20)\d{2}|present|now|current))?$/i.test(c)) out.year = c;
        else if (out.grade === undefined && /^(?:(?:c\.?g\.?p\.?a|gpa|cpi|percentage)\s*[:\-]?\s*)?[\d.]+\s*(?:\/\s*[\d.]+|%)$/i.test(c)) out.grade = c;
        else if (out.degree === undefined && DEGREES.some(([, re]) => re.test(c)) && !SCHOOL.test(c.replace(DEGREES.find(([, re]) => re.test(c))[1], ''))) out.degree = c;
        else left.push(c);
      }
      if (left.length) out.school = left.join(', '); return out; };
    if (table && l.cols.length >= 2 && l.cols.length < table.n && !l0.bullet) {
      pushE(); const c = byContent(l.cols); const ys = [...String(c.year || '').matchAll(/(?:19|20)\d{2}/g)].map(x => Number(x[0]));
      e = { school: String(c.school || '').slice(0, 110), degree: String(c.degree || '').slice(0, 110), level: DEGREES.find(([, re]) => re.test(c.degree || ''))?.[0] || '', start: ys.length > 1 ? Math.min(...ys) : null, end: ys.length ? Math.max(...ys) : null, grade: gradeText(c.grade, table.gradeWord), other: '' };
      pushE(); continue;
    }
    if (table && l.cols.length === table.n) {
      pushE(); const cell = k => (table[k] !== undefined ? l.cols[table[k]].trim() : '');
      const lvl = DEGREES.find(([, re]) => re.test(cell('degree')))?.[0] || ''; const ys = [...cell('year').matchAll(/(?:19|20)\d{2}/g)].map(x => Number(x[0]));
      e = { school: cell('school').slice(0, 110), degree: cell('degree').slice(0, 110), level: lvl, start: ys.length > 1 ? Math.min(...ys) : null, end: ys.length ? Math.max(...ys) : null, grade: gradeText(cell('grade'), table.gradeWord), other: '' };
      pushE(); continue;
    }
    if (table && l.cols.length < 3) table = null;
    let deg = DEGREES.find(([, re]) => re.test(l.t));
    // "Hillside High School", "Sunrise Secondary School": a school's own name, not the class it gave
    const named = deg && deg[0] === 'School' && /\b[A-Z][\w.'’&-]*\s+(?:[Hh]igh|[Ss]econdary|[Ss]enior [Ss]econdary|[Hh]igher [Ss]econdary)\s+[Ss]chool\b/.test(l.t) && !/\b(?:class|grade|std|standard)\s*(?:x|xii|10|12)|\b(?:10|12)th\b|\b(?:cbse|icse|isc|cisce|hsc|ssc|sslc|igcse)\b/i.test(l.t);
    if (named) deg = undefined;
    const school = (named || SCHOOL.test(l.t)) && !(deg && !SCHOOL.test(l.t.replace(deg[1], ''))) && wordsIn(l.t) <= 22;
    const grade = l.t.match(GRADE); const when = datesIn(l); const noGrade = grade ? l.t.replace(grade[0], ' ') : l.t;
    const yrs = [...(when ? (when.single ? when.from : `${when.from} ${when.to}`) : noGrade).matchAll(/(?<![\d.])(?:19|20)\d{2}(?!\d)/g)].map(x => Number(x[0]));
    const pieces = l.cols.flatMap(c => c.split(/\s[|•·]\s|\s+[–—]\s+/)).map(p => p.trim()).filter(Boolean);
    if ((school && e?.school) || (deg && e?.degree) || (l0.sp && e && (e.school || e.degree) && (school || deg))) pushE();
    if (school || deg || yrs.length || grade) {
      e ||= fresh();
      if (schoolFirst === null && (school || deg)) schoolFirst = !!school;
      const strip = p => { let x = p; if (when) x = x.replace(when.text, ' '); if (grade) x = x.replace(grade[0], ' '); return x.replace(DATE_G, ' ').replace(/\b(?:c\.?g\.?p\.?a\.?|gpa|cpi)\b.*$/i, '').replace(/\(\s*\)/g, ' ').replace(/\s+/g, ' ').replace(/^[\s,;:|•·–—(-]+|[\s,;:|•·–—(-]+$/g, '').trim(); };
      if (school && !e.school) e.school = strip(pieces.find(p => SCHOOL.test(p) && !(deg && deg[1].test(p) && pieces.length > 1 && !SCHOOL.test(p.replace(deg[1], '')))) || pieces[0]).slice(0, 110);
      if (deg && !e.degree) { e.level = deg[0]; e.degree = (strip(pieces.find(p => deg[1].test(p)) || l.t).replace(/:\s*$/, '') || l.t.match(deg[1])[0]).slice(0, 110); if (e.school && e.degree.includes(e.school)) e.degree = e.degree.replace(e.school, '').replace(/^[\s,;:|–—-]+|[\s,;:|–—-]+$/g, '').trim() || e.degree; }
      // "Ph.D. in Computer Science   Wonderland": on a degree's own line, the other part is the school, unless it
      // is the subject ("Bachelor of Science   Computer Science")
      if (deg && !school) { const rest = pieces.map(strip).filter(p => p && !deg[1].test(p) && !GRADE.test(p) && /^[A-ZÀ-Þ]/.test(p) && wordsIn(p) <= 10 && !isPlace(p)); const subj = rest.find(p => FIELD.test(p)); if (subj && !e.degree.includes(subj)) e.degree = `${e.degree}, ${subj}`.slice(0, 110); const sch = rest.find(p => !FIELD.test(p)); if (sch && !e.school && !e.other) e.other = sch.slice(0, 110); }
      if (yrs.length) { e.end = Math.max(e.end || 0, ...yrs); if (yrs.length > 1 || e.start) e.start = Math.min(e.start || 9999, ...yrs); }
      if (grade && !e.grade) e.grade = gradeText(grade[1] || grade[2] || grade[3] || grade[4], grade[1] ? grade[0] : '');
    } else if (!l0.bullet && wordsIn(l.t) <= 10 && /^[A-Z]/.test(l.t) && !/[.!?:]$/.test(l.t) && !isPlace(l.t)) {
      // a school with no telling word in its name: the short line beside a degree
      if (e && !e.school && !e.other) e.other = l.t.slice(0, 110); else if (!e) { e = fresh(); e.other = l.t.slice(0, 110); }
    }
  }
  pushE();
  // the degree is the highest entry's level; the graduation year is that of the highest entry that is not a school
  // leaving one ("Class XII 2023" alone gives no graduation year: the person is asked, R-4.4-04)
  const { top: topEdu, forYear } = topEducation(education);
  const gradYear = forYear?.end || null;
  const nowYear = new Date().getFullYear();
  const RANKED = { PhD: 5, Master: 4, Bachelor: 3, Diploma: 2 };
  const degreeInProgress = education.filter(x => RANKED[x.level] && x.end && x.end >= nowYear).sort((a, b) => RANKED[b.level] - RANKED[a.level])[0]?.level || '';

  // ── country (R-4.4-06): the phone's international code, else a "City, Country" line in the contact block. Never
  // from an email ending, the name, a school or where a job was. (What the person chose always wins: the window keeps it.)
  let country = countryFromPhone(phone), countryFrom = country ? 'phone' : '', countryWhy = country ? phone.match(/^\s*(?:\+|00)\s*\d{1,3}/)?.[0]?.replace(/\s/g, '') || '' : '';
  if (!country) {
    const top = sections.filter(contactish).flatMap(s => s.lines).slice(0, noHeads ? 8 : 15);
    find: for (const l of top) for (const piece of (l.cols?.length ? l.cols : [l.t]).flatMap(c => c.split(/\s*[|•·]\s*|\s{2,}/))) {
      const p = piece.trim(); const m = p.match(/^[A-ZÀ-Þ][\wÀ-ÿ.'’ -]{1,40},\s*([A-Za-z.'’ ]{2,40})$/);
      if (m && !/@|\d|https?:|www\./.test(p) && wordsIn(p) <= 6 && countryName(m[1])) { country = countryName(m[1]); countryFrom = 'contact'; countryWhy = p; break find; }
    }
  }

  const summary = sec('summary').map(l => unbullet(l.t)).join(' ').replace(/\s+/g, ' ').slice(0, 600);
  const edu = education.slice(0, 20), exps = experience.slice(0, 40), projs = projects.slice(0, 60); // bounds against a runaway file, not limits anyone should meet
  // where each skill came from: the Skills list, a project, a job, or elsewhere in the file
  const secText = k => sec(k).map(l => l.t).join('\n').toLowerCase();
  const projText = secText('projects'), workText = secText('experience');
  const said = (t, n) => new RegExp(`(?<![a-z0-9])${n.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9])`).test(t);
  for (const s of skills) {
    const tags = srcs.get(s.name.toLowerCase()) || new Set();
    s.from = tags.has('list') ? 'list' : tags.has('projects') || projs.some(p => p.stack.some(x => skillInfo(x).canonical === s.name)) || said(projText, s.name) ? 'projects' : tags.has('experience') || said(workText, s.name) ? 'experience' : 'text';
  }
  // the structured entries saved beside the text lines (R-4.4-03): what the rules read without reading the lines again
  const entries = entriesFor({ experience: exps.map(roleLine), education: edu.map(eduLine), projects: projs.map(projectLine) }, {
    jobs: exps.map(x => ({ ...x, line: roleLine(x) })),
    education: edu.map(x => ({ ...x, subject: subjectOf(x.degree), inProgress: !!x.end && x.level !== 'School' && x.end >= nowYear, line: eduLine(x) })),
    projects: projs.map(x => ({ ...x, line: projectLine(x) })),
  });
  const yearsExp = Math.round(months / 6) / 2;

  // ── what was read, from where; what could not be read; what to check (R-4.4-11). A value shown as read must have its
  // words in the file: one that does not (a title joined to its employer, say) is shown as something to check.
  const norm = t => String(t || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim();
  const whole = ` ${norm(text)} `; const inFile = v => !v || whole.includes(` ${norm(v)} `);
  const read = []; const missing = []; const checks = [];
  const put = (k, label, value, from, words = [value]) => { (words.every(inFile) || k === 'yearsExp' || k === 'gradYear' || k === 'skills' ? read : checks).push({ k, label, value: String(value), from }); };
  if (name) put('name', 'Name', name, nameLine === big ? 'the largest line at the top' : 'the first lines'); else missing.push('name');
  if (headline) put('headline', 'Headline', headline, 'the lines under your name');
  if (country) read.push({ k: 'country', label: 'Country', value: country, from: countryFrom === 'phone' ? `your phone number (${countryWhy})` : `the line “${countryWhy}” at the top` }); else missing.push('country');
  for (const x of edu) put('education', 'Education', eduLine(x), x === forYear ? 'used for your degree and graduation year' : x === topEdu ? 'used for your degree' : '', [x.school, x.degree]);
  if (!edu.length) missing.push('education');
  if (gradYear) read.push({ k: 'gradYear', label: 'Graduation year', value: String(gradYear), from: `from: ${eduLine(forYear)}` });
  else missing.push(topEdu?.level === 'School' ? 'graduation year (only a school-leaving year is listed)' : 'graduation year');
  const counted = exps.filter(x => x.counted);
  read.push({ k: 'yearsExp', label: 'Years of work', value: String(yearsExp), from: counted.length ? `counted from ${counted.map(x => x.title).join('; ')}` : 'no job counted' });
  if (exps.length && !counted.length) checks.push({ k: 'yearsExp', label: 'Years of work', value: '0', from: `no job counted${exps.some(x => x.internship) ? `; ${exps.filter(x => x.internship).length} internship${exps.filter(x => x.internship).length > 1 ? 's' : ''} not counted` : ''}` });
  for (const x of exps) put('experience', x.internship ? 'Internship' : x.activity ? 'Club or society' : 'Job', x.role || x.title, [x.org, x.from ? `${x.from}${x.to && x.to !== x.from ? ` – ${x.to}` : ''}` : 'no dates'].filter(Boolean).join(', '));
  for (const x of projs) put('projects', 'Project', x.name, x.stack.length ? `built with ${x.stack.join(', ')}` : 'stack not found');
  if (skills.length) read.push({ k: 'skills', label: 'Skills', value: String(skills.length), from: ['list', 'projects', 'experience', 'text'].map(f => [f, skills.filter(s => s.from === f).length]).filter(x => x[1]).map(([f, n]) => `${n} from ${{ list: 'your skills list', projects: 'your projects', experience: 'your jobs', text: 'elsewhere in the file' }[f]}`).join(', ') });
  else missing.push('skills');
  const cut = allSkills.length > SKILL_BOUND ? { skills: allSkills.length, kept: SKILL_BOUND } : null;
  return {
    country, countryFrom, countryWhy, // never from an email ending, a name or a school
    name, headline, email, phone, links, linkPlaces, summary, skills, education: edu, experience: exps, projects: projs,
    yearsExp, degree: topEdu?.level || '', gradYear, degreeInProgress,
    student: isStudent(gradYear), // R-4.4-05: graduating after this year, or this year until the end of July
    entries, read, missing, checks, cut,
    chars: text.length, source: linkedin ? 'linkedin' : 'resume',
  };
}
