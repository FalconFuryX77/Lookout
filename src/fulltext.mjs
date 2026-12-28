// Reading the posting text Lookout never fetched (RULES.md R-4.1-02, build step 16).
//
// About a quarter of stored roles hold under 300 characters of their own text: a community list gives a title, a link
// and "Category: software"; SmartRecruiters' list endpoint gives a department name; YC's company page gives a few
// fields. Their skills, years, place and level are then "not read". When such a role's link is a posting on a
// careers platform Lookout already reads through its public, documented interface, this reads that one posting's
// text through the same interface, in the background and politely:
//   - one queue, newest and most relevant first (computing yes or unsure; in or near the person's country when one is
//     set; internships and entry roles first), never a role outside computing or one taken down;
//   - a few requests a minute per host (READ_GAP_MS), a daily cap (DAILY_CAP), a host that answers "too many" or fails
//     rests (HOST_REST, doubling), and every request goes through the guarded fetch the rest of Lookout uses;
//   - a note on each role tried ({ at, r, n, via }) so nothing is retried in a loop: a read, a gone posting, a short
//     text or a bot check is never tried again; a failure is tried again after a day, then three, then given up.
// No sign-in, no bot-check workaround, no headless browser, and nothing from a site whose terms forbid automated
// reading (YC's pages and Wellfound are left out; see what the routes below cover), except Apple's careers site while the
// person has that experimental source switched on (`allowed`).
import { getText, htmlToText } from './util.mjs';
import { readPosting, hasOwnText, TEXT_READ } from './posting.mjs';
import { APPLE_HOST, MICROSOFT_HOST, appleDetail, appleRole, microsoftApi, microsoftDetail } from './careers.mjs';
import { mayWorkIn, REGIONS } from '../public/countries.mjs';

export const READ_GAP_MS = 20e3;            // per host: three requests a minute at most
// Microsoft's site often says "try again later" (src/careers.mjs): a wider gap, and a shorter first rest. Apple's is an
// experimental source: a wider gap, and a long rest at the first refusal.
export const SLOW_HOSTS = { [MICROSOFT_HOST]: { gap: 3 * 60e3, rest: 10 * 60e3 }, [APPLE_HOST]: { gap: 60e3, rest: 6 * 36e5 } };
export const DAILY_CAP = 1500;              // requests a day, all hosts together
export const RETRY_DAYS = [1, 3];           // a failed read is tried again after a day, then after three; then given up
const HOST_REST = [30 * 60e3, 6 * 36e5];    // a host that says "too many" or fails rests 30 minutes, doubling up to 6 hours
const BOARD_KEEP_MS = 10 * 60e3;            // a whole board read for one role serves its other roles for 10 minutes
const BLOCKED = /captcha|Just a moment|cf-chl|Security Check|Access denied|verify you are human|Enable JavaScript and cookies/i;
const DAY = 864e5;

// ---------------------------------------------------------------- routes: a posting link -> its public interface
// Each: the provider, the link it reads, and the request that gives that one posting's text. `board`: the request
// gives a whole board and `pick` finds the posting in it (Ashby and Workable publish no single-posting interface).
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
// (a board on Greenhouse's EU site is read through the same API host: checked by hand on 2026-12-11)
const ROUTES = [
  { provider: 'greenhouse', re: /^https?:\/\/(?:job-boards|boards)(?:\.eu)?\.greenhouse\.io\/([A-Za-z0-9_-]+)\/jobs\/(\d+)/i,
    api: m => `https://boards-api.greenhouse.io/v1/boards/${m[1]}/jobs/${m[2]}` },
  { provider: 'greenhouse', re: /^https?:\/\/(?:job-boards|boards)(?:\.eu)?\.greenhouse\.io\/embed\/job_app\?(?:[^#]*&)?for=([A-Za-z0-9_-]+)&(?:[^#]*&)?token=(\d+)/i,
    api: m => `https://boards-api.greenhouse.io/v1/boards/${m[1]}/jobs/${m[2]}` },
  { provider: 'lever', re: new RegExp(`^https?://jobs(\\.eu)?\\.lever\\.co/([A-Za-z0-9_.-]+)/(${UUID})`, 'i'),
    api: m => `https://api${m[1] ? '.eu' : ''}.lever.co/v0/postings/${m[2]}/${m[3]}` },
  { provider: 'ashby', re: new RegExp(`^https?://jobs\\.ashbyhq\\.com/([A-Za-z0-9_.%-]+)/(${UUID})`, 'i'),
    api: m => `https://api.ashbyhq.com/posting-api/job-board/${m[1]}`, board: true, pick: (d, m) => (d.jobs || []).find(j => String(j.id || '').toLowerCase() === m[2].toLowerCase() || String(j.jobUrl || '').toLowerCase().includes(m[2].toLowerCase())) },
  { provider: 'workable', re: /^https?:\/\/apply\.workable\.com\/([A-Za-z0-9_-]+)\/j\/([A-Z0-9]{6,12})/i,
    api: m => `https://apply.workable.com/api/v1/widget/accounts/${m[1]}?details=true`, board: true, pick: (d, m) => (d.jobs || []).find(j => String(j.shortcode || '').toUpperCase() === m[2].toUpperCase()) },
  { provider: 'smartrecruiters', re: /^https?:\/\/(?:jobs|careers)\.smartrecruiters\.com\/([A-Za-z0-9_-]+)\/(\d{6,})/i,
    api: m => `https://api.smartrecruiters.com/v1/companies/${m[1]}/postings/${m[2]}` },
  { provider: 'oracle', re: /^https?:\/\/([a-z0-9-]+\.fa(?:\.[a-z0-9-]+)*\.oraclecloud\.com)\/hcmUI\/CandidateExperience\/[a-z]{2}(?:-[A-Z]{2})?\/sites\/([A-Za-z0-9_]+)\/job\/(\d+)/i,
    api: m => `https://${m[1].toLowerCase()}/hcmRestApi/resources/latest/recruitingCEJobRequisitionDetails?expand=all&onlyData=true&finder=ById;Id=%22${m[3]}%22,siteNumber=${m[2]}` },
  // Workday only on myworkdaysite.com: its other domain (myworkdayjobs.com) answers automated requests with a security
  // check (src/ats.mjs), so roles linked there are not read
  { provider: 'workday', re: /^https?:\/\/((?:wd\d+\.)?myworkdaysite\.com)\/(?:[a-z]{2}-[A-Z]{2}\/)?recruiting\/([A-Za-z0-9_-]+)\/([A-Za-z0-9_-]+)(\/job\/[^?#]+)/i,
    api: m => `https://${m[1].toLowerCase()}/wday/cxs/${m[2]}/${m[3]}${m[4]}` },
  // Microsoft's own careers site (src/careers.mjs, which shares this host's rest with this reader)
  { provider: 'microsoft', re: /^https?:\/\/apply\.careers\.microsoft\.com\/careers\/job\/(\d{6,})/i, api: m => microsoftApi(m[1]) },
  // Apple's own careers site: the role's page itself (its data is inside it), only while that experimental source is on
  { provider: 'apple', re: /^https?:\/\/jobs\.apple\.com\/[a-z]{2}-[a-z]{2,4}\/details\/\d{6,}/i, api: m => m.input.split(/[?#]/)[0] },
];
export const TEXT_PROVIDERS = [...new Set(ROUTES.map(r => r.provider))];
const linksOf = job => [...new Set([job.url, job.applyUrl, ...(job.urls || []), ...(job.sources || []).map(s => s.url)].filter(Boolean).map(String))];

/**
 * Where one role's posting text can be read: { provider, api, host, link, board, pick, m }, or null. `boardOf(company,
 * provider)` may name a company's Greenhouse board, for a link on the company's own site that carries "gh_jid".
 * `allowed(host)` says whether a site may be asked now (an experimental source that is off may not).
 */
export function textRoute(job, { boardOf, allowed = () => true } = {}) {
  const links = linksOf(job);
  for (const link of links) for (const r of ROUTES) {
    const m = link.match(r.re); if (!m) continue;
    const api = r.api(m), host = new URL(api).hostname.toLowerCase(); if (!allowed(host)) continue;
    return { provider: r.provider, api, host, link, board: !!r.board, pick: r.pick, m };
  }
  if (boardOf) for (const link of links) {
    const id = link.match(/[?&]gh_jid=(\d+)/)?.[1]; const b = id && boardOf(job.company, 'greenhouse');
    if (b) { const api = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(b)}/jobs/${id}`; return { provider: 'greenhouse', api, host: 'boards-api.greenhouse.io', link, board: false, m: null }; } // (an employer's site that embeds its Greenhouse board)
  }
  return null;
}

// ---------------------------------------------------------------- the text each interface gives
const plain = s => htmlToText(String(s || ''));
const block = (head, body) => { const t = plain(body).trim(); return t ? `${head}\n${t}` : ''; };
/** The posting's text from one interface's answer (for a board, the posting already picked), and its location. */
export function textFrom(provider, d) {
  if (!d || typeof d !== 'object') return { text: '' };
  if (provider === 'greenhouse') return { text: plain(d.content), location: d.location?.name || '' };
  if (provider === 'lever') return { text: [d.descriptionPlain || plain(d.description), ...(d.lists || []).map(l => `${l.text}\n${plain(l.content)}`), d.additionalPlain || plain(d.additional)].filter(Boolean).join('\n\n'), location: d.categories?.location || '' };
  if (provider === 'ashby') return { text: d.descriptionPlain || plain(d.descriptionHtml), location: d.location || '' };
  if (provider === 'workable') return { text: [plain(d.description), block('Requirements', d.requirements), block('Benefits', d.benefits)].filter(Boolean).join('\n\n'), location: [d.city, d.state, d.country].filter(Boolean).join(', ') };
  if (provider === 'smartrecruiters') {
    // the company's part goes under a heading the section reader knows as the company's (R-4.1-01); the closing
    // "additional information" is mostly benefits and equal-opportunity words, so it goes under one too
    const s = d.jobAd?.sections || {};
    const text = [block('About the Company', s.companyDescription?.text), block('Job Description', s.jobDescription?.text), block('Qualifications', s.qualifications?.text), block('Additional Information and Benefits', s.additionalInformation?.text)].filter(Boolean).join('\n\n');
    const l = d.location || {};
    return { text, location: [l.city, l.region, l.country].filter(Boolean).join(', ') };
  }
  if (provider === 'oracle') { const x = d.items?.[0] || {}; return { text: [x.ExternalDescriptionStr, x.ExternalResponsibilitiesStr, x.ExternalQualificationsStr].filter(Boolean).map(plain).join('\n\n'), location: x.PrimaryLocation || '' }; }
  if (provider === 'microsoft') { const { text, location, remote } = microsoftDetail(d); return { text, location, remote }; }
  if (provider === 'apple') { const { text, location, remote } = appleDetail(d); return { text, location, remote }; }
  if (provider === 'workday') { const i = d.jobPostingInfo || {}; return { text: plain(i.jobDescription), location: i.location || '' }; }
  return { text: '' };
}

// ---------------------------------------------------------------- which roles, in what order
/** Does this role still lack its posting's text (under 300 characters of its own)? */
export const lacksText = job => !hasOwnText(job);
const isEarly = j => j.type === 'Internship' || j.type === 'Apprenticeship' || j.level === 'Intern' || j.level === 'Entry';
/** 0 in or near a country the person may work in, 1 not known (or no country on the profile), 2 only elsewhere. */
export function placeRank(job, work = []) {
  if (!work.length) return 1;
  const pl = readPosting(job).pl || []; if (!pl.length) return 1;
  const may = c => work.some(h => mayWorkIn(h, c));
  if (pl.some(p => (p.c && may(p.c)) || (p.g && (REGIONS[p.g] || []).some(may)))) return 0;
  return pl.some(p => p.c || p.g) && !pl.some(p => p.r && !p.c && !p.g) ? 2 : 1;
}
/** Is a role due for a try now, given its note? */
export function due(note, now = Date.now()) {
  if (!note) return true;
  if (note.r !== 'failed') return false;            // read, gone, short or a bot check: never again
  const n = note.n || 1; if (n > RETRY_DAYS.length) return false;
  return now - Date.parse(note.at || 0) >= RETRY_DAYS[n - 1] * DAY;
}

/**
 * The background reader. deps: { jobs() the stored roles, work() the countries the person may work in ([] for none),
 * boardOf(company, provider), allowed(host) whether a site may be asked now, restUntil(host) until when everything in
 * Lookout leaves it alone (src/hosts.mjs), or 0, get(url) the request (returns the parsed JSON; throws with .status on an HTTP error),
 * apply(job, { text, location, via }) stores the text and reads the role again, note(job) after any change to a role's
 * note, state the saved counters ({ day, requests, read, hosts }), paused() the person's pause switch, now(), log() }.
 */
export class TextReader {
  constructor(deps) {
    this.d = { now: Date.now, log: () => { }, paused: () => false, work: () => [], boardOf: () => '', allowed: () => true, restUntil: () => 0, note: () => { }, gap: READ_GAP_MS, cap: DAILY_CAP, ...deps };
    this.d.state ||= {}; this.boards = new Map(); this.list = null; this.builtAt = 0; this.busy = false;
  }
  get state() { const s = this.d.state; const day = new Date(this.d.now()).toISOString().slice(0, 10); if (s.day !== day) { s.day = day; s.requests = 0; s.read = 0; } s.hosts ||= {}; return s; }
  /** Every role that lacks text, has a route and is due, in the order they are read. */
  candidates() {
    const now = this.d.now(); const work = this.d.work() || []; const out = [];
    for (const j of this.d.jobs()) {
      if (j.closedAt || j.cs === false || !due(j.textFetch, now) || !lacksText(j)) continue;
      const route = textRoute(j, this.d); if (!route) continue;
      const t = Date.parse(j.postedAt || j.firstSeen || 0) || 0;
      out.push({ j, route, key: [placeRank(j, work), isEarly(j) ? 0 : 1, -t] });
    }
    return out.sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1] || a.key[2] - b.key[2]);
  }
  /** Counts for Settings: roles without text, how many of those a route can read, how many were read today. */
  counts() {
    let lacking = 0, readable = 0;
    for (const j of this.d.jobs()) { if (j.closedAt || j.cs === false || !lacksText(j)) continue; lacking++; if (textRoute(j, this.d) && due(j.textFetch, this.d.now())) readable++; }
    const s = this.state;
    return { lacking, readable, readToday: s.read || 0, requestsToday: s.requests || 0, cap: this.d.cap, paused: !!this.d.paused() };
  }
  hostFree(host, now) { if (this.d.restUntil(host)) return false; const h = this.state.hosts[host]; return !h || ((now - (h.last || 0) >= (SLOW_HOSTS[host]?.gap || this.d.gap)) && now >= (h.restUntil || 0)); }
  /** Read at most one posting: the first in the queue whose host may be asked now. Returns what happened, or null. */
  async step() {
    if (this.busy || this.d.paused()) return null;
    const s = this.state; if (s.requests >= this.d.cap) return null;
    const now = this.d.now();
    if (!this.list || now - this.builtAt > 5 * 60e3 || !this.list.length) { this.list = this.candidates(); this.builtAt = now; }
    const i = this.list.findIndex(c => this.hostFree(c.route.host, now) || (c.route.board && this.fresh(c.route.api, now)));
    if (i < 0) return null;
    const { j, route } = this.list.splice(i, 1)[0];
    if (j.closedAt || !lacksText(j) || !due(j.textFetch, now) || !this.d.allowed(route.host)) return null; // changed since the queue was built
    this.busy = true;
    try { return await this.read(j, route); } finally { this.busy = false; }
  }
  fresh(api, now) { const b = this.boards.get(api); return !!b && now - b.at < BOARD_KEEP_MS; }
  async read(j, route) {
    const now = this.d.now(); const s = this.state; const h = s.hosts[route.host] ||= {};
    const tries = (j.textFetch?.n || 0) + 1;
    const note = (r, extra = {}) => { j.textFetch = { at: new Date(now).toISOString(), r, n: tries, via: route.provider, ...extra }; this.d.note(j); return { id: j.id, r, via: route.provider }; };
    let data;
    try {
      if (route.board && this.fresh(route.api, now)) data = this.boards.get(route.api).data;
      else {
        h.last = now; s.requests++;
        data = await this.d.get(route.api);
        if (route.board) { this.boards.set(route.api, { at: now, data }); if (this.boards.size > 50) this.boards.delete(this.boards.keys().next().value); }
      }
      h.fails = 0; h.restUntil = 0;
    } catch (e) {
      const st = e?.status || 0;
      // the platform asked everything in Lookout to slow down: that is not about this role, which keeps its turn
      if (e?.resting || (st === 429 && this.d.restUntil(route.host))) { this.list?.unshift({ j, route }); return { id: j.id, r: 'later', via: route.provider }; }
      if (st === 404 || st === 410) return note('gone');
      if (e?.blocked || BLOCKED.test(String(e?.message || ''))) { h.restUntil = now + HOST_REST[1]; return note('blocked'); }
      // too many requests, a server error or no answer: the host rests, the role is tried again later
      h.fails = (h.fails || 0) + 1; h.restUntil = now + Math.min(HOST_REST[1], (SLOW_HOSTS[route.host]?.rest || HOST_REST[0]) * 2 ** (h.fails - 1));
      this.d.log(`posting text: ${route.host} ${st ? `answered ${st}` : 'did not answer'}; resting until ${new Date(h.restUntil).toISOString().slice(11, 16)} UTC`);
      return note('failed', { why: st ? `HTTP ${st}` : String(e?.message || e).slice(0, 80) });
    }
    const posting = route.board ? route.pick(data, route.m) : data;
    if (!posting) return note('gone'); // no longer on its board
    const got = textFrom(route.provider, posting);
    if (String(got.text || '').replace(/\s+/g, ' ').trim().length < TEXT_READ) return note('short');
    this.d.apply(j, { ...got, via: route.provider });
    s.read = (s.read || 0) + 1;
    return note('read');
  }
}

/** The request the reader makes in the app: Lookout's own name, JSON, the guarded fetch (via util's getText). */
export async function getPostingJson(url) {
  if (new URL(url).hostname === APPLE_HOST) { try { return await appleRole(url); } catch (e) { if (e.check) e.blocked = true; throw e; } } // a page with its data inside
  const { body } = await getText(url, { conditional: false, timeout: 20000, headers: { accept: 'application/json' } });
  const t = String(body || '').trimStart();
  if (!t.startsWith('{') && !t.startsWith('[')) { const e = new Error(BLOCKED.test(t.slice(0, 4000)) ? 'asked for a browser check; not read' : 'did not answer with the posting'); if (BLOCKED.test(t.slice(0, 4000))) e.blocked = true; else e.status = 0; throw e; }
  return JSON.parse(t);
}
