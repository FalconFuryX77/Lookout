// The person's own facts, read the same way by the server, the window and the extension (RULES.md 4.4). Fixed rules,
// no AI, nothing guessed about what the person wants.
//   - The structured entries saved beside the profile's text lines (R-4.4-02 to R-4.4-04): per project its name, stack,
//     link and year; per job its title, employer, dates, months, whether it is an internship or a club post, and
//     whether it counts toward years of work (the person's tick); per education entry its level, subject, school, end
//     year and whether it is in progress. A text line the person edits is read again into its entry; an entry whose
//     line is unchanged keeps what the person set on it.
//   - Years of work counted from the ticked jobs (R-4.4-03), and the student rule (R-4.4-05, in public/outcome.mjs).
//   - The kinds of work a profile shows (R-4.4-07) and the fields they give (R-4.4-08), each with its evidence in words.
import { isStudent } from './outcome.mjs';
import { FIELDS, COMPUTING_KINDS } from './filters.mjs';
import { skillInfo } from './skills.mjs';
export { isStudent };

// Kinds of work close enough that a headline naming one suits a role of the other.
const NEAR = [['Frontend', 'Full-stack'], ['Backend', 'Full-stack'], ['AI / ML', 'Data Science'], ['Data Science', 'Data Analytics'], ['Data Science', 'Data Engineering'], ['Data Engineering', 'Data Analytics'], ['Backend', 'Data Engineering'], ['Backend', 'DevOps / Cloud'], ['Embedded / Firmware', 'Robotics & Autonomy'], ['Embedded / Firmware', 'Chip Design']];
/** Does a headline suit a role? `kinds`: the kinds of work the headline names ("Mobile", "Backend"; none for "Computer
 * science student"); `kind`: the role's own. One that names other work ("Android Developer" on a machine
 * learning role) says the person wants a different job. A general software role takes any. */
export const headlineSuits = (kinds, kind) => !(kinds || []).length || !kind || /^(Software Engineering|Other)$/.test(kind) || kinds.some(k => k === kind || NEAR.some(p => p.includes(k) && p.includes(kind)));

// ───────────────────────────────────────────── dates (shared with src/resume.mjs)
export const NOW_WORDS = 'present|current|currently|now|ongoing|today|date|till date';
const SEASON = { spring: [2, 4], summer: [5, 7], fall: [8, 11], autumn: [8, 11], winter: [0, 1] };
/** A date as a month count (year * 12 + month), or null. A missing month is January for a start and December for an end. */
export function monthIndex(str, end = false, now = Date.now()) {
  const s = String(str).toLowerCase(); if (new RegExp(NOW_WORDS).test(s)) return new Date(now).getFullYear() * 12 + new Date(now).getMonth();
  const y = Number(s.match(/(?:19|20)\d{2}/)?.[0]); if (!y) return null;
  const name = s.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/)?.[1]; const season = s.match(/spring|summer|fall|autumn|winter/)?.[0];
  const num = s.match(/^(\d{1,2})[/.](?:19|20)\d{2}/)?.[1] || s.match(/(?:19|20)\d{2}[./-](\d{2})/)?.[1];
  const mo = name ? ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(name) : season ? SEASON[season][end ? 1 : 0] : num ? Number(num) - 1 : end ? 11 : 0;
  return y * 12 + Math.max(0, Math.min(11, mo));
}

// ───────────────────────────────────────────── degrees (shared with src/resume.mjs)
export const DEGREES = [
  ['PhD', /\b(ph\.?\s?d\.?|d\.?phil|doctor of philosophy|doctorate|doctoral)\b/i],
  ['Master', /\b(m\.?\s?tech|m\.?\s?sc?\.?|m\.?\s?eng|m\.?e\.|mba|m\.b\.a\.?|mca|m\.?\s?s\.?(?= in| ,|,| \(|$)|m\.?\s?a\.?(?= in|,| \()|master(?:['’]?s)?(?: of [a-z ]+)?|post[- ]?graduate|pgdm|pgp|m\.?phil|m\.s\.|m\.a\.)(?![a-z])/i],
  ['Bachelor', /\b(b\.?\s?tech|b\.?\s?e\.?(?= in| ,|,| \(|\b)|b\.?\s?sc?\.?|b\.?\s?eng|bca|bba|b\.?\s?com|b\.?\s?a\.?(?= in|,| \(|$)|b\.?\s?s\.?(?= in|,| \(|$)|bachelor(?:['’]?s)?(?: of [a-z ]+)?|undergraduate|integrated (?:m|b)\.?\s?tech|dual degree|a\.b\.|s\.b\.|ab(?= in )|b\.a\.|b\.s\.)(?![a-z])/i],
  ['Diploma', /\b(diploma|associate(?:'?s)?(?: degree| of [a-z ]+)?|a\.a\.s?\.?|a\.s\.|certificate (?:in|of)|hnd|hnc|foundation degree)\b/i],
  ['School', /\b(class (?:xii|x|12|10)|(?:10|12)th(?: grade| standard| std)?|higher secondary|senior secondary|secondary school|high school|intermediate|cbse|icse|isc|cisce|hsc|ssc|sslc|igcse|gcses?|a[- ]levels?|matriculation|baccalaureate|abitur|highers)\b/i],
];
const levelOf = t => DEGREES.find(([, re]) => re.test(String(t || '')))?.[0] || '';
// a school a person left at 16 or 18, named without a degree word ("Sunrise Public School, 2023")
const SCHOOL_LEAVING = /\b(?:school|vidyalaya|vidya mandir|high|secondary|junior college|gymnasium|lyc[ée]e|kendriya)\b/i;
export const RANK = { PhD: 5, Master: 4, Bachelor: 3, Diploma: 2, School: 1, '': 0 };

// ───────────────────────────────────────────── the text lines, as the profile writes them
const INTERN = /\bintern(ship)?\b|trainee|co-?op\b|\bojt\b/i;
const ACTIVITY = /\b(club|society|chapter|student|committee|council|fest|volunteer|ambassador|ACM|IEEE|GDSC|GDG|NSS|NCC|e-?cell|hackathon|association)\b/i;
/** One job as a line of the profile: its dates only when the résumé gave them. */
export const roleLine = x => `${x.title}${x.from ? ` (${x.from}${x.to && x.to !== x.from ? ` – ${x.to}` : ''}${x.internship && x.months ? `, ${x.months} month${x.months > 1 ? 's' : ''}` : ''})` : ''}`;
/** One education entry as a line of the profile. */
export const eduLine = e => [e.degree, e.school !== e.degree ? e.school : '', [e.start, e.end].filter(Boolean).join('–'), e.grade].filter(Boolean).join(', ');
/** One project as a line of the profile: "Name (at Employer, 2025) · stack". */
export const projectLine = x => { const note = [x.at ? `at ${x.at}` : '', x.year].filter(Boolean).join(', '); return `${x.name}${note ? ` (${note})` : ''}${x.stack?.length ? ` · ${x.stack.join(', ')}` : ''}`; };

const str = (v, n) => String(v ?? '').trim().slice(0, n);
const yearNum = v => { const n = Number(v); return Number.isInteger(n) && n >= 1900 && n <= 2100 ? n : null; };
const monthsOf = (from, to) => { if (!from) return 0; const a = monthIndex(from), b = monthIndex(to || from, true); return a !== null && b !== null && b >= a ? b - a + 1 : 0; };
/** A job read back from its line ("Software Intern, Contoso Labs (May 2025 – Jul 2025, 3 months)"). */
export function jobOf(line) {
  const l = str(line, 400); const m = l.match(/^(.*?)\s*\(([^()]*)\)\s*$/);
  const title = (m ? m[1] : l).trim(); let from = '', to = '', months = 0;
  if (m) {
    const inner = m[2].replace(/,\s*\d+\s+months?\s*$/i, '').trim(); const given = Number(m[2].match(/(\d+)\s+months?\s*$/i)?.[1]) || 0;
    if (/(?:19|20)\d{2}/.test(inner) || new RegExp(`^(?:${NOW_WORDS})$`, 'i').test(inner)) {
      const parts = inner.split(/\s+[–—-]\s+|\s+to\s+|\s*[–—]\s*/); from = parts[0] || ''; to = parts[1] || from;
      months = given || monthsOf(from, to);
    }
  }
  const comma = title.indexOf(', '); const role = comma > 0 ? title.slice(0, comma) : title; const org = comma > 0 ? title.slice(comma + 2) : '';
  const internship = INTERN.test(title); const activity = !internship && ACTIVITY.test(title);
  return { title, role, org, from, to, months, internship, activity, counted: !!from && from !== to && months > 0 && !internship && !activity };
}
/** An education entry read back from its line ("B.Tech in Information Technology, Northwind Institute, 2023–2027, 8.1/10"). */
export function eduOf(line, now = Date.now()) {
  const l = str(line, 400); const parts = l.split(/,\s*/).map(x => x.trim()).filter(Boolean);
  const level = levelOf(l); const ys = [...l.matchAll(/(?<![\d.])(?:19|20)\d{2}(?!\d)/g)].map(x => Number(x[0]));
  const isYears = p => /^[\d\s–—-]+$/.test(p) && /(?:19|20)\d{2}/.test(p); const isGrade = p => /\d\s*\/\s*\d|%|\b(?:c?gpa|cpi)\b/i.test(p) || /^\d{1,3}\.\d{1,2}$/.test(p);
  const degree = parts.find(p => levelOf(p)) || '';
  // the school is every other part that is not years, a grade or a subject: "Example Institute of Technology, Northfield University" stays whole
  const school = parts.filter(p => p !== degree && !isYears(p) && !isGrade(p) && !/^(?:[A-Z][a-z]+ )*(?:Science|Engineering|Technology|Studies|Arts)$/.test(p)).join(', ');
  const end = ys.length ? Math.max(...ys) : null;
  return { level, degree, subject: subjectOf(degree || l), school, start: ys.length > 1 ? Math.min(...ys) : null, end, grade: parts.find(isGrade) || '', inProgress: !!end && level !== 'School' && end >= new Date(now).getFullYear() };
}
/** What a degree is in: "B.Tech in Information Technology" is Information Technology; "BSc Computer Science" is Computer Science. */
export function subjectOf(degree) {
  const all = String(degree || '').split(',').map(x => x.trim()); const d = all[0];
  // "Bachelor of Technology, Information Technology" (LinkedIn): the subject is the part after the comma
  if (all[1] && /\b(?:of|in)\s+(?:science|arts|engineering|technology)$/i.test(d) && /^[A-Z][A-Za-z &/-]{2,80}$/.test(all[1]) && !levelOf(all[1])) return all[1];
  if (levelOf(d) === 'School') return ''; const m = d.match(/\b(?:in|of)\s+([A-Za-z][A-Za-z &/-]{2,80})$/i);
  if (m && !/^(?:science|arts|engineering|technology|philosophy|business administration)$/i.test(m[1].trim())) return m[1].trim();
  const re = DEGREES.find(([, r]) => r.test(d))?.[1]; const rest = re ? d.replace(re, ' ').replace(/[(),]/g, ' ').replace(/\s+/g, ' ').replace(/^(?:in|of)\s+/i, '').trim() : '';
  return rest.length >= 3 && /^[A-Za-z]/.test(rest) ? rest : m ? m[1].trim() : '';
}
/** A project read back from its line ("Pocket Budget (2025) · Flutter, Dart, Firebase"). */
export function projectOf(line) {
  const l = str(line, 400); const [head, stack = ''] = l.split(/\s+·\s+/);
  const m = head.match(/^(.*?)\s*\(([^()]*)\)\s*$/); const note = m ? m[2] : '';
  // the stack ends at a semicolon: what follows is a description typed after it ("· Go, React; a tide-chart app")
  return { name: (m ? m[1] : head).trim(), at: note.match(/\bat ([^,]+)/)?.[1]?.trim() || '', year: note.match(/(?:19|20)\d{2}/)?.[0] || '', stack: stack.split(';')[0].split(/\s*,\s*/).map(x => x.trim()).filter(Boolean), link: '' };
}

// each kind of entry, its values checked (entries come back from the window, so nothing in them is trusted)
const cleanJob = (e, line) => ({ line, title: str(e.title, 140), role: str(e.role, 90), org: str(e.org, 80), from: str(e.from, 30), to: str(e.to, 30), months: Math.max(0, Math.min(1200, Math.round(Number(e.months) || 0))), internship: e.internship === true, activity: e.activity === true, counted: e.counted === true });
const cleanEdu = (e, line) => ({ line, level: Object.hasOwn(RANK, e.level) ? e.level : '', degree: str(e.degree, 110), subject: str(e.subject, 80), school: str(e.school, 110), start: yearNum(e.start), end: yearNum(e.end), grade: str(e.grade, 20), inProgress: e.inProgress === true });
const cleanProject = (e, line) => ({ line, name: str(e.name, 140), at: str(e.at, 80), year: str(e.year, 4), stack: (Array.isArray(e.stack) ? e.stack : []).map(x => str(x, 40)).filter(Boolean).slice(0, 40), link: str(e.link, 300) });
/**
 * The profile's structured entries for its text lines: an entry given for a line (from the résumé reader, or saved
 * before) is kept, with the person's tick; a line with no entry, or one the person changed, is read again from its words.
 */
export function entriesFor(p = {}, given = p.entries, now = Date.now()) {
  const g = given && typeof given === 'object' ? given : {}; const next = {};
  const pair = (sec, lines, prev, make, clean) => {
    const L = (Array.isArray(lines) ? lines : []).map(x => String(x)); const old = (Array.isArray(prev) ? prev : []).filter(e => e && typeof e === 'object');
    const okId = e => typeof e.id === 'string' && new RegExp(`^${sec}:\\d{1,6}$`).test(e.id);
    // entries saved before they had ids: the id is the line's place, as tailored CVs saved before then name them
    const legacy = !old.some(okId);
    let n = Math.max(0, Math.min(900000, Math.floor(Number(g.next?.[sec])) || 0), legacy ? L.length : 0, ...old.filter(okId).map(e => Number(e.id.split(':')[1]) + 1));
    const taken = new Set(); const used = new Set();
    const hits = L.map(line => { const h = old.find(e => e.line === line && !used.has(e)); if (h) used.add(h); return h; });
    // a line's head: what comes before its dates, employer or stack ("Campus Market", "Data Intern")
    const head = l => String(l || '').split(/\s*[(,·|–—;]\s*/)[0].trim().toLowerCase();
    const free = e => e && !used.has(e) && !L.includes(e.line);
    const out = L.map((line, i) => {
      const hit = hits[i];
      // an unchanged line keeps its entry and id; an edited line keeps the id of the entry it replaced when it starts
      // the same way (the same project or job with new dates, stack or words), the one in its place first
      const was = hit || (free(old[i]) && head(old[i].line) === head(line) ? old[i] : old.find(e => free(e) && head(e.line) && head(e.line) === head(line)) || null);
      let id = legacy ? `${sec}:${i}` : was && okId(was) ? was.id : '';
      if (!id || taken.has(id)) id = `${sec}:${n++}`;
      taken.add(id); if (!hit && was) used.add(was);
      return { id, ...clean(hit || make(line), line) };
    });
    next[sec] = n; return out;
  };
  return {
    jobs: pair('experience', p.experience, g.jobs, jobOf, cleanJob),
    education: pair('education', p.education, g.education, l => eduOf(l, now), cleanEdu),
    projects: pair('projects', p.projects, g.projects, projectOf, cleanProject),
    // the next id of each kind, so an id is never given to a second entry (a role's CV picks are kept by id)
    next,
  };
}
// ───────────────────────────────────────────── editing one entry (Profile's entry editor and the agent's change_profile)
/** The levels Profile offers for an education entry: [value, label]. School is split into Class X and Class XII. */
export const EDU_LEVELS = [['School:10', 'School (Class X)'], ['School:12', 'School (Class XII)'], ['Diploma', 'Diploma'], ['Bachelor', 'Bachelor'], ['Master', 'Master'], ['PhD', 'PhD'], ['', 'Other']];
const LEVEL_WORD = { Diploma: 'Diploma', Bachelor: "Bachelor's", Master: "Master's", PhD: 'PhD' };
/** Which of the two school rows an entry is ("Class XII", "12th", "HSC" are XII; anything else at School is X). */
export const schoolStage = e => (/\b(?:xii|12(?:th)?|hsc|higher secondary|senior secondary|isc|a[- ]levels?|intermediate)\b/i.test(`${e?.degree || ''} ${e?.line || ''}`) ? '12' : '10');
/** The Level picker's value for an entry. */
export const eduLevelValue = e => (e?.level === 'School' ? `School:${schoolStage(e)}` : EDU_LEVELS.some(([v]) => v === e?.level) ? e.level : '');
/**
 * The degree's words for a level and a subject. An entry's own words are kept when its level and subject still fit
 * them ("B.Tech in Information Technology" stays); otherwise they are written plainly ("Master's in Data Science").
 */
export function degreeWords(levelValue, subject, prev = {}) {
  const [level, stage] = String(levelValue || '').split(':'); const subj = String(subject || '').trim();
  const prevDeg = String(prev.degree || '').trim();
  const sameLevel = prevDeg && levelOf(prevDeg) === (level || '') && (level !== 'School' || schoolStage({ degree: prevDeg }) === (stage || '10'));
  const sameSubject = !subj || subjectOf(prevDeg).toLowerCase() === subj.toLowerCase() || prevDeg.toLowerCase().includes(subj.toLowerCase());
  if (sameLevel && sameSubject) return prevDeg;
  if (level === 'School') { const cls = stage === '12' ? 'Class XII' : 'Class X'; const board = prevDeg.match(/\b(?:cbse|icse|isc|cisce|igcse|hsc|ssc|sslc|ib|state board)\b/i)?.[0]; return board ? `${cls} (${board.toUpperCase()})` : cls; }
  if (!level) return subj || prevDeg;
  return subj ? `${LEVEL_WORD[level]} in ${subj}` : LEVEL_WORD[level];
}
const FIELDS_OF = {
  education: { level: 'string', subject: 'string', school: 'string', start: 'year', end: 'year', grade: 'string', inProgress: 'boolean', degree: 'string' },
  experience: { role: 'string', org: 'string', from: 'string', to: 'string', internship: 'boolean', counted: 'boolean' },
  projects: { name: 'string', at: 'string', year: 'string', stack: 'list', link: 'string' },
};
export const ENTRY_FIELDS = Object.fromEntries(Object.entries(FIELDS_OF).map(([k, v]) => [k, Object.keys(v)]));
const SEC_KEY = { education: 'education', experience: 'jobs', projects: 'projects' };
/** Checks one entry's fields for a kind; returns the cleaned fields or throws an Error that says what is wrong. */
export function checkEntryFields(kind, fields = {}) {
  const spec = FIELDS_OF[kind]; if (!spec) throw new Error('kind is one of: education, experience, projects.');
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) throw new Error('fields is an object.');
  const out = {};
  for (const [k, v] of Object.entries(fields)) {
    const t = spec[k]; if (!t) throw new Error(`${k} is not a field of ${kind}. Fields: ${Object.keys(spec).join(', ')}.`);
    if (t === 'string') { if (v !== null && typeof v !== 'string') throw new Error(`${k} is text.`); out[k] = str(v, k === 'link' ? 300 : 140); }
    else if (t === 'year') { if (v === null || v === '') { out[k] = null; continue; } const n = yearNum(v); if (n === null) throw new Error(`${k} is a year from 1900 to 2100, or empty.`); out[k] = n; }
    else if (t === 'boolean') { if (typeof v !== 'boolean') throw new Error(`${k} is true or false.`); out[k] = v; }
    else if (t === 'list') { if (!Array.isArray(v)) throw new Error(`${k} is a list of names.`); out[k] = v.map(x => str(x, 40)).filter(Boolean).slice(0, 40); }
  }
  if (kind === 'education' && 'level' in out && !EDU_LEVELS.some(([v]) => v === out.level) && !Object.hasOwn(RANK, out.level)) throw new Error(`level is one of: ${EDU_LEVELS.map(([v, l]) => `${v || '""'} (${l})`).join(', ')}.`);
  if (kind === 'education' && out.start && out.end && out.start > out.end) throw new Error('start is after end.');
  if (kind === 'projects' && out.link && !/^https?:\/\/\S+$/i.test(out.link)) throw new Error('link is an http or https address.');
  return out;
}
/** An entry with new fields, and its line written from them (the line is what older code and the CV read). */
function rebuilt(kind, prev, f) {
  if (kind === 'education') {
    const levelValue = 'level' in f ? f.level : eduLevelValue(prev); const [level] = String(levelValue).split(':');
    const subject = 'subject' in f ? f.subject : prev.subject || '';
    const degree = 'degree' in f && f.degree ? f.degree : degreeWords(levelValue, subject, prev);
    const e = { ...prev, level: Object.hasOwn(RANK, level) ? level : '', subject: level === 'School' ? '' : subject, degree, school: 'school' in f ? f.school : prev.school || '', start: 'start' in f ? f.start : prev.start ?? null, end: 'end' in f ? f.end : prev.end ?? null, grade: 'grade' in f ? f.grade : prev.grade || '' };
    e.inProgress = 'inProgress' in f ? f.inProgress : !!prev.inProgress;
    return { ...e, line: eduLine(e) };
  }
  if (kind === 'experience') {
    const role = 'role' in f ? f.role : prev.role || prev.title || ''; const org = 'org' in f ? f.org : prev.org || '';
    const e = { ...prev, role, org, title: [role, org].filter(Boolean).join(', '), from: 'from' in f ? f.from : prev.from || '', to: 'to' in f ? f.to : prev.to || '' };
    if ('internship' in f) e.internship = f.internship; if ('counted' in f) e.counted = f.counted;
    e.months = e.from ? (monthIndex(e.to || e.from, true) ?? 0) - (monthIndex(e.from) ?? 0) + 1 : 0; if (!(e.months > 0)) e.months = 0;
    return { ...e, line: roleLine(e) };
  }
  const e = { ...prev, name: 'name' in f ? f.name : prev.name || '', at: 'at' in f ? f.at : prev.at || '', year: 'year' in f ? f.year : prev.year || '', stack: 'stack' in f ? f.stack : prev.stack || [], link: 'link' in f ? f.link : prev.link || '' };
  return { ...e, line: projectLine(e) };
}
/**
 * Add, change or remove one entry of a profile. op: 'add' | 'change' | 'remove'; id for change and remove.
 * Returns { lines, entries, entry }: the section's new text lines and the profile's new entries, ids kept (a role's CV
 * picks name them). Throws an Error that says what is wrong.
 */
export function editEntry(profile = {}, kind, op, id = '', fields = {}) {
  const sec = SEC_KEY[kind]; if (!sec) throw new Error('kind is one of: education, experience, projects.');
  const all = entriesFor(profile); const list = [...all[sec]];
  const f = op === 'remove' ? {} : checkEntryFields(kind, fields);
  let entry = null;
  if (op === 'add') {
    const n = all.next?.[kind] ?? list.length; const nid = `${kind}:${n}`;
    entry = { id: nid, ...rebuilt(kind, {}, f) };
    if (!entry.line.trim()) throw new Error('Nothing to add: give at least one field.');
    // education newest first: a new entry goes in by its end year
    const at = kind === 'education' ? list.findIndex(e => (e.end || 0) < (entry.end || 9999)) : -1;
    list.splice(at < 0 ? list.length : at, 0, entry); all.next = { ...all.next, [kind]: n + 1 };
  } else {
    const i = list.findIndex(e => e.id === id); if (i < 0) throw new Error(`No ${kind} entry with id "${id}". The ids are in get_profile's entries.`);
    if (op === 'remove') list.splice(i, 1);
    else if (op === 'change') { entry = { id, ...rebuilt(kind, list[i], f) }; if (!entry.line.trim()) throw new Error('That would leave the entry empty: remove it instead.'); list[i] = entry; }
    else throw new Error('op is add, change or remove.');
  }
  // education reads newest first (by end year, then start; an entry with no year keeps its place after those with one)
  if (kind === 'education') { const yr = e => e.end || e.start || 0; list.sort((a, b) => (yr(b) && yr(a) ? yr(b) - yr(a) : yr(a) ? -1 : yr(b) ? 1 : 0)); }
  const lines = list.map(e => e.line);
  return { lines, entries: { ...all, [sec]: list }, entry };
}

/** Each structured entry by the id a tailored CV line names ("experience:0", "projects:2"). */
export const entryById = e => new Map([...(e?.jobs || []), ...(e?.education || []), ...(e?.projects || [])].map(x => [x.id, x]));

// ───────────────────────────────────────────── years of work (R-4.4-03)
/**
 * Years of paid work from the jobs that count (ticked; by default every dated job that is not an internship or a club
 * post): overlapping spans counted once, rounded to half years. { years, months, counted, internships, clubs, unticked, undated }.
 */
export function yearsOf(jobs = [], now = Date.now()) {
  const spans = []; const out = { counted: [], internships: [], clubs: [], unticked: [], undated: [] };
  for (const j of jobs) {
    const a = j.from ? monthIndex(j.from, false, now) : null, b = j.from ? monthIndex(j.to || j.from, true, now) : null;
    const dated = a !== null && b !== null && b >= a && j.from !== j.to;
    if (j.counted && dated) { spans.push([a, b]); out.counted.push(j); }
    else if (j.internship) out.internships.push(j); else if (j.activity) out.clubs.push(j); else if (!dated) out.undated.push(j); else out.unticked.push(j);
  }
  spans.sort((x, y) => x[0] - y[0]); let months = 0, endAt = -1;
  for (const [a, b] of spans) { const s = Math.max(a, endAt + 1); if (b >= s) { months += b - s + 1; endAt = b; } }
  return { years: Math.round(months / 6) / 2, months, ...out };
}
/** "1 year 7 months", "6 years" */
export const spanWords = m => { const y = Math.floor(m / 12), r = m % 12; return [y ? `${y} year${y > 1 ? 's' : ''}` : '', r ? `${r} month${r > 1 ? 's' : ''}` : ''].filter(Boolean).join(' ') || '0 months'; };

/** The education entry used for the degree and graduation year: the highest level, the later of ties; a school-leaving entry never gives the year (R-4.4-04). */
export function topEducation(list = []) {
  const ranked = [...list].sort((a, b) => RANK[b.level || ''] - RANK[a.level || ''] || (b.end || 0) - (a.end || 0));
  const top = ranked[0] || null;
  const forYear = ranked.find(e => e.level && e.level !== 'School') || ranked.find(e => !e.level && !SCHOOL_LEAVING.test(`${e.school} ${e.degree}`)) || null;
  return { top, forYear, gradYear: forYear?.end || null };
}

// ───────────────────────────────────────────── kinds of work (R-4.4-07): the one table
// Skill -> the kinds it points to (at most two). A kind is the person's when one skill in a project's stack points to
// it, or two different skills on the profile do (`one`: a single listed skill is enough). `project`: only from a
// project's stack. Python, SQL, Java, Git, Docker, Linux and Excel point to no kind.
export const SKILL_KINDS = {
  Mobile: { skills: ['Flutter', 'React Native', 'SwiftUI', 'Jetpack Compose', 'Android', 'iOS', 'Kotlin', 'Swift'] },
  Backend: { skills: ['FastAPI', 'Django', 'Flask', 'Express', 'NestJS', 'Spring Boot', 'Node.js', 'Rails', 'Laravel', 'GraphQL', 'gRPC', 'Microservices', 'Kafka', 'RabbitMQ', 'Redis', 'Celery'] },
  Frontend: { skills: ['React', 'Next.js', 'Vue', 'Nuxt', 'Angular', 'Svelte', 'Redux', 'Tailwind', 'HTML', 'CSS'] },
  'AI / ML': { skills: ['PyTorch', 'TensorFlow', 'JAX', 'scikit-learn', 'LLMs', 'RAG', 'LangChain', 'LlamaIndex', 'Hugging Face', 'Machine Learning', 'Deep Learning', 'NLP', 'Computer Vision', 'MLOps', 'Generative AI', 'AI Agents', 'Fine-tuning', 'Reinforcement Learning'] },
  'Data Science': { skills: ['Pandas', 'NumPy', 'Statistics', 'R'] },
  'Data Engineering': { skills: ['Spark', 'Airflow', 'dbt', 'ETL', 'Data Pipelines', 'Snowflake', 'BigQuery', 'Databricks', 'Redshift', 'Kafka'] },
  'Data Analytics': { skills: ['Tableau', 'Power BI', 'Looker'] },
  'DevOps / Cloud': { skills: ['AWS', 'GCP', 'Azure', 'Kubernetes', 'Terraform', 'CI/CD', 'GitHub Actions', 'Jenkins', 'Ansible', 'Prometheus', 'Grafana', 'Serverless', 'SRE', 'DevOps'] },
  Security: { skills: ['Penetration Testing', 'SIEM', 'Splunk'] },
  'QA / Testing': { skills: ['Selenium', 'Cypress', 'Playwright', 'Jest'] },
  'Embedded / Firmware': { skills: ['Arduino', 'Raspberry Pi', 'Embedded', 'Firmware', 'Verilog', 'VHDL', 'FPGA'] },
  'Chip Design': { skills: ['Verilog', 'VHDL', 'FPGA'], project: true },
  'Robotics & Autonomy': { skills: ['ROS', 'Robotics'], project: true },
  'Tech Consulting': { skills: ['SAP', 'Salesforce', 'ServiceNow'], one: true },
};
export const NO_KIND = ['Python', 'SQL', 'Java', 'Git', 'Docker', 'Linux', 'Excel'];
// Words in the headline, a job title or the degree subject -> kind. Business, design, product, science and core
// engineering kinds come only from these words, never from a listed skill. `noDegree`: from a headline or title only.
export const WORD_KINDS = [
  ['Full-stack', /\bfull[- ]?stack\b|\bmern\b|\bmean stack\b/i],
  ['Mobile', /\bmobile\b|\bandroid\b|\bios\b|\bflutter\b|\breact native\b/i],
  ['Backend', /\bback[- ]?end\b|\bserver[- ]side\b|\bapi developer\b/i],
  ['Frontend', /\bfront[- ]?end\b|\bui (?:developer|engineer)\b/i],
  ['AI / ML', /\bmachine learning\b|\b(?:ai|ml|llm) (?:engineer|developer|researcher)\b|\bdeep learning\b|\bartificial intelligence\b|\bcomputer vision\b|\bnlp\b/i],
  ['Data Science', /\bdata scien(?:ce|tist)s?\b/i],
  ['Data Engineering', /\bdata engineer(?:ing)?\b/i],
  ['Data Analytics', /\b(?:data|bi|business intelligence|analytics) analyst\b|\bdata analytics\b|\bbusiness intelligence\b/i],
  ['DevOps / Cloud', /\bdevops\b|\bcloud (?:engineer|architect|developer|computing)\b|\bsite reliability\b|\bsre\b|\bplatform engineer\b|\binfrastructure engineer\b/i],
  ['Security', /\b(?:cyber|information|network|application|cloud)[- ]?security\b|\bsecurity (?:engineer|analyst)\b|\bpenetration tester\b|\bsoc analyst\b|\bcybersecurity\b/i],
  ['QA / Testing', /\bqa\b|\bquality assurance\b|\btest(?:ing)? engineer\b|\bsdet\b|\b(?:software|automation|manual) tester\b/i],
  ['Embedded / Firmware', /\bembedded\b|\bfirmware\b/i],
  ['Chip Design', /\basic\b|\brtl\b|\bvlsi\b|\bdesign verification\b|\bchip design\b|\bfpga (?:engineer|developer)\b/i],
  ['Robotics & Autonomy', /\brobotics\b|\bautonomous\b|\bautonomy\b/i],
  ['IT & Support', /\bit support\b|\bhelp ?desk\b|\bsystems? administrator\b|\bsysadmin\b|\b(?:technical|it|desktop) support\b|\bsupport engineer\b/i],
  ['Tech Consulting', /\b(?:it|technology|technical|sap|salesforce|servicenow|software|digital) consultant\b|\btech(?:nology)? consulting\b/i],
  ['Solutions & Pre-sales', /\bsolutions? (?:engineer|architect|consultant)\b|\bpre-?sales\b|\bsales engineer\b/i, 'noDegree'],
  ['Technical Program / Product', /\btechnical (?:program|product|project) manager\b|\btpm\b/i, 'noDegree'],
  ['Quant', /\bquant(?:itative)? (?:developer|analyst|researcher|trader|engineer)\b|\bquant\b/i],
  ['Software Engineering', /\bsoftware (?:engineer(?:ing)?|developer|development)\b|\bsde\b|\bswe\b|\bprogrammer\b|\b(?:web|app|application|java|python|\.net) developer\b|\bcomputer (?:science|engineering|applications)\b|\binformation technology\b|\bcomputing\b|\bbca\b|\bmca\b/i],
  ['Hardware / Electrical', /\belectrical\b|\belectronics?\b|\bhardware engineer\b|\bpcb\b/i],
  ['Mechanical', /\bmechanical\b|\bmechatronics\b/i],
  ['Civil / Construction', /\bcivil\b|\bconstruction\b|\bstructural engineer/i],
  ['Chemical / Materials', /\bchemical engineer|\bmaterials? (?:science|engineer)|\bmetallurg/i],
  ['Aerospace', /\baerospace\b|\baeronautic/i],
  ['Manufacturing', /\bmanufacturing\b|\bproduction engineer\b|\bindustrial engineer/i],
  ['Product', /(?<!technical )\bproduct (?:manager|owner|management)\b/i],
  ['Design', /\bdesigner\b|\b(?:ux|ui\/ux|ux\/ui|ui|graphic|visual|interaction|communication|fashion) design\b|\b(?:bachelor|master)s? of design\b|\b[bm]\.?\s?des\b/i],
  ['Sales', /(?<!pre-?)\bsales\b(?! engineer)|\bbusiness development\b|\baccount executive\b/i],
  ['Marketing', /\bmarketing\b|\bseo\b|\bgrowth (?:manager|marketer)\b/i],
  ['Customer Success', /\bcustomer (?:success|support|service)\b/i],
  ['Operations', /\boperations (?:manager|analyst|associate|executive)\b/i],
  ['Finance', /\bfinance\b|\bfinancial analyst\b|\baccount(?:ant|ing)\b/i],
  ['HR / Recruiting', /\bhuman resources\b|\bhr\b|\brecruit(?:er|ing|ment)\b|\btalent acquisition\b/i],
  ['Legal', /\blegal\b|\blawyer\b|\battorney\b|\bparalegal\b|\bllb\b|\bjuris/i],
  ['Research', /\bresearch(?:er| scientist| engineer)\b/i],
  ['Biotech / Life Sciences', /\bbiotech|\bbiolog|\blife sciences?\b|\bbioinformatic/i],
];
// Degree subject -> fields (R-4.4-08)
const DEGREE_FIELDS = [
  [/\bcomput|\binformation technology\b|\bsoftware\b|\bdata\b|\bartificial intelligence\b|\b(?:ai|ml)\b|\bcyber|\bbca\b|\bmca\b/i, ['Computing']],
  [/\belectric|\belectronic/i, ['Core Engineering']],
  [/\bmechanic|\bcivil\b|\bchemical\b|\baerospace\b|\baeronaut|\bproduction\b|\bindustrial\b|\bmetallurg/i, ['Core Engineering']],
  [/\bbusiness\b|\bcommerce\b|\bb\.?\s?com\b|\beconomics\b|\bfinance\b|\bmanagement\b|\bmba\b|\bbba\b|\baccount/i, ['Business']],
  [/\bdesign\b/i, ['Product & Design']],
  [/\bbiolog|\bbiotech|\bchemistry\b|\bphysics\b|\bmathematics\b|\bmaths?\b/i, ['Science & Research']],
];
const FIELD_OF = Object.fromEntries(Object.entries(FIELDS).flatMap(([f, ks]) => ks.map(k => [k, f])));
const canon = s => skillInfo(String(s || '')).canonical.toLowerCase();
const KIND_BY_SKILL = new Map();
for (const [kind, d] of Object.entries(SKILL_KINDS)) for (const s of d.skills) { const k = canon(s); if (!KIND_BY_SKILL.has(k)) KIND_BY_SKILL.set(k, []); KIND_BY_SKILL.get(k).push(kind); }
const NONE = new Set(NO_KIND.map(canon));
/** The kinds one skill points to (never more than two). */
export const kindsOfSkill = s => (NONE.has(canon(s)) ? [] : (KIND_BY_SKILL.get(canon(s)) || []).slice(0, 2));
const listWords = a => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);

/**
 * The kinds of work a profile shows, by the rules of R-4.4-07, and the fields they give (R-4.4-08), each with its
 * evidence in words: { kinds: [...], why: { kind: 'Flutter in Pocket Budget, Kotlin in your skills' }, fields, fieldWhy }.
 * No cap on the number of kinds. Nothing about wishes is inferred.
 */
export function kindsOf(p = {}, now = Date.now()) {
  const e = p.entries && typeof p.entries === 'object' ? p.entries : entriesFor(p, undefined, now);
  const ev = new Map(); const add = (k, t) => { if (!ev.has(k)) ev.set(k, []); if (!ev.get(k).includes(t)) ev.get(k).push(t); };
  // 1. a skill in a project's stack
  for (const pr of e.projects || []) for (const s of pr.stack || []) for (const k of kindsOfSkill(s)) add(k, `${skillInfo(s).canonical} in ${pr.name || 'a project'}`);
  // 2. two different skills on the profile (one is enough for `one` kinds); project-only kinds never come from a list
  const listed = (p.skills || []).map(s => (typeof s === 'string' ? s : s?.name)).filter(Boolean);
  const byKind = new Map(); for (const s of listed) for (const k of kindsOfSkill(s)) { if (!byKind.has(k)) byKind.set(k, []); byKind.get(k).push(skillInfo(s).canonical); }
  for (const [k, ss] of byKind) {
    const d = SKILL_KINDS[k] || {}; if (d.project) continue; const u = [...new Set(ss)];
    // a skill already named in a project is not said twice
    const more = ev.has(k) ? u.filter(s => !ev.get(k).some(t => t.startsWith(`${s} in `))) : u;
    if ((u.length >= 2 || (d.one && u.length) || ev.has(k)) && more.length) add(k, `${listWords(more)} in your skills`);
  }
  // 3. the headline, job titles (not club posts) and the degree subject
  const said = [];
  // (a headline is quoted without any email address, link or phone number it carries)
  const head = String(p.headline || '').replace(/\S+@\S+|https?:\/\/\S+|www\.\S+|\+?\d[\d\s().-]{6,}\d/g, ' ').replace(/\s*[·|•,;]\s*(?=[·|•,;]|$)/g, '').replace(/\s+/g, ' ').trim();
  if (head) said.push([head, `your headline “${head.slice(0, 80)}”`, false]);
  for (const j of e.jobs || []) if (!j.activity && j.role) said.push([j.role, `your title “${j.role}”`, false]);
  for (const d of e.education || []) if (d.level !== 'School' && (d.subject || d.degree)) said.push([`${d.degree} ${d.subject}`, `your degree, ${d.subject || d.degree}`, true]);
  for (const [text, where, degree] of said) {
    // the most specific words first: "Sales Engineer" is pre-sales, not sales; "Technical Product Manager" not product
    for (const [k, re, only] of WORD_KINDS) if (!(degree && only === 'noDegree') && re.test(text)) add(k, where);
  }
  // 4. Full-stack when Frontend and Backend both are; Software Engineering with any other computing kind
  if (ev.has('Frontend') && ev.has('Backend')) add('Full-stack', 'Frontend and Backend both');
  const otherComputing = [...ev.keys()].filter(k => COMPUTING_KINDS.has(k) && k !== 'Software Engineering');
  if (otherComputing.length) add('Software Engineering', `with ${listWords(otherComputing.slice(0, 3))}${otherComputing.length > 3 ? ' and more' : ''}`);
  const order = Object.values(FIELDS).flat(); const kinds = [...ev.keys()].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  // fields: each kind's, plus the degree subject's; electrical or electronics is also Computing when software shows
  const fields = new Map(); const addF = (f, t) => { if (f === 'Other') return; if (!fields.has(f)) fields.set(f, []); if (!fields.get(f).includes(t)) fields.get(f).push(t); };
  for (const k of kinds) addF(FIELD_OF[k], k);
  for (const d of e.education || []) if (d.level !== 'School') { const t = `${d.degree} ${d.subject}`; for (const [re, fs] of DEGREE_FIELDS) if (re.test(t)) for (const f of fs) addF(f, `your degree, ${d.subject || d.degree}`); if (/\belectric|\belectronic/i.test(t) && otherComputing.length) addF('Computing', `your degree, ${d.subject || d.degree}, and your computing work`); }
  const fOrder = Object.keys(FIELDS);
  return { kinds, why: Object.fromEntries(kinds.map(k => [k, ev.get(k).join(', ')])), fields: [...fields.keys()].sort((a, b) => fOrder.indexOf(a) - fOrder.indexOf(b)), fieldWhy: Object.fromEntries([...fields].map(([f, t]) => [f, t.join(', ')])) };
}
