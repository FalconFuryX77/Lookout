// Your keywords and your rules (RULES.md 4.9, RULES-FORMAT.md): what a person (or their agent, on their behalf) adds on
// top of Lookout's own rules (public/outcome.mjs). Shared by the server and the window.
//
// Two steps, so the window never needs a posting's full text:
//   1. matchLayer(job, pf, base, P, ctx): which keywords and which rules a role matches. Needs the posting's own text,
//      so it runs on the server (For you, alerts, the agent's tools, "Try it"), which sends the window the hits.
//   2. applyLayer(base, hits, P): what they do to Lookout's own outcome. Pure; the server and the window both run it, so
//      a role says the same thing everywhere.
// Every change keeps its reason in words ("Set aside by your rule 'No on-call roles'."), and the outcome Lookout's own
// rules gave is kept beside it (r.base).
//
// Limits no rule or keyword can cross (enforced here, said in Settings in one line):
//   - a role the employer took down, or that may not be a real opening, is never shown as open;
//   - "Apply for me may not send it" always beats "may send it";
//   - the agent's stop list (sign-in, bot check, password, consent, payment, ID) is not a rule and is untouched;
//   - a rule only changes how roles are shown, ordered, alerted on and whether Apply for me may send one: it holds no
//     setting, so it cannot change any of the five settings that stay with the person (src/agent.mjs PERSON_ONLY).
import { sectionsOf } from './skills.mjs';
import { FIELDS, FUND_STAGES, VISA, fundStageOf, effectiveTime } from './filters.mjs';
import { countryName } from './countries.mjs';

export const LIMITS_LINE = 'No rule or keyword can show a role that was taken down or may not be a real opening, let Apply for me send a role a rule forbids, change where your agent must stop and ask you, or change a setting that stays with you.';
const KINDS = Object.values(FIELDS).flat();
const LEVELS = ['Intern', 'Entry', 'Mid', 'Senior', 'Senior+', 'Not stated'];
const TYPES = ['Internship', 'Apprenticeship', 'Full-time', 'Part-time', 'Contract'];
const MODES = ['Remote', 'Hybrid', 'On-site', 'Not stated'];
const DEGREE_L = { "Bachelor's": 2, "Master's": 3, PhD: 4 };
export const LOUD = ['min', 'low', 'default', 'high', 'max'];
export const LOUD_NAME = { min: 'Min', low: 'Low', default: 'Default', high: 'High', max: 'Max' };
export const MAX_WORDS = 300;     // keywords per list (a request bound, said when reached)
export const MAX_RULES = 200;
export const MAX_CONDS = 30;

// ---------------------------------------------------------------- the facts a condition can use
// kind: words (a list of words or phrases), list (pick from options, or free names), num (a number), bool (yes / no),
// pick (one of options), none (no value)
const W = { all: 'include all of', any: 'include any of', none: 'include none of' };
export const FACTS = {
  title: { label: 'Words in the title', ops: W, kind: 'words' },
  text: { label: 'Words in the posting', ops: W, kind: 'words' },
  anywhere: { label: 'Words in the title or posting', ops: W, kind: 'words' },
  skill: { label: 'A skill it names', ops: { names: 'names any of', requires: 'requires any of', nice: 'names as nice to have any of' }, kind: 'words' },
  company: { label: 'Company', ops: { is: 'is', not: 'is not', contains: 'name contains' }, kind: 'words' },
  kind: { label: 'Kind of work', ops: { is: 'is', not: 'is not' }, kind: 'list', options: KINDS },
  field: { label: 'Field', ops: { is: 'is', not: 'is not' }, kind: 'list', options: Object.keys(FIELDS) },
  computing: { label: 'Computing work', ops: { is: 'is' }, kind: 'pick', options: ['yes', 'no', 'unsure'] },
  country: { label: 'A country it names', ops: { is: 'is', not: 'is not' }, kind: 'list', free: 'country' },
  place: { label: 'Its location text', ops: { contains: 'contains' }, kind: 'words' },
  remote: { label: 'Remote', ops: { is: 'is' }, kind: 'pick', options: ['remote', 'anywhere', 'limited to countries', 'countries not stated', 'not remote'] },
  workMode: { label: 'Work mode', ops: { is: 'is', not: 'is not' }, kind: 'list', options: MODES },
  level: { label: 'Level', ops: { is: 'is', not: 'is not' }, kind: 'list', options: LEVELS },
  years: { label: 'Years of experience asked', ops: { atLeast: 'at least', atMost: 'at most', stated: 'stated', notStated: 'not stated' }, kind: 'num' },
  degree: { label: 'Degree asked', ops: { is: 'is', stated: 'stated', notStated: 'not stated' }, kind: 'list', options: Object.keys(DEGREE_L) },
  pay: { label: 'Pay (thousands of US dollars a year)', ops: { atLeast: 'at least', atMost: 'at most', stated: 'stated', notStated: 'not stated' }, kind: 'num' },
  type: { label: 'Type', ops: { is: 'is', not: 'is not' }, kind: 'list', options: TYPES },
  visa: { label: 'Visa, citizenship or clearance', ops: { is: 'is', not: 'is not' }, kind: 'list', options: VISA },
  offers: { label: 'It offers', ops: { is: 'is', not: 'is not' }, kind: 'list', options: ['visa sponsorship', 'sponsorship in some cases', 'relocation'] },
  workRight: { label: 'Right to work it asks for', ops: { is: 'is', not: 'is not', stated: 'stated', notStated: 'not stated' }, kind: 'list', free: 'country' },
  language: { label: 'Language', ops: { requires: 'requires any of', prefers: 'prefers any of', writtenIn: 'is written in' }, kind: 'list', free: 'language' },
  unpaid: { label: 'Says it is unpaid', ops: { is: 'is' }, kind: 'bool' },
  posted: { label: 'Posted', ops: { within: 'within the last (days)', olderThan: 'more than (days) ago' }, kind: 'num' },
  source: { label: 'Found on', ops: { is: 'is', not: 'is not' }, kind: 'list', free: 'source' },
  funded: { label: 'Company recently funded', ops: { is: 'is' }, kind: 'bool' },
  fundStage: { label: 'Funding stage', ops: { is: 'is', not: 'is not' }, kind: 'list', options: FUND_STAGES },
  followed: { label: 'A company you follow', ops: { is: 'is' }, kind: 'bool' },
  blocked: { label: 'A company you blocked', ops: { is: 'is' }, kind: 'bool' },
  base: { label: "Lookout's own outcome", ops: { is: 'is', not: 'is not' }, kind: 'list', options: ['fit', 'close call', 'set aside'] },
  baseRule: { label: "Set aside by Lookout's rule", ops: { is: 'is' }, kind: 'list', free: 'rule' },
  skillCount: { label: 'Your skills', ops: { haveAtLeast: 'you have at least (of the skills it names)', haveAll: 'you have every skill it names', namedAtLeast: 'it names at least (skills)' }, kind: 'num' },
  view: { label: 'Saved view', ops: { matches: 'matches' }, kind: 'list', free: 'view' },
};
export const ACTIONS = {
  fit: { label: 'Treat as a Fit', group: 'outcome' },
  aside: { label: 'Set aside', group: 'outcome' },
  first: { label: 'Keep the outcome, put it first', group: 'order' },
  last: { label: 'Keep the outcome, put it last', group: 'order' },
  alert: { label: 'Alert me, at a loudness', group: 'alert' },
  noalert: { label: 'Never alert', group: 'alert' },
  label: { label: 'Add a label', group: 'label' },
  allowApply: { label: 'Apply for me may send it', group: 'apply' },
  forbidApply: { label: 'Apply for me may not send it', group: 'apply' },
};
const OPS_NO_VALUE = new Set(['stated', 'notStated', 'haveAll']);

// ---------------------------------------------------------------- words, case and accents ignored, whole words
/** Lower case, accents taken off, every run of spaces one space. */
export const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/\p{M}+/gu, '').replace(/\s+/g, ' ').trim();
const WORDCH = /[a-z0-9+#]/;
/** Does the normalised text hold this normalised word or phrase as whole words? */
export function hasWord(text, w) {
  if (!w) return false;
  for (let i = text.indexOf(w); i >= 0; i = text.indexOf(w, i + 1)) {
    const a = i ? text[i - 1] : ' ', b = text[i + w.length] ?? ' ';
    if (!WORDCH.test(a) && !WORDCH.test(b)) return true;
  }
  return false;
}
/** A keyword list as typed: trimmed, one per entry, no repeats (case and accents ignored), at most 60 characters each. */
export function cleanWords(list) {
  const out = []; const seen = new Set();
  for (const x of Array.isArray(list) ? list : String(list || '').split(/[\n,]/)) { const t = String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, 60); const k = norm(t); if (k && !seen.has(k)) { seen.add(k); out.push(t); } }
  return out;
}
const textMemo = new WeakMap();
/** The title and the posting's own text (its company part left out), each normalised, kept per role. */
export function textOf(job) {
  const d = String(job.description || ''); const k = `${d.length}|${job.title}`;
  const hit = textMemo.get(job); if (hit && hit.k === k) return hit;
  const own = d ? sectionsOf(d, { company: job.company }).filter(x => x.kind !== 'company').map(x => x.line).join('\n') : '';
  const r = { k, ti: ` ${norm(job.title)} `, tx: ` ${norm(own)} ` }; textMemo.set(job, r); return r;
}
/** Which of these words a role's title or own text holds (the keyword lists). */
export function wordsIn(job, words) { if (!words?.length) return []; const t = textOf(job); return words.filter(w => { const n = norm(w); return hasWord(t.ti, n) || hasWord(t.tx, n); }); }
/** Which of these words a title holds (the titles Lookout keeps of roles it set aside as not computing work). */
export const wordsInTitle = (title, words) => { const t = ` ${norm(title)} `; return (words || []).filter(w => hasWord(t, norm(w))); };

// ---------------------------------------------------------------- checking a rule (the JSON format, RULES-FORMAT.md)
const isNum = v => typeof v === 'number' && Number.isFinite(v);
/**
 * A rule checked and tidied: { rule } or { error } naming the field. `known`: { views: [{ id, name }], rules: [ids of
 * Lookout's rules], sources: [ids] } to check names against (optional).
 */
export function checkRule(raw, known = {}) {
  const bad = (field, msg) => ({ error: `${field}: ${msg}` });
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return bad('rule', 'a rule is an object with name, if and then.');
  const name = String(raw.name ?? '').replace(/\s+/g, ' ').trim();
  if (!name) return bad('name', 'give the rule a name.'); if (name.length > 80) return bad('name', 'at most 80 characters.');
  const match = raw.match ?? 'all'; if (!['all', 'any'].includes(match)) return bad('match', 'is "all" or "any".');
  const conds = (key, list) => {
    if (list === undefined) return { list: [] };
    if (!Array.isArray(list)) return { error: `${key}: a list of conditions.` };
    if (list.length > MAX_CONDS) return { error: `${key}: at most ${MAX_CONDS} conditions.` };
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const c = list[i]; const at = `${key}[${i}]`;
      if (!c || typeof c !== 'object') return { error: `${at}: a condition is { fact, op, value }.` };
      const f = FACTS[c.fact]; if (!f) return { error: `${at}.fact: "${String(c.fact).slice(0, 30)}" is not a fact. Facts: ${Object.keys(FACTS).join(', ')}.` };
      const op = c.op ?? Object.keys(f.ops)[0]; if (!f.ops[op]) return { error: `${at}.op: for ${c.fact} it is one of ${Object.keys(f.ops).join(', ')}.` };
      let v = c.value;
      if (OPS_NO_VALUE.has(op)) v = null;
      else if (f.kind === 'num') { if (!isNum(v) || v < 0 || v > 100000) return { error: `${at}.value: a number from 0.` }; }
      else if (f.kind === 'bool') { if (typeof v !== 'boolean') return { error: `${at}.value: true or false.` }; }
      else if (f.kind === 'pick') { if (!f.options.includes(v)) return { error: `${at}.value: one of ${f.options.join(', ')}.` }; }
      else {
        const arr = (Array.isArray(v) ? v : [v]).map(x => String(x ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 100);
        if (!arr.length) return { error: `${at}.value: at least one ${f.kind === 'words' ? 'word' : 'value'}.` };
        if (arr.some(x => x.length > 80)) return { error: `${at}.value: each at most 80 characters.` };
        if (f.options) { const no = arr.find(x => !f.options.includes(x)); if (no) return { error: `${at}.value: "${no}" is not one of ${f.options.join(', ')}.` }; }
        if (f.free === 'country') { const no = arr.find(x => !countryName(x)); if (no) return { error: `${at}.value: "${no}" is not a country Lookout knows.` }; v = arr.map(countryName); }
        else if (f.free === 'view' && known.views) { const no = arr.find(x => !known.views.some(w => w.id === x || w.name === x)); if (no) return { error: `${at}.value: there is no saved view "${no}".` }; v = arr.map(x => known.views.find(w => w.id === x || w.name === x).id); }
        else if (f.free === 'rule' && known.rules) { const no = arr.find(x => !known.rules.includes(x)); if (no) return { error: `${at}.value: "${no}" is not one of Lookout's rules (${known.rules.join(', ')}).` }; v = arr; }
        else v = arr;
      }
      out.push({ fact: c.fact, op, ...(v === null ? {} : { value: v }) });
    }
    return { list: out };
  };
  const a = conds('if', raw.if); if (a.error) return { error: a.error };
  const u = conds('unless', raw.unless); if (u.error) return { error: u.error };
  if (!a.list.length) return bad('if', 'at least one condition.');
  if (!Array.isArray(raw.then) || !raw.then.length) return bad('then', 'at least one action.');
  const then = []; const groups = new Set();
  for (let i = 0; i < raw.then.length; i++) {
    const x = raw.then[i]; const at = `then[${i}]`;
    const kind = typeof x === 'string' ? x : x?.do; const A = ACTIONS[kind];
    if (!A) return bad(`${at}.do`, `one of ${Object.keys(ACTIONS).join(', ')}.`);
    if (A.group !== 'label' && groups.has(A.group)) return bad(at, `two actions of one kind (${A.group}); keep one.`);
    groups.add(A.group);
    if (kind === 'alert') { const l = x?.loud ?? 'default'; if (!LOUD.includes(l)) return bad(`${at}.loud`, `one of ${LOUD.join(', ')}.`); then.push({ do: kind, loud: l }); }
    else if (kind === 'label') { const t = String(x?.text ?? '').replace(/\s+/g, ' ').trim(); if (!t) return bad(`${at}.text`, 'the label\'s words.'); if (t.length > 40) return bad(`${at}.text`, 'at most 40 characters.'); then.push({ do: kind, text: t }); }
    else then.push({ do: kind });
  }
  const id = /^[\w-]{1,40}$/.test(String(raw.id || '')) ? String(raw.id) : `r-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return { rule: { id, name, on: raw.on !== false, match, if: a.list, ...(u.list.length ? { unless: u.list } : {}), then, ...(raw.by ? { by: String(raw.by).slice(0, 60) } : {}), ...(raw.at ? { at: String(raw.at).slice(0, 30) } : {}) } };
}

// ---------------------------------------------------------------- one condition against one role
const lower = a => (a || []).map(x => String(x).toLowerCase());
const skillName = s => (typeof s === 'string' ? s : s?.name) || '';
const remoteOf = pf => {
  const pl = pf.pl || []; if (!pl.some(p => p.r || p.a) && !pf.any) return 'not remote';
  if (pl.some(p => p.a) || (pf.any && pl.every(p => p.r))) return 'anywhere';
  if (pl.some(p => p.r && (p.c || p.g))) return 'limited to countries';
  return 'countries not stated';
};
function test(c, job, pf, base, P, ctx) {
  const v = c.value; const t = () => textOf(job);
  const words = where => { const tt = t(); const hay = where === 'title' ? [tt.ti] : where === 'text' ? [tt.tx] : [tt.ti, tt.tx]; const hit = w => { const n = norm(w); return hay.some(h => hasWord(h, n)); }; return c.op === 'all' ? v.every(hit) : c.op === 'any' ? v.some(hit) : !v.some(hit); };
  const inList = x => (c.op === 'not' ? !v.includes(x) : v.includes(x));
  switch (c.fact) {
    case 'title': case 'text': case 'anywhere': return words(c.fact);
    case 'skill': {
      const want = new Set(lower(v)); const sk = (job.skills || []).filter(s => s?.sure !== false);
      const nice = new Set(lower(pf.nice)); const named = sk.map(s => skillName(s).toLowerCase());
      if (c.op === 'nice') return named.some(n => want.has(n) && nice.has(n));
      if (c.op === 'requires') return named.some(n => want.has(n) && !nice.has(n));
      return named.some(n => want.has(n));
    }
    case 'company': { const co = norm(job.company); return c.op === 'contains' ? v.some(x => co.includes(norm(x))) : c.op === 'is' ? v.some(x => norm(x) === co) : !v.some(x => norm(x) === co); }
    case 'kind': return inList(job.specialty);
    case 'field': return inList(job.field);
    case 'computing': return (job.cs === true ? 'yes' : job.cs === false ? 'no' : 'unsure') === v;
    case 'country': { const cs = new Set([...(pf.pl || []).map(p => p.c).filter(Boolean), ...(job.countries || [])]); return c.op === 'not' ? !v.some(x => cs.has(x)) : v.some(x => cs.has(x)); }
    case 'place': { const l = norm(job.location); return v.some(x => l.includes(norm(x))); }
    case 'remote': { const r = remoteOf(pf); return v === 'remote' ? r !== 'not remote' : r === v; }
    case 'workMode': return inList(MODES.includes(job.workMode) ? job.workMode : 'Not stated');
    case 'level': return inList(LEVELS.includes(job.level) ? job.level : 'Not stated');
    case 'years': { const y = typeof job.yearsMin === 'number' ? job.yearsMin : null; return c.op === 'stated' ? y !== null : c.op === 'notStated' ? y === null : y !== null && (c.op === 'atLeast' ? y >= v : y <= v); }
    case 'degree': { const l = pf.dg?.l || 0; return c.op === 'stated' ? !!l : c.op === 'notStated' ? !l : v.some(x => DEGREE_L[x] === l); }
    case 'pay': { const p = job.pay ? (job.pay.max ?? job.pay.min) : null; return c.op === 'stated' ? p !== null : c.op === 'notStated' ? p === null : p !== null && (c.op === 'atLeast' ? p >= v : (job.pay.min ?? p) <= v); }
    case 'type': return inList(job.type || 'Full-time');
    case 'visa': return inList(job.visa || 'Not stated');
    case 'offers': { const has = [pf.sp && 'visa sponsorship', pf.msp && 'sponsorship in some cases', pf.rl && 'relocation'].filter(Boolean); return c.op === 'not' ? !v.some(x => has.includes(x)) : v.some(x => has.includes(x)); }
    case 'workRight': return c.op === 'stated' ? !!pf.wi : c.op === 'notStated' ? !pf.wi : c.op === 'not' ? !v.includes(pf.wi) : v.includes(pf.wi);
    case 'language': { const lv = lower(v); if (c.op === 'writtenIn') return lv.includes(String(pf.wl || 'English').toLowerCase()); const l = lower(c.op === 'requires' ? pf.lg?.r : pf.lg?.p); return lv.some(x => l.includes(x)); }
    case 'unpaid': return !!pf.up === v;
    case 'posted': { const age = ((ctx.now || Date.now()) - effectiveTime(job)) / 864e5; return Number.isFinite(age) && (c.op === 'within' ? age <= v : age > v); }
    case 'source': { const s = (job.sources || []).map(x => x.source); return c.op === 'not' ? !s.some(x => v.includes(x)) : s.some(x => v.includes(x)); }
    case 'funded': return !!(ctx.funded ? ctx.funded(job) : job.funded) === v;
    case 'fundStage': { const fs = ctx.fundStage ? ctx.fundStage(job) : fundStageOf(job); return c.op === 'not' ? !v.includes(fs) : v.includes(fs); }
    case 'followed': return !!ctx.followed?.(job) === v;
    case 'blocked': return !!ctx.blocked?.(job) === v;
    case 'base': { const o = { fit: 'fit', close: 'close call', aside: 'set aside', closed: 'not open' }[base.o]; return c.op === 'not' ? !v.includes(o) : v.includes(o); }
    case 'baseRule': return base.o === 'aside' && (base.rules || [base.rule]).some(r => v.includes(r));
    case 'skillCount': { const s = base.skills || { h: 0, n: 0 }; return c.op === 'haveAll' ? s.n > 0 && s.h === s.n : c.op === 'haveAtLeast' ? s.h >= v : s.n >= v; }
    case 'view': return v.some(id => ctx.matchesView?.(job, id));
    default: return false;
  }
}
/** Does a rule's condition list match? */
export function ruleMatches(rule, job, pf, base, P, ctx = {}) {
  const ok = c => { try { return test(c, job, pf || {}, base, P, ctx); } catch { return false; } };
  const yes = rule.match === 'any' ? rule.if.some(ok) : rule.if.every(ok);
  return yes && !(rule.unless || []).some(ok);
}

// ---------------------------------------------------------------- step 1: what a role matches (server)
/** { also: [words], never: [words], rules: [ids] } or null when nothing matches. */
export function matchLayer(job, pf, base, P, ctx = {}) {
  const y = P?.yours; if (!y) return null;
  const also = wordsIn(job, y.also), never = wordsIn(job, y.never);
  const rules = (y.rules || []).filter(r => r.on !== false && ruleMatches(r, job, pf, base, P, ctx)).map(r => r.id);
  return also.length || never.length || rules.length ? { also, never, rules } : null;
}

// ---------------------------------------------------------------- step 2: what they do (server and window)
const q = s => `‘${s}’`;
const list = a => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
/** The keyword lines a role carries. */
export const keywordLine = (n, words) => `Shown because it matches ${n === 1 ? 'your keyword' : `one of your ${n} keywords`}: ${list(words)}.`;
/**
 * The outcome after your keywords and rules. Adds to it: base ({ o, rule, why } as Lookout's own rules said, when it
 * changed), lines (every reason in words, in order), labels ([{ text, rule }]), order ('first' | 'last'), alert
 * ({ loud } | { never: true }, with the rule's name), apply ('allow' | 'forbid', with the rule's name), kwAlso (a keyword
 * of "Also look for" matched), byRule (a rule made it a Fit).
 */
export function applyLayer(r, hits, P) {
  if (!r || !hits) return r;
  const y = P?.yours || {}; const byId = new Map((y.rules || []).map(x => [x.id, x]));
  const out = { ...r, lines: [], labels: [] };
  const was = { o: r.o, rule: r.rule, why: r.why };
  const closed = r.o === 'closed';
  // keywords: Never show wins over Also look for, and over every rule's "treat as a Fit"
  if (hits.never?.length && !closed) {
    out.o = 'aside'; out.rule = 'keyword'; out.why = `Set aside by your keyword: ${list(hits.never)}.`;
    out.also = [r.o === 'aside' ? r.why : '', ...(r.also || [])].filter(Boolean); out.rules = ['keyword', ...(r.rules || [])]; out.open = []; out.notSettled = undefined; out.kwNever = hits.never;
    out.lines.push(out.why);
  } else if (hits.also?.length && !closed) {
    // the computing filter and "none of the skills it names" give way; every rule about who may take it still holds
    out.kwAlso = hits.also; out.lines.push(keywordLine((y.also || []).length, hits.also));
    if (out.o === 'close') { out.open = (out.open || []).filter(x => x.f !== 'computing'); if (!out.open.length) { out.o = 'fit'; out.notSettled = undefined; } else out.notSettled = out.open.length > 1 || undefined; }
    if (out.o === 'aside') {
      const left = (r.rules || [r.rule]).filter(x => x !== 'skills');
      if (!left.length) { out.o = out.open?.length ? 'close' : 'fit'; out.rule = undefined; out.why = undefined; out.also = []; out.rules = undefined; }
      else if (r.rule === 'skills') { const reasons = [r.why, ...(r.also || [])].filter((_, i) => (r.rules || [])[i] !== 'skills'); out.rule = left[0]; out.why = reasons[0]; out.also = reasons.slice(1); out.rules = left; }
      else out.rules = left;
    }
  }
  // rules, in order: for each kind of action the first matching rule wins (labels add up; "may not send" beats "may send")
  const got = {};
  for (const id of hits.rules || []) {
    const rule = byId.get(id); if (!rule) continue;
    for (const a of rule.then || []) {
      const g = ACTIONS[a.do]?.group; if (!g) continue;
      if (g === 'label') { out.labels.push({ text: a.text, rule: rule.name }); continue; }
      if (g === 'apply') { if (a.do === 'forbidApply' && got.apply !== 'forbidApply') got.apply = a.do, got.applyBy = rule.name; else if (!got.apply) got.apply = a.do, got.applyBy = rule.name; continue; }
      if (got[g]) continue; got[g] = { a, name: rule.name };
    }
  }
  if (got.outcome && !closed && !out.kwNever) {
    const { a, name } = got.outcome;
    if (a.do === 'fit' && out.o !== 'fit') { out.o = 'fit'; out.open = []; out.notSettled = undefined; out.rule = undefined; out.why = undefined; out.also = []; out.rules = undefined; out.byRule = name; out.lines.push(`A fit by your rule ${q(name)}.`); }
    else if (a.do === 'fit') { out.byRule = name; }
    else if (a.do === 'aside' && out.o !== 'aside') { const prev = out.o === 'close' ? (out.open || []).map(x => x.line) : []; out.o = 'aside'; out.rule = 'yours'; out.why = `Set aside by your rule ${q(name)}.`; out.also = prev; out.rules = ['yours']; out.open = []; out.notSettled = undefined; out.asideBy = name; out.lines.push(out.why); }
    else if (a.do === 'aside') { out.also = [...(out.also || []), `Also set aside by your rule ${q(name)}.`]; out.asideBy = name; }
  }
  if (got.order) { out.order = got.order.a.do; out.lines.push(`Put ${out.order} by your rule ${q(got.order.name)}.`); }
  if (got.alert) { const { a, name } = got.alert; out.alert = a.do === 'noalert' ? { never: true, rule: name } : { loud: a.loud, rule: name }; out.lines.push(a.do === 'noalert' ? `Never alerts, by your rule ${q(name)}.` : `Alerts at ${LOUD_NAME[a.loud]}, by your rule ${q(name)}.`); }
  if (got.apply) { out.apply = { may: got.apply === 'allowApply', rule: got.applyBy }; out.lines.push(out.apply.may ? `Apply for me may send it, by your rule ${q(got.applyBy)}.` : `Apply for me may not send it, by your rule ${q(got.applyBy)}.`); }
  for (const l of out.labels) out.lines.push(`Labelled ${q(l.text)} by your rule ${q(l.rule)}.`);
  if (out.o !== was.o || out.rule !== was.rule) out.base = was;
  if (!out.lines.length) { delete out.lines; }
  if (!out.labels.length) delete out.labels;
  return out;
}

// ---------------------------------------------------------------- Lookout's own rules: switches and numbers
/** The numbers Lookout's own rules use, with their defaults (years above is in How roles are chosen). */
export const BASE_NUMBERS = {
  seniorFrom: { said: 'Senior titles with no years: set aside under this many years', def: 2, label: 'A senior title with no years is set aside under', unit: 'years of work' },
  seniorTo: { said: 'Senior titles with no years: a close call until this many years', def: 4, label: 'and is a close call until', unit: 'years' },
  topFrom: { said: 'Director and head of titles: set aside under this many years', def: 5, label: 'A director, head of or principal title with no years is set aside under', unit: 'years' },
  topTo: { said: 'Director and head of titles: a close call until this many years', def: 8, label: 'and is a close call until', unit: 'years' },
  internFrom: { said: 'Internships set aside from this many years of paid work', def: 3, label: 'Internships are set aside from', unit: 'years of paid work' },
  entryFrom: { said: 'Entry-level titles set aside from this many years of paid work', def: 5, label: 'Entry-level titles are set aside from', unit: 'years of paid work' },
  skillsMin: { said: 'Skills a role must require before none of them sets it aside', def: 3, label: 'Set aside when it requires at least', unit: 'skills and you list none' },
  closeDays: { said: 'Days a close call stays in For you', def: 14, label: 'Close calls leave For you after', unit: 'days' },
};
export const baseNumbers = (n = {}) => Object.fromEntries(Object.entries(BASE_NUMBERS).map(([k, x]) => [k, Number.isInteger(n?.[k]) && n[k] >= 0 && n[k] <= 60 ? n[k] : x.def]));
/** Check a number for one of Lookout's rules: { value } or { error }. */
export function checkBaseNumber(key, v, n = {}) {
  if (!BASE_NUMBERS[key] && key !== 'yearsAbove') return { error: `${key} is not a number Lookout's rules use (${['yearsAbove', ...Object.keys(BASE_NUMBERS)].join(', ')}).` };
  if (!Number.isInteger(v) || v < 0 || v > (key === 'yearsAbove' ? 40 : 60)) return { error: `${key} is a whole number from 0 to ${key === 'yearsAbove' ? 40 : 60}.` };
  const m = { ...baseNumbers(n), [key]: v };
  if (m.seniorTo < m.seniorFrom) return { error: 'The senior close-call band must end at or after where it starts.' };
  if (m.topTo < m.topFrom) return { error: 'The director close-call band must end at or after where it starts.' };
  return { value: v };
}
