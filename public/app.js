import { skillInfo, SKILL_GROUPS } from './skills.mjs';
import { linkRank } from './links.mjs';
import { train, learnedBoost, explain } from './rank.mjs';
import { growPlan, skillsPrompt } from './grow.mjs';
import { outreachPrompt, recipient, awaitingReply } from './outreach.mjs';
import { qrSvg } from './qr.mjs';
const linkKind = (u, co) => ['copy', 'site', 'near', 'direct'][Math.max(0, linkRank(u, co))];
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
import { NOT_KEY, filterWords, mentionsInSummary } from './filters.mjs';
import { matches, matcher, evaluate, freshness, fit, effectiveTime, normalizeFilters, normCo, placeOptions, setCompanyAliases, EMPTY_FILTERS, FIELDS, STAGES, LEVEL_STAGES, stagesOf, VISA, WORK_MODES, DEGREES, FUND_STAGES, AGE_MS } from './filters.mjs';
import { outcomeOf, outcomeTag, outcomeLine, orderKey, compareKeys, skillsOf, LANGUAGES, withYours } from './outcome.mjs';
import { COUNTRY_NAMES, countryName, theCountry, workPlaces, EVERY_OTHER } from './countries.mjs';
import { roleLine, eduLine, projectLine, entriesFor, yearsOf, spanWords, eduOf, editEntry, EDU_LEVELS, eduLevelValue } from './person.mjs';

// ───────────────────────────────────────────── utilities
const $ = s => document.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Links come from listings, feeds and other people's lists. Only web and email addresses become links; anything else
// (javascript:, data:, a file on this computer) becomes a dead link, so a bad listing can never run code when clicked.
const BLOCKED_LINK = '#blocked-link';
const safeUrl = u => { const s = String(u ?? '').trim(); try { const p = new URL(s); return ['http:', 'https:', 'mailto:'].includes(p.protocol) ? s : BLOCKED_LINK; } catch { return BLOCKED_LINK; } };
const href = u => esc(safeUrl(u));
// A blocked link opens nothing (not even a second copy of Lookout) and says why.
document.addEventListener('click', e => { const a = e.target.closest?.(`a[href="${BLOCKED_LINK}"]`); if (!a) return; e.preventDefault(); e.stopPropagation(); toast('That link is not a web address, so Lookout won’t open it.', { ms: 4000 }); }, true);
// a read that gets no answer in 90 seconds fails with a message instead of leaving a screen loading for good (a stalled
// For you read would also keep its "loading" mark set, so no later load of For you could start)
const api = async (url, opt = {}) => { const r = await fetch(url, { ...opt, headers: { 'content-type': 'application/json' }, ...(!opt.method || opt.method === 'GET' ? { signal: AbortSignal.timeout(90000) } : {}) }).catch(e => { throw new Error(e?.name === 'TimeoutError' ? 'Lookout did not answer in 90 seconds. Try again.' : e.message); }); const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || r.statusText); return d; };
const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } } };
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const fmt = n => Number(n || 0).toLocaleString();

const ICONS = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  zap: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>',
  kanban: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M8 7v7M12 7v4M16 7v9"/>',
  radar: '<path d="M19.07 4.93A10 10 0 0 0 6.99 3.34"/><path d="M2.29 9.62A10 10 0 1 0 21.31 8.35"/><path d="M16.24 7.76A6 6 0 1 0 8.23 16.67"/><path d="M17.99 11.66A6 6 0 0 1 15.77 16.67"/><circle cx="12" cy="12" r="2"/><path d="m13.41 10.59 5.66-5.66"/>',
  settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  sliders: '<path d="M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>', check: '<path d="M20 6 9 17l-5-5"/>',
  external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>',
  bookmark: '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>',
  eyeoff: '<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68M6.61 6.61A13.53 13.53 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61M2 2l20 20"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  layers: '<path d="m12 2 10 5-10 5L2 7l10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  arrowup: '<path d="m5 12 7-7 7 7M12 19V5"/>', globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16M3 21v-5h5"/>',
  enter: '<path d="M9 10 4 15l5 5"/><path d="M20 4v7a4 4 0 0 1-4 4H4"/>',
  trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  building: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M9 22v-4h6v4M8 6h.01M16 6h.01M12 6h.01M12 10h.01M12 14h.01M16 10h.01M16 14h.01M8 10h.01M8 14h.01"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z"/>', ban: '<circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/>',
  sort: '<path d="m21 16-4 4-4-4M17 20V4M3 8l4-4 4 4M7 4v16"/>',
  eye: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.46 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3z"/><path d="M12 9v4M12 17h.01"/>',
  book: '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>',
  foryou: '<path d="M12 3l1.8 4.7 4.7 1.8-4.7 1.8L12 16l-1.8-4.7-4.7-1.8 4.7-1.8z"/><path d="M18.5 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>',
  approvals: '<rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="M8 12.5l3 3 5-6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
};
const ic = n => `<i data-i="${n}"><svg viewBox="0 0 24 24">${ICONS[n] || ''}</svg></i>`;
function hydrateIcons(root = document) { for (const el of $$('i[data-i]:not(:has(svg))', root)) el.innerHTML = `<svg viewBox="0 0 24 24">${ICONS[el.dataset.i] || ''}</svg>`; }

function ago(t) {
  if (!Number.isFinite(t)) return '—';
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 45) return 'now'; if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`; if (s < 86400) return `${Math.round(s / 3600)}h`;
  const d = Math.round(s / 86400); return d < 45 ? `${d}d` : new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(d > 180 ? { year: 'numeric' } : {}) });
}
const agoLong = t => { const a = ago(t); return a === 'now' ? 'just now' : /\d$/.test(a) ? a : `${a} ago`; };
// One freshness model (see filters.mjs): exact → "12m"; date-only → "today"/"Nov 14"; undated → "seen 12m".
function dayLabel(iso) {
  const d = new Date(iso); const today = new Date(); const y = new Date(Date.now() - 864e5);
  const same = (a, b) => a.getUTCFullYear() === b.getUTCFullYear() && a.getUTCMonth() === b.getUTCMonth() && a.getUTCDate() === b.getUTCDate();
  return same(d, today) ? 'today' : same(d, y) ? 'yesterday' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC', ...(today - d > 180 * 864e5 ? { year: 'numeric' } : {}) }); // (an internship still listed can be from another year)
}
const when = j => { const { t, kind } = freshness(j); return kind === 'exact' ? ago(t) : kind === 'date' ? dayLabel(j.postedAt) : kind === 'seen' ? `seen ${ago(Date.parse(j.firstSeen))}` : 'undated'; };
const whenLong = j => { const { t, kind } = freshness(j); return kind === 'exact' ? agoLong(t) : kind === 'date' ? `${dayLabel(j.postedAt)} (date only)` : kind === 'seen' ? `Not stated · first seen ${agoLong(Date.parse(j.firstSeen))}` : 'Not stated'; };
const isHot = j => { const { t, kind } = freshness(j); return kind === 'exact' && Date.now() - t < 36e5; };
// Remember which domains have no icon so we stop requesting them (and the list stops flickering).
const logoFail = new Set(ls.get('lk2.nologo', []));
const noLogo = d => { logoFail.add(d); if (logoFail.size % 10 === 0) ls.set('lk2.nologo', [...logoFail].slice(-3000)); };
// A logo that fails to load (or loads as a tiny placeholder) falls back to the company's initial. Handled here, once,
// rather than in an onerror attribute: a domain comes from a listing, and text from a listing must never become code.
// load and error do not bubble, so they are caught on the way down.
const logoDone = e => {
  const img = e.target; if (!(img instanceof HTMLImageElement) || !img.dataset.logo) return;
  if (e.type === 'load' && img.naturalWidth >= 8) return;
  noLogo(img.dataset.logo); const box = img.parentNode; if (box) box.textContent = box.dataset.l || '';
};
document.addEventListener('error', logoDone, true); document.addEventListener('load', logoDone, true);
function logo(name, domain, cls = 'logo') {
  const l = esc((String(name || '?').match(/[A-Za-z0-9]/)?.[0] || '?').toUpperCase());
  if (!domain || logoFail.has(domain)) return `<div class="${cls}">${l}</div>`;
  return `<div class="${cls}" data-l="${l}"><img src="https://icons.duckduckgo.com/ip3/${encodeURIComponent(domain)}.ico" alt="" width="18" height="18" decoding="async" loading="lazy" data-logo="${esc(domain)}"></div>`;
}
function locShort(j) {
  const loc = j.location || (j.country && j.country !== 'Unknown' ? j.country : '');
  const parts = loc.split(/;|\|/).map(s => s.trim()).filter(Boolean);
  return parts.length > 2 ? `${parts[0]} +${parts.length - 1}` : loc;
}
function years(j) {
  if (j.yearsMin === null || j.yearsMin === undefined) return '';
  if (j.yearsMax !== null && j.yearsMax !== undefined && j.yearsMax !== j.yearsMin) return `${j.yearsMin}–${j.yearsMax} yrs`;
  return j.yearsMin === 0 ? 'No experience needed' : `${j.yearsMin}+ yrs`;
}
// Show only pay we could parse, normalized ("$120–150K/yr"); Indian CTC strings are shown as written.
// the pay as the posting states it, in its own currency (R-4.1-16); the dollar figure is only for the pay filter
const payStr = j => {
  if (j.salary && (j.pay || /(lpa|lakh|crore|₹)/i.test(j.salary))) return j.salary.replace(/\s+/g, ' ').replace(/[.,;]+$/, '').slice(0, 40);
  if (j.pay) { const { min, max } = j.pay; return `$${min}${max && max !== min ? `–${max}` : ''}K/yr`; }
  return '';
};
const visaShort = { 'Sponsors visa': ['Sponsors visa', 'good'], 'No sponsorship': ['No sponsorship', 'warn'], 'Citizens only': ['Citizens only', 'warn'], 'US persons only': ['US persons only', 'warn'], 'Security clearance': ['Security clearance', 'warn'] };
const FIELD_LABEL = { 'Core Engineering': 'Hardware & physical eng.' };
const LEVEL_LABEL = { 'Senior+': 'Lead / Principal', Entry: 'Entry / new grad' };
const fl$ = x => FIELD_LABEL[x] || x; const lv$ = x => LEVEL_LABEL[x] || x; const st$ = lv$;
const srcName = id => S.meta?.sources.find(s => s.id === id)?.name || { ats: 'Company careers site', browser: 'Saved from your browser' }[id] || id;
const profile = () => S.meta?.settings?.profile || {};
// One outcome per role for the open profile (public/outcome.mjs, the same rules the server uses): from the posting's
// facts the list carries (j.pf) and the person's facts in /api/meta. null while either is missing.
let outMemo = new WeakMap(), outPerson = null;
// Your keywords and rules (RULES.md 4.9): which a role matches needs its full text, so the server says (HITS: role id to
// { also, never, rules }), and the window applies them with the same function the server uses (withYours).
let HITS = new Map();
async function loadHits() { try { const d = await api('/api/yours/hits'); HITS = new Map(Object.entries(d.hits || {})); evCache = null; return true; } catch { return false; } }
function outcome(j) {
  const P = S.meta?.person; if (!P || !j?.pf) return null;
  if (outPerson !== P) { outMemo = new WeakMap(); outPerson = P; }
  const h = HITS.get(j.id); let m = outMemo.get(j); if (!m || m.h !== h) { m = { h, r: withYours(outcomeOf(j, j.pf, P), h, P) }; outMemo.set(j, m); } return m.r;
}
// The outcomes nobody has asked for yet are worked out while the window has nothing to do, so Best match has them at hand.
const whenIdle = window.requestIdleCallback ? f => window.requestIdleCallback(f) : f => setTimeout(() => f({ timeRemaining: () => 8 }), 60); let readyFor = '';
function readyOutcomes() {
  const jobs = S.jobs, sig = `${idOf(jobs)}|${idOf(S.meta?.person)}|${idOf(HITS)}`; if (!S.meta?.person || sig === readyFor) return; readyFor = sig; let i = 0;
  const go = d => { if (readyFor !== sig || S.jobs !== jobs) return; while (i < jobs.length && d.timeRemaining() > 2) for (const end = Math.min(jobs.length, i + 25); i < end; i++) outcome(jobs[i]); if (i < jobs.length) whenIdle(go); };
  whenIdle(go);
}
const OUT_WORD = { fit: 'Fits', close: 'Close call', aside: 'Set aside', closed: 'Not open' };
/** Your rules' labels on a row, each a chip saying which rule put it there. */
const labelChips = r => (r?.labels || []).map(l => `<span class="tag" title="${esc(`Labelled by your rule ‘${l.rule}’.`)}">${esc(l.text)}</span>`).join(' ');
/** The short outcome tag for a row ("Fits", "Close call", "Outside India", "Set aside"), or ''. */
function outcomeTagHtml(r) { const t = outcomeTag(r); return t ? `<span class="tag ${t.cls}" title="${esc(outcomeLine(r))}">${esc(t.text)}</span>` : ''; }

// toasts
function toast(msg, { undo, action, live, ms = 7000 } = {}) {
  const t = document.createElement('div'); t.className = 'toast';
  const act = undo ? ['Undo', undo] : action;
  t.innerHTML = `${live ? '<span class="live-dot"></span>' : ''}<span>${esc(msg)}</span>${act ? `<button>${esc(act[0])}</button>` : ''}`;
  if (act) t.querySelector('button').onclick = () => { act[1](); t.remove(); };
  let left = ms, started = Date.now(), timer;
  const arm = () => { started = Date.now(); timer = setTimeout(() => t.remove(), left); };
  t.onmouseenter = () => { clearTimeout(timer); left -= Date.now() - started; };
  t.onmouseleave = arm;
  $('#toasts').append(t); arm();
}
// number ticker
function tickTo(el, to) {
  const from = Number(el.dataset.v || 0); el.dataset.v = to;
  if (from === to || matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = fmt(to); return; }
  const t0 = performance.now(), d = 420;
  const step = now => { const p = Math.min(1, (now - t0) / d); const e = 1 - Math.pow(1 - p, 3); el.textContent = fmt(Math.round(from + (to - from) * e)); if (p < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}

// ───────────────────────────────────────────── state
const S = {
  jobs: [], meta: null, view: 'jobs',
  filters: normalizeFilters({}), // every launch starts with everything; saved views are one click away
  activeView: null, sort: ls.get('lk2.sort', 'new'),
  sel: null, limit: 150, pending: [], sigSeg: 'news', openSecs: new Set(ls.get('lk2.secs', ['age', 'field', 'exp', 'visa'])),
};
let blockedCache = { src: null, set: new Set() };
// For what is worked out once and kept: a number for each list or object (another one gets another number), and your
// saved, applied and hidden roles as text (they are changed in place).
const seenObj = new WeakMap(); let seenN = 0; const idOf = o => { if (!o) return 0; let n = seenObj.get(o); if (!n) seenObj.set(o, n = ++seenN); return n; };
const trackSig = () => JSON.stringify(S.meta?.tracking || {});
let mentionRev = 0; // goes up with every answer about words in whole postings
// "Only roles mentioning" / "Hide roles mentioning" search whole postings, which only the scanner holds.
// It answers once per word (and again for roles that arrive later); until then a role's summary is used.
const mentionCache = new Map(); // word -> { hits: Set of ids, covered: Set of ids }
const mentionsFn = (j, t) => { const e = mentionCache.get(t); return e && e.covered.has(j.id) ? e.hits.has(j.id) : mentionsInSummary(j, t); };
async function syncMentions(ids) {
  const words = new Set(filterWords(S.filters)); for (const v of S.meta?.filterSets || []) for (const w of filterWords(v.filters)) words.add(w);
  const need = ids ? [...words] : [...words].filter(w => !mentionCache.has(w));
  if (!need.length || (ids && !ids.length)) return false;
  try {
    const r = await api('/api/mentions', { method: 'POST', body: JSON.stringify({ terms: need, ...(ids ? { ids } : {}) }) });
    for (const t of need) { const e = mentionCache.get(t) || { hits: new Set(), covered: new Set() }; for (const id of r.terms[t] || []) e.hits.add(id); for (const id of r.ids) e.covered.add(id); mentionCache.set(t, e); }
    evCache = null; mentionRev++; return true;
  } catch { return false; }
}
const ctx = () => {
  const b = S.meta?.blockedCompanies || [];
  if (blockedCache.src !== b) blockedCache = { src: b, set: new Set(b.map(normCo)) };
  return { tracking: S.meta?.tracking || {}, blocked: blockedCache.set, profile: S.meta?.settings?.profile, mentions: mentionsFn };
};
function setFilters(patch, { keepView = false } = {}) {
  S.filters = normalizeFilters({ ...S.filters, ...patch });
  if (!keepView) { const v = S.meta?.filterSets.find(x => x.id === S.activeView); if (v && JSON.stringify(normalizeFilters(v.filters)) !== JSON.stringify(S.filters)) { /* view modified */ } }
  ls.set('lk2.filters', S.filters); ls.set('lk2.view', S.activeView); S.limit = 150;
  if ($('#q').value.trim() !== (S.filters.q || '') && document.activeElement !== $('#q')) $('#q').value = S.filters.q || ''; // keep box and chip in sync
  refreshJobs();
  if (filterWords(S.filters).some(w => !mentionCache.has(w))) syncMentions().then(ok => ok && refreshJobs());
}
// List first (what the user is looking at); counters right after, off the critical path.
const deferred = debounce(() => { renderQuick(); renderViews(); readyOutcomes(); }, 60);
const refreshJobs = () => { renderChips(); renderList(); deferred(); if ($('#sheet').classList.contains('open')) renderSheetDebounced(); };

// ───────────────────────────────────────────── filtering
// One cached pass gives the list and every facet count; invalidated whenever the list re-renders.
let evCache = null;
const ev = () => (evCache ||= evaluate(S.jobs, S.filters, ctx()));
// Best match learns from your pipeline; retrained only when what you saved, applied to or hid changes.
let learned = null, learnedSig = '';
function model() {
  if (!S.meta || S.meta.learn === false) return null;
  const t = S.meta.tracking || {}; const sig = `${S.jobs.length > 0}|${(profile().skills || []).length}|${Object.entries(t).map(([k, v]) => `${k}:${v.status}:${v.hidden ? 1 : 0}`).sort().join(',')}|${(S.meta.blockedCompanies || []).length}`;
  if (sig !== learnedSig) { learnedSig = sig; learned = train(S.jobs, t, profile(), S.meta.blockedCompanies || []); }
  return learned?.ready ? learned : null;
}
/** Newest first, in place. The list mostly comes in that order already, and then there is nothing to sort. */
function newestFirst(out) {
  let last = Infinity; for (const j of out) { const t = effectiveTime(j); if (!(t <= last)) return out.sort((a, b) => effectiveTime(b) - effectiveTime(a)); last = t; }
  return out;
}
function filtered() {
  const out = [...ev().matched];
  if (S.sort === 'best') {
    // Best match (R-4.6-12): fits first, then close calls, then roles set aside; inside each, For you's order (your kinds
    // first, a known place, known skills, fresher, more of the named skills had). What you tend to go for only breaks
    // ties (R-4.6-12, D18). Roles you have already applied to (or closed) go to the bottom.
    const p = profile(); const now = Date.now(); const m = model(); const tr = S.meta?.tracking || {};
    const done = id => { const st = tr[id]?.status; return !!st && st !== 'saved'; };
    const none = { o: 'fit', skills: { state: 'unknown', h: 0 }, placeIn: null };
    const keyed = out.map(j => [j, [...orderKey(j, outcome(j) || none, now, done(j.id), 'jobs').slice(0, -1), -learnedBoost(m, j, p), -effectiveTime(j)]]);
    return keyed.sort((a, b) => compareKeys(a[1], b[1])).map(x => x[0]);
  }
  else newestFirst(out);
  return out;
}
// Facet counts = jobs that match everything + jobs that fail only this facet (from the same pass).
function countsFor(key, valuesOf) {
  const { matched, nearMiss } = ev(); const m = new Map();
  for (const list of [matched, nearMiss.get(key) || []]) for (const j of list) for (const v of [].concat(valuesOf(j))) if (v !== null && v !== undefined && v !== '') m.set(v, (m.get(v) || 0) + 1);
  return m;
}
const skillN = s => (typeof s === 'string' ? s : s?.name) || '';
function activeCount(f = S.filters) {
  let n = 0;
  for (const [k, v] of Object.entries(f)) {
    if (['expUnknown', 'payUnknown', 'skillsAll', 'stageUnknown', 'modeUnknown', 'placeUnknown'].includes(k)) continue;
    if (Array.isArray(v) ? v.length : k === 'age' ? v !== 'all' : (k === 'expMin' || k === 'expMax' || k === 'payMin') ? v !== null : typeof v === 'string' ? v.trim() : v) n++;
  }
  if (f.expMin !== null && f.expMax !== null) n--;
  return n;
}

// ───────────────────────────────────────────── chips + quick stats
const AGE_LABEL = { '15m': 'Last 15 min', '1h': 'Last hour', '6h': 'Last 6 hours', '24h': 'Last 24 hours', '3d': 'Last 3 days', '7d': 'Last 7 days', '30d': 'Last 30 days', all: 'Any time' };
function chipList(f = S.filters) {
  const out = []; const join = a => a.length > 2 ? `${a.slice(0, 2).join(', ')} +${a.length - 2}` : a.join(', ');
  // k/v are the full description (tooltips, "save view" summary); short is what the chip shows.
  const add = (id, k, v, clear, o = {}) => out.push({ id, k, v, clear, short: o.short ?? v, neg: !!o.neg });
  const arr = (id, k, map = x => x) => { if (f[id].length) add(id, k, join(f[id].map(map)), { [id]: [] }); };
  if (f.q) add('q', 'Search', f.q, { q: '' }, { short: `“${f.q}”` });
  if (f.age !== 'all') add('age', 'Posted', AGE_LABEL[f.age], { age: 'all' });
  arr('fields', 'Field', fl$);
  if (f.excludeFields.length) add('excludeFields', 'Not', join(f.excludeFields.map(fl$)), { excludeFields: [] }, { neg: true, short: `No ${join(f.excludeFields.map(fl$))}` });
  arr('specialties', 'Role');
  if (f.stages.length) add('stages', 'Stage', `${join(f.stages.map(st$))}${!f.stageUnknown && f.stages.some(s => LEVEL_STAGES.includes(s)) ? ', stated only' : ''}`, { stages: [], stageUnknown: true });
  if (f.expMin !== null || f.expMax !== null) add('exp', 'Experience', `${f.expMin ?? 0}–${f.expMax === null ? '10+' : f.expMax} yrs${f.expUnknown ? '' : ', stated only'}`, { expMin: null, expMax: null, expUnknown: true });
  arr('visa', 'Visa');
  if (f.workModes.length || !f.modeUnknown) add('workModes', 'Mode', f.workModes.length ? `${join(f.workModes)}${f.modeUnknown ? '' : ', stated only'}` : 'Stated only', { workModes: [], modeUnknown: true });
  arr('countries', 'Location', c => c === 'Unknown' ? 'Not stated' : c); arr('degrees', 'Degree');
  if (!f.placeUnknown) add('placeUnknown', 'Location', 'Only roles that say where they are', { placeUnknown: true }, { short: 'Location stated only' }); // R-4.6-15
  if (f.payMin !== null) add('pay', 'Pay', `≥ $${f.payMin}k/yr${f.payUnknown ? ' or unlisted' : ''}`, { payMin: null, payUnknown: true }, { short: `≥ $${f.payMin}k` });
  arr('terms', 'Term');
  if (f.fundedOnly) add('fundedOnly', 'Company', 'Recently funded', { fundedOnly: false }, { short: 'Funded' });
  arr('fundStages', 'Stage');
  if (f.skills.length) add('skills', f.skillsAll ? 'All skills' : 'Any skill', join(f.skills), { skills: [] });
  arr('sources', 'Source', srcName);
  if (f.multiSource) add('multiSource', 'Seen on', '2+ sources', { multiSource: false });
  if (f.hasContact) add('hasContact', 'Contact', 'Has email', { hasContact: false });
  if (f.hideAgencies) add('hideAgencies', 'Agencies', 'Hidden', { hideAgencies: false }, { neg: true, short: 'No agencies' });
  if (f.showDoubtful) add('showDoubtful', 'Doubtful listings', 'Shown', { showDoubtful: false }, { short: 'Incl. doubtful' });
  if (f.hideTracked) add('hideTracked', 'Tracked', 'Hidden', { hideTracked: false }, { short: 'Untracked only' });
  for (const [k, nk] of Object.entries(NOT_KEY)) {
    if (k === 'fields' || !f[nk]?.length) continue;
    const map = { stages: st$, countries: c => c === 'Unknown' ? 'Location not stated' : c, sources: srcName }[k] || (x => x);
    const label = { specialties: 'Role', stages: 'Stage', visa: 'Visa', workModes: 'Mode', countries: 'Location', degrees: 'Degree', terms: 'Term', fundStages: 'Funding', skills: 'Skill', sources: 'Source' }[k];
    add(nk, `Not ${label.toLowerCase()}`, join(f[nk].map(map)), { [nk]: [] }, { neg: true, short: `No ${join(f[nk].map(map))}` });
  }
  if (f.includeQ.trim()) add('includeQ', 'Mentions', f.includeQ, { includeQ: '' }, { short: `Has “${f.includeQ.trim().slice(0, 24)}”` });
  if (f.excludeQ.trim()) add('excludeQ', 'Exclude', f.excludeQ, { excludeQ: '' }, { neg: true, short: `No “${f.excludeQ.trim().slice(0, 24)}”` });
  if (f.excludeCompanies.length) add('excludeCompanies', 'Hidden companies', join(f.excludeCompanies), { excludeCompanies: [] }, { neg: true, short: `No ${join(f.excludeCompanies)}` });
  return out;
}
function renderChips() {
  const lit = new Set(QUICK.filter(q => q.on(S.filters)).map(q => q.key)); // already shown as a lit quick toggle
  const all = chipList(); const chips = all.filter(c => !lit.has(c.id));
  $('#chips').innerHTML = chips.map((c, i) => `<span class="chip ${c.neg ? 'neg' : ''}" title="${esc(c.k)}: ${esc(c.v)}"><span class="v">${esc(c.short)}</span><button data-chip="${i}" aria-label="Remove ${esc(c.k)} filter">${ic('x')}</button></span>`).join('')
    + (all.length ? '<button class="link clear" id="clearAll">Clear</button>' : '');
  $$('[data-chip]').forEach(b => b.onclick = () => { const c = chips[+b.dataset.chip].clear; if ('q' in c) $('#q').value = ''; setFilters(c); });
  $('#clearAll')?.addEventListener('click', () => { S.activeView = null; $('#q').value = ''; setFilters({ ...EMPTY_FILTERS }); });
  $('#fCount').textContent = activeCount() || '';
  const v = S.meta?.filterSets.find(x => x.id === S.activeView);
  if (S.view !== 'foryou') $('#viewTitle').textContent = v ? v.name : 'Jobs';
}
// Toggling a time quick-filter off restores whatever window you had before.
function ageToggle(f, v) { if (f.age === v) return { age: S.prevAge && S.prevAge !== v ? S.prevAge : 'all' }; S.prevAge = f.age; return { age: v }; }
const QUICK = [
  { id: 'hour', key: 'age', label: 'Last hour', on: f => f.age === '1h', toggle: f => ageToggle(f, '1h'), test: j => isHot(j) },
  { id: 'today', key: 'age', label: 'Today', on: f => f.age === '24h', toggle: f => ageToggle(f, '24h'), test: j => { const { t, kind } = freshness(j); return kind !== 'unknown' && Date.now() - t < 864e5; } },
  { id: 'funded', key: 'fundedOnly', label: 'Funded', on: f => f.fundedOnly, toggle: f => ({ fundedOnly: !f.fundedOnly }), test: j => j.funded },
  { id: 'visa', key: 'visa', label: 'Sponsors visa', on: f => f.visa.length === 1 && f.visa[0] === 'Sponsors visa', toggle: f => ({ visa: f.visa[0] === 'Sponsors visa' && f.visa.length === 1 ? [] : ['Sponsors visa'] }), test: j => j.visa === 'Sponsors visa' },
  // "Remote" means roles that say so: roles that do not say their work mode are left out while it is on
  { id: 'remote', key: 'workModes', label: 'Remote', on: f => f.workModes.length === 1 && f.workModes[0] === 'Remote' && !f.modeUnknown, toggle: f => (f.workModes[0] === 'Remote' && f.workModes.length === 1 && !f.modeUnknown ? { workModes: [], modeUnknown: true } : { workModes: ['Remote'], modeUnknown: false }), test: j => j.workMode === 'Remote' },
  { id: 'contact', key: 'hasContact', label: 'Has email', on: f => f.hasContact, toggle: f => ({ hasContact: !f.hasContact }), test: j => j.emails?.length || j.contactCount },
];
function renderQuick() {
  if (!$('#quick').children.length) {
    $('#quick').innerHTML = QUICK.map(q => `<button class="qs" data-q="${q.id}"><span>${q.label}</span><b data-v="0">0</b></button>`).join('');
    $$('.qs').forEach(b => b.onclick = () => { const q = QUICK.find(x => x.id === b.dataset.q); setFilters(q.toggle(S.filters)); });
  }
  const { matched, nearMiss } = ev();
  for (const q of QUICK) {
    let n = 0; for (const l of [matched, nearMiss.get(q.key) || []]) for (const j of l) if (q.test(j)) n++;
    const b = $(`.qs[data-q="${q.id}"]`); b.classList.toggle('on', q.on(S.filters)); tickTo(b.querySelector('b'), n);
  }
}

// ───────────────────────────────────────────── list
// Small facts as pills. Comfortable rows show the first three (CSS); compact rows show all.
function pillsFor(j) {
  const p = {};
  if (j.funded) { const l = j.funding?.label || 'Funded'; p.fund = `<span class="pill ${/^YC\b/.test(l) ? '' : 'live'}">${esc(l)}</span>`; } // fresh rounds get the accent; a YC batch is neutral
  const v = visaShort[j.visa]; if (v) p.visa = `<span class="pill ${v[1]}">${v[0]}</span>`;
  const ps = payStr(j); if (ps) p.pay = `<span class="pill">${esc(ps)}</span>`;
  const y = years(j); if (y && !(j.type === 'Internship' && j.yearsMin === 0)) p.yrs = `<span class="pill">${esc(y)}</span>`;
  if (j.workMode === 'Remote' || j.workMode === 'Hybrid') p.mode = `<span class="pill">${esc(j.workMode)}</span>`;
  if (j.doubt) p.doubt = `<span class="pill doubt" title="${esc(j.doubt.reasons.join(' '))}">May not be a real opening</span>`;
  const order = ['doubt', 'fund', 'visa', 'pay', 'yrs', 'mode'];
  return order.map(k => p[k]).filter(Boolean).join('');
}
/** The skills a row shows on its right: "3 of 6" (it names 3 or more), "1 of 2" (few), or nothing; never a number out of 100. */
function skillsShort(r) {
  const s = r?.skills; if (!s || s.state === 'unknown' || s.state === 'noskills' || !s.n) return '';
  return `<span class="r-fit" title="${esc(s.line)}"><b>${s.h} of ${s.n}</b></span>`;
}
function rowHtml(j, { arrive = false, tag = '' } = {}) {
  const tr = S.meta?.tracking?.[j.id]; const pills = pillsFor(j); const loc = locShort(j); const r = outcome(j);
  // the outcome's tag under the pills (For you passes its own); in Jobs, only when it is not a plain fit
  // a role your keywords or rules changed says so (the tag's tooltip holds the reason in words), with your labels
  if (!tag && r && (r.o !== 'fit' || r.lines?.length)) tag = `<div class="r-tag">${outcomeTagHtml(r)}${r.labels ? ` ${labelChips(r)}` : ''}${r.lines?.length ? ` <span class="muted small">${esc(r.lines[0])}</span>` : ''}</div>`;
  const saved = tr?.status === 'saved';
  return `<div class="row ${S.sel === j.id ? 'sel' : ''} ${isHot(j) ? 'hot' : ''} ${arrive ? 'arrive' : ''}" data-id="${j.id}" role="option">
    ${logo(j.company, j.domain)}
    <div class="r-main">
      <div class="r-title">${esc(j.title)}</div>
      <div class="r-sub"><span class="r-co">${esc(j.company)}</span>${loc ? `<span class="r-loc">${esc(loc)}</span>` : ''}</div>
      ${pills ? `<div class="r-pills">${pills}</div>` : ''}${tag}
    </div>
    <div class="r-right"><span class="t-time">${when(j)}</span><span class="r-meta">${tr?.status ? `<span class="r-flag st-${esc(tr.status)}">${esc(statusLabel(tr.status))}</span>` : ''}${skillsShort(r)}</span></div>
    <div class="r-acts"><button data-act="save" class="${saved ? 'on' : ''}" title="${saved ? 'Saved. Click to remove' : 'Save (S)'}" aria-label="Save">${ic('bookmark')}</button><button data-act="hide" title="Hide (X)" aria-label="Hide">${ic('eyeoff')}</button></div></div>`;
}
// Newest first is grouped by how fresh a role is, so "what came in while I was away" reads at a glance.
const GROUPS = [['hour', 'Last hour', 36e5], ['day', 'Today', 864e5], ['week', 'This week', 7 * 864e5], ['older', 'Earlier', Infinity]];
const groupOf = (j, now) => { const { t, kind } = freshness(j); const age = now - t; if (age < 36e5) return kind === 'exact' ? 'hour' : 'day'; return GROUPS.find(g => age < g[2])[0]; };
let current = [];
// Roles from one company show as one entry: the company's first role in the list's order as a normal row, and under
// it one line, "7 more roles at Stripe", that opens in place to show the rest (and "Show fewer roles at Stripe" closes
// them). The entry sits where its first role sorts. Nothing is left out: opening shows every one. Which companies are
// open is kept for this visit only. `current` holds every role in the order shown, folded ones included.
let entries = []; const coOpen = new Set();
const coKey = j => normCo(j.company) || `role:${j.id}`;
function byCompany(list) {
  const m = new Map(), out = [];
  for (const j of list) { const k = coKey(j); let e = m.get(k); if (!e) { e = { key: k, roles: [] }; m.set(k, e); out.push(e); } e.roles.push(j); }
  return out;
}
/** One company's entry: its first role, then the rest when open, and the line that opens or closes them. */
function entryHtml(e, row) {
  let h = row(e.roles[0]); if (e.roles.length < 2) return h;
  const rest = e.roles.slice(1), co = esc(e.roles[0].company), k = esc(e.key);
  if (coOpen.has(e.key)) return h + rest.map(row).join('') + `<button type="button" class="link small co-more" data-co="${k}" aria-expanded="true">Show fewer roles at ${co}</button>`;
  const fresh = rest.filter(j => isHot(j) || S.arrived?.has(j.id)).length; // the same "new" the rows mark: posted in the last hour, or just arrived
  return h + `<button type="button" class="link small co-more" data-co="${k}" data-n="${rest.length}" aria-expanded="false" title="Show the other ${rest.length === 1 ? 'role' : `${fmt(rest.length)} roles`} at ${co} here">${fmt(rest.length)} more role${rest.length === 1 ? '' : 's'} at ${co}${fresh ? `, ${fmt(fresh)} new` : ''}</button>`;
}
const rolesAtCos = (n, c) => `${fmt(n)} role${n === 1 ? '' : 's'} at ${fmt(c)} compan${c === 1 ? 'y' : 'ies'}`;
function renderList(arriveIds = new Set()) {
  if (S.view === 'foryou') { evCache = null; return renderForYou(); } // the same list, fed by How roles are chosen
  evCache = null; current = filtered(); S.arrived = arriveIds; S.drawnOf = S.jobs.length;
  let html = '';
  if (current.length) {
    const now = Date.now(); const grouped = S.sort === 'new'; let last = '';
    const counts = {}; if (grouped) { const bk = { hour: [], day: [], week: [], older: [] }; for (const j of current) bk[groupOf(j, now)].push(j); current = [...bk.hour, ...bk.day, ...bk.week, ...bk.older]; for (const k in bk) counts[k] = bk[k].length; }
    entries = byCompany(current); current = entries.flatMap(e => e.roles);
    const row = j => rowHtml(j, { arrive: arriveIds.has(j.id) });
    for (const e of entries.slice(0, S.limit)) {
      if (grouped) { const g = groupOf(e.roles[0], now); if (g !== last) { last = g; html += `<div class="grp" data-g="${g}"><span>${GROUPS.find(x => x[0] === g)[1]}</span><b>${fmt(counts[g])}</b></div>`; } }
      html += entryHtml(e, row);
    }
    if (entries.length > S.limit) html += `<button class="btn more" id="more">Show ${fmt(Math.min(300, entries.length - S.limit))} more companies</button>`;
    html += doubtNote();
  } else { entries = []; html = `<div class="empty"><div class="empty-in"><img src="/logo.svg" width="44" alt=""><h3>Nothing matches</h3>${chipList().length ? '<p>Loosen a filter, or clear them all.</p><button class="btn" id="emptyClear">Clear filters</button>' : '<p>New roles show up here as they’re found.</p>'}</div></div>`; }
  $('#viewCount').textContent = rolesAtCos(current.length, entries.length);
  $('#list').innerHTML = html;
  hydrateIcons($('#list'));
  $('#more')?.addEventListener('click', () => { S.limit += 300; renderList(); });
  $('#showDoubt')?.addEventListener('click', () => setFilters({ showDoubtful: true }));
  $('#emptyClear')?.addEventListener('click', () => { S.activeView = null; $('#q').value = ''; setFilters({ ...EMPTY_FILTERS }); });
  $('#nJobs').textContent = fmt(S.jobs.length);
  S.pending = []; updatePill();
  if (!S.sel) renderBriefing();
}
// Listings kept out of sight because they may not be real openings, said once at the end of the list.
function doubtNote() {
  if (S.filters.showDoubtful) return '';
  const n = ev().nearMiss.get('doubt')?.length || 0; if (!n) return '';
  return `<div class="doubt-note">${ic('eyeoff')}<span>${fmt(n)} listing${n > 1 ? 's' : ''} hidden because ${n > 1 ? 'they' : 'it'} may not be a real opening: talent pools, general applications, or roles the employer took down and posted again.</span><button class="link" id="showDoubt">Show them</button></div>`;
}
const list = $('#list');
/** Open or close a company's folded roles. From the keyboard, opening moves to the first role it shows; closing
 * leaves the focus on the line, so Up and Down go on from there. */
function toggleCo(key, kb = false) {
  const open = !coOpen.has(key); if (open) coOpen.add(key); else coOpen.delete(key);
  const top = list.scrollTop; renderList(); list.scrollTop = top;
  if (!kb) return;
  const e = entries.find(x => x.key === key);
  if (open && e?.roles[1]) select(e.roles[1].id);
  else $(`.co-more[data-co="${CSS.escape(key)}"]`, list)?.focus();
}
list.addEventListener('click', e => {
  const m = e.target.closest('.co-more'); if (m) { toggleCo(m.dataset.co, e.detail === 0); return; }
  const r = e.target.closest('.row'); if (!r) return;
  const a = e.target.closest('[data-act]');
  if (a) { const id = r.dataset.id; if (a.dataset.act === 'save') track(id, S.meta.tracking[id]?.status === 'saved' ? '' : 'saved'); else quickHide(id); return; }
  select(r.dataset.id, true);
});
list.addEventListener('mousemove', e => { const r = e.target.closest('.row'); if (!r) return; const b = r.getBoundingClientRect(); r.style.setProperty('--mx', `${e.clientX - b.left}px`); r.style.setProperty('--my', `${e.clientY - b.top}px`); });
list.addEventListener('mouseleave', () => $$('.row', list).forEach(r => r.style.removeProperty('--mx')));
function updatePill() { const n = S.pending.length; const p = $('#newPill'); p.classList.toggle('hidden', !n); p.innerHTML = `<span class="np-dot"></span><b>${fmt(n)} new role${n === 1 ? '' : 's'}</b><span>Show</span>`; document.title = n ? `(${n}) Lookout` : 'Lookout'; }
$('#newPill').onclick = () => {
  const ids = new Set(S.pending); renderList(ids);
  const idx = entries.findIndex(e => e.roles.some(j => ids.has(j.id)));
  if (idx < 0) return toast('Those roles don’t match your filters any more', { ms: 3000 });
  if (idx >= S.limit) { S.limit = idx + 50; renderList(ids); }
  const id = entries[idx].roles.find(j => ids.has(j.id)).id; // a new role folded under its company: show the company's entry
  ($(`.row[data-id="${id}"]`, list) || $(`.row[data-id="${entries[idx].roles[0].id}"]`, list))?.scrollIntoView({ block: 'center' });
};

// sort + search
const SORTS = [
  ['new', 'Newest', 'Most recently posted first, grouped by hour, day and week.'],
  ['best', 'Best match', 'Roles that fit your profile first, then close calls, then roles set aside; inside each, your kinds of work, then more of the named skills, then newer.'],
];
if (!SORTS.some(x => x[0] === S.sort)) S.sort = 'new'; // "Best chance" is gone (R-4.6-12)
function renderSort() { const s = SORTS.find(x => x[0] === S.sort) || SORTS[0]; $('#sortBtn').innerHTML = `${ic('sort')}<span>${s[1]}</span>`; $('#sortBtn').title = s[2]; }
function setSort(v) {
  S.sort = v; ls.set('lk2.sort', v); renderSort(); list.scrollTop = 0; renderList();
  if (v !== 'new' && !S.meta?.person?.country) toast('Add the country you live in, so Lookout can tell which roles you may work in', { action: ['Open Profile', () => goToSetting('countryRow')] });
}
$('#sortBtn').onclick = e => {
  e.stopPropagation(); let menu = $('#sortMenu');
  if (menu) { menu.remove(); return; }
  menu = document.createElement('div'); menu.id = 'sortMenu'; menu.className = 'sort-menu'; menu.setAttribute('role', 'menu');
  menu.innerHTML = SORTS.map(([v, l, d]) => `<button type="button" role="menuitemradio" aria-checked="${S.sort === v}" class="${S.sort === v ? 'on' : ''}" data-sort="${v}"><b>${l}</b><span>${d}</span></button>`).join('');
  $('#sortBtn').after(menu);
  $$('[data-sort]', menu).forEach(b => b.onclick = () => { menu.remove(); setSort(b.dataset.sort); });
  setTimeout(() => document.addEventListener('click', function off(ev) { if (!menu.contains(ev.target)) { menu.remove(); document.removeEventListener('click', off); } }), 0);
};
$('#q').value = S.filters.q || '';
$('#q').addEventListener('input', debounce(e => setFilters({ q: e.target.value.trim() }), 140));
$('#q').addEventListener('search', e => setFilters({ q: e.target.value.trim() })); // native clear (×) and Esc
$('#q').addEventListener('keydown', e => { if (e.key === 'Escape') { e.target.value = ''; setFilters({ q: '' }); e.target.blur(); e.stopPropagation(); } });

// ───────────────────────────────────────────── detail
const STATUSES = [['saved', 'Saved'], ['applied', 'Applied'], ['contacted', 'Contacted'], ['interview', 'Interviewing'], ['rejected', 'Closed']];
const statusLabel = s => (STATUSES.find(x => x[0] === s) || [s, s === 'hidden' ? 'Hidden' : s])[1];
function detailEmpty() { $('#detail').classList.remove('open'); S.detailJob = null; renderBriefing(); }

// ── the briefing: what the right-hand side shows while no role is open ──
const hash32 = s => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
/** What is left to set up, in the order that pays off soonest. */
function setupSteps() {
  const p = profile(), s = S.meta?.settings || {}, views = S.meta?.filterSets || [];
  return [
    { label: 'Import your résumé', hint: 'So every role shows which of its skills you have', done: !!p.resume || (p.skills || []).length >= 5, go: () => goToSetting('profileForm') },
    { label: 'Scan your GitHub or site', hint: 'Finds skills your résumé leaves out', done: !!p.scan?.at, go: () => goToSetting('scanBox', 'center') },
    { label: 'Save a view', hint: 'Set filters for the roles you want, then save them', done: views.length > 0, go: () => openSheet() },
    { label: 'Connect your phone', hint: 'Free alerts through the ntfy app', done: !!s.ntfyTopic, go: () => goToSetting('pushForm') },
    // a view's bell sends its new roles to the phone (smartAlerts is gone, R-4.8-01): a step once phone alerts are set,
    // or once a bell is already on (then it shows as done)
    ...(s.ntfyTopic || views.some(v => v.alert) ? [{ label: 'Turn on a view’s bell', hint: 'New matches then reach your phone', done: views.some(v => v.alert), go: () => { const v = views[0]; v ? openBell(v) : openSheet(); } }] : []),
  ];
}
let briefMemo = { sig: '', data: null };
function briefingData() {
  const tr = S.meta?.tracking || {}; const p = profile();
  const sig = `${current.length}|${current[0]?.id}|${p.skills?.length || 0}|${Object.keys(p.strength || {}).length}|${idOf(S.jobs)}|${idOf(S.meta?.person)}|${idOf(HITS)}|${trackSig()}|${Math.floor(Date.now() / 6e4)}`;
  if (briefMemo.sig === sig) return briefMemo.data;
  const now = Date.now(); let hour = 0, day = 0; const blips = [], scored = [];
  for (const j of current) {
    const f = freshness(j); if (f.kind === 'unknown') continue; const age = now - f.t;
    if (f.kind === 'exact' && age < 36e5) { hour++; if (blips.length < 14) blips.push(j.id); }
    if (age < 864e5) day++;
  }
  // Fits this week (R-4.6-13): every role posted in the last 7 days that fits by the rules, with no cap on the count;
  // the four shown first are in For you's order
  for (const j of current) {
    if (now - effectiveTime(j) > 7 * 864e5) continue;
    if (tr[j.id]?.status || tr[j.id]?.hidden) continue;
    const r = outcome(j); if (r?.o === 'fit') scored.push([j, r, orderKey(j, r, now)]);
  }
  scored.sort((a, b) => compareKeys(a[2], b[2]));
  const open = new Set(S.jobs.map(j => j.id));
  const stale = Object.entries(tr).filter(([id, t]) => open.has(id) && !t.hidden && awaitingReply(t, now)).length;
  briefMemo = { sig, data: { hour, day, fits: scored.length, best: scored.slice(0, 4), blips, stale } };
  return briefMemo.data;
}
// Skill gaps across roles (public/grow.mjs): counts only, worked out on this computer. It states facts and gives no advice.
// "Within your reach": roles that fit you or are a close call by the rules (R-4.6-13).
const withinReach = j => { const r = outcome(j); return r?.o === 'fit' || r?.o === 'close'; };
// It does not hang on the filters, so it is kept while the roles, you and your pipeline are the same.
let growMemo = { sig: '', html: '' };
function growHtml() {
  const sig = `${idOf(S.jobs)}|${idOf(S.meta.person)}|${idOf(HITS)}|${trackSig()}|${JSON.stringify(profile())}`;
  if (growMemo.sig !== sig) growMemo = { sig, html: growHtmlNow() }; return growMemo.html;
}
function growHtmlNow() {
  const g = growPlan(S.jobs, profile(), S.meta.tracking || {}, withinReach); if (g.total < 5 || (!g.learn.length && !g.brush.length)) return '';
  const pct = x => Math.round(x * 100) + '%';
  const from = g.basis === 'pipeline' ? `the ${fmt(g.total)} roles in your pipeline` : `${fmt(g.total)} open roles within your reach`;
  const learn = g.learn.map(x => `<li><b>${esc(x.name)}</b><span>Asked for by ${fmt(x.roles)} of them (${pct(x.share)})${x.onlyGap ? `. It is the only listed skill you do not have in ${fmt(x.onlyGap)}` : x.nearGap ? `. One of at most two you do not have in ${fmt(x.nearGap)}` : ''}${x.companies.length ? `. E.g. ${x.companies.map(esc).join(', ')}` : ''}.</span></li>`).join('');
  const brush = g.brush.map(x => `<li><b>${esc(x.name)}</b><span>In ${fmt(x.roles)} of them. Listed ${esc(x.why || 'on your profile')}; the GitHub and site Lookout scanned do not show it.</span></li>`).join('');
  return `<section class="brief-sec grow" id="grow"><h4>Skills these roles ask for that you don’t list<span class="muted">from ${from}</span><button class="link small" id="growPrompt" title="These counts as a prompt for the AI you use. Lookout sends it nowhere.">AI prompt</button></h4>
    ${learn ? `<ul class="grow-list">${learn}</ul>` : '<p class="fine" style="margin:0">No single skill you don’t list comes up often in these roles.</p>'}
    ${brush ? `<h4 style="margin-top:14px">Listed, but not shown in your scanned work</h4><ul class="grow-list">${brush}</ul>` : g.informed ? '' : '<p class="fine" style="margin:8px 0 0">After <b>Scan my links</b> in Settings, Lookout can also show which skills you list that your GitHub and site do not show.</p>'}
    <p class="fine" style="margin:8px 0 0">Counted on this computer from the roles on file and your profile. These are counts, not advice.</p></section>`;
}
function renderBriefing() {
  const d = $('#detail'); if (S.sel || !d) return;
  if (S.view === 'foryou') { d.innerHTML = `<div class="d-empty"><div>${ic('foryou')}<p>Open a role to see how it lines up with your profile.</p></div></div>`; return; }
  if (!S.meta || !S.jobs.length) { d.innerHTML = '<div class="brief"><div class="brief-load"><span class="spin"></span></div></div>'; return; }
  const b = briefingData(); const p = profile(); const hasSkills = (p.skills || []).length > 0;
  const view = S.meta.filterSets.find(x => x.id === S.activeView); const scope = view ? view.name : activeCount() ? 'your filters' : 'everything Lookout has';
  const src = S.meta.sources || []; const boards = src.find(s => s.id === 'ats')?.boards || 0;
  const state = !S.connected ? 'Offline' : src.some(s => s.running) ? 'Scanning' : 'Live'; S.briefState = state;
  const dots = b.blips.map((id, i) => { const h = hash32(id); const a = (h % 360) * Math.PI / 180, r = 16 + ((h >>> 9) % 34); return `<i class="blip" style="left:${(50 + r * Math.cos(a)).toFixed(1)}%;top:${(50 + r * Math.sin(a)).toFixed(1)}%;animation-delay:${((i * 0.41) % 3.2).toFixed(2)}s"></i>`; }).join('');
  const steps = setupSteps(); const left = steps.filter(s => !s.done); const hideSetup = ls.get('lk2.setupHide', false);
  const headline = b.hour ? `${fmt(b.hour)} new in the last hour` : b.day ? `${fmt(b.day)} posted today` : 'Quiet right now';
  d.innerHTML = `<div class="brief">
    <header class="brief-top">
      <div class="radar ${S.connected ? 'on' : ''}" aria-hidden="true"><span class="sweep"></span><span class="rings"></span>${dots}<span class="core"></span></div>
      <div class="brief-h"><span class="eyebrow"><span class="st-dot ${S.connected ? 'on' : ''}"></span>${state}${boards ? ` · watching ${fmt(boards)} careers pages` : ''}</span>
        <h2>${headline}</h2><p>In ${esc(scope)}. New roles drop in at the top of the list as they are found.</p></div>
    </header>
    <div class="brief-stats">
      <button data-bq="hour"><b>${fmt(b.hour)}</b><span>Last hour</span></button>
      <button data-bq="day"><b>${fmt(b.day)}</b><span>Today</span></button>
      <button data-bq="best" ${S.meta?.person ? '' : 'disabled'}><b>${S.meta?.person ? fmt(b.fits) : '–'}</b><span>Fits this week</span></button>
    </div>
    ${b.best.length ? `<section class="brief-sec"><h4>Fits this week<button class="link small" data-bq="best">See all</button></h4>
      <div class="mini-list">${b.best.map(([j, r]) => `<button class="mini" data-open="${j.id}">${logo(j.company, j.domain)}<span class="mini-main"><b>${esc(j.title)}</b><span>${esc(j.company)} · ${when(j)}</span></span>${skillsShort(r)}</button>`).join('')}</div></section>`
      : !hasSkills ? `<section class="brief-sec"><div class="nudge"><div><b>See which roles fit you</b><span>Import your résumé and every role shows how many of its skills you have.</span></div><button class="btn primary" data-go="resume">Import résumé</button></div></section>` : ''}
    ${hasSkills ? growHtml() : ''}
    ${b.stale ? `<section class="brief-sec"><div class="nudge warn"><div><b>${b.stale} role${b.stale > 1 ? 's' : ''} you applied to or wrote to over a week ago</b><span>No reply is recorded for ${b.stale > 1 ? 'them' : 'it'}. The pipeline asks whether you heard back.</span></div><a class="btn" href="#pipeline">Open pipeline</a></div></section>` : ''}
    ${left.length && !hideSetup ? `<section class="brief-sec"><h4>Finish setting up<span class="muted">${steps.length - left.length} of ${steps.length} done</span><button class="link small" id="setupHide">Hide</button></h4>
      <div class="setup">${steps.map((s, i) => s.done ? '' : `<button class="setup-it" data-step="${i}"><span class="tick"></span><span><b>${esc(s.label)}</b><small>${esc(s.hint)}</small></span></button>`).join('')}</div></section>` : ''}
    <footer class="brief-keys"><span><kbd>J</kbd><kbd>K</kbd>move</span><span><kbd>Enter</kbd>apply</span><span><kbd>S</kbd>save</span><span><kbd>X</kbd>hide</span><span><kbd>F</kbd>filters</span><button class="link small" id="keysOpen"><kbd>?</kbd>all shortcuts</button></footer>
  </div>`;
  hydrateIcons(d);
  $$('[data-bq]', d).forEach(el => el.onclick = () => { const k = el.dataset.bq; if (k === 'hour') setFilters({ age: '1h' }); else if (k === 'day') setFilters({ age: '24h' }); else { S.sort = 'best'; ls.set('lk2.sort', 'best'); renderSort(); renderList(); list.scrollTop = 0; } });
  $$('[data-open]', d).forEach(el => el.onclick = () => select(el.dataset.open));
  $$('[data-step]', d).forEach(el => el.onclick = () => steps[+el.dataset.step].go());
  $('[data-go="resume"]', d)?.addEventListener('click', () => goToSetting('profileForm'));
  $('#setupHide')?.addEventListener('click', () => { ls.set('lk2.setupHide', true); renderBriefing(); });
  $('#keysOpen')?.addEventListener('click', openKeys);
  $('#growPrompt')?.addEventListener('click', openSkillsPrompt);
}
// Other open roles at the same company, built once per job list.
let coIndex = { src: null, map: new Map() };
function rolesAt(company) {
  if (coIndex.src !== S.jobs) { const m = new Map(); for (const j of S.jobs) { const k = normCo(j.company); if (!k) continue; (m.get(k) || m.set(k, []).get(k)).push(j); } coIndex = { src: S.jobs, map: m }; }
  return coIndex.map.get(normCo(company)) || [];
}
// A posting's text, set as headings, paragraphs and bullet lists instead of one grey block.
function formatDesc(text) {
  let html = '', inList = false; const close = () => { if (inList) { html += '</ul>'; inList = false; } };
  for (const raw of String(text).replace(/\r/g, '').split('\n')) {
    const l = raw.trim(); if (!l) { close(); continue; }
    const b = l.match(/^(?:[•·▪◦●‣➢*]|[-–](?=\s)|\d{1,2}[.)](?=\s))\s*(.+)$/);
    if (b) { if (!inList) { html += '<ul>'; inList = true; } html += `<li>${esc(b[1])}</li>`; continue; }
    close();
    const words = l.split(/\s+/).length;
    const heading = l.length <= 64 && words <= 8 && /^[A-Z0-9]/.test(l) && !/[.!?,;]$/.test(l) && (/:$/.test(l) || (l === l.toUpperCase() && /[A-Z]{3}/.test(l)) || /^(about|what |who |why |how |responsibilit|requirement|qualification|benefit|perks|the role|the team|your |our |skills|nice to have|preferred|minimum|basic|compensation|we offer|you will|you’ll|you'll|key |overview|summary|job description|duties|education|experience|must have|bonus)/i.test(l));
    if (heading) html += `<h5>${esc(l.replace(/:$/, ''))}</h5>`;
    else html += `<p>${esc(l)}</p>`;
  }
  close(); return html;
}
const durShort = ms => { const m = Math.round(ms / 6e4); return m < 1 ? 'under a minute' : m < 60 ? `${m} min` : `${Math.round(m / 6) / 10} h`; };
async function select(id, fromClick = false) {
  S.sel = id;
  // a role folded under its company (a link to it, the palette, the keyboard): open its company, and its page of the list
  if (!$(`.row[data-id="${id}"]`, list)) {
    const at = entries.findIndex(e => e.roles.some(j => j.id === id));
    if (at >= 0) { if (entries[at].roles[0].id !== id) coOpen.add(entries[at].key); if (S.view === 'jobs' && at >= S.limit) S.limit = at + 50; renderList(); }
  }
  $$('.row', list).forEach(r => r.classList.toggle('sel', r.dataset.id === id));
  const row = $(`.row[data-id="${id}"]`, list); if (row && !fromClick) row.scrollIntoView({ block: 'nearest' });
  const d = $('#detail'); d.classList.add('open');
  d.innerHTML = '<div class="d-skel"><i></i><i></i><i></i><i></i><i></i><i></i></div>';
  let j; try { j = await api('/api/job/' + encodeURIComponent(id)); } catch (e) { d.innerHTML = `<div class="d-body">${esc(e.message)}</div>`; return; }
  if (S.sel !== id) return;
  renderDetail(j);
  // A role found only on LinkedIn is looked at again as it is opened. Asked for separately (not as part of reading the
  // role), so opening a role never changes anything by itself.
  if (!j.closedAt && j.sources?.length && j.sources.every(s => s.source === 'linkedin')) {
    api('/api/job/' + encodeURIComponent(id) + '/check', { method: 'POST', body: '{}' }).then(c => { if (c?.closedAt && S.sel === id) renderDetail({ ...j, ...c }); }).catch(() => { });
  }
}
const saveBtnHtml = saved => `<span class="bm ${saved ? 'on' : ''}">${ic('bookmark')}</span>${saved ? 'Saved' : 'Save'}`;
// Only facts the posting actually states; no "Not stated" filler.
function factsFor(j) {
  const out = []; const add = (k, v, cls = '') => { if (v) out.push(`<div class="fact"><span>${k}</span><b class="${cls}">${v}</b></div>`); };
  const fr = freshness(j);
  if (fr.kind === 'exact') {
    add('Posted', esc(agoLong(fr.t)), isHot(j) ? 'live' : '');
    // how quickly Lookout caught it, when both times are exact
    const lag = j.firstSeen && !j.backfill ? Date.parse(j.firstSeen) - fr.t : NaN;
    if (lag >= 0 && lag < 90 * 6e4) add('Found', esc(lag < 9e4 ? 'as it was posted' : `${durShort(lag)} after posting`), lag < 20 * 6e4 ? 'live' : '');
  }
  else if (fr.kind === 'date') add('Posted', esc(dayLabel(j.postedAt)));
  else if (fr.kind === 'seen') add('First seen', esc(agoLong(Date.parse(j.firstSeen))));
  add('Experience', j.yearsMin === 0 && !j.yearsMax ? 'None needed' : esc(years(j)));
  add('Pay', esc(payStr(j)) || 'Not stated', payStr(j) ? '' : 'muted'); // stated, or "Not stated" (R-4.1-16)
  if (j.visa && j.visa !== 'Not stated') add('Visa', esc(j.visa), j.visa === 'Sponsors visa' ? 'good' : 'warn');
  // stated or "Not stated", never a guess (R-4.1-14, R-4.1-10, RULES.md D20)
  add('Work mode', WORK_MODES.includes(j.workMode) ? esc(j.workMode) : 'Not stated', WORK_MODES.includes(j.workMode) ? '' : 'muted');
  add('Type', esc(j.type === 'Internship' ? 'Internship' : `${j.type} · ${j.level && j.level !== 'Not stated' ? lv$(j.level) : 'level not stated'}`));
  // the kind of work, "(not sure)" when the rules cannot tell whether it is computing work (R-4.2-11)
  if (j.specialty && (j.specialty !== 'Other' || j.cs === null)) add('Role', `${esc(j.specialty)}${j.cs === null ? ' (not sure)' : ''}`);
  add('Degree', esc((j.degrees || []).join(', ')));
  add('Term', esc((j.terms || []).join(', ')));
  if (j.funding) add('Funding', (j.funding.url ? `<a href="${href(j.funding.url)}" target="_blank" rel="noreferrer">${esc(j.funding.label)}</a>` : esc(j.funding.label)) + (j.funding.at ? ` · ${esc(agoLong(Date.parse(j.funding.at)))}` : ''), 'live');
  if (j.teamSize) add('Team', `${fmt(j.teamSize)} people`);
  return out.join('');
}
const CLOSED_WHY = {
  employer: { title: 'Taken down by the employer', why: 'It is no longer on the company’s own careers site', tag: 'No longer on the company’s own careers site' },
  list: { title: 'Marked closed', why: 'The job list it came from marked it closed', tag: 'Marked closed by the job list it came from' },
  linkedin: { title: 'No longer accepting applications', why: 'LinkedIn says the employer has stopped taking applications', tag: 'No longer accepting applications on LinkedIn' },
};
// The posting's text, and whether Lookout has it (R-4.1-02): read later from the employer's careers board (src/fulltext.mjs),
// waiting to be read, or not available, with the link to read it there
function postingTextSec(j, apply) {
  const on = at => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const read = j.textFetch?.r === 'read';
  const unread = !j.pf?.rd && !read;
  const line = read ? `Posting text read on ${on(j.textFetch.at)}` : '';
  const why = unread ? (j.textWait ? 'Posting text not read yet. Lookout reads it from the employer’s careers board in the background.' : 'Posting text not available.') : '';
  if (!j.description && !why) return '';
  return `<section class="sec"><h4>Full posting${line ? `<span class="muted small">${esc(line)}</span>` : ''}</h4>${why ? `<p class="fine" id="textWhy">${esc(why)} <a class="link" href="${href(apply)}" target="_blank" rel="noreferrer">Open the posting</a></p>` : ''}${j.description ? `<div class="desc">${formatDesc(j.description)}</div>` : ''}</section>`;
}
function renderDetail(j) {
  const d = $('#detail'); const tr = S.meta.tracking[j.id] || {}; const p = profile();
  const mine = new Set((p.skills || []).map(s => s.toLowerCase()));
  const apply = j.applyUrl || j.url; const reqs = j.requirements || [];
  const loc = j.location || (j.country && j.country !== 'Unknown' ? j.country : '');
  d.innerHTML = `
  <div class="d-head">
    <div class="d-top">${logo(j.company, j.domain, 'logo lg')}
      <div class="d-id"><div class="d-co">${j.domain ? `<a href="https://${esc(j.domain)}" target="_blank" rel="noreferrer">${esc(j.company)}</a>` : esc(j.company)}<a class="d-cop" href="${esc(coHref(j.company))}" title="${esc(j.company)}: its reputation, hiring history and open roles">Company page</a></div>${loc ? `<div class="d-loc">${esc(loc)}</div>` : ''}</div>
      <button class="icon-btn" id="dClose" title="Close (Esc)">${ic('x')}</button></div>
    <h2 class="d-title">${esc(j.title)}</h2>
    ${j.middleman ? `<p class="mid">${ic('layers')}<span>Re-posted by <b>${esc(j.company)}</b>${j.middleman.employer ? ` for <b>${esc(j.middleman.employer)}</b>` : ''}. The original listing was not found, so Apply goes through them. <a class="link" href="https://www.google.com/search?q=${encodeURIComponent(`${j.middleman.employer || ''} careers "${j.title.replace(/\s*\(.*?\)\s*/g, ' ').trim()}"`)}" target="_blank" rel="noreferrer">Search for the original</a></span></p>` : ''}
    ${j.reposts?.length ? `<p class="mid ok">${ic('layers')}<span>This is the employer's own listing. Also re-posted by ${j.reposts.map(r => esc(r.company)).join(', ')}; those copies are folded in here.</span></p>` : ''}
    <div class="d-actions">
      <a class="btn ${j.closedAt ? '' : 'primary '}lg" id="dApply" href="${href(apply)}" target="_blank" rel="noreferrer" title="Open the listing (Enter)">Apply ${ic('external')}</a>
      <button class="btn lg" id="dSave" title="Save (S)">${saveBtnHtml(tr.status === 'saved')}</button>
      <span class="btn-pair"><button class="btn lg" id="dDraft" title="Draft an outreach email (E)">${ic('mail')}Email</button><button class="btn lg" id="dPrompt" title="Copy a prompt for your own AI that writes this email. Lookout sends nothing." aria-label="Copy AI prompt">${ic('copy')}</button></span>
      <span class="spacer"></span>
      <button class="icon-btn" id="dHide" title="${tr.hidden ? 'Unhide this role' : 'Hide this role (X)'}">${ic(tr.hidden ? 'eye' : 'eyeoff')}</button>
      <button class="icon-btn" id="dHideCo" title="Block ${esc(j.company)}">${ic('ban')}</button>
    </div>
  </div>
  <div class="d-body">
    ${j.closedAt ? (() => { const c = CLOSED_WHY[j.closedBy] || CLOSED_WHY.employer; const kept = !!(tr.status || tr.hidden);
      return `<div class="closedcard">${ic('x')}<div><b>${c.title}</b><span>${c.why} (noticed ${esc(agoLong(Date.parse(j.closedAt)))}). ${kept ? 'It stays in your pipeline; Apply may no longer work.' : 'It has left your list.'}</span></div></div>`; })() : ''}
    ${j.doubt ? `<div class="doubtcard ${j.doubt.level}">${ic('eyeoff')}<div><b>May not be a real opening</b>${j.doubt.reasons.map(r => `<span>${esc(r)}</span>`).join('')}</div></div>` : ''}
    ${outcomeCard(j)}
    <div class="facts">${factsFor(j)}</div>
    ${j.cs !== false ? (() => { const marked = (profile().notComputing || []).some(x => x.id === j.id);
      // (an unsure role's reason is already the open fact in the card above, so it is not said twice)
      return `<p class="kind-why fine">${esc(marked || (j.cs === null && outcome(j)?.o === 'close') ? '' : j.csWhy || '')} <button class="link small" id="dNotCs" title="${marked ? 'Count it as computing work again' : 'Set this role aside for you; Settings lists every role you mark'}">${marked ? 'Undo' : 'Not computing work'}</button></p>`; })() : ''}
    ${reqs.length ? `<section class="sec"><h4>Requirements</h4><ul class="reqs ${reqs.length > 6 ? 'clamped' : ''}" id="reqs">${reqs.map(r => `<li>${esc(r)}</li>`).join('')}</ul>${reqs.length > 6 ? `<button class="link small" id="reqMore">Show all ${reqs.length}</button>` : ''}</section>` : ''}
    ${j.skills.length ? (() => {
      // every skill it names, the ones on your profile first; a missing one is drawn outlined and says so on hover
      const ft = fit(j, p); const named = ft.have.length + ft.missing.length; const chip = (n, cls, t) => `<span class="sk ${cls}"${t ? ` title="${esc(t)}"` : ''}>${esc(n)}${nice.has(n) ? ' (nice to have)' : ''}</span>`;
      const note = n => (p.skillNotes || {})[skillInfo(n).canonical.toLowerCase()]; const nice = new Set(j.pf?.nice || []);
      // no count where the posting's text was not read (R-4.6-03): the skills found in its title are still listed
      return `<section class="sec"><h4>Skills${p.skills?.length && named && outcome(j)?.skills.state !== 'unknown' ? `<span class="match-pct">You have ${ft.have.length} of ${named}${ft.strong.length ? ` · ${ft.strong.length} shown in your own work` : ''}</span>` : ''}</h4>${named ? `<div class="chipset">${ft.have.map(n => ft.strong.includes(n) ? chip(n, 'hit strong', `Shown in your own work: ${note(n) || 'your own work uses it'}`) : chip(n, 'hit', note(n) || 'On your profile')).join('')}${ft.missing.map(n => chip(n, 'tech miss', 'Not on your profile')).join('')}${(j.skillsMaybe || []).map(n => chip(n, 'gen maybe', 'This word may not mean the skill here.')).join('')}</div>` : ''}</section>`;
    })() : ''}
    <div id="runBox" class="work-box"></div><div id="workBox" class="work-box"></div><div id="picksBox" class="work-box"></div>
    <div id="repBox"></div>
    <section class="sec"><h4>Contact<button class="icon-btn sm" id="cRe" title="Check again">${ic('refresh')}</button></h4><div id="contacts"><span class="spin"></span></div><div id="wfBox">${wellfoundHtml(j, null)}</div></section>
    <section class="sec"><h4>Your progress<span class="muted small" id="stWhen">${tr.status && tr.at ? `${esc(statusLabel(tr.status))} ${esc(agoLong(Date.parse(tr.at)))}` : ''}</span></h4>
      <div class="stepper" id="stepper">${STATUSES.map(([v, l]) => `<button data-st="${v}" class="${v === 'rejected' ? 'end' : ''}"><i></i><span>${l}</span></button>`).join('')}</div>
      <textarea class="note" id="note" rows="2" placeholder="Notes: who you spoke to, what to follow up on">${esc(tr.note || '')}</textarea></section>
    <section class="sec srcsec"><h4>Seen on ${j.sources.length} source${j.sources.length > 1 ? 's' : ''}</h4>
      <p class="apply-note ${linkKind(apply, j.company)}">${{ direct: 'Apply opens the employer’s own listing.', near: 'Apply opens a listing one click from the employer.', site: 'Apply opens the link the source gave.', copy: 'Apply opens a job board’s copy. The employer’s own listing was not found.' }[linkKind(apply, j.company)]}</p>
      <div class="srcs">${j.sources.map(s => `<a href="${href(s.url)}" target="_blank" rel="noreferrer"><b>${esc(srcName(s.source))}</b><span>${s.postedAt ? `posted ${agoLong(Date.parse(s.postedAt))}` : `seen ${agoLong(Date.parse(s.seenAt))}`}</span></a>`).join('')}${(j.urls || []).filter(u => !j.sources.some(s => s.url === u)).slice(0, 4).map(u => `<a href="${href(u)}" target="_blank" rel="noreferrer"><b>${esc(hostOf(u))}</b><span>${{ direct: 'employer', near: 'one click away', site: 'link', copy: 'board copy' }[linkKind(u, j.company)]}${u === apply ? ' · Apply' : ''}</span></a>`).join('')}</div></section>
    ${(() => { const more = rolesAt(j.company).filter(x => x.id !== j.id).sort((a, b) => effectiveTime(b) - effectiveTime(a)); if (!more.length) return '';
      return `<section class="sec"><h4>More at ${esc(j.company)}<span class="muted small">${more.length} other role${more.length > 1 ? 's' : ''}</span></h4><div class="mini-list">${more.slice(0, 4).map(x => { const r = outcome(x); return `<button class="mini" data-open="${x.id}"><span class="mini-main"><b>${esc(x.title)}</b><span>${esc(locShort(x) || x.type || '')} · ${when(x)}</span></span>${r ? outcomeTagHtml(r) : ''}</button>`; }).join('')}</div>${more.length > 4 ? `<button class="link small" id="moreCo">See all ${more.length}</button>` : ''}</section>`; })()}
    ${postingTextSec(j, apply)}
  </div>`;
  paintStatus(tr.status);
  $('#dApply').onclick = () => { S.askApplied = { id: j.id, title: j.title, at: Date.now() }; };
  hydrateIcons(d);
  $$('[data-open]', d).forEach(el => el.onclick = () => { const id = el.dataset.open; if (!current.some(x => x.id === id)) $$('.row.sel', list).forEach(r => r.classList.remove('sel')); select(id); });
  $('#moreCo')?.addEventListener('click', () => { const prev = { filters: S.filters, view: S.activeView }; S.activeView = null; setFilters({ ...EMPTY_FILTERS, q: `"${j.company.toLowerCase()}"` }); $('#q').value = S.filters.q; toast(`Roles at ${j.company}`, { action: ['Back to my filters', () => { S.activeView = prev.view; setFilters(prev.filters); $('#q').value = S.filters.q || ''; }] }); });
  $('#dClose').onclick = () => { S.sel = null; $$('.row.sel', list).forEach(r => r.classList.remove('sel')); detailEmpty(); };
  $('#reqMore')?.addEventListener('click', e => { const c = $('#reqs').classList.toggle('clamped'); e.target.textContent = c ? `Show all ${reqs.length}` : 'Show fewer'; });
  $('#dSave').onclick = () => track(j.id, S.meta.tracking[j.id]?.status === 'saved' ? '' : 'saved');
  $('#dHide').onclick = () => tr.hidden ? setHidden(j.id, false).then(() => { toast('Role restored'); renderList(); select(j.id); }) : hideJob(j.id);
  $('#dHideCo').onclick = () => blockCompany(j.company);
  $('#dNotCs')?.addEventListener('click', () => markNotComputing(j.id, !(profile().notComputing || []).some(x => x.id === j.id)));
  $$('[data-st]', d).forEach(b => b.onclick = () => track(j.id, b.classList.contains('on') ? '' : b.dataset.st));
  $('#note').onchange = e => track(j.id, S.meta.tracking[j.id]?.status || '', e.target.value, true);
  let contacts = null;
  $('#dDraft').onclick = () => draft(j, contacts);
  $('#dPrompt').onclick = () => copyPrompt(j, contacts);
  $('#cRe').onclick = () => { $('#contacts').innerHTML = '<span class="spin"></span>'; loadContacts(j, true).then(c => contacts = c); };
  loadContacts(j).then(c => contacts = c);
  loadWork(j); // what the person's agent prepared for this role (Agent connector, below)
  loadRep(j); // the company's reputation (A company's page, below)
  wireWellfound(j, null); // usable before the contacts have loaded
  S.detailJob = j;
}
async function loadContacts(j, refresh = false) {
  try {
    const c = await api(`/api/contacts/${encodeURIComponent(j.id)}${refresh ? '?refresh=1' : ''}`);
    if (S.sel !== j.id) return c;
    const copyBtn = e => `<button class="icon-btn sm" data-copy="${esc(e)}" title="Copy">${ic('copy')}</button>`;
    const out = [];
    for (const e of c.emails) out.push(`<div class="contact"><div class="c-main"><div class="em">${esc(e.email)}</div><div class="via">${esc(e.role)} · <a href="${href(e.url)}" target="_blank" rel="noreferrer">${esc(e.source)}</a></div></div>${e.confidence === 'published' ? '' : '<span class="tag">Other domain</span>'}${copyBtn(e.email)}</div>`);
    // Each founder says where the name was read. A name picked out of one line of page text can be a misreading,
    // so it carries a yellow mark and is never used to greet anyone or to guess an address.
    const srcOf = f => (f.sources || []).map(s => `<a href="${href(s.url)}" target="_blank" rel="noreferrer">${esc(s.label)}</a>`).join('');
    if (c.founders?.length) out.push('<div class="sub-h">Founders</div>' + c.founders.map(f => `<div class="person${f.caution ? ' unsure' : ''}">${logo(f.name, '')}<div><div>${esc(f.name)} <small>${esc(f.role || '')}</small>${f.caution ? `<span class="tag warn caution" title="Read from one line of text on the company's site. It could be a misreading, so check the page before you use this name. Lookout does not use it in drafts.">${ic('alert')}Check this</span>` : ''}</div><div>${f.sources?.length ? `<span class="p-src">Read from </span>${srcOf(f)}` : '<span class="p-src">Source not recorded</span>'}${f.linkedin ? `<a href="${href(f.linkedin)}" target="_blank" rel="noreferrer">LinkedIn</a>` : ''}${f.x ? `<a href="${href(f.x)}" target="_blank" rel="noreferrer">X</a>` : ''}</div></div></div>`).join(''));
    for (const g of c.guesses || []) out.push(`<div class="contact guess"><div class="c-main"><div class="em">${esc(g.email)}</div><div class="via">${esc(g.name)}${g.alt?.length ? ` · or ${g.alt.map(esc).join(', ')}` : ''}</div></div><span class="tag warn" title="A common address pattern, not verified">Guess</span>${copyBtn(g.email)}</div>`);
    const soc = Object.entries(c.socials || {}).filter(([k]) => k !== 'wellfound').map(([k, u]) => `<a class="link" href="${href(u)}" target="_blank" rel="noreferrer">${esc({ linkedin: 'LinkedIn', x: 'X', github: 'GitHub', instagram: 'Instagram' }[k] || k)}</a>`).join(' · ');
    const shut = c.closed ? `<p class="fine">${esc(c.closed)} You can switch it on in <button type="button" class="link" id="cSwitch">Settings, Experimental sources</button>, or open its site yourself.</p>` : ''; // Amazon's and Apple's own sites
    $('#contacts').innerHTML = (out.join('') + shut || '<p class="muted" style="margin:0">No published email found.</p>') + (soc ? `<p class="fine">${soc}</p>` : '');
    $('#wfBox').innerHTML = wellfoundHtml(j, c); // the company's own Wellfound page, once its site has been read
    wireWellfound(j, c);
    hydrateIcons($('#contacts'));
    if (c.closed) $('#cSwitch').onclick = () => goToSetting('srcCard');
    $$('[data-copy]', $('#contacts')).forEach(b => b.onclick = () => { navigator.clipboard?.writeText(b.dataset.copy); toast(`Copied ${b.dataset.copy}`, { ms: 2500 }); });
    return c;
  } catch (e) { if (S.sel === j.id) $('#contacts').innerHTML = `<span class="muted small">Couldn’t check: ${esc(e.message)}</span>`; return null; }
}
// Wellfound: Lookout never visits it (its terms forbid automated access); it hands over the company's page
// when a link to it was found, or a web search for it, and a short note to paste into the application.
function wireWellfound(j, c) { $('#wfCopy')?.addEventListener('click', () => { navigator.clipboard?.writeText(wellfoundNote(j, c)); toast('Note copied. Paste it into Wellfound’s application note.', { ms: 4000 }); }); }
function wellfoundHtml(j, c) {
  const page = c?.socials?.wellfound;
  const search = `https://duckduckgo.com/?q=${encodeURIComponent(`site:wellfound.com/company "${j.company}"`)}`;
  const founders = (c?.founders || []).filter(f => !f.caution).map(f => f.name).filter(Boolean).slice(0, 3);
  return `<div class="wf"><div class="wf-h">${ic('mail')}<b>Wellfound</b>${page ? '<span class="tag ok">Page found</span>' : ''}</div>
    <p>${page ? `${esc(j.company)} is on Wellfound.` : `Startups often hire through Wellfound, where the founders read applications themselves.`} Apply there with a short note; at a startup this size it usually reaches ${founders.length ? esc(founders.join(' or ')) : 'a founder or the hiring lead'}.${founders.length ? '' : ' Once they reply, you can message them directly.'}</p>
    <div class="wf-acts"><a class="btn sm" href="${href(page || search)}" target="_blank" rel="noreferrer">${page ? `Open ${esc(j.company)} on Wellfound` : 'Look for it on Wellfound'} ${ic('external')}</a><button type="button" class="btn sm ghost" id="wfCopy">${ic('copy')}Copy a note</button></div></div>`;
}
function wellfoundNote(j, c) {
  const p = profile(); const overlap = fit(j, p).have.slice(0, 3); const first = recipient(c)?.name?.split(' ')[0];
  return [`Hi${first ? ` ${first}` : ''}, I'm ${p.name || '[your name]'}${p.headline ? `, ${p.headline}` : ''}.`,
    `I'd love to work on ${j.title} at ${j.company}.`,
    p.pitch || '', overlap.length ? `I've built with ${overlap.join(', ')}, which this role asks for.` : '',
    p.link ? `My work: ${p.link}` : '', 'Happy to talk whenever suits you.'].filter(Boolean).join(' ');
}
function draft(j, c) {
  const p = profile();
  const to = c?.emails?.[0]?.email || j.emails?.[0] || c?.guesses?.[0]?.email || '';
  const first = recipient(c)?.name?.split(' ')[0]; // never a name marked "Check this"
  const mine = new Set((p.skills || []).map(s => s.toLowerCase()));
  const overlap = fit(j, p).have.slice(0, 4);
  const subject = `${j.title}${p.name ? ` · ${p.name}` : ''}`;
  const body = [`Hi ${first || `${j.company} team`},`, '',
    `I saw ${j.company} is hiring for ${j.title}${j.funding?.at ? ` (and congrats on the ${j.funding.label})` : ''}. I’d love to be considered.`, '',
    p.pitch || '[Two lines about you: what you built and what you’re great at]', '',
    overlap.length ? `I’ve worked hands-on with ${overlap.join(', ')}, which maps directly to the role.` : '[One line tying you to a requirement in the post]',
    p.link ? `\nWork: ${p.link}` : '', '', 'Open to a 15-minute chat this week?', '', 'Thanks,', p.name || '[Your name]'].join('\n').replace(/\n{3,}/g, '\n\n');
  navigator.clipboard?.writeText(`To: ${to}\nSubject: ${subject}\n\n${body}`).catch(() => { });
  location.href = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  const tracked = S.meta.tracking[j.id]?.status;
  toast(to ? `Draft for ${to} opened and copied` : 'Draft opened and copied. Add a recipient.', tracked ? {} : { action: ['Mark contacted', () => track(j.id, 'contacted')], ms: 9000 });
}
// A prompt for the person's own AI (public/outreach.mjs). Lookout contacts no AI service: the prompt is shown in
// full so it can be read first, and it leaves this computer only when the person pastes it somewhere themselves.
function promptFor(j, c, followUp = false) {
  const t = S.meta.tracking[j.id]; const since = t?.at ? Math.max(0, Math.round((Date.now() - Date.parse(t.at)) / 864e5)) : null;
  return outreachPrompt({ job: j, profile: profile(), contacts: c, have: fit(j, profile()).have, followUp, daysSince: since });
}
// The small copy button beside Email: one click puts the prompt on the clipboard. "View it" shows what was copied;
// if the browser will not let the page copy, the prompt opens instead so it can be copied by hand.
async function copyPrompt(j, c) {
  const text = promptFor(j, c); let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch { }
  if (!ok) { const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;left:0;top:0;opacity:0;pointer-events:none'; document.body.append(ta); ta.select(); try { ok = document.execCommand('copy'); } catch { } ta.remove(); }
  if (ok) toast('AI prompt copied. Paste it into the AI you use.', { action: ['View it', () => openPrompt(j, c)], ms: 9000 });
  else openPrompt(j, c);
}
function openPrompt(j, c, followUp = false) {
  const text = promptFor(j, c, followUp);
  showPrompt(followUp ? `Follow-up prompt · ${j.company}` : `Prompt for your AI · ${j.company}`, text,
    'Lookout wrote this from the role and your profile, by fixed rules. It sends it nowhere. Read it, copy it, and paste it into the AI you use. Lookout cannot check what that AI writes back, so read the email before you send it.');
}
function showPrompt(title, text, note) {
  $('#promptTitle').textContent = title; $('#promptNote').textContent = note;
  $('#promptText').value = text; $('#promptMsg').textContent = `${text.split(/\s+/).length} words`;
  $('#promptDlg').showModal(); $('#promptText').scrollTop = 0;
}
// The skill counts on the briefing, as a prompt (public/grow.mjs). What the AI answers is its view, not Lookout's.
function openSkillsPrompt() {
  const text = skillsPrompt(growPlan(S.jobs, profile(), S.meta.tracking || {}, withinReach), profile()); if (!text) return;
  showPrompt('Prompt for your AI · skills', text,
    'Lookout wrote this from the counts on this screen and the skills you list, by fixed rules. It sends it nowhere. Read it, copy it, and paste it into the AI you use. What that AI answers is its own view, not Lookout’s, and Lookout cannot check it.');
}
$('#promptCopy').onclick = async () => {
  const el = $('#promptText'); let ok = false;
  try { await navigator.clipboard.writeText(el.value); ok = true; } catch { el.select(); try { ok = document.execCommand('copy'); } catch { } }
  $('#promptMsg').textContent = ok ? 'Copied. Paste it into the AI you use.' : 'Could not copy. Select the text and press Ctrl C.';
};
$('#promptClose').onclick = () => $('#promptDlg').close();
// "Any reply?" on a role that has waited a week: yes records it, not yet asks again in a week.
async function answerReply(id, reply) {
  const t = S.meta.tracking[id]; if (!t) return;
  const r = await api('/api/track', { method: 'POST', body: JSON.stringify({ id, status: t.status, reply }) });
  if (r) S.meta.tracking[id] = r;
  briefMemo.sig = ''; if (S.view === 'pipeline') renderPipeline();
  const j = S.jobs.find(x => x.id === id); if (!j) return;
  if (reply === 'yes') toast(`Reply recorded for ${j.title.slice(0, 50)}`, { action: ['Move to Interviewing', () => track(id, 'interview')], ms: 9000 });
  else if (reply === 'no') toast('Noted. Lookout asks again in a week.', { action: ['Follow-up prompt', async () => openPrompt(j, await api(`/api/contacts/${encodeURIComponent(id)}`).catch(() => null), true)], ms: 9000 });
}
async function setHidden(id, hidden) {
  const r = await api('/api/track', { method: 'POST', body: JSON.stringify({ id, hidden }) });
  if (r) S.meta.tracking[id] = r; else delete S.meta.tracking[id];
}
async function track(id, status, note, quiet) {
  const prev = S.meta.tracking[id] ? { ...S.meta.tracking[id] } : null;
  const r = await api('/api/track', { method: 'POST', body: JSON.stringify({ id, status, ...(note !== undefined ? { note } : {}) }) });
  if (r) S.meta.tracking[id] = r; else delete S.meta.tracking[id];
  const j = S.jobs.find(x => x.id === id);
  const row = $(`.row[data-id="${id}"]`, list); if (row && j) row.outerHTML = rowHtml(j);
  hydrateIcons(list);
  if (S.sel === id && S.detailJob) { paintStatus(status); const w = $('#stWhen'); if (w) w.textContent = status ? `${statusLabel(status)} just now` : ''; const sb = $('#dSave'); if (sb) sb.innerHTML = saveBtnHtml(status === 'saved'); }
  briefMemo.sig = '';
  renderNav(); if (S.view === 'pipeline') renderPipeline();
  if (!quiet && status && status !== 'hidden') toast(`${statusLabel(status)}: ${j?.title || ''}`, { undo: () => track(id, prev?.status || '', prev?.note, true) });
}
// The progress stepper: steps before the current one read as done.
function paintStatus(status) {
  const order = ['saved', 'applied', 'contacted', 'interview']; const i = order.indexOf(status);
  $$('#stepper [data-st]').forEach(b => { const k = order.indexOf(b.dataset.st); b.classList.toggle('on', b.dataset.st === status); b.classList.toggle('done', i >= 0 && k >= 0 && k < i); });
}
// The role's outcome for the open profile, at the top of the role window (R-4.5-01, R-4.6-01, R-4.6-11): Fits, Close
// call with its open fact, or Set aside with its first reason and the others as "Also"; then the skills sentence, the
// kind of work when it is one of yours, and any caution ("Place not stated"). It says how the posting lines up with the
// profile, never anything about being hired.
function outcomeCard(j) {
  const r = outcome(j); if (!r || r.o === 'closed') return '';
  const t = outcomeTag(r); const cls = r.o === 'fit' ? 'hi' : r.o === 'close' ? 'mid' : 'low';
  const lines = r.o === 'aside' ? [`<span class="mc-warn">${esc(r.why)}</span>`, ...(r.also || []).map(a => `<span>Also: ${esc(a)}</span>`)]
    : r.o === 'close' ? r.open.map(x => `<span class="mc-warn">${esc(x.line)}</span>`) : [];
  const kind = r.mine ? `<span class="mc-kind">${esc(j.specialty)}: one of your kinds of work.</span>` : '';
  const unpaid = r.unpaid ? '<span class="mc-warn">It says it is unpaid.</span>' : '';
  // your keywords and rules: every reason in words, your labels, and what Lookout's own rules said before them
  const yours = (r.lines || []).filter(l => l !== r.why).map(l => `<span class="mc-kind">${esc(l)}</span>`);
  if (r.base) yours.push(`<span class="mc-miss">Lookout's own rules said: ${esc(OUT_WORD[r.base.o] || r.base.o)}${r.base.why ? `. ${esc(r.base.why)}` : '.'}</span>`);
  if (r.labels) yours.unshift(`<span>${labelChips(r)}</span>`);
  return `<div class="matchcard ${cls}"><div class="mc-main"><b>${esc(t.text)}</b>${lines.join('')}${yours.join('')}<span>${esc(r.skills.line)}${r.skills.strong?.length && (r.skills.state === 'known' || r.skills.state === 'few') ? ` ${r.skills.strong.length} of them shown in your own work.` : ''}</span>${kind}${unpaid}${r.cautions.map(c => `<span class="mc-miss">${esc(c)}</span>`).join('')}<span class="mc-miss">This says how the posting lines up with your profile. It says nothing about whether you will be hired.</span></div></div>`;
}
// Hide from the list's hover button: stays where you are instead of opening the next role.
function quickHide(id) {
  const idx = current.findIndex(j => j.id === id); const wasOpen = S.sel === id;
  setHidden(id, true).then(() => { const top = list.scrollTop; if (wasOpen) selectNextAfter(idx); else renderList(); list.scrollTop = top; toast('Role hidden', { undo: () => setHidden(id, false).then(() => renderList()) }); });
}
// Coming back from the employer's page: one click to record that you applied.
window.addEventListener('focus', () => {
  const a = S.askApplied; if (!a || Date.now() - a.at < 5000) return; S.askApplied = null;
  if (['applied', 'contacted', 'interview', 'rejected'].includes(S.meta?.tracking?.[a.id]?.status)) return;
  toast(`Did you apply to ${a.title.slice(0, 60)}?`, { action: ['Mark applied', () => track(a.id, 'applied')], ms: 14000 });
});
function selectNextAfter(idx) {
  renderList(); let next = current[Math.min(idx, current.length - 1)];
  const en = next && entries.find(e => e.roles.includes(next)); if (en && !coOpen.has(en.key)) next = en.roles[0]; // a folded role: its company's first, rather than opening the company
  if (next) select(next.id); else { S.sel = null; detailEmpty(); }
}
// "Not computing work" (R-4.2-14, D10): sets the role aside for this profile; Settings lists every one, each with Undo
async function markNotComputing(id, on = true) {
  const r = await api('/api/notcs', { method: 'POST', body: JSON.stringify({ id, on }) });
  S.meta.settings.profile = r.profile; S.meta.person = r.person || S.meta.person;
  const j = S.jobs.find(x => x.id === id) || S.detailJob;
  if (S.view === 'settings') renderSettings();
  renderList(); if (S.sel === id && j) renderDetail(j); countForYou?.();
  toast(on ? 'Marked not computing work. It is set aside for you.' : 'Counted as computing work again.', on ? { undo: () => markNotComputing(id, false) } : {});
}
function hideJob(id) {
  const idx = current.findIndex(j => j.id === id);
  setHidden(id, true).then(() => { selectNextAfter(idx); toast('Role hidden', { undo: () => setHidden(id, false).then(() => renderList()) }); });
}
async function blockCompany(name) {
  const idx = current.findIndex(j => j.id === S.sel);
  const r = await api('/api/block', { method: 'POST', body: JSON.stringify({ company: name, block: true }) });
  S.meta.blockedCompanies = r.blockedCompanies; selectNextAfter(idx); renderQuick(); renderViews();
  toast(`Blocked ${name}. Manage in Settings.`, { undo: async () => { const u = await api('/api/block', { method: 'POST', body: JSON.stringify({ company: name, block: false }) }); S.meta.blockedCompanies = u.blockedCompanies; refreshJobs(); } });
}

// ───────────────────────────────────────────── filter sheet
function openSheet() { $('#sheet').classList.add('open'); $('#sheetBg').classList.remove('hidden'); renderSheet(); }
function closeSheet() { $('#sheet').classList.remove('open'); $('#sheetBg').classList.add('hidden'); }
$('#openFilters').onclick = openSheet; $('#closeSheet').onclick = closeSheet; $('#sheetBg').onclick = closeSheet; $('#sheetDone').onclick = closeSheet;
$('#resetFilters').onclick = () => { S.activeView = null; setFilters({ ...EMPTY_FILTERS }); };
$('#sheetSave').onclick = () => openSaveView();

// Every option cycles: click once to include it, again to exclude it, once more to clear it.
const triOf = (key, v) => S.filters[key]?.includes(v) ? 'inc' : S.filters[NOT_KEY[key]]?.includes(v) ? 'exc' : '';
const opt = (key, value, label, n) => { const st = triOf(key, value); return `<div class="opt ${st} ${n === 0 && !st ? 'zero' : ''}" data-k="${key}" data-v="${esc(value)}" role="checkbox" tabindex="0" aria-checked="${st === 'inc' ? 'true' : st === 'exc' ? 'mixed' : 'false'}" title="${st === 'inc' ? 'Included. Click to exclude' : st === 'exc' ? 'Excluded. Click to clear' : 'Click to include'}"><span class="box">${st === 'exc' ? '–' : ''}</span><span class="lbl">${esc(label ?? value)}</span>${n !== undefined ? `<span class="n">${fmt(n)}</span>` : ''}</div>`; };
const triNames = (key, map = x => x) => [...S.filters[key].map(map), ...S.filters[NOT_KEY[key]].map(v => `not ${map(v)}`)].join(', ');
const triSum = key => { const i = S.filters[key].length, x = S.filters[NOT_KEY[key]].length; return [i && `${i} in`, x && `${x} out`].filter(Boolean).join(', '); };
const sec = (id, title, sum, body) => `<details class="fs" data-sec="${id}" ${S.openSecs.has(id) ? 'open' : ''}><summary>${title}${sum ? `<span class="sum">${esc(sum)}</span>` : ''}</summary><div class="fs-body">${body}</div></details>`;
function renderSheet() {
  const f = S.filters; const open = id => S.openSecs.has(id);
  const scroll = $('#sheetBody').scrollTop;
  // The inner lists (skills, countries, roles) scroll on their own; remember where each one was.
  const listScroll = Object.fromEntries($$('[data-list]', $('#sheetBody')).map(l => [l.dataset.list, l.scrollTop]));
  // Preserve typing state across re-renders: search boxes, focus and caret.
  const searches = Object.fromEntries($$('[data-search]', $('#sheetBody')).map(i => [i.dataset.search, i.value]));
  const ae = document.activeElement; const focusKey = ae && $('#sheetBody').contains(ae) ? (ae.dataset.search ? `[data-search="${ae.dataset.search}"]` : ae.id ? `#${ae.id}` : null) : null;
  const caret = focusKey && 'selectionStart' in ae ? [ae.selectionStart, ae.selectionEnd] : null;
  $('#sheetCount').textContent = '';
  const parts = ['<p class="tri-help sheet-help">Click an option to include it, again to exclude it, once more to clear it.</p>'];
  // posted
  parts.push(sec('age', 'Posted', f.age !== 'all' ? AGE_LABEL[f.age] : '', `<div class="seg full" data-seg="age">${Object.keys(AGE_MS).map(a => `<button data-v="${a}" class="${f.age === a ? 'on' : ''}">${a === 'all' ? 'Any' : a}</button>`).join('')}</div>`));
  // field (tri-state)
  { const counts = open('field') ? countsFor('fields', j => j.field, ['fields', 'excludeFields']) : new Map();
    parts.push(sec('field', 'Field', [f.fields.length && `${f.fields.length} in`, f.excludeFields.length && `${f.excludeFields.length} out`].filter(Boolean).join(', '),
      Object.keys(FIELDS).map(fl => { const st = f.fields.includes(fl) ? 'inc' : f.excludeFields.includes(fl) ? 'exc' : ''; return `<div class="tri ${st}" data-field="${esc(fl)}" role="checkbox" tabindex="0" aria-checked="${st === 'inc' ? 'true' : st === 'exc' ? 'mixed' : 'false'}" aria-label="${esc(fl$(fl))}${st === 'exc' ? ' (excluded)' : ''}"><span class="st">${st === 'inc' ? '✓' : st === 'exc' ? '–' : ''}</span><span class="lbl">${esc(fl$(fl))}</span><span class="n">${fmt(counts.get(fl) || 0)}</span></div>`; }).join(''))); }
  // specialty
  { const counts = open('spec') ? countsFor('specialties', j => j.specialty) : new Map();
    const fieldsShown = f.fields.length ? f.fields : Object.keys(FIELDS).filter(x => !f.excludeFields.includes(x));
    parts.push(sec('spec', 'Role', triSum('specialties'), `<input class="fs-search" data-search="spec" placeholder="Filter roles…"><div class="scroll-opts" data-list="spec">${fieldsShown.map(fl => `<div class="sub-group">${esc(fl)}</div>` + FIELDS[fl].map(s => opt('specialties', s, s, counts.get(s) || 0, f.specialties.includes(s))).join('')).join('')}</div>`)); }
  // experience
  { const lo = f.expMin ?? 0, hi = f.expMax ?? 10; const stc = open('exp') ? countsFor('stages', stagesOf) : new Map();
    parts.push(sec('exp', 'Experience', [triNames('stages', st$), (f.expMin !== null || f.expMax !== null) ? `${lo}–${hi === 10 ? '10+' : hi} yrs` : ''].filter(Boolean).join(' · '), `<p class="tri-help">Pick any: a role shows up if it matches one of them, unless it matches one you excluded.</p><div class="opts" style="grid-template-columns:1fr 1fr;gap:1px 10px">${STAGES.map(t => opt('stages', t, st$(t), stc.get(t) || 0, f.stages.includes(t))).join('')}</div><label class="mini-check"><input type="checkbox" data-bool="stageUnknown" ${f.stageUnknown ? 'checked' : ''}>Include roles that don’t say their level</label><div class="sub-group" style="padding:14px 0 6px 8px">Years asked for</div><div class="presets"><button data-exp="0,1">New grad</button><button data-exp="0,2">0–2</button><button data-exp="2,5">2–5</button><button data-exp="5,10">5+</button><button data-exp="">Any</button></div>
      <div class="range"><div class="range-vals"><span>Asks for <b id="expLo">${lo}</b> to <b id="expHi">${hi === 10 ? '10+' : hi}</b> years</span></div>
      <div class="dual"><div class="track"></div><div class="fill" id="expFill"></div><input type="range" min="0" max="10" step="1" value="${lo}" id="expMinR"><input type="range" min="0" max="10" step="1" value="${hi}" id="expMaxR"></div>
      <div class="ticks"><span>0</span><span>2</span><span>4</span><span>6</span><span>8</span><span>10+</span></div></div>
      <label class="mini-check"><input type="checkbox" id="expUnknown" ${f.expUnknown ? 'checked' : ''}>Include roles that don’t say</label>`)); }
  // visa
  { const c = open('visa') ? countsFor('visa', j => j.visa || 'Not stated') : new Map();
    parts.push(sec('visa', 'Visa', triNames('visa'), `<div class="presets"><button data-visa="need" title="Keeps roles that sponsor or don’t say. Drops no-sponsorship and citizens-only roles.">I need sponsorship</button><button data-visa="sponsor">Confirmed sponsors</button><button data-visa="">Any</button></div><div class="opts">${VISA.map(v => opt('visa', v, v, c.get(v) || 0, f.visa.includes(v))).join('')}</div>`)); }
  // work mode
  { const c = open('mode') ? countsFor('workModes', j => WORK_MODES.includes(j.workMode) ? j.workMode : 'Not stated') : new Map();
    parts.push(sec('mode', 'Work mode', [triNames('workModes'), !f.modeUnknown && 'stated only'].filter(Boolean).join(', '), `<div class="opts">${WORK_MODES.map(v => opt('workModes', v, v, c.get(v) || 0, f.workModes.includes(v))).join('')}</div><label class="mini-check"><input type="checkbox" data-bool="modeUnknown" ${f.modeUnknown ? 'checked' : ''}>Include roles that don’t say${open('mode') ? ` <span class="muted">(${fmt(c.get('Not stated') || 0)})</span>` : ''}</label>`)); }
  // location
  { const c = open('loc') ? countsFor('countries', j => placeOptions(j, [...f.countries, ...f.notCountries])) : new Map();
    // the countries by how many roles they have, then the roles whose place names no country
    const last = v => (v === 'Unknown' ? 2 : / country not named$/.test(v) ? 1 : 0), list = [...c].sort((a, b) => last(a[0]) - last(b[0]) || b[1] - a[1]); for (const x of [...f.countries, ...f.notCountries]) if (!c.has(x)) list.push([x, 0]);
    parts.push(sec('loc', 'Location', [triNames('countries', x => x === 'Unknown' ? 'not stated' : x), !f.placeUnknown && 'stated only'].filter(Boolean).join(', '), `<input class="fs-search" data-search="loc" placeholder="Filter countries…"><div class="scroll-opts opts" data-list="loc">${list.map(([v, n]) => opt('countries', v, v === 'Unknown' ? 'Location not stated' : v, n, f.countries.includes(v))).join('')}</div><label class="mini-check"><input type="checkbox" data-bool="placeUnknown" ${f.placeUnknown ? 'checked' : ''}>Include roles that don’t say where they are</label>`)); }
  // pay
  { const v = f.payMin ?? 0;
    parts.push(sec('pay', 'Pay', f.payMin !== null ? `≥ $${f.payMin}k` : '', `<div class="range"><div class="range-vals"><span>At least <b id="payV">${v ? `$${v}k` : 'any'}</b> a year</span></div>
      <div class="dual"><div class="track"></div><div class="fill" id="payFill" style="left:0;width:${v / 3}%"></div><input type="range" min="0" max="300" step="10" value="${v}" id="payR"></div><div class="ticks"><span>$0</span><span>$100k</span><span>$200k</span><span>$300k</span></div></div>
      <label class="mini-check"><input type="checkbox" id="payUnknown" ${f.payUnknown ? 'checked' : ''}>Include unlisted pay</label>`)); }
  // degree + term
  { const dc = open('deg') ? countsFor('degrees', j => j.degrees || []) : new Map(); const tc = open('deg') ? countsFor('terms', j => j.terms || []) : new Map();
    const SEASON_END = { Winter: 2, Spring: 5, Summer: 8, Fall: 11 }; const notPast = t => { const [se, y] = t.split(' '); return new Date(+y, SEASON_END[se] || 11, 28) >= new Date() || f.terms.includes(t); };
    const termKey = t => { const [se, y] = t.split(' '); return +y * 12 + (SEASON_END[se] || 11); };
    const terms = [...tc].filter(([t]) => notPast(t)).sort((a, b) => termKey(a[0]) - termKey(b[0])).slice(0, 12);
    parts.push(sec('deg', 'Degree & term', [triNames('degrees'), triNames('terms')].filter(Boolean).join(', '), `<div class="sub-group" style="padding:0 0 4px 8px">Accepts</div><div class="opts">${DEGREES.map(v => opt('degrees', v, v, dc.get(v) || 0, f.degrees.includes(v))).join('')}</div>${terms.length ? `<div class="sub-group" style="padding:10px 0 4px 8px">Internship term</div><div class="opts">${terms.map(([v, n]) => opt('terms', v, v, n, f.terms.includes(v))).join('')}</div>` : ''}`)); }
  // company
  { const sc = open('co') ? countsFor('fundStages', j => j.fundStage) : new Map();
    parts.push(sec('co', 'Company', [f.fundedOnly && 'funded', triNames('fundStages'), f.excludeCompanies.length && `${f.excludeCompanies.length} hidden`].filter(Boolean).join(', '), `<label class="mini-check" style="margin:0 0 8px"><input type="checkbox" data-bool="fundedOnly" ${f.fundedOnly ? 'checked' : ''}>Recently funded only</label><div class="opts">${FUND_STAGES.map(v => opt('fundStages', v, v, sc.get(v) || 0, f.fundStages.includes(v))).join('')}</div>
      ${f.excludeCompanies.length ? `<div class="sub-group" style="padding:10px 0 4px 6px">Hidden companies</div><div class="tokens" style="margin:0">${f.excludeCompanies.map(c => `<span class="chip"><span class="v">${esc(c)}</span><button data-unhide="${esc(c)}">${ic('x')}</button></span>`).join('')}</div>` : ''}`)); }
  // skills
  { const c = open('skills') ? countsFor('skills', j => j.skills.map(skillN)) : new Map();
    const list = [...c].sort((a, b) => b[1] - a[1]).slice(0, 300); for (const x of [...f.skills, ...f.notSkills]) if (!c.has(x)) list.unshift([x, 0]);
    // Technical skills first, grouped; general words ("Sales", "Operations") sit at the bottom, quieter.
    const all = [...c].sort((a, b) => b[1] - a[1]); for (const x of [...f.skills, ...f.notSkills]) if (!c.has(x)) all.unshift([x, 0]);
    const groups = new Map(SKILL_GROUPS.map(g => [g, []]));
    for (const [v, n] of all) { const gi = skillInfo(v).group; const g = groups.get(gi) || groups.get('Tools & practices'); if (g.length < (gi === 'General' ? 30 : 60) || f.skills.includes(v) || f.notSkills.includes(v)) g.push([v, n]); }
    const mineN = (profile().skills || []).length;
    parts.push(sec('skills', 'Skills', [f.skills.length && `${f.skills.length} · ${f.skillsAll ? 'all' : 'any'}`, f.notSkills.length && `${f.notSkills.length} out`].filter(Boolean).join(', '), `<div class="seg full" data-seg="skillsAll" style="margin-bottom:8px"><button data-v="any" class="${!f.skillsAll ? 'on' : ''}">Has any</button><button data-v="all" class="${f.skillsAll ? 'on' : ''}">Has all</button></div><div class="presets"><button data-myskills title="${mineN ? 'Tick every technical skill on your profile' : 'Add skills to your profile first (Settings)'}">My skills</button><button data-noskills>Clear</button></div><input class="fs-search" data-search="skills" placeholder="Filter skills…"><div class="scroll-opts opts" data-list="skills">${[...groups].filter(([, l]) => l.length).map(([g, l]) => `<div class="sub-group${g === 'General' ? ' gen' : ''}">${g === 'General' ? 'General, not technical' : esc(g)}</div>` + l.map(([v, n]) => opt('skills', v, v, n, f.skills.includes(v))).join('')).join('')}</div>`)); }
  // sources
  { const c = open('src') ? countsFor('sources', j => j.sources.map(s => s.source)) : new Map();
    const srcs = (S.meta?.sources || []).filter(s => s.kind === 'jobs');
    parts.push(sec('src', 'Source', triSum('sources') || (f.multiSource ? '2+ sources' : ''), `<label class="mini-check" style="margin:0 0 8px"><input type="checkbox" data-bool="multiSource" ${f.multiSource ? 'checked' : ''}>Seen on 2+ sources</label><div class="opts">${srcs.map(s => opt('sources', s.id, s.name, c.get(s.id) || 0, f.sources.includes(s.id))).join('')}</div>`)); }
  // keywords + misc
  parts.push(sec('kw', 'More', [(f.includeQ || f.excludeQ) && 'keywords', f.hideAgencies && 'no agencies', f.showDoubtful && 'incl. doubtful', f.hasContact && 'has email', f.hideTracked && 'hide tracked'].filter(Boolean).join(', '), `<label class="kw-label">Only roles mentioning<textarea id="inQ" rows="2" placeholder="python, react">${esc(f.includeQ)}</textarea></label>
    <label class="kw-label">Hide roles mentioning<textarea id="exQ" rows="2" placeholder="senior, staff, clearance">${esc(f.excludeQ)}</textarea></label>
    <p class="tri-help field-help">Separate words with commas. Both read the whole posting, and a word also finds its plurals (“citizen” finds citizens, citizenship). Words can’t tell “required” from “not required”: for citizenship or clearance, exclude <b>Citizens only</b>, <b>US persons only</b> and <b>Security clearance</b> under Visa instead.</p>
    <label class="mini-check"><input type="checkbox" data-bool="hideAgencies" ${f.hideAgencies ? 'checked' : ''}>Hide recruiters and re-posted roles</label>
    <label class="mini-check"><input type="checkbox" data-bool="showDoubtful" ${f.showDoubtful ? 'checked' : ''}>Show listings that may not be a real opening${(() => { const k = S.jobs.filter(j => j.doubt).length; return k ? ` <span class="muted">(${fmt(k)})</span>` : ''; })()}</label>
    <label class="mini-check"><input type="checkbox" data-bool="hasContact" ${f.hasContact ? 'checked' : ''}>Has a contact email</label>
    <label class="mini-check"><input type="checkbox" data-bool="hideTracked" ${f.hideTracked ? 'checked' : ''}>Not in my pipeline yet</label>`));

  $('#sheetBody').innerHTML = parts.join(''); hydrateIcons($('#sheetBody'));
  $('#sheetBody').scrollTop = scroll;
  wireSheet(); syncExpFill();
  for (const [k, v] of Object.entries(searches)) { const inp = $(`[data-search="${k}"]`, $('#sheetBody')); if (inp && v) { inp.value = v; inp.dispatchEvent(new Event('input')); } }
  for (const [k, v] of Object.entries(listScroll)) { const l = $(`[data-list="${k}"]`, $('#sheetBody')); if (l && v) l.scrollTop = v; }
  if (focusKey) { const el = $(focusKey, $('#sheetBody')); if (el) { el.focus({ preventScroll: true }); if (caret && 'setSelectionRange' in el) try { el.setSelectionRange(...caret); } catch { } } }
  $('#sheetDone').textContent = `Show ${fmt(current.length)}`;
}
const renderSheetDebounced = debounce(renderSheet, 120);
function wireSheet() {
  const body = $('#sheetBody');
  // Re-render only when the user opens a section that wasn't open (re-inserting <details open> fires toggle too).
  $$('details.fs', body).forEach(d => d.addEventListener('toggle', () => {
    const id = d.dataset.sec; const was = S.openSecs.has(id);
    if (d.open === was) return;
    d.open ? S.openSecs.add(id) : S.openSecs.delete(id); ls.set('lk2.secs', [...S.openSecs]);
    if (d.open) renderSheetDebounced();
  }));
  const cycle = el => { const k = el.dataset.k, v = el.dataset.v, nk = NOT_KEY[k], f = S.filters;
    if (f[k].includes(v)) setFilters({ [k]: f[k].filter(x => x !== v), [nk]: [...f[nk], v] });          // included -> excluded
    else if (f[nk].includes(v)) setFilters({ [nk]: f[nk].filter(x => x !== v) });                       // excluded -> cleared
    else setFilters({ [k]: [...f[k], v] }); };                                                            // cleared  -> included
  $$('[data-k]', body).forEach(el => { el.onclick = () => cycle(el); el.onkeydown = e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); cycle(el); } }; });
  $('#inQ')?.addEventListener('input', debounce(e => setFilters({ includeQ: e.target.value }), 350));
  $$('input[data-bool]', body).forEach(cb => cb.onchange = () => setFilters({ [cb.dataset.bool]: cb.checked }));
  $$('[data-seg="age"] button', body).forEach(b => b.onclick = () => setFilters({ age: b.dataset.v }));
  $$('[data-seg="skillsAll"] button', body).forEach(b => b.onclick = () => setFilters({ skillsAll: b.dataset.v === 'all' }));
  $$('.tri', body).forEach(t => t.onkeydown = e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); t.click(); } });
  $$('.tri', body).forEach(t => t.onclick = () => {
    const fl = t.dataset.field; const f = S.filters;
    if (f.fields.includes(fl)) setFilters({ fields: f.fields.filter(x => x !== fl), excludeFields: [...f.excludeFields, fl] });
    else if (f.excludeFields.includes(fl)) setFilters({ excludeFields: f.excludeFields.filter(x => x !== fl) });
    else setFilters({ fields: [...f.fields, fl], excludeFields: f.excludeFields.filter(x => x !== fl) });
  });
  $$('[data-search]', body).forEach(inp => inp.oninput = () => {
    const q = inp.value.toLowerCase(); const listEl = $(`[data-list="${inp.dataset.search}"]`, body);
    $$('.opt', listEl).forEach(o => o.classList.toggle('hidden', !o.textContent.toLowerCase().includes(q)));
    // hide group headers whose options are all filtered out
    $$('.sub-group', listEl).forEach(h => { let n = h.nextElementSibling, any = false; while (n && !n.classList.contains('sub-group')) { if (!n.classList.contains('hidden')) any = true; n = n.nextElementSibling; } h.classList.toggle('hidden', !any); });
  });
  // light up the preset that matches the current filters
  const f = S.filters;
  $$('[data-exp]', body).forEach(b => { const [lo, hi] = (b.dataset.exp || ',').split(',').map(x => x === '' ? null : Number(x)); const want = b.dataset.exp ? [lo || null, hi >= 10 ? null : hi] : [null, null]; b.classList.toggle('on', f.expMin === want[0] && f.expMax === want[1]); });
  $$('[data-visa]', body).forEach(b => { const v = b.dataset.visa; const on = v === 'need' ? f.visa.length === 2 && f.visa.includes('Sponsors visa') && f.visa.includes('Not stated') : v === 'sponsor' ? f.visa.length === 1 && f.visa[0] === 'Sponsors visa' : !f.visa.length; b.classList.toggle('on', on); });
  $$('[data-exp]', body).forEach(b => b.onclick = () => { if (!b.dataset.exp) return setFilters({ expMin: null, expMax: null }); const [lo, hi] = b.dataset.exp.split(',').map(Number); setFilters({ expMin: lo || null, expMax: hi >= 10 ? null : hi }); });
  const mn = $('#expMinR'), mx = $('#expMaxR');
  const expInput = () => { let lo = +mn.value, hi = +mx.value; if (lo > hi) [lo, hi] = [hi, lo]; $('#expLo').textContent = lo; $('#expHi').textContent = hi === 10 ? '10+' : hi; syncExpFill(); };
  const expCommit = () => { let lo = +mn.value, hi = +mx.value; if (lo > hi) [lo, hi] = [hi, lo]; setFilters({ expMin: lo === 0 ? null : lo, expMax: hi === 10 ? null : hi }); };
  if (mn) { mn.oninput = mx.oninput = expInput; mn.onchange = mx.onchange = expCommit; }
  $('#expUnknown')?.addEventListener('change', e => setFilters({ expUnknown: e.target.checked }));
  const pr = $('#payR');
  if (pr) { pr.oninput = () => { $('#payV').textContent = +pr.value ? `$${pr.value}k` : 'any'; $('#payFill').style.width = `${pr.value / 3}%`; }; pr.onchange = () => setFilters({ payMin: +pr.value || null }); }
  $('#payUnknown')?.addEventListener('change', e => setFilters({ payUnknown: e.target.checked }));
  $$('[data-visa]', body).forEach(b => b.onclick = () => setFilters({ visa: b.dataset.visa === 'need' ? ['Sponsors visa', 'Not stated'] : b.dataset.visa === 'sponsor' ? ['Sponsors visa'] : [], notVisa: [] }));
  $('#exQ')?.addEventListener('input', debounce(e => setFilters({ excludeQ: e.target.value }), 350));
  $$('[data-unhide]', body).forEach(b => b.onclick = () => setFilters({ excludeCompanies: S.filters.excludeCompanies.filter(c => c !== b.dataset.unhide) }));
}
function syncExpFill() { const mn = $('#expMinR'), mx = $('#expMaxR'), fill = $('#expFill'); if (!mn || !fill) return; const lo = Math.min(+mn.value, +mx.value), hi = Math.max(+mn.value, +mx.value); fill.style.left = `${lo * 10}%`; fill.style.width = `${(hi - lo) * 10}%`; }

// ───────────────────────────────────────────── saved views
// A view's roles do not hang on what is typed or chosen now, so they are kept while the roles, your pipeline, blocked
// companies and the view itself are the same. Time is the one other thing: it can only take roles out of "in the last
// hour" and of a view with a time window, so what was kept is asked again each time, and the answer is always today's.
const viewMemo = new Map(); // view id -> { sig, roles, hot }
function viewRoles(v, c, base) {
  const f = normalizeFilters(v.filters); const sig = `${base}|${JSON.stringify(f)}`; let m = viewMemo.get(v.id);
  if (!m || m.sig !== sig) { const roles = evaluate(S.jobs, f, c).matched; m = { sig, roles, hot: roles.filter(isHot) }; viewMemo.set(v.id, m); }
  else { if (f.age !== 'all') { const test = matcher(f, c); m.roles = m.roles.filter(test); m.hot = m.hot.filter(test); } m.hot = m.hot.filter(isHot); }
  return m;
}
function renderViews() {
  const c = ctx(); const sets = S.meta?.filterSets || []; const base = `${idOf(S.jobs)}|${mentionRev}|${trackSig()}|${JSON.stringify(S.meta?.blockedCompanies || [])}|${idOf(S.meta?.companyAliases)}`;
  for (const id of viewMemo.keys()) if (!sets.some(v => v.id === id)) viewMemo.delete(id);
  $('#views').innerHTML = sets.length ? sets.map(v => {
    const m = viewRoles(v, c, base); const n = m.roles.length, fresh = m.hot.length;
    return `<div class="vw ${S.activeView === v.id ? 'on' : ''} ${v.alert ? 'alerting' : ''}" data-id="${v.id}" title="${esc(v.name)} · ${fmt(n)} roles${fresh ? `, ${fresh} in the last hour` : ''}${v.alert ? ` · alerts to ${v.channel ? esc(v.channel) : 'my phone'}` : ''}"><span class="dot"></span><span class="nm">${esc(v.name)}</span><span class="ct">${fresh ? `<b class="new">+${fresh}</b> ` : ''}${fmt(n)}</span>
      <span class="acts"><button class="icon-btn sm ${v.alert ? 'on' : ''}" data-bell title="${(v.alert ? `Alerts go to ${v.channel ? esc(v.channel) : 'my phone'}. Click to change` : 'Set up alerts for this view')}">${ic('bell')}</button><button class="icon-btn sm" data-del title="Delete view">${ic('trash')}</button></span></div>`;
  }).join('') : '<div class="empty-views">Set filters, then save them here.</div>';
  $$('.vw').forEach(el => {
    const v = S.meta.filterSets.find(x => x.id === el.dataset.id);
    el.onclick = () => applyView(v);
    el.querySelector('[data-bell]').onclick = e => { e.stopPropagation(); openBell(v); };
    el.querySelector('[data-del]').onclick = async e => { e.stopPropagation(); const copy = { ...v }; await api('/api/filter-sets/' + v.id, { method: 'DELETE' }); S.meta.filterSets = S.meta.filterSets.filter(x => x.id !== v.id); if (S.activeView === v.id) { S.activeView = null; ls.set('lk2.view', null); } renderViews(); renderChips();
      toast(`Deleted “${v.name}”`, { undo: async () => { const r = await api('/api/filter-sets', { method: 'POST', body: JSON.stringify({ ...copy, id: undefined }) }); S.meta.filterSets.push(r); renderViews(); } }); };
  });
}
function applyView(v) {
  S.activeView = v.id; ls.set('lk2.view', v.id);
  S.filters = normalizeFilters(v.filters); ls.set('lk2.filters', S.filters); $('#q').value = S.filters.q || '';
  $('#viewTitle').textContent = v.name; location.hash = '#jobs'; refreshJobs(); closeSide();
}
// Alerts for one view: off, my phone (the channel in Settings), or a channel of its own for someone else.
let bellView = null;
function openBell(v) {
  bellView = v; const form = $('#bellForm'); const topic = S.meta.settings.ntfyTopic;
  $('#bellName').textContent = `“${v.name}”`; $('#bellMsg').textContent = '';
  $('#bellDefault').textContent = topic ? `My phone (${topic})` : 'My phone (not connected yet, set it up in Settings)';
  form.mode.value = !v.alert ? 'off' : v.channel ? 'custom' : 'default'; form.channel.value = v.channel || ''; setBellLoud(loudOf(v.loud));
  syncBell(); $('#bellDlg').showModal();
}
// a view's own loudness: the same scale, with "As in Settings" first
function setBellLoud(v) {
  $('#bellForm').loud.value = v; $('#bellLoudSeg').outerHTML = loudScale(v, 'How loud', true).replace('<div class="stepper', '<div id="bellLoudSeg" class="stepper');
  $('#bellLoudHelp').textContent = v ? loudHelp(v) : 'As set in Settings, Phone alerts, for each kind of role.';
}
$('#bellLoud').addEventListener('click', e => { const b = e.target.closest('#bellLoudSeg button[data-v]'); if (b) setBellLoud(b.dataset.v); });
function syncBell() { const form = $('#bellForm'); const custom = form.mode.value === 'custom'; $('#bellCustom').hidden = !custom; form.channel.required = custom; $('#bellTest').hidden = $('#bellLoud').hidden = form.mode.value === 'off'; }
$('#bellForm').addEventListener('change', syncBell);
$('#bellCancel').onclick = () => $('#bellDlg').close('cancel');
$('#bellTest').onclick = async () => {
  const form = $('#bellForm'); const custom = form.mode.value === 'custom';
  if (custom && !form.channel.value.trim()) return void ($('#bellMsg').textContent = 'Enter a channel first');
  $('#bellMsg').textContent = 'Sending…';
  try { const r = await api('/api/test-push', { method: 'POST', body: JSON.stringify({ channel: custom ? form.channel.value.trim() : '', name: bellView.name, level: form.loud.value }) }); $('#bellMsg').textContent = `Sent to ${r.channel}`; }
  catch (e) { $('#bellMsg').textContent = e.message; }
};
$('#bellDlg').addEventListener('close', async () => {
  if ($('#bellDlg').returnValue !== 'ok' || !bellView) return;
  const form = $('#bellForm'); const v = bellView; const mode = form.mode.value;
  try {
    const rec = await api('/api/filter-sets', { method: 'POST', body: JSON.stringify({ ...v, alert: mode !== 'off', channel: mode === 'custom' ? form.channel.value.trim() : '', loud: form.loud.value }) });
    const i = S.meta.filterSets.findIndex(x => x.id === rec.id); if (i >= 0) S.meta.filterSets[i] = rec; // meta may have been reloaded while the dialog was open
    renderViews();
    if (mode === 'default' && !S.meta.settings.ntfyTopic) toast(`Alerts on for “${v.name}”, but no phone is connected yet`, { action: ['Connect phone', () => goToSetting('pushForm')] });
    else toast(mode === 'off' ? `Alerts off for “${v.name}”` : `“${v.name}” alerts go to ${rec.channel || 'your phone'}`, { live: mode !== 'off' });
  } catch (e) { toast(e.message, { ms: 5000 }); }
});
function describe(f) { return chipList(f).map(c => `${c.k}: ${c.v}`).join(' · ') || 'All roles'; }
function openSaveView() {
  const v = S.meta.filterSets.find(x => x.id === S.activeView); const form = $('#viewForm');
  const phone = !!S.meta.settings.ntfyTopic;
  form.name.value = v?.name || ''; form.alert.checked = v ? v.alert : phone;
  $('#alertLabel').textContent = phone ? 'Alert my phone on new matches' : 'Alert my phone (connect it in Settings first)';
  $('#viewSummary').textContent = describe(S.filters);
  $('#viewDlg').showModal(); setTimeout(() => form.name.select(), 30);
}
$('#saveView').onclick = openSaveView;
$('#viewCancel').onclick = () => $('#viewDlg').close('cancel');
$('#viewDlg').addEventListener('close', async () => {
  if ($('#viewDlg').returnValue !== 'ok') return;
  const form = $('#viewForm'); const v = S.meta.filterSets.find(x => x.id === S.activeView);
  const rec = await api('/api/filter-sets', { method: 'POST', body: JSON.stringify({ id: v && v.name === form.name.value ? v.id : undefined, name: form.name.value, alert: form.alert.checked, channel: v && v.name === form.name.value ? v.channel || '' : '', filters: S.filters }) });
  const i = S.meta.filterSets.findIndex(x => x.id === rec.id); if (i >= 0) S.meta.filterSets[i] = rec; else S.meta.filterSets.push(rec);
  S.activeView = rec.id; ls.set('lk2.view', rec.id); $('#viewTitle').textContent = rec.name; renderViews();
  toast(`Saved “${rec.name}”${rec.alert ? ' · phone alerts on' : ''}`, { live: rec.alert });
});

// ───────────────────────────────────────────── command palette
let palItems = [], palSel = 0;
function openPalette() { $('#palBg').classList.remove('hidden'); $('#palInput').value = ''; renderPalette(); setTimeout(() => $('#palInput').focus(), 10); }
function closePalette() { $('#palBg').classList.add('hidden'); }
$('#openPalette').onclick = openPalette;
$('#palBg').addEventListener('mousedown', e => { if (e.target === $('#palBg')) closePalette(); });
function paletteCommands() {
  const go = h => () => { location.hash = h; };
  const cmds = [
    { g: 'Go to', l: 'For you', i: 'foryou', run: go('#foryou') }, { g: 'Go to', l: 'Jobs', i: 'inbox', run: go('#jobs') }, { g: 'Go to', l: 'Hiring signals', i: 'zap', run: go('#signals') },
    { g: 'Go to', l: 'Pipeline', i: 'kanban', run: go('#pipeline') }, { g: 'Go to', l: 'Sources & discovery', i: 'radar', run: go('#sources') }, { g: 'Go to', l: 'Settings', i: 'settings', run: go('#settings') },
    ...(S.meta?.filterSets || []).map(v => ({ g: 'Saved views', l: v.name, i: 'layers', r: v.alert ? (v.channel ? `alerts → ${v.channel}` : 'alerts on') : '', run: () => applyView(v) })),
    { g: 'Filter', l: 'Computing only', i: 'sliders', run: () => setFilters({ fields: ['Computing'], excludeFields: [] }) },
    { g: 'Filter', l: 'AI / ML roles', i: 'sliders', run: () => setFilters({ specialties: ['AI / ML'] }) },
    { g: 'Filter', l: 'Data science & analytics', i: 'sliders', run: () => setFilters({ specialties: ['Data Science', 'Data Analytics', 'Data Engineering'] }) },
    { g: 'Filter', l: 'Hide core engineering (mechanical, civil, electrical…)', i: 'sliders', run: () => setFilters({ excludeFields: [...new Set([...S.filters.excludeFields, 'Core Engineering'])], fields: S.filters.fields.filter(x => x !== 'Core Engineering') }) },
    { g: 'Filter', l: 'Internships', i: 'sliders', run: () => setFilters({ stages: ['Internship'] }) },
    { g: 'Filter', l: 'Internships or new grad', i: 'sliders', run: () => setFilters({ stages: ['Internship', 'Apprenticeship', 'Entry'] }) },
    { g: 'Filter', l: 'New grad: 0–1 years', i: 'sliders', run: () => setFilters({ expMin: null, expMax: 1 }) },
    { g: 'Filter', l: 'I need visa sponsorship', i: 'sliders', run: () => setFilters({ visa: ['Sponsors visa', 'Not stated'] }) },
    { g: 'Filter', l: 'Remote only', i: 'sliders', run: () => setFilters({ workModes: ['Remote'], modeUnknown: false }) },
    ...(countryName(profile().country) ? [{ g: 'Filter', l: countryName(profile().country), i: 'sliders', run: () => setFilters({ countries: [countryName(profile().country)] }) }] : []), // the country the person lives in
    { g: 'Filter', l: 'Posted in the last hour', i: 'sliders', run: () => setFilters({ age: '1h' }) },
    { g: 'Filter', l: 'Recently funded startups', i: 'sliders', run: () => setFilters({ fundedOnly: true }) },
    { g: 'Filter', l: 'Has a contact email', i: 'sliders', run: () => setFilters({ hasContact: true }) },
    { g: 'Actions', l: 'Open all filters', i: 'sliders', r: 'F', run: openSheet },
    { g: 'Actions', l: 'Save current filters as view', i: 'plus', run: openSaveView },
    { g: 'Actions', l: 'Clear all filters', i: 'x', run: () => { S.activeView = null; setFilters({ ...EMPTY_FILTERS }); } },
    { g: 'Actions', l: 'Scan every source now', i: 'refresh', run: async () => { await api('/api/scan', { method: 'POST' }); toast('Polling every source now', { live: true }); } },
    { g: 'Actions', l: 'Sort by newest', i: 'sliders', run: () => setSort('new') },
    { g: 'Actions', l: 'Sort by best match', i: 'sliders', run: () => setSort('best') },
    { g: 'Look', l: 'Toggle light / dark', i: 'moon', run: toggleTheme },
    { g: 'Look', l: 'Keyboard shortcuts', i: 'layers', r: '?', run: () => openKeys() },
    { g: 'Look', l: document.documentElement.dataset.density === 'compact' ? 'Comfortable spacing' : 'Compact spacing', i: 'layers', run: () => setDensity(document.documentElement.dataset.density === 'compact' ? 'comfortable' : 'compact') },
  ];
  return cmds;
}
function renderPalette() {
  const q = $('#palInput').value.trim().toLowerCase();
  let items = paletteCommands().filter(c => !q || c.l.toLowerCase().includes(q) || c.g.toLowerCase().includes(q));
  if (q.length >= 2) {
    const raw = $('#palInput').value.trim();
    const skill = [...new Set(S.jobs.flatMap(j => j.skills.map(skillN)))].find(sk => sk.toLowerCase() === q);
    if (skill) items.unshift({ g: 'Filter', l: `Skill: ${skill}`, i: 'sliders', run: () => setFilters({ skills: [...new Set([...S.filters.skills, skill])] }) });
    items.unshift({ g: 'Search', l: `Search roles for “${raw}”`, i: 'search', run: () => { $('#q').value = raw; setFilters({ q: raw }); location.hash = '#jobs'; } });
  }
  if (q.length >= 2) {
    const jobs = S.jobs.filter(j => `${j.title} ${j.company}`.toLowerCase().includes(q)).sort((a, b) => effectiveTime(b) - effectiveTime(a)).slice(0, 8);
    items = [...items, ...jobs.map(j => ({ g: 'Jobs', l: `${j.title} · ${j.company}`, job: j, r: when(j), run: () => { location.hash = '#jobs'; select(j.id); } }))]; // commands first
  }
  palItems = items; palSel = 0;
  let lastG = '';
  $('#palList').innerHTML = items.length ? items.map((it, i) => { const head = it.g !== lastG ? `<div class="pal-g">${esc(it.g)}</div>` : ''; lastG = it.g; return head + `<div class="pal-it ${i === 0 ? 'on' : ''}" data-i="${i}">${it.job ? logo(it.job.company, it.job.domain) : ic(it.i)}<span class="pl">${esc(it.l)}</span>${it.r ? `<span class="pr">${esc(it.r)}</span>` : ''}</div>`; }).join('')
    : '<div class="pal-g" style="padding:18px 10px">No matches</div>';
  hydrateIcons($('#palList'));
  $$('.pal-it').forEach(el => { el.onmousemove = () => setPal(+el.dataset.i); el.onclick = () => runPal(+el.dataset.i); });
}
function setPal(i) { palSel = Math.max(0, Math.min(palItems.length - 1, i)); $$('.pal-it').forEach(el => el.classList.toggle('on', +el.dataset.i === palSel)); $(`.pal-it[data-i="${palSel}"]`)?.scrollIntoView({ block: 'nearest' }); }
function runPal(i) { const it = palItems[i]; closePalette(); it?.run(); }
$('#palInput').addEventListener('input', renderPalette);
$('#palInput').addEventListener('keydown', e => {
  if (e.key === 'ArrowDown') { e.preventDefault(); setPal(palSel + 1); } else if (e.key === 'ArrowUp') { e.preventDefault(); setPal(palSel - 1); }
  else if (e.key === 'Enter') { e.preventDefault(); runPal(palSel); } else if (e.key === 'Escape') closePalette();
});


// ───────────────────────────────────────────── appearance
// The themes are the buttons of #themePick in index.html (their colours: app.css and themes.css). lkTheme is theme.js:
// it fits the picked accent colour to whichever theme is showing, so every change of theme applies the accent again.
function setTheme(t) { if (t === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t; ls.set('lk2.theme', t === 'system' ? null : t); lkTheme.accent(); syncAppearance(); }
function setAccent(c) { ls.set('lk2.accent', c || null); lkTheme.accent(); syncAppearance(); } // '#rrggbb', or nothing for the theme's own
function setDensity(d) { document.documentElement.dataset.density = d; ls.set('lk2.density', d); syncAppearance(); }
function syncAppearance() {
  const t = document.documentElement.dataset.theme || 'system', d = document.documentElement.dataset.density || 'comfortable';
  const opts = $$('#themePick [data-v]'), on = opts.some(b => b.dataset.v === t) ? t : 'system'; // a saved theme this version does not have is drawn as System
  opts.forEach(b => { b.classList.toggle('on', b.dataset.v === on); b.setAttribute('aria-pressed', b.dataset.v === on); });
  $$('#densitySeg button').forEach(b => b.classList.toggle('on', b.dataset.v === d));
  // the accent: every preview shows it as that theme would draw it, and a note says when this theme had to move it
  const picked = lkTheme.saved(), f = picked ? lkTheme.fit(document.documentElement, picked) : null;
  $$('#themePick .th-sw[data-theme]').forEach(el => lkTheme.accent(el, picked));
  $('#accentIn').value = picked || lkTheme.hex(lkTheme.rgb(getComputedStyle(document.documentElement).getPropertyValue('--live')) || [0, 0, 0]);
  $('#accentReset').classList.toggle('hidden', !picked);
  $('#accentNote').textContent = f?.moved ? `Shown ${f.moved} than the colour you picked, so it stays readable on this theme.` : '';
  lookSync();
}
// ── polish pass: size and font, and telling the desktop window and the extension how Lookout looks ──
// In the desktop window (WebView2) the window owns the zoom: Ctrl +, Ctrl −, Ctrl 0, Ctrl + wheel and the Size buttons
// all set the window's zoom, which it remembers, and it tells the page the new value. In a browser tab the Size
// buttons set a CSS zoom kept on this device (theme.js applies it); the browser's own Ctrl + zooms on top of that.
// The page also tells the window its colours (the title bar and the loading screen follow them) and, on this
// computer only, tells the scanner (a paired extension takes its look from there).
const LK_SIZES = [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200];
const lkHost = window.chrome?.webview || null;
let lkHostZoom = 100, lkLastLook = '', lkLookTimer = 0;
const FONT_NOTES = { classic: 'Classic: serif titles, the system sans for everything else.', sans: 'All sans: the system sans for titles too.', serif: 'All serif: a reading serif for the text as well as the titles.', mono: 'Mono accents: the system sans, with numbers and small labels in monospace.' };
function lkSize() { return lkHost ? lkHostZoom : (ls.get('lk2.size', 100) || 100); }
function setSize(pct) {
  pct = Math.max(LK_SIZES[0], Math.min(LK_SIZES[LK_SIZES.length - 1], Math.round(pct)));
  if (lkHost) { lkHostZoom = pct; lkHost.postMessage('lookout:zoom;value=' + pct / 100); }
  else { ls.set('lk2.size', pct === 100 ? null : pct); lkLook.size(); }
  syncAppearance();
}
function stepSize(dir) { const c = lkSize(); setSize(!dir ? 100 : dir > 0 ? (LK_SIZES.find(s => s > c) ?? c) : ([...LK_SIZES].reverse().find(s => s < c) ?? c)); }
function setFont(v) { ls.set('lk2.font', v === 'classic' ? null : v); lkLook.font(); syncAppearance(); }
function lookNow() {
  const root = document.documentElement, cs = getComputedStyle(root), theme = root.dataset.theme || 'system';
  const hex = v => { const c = lkTheme.rgb(cs.getPropertyValue(v)); return c ? lkTheme.hex(c) : null; };
  const shown = theme !== 'system' ? theme : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  return { theme, shown, dark: /dark/.test(shown), accent: lkTheme.saved(), font: root.dataset.font || 'classic', density: root.dataset.density || 'comfortable', bg: hex('--bg'), panel: hex('--panel'), text: hex('--text'), text3: hex('--text3'), live: hex('--live'), line: hex('--line2') };
}
function lookSync() {
  const z = lkSize(), font = document.documentElement.dataset.font || 'classic';
  $('#sizePct').textContent = z + '%';
  $$('#sizeSeg button').forEach(b => { const s = +b.dataset.step; b.disabled = s < 0 ? z <= LK_SIZES[0] : s > 0 ? z >= LK_SIZES[LK_SIZES.length - 1] : false; b.classList.toggle('on', s === 0 && z === 100); });
  $$('#fontSeg button').forEach(b => { b.classList.toggle('on', b.dataset.v === font); b.setAttribute('aria-pressed', b.dataset.v === font); });
  $('#fontNote').textContent = FONT_NOTES[font] || '';
  const look = lookNow(), key = JSON.stringify(look);
  if (key === lkLastLook) return; lkLastLook = key;
  if (lkHost) lkHost.postMessage('lookout:appearance;' + Object.entries(look).map(([k, v]) => `${k}=${v ?? ''}`).join(';'));
  if (['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)) { // the scanner keeps one look for the extension: this computer's
    clearTimeout(lkLookTimer);
    lkLookTimer = setTimeout(() => fetch('/api/appearance', { method: 'POST', headers: { 'content-type': 'application/json' }, body: key }).catch(() => { }), 400);
  }
}
if (lkHost) {
  lkHost.addEventListener('message', e => { const m = /^zoom=([\d.]+)$/.exec(String(e.data || '')); if (m) { lkHostZoom = Math.round(+m[1] * 100); syncAppearance(); } });
  lkHost.postMessage('lookout:hello');
}
$$('#sizeSeg button').forEach(b => b.onclick = () => stepSize(+b.dataset.step));
$$('#fontSeg button').forEach(b => b.onclick = () => setFont(b.dataset.v));
// ── end polish pass
$$('#themePick [data-v]').forEach(b => b.onclick = () => setTheme(b.dataset.v));
// Arrow keys walk the themes; Tab, Enter and Space work as on any button.
$('#themePick').addEventListener('keydown', e => { const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; const opts = $$('#themePick [data-v]'), i = opts.indexOf(document.activeElement); if (!step || i < 0) return; e.preventDefault(); opts[(i + step + opts.length) % opts.length].focus(); });
$('#accentIn').addEventListener('input', e => setAccent(e.target.value));
$('#accentReset').onclick = () => { setAccent(null); $('#accentIn').focus(); };
matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => { lkTheme.accent(); syncAppearance(); }); // "System" changed sides: fit the accent to the other theme
$$('#densitySeg button').forEach(b => b.onclick = () => setDensity(b.dataset.v));
syncAppearance();
// Which parts the sidebar lists (kept on this device, like the theme). A part that is switched off is only out of
// the sidebar and the phone's bottom bar: it still opens from a link, the command palette or its shortcut, and
// Lookout keeps it up to date.
const sideOff = () => new Set(ls.get('lk2.sideHide', []));
function applySide() {
  const off = sideOff();
  $$('.nav a[data-view], .tabbar a[data-view]').forEach(a => a.classList.toggle('hidden', off.has(a.dataset.view) && a.dataset.view !== 'jobs' && a.dataset.view !== 'settings'));
  $('#sideViews').classList.toggle('hidden', off.has('views'));
  $$('[data-side]').forEach(b => { b.checked = !off.has(b.dataset.side); });
}
$$('[data-side]').forEach(b => b.onchange = () => { const off = sideOff(); if (b.checked) off.delete(b.dataset.side); else off.add(b.dataset.side); ls.set('lk2.sideHide', off.size ? [...off] : null); applySide(); });
applySide();


// ───────────────────────────────────────────── keyboard
document.addEventListener('keydown', e => {
  const ae = document.activeElement;
  const typing = /INPUT|TEXTAREA|SELECT/.test(ae?.tagName) || ae?.isContentEditable;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#palBg').classList.contains('hidden') ? openPalette() : closePalette(); return; }
  if (e.key === 'Escape') {
    if (!$('#palBg').classList.contains('hidden')) return closePalette();
    if ($('#sheet').classList.contains('open')) return closeSheet();
    if (typing) return ae.blur();
    if (S.sel) { S.sel = null; $$('.row.sel', list).forEach(r => r.classList.remove('sel')); detailEmpty(); }
    return;
  }
  if (typing || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]') || !$('#palBg').classList.contains('hidden') || $('#sheet').classList.contains('open')) return;
  if (e.key === '?') { e.preventDefault(); return openKeys(); }
  // G then a letter jumps between screens, from anywhere
  if (S.gAt && Date.now() - S.gAt < 1200) { const to = { y: 'foryou', j: 'jobs', s: 'signals', p: 'pipeline', o: 'sources', t: 'settings' }[e.key.toLowerCase()]; S.gAt = 0; if (to) { e.preventDefault(); location.hash = '#' + to; return; } }
  if (e.key.toLowerCase() === 'g') { S.gAt = Date.now(); return; }
  if (S.view !== 'jobs' && S.view !== 'foryou') return;
  if ((e.key === ' ' || e.key === 'Enter') && /^(BUTTON|A|SUMMARY)$/.test(ae?.tagName)) return; // let the focused control handle it
  const k = e.key.toLowerCase();
  if (k === 'f' && S.view === 'jobs') { e.preventDefault(); return openSheet(); }
  if (e.key === '/' && S.view === 'jobs') { e.preventDefault(); return $('#q').focus(); }
  if (k === 'j' || e.key === 'ArrowDown' || k === 'k' || e.key === 'ArrowUp') {
    // Up and Down stop at every row shown and at each company's "more roles" line (Enter opens it)
    e.preventDefault();
    const stops = entries.flatMap(en => en.roles.length < 2 ? [{ id: en.roles[0].id }] : coOpen.has(en.key) ? [...en.roles.map(j => ({ id: j.id })), { co: en.key }] : [{ id: en.roles[0].id }, { co: en.key }]);
    const onLine = ae?.classList?.contains('co-more') && list.contains(ae) ? ae.dataset.co : null;
    let at = stops.findIndex(s => (onLine ? s.co === onLine : s.id === S.sel));
    if (at < 0 && S.sel) { const en = entries.find(x => x.roles.some(j => j.id === S.sel)); if (en) at = stops.findIndex(s => s.co === en.key); } // the open role was folded away: go on from its company's line
    const down = k === 'j' || e.key === 'ArrowDown';
    const n = stops[down ? Math.min(stops.length - 1, at + 1) : Math.max(0, at - 1)]; if (!n) return;
    if (n.id) { if (onLine) ae.blur(); select(n.id); }
    else { let line = $(`.co-more[data-co="${CSS.escape(n.co)}"]`, list); if (!line) { S.limit = entries.findIndex(en => en.key === n.co) + 50; renderList(); line = $(`.co-more[data-co="${CSS.escape(n.co)}"]`, list); } line?.focus(); line?.scrollIntoView({ block: 'nearest' }); }
  }
  else if (e.key === 'Enter' && S.detailJob && S.sel) { const u = safeUrl(S.detailJob.applyUrl || S.detailJob.url); if (u === BLOCKED_LINK) { toast('That link is not a web address, so Lookout won’t open it.', { ms: 4000 }); return; } S.askApplied = { id: S.detailJob.id, title: S.detailJob.title, at: Date.now() }; window.open(u, '_blank', 'noopener'); }
  else if (k === 's' && S.sel) track(S.sel, S.meta.tracking[S.sel]?.status === 'saved' ? '' : 'saved');
  else if (k === 'x' && S.sel) hideJob(S.sel);
  else if (k === 'e' && S.sel) $('#dDraft')?.click();
});

// ───────────────────────────────────────────── signals
// What computing teams are hiring for: learned from role titles, so new niches appear on their own.
async function renderNiches() {
  const el = $('#niches'); if (!el) return;
  let r; try { r = await api('/api/niches'); } catch { return; }
  const chip = x => `<button class="niche" data-q="${esc(x.phrase)}" title="${esc(`${x.companies} companies in the last ${r.windowDays} days${x.before !== undefined ? `, about ${x.before} in an earlier ${r.windowDays} days` : ''}`)}"><span>${esc(x.phrase)}</span><b>${fmt(x.companies)}</b>${x.new ? '<em>new</em>' : x.growth ? `<em>×${x.growth}</em>` : ''}</button>`;
  el.innerHTML = `<div class="niche-col"><h4>Rising</h4>${r.rising.length ? `<div class="niche-list">${r.rising.map(chip).join('')}</div>` : `<p class="fine">Rising niches show up once Lookout has watched for ${r.needDays} days (${r.historyDays} so far). It learns them from role titles, so new kinds of work appear here on their own.</p>`}</div>
    <div class="niche-col"><h4>Most hired for, last ${r.windowDays} days</h4><div class="niche-list">${r.biggest.map(chip).join('')}</div></div>`;
  $$('[data-q]', el).forEach(b => b.onclick = () => { S.activeView = null; $('#q').value = b.dataset.q; location.hash = '#jobs'; setFilters({ ...S.filters, q: `"${b.dataset.q}"` }); });
}
// Every recently funded company with no role yet: all of them can be reached (a level filter, a search box, and
// "show more / show all"), and each card links to the company and to the articles its facts come from.
const PRED_STEP = 24; const pred = { data: null, level: 'all', q: '', limit: PRED_STEP };
async function renderPredictions() {
  const el = $('#pred'); if (!el) return; let d; try { d = await api('/api/predictions'); } catch { el.innerHTML = ''; return; }
  pred.data = d;
  const pct = x => Math.round(x * 100) + '%';
  const sc = d.score; const all = d.rates.All;
  const record = sc.rate !== null ? `Lookout’s record: <b>${sc.right} of ${sc.settled}</b> companies it flagged posted a role within ${d.window} days (${pct(sc.rate)}).`
    : `Lookout’s record: ${sc.settled ? `${sc.right} right, ${sc.wrong} wrong so far` : 'none settled yet'}. A hit rate shows once 10 have been settled; ${sc.open} ${sc.open === 1 ? 'is' : 'are'} waiting.`;
  const basis = all?.n >= d.minN ? `Of ${all.n} funded companies Lookout could watch, ${pct(all.rate)} posted a role within ${d.window} days${all.medianDays !== null ? `, typically after ${all.medianDays} days` : ''}.`
    : `No odds yet: Lookout has watched ${all?.n || 0} funded ${(all?.n || 0) === 1 ? 'company' : 'companies'} for long enough, and shows odds from ${d.minN}. Until then these are signals, not probabilities.`;
  const n = lv => d.candidates.filter(c => c.level === lv).length;
  el.innerHTML = `<div class="pred-top"><h4>Likely to hire soon</h4><span class="muted small" id="predCount"></span></div>
    <p class="fine pred-note">${basis} ${record} These are estimates from funding and hiring signals; Lookout never guesses what a posting will ask for.</p>
    ${d.total ? `<div class="pred-tools"><div class="seg" id="predSeg">${[['all', 'All', d.total], ['strong', 'Strong signs', n('strong')], ['some', 'Some signs', n('some')], ['early', 'Early', n('early')]].map(([v, label, k]) => `<button type="button" data-v="${v}" class="${pred.level === v ? 'on' : ''}">${label} <span class="muted">${fmt(k)}</span></button>`).join('')}</div>
      <input type="search" id="predQ" placeholder="Find a company" value="${esc(pred.q)}" aria-label="Find a company in this list" autocomplete="off" spellcheck="false"></div>` : ''}
    <div id="predBody"></div>`;
  $$('#predSeg button', el).forEach(b => b.onclick = () => { pred.level = b.dataset.v; pred.limit = PRED_STEP; $$('#predSeg button', el).forEach(x => x.classList.toggle('on', x === b)); paintPredictions(); });
  $('#predQ', el)?.addEventListener('input', e => { pred.q = e.target.value; pred.limit = PRED_STEP; paintPredictions(); });
  paintPredictions();
}
function paintPredictions() {
  const d = pred.data, body = $('#predBody'); if (!d || !body) return;
  const pct = x => Math.round(x * 100) + '%';
  const LEVEL = { strong: ['Strong signs', 'good'], some: ['Some signs', 'warn'], early: ['Early', ''] };
  const q = pred.q.trim().toLowerCase();
  const pool = d.candidates.filter(c => (pred.level === 'all' || c.level === pred.level) && (!q || `${c.name} ${c.about || ''}`.toLowerCase().includes(q)));
  const shown = pool.slice(0, pred.limit);
  const link = (url, text, title) => `<a class="u" href="${href(url)}" target="_blank" rel="noreferrer"${title ? ` title="${esc(title)}"` : ''}>${esc(text)}</a>`;
  const card = c => {
    const src = (c.sources || []).map(s => link(s.url, s.publisher || hostOf(s.url) || 'Article', `Where the funding was reported${s.at ? `, ${agoLong(Date.parse(s.at))}` : ''}`));
    if (c.ycUrl) src.push(link(c.ycUrl, 'YC page'));
    const find = link(`https://www.google.com/search?q=${encodeURIComponent(`"${c.name}" startup`)}`, 'Search the web', `Search the web for ${c.name}`);
    return `<div class="pred-card"><div class="pred-h"><b>${c.website ? link(c.website, c.name, `Open ${hostOf(c.website)}`) : esc(c.name)}</b><span class="tag ${LEVEL[c.level][1]}">${LEVEL[c.level][0]}</span></div>
    ${c.about ? `<p class="pred-about">${esc(c.about)}</p>` : ''}
    <ul>${c.signals.map(s => `<li>${esc(s)}</li>`).join('')}</ul>
    ${c.odds ? `<p class="fine">${pct(c.odds.rate)} of ${c.odds.n} ${c.odds.group === 'All' ? 'funded' : esc(c.odds.group)} companies like this posted within ${c.odds.window} days${c.likely.length ? `, most often ${c.likely.slice(0, 2).map(k => esc(k.kind)).join(' or ')}` : ''}.</p>` : ''}
    <p class="pred-links">${src.length ? `<span class="muted">Source${src.length > 1 ? 's' : ''}:</span> ${src.join(' · ')}` : '<span class="muted">No article on file</span>'}<span class="pred-out">${c.website ? `${link(c.website, hostOf(c.website) || 'Website')} · ` : ''}${find}</span></p></div>`;
  };
  $('#predCount').textContent = d.total ? `Showing ${fmt(shown.length)} of ${fmt(pool.length)}${pool.length !== d.total ? ` (${fmt(d.total)} recently funded companies with no role yet in all)` : ' recently funded companies with no role yet'}` : '';
  const left = pool.length - shown.length;
  body.innerHTML = shown.length ? `<div class="pred-grid">${shown.map(card).join('')}</div>
    ${left > 0 ? `<div class="pred-more"><button type="button" class="btn" id="predMore">Show ${fmt(Math.min(PRED_STEP * 2, left))} more</button><button type="button" class="btn ghost" id="predAll">Show all ${fmt(pool.length)}</button></div>` : ''}`
    : `<p class="muted small" style="margin:0 0 8px">${d.total ? 'No company in this list matches.' : 'Nothing to flag right now. Companies appear here when they raise money and have not posted a role yet.'}</p>`;
  $('#predMore')?.addEventListener('click', () => { pred.limit += PRED_STEP * 2; paintPredictions(); });
  $('#predAll')?.addEventListener('click', () => { pred.limit = Infinity; paintPredictions(); });
}
const SIG_STEP = 200; let sigLimit = SIG_STEP;
async function renderSignals(tableOnly = false) {
  if (!tableOnly) { renderNiches(); renderPredictions(); }
  const { companies } = await api('/api/signals');
  const f = S.sigSeg;
  const pool = companies.filter(c => f === 'all' || (f === 'news' && c.funding.at) || (f === 'yc' && c.yc) || (f === 'open' && c.openJobs));
  const rows = pool.slice(0, sigLimit);
  $('#sigCount').textContent = `Showing ${fmt(rows.length)} of ${fmt(pool.length)}`;
  $('#sigMore').innerHTML = pool.length > rows.length ? `<button type="button" class="btn" id="sigMoreBtn">Show ${fmt(Math.min(SIG_STEP, pool.length - rows.length))} more</button><button type="button" class="btn ghost" id="sigAllBtn">Show all ${fmt(pool.length)}</button>` : '';
  $('#sigMoreBtn')?.addEventListener('click', () => { sigLimit += SIG_STEP; renderSignals(true); });
  $('#sigAllBtn')?.addEventListener('click', () => { sigLimit = Infinity; renderSignals(true); });
  const board = c => c.ats ? `<span class="state ok" title="${esc(c.ats.provider)}">Watching</span>` : c.atsCheckedAt ? '<span class="state">None found</span>' : '<span class="state wait">Looking</span>';
  $('#sigTable').innerHTML = `<thead><tr><th>Company</th><th>Raised</th><th>When</th><th>Careers page</th><th class="num">Roles</th></tr></thead><tbody>${rows.map(c => `<tr>
    <td><div class="co">${logo(c.name, c.website ? c.website.replace(/^https?:\/\/(www\.)?/, '').split('/')[0] : '')}<div><b>${c.website ? `<a href="${href(c.website)}" target="_blank" rel="noreferrer" title="Open ${esc(hostOf(c.website))}">${esc(c.name)}</a>` : esc(c.name)}</b><small>${esc(c.oneLiner || c.industry || '')}</small></div></div></td>
    <td>${c.funding.url ? `<a class="u" href="${href(c.funding.url)}" target="_blank" rel="noreferrer">${esc(c.funding.label)}</a>` : esc(c.funding.label)}${c.funding.publisher ? `<div class="muted small">${esc(c.funding.publisher)}</div>` : ''}</td>
    <td class="mono muted">${c.funding.at ? agoLong(Date.parse(c.funding.at)) : '—'}</td>
    <td>${board(c)}</td>
    <td class="num">${c.openJobs ? `<button class="btn" data-co="${esc(c.name)}" style="height:28px;padding:0 12px">${c.openJobs}</button>` : '<span class="muted">—</span>'}</td></tr>`).join('')}</tbody>`;
  $$('[data-co]').forEach(b => b.onclick = () => {
    const prev = { filters: S.filters, view: S.activeView };
    S.activeView = null; setFilters({ ...EMPTY_FILTERS, q: `"${b.dataset.co.toLowerCase()}"` }); $('#q').value = S.filters.q; location.hash = '#jobs';
    toast(`Roles at ${b.dataset.co}`, { action: ['Back to my filters', () => { S.activeView = prev.view; setFilters(prev.filters); $('#q').value = S.filters.q || ''; }] });
  });
  $('#nSignals').textContent = fmt(companies.length);
}
$$('#sigSeg button').forEach(b => b.onclick = () => { S.sigSeg = b.dataset.v; sigLimit = SIG_STEP; $$('#sigSeg button').forEach(x => x.classList.toggle('on', x === b)); renderSignals(true); });

// ───────────────────────────────────────────── pipeline
// A board you can drag roles across. Cards say how long they have sat in a stage; one that has sat in Applied or
// Contacted for a week asks "Any reply?" (Lookout cannot read mail, so it asks).
function renderPipeline() {
  const byId = new Map(S.jobs.map(j => [j.id, j])); const now = Date.now();
  const all = Object.entries(S.meta.tracking).map(([id, t]) => ({ id, t, j: byId.get(id) })).filter(x => x.j);
  const shown = all.filter(x => x.t.status && x.t.status !== 'hidden' && !x.t.hidden);
  const hidden = all.filter(x => x.t.hidden || x.t.status === 'hidden');
  const n = st => shown.filter(x => x.t.status === st).length;
  const week = shown.filter(x => ['applied', 'contacted', 'interview'].includes(x.t.status) && now - Date.parse(x.t.at) < 7 * 864e5).length;
  $('#pipeStats').innerHTML = shown.length ? `<span><b>${shown.length}</b> tracked</span><span><b>${week}</b> moved forward this week</span>${n('interview') ? `<span class="live"><b>${n('interview')}</b> interviewing</span>` : ''}` : '';
  const hint = { saved: 'Press <kbd>S</kbd> on a role, or drag one here', applied: 'Drag a role here once you apply', contacted: 'Roles where you wrote to someone', interview: 'Fingers crossed', rejected: 'Closed or turned down' };
  const card = ({ id, t, j }) => {
    const stale = !j.closedAt && awaitingReply(t, now);
    return `<article class="pcard ${stale ? 'stale' : ''}" draggable="true" data-id="${id}" tabindex="0">
      <div class="pc-top">${logo(j.company, j.domain)}<div class="pc-main"><b>${esc(j.title)}</b><span>${esc(j.company)}${locShort(j) ? ` · ${esc(locShort(j))}` : ''}</span></div></div>
      ${t.note ? `<p class="pc-note">${esc(t.note.slice(0, 140))}</p>` : ''}
      <div class="pc-foot"><span>${esc(statusLabel(t.status))} ${esc(agoLong(Date.parse(t.at)))}</span>${j.closedAt ? `<span class="tag closed" title="${(CLOSED_WHY[j.closedBy] || CLOSED_WHY.employer).tag}">Closed</span>` : t.replied && ['applied', 'contacted'].includes(t.status) ? '<span class="tag good">Replied</span>' : ''}</div>
      ${stale ? `<div class="pc-ask"><span>Any reply?</span><button type="button" class="btn sm" data-reply="yes">Yes</button><button type="button" class="btn sm ghost" data-reply="no">Not yet</button></div>` : ''}</article>`;
  };
  $('#kanban').innerHTML = shown.length || hidden.length ? STATUSES.map(([st, label]) => {
    const items = shown.filter(x => x.t.status === st).sort((a, b) => Date.parse(b.t.at) - Date.parse(a.t.at));
    return `<section class="col" data-st="${st}"><header class="col-h"><span class="col-dot st-${st}"></span>${label}<span>${items.length}</span></header><div class="col-body">${items.map(card).join('') || `<div class="none">${hint[st]}</div>`}</div></section>`;
  }).join('') : `<div class="empty pipe-empty"><div class="empty-in"><img src="/logo.svg" width="44" alt=""><h3>Nothing tracked yet</h3><p>Save a role with <kbd>S</kbd> and it lands here. Drag it along as you apply, hear back and interview.</p><a class="btn primary" href="#jobs">Browse roles</a></div></div>`;
  $('#pipeHidden').innerHTML = hidden.length ? `<details class="hid"><summary>${hidden.length} hidden role${hidden.length > 1 ? 's' : ''}</summary><div class="hid-list">${hidden.map(({ id, j }) => `<div class="hid-row"><span><b>${esc(j.title)}</b> · ${esc(j.company)}</span><button class="btn sm ghost" data-unhide="${id}">Unhide</button></div>`).join('')}</div></details>` : '';
  hydrateIcons($('#v-pipeline'));
  const open = id => openRoleFrom(id);
  $$('#kanban [data-reply]').forEach(b => { b.onclick = e => { e.stopPropagation(); answerReply(b.closest('.pcard').dataset.id, b.dataset.reply); }; b.onkeydown = e => e.stopPropagation(); });
  $$('#kanban .pcard').forEach(el => {
    el.onclick = () => open(el.dataset.id); el.onkeydown = e => { if (e.key === 'Enter') open(el.dataset.id); };
    el.ondragstart = e => { e.dataTransfer.setData('text/plain', el.dataset.id); e.dataTransfer.effectAllowed = 'move'; el.classList.add('drag'); $('#kanban').classList.add('dragging'); };
    el.ondragend = () => { el.classList.remove('drag'); $('#kanban').classList.remove('dragging'); $$('#kanban .col.over').forEach(c => c.classList.remove('over')); };
  });
  $$('#kanban .col').forEach(col => {
    col.ondragover = e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; col.classList.add('over'); };
    col.ondragleave = e => { if (!col.contains(e.relatedTarget)) col.classList.remove('over'); };
    col.ondrop = e => { e.preventDefault(); col.classList.remove('over'); const id = e.dataTransfer.getData('text/plain'); if (id && S.meta.tracking[id] && S.meta.tracking[id].status !== col.dataset.st) track(id, col.dataset.st); };
  });
  $$('[data-unhide]').forEach(b => b.onclick = () => setHidden(b.dataset.unhide, false).then(() => { renderPipeline(); toast('Role restored'); }));
}
function openKeys() { $('#keysDlg').showModal(); }
$('#keysClose').onclick = () => $('#keysDlg').close();
$('#keysDlg').addEventListener('click', e => { if (e.target === $('#keysDlg')) $('#keysDlg').close(); });
// ───────────────────────────────────────────── Settings: five groups as tabs inside the page, the Guide, Find a setting
// Which group each card is in, and where in it: [group, order, width]. Width 2 spans two columns where there are two or
// more; 'all' spans the whole row. A card added later needs one line here and no other layout change; a card that is
// not listed still shows, in the last group ('app'), after the cards that are.
const SET_GROUPS = [['you', 'You'], ['ai', 'AI and your agent'], ['alerts', 'Alerts'], ['sources', 'Where roles come from'], ['app', 'This app']];
const SET_CARDS = {
  setFound: ['find', 0, 'all'], setSetup: ['you', 0, 'all'],
  profileForm: ['you', 10, 2], learnCard: ['you', 20], chooseCard: ['you', 30], kwCard: ['you', 40], rulesCard: ['you', 50], baseCard: ['you', 60], notCsCard: ['you', 70],
  aiForm: ['ai', 10, 2], aiCanCard: ['ai', 20], applyCard: ['ai', 30], tuneCard: ['ai', 40], agChCard: ['ai', 50],
  pushForm: ['alerts', 10], loudCard: ['alerts', 20, 2], whenForm: ['alerts', 30], alertsCard: ['alerts', 40, 2],
  srcCard: ['sources', 10], liForm: ['sources', 20], readForm: ['sources', 30], blockedCard: ['sources', 40],
  devCard: ['app', 10], extCard: ['app', 20], apprCard: ['app', 30], updCard: ['app', 40], dataCard: ['app', 50], keysCard: ['app', 60],
  guideCard: ['guide', 10, 'all'],
};
const SET_DEFAULT_GROUP = 'app';
const SX = { group: 'you', q: '', built: false, rows: [], warned: new Set() };
const groupName = g => (g === 'guide' ? 'Guide' : SET_GROUPS.find(x => x[0] === g)?.[1] || g);
/** Places every card of Settings by SET_CARDS: its group, its order, and its width. A card missing from SET_CARDS
 *  goes last in the group its data-set-group names, or in This app, and the console names it once. */
function placeSetCards() {
  const scroll = $('#setScroll'); let extra = 0;
  for (const el of scroll.children) {
    let spot = SET_CARDS[el.id];
    if (!spot) {
      const g = SET_GROUPS.some(x => x[0] === el.dataset.setGroup) ? el.dataset.setGroup : SET_DEFAULT_GROUP;
      spot = [g, 1000 + extra++];
      const name = el.id || el.dataset.nav || el.className;
      if (!SX.warned.has(name)) { SX.warned.add(name); console.warn(`Settings: the card "${name}" is not in SET_CARDS (public/app.js), so it is shown last in ${groupName(g)}.`); }
    }
    const [g, order, wide] = spot;
    el.dataset.group = g; el.style.order = order; if (wide) el.dataset.wide = wide; else delete el.dataset.wide;
  }
}
/** The grid is a masonry: each card spans as many 4 px rows as it is tall, so a short card fills the gap under another. */
const SET_ROW = 4;
function spanSetCard(el) {
  const scroll = $('#setScroll'); const h = el.offsetHeight;
  const gap = parseFloat(getComputedStyle(scroll).columnGap) || 18;
  if (h) el.style.gridRowEnd = `span ${Math.max(1, Math.ceil((h + gap) / SET_ROW))}`; // a card not drawn keeps its size
}
/** How many columns the cards are in now (three on a wide window, two below 1,600 px, one below 1,100 px). */
const setColumns = () => getComputedStyle($('#setScroll')).gridTemplateColumns.split(' ').filter(Boolean).length;
function paintSettings() {
  const scroll = $('#setScroll'), finding = !!SX.q;
  scroll.classList.toggle('sx-finding', finding);
  for (const el of scroll.children) {
    const g = el.dataset.group;
    const show = finding ? (g === 'find' || el.classList.contains('sx-hit')) : g === SX.group && !(el.id === 'setSetup' && !el.dataset.n);
    el.classList.toggle('sx-off', !show);
  }
  // measure the cards now shown at once (all reads, then all writes), so a jump right after lands where the card stays
  const shown = [...scroll.children].filter(el => !el.classList.contains('sx-off'));
  const gap = parseFloat(getComputedStyle(scroll).columnGap) || 18, hs = shown.map(el => el.offsetHeight);
  // (a card not drawn, as when Settings itself is hidden, keeps the size it had)
  shown.forEach((el, i) => { if (hs[i]) el.style.gridRowEnd = `span ${Math.max(1, Math.ceil((hs[i] + gap) / SET_ROW))}`; });
  $$('#setTabs button').forEach(b => { const on = !finding && b.dataset.group === SX.group; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  $('#setGuide').classList.toggle('on', !finding && SX.group === 'guide');
}
/** Opens a group of Settings (a tab, or the Guide). keep: leave the scroll where it is (the caller scrolls). */
function showGroup(g, keep = false) {
  if (SX.q) clearFind(false);
  SX.group = g; paintSettings(); if (!keep) $('#setScroll').scrollTop = 0;
}
function buildSettings() {
  if (SX.built) { paintSettings(); return; } SX.built = true;
  const scroll = $('#setScroll');
  for (const el of [$('#setSetup'), $('#setFound')]) el.hidden = false; // shown and hidden by group from here on (.sx-off)
  $('#setTabs').innerHTML = SET_GROUPS.map(([g, l]) => `<button type="button" role="tab" data-group="${g}">${esc(l)}</button>`).join('');
  $('#setTabs').onclick = e => { const b = e.target.closest('button[data-group]'); if (b) showGroup(b.dataset.group); };
  $('#setGuide').onclick = () => showGroup('guide');
  placeSetCards(); hydrateIcons($('#setTop'));
  const ro = new ResizeObserver(list => { for (const r of list) spanSetCard(r.target); });
  for (const el of scroll.children) ro.observe(el);
  // a card another part of the page adds later is placed and measured too
  new MutationObserver(ms => { if (ms.some(m => [...m.addedNodes].some(n => n.nodeType === 1))) { placeSetCards(); for (const el of scroll.children) ro.observe(el); paintSettings(); } }).observe(scroll, { childList: true });
  const find = $('#setFind');
  find.addEventListener('input', () => runFind(find.value));
  find.addEventListener('keydown', e => { if (e.key === 'Escape' && find.value) { e.preventDefault(); e.stopPropagation(); clearFind(); } });
  $('#setFindClear').onclick = () => { clearFind(); find.focus(); };
  paintSettings();
}

// Find a setting: every row whose name, hint or words match, across every group, accents and case ignored. A row is a
// setting with its control (.pref, a label, a .list-row, a loudness row); a card with no rows counts as one row.
const SET_ROW_SEL = '.pref, .list-row, label, [data-loud], .sx-can tr, .drop, .scan-head';
const foldText = s => String(s || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/\s+/g, ' ');
/** The rows of one card that can be found, outer rows only (a label inside a row is part of that row). */
function setRowsOf(card) {
  const all = $$(SET_ROW_SEL, card).filter(r => !r.closest('#ruleEdit, #kwTry, #runList, #scanOut, .try-out, thead'));
  const rows = all.filter(r => !all.some(o => o !== r && o.contains(r)));
  return rows.length ? rows : [card];
}
const rowWords = (row, card) => foldText([row === card ? card.textContent : row.textContent, row.dataset.find, ...$$('[aria-label], [placeholder], [title]', row).map(x => `${x.getAttribute('aria-label') || ''} ${x.getAttribute('placeholder') || ''}`)].join(' '));
/** Where a found row says which group it is in: a link that opens that group at that row. */
function whereHost(row) {
  if (row.matches('label.check')) return $('span', row) || row;
  if (row.matches('label')) return row;
  const first = row.firstElementChild; return first && !first.matches('input, select, textarea, button, .seg') ? first : row;
}
function runFind(q) {
  q = String(q || ''); const words = foldText(q).trim().split(' ').filter(Boolean);
  clearHits(); SX.q = words.length ? q : '';
  if (!SX.q) { paintSettings(); return; }
  let n = 0; const groups = new Set();
  for (const card of $('#setScroll').children) {
    const g = card.dataset.group; if (!SET_GROUPS.some(x => x[0] === g)) continue;
    const title = foldText($('.card-h h3', card)?.textContent || card.dataset.nav || '');
    const all = words.every(w => title.includes(w));
    let hit = false; const found = [];
    for (const row of setRowsOf(card)) {
      if (row.closest('[hidden]') && row.closest('[hidden]') !== card) continue;
      const text = rowWords(row, card);
      const ok = all || words.every(w => text.includes(w));
      row.classList.toggle('sx-miss', !ok); if (!ok) continue;
      hit = true; n++; groups.add(g); found.push(row);
      const a = document.createElement('a'); a.className = 'sx-where'; a.href = '#settings'; a.textContent = groupName(g);
      a.title = `Open ${groupName(g)} at this setting`; SX.rows.push(row); a.dataset.sxRow = SX.rows.length - 1;
      // in a label, the link goes after its name, before the part of it that holds the field
      const host = whereHost(row), FIELD = 'input, select, textarea, .chipset';
      const kid = host === row && row.matches('label') ? [...row.children].find(c => c.matches(FIELD) || c.querySelector(FIELD)) : null;
      if (kid) host.insertBefore(a, kid); else host.append(a);
    }
    card.classList.toggle('sx-hit', hit);
    // a card found by some of its rows shows those rows only, with its title and its Save
    if (hit && !all && !found.includes(card)) pruneToRows(card, found);
  }
  $('#setFoundH').textContent = n ? `${plural(n, 'setting')} ${n === 1 ? 'matches' : 'match'} “${q.trim()}”` : `Nothing matches “${q.trim()}”`;
  $('#setFoundNote').textContent = n ? `In ${[...groups].map(groupName).join(', ')}. Each one can be changed here; a group's name opens that group at that setting.` : 'Try another word, or look in the Guide.';
  paintSettings(); $('#setScroll').scrollTop = 0;
}
/** Hides, while finding, every part of a card that neither is nor holds one of the rows found. */
function pruneToRows(el, rows) {
  for (const c of el.children) {
    if (rows.includes(c) || c.matches('.card-h, .form-foot, datalist, input[type=hidden]')) continue;
    if (rows.some(r => c.contains(r))) pruneToRows(c, rows); else c.classList.add('sx-miss');
  }
}
function clearHits() {
  $$('#setScroll .sx-where').forEach(a => a.remove()); $$('#setScroll .sx-miss').forEach(r => r.classList.remove('sx-miss'));
  $$('#setScroll .sx-hit').forEach(c => c.classList.remove('sx-hit')); SX.rows = [];
}
function clearFind(paint = true) { $('#setFind').value = ''; SX.q = ''; clearHits(); if (paint) paintSettings(); }
$('#setScroll').addEventListener('click', e => {
  const a = e.target.closest('.sx-where'); if (!a) return; e.preventDefault(); e.stopPropagation();
  const row = SX.rows[Number(a.dataset.sxRow)]; if (row) jumpInSettings(() => goToSetting(row, 'center'));
});
/** Opens Settings at a card or a row (an element or its id): its group, scrolled to it; a closed guide section opens. */
function goToSetting(target, block = 'start') {
  const el = typeof target === 'string' ? $('#' + target) : target; if (!el) return;
  const run = () => {
    buildSettings();
    const card = [...$('#setScroll').children].find(c => c.contains(el)); if (!card) return;
    showGroup(card.dataset.group, true);
    const d = el.closest('details') || (el.matches('details') ? el : null); if (d) d.open = true;
    el.scrollIntoView({ block });
    el.classList.remove('sx-flash'); void el.offsetWidth; el.classList.add('sx-flash'); setTimeout(() => el.classList.remove('sx-flash'), 1600);
  };
  if (S.view !== 'settings') { location.hash = '#settings'; setTimeout(run, 200); } else run();
}
/** Opens the Guide at the section whose title is given. */
function openGuide(title) {
  const d = $$('#guideCard details').find(x => x.querySelector('summary')?.textContent.trim() === title);
  goToSetting(d || $('#guideCard'));
}
/** A jump inside Settings is a step of its own, so Back (the browser's, Alt+Left) returns to the group and place it was made from. */
function jumpInSettings(go) {
  if (S.view !== 'settings') { go(); return; }
  history.replaceState({ ...(history.state || {}), setScroll: $('#setScroll').scrollTop, setGroup: SX.group, setFind: SX.q }, ''); history.pushState({ jump: 1 }, '', location.hash); go();
}
document.addEventListener('click', e => {
  const t = e.target.closest?.('[data-guide]'); if (!t) return; e.preventDefault(); jumpInSettings(() => openGuide(t.dataset.guide));
});

// Still to set up: only what is missing for this person, each a link to its setting. One line per check; a check that
// cannot tell yet (the agent's state before it is read) lists nothing.
// First, and marked apart (alarm): the tunnel's "Someone is trying to get into your Lookout" warning, while it is active,
// since it lives in Other devices (This app) and a person opening Settings at You would not see it.
const SET_SETUP = [
  { id: 'tunnel', to: 'devCard', alarm: true, text: '<b>Someone tried wrong keys</b> on your Lookout address', missing: () => !!access?.warning },
  { id: 'country', to: 'countryRow', text: '<b>Country you live in</b> not set', missing: () => !(S.meta?.person?.country || profile().country) },
  { id: 'agent', to: 'agentChoice', text: '<b>Your agent</b> not connected', missing: () => AG.connect ? !AG.connect.connected : false },
  { id: 'phone', to: 'pushForm', text: '<b>Phone alerts</b> not set', missing: () => !S.meta?.settings?.ntfyTopic },
];
function renderSetup() {
  const box = $('#setSetup'); if (!box) return; const miss = SET_SETUP.filter(x => { try { return x.missing(); } catch { return false; } });
  box.dataset.n = miss.length || ''; const todo = miss.filter(x => !x.alarm).length;
  box.innerHTML = miss.length ? `<span class="sx-setup-h"><b>Still to set up</b><small>${todo ? `${todo === 1 ? 'One thing' : `${todo} things`} would help Lookout work better for you.` : 'A warning from Other devices.'}</small></span>`
    + miss.map(x => `<a class="sx-todo${x.alarm ? ' sx-alarm' : ''}" href="#settings" data-to="${x.to}" data-setup="${x.id}"><span class="sx-dot"></span><span>${x.text}</span></a>`).join('') : '';
  if (S.view === 'settings' && SX.built) paintSettings();
}
function renderNav() { $('#nPipeline').textContent = Object.values(S.meta?.tracking || {}).filter(t => t.status && t.status !== 'hidden').length || ''; countApprovals(); }

// ───────────────────────────────────────────── sources & discovery
// Every theme sets --tier… from its own colours; the fixed colours after them are only a fallback.
// Under a careers site's name: what it lets Lookout see (nothing left out unsaid), and why it is waiting or failing.
const srcWords = (s, resting) => { if (!s.direct || s.off) return ''; const t = [s.note, resting ? s.restWhy : s.ok === false ? `The last read failed: ${s.error}.` : ''].filter(Boolean).join(' '); return t ? `<small class="src-note">${esc(t)}</small>` : ''; };
const TIER_COLORS = { '1 min': 'var(--live)', '2 min': 'var(--tier2,#9ad62a)', '3 min': 'var(--tier3,#6fb52a)', '10 min': 'var(--tier10,#a1a1aa)', '15 min': 'var(--tier15,#7c7c86)', '30 min': 'var(--tier30,#56565f)', '60 min': 'var(--tier60,#3f3f46)', 'backing off': 'var(--bad)' };
async function renderSources() {
  const d = await api('/api/discovery'); S.discovery = d;
  const atsAdded = S.meta?.sources.find(s => s.id === 'ats')?.totalAdded || 0;
  const totalUnique = d.yield.reduce((n, y) => n + y.unique, 0) + atsAdded;
  const today = d.log.filter(l => Date.now() - Date.parse(l.at) < 864e5).length;
  if (!$('#discTiles').children.length) $('#discTiles').innerHTML = ['Sources', 'Company boards', 'Found today', 'Roles found'].map((t, i) => `<div class="tile"><span>${t}</span><b data-t="${i}" data-v="0">0</b><small id="tileSub${i}"></small></div>`).join('');
  const vals = [d.sourceCount, d.boards, today, totalUnique];
  $$('#discTiles b').forEach((b, i) => tickTo(b, vals[i]));
  $('#tileSub0').textContent = `${d.lists.filter(l => !l.disabled).length} found automatically`;
  $('#tileSub1').textContent = { saver: 'checked every 30 min–2 h', slow: 'checked every 6–24 h' }[d.pace] || 'checked every 1–60 min';
  $('#tileSub2').textContent = 'new boards and lists'; $('#tileSub2').className = today ? 'up' : '';
  $('#tileSub3').textContent = 'duplicates removed';
  const tiers = Object.entries(d.tiers).filter(([, n]) => n);
  $('#tierBar').innerHTML = tiers.map(([k, n]) => `<div style="flex:${n};background:${TIER_COLORS[k]}" title="${k}: ${n}"></div>`).join('');
  $('#tierLegend').innerHTML = tiers.map(([k, n]) => `<span><i style="background:${TIER_COLORS[k]}"></i>${d.tierLabels?.[k] || k} · ${fmt(n)}</span>`).join('');
  const via = Object.entries(d.byVia).sort((a, b) => b[1] - a[1]); const max = Math.max(1, ...via.map(v => v[1]));
  $('#viaList').innerHTML = via.map(([k, n]) => `<div class="barrow"><span>${esc(k)}</span><div class="bt"><div style="width:${100 * n / max}%"></div></div><b>${fmt(n)}</b></div>`).join('');
  $('#discLog').innerHTML = d.log.length ? d.log.map(l => `<li><time>${ago(Date.parse(l.at))}</time><div><span class="k ${l.kind}">${l.kind === 'board' ? 'board' : l.kind === 'source' ? 'new list' : 'retired'}</span>${esc(l.text)} <small>${l.kind === 'retired' ? '' : 'via '}${esc(l.via)}</small></div></li>`).join('') : '<li class="log-none"><div class="muted">Discoveries will appear here.</div></li>';
  // sources table
  const yieldOf = id => d.yield.find(y => y.id === id) || { seen: 0, unique: 0 };
  const srcRows = (S.meta?.sources || []).map(s => { const y = yieldOf(s.id); const pct = y.seen ? Math.round(100 * y.unique / y.seen) : 0; const resting = !s.running && s.rest && Date.parse(s.rest) > Date.now(); const state = s.running ? '<span class="state live">Polling</span>' : s.off ? '<span class="state" title="Switched off: nothing is read from it">Off</span>' : resting ? `<span class="state" title="${esc(s.restWhy || '')}">Waiting</span>` : s.ok === false ? `<span class="state bad" title="${esc(s.error || '')}">Error</span>` : s.at ? '<span class="state ok">OK</span>' : '<span class="state">Queued</span>';
    return `<tr class="${s.off ? 'src-off' : ''}" title="${esc(s.trust || '')}"><td>${s.id === 'ats' || s.kind !== 'jobs' ? '' : `<input type="checkbox" class="switch" data-src="${esc(s.id)}" ${s.off ? '' : 'checked'} title="${s.off ? 'Switched off' : 'Checking'}">`}</td><td>${s.home ? `<a class="u" href="${href(s.home)}" target="_blank" rel="noreferrer">${esc(s.name)}</a>` : esc(s.name)}${s.dynamic ? ' <span class="tag good" title="Lookout found this list on its own">auto</span>' : ''}${s.experimental ? ' <span class="tag warn" title="This site’s terms do not allow automated reading: off unless you switch it on">experimental</span>' : ''}${srcWords(s, resting)}</td><td>${state}</td><td class="mono muted">${s.every >= 3600 ? Math.round(s.every / 3600) + 'h' : s.every >= 60 ? Math.round(s.every / 60) + 'm' : s.every + 's'}</td><td class="mono muted">${s.at ? ago(Date.parse(s.at)) : '—'}</td><td class="num">${s.id === 'ats' || s.id === 'funding' ? fmt(s.totalAdded || s.added || 0) : `<span class="yieldbar"><span style="width:${pct}%"></span></span>${fmt(y.unique)}`}</td></tr>`; }).join('');
  $('#srcTable').innerHTML = `<thead><tr><th style="width:44px">On</th><th>Source</th><th>Status</th><th>Every</th><th>Last check</th><th class="num">Roles found first</th></tr></thead><tbody>${srcRows}</tbody>`;
  $('#watchList').innerHTML = (S.meta?.watch || []).map(w => `<span class="chip"><span class="k">${esc(w.provider)}</span><span class="v">${esc(w.name)}</span><button data-unwatch="${w.id}">${ic('x')}</button></span>`).join('');
  hydrateIcons($('#v-sources'));
  $$('[data-src]').forEach(c => c.onchange = async () => {
    // an experimental source (LinkedIn, Amazon, Apple): its row's switch is the experimental switch, asking first as in Settings
    const k = c.dataset.src; if (EXP_ASK[k]) {
      if (c.checked && !confirm(EXP_ASK[k])) { c.checked = false; return; }
      try { await api('/api/settings', { method: 'POST', body: JSON.stringify({ experimental: { [k]: c.checked } }) }); } catch (e) { c.checked = !c.checked; toast(e.message); return; }
      await loadMeta(); renderSources(); return;
    }
    await api('/api/sources/toggle', { method: 'POST', body: JSON.stringify({ id: k, on: c.checked }) }); await loadMeta(); renderSources(); });
  $$('[data-unwatch]').forEach(b => b.onclick = async () => { await api('/api/watch/' + b.dataset.unwatch, { method: 'DELETE' }); await loadMeta(); renderSources(); });
  $('#nSources').textContent = fmt(d.boards);
}
$('#watchForm').onsubmit = async e => {
  e.preventDefault(); const f = e.target; $('#watchMsg').innerHTML = '<span class="spin"></span>';
  try { const w = await api('/api/watch', { method: 'POST', body: JSON.stringify({ name: f.name.value, url: f.url.value }) }); $('#watchMsg').textContent = `Watching ${w.name}.`; f.reset(); await loadMeta(); renderSources(); }
  catch (err) { $('#watchMsg').textContent = err.message; }
};

// ───────────────────────────────────────────── settings
function renderUpdates() {
  const u = S.meta.updates; if (!u) return;
  $('#updVersion').textContent = `Lookout ${u.version}`;
  $('#updAuto').checked = u.auto;
  $('#updChecked').textContent = u.checkedAt ? `${agoLong(Date.parse(u.checkedAt))}${u.listAt ? ` · board list updated ${agoLong(Date.parse(u.listAt))}${u.listAdded ? `, ${fmt(u.listAdded)} new boards` : ''}` : ''}${u.error ? `. Could not check for updates: ${u.error}. The lists that came with Lookout are in use.` : ''}` : 'Not yet (the first check runs a minute after starting)';
  $('#updRelease').innerHTML = u.release ? `<div class="upd-new"><div><b>${esc(u.release.name || `Lookout ${u.release.version}`)} is out</b><span>You have ${esc(u.version)}. Download it, close Lookout, and unzip it over this folder: your data stays.</span></div><a class="btn sm primary" href="${href(u.release.url)}" target="_blank" rel="noreferrer">Download</a></div>` : u.latest && !u.error ? '<p class="fine" style="margin-top:0">You have the latest version.</p>' : '';
}
$('#updAuto').onchange = async e => { await api('/api/settings', { method: 'POST', body: JSON.stringify({ autoUpdateList: e.target.checked }) }); await loadMeta(); renderUpdates(); };
$('#updCheck').onclick = async () => { const b = $('#updCheck'); b.disabled = true; b.textContent = 'Checking…'; try { S.meta.updates = await api('/api/updates/check', { method: 'POST' }); renderUpdates(); renderEngine(); } finally { b.disabled = false; b.textContent = 'Check now'; } };
function renderSettings() {
  renderUpdates();
  api('/api/storage').then(d => { $('#dataFile').textContent = d.file; $('#dataSummary').textContent = `${fmt(d.roles)} roles · ${fmt(d.boards)} boards · ${d.kind === 'sqlite' ? 'database' : 'JSON file'}`; }).catch(() => { });
  const s = S.meta.settings; const f = $('#pushForm');
  f.ntfyTopic.value = s.ntfyTopic || ''; f.ntfyServer.value = s.ntfyServer || 'https://ntfy.sh'; f.ntfyToken.value = s.hasToken ? '••••' : ''; f.desktopNotify.checked = !!s.desktopNotify; renderWhen();
  { // whose alerts these are: every profile has its own, and a new profile starts with none
    const open = (S.meta.profiles || []).find(x => x.active), many = (S.meta.profiles || []).length > 1;
    $('#pushWho').innerHTML = `For the profile <b>${esc(open?.label || 'Me')}</b>.${many ? ' Each profile has its own, even while another is open.' : ' Each profile you add gets its own.'}${s.ntfyTopic ? '' : ' <b>No topic is set, so this profile sends nothing to a phone yet.</b>'}${s.profile?.country ? '' : ' Tell Lookout where you live (Profile) to get phone alerts for roles that fit you; a saved view’s bell works without it.'}`; }
  renderLoud();
  if (document.activeElement !== $('#liForm').searches) $('#liForm').searches.value = (s.linkedinSearches || []).map(x => [x.keywords, x.location || 'Worldwide', x.remote ? 'remote' : ''].filter(Boolean).join(' | ')).join('\n');
  $('#liForm').searches.placeholder = `software engineer intern | ${countryName(s.profile?.country) || 'Worldwide'}`;
  renderLiOff();
  if (!$('#topicIdea').textContent) $('#topicIdea').textContent = 'lookout-' + crypto.getRandomValues(new Uint32Array(2)).reduce((a, n) => a + n.toString(36), '');
  renderProfile(); renderSourcesCard(); renderAccess(); renderReadCard(); renderLearn(); renderAi(); renderChoose(); renderAgent(); renderApplying(); renderYours(); renderAgentChanges(); renderTuning(); renderSetup();
  $('#alertNote').textContent = s.ntfyTopic ? '' : 'Phone not connected yet'; syncAppearance();
  const bl = S.meta.blockedCompanies || [];
  $('#blockedList').innerHTML = bl.length ? bl.map(c => `<span class="chip"><span class="v">${esc(c)}</span><button data-unblock="${esc(c)}" title="Unblock">${ic('x')}</button></span>`).join('') : '<span class="muted small">None</span>';
  $$('[data-unblock]').forEach(b => b.onclick = async () => { const r = await api('/api/block', { method: 'POST', body: JSON.stringify({ company: b.dataset.unblock, block: false }) }); S.meta.blockedCompanies = r.blockedCompanies; renderSettings(); refreshJobs(); });
  // roles marked "Not computing work" (R-4.2-14, D10): each one can be undone here
  const nc = profile().notComputing || [];
  $('#notCsList').innerHTML = nc.length ? nc.map(x => `<span class="chip"><span class="v">${esc(x.title)}${x.company ? ` · ${esc(x.company)}` : ''}</span><button data-notcs-undo="${esc(x.id)}" title="Undo: count it as computing work again" aria-label="Undo for ${esc(x.title)}">${ic('x')}</button></span>`).join('') : '<span class="muted small">None</span>';
  $$('[data-notcs-undo]').forEach(b => b.onclick = () => markNotComputing(b.dataset.notcsUndo, false));
  renderAlertLog();
}
// When to alert (R-4.8-07): the daily number and quiet hours, each saved as it changes, for the open profile
const QUIET_RE = /^(\d{1,2})(?::?(\d{2}))?\s*[-–]\s*(\d{1,2})(?::?(\d{2}))?$/;
const quietOk = v => { const m = String(v || '').trim().match(QUIET_RE); if (!m) return false; const a = +m[1] * 60 + +(m[2] || 0), b = +m[3] * 60 + +(m[4] || 0); return a <= 1440 && b <= 1440 && +(m[2] || 0) < 60 && +(m[4] || 0) < 60 && a !== b; };
function renderWhen() {
  const s = S.meta.settings; const q = String(s.quietHours || '').trim();
  if (document.activeElement !== $('#alertDaily')) $('#alertDaily').value = s.alertDaily ?? 3;
  $('#quietOn').checked = !!q; $('#quietHours').hidden = !q; if (document.activeElement !== $('#quietHours')) $('#quietHours').value = q;
  $('#quietHint').textContent = q && !quietOk(q) ? 'I could not read that; use 22:00-07:00. Until then there are no quiet hours.' : 'Alerts wait, then come in one roundup when quiet hours end.';
  $('#quietHint').classList.toggle('bad', !!q && !quietOk(q));
}
const saveWhen = async patch => { try { await api('/api/settings', { method: 'POST', body: JSON.stringify(patch) }); await loadMeta(); renderWhen(); $('#whenMsg').textContent = 'Saved'; } catch (err) { $('#whenMsg').textContent = err.message; } };
$('#whenForm').addEventListener('submit', e => e.preventDefault());
$('#alertDaily').addEventListener('change', e => saveWhen({ alertDaily: e.target.value === '' ? 3 : Number(e.target.value) }));
$('#quietOn').addEventListener('change', e => saveWhen({ quietHours: e.target.checked ? ($('#quietHours').value.trim() || '22:00-07:00') : '' }));
$('#quietHours').addEventListener('change', e => saveWhen({ quietHours: e.target.value.trim() }));
// Recent alerts (R-4.8-10): every alert of the last 30 days, by day with the count in each heading, a page at a time
// with "Showing n of N" (never a silent cut), each row with its company, its role, why, and what happened to it
const ALERT_PAGE = 50;
const alertState = a => {
  const others = n => `${fmt(n)} other${n === 1 ? '' : 's'}`;
  const s = { sent: 'Sent to phone', digest: `In a digest with ${others(a.n || 0)}`, roundup: a.n ? `In a roundup with ${others(a.n)}` : 'Sent in a roundup', gathering: 'Gathering for two minutes, then sent',
    held: a.heldFor === 'gap' ? 'Waiting: one alert with sound an hour' : a.heldFor === 'quiet' ? 'Held for the roundup after quiet hours' : 'Held for the roundup', expired: 'Expired before the roundup (24 hours old)', down: 'Not sent: the employer took this role down',
    app: 'Shown in the app only (phone not connected)', repeat: 'Not sent again: alerted in the last 30 days' }[a.state] || 'Logged before Lookout kept what happened to each alert';
  return s + (a.down && a.state !== 'down' ? '. The employer took this role down since' : '');
};
async function renderAlertLog(more = false) {
  const box = $('#alertLog'); if (!box) return;
  const want = more ? (S.alertLog?.rows.length || 0) + ALERT_PAGE : Math.max(ALERT_PAGE, S.alertLog?.rows.length || 0);
  let d; try { d = await api(`/api/alerts?page=1&per=${Math.min(200, want)}`); if (want > 200) { const rest = []; for (let p = 2; p <= Math.ceil(want / 200); p++) rest.push(...(await api(`/api/alerts?page=${p}&per=200`)).rows); d.rows.push(...rest); } } catch { return; }
  S.alertLog = d; const rows = d.rows;
  $('#alertNote').textContent = `${fmt(d.total)} in the last 30 days${d.phone ? '' : ' · Phone not connected yet'}`;
  if (!rows.length) { box.innerHTML = '<p class="muted" style="margin:0">None yet.</p>'; return; }
  const day = t => new Date(t).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  const counts = {}; for (const a of rows) counts[day(a.at)] = (counts[day(a.at)] || 0) + 1;
  let html = '', last = '';
  for (const a of rows) {
    const dd = day(a.at);
    if (dd !== last) { html += `<div class="sub-h alert-day">${esc(dd)} <span class="muted">${fmt(counts[dd])}${rows.length < d.total && a === rows[rows.length - 1] ? '+' : ''}</span></div>`; last = dd; }
    html += `<div class="alert-row" data-state="${esc(a.state || 'sent')}"><span><a class="link" href="${esc(coHref(a.company))}">${esc(a.company)}</a> · <a class="link" href="#job:${encodeURIComponent(a.jobId)}" data-open-role="${esc(a.jobId)}">${esc(a.title)}</a>${a.places?.length > 1 ? ` <span class="muted">(${fmt(a.places.length)} places)</span>` : ''}`
      + `${a.reason ? `<small>Why: ${esc(a.reason)}</small>` : a.sets?.length ? `<small>${esc(a.sets.join(', '))}</small>` : ''}<small class="alert-state">${esc(alertState(a))}</small></span><span class="mono muted">${ago(Date.parse(a.at))}</span></div>`;
  }
  if (rows.length < d.total) html += `<div class="fy-more"><span class="muted">Showing ${fmt(rows.length)} of ${fmt(d.total)}</span><button type="button" class="btn" id="alertMore">Show ${fmt(Math.min(ALERT_PAGE, d.total - rows.length))} more</button></div>`;
  box.innerHTML = html;
  $$('[data-open-role]', box).forEach(x => x.onclick = e => { e.preventDefault(); openRoleFrom(x.dataset.openRole); });
  $('#alertMore')?.addEventListener('click', () => renderAlertLog(true));
}
$('#pushForm').onsubmit = async e => {
  e.preventDefault(); const f = e.target;
  await api('/api/settings', { method: 'POST', body: JSON.stringify({ ntfyTopic: f.ntfyTopic.value, ntfyServer: f.ntfyServer.value, ntfyToken: f.ntfyToken.value, desktopNotify: f.desktopNotify.checked }) });
  if (f.desktopNotify.checked && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission();
  $('#pushMsg').textContent = 'Saved'; await loadMeta();
};
// How loud (src/notify.mjs): one row per kind of role, each saved as it changes, for the open profile
// (R-4.8-08: the kind once stored as 'apply' is 'fit' now, its step moved over unchanged)
const LOUD_ROWS = [
  ['fit', 'Roles that clearly fit you', ''],
  ['funded', 'Roles at recently funded companies', ''],
  ['intern', 'Internships', ''],
  ['other', 'Roles from your saved views that are not clear fits', ''],
  ['digest', 'A push for several roles at once', ''],
];
// ntfy's own five steps, quiet to loud (decided 2026-12-11), each with one line of plain help
const LOUD_STEPS = [
  ['min', 'Min', 'No sound or vibration; tucked away at the bottom of your notifications.'],
  ['low', 'Low', 'No sound or vibration.'],
  ['default', 'Default', 'A short vibration and your phone\'s normal sound.'],
  ['high', 'High', 'A longer vibration and sound.'],
  ['max', 'Max', 'Very long vibration bursts and may pop up over what you are doing.'],
];
const OLD_LOUD = { silent: 'low', short: 'default', long: 'high' }; // what a stored value from before the scale means
const loudOf = v => (LOUD_STEPS.some(s => s[0] === v) ? v : OLD_LOUD[v] || '');
const loudHelp = v => LOUD_STEPS.find(s => s[0] === v)?.[2] || '';
/**
 * The scale (R-4.8-12): a slider-like stepper of ntfy's five steps, built like "Your progress" on a role's page
 * (.stepper: one button per step, the steps before the chosen one shown as done), and "As in Settings" first for a
 * saved view's own.
 */
const loudScale = (cur, label, inherit = false) => {
  const steps = [...(inherit ? [['', 'As in Settings']] : []), ...LOUD_STEPS]; const at = steps.findIndex(s => s[0] === cur);
  return `<div class="stepper loud-steps" role="radiogroup" aria-label="${esc(label)}">${steps.map(([v, l], i) => `<button type="button" role="radio" aria-checked="${i === at}" data-v="${v}" class="${i === at ? 'on' : ''}${v && i < at ? ' done' : ''}"><i></i><span>${l}</span></button>`).join('')}</div>`;
};
// one line of help for the whole block: what the step last chosen or pointed at does
const showLoudHelp = v => { const s = LOUD_STEPS.find(x => x[0] === v) || LOUD_STEPS[2]; $('#loudHelp').textContent = `${s[1]}: ${s[2]}`; };
function renderLoud() {
  const L = S.meta.settings.loudness || {};
  // one row per kind: its name, the five steps on the same line, Send a test; one help line for the card (#loudHelp)
  $('#loudRows').innerHTML = LOUD_ROWS.map(([k, t, sub]) => { const v = loudOf(L[k]) || 'default';
    return `<div class="sx-loud" data-loud="${k}"><div><b>${esc(t)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div>${loudScale(v, t)}<button type="button" class="link small" data-loud-test title="Send a test at this level">Send a test</button></div>`; }).join('');
  if (!$('#loudHelp').textContent) showLoudHelp('default');
}
$('#loudRows').addEventListener('mouseover', e => { const b = e.target.closest('button[data-v]'); if (b) showLoudHelp(b.dataset.v); });
$('#loudRows').addEventListener('focusin', e => { const b = e.target.closest('button[data-v]'); if (b) showLoudHelp(b.dataset.v); });
$('#loudRows').onclick = async e => {
  const row = e.target.closest('[data-loud]'); if (!row) return; const k = row.dataset.loud;
  if (e.target.closest('[data-loud-test]')) {
    const level = loudOf(S.meta.settings.loudness?.[k]) || 'default'; $('#loudMsg').textContent = 'Sending…';
    try { const r = await api('/api/test-push', { method: 'POST', body: JSON.stringify({ level }) }); $('#loudMsg').textContent = `Sent a test at ${LOUD_STEPS.find(s => s[0] === level)[1]} to ${r.channel}`; }
    catch (err) { $('#loudMsg').textContent = err.message; }
    return;
  }
  const b = e.target.closest('button[data-v]'); if (!b) return;
  showLoudHelp(b.dataset.v);
  try { await api('/api/settings', { method: 'POST', body: JSON.stringify({ loudness: { [k]: b.dataset.v } }) }); await loadMeta(); renderLoud(); $('#loudMsg').textContent = 'Saved'; }
  catch (err) { $('#loudMsg').textContent = err.message; }
};
// AI: the Gemini key (shown masked once set) and the model. The daily limit sits beside the key but is saved through
// How roles are chosen (form="chooseCard"); its "Saved" shows beside it, in #aiMsg (chNumbers).
function renderAi() {
  const s = S.meta.settings; const f = $('#aiForm');
  if (document.activeElement !== f.geminiKey) f.geminiKey.value = s.hasGeminiKey ? '••••' : '';
  const models = s.aiModels || []; const cur = s.aiModel || models[0] || '';
  f.aiModel.innerHTML = [...new Set([...models, cur])].filter(Boolean).map(m => `<option value="${esc(m)}">${esc(m)}</option>`).join(''); f.aiModel.value = cur;
  $('#aiInUse').hidden = !s.hasGeminiKey;
  api('/api/ai').then(d => {
    const t = d.usage?.[0] || {}; const sum = k => d.usage.reduce((n, u) => n + (u[k] || 0), 0);
    $('#aiStatus').textContent = d.status.connected ? `Today: ${fmt(t.calls || 0)} of ${fmt(d.budget)} requests` : d.agent ? `Your agent, ${d.agent.name}` : 'Not connected';
    const line = $('#aiLine'); const ok = d.status.connected;
    line.querySelector('.dot').classList.toggle('on', ok);
    $('#keyChoice').classList.toggle('on', !!s.hasGeminiKey);
    line.lastElementChild.textContent = !d.status.connected && d.agent ? `No key set. Your agent, ${d.agent.name}, does the AI work instead.`
      : !d.status.connected ? `Not connected: ${d.status.notConnected} Lookout's rules decide every role either way.`
      : `Connected: Gemini (${d.model})${d.status.lastOkAt ? `, last answer ${agoLong(Date.parse(d.status.lastOkAt))}` : ''}.`;
    $('#aiUseN').textContent = `${fmt(sum('calls'))} request${sum('calls') === 1 ? '' : 's'}`;
    $('#aiUseSub').textContent = `${fmt(sum('input'))} tokens in, ${fmt(sum('output'))} out; ${fmt(sum('cached'))} answered from Lookout's own copy without a request. Today ${fmt(t.calls || 0)} of your ${fmt(d.budget)} a day.`;
  }).catch(() => { });
}
$('#aiForm').onsubmit = async e => {
  e.preventDefault(); const f = e.target;
  try { await api('/api/settings', { method: 'POST', body: JSON.stringify({ geminiKey: f.geminiKey.value, aiModel: f.aiModel.value }) }); $('#aiMsg').textContent = 'Saved'; await loadMeta(); renderAi(); renderChoose(); renderViews(); }
  catch (err) { $('#aiMsg').textContent = err.message; }
};

// ───────────────────────────────────────────── How roles are chosen (src/fit.mjs): every control saves as it changes
const CH = { d: null };
// the lines of "What this set aside this week", in the order the rules run (public/outcome.mjs RULES), then the roles
// that are not open; labels come from the server with the counts
let CH_RULES = [];
const asideLabel = key => (CH_RULES.find(x => x[0] === key) || [key, key])[1];
const chipVals = (k, fp) => (fp[k] || []).map(x => (typeof x === 'string' ? x : x.text));
const segOn = (sel, v) => $$(`${sel} button`).forEach(b => b.classList.toggle('on', b.dataset.v === v));
async function renderChoose() {
  let d; try { d = await api('/api/fit'); } catch (e) { $('#chMsg').textContent = e.message; return; }
  CH.d = d; const f = $('#chooseCard'), fp = d.fit;
  $('#chWho').textContent = `For ${d.label}`;
  const on = new Date(fp.builtAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
  // (the rules-built summary of the fit profile, R-4.4-08, stays: it says what was read from this person's profile)
  $('#chBuilt').innerHTML = `Set by Lookout’s rules from your profile on ${esc(on)}; yours to change. Each role fits, is a close call, or is set aside.${fp.summary ? ` ${esc(fp.summary)}` : ''} <button type="button" class="link sx-gl" data-guide="How roles are chosen">More in the guide</button>`;
  for (const [k, v] of [['yearsHave', fp.yearsHave], ['yearsAbove', fp.yearsAbove], ['aiBudget', d.budget]]) if (f[k] && document.activeElement !== f[k]) f[k].value = v;
  for (const k of ['alwaysRemote', 'showAbroad', 'internsAnyway', 'hideUnpaid', 'onlyMine']) if (f[k]) f[k].checked = k === 'alwaysRemote' ? fp[k] !== false : fp[k] === true;
  if ($('#kindList') && d.kinds) $('#kindList').innerHTML = d.kinds.map(k => `<option value="${esc(k)}">`).join('');
  for (const box of $$('[data-chips]', f)) { const k = box.dataset.chips; const vals = chipVals(k, fp);
    // a kind of work shows why it is yours: in words under the chips, when it is pointed at or focused (R-4.4-07)
    const why = v => (k === 'roleKinds' ? ` tabindex="0" data-why="${esc(`${v}: ${kindWhy(fp, v)}`)}"` : '');
    // (drawn again only when it changed, so a chip being pointed at or focused keeps its place)
    const html = vals.map((v, i) => `<span class="chip"${why(v)}><span class="v">${esc(v)}</span><button type="button" data-rmchip="${k}" data-idx="${i}" title="Remove ${esc(v)}" aria-label="Remove ${esc(v)}">${ic('x')}</button></span>`).join('') || '<span class="muted small">None</span>';
    if (box.dataset.drawn !== html) { box.innerHTML = html; box.dataset.drawn = html; } }
  const kinds = chipVals('roleKinds', fp); const kw = $('#kindWhy');
  if (!kinds.some(k => kw.textContent.startsWith(`${k}: `))) kw.textContent = kinds.length ? 'Point at or focus a kind to see why it is yours.' : 'Lookout could not tell what kind of work you do: add your kinds of work from the list below.';
  const sug = (fp.suggest || []).filter(x => !kinds.includes(x));
  $('#kindSuggest').innerHTML = sug.length ? `<p class="fine" style="margin:0">Your profile also suggests: ${sug.map(x => `<b>${esc(x)}</b> <small class="muted">(${esc(fp.why?.[x] || '')})</small> <button type="button" class="link" data-addkind="${esc(x)}">Add it</button>`).join('; ')}</p>` : '';
  hydrateIcons(f); renderAside();
}
/** Why a kind of work is the person's, in words: the evidence the rules found, or that the person added it. */
const kindWhy = (fp, k) => fp.why?.[k] || (fp.source?.roleKinds === 'you' ? 'added by you' : 'no evidence on your profile');
{ const shown = e => { const c = e.target.closest?.('#chooseCard [data-why]'); if (c) $('#kindWhy').textContent = c.dataset.why; };
  $('#chooseCard').addEventListener('mouseover', shown); $('#chooseCard').addEventListener('focusin', shown);
  $('#chooseCard').addEventListener('click', e => { const b = e.target.closest('[data-addkind]'); if (!b || !CH.d) return; const k = b.dataset.addkind; chSet({ roleKinds: [...chipVals('roleKinds', CH.d.fit), k], avoidKinds: chipVals('avoidKinds', CH.d.fit).filter(x => x !== k) }); }); }
async function renderAside() {
  let c; try { c = await api('/api/fit/counts?days=7'); } catch { return; }
  const now = c.now || {}, d = CH.d; if (!d) return;
  CH_RULES = [...(c.rules || []), ...(c.notOpen || [])];
  // Counted the way the list behind each number is: roles first seen in the last 7 days, by your settings as they are
  // now. A role with two reasons counts on both. A rule that sets nothing aside is named in one line at the end.
  const rows = CH_RULES.map(([k, l]) => [k, l, now[k] || 0]);
  const some = rows.filter(r => r[2]), none = rows.filter(r => !r[2]);
  $('#chAside').innerHTML = (some.length ? `<p class="fine" style="margin:0 0 6px">${fmt(c.distinct || 0)} role${c.distinct === 1 ? '' : 's'} set aside by a rule (a role can have more than one reason).</p>` : '')
    + some.map(([k, l, n]) => `<div class="set-rule"><span>${esc(l)}</span><b><a class="link" href="#aside:${esc(k)}">${fmt(n)} role${n === 1 ? '' : 's'}</a></b></div>`).join('')
    + (some.length ? '' : '<p class="muted small" style="margin:0">Nothing among the roles first seen in the last 7 days is set aside by your settings as they are now.</p>')
    + `<p class="fine">${some.length && none.length ? `Nothing set aside by: ${esc(none.map(r => r[1].charAt(0).toLowerCase() + r[1].slice(1)).join('; '))}. ` : ''}Counted among the roles first seen in the last 7 days, by your settings as they are now.</p>`;
}
const chSaid = (t = 'Saved') => { $('#chMsg').textContent = t; FY.stale = true; };
async function chSet(set) { try { const r = await api('/api/fit', { method: 'POST', body: JSON.stringify({ set }) }); CH.d.fit = r.fit; await loadMeta(); chSaid(); renderChoose(); evCache = null; renderList(); } catch (e) { $('#chMsg').textContent = e.message; renderChoose(); } }
for (const k of ['alwaysRemote', 'showAbroad', 'internsAnyway', 'hideUnpaid', 'onlyMine']) { const el = $('#chooseCard')[k]; if (el) el.onchange = e => chSet({ [k]: e.target.checked }); }
// removing one of your kinds moves it to "Not for me" (R-4.6-07); removing one from "Not for me" shows its roles again
$('#chooseCard').addEventListener('click', e => {
  const b = e.target.closest('[data-rmchip]'); if (!b || !CH.d) return; const k = b.dataset.rmchip; const vals = chipVals(k, CH.d.fit); const [gone] = vals.splice(Number(b.dataset.idx), 1);
  if (k === 'roleKinds') { const not = chipVals('avoidKinds', CH.d.fit); chSet({ roleKinds: vals, avoidKinds: not.includes(gone) ? not : [...not, gone] }); }
  else chSet({ [k]: vals });
});
$$('#chooseCard [data-add]').forEach(inp => inp.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return; e.preventDefault(); let v = inp.value.trim(); if (!v || !CH.d) return;
  const k = inp.dataset.add; if (k === 'roleKinds' || k === 'avoidKinds') { const hit = (CH.d.kinds || []).find(x => x.toLowerCase() === v.toLowerCase()); if (!hit) { $('#chMsg').textContent = `“${v}” is not one of the kinds of work in the list.`; return; } v = hit; }
  const vals = chipVals(k, CH.d.fit); if (!vals.some(x => x.toLowerCase() === v.toLowerCase())) vals.push(v); inp.value = '';
  // a kind is either yours or not for you, never both
  if (k === 'roleKinds') chSet({ roleKinds: vals, avoidKinds: chipVals('avoidKinds', CH.d.fit).filter(x => x !== v) });
  else if (k === 'avoidKinds') chSet({ avoidKinds: vals, roleKinds: chipVals('roleKinds', CH.d.fit).filter(x => x !== v) });
  else chSet({ [k]: vals });
}));
// the numbers: each saves when it changes, and Save (or Enter) saves them all
const CH_NUM = { yearsHave: v => ({ fit: { yearsHave: v } }), yearsAbove: v => ({ fit: { yearsAbove: v } }), aiBudget: v => ({ own: { aiBudget: v } }) };
async function chNumbers(names) {
  const f = $('#chooseCard'); const fit = {}, own = {};
  // the daily AI limit sits beside the API key (AI and your agent), so what it says shows there, beside the field
  const say = names.length === 1 && names[0] === 'aiBudget' ? $('#aiMsg') : $('#chMsg');
  for (const k of names) { if (!f[k]) continue; const raw = f[k].value.trim(); if (raw === '') { say.textContent = 'Give every number a value.'; return; } const p = CH_NUM[k](Number(raw)); Object.assign(fit, p.fit || {}); Object.assign(own, p.own || {}); }
  if (Object.keys(fit).length) { try { const r = await api('/api/fit', { method: 'POST', body: JSON.stringify({ set: fit }) }); CH.d.fit = r.fit; } catch (e) { say.textContent = e.message; return; } }
  if (Object.keys(own).length) { try { await api('/api/settings', { method: 'POST', body: JSON.stringify(own) }); } catch (e) { say.textContent = e.message; return; } }
  await loadMeta(); if (say.id === 'aiMsg') { say.textContent = 'Saved'; FY.stale = true; } else chSaid(); renderChoose(); evCache = null; renderList(); if ('aiBudget' in own) renderAi();
}
for (const k of Object.keys(CH_NUM)) $('#chooseCard')[k]?.addEventListener('change', () => chNumbers([k]));
$('#chooseCard').onsubmit = e => { e.preventDefault(); chNumbers(Object.keys(CH_NUM)); };
$('#chRebuild').onclick = async () => {
  const before = CH.d?.fit; $('#chMsg').textContent = 'Rebuilding…';
  try {
    await api('/api/fit/rebuild', { method: 'POST', body: JSON.stringify({ full: true }) }); await loadMeta(); await renderChoose(); chSaid('Rebuilt from your profile.');
    if (before) toast('How roles are chosen was rebuilt from your profile', { undo: async () => { await api('/api/fit', { method: 'POST', body: JSON.stringify({ restore: before }) }); await loadMeta(); renderChoose(); chSaid('Put back as it was.'); } });
  } catch (e) { $('#chMsg').textContent = e.message; }
};
// ───────────────────────────────────────────── Your keywords, your rules, Lookout's rules (RULES.md 4.9)
// Every change is saved as it is made and takes effect at once; the lists follow (the server says "yours" to every window).
const YR = { d: null, edit: null, json: false, page: 1 };
const LOUD_N = { min: 'Min', low: 'Low', default: 'Default', high: 'High', max: 'Max' };
async function renderYours() { try { YR.d = await api('/api/yours'); } catch (e) { $('#kwMsg').textContent = e.message; return; } paintYours(); }
async function yoursSet(body, msg) {
  try { const r = await api('/api/yours', { method: 'POST', body: JSON.stringify(body) }); YR.d = r.yours; S.meta.person = r.person; await loadHits(); FY.stale = true; refreshJobs(); paintYours(); $(msg).textContent = r.what; return true; }
  catch (e) { $(msg).textContent = e.message; return false; }
}
const valText = (c, d = YR.d) => { const v = c.value; if (v === undefined || v === null) return ''; if (c.fact === 'view') return v.map(id => d.views.find(x => x.id === id)?.name || id).join(', '); return Array.isArray(v) ? v.join(', ') : v === true ? 'yes' : v === false ? 'no' : String(v); };
const condText = c => { const f = YR.d.facts[c.fact]; const v = valText(c); return `${(f?.label || c.fact).replace(/^\w/, x => x.toLowerCase())} ${f?.ops[c.op] || c.op}${v ? ` ${v}` : ''}`; };
const actText = a => (a.do === 'alert' ? `alert me at ${LOUD_N[a.loud]}` : a.do === 'label' ? `add the label “${a.text}”` : (YR.d.actions[a.do]?.label || a.do).replace(/^\w/, x => x.toLowerCase()));
/** A rule in one sentence: "If the title has any of on-call, and none of: ..., then set aside." */
const ruleText = r => `If ${r.if.map(condText).join(r.match === 'any' ? ', or ' : ', and ')}${r.unless?.length ? `, and none of: ${r.unless.map(condText).join('; ')}` : ''}, then ${r.then.map(actText).join(', ')}.`;
function tryHtml(t) {
  const ways = [['nowShown', 'Now shown (were set aside)'], ['nowSetAside', 'Now set aside'], ['otherChanges', 'Other changes (order, alerts, labels, Apply for me)']];
  const rows = list => list.map(x => `<div class="alert-row" data-open="${esc(x.id)}" style="cursor:pointer"><span>${esc(x.company)} · ${esc(x.title)}<small>${esc(x.was)} to ${esc(x.now)}${x.why ? `. ${esc(x.why)}` : ''}</small></span></div>`).join('');
  return `<div class="try-out" style="margin:10px 0 0"><p class="small" style="margin:0 0 6px"><b>Over ${fmt(t.roles)} stored roles:</b> matches ${fmt(t.matched)}; changes ${fmt(t.changed)}${t.changed ? ` (${fmt(t.nowShown.total)} now shown, ${fmt(t.nowSetAside.total)} now set aside, ${fmt(t.otherChanges.total)} other)` : ''}. Worked out in ${fmt(t.ms)} ms.</p>`
    + ways.filter(([k]) => t[k].total).map(([k, l]) => `<details class="fs"><summary>${l}<span class="sum">${t[k].total > t[k].examples.length ? `showing ${t[k].examples.length} of ${fmt(t[k].total)}` : fmt(t[k].total)}</span></summary><div class="fs-body">${rows(t[k].examples)}</div></details>`).join('')
    + (t.setAsideEarlier?.total ? `<details class="fs"><summary>Set aside earlier as not computing work, with the word in the title<span class="sum">${t.setAsideEarlier.total > t.setAsideEarlier.examples.length ? `showing ${t.setAsideEarlier.examples.length} of ${fmt(t.setAsideEarlier.total)}` : fmt(t.setAsideEarlier.total)}</span></summary><div class="fs-body"><p class="fine" style="margin:0 0 6px">${esc(t.setAsideEarlier.note)}</p>${t.setAsideEarlier.examples.map(x => `<div class="alert-row"><span>${esc(x.company)} · ${esc(x.title)}</span></div>`).join('')}</div></details>` : '')
    + '</div>';
}
const wireTry = el => $$('[data-open]', el).forEach(r => r.onclick = () => openRoleFrom(r.dataset.open));
// out: a selector or the element itself (a saved rule's row passes its own box)
async function tryChange(change, out) { const box = typeof out === 'string' ? $(out) : out; if (!box) return; box.innerHTML = '<p class="muted small" style="margin:8px 0 0">Working it out over every stored role…</p>'; try { const t = await api('/api/yours/try', { method: 'POST', body: JSON.stringify(change) }); box.innerHTML = tryHtml(t); wireTry(box); } catch (e) { box.innerHTML = `<p class="small" style="margin:8px 0 0">${esc(e.message)}</p>`; } }
const BASE_HINT = {
  place: 'Roles only in countries where you may not work.', gradyear: 'Roles that take people graduating in other years.', workright: 'Roles that need the right to work somewhere you may not.',
  citizen: 'Roles that need a citizenship or a clearance your profile does not name.', degree: 'Roles that require a higher degree than yours.', language: 'Roles that require a language your profile does not list.',
  years: 'Roles asking for more years than yours plus the number set in How roles are chosen', senior: 'Titles that state no years.', overqualified: 'Roles below your experience, when you are not studying.',
  title: 'Titles with a word from your list in How roles are chosen.', enrolled: 'Internships that ask you to still be studying.', kind: 'Kinds of work you put in Not for me.',
  notcs: 'Roles you marked Not computing work.', skills: 'Never an internship or entry-level role.', unpaid: 'Only while Hide unpaid roles is on, in How roles are chosen.', computing: 'A role whose kind of work is unclear.',
  grades: 'A required grade above the one on your profile, on the same scale; other scales are a close call.', programme: 'Returnships, and school-leaver programmes that rule out graduates.', start: 'Roles that want someone now, while you are studying.',
  mykinds: 'Only while Only my kinds is on, in How roles are chosen.',
};
const numIn = (k, v) => `<input type="number" min="0" max="60" step="1" data-num="${k}" value="${v}" aria-label="${esc(k)}" style="width:64px">`;
function baseNumbersHtml(id, n) {
  if (id === 'senior') return `<span class="unit">Senior, lead, staff: set aside under ${numIn('seniorFrom', n.seniorFrom)} a close call until ${numIn('seniorTo', n.seniorTo)} years</span><span class="unit">Director, head of, principal: under ${numIn('topFrom', n.topFrom)} until ${numIn('topTo', n.topTo)} years</span>`;
  if (id === 'overqualified') return `<span class="unit">Internships from ${numIn('internFrom', n.internFrom)} entry-level titles from ${numIn('entryFrom', n.entryFrom)} years of paid work</span>`;
  if (id === 'skills') return `<span class="unit">Requires at least ${numIn('skillsMin', n.skillsMin)} skills and you list none</span>`;
  if (id === 'years') return `<span class="unit">Now ${fmt(n.yearsAbove)} year${n.yearsAbove === 1 ? '' : 's'} above yours. <a class="link" href="#" data-to="chooseCard">Change it</a></span>`;
  return '';
}
function paintYours() {
  const d = YR.d; if (!d) return;
  const open = (S.meta.profiles || []).find(x => x.active)?.label || 'Me';
  for (const id of ['kwWho', 'baseWho']) $('#' + id).textContent = `For ${open}`;
  for (const [list, box, n] of [['also', '#kwAlso', '#kwAlsoN'], ['never', '#kwNever', '#kwNeverN']]) {
    $(box).innerHTML = d[list].map((w, i) => `<span class="chip"><span class="v">${esc(w)}</span><button type="button" data-kwrm="${list}" data-idx="${i}" title="Remove ${esc(w)}" aria-label="Remove ${esc(w)}">${ic('x')}</button></span>`).join('') || '<span class="muted small">None</span>';
    $(n).textContent = d[list].length ? `${fmt(d[list].length)} keyword${d[list].length === 1 ? '' : 's'}` : list === 'also' ? 'Roles with these words are shown even if they are not computing work.' : 'Roles with these words are set aside.';
  }
  $('#rulesLimits').textContent = d.limits;
  $('#ruleList').innerHTML = d.rules.length ? d.rules.map((r, i) => `<div class="pref" data-rule="${esc(r.id)}"><span><b>${esc(r.name)}</b><small>${esc(ruleText(r))}${r.by && r.by.startsWith('agent:') ? ` Made by your agent (${esc(r.by.slice(6))}).` : ''}</small><span class="rule-acts"><button type="button" class="link small" data-ract="try">Try it</button> · <button type="button" class="link small" data-ract="edit">Edit</button> · <button type="button" class="link small" data-ract="up" ${i ? '' : 'disabled'}>Up</button> · <button type="button" class="link small" data-ract="down" ${i < d.rules.length - 1 ? '' : 'disabled'}>Down</button> · <button type="button" class="link small danger" data-ract="del">Delete</button></span><span data-rtry></span></span><input type="checkbox" class="switch" data-ract="on" ${r.on !== false ? 'checked' : ''} aria-label="Rule ${esc(r.name)} on"></div>`).join('') : '<p class="muted small" style="margin:0">No rules yet. A rule says: if a role has this, and not that, then do this.</p>';
  $$('#ruleList [data-rtry]').forEach(el => wireTry(el));
  const off = r => !r.on;
  $('#baseRows').innerHTML = d.base.map(r => `<div class="pref${['senior', 'overqualified'].includes(r.id) ? ' stack' : ''}" data-base="${esc(r.id)}"><span><b>${esc(r.label)}</b><small>${esc(BASE_HINT[r.id] || '')}${off(r) && r.offSince ? ` Off since ${esc(new Date(r.offSince).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }))}.` : ''}</small>${baseNumbersHtml(r.id, d.numbers)}</span><input type="checkbox" class="switch" data-baseon="${esc(r.id)}" ${r.on ? 'checked' : ''} aria-label="${esc(r.label)}"></div>`).join('')
    + `<div class="pref"><span><b>Close calls in For you</b><small>After this many days they stay in Jobs only.</small></span><span class="unit">${numIn('closeDays', d.numbers.closeDays)}days</span></div>`
    + d.fixed.map(r => `<div class="pref"><span><b>${esc(r.label)}</b><small>Never shown as open, whatever a rule or keyword says.</small></span><span class="tag">Always</span></div>`).join('');
  paintRuleEdit(); hydrateIcons($('#kwCard')); hydrateIcons($('#rulesCard'));
}
// keywords: Enter adds, the cross removes, Try it shows what the words would do before they are added
for (const [list, inp] of [['also', '#kwAlsoIn'], ['never', '#kwNeverIn']]) $(inp).addEventListener('keydown', e => {
  if (e.key !== 'Enter') return; e.preventDefault(); const v = $(inp).value.trim(); if (!v || !YR.d) return;
  yoursSet({ what: 'keywords', list, words: [...YR.d[list], ...v.split(',')] }, '#kwMsg').then(ok => { if (ok) { $(inp).value = ''; $('#kwTry').innerHTML = ''; } });
});
$('#kwCard').addEventListener('click', e => {
  const rm = e.target.closest('[data-kwrm]'); if (rm && YR.d) { const l = rm.dataset.kwrm; yoursSet({ what: 'keywords', list: l, words: YR.d[l].filter((_, i) => i !== Number(rm.dataset.idx)) }, '#kwMsg'); return; }
  const t = e.target.closest('[data-kwtry]'); if (!t) return; const l = t.dataset.kwtry; const v = $(l === 'also' ? '#kwAlsoIn' : '#kwNeverIn').value.trim();
  if (!v) { $('#kwMsg').textContent = 'Type a word or phrase first, then Try it.'; return; }
  tryChange({ [l]: v.split(',') }, '#kwTry');
});
// rules: switch, order, delete, edit and try, from the list
$('#ruleList').addEventListener('click', async e => {
  const b = e.target.closest('[data-ract]'); const row = e.target.closest('[data-rule]'); if (!b || !row || !YR.d) return;
  const id = row.dataset.rule; const i = YR.d.rules.findIndex(r => r.id === id); const a = b.dataset.ract;
  if (a === 'on') return yoursSet({ what: 'switchRule', id, on: b.checked }, '#ruleMsg');
  if (a === 'try') return tryChange({ rule: YR.d.rules[i] }, row.querySelector('[data-rtry]'));
  if (a === 'edit') { YR.edit = structuredClone(YR.d.rules[i]); YR.json = false; paintRuleEdit(); $('#ruleEdit').scrollIntoView({ block: 'nearest' }); return; }
  if (a === 'del') { const r = YR.d.rules[i]; if (await yoursSet({ what: 'deleteRule', id }, '#ruleMsg')) toast(`Deleted the rule “${r.name}”`, { undo: () => yoursSet({ what: 'rule', rule: r }, '#ruleMsg').then(() => { const ids = YR.d.rules.map(x => x.id).filter(x => x !== r.id); ids.splice(i, 0, r.id); yoursSet({ what: 'order', ids }, '#ruleMsg'); }) }); return; }
  const ids = YR.d.rules.map(r => r.id); const j = a === 'up' ? i - 1 : i + 1; if (j < 0 || j >= ids.length) return; [ids[i], ids[j]] = [ids[j], ids[i]];
  yoursSet({ what: 'order', ids }, '#ruleMsg');
});
$('#ruleNew').onclick = () => { YR.edit = { name: '', match: 'all', if: [{ fact: 'title', op: 'any', value: [] }], unless: [], then: [{ do: 'aside' }] }; YR.json = false; paintRuleEdit(); $('#ruleEdit').scrollIntoView({ block: 'nearest' }); $('#ruleEdit [data-e="name"]')?.focus(); };
// the editor: a form, or the rule's plain JSON (RULES-FORMAT.md) for editing by hand
function condRow(c, key, i) {
  const f = YR.d.facts[c.fact] || YR.d.facts.title; const ops = Object.entries(f.ops);
  const noVal = ['stated', 'notStated', 'haveAll'].includes(c.op);
  let val = '';
  if (noVal) val = '';
  else if (f.kind === 'bool') val = `<select data-e="${key}.${i}.value" aria-label="Value"><option value="true" ${c.value === true ? 'selected' : ''}>yes</option><option value="false" ${c.value === false ? 'selected' : ''}>no</option></select>`;
  else if (f.kind === 'pick') val = `<select data-e="${key}.${i}.value" aria-label="Value">${f.options.map(o => `<option ${c.value === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
  else if (f.kind === 'num') val = `<input type="number" min="0" step="1" data-e="${key}.${i}.value" value="${esc(c.value ?? '')}" aria-label="Value" style="width:90px">`;
  else val = `<input data-e="${key}.${i}.value" value="${esc(valText(c))}" placeholder="${f.options ? esc(f.options.slice(0, 3).join(', ')) : c.fact === 'view' ? esc(YR.d.views.map(v => v.name).slice(0, 2).join(', ')) : 'separated by commas'}" aria-label="Values, separated by commas" style="max-width:none;flex:1" ${f.options ? `list="dl-${c.fact}"` : ''}>${f.options ? `<datalist id="dl-${c.fact}">${f.options.map(o => `<option value="${esc(o)}">`).join('')}</datalist>` : ''}`;
  return `<div class="inline-form rule-cond"><select data-e="${key}.${i}.fact" aria-label="Fact">${Object.entries(YR.d.facts).map(([k, x]) => `<option value="${k}" ${k === c.fact ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select><select data-e="${key}.${i}.op" aria-label="How">${ops.map(([k, l]) => `<option value="${k}" ${k === c.op ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>${val}<button type="button" class="btn sm ghost" data-rm="${key}.${i}" aria-label="Remove">${ic('x')}</button></div>`;
}
function actRow(a, i) {
  const extra = a.do === 'alert' ? `<select data-e="then.${i}.loud" aria-label="Loudness">${Object.entries(LOUD_N).map(([k, l]) => `<option value="${k}" ${a.loud === k ? 'selected' : ''}>${l}</option>`).join('')}</select>` : a.do === 'label' ? `<input data-e="then.${i}.text" value="${esc(a.text || '')}" maxlength="40" placeholder="The label's words" aria-label="Label" style="max-width:none;flex:1">` : '';
  return `<div class="inline-form rule-cond"><select data-e="then.${i}.do" aria-label="Action">${Object.entries(YR.d.actions).map(([k, x]) => `<option value="${k}" ${k === a.do ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select>${extra}<button type="button" class="btn sm ghost" data-rm="then.${i}" aria-label="Remove">${ic('x')}</button></div>`;
}
function paintRuleEdit() {
  const box = $('#ruleEdit'); const r = YR.edit; box.hidden = !r; if (!r) { box.innerHTML = ''; return; }
  const body = YR.json ? `<label>The rule as plain JSON <span class="muted">(RULES-FORMAT.md in Lookout's folder says what each part means)</span><textarea data-json rows="14" spellcheck="false" style="font-family:var(--mono,monospace)">${esc(JSON.stringify(r, null, 2))}</textarea></label>`
    : `<label>Name<input data-e="name" value="${esc(r.name || '')}" maxlength="80" placeholder="No on-call roles"></label>
      <div class="sub-h">If <select data-e="match" aria-label="All or any"><option value="all" ${r.match !== 'any' ? 'selected' : ''}>all</option><option value="any" ${r.match === 'any' ? 'selected' : ''}>any</option></select> of these</div>
      ${r.if.map((c, i) => condRow(c, 'if', i)).join('')}<button type="button" class="link small" data-add="if">Add a condition</button>
      <div class="sub-h">And none of these</div>${(r.unless || []).map((c, i) => condRow(c, 'unless', i)).join('') || '<p class="muted small" style="margin:0">Nothing.</p>'}<button type="button" class="link small" data-add="unless">Add a condition</button>
      <div class="sub-h">Then</div>${r.then.map(actRow).join('')}<button type="button" class="link small" data-add="then">Add an action</button>`;
  box.innerHTML = `<div class="rule-edit" style="border-top:1px solid var(--line,#8884);margin-top:12px;padding-top:12px">${body}<div class="form-foot" style="margin-top:14px"><button type="button" class="btn primary" data-re="save">Save</button><button type="button" class="btn" data-re="try">Try it</button><button type="button" class="btn ghost" data-re="json">${YR.json ? 'Edit with the form' : 'Edit as JSON'}</button><button type="button" class="btn ghost" data-re="cancel">Cancel</button></div><div id="ruleTry"></div></div>`;
  hydrateIcons(box);
}
const FACT_DEFAULT = f => { const x = YR.d.facts[f]; return x.kind === 'bool' ? true : x.kind === 'pick' ? x.options[0] : x.kind === 'num' ? 0 : []; };
function editValue(path, raw) {
  const [k, i, field] = path.split('.'); const r = YR.edit;
  if (k === 'name' || k === 'match') { r[k] = raw; return false; }
  const item = r[k][Number(i)];
  if (field === 'fact') { item.fact = raw; item.op = Object.keys(YR.d.facts[raw].ops)[0]; item.value = FACT_DEFAULT(raw); return true; }
  if (field === 'op') { item.op = raw; if (['stated', 'notStated', 'haveAll'].includes(raw)) delete item.value; else if (item.value === undefined) item.value = FACT_DEFAULT(item.fact); return true; }
  if (field === 'do') { r.then[Number(i)] = raw === 'alert' ? { do: raw, loud: 'default' } : raw === 'label' ? { do: raw, text: '' } : { do: raw }; return true; }
  if (field === 'loud' || field === 'text') { item[field] = raw; return false; }
  const f = YR.d.facts[item.fact];
  item.value = f.kind === 'num' ? (raw === '' ? null : Number(raw)) : f.kind === 'bool' ? raw === 'true' : f.kind === 'pick' ? raw : raw.split(',').map(s => s.trim()).filter(Boolean);
  if (item.fact === 'view') item.value = item.value.map(n => YR.d.views.find(v => v.name.toLowerCase() === n.toLowerCase())?.id || n);
  return false;
}
$('#ruleEdit').addEventListener('change', e => { const p = e.target.dataset?.e; if (p && editValue(p, e.target.value)) paintRuleEdit(); });
$('#ruleEdit').addEventListener('input', e => { const p = e.target.dataset?.e; if (p && e.target.tagName === 'INPUT') editValue(p, e.target.value); });
function ruleFromEditor() {
  if (!YR.json) return YR.edit;
  try { return JSON.parse($('#ruleEdit [data-json]').value); } catch (e) { $('#ruleMsg').textContent = `That is not valid JSON: ${e.message}`; return null; }
}
$('#ruleEdit').addEventListener('click', async e => {
  const add = e.target.closest('[data-add]'); const rm = e.target.closest('[data-rm]'); const act = e.target.closest('[data-re]');
  if (add) { const k = add.dataset.add; (YR.edit[k] ||= []).push(k === 'then' ? { do: 'label', text: '' } : { fact: 'text', op: 'any', value: [] }); paintRuleEdit(); return; }
  if (rm) { const [k, i] = rm.dataset.rm.split('.'); YR.edit[k].splice(Number(i), 1); paintRuleEdit(); return; }
  if (!act) return; const a = act.dataset.re;
  if (a === 'cancel') { YR.edit = null; paintRuleEdit(); $('#ruleMsg').textContent = ''; return; }
  if (a === 'json') { const r = ruleFromEditor(); if (!r) return; YR.edit = r; YR.json = !YR.json; paintRuleEdit(); return; }
  const r = ruleFromEditor(); if (!r) return;
  if (a === 'try') return tryChange({ rule: r }, '#ruleTry');
  if (a === 'save' && await yoursSet({ what: 'rule', rule: r }, '#ruleMsg')) { YR.edit = null; paintRuleEdit(); }
});
// Lookout's rules: a switch per rule, and its numbers
$('#baseCard').addEventListener('change', e => {
  const sw = e.target.closest('[data-baseon]'); if (sw) return yoursSet({ what: 'base', id: sw.dataset.baseon, on: sw.checked }, '#baseMsg');
  const n = e.target.closest('[data-num]'); if (n) { if (n.value.trim() === '') { $('#baseMsg').textContent = 'Give it a number.'; return; } yoursSet({ what: 'number', key: n.dataset.num, value: Number(n.value) }, '#baseMsg'); }
});
// What your agent changed: newest first, a page of 50 at a time, each with an Undo
async function renderAgentChanges(pg = YR.page) {
  const from = YR.from === 'tuning' ? 'tuning' : '';
  let d; try { d = await api(`/api/agent-changes?page=${pg}&per=50${from ? '&from=tuning' : ''}`); } catch { return; }
  YR.page = d.page; $('#agChN').textContent = d.total ? `${fmt(d.total)} change${d.total === 1 ? '' : 's'}${from ? ' from tuning reviews' : ''}` : '';
  const short = v => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s.length > 140 ? `${s.slice(0, 139)}…` : s; };
  const valOf = (e, v) => (v && typeof v === 'object' && 'list' in v ? (v.list || []).join(', ') || 'none' : v && typeof v === 'object' && 'added' in v ? [v.added.length ? `added ${v.added.join(', ')}` : '', v.removed.length ? `removed ${v.removed.join(', ')}` : ''].filter(Boolean).join('; ') : v === null ? 'nothing' : v === true ? 'on' : v === false ? 'off' : v.name || short(v));
  const when = e => esc(new Date(e.at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }));
  // a change from a tuning review: the roles that supported it, with their quotes, one click away
  const tuned = e => `<details class="rec" data-chg="${esc(e.id)}"><summary style="flex-wrap:wrap;row-gap:8px"><span style="flex:1 1 260px"><b>${esc(e.what)}</b><small>From a tuning review${e.tuning?.by === 'you' ? ', applied by you' : ''}, ${when(e)}${e.profile ? ` · ${esc(e.profile)}` : ''}. Supported by ${plural(e.tuning?.roles?.length || 0, 'role')}: show them.</small></span>${e.undone ? '<span class="tag">Undone</span>' : '<button type="button" class="btn sm" data-undo>Undo</button>'}</summary>${tuneRoles(e.tuning?.roles || [])}</details>`;
  const head = from ? `<p class="fine" style="margin:0 0 6px">Only the changes tuning reviews made. <button type="button" class="link" data-from="">Show every change</button></p>` : '';
  $('#agChList').innerHTML = head + (d.total ? d.changes.map(e => e.fromTuning ? tuned(e) : `<div class="list-row" data-chg="${esc(e.id)}"><div><b>${esc(e.what)}</b><span>By ${esc(e.agent)}, ${when(e)}${e.profile ? ` · ${esc(e.profile)}` : ''}. Before: <span title="${esc(JSON.stringify(e.before))}">${esc(valOf(e, e.before))}</span>. After: <span title="${esc(JSON.stringify(e.after))}">${esc(valOf(e, e.after))}</span>.</span></div>${e.undone ? '<span class="tag">Undone</span>' : '<button type="button" class="btn sm" data-undo>Undo</button>'}</div>`).join('')
    + (d.pages > 1 ? `<div class="form-foot"><span class="muted small">Showing ${fmt((d.page - 1) * d.per + 1)} to ${fmt(Math.min(d.total, d.page * d.per))} of ${fmt(d.total)}</span><span style="flex:1"></span><button type="button" class="btn sm ghost" data-pg="${d.page - 1}" ${d.page > 1 ? '' : 'disabled'}>Newer</button><button type="button" class="btn sm ghost" data-pg="${d.page + 1}" ${d.more ? '' : 'disabled'}>Older</button></div>` : '')
    : `<p class="muted small" style="margin:0">${from ? 'No tuning review has changed anything yet.' : 'Your agent has not changed anything.'}</p>`);
}
/** The roles behind a change from a tuning review: each opens the role, with the words of its posting the review quoted. */
const tuneRoles = roles => `<div class="tune-roles">${roles.map(r => `<div class="alert-row"><span><a class="link" href="#job:${encodeURIComponent(r.id)}">${esc(r.title || 'A role')}</a>${r.company ? ` · ${esc(r.company)}` : ''}<small>“${esc(r.quote || '')}”</small></span></div>`).join('')}</div>`;
$('#agChList').addEventListener('click', async e => {
  const fr = e.target.closest('[data-from]'); if (fr) { YR.from = fr.dataset.from; return renderAgentChanges(1); }
  if (e.target.closest('[data-undo]') && e.target.closest('summary')) e.preventDefault(); // Undo inside a summary does not open it
  const pg = e.target.closest('[data-pg]'); if (pg) return renderAgentChanges(Number(pg.dataset.pg));
  const b = e.target.closest('[data-undo]'); if (!b) return; const id = b.closest('[data-chg]').dataset.chg;
  try { const r = await api('/api/agent-changes/undo', { method: 'POST', body: JSON.stringify({ id }) }); toast(`Undone: ${r.undone}`); await loadMeta(); renderSettings(); }
  catch (err) { toast(err.message, { ms: 9000 }); }
});

// Keeping the rules sharp (src/tuning.mjs): the four steps, the state line, the numbers so far, and the suggestions
async function renderTuning() {
  let d; try { d = await api('/api/tuning'); } catch { return; }
  S.tuning = d;
  $$('#tuneSeg button').forEach(b => b.classList.toggle('on', b.dataset.v === d.step));
  $('#tuneSaid').textContent = d.said;
  $('#tuneLine .dot').classList.toggle('on', d.state === 'on' || d.state === 'running');
  $('#tuneLine span:last-child').textContent = d.line;
  const st = d.stats; const last = d.lastReview;
  $('#tuneN').textContent = last ? `Last review ${repDay(last.at)} ${repTime(last.at)}` : '';
  $('#tuneStats').innerHTML = [['Reviews run', st.reviews], ['Changes proposed', st.proposed], ['Claims left out for their quote', st.discarded], ['Kept as suggestions', st.held], ['Applied', st.applied], ['Undone by you', st.undone]]
    .map(([k, v]) => `<div class="fact"><span>${k}</span><b>${fmt(v)}</b></div>`).join('')
    + (d.counting.length ? `<p class="fine" style="grid-column:1/-1;margin:0">Counting ${plural(d.counting.length, 'proposed change')}: each is applied once ${d.thresholds.roles} roles from ${d.thresholds.reviews} reviews support it, and goes after ${d.thresholds.expireDays} days with no new support.</p>` : '');
  $('#tuneSuggWrap').hidden = !d.suggestions.length;
  $('#tuneSugg').innerHTML = d.suggestions.map(x => `<details class="rec" data-key="${esc(x.key)}"><summary style="flex-wrap:wrap;row-gap:8px"><span style="flex:1 1 260px"><b>${esc(x.what)}</b><small>${esc(x.why || '')} ${plural(x.roles.length, 'role')} ${x.roles.length === 1 ? 'supports' : 'support'} it${x.against ? `, ${fmt(x.against)} go against it` : ''}: show them.</small></span><span style="display:flex;gap:6px;flex:none">${x.state === 'blocked' ? '<button type="button" class="btn sm" data-tw="allow">Allow again</button>' : '<button type="button" class="btn sm" data-tw="apply">Apply</button>'}<button type="button" class="btn sm ghost" data-tw="dismiss">Dismiss</button></span></summary>${tuneRoles(x.roles)}</details>`).join('');
  $('#tuneDevWrap').hidden = !d.forDeveloper.length;
  $('#tuneDev').innerHTML = d.forDeveloper.map(x => `<details class="rec" data-dev="${esc(x.id)}"><summary style="flex-wrap:wrap;row-gap:8px"><span style="flex:1 1 260px"><b>${esc(x.text)}</b><small>${esc(repDay(x.at))}. ${plural(x.roles.length, 'role')} ${x.roles.length === 1 ? 'shows' : 'show'} it: show ${x.roles.length === 1 ? 'it' : 'them'}.</small></span><span style="display:flex;gap:6px;flex:none"><button type="button" class="btn sm" data-tw="copy">Copy</button><button type="button" class="btn sm ghost" data-tw="dismiss">Dismiss</button></span></summary>${tuneRoles(x.roles)}</details>`).join('');
}
$$('#tuneSeg button').forEach(b => b.onclick = async () => {
  try { await api('/api/tuning/step', { method: 'POST', body: JSON.stringify({ step: b.dataset.v }) }); $('#tuneMsg').textContent = ''; } catch (e) { $('#tuneMsg').textContent = e.message; }
  renderTuning();
});
$('#tuneCard').addEventListener('click', async e => {
  if (e.target.closest('#tuneRecord')) { YR.from = 'tuning'; await renderAgentChanges(1); $('#agChCard').scrollIntoView({ block: 'start' }); return; }
  const b = e.target.closest('[data-tw]'); if (!b) return; e.preventDefault();
  const row = b.closest('[data-key],[data-dev]'); const what = b.dataset.tw;
  if (what === 'copy') { const x = S.tuning?.forDeveloper.find(y => y.id === row.dataset.dev); if (!x) return; const text = `${x.text}\n${x.roles.map(r => `- ${r.title} (${r.company}), role ${r.id}: "${r.quote}"`).join('\n')}`; try { await navigator.clipboard.writeText(text); $('#tuneMsg').textContent = 'Copied.'; } catch { $('#tuneMsg').textContent = 'Could not copy: select the text by hand.'; } return; }
  try {
    const r = await api('/api/tuning/suggestion', { method: 'POST', body: JSON.stringify(row.dataset.dev ? { dev: row.dataset.dev, what } : { key: row.dataset.key, what }) });
    $('#tuneMsg').textContent = r.applied ? `Applied: ${r.applied}. It can be undone in What your agent changed.` : r.held ? `Allowed again, and kept as a suggestion: ${r.held}` : what === 'allow' ? 'Allowed again: it is applied when reviews support it again.' : 'Dismissed.';
  } catch (err) { $('#tuneMsg').textContent = err.message; }
  renderTuning(); renderAgentChanges();
});

// a link to a Settings card from anywhere ("How roles are chosen", "Connect AI")
// It opens the card's group and scrolls to it; within Settings the jump is a step of its own (jumpInSettings).
document.addEventListener('click', e => {
  const t = e.target.closest?.('[data-to]'); if (!t) return; e.preventDefault();
  jumpInSettings(() => goToSetting(t.dataset.to)); // (goToSetting opens a guide section it lands on)
});

// ───────────────────────────────────────────── For you: the Jobs screen's list and detail, fed by Lookout's rules
// per: roles loaded at a time (50; the tests set a smaller page through localStorage to reach "Show more" on made-up data)
const FY = { data: null, items: [], page: 0, per: Number(ls.get('lk2.fyPer', 50)) || 50, loading: false, rule: null, stale: false };
/** The number beside For you in the sidebar: how many roles it holds now. */
const countForYou = () => api('/api/fit/foryou?per=1').then(d => { $('#nForYou').textContent = fmt(d.total); }).catch(() => { });
// For you's four sections, in order (R-4.6-10)
const FY_SECTIONS = ['Fit your profile, posted in the last 14 days', 'Close calls, posted in the last 14 days', 'Fit your profile, older or with no date', 'Not settled: two or more facts are open'];
/** A row's tag in For you and the set-aside lists: the outcome, and its one line (the open fact or the reason). */
function fyTag(j) {
  const r = j.out; if (!r) return '';
  const line = r.o === 'close' ? (r.notSettled ? r.open.map(x => x.line).join(' ') : r.open?.[0]?.line) : r.o === 'aside' || r.o === 'closed' ? r.why : (r.lines || [])[0] || '';
  return `<div class="r-tag">${outcomeTagHtml(r)}${r.labels ? ` ${labelChips(r)}` : ''}${j.followed ? ' <span class="tag">A company you follow</span>' : ''}${line ? ` <span class="muted small">${esc(line)}</span>` : ''}</div>`;
}
async function loadForYou(reset = true, all = false) {
  if (FY.loading) return; FY.loading = true; FY.stale = false;
  try {
    const q = n => { const p = new URLSearchParams({ page: String(n), per: String(all ? 200 : FY.per) }); if (FY.rule) p.set('rule', FY.rule.key); return '/api/fit/foryou?' + p; };
    if (reset || all) { FY.items = []; FY.page = 0; }
    let d;
    do { d = await api(q(all ? FY.page + 1 : FY.page + 1)); FY.items.push(...d.jobs); FY.page = d.page; } while (all && FY.items.length < d.total && d.jobs.length);
    if (all) FY.page = Math.ceil(FY.items.length / FY.per); // later pages of 50 follow on from here
    FY.data = d;
  } catch (e) { FY.data = null; if (S.view === 'foryou') $('#list').innerHTML = `<div class="empty"><div class="empty-in"><h3>Could not load For you</h3><p>${esc(e.message)}</p></div></div>`; return; }
  finally { FY.loading = false; }
  $('#nForYou').textContent = FY.rule ? $('#nForYou').textContent : fmt(FY.data.total);
  renderForYou();
}
function fyLine(d) {
  if (FY.rule) return `<span>Roles first seen in the last 7 days that ${esc(d.ruleSaid || FY.rule.label)}, with your settings as they are now: <b>${fmt(d.total)}</b>.</span><a class="link" id="fyBack" href="${esc(NAV.asideFrom || '#foryou')}">Back to ${esc(placeName(NAV.asideFrom || '#foryou'))}</a>`;
  const by = d.by || {}; const close = (by.close || 0) + (by.notSettled || 0);
  return `<span><b>${fmt(by.fit || 0)}</b> role${by.fit === 1 ? '' : 's'} fit your profile and <b>${fmt(close)}</b> ${close === 1 ? 'is a close call' : 'are close calls'}, from ${fmt(d.onFile || 0)} on file. Close calls are roles Lookout’s rules cannot settle; those posted more than 14 days ago are in Jobs only, so For you holds <b>${fmt(d.total || 0)}</b>.</span><a class="link" href="#jobs">Every role is in Jobs</a><button type="button" class="link" data-to="chooseCard">Why roles were left out</button>`;
}
/** One banner per profile fact a rule needed and did not have (R-4.5-21), never a line on every role. */
function fyBanners(d) {
  if (FY.rule || !d.banners?.length) return '';
  return d.banners.map(b => `<p class="ai-note"><i data-i="info"></i><span><b>${esc(b.text)}</b>${b.fact === 'country' ? ' Add it and Lookout leaves out roles you cannot work in.' : ''} <button type="button" class="link" data-to="profileForm">Open Profile</button></span></p>`).join('');
}
function fyEmpty(d) {
  const icon = `<svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" style="color:var(--text3)" aria-hidden="true">${ICONS.foryou}</svg>`;
  if (FY.rule) return `<div class="empty-box">${icon}<h3>None of those now</h3><p>No role first seen in the last 7 days is set aside by this rule with your settings as they are now.</p><div class="form-foot" style="justify-content:center"><a class="btn primary" id="fyBack2" href="${esc(NAV.asideFrom || '#foryou')}">Back to ${esc(placeName(NAV.asideFrom || '#foryou'))}</a></div></div>`;
  return `<div class="empty-box">${icon}<h3>Nothing fits yet</h3><p>No role on file fits your profile, and none is a close call from the last 14 days. New roles are checked as each scan finds them, every few minutes.${d.hasSkills ? '' : ' Add your skills and Lookout says how many of each role’s skills you have.'}</p><div class="form-foot" style="justify-content:center"><a class="btn primary" href="#jobs">See every role in Jobs</a><button type="button" class="btn" data-to="chooseCard">How roles are chosen</button></div></div>`;
}
/**
 * "From companies you follow" (R-4.6-17, D16): after the main sections, the followed companies' fits first, then their
 * other roles at your level, each with its reason; a choice inside it: all roles, or fits only. Its rows join the list's
 * entries so they open and move by keyboard like any other.
 */
function fyFollow(d, row) {
  const f = d.follow; if (FY.rule || !f) return '';
  const es = byCompany(f.jobs); entries = [...(entries || []), ...es]; current = entries.flatMap(e => e.roles);
  const seg = `<div class="seg" id="fySeg" role="group" aria-label="What this section holds"><button type="button" data-v="all" class="${f.show === 'all' ? 'on' : ''}">All roles</button><button type="button" data-v="fits" class="${f.show === 'fits' ? 'on' : ''}">Fits only</button></div>`;
  const said = f.show === 'all' ? `${fmt(f.fits)} fit${f.fits === 1 ? 's' : ''} your profile; the others are these companies’ other roles at your level, each with its reason.` : `${fmt(f.fits)} fit${f.fits === 1 ? 's' : ''} your profile.`;
  return `<div class="grp" data-g="s4"><span>From companies you follow</span><b>${fmt(f.total)}</b></div><div class="fy-follow"><p class="fine" style="margin:0">${said}</p>${seg}</div>`
    + (es.length ? `<div class="fy-followed">${es.map(e => entryHtml(e, row)).join('')}</div>` : `<p class="muted small" style="padding:0 22px">${f.show === 'fits' ? 'None of their roles fits your profile now.' : 'None of their roles is at your level now.'}</p>`);
}
function renderForYou() {
  if (S.view !== 'foryou') return;
  const d = FY.data; if (!d) return;
  $('#viewTitle').textContent = FY.rule ? 'Set aside' : 'For you'; $('#viewCount').textContent = fmt(d.total);
  $('#fyLine').innerHTML = fyLine(d);
  // in the order the server gave (R-4.6-10); each company is one entry, led by its best role and placed where that role
  // sorts, under its section's heading (R-4.3-06)
  const row = j => rowHtml(j, { tag: fyTag(j) });
  let html = fyBanners(d);
  if (FY.items.length) {
    entries = byCompany(FY.items); current = entries.flatMap(e => e.roles); S.arrived = null;
    let last = null;
    for (const e of entries) {
      const s = FY.rule ? null : e.roles[0].out?.sec ?? 0;
      if (s !== null && s !== last) { last = s; html += `<div class="grp" data-g="s${s}"><span>${FY_SECTIONS[s]}</span><b>${fmt(d.sections?.[s] ?? 0)}</b></div>`; }
      html += entryHtml(e, row);
    }
    const left = d.total - FY.items.length;
    if (left > 0) html += `<div class="fy-more"><span class="muted">Showing ${fmt(FY.items.length)} of ${fmt(d.total)}</span><button class="btn" id="fyMore">Show ${fmt(Math.min(FY.per, left))} more</button><button class="btn ghost" id="fyAll">Show all ${fmt(d.total)}</button></div>`;
  } else { entries = []; current = []; html += fyEmpty(d); }
  html += fyFollow(d, row);
  $('#list').innerHTML = html; hydrateIcons($('#list'));
  $$('#fySeg button').forEach(b => b.onclick = async () => { try { await api('/api/fit', { method: 'POST', body: JSON.stringify({ set: { followRoles: b.dataset.v } }) }); loadForYou(true); } catch (e) { toast(e.message); } });
  $('#fyMore')?.addEventListener('click', () => loadForYou(false));
  $('#fyAll')?.addEventListener('click', () => loadForYou(true, true));
  for (const b of [$('#fyBack'), $('#fyBack2')]) b?.addEventListener('click', e => { e.preventDefault(); goBackTo(NAV.asideFrom || '#foryou'); });
  if (!S.sel) renderBriefing();
}
$('#aiTest').onclick = async () => { $('#aiMsg').textContent = 'Checking…'; try { const r = await api('/api/ai/test', { method: 'POST' }); $('#aiMsg').textContent = `The key works: ${r.displayName || r.model}`; } catch (e) { $('#aiMsg').textContent = e.message; } };
$('#testPush').onclick = async () => { $('#pushMsg').textContent = 'Sending…'; try { await api('/api/test-push', { method: 'POST' }); $('#pushMsg').textContent = 'Sent'; } catch (e) { $('#pushMsg').textContent = e.message; } };
$('#liForm').onsubmit = async e => {
  e.preventDefault(); const f = e.target;
  const linkedinSearches = f.searches.value.split('\n').map(l => l.split('|').map(x => x.trim())).filter(p => p[0]).map(p => ({ keywords: p[0], location: p[1] || 'Worldwide', remote: /^remote$/i.test(p[2] || '') }));
  await api('/api/settings', { method: 'POST', body: JSON.stringify({ linkedinSearches }) });
  const liOn = S.meta.settings.experimental?.linkedin === true;
  $('#liMsg').textContent = !liOn ? 'Saved. Nothing is read until LinkedIn is switched on in Sources, Experimental sources' : linkedinSearches.length ? `Saved. Checking ${linkedinSearches.length} search${linkedinSearches.length > 1 ? 'es' : ''} now` : 'Saved. No searches, so nothing is read from LinkedIn'; await loadMeta();
};
// LinkedIn is an experimental source (EXPERIMENTAL.md): while its switch is off, its card says so and where to turn it on
function renderLiOff() { $('#liOff').hidden = S.meta?.settings?.experimental?.linkedin === true; }
$('#liOffGo').onclick = () => goToSetting('srcCard');
// ───────────────────────────────────────────── profile, résumé, profiles
const P = { dirty: false, skills: [], manual: [], resumeSkills: [], resume: null, for: null }; // the profile being edited
// Sorts links into the GitHub / LinkedIn / site / other boxes (the server does the same for old profiles; kept in
// step with sortLinks in src/scan.mjs). Each item is an address, or { url, place } as the résumé reader gives it.
// With a place, only a link from the contact block ('contact') or one labelled as a site ('site') can be your
// site. With none, a project's page (a path on github.io, vercel.app…, an app store) is never taken for it.
const NOT_SITE = /(^|\.)(github\.com|linkedin\.com|leetcode\.com|kaggle\.com|huggingface\.co|stackoverflow\.com|medium\.com|dev\.to|behance\.net|dribbble\.com|devpost\.com|gitlab\.com|x\.com|twitter\.com|instagram\.com|youtube\.com|codeforces\.com|codechef\.com|hackerrank\.com)$/;
const PROJECT_HOST = /(^|\.)(github\.io|gitlab\.io|vercel\.app|netlify\.app|pages\.dev|web\.app|firebaseapp\.com|herokuapp\.com|onrender\.com|fly\.dev|railway\.app|surge\.sh|glitch\.me|replit\.app|streamlit\.app|azurewebsites\.net|appspot\.com)$/;
const STORE = /^(play\.google\.com|apps\.apple\.com|itunes\.apple\.com|chromewebstore\.google\.com|chrome\.google\.com|addons\.mozilla\.org|marketplace\.visualstudio\.com|apps\.microsoft\.com|npmjs\.com|pypi\.org|pub\.dev|crates\.io|devpost\.com|producthunt\.com)$/;
const projectPage = (h, path) => STORE.test(h) || (PROJECT_HOST.test(h) && path.replace(/\/+$/, '') !== '');
function sortLinks(list) {
  const out = { github: '', linkedin: '', portfolio: '', other: [] }; const rest = [];
  for (const item of list) {
    const raw = item && typeof item === 'object' ? item.url : item, place = item && typeof item === 'object' ? item.place || '' : '';
    let u; try { u = new URL(/^https?:/i.test(raw) ? raw : `https://${raw}`); } catch { continue; } const h = u.hostname.replace(/^www\./, ''); const s = u.href.replace(/\/$/, '');
    if (h === 'github.com' && u.pathname.split('/').filter(Boolean).length === 1 && !out.github) out.github = s;
    else if (/(^|\.)linkedin\.com$/.test(h) && /\/in\//.test(u.pathname) && !out.linkedin) out.linkedin = s.replace(/[?#].*$/, '');
    else if (!rest.some(r => r.u === s)) {
      // how good a candidate for "Your site" it is: labelled 4, in the contact block 3 (2 if it is a project's page), no place given 1, never 0
      const rank = NOT_SITE.test(h) ? 0 : place === 'site' ? 4 : place === 'contact' ? (projectPage(h, u.pathname) ? 2 : 3) : place ? 0 : projectPage(h, u.pathname) ? 0 : 1;
      rest.push({ u: s, rank });
    }
  }
  const best = rest.reduce((b, r) => (r.rank > (b?.rank ?? 0) ? r : b), null);
  if (best) out.portfolio = best.u;
  out.other = rest.filter(r => r !== best).map(r => r.u);
  return out;
}
const lvlOf = v => v >= 0.75 ? 'strong' : v >= 0.45 ? 'working' : 'familiar';
// (roleLine, eduLine, projectLine: how a job, an education entry and a project are written as profile lines, public/person.mjs)
function renderProfile() {
  const list = S.meta.profiles || []; const active = list.find(x => x.active) || list[0] || { id: 'p1', label: 'Me' };
  $('#profSel').innerHTML = list.map(x => `<option value="${esc(x.id)}" ${x.active ? 'selected' : ''}>${esc(x.label)}</option>`).join('');
  $('#profDel').disabled = list.length < 2;
  const p = profile(); const f = $('#profileForm');
  if (P.for && P.for !== active.id) { $('#cvMsg').textContent = ''; P.read = null; P.suggest = []; renderRead(); } // another profile: the last read was not its résumé
  if (renderProfile.tplFor !== active.id) { renderProfile.tplFor = active.id; loadCvTemplate(); loadSource(); } // each profile has its own CV template and source résumé
  if (!P.dirty || P.for !== active.id) {
    P.for = active.id; P.dirty = false; P.skills = [...(p.skills || [])]; P.manual = [...(p.manualSkills || [])]; P.resumeSkills = [...(p.resumeSkills || [])]; P.resume = p.resume || null; P.linkedin = null;
    countryOptions(f, p.country);
    for (const k of ['name', 'headline', 'email', 'phone', 'pitch', 'degree', 'github', 'linkedin', 'portfolio', 'country', 'city']) f[k].value = p[k] || '';
    for (const k of ['mayWorkIn', 'needsSponsorIn', 'citizenship', 'languages']) if (f[k]) f[k].value = (p[k] || []).join(', ');
    for (const k of cvShowKeys()) f[`cvShow_${k}`].checked = (p.cvShow || {})[k] !== false; // On my CV, show: all on unless switched off
    P.cvChooser = p.cvChooser || 'agent'; showCvChooser(P.cvChooser);
    f.cvDelete.checked = p.cvDelete === true; // off unless switched on: tailored CVs are kept
    f.otherLinks.value = (p.otherLinks || []).join('\n'); f.rescan.checked = !!p.rescan;
    f.yearsExp.value = p.yearsExp ?? ''; f.gradYear.value = p.gradYear ?? '';
    f.education.value = (p.education || []).join('\n'); f.experience.value = (p.experience || []).join('\n');
    f.projects.value = (p.projects || []).join('\n');
    P.entries = p.entries || null;
  }
  renderYearsFrom(); renderPickers(); renderEdu();
  $('#cvNote').textContent = P.resume ? `Last read: ${P.resume.file || 'pasted text'}, ${agoLong(Date.parse(P.resume.at))}` : '';
  renderSkillChips(); renderScan();
}
/** "Country you live in" is a list of the countries Lookout knows (R-4.4-06); a country typed before the list existed and
 * not in it stays shown as typed, and no rule reads it until one from the list is chosen. */
function countryOptions(f, cur) {
  const sel = f.country; if (sel?.tagName !== 'SELECT') return;
  const odd = cur && !countryName(cur) ? `<option value="${esc(cur)}">${esc(cur)} (not in the list)</option>` : '';
  sel.innerHTML = `<option value="">Not set</option>${odd}${COUNTRY_NAMES.map(c => `<option>${esc(c)}</option>`).join('')}`;
}
// ── one kind of picker in Profile (decided 2026-12-11): "My citizenship" is the same dropdown as the country; the
// countries you may also work in and your languages are chips, each removable, with a dropdown that adds one. The
// stored lists do not change: they are kept, comma-joined, in the hidden inputs the form saves.
const pickList = name => String($('#profileForm')[name].value || '').split(/[,;\n]/).map(s => s.trim()).filter(Boolean);
const pickSet = (name, list) => { const f = $('#profileForm'); const seen = new Set(); f[name].value = list.filter(x => { const k = x.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }).join(', '); P.dirty = true; renderPickers(); };
const pickChips = (name, list, label) => list.map(x => `<span class="chip tech"><span class="v">${esc(x)}</span><button type="button" data-pick-rm="${esc(name)}" data-v="${esc(x)}" title="Remove ${esc(x)}" aria-label="Remove ${esc(x)} from ${esc(label)}">${ic('x')}</button></span>`).join('');
function renderPickers() {
  const f = $('#profileForm'); if (!f || !$('#citizenSel')) return;
  const cz = pickList('citizenship'); const first = cz[0] || '';
  const odd = first && !COUNTRY_NAMES.includes(countryName(first) || '') ? `<option value="${esc(first)}">${esc(first)} (not in the list)</option>` : '';
  $('#citizenSel').innerHTML = `<option value="">Not stated</option>${odd}${COUNTRY_NAMES.map(c => `<option>${esc(c)}</option>`).join('')}`;
  $('#citizenSel').value = countryName(first) || first;
  // a second citizenship saved before stays, shown as a chip under the dropdown
  $('#citizenMore').innerHTML = cz.length > 1 ? pickChips('citizenship', cz.slice(1), 'your citizenships') : '';
  const may = pickList('mayWorkIn'); const home = countryName(f.country.value) || '';
  $('#mayWorkChips').innerHTML = pickChips('mayWorkIn', may, 'the countries you may also work in');
  $('#mayWorkAdd').innerHTML = `<option value="">${may.length ? 'Add another country' : 'Add a country'}</option>${COUNTRY_NAMES.filter(c => c !== home && !may.some(m => (countryName(m) || m) === c)).map(c => `<option>${esc(c)}</option>`).join('')}`;
  // where you need a sponsor: "Every other country" is one pick, and after it only a country you may work in can still be added
  const need = pickList('needsSponsorIn'), every = need.includes(EVERY_OTHER); const w = workPlaces({ country: home, mayWorkIn: may, citizenship: cz, needsSponsorIn: need });
  $('#sponsorChips').innerHTML = pickChips('needsSponsorIn', need, 'the countries where you need visa sponsorship');
  $('#sponsorAdd').innerHTML = `<option value="">${need.length ? 'Add another country' : 'Add a country'}</option>${every ? '' : `<option>${EVERY_OTHER}</option>`}${COUNTRY_NAMES.filter(c => !need.includes(c) && (!every || w.work.includes(c))).map(c => `<option>${esc(c)}</option>`).join('')}`;
  $('#worksSay').textContent = worksSay(w);
  const langs = pickList('languages');
  $('#langChips').innerHTML = pickChips('languages', langs, 'your languages');
  $('#langAdd').innerHTML = `<option value="">${langs.length ? 'Add another language' : 'Add a language'}</option>${LANGUAGES.filter(l => !langs.some(x => x.toLowerCase() === l.toLowerCase())).map(l => `<option>${esc(l)}</option>`).join('')}<option value="__other">Other…</option>`;
  for (const id of ['#citizenMore', '#mayWorkChips', '#sponsorChips', '#langChips']) hydrateIcons($(id));
}
/** What application forms are told about work permission, in one sentence, so nobody has to guess it from the lists. */
function worksSay({ work, opened, sponsor }) {
  if (!work.length && !sponsor.length) return 'Application forms ask where you may work and whether you need sponsorship. Set the country you live in and Lookout can answer for you.';
  const and = l => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`); const every = sponsor.includes(EVERY_OTHER), named = sponsor.filter(c => c !== EVERY_OTHER);
  const may = work.filter(c => !opened.includes(c)).map(theCountry); if (opened.length) may.push(`the ${opened.length} other countries your citizenship opens`);
  const need = [...named.map(theCountry), ...(every ? ['every other country'] : [])];
  return `On application forms, Lookout answers that you ${[may.length && `may work in ${and(may)}`, need.length && `need sponsorship in ${and(need)}`].filter(Boolean).join(may.length > 1 || need.length > 1 ? ', and ' : ' and ')}.${every ? '' : ' Questions about any other country are left to you.'}`;
}
$('#citizenSel').onchange = e => { const rest = pickList('citizenship').slice(1); pickSet('citizenship', e.target.value ? [e.target.value, ...rest] : rest); };
$('#mayWorkAdd').onchange = e => { if (e.target.value) pickSet('mayWorkIn', [...pickList('mayWorkIn'), e.target.value]); };
$('#sponsorAdd').onchange = e => { if (e.target.value) pickSet('needsSponsorIn', [...pickList('needsSponsorIn'), e.target.value]); };
$('#profileForm').country.addEventListener('change', () => renderPickers());
$('#langAdd').onchange = e => {
  const v = e.target.value; if (!v) return;
  if (v === '__other') { $('#langOther').hidden = false; $('#langOtherAdd').hidden = false; $('#langOther').focus(); return; }
  pickSet('languages', [...pickList('languages'), v]);
};
const addOtherLang = () => { const v = $('#langOther').value.trim(); if (!v) return; $('#langOther').value = ''; $('#langOther').hidden = true; $('#langOtherAdd').hidden = true; pickSet('languages', [...pickList('languages'), v]); };
$('#langOtherAdd').onclick = addOtherLang;
$('#langOther').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addOtherLang(); } });
$('#profileForm').addEventListener('click', e => { const b = e.target.closest('[data-pick-rm]'); if (!b) return; e.preventDefault(); pickSet(b.dataset.pickRm, pickList(b.dataset.pickRm).filter(x => x !== b.dataset.v)); });
$('#profileForm').country?.addEventListener('change', () => renderPickers());
function renderSkillChips() {
  const sorted = [...P.skills].sort((a, b) => skillInfo(b).tech - skillInfo(a).tech);
  const tech = sorted.filter(s => skillInfo(s).tech).length;
  const p = profile(); const str = p.strength || {}; const notes = p.skillNotes || {}; const k = s => skillInfo(s).canonical.toLowerCase();
  const scanned = Object.keys(str).length > 0;
  $('#skillChips').innerHTML = sorted.map(s => { const v = str[k(s)]; const lv = scanned && v != null ? lvlOf(v) : '';
    return `<span class="chip ${skillInfo(s).tech ? 'tech' : 'gen'} ${lv ? `lv-${lv}` : ''}" ${notes[k(s)] ? `title="${esc(`${lv[0]?.toUpperCase() + lv.slice(1)}: ${notes[k(s)]}`)}"` : ''}>${lv ? `<i class="lv" aria-label="${lv}"></i>` : ''}<span class="v">${esc(s)}</span><button type="button" data-rm="${esc(s)}" title="Remove">${ic('x')}</button></span>`; }).join('') || '<span class="muted small">None yet. Import a résumé or type below.</span>';
  const counts = scanned ? ['strong', 'working', 'familiar'].map(l => [l, P.skills.filter(s => str[k(s)] != null && lvlOf(str[k(s)]) === l).length]).filter(x => x[1]) : [];
  $('#skillCount').textContent = P.skills.length ? `${tech} technical${P.skills.length - tech ? `, ${P.skills.length - tech} general` : ''}${counts.length ? ` · ${counts.map(([l, n]) => `${n} ${l}`).join(', ')}` : ''}` : '';
  $$('[data-rm]', $('#skillChips')).forEach(b => b.onclick = () => { P.skills = P.skills.filter(s => s !== b.dataset.rm); P.manual = P.manual.filter(s => s !== b.dataset.rm); P.dirty = true; renderSkillChips(); });
}
function addSkills(raw, byHand = false) {
  const have = new Set(P.skills.map(s => skillInfo(s).canonical.toLowerCase())); let n = 0;
  for (const t of String(raw).split(/[,;\n]/).map(s => s.trim()).filter(Boolean)) { const c = skillInfo(t).canonical; if (c.length > 40 || have.has(c.toLowerCase())) continue; have.add(c.toLowerCase()); P.skills.push(c); if (byHand) P.manual.push(c); n++; }
  if (n) { P.dirty = true; renderSkillChips(); } return n;
}
$('#skillAdd').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addSkills(e.target.value, true); e.target.value = ''; } });
$('#skillAdd').addEventListener('blur', e => { if (e.target.value.trim()) { addSkills(e.target.value, true); e.target.value = ''; } });
$('#profileForm').addEventListener('input', e => { P.dirty = true; if (e.target.name === 'experience' || e.target.name === 'yearsExp') renderYearsFrom(); });
// ── the structured entries beside the profile's lines (public/person.mjs), and "Counted from" under the years (R-4.4-03)
const textLines = v => String(v || '').split('\n').map(s => s.trim()).filter(Boolean);
/** The entries for the lines in the form now: an unchanged line keeps its entry (and your tick), a new or edited one is read again. */
function entriesNow() { const f = $('#profileForm'); return entriesFor({ experience: textLines(f.experience.value), education: textLines(f.education.value), projects: textLines(f.projects.value) }, P.entries || {}); }
// The years in the field and the years counted from your jobs (or read from a new résumé) are one fact: when they differ,
// the offer to use the counted number sits right under the field, in one line, and nowhere else
function renderYearsUse(y) {
  const el = $('#yearsUse'); if (!el) return; const f = $('#profileForm');
  const sugg = (P.suggest || []).find(s => s.k === 'yearsExp'); const cur = f.yearsExp.value.trim();
  const want = sugg ? Number(sugg.value) : y && y.counted.length ? y.years : null;
  if (want === null || !Number.isFinite(want) || (cur !== '' && Number(cur) === want)) { el.hidden = true; el.innerHTML = ''; return; }
  el.hidden = false;
  el.innerHTML = `${sugg ? 'Résumé' : 'Counted'}: ${esc(String(want))} year${want === 1 ? '' : 's'}. <button type="button" class="link" id="yearsUseBtn">Use ${esc(String(want))}</button>`;
  $('#yearsUseBtn').onclick = e => { e.preventDefault(); f.yearsExp.value = want; P.suggest = (P.suggest || []).filter(s => s.k !== 'yearsExp'); P.dirty = true; renderRead(); renderYearsFrom(); $('#profileMsg').textContent = 'Years of work changed. Save to keep it.'; };
}
function renderYearsFrom() {
  const box = $('#yearsFrom'); if (!box) return; const jobs = entriesNow().jobs;
  if (!jobs.length) { box.innerHTML = ''; renderYearsUse(null); return; }
  const y = yearsOf(jobs); renderYearsUse(y); const n = (a, w) => (a.length ? `${a.length} ${w}${a.length > 1 ? 's' : ''}` : '');
  const not = [n(y.internships, 'internship'), n(y.clubs, 'club post'), n(y.unticked, 'job you unticked'), n(y.undated, 'entry with no dates')].filter(Boolean);
  box.innerHTML = `<p class="fine" style="margin:0 0 2px">${y.counted.length ? `Counted from: ${y.counted.map(j => esc(`${j.title} (${spanWords(j.months)})`)).join('; ')}: ${esc(String(y.years))} year${y.years === 1 ? '' : 's'}.` : 'No job is counted, so Lookout treats you as starting out.'}${not.length ? ` Not counted: ${esc(not.join(', '))}.` : ''} Tick the ones that count.</p>`
    + jobs.map((j, i) => `<div class="pref"><span><b>${esc(j.title || j.line)}</b><small>${esc([j.from ? `${j.from}${j.to && j.to !== j.from ? ` – ${j.to}` : ''}` : 'No dates', j.internship ? 'internship' : j.activity ? 'club or society' : ''].filter(Boolean).join(', '))}</small></span><input type="checkbox" class="switch" data-count="${i}" ${j.counted ? 'checked' : ''} ${j.from && j.from !== j.to ? '' : 'disabled'} aria-label="Count ${esc(j.title || j.line)} toward years of work"></div>`).join('');
  $$('[data-count]', box).forEach(c => c.onchange = () => {
    const all = entriesNow(); all.jobs[+c.dataset.count].counted = c.checked; P.entries = all; P.dirty = true;
    $('#profileForm').yearsExp.value = yearsOf(all.jobs).years; renderYearsFrom(); $('#profileMsg').textContent = 'Years of work changed. Save to keep it.';
  });
}
// ── Education as entries (decided 2026-12-11): one compact row each, opening to Level, Subject, School or board,
// Start and End year, Grade and "Still studying". Each edit goes through public/person.mjs editEntry, so the text line
// (what older code and the CV read) stays in step and the entry keeps its id (a role's CV picks point at it).
const EDU_OPEN = new Set();
const formProfile = () => { const f = $('#profileForm'); return { experience: textLines(f.experience.value), education: textLines(f.education.value), projects: textLines(f.projects.value), entries: P.entries || {} }; };
function eduApply(op, id, fields) {
  let r; try { r = editEntry(formProfile(), 'education', op, id, fields); } catch (e) { $('#profileMsg').textContent = e.message; return null; }
  $('#profileForm').education.value = r.lines.join('\n'); P.entries = r.entries; P.dirty = true;
  $('#profileMsg').textContent = 'Education changed. Save to keep it.'; return r;
}
function renderEdu() {
  const box = $('#eduList'); if (!box) return;
  const list = entriesNow().education;
  const yrsOf = e => [e.start, e.end].filter(Boolean).join('–');
  const head = e => { const lv = EDU_LEVELS.find(([v]) => v === eduLevelValue(e))?.[1] || 'Other'; return [`<b>${esc(lv === 'Other' ? e.degree || 'Education' : lv)}</b>`, esc(e.level === 'School' ? '' : e.subject || (lv === 'Other' ? '' : e.degree)), esc(e.school), esc(yrsOf(e) + (e.inProgress ? ', studying' : '')), esc(e.grade)].filter(Boolean).join(' · '); };
  box.innerHTML = list.length ? list.map(e => { const id = esc(e.id); const lv = eduLevelValue(e);
    return `<details class="ent" data-ent="${id}"${EDU_OPEN.has(e.id) ? ' open' : ''}><summary><span class="ent-t">${head(e)}</span></summary><div class="ent-body">
      <div class="row2"><label>Level<select data-ef="level">${EDU_LEVELS.map(([v, l]) => `<option value="${esc(v)}"${v === lv ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
        <label>Subject<input data-ef="subject" value="${esc(e.level === 'School' ? '' : e.subject)}" maxlength="80" placeholder="${e.level === 'School' ? 'Not for school' : 'Computer Science'}"${e.level === 'School' ? ' disabled' : ''}></label></div>
      <label>School or board<input data-ef="school" value="${esc(e.school)}" maxlength="110" placeholder="Name of the university, college or school"></label>
      <div class="row3"><label>Start year<input data-ef="start" type="number" min="1900" max="2100" value="${e.start ?? ''}"></label><label>End year<input data-ef="end" type="number" min="1900" max="2100" value="${e.end ?? ''}"></label><label>Grade<input data-ef="grade" value="${esc(e.grade)}" maxlength="20" placeholder="8.1/10, 3.4/4 or 76%"></label></div>
      <div class="ent-foot"><label class="check"><input type="checkbox" class="switch" data-ef="inProgress"${e.inProgress ? ' checked' : ''}><span>Still studying</span></label><button type="button" class="btn sm ghost danger" data-ent-rm="${id}">Remove</button></div></div></details>`; }).join('')
    : '<p class="fine ent-list-empty">No education yet. Import a résumé, or add each degree or school.</p>';
  hydrateIcons(box);
  $$('details.ent', box).forEach(d => d.addEventListener('toggle', () => { d.open ? EDU_OPEN.add(d.dataset.ent) : EDU_OPEN.delete(d.dataset.ent); }));
  $$('[data-ef]', box).forEach(inp => inp.addEventListener('change', () => {
    const id = inp.closest('[data-ent]').dataset.ent; const k = inp.dataset.ef;
    const v = k === 'inProgress' ? inp.checked : k === 'start' || k === 'end' ? (inp.value.trim() === '' ? null : Number(inp.value)) : inp.value;
    if (eduApply('change', id, { [k]: v })) renderEdu();
  }));
  $$('[data-ent-rm]', box).forEach(b => b.onclick = () => { EDU_OPEN.delete(b.dataset.entRm); if (eduApply('remove', b.dataset.entRm)) renderEdu(); });
}
$('#eduAdd').onclick = () => {
  const r = eduApply('add', '', { level: 'Bachelor' }); if (!r) return;
  EDU_OPEN.add(r.entry.id); renderEdu(); $(`[data-ent="${r.entry.id}"] [data-ef="subject"]`)?.focus();
};
async function saveProfile(msg = 'Saved') {
  const f = $('#profileForm'); const lines = v => v.split('\n').map(s => s.trim()).filter(Boolean);
  if (f.skillAdd.value.trim()) { addSkills(f.skillAdd.value, true); f.skillAdd.value = ''; }
  const body = { name: f.name.value, headline: f.headline.value, link: '', email: f.email.value, phone: f.phone.value.trim(), pitch: f.pitch.value, degree: f.degree.value, yearsExp: f.yearsExp.value, gradYear: f.gradYear.value, country: f.country.value.trim(), ...Object.fromEntries(['mayWorkIn', 'needsSponsorIn', 'citizenship', 'languages'].filter(k => f[k]).map(k => [k, f[k].value.split(/[,;\n]/).map(s => s.trim()).filter(Boolean)])),
    education: lines(f.education.value), experience: lines(f.experience.value), projects: lines(f.projects.value), entries: entriesNow(), skills: P.skills, manualSkills: P.manual, resumeSkills: P.resumeSkills, resume: P.resume,
    github: f.github.value.trim(), linkedin: f.linkedin.value.trim(), portfolio: f.portfolio.value.trim(), otherLinks: lines(f.otherLinks.value), rescan: f.rescan.checked, ...(P.linkedin ? { linkedinSkills: P.linkedin.skills, linkedinPdf: P.linkedin.pdf } : {}),
    city: f.city.value.trim(), cvShow: Object.fromEntries(cvShowKeys().map(k => [k, f[`cvShow_${k}`].checked])), cvChooser: P.cvChooser || 'agent', cvDelete: f.cvDelete.checked };
  await api('/api/settings', { method: 'POST', body: JSON.stringify({ profile: body }) });
  P.dirty = false; await loadMeta();
  // names that are not a country (or a language) Lookout knows are not kept: say which, rather than drop them silently
  const kept = profile(); const left = ['mayWorkIn', 'needsSponsorIn', 'citizenship', 'languages'].flatMap(k => (body[k] || []).filter(x => !(kept[k] || []).some(y => y.toLowerCase() === String(x).toLowerCase()) && !(kept[k] || []).includes(countryName(x))));
  $('#profileMsg').textContent = left.length ? `${msg}. Not in Lookout’s lists, so not kept: ${left.join(', ')}.` : msg; renderProfile(); evCache = null; renderList();
  if (CH.d) renderChoose(); // a changed profile builds How roles are chosen again by rules (its kinds, fields and places)
}
$('#profileForm').onsubmit = e => { e.preventDefault(); saveProfile().catch(err => { $('#profileMsg').textContent = err.message; }); };
// One-click "Clear" for a part of Settings. Nothing is asked first: the toast's Undo puts everything back.
const CLEAR_SAID = { profile: 'Profile cleared. Your pipeline and saved views are untouched.', alerts: 'Phone alerts cleared. Nothing will be sent.', linkedin: 'LinkedIn searches cleared. Nothing is read from LinkedIn.', ai: 'Gemini key cleared. Lookout’s rules decide every role either way.', reputation: 'Every company reputation that was looked up is cleared.' };
$$('[data-clear]').forEach(b => b.onclick = async () => {
  const what = b.dataset.clear;
  const refresh = async () => { if (what === 'profile') { P.dirty = false; $('#cvMsg').textContent = ''; $('#profileMsg').textContent = ''; P.read = null; P.suggest = []; P.entries = null; renderRead(); } await loadMeta(); renderSettings(); if (what === 'profile') { renderProfile(); evCache = null; renderList(); } };
  try {
    await api('/api/clear', { method: 'POST', body: JSON.stringify({ what }) }); await refresh();
    toast(CLEAR_SAID[what], { undo: async () => { try { await api('/api/unclear', { method: 'POST', body: JSON.stringify({ what }) }); await refresh(); toast('Put back.'); } catch (e) { toast(e.message); } }, ms: 15000 });
  } catch (e) { toast(e.message); }
});

// Résumé: read on this computer by the scanner (the rules), which fills the profile at once. It is not sent
// anywhere; the person edits anything the reading got wrong.
/**
 * Fill the profile form from a reading in parseResume's shape (R-4.4-11). An empty box, or one still holding what the
 * last résumé gave, takes the new value; a value you changed stays, and the new résumé's value is offered beside it
 * ("Your new résumé also suggests …", with Add or Use): never a silent overwrite. The country you chose always stays.
 */
function fillResume(d, file) {
  const f = $('#profileForm'); const was = P.resume?.read || null; P.suggest = [];
  const fill = (k, v) => { if (v && !f[k].value.trim()) f[k].value = v; };
  const set = (k, v) => { f[k].value = v; };
  const same = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
  const offer = (k, label, v) => { if (v === '' || v === null || v === undefined) return; const cur = f[k].value.trim(); if (same(cur, v)) return; if (!cur || (was && same(cur, was[k]))) set(k, v); else P.suggest.push({ k, label, value: String(v) }); };
  const offerLines = (k, label, next) => {
    if (!next.length) return; const cur = textLines(f[k].value);
    if (!cur.length || (was && cur.join('\n') === (was[k] || []).join('\n'))) { set(k, next.join('\n')); return; }
    // an education line that is the same entry read again (same level, same school or degree) is offered in place of
    // the line you have, never added beside it: a line saved from an older reading can then be corrected in one click
    const key = s => String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length > 2).slice(0, 2).join(' ');
    const sameEntry = (a, b) => { const x = eduOf(a), y = eduOf(b); return !!x.level && x.level === y.level && ((key(x.school) && key(x.school) === key(y.school)) || (key(x.degree) && key(x.degree) === key(y.degree))); };
    for (const l of next) if (!cur.some(c => same(c, l))) {
      const old = k === 'education' ? cur.find(c => sameEntry(c, l)) : null;
      P.suggest.push({ k, label: old ? `${label}, read again` : label, value: l, list: true, ...(old ? { replace: old } : {}) });
    }
  };
  offer('name', 'Name', d.name); offer('headline', 'Headline', d.headline); fill('email', d.email); fill('phone', d.phone); fill('pitch', d.summary);
  { const s = sortLinks(d.linkPlaces || d.links || []); fill('github', s.github); fill('linkedin', s.linkedin); fill('portfolio', s.portfolio);
    const have = new Set(f.otherLinks.value.split('\n').map(x => x.trim()).filter(Boolean)); for (const u of s.other) have.add(u); set('otherLinks', [...have].join('\n')); }
  offerLines('education', 'Education', d.education.map(eduLine));
  offerLines('experience', 'Experience', d.experience.map(roleLine));
  // a project done in a job says where: "Name (at Employer) · stack"
  offerLines('projects', 'Project', (d.projects || []).map(projectLine));
  offer('yearsExp', 'Years of work', d.yearsExp); // internships are listed above but do not count as years
  offer('degree', 'Highest degree', d.degree); offer('gradYear', 'Graduation year', d.gradYear);
  if (d.country && !f.country.value.trim()) f.country.value = d.country; // never over what is there
  else if (d.country && !same(f.country.value, d.country)) P.suggest.push({ k: 'country', label: 'Country', value: d.country });
  // the reader's entries for its lines: an entry you already have for a line (with your tick) comes first
  const pe = P.entries || {}; const de = d.entries || {};
  P.entries = { jobs: [...(pe.jobs || []), ...(de.jobs || [])], education: [...(pe.education || []), ...(de.education || [])], projects: [...(pe.projects || []), ...(de.projects || [])] };
  // A new résumé replaces the skills the last one gave. Every other skill carries over: typed in yourself, from your
  // LinkedIn PDF, or accepted from a scan. (Until 2026-12-23 only the typed ones did, and the rest went without a word.)
  { const last = new Set((P.resumeSkills || []).map(s => s.toLowerCase())); const own = new Set([...P.manual, ...(P.linkedin?.skills || profile().linkedinSkills || [])].map(s => s.toLowerCase()));
    P.skills = P.resume && last.size ? P.skills.filter(s => own.has(s.toLowerCase()) || !last.has(s.toLowerCase())) : [...new Set([...P.manual, ...P.skills.filter(s => own.has(s.toLowerCase()))])]; }
  addSkills(d.skills.map(s => s.name).join('\n'));
  P.resumeSkills = d.skills.map(s => skillInfo(s.name).canonical);
  P.resume = { file: file || '', at: new Date().toISOString(), chars: d.chars,
    read: { name: d.name, headline: d.headline, yearsExp: d.yearsExp, degree: d.degree, gradYear: d.gradYear, country: d.country, education: d.education.map(eduLine), experience: d.experience.map(roleLine), projects: (d.projects || []).map(projectLine) } };
  P.read = d; P.dirty = true; renderYearsFrom();
}
/** "What Lookout read from your résumé": each value with where it came from, what was not found, what to check, and what a new résumé suggests beside your own values. */
function renderRead() {
  const box = $('#cvRead'); const d = P.read; if (!box) return;
  if (!d) { box.hidden = true; box.innerHTML = ''; return; }
  const count = (n, w, ws = `${w}s`) => `${n} ${n === 1 ? w : ws}`;
  const jobs = d.experience.filter(x => !x.internship && !x.activity).length;
  const got = [d.name && 'name', d.headline && 'headline', d.country && 'country', count(d.skills.length, 'skill'), count(d.education.length, 'education entry', 'education entries'), count(jobs, 'job'), d.experience.length - jobs ? count(d.experience.length - jobs, 'internship or club post', 'internships or club posts') : '', count((d.projects || []).length, 'project')].filter(Boolean);
  const row = x => `<div class="set-rule"><span>${esc(x.label)}</span><span class="rb-v">${esc(x.value)}${x.from ? ` <small class="muted">${esc(x.from)}</small>` : ''}</span></div>`;
  box.hidden = false;
  box.innerHTML = `<div class="sub-h" style="margin-top:0">What Lookout read from your résumé</div>
    <p class="fine" style="margin:0 0 6px">Read: ${esc(got.join(', '))}.${d.missing?.length ? ` <b>Could not read:</b> ${esc(d.missing.join(', '))}.` : ''}${d.checks?.length ? ` <b>Check:</b> ${esc(d.checks.map(c => `${c.label.toLowerCase()} (${c.value}${c.from ? `, ${c.from}` : ''})`).join('; '))}.` : ''} Change anything below and save.</p>
    ${(d.read || []).map(row).join('')}
    ${P.suggest?.some(s => s.k !== 'yearsExp') ? `<div class="sub-h">Your new résumé also suggests</div><p class="fine" style="margin:0 0 4px">These differ from what you changed yourself, so your own values were kept.</p>${P.suggest.map((s, i) => s.k === 'yearsExp' ? '' : `<div class="set-rule"><span>${esc(s.label)}</span><span class="rb-v">${esc(s.value)}</span><b><button type="button" class="btn sm" data-sugg="${i}">${s.list && !s.replace ? 'Add' : 'Use'}</button></b></div>${s.replace ? `<p class="fine" style="margin:0 0 6px">In place of: ${esc(s.replace)}</p>` : ''}`).join('')}` : ''}
    <div id="cvKinds"></div>`;
  $$('[data-sugg]', box).forEach(b => b.onclick = () => {
    const s = P.suggest[+b.dataset.sugg]; const f = $('#profileForm'); if (!s) return;
    if (s.replace) f[s.k].value = textLines(f[s.k].value).map(l => (l === s.replace ? s.value : l)).join('\n');
    else if (s.list) f[s.k].value = [f[s.k].value.trim(), s.value].filter(Boolean).join('\n'); else f[s.k].value = s.value;
    P.suggest.splice(+b.dataset.sugg, 1); P.dirty = true;
    saveProfile(`Saved: ${s.label.toLowerCase()} ${s.list ? 'added' : 'changed'}`).then(renderRead).catch(e => { $('#profileMsg').textContent = e.message; });
  });
  renderReadKinds(); renderYearsFrom(); renderEdu(); // the years offer sits under its field; education shows as entries
}
/** The kinds of work read from the profile, in the read-back panel (filled in by How roles are chosen, R-4.4-07). */
async function renderReadKinds() {
  const box = $('#cvKinds'); if (!box) return; let d; try { d = await api('/api/fit'); } catch { return; }
  const fp = d.fit; const kinds = chipVals('roleKinds', fp);
  const row = (label, value, from) => `<div class="set-rule"><span>${esc(label)}</span><span class="rb-v">${value}${from ? ` <small class="muted">${esc(from)}</small>` : ''}</span></div>`;
  box.innerHTML = row('Kinds of work', kinds.length ? kinds.map(k => `${esc(k)} <small class="muted">(${esc(kindWhy(fp, k))})</small>`).join('<br>') : 'Not found', kinds.length ? '' : 'add them in How roles are chosen')
    + row('Field', esc((fp.fields || []).join(', ') || 'Not found'), (fp.fields || []).map(f => fp.fieldWhy?.[f] ? `${f}: ${fp.fieldWhy[f]}` : '').filter(Boolean).join('; '))
    + row('Level', esc(fp.level), `a label only; the rules read your years of work (${fmt(d.person?.years ?? 0)}), whether you are studying and your graduation year`)
    + `<p class="fine" style="margin:8px 0 0">Lookout did not guess your work mode or anything you want. <button type="button" class="link" data-to="chooseCard">Change kinds of work</button></p>`;
}
async function importResume(src) {
  const say = t => { $('#cvMsg').textContent = t; $('#welcomeMsg').textContent = t; };
  say('Reading…');
  try {
    const r = typeof src === 'string'
      ? await api('/api/resume', { method: 'POST', body: JSON.stringify({ text: src }) })
      : await fetch(`/api/resume?name=${encodeURIComponent(src.name)}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: src }).then(async x => { const d = await x.json().catch(() => ({})); if (!x.ok) throw new Error(d.error || 'That file could not be read.'); return d; });
    const d = r.parsed; loadSource(); // the file just read is now the one kept for your agent
    if (!S.meta.profiles) await loadMeta();
    renderProfile();
    fillResume(d, r.file);
    const tech = d.skills.filter(s => s.tech).length;
    const found = [`${tech} technical skill${tech === 1 ? '' : 's'}`, d.education.length && `${d.education.length} education entr${d.education.length > 1 ? 'ies' : 'y'}`, d.experience.length && `${d.experience.length} role${d.experience.length > 1 ? 's' : ''} (${d.experience.filter(x => x.internship).length} internship${d.experience.filter(x => x.internship).length === 1 ? '' : 's'}, ${d.yearsExp} years of full-time work)`, d.projects?.length && `${d.projects.length} projects`].filter(Boolean).join(', ');
    await saveProfile('Saved');
    say(`Found ${found}. Saved to this profile; check it over below.`);
    renderRead();
    return true;
  } catch (e) { say(e.message); return false; }
}

// LinkedIn's "Save to PDF": adds to the profile (skills, roles, links) instead of replacing what the résumé gave
async function importLinkedIn(file) {
  const say = t => { $('#scanMsg').textContent = t; };
  say('Reading your LinkedIn PDF…');
  try {
    // read on this computer, like the résumé
    const r = await fetch(`/api/resume?name=${encodeURIComponent(file.name)}&for=linkedin`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: file }).then(async x => { const d = await x.json().catch(() => ({})); if (!x.ok) throw new Error(d.error || 'That file could not be read.'); return d; });
    const d = r.parsed; const f = $('#profileForm');
    if (d.source !== 'linkedin') { say('That doesn’t look like the PDF LinkedIn makes. On your LinkedIn profile choose More → Save to PDF, then pick that file. If it is your résumé, use Import your résumé above.'); return; }
    const fill = (k, v) => { if (v && !f[k].value.trim()) f[k].value = v; };
    fill('name', d.name); fill('headline', d.headline); fill('email', d.email); fill('phone', d.phone); fill('pitch', d.summary);
    const s = sortLinks(d.linkPlaces || d.links || []); fill('linkedin', s.linkedin); fill('github', s.github); fill('portfolio', s.portfolio);
    const roles = f.experience.value.split('\n').map(x => x.trim()).filter(Boolean); const known = new Set(roles.map(x => x.toLowerCase().slice(0, 24)));
    let addedRoles = 0; for (const x of d.experience) { const line = roleLine(x); if (!known.has(line.toLowerCase().slice(0, 24))) { roles.push(line); addedRoles++; } }
    f.experience.value = roles.join('\n');
    if (!f.education.value.trim() && d.education.length) f.education.value = d.education.map(eduLine).join('\n');
    // profiles from before Lookout noted where each skill came from: what is there now came from the résumé (or was typed)
    if (!P.resumeSkills.length && P.resume) P.resumeSkills = P.skills.filter(s => !P.manual.includes(s));
    const names = d.skills.map(x => skillInfo(x.name).canonical); const before = P.skills.length; addSkills(names.join('\n'));
    P.linkedin = { skills: names, pdf: { file: file.name, at: new Date().toISOString() } }; P.dirty = true;
    await saveProfile('Saved');
    say(`From LinkedIn: ${names.length} skill${names.length === 1 ? '' : 's'} (${P.skills.length - before} new), ${addedRoles} role${addedRoles === 1 ? '' : 's'} added. Check them over below.`);
  } catch (e) { say(e.message); }
}
$('#liPick').onclick = () => $('#liFile').click();
$('#liFile').onchange = async e => { const file = e.target.files[0]; e.target.value = ''; if (file) await importLinkedIn(file); };
// Your CV template (src/cvtemplate.mjs): kept on this computer with the profile; the agent lays each CV out to match it
function cvShowKeys() { return ['email', 'phone', 'location', 'linkedin', 'github', 'site']; } // Settings, Profile, On my CV, show
// Who chooses what goes on a tailored CV (src/cvpicks.mjs): the profile's default, and each role's own in its window
function cvModeWords() { return { agent: 'Agent decides', assist: 'Agent assists', you: 'You decide' }; }
function cvModeHint() { return { agent: 'Your agent picks what fits each posting. Nothing is asked.', assist: 'Your picks go to your agent as a suggestion; it says why if it leaves one out.', you: 'Only what you pick goes in. Your agent words it and lays it out.' }; }
function showCvChooser(v) {
  $$('#cvChooseSeg button').forEach(b => { b.classList.toggle('on', b.dataset.v === v); b.setAttribute('aria-pressed', b.dataset.v === v); });
  $('#cvChooseHint').textContent = cvModeHint()[v] || '';
}
$$('#cvChooseSeg button').forEach(b => b.onclick = () => { P.cvChooser = b.dataset.v; P.dirty = true; showCvChooser(P.cvChooser); $('#profileMsg').textContent = 'Save to keep it.'; });
// The résumé file kept for your agent (the one the profile was filled from)
async function loadSource() {
  const el = $('#srcNow'); let d = null; try { d = await api('/api/resume/source'); } catch { }
  if (!d || (!d.source && !d.imported)) { el.hidden = true; el.textContent = ''; return; }
  el.hidden = false;
  el.innerHTML = d.source ? `Kept on this computer for your agent: ${esc(d.source.file)}, ${esc(new Date(d.source.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }))}. <button type="button" class="link small" id="srcDel">Remove the saved file</button>` : 'No source file saved; re-import to keep one.';
  $('#srcDel')?.addEventListener('click', async () => { try { await api('/api/resume/source', { method: 'DELETE' }); } catch (err) { toast(err.message); } loadSource(); });
}
function showCvTemplate(t, msg = '') {
  $('#tplDel').hidden = !t;
  $('#tplNow').textContent = msg || (t ? `${t.file}, ${new Date(t.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}. Your agent lays out each tailored CV to match this.` : '');
}
async function loadCvTemplate() { try { showCvTemplate((await api('/api/cv-template')).template); } catch { showCvTemplate(null); } }
$('#tplPick').onclick = () => $('#tplFile').click();
$('#tplFile').onchange = async e => {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  showCvTemplate(null, 'Reading…');
  try {
    const r = await fetch(`/api/cv-template?name=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: file });
    const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'That file could not be read.');
    showCvTemplate(d.template);
  } catch (err) { await loadCvTemplate(); $('#tplNow').textContent = `${err.message} ${$('#tplNow').textContent}`.trim(); }
};
$('#tplDel').onclick = async () => { try { showCvTemplate((await api('/api/cv-template', { method: 'DELETE' })).template); } catch (err) { $('#tplNow').textContent = err.message; } };
$('#cvPick').onclick = () => $('#cvFile').click();
$('#cvFile').onchange = async e => { const file = e.target.files[0]; e.target.value = ''; if (file) await importResume(file); };
{ const drop = $('#cvDrop'); for (const ev of ['dragenter', 'dragover']) drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); });
  for (const ev of ['dragleave', 'drop']) drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); });
  drop.addEventListener('drop', e => { const file = e.dataTransfer?.files?.[0]; if (file) importResume(file); }); }
let pasteThen = null;
const openPaste = then => { pasteThen = then || null; $('#cvText').value = ''; $('#cvDlg').showModal(); };
$('#cvPaste').onclick = () => openPaste();
$('#cvCancel').onclick = () => $('#cvDlg').close('cancel');
$('#cvDlg').addEventListener('close', async () => { if ($('#cvDlg').returnValue !== 'ok') return; const ok = await importResume($('#cvText').value); pasteThen?.(ok); });
// ── "Scan my links": progress, suggested skills, projects found ───────────────────────────────────────
function scanProgressText(st) {
  const pr = st?.progress; if (!pr) return 'Starting…';
  if (pr.step === 'github') return `Reading GitHub${pr.total > 1 ? ` (${pr.done + 1} of ${pr.total})` : ''}${pr.name ? `: ${pr.name}` : ''}…`;
  if (pr.step === 'sites') return `Reading ${pr.name || 'your site'}…`;
  if (pr.step === 'demos') return `Checking a live demo: ${pr.name}…`;
  return 'Starting…';
}
function renderScan() {
  const p = profile(); const sc = p.scan; const st = S.meta?.scanState; const out = $('#scanOut'); if (!out) return;
  const running = st?.running && st.profileId === (S.meta.profiles || []).find(x => x.active)?.id;
  $('#scanBtn').disabled = !!running; $('#scanBtn').textContent = running ? 'Scanning…' : sc ? 'Scan again' : 'Scan my links';
  if (running) $('#scanMsg').textContent = scanProgressText(st);
  else if (sc) {
    const pages = (sc.pages || []).filter(x => x.ok).length;
    $('#scanMsg').textContent = `Last scanned ${agoLong(Date.parse(sc.at))}: ${[sc.github ? `${sc.github.repos} GitHub repositor${sc.github.repos === 1 ? 'y' : 'ies'}` : '', pages ? `${pages} page${pages > 1 ? 's' : ''}` : ''].filter(Boolean).join(' and ') || 'nothing could be read'}${sc.browser ? ` (pages that needed JavaScript were read with ${sc.browser}, hidden)` : ''}.`;
  } else $('#scanMsg').textContent = st?.error ? `The last scan failed: ${st.error}` : '';
  const sug = (p.suggestions || []).filter(s => !P.skills.some(x => skillInfo(x).canonical.toLowerCase() === s.name.toLowerCase()));
  const found = Object.entries(sc?.foundLinks || {}).filter(([k, u]) => u && !$('#profileForm')[k]?.value.trim());
  const projects = (p.projectsFound || []);
  const have = new Set($('#profileForm').projects.value.toLowerCase().split('\n').map(l => l.split(/[(·]/)[0].trim()));
  out.innerHTML = `
    ${found.length ? `<div class="scan-sec"><div class="lab">Found while scanning</div>${found.map(([k, u]) => `<div class="found-link"><span>${esc({ portfolio: 'Your site', linkedin: 'LinkedIn', github: 'GitHub' }[k])}: <a href="${href(u)}" target="_blank" rel="noreferrer">${esc(u.replace(/^https?:\/\//, ''))}</a></span><button type="button" class="btn sm" data-uselink="${esc(k)}" data-url="${esc(u)}">Use it</button></div>`).join('')}</div>` : ''}
    ${sug.length ? `<div class="scan-sec"><div class="lab">Your work shows these, but your profile doesn’t list them <button type="button" class="link small" id="sugAll">Add all ${sug.length}</button></div>
      <div class="chipset">${sug.map(s => `<span class="chip sug lv-${s.level}" title="${esc(`${s.level[0].toUpperCase() + s.level.slice(1)}: ${s.why}`)}"><i class="lv"></i><span class="v">${esc(s.name)}</span><button type="button" data-acc="${esc(s.name)}" title="Add to my skills">${ic('plus')}</button><button type="button" data-ign="${esc(s.name)}" title="Not mine, don’t suggest it again">${ic('x')}</button></span>`).join('')}</div>
      <p class="fine">Hover a skill to see where it was found. Strong means your own code uses it recently; familiar means it shows up once or long ago.</p></div>` : sc ? '<p class="fine">Nothing new to suggest: your profile already lists what your links show.</p>' : ''}
    ${projects.length ? `<div class="scan-sec"><div class="lab">Projects found</div>${projects.map((x, i) => `<div class="proj"><div><a href="${href(x.url)}" target="_blank" rel="noreferrer">${esc(x.name)}</a>${x.at ? `<span class="muted small"> · updated ${agoLong(Date.parse(x.at))}</span>` : ''}${x.about ? `<div class="muted small">${esc(x.about)}</div>` : ''}${x.stack.length ? `<div class="chipset">${x.stack.map(s => `<span class="sk">${esc(s)}</span>`).join('')}</div>` : ''}</div>${have.has(x.name.toLowerCase()) ? '<span class="muted small">In your projects</span>' : `<button type="button" class="btn sm ghost" data-proj="${i}">Add to projects</button>`}</div>`).join('')}</div>` : ''}
    ${(sc?.notes || []).length ? `<ul class="scan-notes">${sc.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}`;
  const after = async r => { if (r?.profile) { const a = S.meta.profiles.find(x => x.active); S.meta.settings.profile = r.profile; } renderSkillChips(); renderScan(); evCache = null; renderList(); };
  $$('[data-acc]', out).forEach(b => b.onclick = async () => { const n = b.dataset.acc; addSkills(n); await after(await api('/api/profile/skills', { method: 'POST', body: JSON.stringify({ accept: [n] }) })); });
  $$('[data-ign]', out).forEach(b => b.onclick = async () => after(await api('/api/profile/skills', { method: 'POST', body: JSON.stringify({ ignore: [b.dataset.ign] }) })));
  $('#sugAll')?.addEventListener('click', async () => { const names = sug.map(s => s.name); addSkills(names.join('\n')); await after(await api('/api/profile/skills', { method: 'POST', body: JSON.stringify({ accept: names }) })); });
  $$('[data-uselink]', out).forEach(b => b.onclick = () => { $('#profileForm')[b.dataset.uselink].value = b.dataset.url; P.dirty = true; saveProfile('Saved. Scan again to read it.').catch(e => { $('#profileMsg').textContent = e.message; }); });
  $$('[data-proj]', out).forEach(b => b.onclick = () => { const x = projects[+b.dataset.proj]; const f = $('#profileForm'); f.projects.value = [f.projects.value.trim(), `${x.name}${x.at ? ` (${new Date(x.at).getFullYear()})` : ''}${x.stack.length ? ` · ${x.stack.join(', ')}` : ''}`].filter(Boolean).join('\n'); P.dirty = true; renderScan(); $('#profileMsg').textContent = 'Added to Projects. Save to keep it.'; });
}
$('#scanBtn').onclick = async () => {
  try {
    if (P.dirty || ['github', 'portfolio', 'linkedin', 'otherLinks'].some(k => $('#profileForm')[k].value.trim() !== (Array.isArray(profile()[k]) ? profile()[k].join('\n') : profile()[k] || ''))) await saveProfile('Saved');
    await api('/api/profile/scan', { method: 'POST', body: '{}' });
    S.meta.scanState = { running: true, profileId: (S.meta.profiles || []).find(x => x.active)?.id, progress: null }; renderScan();
  } catch (e) { $('#scanMsg').textContent = e.message; }
};
function renderReadCard() {
  api('/api/browsers').then(r => {
    const sel = $('#browserSel'); const usable = r.browsers.filter(b => b.usable);
    sel.innerHTML = `<option value="auto">Automatic${r.choice === 'auto' && r.using ? ` (${esc(r.using.name)})` : ''}</option>${usable.map(b => `<option value="${esc(b.id)}">${esc(b.name)}${b.isDefault ? ' (your default)' : ''}${b.auto ? '' : ' (only if picked)'}</option>`).join('')}<option value="none">Don’t use a browser</option>`;
    sel.value = [...sel.options].some(o => o.value === r.choice) ? r.choice : 'auto';
    const ff = r.browsers.find(b => b.engine === 'firefox');
    $('#readStatus').textContent = r.using ? `Using ${r.using.name}` : 'No browser found';
    $('#browserNote').textContent = !usable.length ? 'No Chrome, Edge, Brave, Vivaldi, Chromium or Opera was found, so JavaScript-heavy pages are read as plain downloads. GitHub and most sites still work.'
      : `Found ${usable.map(b => b.name).join(', ')}.${ff ? ' Firefox was found too, but Lookout can’t drive it yet.' : ''}`;
    $('#readForm').githubToken.value = S.meta.settings.hasGithubToken ? '••••' : '';
  }).catch(() => { });
}
$('#readForm').onsubmit = async e => { e.preventDefault(); const f = e.target; await api('/api/settings', { method: 'POST', body: JSON.stringify({ browser: f.browser.value, githubToken: f.githubToken.value }) }); await loadMeta(); renderReadCard(); $('#readMsg').textContent = 'Saved'; };
function renderLearn() {
  const on = S.meta?.learn !== false; $('#learnToggle').checked = on;
  if (!on) { $('#learnMsg').textContent = 'Off: Best match ranks by freshness and skill fit only.'; return; }
  model(); const m = learned || { pos: 0, neg: 0 };
  if (!m.ready) { $('#learnMsg').textContent = `It starts once you have saved or applied to 5 roles and acted on 15 in all (so far ${m.pos} saved or applied, ${m.neg} hidden).`; return; }
  const ex = explain(m); const list = a => a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a.at(-1)}` : a[0] || '';
  $('#learnMsg').textContent = `Learning from ${m.pos} role${m.pos === 1 ? '' : 's'} you went for and ${m.neg} you passed on.${ex.toward.length ? ` It leans toward ${list(ex.toward)}.` : ''}${ex.away.length ? ` Away from ${list(ex.away)}.` : ''}`;
}
$('#learnToggle').onchange = async e => { await api('/api/settings', { method: 'POST', body: JSON.stringify({ learn: e.target.checked }) }); await loadMeta(); learnedSig = ''; renderLearn(); evCache = null; renderList(); };
$('#browserAgain').onclick = async () => { $('#readMsg').textContent = 'Looking…'; await api('/api/browsers?again=1'); renderReadCard(); $('#readMsg').textContent = ''; };
$('#rankNow').onclick = () => { S.sort = 'best'; ls.set('lk2.sort', 'best'); renderSort(); location.hash = '#jobs'; renderList(); };

// Profiles: each has its own résumé, skills, saved views, pipeline and blocked companies.
function renderWho() {
  const list = S.meta?.profiles || []; const a = list.find(x => x.active); if (!a) return;
  $('#whoName').textContent = a.label; $('#whoAv').textContent = (a.label.trim()[0] || '?').toUpperCase();
}
async function profileAction(body) {
  await api('/api/profiles', { method: 'POST', body: JSON.stringify(body) });
  if (body.action === 'rename') { await loadMeta(); renderProfile(); return; }
  // a different person: their views and filters, not the last ones used in this window
  try { localStorage.removeItem('lk2.filters'); localStorage.removeItem('lk2.view'); } catch { }
  location.hash = body.action === 'create' ? '#settings' : location.hash; location.reload();
}
let nameThen = null;
function askName(title, value, hint, then) { $('#nameTitle').textContent = title; $('#nameHint').textContent = hint; $('#nameForm').label.value = value; nameThen = then; $('#nameDlg').showModal(); $('#nameForm').label.select(); }
$('#nameCancel').onclick = () => $('#nameDlg').close('cancel');
$('#nameDlg').addEventListener('close', () => { const v = $('#nameForm').label.value.trim(); if ($('#nameDlg').returnValue === 'ok' && v) nameThen?.(v); });
const newProfile = () => askName('New profile', '', 'A separate résumé, skills, saved views and pipeline. Use one per person, or one per kind of role you are going for.', label => profileAction({ action: 'create', label }).catch(e => toast(e.message)));
$('#profNew').onclick = newProfile;
$('#profRename').onclick = () => { const a = S.meta.profiles.find(x => x.active); askName('Rename profile', a.label, '', label => profileAction({ action: 'rename', id: a.id, label }).catch(e => toast(e.message))); };
$('#profDel').onclick = () => { const a = S.meta.profiles.find(x => x.active); toast(`Delete the profile “${a.label}” with its views and pipeline?`, { action: ['Delete', () => profileAction({ action: 'delete', id: a.id }).catch(e => toast(e.message))], ms: 9000 }); };
$('#profSel').onchange = e => profileAction({ action: 'switch', id: e.target.value }).catch(err => toast(err.message));
$('#who').onclick = () => {
  const list = S.meta.profiles || [];
  $('#whoList').innerHTML = list.map(x => `<button type="button" class="who-row ${x.active ? 'on' : ''}" data-id="${esc(x.id)}"><span class="who-av">${esc((x.label.trim()[0] || '?').toUpperCase())}</span><span>${esc(x.label)}</span>${x.active ? '<small>Open now</small>' : ''}</button>`).join('');
  $$('.who-row', $('#whoList')).forEach(b => b.onclick = () => { $('#whoDlg').close(); if (!b.classList.contains('on')) profileAction({ action: 'switch', id: b.dataset.id }).catch(e => toast(e.message)); });
  $('#whoDlg').showModal();
};
$('#whoNew').onclick = () => { $('#whoDlg').close(); newProfile(); };
$('#whoEdit').onclick = () => { $('#whoDlg').close(); goToSetting('profileForm'); };
$('#whoClose').onclick = () => $('#whoDlg').close();

// First look at an empty profile: offer the résumé once.
function maybeWelcome() {
  const a = (S.meta.profiles || []).find(x => x.active); const p = profile();
  if (!a || p.skills?.length || p.resume || ls.get(`lk2.welcomed.${a.id}`, false)) return;
  $('#welcomeTitle').textContent = (S.meta.profiles || []).length > 1 ? `Set up ${a.label}` : 'Start with your résumé'; $('#welcomeMsg').textContent = ''; $('#welcomeDlg').showModal();
}
{ const done = () => { const a = (S.meta.profiles || []).find(x => x.active); if (a) ls.set(`lk2.welcomed.${a.id}`, true); };
  const finish = ok => { if (!ok) return; done(); $('#welcomeDlg').close(); goToSetting('profileForm'); };
  $('#welcomeDlg').addEventListener('close', done);
  $('#welcomeSkip').onclick = () => $('#welcomeDlg').close();
  $('#welcomePick').onclick = () => $('#welcomeFile').click();
  $('#welcomeFile').onchange = async e => { const file = e.target.files[0]; e.target.value = ''; if (file) finish(await importResume(file)); };
  $('#welcomePaste').onclick = () => openPaste(finish); }

// A short first-run tour: five cards, each on the screen it describes. The detail lives in Settings → Guide.
const TOUR = [
  { view: 'jobs', title: 'Roles land here', text: 'Every role Lookout finds shows up in this list, newest first, while it keeps scanning. Move with J and K, save with S, hide with X.' },
  { view: 'jobs', title: 'Open a role', text: 'A role shows which of its skills are on your profile, where it was found, and any published way to reach the company. Email drafts a note; AI prompt builds one you paste into your own AI.' },
  { view: 'foryou', title: 'For you', text: 'Roles that fit your profile, then close calls, each saying why. Lookout’s fixed rules decide: the place, the years and level a role asks for, who may apply, and the kinds of work you removed. Settings → How roles are chosen sets your limits.' },
  { view: 'signals', title: 'Signals', text: 'Startups that just raised money, and which of them have not posted roles yet. Lookout watches their careers pages.' },
  { view: 'pipeline', title: 'Pipeline', text: 'Roles you save land here. Drag them along as you apply and hear back. After a week Lookout asks whether you got a reply.' },
  { view: 'settings', title: 'Settings and the guide', text: 'Your résumé, phone alerts and sources are set here. LinkedIn and a few other sites whose terms forbid automated reading stay off until you switch them on in Sources. The Guide section explains every part of Lookout in detail.' },
];
let tourAt = -1, tourList = TOUR; // tourList: the steps for the screens this sidebar shows
function paintTour() {
  const s = tourList[tourAt]; const box = $('#tour'); if (!s) { box.hidden = true; $$('.tour-on').forEach(a => a.classList.remove('tour-on')); return; }
  if (S.view !== s.view) location.hash = '#' + s.view;
  $$('.tour-on').forEach(a => a.classList.remove('tour-on')); $$(`.nav a[data-view="${s.view}"], .tabbar a[data-view="${s.view}"]`).forEach(a => a.classList.add('tour-on'));
  $('#tourStep').textContent = `${tourAt + 1} of ${tourList.length}`; $('#tourTitle').textContent = s.title; $('#tourText').textContent = s.text;
  $('#tourBack').hidden = tourAt === 0; $('#tourNext').textContent = tourAt === tourList.length - 1 ? 'Open the guide' : 'Next';
  box.hidden = false;
}
function startTour() { tourList = TOUR.filter(s => !sideOff().has(s.view)); tourAt = 0; paintTour(); $('#tourNext').focus({ preventScroll: true }); }
function endTour(openGuide) { tourAt = -1; ls.set('lk2.tour', true); paintTour(); if (openGuide) showGuide(); }
function showGuide() { goToSetting('guideCard'); }
$('#tourNext').onclick = () => { if (tourAt >= tourList.length - 1) endTour(true); else { tourAt++; paintTour(); } };
$('#tourBack').onclick = () => { if (tourAt > 0) { tourAt--; paintTour(); } };
$('#tourSkip').onclick = () => endTour(false);
$('#tourAgain').onclick = () => startTour();
function maybeTour() {
  if (ls.get('lk2.tour', false) || tourAt >= 0) return;
  if ($('#welcomeDlg').open) return; // it starts when that closes
  startTour();
}
$('#welcomeDlg').addEventListener('close', () => setTimeout(() => {
  if (ls.get('lk2.tour', false) || tourAt >= 0) return;
  if (location.hash === '#settings') { ls.set('lk2.tour', true); toast('New to Lookout? There is a five-step tour.', { action: ['Take the tour', startTour], ms: 15000 }); } // just imported a résumé: do not pull them away from it
  else startTour();
}, 400));

// "My skills" / "Clear" in the Skills filter
$('#sheetBody').addEventListener('click', e => {
  if (e.target.closest('[data-noskills]')) return setFilters({ skills: [], notSkills: [] });
  if (!e.target.closest('[data-myskills]')) return;
  const mine = (profile().skills || []).filter(s => skillInfo(s).tech);
  if (!mine.length) { toast('Your profile has no skills yet', { action: ['Add them', () => { closeSheet(); goToSetting('skillAdd', 'center'); }] }); return; }
  setFilters({ skills: mine, skillsAll: false });
});

// ───────────────────────────────────────────── browser extension and other devices
let access = null, keyShown = false;
async function renderAccess() {
  try { access = await api('/api/access'); } catch { $('#tunRow').hidden = true; return; } // another device: these are set on the computer only
  $('#tunRow').hidden = false;
  $('#extFolder').textContent = access.extFolder;
  $('#extKey').textContent = keyShown ? access.extKey : '•'.repeat(24);
  $('#extStatus').textContent = access.extSeen ? `Paired · last used ${agoLong(Date.parse(access.extSeen))}` : 'Not paired yet';
  $('#lanToggle').checked = !!access.lan; $('#lanToggle').disabled = !!access.lanFixed; $('#devOn').hidden = !access.lan;
  $('#lanNote').textContent = access.lanFixed ? 'This Lookout was started with the HOST setting, which decides this, so the switch is locked.' : access.lan && !access.deviceLinks.length ? 'This computer is not on a network right now, so there is no link to give.' : '';
  $('#lanNote').hidden = !$('#lanNote').textContent;
  // each link says which network connection it belongs to; the one this computer really uses comes first
  const netOf = i => { const n = access.deviceNets?.[i]; return n ? `<span class="muted small">${esc(n.name)}${n.routed ? ', the one to use' : access.deviceNets.some(x => x.routed) ? ', a phone usually cannot reach this one' : ''}</span> ` : ''; };
  $('#devLinks').innerHTML = access.deviceLinks.map((u, i) => `<span class="chip">${netOf(i)}<span class="v" style="max-width:none">${esc(u.replace(/key=.*/, 'key=…'))}</span><button data-copylink="${esc(u)}" title="Copy link">${ic('copy')}</button></span>`).join('') || '<span class="muted small">No network address found.</span>';
  hydrateIcons($('#devCard'));
  $$('[data-copylink]').forEach(b => b.onclick = () => { navigator.clipboard?.writeText(b.dataset.copylink); toast('Link copied. Open it on your phone', { ms: 3000 }); });
  renderTunnel();
}
// the address for reaching Lookout from anywhere (the person's own tunnel): its phone link, a QR code drawn here, its state
function renderTunnel() {
  const t = access?.tunnel; $('#tunPort').textContent = access?.port || location.port || '4173';
  if (document.activeElement !== $('#tunUrl')) $('#tunUrl').value = t?.url || '';
  $('#tunRemove').style.display = t ? '' : 'none'; $('#tunOn').hidden = !t; // (a .btn's own display would show it while hidden)
  if (t) {
    $('#tunLink').textContent = t.link.replace(/key=.*/, 'key=…');
    try { $('#tunQr').innerHTML = qrSvg(t.link, { px: 168, label: 'QR code of the phone link' }); } catch { $('#tunQr').innerHTML = ''; }
    const why = esc((t.detail || '').replace(/^./, c => c.toUpperCase()));
    $('#tunState').innerHTML = t.state === 'reachable' ? '<span class="tag good">Reachable</span> <span class="muted">Lookout opened itself through this address.</span>'
      : t.state === 'unsafe' ? `<span class="tag warn">Not safe</span> ${why}. Stop the tunnel, then see How to set it up.`
      : t.state === 'down' ? `<span class="tag warn">Not answering</span> <span class="muted">${why}. Is the tunnel running?</span>`
      : '<span class="muted">Checking the address</span>';
  }
  $('#tunLocked').hidden = !access?.outside?.locked;
  const o = access?.outside; $('#tunCount').hidden = !(t || o?.wrongThisHour);
  $('#tunCount').textContent = `Wrong keys in the last hour: ${fmt(o?.wrongThisHour)}`;
  const w = access?.warning; $('#tunWarn').hidden = !w;
  if (w) { $('#tunWarnTitle').textContent = w.title; $('#tunWarnBody').textContent = w.body; }
  renderTunnelRun();
  renderSetup(); // the warning is first in Still to set up while it lasts
}
// "Start my tunnel when Lookout opens": Lookout runs the person's ngrok itself (src/tunnelrun.mjs). Its switch, what it is
// doing now, and Start now or Stop. For an address that is not ngrok's, only the line saying Lookout cannot start it.
function renderTunnelRun() {
  const t = access?.tunnel, r = access?.run; $('#tunRun').hidden = !t || !r;
  if (!t || !r) return;
  $('#tunRunRow').style.display = r.supported ? '' : 'none'; $('#tunRunOnly').hidden = r.supported; $('#tunRunLine').style.display = r.supported ? '' : 'none';
  if (!r.supported) return;
  $('#tunRunOn').checked = !!r.on;
  const since = r.since ? agoLong(Date.parse(r.since)) : '';
  $('#tunRunState').innerHTML = r.state === 'running' ? `<span class="tag good">Running</span> <span class="muted">Lookout started ngrok ${esc(since)}.</span>`
    : r.state === 'starting' ? '<span class="tag">Starting</span> <span class="muted">Lookout is starting ngrok.</span>'
    : r.state === 'outside' ? '<span class="tag">Running outside Lookout</span> <span class="muted">This address already works, so Lookout did not start a second ngrok.</span>'
    : r.state === 'stopped' ? `<span class="tag warn">Stopped</span> <span class="muted">${esc(r.reason || '')}</span>`
    : `<span class="muted">${r.on ? 'Not running.' : 'Off. Start ngrok yourself, or press Start now.'}</span>`;
  const go = $('#tunRunGo'); const live = r.state === 'running' || r.state === 'starting';
  go.hidden = r.state === 'outside'; go.textContent = live ? 'Stop' : 'Start now'; go.dataset.act = live ? 'stop' : 'start';
}
async function tunnelRunDo(b) {
  try { const r = await api('/api/access/tunnel/run', { method: 'POST', body: JSON.stringify(b) }); Object.assign(access || (access = {}), r); renderTunnel(); }
  catch (err) { $('#tunMsg').textContent = err.message; renderTunnel(); }
}
$('#tunRunOn').onchange = () => tunnelRunDo({ on: $('#tunRunOn').checked });
$('#tunRunGo').onclick = () => tunnelRunDo({ action: $('#tunRunGo').dataset.act || 'start' });
// Someone trying keys: told once on this computer (a toast) besides the line above. The new link is the person's call:
// Lookout never makes one by itself, since that would sign their own phone out while they are away.
let warnToasted = '';
async function newLinkNow() {
  try {
    await api('/api/access/rotate', { method: 'POST', body: JSON.stringify({ which: 'device' }) });
    await api('/api/access/unlock', { method: 'POST' });
    await api('/api/access/warning/dismiss', { method: 'POST' });
    toast('New link made. Devices that used the old one are signed out: open the new link on your own phone.'); renderAccess();
  } catch (err) { toast(err.message); }
}
function toastWarning() { const w = access?.warning; if (w && w.at !== warnToasted) { warnToasted = w.at; toast(w.title, { action: ['Make a new link', newLinkNow], ms: 20000 }); } }
$('#tunNewLink').onclick = newLinkNow;
$('#tunWarnClose').onclick = async () => { try { await api('/api/access/warning/dismiss', { method: 'POST' }); renderAccess(); } catch (err) { toast(err.message); } };
$('#tunForm').onsubmit = async e => {
  e.preventDefault(); const url = $('#tunUrl').value.trim(); if (!url) { $('#tunMsg').textContent = 'Paste the https:// address your tunnel gives you.'; return; }
  $('#tunMsg').textContent = 'Saving and checking the address';
  try { const r = await api('/api/access/tunnel', { method: 'POST', body: JSON.stringify({ url }) }); Object.assign(access || (access = {}), r); $('#tunUrl').blur(); renderTunnel(); $('#tunMsg').textContent = 'Saved'; }
  catch (err) { $('#tunMsg').textContent = err.message; }
};
$('#tunRemove').onclick = async () => {
  const ours = ['running', 'starting'].includes(access?.run?.state); // Lookout's own ngrok stops with the address
  try { const r = await api('/api/access/tunnel', { method: 'POST', body: JSON.stringify({ url: '' }) }); Object.assign(access || (access = {}), r); $('#tunUrl').value = ''; renderTunnel(); $('#tunMsg').textContent = ours ? 'Removed. Lookout stopped ngrok.' : 'Removed. Stop the tunnel program on this computer too.'; }
  catch (err) { $('#tunMsg').textContent = err.message; }
};
$('#tunCopy').onclick = () => { if (!access?.tunnel) return; navigator.clipboard?.writeText(access.tunnel.link); toast('Link copied. Treat it like a password', { ms: 3000 }); };
$('#tunRotate').onclick = () => $('#devRotate').click();
$('#tunUnlock').onclick = async () => { try { const r = await api('/api/access/unlock', { method: 'POST' }); Object.assign(access || (access = {}), r); renderTunnel(); $('#tunMsg').textContent = 'Unlocked. Phones with the link can open Lookout again.'; } catch (err) { $('#tunMsg').textContent = err.message; } };
$('#tunGuide').onclick = () => jumpInSettings(() => goToSetting('guideTunnel'));
$('#extShow').onclick = () => { keyShown = !keyShown; $('#extShow').textContent = keyShown ? 'Hide' : 'Show'; renderAccess(); };
$('#extCopy').onclick = async () => { if (!access) await renderAccess(); navigator.clipboard?.writeText(access.extKey); $('#extMsg').textContent = 'Pairing key copied. Paste it into the extension’s options.'; };
$('#extRotate').onclick = async () => { await api('/api/access/rotate', { method: 'POST', body: JSON.stringify({ which: 'ext' }) }); $('#extMsg').textContent = 'New key made. Paste it into the extension again.'; renderAccess(); };
$('#lanToggle').onchange = async e => {
  const on = e.target.checked;
  try { await api('/api/access/lan', { method: 'POST', body: JSON.stringify({ on }) }); } catch (err) { e.target.checked = !on; toast(err.message); return; }
  toast(on ? 'Lookout now answers phones and tablets on this Wi-Fi that have the link.' : 'Lookout answers only this computer again. Other devices are cut off.');
  setTimeout(renderAccess, 1500); // the scanner changes its address a moment after it replies
};
$('#devRotate').onclick = async () => { await api('/api/access/rotate', { method: 'POST', body: JSON.stringify({ which: 'device' }) }); toast('New link made. Devices that used the old one are signed out.'); renderAccess(); };

// ───────────────────────────────────────────── sources: discovery, pace, shared lists
const PACE_NOTE = {
  auto: 'Busy boards every 1 to 3 minutes, quiet ones up to hourly. Best for applying in the first hour.',
  saver: 'Every 30 minutes to 2 hours. Far fewer requests and less battery, but you hear about roles later, and LinkedIn alerts (only sent for roles under 2 hours old) become rare.',
  slow: 'Every 6 to 24 hours: a daily round-up. Phone alerts will mostly arrive too late to be first.',
};
function renderSourcesCard() {
  const s = S.meta.settings; const info = S.meta.sourceInfo || {};
  $('#discoverToggle').checked = s.discover !== false;
  $$('#srcCard [data-exp]').forEach(el => { el.checked = s.experimental?.[el.dataset.exp] === true; });
  renderLiOff();
  $$('#paceSeg button').forEach(b => b.classList.toggle('on', b.dataset.v === (s.pace || 'auto')));
  $$('#scopeSeg button').forEach(b => b.classList.toggle('on', b.dataset.v === (s.scope || 'computing')));
  $('#scopeNote').textContent = (s.scope || 'computing') === 'all' ? 'Every role from every board is kept: nursing, sales, civil engineering and so on. More to scan and store.' : 'Software, AI, data, security, infrastructure, robotics, embedded, chips, quant and new niches as they appear. Roles in other fields are skipped; ones in your pipeline stay.';
  $('#paceNote').textContent = PACE_NOTE[s.pace || 'auto'];
  $('#srcSummary').textContent = `${fmt(info.boards || 0)} boards · ${fmt(info.lists || 0)} lists`;
  renderTextRow(info.text);
  const st = info.starter;
  $('#starterRow').hidden = !st;
  if (st) { const left = st.boards - st.have; $('#starterNote').textContent = left > 0 ? `${fmt(st.boards)} boards and ${st.lists} lists that were posting roles recently${st.have ? `; you have ${fmt(st.have)} of them` : ''}` : `All ${fmt(st.boards)} boards are already in yours`; $('#starterAdd').disabled = left <= 0; }
}
// Posting text Lookout never had (R-4.1-02): how many roles still lack it, how many were read today, and the pause
function renderTextRow(t) {
  $('#textPause').checked = S.meta.settings.textPause === true; if (!t) return;
  const left = t.lacking ? `${fmt(t.lacking)} role${t.lacking === 1 ? '' : 's'} still have no posting text${t.readable < t.lacking ? ` (${fmt(t.readable)} can be read from their careers boards)` : ''}` : 'Every role has its posting text';
  $('#textNote').textContent = `${left}; ${fmt(t.readToday)} read today.`;
}
$('#textPause').onchange = async e => { await api('/api/settings', { method: 'POST', body: JSON.stringify({ textPause: e.target.checked }) }); await loadMeta(); renderSourcesCard(); srcSay(e.target.checked ? 'Lookout stops reading posting text until you switch this off.' : 'Lookout reads posting text again, a few a minute.'); };
const srcSay = t => { $('#srcMsg').textContent = t; };
const added = r => `${r.name === 'starter list' ? 'Starter list' : `“${r.name}”`}: added ${fmt(r.added)} board${r.added === 1 ? '' : 's'}${r.lists ? ` and ${r.lists} list${r.lists === 1 ? '' : 's'}` : ''}${r.had ? `, ${fmt(r.had)} you already had` : ''}${r.skipped ? `, ${r.skipped} not understood` : ''}.`;
$('#discoverToggle').onchange = async e => { await api('/api/settings', { method: 'POST', body: JSON.stringify({ discover: e.target.checked }) }); await loadMeta(); renderSourcesCard(); srcSay(e.target.checked ? 'Lookout will add new boards and lists as it finds them.' : 'Lookout will only use the boards and lists you have now, plus any you add.'); };
// Experimental sources: switching one on asks first, in plain words, because it goes against that site's terms.
const EXP_ASK = {
  linkedin: 'LinkedIn’s User Agreement says not to “use bots or other unauthorized automated methods to access the Services”, nor software or scripts to scrape or copy them.\n\nWith this on, Lookout reads LinkedIn’s public job search for the searches you set (Settings, LinkedIn searches), the pages anyone sees logged out, with no account, a few requests at a time. LinkedIn could block your connection. Switch it on?',
  ycSite: 'Y Combinator’s terms of use say not to use “robots, scraping or similar data gathering” on its site.\n\nWith this on, Lookout reads YC company pages for their roles and founders, slowly, under its own name. YC could block your connection. Switch it on?',
  wellfound: 'Wellfound’s terms of use say not to copy its content, including by “scraping”, without written permission.\n\nWith this on, Lookout reads public Wellfound company pages for their roles, one page at a time, under its own name. Wellfound could block your connection. Switch it on?',
  'amazon-careers': 'Amazon’s conditions of use allow no “collection or use of any job postings, descriptions” and no “use of data mining, robots, or similar data gathering and extraction tools”.\n\nWith this on, Lookout reads Amazon’s public careers site every 30 minutes for the countries in your profile (where you live, and where you may also work) and for remote roles, up to six requests at a time and ten seconds apart, and Amazon’s own websites when it looks for the company’s contacts, all under its own name, with no account. Off, it reads none of them. Amazon could block your connection. Switch it on?',
  'apple-careers': 'Apple’s website terms of use, which cover its associated sites, say you may not use any “deep-link”, “page-scrape”, “robot”, “spider” or other automatic device to access, acquire, copy or monitor any portion of the site.\n\nWith this on, Lookout reads Apple’s public careers site every 30 minutes for the countries in your profile (where you live, and where you may also work) and for remote roles, up to seven requests at a time and 20 seconds apart, and new roles’ own pages for their text, at most one a minute, and Apple’s own websites when it looks for the company’s contacts, all under its own name, with no account. Off, it reads none of them. Apple could block your connection. Switch it on?',
  bessemer: 'Bessemer’s terms of use say not to “engage in spidering, ‘screen scraping,’ ‘database scraping’… or any other automatic or unauthorized means of accessing” its site.\n\nWith this on, Lookout reads Bessemer’s public portfolio page once a day, under its own name, and keeps only company names. Bessemer could block your connection. Switch it on?',
  crv: 'CRV’s terms of use say you will not use its site in a manner that “‘Crawls,’ ‘scrapes,’ or ‘spiders’ any page, data, or portion” of it.\n\nWith this on, Lookout reads CRV’s public companies page once a day, under its own name, and keeps only company names and websites. CRV could block your connection. Switch it on?',
  peakxv: 'Peak XV’s terms of use say not to “use any data scraping, robots, spiders, or similar data gathering and extraction tools to access the Website for any purpose”.\n\nWith this on, Lookout reads Peak XV’s public list of company pages once a day, under its own name, and keeps only company names. Peak XV could block your connection. Switch it on?',
};
$$('#srcCard [data-exp]').forEach(el => el.onchange = async () => {
  const k = el.dataset.exp;
  if (el.checked && !confirm(EXP_ASK[k])) { el.checked = false; return; }
  try { await api('/api/settings', { method: 'POST', body: JSON.stringify({ experimental: { [k]: el.checked } }) }); await loadMeta(); renderSourcesCard(); srcSay(el.checked ? 'Switched on. You can switch it off here at any time.' : 'Switched off. Roles already found stay; nothing more is read from there.'); }
  catch (e) { el.checked = !el.checked; srcSay(e.message); }
});
$$('#scopeSeg button').forEach(b => b.onclick = async () => {
  if (b.classList.contains('on')) return;
  await api('/api/settings', { method: 'POST', body: JSON.stringify({ scope: b.dataset.v }) }); await loadMeta(); renderSourcesCard();
  toast(b.dataset.v === 'all' ? 'Keeping every field. Boards are read again in full over the next few minutes.' : 'Keeping computer-science roles only.');
  resync();
});
$$('#paceSeg button').forEach(b => b.onclick = async () => { await api('/api/settings', { method: 'POST', body: JSON.stringify({ pace: b.dataset.v }) }); await loadMeta(); renderSourcesCard(); });
$('#starterAdd').onclick = async () => { srcSay('Adding…'); try { const r = await api('/api/sources/starter', { method: 'POST', body: '{}' }); await loadMeta(); renderSourcesCard(); srcSay(added(r)); } catch (e) { srcSay(e.message); } };
$('#dataShare').onclick = () => jumpInSettings(() => goToSetting('srcCard'));
$('#importBtn').onclick = () => $('#importFile').click();
$('#importFile').onchange = async e => {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  if (file.size > 8e6) return srcSay('That file is too large to be a sources list.');
  srcSay('Adding…');
  try { const r = await api('/api/sources/import', { method: 'POST', body: JSON.stringify({ text: await file.text() }) }); await loadMeta(); renderSourcesCard(); srcSay(added(r)); } catch (err) { srcSay(err.message); }
};
$('#exportBtn').onclick = () => { $('#exportAll').textContent = `${fmt(S.meta.sourceInfo?.boards || 0)} boards and ${S.meta.sourceInfo?.lists || 0}`; $('#exportDlg').showModal(); };
$('#exportCancel').onclick = () => $('#exportDlg').close('cancel');
$('#exportDlg').addEventListener('close', async () => {
  if ($('#exportDlg').returnValue !== 'ok') return;
  const f = $('#exportForm'); const name = f.name.value.trim() || 'My Lookout sources';
  try {
    const data = await api(`/api/sources/export?scope=${f.scope.value}&name=${encodeURIComponent(name)}`);
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
    a.download = `${name.replace(/[^\w -]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'lookout-sources'}.json`; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    srcSay(`Saved ${fmt(data.boards.length)} boards and ${data.lists.length} lists to ${a.download}.`);
  } catch (e) { srcSay(e.message); }
});
$('#resetBtn').onclick = () => { $('#resetCount').textContent = `${fmt(S.meta.sourceInfo?.boards || 0)} boards and ${S.meta.sourceInfo?.lists || 0} lists`; $('#resetDlg').showModal(); };
$('#resetCancel').onclick = () => $('#resetDlg').close('cancel');
$('#resetDlg').addEventListener('close', async () => {
  if ($('#resetDlg').returnValue !== 'ok') return;
  try { const r = await api('/api/sources/reset', { method: 'POST', body: JSON.stringify({ stopDiscovery: $('#resetForm').stop.checked }) }); await loadMeta(); renderSourcesCard(); srcSay(`Removed ${fmt(r.removed)} boards and ${r.lists} lists.${r.kept ? ` Kept ${r.kept} you watch by hand.` : ''} Add the starter list or import one to begin again.`); } catch (e) { srcSay(e.message); }
});

// ───────────────────────────────────────────── the agent connector: connecting, a role's prepared work, Approvals, Applying
// A person's own AI agent (Claude Code, Cursor, ...) reaches Lookout through mcp/server.mjs. Everything it writes is
// shown here labelled as written by it, with when, as something to check.
const AG = { connect: null };
async function renderAgent() {
  let c; try { c = await api('/api/connect'); } catch { return; }
  AG.connect = c; renderSetup();
  $('#agentCmd').textContent = c.command;
  const line = $('#agentLine'); line.querySelector('.dot').classList.toggle('on', c.connected);
  line.lastElementChild.textContent = c.connected ? `Connected: ${c.client}, last seen ${agoLong(Date.parse(c.lastSeen))}` : 'Not connected yet';
  $('#agentContact').checked = !!c.contactDetails;
  $('#agentInUse').hidden = !c.connected; $('#agentChoice').classList.toggle('on', c.connected); $('#agentOff').hidden = !c.connected;
  renderRuns();
  api('/api/storage').then(d => { $('#repDataN').textContent = `${d.reputations ? `${plural(d.reputations, 'company', 'companies')} looked up, ` : 'Nothing looked up yet. What is looked up is kept '}with the pages each point came from. In the backup too.`; }).catch(() => { });
}
$('#agentCopy').onclick = async () => { if (!AG.connect) await renderAgent(); try { await navigator.clipboard.writeText(AG.connect.command); $('#agentMsg').textContent = 'Copied. Paste it into a terminal on this computer.'; } catch { $('#agentMsg').textContent = 'Copy did not work here: select the command and copy it.'; } };
$('#agentContact').onchange = async e => {
  try { await api('/api/settings', { method: 'POST', body: JSON.stringify({ agentContact: e.target.checked }) }); $('#agentMsg').textContent = e.target.checked ? 'Your agent can now use your contact details to fill forms.' : 'Your agent can no longer read your contact details.'; }
  catch (err) { e.target.checked = !e.target.checked; $('#agentMsg').textContent = err.message; }
};
$('#agentOff').onclick = async () => {
  if (!confirm('Disconnect your agent?\n\nLookout makes a new agent key, so every agent connected with the old one is cut off. Run the command again to connect one.')) return;
  try { await api('/api/connect/disconnect', { method: 'POST', body: '{}' }); $('#agentMsg').textContent = 'Disconnected. A new key was made.'; renderAgent(); renderAi(); } catch (e) { $('#agentMsg').textContent = e.message; }
};

// Applying (per profile): Ask me first, or Apply for me with its limits
// (Apply for me sends only for a role that fits by the rules: the match minimum is gone with the number, D1)
const AP_NUM = { applyDaily: 5, applyFirstN: 0 };
function renderApplying() {
  const s = S.meta.settings; const f = $('#applyCard'); const mode = s.applyMode === 'auto' ? 'auto' : 'ask';
  segOn('#apMode', mode);
  for (const [k, def] of Object.entries(AP_NUM)) if (f[k] && document.activeElement !== f[k]) f[k].value = s[k] ?? def;
  $('#apPause').checked = !!s.applyPaused;
  const open = (S.meta.profiles || []).find(x => x.active);
  $('#apWho').textContent = `${mode === 'auto' ? (s.applyPaused ? 'Apply for me, paused' : 'Apply for me') : 'Ask me first'}${(S.meta.profiles || []).length > 1 ? ` · for ${open?.label || 'this profile'}` : ''}`;
  hydrateIcons(f);
  // whether the browser extension can do the filling and sending (this computer only: elsewhere the line stays hidden)
  api('/api/access').then(a => { const l = $('#apExt'); if (!a?.ext) return; l.hidden = false; l.querySelector('.dot').classList.toggle('on', a.ext.paired && a.ext.auto); l.lastElementChild.innerHTML = extLine(a.ext); }).catch(() => { });
}
async function apSave(patch, msg = 'Saved') { try { await api('/api/settings', { method: 'POST', body: JSON.stringify(patch) }); await loadMeta(); renderApplying(); $('#apMsg').textContent = msg; } catch (e) { $('#apMsg').textContent = e.message; renderApplying(); } }
$('#apMode').onclick = e => {
  const b = e.target.closest('button[data-v]'); if (!b || b.classList.contains('on')) return;
  if (b.dataset.v === 'auto' && !confirm('Turn on Apply for me? It is in beta.\n\nLookout\'s browser extension will fill in and send applications in your name, in your own browser, within the limits in this card. A sent application cannot be recalled. Some employers\' terms do not allow automated applications. It always stops at a sign-in or a bot check and hands that application to you.\n\nEmployers\' forms differ, so look over what it sent in Approvals, under Everything sent.')) return;
  apSave({ applyMode: b.dataset.v }, b.dataset.v === 'auto' ? 'Apply for me is on, within the limits below.' : 'Ask me first: everything waits in Approvals for you, and you press Submit.');
};
for (const k of Object.keys(AP_NUM)) $('#applyCard')[k]?.addEventListener('change', e => { if (e.target.value.trim() === '') return; apSave({ [k]: Number(e.target.value) }); });
$('#apPause').onchange = e => apSave({ applyPaused: e.target.checked }, e.target.checked ? 'Paused: nothing is sent; ready applications wait in Approvals.' : 'Apply for me goes on.');
$('#applyCard').onsubmit = e => { e.preventDefault(); const f = e.target; const p = {}; for (const k of Object.keys(AP_NUM)) { if (!f[k]) continue; if (f[k].value.trim() === '') { $('#apMsg').textContent = 'Give every number a value.'; return; } p[k] = Number(f[k].value); } apSave(p); };
$('#apRecordLink').onclick = () => { AG.toRecord = true; };

// A role's prepared work: AI evaluation, Tailored CV, Cover letter, Application answers (each folded, with a summary)
const WHO = w => `${w?.agent || 'your agent'}${w?.at ? `, ${agoLong(Date.parse(w.at))}` : ''}`;
async function loadWork(j) {
  const box = $('#workBox'); if (!box) return;
  let d; try { d = await api('/api/work/' + encodeURIComponent(j.id)); } catch { box.innerHTML = ''; return; }
  if (S.detailJob?.id !== j.id || !$('#workBox')) return;
  const open = new Set($$('#workBox details[open]').map(x => x.dataset.part)); if (AG.openWork === j.id) { for (const p of ['eval', 'cv', 'cover', 'answers']) open.add(p); AG.openWork = null; }
  box.innerHTML = workHtml(j, d, open); hydrateIcons(box); wireWork(j, d); loadRoleRuns(j, d);
  const pb = $('#picksBox'); if (pb) { const po = new Set($$('#picksBox details[open]').map(x => x.dataset.part)); pb.innerHTML = picksHtml(d, po); hydrateIcons(pb); wirePicks(j, d); }
  if (open.size && AG.scrollWork) { AG.scrollWork = false; scrollUnderHead(box); }
}
/** Scroll the open role so `el` sits just below its header (which stays in place while the role scrolls). */
function scrollUnderHead(el) { const d = $('#detail'); const h = $('#detail .d-head'); if (!d || !el) return; d.scrollTop += el.getBoundingClientRect().top - (h ? h.getBoundingClientRect().bottom : d.getBoundingClientRect().top) - 12; }
function workHtml(j, d, open) {
  const w = d.work;
  if (!w || !(w.evaluation || w.cv || w.coverLetter || w.answers)) return `<p class="fine work-none">${d.agent ? `Nothing prepared for this role yet. Ask ${esc(d.agent.name)} to evaluate it, or to tailor a CV for it.` : 'Your own AI agent can write an evaluation, a tailored CV, a cover letter and the form\'s answers for this role.'} <button type="button" class="link" data-to="agentChoice">${d.agent ? 'Your agent' : 'Connect your agent'}</button></p>`;
  const o = p => open.has(p) ? ' open' : '';
  const note = (what, w2, extra = '') => `<div class="ai-note">${ic('info')}<span><b>Written by your agent, so check ${what}.</b> ${esc(WHO(w2))}${extra ? `. ${esc(extra)}` : ''}.</span></div>`;
  let h = '';
  const ev = w.evaluation;
  if (ev) {
    // the agent's one word is kept as its suggestion only (D17): never used for order, alerts or what counts as a fit
    const word = { apply: 'apply', consider: 'consider', stretch: 'a stretch', skip: 'skip' }[ev.verdict] || ev.verdict;
    h += `<details class="fold" data-part="eval"${o('eval')}><summary>AI evaluation<span class="tag ai">Written by your agent</span><span class="sum">${esc(`Your agent’s suggestion: ${word}${ev.summary ? `. ${ev.summary}` : ''}`)}</span></summary>
      <div style="margin-top:14px">${note('it', ev, 'It can misread what the employer wants')}</div>
      <div class="mid">${ic('info')}<span><b>Your agent’s suggestion: ${esc(word)}.</b> ${esc(ev.summary || '')}</span></div>
      <div class="sub-h">What fits</div><ul class="reasons">${ev.fit.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
      <div class="sub-h">Pay</div><p class="fine" style="margin:0">${esc(ev.pay)}</p>
      ${ev.companySigns?.length ? `<div class="sub-h">About the company</div><ul class="reasons">${ev.companySigns.map(s => `<li>${esc(s.text)} <a class="link" href="${href(s.source)}" target="_blank" rel="noreferrer">source</a></li>`).join('')}</ul>` : ''}
      ${ev.redFlags?.length ? `<div class="sub-h">What to check</div><ul class="reasons">${ev.redFlags.map(x => `<li class="flagged">${esc(x)}</li>`).join('')}</ul>` : ''}
      <div class="sub-h">Is the listing real</div><p class="fine" style="margin:0">${esc(ev.listingReal.verdict[0].toUpperCase() + ev.listingReal.verdict.slice(1))}${ev.listingReal.why ? `: ${esc(ev.listingReal.why)}` : '.'}</p>
      <p class="fine">${esc(outcome(j)?.skills.line || '')} Neither this nor your agent’s suggestion is a chance of getting the job.</p></details>`;
  }
  const cv = w.cv;
  if (cv) {
    const n = cv.counts;
    h += `<details class="fold" data-part="cv"${o('cv')}><summary>Tailored CV<span class="tag ai">Written by your agent</span><span class="sum">${esc(`Made ${agoLong(Date.parse(cv.at))} · ${n.lines} line${n.lines === 1 ? '' : 's'}${n.flagged ? ` · ${n.flagged} need${n.flagged === 1 ? 's' : ''} you` : ''}`)}</span></summary>
      ${cv.run ? `<p class="fine" style="margin-top:12px">Made by your agent (${esc(cv.run.program || 'your agent')}) in a run Lookout started when you asked.</p>` : ''}
      ${cv.note ? `<p class="fine" style="margin-top:12px"><b>Your agent's note:</b> ${esc(cv.note)}</p>` : ''}
      <p class="fine" style="margin-top:12px">Every line says where on your profile or your résumé it came from. A line Lookout could not find on either is marked: remove it, or confirm it if it is true. Until you confirm it, it is left out of the PDF.</p>
      ${cv.sections.map((s, si) => `<div class="sub-h">${esc(s.heading)}</div>${s.lines.length ? '' : `<p class="fine" style="margin:0">${esc((s.groups || []).map(g => g.title).join(', '))}</p>`}<ul class="cv-lines">${s.lines.map((l, li) => `<li class="${l.status === 'flagged' ? 'flag' : ''}"><span>${esc(l.text)}<small>${esc(l.status === 'flagged' ? 'Not found on your profile: remove or confirm' : l.status === 'confirmed' ? 'Confirmed by you: not found on your profile' : l.why)}</small></span>${l.status === 'flagged' ? `<span class="form-foot" style="margin:0"><button type="button" class="btn sm" data-cvl="remove" data-s="${si}" data-l="${li}">Remove</button><button type="button" class="btn sm" data-cvl="confirm" data-s="${si}" data-l="${li}">Confirm</button></span>` : ''}</li>`).join('')}</ul>`).join('')}
      <div class="form-foot" style="margin-top:14px"><a class="btn" href="/api/work/${encodeURIComponent(j.id)}/cv.pdf" download id="cvPdf">Download PDF</a><span class="muted small">One page, with your name and contact details at the top. ${esc(WHO(cv))}: check it before you send it.</span></div></details>`;
  }
  const cl = w.coverLetter;
  if (cl) h += `<details class="fold" data-part="cover"${o('cover')}><summary>Cover letter<span class="tag ai">Written by your agent</span><span class="sum">${esc(`${cl.words} words · not sent`)}</span></summary>
      <div style="margin-top:14px">${note('it', cl, 'It should use only what is on your profile and in the posting')}</div>
      <div class="form"><label>Letter<textarea rows="9" id="coverText">${esc(cl.text)}</textarea></label></div>
      <div class="form-foot"><a class="btn" href="/api/work/${encodeURIComponent(j.id)}/cover.pdf" download id="coverPdf">Download PDF</a><button type="button" class="btn" id="coverCopy">Copy</button><button type="button" class="btn ghost" id="coverSave">Save changes</button><span class="muted small" id="coverMsg">${cl.editedAt ? `Edited by you ${esc(agoLong(Date.parse(cl.editedAt)))}` : ''}</span></div></details>`;
  const an = w.answers;
  if (an) {
    const need = an.items.filter(x => x.needsYou).length; const appr = w.approval;
    h += `<details class="fold" data-part="answers"${o('answers')}><summary>Application answers${appr?.status === 'waiting' ? '<span class="tag warn">Waiting in Approvals</span>' : `<span class="tag ai">Written by your agent</span>`}<span class="sum">${esc(`${an.items.length} answer${an.items.length === 1 ? '' : 's'} to the form's questions${need ? `, ${need} need${need === 1 ? 's' : ''} you` : ''}`)}</span></summary>
      <div style="margin-top:14px">${note('them', an, 'Nothing is sent until you, or Apply for me within your limits, send it')}</div>
      <ul class="cv-lines">${an.items.map((x, i) => `<li class="${x.needsYou ? 'flag' : ''}"><span><b>${esc(x.question)}</b><small>${x.answer ? `${esc(x.answer)}<br>From: ${esc(x.source)}` : 'Not found on your profile: answer it yourself'}</small></span>${x.needsYou ? `<button type="button" class="btn sm" data-ans="${i}">Answer</button>` : ''}</li>`).join('')}</ul>
      ${appr ? `<div class="form-foot" style="margin-top:12px"><a class="btn" href="#approvals">Review in Approvals</a></div>` : ''}</details>`;
  }
  return h;
}
/** What goes on this role's CV: who chooses (from the profile's default), and, unless the agent decides, a checklist. */
function picksHtml(d, open) {
  const pk = d.picks; if (!pk) return '';
  const W = cvModeWords(); const mode = pk.mode;
  const seg = `<div class="seg" id="pkSeg">${['agent', 'assist', 'you'].map(v => `<button type="button" data-v="${v}" class="${v === mode ? 'on' : ''}" aria-pressed="${v === mode}">${W[v]}</button>`).join('')}</div>`;
  let list = '';
  if (mode !== 'agent') {
    // each box names its entry by id (the profile's structured entries, public/person.mjs), as the picks are kept
    const sec = (k, title, fmt) => (pk.items[k].length ? `<div class="sub-h">${title}</div>${pk.items[k].map(x => `<label class="check"><input type="checkbox" data-pk="${k}" data-t="${esc(x.id)}"${x.on ? ' checked' : ''}><span>${fmt(x)}</span></label>`).join('')}` : '');
    list = sec('projects', 'Projects', x => `${esc(x.name)}${x.stack ? ` <span class="muted">${esc(x.stack)}</span>` : ''}${x.links.map(u => ` <a class="link" href="${href(u)}" target="_blank" rel="noreferrer">${esc(u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))}</a>`).join('')}`)
      + sec('experience', 'Experience', x => esc(x.text)) + sec('education', 'Education', x => esc(x.text));
    const on = pk.items.skills.filter(s => s.on), off = pk.items.skills.filter(s => !s.on);
    if (pk.items.skills.length) list += `<div class="sub-h">Skills</div><div class="chipset edit">${on.map(s => `<span class="chip tech"><span class="v">${esc(s.name)}</span><button type="button" data-pkskill="${esc(s.name)}" title="Take ${esc(s.name)} off this CV">${ic('x')}</button></span>`).join('') || '<span class="muted small">None.</span>'}</div>${off.length ? `<p class="fine">Taken off: ${esc(off.map(s => s.name).join(', '))}. <button type="button" class="link" id="pkSkillsBack">Put them back</button></p>` : ''}`;
  }
  return `<details class="fold" data-part="cvpicks"${open.has('cvpicks') ? ' open' : ''}><summary>What goes on the CV<span class="sum">${esc(W[mode])}${mode !== pk.defaultMode ? ' for this role' : ''}</span></summary>
    <div class="form" style="margin-top:12px"><div class="pref"><span><b>Who chooses</b><small>${esc(cvModeHint()[mode])}</small></span>${seg}</div>${list}</div></details>`;
}
function wirePicks(j, d) {
  const box = $('#picksBox'); const pk = d.picks; if (!box || !pk) return;
  const state = () => { const off = { projects: [], experience: [], education: [], skills: pk.items.skills.filter(s => !s.on).map(s => s.name) }; for (const k of ['projects', 'experience', 'education']) off[k] = pk.items[k].filter(x => !x.on).map(x => x.id); return { mode: pk.mode, off }; };
  const save = async b => { try { await api(`/api/work/${encodeURIComponent(j.id)}/picks`, { method: 'POST', body: JSON.stringify(b) }); loadWork(j); } catch (e) { toast(e.message); } };
  $$('#pkSeg button', box).forEach(b => b.onclick = () => save({ ...state(), mode: b.dataset.v }));
  $$('[data-pk]', box).forEach(c => c.onchange = () => { const s = state(); const k = c.dataset.pk; s.off[k] = s.off[k].filter(t => t !== c.dataset.t); if (!c.checked) s.off[k].push(c.dataset.t); save(s); });
  $$('[data-pkskill]', box).forEach(b => b.onclick = () => { const s = state(); s.off.skills.push(b.dataset.pkskill); save(s); });
  box.querySelector('#pkSkillsBack')?.addEventListener('click', () => { const s = state(); s.off.skills = []; save(s); });
}
function wireWork(j, d) {
  const box = $('#workBox'); const post = async b => { const r = await api('/api/work/' + encodeURIComponent(j.id), { method: 'POST', body: JSON.stringify(b) }); return r; };
  $$('[data-cvl]', box).forEach(b => b.onclick = async () => { try { await post({ cvLine: { section: Number(b.dataset.s), line: Number(b.dataset.l), action: b.dataset.cvl } }); toast(b.dataset.cvl === 'remove' ? 'Line removed from the CV' : 'Line confirmed: it goes into the PDF'); loadWork(j); } catch (e) { toast(e.message); } });
  // the file is made from the saved text: what was typed since is saved first
  box.querySelector('#coverPdf')?.addEventListener('click', async e => { const a = e.currentTarget; if (a.dataset.saved) { delete a.dataset.saved; return; } const t = $('#coverText'); if (t.value === t.defaultValue) return; e.preventDefault(); try { await post({ coverLetter: t.value }); t.defaultValue = t.value; $('#coverMsg').textContent = 'Saved'; a.dataset.saved = '1'; a.click(); } catch (x) { $('#coverMsg').textContent = x.message; } });
  box.querySelector('#coverCopy')?.addEventListener('click', async () => { try { await navigator.clipboard.writeText($('#coverText').value); $('#coverMsg').textContent = 'Copied.'; } catch { $('#coverMsg').textContent = 'Copy did not work here: select the text and copy it.'; } });
  box.querySelector('#coverSave')?.addEventListener('click', async () => { try { await post({ coverLetter: $('#coverText').value }); $('#coverMsg').textContent = 'Saved'; } catch (e) { $('#coverMsg').textContent = e.message; } });
  $$('[data-ans]', box).forEach(b => b.onclick = () => {
    const li = b.closest('li'); const i = Number(b.dataset.ans); b.remove();
    li.querySelector('small').innerHTML = `<textarea rows="2" class="note" aria-label="Your answer"></textarea><span class="form-foot" style="margin:6px 0 0"><button type="button" class="btn sm primary">Save answer</button></span>`;
    li.querySelector('textarea').focus();
    li.querySelector('.btn.primary').onclick = async () => { try { await post({ answer: { index: i, text: li.querySelector('textarea').value } }); loadWork(j); } catch (e) { toast(e.message); } };
  });}

// "Make my CV for this role" and "Prepare this application" (src/rolerun.mjs): Lookout starts the person's agent for
// one role, with no conversation; the state shows the way a reputation look-up does (waiting, running, done, failed)
const ROLE_RUN = { cv: { button: 'Make my CV for this role', doing: 'Making your CV', done: 'Your agent made the CV below', again: 'Make it again', anyway: 'Make my CV anyway', queued: 'Your CV is waiting its turn', what: 'a tailored CV and its PDF, from your profile only' },
  prepare: { button: 'Prepare this application', doing: 'Preparing this application', done: 'Your agent prepared this application. It waits in Approvals', again: 'Prepare it again', anyway: 'Prepare it anyway', queued: 'This application is waiting its turn', what: 'an evaluation, a tailored CV and its PDF, a cover letter if the posting asks for one, and answers to questions the posting lists. It never opens or sends the form' } };
// with Apply for me on (not paused), the second button prepares and then sends through the browser (src/applysend.mjs)
const PREP_AUTO = { button: 'Apply for me', doing: 'Preparing this application', again: 'Apply for me again', anyway: 'Apply for me anyway', queued: 'This application is waiting its turn',
  what: 'an evaluation, a tailored CV and its PDF, a cover letter if the posting asks for one, and answers to questions the posting lists. Then Lookout opens the form in your browser, and its extension fills it, attaches the CV and presses Submit. It stops for you at a sign-in, a check or a question it cannot answer. Apply for me is in beta: look over what it sent in Approvals' };
const pkgSaid = p => !p ? '' : p.state === 'sent' ? `Sent${p.sentAt ? ` ${agoLong(Date.parse(p.sentAt))}` : ''}` : p.state === 'sending' ? 'Lookout is filling and sending it in your browser' : p.state === 'needs' ? `It needs you: ${p.reason || 'see Approvals'}` : p.state === 'filled' ? 'Filled in your browser: check it and press Submit' : 'It waits in Approvals';
const usd = n => `$${Number(n).toFixed(2)}`;
async function loadRoleRuns(j, work) {
  const box = $('#runBox'); if (!box) return;
  let d; try { d = await api(`/api/role-run?id=${encodeURIComponent(j.id)}`); } catch { box.innerHTML = ''; return; }
  if (S.detailJob?.id !== j.id || $('#runBox') !== box) return;
  if (!work?.agent && !d.on) { box.innerHTML = ''; return; } // nothing connected: the box below says how to connect
  if (!d.on) { box.innerHTML = `<p class="fine work-none">Lookout can start your agent to make a CV for this role or prepare this application, with nothing to answer. <a class="link" href="#settings" data-to="runRow">Let Lookout start your agent</a> is off.</p>`; return; }
  const autoOn = d.apply?.mode === 'auto' && !d.apply.paused;
  const one = kind => {
    const x = d[kind]; const W = kind === 'prepare' && autoOn ? PREP_AUTO : ROLE_RUN[kind]; const lim = `up to ${durShort(x.limits.minutes * 6e4)} and ${usd(x.limits.budgetUsd)}`;
    // what sending needs: the extension paired and allowed to act by itself, said plainly with the place to fix it
    const needs = kind === 'prepare' && autoOn && d.apply.ext && !(d.apply.ext.paired && d.apply.ext.auto) ? `<p class="rep-note">${extLine(d.apply.ext)}</p><p class="fine">Until then, Lookout opens the form and you fill it in.</p>` : '';
    const pkg = kind === 'prepare' && d.apply?.package && x.state === 'saved' ? d.apply.package : null;
    if (x.state === 'queued') return `<div class="rep-wait"><span class="spin"></span><span><b>${W.queued}.</b> ${esc(d.program)} is on another task${x.ahead ? `, and ${fmt(x.ahead)} more ${x.ahead === 1 ? 'is' : 'are'} ahead of this one` : ''}. This starts by itself; you can carry on.</span><button type="button" class="btn sm" data-rr-cancel="${kind}">Cancel</button></div>`;
    if (x.state === 'running') return `<div class="rep-wait"><span class="spin"></span><span><b>${W.doing}.</b> Lookout started ${esc(d.program)} ${esc(agoLong(Date.parse(x.startedAt)))}, ${lim}.</span><button type="button" class="btn sm" data-rr-cancel="${kind}">Cancel</button></div>`;
    // held: Lookout's rules would hold the role back, or the agent stopped on a requirement. The reason shows first; the Anyway button is the person's override
    const stopped = x.state === 'ended'; const anyway = !!d.held || stopped;
    const btn = (label, primary) => `<button type="button" class="btn${primary ? ' primary' : ''} sm" data-rr="${kind}"${anyway ? ' data-rr-over="1"' : ''}${x.why ? ' disabled' : ''}>${anyway ? W.anyway : label}</button>`;
    const said = x.state === 'saved' ? `<p class="fine"><b>${kind === 'prepare' && pkg ? `Your agent prepared this application. ${esc(pkgSaid(pkg))}` : ROLE_RUN[kind].done}${kind === 'prepare' ? ` (<a class="link" href="#approvals">open Approvals</a>)` : ''}.</b> ${esc(repDay(x.endedAt))} at ${esc(repTime(x.endedAt))}${x.costUsd !== null ? `, ${usd(x.costUsd)} as reported by ${esc(d.program)}` : ''}.</p>`
      : ['timeout', 'error', 'ended', 'cancelled'].includes(x.state) ? `<p class="rep-note">${x.state === 'cancelled' ? '' : 'It did not finish. '}${esc(x.note || '')}</p>` : '';
    const off = !x.allowed ? ` <a class="link" href="#settings" data-to="runRow">Switch it on</a>.` : '';
    return `${said}<div class="rep-ask">${btn(x.state === 'saved' ? W.again : W.button, x.state !== 'saved')}<div class="rep-ask-txt">${d.held ? `<p class="rep-note">${esc(d.held)} The choice is yours: your agent will do it if you ask.</p>` : stopped ? `<p class="fine">The choice is yours: ask again and your agent will do it without stopping.</p>` : ''}<p class="fine">${esc(d.program)} makes ${W.what}, ${lim}.</p>${needs}${x.why ? `<p class="fine">${esc(x.why)}${off}</p>` : ''}</div></div>`;
  };
  box.innerHTML = `<details class="fold" data-part="runs"${S.runsOpen === false ? '' : ' open'}><summary>Your agent, started by Lookout<span class="sum">${esc(['cv', 'prepare'].map(k => d[k].state === 'running' ? `${ROLE_RUN[k].doing}…` : '').filter(Boolean).join(' ') || 'Nothing to answer: it does the task and stops')}</span></summary><div style="margin-top:12px">${one('cv')}${one('prepare')}</div></details>`;
  hydrateIcons(box);
  box.querySelector('details').addEventListener('toggle', e => { S.runsOpen = e.target.open; });
  const post = async (b, body) => { b.disabled = true; try { await api('/api/role-run', { method: 'POST', body: JSON.stringify(body) }); } catch (e) { toast(e.message); } loadRoleRuns(j, work); };
  $$('[data-rr]', box).forEach(b => b.onclick = () => post(b, { id: j.id, kind: b.dataset.rr, ...(b.dataset.rrOver ? { override: true } : {}) }));
  $$('[data-rr-cancel]', box).forEach(b => b.onclick = () => post(b, { id: j.id, kind: b.dataset.rrCancel, action: 'cancel' }));
}

// Approvals: what the agent prepared and holds for the person, and the record of every form it filled
// the nav count: what waits for the person's yes, and what the browser extension stopped at for them
const apprNeedN = d => d.waiting.length + (d.active || []).filter(x => x.status === 'needs').length;
const countApprovals = () => api('/api/approvals?n=1').then(d => { const n = apprNeedN(d); $('#nApprovals').textContent = n ? fmt(n) : ''; if ($('#apprCount')) $('#apprCount').textContent = n ? fmt(n) : ''; }).catch(() => { });
/** Whether Lookout's browser extension can do its part (src/applysend.mjs): one plain sentence, and a link to fix it. */
function extLine(ext) {
  if (!ext) return '';
  if (!ext.paired) return 'The browser extension is not paired with Lookout yet, so nothing is filled or sent for you. <button type="button" class="link" data-to="extCard">Pair it</button>';
  if (!ext.auto) return 'The browser extension is paired but not allowed to act by itself: in its panel or settings, switch on “Let Lookout fill and send forms by itself”. <button type="button" class="link" data-to="extCard">Browser extension</button>';
  return 'The browser extension is paired and may act by itself.';
}
const APPR_STATE = { sending: ['Sending', ''], needs: ['Needs you', 'warn'], filled: ['Filled', 'good'] };
async function renderApprovals() {
  let d; try { d = await api(`/api/approvals?n=${AG.recordAll ? 500 : 50}`); } catch (e) { $('#apprFull').innerHTML = `<p class="muted">${esc(e.message)}</p>`; return; }
  AG.appr = d; const active = d.active || []; const need = apprNeedN(d);
  $('#apprCount').textContent = need ? fmt(need) : ''; $('#nApprovals').textContent = need ? fmt(need) : '';
  $('#apprRule').innerHTML = `Applying is set to <b>${d.rules.mode}</b>${d.rules.limits.paused && d.rules.mode === 'Apply for me' ? ', paused' : ''}. ${d.agent ? `Your agent: ${esc(d.agent.name)}.` : 'No agent is connected.'} <button type="button" class="link" data-to="applyCard">Applying settings</button>${d.extension ? `<br>${extLine(d.extension)}` : ''}`;
  const head = x => `${logo(x.company, x.domain)}<div style="min-width:0"><h3 class="r-title"><a href="#" data-review="${esc(x.jobId)}">${esc(x.title)}</a></h3><div class="r-sub"><span class="r-co">${esc(x.company)}</span>${x.place && x.place !== 'not stated' ? `<span class="r-loc">${esc(x.place)}</span>` : ''}</div>`;
  // waiting for the person: Approve hands it to the browser extension, which sends it (Apply for me) or fills it for them to send
  const card = x => `<div class="card appr-card" data-appr="${esc(x.id)}"><div class="appr-row">${head(x)}
      <div class="made">${x.made.map(m => `<span class="tag">${esc(m)}</span>`).join('')}<span class="tag ai">Written by your agent, check it</span>${x.needs.map(m => `<span class="tag warn">${esc(m)}</span>`).join('')}${x.closed ? '<span class="tag closed">Closed</span>' : ''}</div>
      <p class="why">Here because: ${esc(x.reason)} Prepared by ${esc(x.agent)} ${esc(agoLong(Date.parse(x.at)))}.</p>${x.formSeen ? '' : `<p class="why appr-unseen">Lookout has not seen this form's questions yet${x.formRead?.why ? `: ${esc(String(x.formRead.why).replace(/[.\s]+$/, ''))}` : ''}. There is nothing real to approve. Open the form: sign in there if it asks, then your agent reads the real form and fills it in your browser, and you check it and press Submit there.${x.made.some(m => / to questions the posting lists$/.test(m)) ? ' The answers listed above were written from the posting, not from the form.' : ''}</p>`}</div>
    <div class="appr-acts">${x.formSeen ? `<button type="button" class="btn primary" data-approve="${esc(x.id)}">${d.sendsNow ? 'Approve and send' : 'Approve and fill'}</button>` : `<button type="button" class="btn primary" data-open-form="${esc(x.id)}">Open the form</button>`}<button type="button" class="btn" data-review="${esc(x.jobId)}">Review</button><button type="button" class="btn ghost danger" data-discard="${esc(x.id)}">Discard</button></div></div></div>`;
  // in the browser's hands: sending, needs you (with the reason and the questions), filled (the person presses Submit)
  // (a reason that lists the questions is cut at its colon: the questions follow as a list)
  const said = x => x.status === 'needs' ? `${esc(x.hold?.questions?.length && x.hold.kind === 'questions' ? String(x.hold.reason || '').replace(/:\s[\s\S]*$/, ':') : x.hold?.reason || 'Lookout stopped on this form for you.')}`
    : x.status === 'filled' ? 'Filled by Lookout in your browser. Check it and press Submit yourself.'
    : x.openedAt ? `Lookout opened the form in your browser ${esc(agoLong(Date.parse(x.openedAt)))}; the extension is filling it${x.sendMode === 'send' ? ' and sends it' : ' for you to send'}.` : 'Waiting its turn: Lookout opens one form at a time.';
  const activeCard = x => `<div class="card appr-card" data-appr="${esc(x.id)}" data-state="${esc(x.status)}"><div class="appr-row">${head(x)}
      <div class="made"><span class="tag ${APPR_STATE[x.status][1]}">${APPR_STATE[x.status][0]}</span><span class="tag">${x.sendMode === 'send' ? 'Apply for me: Lookout presses Submit' : 'You press Submit'}</span>${x.closed ? '<span class="tag closed">Closed</span>' : ''}</div>
      <p class="why">${said(x)}</p>${x.agentNote ? `<p class="why muted">${esc(x.agentNote)}</p>` : ''}${x.status === 'filled' && x.answersOnForm?.length ? `<details class="appr-answers"><summary>What the form holds now (${fmt(x.answersOnForm.length)})</summary><ul class="reasons">${x.answersOnForm.map(a => `<li>${esc(a.label || 'A question')}: ${esc(a.value)}</li>`).join('')}</ul></details>` : ''}${x.status === 'needs' && x.hold?.questions?.length ? `<ul class="reasons">${x.hold.questions.map(q => `<li>${esc(q)}</li>`).join('')}</ul>` : ''}</div>
    <div class="appr-acts">${x.status === 'needs' ? `<button type="button" class="btn primary" data-retry="${esc(x.id)}">Try again</button>` : ''}${x.status !== 'sending' ? `<a class="btn" href="${href(x.applyUrl)}" target="_blank" rel="noreferrer">Open the form</a>` : ''}<button type="button" class="btn" data-review="${esc(x.jobId)}">Review</button><button type="button" class="btn ghost danger" data-discard="${esc(x.id)}">Discard</button></div></div></div>`;
  const groups = [['Needs you', active.filter(x => x.status === 'needs')], ['Waiting for you', d.waiting], ['Filled: press Submit yourself', active.filter(x => x.status === 'filled')], ['Sending', active.filter(x => x.status === 'sending')]].filter(([, l]) => l.length);
  $('#apprFull').innerHTML = groups.map(([t, l]) => `<div class="sub-h appr-h">${esc(t)} <span class="muted">${fmt(l.length)}</span></div>${l.map(x => x.status === 'waiting' ? card(x) : activeCard(x)).join('')}`).join('');
  const any = d.waiting.length + active.length; $('#apprFull').hidden = !any; $('#apprEmpty').hidden = !!any;
  $('#apprEmptyText').textContent = d.agent ? 'When your agent prepares an application, with a tailored CV, a cover letter and the form\'s answers, it waits here until you approve it. With Apply for me on, the browser extension sends it, and it shows here while it is sent or when it needs you.' : 'Connect your own AI agent (Settings → AI) and it can prepare applications, with a tailored CV, a cover letter and the form\'s answers. Each waits here until you approve it.';
  // the record
  const rec = d.record;
  // a record the agent stopped at for you, once you approved its package: it no longer reads as stopped
  const okd = x => !x.submitted && x.lookoutId ? (d.decided || []).find(p => p.status === 'approved' && p.jobId === x.lookoutId) : null;
  const sent = x => x.submitted ? `Sent by ${x.submittedBy === 'agent' || x.submittedBy === 'extension' ? esc(x.agent || 'your agent') : 'you'}` : x.by === 'extension' && !x.stoppedAt ? `Filled by ${esc(x.agent)}` : okd(x) ? `Approved by you ${esc(agoLong(Date.parse(okd(x).approvedAt)))}: yours to fill and send` : x.stoppedAt ? `Stopped: ${esc(x.stoppedAt)}` : 'Filled, not sent';
  $('#apprRecordN').textContent = d.recordTotal ? `${fmt(d.recordTotal)} form${d.recordTotal === 1 ? '' : 's'}` : '';
  $('#apprRecordList').innerHTML = rec.length ? rec.map(x => `<details class="rec"><summary><span><b>${esc(x.title || 'Application')}</b>${x.company ? ` · ${esc(x.company)}` : ''}<small>${esc(x.site)} · ${esc(agoLong(x.updatedAt))} · ${x.pages.length} page${x.pages.length === 1 ? '' : 's'}, ${fmt(x.pages.reduce((n, p) => n + p.fields.length, 0))} questions</small></span><span class="tag ${x.submitted || okd(x) ? 'good' : x.stoppedAt ? 'warn' : ''}">${sent(x)}</span></summary>
      ${x.pages.map((p, i) => `<div class="sub-h" style="margin-top:12px">Page ${i + 1}</div><ul class="cv-lines">${p.fields.map(f => `<li><span>${esc(f.label || f.kind)}${f.required ? ' <span class="muted small">required</span>' : ''}<small>${f.recorded ? (f.value ? esc(f.value.length > 160 ? f.value.slice(0, 157) + '…' : f.value) : 'empty') : 'not recorded'}${f.by && f.by !== 'empty' && f.by !== 'unknown' ? ` · by ${f.by === 'agent' ? 'your agent' : f.by === 'extension' ? 'Lookout' : 'you'}` : ''}</small></span></li>`).join('')}</ul>`).join('')}${x.note ? `<p class="fine">${esc(x.note)}</p>` : ''}</details>`).join('')
    + (d.recordTotal > rec.length ? `<p class="fine">Showing ${fmt(rec.length)} of ${fmt(d.recordTotal)}, newest first. <button type="button" class="link" id="recAll">Show ${d.recordTotal > 500 ? 'the latest 500' : `all ${fmt(d.recordTotal)}`}</button></p>` : '')
    : '<p class="muted" style="margin:0">Nothing yet. Each form your agent fills, sends or stops at is listed here.</p>';
  // approved, sent and discarded packages
  const dec = d.decided; const det = $('#apprDecided'); det.hidden = !dec.length;
  if (dec.length) {
    det.querySelector('summary').textContent = `${fmt(d.decidedTotal)} approved, sent or discarded${d.decidedTotal > dec.length ? ` (the latest ${dec.length} shown)` : ''}`;
    $('#apprDecidedList').innerHTML = dec.map(x => `<div class="hid-row"><span><b>${esc(x.title)}</b> · ${esc(x.company)} · ${esc({ approved: 'approved', sent: 'sent', discarded: 'discarded' }[x.status])} ${esc(agoLong(Date.parse(x.sentAt || x.approvedAt || x.discardedAt || x.at)))}</span>${x.status === 'sent' ? '' : `<button class="btn sm ghost" data-undo="${esc(x.id)}">${x.status === 'discarded' ? 'Put back' : 'Back to waiting'}</button>`}</div>`).join('');
  }
  hydrateIcons($('#v-approvals'));
  const act = (id, action) => api('/api/approvals/' + encodeURIComponent(id), { method: 'POST', body: JSON.stringify({ action }) });
  // Approve: Lookout opens the form in your browser (one at a time) and the extension fills it, and in Apply for me sends it
  $$('[data-approve]').forEach(b => b.addEventListener('click', () => { b.disabled = true; act(b.dataset.approve, 'approve').then(x => { toast(x.sendMode === 'send' ? 'Approved. Lookout opens the form in your browser, and the extension fills and sends it.' : 'Approved. Lookout opens the form in your browser and the extension fills it. You check it and press Submit.'); renderApprovals(); }).catch(e => { b.disabled = false; toast(e.message); }); }));
  $$('[data-open-form]').forEach(b => b.addEventListener('click', () => { b.disabled = true; act(b.dataset.openForm, 'open').then(() => { toast('Lookout opens the form in your browser. Sign in there if it asks; then your agent reads and fills the real form, and you check it and press Submit.'); renderApprovals(); }).catch(e => { b.disabled = false; toast(e.message); }); }));
  $$('[data-retry]').forEach(b => b.onclick = async () => { b.disabled = true; try { await act(b.dataset.retry, 'retry'); toast('Lookout opens the form again in your browser.'); renderApprovals(); } catch (e) { b.disabled = false; toast(e.message); } });
  $$('[data-discard]').forEach(b => b.onclick = async () => { try { await act(b.dataset.discard, 'discard'); renderApprovals(); toast('Discarded', { undo: async () => { await act(b.dataset.discard, 'undo'); renderApprovals(); } }); } catch (e) { toast(e.message); } });
  $$('[data-undo]').forEach(b => b.onclick = async () => { try { await act(b.dataset.undo, 'undo'); renderApprovals(); } catch (e) { toast(e.message); } });
  $$('#v-approvals [data-review]').forEach(b => b.onclick = e => { e.preventDefault(); AG.openWork = b.dataset.review; AG.scrollWork = true; openRoleFrom(b.dataset.review, 60); });
  $('#recAll')?.addEventListener('click', () => { AG.recordAll = true; renderApprovals(); });
  if (AG.toRecord) { AG.toRecord = false; setTimeout(() => $('#apprRecord').scrollIntoView({ block: 'start' }), 50); }
}

// ───────────────────────────────────────────── a company's page and its reputation (src/reputation.mjs)
// What people have written about working at a company: good points and bad points written by AI from the pages linked
// under each, with dates, newest first; older than two years kept apart; pay remarks quoted. No score, rating or verdict
// anywhere. Lookout's own hiring history and the links to review sites need no AI and show in every state.
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const repDay = t => { const d = new Date(t); return Number.isFinite(d.getTime()) ? `${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()}` : ''; };
const repTime = t => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const repMonth = s => { const m = /^(\d{4})(?:-(\d{2}))?/.exec(s || ''); return !m ? 'date not stated' : m[2] ? `${MON[+m[2] - 1]} ${m[1]}` : m[1]; };
const repMonthLong = s => { const m = /^(\d{4})-(\d{2})/.exec(s || ''); return m ? `${MONTH[+m[2] - 1]} ${m[1]}` : s; };
const plural = (n, one, many = `${one}s`) => `${fmt(n)} ${n === 1 ? one : many}`;
const andList = a => (a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}` : a[0] || '');
const coHref = name => `#company:${encodeURIComponent(String(name || '').trim())}`;
const originOf = u => { try { return `${new URL(u).origin}/`; } catch { return u; } };
const shortUrl = u => { try { const x = new URL(u); return `${x.hostname.replace(/^www\./, '')}${x.pathname.replace(/\/$/, '')}${x.search}`.slice(0, 80); } catch { return u; } };
const outLink = (u, text) => `<a href="${href(u)}" target="_blank" rel="noreferrer">${esc(text)}</a>`;
const repByAgent = r => r.by?.kind !== 'gemini';
/** Under a point: its date, the site(s) it came from, how many sources say it, and a link to read each. */
function repMeta(p) {
  const s = p.sources; const sep = '<span class="sep">·</span>';
  const when = `<span class="nw">${esc(repMonth(s[0].date))}</span>`;
  if (s.length === 1) return `${when}${sep}${outLink(originOf(s[0].url), s[0].name)}${sep}<span class="nw">one source</span>${sep}${outLink(s[0].url, 'read it')}`;
  return `${when}${sep}${s.length} sources: ${s.map(x => `${outLink(originOf(x.url), x.name)}, ${esc(repMonth(x.date))} (${outLink(x.url, 'read it')})`).join('; ')}`;
}
const repList = (pts, none) => `<ul class="rep-list">${pts.length ? pts.map(p => `<li><p>${esc(p.text)}</p><div class="rep-meta">${repMeta(p)}</div></li>`).join('') : `<li class="rep-empty">${esc(none)}</li>`}</ul>`;
const repCols = (g, b, { small = '', none = 'None in the last two years.', style = '' } = {}) => `<div class="rep-cols"${style ? ` style="${style}"` : ''}><div class="rep-col"><h5>Good points${small ? `<small>${small}</small>` : ''}</h5>${repList(g, none)}</div><div class="rep-col bad"><h5>Bad points${small ? `<small>${small}</small>` : ''}</h5>${repList(b, none)}</div></div>`;
const repAiNote = r => `<div class="ai-note">${ic('info')}<span><b>${repByAgent(r) ? 'Written by your agent, so check it.' : 'Written by AI, so check it.'}</b> Summarised from the sources linked under each point. It can misread what people meant.</span></div>`;
function repWho(co, r, looked) {
  const rv = co.reputation; const again = ['agent', 'gemini'].includes(rv.route);
  const who = repByAgent(r) ? `your agent (${esc(r.by?.name || 'your agent')})` : 'Gemini with Google Search';
  return `<div class="rep-who"><span>${looked ? 'Looked up' : 'Written'} by ${who} on ${esc(repDay(r.at))}.</span>${again ? `<button type="button" class="btn sm" data-rep-look${rv.busyWith ? ' disabled' : ''}>Look up again</button>` : ''}</div>`;
}
/** What was read: by Lookout itself, and by the AI's own search, each page linked. */
function repRead(r) {
  const L = r.read.lookout || {}; const hn = L.hackerNews || {}; const news = L.news || []; const ai = r.read.ai || [];
  const groups = new Map(); for (const x of ai) { if (!groups.has(x.name)) groups.set(x.name, []); groups.get(x.name).push(x); }
  const hnTxt = hn.ok ? `${outLink(hn.searched, 'Hacker News')} (${plural(hn.items.length, 'post')} naming it)` : `Hacker News could not be read${hn.error ? ` (${esc(hn.error.replace(/[.\s]+$/, ''))})` : ''}`;
  const lookout = [hnTxt, `the news Lookout already had (${plural(news.length, 'article')})`, '<button type="button" class="link" data-scroll="repHist">Lookout\'s own hiring history</button> (below)'];
  const found = [...groups].map(([name, list]) => `${outLink(originOf(list[0].url), name)} (${plural(list.length, 'page')})`);
  const pages = (hn.items?.length || 0) + news.length + ai.length;
  return `<div class="rep-read"><b>What was read</b><p><span>Read by Lookout:</span> ${andList(lookout)}.</p><p><span>Found by the AI's search:</span> ${found.length ? `${andList(found)}.` : 'nothing about working there.'}</p></div>`
    + (pages ? `<details class="rep-pages"><summary>Show all ${plural(pages, 'page')} that were read</summary>
      ${(hn.items?.length || news.length) ? `<div class="rep-pg-h">Read by Lookout</div><ul>${(hn.items || []).map(i => `<li>${outLink(i.url, i.title)} · Hacker News · ${esc(repMonth(i.date))}</li>`).join('')}${news.map(n => `<li>${outLink(n.url, n.title)} · ${esc(n.publisher)} · ${esc(repMonth(n.date))}</li>`).join('')}</ul>` : ''}
      ${ai.length ? `<div class="rep-pg-h">Found by the AI's search</div><ul>${ai.map(x => `<li>${outLink(x.url, shortUrl(x.url))} · ${esc(x.name)}${x.date ? ` · ${esc(repMonth(x.date))}` : ''}</li>`).join('')}</ul>` : ''}</details>` : '');
}
/** The Reputation section's state: no AI, free key, not looked up, waiting for the agent, looking up, results, nothing found. */
function repState(co, where) {
  const rv = co.reputation; const n = esc(co.name); const r = rv.result; const role = where === 'role';
  const note = rv.note?.text ? `<p class="rep-note">${esc(rv.note.text)}</p>` : '';
  const toAi = text => `<a class="link" href="#settings" data-to="aiForm">${text}</a>`;
  if (rv.state === 'noai') return `<p class="rep-line">Looking up a company's reputation needs AI. ${toAi('Connect a Gemini key or your own agent')} in Settings → AI.</p>`;
  if (rv.state === 'free') return `<p class="rep-line">Your Gemini key is a free one, and a free key cannot search the web, so it cannot look up what people have written. ${toAi('Use a paid key or connect your own agent')} in Settings → AI.${rv.refused ? `<span class="rep-hint">Google's answer: <q>${esc(rv.refused)}</q> If you have since added billing to this key, press Save in Settings → AI to try again.</span>` : ''}</p>`;
  if (rv.state === 'ask') {
    const who = rv.route === 'gemini' ? 'Gemini will do this, with Google Search (needs a paid key: Google Search is not on Gemini\'s free tier). It uses some of today\'s AI limit.' : rv.startsAgent ? `Your agent will do this. Lookout starts ${esc(rv.program)} now.` : 'Your agent will do this.';
    return `${note}<div class="rep-ask"><button type="button" class="btn primary${role ? ' sm' : ''}" data-rep-look${rv.busyWith ? ' disabled' : ''}>Look up reputation</button><div class="rep-ask-txt"><p class="fine">Reads what is written about one company at a time.</p><p class="fine">${who}</p>${rv.busyWith ? `<p class="fine">Lookout is looking up ${esc(rv.busyWith)} now. One company at a time.</p>` : ''}</div></div>`;
  }
  if (rv.state === 'waitagent') return `${note}<div class="rep-wait">${ic('clock')}<span><b>Waiting for your agent.</b> It will pick this up the next time it runs. Asked on ${esc(repDay(rv.request.at))} at ${esc(repTime(rv.request.at))}.<span class="rep-hint">Or tell your agent: <q>look up the reputation of ${n}</q></span></span><button type="button" class="btn sm" data-rep-cancel>Cancel</button></div>`;
  if (rv.state === 'wait') return rv.running?.route === 'gemini'
    ? `<div class="rep-wait"><span class="spin"></span><span><b>Looking up ${n}.</b> Gemini is searching the web, and Lookout is reading Hacker News and news. This can take a minute.</span></div>`
    : `<div class="rep-wait"><span class="spin"></span><span><b>Looking up ${n}.</b> Lookout started ${esc(rv.running?.program || rv.program)}, which is searching the web. Lookout gave it Hacker News, news and its own hiring history. This can take a few minutes.</span><button type="button" class="btn sm" data-rep-cancel>Cancel</button></div>`;
  if (rv.state === 'none' && r.couldNotSearch) return `${note}${repWho(co, r, false)}<div class="rep-none"><b>Your agent could not search the web, so nothing was looked up.</b>${r.couldNotSearch.reason ? `<p>Its reason, written by your agent: <q>${esc(r.couldNotSearch.reason)}</q></p>` : ''}</div>`;
  if (rv.state === 'none') return `${note}${repWho(co, r, true)}<div class="rep-none"><b>Nothing found.</b><p>Nothing that was read says anything about working at ${n}.</p></div>`
    + (role ? `<p class="rep-more" style="margin-top:12px"><a class="link" href="${esc(coHref(co.name))}">Open the ${n} page</a> to see what was read.</p>` : `<div style="margin-top:14px">${repRead(r)}</div>`);
  if (role) { // the short version: the two newest of each side from the last two years, and the way to the rest
    const tail = andList([r.counts.older ? `${fmt(r.counts.older)} older than two years` : '', r.counts.pay ? plural(r.counts.pay, 'remark about pay', 'remarks about pay') : '', 'what was read'].filter(Boolean));
    return `${note}${repAiNote(r)}${repWho(co, r)}${repCols(r.good.recent.slice(0, 2), r.bad.recent.slice(0, 2), { style: 'margin-top:6px' })}<p class="rep-more"><a class="link" href="${esc(coHref(co.name))}">Show all ${plural(r.counts.points, 'point')} on the ${n} page</a>, with ${tail}.</p>`;
  }
  return `${note}${repAiNote(r)}${repWho(co, r)}${repRead(r)}${repCols(r.good.recent, r.bad.recent, { small: 'last two years, newest first' })}`
    + (r.counts.older ? `<div class="rep-old"><h4>Older than two years</h4><p class="fine">Written before ${esc(repMonthLong(r.olderBefore))}. Kept apart because a company can change a lot in that time.</p>${repCols(r.good.older, r.bad.older, { none: 'None.' })}</div>` : '')
    + (r.pay.length ? `<div class="sub-h">What people said about pay</div><p class="fine" style="margin:0 0 14px">Quoted as written. Lookout does not turn these into a pay range.</p><ul class="rep-quotes">${r.pay.map(q => `<li><blockquote>“${esc(q.quote)}”</blockquote><div class="rep-meta">On ${outLink(originOf(q.source.url), q.source.name)}<span class="sep">·</span>${esc(repMonth(q.source.date))}<span class="sep">·</span>${outLink(q.source.url, 'read it')}</div></li>`).join('')}</ul>` : '');
}
/** From Lookout's own records: only what it keeps, said as what it is. */
function repHistory(co, where, j) {
  const h = co.history; const n = esc(co.name);
  if (where === 'role') return `<div class="sub-h" style="margin-top:22px">From Lookout's own hiring history</div><p class="fine" style="margin:0">Open roles: <a class="link" href="${esc(coHref(co.name))}">${fmt(h.openNow)} now</a>, ${fmt(h.newLast30)} new in the last 30 days.${j?.repostOf ? ` This role was posted again after the employer took it down on ${esc(repDay(j.repostOf))}.` : ''}</p>`;
  const roleLink = x => (x.id ? `<a href="#job:${encodeURIComponent(x.id)}">${esc(x.title)}</a>` : esc(x.title));
  const many = (list, f) => { const all = S.repAll?.[list.key]; const shown = all ? list.items : list.items.slice(0, 8); return `${shown.map(f).join(', ')}${list.items.length > shown.length ? ` <button type="button" class="link" data-rep-all="${list.key}">Show all ${fmt(list.items.length)}</button>` : ''}`; };
  const rows = [[`Open roles now`, `<button type="button" class="link" data-co-jobs>${fmt(h.openNow)}</button>`],
    ['New roles in the last 30 days', fmt(h.newLast30)],
    ['Taken down by the employer in the last 60 days', fmt(h.takenDown.length), h.takenDown.length ? many({ key: 'down', items: h.takenDown }, x => `${roleLink(x)} (${esc(repDay(x.at))})`) : ''],
    ['Posted again after the employer took it down', fmt(h.reposted.length), h.reposted.length ? many({ key: 'again', items: h.reposted }, x => `${roleLink(x)} (taken down ${esc(repDay(x.takenDownAt))})`) : ''],
    ...(h.record ? [['Roles posted in the last three months', fmt(h.record.last3), 'From Lookout\'s longer record, kept for companies that raised money.'], ['Roles posted three to six months ago', fmt(h.record.from3to6)]] : []),
    ['Earliest role on file', h.earliest ? esc(repMonthLong(h.earliest)) : 'None']];
  return `<div class="sub-h" id="repHist">From Lookout's own hiring history</div><ul class="rep-hist">${rows.map(([k, v, small]) => `<li>${k}<b>${v}</b>${small ? `<small>${small}</small>` : ''}</li>`).join('')}</ul>
    <p class="fine">Counted from the roles Lookout has found for ${n} on every source it reads. Lookout keeps roles for 60 days (an internship for as long as the employer lists it), and a longer record only for companies that raised money, so it cannot say how many roles were open months ago.</p>`;
}
const repSearch = co => `<div class="sub-h">Search other sites yourself</div><div class="rep-out">${co.searchLinks.map(l => `<a class="link" href="${href(l.url)}" target="_blank" rel="noreferrer">Search ${esc(l.name)}${ic('external')}</a>`).join('')}</div>
  <p class="fine">Each opens that site's own search for ${esc(co.name)}, in your browser. These sites refuse automated readers, so Lookout links to them instead of reading them.</p>`;
function repSummary(rv) {
  const r = rv.result;
  if (rv.state === 'done') return `<span class="tag ai">${repByAgent(r) ? 'Written by your agent' : 'Written by AI'}</span><span class="sum">${esc(`${plural(r.counts.points, 'point')} from ${plural(r.counts.pages, 'page')} · ${repDay(r.at)}`)}</span>`;
  return `<span class="sum">${esc({ noai: 'Needs AI', free: 'A free Gemini key cannot search the web', ask: 'Not looked up yet', waitagent: 'Waiting for your agent', wait: 'Looking up…', none: 'Nothing found' }[rv.state] || '')}</span>`;
}
const jobsAt = name => { S.activeView = null; setFilters({ ...EMPTY_FILTERS, q: `"${String(name).toLowerCase()}"` }); $('#q').value = S.filters.q; location.hash = '#jobs'; };
function wireRep(root, co, reload) {
  const post = async (what, b) => { b.disabled = true; try { await api(`/api/reputation/${what}`, { method: 'POST', body: JSON.stringify({ company: co.name }) }); } catch (e) { toast(e.message); } reload(); };
  $$('[data-rep-look]', root).forEach(b => b.onclick = () => post('lookup', b));
  $$('[data-rep-cancel]', root).forEach(b => b.onclick = () => post('cancel', b));
  $$('[data-co-jobs]', root).forEach(b => b.onclick = () => jobsAt(co.name));
  $$('[data-scroll]', root).forEach(b => b.onclick = () => $(`#${b.dataset.scroll}`)?.scrollIntoView({ block: 'start' }));
  $$('[data-rep-all]', root).forEach(b => b.onclick = () => { S.repAll = { ...(S.repAll || {}), [b.dataset.repAll]: true }; reload(); });
  // the way to the company page remembers the role it was opened from, for Back
  $$(`a[href^="#company:"]`, root).forEach(a => a.addEventListener('click', () => { S.coFrom = S.detailJob ? { id: S.detailJob.id, title: S.detailJob.title } : null; }));
}
/** The Reputation section inside an open role: the short version, after the AI parts and before Contact. */
async function loadRep(j) {
  const box = $('#repBox'); if (!box) return;
  let co; try { co = await api(`/api/company?name=${encodeURIComponent(j.company)}`); } catch { box.innerHTML = ''; return; }
  if (S.detailJob?.id !== j.id || $('#repBox') !== box) return; // the role window was drawn again meanwhile: that drawing loads its own
  S.repRole = { key: co.key, job: j };
  const open = $('#repRole') ? $('#repRole').open : S.repOpen === true;
  box.innerHTML = `<details class="fold" id="repRole"${open ? ' open' : ''}><summary>Reputation${repSummary(co.reputation)}</summary><div style="margin-top:14px">${repState(co, 'role')}${repHistory(co, 'role', j)}${repSearch(co)}</div></details>`;
  hydrateIcons(box); wireRep(box, co, () => loadRep(j));
  $('#repRole').addEventListener('toggle', e => { S.repOpen = e.target.open; });
}
// the link beside the company's name in a role
document.addEventListener('click', e => { const a = e.target.closest?.('#detail .d-cop'); if (a && S.detailJob) S.coFrom = { id: S.detailJob.id, title: S.detailJob.title }; });
/** A company's own page: header facts, Reputation in full, hiring history, search links, open roles. */
async function renderCompany() {
  const name = S.coName || ''; const page = $('#coPage');
  $('#coTitle').textContent = name;
  if (page.dataset.co !== name) { page.dataset.co = name; page.innerHTML = '<div class="card"><span class="spin"></span></div>'; } // another company: never show the last one's page meanwhile
  const back = $('#coBack'); const from = S.coBack;
  const to = S.coLeftHash || '#jobs';
  back.textContent = `Back to ${from ? from.title : placeName(to)}`;
  back.setAttribute('href', to);
  back.onclick = e => { e.preventDefault(); goBackTo(to); };
  let co; try { co = await api(`/api/company?name=${encodeURIComponent(name)}`); } catch (e) { page.innerHTML = `<div class="card"><p class="muted" style="margin:0">${esc(e.message)}</p></div>`; return; }
  if (S.view !== 'company' || S.coName !== name) return;
  S.coKey = co.key; $('#coTitle').textContent = co.name;
  const n = esc(co.name); const roles = co.openRoles; const allRoles = S.coRolesAll === co.key;
  const facts = [['Open roles', `<button type="button" class="link" data-co-jobs>${fmt(roles.length)} in Jobs</button>`],
    co.funding ? ['Funding', `${co.funding.url ? outLink(co.funding.url, co.funding.label) : esc(co.funding.label)}${co.funding.at ? ` · ${esc(repMonth(String(co.funding.at).slice(0, 7)))}` : ''}`, 'live'] : null,
    co.website ? ['Website', outLink(co.website, shortUrl(co.website))] : null,
    co.founders.length ? ['Founders', co.founders.map(f => (f.source ? outLink(f.source, f.name) : esc(f.name))).join(', ')] : null,
    co.teamSize ? ['Team', `${fmt(co.teamSize)} people`] : null].filter(Boolean);
  const sub = [co.about, co.industry].filter(Boolean).join(' · ');
  page.innerHTML = `<div class="card"><div class="co-top">${logo(co.name, co.website ? hostOf(co.website) : '', 'logo lg')}<div class="d-id"><div class="d-co">${co.website ? outLink(co.website, hostOf(co.website)) : n}</div>${sub ? `<div class="d-loc">${esc(sub)}</div>` : ''}</div></div>
      <div class="facts co-facts">${facts.map(([k, v, cls]) => `<div class="fact"><span>${k}</span><b${cls ? ` class="${cls}"` : ''}>${v}</b></div>`).join('')}</div>${co.known ? '' : '<p class="fine">Lookout has no roles or records for this company yet.</p>'}</div>
    <div class="card" id="rep"><div class="card-h"><h3>Reputation</h3><span class="muted">What people have written about working at ${n}</span></div>${repState(co, 'company')}${repHistory(co, 'company')}${repSearch(co)}</div>
    <div class="card"><div class="card-h"><h3>Open roles at ${n}</h3><span class="muted">${plural(roles.length, 'role')}</span></div>
      ${roles.length ? `<div class="mini-list">${(allRoles ? roles : roles.slice(0, 4)).map(x => `<a class="mini" href="#job:${encodeURIComponent(x.id)}"><span class="mini-main"><b>${esc(x.title)}</b><span>${esc(locShort(x) || x.type || '')} · ${esc(when(x))}</span></span></a>`).join('')}</div>${roles.length > 4 && !allRoles ? `<button type="button" class="link small" id="coRolesAll" style="margin-top:10px">Show all ${fmt(roles.length)}</button>` : ''}` : '<p class="muted" style="margin:0">No open roles on file.</p>'}</div>`;
  hydrateIcons(page); wireRep(page, co, renderCompany);
  $('#coRolesAll')?.addEventListener('click', () => { S.coRolesAll = co.key; renderCompany(); });
}

// Settings → AI → Let Lookout start your agent (src/runagent.mjs): off at first; the computer's, not a profile's
const RUN_END = { saved: 'Saved a result', timeout: 'Stopped: it took longer than the limit', error: 'Reported an error', ended: 'Ended without saving a result', cancelled: 'Cancelled by you', running: 'Running now' };
async function renderRuns(all = false) {
  let d; try { d = await api(`/api/agent-runs${all || S.runsAll ? '?all=1' : ''}`); } catch { return; }
  const s = d.settings; const can = d.connected && d.program.found;
  $('#runOn').checked = !!s.on; $('#runOn').disabled = !s.on && !can;
  $('#runWhy').textContent = !d.connected ? 'Connect your agent above first. Then Lookout can start it for a task you ask for.'
    : !d.program.found ? `Lookout could not find ${d.program.name} on this computer, so it cannot start it.`
    : `Lookout starts ${d.program.name} once, in the background, for a task you ask for.`;
  $('#runMore').hidden = !s.on;
  $('#runProg').textContent = d.program.found ? `${d.program.name} is on this computer (version ${d.program.version}). Gemini CLI and Codex are not supported yet.` : `${d.program.name} was not found on this computer.`;
  for (const [id, k] of [['#runPerDay', 'perDay'], ['#runMinutes', 'minutes'], ['#runBudget', 'budgetUsd']]) if (document.activeElement !== $(id)) $(id).value = k === 'budgetUsd' ? Number(s[k]).toFixed(2) : s[k];
  $('#runRep').checked = !!s.reputation; $('#runCv').checked = !!s.cv; $('#runPrep').checked = !!s.prepare;
  // each kind's own limits beside the shared ones; your own numbers are the ceiling once you set them
  { const k = d.kinds || {}; const said = (n, x) => x ? (x.none ? `${n} with no time limit and not counted in the runs a day, stopped only if it reaches $${Number(x.budgetUsd).toFixed(2)}` : `${n} up to ${x.minutes} minutes and $${Number(x.budgetUsd).toFixed(2)}`) : '';
    $('#runKinds').textContent = `These limits are for a reputation look-up. Other runs have their own${s.ownLimits ? ', never above your numbers' : ''}: ${[said('a tuning review', k.tuning), said('preparing an application', k.prepare), said('a CV', k.cv), said('filling a form in your browser', k.apply)].filter(Boolean).join('; ')}.`; }
  $('#runLog').hidden = !d.total && !d.running.length;
  // the model the program says it used, else the one Lookout asked for (runs from before this was kept show neither)
  const modelOf = x => (x.models?.length ? x.models.join(', ') : x.model ? (x.model === d.model?.id ? d.model.name : x.model) : '');
  const tokensOf = x => (x.tokens ? `Tokens: ${fmt(x.tokens.input)} in, ${fmt(x.tokens.output)} out, ${fmt(x.tokens.cacheWrite)} written to the cache, ${fmt(x.tokens.cacheRead)} read from it.` : '');
  const RUN_WHAT = { tuning: 'Tuning review of', cv: 'CV for', prepare: 'Application for' };
  const row = x => `<div class="alert-row"${tokensOf(x) ? ` title="${esc(tokensOf(x))}"` : ''}><span><b>${RUN_WHAT[x.purpose] || 'Reputation of'} ${x.roleId ? `<a href="#job:${encodeURIComponent(x.roleId)}">${esc(x.company)}</a>` : esc(x.company)}</b> · ${esc(x.program || d.program.name)}${modelOf(x) ? ` · ${esc(modelOf(x))}` : ''}<small>${esc(RUN_END[x.status] || x.status)}${x.status === 'error' && x.note ? `: ${esc(x.note)}` : ''}${x.ms !== undefined ? ` · took ${esc(durShort(x.ms))}` : ''} · ${x.costUsd !== undefined ? `$${Number(x.costUsd).toFixed(4)} as reported by ${esc(x.program || d.program.name)}` : 'no cost reported'}</small></span><span class="mono muted">${esc(repDay(x.startedAt))} ${esc(repTime(x.startedAt))}</span></div>`;
  $('#runList').innerHTML = `<p class="fine" style="margin:0 0 6px">Today: ${fmt(d.today)} of ${fmt(s.perDay)} run${s.perDay === 1 ? '' : 's'}.${d.total > d.kept - 1 ? ` Lookout keeps the last ${fmt(d.kept)}.` : ''}</p>`
    + d.runs.map(row).join('') + (d.total > d.runs.length ? `<button type="button" class="link small" id="runsAll" style="margin-top:8px">Show all ${fmt(d.total)}</button>` : '');
  $('#runsAll')?.addEventListener('click', () => { S.runsAll = true; renderRuns(true); });
}
async function runSave(patch, said) { try { await api('/api/agent-runs/settings', { method: 'POST', body: JSON.stringify(patch) }); $('#agentMsg').textContent = said || 'Saved'; } catch (e) { $('#agentMsg').textContent = e.message; } renderRuns(); }
$('#runOn').onchange = e => {
  if (e.target.checked && !confirm('Let Lookout start Claude Code?\n\nWhen you press Look up reputation, Make my CV for this role or Prepare this application, and for a tuning review as often as Keeping the rules sharp says, Lookout starts Claude Code in the background. In those runs it may only search and read the web, or use the Lookout tools that task needs, and save its answer into Lookout. It never sends an application. Each run uses your own Claude plan or credits, within the limits shown here.')) { e.target.checked = false; return; }
  runSave({ on: e.target.checked }, e.target.checked ? 'Lookout may now start your agent, within the limits below.' : 'Lookout will not start your agent. What you ask for waits until you run it.');
};
$('#runRep').onchange = e => runSave({ reputation: e.target.checked }); $('#runCv').onchange = e => runSave({ cv: e.target.checked }); $('#runPrep').onchange = e => runSave({ prepare: e.target.checked });for (const [id, k] of [['#runPerDay', 'perDay'], ['#runMinutes', 'minutes'], ['#runBudget', 'budgetUsd']]) $(id).addEventListener('change', e => { if (e.target.value.trim() !== '') runSave({ [k]: Number(e.target.value) }); });

// ───────────────────────────────────────────── theme, routing, sidebar
function toggleTheme() { const cur = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'); const next = $$('#themePick [data-v]').find(b => b.dataset.v === cur)?.dataset.pair || (cur === 'light' ? 'dark' : 'light'); setTheme(next); } // each theme swaps with its light or dark partner: Light and Dark, the two high-contrast ones
{ const t = ls.get('lk2.theme', null); if (t) document.documentElement.dataset.theme = t; }
// ── Going back to where you came from. Every screen has its own address, so the browser's Back (and Alt+Left, and a
// phone's back button) returns to the screen before; a Back link does the same and names that screen. Lookout keeps
// its own copy of the trail of addresses, to know when a change of address is a step back, and where each screen
// with its own scroll was scrolled to, so a step back finds it as it was left (in Settings, the same section).
const VIEW_NAMES = { foryou: 'For you', jobs: 'Jobs', signals: 'Signals', pipeline: 'Pipeline', approvals: 'Approvals', sources: 'Sources', settings: 'Settings' };
const SCROLLERS = { settings: '#setScroll', sources: '#v-sources .scroll', approvals: '#v-approvals .scroll', pipeline: '#kanban', signals: '#v-signals .sig-scroll', company: '#coPage' };
const NAV = { trail: [], scroll: {} };
/** The name of a screen by its address, for "Back to …". */
const placeName = hash => { const v = String(hash || '').slice(1); return v.startsWith('aside:') ? 'Set aside' : v.startsWith('company:') ? decodeURIComponent(v.slice(8)) : VIEW_NAMES[v] || 'Jobs'; };
/** Back to an address: a real step back when it is the one before (so the browser's Back stays in step), else a jump there. */
function goBackTo(hash) { if (NAV.trail.length > 1 && NAV.trail[NAV.trail.length - 2] === hash) history.back(); else location.hash = hash; }
function keepScroll(view, hash) { const el = SCROLLERS[view] && $(SCROLLERS[view]); if (el && hash) NAV.scroll[hash] = el.scrollTop; }
function putScrollBack(view, hash) {
  const el = SCROLLERS[view] && $(SCROLLERS[view]); const y = NAV.scroll[hash]; if (!el || y === undefined) return;
  // the screen fills in as it renders: set it again once it has, unless the person (or a link to a card) has scrolled since
  const set = () => { el.scrollTop = y; return el.scrollTop; }; let at = set();
  requestAnimationFrame(() => { if (el.scrollTop === at) at = set(); setTimeout(() => { if (el.scrollTop === at) set(); }, 120); });
}
/** A role opened from another screen (Pipeline, Approvals, the alert log): Jobs then offers a way back there. */
function openRoleFrom(id, wait = 30) { NAV.roleFrom = location.hash || '#jobs'; location.hash = '#jobs'; setTimeout(() => select(id), wait); }
function paintJobsBack() {
  const a = $('#jobsBack'); if (!a) return; const to = S.view === 'jobs' ? NAV.jobsBack : null;
  a.classList.toggle('hidden', !to); if (!to) return;
  a.textContent = `Back to ${placeName(to)}`; a.setAttribute('href', to);
}
$('#jobsBack')?.addEventListener('click', e => { e.preventDefault(); if (NAV.jobsBack) goBackTo(NAV.jobsBack); });
// A jump to another card in Settings (the guide's links, "Connect AI"): a step of its own, so Back returns to where it was.
window.addEventListener('popstate', e => {
  if (S.view !== 'settings' || typeof e.state?.setScroll !== 'number') return;
  if (e.state.setFind) { $('#setFind').value = e.state.setFind; runFind(e.state.setFind); } else if (e.state.setGroup) showGroup(e.state.setGroup, true);
  $('#setScroll').scrollTop = e.state.setScroll;
});
function route() {
  let v = (location.hash || '#jobs').slice(1);
  if (v.startsWith('job:')) { const id = decodeURIComponent(v.slice(4)); v = 'jobs'; history.replaceState(null, '', '#jobs'); if (S.meta) setTimeout(() => select(id), 50); else S.openOnLoad = id; }
  // a company's own page keeps its address (#company:<name>), so Back returns to the role and it opens in a new tab
  if (v.startsWith('company:')) { S.coName = decodeURIComponent(v.slice(8)); v = 'company'; }
  // so does the list of roles one rule set aside this week (#aside:<rule>), opened from its count in Settings
  let aside = null; if (v.startsWith('aside:')) { aside = decodeURIComponent(v.slice(6)); v = 'foryou'; }
  const prev = S.view, prevHash = NAV.hash, hash = location.hash || '#jobs';
  if (prev && prevHash) keepScroll(prev, prevHash);
  const returning = NAV.trail.length > 1 && NAV.trail[NAV.trail.length - 2] === hash;
  if (returning) NAV.trail.pop(); else if (NAV.trail[NAV.trail.length - 1] !== hash) { NAV.trail.push(hash); if (NAV.trail.length > 100) NAV.trail.shift(); }
  NAV.hash = hash;
  S.view = ['foryou', 'jobs', 'signals', 'pipeline', 'approvals', 'sources', 'settings', 'company'].includes(v) ? v : 'jobs';
  if (S.view === 'company' && prev !== 'company') { S.coLeft = prev; S.coLeftHash = prevHash; S.coBack = S.coFrom; S.coFrom = null; } // the screen (and role) it was opened from
  const from = prev === 'company' ? S.coLeft : prev; // leaving a company page counts as leaving the screen beneath it
  const back = prev === 'company' && from === S.view; // back from a company page: that screen is as it was left
  if (aside) {
    // where its count was clicked, for its Back link; a company page opened from the list, and back, keeps it
    if (!returning && prev !== 'company' && !String(prevHash || '').startsWith('#aside:')) NAV.asideFrom = prevHash || null;
    FY.rule = { key: aside, label: asideLabel(aside) };
  } else if (v === 'foryou') FY.rule = null;
  // Jobs opened on a role from another screen offers the way back there, until Jobs is left for another screen
  if (S.view === 'jobs' && NAV.roleFrom) NAV.jobsBack = NAV.roleFrom; else if (S.view !== 'jobs' && S.view !== 'company') NAV.jobsBack = null;
  NAV.roleFrom = null; paintJobsBack();
  if (S.view === 'company') { if (S.meta) renderCompany(); }
  if (v !== 'foryou' && S.view !== 'company') FY.rule = null; // a list of roles a rule set aside is left with the screen
  // For you is the Jobs screen's own list and detail, fed by How roles are chosen instead of the filters
  const screen = S.view === 'foryou' ? 'jobs' : S.view;
  const swap = () => {
    $$('.view').forEach(el => el.classList.toggle('hidden', el.id !== 'v-' + screen));
    $('#v-jobs').classList.toggle('fy', S.view === 'foryou' || (S.view === 'company' && S.coLeft === 'foryou'));
    $$('.nav a, .tabbar a').forEach(a => a.classList.toggle('on', a.dataset.view === (S.view === 'company' ? S.coLeft || 'jobs' : S.view)));
  };
  if (S.view !== 'company' && from !== S.view && (from === 'foryou' || S.view === 'foryou')) { // the shared list changes what it shows: start with nothing open
    S.sel = null; $('#list').scrollTop = 0;
    if (S.view === 'foryou') { $('#viewTitle').textContent = 'For you'; $('#viewCount').textContent = ''; $('#list').innerHTML = Array.from({ length: 6 }, () => '<div class="skel"></div>').join(''); }
  }
  // a soft cross-fade between screens where the browser supports it
  if (prev !== S.view && S.meta && !document.hidden && document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) { try { const vt = document.startViewTransition(swap); for (const p of [vt.ready, vt.finished, vt.updateCallbackDone]) p?.catch(() => { }); } catch { swap(); } } else swap();
  closeSide(); if (!S.meta) return;
  if (S.view === 'foryou' && !back) { detailEmpty(); loadForYou(true); }
  // the shared list goes back to Jobs as For you is left, whichever screen comes next: Jobs opened later must not show For you
  else if (from === 'foryou' && S.view !== 'foryou' && S.view !== 'company') { detailEmpty(); refreshJobs(); }
  // roles that came in while another screen was open; at the top with no role open, nothing moves under the reader
  else if (S.view === 'jobs' && prev && prev !== 'jobs' && !S.sel && !NAV.scroll['#jobs'] && S.drawnOf !== S.jobs.length) refreshJobs();
  if (S.view === 'signals') renderSignals(); if (S.view === 'pipeline') renderPipeline(); if (S.view === 'approvals') renderApprovals(); if (S.view === 'sources') renderSources(); if (S.view === 'settings') { buildSettings(); renderSettings(); }
  if (returning) putScrollBack(S.view, hash);
}
window.addEventListener('hashchange', route);
const openSide = () => $('#side').classList.add('open'); const closeSide = () => $('#side').classList.remove('open');
$('#menu').onclick = e => { e.stopPropagation(); openSide(); }; $$('[data-menu]').forEach(b => b.onclick = e => { e.stopPropagation(); openSide(); });
document.addEventListener('click', e => { if ($('#side').classList.contains('open') && !e.target.closest('#side')) closeSide(); });

// ───────────────────────────────────────────── live engine
function renderEngine() {
  const src = S.meta?.sources || []; const busy = src.some(s => s.running);
  const last = Math.max(0, ...src.map(s => Date.parse(s.at || 0)).filter(Number.isFinite));
  const boards = src.find(s => s.id === 'ats')?.boards || 0;
  $('#engine').classList.toggle('live-on', !!S.connected);
  const engState = !S.connected ? 'Offline' : busy ? 'Scanning' : 'Live'; $('#engState').textContent = engState;
  if (!S.sel && S.briefState && S.briefState !== engState && $('#detail .brief .eyebrow')) { const eb = $('#detail .brief .eyebrow'); eb.firstElementChild?.classList.toggle('on', !!S.connected); $('#detail .brief .radar')?.classList.toggle('on', !!S.connected); for (const nd of eb.childNodes) if (nd.nodeType === 3 && nd.nodeValue.trim()) { nd.nodeValue = nd.nodeValue.replace(S.briefState, engState); break; } S.briefState = engState; }
  $('#engMeta').textContent = boards ? `${fmt(boards)} boards` : '';
  { const u = S.meta?.updates?.release; let el = $('#engUpd'); if (u && !el) { el = document.createElement('a'); el.id = 'engUpd'; el.className = 'eng-upd'; el.href = '#settings'; el.dataset.to = 'updCard'; $('#engine').after(el); } if (el) { if (u) el.textContent = `Lookout ${u.version} is out`; else el.remove(); } }
  $('#engine').title = `${Math.max(0, src.length - 2)} feeds and ${fmt(boards)} company boards. Last check ${last ? agoLong(last) : 'pending'}.`;
}
setInterval(renderEngine, 5000);
// The live feed can silently die (sleep, network change, a long time in the background). Detect it,
// reconnect, and pull the full list again so nothing that arrived meanwhile is missed.
let es = null, lastBeat = 0, lastSync = Date.now(), syncing = false, sawPing = false;
const incoming = new Map(); let incomingTimer = 0;
function flushIncoming() {
  incomingTimer = 0; if (!incoming.size) return;
  const batch = [...incoming.values()]; incoming.clear();
  const ids = new Set(S.jobs.map(j => j.id));
  const fresh = batch.filter(x => !ids.has(x.j.id)); if (!fresh.length) return;
  S.jobs = [...fresh.map(x => x.j), ...S.jobs]; evCache = null;
  const c = ctx(); const news = fresh.filter(x => !x.quiet && matches(x.j, S.filters, c)).map(x => x.j.id);
  if (mentionCache.size) syncMentions(fresh.map(x => x.j.id)).then(ok => { if (ok) { renderList(); deferred(); } });
  S.pending.push(...news);
  // A list with little or nothing in it yet (a new copy on its first scan) takes what fits at once, however much it is:
  // "Nothing matches" must not stay beside a count of a thousand roles.
  const short = current.length < 25 && fresh.some(x => matches(x.j, S.filters, c));
  if (S.view === 'jobs' && list.scrollTop < 20 && (short || (news.length && S.pending.length < 25)) && !$('#sheet').classList.contains('open')) renderList(new Set(S.pending.slice(0, 40)));
  else updatePill();
  $('#nJobs').textContent = fmt(S.jobs.length); renderQuick(); renderViews(); renderNav();
}
/** Every role, as the scanner has it now. A window that holds the list gets only the rows made since, and keeps the others as they are. */
let listSince = '';
async function jobList() {
  const held = new Map(S.jobs.map(j => [j.id, j])); let d = await api('/api/jobs' + (listSince && held.size ? `?since=${encodeURIComponent(listSince)}` : ''));
  if (d.ids) { for (const j of d.jobs) held.set(j.id, j); if (d.ids.every(id => held.has(id))) d.jobs = d.ids.map(id => held.get(id)); else d = await api('/api/jobs'); }
  listSince = d.since || ''; return d.jobs;
}
async function resync() {
  if (syncing) return; syncing = true;
  try {
    const [jobs] = await Promise.all([jobList(), loadMeta()]);
    const had = new Set(S.jobs.map(j => j.id)); S.jobs = jobs; lastSync = Date.now(); evCache = null;
    if (mentionCache.size) await syncMentions(jobs.filter(j => !had.has(j.id)).map(j => j.id));
    const c = ctx(); const fresh = jobs.filter(j => !had.has(j.id) && matches(j, S.filters, c)).map(j => j.id);
    const pend = [...new Set([...S.pending, ...fresh])];
    if (S.view === 'jobs' && list.scrollTop < 20 && !$('#sheet').classList.contains('open')) renderList(new Set(pend.slice(0, 40)));
    else { S.pending = pend; updatePill(); }
    renderQuick(); renderViews(); renderEngine();
  } catch { /* scanner unreachable; the watchdog tries again */ } finally { syncing = false; }
}
setInterval(() => {
  if (sawPing && Date.now() - lastBeat > 80e3) { connect(); resync(); }           // feed went quiet: reconnect
  else if (!document.hidden && Date.now() - lastSync > 5 * 60e3) resync();       // safety net every 5 minutes
}, 20e3);
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - lastSync > 60e3) resync(); });
function connect() {
  es?.close(); es = new EventSource('/api/events'); lastBeat = Date.now(); let wasDown = false;
  es.onopen = () => { S.connected = true; lastBeat = Date.now(); renderEngine(); if (wasDown) resync(); wasDown = false; };
  es.onerror = () => { S.connected = false; wasDown = true; renderEngine(); };
  es.addEventListener('ping', () => { lastBeat = Date.now(); sawPing = true; });
  es.addEventListener('jobs', e => {
    const { added = [], removed = [], updated = [], resync: again, quiet, closedBy, hits } = JSON.parse(e.data);
    if (again) { resync(); return; }
    if (hits && Object.keys(hits).length) { HITS = new Map([...HITS, ...Object.entries(hits)]); }
    // New roles arrive one board at a time, up to a hundred a minute while new boards are first read. They are
    // gathered and shown together; roles already on a board Lookout reads for the first time are not news, so
    // they join the list quietly, without the "new roles" pill, and the counts catch up every few seconds.
    if (added.length && !removed.length && !updated.length) {
      for (const j of added) incoming.set(j.id, { j, quiet: !!quiet && (incoming.get(j.id)?.quiet ?? true) });
      if (!incomingTimer) incomingTimer = setTimeout(flushIncoming, [...incoming.values()].every(x => x.quiet) ? 5000 : 1200);
      return;
    }
    if (removed.length || updated.length) { // the employer took roles down (or put one back)
      const gone = new Set(removed); const upd = new Map(updated.map(j => [j.id, j]));
      S.jobs = S.jobs.filter(j => !gone.has(j.id)).map(j => upd.has(j.id) ? { ...j, ...upd.get(j.id) } : j);
      S.pending = S.pending.filter(id => !gone.has(id)); evCache = null;
      if (S.sel && gone.has(S.sel) && S.view === 'jobs') {
        // The role being read just closed: it stays on screen, marked closed, until the reader moves on. (If it is
        // still loading, the answer that arrives already says so.)
        if (closedBy) { if (S.detailJob?.id === S.sel && !S.detailJob.closedAt) renderDetail({ ...S.detailJob, closedAt: new Date().toISOString(), closedBy }); }
        else { S.sel = null; detailEmpty(); }
      }
      else if (S.sel && upd.has(S.sel) && S.detailJob) select(S.sel);
      if (S.view === 'jobs') renderList(); else if (S.view === 'pipeline') renderPipeline();
      renderQuick(); renderViews();
    }
    const ids = new Set(S.jobs.map(j => j.id));
    const fresh = added.filter(j => !ids.has(j.id)); if (!fresh.length) return;
    S.jobs = [...fresh, ...S.jobs];
    if (mentionCache.size) syncMentions(fresh.map(j => j.id)).then(ok => { if (ok) { renderList(); deferred(); } });
    const c = ctx(); const visible = fresh.filter(j => matches(j, S.filters, c)).map(j => j.id);
    S.pending.push(...visible);
    if (S.view === 'jobs' && list.scrollTop < 20 && S.pending.length && S.pending.length < 25 && !$('#sheet').classList.contains('open')) { const set = new Set(S.pending); renderList(set); }
    else updatePill();
    renderQuick(); renderViews();
  });
  es.addEventListener('alert', e => {
    // a match for another profile's view goes to that profile's phone; this window speaks for the open profile
    // one item per unit (a role in several places is one); a desktop notice per unit, or one summary for two or more,
    // with the Why line, and none while this window is in front (R-4.8-11)
    const items = JSON.parse(e.data).filter(a => a.mine !== false); if (!items.length) return;
    if (S.meta?.settings?.desktopNotify && 'Notification' in window && Notification.permission === 'granted' && !document.hasFocus()) {
      const one = items.length === 1 ? items[0] : null;
      const n = one ? new Notification(`${one.company}: ${one.title}`, { body: one.why || (one.sets || []).join(', '), icon: '/logo.svg', tag: one.id })
        : new Notification(`${items.length} new roles for you`, { body: items.map(a => `${a.company}: ${a.title}`).join('\n'), icon: '/logo.svg', tag: `alerts-${items[0].id}` });
      n.onclick = () => { window.focus(); location.hash = '#jobs'; if (one) select(one.id); };
    }
    toast(`${items.length} new match${items.length > 1 ? 'es' : ''}: ${items[0].company}, ${items[0].title}`, { live: true, ms: 6000 });
  });
  es.addEventListener('status', async e => { const st = JSON.parse(e.data); if (st.id === 'updates') { await loadMeta(); renderEngine(); if (S.view === 'settings') renderUpdates(); return; } const s = S.meta?.sources.find(x => x.id === st.id); if (s) Object.assign(s, st); renderEngine(); });
  es.addEventListener('funding', () => { if (S.view === 'signals') renderSignals(); });
  // the tunnel's state, outside access locked, or a warning (on another device /api/access refuses, and nothing shows)
  es.addEventListener('access', async () => { if (S.view === 'settings' && access) await renderAccess(); else { try { access = await api('/api/access'); } catch { return; } } toastWarning(); });
  // the person's agent prepared something, or put an application in Approvals
  es.addEventListener('approvals', () => { countApprovals(); if (S.view === 'approvals') renderApprovals(); });
  // a company's reputation changed: looked up, saved by an agent, a run ended, or cancelled
  es.addEventListener('reputation', e => { const d = JSON.parse(e.data || '{}'); if (S.view === 'company' && S.coKey === d.key) renderCompany(); if (S.repRole && S.repRole.key === d.key && S.detailJob?.id === S.repRole.job.id) loadRep(S.detailJob); if (S.view === 'settings') renderRuns(); });
  es.addEventListener('work', e => { const d = JSON.parse(e.data || '{}'); if (d.tracking) loadMeta().then(() => { if (S.view === 'pipeline') renderPipeline(); }).catch(() => { }); if (S.detailJob && d.id === S.detailJob.id) loadWork(S.detailJob); });
  // your keywords, rules or Lookout's rules changed (here, or by your agent): every list follows at once
  es.addEventListener('yours', async () => { await loadMeta(); await loadHits(); FY.stale = true; refreshJobs(); if (S.view === 'foryou') loadForYou(); if (S.view === 'settings') renderYours(); if (S.detailJob) renderDetail(S.detailJob); });
  es.addEventListener('agentChanges', () => { if (S.view === 'settings') renderAgentChanges(); });
  es.addEventListener('tuning', () => { if (S.view === 'settings') { renderTuning(); renderRuns(); } });
  es.addEventListener('appearance', e => { const a = JSON.parse(e.data || '{}'); if (a.theme) setTheme(a.theme); if (a.density) setDensity(a.density); if (a.font) setFont(a.font); if ('accent' in a) setAccent(a.accent); }); // set by your agent
  es.addEventListener('profile', async () => { await loadMeta(); if (S.view === 'settings' && !P.dirty) renderProfile(); evCache = null; renderList(); }); // the extension added skills
  es.addEventListener('scan', async e => {
    const st = JSON.parse(e.data); if (!S.meta) return; const was = S.meta.scanState?.running; S.meta.scanState = st;
    if (was && !st.running) { await loadMeta(); if (S.view === 'settings') renderProfile(); evCache = null; renderList(); }
    else if (S.view === 'settings') renderScan();
  });
}
async function loadMeta() {
  const was = S.meta?.filterSets.find(x => x.id === S.activeView && x.follows); const held = S.meta; S.meta = await api('/api/meta');
  // You, your profile and the company names mostly come back as they were: the same objects are kept then, and with them all
  // that was worked out from them. (A rule of yours about how long ago a role was posted needs a fresh look each time.)
  const same = (a, b) => a && b && JSON.stringify(a) === JSON.stringify(b); const alike = same(held?.companyAliases, S.meta.companyAliases);
  if (alike) S.meta.companyAliases = held.companyAliases;
  if (same(held?.person, S.meta.person) && !JSON.stringify(held.person.yours || '').includes('"posted"')) S.meta.person = held.person;
  if (S.meta.settings && same(held?.settings?.profile, S.meta.settings.profile)) S.meta.settings.profile = held.settings.profile;
  // the starting view moved to the country just set: what is on screen goes with it, unless its filters were changed there
  const v = was && S.meta.filterSets.find(x => x.id === was.id); const as = x => JSON.stringify(normalizeFilters(x.filters));
  if (v && as(v) !== as(was) && as(was) === JSON.stringify(S.filters)) { S.filters = normalizeFilters(v.filters); ls.set('lk2.filters', S.filters); $('#viewTitle').textContent = v.name; if (S.jobs.length) refreshJobs(); }
  if (!alike) { setCompanyAliases(S.meta.companyAliases); coIndex = { src: null, map: new Map() }; } blockedCache = { src: null, set: new Set() }; renderNav(); renderWho(); if (S.view === 'settings') renderSetup(); syncMentions().then(ok => ok && S.jobs.length && refreshJobs()); }

async function init() {
  hydrateIcons();
  $('#list').innerHTML = Array.from({ length: 10 }, () => '<div class="skel"></div>').join('');
  detailEmpty(); renderSort();
  const first = loadMeta(), rest = Promise.all([jobList(), loadHits()]); rest.catch(() => { }); await first; // asked for together
  const v = S.meta.filterSets.find(x => x.id === S.activeView); if (v) $('#viewTitle').textContent = v.name; else S.activeView = null;
  S.jobs = (await rest)[0];
  refreshJobs(); route(); renderEngine(); connect(); maybeWelcome(); maybeTour();
  if (S.openOnLoad) { select(S.openOnLoad); S.openOnLoad = null; }
  api('/api/signals').then(r => $('#nSignals').textContent = fmt(r.companies.length)).catch(() => { });
  countForYou();
  api('/api/discovery').then(d => $('#nSources').textContent = fmt(d.boards)).catch(() => { });
  // the two counts go on rising by themselves: on a first start both are 0 when the window opens
  setInterval(async () => { try { await loadMeta(); renderViews(); const n = S.meta.stats; $('#nSignals').textContent = fmt(n.funded); $('#nSources').textContent = fmt(n.boards); if (S.view === 'sources') renderSources(); } catch { /* scanner unreachable; the watchdog reconnects */ } }, 30000);
  setInterval(() => { if (!document.hidden) countForYou(); }, 120000); // every role is weighed for it, so not as often
  setInterval(() => { if (S.view === 'jobs') { const at = new Map($$('.row .t-time', list).map(el => [el, el.closest('.row').dataset.id])), ids = new Set(at.values()), byId = new Map(); for (const j of S.jobs) if (ids.has(j.id)) byId.set(j.id, j); for (const [el, id] of at) if (byId.has(id)) el.textContent = when(byId.get(id)); } }, 60000);
}
init().catch(e => { $('#list').innerHTML = `<div class="empty"><div class="empty-in"><h3>Can’t reach the scanner</h3><p>${esc(e.message)}. Start it with <code>npm start</code>.</p></div></div>`; });
