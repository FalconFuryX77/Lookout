// Skill gaps across roles: across the roles a person is going for, which skills those roles ask for that the person
// does not list, and which listed skills their scanned work does not show. Facts and counts only: no advice. Counted from the roles on file and the profile;
// no AI and nothing leaves the computer.
//
// Which roles count:
//   - the roles in the pipeline (saved, applied, contacted, interviewing), when there are at least MIN_PIPELINE of them;
//   - otherwise those plus roles "within reach": open roles that fit the person or are a close call by Lookout's rules
//     (public/outcome.mjs, handed in as `reach`), that name at least two skills, one of them not on the profile.
import { fit } from './filters.mjs';
import { skillInfo } from './skills.mjs';

export const MIN_PIPELINE = 8, MAX_REACH = 400, NOT_SHOWN = 0.15;
const ACTIVE = new Set(['saved', 'applied', 'contacted', 'interview']);
const key = n => skillInfo(n).canonical.toLowerCase();

/**
 * @returns {{ basis: 'pipeline'|'reach', total: number, informed: boolean,
 *   learn: { name, roles, share, onlyGap, nearGap, companies: string[] }[],
 *   brush: { name, roles, share, why: string }[] }}   (skills you list that your scanned work does not show)
 */
export function growPlan(jobs = [], profile = {}, tracking = {}, reach = () => false) {
  const mine = (profile.skills || []).length;
  if (!mine) return { basis: 'reach', total: 0, informed: false, learn: [], brush: [] };
  const open = jobs.filter(j => !j.closedAt && !tracking[j.id]?.hidden);
  const piped = open.filter(j => ACTIVE.has(tracking[j.id]?.status));
  let target = piped, basis = 'pipeline';
  if (piped.length < MIN_PIPELINE) {
    basis = 'reach'; const ids = new Set(piped.map(j => j.id));
    const near = []; // the first MAX_REACH in the list's order; the roles after them need not be weighed
    for (const j of open) { if (near.length >= MAX_REACH) break; if (ids.has(j.id) || !reach(j)) continue; const f = fit(j, profile); if (f.have.length + f.missing.length >= 2 && f.missing.length > 0) near.push(j); }
    target = [...piped, ...near];
  }
  // Only after "Scan my links" has read your work can Lookout say a listed skill does not appear in it.
  const scanned = !!profile.scan?.at; const shown = profile.skillShown || {};
  const learn = new Map(), brush = new Map();
  for (const j of target) {
    const f = fit(j, profile);
    for (const n of new Set(f.missing)) {
      const x = learn.get(n) || { name: n, roles: 0, onlyGap: 0, nearGap: 0, companies: new Set() };
      x.roles++; if (f.missing.length === 1) x.onlyGap++; if (f.missing.length <= 2) x.nearGap++; x.companies.add(j.company); learn.set(n, x);
    }
    if (scanned) for (const n of new Set(f.have)) {
      if ((shown[key(n)] ?? 0) >= NOT_SHOWN) continue; // your code or site shows it
      const x = brush.get(n) || { name: n, roles: 0 }; x.roles++; brush.set(n, x);
    }
  }
  const total = target.length; const floor = Math.max(2, Math.ceil(total * 0.05));
  const weight = x => x.onlyGap * 3 + x.nearGap * 1.5 + x.roles;
  return {
    basis, total, informed: scanned,
    learn: [...learn.values()].filter(x => x.roles >= floor).sort((a, b) => weight(b) - weight(a) || a.name.localeCompare(b.name)).slice(0, 8)
      .map(x => ({ name: x.name, roles: x.roles, share: x.roles / total, onlyGap: x.onlyGap, nearGap: x.nearGap, companies: [...x.companies].slice(0, 3) })),
    brush: [...brush.values()].filter(x => x.roles >= 2).sort((a, b) => b.roles - a.roles || a.name.localeCompare(b.name)).slice(0, 5)
      .map(x => ({ name: x.name, roles: x.roles, share: x.roles / total, why: profile.skillNotes?.[key(x.name)] || '' })),
  };
}

/**
 * The same counts as a prompt to paste into an AI. Lookout contacts no AI service and gives no advice itself: the
 * prompt hands over the counts, says what they do and do not mean, and whatever the AI answers is the AI's view.
 * Only the headline and the listed skills go in about the person: no name, email address, phone number or link.
 */
export function skillsPrompt(plan, profile = {}) {
  if (!plan || !plan.total || (!plan.learn.length && !plan.brush.length)) return '';
  const pct = x => Math.round(x * 100) + '%'; const one = s => String(s || '').replace(/\s+/g, ' ').trim();
  const mine = (Array.isArray(profile.skills) ? profile.skills : []).map(one).filter(Boolean).slice(0, 60);
  const L = ['I am looking for a job. Below are counts from the job postings I am looking at, set against the skills I list.', '',
    'What I want from you:',
    '- Help me think about which of these skills, if any, to spend time on. Ask me up to three questions first, such as how much time I have and what kind of work I want.',
    '- Use only the facts below about the roles and about me. Do not invent anything about either.',
    '- You cannot see the postings. A count says how often a skill is named, not how much it matters to an employer.',
    '- Say plainly when you are unsure.', '',
    'WHERE THE COUNTS COME FROM',
    plan.basis === 'pipeline' ? `The ${plan.total} open roles in my pipeline (saved, applied to, contacted or interviewing).`
      : `${plan.total} open roles: the ones in my pipeline, plus open roles that my job tool's fixed rules say fit me or are a close call (the place, level and years of work they state line up with mine, or only one such fact is open).`,
    'Every skill a posting names is counted, technical ones (such as Python) and general ones (such as Operations) alike.'];
  if (plan.learn.length) L.push('', 'SKILLS THESE ROLES NAME THAT I DO NOT LIST',
    ...plan.learn.map(x => `- ${one(x.name)}: named by ${x.roles} of ${plan.total} (${pct(x.share)}).${x.onlyGap ? ` In ${x.onlyGap} of them it is the only named skill I do not list.` : x.nearGap ? ` In ${x.nearGap} of them it is one of at most two named skills I do not list.` : ''}`));
  if (plan.brush.length) L.push('', 'SKILLS I LIST THAT MY PUBLIC CODE AND SITE DO NOT SHOW', 'A program read my public GitHub and website. Work that is private or elsewhere was not read.',
    ...plan.brush.map(x => `- ${one(x.name)}: named by ${x.roles} of ${plan.total}.`));
  L.push('', 'ABOUT ME'); if (profile.headline) L.push(`Headline: ${one(profile.headline)}`);
  L.push(`Skills I list: ${mine.join(', ')}`);
  return L.join('\n');
}
