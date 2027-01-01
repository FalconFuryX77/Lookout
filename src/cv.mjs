// What a person's own agent writes for one role, checked against their profile before Lookout keeps it.
//
// A tailored CV arrives as sections of lines, each naming the profile entry it came from ("experience:0",
// "projects:2", "skills"). Lookout checks every line against that entry (and, failing that, every entry): each
// number it states must be there, and most of its words. A line that cannot be traced is kept but marked "Not found
// on your profile: remove or confirm", and it is left out of every PDF until the person confirms it. Lookout never
// silently accepts experience the profile does not hold, whoever wrote it.
//
// The PDF is made here, from a fixed template in the app's look (a serif for headings, ink on white), printed to one
// page by an installed Chromium browser over CDP (Page.printToPDF), as src/browser.mjs drives it. No dependency.

import { headingOf } from './resume.mjs';
import { entriesFor, headlineSuits } from '../public/person.mjs';
import { classifyRole } from './taxonomy.mjs';

export const CV_SECTIONS = ['headline', 'skills', 'education', 'experience', 'projects', 'pitch'];
const SECTION_NAME = { headline: 'Headline', skills: 'Skills', education: 'Education', experience: 'Experience', projects: 'Projects', pitch: 'Pitch' };
const STOP = new Set('a an and are as at be been but by for from has have in into is it its of on or our over per so than that the their them they this to under up via was we were what when where which while with within without you your i my me am also more most very just about across after before during each both other such only own same then there these those'.split(' '));
// verbs that state nothing on their own: a line may use them though the profile's entry does not
const PLAIN_VERBS = new Set('built build building developed develop developing designed design designing created create creating implemented implement implementing worked work working wrote write writing made make making used use using maintained maintain contributed contribute wrote helped help programmed coded studied study studying completed complete'.split(' '));
const NUMBER_WORDS = new Set('one two three four five six seven eight nine ten eleven twelve fifteen twenty thirty forty fifty hundred hundreds thousand thousands million millions billion billions dozen dozens half double twice triple'.split(' '));
const tokens = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').match(/[a-z0-9][a-z0-9+#.]*/g)?.map(t => t.replace(/\.+$/, '')).filter(Boolean) || [];
const isNumber = t => /\d/.test(t) || NUMBER_WORDS.has(t);
const stem = t => (t.length > 5 ? t.slice(0, 5) : t);
const CLAIMS = /\b(?:coursework|certifi\w+|award\w*|scholarships?|patent\w*)\b/gi;

/** The kinds of work a headline names, each part read like a title: "Android Developer and API Engineer" names
 * Mobile and Backend, "Computer science student" none in particular. */
export const headlineKinds = text => [...new Set(String(text || '').split(/\s+and\s+|\s*[|,/&·•;]\s*|\s+[-–—]\s+/i).map(x => x.trim()).filter(x => x.length > 2).map(x => classifyRole(x)).filter(k => k && !/^(Software Engineering|Other)$/.test(k)))];
/** The profile's headline as it goes on a CV for this role, or '' when it names other work than the role's. */
export const headlineFor = (headline, role) => (headlineSuits(headlineKinds(headline), role?.specialty) ? String(headline || '') : '');

/**
 * The profile's entries a CV line may come from, each with its id ("experience:0", "skills", "headline"). Education,
 * experience and projects are the profile's structured entries (public/person.mjs), with their ids and what was read
 * from each line (`facts`). `say` rewrites each text as it is shown (the agent's copy leaves out contact details).
 */
export function profileEntries(p = {}, say = t => t) {
  const out = []; const e = entriesFor(p, p.entries);
  const facts = { education: e.education, experience: e.jobs, projects: e.projects };
  if (p.headline) out.push({ id: 'headline', section: 'headline', text: say(String(p.headline)) });
  if ((p.skills || []).length) out.push({ id: 'skills', section: 'skills', text: p.skills.join(', ') });
  for (const k of ['education', 'experience', 'projects']) for (const x of facts[k]) { const text = say(String(x.line || '')); if (text.trim()) { const { line, id, ...rest } = x; out.push({ id, section: k, text, facts: rest }); } }
  if (p.pitch) out.push({ id: 'pitch', section: 'pitch', text: say(String(p.pitch)) });
  return out;
}
const clip = (s, n) => { const t = String(s).replace(/\s+/g, ' ').trim(); if (t.length <= n) return t; const cut = t.slice(0, n); return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), n * 0.6)).replace(/[\s,;:·(-]+$/, '')}…`; };
/**
 * The person's own résumé (the file they imported, src/cvpicks.mjs), cut into the part that belongs to each entry of
 * the profile and the parts that belong to none (a publication, a certification, a project not on the profile). The
 * profile keeps one line per job and project; the résumé has what was done there, in the person's own words, and a CV
 * may use both. Returns { of: Map(entry id -> its text), loose: [{ heading, kind, title, text }] }.
 */
export function resumeParts(text, entries = []) {
  const of = new Map(); const loose = [];
  const key = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9+#]/g, '');
  const BULLET = /^\s*[•●▪◦‣∙·*–—-]\s+/;
  // what names an entry in the résumé: a project's name; a job's title and its employer; a degree's school
  const names = entries.filter(e => ['education', 'experience', 'projects'].includes(e.section)).map(e => {
    const f = e.facts || {}; const project = String(f.name || e.text).split(/\s+[|·]\s+|\s+\((?:19|20)\d\d/)[0];
    const need = e.section === 'projects' ? [project] : e.section === 'experience' ? String(f.title || e.text).split(/\s*[(:]/)[0].split(/\s*(?:,|\s@\s|\s[-|—–]\s|\bat\b)\s*/).filter(x => !/^[\d\s–-]*$/.test(x)).slice(0, 2) : [f.school];
    return { id: e.id, section: e.section, need: need.map(key).filter(k => k.length >= 2) };
  }).filter(n => n.need.length && n.need.join('').length >= 4);
  let heading = '', kind = '', cur = null, afterBullet = false;
  const add = line => { if (!cur) { cur = { heading, kind, title: BULLET.test(line) ? '' : line, text: '' }; loose.push(cur); } if (typeof cur === 'string') of.set(cur, `${of.get(cur) || ''}${of.has(cur) ? '\n' : ''}${line}`); else cur.text += `${cur.text ? '\n' : ''}${line}`; };
  const rows = String(text || '').split(/\r?\n/).filter(r => r.trim());
  for (const [i, raw] of rows.entries()) {
    const line = raw.replace(/\s+/g, ' ').trim();
    const bullet = BULLET.test(raw); const h = bullet ? null : headingOf(line);
    if (h) { heading = line; kind = h; cur = null; afterBullet = false; continue; }
    if (!heading) continue; // the name and contact lines above the first section
    if (!bullet) {
      // (a job's title and employer may stand on two lines)
      const next = rows[i + 1] && !BULLET.test(rows[i + 1]) ? rows[i + 1].replace(/\s+/g, ' ') : ''; const k = key(line); const k2 = k + key(next);
      const hit = line.length <= 200 && names.find(n => (!SECTION_KINDS.includes(kind) || kind === 'other' || kind === n.section) && n.need.some(x => k.includes(x)) && n.need.every(x => k2.includes(x)));
      if (hit) cur = hit.id;
      // a new heading of its own after an entry's bullets: another project or job, one the profile does not hold
      else if (afterBullet && /^[A-Z0-9]/.test(line) && /\b(?:19|20)\d\d\b|\s[|–—]\s/.test(`${line} ${next}`)) cur = null;
    }
    add(line); afterBullet = bullet;
  }
  // skills come from the profile's own list, checked one by one
  return { of, loose: loose.filter(x => x.kind !== 'skills') };
}
/** The CV id a line gives when it comes from a part of the résumé that is no entry of the profile. */
export const RESUME_ID = 'resume';
/** The checks of one CV: what a line may come from, and whether it holds. { byId, entries, find(text, from) } */
function sources(profile = {}, resume = '') {
  const entries = profileEntries(profile); const byId = new Map(entries.map(e => [e.id, e])); const skills = profile.skills || [];
  const parts = resume ? resumeParts(resume, entries) : { of: new Map(), loose: [] };
  const both = e => (parts.of.has(e.id) ? { ...e, text: `${e.text}\n${parts.of.get(e.id)}` } : e);
  const loose = parts.loose.map(p => ({ id: RESUME_ID, section: RESUME_ID, text: p.text, label: p.title ? clip(p.title, 80) : p.heading }));
  /** { entry, label, resume } the text comes from, or null. An entry's own résumé part counts for that entry only. */
  function find(text, from) {
    const cited = byId.get(from);
    if (cited && traceLine(text, cited, skills).ok) return { entry: cited, label: entryLabel(cited) };
    if (cited && cited.section !== 'skills' && traceLine(text, both(cited), skills).ok) return { entry: cited, label: entryLabel(cited), resume: true };
    if (from === RESUME_ID) {
      const l = loose.find(x => traceLine(text, x, skills).ok); if (l) return { entry: l, label: l.label, resume: true };
      const e = entries.find(x => parts.of.has(x.id) && traceLine(text, both(x), skills).ok); if (e) return { entry: e, label: entryLabel(e), resume: true };
    }
    // the agent may have cited the wrong entry: any entry of the profile that holds the line will do, and is named instead
    const other = entries.find(e => e !== cited && traceLine(text, e, skills).ok);
    return other ? { entry: other, label: entryLabel(other), moved: !!cited } : null;
  }
  return { entries, byId, both, find };
}
export const entryLabel = e => `${SECTION_NAME[e.section] || e.section}${e.id.includes(':') ? `, ${clip(e.text, 90)}` : ''}`;

/** Does `line` say only what `entry` (plus the profile's skills) says? { ok, missing: [words], numbers: [numbers not found] } */
export function traceLine(line, entry, skills = []) {
  // a skill on the profile is not a course taken, a certificate or a prize: a line says so only where its source does
  const claimed = (String(line).match(CLAIMS) || []).filter(w => !tokens(entry.text).some(t => stem(t) === stem(w.toLowerCase())));
  if (claimed.length) return { ok: false, missing: claimed.map(w => w.toLowerCase()), numbers: [] };
  if (entry.section === 'skills') {
    const have = new Set(skills.map(s => String(s).toLowerCase().trim()));
    const items = String(line).replace(SKILL_LABEL, '').split(/[,;·•|]|\band\b/).map(s => s.toLowerCase().replace(/^[\s.:-]+|[\s.:-]+$/g, '')).filter(Boolean);
    const missing = items.filter(s => !have.has(s) && !/^(skills?|languages?|tools?|frameworks?)$/.test(s));
    return { ok: items.length > 0 && !missing.length, missing, numbers: [] };
  }
  const src = new Set(tokens(entry.text)); const srcStems = new Set([...src].map(stem));
  const skillWords = new Set(skills.flatMap(s => tokens(s)));
  const words = tokens(line);
  const numbers = words.filter(isNumber).filter(n => !src.has(n));
  const content = words.filter(t => !isNumber(t) && !STOP.has(t) && !PLAIN_VERBS.has(t) && t.length >= 2);
  const missing = content.filter(t => !src.has(t) && !srcStems.has(stem(t)) && !skillWords.has(t));
  const found = content.length - missing.length;
  const ok = !numbers.length && (content.length === 0 ? words.length > 0 : found / content.length >= 0.6);
  return { ok, missing, numbers };
}

/**
 * Check a CV the agent sent. `cv` = { sections: [{ heading, lines: [{ text, from }] }] }. `resume`: the text of the
 * résumé the person imported, whose words count beside the profile's (resumeParts). Returns the CV as Lookout keeps it: every line with { text, from, status: 'traced' | 'flagged', source (the entry's label), why }.
 */
export function checkCv(cv, profile = {}, { resume = '' } = {}) {
  const src = sources(profile, resume); const { byId } = src;
  const errors = []; const sections = [];
  if (!cv || !Array.isArray(cv.sections) || !cv.sections.length) return { errors: ['sections is a list of { heading, lines }'] };
  if (cv.sections.length > 12) errors.push('at most 12 sections');
  for (const [si, s] of cv.sections.slice(0, 12).entries()) {
    const heading = String(s?.heading || '').trim().slice(0, 60);
    if (!heading) { errors.push(`section ${si + 1} has no heading`); continue; }
    if (!Array.isArray(s.lines) || !s.lines.length) { errors.push(`section "${heading}" has no lines`); continue; }
    const lines = [];
    for (const [li, l] of s.lines.slice(0, 40).entries()) {
      const text = String(typeof l === 'string' ? l : l?.text || '').replace(/\s+/g, ' ').trim().slice(0, 400);
      if (!text) continue;
      const lid = { id: `${si + 1}.${li + 1}` }; // the line's slot in an agent's layout (src/cvlayout.mjs)
      const from = String(l?.from || '').trim();
      const cited = byId.get(from); const hit = src.find(text, from);
      const grp = { ...lid, ...lineGroup(l) };
      if (hit) lines.push({ text, from: hit.entry.id, status: 'traced', source: hit.resume ? `Your résumé: ${hit.label}` : hit.label, why: `From your ${hit.resume ? 'résumé' : 'profile'}: ${hit.label}${hit.moved ? ` (the agent named ${from})` : ''}`, ...grp });
      else {
        const t = cited ? traceLine(text, src.both(cited), profile.skills || []) : null;
        const what = from === RESUME_ID ? 'your résumé does not say this in any one part' : !cited ? (from ? `it names "${from}", which is not an entry of your profile` : 'it names no entry of your profile')
          : `that entry does not say ${[...t.numbers, ...t.missing].slice(0, 6).map(w => `"${w}"`).join(', ') || 'this'}`;
        lines.push({ text, from: cited ? from : '', status: 'flagged', source: '', why: `Not found on your profile: remove or confirm (${what}).`, ...grp });
      }
    }
    if (lines.length) sections.push({ heading, lines, ...sectionExtra(s, heading, si) });
  }
  return { errors, sections };
}
export const cvCounts = cv => { const all = (cv?.sections || []).flatMap(s => s.lines); return { lines: all.length, flagged: all.filter(l => l.status === 'flagged').length, confirmed: all.filter(l => l.status === 'confirmed').length }; };

// ---------------------------------------------------------------- the page that is printed
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/**
 * The CV as one HTML page. Only traced or confirmed lines. `contact` (name, email, phone, links) is printed at the top
 * when given; the agent's own copy leaves it out unless the person let the agent use their contact details.
 */
export function cvHtml(cv, { contact = null, headline = '', role = null } = {}) {
  const keep = (cv?.sections || []).map(s => ({ heading: s.heading, lines: s.lines.filter(l => l.status === 'traced' || l.status === 'confirmed') })).filter(s => s.lines.length);
  const links = contact ? [contact.email, contact.phone, contact.github, contact.linkedin, contact.portfolio, ...(contact.otherLinks || [])].filter(Boolean).map(v => String(v).replace(/^https?:\/\/(www\.)?/, '')) : [];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(contact?.name || 'CV')}${role ? ` · ${esc(role.company)}` : ''}</title><style>
@page{size:A4;margin:14mm 15mm}
*{box-sizing:border-box}html,body{margin:0;background:#fff;color:#1d1b17}
body{font:10.2pt/1.42 system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.cv{width:100%}
h1{font:600 22pt/1.1 "Iowan Old Style","Palatino Linotype",Palatino,"Book Antiqua",Georgia,serif;margin:0 0 4pt;letter-spacing:-.01em}
.head{border-bottom:1.2pt solid #1d1b17;padding-bottom:7pt;margin-bottom:10pt}
.line{color:#3d3a33;font-size:9.6pt}
.links{color:#3d3a33;font-size:9pt;margin-top:3pt;word-break:break-word}
.links span+span::before{content:"  ·  ";color:#8a8170}
h2{font:600 12.5pt/1.2 "Iowan Old Style","Palatino Linotype",Palatino,"Book Antiqua",Georgia,serif;margin:11pt 0 4pt;padding-bottom:2pt;border-bottom:.6pt solid #b9b2a3}
ul{margin:0;padding-left:13pt}li{margin:0 0 2.6pt}li::marker{color:#8a8170}
</style></head><body><div class="cv">
<div class="head">${contact?.name ? `<h1>${esc(contact.name)}</h1>` : ''}${headline ? `<div class="line">${esc(headline)}</div>` : ''}${links.length ? `<div class="links">${links.map(l => `<span>${esc(l)}</span>`).join('')}</div>` : ''}</div>
${keep.map(s => `<h2>${esc(s.heading)}</h2><ul>${s.lines.map(l => `<li>${esc(l.text)}</li>`).join('')}</ul>`).join('\n')}
</div></body></html>`;
}

/** A letter's text as it is sent: "[Your name]" becomes the person's name. */
export const letterText = (text, name = '') => (name ? String(text || '').replace(/\[\s*your (?:full )?name\s*\]/gi, name) : String(text || ''));
/** Does a letter still hold something to fill in ("[Your name]", "[hiring manager]")? Then it is not put in a form. */
export const letterOpen = text => /\[[^\]\n]{2,60}\]/.test(String(text || ''));
/** A cover letter as a page to print: the person's name and the contact details they show on their CV, then the text. */
export function letterHtml(text, { contact = null, role = null } = {}) {
  const c = contact || {}; const facts = [c.email, c.phone, c.place, c.linkedin, c.github, c.portfolio].filter(Boolean).map(v => String(v).replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''));
  const paras = String(text || '').replace(/\r\n/g, '\n').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc([c.name, 'Cover letter', role?.company].filter(Boolean).join(' · '))}</title><style>
@page{size:A4;margin:22mm 24mm}
*{box-sizing:border-box}html,body{margin:0;background:#fff;color:#1d1b17}
body{font:11pt/1.5 system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
h1{font:600 18pt/1.15 "Iowan Old Style","Palatino Linotype",Palatino,"Book Antiqua",Georgia,serif;margin:0 0 4pt}
.head{border-bottom:.8pt solid #1d1b17;padding-bottom:8pt;margin-bottom:20pt}
.facts{color:#3d3a33;font-size:9.4pt;word-break:break-word}.facts span+span::before{content:"  ·  ";color:#8a8170}
p{margin:0 0 10pt;orphans:2;widows:2}
</style></head><body>${c.name || facts.length ? `<div class="head">${c.name ? `<h1>${esc(c.name)}</h1>` : ''}${facts.length ? `<div class="facts">${facts.map(f => `<span>${esc(f)}</span>`).join('')}</div>` : ''}</div>` : ''}
${paras.map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('\n')}
</body></html>`;
}

/** How many pages a PDF made by Chromium has. */
export const pdfPages = buf => (Buffer.from(buf).toString('latin1').match(/\/Type\s*\/Page(?![a-z])/g) || []).length;

/**
 * Print `html` to a PDF with an installed Chromium browser, shrunk to fit one A4 page when it would run over (never
 * below 60%). `openBrowser` and `pickBrowser` come from src/browser.mjs. Returns { pdf: Buffer, pages, scale, browser }.
 */
export async function printCv(html, { openBrowser, pickBrowser, choice = 'auto', fit = '', layout = false, saveTo = '', pictures = false }) {
  const b = await pickBrowser(choice);
  if (!b) throw Object.assign(new Error('No Chrome, Edge, Brave, Vivaldi or Chromium was found on this computer, so Lookout cannot make the PDF. Install one, or pick one in Settings → Reading links.'), { code: 'NOBROWSER' });
  const br = await openBrowser(b);
  // fit: a page made by cvPage fits itself (CV_FIT: tighter spacing, then fewer lines), so it is never shrunk below 90%
  // layout: an agent's own layout is printed as it is (its own page size and margins, as many pages as it takes)
  try {
    const r = await br.pdf(html, layout ? { fontReport: true } : { fitHeightMm: 297 - 28, fitScript: fit, minScale: fit ? 0.9 : 0.6 });
    const out = { ...r, pages: pdfPages(r.pdf), browser: b.name };
    if (saveTo) { const fs = await import('node:fs/promises'); await fs.writeFile(saveTo, r.pdf); if (pictures && br.pictures) out.pictures = await br.pictures(saveTo, { pages: Math.min(out.pages, 4), ...pdfPageSize(r.pdf) }).catch(() => []); }
    return out;
  } finally { await br.close(); }
}
/** What the person may show at the top of their CV (Settings, Profile, "On my CV, show"); each is on unless switched off. */
export const CV_SHOW = ['email', 'phone', 'location', 'linkedin', 'github', 'site'];
/**
 * The person's CV header as they chose it: { name, email, phone, place (City, Country), city, country, linkedin, github,
 * portfolio }, a switched-off item left empty. The name is always there.
 */
export function cvContact(p = {}) {
  const on = k => (p.cvShow || {})[k] !== false; const t = v => String(v || '').trim();
  const place = on('location') ? [t(p.city), t(p.country)].filter(Boolean).join(', ') : '';
  return { name: t(p.name), email: on('email') ? t(p.email) : '', phone: on('phone') ? t(p.phone) : '', place, city: on('location') ? t(p.city) : '', country: on('location') ? t(p.country) : '',
    linkedin: on('linkedin') ? t(p.linkedin) : '', github: on('github') ? t(p.github) : '', portfolio: on('site') && !(on('github') && p.portfolio && linkKey(p.portfolio) === linkKey(p.github)) ? t(p.portfolio) : '' }; // the same address is printed once
}
/** The first page's size in points, from its MediaBox (A4 when it cannot be read). */
export function pdfPageSize(buf) {
  const m = Buffer.from(buf).toString('latin1').match(/\/MediaBox\s*\[\s*(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s*\]/);
  return m ? { widthPt: Number(m[3]) - Number(m[1]), heightPt: Number(m[4]) - Number(m[2]) } : { widthPt: 595.28, heightPt: 841.89 };
}
/** Pictures of a PDF file's pages (PNG buffers), up to `pages`. */
export async function pdfPictures(file, buf, { openBrowser, pickBrowser, choice = 'auto', pages = 4 }) {
  const b = await pickBrowser(choice); if (!b) return [];
  const br = await openBrowser(b);
  try { return await br.pictures(file, { pages: Math.min(pages, pdfPages(buf) || 1), ...pdfPageSize(buf) }); } finally { await br.close(); }
}

// ---------------------------------------------------------------- structure: section kinds, entries, links
// A section may group its lines under entries (a job, a project, a school): { title, from, detail, dates, link }, and a
// line names its entry with `group` (the entry's title). Links: at most three in the header, chosen by rule (LinkedIn,
// GitHub, the person's own site), and a project's own link beside that project only. No link inside a line's text, and
// no link twice. Sections are put in order by rule: Education first for a student or someone with under two years.
export const SECTION_KINDS = ['summary', 'education', 'experience', 'projects', 'skills', 'other'];
export const HEADER_LINKS = ['linkedin', 'github', 'site'];
export const ORDER_EARLY = ['summary', 'education', 'experience', 'projects', 'skills', 'other'];
export const ORDER_EXPERIENCED = ['summary', 'experience', 'projects', 'education', 'skills', 'other'];
const SKILL_LABEL = /^\s*[A-Za-z][A-Za-z &/+-]{1,30}:\s*/; // "Languages: Python, SQL"
const one = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
// a link written into a line: an address with http, www, or a lower-case domain followed by a path
const URL_ANY = /\bhttps?:\/\/\S+|\bwww\.[a-z0-9-]+\.\S+/i;
const URL_BARE = /\b[a-z0-9-]+\.(?:com|io|dev|app|me|org|net|ai|co|in|xyz|page|site|tech|example)\/\S+/;
export const linkKey = u => String(u || '').trim().toLowerCase().replace(/^https?:\/\/(?:www\.)?/, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
const linkText = u => String(u || '').trim().replace(/^https?:\/\/(?:www\.)?/i, '').replace(/\/+$/, '');
const hrefOf = u => (/^https?:\/\//i.test(String(u).trim()) ? String(u).trim() : `https://${String(u).trim()}`);

/** What a section is, from the kind the agent gave or its heading's words. */
export function sectionKind(heading, given) {
  if (SECTION_KINDS.includes(given)) return given;
  const h = String(heading || '').toLowerCase().trim();
  if (/^(headline|pitch|about( me)?|summary|profile)$/.test(h)) return 'summary';
  const k = headingOf(heading); return k && SECTION_KINDS.includes(k) ? k : 'other';
}
function lineGroup(l) { const g = l && typeof l === 'object' ? one(l.group, 140) : ''; return g ? { group: g } : {}; }
function sectionExtra(s, heading, si = 0) {
  const groups = (Array.isArray(s?.groups) ? s.groups : []).slice(0, 30).map((g, gi) => ({ id: `${si + 1}.g${gi + 1}`, title: one(g?.title, 140), from: one(g?.from, 40), detail: one(g?.detail, 160), dates: one(g?.dates, 60), link: one(g?.link, 300) })).filter(g => g.title);
  return { kind: sectionKind(heading, s?.kind), ...(groups.length ? { groups } : {}) };
}
/** Every link the profile holds (its link boxes, links written in its entries, repositories a scan found), as keys. */
export function profileLinks(p = {}) {
  const out = new Set(); const add = u => { const k = linkKey(u); if (k.length > 3) out.add(k); };
  for (const u of [p.github, p.linkedin, p.portfolio, p.link, ...(p.links || []), ...(p.otherLinks || [])]) if (u) add(u);
  for (const k of ['education', 'experience', 'projects']) for (const t of p[k] || []) for (const m of String(t).matchAll(/\bhttps?:\/\/[^\s,;)]+|\b(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+\/[^\s,;)]+/gi)) add(m[0]);
  for (const r of p.scan?.github?.repos || []) add(r?.url || r?.html_url || '');
  return out;
}
const headerUrl = (kind, c = {}) => String((kind === 'linkedin' ? c.linkedin : kind === 'github' ? c.github : kind === 'site' ? c.portfolio : '') || '').trim();
function headerKind(v, p) {
  const s = String(v || '').trim().toLowerCase();
  if (HEADER_LINKS.includes(s)) return s;
  if (['portfolio', 'website', 'own site', 'personal site'].includes(s)) return 'site';
  const k = linkKey(v); if (!k) return null;
  for (const [kind, u] of [['linkedin', p.linkedin], ['github', p.github], ['site', p.portfolio]]) if (u && linkKey(u) === k) return kind;
  return null;
}
/** A student, or someone with under two years: Education goes first. */
export function isEarlyCareer(p = {}) { const y = Number(p.yearsExp) || 0; const g = Number(p.gradYear) || 0; return g >= new Date().getFullYear() || y < 2; }

/**
 * The structure of a CV the agent sent, after checkCv: its header links, its entries and their links. Returns
 * { reject: [reasons nothing may be saved], problems: [what was left out, and why], header: kinds or null (by rule), sections }.
 * Rejected: more than three header links, a header link that is not the person's LinkedIn, GitHub or own site, a link
 * written into a line, and any link given twice. An entry whose title is not on the profile (or the résumé), or a link
 * that is not, is left out and said; so is a line that only repeats its entry's own heading.
 */
export function cvStructure(a = {}, profile = {}, sections = [], { resume = '' } = {}) {
  const reject = [], problems = [];
  let header = null;
  if (a.header_links !== undefined && a.header_links !== null) {
    const hl = Array.isArray(a.header_links) ? a.header_links : [a.header_links];
    if (hl.length > 3) reject.push(`the header holds at most three links (LinkedIn, GitHub and the person's own site); ${hl.length} were given`);
    header = [];
    for (const v of hl.slice(0, 8)) {
      const k = headerKind(v, profile);
      if (!k) reject.push(`"${one(v, 80)}" cannot go in the header: only the person's LinkedIn, GitHub and own site go there, never a project's page`);
      else if (header.includes(k)) reject.push(`the header names ${k === 'site' ? 'the own site' : k} twice`);
      else header.push(k);
    }
  }
  const src = sources(profile, resume); const have = profileLinks(profile);
  const out = sections.map(s => {
    for (const l of s.lines) if (URL_ANY.test(l.text) || URL_BARE.test(l.text)) reject.push(`a line holds a link ("${one(l.text, 80)}"): a project's link goes on its entry (groups[].link), and the person's own links in the header`);
    const groups = [];
    for (const g of s.groups || []) {
      const text = [g.title, g.detail, g.dates].filter(Boolean).join(' ');
      const found = src.find(text, g.from); const hit = found && found.entry.section !== 'skills' ? found.entry : null;
      if (!hit) { problems.push(`The entry "${g.title}" in ${s.heading} is not on the profile, so its lines are shown without it.`); continue; }
      if (groups.some(x => x.title.toLowerCase() === g.title.toLowerCase())) { problems.push(`The entry "${g.title}" is named twice in ${s.heading}; the first is kept.`); continue; }
      let link = g.link;
      if (link && !have.has(linkKey(link))) { problems.push(`The link for "${g.title}" (${one(link, 80)}) is not on the profile, so it is left out.`); link = ''; }
      groups.push({ ...g, from: hit.id, link });
    }
    const titles = new Set(groups.map(g => g.title.toLowerCase()));
    const lines = s.lines.map(l => {
      if (!l.group || titles.has(l.group.toLowerCase())) return l;
      const { group, ...rest } = l; problems.push(`The line "${one(l.text, 60)}" names the entry "${group}", which is not among ${s.heading}'s entries; it is shown on its own.`); return rest;
    });
    // the entry's heading is printed anyway: a line that says only that again tells the reader nothing
    const says = new Map(groups.map(g => [g.title.toLowerCase(), new Set(tokens([g.title, g.detail, g.dates].join(' ')))]));
    const repeats = l => { const h = l.group && l.status !== 'flagged' && says.get(l.group.toLowerCase()); if (!h) return false; const w = tokens(l.text).filter(t => !STOP.has(t) && !PLAIN_VERBS.has(t) && !/^(stack|tech|technologies|months?|years?)$/.test(t) && !(/^\d$/.test(t) && /\bmonths?\b/i.test(l.text))); return w.every(t => h.has(t)); };
    const told = lines.filter(l => !repeats(l));
    if (told.length < lines.length) problems.push(`${lines.length - told.length} line${lines.length - told.length === 1 ? '' : 's'} in ${s.heading} only repeated the entry's own title, employer, stack or dates, which are printed as its heading; left out. Say what was done there, from the entry or its part of the résumé.`);
    const { groups: _g, ...rest } = s;
    return { ...rest, lines: told, ...(groups.length ? { groups } : {}) };
  });
  const used = new Map();
  const seen = (u, where) => { const k = linkKey(u); if (!k) return; if (used.has(k)) reject.push(`the link ${linkText(u)} is given twice (${used.get(k)} and ${where}): a link goes in one place`); else used.set(k, where); };
  for (const k of header || HEADER_LINKS) { const u = headerUrl(k, profile); if (u) seen(u, 'the header'); }
  for (const s of out) for (const g of s.groups || []) if (g.link) seen(g.link, `"${g.title}"`);
  return { reject: [...new Set(reject)], problems: [...new Set(problems)], header, sections: out };
}

/** Sections in the order the rules (or the person's template) give; sections of one kind keep the agent's order. */
export function orderSections(sections, { early = true, template = null } = {}) {
  const base = early ? ORDER_EARLY : ORDER_EXPERIENCED;
  const tk = (template?.sections || []).map(x => x.kind).filter(k => k && k !== 'other');
  const order = tk.length ? [...new Set([...(tk.includes('summary') ? [] : ['summary']), ...tk, ...base])] : base;
  return sections.map((s, i) => ({ s, i, r: order.indexOf(s.kind || sectionKind(s.heading)) })).sort((a, b) => a.r - b.r || a.i - b.i).map(x => x.s);
}

// ---------------------------------------------------------------- the page that is printed (the layout since 2026-12)
const BULLETS = { dot: '•', dash: '–', square: '▪', arrow: '›', circle: '◦', check: '✓', none: '' };
const FONTS = { sans: 'Arial, "Helvetica Neue", Helvetica, "Liberation Sans", "Segoe UI", sans-serif', serif: 'Georgia, Cambria, "Times New Roman", "Liberation Serif", serif' };
/** Lookout's own layout: headings in capitals, bold, a rule under each; round bullets; a sans-serif type. */
export const DEFAULT_LOOK = { heading: { caps: true, bold: true, rule: true }, bullet: 'dot', font: 'sans' };
const DROPPABLE = new Set(['experience', 'projects', 'other']);

/**
 * The CV as one HTML page, single column, real text. Only traced or confirmed lines. `contact` (name, email, phone,
 * place, linkedin, github, portfolio) is printed at the top when given: one line of contact facts, and a line of at
 * most three links (LinkedIn, GitHub, own site). `template`: the layout read from the person's own CV (src/cvtemplate.mjs); it sets
 * the order and names of sections, the headings' look, the bullets and serif or sans type.
 */
export function cvPage(cv, { contact = null, headline = '', role = null, early = true, template = null } = {}) {
  const t = template || null;
  const look = { heading: { ...DEFAULT_LOOK.heading, ...(t?.heading || {}) }, bullet: t?.bullet in BULLETS ? t.bullet : DEFAULT_LOOK.bullet, font: t?.font in FONTS ? t.font : DEFAULT_LOOK.font };
  const kept = (cv?.sections || []).map(s => ({ ...s, kind: s.kind || sectionKind(s.heading), lines: (s.lines || []).filter(l => l.status === 'traced' || l.status === 'confirmed') })).filter(s => s.lines.length || s.groups?.length);
  const sections = orderSections(kept, { early, template: t });
  const nameFor = s => { const m = s.kind !== 'other' && (t?.sections || []).find(x => x.kind === s.kind); return m ? m.name : s.heading; };
  const kinds = (cv?.header || (Array.isArray(t?.headerLinks) ? t.headerLinks.filter(k => HEADER_LINKS.includes(k)) : HEADER_LINKS)).slice(0, 3);
  const links = contact ? [...new Set(kinds.map(k => headerUrl(k, contact)).filter(Boolean))] : [];
  const facts = contact ? [contact.email, contact.phone, contact.place].map(v => one(v, 120)).filter(Boolean) : [];
  const named = new Set((role?.skills || []).map(x => String(x?.name || x).toLowerCase().trim()).filter(Boolean));
  const skillRow = text => {
    const m = String(text).match(SKILL_LABEL); const label = m ? m[0].replace(/:\s*$/, '').trim() : ''; const rest = m ? String(text).slice(m[0].length) : String(text);
    const items = rest.split(/\s*,\s*/).filter(Boolean);
    const sorted = items.length > 1 ? items.map((x, i) => ({ x, i, n: named.has(x.toLowerCase().replace(/[.;]+$/, '').trim()) ? 0 : 1 })).sort((a, b) => a.n - b.n || a.i - b.i).map(y => y.x) : items;
    return `<p class="sk">${label ? `<b>${esc(label)}:</b> ` : ''}${esc(sorted.join(', ') || rest)}</p>`;
  };
  const list = lines => (lines.length ? `<ul>${lines.map(l => `<li>${esc(l.text)}</li>`).join('')}</ul>` : '');
  const head = (g, kind) => `<div class="eh"><span class="et"><b>${esc(g.title)}</b>${g.detail ? (kind === 'projects' ? ` <span class="sep">|</span> <i>${esc(g.detail)}</i>` : `, ${esc(g.detail)}`) : ''}${g.link ? ` <span class="sep">|</span> <a href="${esc(hrefOf(g.link))}">${esc(linkText(g.link))}</a>` : ''}</span>${g.dates ? `<span class="ed">${esc(g.dates)}</span>` : ''}</div>`;
  const body = s => {
    if (s.kind === 'skills') return s.lines.map(l => skillRow(l.text)).join('');
    if (s.kind === 'summary') return s.lines.map(l => `<p>${esc(l.text)}</p>`).join('');
    const groups = s.groups || []; const titles = new Set(groups.map(g => g.title.toLowerCase()));
    const loose = s.lines.filter(l => !l.group || !titles.has(l.group.toLowerCase()));
    const plain = s.kind === 'education' ? loose.map(l => `<p>${esc(l.text)}</p>`).join('') : list(loose);
    return plain + groups.map(g => `<div class="entry">${head(g, s.kind)}${list(s.lines.filter(l => l.group && l.group.toLowerCase() === g.title.toLowerCase()))}</div>`).join('');
  };
  const h = look.heading; const mark = BULLETS[look.bullet];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(contact?.name || 'CV')}${role ? ` · ${esc(role.company)}` : ''}</title><style>
@page{size:A4;margin:14mm 15mm}
*{box-sizing:border-box}html,body{margin:0;background:#fff;color:#000}
body{font-family:${FONTS[look.font]};font-size:var(--fs);line-height:var(--lh);-webkit-print-color-adjust:exact;print-color-adjust:exact}
body.d0{--fs:10.5pt;--lh:1.36;--gap:9pt;--li:1.6pt}body.d1{--fs:10.5pt;--lh:1.28;--gap:7pt;--li:.8pt}
body.d2{--fs:10pt;--lh:1.24;--gap:6pt;--li:.4pt}body.d3{--fs:9.5pt;--lh:1.2;--gap:4.5pt;--li:0pt}
.cv{width:100%}
header{text-align:center;margin-bottom:calc(var(--gap) * .6)}
h1{font-size:calc(var(--fs) * 2);line-height:1.1;margin:0 0 2pt;font-weight:700}
.hl{margin:0 0 1pt}.contact{margin:0;font-size:calc(var(--fs) * .95)}
.contact span{white-space:nowrap}.contact span+span::before{content:"  |  ";white-space:pre}
a{color:#000;text-decoration:none}
h2{font-size:calc(var(--fs) * 1.08);line-height:1.2;margin:var(--gap) 0 3pt;font-weight:${h.bold ? 700 : 400};${h.caps ? 'text-transform:uppercase;letter-spacing:.04em;' : ''}${h.rule ? 'border-bottom:.75pt solid #000;padding-bottom:1.5pt;' : ''}}
.entry{margin-top:calc(var(--gap) * .45)}h2+.entry{margin-top:0}
.eh{display:flex;justify-content:space-between;align-items:baseline;gap:10pt}.ed{white-space:nowrap}
.sep{color:#444}
ul{margin:1pt 0 0;padding-left:${mark ? '1.15em' : '0'};list-style-type:${mark ? `"${mark}  "` : 'none'}}
li{margin:0 0 var(--li)}p{margin:0 0 var(--li)}
</style></head><body class="d0"><div class="cv">
<header>${contact?.name ? `<h1>${esc(contact.name)}</h1>` : ''}${headline ? `<p class="hl">${esc(headline)}</p>` : ''}${facts.length ? `<p class="contact">${facts.map(f => `<span>${esc(f)}</span>`).join('')}</p>` : ''}${links.length ? `<p class="contact links">${links.map(u => `<span><a href="${esc(hrefOf(u))}">${esc(linkText(u))}</a></span>`).join('')}</p>` : ''}</header>
${sections.map(s => `<section${DROPPABLE.has(s.kind) ? ' data-drop' : ''}><h2>${esc(nameFor(s))}</h2>${body(s)}</section>`).join('\n')}
</div></body></html>`;
}

/**
 * Run in the page before printing (src/browser.mjs, fitScript): fit one page by rule. First tighter spacing (four
 * steps; the type never goes below 9.5 pt), then the last line of the section with the most lines in Experience,
 * Projects and other sections (the agent puts the least relevant and oldest last), an entry going once its last line
 * has. Education and Skills are never cut. Returns { level, dropped: [texts], over }.
 */
export const CV_FIT = `function (room) {
  var b = document.body, cv = document.querySelector('.cv'); var H = function () { return cv.getBoundingClientRect().height; };
  for (var level = 0; level < 4; level++) { b.className = 'd' + level; if (H() <= room) return { level: level, dropped: [], over: false }; }
  var dropped = [];
  for (var n = 0; n < 400 && H() > room; n++) {
    var secs = Array.prototype.slice.call(document.querySelectorAll('section[data-drop]')); var best = null, most = 0;
    secs.forEach(function (s) { var k = s.querySelectorAll('li').length; if (k > 0 && k >= most) { best = s; most = k; } });
    if (best) {
      var lis = best.querySelectorAll('li'); var li = lis[lis.length - 1]; dropped.push(li.textContent); var ul = li.parentNode; li.remove();
      if (!ul.children.length) { var e = ul.closest('.entry'); ul.remove(); if (e) { dropped.push(e.querySelector('.et').textContent); e.remove(); } }
    } else {
      var es = document.querySelectorAll('section[data-drop] .entry'); if (!es.length) break;
      var last = es[es.length - 1]; dropped.push(last.querySelector('.et').textContent); last.remove();
    }
    secs.forEach(function (s) { if (!s.querySelector('li, .entry, p')) s.remove(); });
  }
  return { level: 3, dropped: dropped, over: H() > room };
}`;
