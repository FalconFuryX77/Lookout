// The PDFs Lookout renders for tailored CVs (data/cv), and deleting them once a role is finished, when the person
// switched on "Delete tailored CVs after a role is finished" (Settings, Profile; off by default: they are kept).
//
// Finished: the role's pipeline stage is Rejected (shown as Closed), or the posting was taken down or closed at least
// 14 days ago and the role is not at the Contacted or Interview stage.
// Never at the moment an application is sent: the person may need that exact CV in an interview.
// Deleted: the rendered PDFs for the role (the agent's copy, the person's own copy) and their page pictures.
// Kept: the saved CV's lines and the record of applications, so the PDF can be rendered again on request.
// A role in several profiles' work or pipelines is cleaned only when every one of those profiles has the switch on
// and the role is finished for each of them. The CV template and the source résumé are never touched.
import fs from 'node:fs/promises';
import path from 'node:path';

export const CLOSED_FOR_DAYS = 14;
const slug = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'role';
/** The start of every file name rendered for a role: cv-<company>-<title>. */
export const cvStem = j => `cv-${slug(j?.company)}-${slug(j?.title)}`;
const ofStem = (name, stem) => new RegExp(`^${stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:-full)?(?:-page\\d+)?\\.(?:pdf|png)$`).test(name);

/** Is the role finished for a profile? `tr`: that profile's pipeline entry for the role. */
export function roleFinished(j, tr, now = Date.now()) {
  const stage = tr?.status || '';
  if (stage === 'rejected') return true;
  if (stage === 'contacted' || stage === 'interview') return false;
  const closed = Date.parse(j?.closedAt || '');
  return Number.isFinite(closed) && now - closed >= CLOSED_FOR_DAYS * 864e5;
}

/**
 * Which files to delete. profiles: [{ id, deleteOn, tracking }], work: [{ pid, roleId }] (roles with a saved CV),
 * roles: Map id -> role, files: names in data/cv. Returns { files: [names], roles: [ids] }.
 */
export function cleanupPlan({ profiles = [], work = [], roles = new Map(), files = [], now = Date.now() }) {
  const byStem = new Map(); // stem -> role ids with work
  for (const w of work) { const j = roles.get(w.roleId); if (!j) continue; const st = cvStem(j); if (!byStem.has(st)) byStem.set(st, new Set()); byStem.get(st).add(w.roleId); }
  const out = []; const done = [];
  for (const [stem, ids] of byStem) {
    const ok = [...ids].every(id => {
      const j = roles.get(id);
      // every profile with work for the role, or the role in its pipeline, must have the switch on and be finished with it
      const who = profiles.filter(p => work.some(w => w.pid === p.id && w.roleId === id) || p.tracking?.[id]);
      return who.length > 0 && who.every(p => p.deleteOn === true && roleFinished(j, p.tracking?.[id], now));
    });
    if (!ok) continue;
    const mine = files.filter(f => ofStem(f, stem));
    if (mine.length) { out.push(...mine); done.push(...ids); }
  }
  return { files: out, roles: done };
}

/** Delete the planned files in `dir`. Returns { files, bytes }. */
export async function removeFiles(dir, names) {
  let files = 0, bytes = 0;
  for (const n of names) { const f = path.join(dir, n); try { const st = await fs.stat(f); await fs.rm(f); files++; bytes += st.size; } catch { } }
  return { files, bytes };
}
