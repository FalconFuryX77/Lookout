// The careers sites of big employers that run their own systems: Google, Microsoft, Amazon and Apple. No careers
// platform Lookout reads elsewhere (src/ats.mjs) carries their roles, so each has its own reader and its own row on the
// Sources page.
//
// What each site allows was read on 23 December 2026 (EXPERIMENTAL.md):
//   Google     its robots.txt lets the job search be read but not its further pages ("page="), and its terms ask
//              automated readers to follow that file. So each search gives its newest 20 roles, no more, and the Sources
//              page says so with the numbers.
//   Microsoft  its robots.txt allows the careers pages and the address they load the list from. That address refuses
//              about half the time ("Please try again later": 14 of 26 reads that day, one or ten minutes apart alike),
//              and mostly answers when asked once more a minute and a half later (4 of 5). So one page of 10 is asked for
//              at a time, a refused page once more, and a second refusal is answered by leaving the site alone a while.
//   Amazon, Apple   their terms forbid automated reading, so each is an experimental source: off until the person
//              switches it on in Settings. While it is off nothing at all is asked of it (EXPERIMENTAL_CAREERS,
//              src/netguard.mjs).
// Every request carries Lookout's own name. Nothing is signed in to, and a bot check is the answer: it is reported and
// the site is left alone, never worked around.
//
// Every profile on this computer shares one pool of roles, so a site is read for every country a profile names: the one
// the person lives in and those they may also work in (`places`, asked for at every pass, so a change needs no restart).
// More countries do not mean more requests: their lists take turns within the same limits.
//
// No list shows every open role on each read, so a role missing from it says nothing. Instead a stored role that no
// list has shown for a day has its own page looked at (dueChecks), and it is closed when that page no longer has it. So
// a role in a country no profile names any more is not closed for that: its own page still answers.
import { ISO3, countryName, theCountry } from './countries.mjs';
import { getText, htmlToText, precisionOf, sleep, toIso } from './util.mjs';

/** Sources that are the employer's own word: its careers board (ats) or its own careers site. */
export const EMPLOYER_SOURCES = new Set(['ats', 'google-careers', 'microsoft-careers', 'amazon-careers', 'apple-careers']);
/** Was this role read from its employer's own list? */
export const fromEmployer = job => (job?.sources || []).some(s => EMPLOYER_SOURCES.has(s.source));

/**
 * Careers sites whose terms forbid automated reading, by the switch that lets them be read (the source's own id).
 * `hosts`: the careers site. `own`: the company's other websites, which the same switch covers when Lookout reads a
 * company's website (its contacts, its careers board). Exact on purpose: what other companies and people keep on Amazon's
 * and Apple's services is not theirs to close (amazonaws.com, cloudfront.net, awsapps.com, amplifyapp.com; an app's or a
 * podcast's page on apps.apple.com or podcasts.apple.com). `named`: the company as postings name it.
 */
export const EXPERIMENTAL_CAREERS = {
  'amazon-careers': { name: 'Amazon careers', company: 'Amazon', hosts: /(^|\.)(amazon\.jobs|atoz\.amazon|atoz\.amazon\.work)$/,
    own: /(^|\.)(amazon\.(com(\.(au|be|br|co|mx|tr))?|co\.(jp|uk|za)|ae|ca|cn|de|eg|es|fr|ie|in|it|nl|pl|sa|se|sg|science)|aboutamazon\.(com(\.(au|be|br|mx))?|co\.uk|de|es|eu|fr|in|it|jp|pl)|aws\.com|amazon)$/,
    named: /^(amazon([ .]com)?|amazon web services( \(aws\))?|aws)(,? inc\.?)?$/i },
  'apple-careers': { name: 'Apple careers', company: 'Apple', hosts: /^jobs\.apple\.com$/,
    own: /^(?!(apps|books|itunes|music|podcasts|testflight|tv)\.)([\w-]+\.)*apple\.com(\.cn)?$/, named: /^apple(,? inc\.?)?$/i },
};
const plainHost = h => String(h || '').toLowerCase().replace(/\.$/, '');
/**
 * Why this host may not be asked now ("" when it may), given the experimental switches: every request goes by it.
 * `companySite`: the request reads a company's own website, so that company's other websites count too.
 */
export function closedSite(host, experimental = {}, { companySite = false } = {}) {
  const h = plainHost(host);
  for (const [k, x] of Object.entries(EXPERIMENTAL_CAREERS)) if ((x.hosts.test(h) || (companySite && x.own.test(h))) && experimental?.[k] !== true) return `${x.name}: it is an experimental source that is switched off.`;
  return '';
}
/** In words, why a company's website is not read for contacts now: it is Amazon's or Apple's own and the switch is off. '' when it may be. */
export function closedCompany({ website = '', name = '' } = {}, experimental = {}) {
  let h = ''; try { h = plainHost(new URL(website).hostname); } catch { }
  const hit = Object.entries(EXPERIMENTAL_CAREERS).find(([k, x]) => experimental?.[k] !== true && (h ? x.hosts.test(h) || x.own.test(h) : x.named.test(String(name).trim())));
  return hit ? `Lookout does not read ${hit[1].company}’s own websites for contacts while ${hit[1].company}’s careers site is switched off.` : '';
}

const DAY = 864e5;
const KEEP_DAYS = 60;                         // Lookout keeps roles for 60 days (store.mjs), so older pages are not read
const clock = t => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const n = x => Number(x || 0).toLocaleString('en-US');
const dayOf = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const CHECKED = /captcha|unusual traffic|Just a moment|cf-chl|Security Check|verify you are human|Request Rejected|Access denied/i;

// ---------------------------------------------------------------- a site that says "slow down"
/** Is this answer a refusal (too many requests, not allowed, a bot check), and not a fault of the network? */
const refused = e => e?.check || e?.moved || [401, 403, 429].includes(e?.status);
/** Does this answer say the role is not there any more? */
const isGone = e => e?.status === 404 || e?.status === 410;
/** Leave a site alone for `first` ms after a refusal, doubling once more than `same` came in a row, up to `most`. */
function rest(c, e, { first, most, same = 1 }, now) {
  c.refusals = (c.refusals || 0) + 1;
  c.pauseUntil = now + Math.min(most, first * 2 ** Math.min(Math.max(0, c.refusals - same), 10));
  c.why = e.check ? 'asked for a browser check' : e.moved ? 'no longer gives its list at the address Lookout reads' : e.status === 429 ? 'asked Lookout to slow down' : `refused the read (HTTP ${e.status})`;
}
const restWords = (who, c) => `${who} ${c.why}, so Lookout leaves it alone until ${clock(c.pauseUntil)}.`;
/** Is this source an employer's own careers site, read here? */
export const isCareers = source => /-careers$/.test(source || '');
/**
 * A role's places with those of another sighting on the same careers site: a list for one country, or one row of several,
 * names only some of a role's places, and a list of remote roles is what says a place is a remote one ("Remote, Poland"
 * then stands in for "Poland").
 */
export function joinPlaces(had, more) {
  const parts = s => String(s || '').split(/\s*;\s*/).filter(Boolean), now = parts(more); let out = parts(had);
  for (const t of now) {
    const bare = t.replace(/^Remote, /, ''), far = `Remote, ${bare}`; if (out.includes(t) || (t === bare && out.includes(far) && !now.includes(far))) continue;
    if (t === far && !now.includes(bare)) out = out.filter(x => x !== bare);
    out.push(t);
  }
  return out.slice(0, 80).join('; ');
}

/** What a pass gives back: the postings, plus what the scanner needs to close roles and to say that a site is resting. */
const result = (list, { open = [], gone = [], who, c, now, problem = '', failed = [] }) => {
  const resting = c.pauseUntil > now;
  return Object.assign(list, { openIds: [...new Set(open)], goneIds: [...new Set(gone)], rest: resting ? c.pauseUntil : 0, restWhy: resting ? restWords(who, c) : '', problem, failed });
};
/** A page as text; a bot check served as an ordinary page is a refusal too (`looksRight` tells the expected page). */
async function page(url, looksRight, accept) {
  let body;
  try { ({ body } = await getText(url, { conditional: false, timeout: 25000, headers: { accept } })); }
  catch (e) { throw e?.name === 'TimeoutError' || e?.message === 'fetch failed' ? new Error('the site did not answer', { cause: e }) : e; } // in words for the Sources page
  if (!looksRight(body) && CHECKED.test(body.slice(0, 20000))) throw Object.assign(new Error('asked for a browser check'), { check: true });
  if (!body.trim()) throw new Error('the site sent an empty page');
  return body;
}

// ---------------------------------------------------------------- the lists a site is read by
// One for each country. What is known of a list (how far it was read, and when) is kept in the source's cursor under its
// key, and stays there when no profile names the country any more.
// Beside them, always, the site's remote roles wherever they are: each says from which places, and the place rule then
// decides whether it is open to a person, as for any other role. With no country in any profile they are all that is read.
//
// An employer that is not in someone's country is a normal case, not a fault (R-4.1-23). What a list is marked with then:
//   count 0   the site has the country and lists nothing there now: it keeps its turn, as roles may come
//   unknown   the site does not know the country: nothing is asked for it until UNKNOWN_FOR has passed
//   odd       the site answered with roles elsewhere: none of them is taken as that country's
//   failed    this list alone could not be read: the others go on, and it is asked for again at its next turn
const REMOTE = { key: 'remote', name: 'remote anywhere', remote: true }, REMOTE_EVERY = DAY / 8, TURN = 30 * 60e3, HOME_TURN = 4, REMOTE_TURN = 6, UNKNOWN_FOR = 30 * DAY, STALE = 3 * DAY;
/** `homes`: the countries of these that somebody lives in; the others are those they may also work in. */
const listsFor = (places, homes = []) => [...places.map(p => ({ key: p, name: p, place: p, home: homes.includes(p) })), REMOTE];
const prog = (c, l) => (c.lists ||= {})[l.key] ||= {};
/** The lists worth asking for: not those of a country the site said it does not know. */
const askable = (c, lists, now) => lists.filter(l => !(now - (prog(c, l).unknown || 0) < UNKNOWN_FOR));
/** When a list was last asked for, whether or not it could be read. */
const triedAt = (c, l) => prog(c, l).turn || prog(c, l).at || 0;
/** A country's own two or three letters as Lookout's name for it; one Lookout does not list stays as the letters. */
const NAME2 = new Intl.DisplayNames(['en'], { type: 'region' }), BY3 = Object.fromEntries(Object.entries(ISO3).map(([name, code]) => [code, name]));
const byLetters = code => { const s = String(code || '').trim().toUpperCase(); if (/^[A-Z]{3}$/.test(s)) return BY3[s] || s; if (!/^[A-Z]{2}$/.test(s)) return ''; try { return countryName(s) || countryName(NAME2.of(s)) || s; } catch { return s; } };
/** A country's name as these sites give it, in a field of its own: Georgia is then the country, which its name alone does not say (src/posting.mjs). */
const said = name => (/^georgia$/i.test(name || '') ? 'Georgia (country)' : name);
const countriesOf = codes => [...new Set((codes || []).map(byLetters).filter(Boolean))];
/** Is a role in the country its list was asked for? One whose countries the site does not give is taken at the list's word. */
const isThere = (countries, l) => !l.place || !countries.length || countries.includes(l.place);
/** A list the site answered with something else than was asked for: nothing on it is taken. */
const notAsked = (L, now, mark) => Object.assign(L, { count: 0, at: now, fullAt: now, walk: null, cut: false, [mark]: now });
/**
 * Read one list. A fault of its own (no answer in time, an empty page, one of another shape) is noted on the list, and the
 * pass goes on with the others; a refusal is the whole site's answer and is passed on. Returns { ok, got } or { error }.
 */
async function one(c, l, now, read, down = false) {
  const L = prog(c, l), before = L.turn; if (!down) L.turn = now(); // (a page further down is not its turn for the newest one)
  try { delete L.odd; delete L.unknown; const got = await read(); delete L.failed; delete L.kept; return { ok: true, got }; }
  catch (e) {
    // a refusal is the site's, not this list's: it keeps its turn, once, so that it does not wait a whole round for the next
    if (refused(e)) { if (!down && (L.kept = !L.kept)) L.turn = before; throw e; }
    L.failed = { at: now(), why: String(e.message || e) }; return { error: e };
  }
}
/**
 * The first of these lists that can be read, trying two at most, so that one country's fault does not cost the others their
 * turn. Returns { l, got, tries }; when neither can be read that is the site's fault, and the pass fails with it. `down`: the
 * one of them that is read further down.
 */
async function firstOf(c, lists, now, read, wait, down) {
  let error; for (const [i, l] of lists.slice(0, 2).entries()) { if (i) await wait(); const r = await one(c, l, now, () => read(l), l === down); if (r.ok) return { l, got: r.got, tries: i + 1 }; error = r.error; }
  throw error;
}
/**
 * The lists of internships read beside these: one for each list that is read only part of the way, back to KEEP_DAYS or as
 * far as the site gives it out. An internship is kept for as long as it is listed, however old it is (R-4.1-22).
 */
const internsOf = (c, lists) => lists.filter(l => prog(c, l).cut && !prog(c, l).unknown).map(l => ({ ...l, key: `${l.key}:intern`, interns: true }));
/** Of these lists, the one whose `mark` is lowest (one never marked comes first), so that they take turns. */
const lowest = (c, lists, mark) => lists.reduce((a, b) => (!a || (prog(c, b)[mark] || 0) < (prog(c, a)[mark] || 0) ? b : a), null);
/**
 * Whose newest page is read next, in order (R-4.1-24). `step` is the time from one turn to the next. The lists take turns, but
 * however many countries there are, the one a person lives in has every fourth turn (several such ones share it), and the
 * remote roles every sixth, though not more often than REMOTE_EVERY. So it is from the first round on: a country never read
 * comes before those that were, but not before those two.
 */
function turnsOf(c, lists, now, step = TURN) {
  const homes = lists.filter(l => l.home).length, soon = step / 2; // (a pass a little early still counts)
  const rank = l => {
    const t = triedAt(c, l), age = now - t + soon; if (!t) return l.home ? 0 : l.remote && homes ? 1 : 4;
    return l.home && age >= HOME_TURN * step * homes ? 2 : l.remote ? (now - t >= REMOTE_EVERY && age >= REMOTE_TURN * step ? 3 : 6) : 5;
  };
  return lists.map(l => [l, rank(l), triedAt(c, l)]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map(x => x[0]);
}
/** How long each kind of list waits for its turn, on average: these turns, taken 600 times on paper. { home, other, far } in ms. */
const waits = new Map();
function waitsOf(lists, step) {
  const count = f => lists.filter(f).length, key = [count(l => l.home), count(l => !l.home && !l.remote), count(l => l.remote), step].join(); if (waits.has(key)) return waits.get(key);
  const c = {}, kinds = { home: l => l.home, far: l => l.remote, other: l => !l.home && !l.remote }, got = { home: 0, far: 0, other: 0 }, skip = lists.length * 2;
  for (let i = 1; i <= 600 + skip; i++) { const l = turnsOf(c, lists, i * step, step)[0]; prog(c, l).turn = i * step; if (i > skip) for (const k in kinds) if (kinds[k](l)) got[k]++; }
  const out = Object.fromEntries(Object.keys(kinds).map(k => [k, got[k] ? step * 600 * count(kinds[k]) / got[k] : 0])); if (waits.size > 200) waits.clear(); waits.set(key, out); return out;
}
const every = ms => { const h = ms / 36e5; return h < 0.9 ? `about every ${Math.round(h * 6) * 10} minutes` : h < 1.5 ? 'about every hour' : h < 36 ? `about every ${Math.round(h)} hours` : `about every ${Math.round(h / 24)} days`; };
/**
 * In words, how often each country's newest roles are read; '' for one country alone, which has every turn. `lost`: how much
 * longer a turn takes there because of refusals. `daily`: each list is read whole once a day too, beginning with its newest.
 */
function turnWords(c, lists, step = TURN, { lost = 1, daily = false } = {}) {
  const on = askable(c, lists, Date.now()), at = on.filter(l => l.place), homes = at.filter(l => l.home), rest = at.length - homes.length; if (at.length < 2) return '';
  const real = ms => 1 / (1 / (ms * lost) + (daily && on.every(l => prog(c, l).fullAt || prog(c, l).count === 0) ? 1 / DAY : 0));
  const w = Object.fromEntries(Object.entries(waitsOf(on, step)).map(([k, ms]) => [k, ms && real(ms)])), far = on.some(l => l.remote) ? `, the remote roles ${every(w.far)}` : '';
  if (!homes.length || !rest || w.other < w.home * 1.3) return `The countries take turns: the newest roles of each are read ${every(w.other || w.home)}${far}.`;
  return `The countries take turns: the newest roles in ${homes.map(l => theCountry(l.place)).join(', ')} are read ${every(w.home)}, those in ${rest === 1 ? 'the other country' : `each of the other ${rest} countries`} ${every(w.other)}${far}.`;
}
/**
 * The list to read further down next, or null: one that is part-way, or was not read whole for a day. They take turns, every
 * other one a home country's, so that its whole list is not the last of twenty to be read. One left part-way for
 * days (its country was taken off the profile, or the computer was off) starts again from the top: what went up since is there.
 */
function furtherOf(c, lists, now) {
  for (const l of lists) { const L = prog(c, l); if (L.walk && now - (L.walk.at || 0) > STALE) L.walk = null; }
  const open = lists.filter(x => prog(c, x).walk || now - (prog(c, x).fullAt || 0) > DAY), mine = open.filter(x => x.home), rest = open.filter(x => !x.home);
  const l = lowest(c, mine.length && rest.length ? ((c.went || 0) % 2 ? rest : mine) : open, 'went');
  if (l) { const L = prog(c, l); L.went = c.went = (c.went || 0) + 1; if (L.walk) L.walk.at = now; }
  return l;
}
/** The lists this pass could not read, in words for the log. */
const faults = (c, lists, since) => lists.filter(l => prog(c, l).failed?.at >= since).map(l => `${l.key}: ${prog(c, l).failed.why}`);
/** Before there was a list for each country there was one, India's: its progress goes on under that name. */
function carryOver(c) {
  if (c.lists) return; const L = {}; for (const k of ['count', 'walk', 'fullAt', 'ids', 'last', 'missedAt']) { if (c[k]) L[k] = c[k]; delete c[k]; }
  delete c.shown; c.lists = Object.keys(L).length ? { India: L } : {};
}
const noCountry = who => `No profile names a country from Lookout’s list, so only ${who}’s remote roles are read. Set the country you live in on your profile, and that country’s roles are read too.`;
/** In words, the lists that gave nothing, and why: no roles there now, a country the site does not know, an answer about other places, a fault. */
function emptyWords(who, c, lists) {
  const which = mark => lists.filter(l => l.place && l.key === l.place && mark(prog(c, l))).map(l => theCountry(l.place)).join(', ');
  const called = l => (l.remote ? 'the remote roles' : l.interns ? `internships in ${theCountry(l.name)}` : l.key === l.place ? theCountry(l.name) : l.name);
  const none = which(L => L.count === 0 && !L.unknown && !L.odd), unknown = which(L => L.unknown), odd = which(L => L.odd && !L.unknown), far = lists.find(l => l.remote), F = far && prog(c, far);
  return [none && `${who} lists no roles in ${none} now.`, unknown && `${who}’s job search does not know ${unknown}, so nothing is read there; its remote roles are read all the same.`,
    odd && `Asked for ${odd}, ${who} answered with roles elsewhere, so none of them was taken as being there.`,
    F?.odd ? `Asked for its remote roles, ${who} answered with others, so none was taken.` : F?.count === 0 && `${who} lists no remote roles now.`,
    ...lists.filter(l => prog(c, l).failed).map(l => `The last read of ${called(l)} did not work (${prog(c, l).failed.why}); it is asked for again at its next turn.`)].filter(Boolean);
}
const units = (k, unit) => `${n(k)} ${k === 1 ? unit.replace(/^roles/, 'role').replace(/^entries/, 'entry') : unit}`;
/** The Sources page's words for how far each list has come. `most`: the site gives out no more than this of one list. */
function listWords(who, c, places, { unit: roles = 'roles', far = roles, back = '', most = Infinity, homes = [], step, lost } = {}) {
  const full = [], part = [], wait = []; const lists = listsFor(places, homes), more = internsOf(c, lists);
  const interns = more.filter(l => prog(c, l).count !== 0).map(l => { const L = prog(c, l); return `${l.name} (${L.fullAt ? `${units(L.count, roles)}, ${dayOf(L.fullAt)}` : 'not read yet'})`; });
  for (const l of lists) {
    const L = prog(c, l), over = L.count >= most, unit = l.remote ? far : roles;
    if (L.count === undefined) { if (!L.failed) wait.push(l.name); } else if (!L.count) continue; // (emptyWords says why)
    else if (L.fullAt) full.push(`${l.name} (${over ? `the first ${n(most)} ${unit}, the most ${who} gives out` : units(L.count, unit)}, ${dayOf(L.fullAt)})`);
    else part.push(`${l.name} (about ${n(Math.min(L.read || 0, L.count))} of ${over ? `more than ${n(most)}` : n(L.count)} ${unit})`);
  }
  return [!places.length && noCountry(who), full.length && `Read whole${back}: ${full.join(', ')}.`, part.length && `Still being read, newest first: ${part.join(', ')}.`,
    interns.length && `${who}’s own list of internships is read whole beside it, however old they are: ${interns.join(', ')}.`, ...emptyWords(who, c, [...lists, ...more]), wait.length && `Not read yet: ${wait.join(', ')}.`, turnWords(c, lists, step, { lost, daily: true })].filter(Boolean).join(' ');
}

// ---------------------------------------------------------------- Google
const G_ROLES = 'https://www.google.com/about/careers/applications/jobs/results';
export const googleUrl = id => `${G_ROLES}/${id}`;
/** The number of a Google role in its link, with or without the words after it; null for any other link. */
export const googleId = url => String(url || '').match(/^https?:\/\/(?:www\.)?(?:google\.com\/about\/careers\/applications|careers\.google\.com)\/jobs\/results\/(\d{6,})/i)?.[1] || null;
const WIDE_EVERY = 6, G_WIDE = 3, G_PAUSE = 4000, G_CHECKS = 2;
/**
 * Google's searches for these countries. `first`: the newest roles of each, one country a pass, in turn. With no country to
 * ask for, the remote roles take that place. `wide`: these reach roles older than a country's newest 20, and remote ones anywhere, and change slowly, so up to G_WIDE of them are
 * read every WIDE_EVERY passes, and at once when they were never read or when more than 20 went up in their country.
 */
export function googleSearches(places = [], homes = []) {
  const at = p => `location=${encodeURIComponent(p)}&`; const one = (key, name, q, place) => ({ key, name, place, home: homes.includes(place), q: `${q}sort_by=date` });
  return {
    first: places.map(p => one(p, p, at(p), p)),
    wide: [...places.flatMap(p => [one(`${p}:intern`, `internships in ${theCountry(p)}`, `${at(p)}target_level=INTERN_AND_APPRENTICE&`, p), one(`${p}:early`, `early career in ${theCountry(p)}`, `${at(p)}target_level=EARLY&`, p)]),
      { ...one(REMOTE.key, REMOTE.name, 'has_remote=true&'), remote: true }],
  };
}
const G_REST = { first: 6 * 36e5, most: 24 * 36e5 };
// The level Google shows on each role ("Early", "Mid", "Advanced", "Director+", "Intern & Apprentice"), in words the
// level reader knows. A role without one gets none.
const G_LEVEL = { 1: 'Entry level', 2: 'Mid level', 3: 'Senior', 4: 'Director', 5: 'Intern' };

/** One of the data blocks Google's pages carry; undefined when the page has no such block or it cannot be read. */
function block(html, key) {
  const at = html.indexOf(`key: '${key}'`); if (at < 0) return undefined;
  const from = html.indexOf('data:', at), to = html.indexOf(', sideChannel', from); if (from < 0 || to < 0) return undefined;
  try { return JSON.parse(html.slice(from + 5, to)); } catch { return undefined; }
}
const looksGoogle = html => html.includes("key: 'ds:1'");
/** Google's answer to a search for a place it does not know: in place of the list, an error with the number 3 (a value it cannot use). */
const unknownToGoogle = html => /key: 'ds:1',[^<{}]{0,40}data:\[3\],\s*errorHasStatus: true/.test(html);
const seconds = t => (Array.isArray(t) && Number(t[0]) > 0 ? Number(t[0]) : null);

/** One role of Google's list as a posting, or null when it lacks its number or title. */
// ("Quebec, CA": a few places end with the country's two letters, which would be read as a state, so they are written out)
const googlePlace = l => { const t = String(l?.[0] || '').trim(), cc = l?.[5]; return cc && cc !== 'US' && t.endsWith(`, ${cc}`) ? `${t.slice(0, -2)}${NAME2.of(cc)}` : cc === 'GE' ? t.replace(/georgia$/i, said) : t; };
/**
 * A role's places, the remote ones written "Remote, Poland". The role's text says which they are ("In-office locations: …
 * Remote location(s): …"); so one that can be done at home in Poland is not taken for one open to everybody.
 */
function googlePlaces(x) {
  const all = (Array.isArray(x[9]) ? x[9] : []).filter(l => Array.isArray(l) && l[0]), text = String(x[18]?.[1] || '');
  const named = kind => new RegExp(`${kind} locations?(?:\\(s\\))?:\\s*(.*?)\\.?\\s*</b>`, 'i').exec(text)?.[1].split(/\s*;\s*/).filter(Boolean) || [];
  const office = named('In-office'); let far = x[16] === 1 ? named('Remote') : []; if (x[16] === 1 && !far.length) far = all.map(l => l[0]).filter(t => !office.includes(t));
  return [...new Set([...all.filter(l => office.includes(l[0]) || !far.includes(l[0])).map(googlePlace), ...far.map(t => `Remote, ${googlePlace(all.find(l => l[0] === t) || [t])}`)])].join('; ');
}
export function googlePosting(x) {
  if (!Array.isArray(x) || !/^\d{6,}$/.test(String(x[0] || '')) || !String(x[1] || '').trim()) return null;
  const html = v => (Array.isArray(v) ? htmlToText(v[1] || '') : '');
  const part = (head, v) => { const t = html(v); return t ? `${head}\n${t}` : ''; };
  // Three times, without names: the first is when the role went up; the other two move when Google refreshes it (seen
  // on 14 of 102 roles). The earliest is the posting date, as with a Greenhouse board's first_published.
  const times = [x[12], x[13], x[14]].map(seconds).filter(Boolean); const posted = times.length ? Math.min(...times) : null;
  return {
    sourceJobId: `google:${x[0]}`, title: String(x[1]).trim(), company: String(x[7] || 'Google'), url: googleUrl(x[0]),
    location: googlePlaces(x),
    remote: x[16] === 1 ? true : undefined, typeHint: x[20] === 5 ? 'Internship' : '', levelHint: G_LEVEL[x[20]] || '',
    description: [part('About the job', x[10]), part('Responsibilities', x[3]), html(x[4]), html(x[18]), html(x[15])].filter(Boolean).join('\n\n'),
    postedAt: toIso(posted), precision: precisionOf(posted),
  };
}
/**
 * A page of Google's search: { jobs, total, size, odd }. Throws when the page is not the one expected. Of a list asked for by
 * country (`l.place`) only the roles there are given; `odd`: it had roles, and none was there.
 */
export function parseGoogleList(html, l = {}) {
  const d = block(html, 'ds:1');
  if (!Array.isArray(d) || (d[0] !== null && d[0] !== undefined && !Array.isArray(d[0])) || !Number.isFinite(d[2] ?? 0)) throw new Error('Google sent a page Lookout does not understand; nothing was changed');
  const rows = (d[0] || []).map(x => ({ j: googlePosting(x), at: countriesOf(Array.isArray(x?.[9]) ? x[9].map(p => p?.[5]) : []) })).filter(x => x.j);
  if (d[0]?.length && !rows.length) throw new Error('Google sent a page Lookout does not understand; nothing was changed');
  const jobs = rows.filter(x => isThere(x.at, l)).map(x => x.j);
  return { jobs, total: Number(d[2]) || 0, size: Number(d[3]) || 20, odd: rows.length > 0 && !jobs.length };
}
/** Is the role on its own page? true = open, false = taken down (the page is the plain job search), null = cannot tell. */
export function googleOpen(html, id) {
  const d = block(html, 'ds:0'), list = block(html, 'ds:1');
  if (!Array.isArray(d) || !Array.isArray(list)) return null;
  if (d.length === 0) return Array.isArray(list[0]) && list[0].length ? false : null; // believed only on a page that is otherwise whole
  return String(d[0]?.[0] || '') === String(id) ? true : null;
}
/** The searches beside a country's newest roles that are worth asking for: a country whose roles all fit in that one has no others to reach. */
const wideOf = (c, wide) => wide.filter(w => !w.place || prog(c, { key: w.place }).shown?.[1] > prog(c, { key: w.place }).shown?.[0]);
const WIDE_TURN = TURN * WIDE_EVERY / G_WIDE;
/** In words, how often those are read, once they no longer all have a turn every third hour. */
function wideWords(c, wide) {
  const on = wideOf(c, wide); if (on.length <= G_WIDE) return ''; const w = waitsOf(on, WIDE_TURN), rest = on.some(l => l.place && !l.home); // (home by name only when it comes round sooner than the others)
  const homes = rest && w.other < w.home * 1.3 ? [] : [...new Set(on.filter(l => l.home).map(l => theCountry(l.place)))];
  return `Of the other searches, remote anywhere is read ${every(w.far)}${homes.length ? `, internships and early career in ${homes.join(', ')} ${every(w.home)}` : ''}${rest ? `, ${homes.length ? 'those in the other countries' : 'internships and early career in each country'} ${every(w.other)}` : ''}; a country’s own come at once when more than 20 roles went up there.`;
}
/** The Sources page's words for what these searches show and what they cannot. */
export function googleNote(c, places = [], left = 0, homes = []) {
  const { first, wide } = googleSearches(places, homes), shown = s => prog(c, s).shown;
  const of = s => `${n(shown(s)[0])} of ${n(shown(s)[1])}`, rows = [...first, ...wide.filter(s => s.remote)].filter(s => shown(s)?.[1]).map(s => {
    const more = wide.filter(w => s.place && w.place === s.place && shown(w)?.[1]).map(w => `${w.key.endsWith(':intern') ? 'internships' : 'early career'} ${of(w)}`); return `${s.name} ${of(s)}${more.length ? ` (${more.join(', ')})` : ''}`;
  });
  const wait = [...first, ...wide.filter(s => s.remote)].filter(s => !shown(s) && !prog(c, s).failed);
  const missed = first.filter(s => Date.now() - (prog(c, s).missedAt || 0) < 14 * DAY).map(s => `On ${dayOf(prog(c, s).missedAt)} more than 20 had gone up in ${theCountry(s.place)} since the read before, so some were missed.`);
  return [!places.length && noCountry('Google'), rows.length && `Google’s rules for automated readers do not allow turning the pages of its job search, so each search gives its newest 20 roles only: ${rows.join(', ')}.`,
    ...emptyWords('Google', c, [...first, ...wide]), wait.length && `Not read yet: ${wait.map(s => s.place || s.name).join(', ')}.`, ...missed, turnWords(c, first), wideWords(c, wide)].filter(Boolean).join(' ');
}

export async function googleCareers({ cursor: c = {}, places = [], homes = [], due = () => [], pause = G_PAUSE, now = Date.now } = {}) {
  const who = 'Google'; const out = new Map(), open = [], gone = []; let problem = '', got = false; carryOver(c); const { first, wide } = googleSearches(places, homes), far = wide.at(-1);
  const done = () => result([...out.values()], { open, gone, who, c, now: now(), problem, failed: faults(c, [...first, ...wide], began) }), began = now();
  if (c.pauseUntil > now()) return Object.assign(done(), { idle: true }); // still resting: nothing was asked
  c.pass = (c.pass || 0) + 1;
  const read = async s => {
    const L = prog(c, s), html = await page(`${G_ROLES}?${s.q}`, looksGoogle, 'text/html');
    if (s.place && unknownToGoogle(html)) { notAsked(L, now(), 'unknown').shown = [0, 0]; return { jobs: [], total: 0 }; }
    const r = parseGoogleList(html, s); if (r.odd) { notAsked(L, now(), 'odd').shown = [0, 0]; return r; }
    for (const j of r.jobs) { if (!out.has(j.url)) out.set(j.url, j); open.push(googleId(j.url)); }
    Object.assign(L, { at: now(), count: r.total, shown: [r.jobs.length, Math.max(r.total, r.jobs.length)] }); return r;
  };
  try {
    const { l: s, got: r, tries } = await firstOf(c, [...turnsOf(c, askable(c, first, now()), now()), far], now, read, () => sleep(pause)); got = true;
    const L = prog(c, s), ids = r.jobs.map(j => googleId(j.url));
    const overflow = !!s.place && !!L.last?.length && r.total > ids.length && ids.length > 0 && !ids.some(id => L.last.includes(id));
    if (overflow) L.missedAt = now();
    if (ids.length) L.last = ids;
    // a country's own come at once when it is new or some were missed; that does not put off the turn all of them have every WIDE_EVERY passes
    const more = wideOf(c, wide).filter(w => w !== s), urgent = w => overflow && w.place === s.place, turn = c.pass - (c.wide || 0) >= WIDE_EVERY;
    const next = [...more.filter(urgent), ...turnsOf(c, more.filter(w => !urgent(w) && (turn || !triedAt(c, w))), now(), WIDE_TURN)].slice(0, G_WIDE + 1 - tries); if (turn || !c.wide) c.wide = c.pass;
    for (const w of next) { await sleep(pause); await one(c, w, now, () => read(w)); }
    const listed = new Set(open);
    for (const id of due(G_CHECKS).filter(x => !listed.has(x))) {
      await sleep(pause);
      let is; try { is = googleOpen(await page(googleUrl(id), looksGoogle, 'text/html'), id); } catch (e) { if (!isGone(e)) throw e; is = false; }
      if (is === true) open.push(id); else if (is === false) gone.push(id);
    }
    c.refusals = 0;
  } catch (e) {
    if (refused(e)) rest(c, e, G_REST, now());
    else if (!got) throw e; else problem = String(e.message || e); // what was read before it failed is kept
  }
  return done();
}

// ---------------------------------------------------------------- Microsoft
const M_SITE = 'https://apply.careers.microsoft.com';
export const MICROSOFT_HOST = 'apply.careers.microsoft.com';
export const microsoftUrl = id => `${M_SITE}/careers/job/${id}`;
export const microsoftId = url => String(url || '').match(/^https?:\/\/apply\.careers\.microsoft\.com\/careers\/job\/(\d{6,})/i)?.[1] || null;
/** The address that gives one role's text (the full-text reader asks it too, src/fulltext.mjs). */
export const microsoftApi = id => `${M_SITE}/api/pcsx/position_details?position_id=${id}&domain=microsoft.com&hl=en`;
const M_REMOTE = '0 days / week in-office – remote'; // the site's own words for it, in its "Work site" filter
const microsoftList = (l, start) => `${M_SITE}/api/pcsx/search?domain=microsoft.com&query=&${l.remote ? `filter_work_site=${encodeURIComponent(M_REMOTE)}&` : l.place ? `location=${encodeURIComponent(l.place)}&` : ''}${l.interns ? 'filter_seniority=Intern&' : ''}start=${start}&sort_by=timestamp`;
const M_SIZE = 10;
const M_STEP = 8;                            // the next page starts two roles early: a role taken down meanwhile moves the rest up
const M_PAUSE = 20e3, M_TEXTS = 1, M_CHECKS = 1, M_IDS = 1500; // three requests a pass at most (a pass every ten minutes)
const M_AGAIN = 90e3;                         // a refused page of the list is asked for once more after this long, then left
const M_REST = { first: 10 * 60e3, most: 6 * 36e5, same: 3 };
const looksJson = s => s.trimStart().startsWith('{');
async function microsoftJson(url) {
  const body = await page(url, looksJson, 'application/json');
  let d; try { d = JSON.parse(body); } catch { throw new Error('Microsoft sent an answer Lookout does not understand; nothing was changed'); }
  return d;
}
/** "India, Telangana, Hyderabad" -> "Hyderabad, Telangana, India", as every other source writes a place. */
export function microsoftPlace(s = '') {
  const parts = String(s).split(',').map(x => x.trim()).filter(Boolean); const real = parts.filter(x => !/^multiple locations$/i.test(x));
  const asWritten = !countryName(real[0]) && !!countryName(real.at(-1)); // ("Mexico City, México" has its country last already)
  if (!asWritten && real.length) real[0] = said(real[0]);
  return `${(asWritten ? [...new Set(real)] : [...new Set(real)].reverse()).join(', ')}${real.length && real.length < parts.length ? ' (multiple locations)' : ''}`;
}
/** The countries of one of Microsoft's roles: the two letters its places in short end with ("Hyderabad, TS, IN"), or their first words. */
const microsoftCountries = p => { const short = countriesOf((p?.standardizedLocations || []).map(t => String(t).split(',').at(-1))); return short.length ? short : [...new Set((p?.locations || []).map(t => countryName(String(t).split(',')[0])).filter(Boolean))]; };
const microsoftPlaces = (list, far) => [...new Set((list || []).map(microsoftPlace).filter(Boolean).map(t => (far ? `Remote, ${t}` : t)))].join('; ');
/**
 * When a role went up. A time on the exact hour or half hour is midnight somewhere: a day written as a time, so it counts as
 * that day, not as a minute (R-4.1-18). Seen: 18:30 UTC (midnight in India) and 08:00 UTC (midnight in Redmond).
 */
export function microsoftPosted(ts) {
  const s = Number(ts); if (!(s > 0)) return { postedAt: null, precision: 'unknown' };
  if (s % 1800) return { postedAt: toIso(s), precision: precisionOf(s) };
  const ahead = (86400 - (s % 86400)) % 86400; // how far ahead of UTC it is midnight there; past 13 hours it is behind instead
  return { postedAt: `${new Date((s + (ahead > 13 * 3600 ? ahead - 86400 : ahead)) * 1000).toISOString().slice(0, 10)}T00:00:00.000Z`, precision: 'date' };
}
/** One role of Microsoft's list as a posting (without its text), or null when it lacks its number or title. */
export function microsoftPosting(p, remote = false) {
  if (!p || !/^\d{6,}$/.test(String(p.id || '')) || !String(p.name || '').trim()) return null;
  return {
    sourceJobId: `microsoft:${p.id}`, title: String(p.name).trim(), company: 'Microsoft', url: microsoftUrl(p.id),
    location: microsoftPlaces(p.locations, remote),
    remote: remote || undefined, description: '', ...microsoftPosted(p.postedTs),
  };
}
/** What one role's own answer adds: its text (with the work site its page names beside it) and how it is employed. */
export function microsoftDetail(d) {
  const x = d?.data || {}; const list = v => (Array.isArray(v) ? v.join(', ') : String(v || ''));
  const text = htmlToText(x.jobDescription || ''), site = list(x.efcustomTextWorkSite);
  return { text: text && site ? `${text}\n\nWork site: ${site}` : text, remote: /\bremote\b/i.test(site) || undefined, typeHint: list(x.efcustomTextEmploymentType), location: microsoftPlaces(x.locations, /\bremote\b/i.test(site)) };
}
const M_LOST = 4 / 3; // it refuses about half the requests for its list, each is made once more: a quarter of the turns come to nothing
/** The time from one turn for a newest page to the next, in the passes that microsoftCareers leaves for it. */
const microsoftTurn = (c, lists) => (askable(c, lists, Date.now()).every(l => prog(c, l).fullAt) ? 2 : 4) * 10 * 60e3;
/** The Sources page's words for how far the slow read has come. */
export const microsoftNote = (c, places = [], left = 0, homes = []) => `Microsoft limits how fast its lists may be read, so Lookout reads one page of 10 at a time. ${listWords('Microsoft', c, places, { homes, step: microsoftTurn(c, listsFor(places)), lost: M_LOST, back: ` back to ${KEEP_DAYS} days ago` })}`;

/**
 * One page of one list a pass, newest first, asked for once more if it is refused; the countries take turns. A list that
 * cannot be read makes room for the next one, and that pass reads no role's own text or page. Once a day
 * every other pass (three in four while a list was never read whole) carries on down a list (`walk`) until its end or roles
 * older than Lookout keeps, which finds anything missed and shows what is still open; a shorter walk follows when the
 * newest page's last role was new. `wants(title)` says whether a role's text is worth asking for: one new role's is read in
 * the pass, and the others keep their place in the full-text reader's queue. `host` is that reader's note on this site
 * ({ last, restUntil }): a refusal to one rests both.
 */
export async function microsoftCareers({ cursor: c = {}, places = [], homes = [], known = () => false, due = () => [], wants = () => true, host = {}, pause = M_PAUSE, again = M_AGAIN, now = Date.now } = {}) {
  const who = 'Microsoft'; const out = [], open = [], gone = []; let problem = '', got = false; carryOver(c); const main = listsFor(places, homes), began = now();
  const done = () => result(out, { open, gone, who, c, now: now(), problem, failed: faults(c, [...main, ...internsOf(c, main)], began) });
  if (host.restUntil > now() && !(c.pauseUntil >= host.restUntil)) { c.pauseUntil = host.restUntil; c.why = 'did not answer or refused when asked for a role’s text'; }
  if (c.pauseUntil > now()) return Object.assign(done(), { idle: true }); // still resting: nothing was asked
  const ask = async url => { host.last = now(); return microsoftJson(url); };
  c.pass = (c.pass || 0) + 1; const front = askable(c, main, now()), lists = [...front, ...internsOf(c, front)];
  const turn = front.every(l => triedAt(c, l)) && (lists.every(l => prog(c, l).fullAt) ? c.pass % 2 === 0 : c.pass % 4 !== 1);
  const further = turn ? furtherOf(c, lists, now()) : null; if (further) prog(c, further).walk ||= { next: 0, all: true, at: now() };
  const read = async l => {
    const L = prog(c, l), down = l === further; L.ids ||= []; const start = down ? L.walk.next : 0;
    let d; try { d = await ask(microsoftList(l, start)); } catch (e) { if (e?.status !== 429) throw e; await sleep(again); d = await ask(microsoftList(l, start)); }
    d = d?.data;
    if (!Array.isArray(d?.positions) || !Number.isFinite(d.count)) throw new Error('Microsoft sent an answer Lookout does not understand; nothing was changed');
    const used = d.appliedFilters || {}; c.refusals = 0;
    const rows = d.positions.map(p => ({ j: microsoftPosting(p, l.remote), at: microsoftCountries(p) })).filter(x => x.j), page = rows.filter(x => isThere(x.at, l)).map(x => x.j);
    // a filter no longer known there, or another place's roles: this is not the list asked for
    if (d.count > 0 && ((l.remote && !(used.workSite || []).includes(M_REMOTE)) || (l.interns && !(used.seniority || []).includes('Intern')) || (!start && rows.length && !page.length))) return void notAsked(L, now(), 'odd');
    L.count = d.count; if (!start) L.at = now(); if (!L.fullAt) L.read = Math.max(L.read || 0, start + d.positions.length);
    const ids = page.map(p => microsoftId(p.url)); open.push(...ids); out.push(...page);
    const had = new Set(L.ids); const fresh = ids.filter(id => !had.has(id));
    const more = start + d.positions.length < d.count && d.positions.length > 0;
    const old = !l.interns && page.length > 0 && page.every(p => p.postedAt && now() - Date.parse(p.postedAt) > KEEP_DAYS * DAY);
    const end = !more || old; if (end) L.cut = old && more; const unseen = ids.length > 0 && !had.has(ids.at(-1)); // the page's last role is new: more may follow
    if (down) { if (end || (!L.walk.all && !unseen)) { if (end) L.fullAt = now(); L.walk = null; } else L.walk.next = start + M_STEP; }
    else if (end) L.fullAt = now();
    else if (!L.walk?.all && now() - (L.fullAt || 0) > DAY) L.walk = { next: M_STEP, all: true, at: now() };
    else if (!L.walk && unseen) L.walk = { next: M_STEP, at: now() };
    L.ids = [...fresh, ...L.ids].slice(0, M_IDS);
  };
  try {
    const { tries } = await firstOf(c, [...(further ? [further] : []), ...turnsOf(c, front, now(), microsoftTurn(c, front)).filter(l => l !== further)], now, read, () => sleep(pause), further); got = true;
    if (tries > 1) return done(); // (a second list was asked for in place of what follows)
    for (const p of [...out].filter(p => !known(p.url, p.title) && wants(p.title)).slice(0, M_TEXTS)) {
      await sleep(pause);
      let got; try { got = microsoftDetail(await ask(microsoftApi(microsoftId(p.url)))); }
      catch (e) { if (refused(e)) throw e; if (isGone(e)) { out.splice(out.indexOf(p), 1); open.splice(open.indexOf(microsoftId(p.url)), 1); } continue; } // taken down since the list was read
      p.description = got.text; if (got.typeHint) p.typeHint = got.typeHint; if (got.remote) p.remote = true;
    }
    const listed = new Set(open);
    for (const id of due(M_CHECKS).filter(x => !listed.has(x))) {
      await sleep(pause);
      const is = await microsoftOpen(id, ask); if (is === true) open.push(id); else if (is === false) gone.push(id);
    }
  } catch (e) {
    if (refused(e)) { rest(c, e, M_REST, now()); host.restUntil = c.pauseUntil; }
    else if (!got) throw e; else problem = String(e.message || e);
  }
  return done();
}
/** Is the role on Microsoft's site? true = open, false = taken down, null = cannot tell. */
async function microsoftOpen(id, ask) {
  let d; try { d = await ask(microsoftApi(id)); } catch (e) { if (isGone(e)) return false; throw e; }
  return String(d?.data?.id || '') === String(id) ? true : null;
}

// ---------------------------------------------------------------- Amazon (experimental)
// Its job search moved to atoz.amazon in 2026, whose robots.txt closes the address that page loads its list from. The
// older amazon.jobs list still answers, with every role's whole text, 100 a page. Its order is mostly, not strictly, the
// newest first, so besides the first page the whole list is read once a day.
const A_LIST = 'https://www.amazon.jobs/en/search.json';
export const amazonUrl = id => `https://atoz.amazon/en-us/jobs/job/${id}`; // where amazon.jobs sends anyone who opens a role
export const amazonId = url => String(url || '').match(/^https?:\/\/(?:(?:www\.)?amazon\.jobs\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?jobs|atoz\.amazon\/(?:[a-z]{2}-[a-z]{2}\/)?jobs\/job)\/(\d{5,})/i)?.[1] || null;
const A_SIZE = 100, A_STEP = 95, A_WALK = 4;  // up to five pages a pass, each starting five roles early (see M_STEP)
const A_PAUSE = 10e3, A_CHECKS = 50;          // and one request that asks after up to 50 roles by number
const A_REST = { first: 6 * 36e5, most: 24 * 36e5 };
const A_MOST = 1e4;                            // the site gives out no more than this of one list, however long it is
// (its rows do not say which are internships, though its filter for them works: is_intern is empty on every row)
// (it has no filter for remote roles: those are found by the word its places use for it, and kept when a place says so)
const amazonList = (l, start) => `${A_LIST}?${l.remote ? 'base_query=Virtual&' : l.place ? `normalized_country_code[]=${ISO3[l.place]}&` : ''}${l.interns ? 'is_intern[]=1&' : ''}result_limit=${A_SIZE}&offset=${start}&sort=recent`;
const amazonAsk = ids => `${A_LIST}?${ids.map(id => `job_id_icims[]=${id}&`).join('')}result_limit=${A_SIZE}`;
async function amazonJson(url) {
  const moved = () => Object.assign(new Error('Amazon no longer gives its list at the address Lookout reads'), { moved: true });
  let body; try { body = await page(url, looksJson, 'application/json'); } catch (e) { throw isGone(e) ? moved() : e; }
  if (!looksJson(body)) throw moved();
  let d; try { d = JSON.parse(body); } catch { }
  if (!d || d.error || !Array.isArray(d.jobs) || !Number.isFinite(d.hits)) throw new Error('Amazon sent an answer Lookout does not understand; nothing was changed');
  return d;
}
/**
 * Amazon's job categories that are plainly other work than computing (R-4.2-11). They settle only a role the rules are not
 * sure of. Not here, because real computing roles are listed under them (1,426 roles read on 24 December 2026): Administrative
 * Support, Corporate Operations, Editorial, Writing, & Content Management (software testers), Facilities, Investigation & Loss
 * Prevention, Business & Merchant Development, Program Management--Non-Tech, Design, Economics, Leadership Development &
 * Training. A category not known here says nothing.
 */
export const AMAZON_OTHER_WORK = new Set(['Fulfillment & Operations Management', 'Fulfillment Associate', 'Fulfillment / Warehouse Associate', 'Supply Chain/Transportation Management',
  'Medical, Health, & Safety', 'Human Resources', 'Buying, Planning, & Instock Management', 'Sales, Advertising, & Account Management', 'Marketing & PR', 'PR', 'Customer Service',
  'Finance & Accounting', 'Procurement', 'Legal', 'Public Policy', 'Audio / Video / Photography Production']);
/** The places of one of Amazon's roles, each a small record of its own. */
const amazonPlaces = j => (Array.isArray(j?.locations) ? j.locations : []).map(l => { try { return typeof l === 'string' ? JSON.parse(l) : l; } catch { return null; } }).filter(Boolean);
/** One role of Amazon's list as a posting, or null when it lacks its number or title. */
export function amazonPosting(j) {
  const id = String(j?.id_icims || ''); if (!/^\d{5,}$/.test(id) || !String(j.title || '').trim()) return null;
  const places = amazonPlaces(j);
  const far = l => l.type === 'VIRTUAL', place = l => [...new Set([far(l) ? 'Remote' : '', l.normalizedCityName || (far(l) ? '' : l.city), l.normalizedStateName, said(l.normalizedCountryName)].filter(Boolean))].join(', ');
  const part = (head, v) => { const t = htmlToText(v || ''); return t ? `${head}\n${t}` : ''; };
  // the date is a day in words ("December  3, 2026"), read as that day wherever this computer is
  const day = Date.parse(`${String(j.posted_date || '').replace(/\s+/g, ' ').trim()} UTC`);
  return {
    sourceJobId: `amazon:${id}`, title: String(j.title).trim(), company: 'Amazon', url: amazonUrl(id),
    location: [...new Set(places.map(place).filter(Boolean))].join('; ') || String(j.normalized_location || j.location || ''),
    remote: places.some(far) ? true : undefined, ...(AMAZON_OTHER_WORK.has(j.job_category) ? { otherWork: j.job_category } : {}),
    typeHint: j.is_intern === true ? 'Internship' : String(j.job_schedule_type || ''),
    description: [htmlToText(j.description || ''), part('Basic qualifications', j.basic_qualifications), part('Preferred qualifications', j.preferred_qualifications)].filter(Boolean).join('\n\n'),
    postedAt: Number.isFinite(day) ? new Date(day).toISOString() : null, precision: Number.isFinite(day) ? 'date' : 'unknown',
  };
}
/** The Sources page's words for how much of Amazon's lists has been read. */
export const amazonNote = (c, places = [], left = 0, homes = []) => `${left ? `${n(left)} role${left === 1 ? '' : 's'} left out: Lookout was not sure ${left === 1 ? 'it is' : 'they are'} computing work, and Amazon lists ${left === 1 ? 'it' : 'them'} under other work, such as sales or warehouses. ` : ''}${listWords('Amazon', c, places, { homes, most: A_MOST, far: 'roles with the word “Virtual”' })} Amazon has no list of its remote roles, so Lookout searches for “Virtual”, its word for them, and keeps the roles placed there.`;
/** The first page of one list each pass, the countries in turn, and once a day the rest of each (`walk`), a few pages a pass. */
export async function amazonCareers({ cursor: c = {}, places = [], homes = [], due = () => [], pause = A_PAUSE, now = Date.now } = {}) {
  const who = 'Amazon'; const out = new Map(), open = [], gone = []; let problem = '', got = false; carryOver(c); const main = listsFor(places, homes), began = now();
  const done = () => result([...out.values()], { open, gone, who, c, now: now(), problem, failed: faults(c, [...main, ...internsOf(c, main)], began) });
  if (c.pauseUntil > now()) return Object.assign(done(), { idle: true }); // still resting: nothing was asked
  const read = async (l, start) => {
    const L = prog(c, l); if (l.place && !ISO3[l.place]) { notAsked(L, now(), 'unknown'); return true; } // (no code to ask by)
    const d = await amazonJson(amazonList(l, start));
    if (l.interns && d.hits >= A_MOST) { notAsked(L, now(), 'odd'); return true; } // the filter is no longer known there: these are not its internships
    const all = d.jobs.map(x => ({ j: amazonPosting(x), at: countriesOf(amazonPlaces(x).map(p => p.normalizedCountryCode)) })).filter(x => x.j), rows = all.filter(x => isThere(x.at, l)).map(x => x.j);
    if (d.jobs.length && !all.length) throw new Error('Amazon sent an answer Lookout does not understand; nothing was changed');
    if (!start && all.length && !rows.length) { notAsked(L, now(), 'odd'); return true; }
    for (const j of rows) { if (j.remote || !l.remote) out.set(j.url, j); open.push(amazonId(j.url)); }
    L.count = d.hits; if (!start) L.at = now(); if (!L.fullAt) L.read = Math.max(L.read || 0, start + d.jobs.length);
    const end = !d.jobs.length || start + d.jobs.length >= d.hits || start + A_STEP + A_SIZE > A_MOST; // was that the end of the list?
    if (end) Object.assign(L, { fullAt: now(), walk: null, cut: !l.interns && start + d.jobs.length < d.hits && d.jobs.length > 0 });
    return end;
  };
  try {
    const { l: front, tries } = await firstOf(c, turnsOf(c, askable(c, main, now()), now()), now, l => read(l, 0), () => sleep(pause)); got = true;
    for (let i = tries - 1; i < A_WALK; i++) {
      const lists = askable(c, main, now()), l = furtherOf(c, [...lists, ...internsOf(c, lists)].filter(x => !(prog(c, x).failed?.at >= began)), now()); if (!l) break; const L = prog(c, l); L.walk ||= { next: l === front ? A_STEP : 0, at: now() };
      await sleep(pause); const r = await one(c, l, now, () => read(l, L.walk.next), true); if (r.ok && !r.got) L.walk.next += A_STEP;
    }
    const listed = new Set(open), ask = due(A_CHECKS).filter(id => !listed.has(id)), sure = open[0];
    if (ask.length && sure) { // asked together with a role just seen open: without that one in it, the answer is not believed
      await sleep(pause); const got = new Set((await amazonJson(amazonAsk([sure, ...ask]))).jobs.map(j => String(j?.id_icims)));
      if (got.has(sure) && [...got].every(id => id === sure || ask.includes(id))) for (const id of ask) (got.has(id) ? open : gone).push(id);
    }
    c.refusals = 0;
  } catch (e) {
    if (refused(e)) rest(c, e, A_REST, now());
    else if (!got) throw e; else problem = String(e.message || e);
  }
  return done();
}

// ---------------------------------------------------------------- Apple (experimental)
// Its pages carry their data inside them: the list 20 roles a page with only the start of each text, a role's own page
// with all of it.
const P_SITE = 'https://jobs.apple.com/en-us'; // its English pages; every country's roles are on them
export const APPLE_HOST = 'jobs.apple.com';
export const appleId = url => String(url || '').match(/^https?:\/\/jobs\.apple\.com\/[a-z]{2}-[a-z]{2,4}\/details\/(\d{6,})/i)?.[1] || null;
/** A role's page. The site's own links add the place's code and the title; the number alone is sent on to that page. */
export const appleUrl = (id, ref = '', slug = '') => `${P_SITE}/details/${/^\d+-\d+$/.test(ref) ? ref : id}${/^[\w-]+$/.test(slug) ? `/${slug}` : ''}`;
// A country is asked for by name and code: its three letters, and a C after them where a city already has those ("IND" is
// Indianapolis, so India is "INDC"). The page says which place it understood, so a wrong one is noticed and the other tried.
const appleList = (l, code, p) => `${P_SITE}/search?${l.remote ? 'homeOffice=true&' : l.place ? `location=${l.place.toLowerCase().replace(/ /g, '-')}-${code}&` : ''}${l.interns ? 'team=internships-STDNT-INTRN&' : ''}sort=newest&page=${p}`;
const P_SIZE = 20, P_WALK = 2, P_TEXTS = 3, P_CHECKS = 1, P_PAUSE = 20e3; // up to seven requests a pass (a pass every 30 minutes)
const P_REST = { first: 6 * 36e5, most: 24 * 36e5 };
const P_DATA = 'window.__staticRouterHydrationData = JSON.parse(';
/** The data one of Apple's pages carries (a JSON text inside a quoted one), or null. */
export function appleData(html) {
  const from = String(html).indexOf(P_DATA) + P_DATA.length; if (from < P_DATA.length || html[from] !== '"') return null;
  let p = from + 1; while (p < html.length && html[p] !== '"') p += html[p] === '\\' ? 2 : 1;
  try { return JSON.parse(JSON.parse(html.slice(from, p + 1)))?.loaderData || null; } catch { return null; }
}
const applePage = async url => appleData(await page(url, s => s.includes(P_DATA), 'text/html')) || {};
/** One role's own page as data (the full-text reader asks for it too, src/fulltext.mjs). */
export async function appleRole(url) {
  const x = (await applePage(url)).jobDetails?.jobsData;
  if (!x?.positionId) throw new Error('Apple sent an answer Lookout does not understand; nothing was changed');
  return x;
}
// ("Home Office" is Apple's word for a role done from home, in the place it names)
const applePlaces = (list, far) => [...new Set((list || []).map(l => [...new Set([far ? 'Remote' : '', l?.level === 1 ? '' : l?.city || l?.name, l?.stateProvince, said(l?.countryName)].filter(Boolean))].join(', ')).filter(Boolean))].join('; ');
const applePosted = v => { const at = v && !Number.isNaN(Date.parse(v)) ? toIso(v) : null; return { postedAt: at, precision: at ? precisionOf(v) : 'unknown' }; };
/**
 * One role of Apple's list as a posting (without its text), or null when it lacks its number or title. On the roles Apple
 * keeps open all year ("managed pipeline") the list writes the moment it was asked as the date: no date, then.
 */
export function applePosting(r) {
  const id = String(r?.positionId || ''); if (!/^\d{6,}$/.test(id) || !String(r.postingTitle || '').trim()) return null;
  return {
    sourceJobId: `apple:${id}`, title: String(r.postingTitle).trim(), company: 'Apple', url: appleUrl(id, r.reqId, r.transformedPostingTitle),
    location: applePlaces(r.locations, r.homeOffice === true), remote: r.homeOffice === true ? true : undefined, description: '',
    ...applePosted(r.managedPipelineRole ? null : r.postDateInGMT),
  };
}
/** What a role's own page adds: the whole text, and the real date of a role that is open all year. */
export function appleDetail(x) {
  const part = (head, v) => { const t = htmlToText(v || ''); return t ? `${head}\n${t}` : ''; };
  let dates = []; if (x?.managedPipelineRole) try { dates = Object.values(JSON.parse(x.postingPostLocationData)).flatMap(o => Object.values(o)).map(o => o.postingDate).filter(v => !Number.isNaN(Date.parse(v))).sort((a, b) => Date.parse(a) - Date.parse(b)); } catch { }
  return {
    text: [part('Summary', x?.jobSummary), part('Description', x?.description), part('Responsibilities', x?.responsibilities), part('Minimum Qualifications', x?.minimumQualifications), part('Preferred Qualifications', x?.preferredQualifications)].filter(Boolean).join('\n\n'),
    location: applePlaces(x?.locations, x?.homeOffice === true), remote: x?.homeOffice === true || undefined, ...applePosted(x?.managedPipelineRole ? dates[0] : x?.postDateInGMT),
  };
}
/** The Sources page's words for how much of Apple's lists has been read. */
export const appleNote = (c, places = [], left = 0, homes = []) => [listWords('Apple', c, places, { homes, unit: 'entries', back: ` back to ${KEEP_DAYS} days ago` }), places.length && 'Apple lists a role once for each of its places.'].filter(Boolean).join(' ');
/**
 * The first page of one list each pass, the countries in turn, and once a day the rest of each (`walk`), two pages a pass,
 * to its end or to roles older than Lookout keeps. New roles worth it (`wants`) have their text read, a few a pass; the others keep their place in
 * the full-text reader's queue. `host` is that reader's note on this site: a refusal to one rests both.
 */
export async function appleCareers({ cursor: c = {}, places = [], homes = [], known = () => false, due = () => [], wants = () => true, host = {}, pause = P_PAUSE, now = Date.now } = {}) {
  const who = 'Apple'; const out = new Map(), open = [], gone = []; let problem = '', asked = 0, got = false; carryOver(c); const main = listsFor(places, homes), began = now();
  const done = () => result([...out.values()], { open, gone, who, c, now: now(), problem, failed: faults(c, [...main, ...internsOf(c, main)], began) });
  if (host.restUntil > now() && !(c.pauseUntil >= host.restUntil)) { c.pauseUntil = host.restUntil; c.why = 'did not answer or refused when asked for a role’s text'; }
  if (c.pauseUntil > now()) return Object.assign(done(), { idle: true }); // still resting: nothing was asked
  const ask = async (get, url) => { if (asked++) await sleep(pause); host.last = now(); return get(url); };
  const read = async (l, p) => {
    const L = prog(c, l), codes = c.codes ||= {}, code = l.place && (codes[l.place] ||= ISO3[l.place]); if (l.place && !code) { notAsked(L, now(), 'unknown'); return true; } // (no code to ask by)
    let d; try { d = (await ask(applePage, appleList(l, code, p))).search; } catch (e) { throw isGone(e) ? Object.assign(new Error('Apple no longer gives its list at the address Lookout reads'), { moved: true }) : e; }
    const rows = Array.isArray(d?.searchResults) ? d.searchResults : null, every = (rows || []).map(x => ({ j: applePosting(x), at: countriesOf((x?.locations || []).map(p => String(p?.countryID || '').replace('iso-country-', ''))) })).filter(x => x.j);
    const page = every.filter(x => isThere(x.at, l)).map(x => x.j);
    if (!rows || !Number.isFinite(d.totalRecords) || (rows.length && !every.length)) throw new Error('Apple sent an answer Lookout does not understand; nothing was changed');
    const elsewhere = !!l.place && !(d.filters?.locations || []).some(x => x.code === code && x.level === 1);
    // the page is about something else: another place, a place it does not know, or every role
    if (elsewhere) { if (code.length === 3) { codes[l.place] = `${code}C`; return read(l, p); } delete codes[l.place]; notAsked(L, now(), 'unknown'); return true; }
    if ((l.remote && page.length && !page.some(j => j.remote)) || (l.interns && page.length && !(d.filters?.teams || []).some(x => x.code === 'INTRN')) || (p === 1 && every.length && !page.length)) { notAsked(L, now(), 'odd'); return true; }
    for (const j of page) { if (l.interns) j.typeHint = 'Internship'; const had = out.get(appleId(j.url)); if (had) had.location = joinPlaces(had.location, j.location); else out.set(appleId(j.url), j); open.push(appleId(j.url)); }
    L.count = d.totalRecords; if (p === 1) L.at = now(); if (!L.fullAt) L.read = Math.max(L.read || 0, (p - 1) * P_SIZE + rows.length);
    const dated = page.filter(j => j.postedAt), old = !l.interns && dated.length > 0 && dated.every(j => now() - Date.parse(j.postedAt) > KEEP_DAYS * DAY);
    const last = !rows.length || (p - 1) * P_SIZE + rows.length >= d.totalRecords, end = last || old; // the end, or as far back as Lookout keeps roles?
    if (end) Object.assign(L, { fullAt: now(), walk: null, cut: !last });
    return end;
  };
  try {
    const { l: front, tries } = await firstOf(c, turnsOf(c, askable(c, main, now()), now()), now, l => read(l, 1), async () => { }); got = true; // (each request waits its own turn, in ask)
    for (let i = tries - 1; i < P_WALK; i++) {
      const lists = askable(c, main, now()), l = furtherOf(c, [...lists, ...internsOf(c, lists)].filter(x => !(prog(c, x).failed?.at >= began)), now()); if (!l) break; const L = prog(c, l); L.walk ||= { next: l === front ? 2 : 1, at: now() };
      const r = await one(c, l, now, () => read(l, L.walk.next), true); if (r.ok && !r.got) L.walk.next++;
    }
    for (const [id, j] of [...out].filter(([, j]) => !known(j.url, j.title) && wants(j.title)).slice(0, P_TEXTS)) {
      let got; try { got = appleDetail(await ask(appleRole, j.url)); }
      catch (e) { if (refused(e)) throw e; if (isGone(e)) { out.delete(id); open.splice(0, open.length, ...open.filter(x => x !== id)); } continue; } // taken down since the list was read
      j.description = got.text; j.location = joinPlaces(j.location, got.location); if (got.remote) j.remote = true; if (!j.postedAt && got.postedAt) Object.assign(j, { postedAt: got.postedAt, precision: got.precision });
    }
    const listed = new Set(open);
    for (const id of due(P_CHECKS).filter(x => !listed.has(x))) {
      try { if (String((await ask(appleRole, appleUrl(id))).positionId) === id) open.push(id); } catch (e) { if (!isGone(e)) throw e; gone.push(id); }
    }
    c.refusals = 0;
  } catch (e) {
    if (refused(e)) { rest(c, e, P_REST, now()); host.restUntil = c.pauseUntil; }
    else if (!got) throw e; else problem = String(e.message || e);
  }
  return done();
}

/** The Sources page's words for what of a careers site is read, for these countries as they are now; '' for other sources. */
export function careersNote(source, c, places = [], leftOut = [], homes = []) {
  const say = { 'google-careers': googleNote, 'microsoft-careers': microsoftNote, 'amazon-careers': amazonNote, 'apple-careers': appleNote }[source];
  if (!say || !c?.pass && !c?.lists && !c?.count) return ''; // (nothing read yet)
  carryOver(c); return say(c, places, (typeof leftOut === 'function' ? leftOut() : leftOut).map(u => ID_OF[source](`https://${u}`)).filter(id => Date.now() - (c.seen?.[id] || 0) < 3 * DAY).length, homes); // (left out, and shown by the site lately)
}

// ---------------------------------------------------------------- roles their employer took down
// A role no list has shown for this long is asked after by its number. Microsoft's whole list takes a while to read, and
// Amazon's and Apple's take a few hours once a day.
export const CHECK_AFTER = { 'google-careers': DAY, 'microsoft-careers': 2 * DAY, 'amazon-careers': 1.25 * DAY, 'apple-careers': 1.25 * DAY };
const ID_OF = { 'google-careers': googleId, 'microsoft-careers': microsoftId, 'amazon-careers': amazonId, 'apple-careers': appleId };
/** The numbers a role has on this site, from its links (a copy on a list can bring a second one, so it may be several). */
const idsOf = (job, source) => [...new Set([job.url, job.applyUrl, ...(job.urls || [])].map(ID_OF[source] || (() => null)).filter(Boolean))];
/** Do two postings carry different numbers of one careers site? Then they are two openings, however alike their titles. */
export const otherOpening = (a, b) => Object.keys(ID_OF).some(site => { const A = idsOf(a, site), B = idsOf(b, site); return A.length > 0 && B.length > 0 && !A.some(id => B.includes(id)); });
const isFrom = (job, source) => (job.sources || []).some(s => s.source === source);
/** Up to `count` roles of this source to look at again, the ones in a pipeline first and then the longest unseen. */
export function dueChecks(jobs, source, c, count, { tracked = () => false, now = Date.now() } = {}) {
  const seen = c.seen || {}, down = c.down || {}; const list = [];
  for (const j of jobs) {
    if (j.closedAt || !isFrom(j, source)) continue;
    for (const id of idsOf(j, source)) {
      if (down[id]) continue;
      const last = Math.max(seen[id] || 0, Date.parse(j.firstSeen) || 0); if (now - last < (CHECK_AFTER[source] || DAY)) continue;
      list.push([tracked(j.id) ? last - 90 * DAY : last, id]);
    }
  }
  return list.sort((a, b) => a[0] - b[0]).slice(0, count).map(x => x[1]);
}
/**
 * Record what a pass saw and say what follows: { close, reopen, shown }, lists of stored roles (`shown`: the site has them now). A role is closed when every
 * number it has on this site is gone, so one of two joined postings going away closes nothing.
 */
export function settleChecks(jobs, source, c, { openIds = [], goneIds = [] } = {}, now = Date.now()) {
  const seen = c.seen ||= {}, down = c.down ||= {};
  for (const id of openIds) { seen[id] = now; delete down[id]; }
  for (const id of goneIds) down[id] = now;
  const close = [], reopen = [], shown = []; const opened = new Set(openIds), went = new Set(goneIds);
  if (opened.size || went.size) for (const j of jobs) {
    if (!isFrom(j, source)) continue; const ids = idsOf(j, source);
    const here = ids.some(id => opened.has(id)); if (here) shown.push(j);
    if (j.closedAt) { if (here) reopen.push(j); }
    else if (ids.some(id => went.has(id)) && ids.every(id => down[id])) close.push(j);
  }
  for (const m of [seen, down]) for (const id of Object.keys(m)) if (now - m[id] > (KEEP_DAYS + 5) * DAY) delete m[id];
  return { close, reopen, shown };
}
