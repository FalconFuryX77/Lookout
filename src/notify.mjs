// Phone push via ntfy (ntfy.sh or self-hosted). One push per job, or a digest when a scan
// produces a burst, so the phone doesn't get 40 buzzes after adding a new source.
// Every saved view can send to the default channel (Settings) or to a channel of its own,
// so different views can go to different people.
// How loud a push is, is the person's choice (Settings → Phone alerts → How loud), per kind of role, and a saved view may
// choose its own. Lookout only sets ntfy's priority, on ntfy's own five-step scale: min 1, low 2, default 3, high 4,
// max 5. The full scale in ntfy's own terms since 2026-12-11 (before, there were three steps and
// priority 5 was never sent). The tone, and sound or vibration, are set on the phone, per priority (ntfy's
// notification channels on Android).

// no prototype, so LOUD_LEVELS[anything sent in a request] is a level or undefined (never "constructor" and the like)
export const LOUD_LEVELS = Object.freeze(Object.assign(Object.create(null), { min: 1, low: 2, default: 3, high: 4, max: 5 }));
// the three steps there were before 2026-12-11, and where each went: Silent sent 2, Short buzz 3, Long buzz 4
const OLD_LEVELS = Object.freeze(Object.assign(Object.create(null), { silent: 'low', short: 'default', long: 'high' }));
/** A level as it is stored now: an old name becomes its step on the scale; anything else is returned as it is. */
export const upgradeLoud = v => (typeof v === 'string' && OLD_LEVELS[v]) || v;
/** A level name if `v` is one (an old name counts as its new step), else ''. */
export const loudLevel = v => (LOUD_LEVELS[upgradeLoud(v)] ? upgradeLoud(v) : '');
// fit: roles that clearly fit the person by Lookout's rules (R-4.8-08; stored as 'apply' before, moved over unchanged);
// funded: just-funded companies; intern: internships; other: roles from saved views that are not clear fits; digest:
// the one push for several roles at once
export const LOUD_KINDS = ['fit', 'funded', 'intern', 'other', 'digest'];
export const DEFAULT_LOUDNESS = Object.freeze(Object.fromEntries(LOUD_KINDS.map(k => [k, 'default'])));
const kindVal = (o, k) => loudLevel(o?.[k]) || (k === 'fit' ? loudLevel(o?.apply) : '');
/** A loudness setting with every kind set to a known level: from `v`, else from `prev`, else Default. Old names move over ('apply' is 'fit'). */
export const cleanLoudness = (v, prev) => Object.fromEntries(LOUD_KINDS.map(k => [k, kindVal(v, k) || kindVal(prev, k) || 'default']));
/** The kinds a role is of, for one profile. fits: it fits that profile by the rules. */
export function kindsOf(job, fits) {
  const k = []; if (fits) k.push('fit'); if (job.funded) k.push('funded'); if (job.level === 'Intern') k.push('intern');
  return k.length ? k : ['other'];
}
/** The ntfy priority one reason to send asks for: the view's own loudness, else the loudest of the role's kinds. */
export function priorityFor(job, set = {}, own = {}) {
  if (loudLevel(set.loud)) return LOUD_LEVELS[loudLevel(set.loud)];
  const L = cleanLoudness(own.loudness); return Math.max(...kindsOf(job, set.fit).map(k => LOUD_LEVELS[L[k]]));
}
const digestPriority = (set = {}, own = {}) => LOUD_LEVELS[loudLevel(set.loud)] || LOUD_LEVELS[cleanLoudness(own.loudness).digest];

/**
 * Quiet hours as typed ("22:00-07:00", "23-7"): { a, b } in minutes after midnight, null when none are set, or false
 * when the text cannot be read (then there are none, and Settings says so: R-4.8-07).
 */
export function parseQuiet(spec) {
  const s = String(spec || '').trim(); if (!s) return null;
  const m = s.match(/^(\d{1,2})(?::?(\d{2}))?\s*[-–]\s*(\d{1,2})(?::?(\d{2}))?$/);
  if (!m) return false;
  const a = Number(m[1]) * 60 + Number(m[2] || 0), b = Number(m[3]) * 60 + Number(m[4] || 0);
  if (a > 24 * 60 || b > 24 * 60 || Number(m[2] || 0) > 59 || Number(m[4] || 0) > 59 || a === b) return false;
  return { a, b };
}
/** Is this moment inside the quiet hours (the computer's own clock)? */
export function inQuietHours(spec, at = Date.now()) {
  const q = parseQuiet(spec); if (!q) return false;
  const d = new Date(at); const cur = d.getHours() * 60 + d.getMinutes();
  return q.a <= q.b ? cur >= q.a && cur < q.b : cur >= q.a || cur < q.b;
}
/** When the quiet hours that hold `at` end (a time), or null when `at` is not in quiet hours. */
export function quietEnd(spec, at = Date.now()) {
  if (!inQuietHours(spec, at)) return null;
  const q = parseQuiet(spec); const d = new Date(at); const e = new Date(d); e.setHours(Math.floor(q.b / 60) % 24, q.b % 60, 0, 0);
  if (e.getTime() <= at) e.setDate(e.getDate() + 1);
  return e.getTime();
}

const TOPIC = /^[A-Za-z0-9_-]{1,64}$/;
/**
 * Where a push goes. `channel` is empty (the default from Settings), a bare topic name on the
 * default server, or a full address like https://ntfy.sh/my-friend-topic.
 * Returns null when there is nowhere to send; throws on a malformed address.
 */
export function resolveChannel(settings, channel = '') {
  const defServer = String(settings.ntfyServer || 'https://ntfy.sh').trim().replace(/\/+$/, '');
  const c = String(channel || '').trim();
  let server = defServer, topic = String(settings.ntfyTopic || '').trim(), custom = false;
  if (c) {
    custom = true;
    if (/^https?:\/\//i.test(c) || /^[a-z0-9.-]+\.[a-z]{2,}\//i.test(c)) {
      let u; try { u = new URL(/^https?:/i.test(c) ? c : `https://${c}`); } catch { throw new Error('That channel address is not a valid link'); }
      const parts = u.pathname.split('/').filter(Boolean);
      if (parts.length !== 1) throw new Error('A channel address looks like https://ntfy.sh/topic-name');
      server = u.origin; topic = parts[0];
    } else topic = c;
  }
  if (!topic) return null;
  if (!TOPIC.test(topic)) throw new Error('ntfy topic may only use letters, numbers, - and _');
  // the access token belongs to the default server; never send it anywhere else
  return { server, topic, custom, token: server === defServer ? settings.ntfyToken || '' : '', label: server === defServer ? topic : `${server.replace(/^https?:\/\//, '')}/${topic}` };
}

async function push(dest, { title, body, click, tags = 'briefcase', priority = LOUD_LEVELS.default, actions = [] }) {
  const headers = { 'Content-Type': 'application/json' };
  if (dest.token) headers.Authorization = `Bearer ${dest.token}`;
  // one of the five steps (1 to 5), else Default; ntfy shows at most three buttons
  const payload = { topic: dest.topic, title, message: body, tags: tags.split(','), priority: Object.values(LOUD_LEVELS).includes(priority) ? priority : LOUD_LEVELS.default, actions: actions.slice(0, 3) };
  if (click) payload.click = click;
  // allowPrivate: the ntfy server is one you chose yourself, and may be your own on this computer or network
  const r = await fetch(dest.server, { method: 'POST', headers, body: JSON.stringify(payload), signal: AbortSignal.timeout(10000), allowPrivate: true });
  if (!r.ok) throw new Error(`ntfy ${r.status} ${await r.text().catch(() => '')}`.trim());
  return { ok: true };
}

// phoneUrl: the person's own tunnel address when one is set in Settings → Other devices (https://abc.example, works
// anywhere), else this Lookout's address on the network (http://192.168.1.20:8787) while Other devices is on, else ''. It never carries the device key: pushes pass through an ntfy server others may read. A phone that opened
// the device link once is remembered by its cookie; any other phone gets Lookout's "open it with its link" page.
// ---------------------------------------------------------------- what a push says (R-4.8-09)
const uniq = a => [...new Set(a.filter(Boolean))];
const MAX_PLACES = 3;
/** "Bengaluru, Pune, and 1 more place" (R-4.8-03). */
export function placesLine(places = []) {
  const p = uniq(places); if (!p.length) return '';
  if (p.length <= MAX_PLACES) return p.length === 1 ? p[0] : `${p.slice(0, -1).join(', ')} and ${p[p.length - 1]}`;
  const more = p.length - MAX_PLACES; return `${p.slice(0, MAX_PLACES).join(', ')}, and ${more} more place${more === 1 ? '' : 's'}`;
}
/** "Posted 12 min ago" only for a time exact to the minute (R-4.1-18); '' otherwise. */
export function postedLine(u, now = Date.now()) {
  if (u.precision !== 'minute' || !u.postedAt) return '';
  const mins = Math.max(0, Math.round((now - Date.parse(u.postedAt)) / 6e4));
  return mins < 1 ? 'Posted just now' : mins < 90 ? `Posted ${mins} min ago` : `Posted ${Math.round(mins / 60)} h ago`;
}
/** The words of a single push for one unit: { title, body, click, actions }. */
export function unitMessage(u, { custom = false, phoneUrl = '', held = false, now = Date.now() } = {}) {
  const where = [placesLine(u.places), u.workMode && u.workMode !== 'Not stated' ? u.workMode : '', postedLine(u, now), u.salary].filter(Boolean).join(' · ');
  const views = uniq(u.views || []);
  const body = [
    held === 'quiet' || held === true ? 'Held while you were away.' : held === 'limit' ? 'Held for the roundup: the day’s alerts had all been sent.' : '',
    u.why ? `Why: ${u.why}` : '',
    where ? `Where: ${where}` : '',
    u.skills || '',
    u.check ? `Check: ${u.check}` : '',
    views.length ? `From: your view${views.length > 1 ? 's' : ''} ${views.map(v => `“${v}”`).join(', ')}` : '',
  ].filter(Boolean).join('\n');
  const actions = [{ action: 'view', label: 'Open listing', url: u.url }];
  if (u.email) actions.push({ action: 'view', label: 'Email', url: `mailto:${u.email}` });
  // only on the profile's own channel: a friend's phone cannot open this computer's Lookout
  if (phoneUrl && !custom) actions.push({ action: 'view', label: 'Open in Lookout', url: `${phoneUrl}/#job:${encodeURIComponent(u.jobId)}` });
  return { title: `${u.company}: ${u.title}`.slice(0, 100), body, click: u.url, actions: actions.slice(0, 3) };
}
const DIGEST_LINES = 6;
/** The words of one push for several units, grouped by company (a digest, or a roundup of held ones). */
export function digestMessage(units, { custom = false, phoneUrl = '', roundup = false } = {}) {
  const byCo = new Map(); for (const u of units) { const k = u.coKey || u.company; if (!byCo.has(k)) byCo.set(k, []); byCo.get(k).push(u); }
  const groups = [...byCo.values()]; const shown = groups.slice(0, DIGEST_LINES);
  const lines = shown.map(g => `${g[0].company}: ${uniq(g.map(u => u.title)).join(', ')}${uniq(g.flatMap(u => u.places || [])).length ? ` (${placesLine(g.flatMap(u => u.places || []))})` : ''}${custom ? g.map(u => `\n  ${u.url}`).join('') : ''}`);
  const left = groups.slice(DIGEST_LINES).reduce((n, g) => n + g.length, 0);
  // never a silent cut: what is not listed is counted (R-4.8-09)
  if (left) lines.push(`and ${left} more ${left === 1 ? 'role' : 'roles'} in Lookout`);
  const allFit = units.every(u => u.fit);
  const what = `${units.length} new roles ${allFit ? 'that fit you' : 'from your alerts'}`;
  const actions = phoneUrl && !custom ? [{ action: 'view', label: 'Open in Lookout', url: phoneUrl }] : [{ action: 'view', label: 'Open first listing', url: units[0].url }];
  // a tap opens Lookout on the phone when it can reach it; a friend's channel opens the first listing; otherwise nothing
  return { title: roundup ? `Roundup: ${what}` : what.replace(/^./, c => c.toUpperCase()), body: lines.join('\n'), click: custom ? units[0].url : phoneUrl || undefined, actions };
}
/** Send one unit alone, or several as one digest or roundup, to a channel. Returns the priority sent. */
export async function sendUnits(dest, units, { phoneUrl = '', roundup = false, held = false, priority } = {}) {
  const custom = dest.custom;
  if (units.length === 1) { // a single held role says so instead of being a roundup of one (R-4.8-07)
    const m = unitMessage(units[0], { custom, phoneUrl, held: held || (roundup ? units[0].heldFor || true : '') });
    const p = priority || units[0].prio || LOUD_LEVELS.default;
    await push(dest, { ...m, click: m.click, tags: 'briefcase', priority: p });
    return p;
  }
  const m = digestMessage(units, { custom, phoneUrl, roundup });
  const p = priority || Math.max(...units.map(u => u.digestPrio || LOUD_LEVELS.default));
  await push(dest, { ...m, tags: 'briefcase', priority: p });
  return p;
}

/**
 * Sort alerts by where they go, and fold them into units there (R-4.8-03). items: [{ job, sets: [{ name, channel, own,
 * loud, fit, why, skills, check, view }] }]. `own` is the alert settings of the profile a set belongs to (its server,
 * topic, token, quiet hours and daily limit); without it `settings`. Several sets sending one role to one channel make
 * one push at the loudest of what they ask for; roles of one unit (company key, title key, cohort) make one push that
 * lists their places. Returns { channels: [{ key, dest, own, units }], errors }. `unitOf(job)` gives the unit key.
 */
export function routeAlerts(settings, items, unitOf = j => j.id) {
  const chans = new Map(); const errors = [];
  for (const { job, sets } of items) {
    for (const s of sets) {
      const own = s.own || settings;
      let dest; try { dest = resolveChannel(own, s.channel); } catch (e) { errors.push(`${s.name}: ${e.message}`); continue; }
      if (!dest) continue;
      const ck = `${dest.server}/${dest.topic}`;
      if (!chans.has(ck)) chans.set(ck, { key: ck, dest, own, pid: s.pid || '', channel: s.channel || '', units: new Map() });
      const c = chans.get(ck); const uk = unitOf(job);
      if (!c.units.has(uk)) c.units.set(uk, { key: uk, jobId: job.id, jobIds: [], company: job.company, title: job.title, url: job.applyUrl || job.url, email: job.emails?.[0] || '', places: [], workMode: job.workMode || '', salary: job.salary || '', postedAt: job.postedAt || null, precision: job.precision || '', firstSeen: job.firstSeen || null, names: [], views: [], why: '', whys: [], skills: s.skills || '', check: s.check || '', fit: false, prio: 0, digestPrio: 0 });
      const u = c.units.get(uk);
      if (!u.jobIds.includes(job.id)) { u.jobIds.push(job.id); if (job.location) u.places.push(job.location); }
      if (!u.names.includes(s.name)) u.names.push(s.name);
      if (s.view && !u.views.includes(s.view)) u.views.push(s.view);
      if (s.why && !u.whys.includes(s.why)) u.whys.push(s.why);
      u.why = u.whys.join(' '); u.skills ||= s.skills || ''; u.check ||= s.check || ''; u.fit ||= !!s.fit;
      u.prio = Math.max(u.prio, priorityFor(job, s, own)); u.digestPrio = Math.max(u.digestPrio, digestPriority(s, own));
    }
  }
  return { channels: [...chans.values()].map(c => ({ ...c, units: [...c.units.values()].map(u => ({ ...u, places: uniq(u.places) })) })), errors };
}

/**
 * Send now, with no pacing: one push per channel for one unit, one digest for several. Quiet hours hold back a
 * profile's own channel (their units are returned in `held`, never dropped); a friend's channel has none. The server
 * paces alerts (src/pacing.mjs); this is the plain send underneath, also used by tests.
 */
export async function sendAlerts(settings, items, { phoneUrl = '', unitOf } = {}) {
  const { channels, errors } = routeAlerts(settings, items, unitOf);
  let sent = 0; const out = []; const held = [];
  for (const c of channels) {
    if (!c.dest.custom && inQuietHours(c.own.quietHours)) { held.push(c); continue; }
    try { await sendUnits(c.dest, c.units, { phoneUrl }); sent += 1; out.push(c.dest.label); }
    catch (e) { errors.push(`${c.dest.label}: ${e.message}`); }
  }
  return { sent, channels: out, errors, held };
}

/**
 * A warning about Lookout itself (someone trying keys at the person's tunnel address): to the open profile's own channel,
 * at High, with no link and no button (it must never carry the key). Held back during quiet hours, like every alert to
 * the person's own phone. { skipped } when there is no topic or it is quiet hours.
 */
export async function securityPush(settings, { title, body }) {
  const dest = resolveChannel(settings, ''); if (!dest) return { skipped: 'no topic' };
  if (inQuietHours(settings.quietHours)) return { skipped: 'quiet hours' };
  await push(dest, { title, body, tags: 'warning', priority: LOUD_LEVELS.high });
  return { ok: true, channel: dest.label };
}

/** What each step is called, and the plain help for it (Settings → Phone alerts shows the same). */
export const LOUD_NAMES = Object.freeze({ min: 'Min', low: 'Low', default: 'Default', high: 'High', max: 'Max' });
/**
 * level: '' for the plain test (Default), or a step of the scale (an old name counts as its step) to feel how it arrives.
 * A tap opens Lookout only when a phone can reach it (phoneUrl, while Other devices is on); an address on this
 * computer (127.0.0.1) means nothing on a phone, so without one the push carries no link and no Open in Lookout.
 */
/** What the phone says when an application stops for the person. Never the code, their details or an answer. */
export function needsMessage(ap, { phoneUrl = '' } = {}) {
  const one = (v, n) => { const s = String(v || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s; };
  const who = one(ap.company, 60) || 'An employer', role = one(ap.title, 100) || 'Your application'; const h = ap.hold || {}; const qs = (h.questions || []).map(q => one(q, 140)).filter(Boolean);
  const [title, body] = h.kind === 'code' ? [`${who} needs a code`, `${role}: enter the code you were sent (check your email) on the form in your browser. Lookout then carries on.`]
    : h.kind === 'signin' ? [`${who} needs you to sign in`, `${role}: sign in on the form in your browser. Lookout then carries on.`]
    : h.kind === 'check' ? [`${who} needs you to complete a check`, `${role}: complete the check on the form in your browser. Lookout then carries on.`]
    : h.kind === 'questions' && qs.length ? [`${who} asks something only you can answer`, `${role}: ${qs.slice(0, 3).join(' · ')}${qs.length > 3 ? ` · and ${qs.length - 3} more` : ''}`]
    : [`Your application to ${who} needs you`, `${role}: ${one(h.reason, 300) || 'open the form and check it.'}`];
  return { title, body, ...(phoneUrl ? { click: `${phoneUrl}/#approvals` } : {}) };
}
/** Tell the person's own channel that an application needs them. Quiet hours hold; the day's alert limit does not count it. */
export async function needsPush(settings, ap, o = {}) {
  const dest = resolveChannel(settings, ''); if (!dest) return { skipped: 'no phone alerts set up' };
  if (inQuietHours(settings.quietHours)) return { skipped: 'quiet hours' };
  await push(dest, { ...needsMessage(ap, o), tags: 'raised_hand', priority: LOUD_LEVELS.high }); return { ok: true, channel: dest.label };
}
export async function testPush(settings, channel = '', viewName = '', level = '', { phoneUrl = '' } = {}) {
  const dest = resolveChannel(settings, channel);
  if (!dest) return { skipped: 'no topic' };
  const lv = loudLevel(level); const name = lv && LOUD_NAMES[lv];
  const here = dest.custom ? '' : phoneUrl; // a friend's phone cannot open this computer's Lookout
  const actions = here ? [{ action: 'view', label: 'Open in Lookout', url: here }] : [];
  await push(dest, name
    ? { title: `Lookout: a test at ${name}`, body: `This is how an alert at ${name} arrives. The exact tone and vibration for each step are set in the ntfy app on your phone.`, tags: 'bell', priority: LOUD_LEVELS[lv], click: here || undefined, actions }
    : { title: 'Lookout is connected', body: viewName ? `New roles matching “${viewName}” will show up here.` : 'You will get a push here as soon as a matching role appears.', tags: 'white_check_mark', priority: LOUD_LEVELS.default, click: here || undefined, actions });
  return { ok: true, channel: dest.label, level: lv || '' };
}
