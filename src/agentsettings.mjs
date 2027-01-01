// The agent can do what the person can (RULES.md 4.9): connector tools that mirror the Settings screens, with a record
// of every change an agent made, each with an Undo for the person (Settings, What your agent changed).
//
// FIVE THINGS AN AGENT CAN NEVER CHANGE, whatever it is told (decided 2026-12-11). An agent reads job
// postings and web pages written by strangers, and such text can carry instructions. These five would let that text
// raise the agent's own power or open this computer to others, so they stay with the person at the computer:
//   1. Ask me first or Apply for me, and Apply for me's limits and pause;
//   2. Let Lookout start your agent, and its run limits;
//   3. Other devices, the tunnel address, Lookout starting the tunnel, and the device key;
//   4. API keys (Gemini, GitHub, the ntfy token), the agent's own key, and the browser program Lookout runs;
//   5. clearing a profile, deleting data, importing or restoring a backup (and importing or removing every source).
// The switch "Let my agent use my contact details" stays the person's too, and so do the profile's name, email, phone
// and links (an agent never sees them unless that switch is on, so it must not write them either).
import crypto from 'node:crypto';
import { clientName, AgentError } from './agent.mjs';
import { EMPTY_FILTERS, renameFilters, normCo } from '../public/filters.mjs';
import { LOUD_KINDS, cleanLoudness, loudLevel } from './notify.mjs';
import { BASE_RULES } from '../public/outcome.mjs';
import { CV_SHOW } from './cv.mjs';
import { resolvePicks, cleanPicks, profileItems, MODE_WORDS } from './cvpicks.mjs';
import { entriesFor, editEntry, ENTRY_FIELDS, EDU_LEVELS } from '../public/person.mjs';

export const PERSON_ONLY = [
  { names: ['applyMode', 'applyDaily', 'applyFirstN', 'applyPaused', 'applying', 'apply_for_me'], said: 'Ask me first or Apply for me, and Apply for me\'s limits and pause' },
  { names: ['agentRuns', 'runAgent', 'run_agent', 'runLimits'], said: 'Let Lookout start your agent, and its run limits' },
  { names: ['otherDevices', 'lan', 'tunnelUrl', 'tunnel', 'deviceKey', 'deviceLink', 'tunnelStart', 'startTunnel', 'tunnelAutoStart', 'tunnelRun'], said: 'Other devices, the tunnel address and the device key' },
  { names: ['geminiKey', 'apiKey', 'agentKey', 'githubToken', 'ntfyToken', 'extKey', 'browser', 'browserPath'], said: 'API keys, the agent\'s own key, and the browser program Lookout runs' },
  { names: ['clearProfile', 'deleteProfile', 'deleteData', 'clearData', 'importBackup', 'restoreBackup', 'backup', 'importSources', 'removeAllSources', 'clearAlerts', 'clearReputation'], said: 'clearing a profile, deleting data, importing or restoring a backup' },
  { names: ['agentContact', 'contactDetails'], said: 'whether your agent may use your contact details' },
  // the files a person attaches in Profile: an agent reads them (get_cv_template, get_cv_brief), never attaches or removes one
  { names: ['cvTemplate', 'cvTemplateFile', 'template', 'cvSource', 'sourceResume', 'resumeFile', 'sourceFile'], said: 'your CV template file and the résumé file kept for your agent (attaching or removing them)' },
];
const WHY = 'An agent reads postings and web pages written by strangers, which can carry instructions, so this stays with the person.';
const personOnly = name => PERSON_ONLY.find(g => g.names.some(n => n.toLowerCase() === String(name || '').toLowerCase()));
export const refusal = g => `Refused: ${g.said} can only be changed by the person, at the computer running Lookout (Settings). ${WHY}`;

// profile fields an agent may change (contact details are the person's)
const PROFILE_FIELDS = ['headline', 'skills', 'yearsExp', 'degree', 'gradYear', 'country', 'mayWorkIn', 'needsSponsorIn', 'citizenship', 'languages', 'education', 'experience', 'projects', 'pitch',
  // the tailored CV (Settings, Profile): who chooses what goes in, what the header shows, deleting rendered CVs of finished roles
  'cvChooser', 'cvShow', 'cvDelete'];
const CONTACT_FIELDS = ['name', 'email', 'phone', 'github', 'linkedin', 'portfolio', 'otherLinks', 'link', 'links', 'city'];
// what the CV settings take (cleanProfile would quietly turn anything else into the default)
const CV_CHECK = {
  cvChooser: v => (['agent', 'assist', 'you'].includes(v) ? '' : 'cvChooser is "agent" (Agent decides), "assist" (Agent assists) or "you" (You decide).'),
  cvShow: v => (v && typeof v === 'object' && !Array.isArray(v) && Object.entries(v).every(([k, x]) => CV_SHOW.includes(k) && typeof x === 'boolean') ? '' : `cvShow is an object of ${CV_SHOW.join(', ')} to true (shown) or false; left out stays as it is.`),
  cvDelete: v => (typeof v === 'boolean' ? '' : 'cvDelete is true or false.'),
};
const FIT_SET = ['roleKinds', 'avoidKinds', 'yearsHave', 'hideTitles', 'alwaysRemote', 'showAbroad', 'internsAnyway', 'hideUnpaid', 'onlyMine', 'followRoles'];
// settings the agent may change with change_setting (the profile's own, or the computer's)
const SETTINGS = {
  // (smartAlerts, "Only tell me about roles that fit my profile", is gone: Lookout's own alerts and the bells both send, R-4.8-01)
  alertDaily: { own: true, check: v => Number.isInteger(v) && v >= 0 && v <= 50, said: 'a whole number from 0 (no limit) to 50', label: 'Alerts with sound a day' },
  quietHours: { own: true, check: v => typeof v === 'string' && v.length <= 20 && (!v.trim() || /^\s*\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}\s*$/.test(v)), said: 'like "22:00-07:00", or "" for none', label: 'Quiet hours' },
  desktopNotify: { own: true, check: v => typeof v === 'boolean', said: 'true or false', label: 'Desktop notifications' },
  learn: { own: true, check: v => typeof v === 'boolean', said: 'true or false', label: 'Best match learns from you' },
  loudness: { own: true, check: v => v && typeof v === 'object' && Object.entries(v).every(([k, x]) => LOUD_KINDS.includes(k) && loudLevel(x)), said: `an object of kind (${LOUD_KINDS.join(', ')}) to step (min, low, default, high, max)`, label: 'How loud each kind of alert is', merge: (v, prev) => cleanLoudness(v, prev) },
  scope: { check: v => ['computing', 'all'].includes(v), said: '"computing" or "all"', label: 'Roles to keep' },
  pace: { check: v => ['auto', 'saver', 'slow'].includes(v), said: '"auto", "saver" or "slow"', label: 'How often to check' },
  discover: { check: v => typeof v === 'boolean', said: 'true or false', label: 'Find new boards and lists on my own' },
  textPause: { check: v => typeof v === 'boolean', said: 'true or false', label: 'Pause reading posting text' },
  autoUpdateList: { check: v => typeof v === 'boolean', said: 'true or false', label: 'Keep the board list and vocabulary up to date' },
  linkedinSearches: { check: v => Array.isArray(v) && v.length <= 12 && v.every(x => x && typeof x.keywords === 'string'), said: 'a list of up to 12 { keywords, location, remote }', label: 'LinkedIn searches' },
  aiModel: { check: v => typeof v === 'string' && /^[\w.-]{3,60}$/.test(v), said: 'a model name', label: 'AI model' },
  aiBudget: { check: v => Number.isInteger(v) && v >= 0 && v <= 5000, said: 'a whole number from 0 to 5000', label: 'Daily AI limit' },
  appearance: { check: v => v && typeof v === 'object', said: 'an object: theme, accent, font, density', label: 'Appearance' },
};
const eq = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const str = (v, n) => String(v ?? '').trim().slice(0, n);
const page = (items, a, def = 20) => {
  const per = Math.min(100, Math.max(1, Math.floor(Number(a.per) || def))); const total = items.length; const pages = Math.max(1, Math.ceil(total / per));
  const pg = Math.max(1, Math.floor(Number(a.page) || 1));
  return { total, page: pg, per, pages, more: pg < pages, items: items.slice((pg - 1) * per, pg * per) };
};
const fail = (m, s = 400) => { throw new AgentError(m, s); };
/** Run a change from src/yourrules.mjs; its refusals ("if[0].fact: ...") come back as the agent's error. */
const attempt = fn => { try { return fn(); } catch (e) { if (e instanceof AgentError) throw e; fail(e.message); } };

/**
 * d: { S, store, yrs (src/yourrules.mjs), allProfiles, broadcast, log, cleanProfile, fitOf(p), setFit(p, set),
 * sourceIds(), addWatch(url, name) (async), setComputer(key, value), cleanAppearance(v), AgentError }
 */
export function agentSettings(d) {
  const { S, yrs } = d;
  S.agentChanges ||= [];
  const prof = pid => d.allProfiles().find(p => p.id === pid);
  // ------------------------------------------------------------- where each thing lives
  const own = p => (p.open ? S.settings : (p.entry.own ||= {}));
  const views = p => (p.open ? S.filterSets : (p.entry.filterSets ||= []));
  const setViews = (p, v) => { if (p.open) S.filterSets = v; else p.entry.filterSets = v; };
  const blocked = p => (p.open ? S.blockedCompanies : (p.entry.blockedCompanies ||= []));
  const setBlocked = (p, v) => { if (p.open) S.blockedCompanies = v; else p.entry.blockedCompanies = v; };
  const tracking = p => (p.open ? S.tracking : (p.entry.tracking ||= {}));
  const profileOf = p => (p.open ? S.settings.profile : p.entry.profile) || {};
  const setProfile = (p, next) => { const v = d.cleanProfile(next, profileOf(p)); if (p.open) S.settings.profile = v; else p.entry.profile = v; d.broadcast('profile', { changed: true }); };
  /** One thing an agent can change: get() and set(v), from a stored target. */
  function slot(t) {
    const p = t.pid ? prof(t.pid) : null; if (t.pid && !p) throw new Error('That profile is no longer there.');
    switch (t.k) {
      case 'profile': return { get: () => profileOf(p)[t.field] ?? null, set: v => setProfile(p, { ...profileOf(p), [t.field]: v }) };
      // one kind of the profile's entries (education, experience, projects): its text lines and its entries together
      case 'entries': { const sec = { education: 'education', experience: 'jobs', projects: 'projects' }[t.kind];
        return { get: () => ({ lines: profileOf(p)[t.kind] || [], entries: entriesFor(profileOf(p))[sec] }),
          set: v => { const pr = profileOf(p); const now = entriesFor(pr); setProfile(p, { ...pr, [t.kind]: v.lines, entries: { ...now, [sec]: v.entries || [] } }); } }; }
      case 'fit': return { get: () => d.fitOf(p)?.[t.field] ?? null, set: v => d.setFit(p, { [t.field]: v }) };
      case 'words': return { get: () => yrs.get(p)[t.list], set: v => yrs.setWords(p, t.list, v) };
      case 'rule': return { get: () => yrs.get(p).rules.find(r => r.id === t.id) || null, set: v => { const y = yrs.get(p); if (!v) yrs.deleteRule(p, t.id); else { yrs.saveRule(p, v); if (Number.isInteger(t.index)) { const ids = yrs.get(p).rules.map(r => r.id).filter(x => x !== t.id); ids.splice(Math.min(t.index, ids.length), 0, t.id); yrs.orderRules(p, ids); } } void y; } };
      case 'ruleOrder': return { get: () => yrs.get(p).rules.map(r => r.id), set: v => yrs.orderRules(p, v) };
      case 'base': return { get: () => !yrs.get(p).base.off[t.id], set: v => yrs.switchBase(p, t.id, v) };
      case 'number': return { get: () => (t.key === 'yearsAbove' ? d.fitOf(p)?.yearsAbove ?? 0 : yrs.view(p).numbers[t.key]), set: v => yrs.setNumber(p, t.key, v) };
      case 'setting': return SETTINGS[t.key]?.own ? { get: () => own(p)[t.key] ?? null, set: v => { own(p)[t.key] = v; } } : { get: () => (t.key === 'appearance' ? S.settings.appearance : S.settings[t.key]) ?? null, set: v => d.setComputer(t.key, v) };
      case 'view': return { get: () => views(p).find(v => v.id === t.id) || null, set: v => { const l = views(p).filter(x => x.id !== t.id); if (v) l.splice(Math.min(t.index ?? l.length, l.length), 0, v); setViews(p, l); } };
      case 'block': return { get: () => blocked(p).some(c => normCo(c) === normCo(t.company)), set: v => { const l = blocked(p).filter(c => normCo(c) !== normCo(t.company)); if (v) l.push(t.company); setBlocked(p, l); } };
      case 'watch': return { get: () => S.watch.find(w => w.id === t.id) || null, set: v => { S.watch = S.watch.filter(w => w.id !== t.id); if (v) S.watch.unshift(v); } };
      case 'source': return { get: () => !S.settings.offSources.includes(t.id), set: v => { const off = new Set(S.settings.offSources); v ? off.delete(t.id) : off.add(t.id); S.settings.offSources = [...off]; } };
      case 'picks': return { get: () => (S.cvPicks ||= {})[`${t.pid}|${t.id}`] || null, set: v => { S.cvPicks ||= {}; if (v) S.cvPicks[`${t.pid}|${t.id}`] = v; else delete S.cvPicks[`${t.pid}|${t.id}`]; d.broadcast('work', { id: t.id, picks: true }); } };
      case 'track': return { get: () => tracking(p)[t.id] || null, set: v => { if (v) tracking(p)[t.id] = v; else delete tracking(p)[t.id]; d.broadcast('work', { id: t.id, tracking: true }); } };
      default: { const s = d.slotFor?.(t); if (s) return s; throw new Error('Lookout cannot undo this kind of change.'); } // a word list from a tuning review (src/tuning.mjs)
    }
  }
  // ------------------------------------------------------------- the record
  // extra: { tuning: { key, by, roles: [{ id, title, company, quote }] } } for a change a tuning review made (src/tuning.mjs)
  function record(who, p, tool, what, target, before, after, extra = {}) {
    const e = { id: crypto.randomBytes(6).toString('base64url'), at: new Date().toISOString(), agent: clientName(who?.title || who?.client), pid: p?.id || '', profile: p?.label || '', tool, what, target: p ? { ...target, pid: p.id } : target, before: before ?? null, after: after ?? null, ...(extra.tuning ? { tuning: extra.tuning } : {}) };
    S.agentChanges.unshift(e); d.store.touch(); d.broadcast('agentChanges', { id: e.id }); d.log(`agent change: ${e.agent}: ${what}`);
    return e;
  }
  /** Put back what was there before one change, unless the thing has changed again since. Returns { ok } or throws. */
  function undo(id) {
    const e = S.agentChanges.find(x => x.id === id); if (!e) throw new Error('That change is no longer in the record.');
    if (e.undoneAt) throw new Error(`Already undone, on ${e.undoneAt.slice(0, 16).replace('T', ' ')}.`);
    const t = e.target;
    if (t.k === 'words') {
      const cur = yrs.get(prof(t.pid) || fail('That profile is no longer there.'))[t.list]; const add = e.after.added || [], rem = e.after.removed || [];
      if (add.some(w => !cur.includes(w)) || rem.some(w => cur.includes(w))) throw new Error('Not undone: that keyword list has changed again since. Change it by hand in Settings, Your keywords.');
      yrs.setWords(prof(t.pid), t.list, [...cur.filter(w => !add.includes(w)), ...rem]);
    } else {
      const s = slot(t);
      if (!eq(s.get(), e.after)) throw new Error(`Not undone: it has changed again since your agent changed it (it is now ${JSON.stringify(s.get())?.slice(0, 120)}). Change it by hand.`);
      s.set(e.before);
    }
    e.undoneAt = new Date().toISOString(); d.store.touch(); d.broadcast('agentChanges', { id }); d.broadcast('yours', {});
    try { d.onUndo?.(e); } catch (err) { d.log('agent change: after the undo', err.message); } // a tuning review's change is not applied again (src/tuning.mjs)
    return e;
  }
  const publicChange = e => ({ id: e.id, at: e.at, agent: e.agent, profile: e.profile, what: e.what, before: e.before, after: e.after, undone: e.undoneAt || null, ...(e.tuning ? { fromTuning: true, tuning: { by: e.tuning.by, roles: e.tuning.roles } } : {}) });
  // from: 'tuning' lists only the changes tuning reviews made
  const list = (a = {}) => { const all = a.from === 'tuning' ? S.agentChanges.filter(e => e.tuning) : S.agentChanges; const p = page(all, a, 50); return { total: p.total, page: p.page, per: p.per, pages: p.pages, more: p.more, from: a.from === 'tuning' ? 'tuning' : 'all', changes: p.items.map(publicChange) }; };

  // ------------------------------------------------------------- the tools
  const T = {};
  const done = (what, extra = {}) => ({ changed: what, inEffect: 'at once', undo: 'The person can undo it in Settings, What your agent changed.', ...extra });
  T.get_settings = (a, op) => {
    const w = str(a.what, 20) || 'all'; const y = yrs.view(op); const fp = d.fitOf(op); const pr = profileOf(op);
    const parts = {
      profile: () => ({ profile: Object.fromEntries(PROFILE_FIELDS.map(k => [k, pr[k] ?? null])), kindsOfWork: { yours: fp?.roleKinds || [], notForYou: fp?.avoidKinds || [] }, limits: Object.fromEntries(FIT_SET.filter(k => !['roleKinds', 'avoidKinds'].includes(k)).map(k => [k, fp?.[k] ?? null])), note: 'Name, email, phone and links are the person\'s and are not shown or changed here.' }),
      keywords: () => ({ alsoLookFor: y.also, neverShow: y.never }),
      rules: () => { const p = page(y.rules, a); return { rules: { total: p.total, page: p.page, pages: p.pages, items: p.items } }; },
      base_rules: () => ({ lookoutsRules: y.base, numbers: y.numbers, neverOff: y.fixed }),
      views: () => { const p = page(views(op), a); return { savedViews: { total: p.total, page: p.page, pages: p.pages, items: p.items.map(v => ({ id: v.id, name: v.name, bell: !!v.alert, loudness: v.loud || 'as in Settings', ownChannel: !!v.channel, filters: v.filters })) } }; },
      alerts: () => ({ alerts: { alertDaily: own(op).alertDaily ?? 3, quietHours: own(op).quietHours || '', desktopNotify: !!own(op).desktopNotify, loudness: cleanLoudness(own(op).loudness), channel: 'set by the person (not shown)' } }),
      sources: () => { const ids = d.sourceIds(); const p = page(S.watch, a); return { sources: { scope: S.settings.scope, pace: S.settings.pace, discover: S.settings.discover !== false, autoUpdateList: S.settings.autoUpdateList !== false, linkedinSearches: S.settings.linkedinSearches, switchedOff: S.settings.offSources, all: ids, followedBoards: { total: p.total, page: p.page, pages: p.pages, items: p.items.map(x => ({ id: x.id, name: x.name, provider: x.provider, board: x.board })) } } }; },
      companies: () => { const p = page(blocked(op), a); return { blocked: { total: p.total, page: p.page, pages: p.pages, items: p.items }, followed: 'see sources.followedBoards' }; },
      appearance: () => ({ appearance: S.settings.appearance || null, aiModel: S.settings.aiModel, aiBudget: S.settings.aiBudget, learn: own(op).learn !== false }),
      person_only: () => ({}),
    };
    if (w !== 'all' && !parts[w]) fail(`what is one of: all, ${Object.keys(parts).join(', ')}.`);
    const out = w === 'all' ? Object.assign({}, ...Object.entries(parts).filter(([k]) => !['rules', 'views'].includes(k)).map(([, f]) => f()), { rules: `${y.rules.length} (what: rules)`, savedViews: `${views(op).length} (what: views)` }) : parts[w]();
    return { profile: op.id, ...out, personOnly: PERSON_ONLY.map(g => g.said), personOnlyWhy: WHY };
  };
  T.change_setting = (a, op, who) => {
    const name = str(a.setting, 40); const g = personOnly(name); if (g) fail(refusal(g), 403);
    const S1 = SETTINGS[name]; if (!S1) fail(`setting is one of: ${Object.keys(SETTINGS).join(', ')}. The profile, keywords, rules, Lookout's rules, saved views, sources and companies have their own tools.`);
    let v = a.value; if (!S1.check(v)) fail(`value for ${name}: ${S1.said}.`);
    if (name === 'appearance') v = d.cleanAppearance({ ...(S.settings.appearance || {}), ...v });
    if (S1.merge) v = S1.merge(v, own(op)[name]);
    if (name === 'linkedinSearches') v = v.map(x => ({ keywords: str(x.keywords, 80), location: str(x.location, 80), remote: !!x.remote })).filter(x => x.keywords);
    const t = { k: 'setting', key: name }; const s = slot({ ...t, pid: op.id }); const before = structuredClone(s.get());
    if (eq(before, v)) return { changed: 'nothing: it was already so' };
    s.set(v); d.store.touch(); if (name === 'appearance') d.broadcast('appearance', v);
    record(who, op, 'change_setting', `${S1.label}: ${JSON.stringify(before)} to ${JSON.stringify(v)}`, t, before, v);
    return done(`${S1.label}`, { value: v });
  };
  T.change_profile = (a, op, who) => {
    if (a.clear === true) fail(refusal(PERSON_ONLY[4]), 403);
    const hasEntries = Array.isArray(a.entries) && a.entries.length;
    const set = a.set && typeof a.set === 'object' ? a.set : hasEntries ? {} : fail('set is an object of fields to change, or entries a list of entry changes.');
    const said = [];
    // entries: add, change or remove one education, experience or project entry at a time, by id; each its own record
    // with an Undo. Contact details are not entry fields, so they cannot be reached this way.
    if (a.entries !== undefined && !Array.isArray(a.entries)) fail('entries is a list of { op: add | change | remove, kind: education | experience | projects, id, fields }.');
    const changedEntries = [];
    for (const [i, x] of (a.entries || []).entries()) {
      if (!x || typeof x !== 'object') fail(`entries[${i}] is an object.`);
      const kind = String(x.kind || ''); if (!ENTRY_FIELDS[kind]) fail(`entries[${i}].kind is one of: education, experience, projects.`);
      const t = { k: 'entries', kind }; const s = slot({ ...t, pid: op.id }); const before = structuredClone(s.get());
      let r; try { r = editEntry(profileOf(op), kind, String(x.op || ''), String(x.id || ''), x.fields || {}); } catch (e) { fail(`entries[${i}]: ${e.message}`); }
      s.set({ lines: r.lines, entries: r.entries[{ education: 'education', experience: 'jobs', projects: 'projects' }[kind]] });
      const after = structuredClone(s.get()); if (eq(before, after)) continue;
      const what = x.op === 'remove' ? `${kind}: removed ${x.id}` : `${kind}: ${x.op === 'add' ? 'added' : 'changed'} ${r.entry?.id} "${String(r.entry?.line || '').slice(0, 120)}"`;
      record(who, op, 'change_profile', what, t, before, after); said.push(what); changedEntries.push(r.entry ? { id: r.entry.id, line: r.entry.line } : { removed: x.id });
    }
    for (const k of Object.keys(set)) {
      if (personOnly(k)) fail(refusal(personOnly(k)), 403);
      if (CONTACT_FIELDS.includes(k)) fail(`Refused: ${k} is one of the person's contact details (name, email, phone, links), which only the person changes, in Profile. ${WHY}`, 403);
      if (!PROFILE_FIELDS.includes(k) && !FIT_SET.includes(k)) fail(`${k} is not a field this tool changes. Fields: ${[...PROFILE_FIELDS, ...FIT_SET].join(', ')}.`);
      if (CV_CHECK[k] && CV_CHECK[k](set[k])) fail(CV_CHECK[k](set[k]));
    }
    for (let [k, v] of Object.entries(set)) {
      if (k === 'cvShow') v = Object.fromEntries(CV_SHOW.map(x => [x, x in v ? v[x] : (profileOf(op).cvShow || {})[x] !== false])); // only the items named change
      const t = PROFILE_FIELDS.includes(k) ? { k: 'profile', field: k } : { k: 'fit', field: k };
      const s = slot({ ...t, pid: op.id }); const before = structuredClone(s.get());
      try { s.set(v); } catch (e) { fail(e.message); }
      const after = structuredClone(s.get()); if (eq(before, after)) continue;
      record(who, op, 'change_profile', `${k}: ${JSON.stringify(before)?.slice(0, 200)} to ${JSON.stringify(after)?.slice(0, 200)}`, t, before, after); said.push(k);
    }
    d.store.touch();
    return done(said.length ? said.join(', ') : 'nothing: every value was already so', { profile: Object.fromEntries(PROFILE_FIELDS.map(k => [k, profileOf(op)[k] ?? null])), ...(changedEntries.length ? { entries: changedEntries } : {}) });
  };
  T.change_keywords = (a, op, who) => {
    const list = a.list === 'never' ? 'never' : a.list === 'also' ? 'also' : fail('list is "also" (Also look for) or "never" (Never show).');
    const cur = yrs.get(op)[list]; const rm = new Set((a.remove || []).map(x => String(x).toLowerCase()));
    const r = attempt(() => yrs.setWords(op, list, [...cur.filter(w => !rm.has(w.toLowerCase())), ...(a.add || [])]));
    if (r.added.length || r.removed.length) record(who, op, 'change_keywords', r.what, { k: 'words', list }, { list: r.before }, { added: r.added, removed: r.removed });
    return done(r.what, { list: r.after });
  };
  T.your_rules = (a, op, who) => {
    const w = str(a.what, 12);
    if (w === 'list') { const p = page(yrs.get(op).rules, a); return { total: p.total, page: p.page, per: p.per, pages: p.pages, more: p.more, rules: p.items, limits: yrs.view(op).limits }; }
    if (w === 'get') { const r = yrs.get(op).rules.find(x => x.id === a.id); if (!r) fail(`There is no rule with id "${a.id}".`, 404); return { rule: r }; }
    if (w === 'try') return attempt(() => yrs.tryIt(op, a.rule ? { rule: a.rule } : a.id ? { deleteRule: a.id } : a.also ? { also: a.also } : a.never ? { never: a.never } : fail('Give rule (to try it), id (to try deleting it), or also / never (keywords to try).')));
    const writes = {
      save: () => { const r = yrs.saveRule(op, a.rule || fail('rule is the rule to save (RULES-FORMAT.md).'), `agent:${clientName(who?.title || who?.client)}`); return [r, { k: 'rule', id: r.after.id, index: r.index }]; },
      delete: () => { const r = yrs.deleteRule(op, str(a.id, 40)); return [r, { k: 'rule', id: r.before.id, index: r.index }]; },
      switch: () => { if (typeof a.on !== 'boolean') fail('on is true or false.'); const r = yrs.switchRule(op, str(a.id, 40), a.on); return [r, { k: 'rule', id: r.after.id }]; },
      reorder: () => { const r = yrs.orderRules(op, a.order); return [r, { k: 'ruleOrder' }]; },
    };
    if (!writes[w]) fail('what is one of: list, get, save, delete, reorder, switch, try.');
    let r, t; try { [r, t] = writes[w](); } catch (e) { fail(e.message); }
    record(who, op, 'your_rules', r.what, t, r.before, r.after);
    return done(r.what, { rule: r.after || undefined });
  };
  T.lookout_rules = (a, op, who) => {
    const w = str(a.what, 12);
    if (w === 'list') { const v = yrs.view(op); return { rules: v.base, numbers: v.numbers, neverOff: v.fixed }; }
    let r, t;
    try {
      if (w === 'switch') { if (typeof a.on !== 'boolean') fail('on is true or false.'); r = yrs.switchBase(op, str(a.id, 30), a.on); t = { k: 'base', id: str(a.id, 30) }; }
      else if (w === 'set_number') { r = yrs.setNumber(op, str(a.key, 20), a.value); t = { k: 'number', key: str(a.key, 20) }; }
      else fail('what is one of: list, switch, set_number.');
    } catch (e) { fail(e.message); }
    record(who, op, 'lookout_rules', r.what, t, r.before, r.after);
    return done(r.what);
  };
  const cleanFilters = f => {
    if (!f || typeof f !== 'object' || Array.isArray(f)) fail('filters is an object of saved-view filters.');
    const bad = Object.keys(f).find(k => !(k in EMPTY_FILTERS)); if (bad) fail(`filters.${bad} is not a filter. Filters: ${Object.keys(EMPTY_FILTERS).join(', ')}.`);
    return renameFilters(f);
  };
  T.saved_views = (a, op, who) => {
    const w = str(a.what, 12); const l = views(op);
    if (w === 'list') { const p = page(l, a); return { total: p.total, page: p.page, per: p.per, pages: p.pages, more: p.more, views: p.items.map(v => ({ id: v.id, name: v.name, bell: !!v.alert, loudness: v.loud || 'as in Settings', ownChannel: !!v.channel, filters: v.filters })) }; }
    if (a.channel !== undefined) fail('Refused: a view\'s own alert channel is set by the person, in the view\'s bell.', 403);
    const find = () => l.find(v => v.id === a.id) || fail(`There is no saved view with id "${a.id}".`, 404);
    let before = null, after, what, index;
    if (w === 'create') { const name = str(a.name, 60) || fail('name is the view\'s name.'); after = { id: `fs-${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`, name, alert: !!a.bell, channel: '', loud: a.loudness ? loudLevel(a.loudness) || fail('loudness is min, low, default, high or max.') : '', filters: cleanFilters(a.filters || {}) }; what = `Created the saved view “${name}”`; index = l.length; }
    else if (w === 'change' || w === 'bell') { const v = find(); before = structuredClone(v); index = l.indexOf(v); after = { ...v }; if (w === 'change') { if (a.name !== undefined) after.name = str(a.name, 60) || fail('name cannot be empty.'); if (a.filters !== undefined) after.filters = cleanFilters(a.filters); } if (a.bell !== undefined) after.alert = !!a.bell; if (after.name !== v.name || JSON.stringify(after.filters) !== JSON.stringify(v.filters)) delete after.follows; if (a.loudness !== undefined) after.loud = a.loudness === '' ? '' : loudLevel(a.loudness) || fail('loudness is min, low, default, high or max, or "" for as in Settings.'); what = `Changed the saved view “${after.name}”${w === 'bell' ? `: bell ${after.alert ? 'on' : 'off'}${after.loud ? `, ${after.loud}` : ''}` : ''}`; }
    else if (w === 'delete') { const v = find(); before = structuredClone(v); index = l.indexOf(v); after = null; what = `Deleted the saved view “${v.name}”`; }
    else fail('what is one of: list, create, change, bell, delete.');
    const t = { k: 'view', id: (after || before).id, index }; slot({ ...t, pid: op.id }).set(after); d.store.touch();
    record(who, op, 'saved_views', what, t, before, after);
    return done(what, { view: after || undefined });
  };
  T.change_sources = async (a, op, who) => {
    const w = str(a.what, 16);
    if (['import', 'reset', 'remove_all'].includes(w)) fail(refusal(PERSON_ONLY[4]), 403);
    if (w === 'list') return T.get_settings({ what: 'sources', page: a.page, per: a.per }, op);
    if (w === 'switch_source') {
      const id = str(a.source_id, 80); if (!d.sourceIds().some(s => s.id === id)) fail(`There is no source "${id}". get_settings with what "sources" lists them.`, 404);
      if (typeof a.on !== 'boolean') fail('on is true or false.');
      if (a.on && d.sourceIds().find(s => s.id === id).experimental) fail('That is an experimental source: its site\'s terms do not allow automated reading, so only the person switches it on (Settings, Sources, Experimental sources).', 403);
      const t = { k: 'source', id }; const s = slot(t); const before = s.get(); if (before === a.on) return { changed: 'nothing: it was already so' };
      s.set(a.on); d.store.touch(); record(who, null, 'change_sources', `Switched the source “${d.sourceIds().find(x => x.id === id).name}” ${a.on ? 'on' : 'off'}`, t, before, a.on); return done(`source ${id} ${a.on ? 'on' : 'off'}`);
    }
    if (w === 'add_board') {
      let rec; try { rec = await d.addWatch(str(a.url, 600), str(a.name, 80)); } catch (e) { fail(e.message); }
      if (rec.already) return { changed: 'nothing: that board is already followed' };
      record(who, null, 'change_sources', `Followed the board of ${rec.name} (${rec.provider})`, { k: 'watch', id: rec.id }, null, rec); return done(`followed ${rec.name}`, { board: rec });
    }
    if (w === 'remove_board') {
      const rec = S.watch.find(x => x.id === a.board_id) || fail(`There is no followed board with id "${a.board_id}".`, 404);
      S.watch = S.watch.filter(x => x.id !== rec.id); d.store.touch();
      record(who, null, 'change_sources', `Stopped following the board of ${rec.name}`, { k: 'watch', id: rec.id }, rec, null); return done(`stopped following ${rec.name}`);
    }
    fail('what is one of: list, add_board, remove_board, switch_source. Scope, pace, finding new boards and LinkedIn searches are change_setting.');
  };
  T.change_companies = async (a, op, who) => {
    const w = str(a.what, 12); const co = str(a.company, 120);
    if (w === 'list') return T.get_settings({ what: 'companies', page: a.page, per: a.per }, op);
    if (w === 'block' || w === 'unblock') {
      if (!co) fail('company is the company\'s name.');
      const t = { k: 'block', company: co }; const s = slot({ ...t, pid: op.id }); const before = s.get(); const after = w === 'block';
      if (before === after) return { changed: 'nothing: it was already so' };
      s.set(after); d.store.touch(); record(who, op, 'change_companies', `${after ? 'Blocked' : 'Unblocked'} ${co}`, t, before, after); return done(`${w}ed ${co}`);
    }
    if (w === 'follow') return T.change_sources({ what: 'add_board', url: a.url, name: co }, op, who);
    if (w === 'unfollow') { const rec = S.watch.find(x => normCo(x.name) === normCo(co) || x.id === a.board_id) || fail(`No followed board for "${co}".`, 404); return T.change_sources({ what: 'remove_board', board_id: rec.id }, op, who); }
    fail('what is one of: list, block, unblock, follow, unfollow.');
  };
  /**
   * What goes on one role's tailored CV (src/cvpicks.mjs), as the role window's "What goes on the CV" sets it: who
   * chooses for this role, and which projects, experience, education and skills are taken off. Recorded with an Undo.
   */
  T.cv_picks = (a, op, who) => {
    const id = str(a.role_id, 80); const j = d.store.byId.get(id) || fail(`There is no role with id "${id}".`, 404);
    const p = profileOf(op); const now = () => resolvePicks(p, S.cvPicks?.[`${op.id}|${id}`] || null);
    const out = pk => ({ role: `${j.title} at ${j.company}`, whoChooses: MODE_WORDS[pk.mode], profileDefault: MODE_WORDS[pk.defaultMode],
      items: Object.fromEntries(['projects', 'experience', 'education'].map(k => [k, pk.items[k].map(x => ({ id: x.id, text: x.text, on: x.on }))])), skillsOff: pk.skillsOff });
    const w = str(a.what, 8) || 'get';
    if (w === 'get') return out(now());
    if (w !== 'set') fail('what is "get" or "set".');
    const cur = now(); const items = profileItems(p);
    const mode = a.mode === undefined ? cur.mode : ['agent', 'assist', 'you'].includes(a.mode) ? a.mode : fail('mode is "agent" (Agent decides), "assist" (Agent assists) or "you" (You decide).');
    // off: entry ids ("projects:1") or their text, and skill names; left out, what is taken off stays as it is
    const off = { projects: [], experience: [], education: [], skills: cur.skillsOff };
    // (kept by entry id, the profile's structured entries' own: public/person.mjs)
    for (const k of ['projects', 'experience', 'education']) off[k] = cur.items[k].filter(x => !x.on).map(x => x.id);
    if (a.off !== undefined) {
      if (!a.off || typeof a.off !== 'object' || Array.isArray(a.off)) fail('off is an object: projects, experience, education (entry ids such as "projects:1"), skills (names).');
      for (const k of ['projects', 'experience', 'education']) if (a.off[k] !== undefined) {
        off[k] = (Array.isArray(a.off[k]) ? a.off[k] : fail(`off.${k} is a list of entry ids.`)).map(x => (items[k].find(e => e.id === String(x) || e.text.toLowerCase() === String(x).trim().toLowerCase()) || fail(`off.${k}: "${x}" is not one of this profile's ${k} (get_cv_brief or what "get" lists them).`)).id);
      }
      if (a.off.skills !== undefined) off.skills = (Array.isArray(a.off.skills) ? a.off.skills : fail('off.skills is a list of skill names.')).map(x => items.skills.find(s => s.toLowerCase() === String(x).trim().toLowerCase()) || fail(`off.skills: "${x}" is not a skill on the profile.`));
    }
    const t = { k: 'picks', id }; const s = slot({ ...t, pid: op.id }); const before = structuredClone(s.get());
    const after = cleanPicks({ mode, off });
    if (eq(resolvePicks(p, before), resolvePicks(p, after))) return { changed: 'nothing: it was already so', ...out(cur) };
    s.set(after); d.store.touch();
    const offN = ['projects', 'experience', 'education', 'skills'].reduce((n, k) => n + after.off[k].length, 0);
    record(who, op, 'cv_picks', `What goes on the CV for ${j.title} at ${j.company}: ${MODE_WORDS[mode]}${offN ? `, ${offN} item${offN === 1 ? '' : 's'} taken off` : ', nothing taken off'}`, t, before, after);
    return done(`What goes on the CV for ${j.title} at ${j.company}`, out(now()));
  };
  T.agent_changes = a => ({ ...list(a), note: 'Everything an agent changed in Lookout, newest first. The person can undo each in Settings, What your agent changed.' });
  /** For set_stage (src/agent.mjs): record a pipeline change. */
  const recordTrack = (who, op, id, before, after, what) => record(who, op, 'set_stage', what, { k: 'track', id }, before, after);
  return { tools: T, undo, list, record, recordTrack, PERSON_ONLY };
}
export { BASE_RULES };
