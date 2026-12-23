// Who chooses what goes on a tailored CV, and the person's own source résumé.
//
// Three modes, a profile setting (profile.cvChooser) that each role can change for itself:
//   agent   Agent decides: the agent chooses what fits the posting. Nothing is asked of the person.
//   assist  Agent assists: the person's picks go to the agent as a suggestion; it may add or leave out an item, and
//           its note with the CV must name each suggested item it left out.
//   you     You decide: only the picked projects, experience and education go in, and all of them; a skill the person
//           took off may not appear. The agent chooses wording, order and layout only.
// Picks are kept per (profile, role) as what was taken off (S.cvPicks), so everything on the profile starts picked and
// an entry added later is picked too. Entries are the profile's structured entries (public/person.mjs), kept by their
// id ("projects:2", the id a tailored CV line names): an id stays with its entry when lines are added, removed or
// reordered, and when its line is edited in place, so editing the profile never moves a pick.
//
// The source résumé: the file the person last imported, kept on this computer (data folder, cv-source/<profile>.*),
// replaced by the next import, removed by Clear profile or "Remove the saved file", never sent anywhere by Lookout.
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { linkKey } from './cv.mjs';
import { entriesFor } from '../public/person.mjs';

export const MODES = ['agent', 'assist', 'you'];
export const MODE_WORDS = { agent: 'Agent decides', assist: 'Agent assists', you: 'You decide' };
export const INSTRUCTION = {
  agent: 'Agent decides: choose what fits this posting.',
  assist: 'Agent assists: the person suggests these; you may add or leave out an item, and say why in your note.',
  you: 'You decide: include exactly these items from these sections and no others; you choose wording, order and layout only.',
};
const KINDS = ['projects', 'experience', 'education'];
const clean = v => String(v || '').replace(/\s+/g, ' ').trim();

/** A profile entry's short name: what comes before its dates, stack or description ("Campus Market", "Software Engineering Intern, Quillfeather Labs"). */
export const entryName = t => clean(String(t).split(/\s[(·|–—-]\s?|\s\(|:\s|;\s/)[0]).replace(/[,\s]+$/, '').slice(0, 120) || clean(t).slice(0, 60);
const slug = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');

/** A project's own links: addresses written in its entry, and the person's other links or scanned repositories named like it. */
export function projectLinks(p = {}, text = '') {
  const name = slug(entryName(text)); const out = [];
  const add = u => { const k = linkKey(u); if (k && !out.some(x => linkKey(x) === k)) out.push(/^https?:\/\//i.test(u) ? u : `https://${u}`); };
  for (const m of String(text).matchAll(/\bhttps?:\/\/[^\s,;)]+|\b(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+\/[^\s,;)]*/gi)) add(m[0]);
  if (name.length >= 3) {
    for (const u of [...(p.otherLinks || []), ...(p.links || [])]) if (slug(linkKey(u)).includes(name)) add(u);
    for (const r of p.scan?.github?.repos || []) if (slug(r?.name).includes(name) || name.includes(slug(r?.name)) && slug(r?.name).length >= 4) add(r.url || r.html_url || '');
  }
  return out.filter(Boolean);
}
/** What Lookout's link scan found about a project: the repositories whose name or address matches it. */
export function scanFor(p = {}, text = '', links = []) {
  const name = slug(entryName(text)); const keys = new Set(links.map(linkKey));
  return (p.scan?.github?.repos || []).filter(r => keys.has(linkKey(r?.url || '')) || (name.length >= 3 && slug(r?.name).length >= 4 && (slug(r.name).includes(name) || name.includes(slug(r.name)))))
    .slice(0, 5).map(r => ({ repository: r.name, url: r.url || null, description: r.description || '', languages: Object.keys(r.languages || {}), topics: r.topics || [], stars: r.stars || 0, lastPush: r.pushedAt || null, skillsSeen: [...new Set((r.evidence || []).map(e => e.skill))].slice(0, 15) }));
}

/**
 * The profile's entries a person can pick: its structured entries (public/person.mjs), each with its id ("projects:0",
 * the same id a tailored CV line names), its text line and what was read from it; a project also has its links.
 */
export function profileItems(p = {}) {
  const e = entriesFor(p, p.entries); const out = {};
  out.experience = e.jobs.map(x => ({ id: x.id, text: clean(x.line), title: x.title, role: x.role, org: x.org, from: x.from, to: x.to, months: x.months, internship: x.internship, activity: x.activity })).filter(x => x.text);
  out.education = e.education.map(x => ({ id: x.id, text: clean(x.line), level: x.level, degree: x.degree, subject: x.subject, school: x.school, start: x.start, end: x.end, inProgress: x.inProgress })).filter(x => x.text);
  out.projects = e.projects.map(x => { const text = clean(x.line); const links = projectLinks(p, text); if (x.link && !links.some(u => linkKey(u) === linkKey(x.link))) links.unshift(/^https?:\/\//i.test(x.link) ? x.link : `https://${x.link}`);
    return { id: x.id, text, name: x.name || entryName(text), stack: x.stack.length ? x.stack.join(', ') : clean(text.split('·')[1] || '').split(';')[0], at: x.at, year: x.year, links }; }).filter(x => x.text);
  out.skills = [...new Set((p.skills || []).map(clean).filter(Boolean))];
  return out;
}

/**
 * The picks for one role: { mode, defaultMode, items (each with on: true/false), picked: { projects: [ids], ... },
 * skillsOff: [names] }. `stored` is what the person saved for this role ({ mode, off: { projects: [entry ids], ..., skills } });
 * picks saved before entries had ids name the entry's text, which still counts (migratePicks turns it into the id).
 */
export function resolvePicks(p = {}, stored = null) {
  const defaultMode = MODES.includes(p.cvChooser) ? p.cvChooser : 'agent';
  const mode = MODES.includes(stored?.mode) ? stored.mode : defaultMode;
  const off = stored?.off || {}; const items = profileItems(p);
  const isOff = (k, v, id) => (off[k] || []).some(t => (id && t === id) || clean(t).toLowerCase() === clean(v).toLowerCase());
  const view = Object.fromEntries(KINDS.map(k => [k, items[k].map(x => ({ ...x, on: !isOff(k, x.text, x.id) }))]));
  view.skills = items.skills.map(name => ({ name, on: !isOff('skills', name) }));
  return { mode, defaultMode, items: view, picked: Object.fromEntries(KINDS.map(k => [k, view[k].filter(x => x.on).map(x => x.id)])), skillsOff: view.skills.filter(s => !s.on).map(s => s.name) };
}
/** What the person sent for a role -> what is kept: { mode, off: { projects, experience, education, skills } } (texts). */
export function cleanPicks(b = {}) {
  const list = v => (Array.isArray(v) ? v : []).map(clean).filter(Boolean).slice(0, 200);
  return { mode: MODES.includes(b.mode) ? b.mode : 'agent', off: { projects: list(b.off?.projects), experience: list(b.off?.experience), education: list(b.off?.education), skills: list(b.off?.skills) } };
}
/**
 * Picks saved before the profile's entries had ids named each entry by its text: each such text becomes the id of the
 * entry that has it now. A text no entry has any more is dropped (it could take nothing off). Ids and skills stay.
 */
export function migratePicks(p = {}, stored = null) {
  if (!stored || typeof stored !== 'object') return stored;
  const items = profileItems(p); const off = { ...(stored.off || {}) };
  for (const k of KINDS) off[k] = [...new Set((Array.isArray(off[k]) ? off[k] : []).map(t => items[k].find(x => x.id === t || x.text.toLowerCase() === clean(t).toLowerCase())?.id).filter(Boolean))];
  return cleanPicks({ ...stored, off });
}

/**
 * Check a CV against the picks. `sections`: the checked CV (lines and entries carry `from`, an entry id). Returns
 * { reject: [reasons nothing is saved], missingFromNote: [names] }. You decide: every picked item in, nothing unpicked,
 * no skill the person took off. Agent assists: each suggested item left out must be named in the note.
 */
export function checkPicks(pk, sections = [], note = '') {
  const reject = []; if (pk.mode === 'agent') return { reject, missingFromNote: [] };
  const used = new Set(sections.flatMap(s => [...s.lines.map(l => l.from), ...(s.groups || []).map(g => g.from)]).filter(Boolean));
  const named = id => { for (const k of KINDS) { const x = pk.items[k].find(y => y.id === id); if (x) return `${k === 'projects' ? 'project' : k} "${entryName(x.text)}"`; } return id; };
  const pickedIds = new Set(KINDS.flatMap(k => pk.picked[k]));
  const left = KINDS.flatMap(k => pk.picked[k]).filter(id => !used.has(id));
  if (pk.mode === 'you') {
    const extra = [...used].filter(id => KINDS.some(k => id.startsWith(`${k}:`)) && !pickedIds.has(id));
    const other = sections.flatMap(s => (['projects', 'experience', 'education'].includes(s.kind) ? s.lines.filter(l => l.from === 'resume') : []));
    if (other.length) reject.push(`the person chose You decide, and did not pick: ${other.slice(0, 3).map(l => `"${clean(l.text).slice(0, 60)}"`).join(', ')} (from the résumé, not among the picks)`);
    if (left.length) reject.push(`the person chose You decide, and these picked items are missing: ${left.map(named).join(', ')}`);
    if (extra.length) reject.push(`the person chose You decide, and did not pick: ${extra.map(named).join(', ')}`);
    const offSkills = pk.skillsOff.filter(sk => sections.some(s => s.lines.some(l => l.from === 'skills' && new RegExp(`(^|[^\\w+#.])${sk.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\w+#])`, 'i').test(l.text))));
    if (offSkills.length) reject.push(`the person took these skills off for this role: ${offSkills.join(', ')}`);
    return { reject, missingFromNote: [] };
  }
  const n = String(note || '').toLowerCase();
  const missingFromNote = left.filter(id => { const x = KINDS.map(k => pk.items[k].find(y => y.id === id)).find(Boolean); const nm = entryName(x?.text || ''); return !n.includes(nm.toLowerCase()) && !n.includes(nm.split(',')[0].trim().toLowerCase()); }).map(named);
  if (missingFromNote.length) reject.push(`the person chose Agent assists: your note must name each suggested item you left out, and why. Not named: ${missingFromNote.join(', ')}`);
  return { reject, missingFromNote };
}

// ---------------------------------------------------------------- the source résumé
/**
 * The résumé file the person last imported. d: { DATA_DIR, profileId: () => id, json }. Route: GET and DELETE
 * /api/resume/source (its name and date for the person's own page; never its text or the file).
 */
export function cvSourceService(d) {
  const dir = path.join(d.DATA_DIR, 'cv-source');
  const safe = id => String(id || 'p').replace(/[^\w-]/g, '_').slice(0, 60) || 'p';
  const meta = pid => path.join(dir, `${safe(pid)}.json`);
  async function get(pid) { try { const r = JSON.parse(await fs.readFile(meta(pid), 'utf8')); return r && existsSync(r.path) ? r : null; } catch { return null; } }
  async function remove(pid) { for (const f of await fs.readdir(dir).catch(() => [])) if (f.startsWith(`${safe(pid)}.`)) await fs.rm(path.join(dir, f), { force: true }).catch(() => { }); }
  async function put(pid, buf, name, text, kind) {
    await fs.mkdir(dir, { recursive: true }); await remove(pid);
    const ext = kind === 'pdf' ? 'pdf' : kind === 'docx' ? 'docx' : 'txt';
    const file = path.join(dir, `${safe(pid)}.${ext}`); await fs.writeFile(file, buf);
    const rec = { file: clean(name).replace(/[\\/]/g, '_').slice(0, 120) || (ext === 'txt' ? 'pasted text' : `resume.${ext}`), path: file, kind: ext, at: new Date().toISOString(), text: String(text || '').slice(0, 60000) };
    await fs.writeFile(meta(pid), JSON.stringify(rec)); return rec;
  }
  async function route(req, res, m, p, imported) {
    if (p !== '/api/resume/source') return false;
    const pid = d.profileId();
    if (m === 'DELETE') { await remove(pid); return d.json(res, 200, { source: null, imported: imported() }), true; }
    if (m === 'GET') { const r = await get(pid); return d.json(res, 200, { source: r ? { file: r.file, at: r.at, kind: r.kind } : null, imported: imported() }), true; }
    return d.json(res, 405, { error: 'Not allowed.' }), true;
  }
  return { get, put, remove, route };
}
