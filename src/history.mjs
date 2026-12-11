// A permanent, small record of what companies did after they raised money: when each round was reported, when
// Lookout first saw a careers board for them, and which roles they then posted (title, kind and date only).
//
// Roles themselves are pruned after 60 days, so without this Lookout could never learn how soon, and for what,
// a newly funded company hires. This is the raw material for "likely to hire soon": nothing here is a prediction.
// Only companies with a funding or YC signal are recorded. It holds no personal data and never leaves the computer.
//
// Shape: history[companyKey] = { name, funding: [{ at, stage, amount }], boardAt, roles: [{ at, title, type, level, specialty }] }

const MAX_ROLES = 300, MAX_FUNDING = 20;
// A company can be called "Constructor" or "Valueof": only records Lookout made itself count, never a built-in of the same name.
const own = (history, key) => (Object.hasOwn(history, key) ? history[key] : undefined);
const day = t => { const d = Date.parse(t); return Number.isFinite(d) ? new Date(d).toISOString().slice(0, 10) : ''; };

/** A round was reported for this company. Starts the company's record. Returns true when something new was written. */
export function recordFunding(history, key, name, f = {}) {
  if (!key) return false;
  const at = day(f.publishedAt || f.at) || day(Date.now());
  const h = own(history, key) || (history[key] = { name, funding: [], boardAt: null, roles: [] });
  if (h.funding.some(x => x.at === at && (x.stage || '') === (f.stage || '') && (x.amount || '') === (f.amount || ''))) return false;
  h.funding.push({ at, stage: f.stage || '', amount: f.amount || '' }); h.funding.sort((a, b) => a.at.localeCompare(b.at));
  if (h.funding.length > MAX_FUNDING) h.funding.splice(0, h.funding.length - MAX_FUNDING);
  return true;
}

/** Lookout found a careers board for a company it has a record for. The first date is the one kept. */
export function recordBoard(history, key, at = Date.now()) {
  const h = own(history, key); if (!h || h.boardAt) return false;
  h.boardAt = day(at); return true;
}

/** A role appeared at a company Lookout has a record for. One entry per title per day. */
export function recordRole(history, key, job = {}) {
  const h = own(history, key); if (!h || !job.title) return false;
  const at = day(job.postedAt || job.firstSeen) || day(Date.now()); const title = String(job.title).slice(0, 120);
  if (h.roles.some(r => r.at === at && r.title === title)) return false;
  h.roles.push({ at, title, type: job.type || '', level: job.level || '', specialty: job.specialty || '' });
  if (h.roles.length > MAX_ROLES) h.roles.splice(0, h.roles.length - MAX_ROLES);
  return true;
}
