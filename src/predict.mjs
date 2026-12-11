// "Likely to hire soon": which recently funded companies have not posted yet, why Lookout thinks they may, and how
// often it has been right.
//
// Everything here is counted from Lookout's own permanent record (src/history.mjs); no number is assumed.
//  - Base rates: of the funded companies Lookout could watch (it had found their careers board), how many posted
//    a role within WINDOW days of the round, and what kind. Shown only once there are MIN_N such companies.
//  - Candidates: companies funded in the last 120 days with no role since. Each lists the plain signals behind it.
//    It never guesses a posting's requirements.
//  - Scorecard: every candidate shown is written down, and later marked right (a role appeared in time), wrong
//    (none did, and Lookout could have seen one) or unseen (no careers board was ever found, so it cannot tell).
const DAY = 864e5;
export const WINDOW = 45, MIN_N = 20, RECENT = 120;
const own = (o, k) => (o && Object.hasOwn(o, k) ? o[k] : undefined);
const t = d => Date.parse(`${d}T00:00:00Z`);
const daysBetween = (a, b) => Math.round((t(b) - t(a)) / DAY);
const today = now => new Date(now).toISOString().slice(0, 10);

export function stageOf(stage = '') {
  if (/^YC\b/i.test(stage)) return 'YC';
  if (/pre-?seed|seed|angel/i.test(stage)) return 'Seed';
  if (/series a\b|pre-series a/i.test(stage)) return 'Series A';
  if (/series [b-z]\b|growth/i.test(stage)) return 'Series B+';
  return 'Other';
}
const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.floor((s.length - 1) / 2)]; };

/** What funded companies went on to do, counted from the record. Only rounds old enough to judge, at companies Lookout could watch. */
export function baseRates(history, now = Date.now()) {
  const groups = {}; const add = (g, hit, days, kinds) => { const x = groups[g] ||= { n: 0, hits: 0, days: [], kinds: {} }; x.n++; if (hit) { x.hits++; x.days.push(days); } for (const k of kinds) x.kinds[k] = (x.kinds[k] || 0) + 1; };
  for (const h of Object.values(history || {})) {
    if (!h?.boardAt) continue; // no careers board ever found: Lookout could not have seen a role, so it says nothing
    for (const f of h.funding || []) {
      if (daysBetween(f.at, today(now)) < WINDOW) continue; // too recent to judge
      const after = (h.roles || []).filter(r => r.at > f.at && daysBetween(f.at, r.at) <= WINDOW).sort((a, b) => a.at.localeCompare(b.at));
      const kinds = [...new Set(after.map(r => r.specialty).filter(Boolean))];
      for (const g of ['All', stageOf(f.stage)]) add(g, after.length > 0, after.length ? daysBetween(f.at, after[0].at) : null, kinds);
    }
  }
  const out = {};
  for (const [g, x] of Object.entries(groups)) out[g] = { n: x.n, hits: x.hits, rate: x.n ? x.hits / x.n : null, medianDays: median(x.days), kinds: Object.entries(x.kinds).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([kind, c]) => ({ kind, share: x.hits ? c / x.hits : 0 })) };
  return out;
}

/**
 * Companies funded in the last RECENT days with no role since. `companies` is the app's company table (for the YC
 * "hiring" flag). Each candidate: { key, name, fundedAt, stage, amount, days, level, signals[], odds, likely[], canSee }.
 */
export function candidates(history, companies = {}, now = Date.now()) {
  const rates = baseRates(history, now); const out = [];
  for (const [key, h] of Object.entries(history || {})) {
    const f = (h.funding || []).at(-1); if (!f) continue;
    const days = daysBetween(f.at, today(now)); if (days < 0 || days > RECENT) continue;
    if ((h.roles || []).some(r => r.at > f.at)) continue; // already hiring: that is a fact, not a prediction
    const c = own(companies, key); const stage = stageOf(f.stage); const signals = [];
    let points = days <= 60 ? 2 : 1;
    const backer = String(f.stage || '').match(/^Backed by (.+)$/)?.[1];
    signals.push(`${backer ? `Added to ${backer}’s portfolio page` : stage === 'YC' ? `Joined ${f.stage}` : `Raised${f.stage && f.stage !== 'Undisclosed' ? ` a ${f.stage} round` : ' money'}${f.amount ? ` of ${f.amount}` : ''}`} ${days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`}`);
    if (c?.isHiring) { points++; signals.push('Marked as hiring in YC’s directory'); }
    const before = (h.roles || []).filter(r => r.at <= f.at).length;
    if (before) { points++; signals.push(`Posted ${before} role${before === 1 ? '' : 's'} before this round, so it hires through a board Lookout reads`); }
    const canSee = !!h.boardAt;
    signals.push(canSee ? 'Lookout is watching its careers board and will show the first role within minutes' : 'No careers board found yet, so a first role may reach Lookout late or through another site');
    const r = rates[stage]?.n >= MIN_N ? { ...rates[stage], group: stage } : rates.All?.n >= MIN_N ? { ...rates.All, group: 'All' } : null;
    out.push({ key, name: h.name, fundedAt: f.at, stage, amount: f.amount || '', days, level: points >= 3 ? 'strong' : points === 2 ? 'some' : 'early', signals, canSee,
      odds: r ? { rate: r.rate, n: r.n, group: r.group, window: WINDOW, medianDays: r.medianDays } : null, likely: r ? r.kinds : [] });
  }
  const rank = { strong: 0, some: 1, early: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level] || a.days - b.days);
}

/**
 * Write down new candidates and settle old ones. `log` is the saved list (mutated).
 * Entry: { key, name, fundedAt, level, madeAt, expectBy, outcome: null | 'right' | 'wrong' | 'unseen', roleAt }.
 * Returns true when the list changed.
 */
export function trackPredictions(log, cands, history, now = Date.now()) {
  let changed = false; const day = today(now);
  for (const c of cands) {
    if (c.level === 'early' || log.some(p => p.key === c.key && p.fundedAt === c.fundedAt)) continue;
    log.push({ key: c.key, name: c.name, fundedAt: c.fundedAt, level: c.level, madeAt: day, expectBy: new Date(t(day) + WINDOW * DAY).toISOString().slice(0, 10), outcome: null, roleAt: null }); changed = true;
  }
  for (const p of log) {
    if (p.outcome) continue; const h = own(history, p.key);
    const first = (h?.roles || []).filter(r => r.at >= p.madeAt).map(r => r.at).sort()[0];
    if (first && first <= p.expectBy) { p.outcome = 'right'; p.roleAt = first; changed = true; }
    else if (day > p.expectBy) { p.outcome = h?.boardAt ? 'wrong' : 'unseen'; changed = true; }
  }
  if (log.length > 5000) { log.splice(0, log.length - 5000); changed = true; }
  return changed;
}

/** How the settled predictions turned out. `rate` only once ten have been settled either way. */
export function scorecard(log = []) {
  const n = k => log.filter(p => p.outcome === k).length;
  const right = n('right'), wrong = n('wrong'), unseen = n('unseen'), open = log.filter(p => !p.outcome).length;
  return { right, wrong, unseen, open, settled: right + wrong, rate: right + wrong >= 10 ? right / (right + wrong) : null };
}
