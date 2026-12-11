// Your keywords, your rules and the switches and numbers of Lookout's own rules, per profile (RULES.md 4.9): kept on
// the profile's entry in S.profiles as `yours` = { also, never, rules, base: { off: { rule: when }, n: { number: v } } }.
// Every change replaces the object (the fit engine notices by identity) and takes effect at once. Used by the window's
// routes and by the agent's tools (src/agentsettings.mjs), which record what they changed.
import { checkRule, cleanWords, matchLayer, applyLayer, wordsInTitle, wordsIn, checkBaseNumber, baseNumbers, MAX_WORDS, MAX_RULES, FACTS, ACTIONS, LIMITS_LINE, BASE_NUMBERS } from '../public/yours.mjs';
import { outcomeOf, personOf, BASE_RULES, SWITCHABLE, RULE_LABEL, NOT_OPEN } from '../public/outcome.mjs';
import { readPosting } from './posting.mjs';

export const blankYours = () => ({ also: [], never: [], rules: [], base: { off: {}, n: {} } });
/** A stored `yours` in today's shape (anything unreadable is dropped, never guessed). */
export function tidyYours(y) {
  const out = blankYours(); if (!y || typeof y !== 'object') return out;
  out.also = cleanWords(y.also).slice(0, MAX_WORDS); out.never = cleanWords(y.never).slice(0, MAX_WORDS);
  for (const r of Array.isArray(y.rules) ? y.rules.slice(0, MAX_RULES) : []) { const c = checkRule(r); if (c.rule) out.rules.push(c.rule); }
  for (const [k, v] of Object.entries(y.base?.off || {})) if (SWITCHABLE.has(k)) out.base.off[k] = String(v || '');
  for (const [k, v] of Object.entries(y.base?.n || {})) if (BASE_NUMBERS[k] && !checkBaseNumber(k, v).error) out.base.n[k] = v;
  return out;
}
const OUT = { fit: 'Fits', close: 'Close call', aside: 'Set aside', closed: 'Not open' };
const word = r => (r.o === 'close' && r.notSettled ? 'Not settled' : OUT[r.o]);
const EX = 20; // examples each way ("Try it" says how many there are in all)

/**
 * d: { S, store, engine, allProfiles, broadcast, log, ctxFor(p) (the layer's context), fitOf(p), setFit(p, set) }
 */
export function yoursService(d) {
  const { S, store, engine } = d;
  const prof = pid => d.allProfiles().find(p => p.id === pid) || null;
  const get = p => { const y = p.entry.yours; if (!y || y.v !== 1) { p.entry.yours = { ...tidyYours(y), v: 1 }; } return p.entry.yours; };
  const known = p => ({ views: (p.open ? S.filterSets : p.entry.filterSets || []).map(v => ({ id: v.id, name: v.name })), rules: BASE_RULES.map(r => r.id) });
  /** Every profile's "Also look for" words: roles that match one are kept even when they are not computing work. */
  const allAlso = () => [...new Set(d.allProfiles().flatMap(p => get(p).also))];
  function put(p, next, why = '') {
    const before = get(p); p.entry.yours = { ...next, v: 1 };
    store.touch(); d.broadcast('yours', { profile: p.id });
    if (JSON.stringify(before.also) !== JSON.stringify(next.also)) keepFound(before.also, next.also);
    if (why) d.log(`your rules: ${why}`);
    return p.entry.yours;
  }
  // Roles set aside earlier as not computing work whose title holds a new "Also look for" word are released, so the
  // next read of their board takes them in again (their text was never kept, so only titles can be checked); when a
  // word goes, roles kept only for it leave the lists as before (roles in a pipeline stay).
  function keepFound(was, now) {
    const added = now.filter(w => !was.includes(w)); const gone = was.some(w => !now.includes(w));
    let back = 0;
    if (added.length && store.offScope) for (const [u, x] of [...store.offScope.entries()]) if (x?.t && wordsInTitle(x.t, added).length) { store.offScope.delete(u); store.gone?.delete(u); back++; }
    if (back) d.log(`your keywords: ${back} role${back === 1 ? '' : 's'} set aside earlier as not computing work will be read again`);
    if (gone && S.settings.scope === 'computing') { const left = store.applyScope(); if (left) d.broadcast('jobs', { added: [], removed: [], resync: true }); }
    return back;
  }
  store.wanted = j => { const w = allAlso(); return !!w.length && wordsIn(j, w).length > 0; };
  store.wantedTitle = t => { const w = allAlso(); return !!w.length && wordsInTitle(t, w).length > 0; };

  // ------------------------------------------------------------- reading
  function view(p) {
    const y = get(p); const fp = d.fitOf(p); const num = baseNumbers(y.base.n);
    return {
      profile: p.id, also: y.also, never: y.never, rules: y.rules, limits: LIMITS_LINE,
      base: BASE_RULES.map(r => ({ id: r.id, label: r.label, on: !y.base.off[r.id], offSince: y.base.off[r.id] || null })),
      fixed: NOT_OPEN.map(([id, label]) => ({ id, label })),
      numbers: { yearsAbove: Number.isInteger(fp?.yearsAbove) ? fp.yearsAbove : 2, ...num },
      facts: FACTS, actions: ACTIONS, views: known(p).views, setAsideTitles: store.offScope?.size || 0,
    };
  }
  // ------------------------------------------------------------- changing (each returns { before, after, what })
  function setWords(p, list, words) {
    if (!['also', 'never'].includes(list)) throw new Error('list is "also" (Also look for) or "never" (Never show).');
    const w = cleanWords(words); if (w.length > MAX_WORDS) throw new Error(`At most ${MAX_WORDS} keywords in one list.`);
    const y = get(p); const before = y[list];
    put(p, { ...y, [list]: w }, `${list === 'also' ? 'Also look for' : 'Never show'}: ${w.length} keyword${w.length === 1 ? '' : 's'}`);
    const add = w.filter(x => !before.includes(x)), rem = before.filter(x => !w.includes(x));
    return { before, after: w, added: add, removed: rem, what: `${list === 'also' ? 'Also look for' : 'Never show'}: ${[add.length ? `added ${add.join(', ')}` : '', rem.length ? `removed ${rem.join(', ')}` : ''].filter(Boolean).join('; ') || 'no change'}` };
  }
  function saveRule(p, raw, by = '') {
    const y = get(p); const c = checkRule({ ...raw, ...(by ? { by } : {}), at: raw?.at || new Date().toISOString() }, known(p)); if (c.error) throw new Error(c.error);
    const i = y.rules.findIndex(r => r.id === c.rule.id);
    if (i < 0 && y.rules.length >= MAX_RULES) throw new Error(`At most ${MAX_RULES} rules.`);
    const rules = [...y.rules]; const before = i >= 0 ? rules[i] : null;
    if (i >= 0) rules[i] = c.rule; else rules.push(c.rule);
    put(p, { ...y, rules }, `rule "${c.rule.name}" ${before ? 'changed' : 'added'}`);
    return { before, after: c.rule, index: i >= 0 ? i : rules.length - 1, what: `${before ? 'Changed' : 'Added'} the rule “${c.rule.name}”` };
  }
  function deleteRule(p, id) {
    const y = get(p); const i = y.rules.findIndex(r => r.id === id); if (i < 0) throw new Error(`There is no rule with id "${id}".`);
    const before = y.rules[i]; put(p, { ...y, rules: y.rules.filter(r => r.id !== id) }, `rule "${before.name}" deleted`);
    return { before, after: null, index: i, what: `Deleted the rule “${before.name}”` };
  }
  function switchRule(p, id, on) {
    const y = get(p); const r = y.rules.find(x => x.id === id); if (!r) throw new Error(`There is no rule with id "${id}".`);
    const after = { ...r, on: !!on }; put(p, { ...y, rules: y.rules.map(x => (x.id === id ? after : x)) });
    return { before: r, after, what: `Switched the rule “${r.name}” ${on ? 'on' : 'off'}` };
  }
  function orderRules(p, ids) {
    const y = get(p); const have = y.rules.map(r => r.id);
    if (!Array.isArray(ids) || ids.length !== have.length || !have.every(x => ids.includes(x))) throw new Error('order lists every rule\'s id once, in the new order.');
    put(p, { ...y, rules: ids.map(id => y.rules.find(r => r.id === id)) });
    return { before: have, after: [...ids], what: 'Changed the order of your rules' };
  }
  function switchBase(p, id, on) {
    if (NOT_OPEN.some(([k]) => k === id)) throw new Error(`“${RULE_LABEL[id]}” cannot be switched off: a role taken down or that may not be a real opening is never shown as open.`);
    if (!SWITCHABLE.has(id)) throw new Error(`"${id}" is not one of Lookout's rules (${[...SWITCHABLE].join(', ')}).`);
    const y = get(p); const before = !y.base.off[id]; const off = { ...y.base.off };
    if (on) delete off[id]; else off[id] = off[id] || new Date().toISOString();
    put(p, { ...y, base: { ...y.base, off } }, `Lookout's rule "${id}" switched ${on ? 'on' : 'off'}`);
    return { before, after: !!on, what: `Switched Lookout's rule “${BASE_RULES.find(r => r.id === id).label}” ${on ? 'on' : 'off'}` };
  }
  function setNumber(p, key, value) {
    const y = get(p); const v = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
    const c = checkBaseNumber(key, v, y.base.n); if (c.error) throw new Error(c.error);
    if (key === 'yearsAbove') { const fp = d.fitOf(p); const before = fp?.yearsAbove ?? 2; d.setFit(p, { yearsAbove: v }); d.broadcast('yours', { profile: p.id }); return { before, after: v, what: `Years above yours a role may ask: ${before} to ${v}` }; }
    const before = baseNumbers(y.base.n)[key];
    put(p, { ...y, base: { ...y.base, n: { ...y.base.n, [key]: v } } }, `number ${key} set to ${v}`);
    return { before, after: v, what: `${BASE_NUMBERS[key].said}: ${before} to ${v}` };
  }

  // ------------------------------------------------------------- what the window needs: the hits per role
  /** { id: hits } for every stored role a keyword or rule matches, for this profile. */
  function hitsMap(p) {
    const P = engine.personFor(p); const y = P.yours; const out = {};
    if (!y.also.length && !y.never.length && !y.rules.length) return out;
    const ctx = d.ctxFor(p);
    for (const j of S.jobs) { const pf = j.pf || readPosting(j); const base = outcomeOf(j, pf, P); const h = engine.hitsFor(p, j, base, P, ctx); if (h) out[j.id] = h; }
    return out;
  }
  const hitsFor = (p, jobs) => { const out = {}; for (const j of jobs) { const h = engine.hitsFor(p, j); if (h) out[j.id] = h; } return out; };

  // ------------------------------------------------------------- Try it
  /**
   * How a change would move the stored roles, before saving it: { change: { rule } | { also } | { never } |
   * { deleteRule } }. Compares every stored role with your rules as they are and as they would be. Returns counts and
   * up to 20 examples each way, with the totals, and (for Also look for) the titles of roles set aside earlier as not
   * computing work that the words would bring back.
   */
  function tryIt(p, change = {}) {
    const t0 = Date.now(); const y = get(p);
    const next = { ...y, rules: [...y.rules] }; let ruleId = null, words = null;
    if (change.rule) { const c = checkRule({ ...change.rule, on: true }, known(p)); if (c.error) throw new Error(c.error); ruleId = c.rule.id; const i = next.rules.findIndex(r => r.id === ruleId); if (i >= 0) next.rules[i] = c.rule; else next.rules.push(c.rule); }
    else if (change.deleteRule) next.rules = next.rules.filter(r => r.id !== change.deleteRule);
    else if (change.also || change.never) { const list = change.also ? 'also' : 'never'; words = cleanWords(change[list]); next[list] = [...new Set([...y[list], ...words])]; }
    else throw new Error('Give a rule, a keyword list (also or never) or deleteRule to try.');
    const P0 = engine.personFor(p); const P1 = { ...P0, yours: { also: next.also, never: next.never, rules: next.rules } };
    const ctx = d.ctxFor(p);
    const ways = { shown: [], aside: [], other: [] }; let matched = 0, open = 0;
    const ex = (j, r0, r1) => ({ id: j.id, title: j.title, company: j.company, was: word(r0), now: word(r1), why: (r1.lines || [])[0] || (r1.o === 'aside' ? r1.why : '') });
    const sig = r => JSON.stringify([r.o, r.order || '', r.alert || '', r.apply || '', (r.labels || []).map(l => l.text)]);
    for (const j of S.jobs) {
      const pf = j.pf || readPosting(j); const base = outcomeOf(j, pf, P0);
      const h0 = matchLayer(j, pf, base, P0, ctx), h1 = matchLayer(j, pf, base, P1, ctx);
      if (ruleId ? h1?.rules.includes(ruleId) : words ? (change.also ? h1?.also : h1?.never)?.some(w => words.includes(w)) : false) matched++;
      const r0 = h0 ? applyLayer(base, h0, P0) : base, r1 = h1 ? applyLayer(base, h1, P1) : base;
      if (sig(r0) === sig(r1)) continue;
      if (!j.closedAt) open++;
      const way = r0.o === 'aside' && (r1.o === 'fit' || r1.o === 'close') ? 'shown' : (r0.o === 'fit' || r0.o === 'close') && r1.o === 'aside' ? 'aside' : 'other';
      ways[way].push(ex(j, r0, r1));
    }
    const back = change.also && store.offScope ? [...store.offScope.entries()].filter(([, x]) => x?.t && wordsInTitle(x.t, words).length).map(([u, x]) => ({ title: x.t, company: x.c, link: u })) : [];
    const pack = a => ({ total: a.length, examples: a.slice(0, EX) });
    return { roles: S.jobs.length, matched, changed: ways.shown.length + ways.aside.length + ways.other.length, nowShown: pack(ways.shown), nowSetAside: pack(ways.aside), otherChanges: pack(ways.other),
      ...(change.also ? { setAsideEarlier: { total: back.length, examples: back.slice(0, EX), note: 'Roles Lookout set aside earlier as not computing work whose title has the word. Lookout kept only their titles, so saving brings them back when their board is next read; roles whose text alone has the word cannot be found again.' } } : {}),
      ms: Date.now() - t0 };
  }
  return { get, view, setWords, saveRule, deleteRule, switchRule, orderRules, switchBase, setNumber, hitsMap, hitsFor, tryIt, prof, allAlso, keepFound };
}
