// Lookout — local, near-real-time startup job scanner.
// Polls job sources + company ATS boards on short intervals, links funding news to companies,
// deduplicates across sources, and pushes matches to your phone via ntfy.
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store, DEFAULT_FILTER_SETS, MAX_AGE_DAYS, followCountry, isHomeView } from './src/store.mjs';
import { JOB_SOURCES, genericListAdapter } from './src/sources.mjs';
import { harvestBoards, discoverGithubLists, afterFailure, afterSuccess, isGone, MOST_WAIT, MOST_WAIT_LIST, boardInterval, inspectList, boardAllowed, EXPERIMENTAL, WELLFOUND_GAP } from './src/discovery.mjs';
import { FUNDING_FEEDS, fetchFundingFeed, fetchRecentYc, fetchYcHiring, guessWebsite, parseHeadline } from './src/funding.mjs';
import { hosts, ROUND_FOR } from './src/hosts.mjs';
import { boardHost, boardPrefix, fetchBoard, detectAts, detectInText, ATS_PROVIDERS } from './src/ats.mjs';
import { discoverContacts, websiteFor, NOT_COMPANY_SITES } from './src/contacts.mjs';
import { testPush, securityPush, needsPush, resolveChannel, loudLevel, DEFAULT_LOUDNESS, cleanLoudness, parseQuiet } from './src/notify.mjs';
import { AlertPacer, DEFAULT_DAILY, dailyLimit } from './src/pacing.mjs';
import { unitKey } from './src/dedupe.mjs';
import { APPLE_HOST, EMPLOYER_SOURCES, EXPERIMENTAL_CAREERS, MICROSOFT_HOST, careersNote, closedCompany, closedSite, fromEmployer, dueChecks, settleChecks } from './src/careers.mjs';
import { LINKEDIN_ALERT_MAX_MIN, checkPosting, linkedinId } from './src/linkedin.mjs';
import { readDoc, parseResume, SKILL_BOUND } from './src/resume.mjs';
import { entriesFor } from './public/person.mjs';
import { matches, matcher, effectiveTime, fundStageOf, normCo, mentionsIn, fit, renameFilters, companyAliases, AGENCY } from './public/filters.mjs';
import { enrich, inferType, readSkills } from './src/enrich.mjs';
import { normCompany, cleanCompany } from './src/dedupe.mjs';
import { outreachPrompt } from './public/outreach.mjs';
import { assessListing } from './src/doubt.mjs';
import { diffListing } from './src/listing.mjs';
import { findNiches, recordNicheDays } from './src/niches.mjs';
import { setVocab, cleanTitle } from './src/taxonomy.mjs';
import { fetchBoardList, fetchVocab, latestRelease, newer, REPO, whyFailed } from './src/updates.mjs';
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { tuningService, tidyOverlay, blankOverlay, mergeVocab, skillOverlayOf } from './src/tuning.mjs';
import { namedEmployer, sameRole, boardSlugs, linkRank, bestLink, isShortLink, followRedirects, REPOSTER } from './src/root.mjs';
import { pool, domainOf, canonicalUrl, exportHttpValidators, importHttpValidators, clearHttpValidators } from './src/util.mjs';
import { scanLinks, sortLinks } from './src/scan.mjs';
import { githubTarget as githubTargetOf } from './src/github.mjs';
import { weighSkills } from './src/evidence.mjs';
import { findBrowsers, pickBrowser, openBrowser } from './src/browser.mjs';
import { agentApi, APPLY_DEFAULTS } from './src/agent.mjs';
import { applySender, systemOpener } from './src/applysend.mjs';
import { guardFetch } from './src/netguard.mjs';
import { TextReader, getPostingJson, textRoute, due as textDue } from './src/fulltext.mjs';
import { INVESTORS, EXPERIMENTAL_INVESTORS, INVESTOR_EVERY, INVESTOR_GAP, investorAllowed, readInvestor, newCompanies } from './src/investors.mjs';
import { recordFunding, recordRole, recordBoard } from './src/history.mjs';
import { candidates, baseRates, trackPredictions, scorecard, WINDOW, MIN_N } from './src/predict.mjs';
import { extractSkills, skillInfo, addSkillWords, setSkillOverlay } from './public/skills.mjs';
import { makeAi, GEMINI_MODELS, DEFAULT_MODEL, DEFAULT_BUDGET, validModel, dayKey } from './src/ai.mjs';
import { FitEngine, decideAlerts, editFit, RULE_SAID, FIT_FIELDS, KINDS, fitHash, readPosting, roleCountries } from './src/fit.mjs';
import { sectionOf, orderKey, compareKeys, RULES, NOT_OPEN, languageName } from './public/outcome.mjs';
import { countryName, EVERY_OTHER, workPlaces } from './src/countries.mjs';
import { reputationService } from './src/reputation.mjs';
import { roleRunService } from './src/rolerun.mjs';
import { formHandsService, FORM_TOOLS } from './src/formhands.mjs';
import { cvTemplateService } from './src/cvtemplate.mjs';
import { CV_SHOW } from './src/cv.mjs';
import { MODES as CV_MODES, cvSourceService } from './src/cvpicks.mjs';
import { makeRunner } from './src/runagent.mjs';
import { pathToFileURL } from 'node:url';
import dgram from 'node:dgram';
import { forwardedBy, clientAddress, cleanTunnelUrl, tunnelHostOf, makeLockout, checkReach } from './src/tunnel.mjs';
import { makeTunnelRunner, tunnelProgramFor } from './src/tunnelrun.mjs';
import { yoursService } from './src/yourrules.mjs';
import { textOf } from './public/yours.mjs';
import { agentSettings } from './src/agentsettings.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const EXIT_KEY = process.env.LOOKOUT_EXIT_KEY || ''; delete process.env.LOOKOUT_EXIT_KEY; // (not handed on to an agent or a tunnel started from here)
// "Only roles mentioning" and "Hide roles mentioning" read the whole posting, which only the scanner has.
const fullText = j => `${j.title} ${j.company} ${j.location || ''} ${j.specialty || ''} ${(j.skills || []).map(x => x.name || x).join(' ')} ${j.description || ''}`;
const fullMention = (j, t) => mentionsIn(fullText(j), t);
const PORT = Number(process.env.PORT || 4173);
let HOST = process.env.HOST || '127.0.0.1';
const HOST_FIXED = !!process.env.HOST; // started with HOST set: that decides who can reach Lookout, not the switch in Settings
const DATA_DIR = process.env.LOOKOUT_DATA || path.join(ROOT, 'data');
// Test mode (npm test): LOOKOUT_OFFLINE=1 runs the app on made-up data with nothing polled and no request leaving
// this computer, so a test can never send an alert or read a real site.
const OFFLINE = process.env.LOOKOUT_OFFLINE === '1';
// Every request the scanner makes is kept on the public internet: an address from a listing or a short link that
// points at this computer or the local network is refused, at every redirect hop (src/netguard.mjs). So is a careers
// site that is an experimental source, while its switch is off; `switches` gives them once the settings are read.
let switches = () => ({});
globalThis.fetch = guardFetch(globalThis.fetch, { closed: (host, how) => closedSite(host, switches(), how) });
if (OFFLINE) {
  const local = u => { try { return ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(String(u?.url || u)).hostname); } catch { return false; } };
  const realFetch = globalThis.fetch;
  globalThis.fetch = (u, o) => local(u) ? realFetch(u, o) : Promise.reject(new Error('offline (test mode)'));
  const refuse = () => { throw new Error('offline (test mode)'); };
  https.get = refuse; https.request = refuse;
}
const APP_VERSION = (() => { try { return JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version; } catch { return '0'; } })();
// Words that mark computing work beyond the built-in ones: the copy shipped with the app, and the newer one from
// GitHub (data/vocab.json). Read before the roles are, so a new niche is recognised from the first moment.
// The update carries computing words, words for other professions and physical trades, refinements, and new skills
// (RULES.md R-4.2-13, R-4.1-08); a word in two lists is used in neither, and a word under 3 letters is refused.
// This installation's own words on top (data/vocab-overlay.json): what tuning reviews added or took away
// (src/tuning.mjs), read with the rest so the roles are labelled with them from the first moment.
const OVERLAY_FILE = path.join(DATA_DIR, 'vocab-overlay.json');
function vocabBase() {
  const all = { computing: [], notComputing: [], physical: [], refine: [], skills: [] };
  for (const f of [path.join(ROOT, 'starter', 'vocab.json'), path.join(DATA_DIR, 'vocab.json')]) {
    try {
      const v = JSON.parse(readFileSync(f, 'utf8')); if (v?.lookout !== 'vocab') continue;
      for (const k of Object.keys(all)) if (Array.isArray(v[k])) all[k].push(...v[k]);
      if (Array.isArray(v.computingTitleWords)) all.computing.push(...v.computingTitleWords);
    } catch { }
  }
  return all;
}
const readOverlay = () => { try { return tidyOverlay(JSON.parse(readFileSync(OVERLAY_FILE, 'utf8'))); } catch { return blankOverlay(); } };
function writeOverlay(ov) { const tmp = `${OVERLAY_FILE}.tmp`; writeFileSync(tmp, JSON.stringify({ lookout: 'vocab-overlay', ...tidyOverlay(ov) }, null, 1)); renameSync(tmp, OVERLAY_FILE); }
function loadVocab() {
  const all = vocabBase(); const ov = readOverlay();
  const r = setVocab(mergeVocab(all, ov)); addSkillWords(all.skills); setSkillOverlay(skillOverlayOf(ov));
  if (r.dropped.length) console.log(`vocabulary: ${r.dropped.length} ${r.dropped.length === 1 ? 'word is' : 'words are'} in two lists and ${r.dropped.length === 1 ? 'was' : 'were'} not used: ${r.dropped.join(', ')}`);
  if (r.refused.length) console.log(`vocabulary: refused (too short or not a plain phrase): ${r.refused.join(', ')}`);
  // the key changes when either changes, so the stored roles are labelled again (src/store.mjs relabel)
  const hasOv = Object.values(ov).some(l => l.length);
  return crypto.createHash('sha1').update(JSON.stringify(hasOv ? [all, ov] : all)).digest('base64').slice(0, 12);
}
const store = new Store(DATA_DIR);
store.vocabKey = loadVocab();
await store.load();
store.prune(); // before the first page load: roles past their time, or outside the fields kept, never show
const S = store.state;
const catchUpUntil = store.repaired ? Date.now() + 30 * 60e3 : 0;
store.state.settings.appUrl = `http://127.0.0.1:${PORT}`;
// LinkedIn is an experimental source since 3.0.0 (2026-12-12; EXPERIMENTAL.md): a new copy has no searches and the switch
// off. A copy saved before then that has LinkedIn searches keeps reading them, as switched on by the person (said once in
// the log); one whose searches were empty stays off. Known by the switch being absent from the saved settings.
const linkedinUnset = !(S.settings.experimental && typeof S.settings.experimental === 'object' && 'linkedin' in S.settings.experimental);
const linkedinBefore = linkedinUnset && Array.isArray(S.settings.linkedinSearches) && S.settings.linkedinSearches.some(x => x?.keywords);
S.settings.linkedinSearches ||= [];
S.settings.discover ??= true;          // find new boards and lists on its own
S.settings.pace ||= 'auto';            // auto | saver | slow
S.settings.offSources ||= [];          // sources switched off by hand
S.settings.browser ||= 'auto';         // which installed browser reads JavaScript-heavy pages: auto | none | an id | a path
if (!HOST_FIXED && S.settings.lan === true) HOST = '0.0.0.0'; // Settings → Other devices: also answer phones and tablets on this network (they need the link)
S.settings.githubToken ||= '';         // optional: lifts GitHub's 60-requests-an-hour limit for "Scan my links"
// Experimental sources, off unless switched on in Settings: reading them goes against the site's terms of use, so each
// person decides for themselves (EXPERIMENTAL.md). ycSite: YC company pages on ycombinator.com. wellfound: Wellfound company pages.
const EXP_KEYS = ['linkedin', 'ycSite', 'wellfound', ...Object.keys(EXPERIMENTAL_CAREERS), ...EXPERIMENTAL_INVESTORS]; // the last are investor portfolio pages whose terms forbid automated reading
const EXP_LABEL = k => EXPERIMENTAL_CAREERS[k]?.name || (k === 'linkedin' ? 'LinkedIn' : k === 'ycSite' ? 'YC company pages' : k === 'wellfound' ? 'Wellfound' : `${INVESTORS.find(v => v.id === k)?.name || k} portfolio page`);
// sources in the scheduler that are experimental: read only while their switch is on (the switch is the source's own id)
const EXP_SOURCES = new Set(['linkedin', ...Object.keys(EXPERIMENTAL_CAREERS)]);
const sourceAllowed = id => !EXP_SOURCES.has(id) || S.settings.experimental?.[id] === true;
// Profiles saved before the structured entries (R-4.4-03): read once from their text lines; nothing else is touched.
// Entries saved before they had ids get them now: each line's place, the id tailored CVs saved before then name.
for (const pr of [S.settings.profile, ...(S.profiles || []).map(e => e.profile)]) if (pr && typeof pr === 'object' && (!pr.entries || !pr.entries.next)) { pr.entries = entriesFor(pr, pr.entries); store.touch(); }
S.settings.experimental = Object.fromEntries(EXP_KEYS.map(k => [k, S.settings.experimental?.[k] === true]));
switches = () => S.settings.experimental;
if (linkedinUnset) store.touch(); // the switch is saved from now on, so this is decided once
if (linkedinBefore) {
  S.settings.experimental.linkedin = true;
  console.log(new Date().toISOString().slice(11, 19), 'experimental: LinkedIn stays on: this copy had LinkedIn searches before LinkedIn became a source you switch on (Settings, Sources, Experimental sources)');
}
const experimentalOffMessage = provider => provider === 'yc' ? 'Reading YC company pages is an experimental source that is switched off. Turn it on in Settings → Sources → Experimental sources.' : 'Reading Wellfound is an experimental source that is switched off. Turn it on in Settings → Sources → Experimental sources.';
// ---------------------------------------------------------------- who may talk to the scanner
// Lookout listens on this computer, so any web page open in your browser can try to reach it. Three rules:
//  1. The request must be addressed to this computer by address (localhost / an IP), never by a domain
//     name. That stops "DNS rebinding", where a website points its own domain at 127.0.0.1 to read your data.
//  2. Changes must come from Lookout's own pages. A request another website's page sends is refused.
//  3. Other devices (a phone on your Wi-Fi) and the browser extension need a key. Keys are made here and
//     shown in Settings; they never leave this computer except where you paste them.
S.settings.extKey ||= crypto.randomBytes(18).toString('base64url');    // pairs the browser extension
S.settings.deviceKey ||= crypto.randomBytes(18).toString('base64url'); // opens Lookout on your other devices
const IP_LITERAL = /^(?:\d{1,3}(?:\.\d{1,3}){3}|\[[0-9a-f:.]+\])$/i;
const isLoopbackHost = h => ['127.0.0.1', 'localhost', '[::1]'].includes(h);
const isLoopbackAddr = a => /^(?:::ffff:)?127\.|^::1$/.test(a || '');
const hostOf = req => String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
const cookieKey = req => (String(req.headers.cookie || '').match(/(?:^|;\s*)lk_key=([\w-]+)/) || [])[1] || '';
const bearer = req => (String(req.headers.authorization || '').match(/^Bearer\s+([\w-]+)$/i) || [])[1] || '';
const sameKey = (a, b) => !!a && !!b && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
// ---- reaching Lookout from anywhere, through the person's own tunnel (src/tunnel.mjs; Settings → Other devices)
// Lookout bundles no tunnel. The person runs one (Cloudflare Tunnel, ngrok...; Lookout can start their ngrok for them,
// see tunnelRun below) pointed at this port and pastes its public
// https address here. A tunnel client on this computer hands every request over from 127.0.0.1, so the socket cannot
// tell a stranger from this computer. A request therefore counts as FROM OUTSIDE when it is addressed to any name other
// than this computer's own (127.0.0.1, localhost, ::1, or one of its network addresses), or when it carries any header
// a tunnel or proxy adds (forwardedBy). Outside requests are treated like another device on the network (the device
// key is required) and the routes that are only for this computer refuse them, with the key or without it.
S.settings.tunnelUrl = cleanTunnelUrl(S.settings.tunnelUrl).url || ''; // '' or a cleaned https origin
const tunnelHost = () => tunnelHostOf(S.settings.tunnelUrl);
const isOutside = req => !!forwardedBy(req.headers) || !(isLoopbackHost(hostOf(req)) || lanAddresses().includes(hostOf(req)));
/** This computer itself: from its own loopback address, and not passed on by a tunnel or proxy. */
const isLocalReq = req => isLoopbackAddr(req.socket?.remoteAddress) && !isOutside(req);
/** Lookout's own page: the Origin a browser sends is this address, or the tunnel's. */
const ownOrigin = req => { const o = req.headers.origin; return !!o && (o === `http://${req.headers.host}` || (!!S.settings.tunnelUrl && o === S.settings.tunnelUrl)); };
// Routes for this computer only. From outside they are refused even with the device key: the agent connector and its
// key, the switches and keys in Settings → Other devices and Browser extension (and the tunnel address itself), the
// settings for Lookout starting the person's agent, and the backup (it holds every key and token in one file).
// /api/settings refuses two of its fields from outside: the browser Lookout runs (a program path) and agent contact details.
const HERE_ONLY = [/^\/api\/agent\//, /^\/api\/connect\/(key|disconnect)$/, /^\/api\/access(\/|$)/, /^\/api\/agent-runs\/settings$/, /^\/api\/backup$/, /^\/api\/shutdown$/];
const hereOnly = p => HERE_ONLY.some(r => r.test(p));
const locks = makeLockout({ onChange: () => broadcast('access', {}) });
/** A wrong key from outside: counted (as a hash, never written down), and the start of a block is logged without it. */
function wrongKey(req, k) {
  if (!k) return; const addr = clientAddress(req.headers, req.socket?.remoteAddress);
  const started = locks.fail(addr, k);
  if (started === 'everyone') log('outside access: locked for an hour after too many wrong keys (Settings, Other devices, Unlock)');
  else if (started === 'address') log(`outside access: ${addr} refused for 15 minutes after 5 wrong keys`);
  if (started) warnOutside();
}
/** An outside request refused for want of a valid key: counted; past MANY_MISSES in an hour the person is told. */
const missed = () => { if (locks.miss() === 'many') { log('outside access: more than 200 requests without the key in the last hour'); warnOutside(); } };
// Telling the person (decided 2026-12-11): when either lock starts, or too many requests without the key
// arrive in an hour, once an hour at most: a push at High to the open profile's own ntfy channel (never the key, never a
// link), and a notice on this computer (a toast, and a line in Settings → Other devices until dismissed) with a "Make a
// new link" button. Lookout never makes the new link by itself: that would sign the person's own phone out while they
// are away from this computer, with no way back in until they return. The person decides.
let outsideWarning = null, lastWarnAt = 0;
function warnOutside() {
  if (Date.now() - lastWarnAt < 60 * 60e3) return; lastWarnAt = Date.now();
  const st = locks.state(); const n = (x, one, many) => `${x.toLocaleString('en-US')} ${x === 1 ? one : many}`;
  const title = 'Someone is trying to get into your Lookout';
  const body = `In the last hour, ${n(st.wrongThisHour, 'wrong key was', 'wrong keys were')} tried and ${n(st.missesThisHour, 'request', 'requests')} without the key reached Lookout from outside.`
    + (st.locked ? ' Lookout stopped answering from outside for an hour.' : st.addressesBlocked ? ` ${n(st.addressesBlocked, 'visitor is', 'visitors are')} refused for 15 minutes.` : '')
    + ' Make a new link in Settings, Other devices. Your own phone will need the new link.';
  outsideWarning = { at: new Date().toISOString(), title, body };
  log('outside access: the person was warned'); broadcast('access', { warning: true });
  securityPush(S.settings, { title, body }).then(r => { if (r.skipped) log(`outside access: no phone alert (${r.skipped})`); }).catch(e => log('outside access: the phone alert was not sent', e.message));
}
// Does the tunnel address lead here? Lookout asks for its own open /api/ext/hello through it, with a one-time value it
// then looks for among the requests arriving (src/tunnel.mjs, checkReach). 8 seconds at most; the result is kept.
let reach = { state: '', detail: '', at: 0, url: '' }; let reachNonce = '', reachSaw = null;
function checkTunnel() {
  const url = S.settings.tunnelUrl; if (!url) return Promise.resolve(reach);
  if (reach.running) return reach.running;
  reachNonce = crypto.randomBytes(12).toString('base64url'); reachSaw = null;
  const running = checkReach(url, { fetch: globalThis.fetch, nonce: reachNonce, saw: () => reachSaw })
    .catch(() => ({ state: 'down', detail: 'the check failed' }))
    .then(r => {
      reachNonce = ''; if (S.settings.tunnelUrl !== url) return reach; // removed or changed meanwhile
      if (r.state !== reach.state) log(`tunnel address: ${r.state === 'reachable' ? 'reachable' : r.state === 'unsafe' ? 'reachable, but the tunnel hides that requests come from outside' : `not answering (${r.detail})`}`);
      reach = { ...r, at: Date.now(), url }; broadcast('access', {}); return reach;
    });
  reach = { ...reach, running }; return running;
}
/** What Settings → Other devices shows about the tunnel and outside access (this computer only: the link holds the key). */
const tunnelAccess = () => ({ port: PORT, tunnel: S.settings.tunnelUrl ? { url: S.settings.tunnelUrl, link: `${S.settings.tunnelUrl}/?key=${S.settings.deviceKey}`,
  state: reach.url === S.settings.tunnelUrl && reach.state ? reach.state : 'checking', detail: reach.url === S.settings.tunnelUrl ? reach.detail : '', checkedAt: reach.at ? new Date(reach.at).toISOString() : null } : null, outside: locks.state(), warning: outsideWarning, run: tunnelRun.state() });
// Lookout starts the person's own ngrok for the saved address (src/tunnelrun.mjs; Settings → Other devices, "Start my
// tunnel when Lookout opens"), after it is listening, and stops it when it exits. The switch is the person's alone
// (src/agentsettings.mjs, PERSON_ONLY): S.settings.tunnelStart, true or false once decided. It is switched on the first
// time an ngrok address is saved, and once for an ngrok address saved before the switch existed; after that it stays as
// the person set it. Without an ngrok address it is not set at all (off).
if (typeof S.settings.tunnelStart !== 'boolean') { if (tunnelProgramFor(S.settings.tunnelUrl)) { S.settings.tunnelStart = true; store.touch(); } else delete S.settings.tunnelStart; }
const tunnelRun = makeTunnelRunner({ url: () => S.settings.tunnelUrl, on: () => S.settings.tunnelStart === true, port: PORT, log: (...a) => log(...a),
  reach: async () => (await checkTunnel()).state, onChange: () => broadcast('access', {}), onRunning: () => setTimeout(() => checkTunnel(), 2000).unref() });
/** null when the request may go ahead, otherwise [status, message]. */
function guard(req, p, url) {
  const host = hostOf(req);
  if (!isLoopbackHost(host) && !(HOST !== '127.0.0.1' && IP_LITERAL.test(host)) && !(tunnelHost() && host === tunnelHost())) return [403, 'Open Lookout at http://127.0.0.1:' + PORT];
  const outside = isOutside(req);
  if (outside) { const r = locks.refused(clientAddress(req.headers, req.socket?.remoteAddress)); if (r) { missed(); return r; } }
  // A person's own AI agent (mcp/server.mjs) and the `lookout connect` command: this computer only, and never a web
  // page (a browser always adds Origin or Sec-Fetch-* headers, which these programs never send). The agent needs its key.
  if (p.startsWith('/api/agent/') || p === '/api/connect/key') {
    if (outside || !isLoopbackAddr(req.socket?.remoteAddress) || !isLoopbackHost(host)) return [403, 'The agent connector only answers on this computer.'];
    if (req.headers.origin || req.headers['sec-fetch-site'] || req.headers['sec-fetch-mode']) return [403, 'Refused: the agent connector does not answer web pages.'];
    if (p === '/api/connect/key') return null;
    if (!sameKey(bearer(req), S.settings.agentKey)) return [401, 'Lookout does not know this agent key. Run "lookout connect" again (Lookout, Settings, AI, Connect your agent shows the command).'];
    agent.noteSeen(req); return null;
  }
  const ext = p.startsWith('/api/ext/');
  if (ext) { // the browser extension: its own origin, its own key, its own few endpoints
    if (p === '/api/ext/hello') return null;
    if (sameKey(bearer(req), S.settings.extKey)) return null;
    if (outside) { missed(); wrongKey(req, bearer(req)); } // counted first, so a warning this starts includes this request
    return [401, 'The extension is not paired with this Lookout. Paste the pairing key from Lookout → Settings → Browser extension.'];
  }
  if (outside || !isLoopbackAddr(req.socket?.remoteAddress)) { // another device on your network, or anyone through a tunnel
    // any one of the keys sent may be the right one: a phone with an old cookie can still open a new link
    const keys = [cookieKey(req), bearer(req), url.searchParams.get('key') || ''].filter(Boolean);
    if (!keys.some(k => sameKey(k, S.settings.deviceKey))) {
      if (outside) { missed(); for (const k of keys) wrongKey(req, k); }
      return [401, 'This Lookout only opens on other devices with its link. Open Settings → Other devices on the computer running Lookout.'];
    }
  }
  if (outside && hereOnly(p)) return [403, 'Only on the computer running Lookout. This part of Lookout never answers through a tunnel.'];
  if (!['GET', 'HEAD'].includes(req.method)) {
    const origin = req.headers.origin; const site = req.headers['sec-fetch-site'];
    if (origin ? !ownOrigin(req) : site === 'cross-site') return [403, 'Refused: this request came from another website.'];
  }
  return null;
}
// home Wi-Fi addresses (192.168.x, then 10.x) first: 172.x is often a virtual adapter (WSL, Hyper-V) a phone cannot reach
const lanRank = a => a.startsWith('192.168.') ? 0 : a.startsWith('10.') ? 1 : 2;
// The address this computer really uses to reach the network comes first of all: a virtual adapter (VirtualBox's
// 192.168.56.1, say) looks like home Wi-Fi by its number, and a phone can never reach it. Asking the system which
// address it would send from (a UDP socket "connected" to a documentation address: no packet is sent) tells them apart.
let routedLan = '';
function findRoutedLan() {
  try {
    const s = dgram.createSocket('udp4'); s.on('error', () => { try { s.close(); } catch { } });
    s.connect(53, '192.0.2.1', () => { try { const a = s.address().address; routedLan = a && !a.startsWith('127.') && a !== '0.0.0.0' ? a : ''; } catch { routedLan = ''; } try { s.close(); } catch { } });
  } catch { routedLan = ''; }
}
findRoutedLan(); setInterval(findRoutedLan, 60000).unref();
const lanList = () => Object.entries(os.networkInterfaces()).flatMap(([name, l]) => (l || []).filter(i => i && i.family === 'IPv4' && !i.internal).map(i => ({ address: i.address, name, routed: i.address === routedLan })))
  .sort((a, b) => (b.routed - a.routed) || (lanRank(a.address) - lanRank(b.address)));
const lanAddresses = () => lanList().map(x => x.address);
/** Lookout's address for a phone on this network while Other devices is on, else ''. Never with the device key: a phone
 *  that opened the device link once keeps the key in its cookie (lk_key), and pushes pass through an ntfy server. */
// With a tunnel address set, that address instead: it works at home and away (still never with the key).
const phoneBase = () => S.settings.tunnelUrl || lanBase();
const lanBase = () => { if (HOST === '127.0.0.1' || HOST === 'localhost') return ''; const a = HOST !== '0.0.0.0' && IP_LITERAL.test(HOST) ? HOST : lanAddresses()[0]; return a ? `http://${a}:${PORT}` : ''; };
// How often to check, by level. Auto keeps the adaptive 1-60 minute ladder; the others stretch that same
// ladder so the busiest boards are checked at the level's fastest pace and the quietest at its slowest.
const PACE = { saver: [30 * 60e3, 2 * 36e5], slow: [6 * 36e5, 24 * 36e5] };
function paced(ms) {
  const p = PACE[S.settings.pace]; if (!p) return ms;
  const t = Math.min(1, Math.max(0, Math.log(ms / 60e3) / Math.log(60)));   // 1 min .. 60 min -> 0 .. 1
  return Math.max(ms > 36e5 ? ms : 0, Math.round(p[0] * Math.pow(p[1] / p[0], t)));
}
const TIER_MS = { '1 min': 60e3, '2 min': 120e3, '3 min': 180e3, '10 min': 600e3, '15 min': 900e3, '30 min': 1800e3, '60 min': 3600e3, 'backing off': 6 * 36e5 };
const fmtDur = ms => ms < 36e5 ? `${Math.round(ms / 6e4)} min` : ms >= 6 * 36e5 || ms % 36e5 === 0 ? `${Math.round(ms / 36e5)} h` : `${(ms / 36e5).toFixed(1)} h`;
S.boards ||= {}; S.dynamicSources ||= []; S.discoveryLog ||= []; S.blockedCompanies ||= []; S.history ||= {};
S.discoveryLog = S.discoveryLog.filter(l => l.text !== '0 boards and 0 lists').map(l => { // 2.4.1 logged imports that added nothing, and "and 0 lists"
  const m = l.kind === 'source' && /^(\d+) boards and (\d+) lists$/.exec(l.text || ''); if (!m) return l;
  const [b, n] = [Number(m[1]), Number(m[2])];
  return { ...l, text: [b && `${b.toLocaleString('en-US')} board${b === 1 ? '' : 's'}`, n && `${n} list${n === 1 ? '' : 's'}`].filter(Boolean).join(' and ') };
});
// Profiles: several people (or several résumés) on one computer. The open profile's saved views, pipeline,
// blocked companies and profile live in the usual places; the others wait in S.profiles until switched to.
// Alerts keep going out for every profile's views, open or not.
if (!Array.isArray(S.profiles) || !S.profiles.length) { S.profiles = [{ id: 'p1', label: S.settings.profile?.name || 'Me' }]; S.activeProfile = 'p1'; }
if (!S.profiles.some(p => p.id === S.activeProfile)) S.activeProfile = S.profiles[0].id;
// What else a profile keeps for itself: where its phone alerts go (ntfy server, topic, token), its quiet hours, its
// desktop notices, and whether Best match learns from its pipeline. The open profile's are in S.settings, where they
// always were; the others wait in their entry's `own`. The scanner itself (sources, pace, which fields are kept,
// LinkedIn searches) is one for the whole computer, because every profile reads the same pool of roles.
// Alerts come from the rules' outcome (a Fit, src/fit.mjs) and from the saved views' bells, both (R-4.8-01).
// Applying (src/agent.mjs), also the profile's own: applyMode ('ask' Ask me first, or 'auto' Apply for me), and Apply
// for me's limits (only a role that fits by the rules may be sent): applyDaily (a day), applyFirstN (the first N always come to
// the person), applyPaused. loudness: how loud each kind of push is (src/notify.mjs, Settings → Phone alerts → How loud).
// alertDaily: how many alerts with sound a day, at most (src/pacing.mjs, R-4.8-07; 3 unless changed, 0 for no limit).
const OWN_KEYS = ['ntfyServer', 'ntfyTopic', 'ntfyToken', 'quietHours', 'alertDaily', 'desktopNotify', 'learn', 'loudness', ...Object.keys(APPLY_DEFAULTS)];
const ownOf = src => Object.fromEntries(OWN_KEYS.map(k => [k, src?.[k]]).filter(([, v]) => v !== undefined));
const blankOwn = () => ({ ntfyServer: 'https://ntfy.sh', ntfyTopic: '', ntfyToken: '', quietHours: '', alertDaily: DEFAULT_DAILY, desktopNotify: false, learn: true, loudness: { ...DEFAULT_LOUDNESS }, ...APPLY_DEFAULTS });
// Until 2.5 every profile's alerts went to the one channel in Settings. Profiles that exist already keep doing that
// until someone changes them (each gets a copy); a profile made from now on starts with no channel of its own.
for (const p of S.profiles) if (p.id !== S.activeProfile && !p.own) { p.own = ownOf(S.settings); store.touch(); }
// Smart alerts are on by default, for profiles that exist already too: the AI (or, with no key, the rules) decides.
// 2.5's alertFloor ('apply' or 'consider') is gone: "consider" no longer alerts, and For you shows near roles by default.
for (const o of [S.settings, ...S.profiles.map(p => p.own).filter(Boolean)]) {
  for (const [k, v] of Object.entries(APPLY_DEFAULTS)) o[k] ??= v;
  // "Only tell me about roles that fit my profile" is gone (R-4.8-01): Lookout's own alerts and the bells both send
  if ('smartAlerts' in o) { delete o.smartAlerts; store.touch(); }
  o.alertDaily = dailyLimit(o.alertDaily);
  // the approved rule book (2026-12-11): the 0 to 100 match number is gone (D1), and with it the alert threshold, the
  // Apply for me minimum, and "What to show me", "Who decides" and "Alert me for": a Fit by the rules is what alerts and
  // what Apply for me may send, and For you shows fits and close calls
  for (const k of ['chooser', 'show', 'alertFor', 'matchFloor', 'applyMinScore']) if (k in o) { delete o[k]; store.touch(); }
  // a step of ntfy's five-step scale per kind (2026-12-11): the old Silent, Short buzz and Long buzz become Low, Default and High
  { const was = JSON.stringify(o.loudness); o.loudness = cleanLoudness(o.loudness); if (JSON.stringify(o.loudness) !== was) store.touch(); }
  if ('alertFloor' in o) { delete o.alertFloor; store.touch(); }
}
// ...and so does a saved view's own loudness, in every profile
for (const list of [S.filterSets, ...S.profiles.map(p => p.filterSets)]) for (const f of Array.isArray(list) ? list : []) {
  if (f && f.loud && f.loud !== loudLevel(f.loud)) { f.loud = loudLevel(f.loud); store.touch(); }
}
// ---------------------------------------------------------------- AI (src/ai.mjs): the person's own Gemini key
// The key is one for the computer, like the GitHub token: kept in the data file, never returned by any route, sent
// only to Google in a request header. Model and daily request limit are the computer's too.
S.settings.geminiKey ||= ''; if (!validModel(S.settings.aiModel)) S.settings.aiModel = DEFAULT_MODEL; S.settings.aiBudget ??= DEFAULT_BUDGET;
// Gemini no longer reads résumés, and no AI judges roles: the old yes to résumé reading and the stored verdicts go
if ('aiResumeOk' in S.settings) { delete S.settings.aiResumeOk; store.touch(); }
if (S.fitVerdicts && Object.keys(S.fitVerdicts).length) store.touch();
delete S.fitVerdicts;
S.aiUsage ||= {}; S.aiCache ||= {}; S.fitCounts ||= {};
// LOOKOUT_TEST_SEARCH (test mode only): a stand-in for Gemini with Google Search, so the window's reputation states can be
// shown without a request leaving the computer (tests/fake-gemini.mjs). The fit engine still sees no AI.
const testSearch = OFFLINE && process.env.LOOKOUT_TEST_SEARCH ? (await import(pathToFileURL(process.env.LOOKOUT_TEST_SEARCH).href)).default : null;
const ai = makeAi({ config: () => ({ key: S.settings.geminiKey, model: S.settings.aiModel, budget: S.settings.aiBudget }), ledger: { usage: S.aiUsage, cache: S.aiCache }, offline: OFFLINE, onChange: () => store.touch(), searchProvider: testSearch });
/** Every profile as the fit engine sees it; the open one's profile and alert settings live in S.settings. */
const allProfiles = () => S.profiles.map(e => e.id === S.activeProfile ? { id: e.id, label: e.label, profile: S.settings.profile, own: S.settings, entry: e, open: true } : { id: e.id, label: e.label, profile: e.profile, own: { ...blankOwn(), ...e.own }, entry: e, open: false });
const openProfile = () => allProfiles().find(p => p.open);
/** The countries the people on this computer live in, then those they may also work in: the careers sites are read for these. */
/** The countries somebody on this computer lives in: their lists come ahead of those where someone may also work (src/careers.mjs). */
const theirHomes = () => [...new Set(allProfiles().map(p => countryName(p.profile?.country)).filter(Boolean))];
const theirCountries = () => { const all = allProfiles().map(p => p.profile || {}); return [...new Set([...all.map(p => countryName(p.country)), ...all.flatMap(p => (p.mayWorkIn || []).map(countryName))].filter(Boolean))]; };
/** Each profile's starting view follows the country that profile names (R-4.6-15), whoever set it: asked before views are shown or ring. */
const viewsFollow = () => { for (const p of allProfiles()) if (followCountry(p.open ? S.filterSets : p.entry.filterSets, countryName(p.profile?.country))) store.touch(); };
// The kinds of work the open profile's fit profile names (How roles are chosen), for the role window's "This is an
// Operations role" line. Empty when nothing is known (a fit profile built by fixed rules names none).
function workKinds() {
  try { const op = openProfile(); const fp = op ? engine.ensureFit(op) : null; return { roleKinds: fp?.roleKinds || [], fields: fp?.fields || [] }; }
  catch { return { roleKinds: [], fields: [] }; }
}
/** The open profile's facts as the rules read them (public/outcome.mjs personOf), for the window to work out outcomes. */
function personNow() { try { const op = openProfile(); return op ? engine.personFor(op) : null; } catch { return null; } }
const str = (v, n) => String(v ?? '').trim().slice(0, n);
const cleared = new Map();
const CLEARABLE = {
  profile: { take: () => S.settings.profile, put: v => { S.settings.profile = v; },
    clear: () => { S.settings.profile = cleanProfile({ skills: [], manualSkills: [], resumeSkills: [], linkedinSkills: [], acceptedSkills: [], ignoredSkills: [], pageSkills: [], links: [], education: [], experience: [], projects: [], otherLinks: [], headline: '', email: '', phone: '', yearsExp: '', degree: '', gradYear: '', country: '', mayWorkIn: [], citizenship: [], languages: [], resume: null, linkedinPdf: null, github: '', linkedin: '', portfolio: '', rescan: false }, {}); } },
  alerts: { take: () => ({ ntfyServer: S.settings.ntfyServer, ntfyTopic: S.settings.ntfyTopic, ntfyToken: S.settings.ntfyToken, quietHours: S.settings.quietHours, desktopNotify: S.settings.desktopNotify }), put: v => { Object.assign(S.settings, v); },
    clear: () => { Object.assign(S.settings, { ntfyServer: '', ntfyTopic: '', ntfyToken: '', quietHours: '', desktopNotify: false }); } },
  linkedin: { take: () => S.settings.linkedinSearches, put: v => { S.settings.linkedinSearches = v; nextAt.linkedin = 0; }, clear: () => { S.settings.linkedinSearches = []; } },
  // the key, model and limit (the computer's); the "only roles that fit" switch is the profile's and is left alone
  ai: { take: () => ({ geminiKey: S.settings.geminiKey, aiModel: S.settings.aiModel, aiBudget: S.settings.aiBudget }), put: v => { Object.assign(S.settings, v); },
    clear: () => { Object.assign(S.settings, { geminiKey: '', aiModel: DEFAULT_MODEL, aiBudget: DEFAULT_BUDGET }); delete S.settings.geminiSearchRefused; } },
  // what was looked up about companies' reputations (src/reputation.mjs), the computer's, not a profile's
  reputation: { take: () => rep.take(), put: v => { rep.put(v); }, clear: () => { rep.clear(); } },
};
function cleanProfile(b = {}, prev = {}) {
  const list = (v, n, len) => (Array.isArray(v) ? v : []).map(x => str(x, len)).filter(Boolean).slice(0, n);
  const num = (v, lo, hi) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Math.min(hi, Math.max(lo, Number(v))));
  const pick = k => (k in b ? b[k] : prev[k]);
  const countries = v => [...new Set((Array.isArray(v) ? v : []).map(x => countryName(x)).filter(Boolean))].slice(0, 100);
  const out = {
    name: str(b.name, 80), pitch: str(b.pitch, 1500), link: str(b.link, 300),
    // every skill is kept: SKILL_BOUND (1,000) only guards against a runaway request, and a cut is logged (R-4.4-02)
    skills: [...new Map(list(b.skills, SKILL_BOUND, 40).map(s => [s.toLowerCase(), s])).values()],
    headline: str(pick('headline'), 120), email: str(pick('email'), 120), phone: str(pick('phone'), 40),
    // (the counts here are bounds against a runaway request, set well above what a real profile holds)
    links: list(pick('links'), 8, 300), education: list(pick('education'), 20, 220), experience: list(pick('experience'), 40, 220),
    yearsExp: num(pick('yearsExp'), 0, 50), degree: str(pick('degree'), 20), gradYear: num(pick('gradYear'), 1970, 2100),
    // where the person lives (a name from the country list; text typed before the list existed is kept as typed, and no
    // rule reads it), other countries they may work in, their citizenship(s) (R-4.4-06; empty: the country lived in
    // stands in, and says so, D11) and the languages they work in (empty: English is assumed, and says so, R-4.5-14)
    country: countryName(pick('country')) || str(pick('country'), 60), mayWorkIn: countries(pick('mayWorkIn')), citizenship: countries(pick('citizenship')),
    // where they would need visa sponsorship: only for the questions application forms ask (workPlaces), no rule reads it
    needsSponsorIn: [...((Array.isArray(pick('needsSponsorIn')) ? pick('needsSponsorIn') : []).includes(EVERY_OTHER) ? [EVERY_OTHER] : []), ...countries(pick('needsSponsorIn'))],
    // a language not in Lookout's list (Profile's "Other…") is kept as typed; the rules read only the listed ones
    languages: [...new Set(list(pick('languages'), 20, 30).map(x => languageName(x) || (/^[\p{L}][\p{L} '’-]{1,29}$/u.test(x) ? x.replace(/^./, c => c.toUpperCase()) : '')).filter(Boolean))],
    projects: list(pick('projects'), 60, 400), manualSkills: list(pick('manualSkills'), SKILL_BOUND, 40),
    // the last résumé read, and what it gave (so a new résumé fills only what the person has not changed, R-4.4-11)
    resume: pick('resume') && typeof pick('resume') === 'object' ? { file: str(pick('resume').file, 120), at: str(pick('resume').at, 30), chars: Number(pick('resume').chars) || 0, ...(pick('resume').read && typeof pick('resume').read === 'object' ? { read: cleanRead(pick('resume').read) } : {}) } : null,
    // your links, and where each skill came from (so a scan can tell what your work shows from what you listed)
    github: str(pick('github'), 200), linkedin: str(pick('linkedin'), 200), portfolio: str(pick('portfolio'), 300), otherLinks: list(pick('otherLinks'), 12, 300),
    rescan: pick('rescan') === true, resumeSkills: list(pick('resumeSkills'), SKILL_BOUND, 40), linkedinSkills: list(pick('linkedinSkills'), SKILL_BOUND, 40),
    acceptedSkills: list(pick('acceptedSkills'), SKILL_BOUND, 40), ignoredSkills: list(pick('ignoredSkills'), SKILL_BOUND, 40),
    pageSkills: (Array.isArray(pick('pageSkills')) ? pick('pageSkills') : []).slice(0, 200).map(x => ({ name: str(x?.name, 40), site: str(x?.site, 60), url: str(x?.url, 300), at: str(x?.at, 30) })).filter(x => x.name),
    linkedinPdf: pick('linkedinPdf') && typeof pick('linkedinPdf') === 'object' ? { file: str(pick('linkedinPdf').file, 120), at: str(pick('linkedinPdf').at, 30) } : null,
    scan: prev.scan || null, // written only by "Scan my links"
    // the city (Location on a CV is "City, Country"), and what the person shows at the top of their CV (all on unless switched off)
    city: str(pick('city'), 60), cvShow: Object.fromEntries(CV_SHOW.map(k => [k, (pick('cvShow') || {})[k] !== false])),
    // who chooses what goes on a tailored CV (src/cvpicks.mjs): Agent decides unless the person changed it
    cvChooser: CV_MODES.includes(pick('cvChooser')) ? pick('cvChooser') : 'agent',
    // "Delete tailored CVs after a role is finished" (src/cvfiles.mjs): off, so they are kept, unless the person switches it on
    cvDelete: pick('cvDelete') === true,
    // roles marked "Not computing work" by this profile (R-4.2-14), kept when a page saves the profile without them
    notComputing: (Array.isArray(pick('notComputing')) ? pick('notComputing') : []).slice(-2000).map(x => ({ id: str(x?.id, 80), title: str(x?.title, 200), company: str(x?.company, 120), at: str(x?.at, 30) })).filter(x => x.id),
  };
  // profiles saved before the separate link boxes: sort the old single link (and the résumé's links) into them
  if (!out.github && !out.linkedin && !out.portfolio && !out.otherLinks.length && !('github' in b)) {
    const s = sortLinks([out.link, ...out.links]); Object.assign(out, { github: s.github, linkedin: s.linkedin, portfolio: s.portfolio, otherLinks: s.other.slice(0, 12) });
  }
  out.link ||= out.portfolio || out.github || out.linkedin || out.otherLinks[0] || ''; // the one link outreach drafts use
  // the structured entries beside the text lines (R-4.4-03): kept for an unchanged line, with the person's tick; a line
  // that is new or edited is read again from its words
  out.entries = entriesFor(out, pick('entries'));
  for (const k of ['skills', 'manualSkills', 'resumeSkills', 'acceptedSkills']) { const n = Array.isArray(pick(k)) ? pick(k).length : 0; if (n > SKILL_BOUND) log(`profile: ${n} ${k} given, ${SKILL_BOUND} kept (a bound against a runaway request)`); }
  return Object.assign(out, weighSkills(out));
}
/** What the last résumé gave, kept with the profile: plain values and text lines only. */
function cleanRead(r = {}) {
  const lines = (v, n) => (Array.isArray(v) ? v : []).map(x => str(x, 400)).filter(Boolean).slice(0, n);
  const num = v => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
  return { name: str(r.name, 80), headline: str(r.headline, 120), yearsExp: num(r.yearsExp), degree: str(r.degree, 20), gradYear: num(r.gradYear), country: str(r.country, 60),
    education: lines(r.education, 20), experience: lines(r.experience, 40), projects: lines(r.projects, 60) };
}
/** The profile as the app sees it: the scan's per-repository detail stays on the server. */
function publicProfile(p) {
  if (!p) return p; const sc = p.scan;
  return { ...p, scan: sc ? { at: sc.at, browser: sc.browser, notes: sc.notes, foundLinks: sc.foundLinks, github: sc.github ? { user: sc.github.user, repos: sc.github.repos.length, profile: sc.github.profile, rateLeft: sc.github.rateLeft, rateReset: sc.github.rateReset } : null, pages: sc.sites?.pages || [] } : null };
}
const blankProfile = () => cleanProfile({});
/** The part of a title that says what the job is, for grouping corrections ("senior data engineer ii" reads as "data engineer"). */
const titlePattern = t => cleanTitle(t).split(/\s*[,|:(\[]\s*|\s+-\s+|\s+\/\s+/)[0].replace(/\b(?:senior|junior|lead|staff|principal|associate|intern|i{1,3}|iv|\d+)\b/g, ' ').replace(/\s+/g, ' ').trim();
function alertScopes() {
  viewsFollow();
  // own: that profile's alert settings, so its matches go to its own channel and keep its own quiet hours
  // smart: whether Lookout's own alerts (a Fit by the rules) or the saved views' bells send for this profile; both obey
  // the same rules (src/fit.mjs decideAlerts)
  const scope = (id, filterSets, tracking, blocked, label, profile, own, open) =>
    ({ id, filterSets: filterSets || [], ctx: { tracking: tracking || {}, blocked: new Set((blocked || []).map(normCo)), mentions: fullMention }, label, own, open });
  return [scope(S.activeProfile, S.filterSets, S.tracking, S.blockedCompanies, '', S.settings.profile, S.settings, true), ...S.profiles.filter(p => p.id !== S.activeProfile && p.filterSets).map(p => scope(p.id, p.filterSets, p.tracking, p.blockedCompanies, p.label, p.profile, { ...blankOwn(), ...p.own, appUrl: S.settings.appUrl }, false))];
}
function switchProfile(id) {
  const to = S.profiles.find(p => p.id === id), from = S.profiles.find(p => p.id === S.activeProfile);
  if (!to || to === from) return false;
  if (from) Object.assign(from, { profile: S.settings.profile, filterSets: S.filterSets, tracking: S.tracking, blockedCompanies: S.blockedCompanies, own: ownOf(S.settings) });
  S.settings.profile = to.profile || blankProfile(); S.filterSets = to.filterSets || []; S.tracking = to.tracking || {}; S.blockedCompanies = to.blockedCompanies || [];
  Object.assign(S.settings, { ...blankOwn(), ...to.own });
  for (const k of ['profile', 'filterSets', 'tracking', 'blockedCompanies', 'own']) delete to[k];
  S.activeProfile = id; return true;
}
// ---------------------------------------------------------------- "Scan my links"
const scanState = { running: false, profileId: null, progress: null, startedAt: null, error: null, finishedAt: null };
const publicScanState = () => ({ running: scanState.running, profileId: scanState.profileId, progress: scanState.progress, startedAt: scanState.startedAt, finishedAt: scanState.finishedAt, error: scanState.error });
const profileById = id => id === S.activeProfile ? S.settings.profile : S.profiles.find(x => x.id === id)?.profile;
async function runScan(id, { quiet = false } = {}) {
  const prof = profileById(id); if (!prof || scanState.running) return;
  Object.assign(scanState, { running: true, profileId: id, progress: { step: 'start', done: 0, total: 1 }, startedAt: new Date().toISOString(), error: null });
  broadcast('scan', publicScanState());
  try {
    const result = await scanLinks(prof, { token: S.settings.githubToken, browserChoice: S.settings.browser, log, onProgress: pr => { scanState.progress = pr; broadcast('scan', publicScanState()); } });
    // the profile may have been switched or edited meanwhile: store on whichever object holds it now
    const now = profileById(id); if (!now) return;
    // a read that failed this time (GitHub's hourly limit, a site that was down) keeps what the last good scan found
    const old = now.scan;
    if (old?.github?.repos?.length && !result.github?.repos?.length && githubTargetOf(now.github)?.user?.toLowerCase() === old.github.user?.toLowerCase()) {
      result.github = old.github; result.notes.push(`Kept the GitHub results from ${new Date(old.at).toLocaleDateString()}.`);
    }
    if (old?.sites?.evidence?.length && result.sites && !result.sites.pages.some(x => x.ok)) { result.sites = old.sites; result.notes.push('Kept what your site showed last time.'); }
    const next = cleanProfile({ ...now, scan: undefined }, { ...now, scan: result });
    if (id === S.activeProfile) S.settings.profile = next; else S.profiles.find(x => x.id === id).profile = next;
    const gh = result.github; log(`scan: ${gh ? `${gh.repos.length} repos` : 'no GitHub'}, ${result.sites?.pages.filter(x => x.ok).length || 0} pages${result.browser ? ` (${result.browser})` : ''}; ${next.suggestions.length} suggestions${quiet ? ' (weekly)' : ''}`);
    store.touch(); await store.save();
  } catch (e) { scanState.error = e.message; log('scan error', e.message); }
  finally { Object.assign(scanState, { running: false, progress: null, finishedAt: new Date().toISOString() }); broadcast('scan', publicScanState()); }
}
// weekly re-scan for profiles that asked for it, one at a time
if (!OFFLINE) setInterval(async () => {
  if (scanState.running) return;
  for (const pr of [{ id: S.activeProfile, profile: S.settings.profile }, ...S.profiles.filter(x => x.id !== S.activeProfile)]) {
    const p = pr.profile; if (!p?.rescan || !(p.github || p.portfolio || p.otherLinks?.length)) continue;
    if (p.scan?.at && Date.now() - Date.parse(p.scan.at) < 7 * 864e5) continue;
    await runScan(pr.id, { quiet: true }); return;
  }
}, 30 * 60e3);
async function rawBody(req, max = 8e6) { const chunks = []; let n = 0; for await (const c of req) { n += c.length; if (n > max) throw new Error('That file is too large (8 MB is the limit).'); chunks.push(c); } return Buffer.concat(chunks); }

// Once, with the first start of the version that keeps older internships (R-4.1-22): the careers boards are read in full
// again, also those that would answer "nothing new since last time", for the internships dropped or refused for their age.
if (!S.olderInterns) {
  S.olderInterns = 1; const board = /^https:\/\/(boards-api\.greenhouse\.io|api\.lever\.co|api\.ashbyhq\.com|apply\.workable\.com|api\.smartrecruiters\.com|[^/]+\.recruitee\.com|www\.ycombinator\.com\/companies)\//;
  S.httpValidators = Object.fromEntries(Object.entries(S.httpValidators || {}).filter(([u]) => !board.test(u))); store.touch();
}
importHttpValidators(S.httpValidators); // resume: ask feeds "anything new since last time?" instead of re-downloading
for (const c of Object.values(S.companies)) if (c.contacts && c.contacts.v !== 2) c.contacts = null; // re-check with the cleaner v2 finder
if (S.boardVerifyMigrated !== 1) { // drop boards that were guessed from company names (unverified), then re-detect from site links
  const reset = new Set();
  for (const c of Object.values(S.companies)) if (c.ats && c.ats.provider !== 'yc' && !c.atsVia && (c.yc || c.funding?.length)) { reset.add(c.key); c.ats = null; c.atsCheckedAt = null; }
  for (const b of Object.values(S.boards)) if (!b.watched && ['YC directory', 'funding news', 'company site'].includes(b.via) && reset.has(normCompany(b.company))) delete S.boards[b.key];
  const old = S.jobs; const before = old.length;
  const drop = j => j.sources.every(s => s.source === 'ats') && reset.has(normCompany(j.company)) && !S.tracking[j.id];
  for (const j of old) if (drop(j)) { store.byId.delete(j.id); store.dedupe.unindex(j); }
  S.jobs = old.filter(j => !drop(j)); // S is store.state
  S.boardVerifyMigrated = 1; store.touch();
  console.log(`boards: re-verifying ${reset.size} companies; removed ${before - S.jobs.length} roles from unverified boards`);
}
{ // re-validate stored funding headlines with the current parser (drops IPOs, VC funds, bad names)
  const bad = new Set(S.funding.filter(f => !parseHeadline(f.title)).map(f => f.url));
  if (bad.size) { S.funding = S.funding.filter(f => !bad.has(f.url)); for (const c of Object.values(S.companies)) if (c.funding?.length) c.funding = c.funding.filter(f => !bad.has(f.url)); console.log(`funding: dropped ${bad.size} non-funding headlines`); }
}
if (S.historySeeded !== 1) { // once: start the record from the rounds and roles already on file
  for (const c of Object.values(S.companies)) for (const f of c.funding || []) recordFunding(S.history, c.key, c.name, f);
  for (const b of Object.values(S.boards)) recordBoard(S.history, normCompany(b.company), b.addedAt);
  for (const j of S.jobs) recordRole(S.history, normCompany(j.company), j);
  S.historySeeded = 1; store.touch();
}
// Likely to hire soon (src/predict.mjs). Every candidate shown is written down and later marked right or wrong.
S.predictions ||= [];
function predictions() {
  const list = candidates(S.history, S.companies);
  if (trackPredictions(S.predictions, list, S.history)) store.touch();
  const rates = baseRates(S.history);
  // Every one of them, each with where its facts come from: the articles or pages that reported the money, and the
  // company's own site, so a person can check it and look the company up.
  const sourced = list.map(c => {
    const co = Object.hasOwn(S.companies, c.key) ? S.companies[c.key] : null;
    const sources = (co?.funding || []).filter(f => /^https?:\/\//i.test(f.url || '')).sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || '')).slice(0, 3).map(f => ({ url: f.url, publisher: f.publisher || '', at: f.publishedAt || '' }));
    return { ...c, website: co?.website || '', about: co?.oneLiner || '', ycUrl: co?.ycUrl || '', sources };
  });
  return { candidates: sourced, total: list.length, rates, score: scorecard(S.predictions), window: WINDOW, minN: MIN_N, watched: Object.values(S.history).filter(h => h.boardAt).length, recorded: Object.keys(S.history).length,
    settled: S.predictions.filter(p => p.outcome === 'right' || p.outcome === 'wrong').slice(-30).reverse() };
}
setInterval(() => { try { predictions(); } catch (e) { console.log('predictions failed', e.message); } }, 30 * 60e3); // settle them even when the page is never opened
const allSources = () => [...JOB_SOURCES, ...dynamicSourceObjects()];
const srcLabel = id => allSources().find(s => s.id === id)?.name || id;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
hosts.log = log;

// ---------------------------------------------------------------- funding helpers
const FUNDED_DAYS = 150;
function fundingInfo(c) {
  if (!c) return null;
  const recent = (c.funding || []).filter(f => Date.now() - Date.parse(f.publishedAt || 0) < FUNDED_DAYS * 864e5).sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));
  if (recent.length) { const f = recent[0]; return { label: [f.stage !== 'Undisclosed' ? f.stage : 'Raised', f.amount].filter(Boolean).join(' '), at: f.publishedAt, url: f.url, publisher: f.publisher }; }
  if (c.yc && c.ycRecent) return { label: `YC ${c.yc}`, at: null, url: c.ycUrl || `https://www.ycombinator.com/companies/${c.ycSlug || ''}` };
  return null;
}
function view(job) {
  const c = store.company(job.company);
  const funding = fundingInfo(c) || (job.companyMeta?.funded ? { label: job.companyMeta.yc ? `YC ${job.companyMeta.yc}` : 'Funded' } : null);
  const v = { ...job, funded: !!funding, funding, contactCount: (c?.contacts?.emails?.length || 0) + (job.emails?.length || 0), teamSize: c?.teamSize || null };
  v.fundStage = fundStageOf(v);
  const site = c?.website || websiteFor(job, c);
  v.domain = c?.domain || (site ? domainOf(site) : '');
  v.pf = readPosting(job); // what the posting states, for the rules every screen shares (public/outcome.mjs)
  // every country its location names (R-4.1-15), for the countries filter; skills the reader is not sure of (R-4.1-04)
  v.countries = [...new Set((v.pf.pl || []).map(p => p.c).filter(Boolean))];
  v.skillsMaybe = (job.skills || []).filter(s => s && typeof s === 'object' && s.sure === false && s.group !== 'Listed').map(s => s.name);
  // no posting text yet, but Lookout will read it from the employer's careers board (src/fulltext.mjs)
  if (!v.pf.rd && !job.closedAt && job.cs !== false && S.settings.textPause !== true && textDue(job.textFetch) && textRoute(job, { boardOf: textBoardOf, allowed: textAllowed })) v.textWait = true;
  return v;
}
// The window's list, one cached JSON row per role (kept as the bytes that are sent), rebuilt only when the role or its company changes, so the whole
// list (tens of thousands of roles) can be handed over without redoing every row each time.
// Each row notes at which change of the list it was made, so a window that already holds the list can ask for only the
// rows made since (LIST_RUN: another start of Lookout counts from the beginning again).
const slimRows = new Map(); const LIST_RUN = Date.now().toString(36); let listRev = 0;
/** A row sent on its own, as news: made afresh, and the list's own copy of it too, the next time it is asked for. */
const rowNow = j => { slimRows.delete(j.id); return slim(j); };
function slimJson(j) {
  const c = store.company(j.company);
  const k = `${j.title}|${(j.sources || []).length}|${j.applyUrl}|${j.doubt?.level}|${j.closedAt}|${j.cs}|${(j.emails || []).length}|${(j.skills || []).length}|${j.postedAt}|${j.specialty}|${j.middleman ? 1 : 0}|${(c?.funding || []).length}|${c?.ycRecent}|${c?.contacts?.emails?.length}|${c?.teamSize}|${c?.website}|${c?.domain}|${(j.description || '').length}|${j.location}|${j.visa}|${j.yearsMin}|${j.workMode}|${(j.terms || []).join()}`;
  const hit = slimRows.get(j.id); if (hit && hit.k === k) return hit.s;
  const s = Buffer.from(JSON.stringify(slim(j))); slimRows.set(j.id, { k, s, rev: ++listRev }); return s;
}
setInterval(() => { if (slimRows.size > S.jobs.length * 1.3 + 500) { const ids = new Set(S.jobs.map(j => j.id)); for (const id of slimRows.keys()) if (!ids.has(id)) slimRows.delete(id); } }, 10 * 60e3);
function slim(j) {
  const v = view(j);
  // The list needs far less than the detail view: no description, URLs, skill groups or full source records.
  const { description, requirements, urls, companyUrl, applyUrl, companyMeta, lastSeen, url, skills, sources, emails, ...rest } = v;
  // skills: the names read as sure (they count in "h of n"); the unsure ones are in skillsMaybe (R-4.1-04)
  // (a board's own tag that names no known or technical skill is kept as a tag, for search, never counted: R-4.1-06)
  return { ...rest, skills: (skills || []).filter(s => s?.sure !== false).map(s => s.name), tags: (skills || []).filter(s => s?.sure === false && s.group === 'Listed').map(s => s.name), sources: (sources || []).map(s => ({ source: s.source })), emails: emails?.length ? [emails[0]] : [], snippet: (description || '').slice(0, 160) };
}

// ---------------------------------------------------------------- alerts
const sse = new Set();
function broadcast(type, data) { const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`; for (const res of sse) res.write(msg); }

function alertEligible(job, bootstrapping) {
  const t = effectiveTime(job); const age = Date.now() - t;
  if (Date.now() < catchUpUntil && age > 2 * 36e5) return false; // re-reading boards after a data repair: old roles come back as "new" once, and must not buzz anyone
  // LinkedIn is a race: a push about a role that is already hours old is noise. It still shows in the app.
  if (job.sources.every(s => s.source === 'linkedin')) return job.precision === 'minute' && age <= LINKEDIN_ALERT_MAX_MIN * 6e4;
  if (job.precision === 'minute') return age <= (bootstrapping ? 60 : 24 * 60) * 6e4;
  return !bootstrapping && Date.now() - Date.parse(job.firstSeen) < 5 * 6e4 && (!job.postedAt || Date.now() - Date.parse(job.postedAt) < 2 * 864e5);
}
// The fit engine (src/fit.mjs): fit profiles, one outcome per role by the rules, and the counts of what they set aside.
const engine = new FitEngine({ state: S, profiles: allProfiles, onChange: () => store.touch(), layerCtx: p => layerCtxFor(p) });
// What a person's rules may ask about a role beyond its posting (public/yours.mjs): followed and blocked companies,
// funding, and their saved views. Made once a second per profile (For you asks for every role).
const layerMemo = new Map();
function layerCtxFor(p) {
  const hit = layerMemo.get(p.id); if (hit && Date.now() - hit.at < 1000) return hit.ctx;
  const views = (p.open ? S.filterSets : p.entry.filterSets) || []; const bl = new Set(((p.open ? S.blockedCompanies : p.entry.blockedCompanies) || []).map(normCo));
  const fol = followedCos(); const vctx = { tracking: {}, blocked: new Set(), mentions: fullMention };
  const fundedOf = j => !!fundingInfo(store.company(j.company)) || !!j.companyMeta?.funded;
  const ctx = { now: Date.now(), followed: j => fol.has(normCo(j.company)), blocked: j => bl.has(normCo(j.company)), funded: fundedOf,
    fundStage: j => fundStageOf({ funded: fundedOf(j), funding: fundingInfo(store.company(j.company)) || (j.companyMeta?.yc ? { label: `YC ${j.companyMeta.yc}` } : null) }),
    matchesView: (j, id) => { const v = views.find(x => x.id === id); return !!v && matches(view(j), v.filters, vctx); } };
  layerMemo.set(p.id, { at: Date.now(), ctx }); return ctx;
}
// Your keywords, your rules and the switches of Lookout's own rules (src/yourrules.mjs), per profile, at once
const yrs = yoursService({ S, store, engine, allProfiles, broadcast: (t, x) => { layerMemo.clear(); broadcast(t, x); }, log, ctxFor: p => layerCtxFor(p),
  fitOf: p => engine.ensureFit(p), setFit: (p, set) => { const { fit: next, errors } = editFit(engine.ensureFit(p), { set }); if (errors.length) throw new Error(errors.join('; ')); p.entry.fit = next; store.touch(); } });
// What each posting states (src/posting.mjs) is read once per role and kept in memory: about 1 ms a role, so after a
// start the stored roles are read in the background, a few at a time, before the window or For you asks for them.
// (with keywords or rules on any profile, each posting's own text is made ready for them too: R-4.9-04)
// What was read is kept between starts (src/readings.mjs), so after the first start this has little left to do.
let readingsBusy = true; const keepReadings = () => { readingsBusy = store.keepReadings(12); if (readingsBusy) setTimeout(keepReadings, 15); };
{ let i = 0; const words = () => S.profiles.some(e => e.yours && (e.yours.also?.length || e.yours.never?.length || e.yours.rules?.length)); let text = null;
  const warm = () => { text ??= words(); const end = performance.now() + 25; for (; i < S.jobs.length && performance.now() < end; i++) { try { readPosting(S.jobs[i]); if (text) textOf(S.jobs[i]); } catch { } } if (i < S.jobs.length) setImmediate(warm); else keepReadings(); };
  setTimeout(warm, 500); }
setInterval(() => { try { const ids = new Set(S.jobs.map(j => j.id)); agent.prune(ids, id => store.tracked(id)); } catch (e) { log('prune failed', e.message); } }, 10 * 60e3);

/** Did this role go up longer ago than roles are kept? Then it is an internship still listed: new here, but no news. */
const longListed = j => !!j.postedAt && Date.now() - Date.parse(j.postedAt) > MAX_AGE_DAYS * 864e5;
async function handleNew(newJobs, bootstrapping) {
  if (!newJobs.length) return;
  for (const j of newJobs) if (recordRole(S.history, normCompany(j.company), j)) store.touch(); // what funded companies go on to post
  // with them, the keywords and rules each matches for the open profile, so the window shows what they did at once
  { let hits = {}; try { hits = yrs.hitsFor(openProfile(), newJobs); } catch (e) { log('your rules failed', e.message); }
    for (const [list, quiet] of [[newJobs.filter(j => !longListed(j)), !!bootstrapping], [newJobs.filter(longListed), true]]) if (list.length) broadcast('jobs', { added: list.map(rowNow), hits, quiet }); } // a board read for the first time: its roles are not news
  const scopes = alertScopes();
  const eligible = newJobs.filter(j => alertEligible(j, bootstrapping)).map(view);
  // Every profile: what each rule set aside, counted as the roles arrive; then the alerts, decided by the same rules
  // For you uses (src/fit.mjs decideAlerts): Lookout's own alert for a Fit, or a belled view's match that no rule sets
  // aside. (A role whose posting text arrives later, src/fulltext.mjs, is not new: it never alerts, even if it now fits.)
  await engine.run(newJobs).catch(e => log('fit failed', e.message));
  if (!eligible.length) return;
  const byId = new Map(allProfiles().map(p => [p.id, p]));
  await deliver(decideAlerts({ jobs: eligible, scopes: scopes.filter(sc => byId.has(sc.id)), outcomeFor: (sc, v) => engine.judgeNow(byId.get(sc.id), v), personFor: sc => engine.personFor(byId.get(sc.id)) }));
}
// Pacing (src/pacing.mjs, R-4.8-07): gathered two minutes, one buzz an hour and a daily number per channel, quiet hours
// that hold, roundups. Its queue is in the saved state, so a restart loses nothing.
const ownFor = pid => { if (!pid || pid === S.activeProfile) return S.settings; const e = S.profiles.find(p => p.id === pid); return e ? { ...blankOwn(), ...e.own } : null; };
const pacer = new AlertPacer({ state: S, ownOf: ownFor, settings: () => S.settings, jobOf: id => store.byId.get(id) || null, phoneUrl: () => phoneBase(), onChange: () => store.touch(), unitOf: unitKey,
  log: (...a) => { log(...a); if (/push failed/.test(a.join(' '))) S.sourceStatus.ntfy = { ok: false, at: new Date().toISOString(), error: a.join(' ') }; } });
const pacerTimer = setInterval(() => { pacer.tick().catch(e => log('alerts failed', e.message)); }, OFFLINE && process.env.LOOKOUT_TEST_PACE_MS ? Number(process.env.LOOKOUT_TEST_PACE_MS) : 15e3);
pacerTimer.unref?.();
/** Record, show and send alerts. Every alert keeps why it was sent. */
async function deliver(items) {
  if (!items.length) return;
  for (const { sets } of items) for (const pid of new Set(sets.map(s => s.pid).filter(Boolean))) engine.count(pid, c => { c.alerts++; });
  // the window's own notice (R-4.8-11): one per unit, for the profile that is open in it
  { const units = new Map();
    for (const { job, sets } of items) { if (!sets.some(s => s.open)) continue; const k = unitKey(job); const u = units.get(k) || { id: job.id, title: job.title, company: job.company, why: [...new Set(sets.filter(s => s.open).map(s => s.why).filter(Boolean))].join(' '), places: [], mine: true, sets: sets.filter(s => s.open).map(s => s.name), url: job.applyUrl || job.url }; if (job.location && !u.places.includes(job.location)) u.places.push(job.location); units.set(k, u); }
    if (units.size) broadcast('alert', [...units.values()]); }
  for (const { job } of items) queueContacts(job); // pre-fetch contacts for anything worth an alert
  try { pacer.add(items); } catch (e) { log('alerts failed', e.message); }
  store.touch();
}

// Reading a big board for the first time means hundreds of postings to sort; every 40 the scanner lets the
// window's requests through, so the app stays responsive while thousands of new boards are read.
async function ingestAll(sourceId, postings, backfill = false) {
  const fresh = [], setAside = []; let k = 0;
  for (const p of postings) {
    if (++k % 40 === 0) await new Promise(r => setImmediate(r));
    if (!p.title || !p.url || !p.company) continue;
    const { job, isNew, removedId } = store.ingest({ ...p, source: sourceId, backfill: backfill && !p.postedAt });
    if (removedId) setAside.push(removedId);
    if (!job) continue; // too old or previously pruned
    if (!isNew && !backfill) continue; // known posting; nothing new to learn from its links
    if (p.companyMeta?.yc) store.upsertCompany(job.company, { yc: p.companyMeta.yc, ycSlug: p.companyMeta.ycSlug, ycRecent: true });
    if (p.companyUrl && !NOT_COMPANY_SITES.test(p.companyUrl)) { const c = store.company(job.company); if (!c?.website) store.upsertCompany(job.company, { website: p.companyUrl }); }
    for (const h of harvestBoards(`${p.url} ${p.applyUrl || ''} ${sourceId === 'hn-hiring' ? p.description || '' : ''}`)) {
      if (EMPLOYER_SOURCES.has(sourceId)) break; // an employer's own links point back to itself
      addBoard(h.provider, h.board, job.company, srcLabel(sourceId));
      const c = store.company(job.company); if (c && !c.ats) { c.ats = h; c.atsVia = 'harvest'; c.atsCheckedAt = new Date().toISOString(); }
    }
    if (isNew) { assess(job); fresh.push(job); }
  }
  if (setAside.length) broadcast('jobs', { added: [], removed: setAside }); // their full posting showed another field
  return fresh;
}

// ---------------------------------------------------------------- listings that may not be real
// Signs a listing may not be a real opening (src/doubt.mjs). Counts change as roles come and go, so every
// role is looked at again every few minutes; new ones are looked at as they arrive, before any alert.
function assess(job) {
  const d = assessListing(job);
  const before = JSON.stringify(job.doubt || null), after = JSON.stringify(d || null);
  if (before === after) return false;
  if (d) job.doubt = d; else delete job.doubt;
  return true;
}
function assessAll() { let changed = 0; for (const j of S.jobs) if (assess(j)) changed++; if (changed) { store.touch(); log(`doubt: ${changed} role(s) relabelled`); } }
assessAll(); setInterval(assessAll, 10 * 60e3); // before the first page load, so nothing doubtful slips into the list

// ---------------------------------------------------------------- niches
// A small diary of which kinds of computing work were hired for each day (src/niches.mjs), so rising niches can
// be told apart from ones that were always there, long after the roles themselves are pruned.
let nicheCache = null;
function noteNiches() { S.nicheDays = recordNicheDays(S.jobs, S.nicheDays || {}); nicheCache = null; store.touch(); }
setTimeout(noteNiches, 60e3); setInterval(noteNiches, 60 * 60e3);

// ---------------------------------------------------------------- updates from GitHub (src/updates.mjs)
// Once a day: new boards from the project's board list (when finding new boards is on), new vocabulary, and
// whether a newer version of the app has been released. Only the project's public files are read.
let updating = false;
async function checkUpdates(byHand = false) {
  if (updating) return; updating = true;
  const st = S.updates ||= {}; st.checkedAt = new Date().toISOString(); st.error = '';
  try {
    if (S.settings.autoUpdateList !== false && S.settings.discover !== false) {
      try {
        const list = await fetchBoardList();
        if (list && list.exported !== st.listExported) { const r = importSources(list, 'starter list'); st.listExported = list.exported; st.listAdded = r.added; st.listAt = st.checkedAt; if (r.added) log(`updates: ${r.added} new boards from the board list on GitHub`); }
      } catch (e) { if (!e.notModified) st.error = whyFailed(e); }
      try {
        const v = await fetchVocab();
        if (v) {
          writeFileSync(path.join(DATA_DIR, 'vocab.json'), JSON.stringify(v)); store.vocabKey = loadVocab(); st.vocabVersion = v.version;
          // every stored role is labelled again and the scope re-run (R-4.2-12): a word that now rules a role out takes it
          // out of the lists, and a set-aside link that now passes comes back
          const r = store.relabel({ why: 'vocab', log }); if (r.left || r.changed) broadcast('jobs', { added: [], removed: [], resync: true });
          nicheCache = null;
        }
      } catch (e) { if (!e.notModified) st.error = st.error || whyFailed(e); }
    }
    try { const r = await latestRelease(); st.latest = r?.version || st.latest; st.release = r && newer(r.version, APP_VERSION) ? r : null; }
    catch (e) { st.error = st.error || whyFailed(e); }
    // a failed check is one quiet line on the Updates card: the lists that came with this version stay in use, and the
    // next try is a day later (dueUpdates), never sooner unless the person presses Check now
    if (st.error) log(`updates: could not check (${st.error}); using the lists that came with Lookout`);
  } finally { updating = false; store.touch(); broadcast('status', { id: 'updates' }); }
}
/** At most once a day, counted from the last check even across restarts. */
function dueUpdates() { const t = Date.parse(S.updates?.checkedAt || '') || 0; if (Date.now() - t >= 23.5 * 36e5) checkUpdates(); }
function publicUpdates() { const u = S.updates || {}; return { version: APP_VERSION, latest: u.latest || null, release: u.release ? { version: u.release.version, name: u.release.name, url: u.release.url, notes: u.release.notes, publishedAt: u.release.publishedAt } : null, checkedAt: u.checkedAt || null, listAt: u.listAt || null, listAdded: u.listAdded || 0, vocabVersion: u.vocabVersion || null, error: u.error || '', auto: S.settings.autoUpdateList !== false, repo: REPO }; }
if (!OFFLINE) { setTimeout(dueUpdates, 90e3); setInterval(dueUpdates, 60 * 60e3); }
// The board list that comes with this version is added on its own (when finding new boards is on), once per list,
// so an update brings its new boards without a click. A board you removed by hand only comes back with a newer list.
async function addShippedList() {
  if (S.settings.discover === false || S.settings.autoUpdateList === false) return;
  try {
    const f = JSON.parse(await fs.readFile(STARTER_FILE, 'utf8')); const st = S.updates ||= {};
    if (!f.exported || st.shippedList === f.exported) return;
    const r = importSources(f, 'starter list'); st.shippedList = f.exported; store.touch();
    if (r.added) log(`starter: ${r.added} new boards from the list that came with this version`);
  } catch (e) { log('starter: could not read the board list that came with this version:', e.message); }
}
if (!OFFLINE) setTimeout(addShippedList, 5e3);
function niches() { if (!nicheCache || Date.now() - nicheCache.at > 10 * 60e3) nicheCache = { at: Date.now(), data: findNiches(S.jobs, S.nicheDays || {}) }; return nicheCache.data; }

// ---------------------------------------------------------------- roles their employer took down
// Boards that hand over every open role at once: a role missing from one of them has been taken down.
// (Workday and Oracle are read a page at a time, so a missing role there says nothing.)
const FULL_LIST = new Set(['greenhouse', 'lever', 'ashby', 'workable', 'recruitee', 'yc']);
function noteListing(b, posts, out) {
  const urls = posts ? new Set(posts.map(p => p.url && canonicalUrl(p.url)).filter(Boolean)) : null;
  const { present, close } = diffListing(b, urls);
  for (const u of present) { // a role in someone's pipeline that was marked closed is listed again
    const id = store.dedupe.byUrl.get(u); const j = id && store.byId.get(id);
    if (j?.closedAt && store.reopen(j)) out.updated.push(j);
  }
  for (const u of close) {
    const id = store.dedupe.byUrl.get(u); const j = id && store.byId.get(id); if (!j) continue;
    const r = store.closeJob(j, 'employer');
    if (r === 'removed') out.removed.push(j.id); else if (r === 'marked') out.updated.push(j);
  }
}
function announceClosed({ removed, updated }, label, by = 'employer') {
  if (!removed.length && !updated.length) return;
  broadcast('jobs', { added: [], removed, updated: updated.map(rowNow), closedBy: by });
  log(`${label}: ${removed.length} role(s) ${by === 'list' ? 'marked closed by the list' : by === 'linkedin' ? 'no longer taking applications on LinkedIn' : 'taken down by their employer'} removed${updated.length ? `, ${updated.length} in a pipeline marked closed or reopened` : ''}`);
  S.closedCount = (S.closedCount || 0) + removed.length;
}

// ---------------------------------------------------------------- LinkedIn roles that stop taking applications
// A role found only on LinkedIn has no careers board to watch, so its LinkedIn posting is looked at again: a few
// each pass, the ones in a pipeline first and then the longest unchecked, and straight away when someone opens it.
const LI_RECHECK = 12 * 36e5, LI_OPENED_RECHECK = 30 * 60e3;
const onlyLinkedIn = j => j.sources?.length && j.sources.every(s => s.source === 'linkedin');
const liCursor = () => (S.sourceStatus.linkedin ||= { cursor: {}, runs: 0 }).cursor ||= {};
const liChecked = () => liCursor().checkedAt ||= {};
function linkedinDue(n) {
  const seen = liChecked(); const now = Date.now(); const due = [];
  for (const j of S.jobs) {
    if (j.closedAt || !onlyLinkedIn(j)) continue;
    const id = linkedinId(j.url); if (!id) continue;
    const last = seen[id] || Date.parse(j.firstSeen) || 0;
    if (now - last < LI_RECHECK) continue;
    due.push([store.tracked(j.id) ? last - 30 * 864e5 : last, j.url]);
  }
  return due.sort((a, b) => a[0] - b[0]).slice(0, n).map(x => x[1]);
}
function noteLinkedInChecked(urls) {
  const seen = liChecked(); const now = Date.now();
  for (const u of urls) { const id = linkedinId(u); if (id) seen[id] = now; }
  const keys = Object.keys(seen);
  if (keys.length > 4000) { const live = new Set(S.jobs.filter(onlyLinkedIn).map(j => linkedinId(j.url))); for (const k of keys) if (!live.has(k)) delete seen[k]; }
}
/** Someone opened a LinkedIn-only role: if it has not been looked at in the last half hour, look now. */
async function checkLinkedInNow(j) {
  if (j.closedAt || !onlyLinkedIn(j) || !sourceAllowed('linkedin')) return null; // LinkedIn switched off: nothing is read from it
  const id = linkedinId(j.url); const seen = liChecked();
  if (!id || Date.now() - (seen[id] || 0) < LI_OPENED_RECHECK) return null;
  const open = await checkPosting(id, liCursor());
  if (open === null) return null;
  seen[id] = Date.now();
  if (open) return null;
  const out = { removed: [], updated: [] }; const r = store.closeJob(j, 'linkedin');
  if (r === 'removed') out.removed.push(j.id); else if (r === 'marked') out.updated.push(j); else return null;
  announceClosed(out, 'linkedin', 'linkedin');
  return { closedAt: j.closedAt || new Date().toISOString(), closedBy: 'linkedin' };
}

// ---------------------------------------------------------------- scheduler
const running = new Set();
const nextAt = {};
/**
 * Is this link one Lookout has, or left out? One dropped before is not asked about again, unless it is an internship by its
 * title: that may have been for its age, and it comes back when its employer still lists it (R-4.1-22).
 */
const knownLink = (u, title = '') => { const c = canonicalUrl(u); return store.dedupe.byUrl.has(c) || store.offScope.has(c) || (store.gone.has(c) && inferType(title) !== 'Internship'); };
/** A list found on GitHub is not read any more, and not found again. */
function retireList(d, why) { d.disabled = true; (S.rejectedRepos ||= []).push(d.repo.toLowerCase()); S.discoveryLog.unshift({ at: new Date().toISOString(), kind: 'retired', text: d.name, via: why }); log(`lists: retired ${d.name} (${why})`); }
async function runSource(src) {
  if (running.has(src.id)) return; running.add(src.id);
  const st = S.sourceStatus[src.id] ||= { cursor: {}, runs: 0 };
  const started = Date.now(); const bootstrapping = !st.runs; let idle = false; let wait = paced(src.every * 1000);
  try {
    let postings;
    try { postings = await src.run({ cursor: st.cursor ||= {}, settings: S.settings, places: theirCountries(), homes: theirHomes(), known: knownLink,
      due: EMPLOYER_SOURCES.has(src.id) ? n => dueChecks(S.jobs, src.id, st.cursor, n, { tracked: id => store.tracked(id) }) : linkedinDue,
      wants: title => !store.skipsTitle(title), host: { 'microsoft-careers': hostNote(MICROSOFT_HOST), 'apple-careers': hostNote(APPLE_HOST) }[src.id] }); }
    catch (e) { if (!e.notModified) throw e; postings = []; } // feed unchanged since last check
    const fresh = await directLinks(await resolveRoots(await ingestAll(src.id, postings, bootstrapping)));
    // The employers' careers sites: what the pass saw open, and the roles their site no longer has.
    if (postings.openIds) {
      const { close, reopen, shown } = settleChecks(S.jobs, src.id, st.cursor, postings); const out = { removed: [], updated: [] };
      for (const j of shown) store.sawListed(j);
      for (const j of reopen) if (store.reopen(j)) out.updated.push(j);
      for (const j of close) { const r = store.closeJob(j, 'employer'); if (r === 'removed') out.removed.push(j.id); else if (r === 'marked') out.updated.push(j); }
      announceClosed(out, src.id);
      idle = !!postings.idle; // the site is resting and was not asked: ask as soon as the rest is over
      Object.assign(st, { rest: postings.rest ? new Date(postings.rest).toISOString() : '', restWhy: postings.restWhy });
    }
    // A list marking a role closed is believed only when Lookout has no employer board of its own to check;
    // LinkedIn saying a posting stopped taking applications, only for roles found on LinkedIn alone.
    if (postings.checked?.length) noteLinkedInChecked(postings.checked);
    if (postings.closed?.length) {
      const out = { removed: [], updated: [] }; const by = postings.closedBy || 'list';
      for (const u of postings.closed) {
        const id = store.dedupe.byUrl.get(canonicalUrl(u)); const j = id && store.byId.get(id);
        if (!j || (by === 'linkedin' ? !onlyLinkedIn(j) : fromEmployer(j))) continue;
        const r = store.closeJob(j, by); if (r === 'removed') out.removed.push(j.id); else if (r === 'marked') out.updated.push(j);
      }
      announceClosed(out, src.id, by);
    }
    if (!sourceAllowed(src.id)) postings.problem = ''; // switched off while it was being read: it stops there, and that is no fault
    Object.assign(st, { ok: !postings.problem, at: postings.idle && st.at ? st.at : new Date().toISOString(), ms: Date.now() - started, fetched: postings.length, added: fresh.length, error: postings.problem || '' });
    if (postings.problem || (postings.restWhy && !postings.idle)) log(`${src.id}: ${postings.problem || postings.restWhy}`);
    if (postings.failed?.length) log(`${src.id}: could not read ${postings.failed.join('; ')}`); // (one list; the others were read)
    if (postings.length) { st.dataRuns = (st.dataRuns || 0) + 1; st.seen = (st.seen || 0) + postings.length; st.unique = (st.unique || 0) + fresh.length; }
    if (src.dynamic) { const d = S.dynamicSources.find(x => x.id === src.id); if (d && !d.imported && st.dataRuns >= 2 && !st.unique) retireList(d, 'everything it lists is already covered'); }
    st.runs = (st.runs || 0) + 1; st.totalAdded = (st.totalAdded || 0) + fresh.length; afterSuccess(st);
    if (fresh.length) log(`${src.id}: +${fresh.length} new (${postings.length} fetched)`);
    await handleNew(fresh, bootstrapping);
  } catch (e) {
    const off = !sourceAllowed(src.id); // switched off while it was being read: it stops there, and that is no fault
    Object.assign(st, { ok: off, at: new Date().toISOString(), ms: Date.now() - started, error: off ? '' : String(e.message || e).slice(0, 200) });
    if (!off) wait = afterFailure(st, e, wait, src.dynamic ? MOST_WAIT_LIST : MOST_WAIT);
    log(`${src.id}: ${off ? 'stopped: switched off' : `${st.error}${st.fails > 1 ? ` (${st.fails} times in a row; next try in ${Math.round(wait / 6e4)} minutes)` : ''}`}`);
    // a list found on GitHub whose file has been gone for a day; one the person imported is only asked less and less
    const d = src.dynamic && !off && isGone(st) && S.dynamicSources.find(x => x.id === src.id); if (d && !d.imported) retireList(d, 'its file is no longer there');
  } finally {
    running.delete(src.id); nextAt[src.id] = Math.max(idle ? 0 : Date.now() + wait, Date.parse(st.rest || '') || 0); store.touch();
    broadcast('status', { id: src.id, ...publicStatus(src.id) });
  }
}

// ATS boards registry: watched + company-detected + harvested from every link we see.
const bkey = (provider, board) => `${provider}:${String(board).toLowerCase()}`;
const JUNK_BOARD = /\s|^[0-9a-f]{8}-[0-9a-f]{4}-|test|referral|sandbox|demo|merge|staging|^(?:en|de|fr|es|us|uk)(?:-[a-z]{2})?$/i;
const boardByCo = new Map(); // normCompany -> board key (one board per company)
{ // startup cleanup: drop junk boards and keep one board per company (prefer a real ATS with the most roles)
  const keep = new Map(); let removed = 0;
  for (const b of Object.values(S.boards)) {
    if (!b.watched && b.provider !== 'yc' && JUNK_BOARD.test(b.board)) { delete S.boards[b.key]; removed++; continue; }
    const ck = normCompany(b.company); const cur = keep.get(ck);
    const rank = x => (x.watched ? 1e6 : 0) + (x.provider === 'yc' ? 0 : 1e5) + (x.openRoles || 0);
    if (!cur) keep.set(ck, b); else { const loser = rank(b) > rank(cur) ? cur : b; if (!loser.watched) { delete S.boards[loser.key]; removed++; } keep.set(ck, loser === cur ? b : cur); }
  }
  for (const [ck, b] of keep) if (S.boards[b.key]) boardByCo.set(ck, b.key);
  if (removed) console.log(`boards: removed ${removed} junk/duplicate boards`);
  // An older Lookout took "too many requests" from a whole platform for a fault of each board it had asked, and read those
  // boards only every six hours; and it gave up on postings it was refused. Neither was at fault.
  let boardsBack = 0, textsBack = 0;
  for (const b of Object.values(S.boards)) if (b.errors && b.lastError === 'HTTP 429' && boardHost(b.provider)) { b.errors = 0; delete b.lastError; boardsBack++; }
  for (const j of S.jobs) if (j.textFetch?.why === 'HTTP 429' && boardHost(j.textFetch.via)) { delete j.textFetch; textsBack++; }
  if (boardsBack || textsBack) { store.touch(); console.log(`boards: ${boardsBack} boards${textsBack ? ` and ${textsBack} postings` : ''} are read at their usual pace again (only their platform had asked Lookout to slow down)`); }
}
function addBoard(provider, board, company, via, { force = false } = {}) {
  if (!ATS_PROVIDERS.includes(provider) || !board) return null;
  // With discovery off, only boards you chose (watched, imported, the starter list) are ever added.
  if (S.settings.discover === false && !force && !/^(you|imported|starter list)/.test(via || '')) return S.boards[bkey(provider, board)] || null;
  if (!force && provider !== 'yc' && JUNK_BOARD.test(board)) return null;
  const k = bkey(provider, board);
  let b = S.boards[k];
  if (company) company = cleanCompany(company); // a careers board's display name: the company's own (the slug is kept for reading it)
  const ck = company ? normCompany(company) : '';
  if (!b && ck && !force) { const other = S.boards[boardByCo.get(ck)]; if (other && other.key !== k && (other.errors || 0) < 3) return other; }
  if (!b) { if (ck) { boardByCo.set(ck, k); recordBoard(S.history, ck); } b = S.boards[k] = { key: k, provider, board, company: company || board, via, addedAt: new Date().toISOString(), newCount: 0, errors: 0 }; S.discoveryLog.unshift({ at: b.addedAt, kind: 'board', text: `${company || board} · ${provider}`, via }); store.touch(); }
  else if (company && b.company === b.board) b.company = company;
  return b;
}
function syncBoards() {
  for (const w of S.watch) { const b = addBoard(w.provider, w.board, w.name, 'you', { force: true }); if (b) b.watched = true; }
  const watched = new Set(S.watch.map(w => bkey(w.provider, w.board)));
  for (const b of Object.values(S.boards)) if (b.watched && !watched.has(b.key)) b.watched = false;
  for (const c of Object.values(S.companies)) {
    if (!c.ats) continue;
    const b = addBoard(c.ats.provider, c.ats.board, c.name, c.funding?.length ? 'funding news' : c.yc ? 'YC directory' : 'company site');
    if (!b) continue;
    const f = fundingInfo(c); b.fundedAt = f?.at || null; b.ycRecent = !!(c.yc && c.ycRecent);
  }
  // Wellfound switched on: companies whose own site or posting links to their Wellfound page, and that have no other
  // board Lookout reads, are read there. (addBoard keeps one board per company.)
  if (S.settings.experimental.wellfound) for (const c of Object.values(S.companies)) {
    const slug = !c.ats && c.socials?.wellfound?.match(/wellfound\.com\/company\/([A-Za-z0-9_-]{2,80})/i)?.[1];
    if (slug) addBoard('wellfound', slug, c.name, 'company site');
  }
}
function boards() { return Object.values(S.boards); }
let lastWellfoundAt = 0;
const HOST_NAME = { greenhouse: 'Greenhouse', lever: 'Lever', ashby: 'Ashby', workable: 'Workable', smartrecruiters: 'SmartRecruiters' };
/** Which platforms asked Lookout to slow down, and until when, for Sources. */
const restingWords = () => Object.entries(HOST_NAME).map(([p, name]) => [name, hosts.restUntil(boardHost(p))]).filter(([, t]) => t).map(([name, t]) => `${name} asked Lookout to slow down: its boards are read again from ${new Date(t).toTimeString().slice(0, 5)}`).join('. ');
async function runBoards() {
  if (running.has('ats')) return; running.add('ats');
  const st = S.sourceStatus['ats'] ||= { cursor: {}, runs: 0 };
  const started = Date.now(); let backlogged = false; // set below when more boards are due than one round takes
  try {
    syncBoards();
    const now = Date.now();
    // Most overdue relative to its own interval first, so slow tiers aren't starved by fast ones.
    // Experimental boards (YC company pages, Wellfound) are read only while their switch is on; Wellfound one page at a
    // time, never two within 30 seconds, so Lookout asks no more of it than a person browsing would.
    let wellfoundTaken = now - lastWellfoundAt < WELLFOUND_GAP;
    const due = boards().filter(b => boardAllowed(b, S.settings.experimental)).map(b => { const iv = paced(boardInterval(b, now)); return { b, ratio: (now - Date.parse(b.lastPolled || 0)) / iv }; }).filter(x => x.ratio >= 1 && !hosts.restUntil(boardHost(x.b.provider))) // (a platform that asked for a rest is left alone: its boards keep their turn)
      .sort((x, y) => y.ratio - x.ratio).filter(x => x.b.provider !== 'wellfound' || (!wellfoundTaken && (wellfoundTaken = true))); const batch = Math.max(50, Math.min(240, Math.ceil(boards().length / 40)));
    // No more of one platform in a round than it may be asked in 12 seconds (src/hosts.mjs): the places go to boards of others.
    { const n = {}; for (let i = 0; i < due.length; i++) { const h = boardHost(due[i].b.provider), gap = hosts.gap(h); if (gap && (n[h] = (n[h] || 0) + 1) > Math.max(1, 12e3 / gap)) { due.splice(i, 1); i--; backlogged = true; } } }
    // A board read for the first time brings all its roles at once; at most 12 of those per round, so thousands of
    // newly added boards are taken in over an hour or two in the background instead of burying the computer.
    { let first = 0; for (let i = 0; i < due.length; i++) if (!due[i].b.polledOnce && ++first > 12) { due.splice(i, 1); i--; backlogged = true; } }
    backlogged = backlogged || due.length > batch; due.splice(batch); for (let i = 0; i < due.length; i++) due[i] = due[i].b;
    let fetched = 0, added = 0, errors = 0, later = 0; const closed = { removed: [], updated: [] };
    const readBoard = async b => {
      // Boards with many new postings take many requests each (as after days away), so 60 of one platform can last minutes:
      // it starts no more of them once the round is this old. They keep their turn, and the other platforms do not wait.
      if (hosts.shared(boardHost(b.provider)) && Date.now() - started > ROUND_FOR) { later++; backlogged = true; return; }
      const before = b.lastPolled; b.lastPolled = new Date().toISOString(); if (b.provider === 'wellfound') lastWellfoundAt = Date.now();
      try {
        const posts = await fetchBoard({ provider: b.provider, board: b.board, company: b.company !== b.board ? b.company : undefined, state: b.cursor ||= {}, known: knownLink }); fetched += posts.length;
        const firstTime = !b.polledOnce; b.polledOnce = true; b.errors = 0; b.openRoles = posts.length;
        const fresh = await ingestAll('ats', posts, firstTime); added += fresh.length;
        if (FULL_LIST.has(b.provider) || posts.complete) noteListing(b, posts, closed);
        store.sawLinks(posts.listed); if (posts.walked) store.notListed(boardPrefix(b.provider, b.board), posts.walked);
        const news = fresh.filter(j => !longListed(j)).length;
        if (news && !firstTime) { b.lastNewAt = new Date().toISOString(); b.newCount += news; }
        if (firstTime && posts.length) b.lastNewAt = posts.map(p => p.postedAt).filter(Boolean).sort().pop() || null;
        await handleNew(fresh, firstTime);
      } catch (e) {
        if (e.notModified) { b.errors = 0; store.sawLinks(b.listed); if (b.missing && Object.keys(b.missing).length) noteListing(b, null, closed); return; } // board unchanged since last poll: only overdue removals to settle
        // the platform refused this computer, or was not asked at all: nothing is wrong with the board, which keeps its turn
        if (e.resting || (e.status === 429 && boardHost(b.provider))) { b.lastPolled = before; later++; return; }
        errors++; b.errors = (b.errors || 0) + 1; b.lastError = e.message;
        if (e.status === 404 && b.errors >= 3 && !b.watched) { delete S.boards[b.key]; const c = Object.values(S.companies).find(x => x.ats && bkey(x.ats.provider, x.ats.board) === b.key); if (c) c.ats = null; }
      }
    };
    // each shared platform has its own queue: boards waiting for their platform's turn never hold up the others
    const queues = new Map(); for (const b of due) { const h = boardHost(b.provider); if (!queues.has(h)) queues.set(h, []); queues.get(h).push(b); }
    await Promise.all([...queues.values()].map(q => pool(q, q[0].provider === 'greenhouse' ? 8 : 5, readBoard)));
    announceClosed(closed, 'ats');
    Object.assign(st, { ok: true, at: new Date().toISOString(), ms: Date.now() - started, fetched, added, boards: boards().length, polled: due.length - later, error: [errors ? `${errors} board(s) failed this round` : '', restingWords()].filter(Boolean).join('. ') });
    st.runs++; st.totalAdded = (st.totalAdded || 0) + added;
    if (added) log(`ats: +${added} new from ${due.length - later} boards`);
  } finally { running.delete('ats'); nextAt.ats = Date.now() + (backlogged ? 2e3 : 15e3); store.touch(); broadcast('status', { id: 'ats', ...publicStatus('ats') }); }
}

// GitHub list discovery: find new curated job-list repos every 6 hours.
async function runListDiscovery() {
  if (running.has('lists')) return; running.add('lists');
  try {
    const known = new Set([...JOB_SOURCES.map(s => (s.home || '').replace('https://github.com/', '').toLowerCase()), ...S.dynamicSources.map(d => d.repo.toLowerCase()), ...(S.rejectedRepos || [])]);
    const found = await discoverGithubLists(known, m => log('lists:', m));
    // Quality gate: must be mostly dated, and must not just mirror what other sources already have.
    const judge = async (d, selfId) => {
      const q = await inspectList(d.url);
      const covered = q.urls.filter(u => { const id = store.dedupe.byUrl.get(canonicalUrl(u)); const j = id && store.byId.get(id); return (j && j.sources.some(s => s.source !== selfId)) || store.gone.has(canonicalUrl(u)); }).length;
      const overlap = q.urls.length ? covered / q.urls.length : 1;
      if (q.datedShare < 0.5) return `only ${Math.round(q.datedShare * 100)}% of rows are dated`;
      if (overlap > 0.7) return `${Math.round(overlap * 100)}% duplicates other sources`;
      return null;
    };
    for (const d of S.dynamicSources.filter(x => !x.disabled && x.validated !== 2)) {
      try { const why = await judge(d, d.id); if (why) retireList(d, why); else { d.validated = 2; log(`lists: kept ${d.name}`); } }
      catch (e) { log(`lists: could not check ${d.name}: ${e.message}`); }
    }
    let added = 0;
    for (const d of found) {
      let why = null; try { why = await judge(d, d.id); } catch (e) { why = e.message; }
      if (why) { (S.rejectedRepos ||= []).push(d.repo.toLowerCase()); log(`lists: skipped ${d.name} (${why})`); continue; }
      S.dynamicSources.push({ ...d, every: 300, runs: 0, unique: 0, disabled: false, validated: 2 }); added++;
      S.discoveryLog.unshift({ at: d.addedAt, kind: 'source', text: d.name, via: 'GitHub search' });
    }
    S.sourceStatus.lists = { ok: true, at: new Date().toISOString(), added, error: '' };
    store.touch();
  } catch (e) { S.sourceStatus.lists = { ok: false, at: new Date().toISOString(), error: e.message }; }
  finally { running.delete('lists'); nextAt.lists = Date.now() + 6 * 36e5; }
}
function dynamicSourceObjects() {
  return S.dynamicSources.filter(d => !d.disabled).map(d => ({ id: d.id, name: d.name, every: d.every || 300, home: d.home, trust: `Auto-discovered GitHub list (${d.stars ?? 0}★, ${d.rows} rows)`, dynamic: true, run: genericListAdapter(d.url, d.id) }));
}

// Funding news + YC batches -> companies.
async function runFunding() {
  if (running.has('funding')) return; running.add('funding');
  const st = S.sourceStatus['funding'] ||= { cursor: {}, runs: 0 };
  let added = 0; const errs = [];
  try {
    await pool(FUNDING_FEEDS, 4, async feed => {
      try {
        for (const f of await fetchFundingFeed(feed)) {
          if (S.funding.some(x => x.id === f.id || (normCompany(x.company) === normCompany(f.company) && x.amount === f.amount))) continue;
          S.funding.unshift({ ...f, firstSeen: new Date().toISOString() }); added++;
          store.upsertCompany(f.company, { funding: [{ url: f.url, stage: f.stage, amount: f.amount, publishedAt: f.publishedAt, publisher: f.publisher }] });
          recordFunding(S.history, normCompany(f.company), f.company, f);
        }
      } catch (e) { if (!e.notModified) errs.push(`${feed.name}: ${e.message}`); } // "nothing new since last time" is not a failure
    });
    if (!st.cursor.ycAt || Date.now() - st.cursor.ycAt > 6 * 36e5) {
      const yc = await fetchRecentYc();
      for (const c of yc) if (!S.history[normCompany(c.name)]) recordFunding(S.history, normCompany(c.name), c.name, { stage: `YC ${c.batch || ''}`.trim() }); // first seen in a recent batch
      for (const c of yc) store.upsertCompany(c.name, { website: c.website, yc: c.batch, ycSlug: c.slug, ycRecent: true, ycUrl: c.url, oneLiner: c.oneLiner, isHiring: c.isHiring, teamSize: c.teamSize, industry: c.industry });
      try { const hiring = await fetchYcHiring(); for (const c of hiring) { const co = store.upsertCompany(c.name, { website: c.website, yc: c.batch, ycSlug: c.slug, ycUrl: c.url, oneLiner: c.oneLiner, isHiring: true, teamSize: c.teamSize, industry: c.industry }); if (co && !co.ats) co.ats = { provider: 'yc', board: c.slug }; } st.ycHiring = hiring.length; } catch (e) { errs.push(`YC hiring: ${e.message}`); }
      st.cursor.ycAt = Date.now(); st.ycCompanies = yc.length;
    }
    S.funding.sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));
    // A feed or two failing is normal (sites go down); only all of them failing is an error.
    Object.assign(st, { ok: errs.length < FUNDING_FEEDS.length || added > 0, at: new Date().toISOString(), added, error: errs.join(' · ').slice(0, 300) });
    st.runs++;
    if (added) { log(`funding: +${added} rounds`); broadcast('funding', { added }); }
  } finally { running.delete('funding'); nextAt.funding = Date.now() + paced(5 * 60e3); store.touch(); }
}

// Background discovery: find websites for funded companies, then which ATS they use.
async function runDiscovery() {
  if (running.has('discovery')) return; running.add('discovery');
  try {
    const cands = Object.values(S.companies).filter(c => !c.atsCheckedAt || (Date.now() - Date.parse(c.atsCheckedAt) > 7 * 864e5 && !c.ats))
      .map(c => ({ c, p: (fundingInfo(c)?.at ? 0 : c.isHiring ? 1 : c.yc ? 2 : 3) })).filter(x => x.p < 3).sort((a, b) => a.p - b.p).slice(0, 6);
    await pool(cands, 3, async ({ c }) => {
      if (!c.website && !closedCompany(c, S.settings.experimental)) c.website = await guessWebsite(c.name);
      if (c.website) { c.domain = domainOf(c.website); c.ats = await detectAts(c.website, c.name); if (c.ats) c.atsVia = 'site'; }
      if (!c.ats && c.ycSlug && c.isHiring) c.ats = { provider: 'yc', board: c.ycSlug };
      c.atsCheckedAt = new Date().toISOString(); store.touch();
      if (c.ats) log(`discovery: ${c.name} -> ${c.ats.provider}/${c.ats.board}`);
    });
  } finally { running.delete('discovery'); nextAt.discovery = Date.now() + 12e3; }
}

// Contacts: on demand + pre-fetched for alerted jobs.
const contactQueue = []; const contactInFlight = new Map();
function queueContacts(job) { if (!contactQueue.includes(job.id)) contactQueue.push(job.id); }
async function contactsFor(job, force = false) {
  const key = normCompany(job.company);
  const c = store.company(job.company) || store.upsertCompany(job.company, {});
  // Amazon's and Apple's own websites are read only while their experimental switch is on; the role's contacts then say why
  const shut = () => closedCompany({ website: websiteFor(job, c), name: c.name }, S.settings.experimental);
  if (!force && c.contacts && !(c.contacts.closed && !shut()) && Date.now() - Date.parse(c.contacts.checkedAt) < 7 * 864e5) return mergeJobEmails(c.contacts, job);
  if (contactInFlight.has(key)) return contactInFlight.get(key);
  const p = (async () => {
    if (!websiteFor(job, c) && !c.websiteGuessedAt && !shut()) { c.website = await guessWebsite(c.name); c.websiteGuessedAt = new Date().toISOString(); }
    return discoverContacts(job, c, { ycSite: S.settings.experimental.ycSite, closed: shut() });
  })().then(r => {
    c.contacts = r; if (r.website && !c.website) c.website = r.website; if (r.founders?.length) c.founders = r.founders; c.socials = r.socials;
    if (!c.ats && !c.atsCheckedAt && r.website && !r.closed) detectAts(r.website, c.name).then(a => { c.ats = a; if (a) c.atsVia = 'site'; c.atsCheckedAt = new Date().toISOString(); store.touch(); }).catch(() => { });
    store.touch(); return mergeJobEmails(r, job);
  }).finally(() => contactInFlight.delete(key));
  contactInFlight.set(key, p); return p;
}
function mergeJobEmails(r, job) {
  const have = new Set(r.emails.map(e => e.email));
  const extra = (job.emails || []).filter(e => !have.has(e)).map(email => ({ email, role: 'Hiring', source: 'Job posting', url: job.applyUrl || job.url, confidence: 'published' }));
  return { ...r, emails: [...extra, ...r.emails] };
}
async function runContactQueue() {
  const id = contactQueue.shift(); const job = id && store.byId.get(id);
  if (job) { try { await contactsFor(job); broadcast('contacts', { id }); } catch { } }
}

// Investors' portfolio pages: one site at a time, each once a day. A company new to a page is recorded as a signal
// ("Backed by …"), which starts its history and puts it on the Signals page. Part of finding things on its own, so it
// stops when that is switched off. Sites whose terms forbid automated reading need their own switch (EXPERIMENTAL.md).
S.investors ||= {};
async function runInvestors() {
  if (running.has('investors')) return; running.add('investors');
  const st = S.sourceStatus.investors ||= { runs: 0 }; let more = false;
  try {
    if (S.settings.discover === false) return;
    const due = INVESTORS.filter(v => investorAllowed(v, S.settings.experimental) && Date.now() - Date.parse(S.investors[v.id]?.at || 0) >= INVESTOR_EVERY);
    const v = due[0]; if (!v) return; more = due.length > 1;
    const rec = S.investors[v.id] ||= { seen: [] }; rec.at = new Date().toISOString();
    try {
      const list = await readInvestor(v); const first = !rec.seen?.length; const added = newCompanies(rec, list);
      for (const c of added) {
        const co = store.upsertCompany(c.name, { website: c.website || undefined, funding: [{ url: v.page || v.url, stage: `Backed by ${v.name}`, amount: '', publishedAt: rec.at, publisher: v.name }] });
        if (co) recordFunding(S.history, normCompany(c.name), c.name, { publishedAt: rec.at, stage: `Backed by ${v.name}` });
      }
      Object.assign(rec, { ok: true, error: '', companies: list.length, added: (rec.added || 0) + added.length, lastAdded: added.length ? added.map(c => c.name).slice(0, 20) : rec.lastAdded || [] });
      Object.assign(st, { ok: true, at: rec.at, error: '', added: added.length }); st.runs++; st.totalAdded = (st.totalAdded || 0) + added.length;
      log(`investors: ${v.name}: ${list.length} companies${first ? ' (first read: recorded, nothing counted as new)' : added.length ? `, ${added.length} new: ${added.map(c => c.name).slice(0, 6).join(', ')}` : ', none new'}`);
      if (added.length) broadcast('funding', { added: added.length });
    } catch (e) { rec.ok = false; rec.error = String(e.message || e).slice(0, 200); Object.assign(st, { ok: false, at: rec.at, error: `${v.name}: ${rec.error}` }); log(`investors: ${v.name}: ${rec.error}`); }
    store.touch();
  } finally { running.delete('investors'); nextAt.investors = Date.now() + (more ? INVESTOR_GAP : 10 * 60e3); }
}
const publicInvestors = () => INVESTORS.map(v => { const r = S.investors[v.id] || {}; return { id: v.id, name: v.name, page: v.page || v.url, experimental: !!v.experimental, on: investorAllowed(v, S.settings.experimental) && S.settings.discover !== false, at: r.at || null, ok: r.ok !== false, error: r.error || '', companies: r.companies || 0, added: r.added || 0, lastAdded: r.lastAdded || [] }; });

function publicStatus(id) { const { cursor, ...rest } = S.sourceStatus[id] || {}; const note = careersNote(id, cursor, theirCountries(), () => (S.settings.scope === 'computing' ? store.offScope.settledBy(id) : []), theirHomes()); return { ...rest, ...(note ? { note } : {}), nextAt: nextAt[id] || null, running: running.has(id) }; }

let scanAllRequested = false;
async function tick() {
  const off = new Set(S.settings.offSources);
  for (const src of allSources()) if (!off.has(src.id) && sourceAllowed(src.id) && !running.has(src.id) && (scanAllRequested || Date.now() >= (nextAt[src.id] || 0))) runSource(src);
  if (scanAllRequested) { for (const b of boards()) if (boardInterval(b) <= 600e3) b.lastPolled = null; }
  scanAllRequested = false;
  if (Date.now() >= (nextAt.ats || 0)) runBoards();
  if (Date.now() >= (nextAt.funding || 0)) runFunding();
  if (Date.now() >= (nextAt.discovery || 0)) runDiscovery();
  if (Date.now() >= (nextAt.investors || 0)) runInvestors();
  if (S.settings.discover !== false && Date.now() >= (nextAt.lists || 0)) runListDiscovery();
  runContactQueue();
}
// stagger first runs so startup doesn't hammer everything at once
JOB_SOURCES.forEach((s, i) => { nextAt[s.id] = Date.now() + i * 1500; });
nextAt.ats = Date.now() + 20e3; nextAt.discovery = Date.now() + 30e3; nextAt.investors = Date.now() + 45e3; nextAt.lists = S.dynamicSources.some(d => !d.disabled && d.validated !== 2) ? Date.now() + 60e3 : S.sourceStatus.lists?.at ? Date.parse(S.sourceStatus.lists.at) + 6 * 36e5 : Date.now() + 90e3;
// ---------------------------------------------------------------- sharing sources
// A sources file is plain JSON anyone can read, edit and send:
//   { "lookout": "sources", "version": 1, "name": "...", "boards": [{ "platform", "board", "company" }],
//     "lists": [{ "repo": "owner/name", "name", "url" }] }
// Boards are company careers boards; lists are community job lists on GitHub.
const BUILTIN_LISTS = () => JOB_SOURCES.filter(s => /^https:\/\/github\.com\/[^/]+\/[^/]+/.test(s.home || ''));
const repoOf = home => String(home || '').replace(/^https:\/\/github\.com\//, '').split('/').slice(0, 2).join('/');
const RAW_GH = /^https:\/\/raw\.githubusercontent\.com\/[\w.-]+\/[\w.-]+\/[\w./%-]+$/;
const BOARD_OK = /^[A-Za-z0-9_.%/-]{2,200}$/;
function exportSources({ scope = 'all', name = 'My Lookout sources' } = {}) {
  const off = new Set(S.settings.offSources);
  let list = boards().filter(b => !(b.errors >= 3));
  let builtins = BUILTIN_LISTS().filter(s => !off.has(s.id)), dyn = S.dynamicSources.filter(d => !d.disabled);
  if (scope === 'useful') {
    // useful = produced a role that matches one of your saved views, or that you saved, applied to or noted
    const ctx = { tracking: S.tracking, blocked: new Set(S.blockedCompanies.map(normCo)), mentions: fullMention }; const keep = new Set();
    for (const j of S.jobs) {
      if (!S.tracking[j.id] && !S.filterSets.some(fs => matches(view(j), fs.filters, ctx))) continue;
      const k = boardByCo.get(normCompany(j.company)); if (k) keep.add(k);
    }
    list = list.filter(b => b.watched || keep.has(b.key));
    const yielded = id => (S.sourceStatus[id]?.unique || 0) > 0;
    builtins = builtins.filter(s => yielded(s.id)); dyn = dyn.filter(d => yielded(d.id));
  }
  return {
    lookout: 'sources', version: 1, name: String(name).slice(0, 80), exported: new Date().toISOString(),
    boards: list.map(b => ({ platform: b.provider, board: b.board, company: b.company })).sort((a, b) => a.company.localeCompare(b.company)),
    lists: [...builtins.map(s => ({ repo: repoOf(s.home), name: s.name })), ...dyn.map(d => ({ repo: d.repo, name: d.name, url: d.url }))],
  };
}
function importSources(text, label) {
  let f; try { f = typeof text === 'string' ? JSON.parse(text) : text; } catch { throw new Error('That file is not a Lookout sources file (it is not valid JSON).'); }
  if (!f || f.lookout !== 'sources' || !Array.isArray(f.boards || [])) throw new Error('That file is not a Lookout sources file.');
  const name = String(label || f.name || 'imported list').replace(/\s+/g, ' ').trim().slice(0, 60) || 'imported list';
  const via = name === 'starter list' ? 'starter list' : `imported: ${name}`;
  let added = 0, had = 0, skipped = 0, lists = 0;
  for (const x of (f.boards || []).slice(0, 500000)) {
    const provider = String(x?.platform || x?.provider || ''), board = String(x?.board || '').trim();
    if (!ATS_PROVIDERS.includes(provider) || !BOARD_OK.test(board)) { skipped++; continue; }
    const k = bkey(provider, board); if (S.boards[k]) { had++; continue; }
    const b = addBoard(provider, board, String(x.company || board).slice(0, 120), via);
    if (b && b.key === k) added++; else if (b) had++; else skipped++;
  }
  const off = new Set(S.settings.offSources);
  for (const l of (f.lists || []).slice(0, 200)) {
    const repo = String(l?.repo || ''); if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) continue;
    const builtin = BUILTIN_LISTS().find(s => repoOf(s.home).toLowerCase() === repo.toLowerCase());
    if (builtin) { if (off.delete(builtin.id)) lists++; continue; }
    const id = `gh:${repo.toLowerCase()}`; const cur = S.dynamicSources.find(d => d.id === id);
    if (cur) { if (cur.disabled) { cur.disabled = false; cur.imported = true; lists++; } continue; }
    if (!RAW_GH.test(String(l.url || ''))) continue; // lists are only ever read from GitHub
    S.dynamicSources.push({ id, repo, name: String(l.name || `${repo} (GitHub)`).slice(0, 80), url: l.url, home: `https://github.com/${repo}`, rows: 0, stars: 0, addedAt: new Date().toISOString(), every: 300, runs: 0, unique: 0, disabled: false, validated: 2, imported: true });
    S.rejectedRepos = (S.rejectedRepos || []).filter(r => r !== repo.toLowerCase()); lists++;
  }
  S.settings.offSources = [...off];
  const what = [added && `${added.toLocaleString('en-US')} board${added === 1 ? '' : 's'}`, lists && `${lists} list${lists === 1 ? '' : 's'}`].filter(Boolean).join(' and ');
  if (what) S.discoveryLog.unshift({ at: new Date().toISOString(), kind: 'source', text: what, via: name }); // nothing new: nothing to tell
  store.touch(); nextAt.ats = 0;
  return { name, added, had, skipped, lists };
}
function resetSources({ stopDiscovery = true } = {}) {
  let removed = 0;
  for (const b of boards()) if (!b.watched) { delete S.boards[b.key]; removed++; }
  boardByCo.clear(); for (const b of boards()) boardByCo.set(normCompany(b.company), b.key);
  const lists = S.dynamicSources.filter(d => !d.disabled).length + BUILTIN_LISTS().filter(s => !S.settings.offSources.includes(s.id)).length;
  S.dynamicSources = [];
  S.settings.offSources = [...new Set([...S.settings.offSources, ...BUILTIN_LISTS().map(s => s.id)])];
  if (stopDiscovery) S.settings.discover = false;
  S.discoveryLog.unshift({ at: new Date().toISOString(), kind: 'retired', text: `${removed} boards and ${lists} lists`, via: 'removed by you' });
  store.touch();
  return { removed, lists, kept: boards().length };
}
const STARTER_FILE = path.join(ROOT, 'starter', 'sources.json');
async function starterInfo() {
  try {
    const f = JSON.parse(await fs.readFile(STARTER_FILE, 'utf8'));
    const have = f.boards.filter(x => S.boards[bkey(x.platform, x.board)]).length;
    return { boards: f.boards.length, lists: (f.lists || []).length, have };
  } catch { return null; }
}
async function sourcesInfo() {
  const off = new Set(S.settings.offSources);
  return { boards: boards().length, lists: S.dynamicSources.filter(d => !d.disabled).length + BUILTIN_LISTS().filter(s => !off.has(s.id)).length, starter: await starterInfo(), text: textCounts() };
}
// One-time: boards on the newly supported platforms are already referenced by roles on file.
if (S.platformHarvest !== 1 && S.settings.discover !== false) {
  let n = 0; for (const j of S.jobs) for (const u of j.urls || [j.url]) for (const h of harvestBoards(u || '')) if ((h.provider === 'workday' || h.provider === 'oracle') && !S.boards[bkey(h.provider, h.board)] && addBoard(h.provider, h.board, j.company, 'followed link')) n++;
  if (n) log(`boards: found ${n} Oracle and Workday career sites in roles already on file`);
  S.platformHarvest = 1; store.touch();
}

// ---------------------------------------------------------------- root postings
// A role that reaches us through a re-poster is folded into the employer's own listing when that can be
// found; when it can't, the copy is kept but marked, so it can be hidden and is never mistaken for the source.
const squash = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
S.rootProbes ||= {};
async function findRoot(j, { probe = true } = {}) {
  const reposter = REPOSTER.test(j.company); const named = namedEmployer(j);
  if (!named && !reposter) return null;
  let rootJob = null, employer = '';
  if (named) {
    const a = squash(named.name), b = squash(j.company);
    if (a.length >= 3 && !a.includes(b) && !b.includes(a)) {
      const ck = normCompany(named.name);
      const theirs = S.jobs.filter(x => x !== j && normCompany(x.company) === ck);
      if (theirs.length) employer = theirs[0].company; else if (reposter && named.mentions >= 2) employer = named.name;
      rootJob = theirs.find(x => linkRank(x.applyUrl || x.url, x.company) >= linkRank(j.applyUrl || j.url, j.company) && sameRole(j, x)) || null;
      // Only for known re-posters: look for the employer's own board, and accept it only if this very role is on it.
      if (!rootJob && probe && reposter && !boardByCo.has(ck) && Date.now() - Date.parse(S.rootProbes[ck] || 0) > 7 * 864e5) {
        S.rootProbes[ck] = new Date().toISOString();
        search: for (const provider of ['ashby', 'greenhouse', 'lever', 'workable']) for (const slug of boardSlugs(named.name)) {
          let posts; try { posts = await fetchBoard({ provider, board: slug, company: named.name }); } catch (e) { if (e.resting) delete S.rootProbes[ck]; continue; }
          const hit = posts.find(p => sameRole(j, p)); if (!hit) continue;
          const b2 = addBoard(provider, slug, named.name, 'named in a re-post'); if (b2) { b2.polledOnce = true; b2.lastPolled = new Date().toISOString(); b2.openRoles = posts.length; }
          await ingestAll('ats', posts, true);
          rootJob = store.byId.get(store.dedupe.byUrl.get(canonicalUrl(hit.url))) || null; employer = named.name;
          break search;
        }
      }
    }
  }
  return { rootJob: rootJob === j ? null : rootJob, employer, reposter };
}
async function resolveRoots(fresh, opts) {
  const out = [];
  for (const j of fresh) {
    if (fromEmployer(j)) { out.push(j); continue; }
    let r = null; try { r = await findRoot(j, opts); } catch { /* leave the posting as it is */ }
    if (r?.rootJob) {
      const justFound = Date.now() - Date.parse(r.rootJob.firstSeen) < 2 * 6e4;
      log(`root: "${j.title}" from ${j.company} is ${r.rootJob.company}'s own listing; kept that one`);
      store.fold(r.rootJob, j);
      if (justFound && !out.includes(r.rootJob)) out.push(r.rootJob); // the original is new to us too: it gets the alert
      continue;
    }
    if (r?.reposter && !j.middleman) { j.middleman = { employer: r.employer || '' }; store.touch(); }
    out.push(j);
  }
  return out;
}
// One pass over what is already stored (no outside requests): fold or mark the re-posts that arrived before this existed.
// ---------------------------------------------------------------- direct links
// Community lists often hand out short links (go.vansh.nyc/…) that forward to the employer's own page.
// Follow each one once, keep the real address, and let Apply open it. If that address is already on file
// under another record, the two are the same role and become one.
S.redirects ||= {}; // short link -> [final address or '', when checked]
const shortQueue = []; let shortBusy = false;
const hasShort = j => (j.urls || [j.url]).some(u => u && isShortLink(u));
async function resolveShort(j) {
  let changed = false;
  for (const u of [...(j.urls || [j.url])]) {
    if (!u || !isShortLink(u)) continue;
    const key = canonicalUrl(u); let hit = S.redirects[key];
    if (!hit || (!hit[0] && Date.now() - Date.parse(hit[1]) > 864e5)) { hit = S.redirects[key] = [(await followRedirects(u)) || '', new Date().toISOString()]; store.touch(); await new Promise(r => setTimeout(r, 250)); }
    const final = hit[0]; if (!final || (j.urls || []).includes(final)) continue;
    const other = store.byId.get(store.dedupe.byUrl.get(canonicalUrl(final)));
    if (other && other !== j && store.byId.has(j.id)) { store.fold(other, j, { repost: false }); log(`direct: "${j.title}" at ${j.company} was already on file; merged`); return other; }
    store.dedupe.unindex(j); j.urls = [...new Set([...(j.urls || [j.url]), final])]; store.dedupe.index(j); changed = true;
    for (const h of harvestBoards(final)) addBoard(h.provider, h.board, j.company, 'followed link');
  }
  if (changed) { const best = bestLink(j.urls, j.company); if (best && linkRank(best, j.company) > linkRank(j.applyUrl || j.url, j.company)) j.applyUrl = best; store.touch(); }
  return j;
}
/** New roles: resolve the first few right away so their alerts carry the real link; queue the rest. */
async function directLinks(fresh) {
  const out = []; let inline = 0;
  for (const j of fresh) {
    if (!hasShort(j)) { out.push(j); continue; }
    if (inline++ >= 40) { shortQueue.push(j.id); out.push(j); continue; }
    let r = j; try { r = await resolveShort(j); } catch { }
    if (r === j) out.push(j); // folded into a role already on file: not new
  }
  return out;
}
if (!OFFLINE) setInterval(async () => {
  if (shortBusy || !shortQueue.length) return; shortBusy = true;
  try { for (let n = 0; n < 20 && shortQueue.length; n++) { const j = store.byId.get(shortQueue.shift()); if (j) await resolveShort(j).catch(() => { }); } }
  finally { shortBusy = false; }
}, 5000);
// Roles stored before this existed
if (!OFFLINE) setTimeout(() => { for (const j of S.jobs) if (hasShort(j) && !(j.urls || []).some(u => !isShortLink(u) && linkRank(u, j.company) === 3)) shortQueue.push(j.id); if (shortQueue.length) log(`direct: following ${shortQueue.length} short links in the background`); }, 20000);
// ---------------------------------------------------------------- posting text never fetched (src/fulltext.mjs, R-4.1-02)
// A role that holds only a title or a list row, whose link is a posting on a careers platform Lookout reads through its
// public interface, has that posting's text read in the background, a few requests a minute per host, at most
// DAILY_CAP a day; the role is then read again like any new posting. Settings, Sources has the count and a pause.
S.textReading ||= {};
/** The full-text reader's note on one site ({ last, restUntil }), shared with a careers reader that asks the same site. */
function hostNote(host) { return (S.textReading.hosts ||= {})[host] ||= {}; }
function textBoardOf(company, provider) { try { const b = S.boards[boardByCo.get(normCompany(company))]; return b?.provider === provider ? b.board : ''; } catch { return ''; } }
function textAllowed(host) { return !closedSite(host, S.settings.experimental); } // an experimental careers site only while it is switched on
const textPending = new Map(); let textFlush = null;
const textReader = new TextReader({
  jobs: () => S.jobs, state: S.textReading, log, paused: () => S.settings.textPause === true,
  work: () => personNow()?.work || [],
  boardOf: (company, provider) => textBoardOf(company, provider), allowed: textAllowed, restUntil: host => hosts.restUntil(host),
  get: getPostingJson,
  note: j => { store.touch(); if (store.byId.has(j.id)) textPending.set(j.id, j); },
  apply: (j, got) => {
    const r = store.rereadText(j, got);
    if (r.removed) { textPending.delete(j.id); broadcast('jobs', { removed: [j.id] }); log(`posting text: "${j.title}" at ${j.company} is not computing work by its full posting; set aside`); }
  },
});
let textCountsAt = 0, textCountsWas = null; // the counts walk every role: worked out at most every 30 seconds
function textCounts() { if (!textCountsWas || Date.now() - textCountsAt > 30e3) { textCountsWas = textReader.counts(); textCountsAt = Date.now(); } return { ...textCountsWas, paused: S.settings.textPause === true }; }
if (!OFFLINE) setInterval(async () => {
  try { await textReader.step(); } catch (e) { log('posting text failed', e.message); }
  // what changed reaches the window in one message every few seconds, as an update of those rows
  if (textPending.size && !textFlush) textFlush = setTimeout(() => { textFlush = null; const rows = [...textPending.values()].filter(j => store.byId.has(j.id)).map(rowNow); textPending.clear(); if (rows.length) broadcast('jobs', { updated: rows }); }, 5000);
}, 4000);
if (S.rootPass !== 1 && !OFFLINE) setTimeout(async () => {
  const before = S.jobs.length; const list = S.jobs.filter(j => !j.sources.some(s => s.source === 'ats'));
  await resolveRoots(list, { probe: false });
  S.rootPass = 1; store.touch();
  log(`root: checked ${list.length} stored roles, folded ${before - S.jobs.length} re-posts, marked ${S.jobs.filter(j => j.middleman).length}`);
}, 15000);
if (!OFFLINE) { setInterval(tick, 3000); tick(); } // test mode: nothing is polled
setInterval(() => { store.prune(); if (S.discoveryLog.length > 500) S.discoveryLog.length = 500; S.httpValidators = exportHttpValidators(); store.save().then(() => { if (!readingsBusy) keepReadings(); }).catch(e => log('save failed', e.message)); }, 15e3);
setInterval(() => { for (const res of sse) res.write('event: ping\ndata: {}\n\n'); }, 25e3); // heartbeat the page can see

// ---------------------------------------------------------------- For you (the window and the agent)
const ctxFor = () => ({ tracking: S.tracking, blocked: new Set((S.blockedCompanies || []).map(normCo)), mentions: fullMention });
function followedCos() { return new Set(S.watch.flatMap(w => [normCo(w.name), normCo(w.board)]).filter(Boolean)); }
/**
 * The rules that set this role aside now (or 'closed' / 'doubt' for one that is not open), counting only roles first
 * seen in the last 7 days that the lists would show otherwise; [] for any other role. The counts in Settings ("What
 * this set aside this week") and the list each count opens both come from here, so they always agree. A role with two
 * reasons counts on both (R-4.5-22).
 * `open` is what asideOpen made for this pass.
 */
const asideOpen = ctx => ({ ctx: { ...ctx, tracking: {} }, plain: null, doubtful: null });
function asideNow(j, r, open, weekAgo) {
  if (Date.parse(j.firstSeen || 0) < weekAgo) return [];
  const rules = r.o === 'aside' ? r.rules : r.o === 'closed' ? [r.rule] : [];
  if (!rules.length) return [];
  // with no filter set, only fields every stored role has are looked at, so no view of it has to be made (a test watches this)
  const test = rules.includes('doubt') ? (open.doubtful ||= matcher({ showDoubtful: true }, open.ctx)) : (open.plain ||= matcher({}, open.ctx));
  return test(j) ? rules : [];
}
// What the banner at the top of For you says for each profile fact a rule needed and did not have (R-4.5-21)
const NEED_SAID = { country: 'Add the country you live in', gradYear: 'Add your graduation year', years: 'Add your years of work', degree: 'Add your highest degree', grade: 'Add your grade (CGPA, GPA or percentage) to your degree in Education' };
/**
 * For you for the open profile ([{ j, r }]), in the order of R-4.6-10: fits of the last 14 days, close calls of the last
 * 14 days, older fits, then roles with two or more open facts; each section ordered by the person's kinds, a known
 * place, known skills, freshness and how many of the named skills they have. With `rule`: the roles first seen in the
 * last 7 days that this rule sets aside now.
 */
function forYouList(op, rule = '') {
  const ctx = ctxFor(); const now = Date.now(); const tr = S.tracking || {};
  const all = []; const by = { fit: 0, close: 0, notSettled: 0, aside: 0, closed: 0 }; const need = {}; let onFile = 0;
  const weekAgo = now - 7 * 864e5;
  // "From companies you follow" (R-4.6-17, RULES.md D16): after the main sections, the followed companies' fits
  // first, then (with "All roles") their other computing roles at the person's level, each with its reason. Roles that
  // are not open never come back here.
  const fol = rule ? new Set() : followedCos(); const follow = []; const followShow = engine.ensureFit(op).followRoles === 'fits' ? 'fits' : 'all';
  const LEVEL_RULES = new Set(['years', 'senior', 'overqualified']); const listed = matcher({}, ctx), open = asideOpen(ctx); // (see asideNow)
  const P = engine.personFor(op);
  for (const j of S.jobs) {
    const r = engine.judgeNow(op, j, P);
    if (rule) { if (asideNow(j, r, open, weekAgo).includes(rule)) all.push({ j, r }); continue; }
    if (!listed(j)) continue; onFile++;
    by[r.o === 'close' && r.notSettled ? 'notSettled' : r.o]++;
    for (const n of r.need) need[n] = (need[n] || 0) + 1;
    const st = tr[j.id]?.status; const done = !!st && st !== 'saved';
    if (fol.size && r.o !== 'closed' && fol.has(normCo(j.company))) {
      const fits = r.o === 'fit'; const levelOk = !(r.rules || []).some(x => LEVEL_RULES.has(x)) && !(r.open || []).some(x => x.f === 'level');
      if (fits || (followShow === 'all' && j.cs !== false && levelOk)) follow.push({ j, r, sec: 4, fits, key: [fits ? 0 : 1, ...orderKey(j, r, now, done, 'jobs')] });
    }
    const sec = sectionOf(j, r, now); if (sec < 0) continue;
    all.push({ j, r, sec, key: orderKey(j, r, now, done) });
  }
  if (!rule) all.sort((a, b) => compareKeys(a.key, b.key)); else all.sort((a, b) => effectiveTime(b.j) - effectiveTime(a.j));
  follow.sort((a, b) => compareKeys(a.key, b.key));
  return { all, by, onFile, need, follow, followShow };
}
/** One outcome as the window and the agent see it: the facts, without the skills lists' internals. */
const outcomeOut = r => ({ o: r.o, rule: r.rule, why: r.why, also: r.also?.length ? r.also : undefined, rules: r.rules, open: r.open?.length ? r.open : undefined, notSettled: r.notSettled || undefined,
  cautions: r.cautions?.length ? r.cautions : undefined, outside: r.outside || undefined, abroadShown: r.abroadShown || undefined, placeIn: r.placeIn, mine: r.mine || undefined, unpaid: r.unpaid || undefined,
  lines: r.lines, labels: r.labels, order: r.order, alert: r.alert, apply: r.apply, base: r.base, kwAlso: r.kwAlso, byRule: r.byRule,
  skills: { state: r.skills.state, h: r.skills.h, n: r.skills.n, line: r.skills.line, have: r.skills.have, missing: r.skills.missing, nice: r.skills.nice } });

// ---------------------------------------------------------------- HTTP API
function json(res, code, v) { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(v)); }
async function body(req, limit = 2e6) { let s = ''; for await (const c of req) { s += c; if (s.length > limit) throw new Error('Request too large'); } return s ? JSON.parse(s) : {}; }
// "Let Lookout start your agent" (src/runagent.mjs): off until the person switches it on; the installation's setting.
const runner = makeRunner({ S, key: () => S.settings.agentKey, connected: () => agent.connected(), port: PORT, serverPath: path.join(ROOT, 'mcp', 'server.mjs'), onChange: () => store.touch(), log });
// A company's reputation (src/reputation.mjs): its page, the look-up, and three tools for the person's agent.
const rep = reputationService({ S, store, ai, agent: () => agent.connected(), runner, normCompany, fundingInfo, effectiveTime, broadcast, json, body, log, isLoopbackAddr, ownPage: ownOrigin });
/** The look the page reports (and an agent may set): theme, accent, font, density, the page colours. */
function cleanAppearance(b = {}) {
  const pick = (v, ok) => ok.includes(v) ? v : null; const col = v => /^#[0-9a-f]{6}$/i.test(v || '') ? String(v).toLowerCase() : null;
  return { theme: pick(b.theme, ['system', 'light', 'dark', 'contrast-light', 'contrast-dark']) || 'system', shown: pick(b.shown, ['light', 'dark', 'contrast-light', 'contrast-dark']), accent: col(b.accent), font: pick(b.font, ['classic', 'sans', 'serif', 'mono']) || 'classic', density: pick(b.density, ['comfortable', 'compact']) || 'comfortable', bg: col(b.bg), text: col(b.text), live: col(b.live) };
}
/** The computer's settings Settings and an agent change the same way. */
function setComputer(key, v) {
  const s = S.settings;
  if (key === 'scope') {
    if (!['computing', 'all'].includes(v) || v === s.scope) return;
    s.scope = v; const dropped = store.applyScope();
    if (v === 'all') { S.httpValidators = {}; clearHttpValidators(); for (const bd of boards()) { delete bd.listed; delete bd.missing; } } // read everything again, in full
    for (const k of Object.keys(nextAt)) if (k !== 'lists') nextAt[k] = 0;
    if (dropped) broadcast('jobs', { added: [], removed: [], resync: true });
    log(`scope: keeping ${v === 'all' ? 'every field' : 'computer-science roles'}${dropped ? `; ${dropped} roles in other fields set aside` : ''}`);
  } else if (key === 'pace') { if (['auto', 'saver', 'slow'].includes(v) && v !== s.pace) { s.pace = v; for (const k of Object.keys(nextAt)) if (k !== 'lists') nextAt[k] = Math.min(nextAt[k] || 0, Date.now() + paced(60e3)); } }
  else if (key === 'linkedinSearches') { s.linkedinSearches = (v || []).map(x => ({ keywords: String(x?.keywords || '').trim().slice(0, 80), location: String(x?.location || '').trim().slice(0, 80), remote: !!x?.remote })).filter(x => x.keywords).slice(0, 12); nextAt.linkedin = 0; }
  else if (key === 'discover' || key === 'autoUpdateList') s[key] = !!v;
  else if (key === 'textPause') s.textPause = v === true;
  else if (key === 'aiModel') { if (!validModel(v)) throw new Error('That is not a model name (for example gemini-3.5-flash-lite).'); s.aiModel = v; }
  else if (key === 'aiBudget') s.aiBudget = v;
  else if (key === 'appearance') s.appearance = cleanAppearance(v || {});
  store.touch();
}
/** Follow a company's careers board (Sources, Watch a company): { url or provider and board, name }. */
async function addWatch(input, name = '', given = null) {
  let target = given;
  if (!target && input) target = detectInText(input) || (/^https?:/.test(input) ? await detectAts(input, name) : null);
  if (!target || !ATS_PROVIDERS.includes(target.provider)) throw new Error('Could not find a Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Recruitee, Oracle or Workday (myworkdaysite.com) board at that address.');
  if (!boardAllowed(target, S.settings.experimental)) throw new Error(experimentalOffMessage(target.provider));
  if (S.watch.some(w => w.provider === target.provider && w.board.toLowerCase() === target.board.toLowerCase())) return { already: true };
  try { await fetchBoard(target); } catch (e) { throw new Error(`Board ${target.provider}/${target.board} did not respond (${e.message}).`); }
  const w = { id: Date.now().toString(36), name: name || target.board, ...target, addedAt: new Date().toISOString() };
  S.watch.unshift(w); store.touch(); nextAt.ats = 0; return w;
}
// What an agent may change, the five things it never may, and the record of what it changed (src/agentsettings.mjs)
const agentSet = agentSettings({ S, store, yrs, allProfiles, broadcast: (t, x) => { layerMemo.clear(); broadcast(t, x); }, log, cleanProfile, fitOf: p => engine.ensureFit(p),
  setFit: (p, set) => { const { fit: next, errors } = editFit(engine.ensureFit(p), { set }); if (errors.length) throw new Error(errors.join('; ')); p.entry.fit = next; store.touch(); },
  sourceIds: () => allSources().map(s => ({ id: s.id, name: s.name, ...(sourceAllowed(s.id) ? {} : { experimental: 'off: only the person switches it on, in Settings' }) })), addWatch: (u, n) => addWatch(u, n), setComputer, cleanAppearance,
  slotFor: t => tuning.slotFor(t), onUndo: e => tuning.onUndo(e) });
// Keeping the rules sharp (src/tuning.mjs): a review of a batch of roles by the person's agent now and then, and the word
// lists adjusted from what reviews show, with guard rails Lookout enforces. The overlay is data/vocab-overlay.json.
function applyOverlay(_ov, { skills = false, words = [] } = {}) {
  store.vocabKey = loadVocab();
  if (skills) { // a skill change: the roles whose text holds its words have their skills read again
    let n = 0; const ws = words.map(w => String(w).toLowerCase()).filter(Boolean);
    for (const j of S.jobs) { const t = `${j.title}\n${j.description || ''}`.toLowerCase(); if (!ws.some(w => t.includes(w))) continue; const s = readSkills(j); if (JSON.stringify(s) !== JSON.stringify(j.skills)) { j.skills = s; n++; } }
    if (n) log(`tuning: the skills of ${n} role${n === 1 ? ' were' : 's were'} read again`);
  }
  const r = store.relabel({ why: 'vocab', log }); layerMemo.clear(); nicheCache = null;
  broadcast('jobs', { added: [], removed: [], resync: true }); void r;
}
const tuning = tuningService({ S, store, engine, yrs, agentSet: () => agentSet, openProfile, runner, ctxFor: p => layerCtxFor(p), log, broadcast,
  vocabBase, readOverlay, writeOverlay, applyOverlay });
{ // the scheduler: every 10 minutes (in test mode only when a test asks for it, so no run starts on its own)
  const every = Number(process.env.LOOKOUT_TUNING_TICK_MS) || (OFFLINE ? 0 : 10 * 60e3);
  if (every) { setTimeout(() => tuning.tick(), Math.min(every, 2 * 60e3)); setInterval(() => tuning.tick(), every); }
}
// The person's own CV template (src/cvtemplate.mjs): kept in the data folder, read by rules, followed by the agent's CV PDFs.
// The résumé file the person last imported (src/cvpicks.mjs), kept for their agent to read
const cvSource = cvSourceService({ DATA_DIR, profileId: () => S.activeProfile, json });
const cvTemplate = cvTemplateService({ DATA_DIR, profileId: () => S.activeProfile, json, rawBody, log, browser: () => ({ openBrowser, pickBrowser, choice: S.settings.browser === 'none' ? 'auto' : S.settings.browser }) });
// The agent connector (src/agent.mjs, mcp/server.mjs): a person's own AI agent working in Lookout.
const agent = agentApi({ recordTrack: agentSet.recordTrack, S, store, engine, ai, view, fundingInfo, fit, effectiveTime, normCompany, srcLabel, linkRank, queueContacts, broadcast, json, body, log, cvTemplate, cvSource,
  save: () => store.save(), openProfile, allProfiles, ctxFor: () => ctxFor(), matchesView: (j, f, ctx) => matches(view(j), f, ctx), forYouItems: op => forYouList(op), outcomeOut,
  PORT, ROOT, DATA_DIR, APP_VERSION, browser: { openBrowser, pickBrowser }, tools: { ...rep.tools, ...agentSet.tools, ...tuning.tools, ...Object.fromEntries(FORM_TOOLS.map(n => [n, (a, op, who) => formHands.tools[n](a, op, who)])) },
  onPrepared: (op, ap, o) => applySend.prepared(op, ap, o), send: () => applySend, extState: () => extState() });
// The browser extension as the person's hands (src/applysend.mjs, extension/autoapply.js): a prepared application goes to
// the person's own browser, where the extension fills it and, in Apply for me, sends it. Lookout opens one form at a
// time in the default browser; in test mode it only writes that it would have (the log line the tests read).
// an application stopped for the person: their phone says what it needs, at once
const tellNeeds = ap => needsPush(S.settings, ap, { phoneUrl: phoneBase() }).then(r => log(`apply: ${ap.title} at ${ap.company} needs you (${ap.hold?.kind || 'other'}); ${r.skipped ? `no phone alert: ${r.skipped}` : 'phone alert sent'}`)).catch(e => log(`apply: ${ap.title} at ${ap.company} needs you; the phone alert was not sent`, e.message));
const applySend = applySender({ S, store, log, broadcast, openProfile, tell: tellNeeds, applyRules: (op, id) => agent.applyRules(op, id), offline: OFFLINE,
  open: OFFLINE ? () => true : systemOpener, openLimitMs: OFFLINE ? Number(process.env.LOOKOUT_TEST_OPEN_LIMIT_MS) || 0 : 0 });
/** Whether the extension is paired (it has used its key) and may act by itself (it reports its permission, /api/ext/*?auto=). */
const extState = () => ({ paired: !!S.settings.extSeen, seen: S.settings.extSeen || null, auto: S.settings.extAuto?.on === true, autoAt: S.settings.extAuto?.at || null });
// "Make my CV for this role" and "Prepare this application" (src/rolerun.mjs): runs of the person's agent for one role
// The person's agent fills the employer's form with the extension as its hands (src/formhands.mjs): a relay of commands
// between the agent's form tools and the extension's long poll (/api/ext/hands), one form at a time.
const formHands = formHandsService({ S, store, log, broadcast, openProfile, runner, applySend: () => applySend, agent: () => agent, cvSource, offline: OFFLINE,
  open: OFFLINE ? () => true : systemOpener, limits: OFFLINE && process.env.LOOKOUT_TEST_HANDS_MS ? { commandMs: Number(process.env.LOOKOUT_TEST_HANDS_MS), fillMs: Number(process.env.LOOKOUT_TEST_HANDS_MS), pressMs: Number(process.env.LOOKOUT_TEST_HANDS_MS) } : {} });
const roleRuns = roleRunService({ S, store, engine, runner, openProfile, broadcast, json, body, log, isLoopbackAddr, ownPage: ownOrigin, extState: () => extState() });
// Rendered CV PDFs of finished roles, for profiles that chose to delete them: shortly after start-up, then once a day
{ const cleanCv = () => agent.cleanupCv().catch(e => log('cv files:', e.message)); setTimeout(cleanCv, 15e3).unref?.(); setInterval(cleanCv, 864e5).unref?.(); }
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

function sourcesMeta() {
  return [
    ...allSources().map(s => ({ id: s.id, name: s.name, every: Math.round(paced(s.every * 1000) / 1000), home: s.home, trust: s.trust, kind: 'jobs', dynamic: !!s.dynamic, ...(EMPLOYER_SOURCES.has(s.id) ? { direct: true } : {}), off: S.settings.offSources.includes(s.id) || !sourceAllowed(s.id), ...(EXP_SOURCES.has(s.id) ? { experimental: true } : {}), ...publicStatus(s.id) })),
    { id: 'ats', name: 'Company career pages (ATS)', every: 30, home: '', trust: 'Direct from each company’s own Greenhouse / Lever / Ashby / Workable / SmartRecruiters / Recruitee / YC / Oracle / Workday board, polled more often when it is busy (see Settings → Sources for the pace)', kind: 'jobs', ...publicStatus('ats') },
    { id: 'investors', name: 'Investor portfolio pages', every: 86400, home: '', trust: `Companies newly added to the public portfolio pages of ${INVESTORS.filter(v => investorAllowed(v, S.settings.experimental)).map(v => v.name).join(', ')}. Each page is read once a day; only the company name and website are kept`, kind: 'funding', ...publicStatus('investors') },
    { id: 'funding', name: 'Funding news + YC batches', every: 300, home: '', trust: FUNDING_FEEDS.map(f => f.name).join(', ') + ', yc-oss', kind: 'funding', ...publicStatus('funding') },
  ];
}
function discoveryOverview() {
  const now = Date.now(); const all = boards();
  const tiers = { '1 min': 0, '2 min': 0, '3 min': 0, '10 min': 0, '15 min': 0, '30 min': 0, '60 min': 0, 'backing off': 0 };
  const name = ms => ms === 60e3 ? '1 min' : ms === 120e3 ? '2 min' : ms === 180e3 ? '3 min' : ms === 600e3 ? '10 min' : ms === 900e3 ? '15 min' : ms === 1800e3 ? '30 min' : ms === 3600e3 ? '60 min' : 'backing off';
  const byProvider = {}; const byVia = {};
  for (const b of all) { if (boardAllowed(b, S.settings.experimental)) tiers[name(boardInterval(b, now))]++; /* a switched-off experimental board is not checked at any pace */ byProvider[b.provider] = (byProvider[b.provider] || 0) + 1; byVia[b.via || 'other'] = (byVia[b.via || 'other'] || 0) + 1; }
  const top = all.filter(b => b.newCount).sort((a, b) => b.newCount - a.newCount).slice(0, 12).map(b => ({ company: b.company, provider: b.provider, newCount: b.newCount, lastNewAt: b.lastNewAt }));
  const yieldRows = allSources().map(s => { const st = S.sourceStatus[s.id] || {}; return { id: s.id, name: s.name, seen: st.seen || 0, unique: st.unique || 0, dynamic: !!s.dynamic }; });
  return { boards: all.length, tiers, byProvider, byVia, top, log: S.discoveryLog.slice(0, 60), lists: S.dynamicSources, yield: yieldRows, listsStatus: S.sourceStatus.lists || null, nextListSearch: nextAt.lists || null, sourceCount: allSources().length + 1, pace: S.settings.pace, tierLabels: S.settings.pace === 'auto' ? null : Object.fromEntries(Object.entries(TIER_MS).map(([k, ms]) => [k, k === 'backing off' ? k : fmtDur(paced(ms))])) };
}
function signals() {
  const jobsByCo = new Map();
  for (const j of S.jobs) { const k = normCompany(j.company); jobsByCo.set(k, (jobsByCo.get(k) || 0) + 1); }
  return Object.values(S.companies).map(c => ({ c, f: fundingInfo(c) })).filter(x => x.f)
    .map(({ c, f }) => ({ key: c.key, name: c.name, website: c.website || '', oneLiner: c.oneLiner || '', industry: c.industry || '', teamSize: c.teamSize || null, yc: c.yc || '', funding: f, rounds: c.funding || [], isHiring: !!c.isHiring, ats: c.ats || null, atsCheckedAt: c.atsCheckedAt || null, openJobs: jobsByCo.get(c.key) || 0, contacts: c.contacts ? { emails: c.contacts.emails.slice(0, 4), founders: c.contacts.founders || [] } : null, founders: c.founders || [] }))
    .sort((a, b) => (b.funding.at || '0').localeCompare(a.funding.at || '0') || b.openJobs - a.openJobs);
}

async function route(req, res) {
  const url = new URL(req.url, 'http://x'); const p = url.pathname; const m = req.method;
  const denied = guard(req, p, url);
  if (denied) {
    if ((req.headers.accept || '').includes('text/html')) { res.writeHead(denied[0], { 'content-type': 'text/html; charset=utf-8' }); return res.end(`<!doctype html><meta charset="utf-8"><title>Lookout</title><body style="font:16px system-ui;padding:40px;max-width:560px">${denied[1]}</body>`); }
    return json(res, denied[0], { error: denied[1] });
  }
  // a phone opening its link: remember the key in a cookie, then show the app
  // (the address with the key is never written to the log: the redirect drops it at once)
  if (m === 'GET' && url.searchParams.get('key') && !isLocalReq(req)) {
    // Through the tunnel (https): Secure, so the cookie never travels unencrypted, and kept 30 days. SameSite=Lax, not
    // Strict: a tap on "Open in Lookout" in an alert is a link from another app, and with Strict the browser would leave
    // the cookie off that first request and show the "open it with its link" page. Lax sends it only on top-level GET
    // navigations; every change still needs Lookout's own page (the Origin check in guard()).
    const viaTunnel = (!!tunnelHost() && hostOf(req) === tunnelHost()) || /^https$/i.test(String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim());
    const cookie = viaTunnel ? `lk_key=${S.settings.deviceKey}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=2592000` : `lk_key=${S.settings.deviceKey}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000`;
    res.writeHead(302, { 'set-cookie': cookie, location: '/', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' }); return res.end();
  }
  if ((p.startsWith('/api/agent/') || p.startsWith('/api/connect') || p.startsWith('/api/approvals') || p.startsWith('/api/work/')) && await agent.route(req, res, m, p, url)) return;
  if ((p === '/api/company' || p.startsWith('/api/reputation/') || p.startsWith('/api/agent-runs')) && await rep.route(req, res, m, p, url)) return;
  if (p === '/api/role-run' && await roleRuns.route(req, res, m, p, url)) return;
  if (p === '/api/cv-template' && await cvTemplate.route(req, res, m, p, url)) return;
  if (p === '/api/resume/source' && await cvSource.route(req, res, m, p, () => !!S.settings.profile?.resume)) return;
  if (m === 'GET' && p === '/api/events') {
    // no-transform and x-accel-buffering: a tunnel or proxy in between passes each event on at once instead of holding it
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    res.write('retry: 3000\n\n'); sse.add(res); req.on('close', () => sse.delete(res)); return;
  }
  if (m === 'GET' && p === '/api/jobs') {
    // the first start of a new version has every posting still to read: other questions are answered in between
    for (let i = 0, t = performance.now(); i < S.jobs.length; i++) { readPosting(S.jobs[i]); if (performance.now() - t > 40) { await new Promise(r => setImmediate(r)); t = performance.now(); } }
    // ?since=<what the last answer said>: every role's id, in order, and only the rows made since
    const [run, rev] = String(url.searchParams.get('since') || '').split('.'); const from = run === LIST_RUN && /^\d+$/.test(rev) ? Number(rev) : -1;
    const parts = [Buffer.from('{"jobs":[')], comma = Buffer.from(',');
    for (const j of S.jobs) { const row = slimJson(j); if (slimRows.get(j.id).rev <= from) continue; if (parts.length > 1) parts.push(comma); parts.push(row); }
    parts.push(Buffer.from(`],${from >= 0 ? `"ids":${JSON.stringify(S.jobs.map(j => j.id))},` : ''}"since":"${LIST_RUN}.${listRev}","now":${Date.now()}}`));
    const body = Buffer.concat(parts);
    // made smaller for a phone; on this computer that would only take longer than sending it as it is
    if (/\bgzip\b/.test(req.headers['accept-encoding'] || '') && !isLocalReq(req)) {
      const gz = await new Promise((ok, bad) => zlib.gzip(body, { level: 1 }, (e, b) => e ? bad(e) : ok(b)));
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'content-encoding': 'gzip', 'cache-control': 'no-store' }); return res.end(gz);
    }
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); return res.end(body);
  }
  if (m === 'GET' && p.startsWith('/api/job/')) { // reading a role changes nothing
    const j = store.byId.get(decodeURIComponent(p.slice(9))); if (!j) return json(res, 404, { error: 'Not found' });
    return json(res, 200, view(j));
  }
  if (m === 'POST' && /^\/api\/job\/[^/]+\/check$/.test(p)) { // a LinkedIn-only role is looked at again as it is opened
    const j = store.byId.get(decodeURIComponent(p.slice(9, -6))); if (!j) return json(res, 200, {}); // it may just have been removed
    return json(res, 200, (await checkLinkedInNow(j).catch(() => null)) || {});
  }
  // Recent alerts (R-4.8-10): every row of the last 30 days, a page at a time, newest first, each with its state; a
  // role the employer took down since says so
  if (m === 'GET' && p === '/api/alerts') {
    const page = Math.max(1, Number(url.searchParams.get('page')) || 1), per = Math.min(200, Math.max(1, Number(url.searchParams.get('per')) || 50));
    const all = S.alerts; const rows = all.slice((page - 1) * per, page * per).map(r => { const j = store.byId.get(r.jobId); return { ...r, ck: undefined, down: !j || !!j.closedAt || undefined }; });
    return json(res, 200, { total: all.length, page, per, phone: !!S.settings.ntfyTopic, rows });
  }
  if (m === 'GET' && p === '/api/meta') {
    viewsFollow();
    const { ntfyToken, extKey, deviceKey, githubToken, geminiKey, agentKey, ...settings } = S.settings;
    return json(res, 200, { sourceInfo: await sourcesInfo(), profiles: S.profiles.map(p => ({ id: p.id, label: p.label, active: p.id === S.activeProfile })), settings: { ...settings, profile: publicProfile(settings.profile), hasToken: !!ntfyToken, hasGithubToken: !!githubToken, hasGeminiKey: !!geminiKey, aiModels: GEMINI_MODELS }, scanState: publicScanState(), updates: publicUpdates(), learn: S.settings.learn !== false, filterSets: S.filterSets, tracking: S.tracking, blockedCompanies: S.blockedCompanies, companyAliases: companyAliases(), workKinds: workKinds(), person: personNow(), sources: sourcesMeta(), watch: S.watch, alerts: S.alerts.slice(0, 50), funding: S.funding.slice(0, 300), stats: { jobs: S.jobs.length, companies: Object.keys(S.companies).length, boards: boards().length, funded: Object.values(S.companies).filter(c => fundingInfo(c)).length } });
  }
  if (m === 'GET' && p === '/api/signals') return json(res, 200, { companies: signals() });
  if (m === 'GET' && p === '/api/niches') return json(res, 200, niches());
  if (m === 'GET' && p === '/api/predictions') return json(res, 200, predictions());
  if (m === 'GET' && p === '/api/investors') return json(res, 200, { investors: publicInvestors() });
  if (m === 'GET' && p === '/api/discovery') return json(res, 200, discoveryOverview());
  if (m === 'GET' && p.startsWith('/api/contacts/')) {
    const j = store.byId.get(decodeURIComponent(p.slice(14))); if (!j) return json(res, 404, { error: 'Not found' });
    return json(res, 200, await contactsFor(j, url.searchParams.get('refresh') === '1'));
  }
  // Lookout.exe is closing: it asks the scanner it started to save and stop, with the key it gave it at its start. Nobody
  // else has that key, so no page and no agent can stop Lookout; a scanner started another way has none and refuses.
  if (m === 'POST' && p === '/api/shutdown') {
    if (!isLocalReq(req) || !sameKey(String(req.headers['x-lookout-exit'] || ''), EXIT_KEY)) return json(res, 403, { error: 'Only the Lookout window that started this scanner.' });
    json(res, 200, { ok: true }); setImmediate(() => leave('the Lookout window was closed')); return;
  }
  if (m === 'POST' && p === '/api/scan') { scanAllRequested = true; nextAt.ats = 0; nextAt.funding = 0; return json(res, 200, { ok: true }); }
  if (m === 'POST' && p === '/api/filter-sets') {
    const b = await body(req); const name = String(b.name || '').trim().slice(0, 60);
    if (!name) return json(res, 400, { error: 'Give the filter set a name.' });
    const existing = S.filterSets.find(f => f.id === b.id);
    const channel = String('channel' in b ? b.channel || '' : existing?.channel || '').trim().slice(0, 200);
    if (channel) { try { resolveChannel(S.settings, channel); } catch (e) { return json(res, 400, { error: e.message }); } }
    // loud: the view's own step on ntfy's scale ('min', 'low', 'default', 'high', 'max'), or '' for the one in Settings → Phone alerts
    const loud = 'loud' in b ? loudLevel(b.loud) : loudLevel(existing?.loud);
    const rec = { id: existing?.id || `fs-${Date.now().toString(36)}`, name, alert: !!b.alert, channel, loud, filters: renameFilters(b.filters || {}) }; // old field names are stored as today's (D5)
    // the starting view goes on following the country while only its bell is changed, and when a deleted one is put back
    if (existing?.follows || b.follows === true) { const f = isHomeView(rec, countryName(S.settings.profile.country)); if (f) rec.follows = true; else if (existing) delete existing.follows; }
    if (existing) Object.assign(existing, rec); else S.filterSets.push(rec);
    store.touch(); await store.save(); return json(res, 200, rec);
  }
  if (m === 'DELETE' && p.startsWith('/api/filter-sets/')) { const id = decodeURIComponent(p.slice(17)); S.filterSets = S.filterSets.filter(f => f.id !== id); store.touch(); return json(res, 200, { ok: true }); }
  if (m === 'POST' && p === '/api/track') {
    const b = await body(req); if (!store.byId.has(b.id)) return json(res, 404, { error: 'Unknown job' });
    const prev = S.tracking[b.id] || {};
    const next = { status: 'status' in b ? (b.status === 'hidden' ? prev.status || '' : b.status || '') : prev.status || '', hidden: 'hidden' in b ? !!b.hidden : b.status === 'hidden' ? true : !!prev.hidden, note: 'note' in b ? String(b.note || '').slice(0, 2000) : prev.note || '', at: new Date().toISOString() };
    // "at" is when the role entered its stage, so a note or a reply answer on the same stage does not restart it.
    if (prev.status && next.status === prev.status && prev.at) {
      next.at = prev.at; if (prev.replied) next.replied = prev.replied; if (prev.askedAt) next.askedAt = prev.askedAt;
      // "Any reply?": yes records when you said so; no records when you were asked, so the question waits another week
      if (b.reply === 'yes') { next.replied = new Date().toISOString(); delete next.askedAt; }
      else if (b.reply === 'no') { next.askedAt = new Date().toISOString(); delete next.replied; }
      else if (b.reply === '') { delete next.replied; delete next.askedAt; }
    }
    if (!next.status && !next.hidden && !next.note) delete S.tracking[b.id]; else S.tracking[b.id] = next;
    store.touch(); return json(res, 200, S.tracking[b.id] || null);
  }
  if (m === 'POST' && p === '/api/block') {
    const b = await body(req); const name = String(b.company || '').trim(); if (!name) return json(res, 400, { error: 'company required' });
    S.blockedCompanies = S.blockedCompanies.filter(c => c.toLowerCase() !== name.toLowerCase() && normCo(c) !== normCo(name)); // every spelling with the same company key (R-4.3-10)
    if (b.block !== false) S.blockedCompanies.push(name);
    store.touch(); return json(res, 200, { blockedCompanies: S.blockedCompanies });
  }
  // "Not computing work" (R-4.2-14, D10): the open profile sets one role aside for itself, or undoes it. After the same
  // correction on three roles whose titles read alike, a suggestion for the vocabulary is logged.
  if (m === 'POST' && p === '/api/notcs') {
    const b = await body(req); const id = str(b.id, 80); const prof = S.settings.profile || {};
    const listNow = Array.isArray(prof.notComputing) ? prof.notComputing : [];
    let next;
    if (b.on === false) next = listNow.filter(x => x.id !== id);
    else {
      const j = store.byId.get(id); if (!j) return json(res, 404, { error: 'Unknown job' });
      next = [...listNow.filter(x => x.id !== id), { id, title: str(j.title, 200), company: str(j.company, 120), at: new Date().toISOString() }];
      const pat = titlePattern(j.title); const same = next.filter(x => titlePattern(x.title) === pat);
      if (pat && same.length === 3) {
        S.vocabSuggestions = [{ pattern: pat, titles: same.map(x => x.title), at: new Date().toISOString() }, ...(S.vocabSuggestions || []).filter(x => x.pattern !== pat)].slice(0, 100);
        log(`vocabulary suggestion: 3 roles titled like "${pat}" were marked not computing work (${same.map(x => `"${x.title}"`).join(', ')})`);
      }
    }
    S.settings.profile = cleanProfile({ ...prof, notComputing: next }, prof); store.touch(); await store.save();
    return json(res, 200, { profile: publicProfile(S.settings.profile), person: personNow() });
  }
  if (m === 'POST' && p === '/api/settings') {
    const b = await body(req); const s = S.settings;
    // through a tunnel: never the program Lookout runs to read pages, nor what the person's agent may read
    if (isOutside(req) && (('browser' in b && (str(b.browser, 400) || 'auto') !== s.browser) || ('agentContact' in b && (b.agentContact === true) !== !!s.agentContact)))
      return json(res, 403, { error: 'Only on the computer running Lookout: the browser Lookout uses and what your agent may read are never changed through a tunnel.' });
    for (const k of ['ntfyServer', 'ntfyTopic', 'quietHours']) if (k in b) s[k] = String(b[k] || '').trim();
    if ('ntfyToken' in b && b.ntfyToken !== '••••') s.ntfyToken = String(b.ntfyToken || '').trim();
    if ('desktopNotify' in b) s.desktopNotify = !!b.desktopNotify;
    if ('loudness' in b) s.loudness = cleanLoudness(b.loudness, s.loudness); // the kinds sent are changed, the rest kept
    if ('discover' in b) s.discover = !!b.discover;
    if ('textPause' in b) s.textPause = b.textPause === true; // pause reading posting text (src/fulltext.mjs)
    if ('autoUpdateList' in b) s.autoUpdateList = !!b.autoUpdateList;
    if (['computing', 'all'].includes(b.scope)) setComputer('scope', b.scope); // which fields Lookout keeps
    if (['auto', 'saver', 'slow'].includes(b.pace)) setComputer('pace', b.pace);
    if (Array.isArray(b.linkedinSearches)) setComputer('linkedinSearches', b.linkedinSearches);
    if (b.profile) s.profile = cleanProfile(b.profile, s.profile);
    if ('browser' in b) s.browser = str(b.browser, 400) || 'auto';
    if ('githubToken' in b && b.githubToken !== '••••') s.githubToken = str(b.githubToken, 200);
    if ('learn' in b) s.learn = !!b.learn;
    // AI: the key like the other secrets ('••••' means unchanged), a model name that can only be a model name, a limit
    // how many alerts with sound a day (R-4.8-07): a whole number, 0 for no limit
    if ('alertDaily' in b) s.alertDaily = dailyLimit(b.alertDaily);
    // (smartAlerts, "Only tell me about roles that fit my profile", is gone, R-4.8-01: sent by an older page, it is ignored)
    // (chooser, show, alertFor, matchFloor and applyMinScore are gone with the match number, D1: sent by an older page,
    // they are ignored)
    // Applying: the open profile's own (src/agent.mjs); the contact-details switch for agents is the computer's
    if ('applyMode' in b) { if (!['ask', 'auto'].includes(b.applyMode)) return json(res, 400, { error: 'Applying is Ask me first or Apply for me.' }); s.applyMode = b.applyMode; }
    for (const [k, lo, hi, what] of [['applyDaily', 0, 100, 'At most is a whole number from 0 to 100 a day.'], ['applyFirstN', 0, 1000, 'The first applications that come to you is a whole number from 0 to 1000.']])
      if (k in b) { const n = Number(b[k]); if (b[k] === '' || !Number.isInteger(n) || n < lo || n > hi) return json(res, 400, { error: what }); s[k] = n; }
    if ('applyPaused' in b) s.applyPaused = b.applyPaused === true;
    if ('applyMode' in b || 'applyPaused' in b) applySend.pump(); // paused or Ask me first: nothing more is sent (src/applysend.mjs)
    if ('agentContact' in b) s.agentContact = b.agentContact === true;
    if ('geminiKey' in b && b.geminiKey !== '••••') { const k = str(b.geminiKey, 200); if (k && !/^[\x21-\x7e]{10,200}$/.test(k)) /* printable, no spaces or line breaks: it goes into a header */ return json(res, 400, { error: 'That does not look like a Gemini API key.' }); s.geminiKey = k; }
    if ('geminiKey' in b) delete s.geminiSearchRefused; // a new key, or the same one saved again (billing may have been added): it may search now
    if ('aiModel' in b) { const mdl = str(b.aiModel, 60) || DEFAULT_MODEL; if (!validModel(mdl)) return json(res, 400, { error: 'That is not a model name (for example gemini-3.5-flash-lite).' }); s.aiModel = mdl; }
    if ('aiBudget' in b) { const n = Number(b.aiBudget); if (b.aiBudget === '' || !Number.isInteger(n) || n < 0 || n > 5000) return json(res, 400, { error: 'The daily limit is a whole number from 0 to 5000.' }); s.aiBudget = n; }
    if (b.profile) engine.ensureFit(openProfile()); // a changed profile gets a new fit profile at once, by fixed rules
    if (b.experimental && typeof b.experimental === 'object') { // only ever switched by the person, one at a time, from Settings
      for (const k of EXP_KEYS) if (k in b.experimental) { const on = b.experimental[k] === true; if (on !== s.experimental[k]) { s.experimental[k] = on; log(`experimental: ${EXP_LABEL(k)} switched ${on ? 'on' : 'off'}`);
        if (on && EXP_SOURCES.has(k)) { s.offSources = s.offSources.filter(x => x !== k); nextAt[k] = 0; } } } // switched on: read now
      nextAt.ats = 0; nextAt.investors = 0;
    }
    store.touch(); await store.save(); return json(res, 200, { ok: true });
  }
  if (m === 'POST' && p === '/api/resume') {
    // Read a résumé on this computer and hand back what was found. Nothing is saved until the profile is, and nothing
    // is sent anywhere. A LinkedIn PDF (?for=linkedin) is read the same way.
    try {
      const raw = await rawBody(req); const file = str(url.searchParams.get('name'), 120);
      // a file is read with its layout (sizes, bold, columns, list items); pasted text has only its words
      const text = /json/.test(req.headers['content-type'] || '') ? str(JSON.parse(raw.toString('utf8') || '{}').text, 60000) : readDoc(raw, file);
      const plainText = typeof text === 'string' ? text : text.text;
      if (plainText.replace(/\s/g, '').length < 80) return json(res, 400, { error: 'There is not enough text there to read a résumé from.' });
      const parsed = parseResume(text);
      // a résumé's file itself is kept for the person's agent (get_cv_brief), replacing the one kept before; a LinkedIn PDF is not
      if (url.searchParams.get('for') !== 'linkedin') await cvSource.put(S.activeProfile, typeof text === 'string' ? Buffer.from(plainText, 'utf8') : raw, typeof text === 'string' ? 'pasted text' : file, plainText, typeof text === 'string' ? 'text' : text.kind).catch(e => log('resume: the source file was not kept', e.message));
      return json(res, 200, { file, parsed });
    } catch (e) { return json(res, 400, { error: e.message || 'That file could not be read.' }); }
  }
  // One-click "Clear" for a part of Settings, and its Undo. What was there is kept in memory until the next clear
  // of that part or a restart. Saved views, the pipeline and blocked companies are never touched by these.
  if (m === 'POST' && (p === '/api/clear' || p === '/api/unclear')) {
    const what = str((await body(req)).what, 20); const part = Object.hasOwn(CLEARABLE, what) ? CLEARABLE[what] : null;
    if (!part) return json(res, 400, { error: 'Unknown part of Settings.' });
    const key = what === 'linkedin' || what === 'ai' || what === 'reputation' ? what : `${what}:${S.activeProfile}`; // the profile and its alerts are per profile; LinkedIn searches and the AI key are the computer's
    if (p === '/api/clear') { cleared.set(key, part.take()); part.clear(); if (what === 'profile') await cvSource.remove(S.activeProfile); }
    else { if (!cleared.has(key)) return json(res, 400, { error: 'There is nothing to put back.' }); part.put(cleared.get(key)); cleared.delete(key); }
    store.touch(); await store.save(); return json(res, 200, { ok: true });
  }
  if (m === 'POST' && p === '/api/profile/scan') {
    if (scanState.running) return json(res, 409, { error: 'A scan is already running.' });
    const prof = S.settings.profile || {};
    if (!prof.github && !prof.portfolio && !(prof.otherLinks || []).length) return json(res, 400, { error: 'Add your GitHub, your site or another link first, and save.' });
    runScan(S.activeProfile).catch(e => log('scan failed', e.message));
    return json(res, 200, { started: true });
  }
  if (m === 'GET' && p === '/api/profile/scan') return json(res, 200, publicScanState());
  if (m === 'POST' && p === '/api/profile/skills') {
    // accept or ignore suggested skills, or bring ignored ones back
    const b = await body(req); const prof = S.settings.profile || {};
    const names = v => (Array.isArray(v) ? v : []).map(x => str(x, 40)).filter(Boolean);
    const low = s => s.toLowerCase(); const acc = names(b.accept), ign = names(b.ignore), un = new Set(names(b.unignore).map(low));
    const next = { ...prof,
      skills: [...new Map([...(prof.skills || []), ...acc].map(x => [low(x), x])).values()],
      acceptedSkills: [...new Set([...(prof.acceptedSkills || []), ...acc])],
      ignoredSkills: [...new Set([...(prof.ignoredSkills || []), ...ign])].filter(x => !un.has(low(x))) };
    S.settings.profile = cleanProfile(next, prof); store.touch(); await store.save();
    return json(res, 200, { profile: publicProfile(S.settings.profile) });
  }
  if (m === 'GET' && p === '/api/browsers') {
    const list = await findBrowsers({ again: url.searchParams.get('again') === '1' }); const chosen = await pickBrowser(S.settings.browser);
    return json(res, 200, { browsers: list.map(b => ({ id: b.id, name: b.name, engine: b.engine, path: b.path, isDefault: b.isDefault, usable: b.usable, auto: b.auto })), choice: S.settings.browser, using: chosen ? { id: chosen.id, name: chosen.name, path: chosen.path } : null });
  }
  if (m === 'POST' && p === '/api/profiles') {
    const b = await body(req); const label = str(b.label, 40);
    if (b.action === 'create') {
      if (!label) return json(res, 400, { error: 'Give the profile a name.' });
      if (S.profiles.length >= 12) return json(res, 400, { error: 'Twelve profiles is the limit.' });
      const id = `p-${Date.now().toString(36)}`;
      S.profiles.push({ id, label, profile: blankProfile(), filterSets: JSON.parse(JSON.stringify(DEFAULT_FILTER_SETS)).map(f => ({ ...f, alert: false })), tracking: {}, blockedCompanies: [], own: blankOwn() });
      switchProfile(id);
    } else if (b.action === 'switch') { if (!switchProfile(String(b.id))) return json(res, 404, { error: 'No such profile.' }); }
    else if (b.action === 'rename') { const t = S.profiles.find(x => x.id === b.id); if (!t || !label) return json(res, 400, { error: 'Give the profile a name.' }); t.label = label; }
    else if (b.action === 'delete') {
      if (S.profiles.length < 2) return json(res, 400, { error: 'This is the only profile.' });
      const id = String(b.id); if (!S.profiles.some(x => x.id === id)) return json(res, 404, { error: 'No such profile.' });
      if (id === S.activeProfile) switchProfile(S.profiles.find(x => x.id !== id).id);
      S.profiles = S.profiles.filter(x => x.id !== id);
    } else return json(res, 400, { error: 'Unknown action.' });
    store.touch(); await store.save();
    return json(res, 200, { profiles: S.profiles.map(x => ({ id: x.id, label: x.label, active: x.id === S.activeProfile })) });
  }
  if (m === 'GET' && p === '/api/access') {
    // keys are only ever shown on this computer
    if (!isLocalReq(req)) return json(res, 403, { error: 'Only on the computer running Lookout.' });
    const lan = HOST !== '127.0.0.1' && HOST !== 'localhost';
    if (S.settings.tunnelUrl && !reach.running && Date.now() - reach.at > 60e3) checkTunnel(); // looked at again when Settings opens, at most once a minute
    return json(res, 200, { extKey: S.settings.extKey, extSeen: S.settings.extSeen || null, ext: extState(), extFolder: path.join(ROOT, 'extension'), lan, lanFixed: HOST_FIXED, deviceLinks: lan ? lanAddresses().map(a => `http://${a}:${PORT}/?key=${S.settings.deviceKey}`) : [], deviceNets: lan ? lanList().map(x => ({ name: x.name, routed: x.routed })) : [], ...tunnelAccess() });
  }
  // Settings → Other devices, the address for reaching Lookout from anywhere: { url } saves it (cleaned), '' removes it.
  // Saving checks at once whether it leads here. Only this computer may set it, check it, or unlock outside access.
  if (m === 'POST' && p === '/api/access/tunnel') {
    if (!isLocalReq(req)) return json(res, 403, { error: 'Only on the computer running Lookout.' });
    const c = cleanTunnelUrl((await body(req)).url); if (c.error) return json(res, 400, { error: c.error });
    if (c.url !== S.settings.tunnelUrl) {
      S.settings.tunnelUrl = c.url; reach = { state: '', detail: '', at: 0, url: '' };
      const first = !!c.url && typeof S.settings.tunnelStart !== 'boolean' && !!tunnelProgramFor(c.url); if (first) S.settings.tunnelStart = true; // the first ngrok address: Lookout starts it from now on
      store.touch(); await store.save(); log(c.url ? `tunnel address set: ${c.url}` : 'tunnel address removed');
      if (first) log('tunnel: Start my tunnel when Lookout opens is on (an ngrok address was saved)');
    }
    tunnelRun.sync(); // started, stopped, or started again with the new address (its own check shares the one below)
    if (c.url) await checkTunnel();
    return json(res, 200, tunnelAccess());
  }
  // Settings → Other devices, "Start my tunnel when Lookout opens" ({ on }) and its Start now / Stop ({ action }). The
  // person's alone: this computer's own page only, never through a tunnel, and never a request carrying a key (an agent's).
  if (m === 'POST' && p === '/api/access/tunnel/run') {
    if (!isLocalReq(req) || bearer(req) || req.headers.authorization) return json(res, 403, { error: 'Only the person, on the computer running Lookout.' });
    const b = await body(req);
    if ('on' in b) {
      if (typeof b.on !== 'boolean') return json(res, 400, { error: 'on is true or false.' });
      if (b.on !== S.settings.tunnelStart) { S.settings.tunnelStart = b.on; store.touch(); await store.save(); log(`tunnel: Start my tunnel when Lookout opens switched ${b.on ? 'on' : 'off'}`); }
      tunnelRun.sync();
    }
    if (b.action === 'start') { if (!tunnelRun.start()) return json(res, 400, { error: 'Lookout can start ngrok addresses only. Start any other tunnel program yourself, on this computer.' }); }
    else if (b.action === 'stop') tunnelRun.stop();
    else if (b.action !== undefined) return json(res, 400, { error: 'action is start or stop.' });
    return json(res, 200, tunnelAccess());
  }
  if (m === 'POST' && p === '/api/access/tunnel/check') {
    if (!isLocalReq(req)) return json(res, 403, { error: 'Only on the computer running Lookout.' });
    if (S.settings.tunnelUrl) await checkTunnel(); return json(res, 200, tunnelAccess());
  }
  if (m === 'POST' && p === '/api/access/unlock') {
    if (!isLocalReq(req)) return json(res, 403, { error: 'Only on the computer running Lookout.' });
    locks.unlock(); log('outside access: unlocked on this computer'); return json(res, 200, tunnelAccess());
  }
  // the warning in Settings → Other devices, put away by the person (Dismiss, or after Make a new link)
  if (m === 'POST' && p === '/api/access/warning/dismiss') {
    if (!isLocalReq(req)) return json(res, 403, { error: 'Only on the computer running Lookout.' });
    outsideWarning = null; return json(res, 200, tunnelAccess());
  }
  // The switch in Settings → Other devices: answer on this network too, or on this computer only. Only the computer
  // itself may flip it. The address is changed a moment after the reply, since changing it drops every open connection.
  if (m === 'POST' && p === '/api/access/lan') {
    if (!isLocalReq(req)) return json(res, 403, { error: 'Only on the computer running Lookout.' });
    if (HOST_FIXED) return json(res, 400, { error: 'This Lookout was started with HOST set, and that decides who can reach it. Start it without HOST to use this switch.' });
    const on = (await body(req)).on === true; S.settings.lan = on; store.touch(); await store.save();
    setTimeout(() => relisten(on ? '0.0.0.0' : '127.0.0.1'), 150);
    return json(res, 200, { ok: true, lan: on });
  }
  if (m === 'POST' && p === '/api/access/rotate') {
    if (!isLocalReq(req)) return json(res, 403, { error: 'Only on the computer running Lookout.' });
    const b = await body(req); if (b.which === 'device') S.settings.deviceKey = crypto.randomBytes(18).toString('base64url'); else S.settings.extKey = crypto.randomBytes(18).toString('base64url');
    store.touch(); await store.save(); return json(res, 200, { ok: true });
  }
  // ── appearance, shared with the extension (polish pass): the app's page reports its look here whenever it changes,
  // and a paired extension gets it with /api/ext/hello. Appearance only: theme, accent, font, density, the page colours.
  if (m === 'POST' && p === '/api/appearance') {
    const a = cleanAppearance(await body(req));
    const same = JSON.stringify(a) === JSON.stringify(S.settings.appearance || null);
    if (!same) { S.settings.appearance = a; store.touch(); await store.save(); }
    return json(res, 200, { ok: true, appearance: a });
  }
  if (m === 'GET' && p === '/api/appearance') return json(res, 200, { appearance: S.settings.appearance || null });
  // ── end appearance
  if (p.startsWith('/api/ext/')) {
    const paired = sameKey(bearer(req), S.settings.extKey);
    if (paired) { S.settings.extSeen = new Date().toISOString(); store.touch(); }
    // the extension says whether it may act by itself (its optional permission for https pages): ?auto=1 or ?auto=0
    if (paired && ['0', '1'].includes(url.searchParams.get('auto'))) { const on = url.searchParams.get('auto') === '1'; if (S.settings.extAuto?.on !== on) broadcast('approvals', {}); S.settings.extAuto = { on, at: new Date().toISOString() }; }
    // The extension as the person's hands (src/applysend.mjs): the applications it may act on, its reports, and the CV to
    // attach. This computer only: never through a tunnel or from another device, even with the key.
    if (['/api/ext/sending', '/api/ext/apply-state', '/api/ext/file', '/api/ext/hands', '/api/ext/hands-file'].includes(p) && !isLocalReq(req)) return json(res, 403, { error: 'Only on the computer running Lookout.' });
    if (m === 'GET' && p === '/api/ext/sending') return json(res, 200, { apps: applySend.list(openProfile()), profile: S.profiles.find(x => x.id === S.activeProfile)?.label || 'Me', hands: formHands.extView() });
    if (await formHands.route(req, res, m, p, url, json, body)) return;
    if (m === 'POST' && p === '/api/ext/apply-state') { let b; try { b = await body(req); } catch { return json(res, 400, { error: 'The report was not JSON.' }); } const [code, out] = applySend.report(openProfile(), b); if (code === 200) { const ap = S.approvals.find(x => x.id === String(b?.id || '')); if (ap) formHands.onReport(ap, b); await store.save(); } return json(res, code, out); }
    if (m === 'GET' && p === '/api/ext/file') {
      const ap = S.approvals.find(x => x.id === String(url.searchParams.get('id') || '') && x.pid === S.activeProfile && ['sending', 'needs', 'filled', 'approved'].includes(x.status));
      const kind = url.searchParams.get('kind'); if (!ap || !['cv', 'cover'].includes(kind)) return json(res, 404, { error: 'No such file.' });
      try { const pdf = await (kind === 'cv' ? agent.cvPdfFor : agent.letterPdfFor)(openProfile(), ap.jobId); if (!pdf) return json(res, 404, { error: `No ${kind === 'cv' ? 'CV' : 'cover letter'} was made for this role.` });
        res.writeHead(200, { 'content-type': 'application/pdf', 'content-length': pdf.length, 'cache-control': 'no-store' }); res.end(pdf); return; }
      catch (e) { return json(res, e.status || 500, { error: e.message }); }
    }
    const prof = S.settings.profile || {}; const label = S.profiles.find(x => x.id === S.activeProfile)?.label || 'Me';
    const you = { label, name: prof.name || '', skills: prof.skills || [], strength: prof.strength || {}, yearsExp: prof.yearsExp ?? null };
    // only when paired: the profile's details that the extension's My details follows (extension/records.js, withProfile)
    const where = workPlaces(prof);
    const details = () => ({ country: prof.country || '', workCountries: where.work, sponsorCountries: where.sponsor, email: prof.email || '', phone: prof.phone || '', headline: prof.headline || '', github: prof.github || '', linkedin: prof.linkedin || '', portfolio: prof.portfolio || '', otherLinks: prof.otherLinks || [], education: prof.education || [], experience: prof.experience || [], degree: prof.degree || '', gradYear: prof.gradYear ?? null });
    // Lookout's own check of the tunnel address (checkTunnel): note that its one-time value arrived, and how it looked
    const rv = m === 'GET' && p === '/api/ext/hello' && url.searchParams.get('reach');
    if (rv && reachNonce && sameKey(rv, reachNonce)) reachSaw = { outside: isOutside(req) };
    if (m === 'GET' && p === '/api/ext/hello') return json(res, 200, { app: 'lookout', paired, ...(paired ? { profile: { ...you, ...details() }, port: PORT, appearance: S.settings.appearance || null } : {}) });
    // An application the person approved in Approvals, for the page the extension is on: its prepared answers can then
    // fill the form's free-text questions, under every rule in extension/README.md.
    if (m === 'GET' && p === '/api/ext/prepared') return json(res, 200, { prepared: agent.packageFor(String(url.searchParams.get('url') || ''), openProfile(), String(url.searchParams.get('id') || '').slice(0, 40)) });
    // the page the extension read, shaped like any other posting
    const posting = b => {
      const pg = b?.page || {}; const s = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
      const url = s(pg.url, 600);
      if (!/^https?:\/\//i.test(url)) throw new Error('The page has no web address.');
      return { title: s(pg.title, 200) || 'Untitled role', company: s(pg.company, 120) || (() => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return 'Unknown'; } })(), url, applyUrl: s(pg.applyUrl, 600) || '', location: s(pg.location, 200), typeHint: s(pg.employmentType, 60), levelHint: s(pg.seniority, 60), description: String(pg.description || '').slice(0, 30000), postedAt: toIsoDate(pg.datePosted), precision: 'date', source: 'browser' };
    };
    const toIsoDate = v => { const t = Date.parse(v || ''); return Number.isFinite(t) ? new Date(t).toISOString() : null; };
    if (m === 'POST' && p === '/api/ext/compare') {
      let raw; try { raw = posting(await body(req)); } catch (e) { return json(res, 400, { error: e.message }); }
      const e = enrich(raw); const ft = fit(e, prof); const r = engine.judgeNow(openProfile(), e);
      const hitId = store.dedupe.match(e, id => store.byId.get(id)); const hit = hitId && store.byId.get(hitId);
      return json(res, 200, {
        profile: you,
        role: { title: e.title, company: e.company, type: e.type, level: e.level, yearsMin: e.yearsMin ?? null, yearsMax: e.yearsMax ?? null, visa: e.visa, workMode: e.workMode, country: e.country, skills: e.skills.map(x => x.name) },
        // the same outcome and skills sentence as in Lookout (public/outcome.mjs)
        fit: { have: ft.have, missing: ft.missing, general: ft.general, genHave: ft.genHave, state: r.skills.state, line: r.skills.line, nice: r.skills.nice }, outcome: outcomeOut(r),
        // where the role is, for a form's "may you work where this job is?": as the page says it and as Lookout has it (when they differ, a form gets an answer only if it is the same for both)
        countries: [...new Set([...roleCountries(e), ...(hit ? roleCountries(hit) : [])])],
        onFile: hit ? { id: hit.id, title: hit.title, sources: hit.sources.map(x => x.source === 'ats' ? 'the company’s careers site' : x.source === 'browser' ? 'your browser' : srcLabel(x.source)), postedAt: hit.postedAt, firstSeen: hit.firstSeen, applyUrl: hit.applyUrl || hit.url, applyKind: ['copy', 'site', 'near', 'direct'][Math.max(0, linkRank(hit.applyUrl || hit.url, hit.company))], status: S.tracking[hit.id]?.status || '' } : null,
        board: detectInText(raw.url) || null,
        // what Lookout knows about the company: its site, the latest funding news with where it was reported, and how many of its roles are open here
        company: (() => { const co = store.company(e.company); if (!co) return null; const key = normCompany(e.company); return { website: co.website || '', funding: fundingInfo(co), openRoles: S.jobs.filter(j => !j.closedAt && normCompany(j.company) === key).length }; })(),
      });
    }
    // The prompt the app's "copy AI prompt" button builds, for the page you are looking at: the role as the page
    // shows it, and your profile. It is built here because the extension holds only your skills. It is sent nowhere:
    // the extension puts the text on your clipboard.
    if (m === 'POST' && p === '/api/ext/prompt') {
      let raw; try { raw = posting(await body(req)); } catch (e) { return json(res, 400, { error: e.message }); }
      const e = enrich(raw); const co = store.company(e.company);
      return json(res, 200, { prompt: outreachPrompt({ job: { ...e, funding: fundingInfo(co) }, profile: prof, contacts: { founders: co?.founders || [] }, have: fit(e, prof).have }) });
    }
    if (m === 'POST' && p === '/api/ext/save') {
      let raw; try { raw = posting(await body(req)); } catch (e) { return json(res, 400, { error: e.message }); }
      const { job, isNew } = store.ingest(raw, { keep: true }); // saved by you: kept however old, and never pruned while it is in your pipeline
      if (!job) return json(res, 400, { error: 'That role is too old to keep, or was removed from Lookout earlier.' });
      S.tracking[job.id] = { ...(S.tracking[job.id] || {}), status: S.tracking[job.id]?.status || 'saved', hidden: false, note: S.tracking[job.id]?.note || '', at: new Date().toISOString() };
      if (isNew) broadcast('jobs', { added: [rowNow(job)] });
      store.touch(); await store.save();
      return json(res, 200, { id: job.id, isNew, status: S.tracking[job.id].status, open: `http://127.0.0.1:${PORT}/#job:${job.id}` });
    }
    if (m === 'POST' && p === '/api/ext/watch') {
      const b = await body(req); const target = detectInText(String(b.url || ''));
      if (!target || !ATS_PROVIDERS.includes(target.provider)) return json(res, 400, { error: 'This page is not on a careers system Lookout can read.' });
      if (!boardAllowed(target, S.settings.experimental)) return json(res, 400, { error: experimentalOffMessage(target.provider) });
      if (S.watch.some(w => w.provider === target.provider && w.board.toLowerCase() === target.board.toLowerCase())) return json(res, 200, { already: true });
      try { await fetchBoard(target); } catch (e) { return json(res, 400, { error: `That careers site did not answer (${e.message}).` }); }
      const w = { id: Date.now().toString(36), name: String(b.company || target.board).slice(0, 80), ...target, addedAt: new Date().toISOString() };
      S.watch.unshift(w); store.touch(); nextAt.ats = 0; return json(res, 200, w);
    }
    if (m === 'POST' && p === '/api/ext/profile-page') {
      // a profile page you are looking at (GitHub, Hugging Face, Stack Overflow...): which skills it shows, and which are new to you
      const b = await body(req); const pg = b?.page || {}; const url = str(pg.url, 600);
      const mine = new Set((prof.skills || []).map(n => skillInfo(n).canonical.toLowerCase()));
      const found = new Map();
      for (const s of [...extractSkills((Array.isArray(pg.tags) ? pg.tags : []).map(t => str(t, 60)).join('\n'), ''), ...extractSkills(String(pg.text || '').slice(0, 60000), str(pg.title, 200))]) if (skillInfo(s.name).tech && !found.has(s.name)) found.set(s.name, { name: s.name, have: mine.has(s.name.toLowerCase()) });
      const same = u => String(u || '').toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/$/, '');
      const linked = [prof.github, prof.portfolio, ...(prof.otherLinks || [])].some(l => l && same(l) === same(url));
      return json(res, 200, { skills: [...found.values()].slice(0, 60), linked });
    }
    if (m === 'POST' && p === '/api/ext/profile-add') {
      const b = await body(req); const url = str(b.url, 600); const site = str(b.site, 60) || 'profile';
      if (!/^https:\/\//i.test(url)) return json(res, 400, { error: 'That page has no web address.' });
      const names = (Array.isArray(b.skills) ? b.skills : []).map(x => skillInfo(str(x, 40)).canonical).filter(Boolean).slice(0, 60);
      const have = new Set((prof.skills || []).map(n => n.toLowerCase())); const fresh = names.filter(n => !have.has(n.toLowerCase()));
      const at = new Date().toISOString(); const next = { ...prof, skills: [...(prof.skills || []), ...fresh], pageSkills: [...(prof.pageSkills || []), ...fresh.map(name => ({ name, site, url, at }))] };
      let linkSaved = false;
      if (b.saveLink) { const same = u => String(u || '').toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''); if (![prof.github, prof.portfolio, prof.linkedin, ...(prof.otherLinks || [])].some(l => l && same(l) === same(url))) { if (/^https:\/\/github\.com\/[^/]+\/?$/i.test(url) && !prof.github) next.github = url; else next.otherLinks = [...(prof.otherLinks || []), url].slice(0, 12); linkSaved = true; } }
      S.settings.profile = cleanProfile(next, prof); store.touch(); await store.save(); broadcast('profile', { changed: true });
      const np = S.settings.profile;
      return json(res, 200, { added: fresh.length, linkSaved, profile: { label, name: np.name || '', skills: np.skills || [], strength: np.strength || {}, yearsExp: np.yearsExp ?? null } });
    }
    return json(res, 404, { error: 'Unknown extension request.' });
  }
  if (m === 'POST' && p === '/api/mentions') {
    // Which roles mention each word anywhere in the posting. The app asks once per word, then only for roles it hasn't asked about.
    const b = await body(req).catch(() => ({}));
    const terms = [...new Set((Array.isArray(b.terms) ? b.terms : []).map(t => String(t).toLowerCase().trim()).filter(t => t && t.length <= 60))].slice(0, 30);
    const only = Array.isArray(b.ids) ? b.ids.map(id => store.byId.get(String(id))).filter(Boolean) : S.jobs;
    const out = {}; for (const t of terms) out[t] = [];
    for (const j of only) { const text = fullText(j); for (const t of terms) if (mentionsIn(text, t)) out[t].push(j.id); }
    return json(res, 200, { terms: out, ids: only.map(j => j.id) });
  }
  // Everything in one file: a consistent copy of the database, to keep or to move to another computer.
  if (m === 'GET' && p === '/api/backup') {
    // The copy holds every key: it lies in a new folder only this user can open, under a name nobody can guess, and goes
    // when the download has ended, also when it was broken off.
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lookout-backup-')); const file = path.join(dir, 'lookout.db');
    try {
      await store.backup(file);
      const name = `lookout-backup-${new Date().toISOString().slice(0, 10)}${store.db ? '.db' : '.json'}`;
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="${name}"`, 'content-length': (await fs.stat(file)).size, 'cache-control': 'no-store' });
      const { createReadStream } = await import('node:fs'); const { pipeline } = await import('node:stream/promises');
      return await pipeline(createReadStream(file), res);
    } catch (e) { return res.headersSent ? void res.destroy() : json(res, 500, { error: e.message }); }
    finally { await fs.rm(file, { force: true, maxRetries: 5 }).catch(() => { }); await fs.rmdir(dir).catch(() => { }); }
  }
  if (m === 'POST' && p === '/api/updates/check') { await checkUpdates(true); return json(res, 200, publicUpdates()); }
  if (m === 'GET' && p === '/api/storage') return json(res, 200, { kind: store.db ? 'sqlite' : 'json', file: store.db ? path.join(store.dir, 'lookout.db') : path.join(store.dir, 'db.json'), roles: S.jobs.length, boards: boards().length, reputations: rep.count() });
  if (m === 'GET' && p === '/api/sources/export') {
    const f = exportSources({ scope: url.searchParams.get('scope') === 'useful' ? 'useful' : 'all', name: url.searchParams.get('name') || undefined });
    return json(res, 200, f);
  }
  if (m === 'POST' && p === '/api/sources/import') {
    try { const b = await body(req, 80e6); /* 80 MB: room for about a million boards */ const r = importSources(b.text, b.name); await store.save(); return json(res, 200, { ...r, info: await sourcesInfo() }); }
    catch (e) { return json(res, 400, { error: e.message }); }
  }
  if (m === 'POST' && p === '/api/sources/starter') {
    try { const r = importSources(await fs.readFile(STARTER_FILE, 'utf8'), 'starter list'); await store.save(); return json(res, 200, { ...r, info: await sourcesInfo() }); }
    catch (e) { return json(res, 400, { error: e.code === 'ENOENT' ? 'The starter list is missing from this copy of Lookout.' : e.message }); }
  }
  if (m === 'POST' && p === '/api/sources/reset') {
    const b = await body(req); const r = resetSources({ stopDiscovery: b.stopDiscovery !== false }); await store.save();
    return json(res, 200, { ...r, info: await sourcesInfo() });
  }
  if (m === 'POST' && p === '/api/sources/toggle') {
    const b = await body(req); const id = String(b.id || '');
    if (!allSources().some(s => s.id === id)) return json(res, 404, { error: 'No such source.' });
    if (b.on && !sourceAllowed(id)) return json(res, 400, { error: `${EXP_LABEL(id)} is an experimental source that is switched off. Turn it on in Settings → Sources → Experimental sources.` });
    const off = new Set(S.settings.offSources); b.on ? off.delete(id) : off.add(id); S.settings.offSources = [...off];
    if (b.on) nextAt[id] = 0; store.touch(); return json(res, 200, { off: S.settings.offSources });
  }
  // ---------------------------------------------------------------- AI and the fit engine (always the open profile)
  // Reading never makes a request to Google: only the POST routes below can, and they pass the same guard as every
  // other change (this computer's address, Lookout's own page). No route returns the key.
  if (m === 'GET' && p === '/api/ai') {
    const off = ai.unavailable(); const c = ai.config(); const op = openProfile();
    return json(res, 200, { hasKey: !!S.settings.geminiKey, model: c.model, models: GEMINI_MODELS, budget: c.budget,
      status: { why: off || '', connected: !ai.notConnected(), notConnected: ai.notConnected(), lastError: ai.state.lastError, lastErrorAt: ai.state.lastErrorAt, lastOkAt: ai.state.lastOkAt },
      usage: ai.usage(30), agent: agent.connected() });
  }
  if (m === 'POST' && p === '/api/ai/test') {
    try { const r = await ai.check(); return json(res, 200, { ok: true, ...r }); }
    catch (e) { return json(res, ['nokey', 'offline', 'model', 'auth', 'request', 'payment'].includes(e.kind) ? 400 : 502, { error: e.message, kind: e.kind || 'error' }); }
  }
  if (m === 'GET' && p === '/api/fit') {
    const op = openProfile(); const f = engine.ensureFit(op);
    return json(res, 200, { profile: op.id, label: op.label, fit: f, fields: FIT_FIELDS, kinds: KINDS, person: engine.personFor(op),
      agent: agent.connected(), budget: ai.config().budget });
  }
  if (m === 'POST' && p === '/api/fit') { // your edits: { set: { field: value }, reset: [field] }, or { restore: a fit record } (Undo after a rebuild)
    const b = await body(req); const op = openProfile(); const cur = engine.ensureFit(op);
    if (b.restore && typeof b.restore === 'object') {
      const { fit: next, errors } = editFit(cur, { set: Object.fromEntries(FIT_FIELDS.filter(k => k in b.restore).map(k => [k, b.restore[k]])) });
      if (errors.length) return json(res, 400, { error: errors.join('; ') });
      for (const k of FIT_FIELDS) next.source[k] = ['ai', 'rules', 'default', 'you'].includes(b.restore.source?.[k]) ? b.restore.source[k] : next.source[k];
      for (const k of ['builtAt', 'builtWith', 'note']) if (typeof b.restore[k] === 'string') next[k] = b.restore[k];
      next.hash = fitHash(next); op.entry.fit = next; store.touch(); await store.save(); return json(res, 200, { fit: next });
    }
    const { fit: next, errors } = editFit(cur, { set: b.set, reset: b.reset });
    if (errors.length) return json(res, 400, { error: errors.join('; ') });
    op.entry.fit = next; store.touch(); await store.save(); return json(res, 200, { fit: next });
  }
  if (m === 'POST' && p === '/api/fit/rebuild') { // full: forget your edits too
    const b = await body(req).catch(() => ({})); const op = openProfile(); engine.ensureFit(op);
    const f = engine.rebuild(op.id, { full: b.full === true }); store.touch(); await store.save();
    return json(res, 200, { fit: f });
  }
  if (m === 'GET' && p === '/api/fit/counts') { // how many roles each rule set aside: as they arrived, per day, and now
    const op = openProfile(); const days = Math.min(30, Math.max(1, Number(url.searchParams.get('days')) || 7));
    const blank = () => ({ seen: 0, passed: 0, rules: {}, alerts: 0 });
    const out = []; for (let i = 0; i < days; i++) { const d = dayKey(Date.now() - i * 864e5); const v = S.fitCounts[d]?.[op.id] || {}; out.push({ day: d, ...blank(), seen: v.seen || 0, passed: v.passed || 0, rules: v.rules || {}, alerts: v.alerts || 0 }); }
    const t = out[0]; const said = Object.entries(t.rules).sort((a, b) => b[1] - a[1]).map(([r, n]) => `${n.toLocaleString('en-US')} ${RULE_SAID[r] || r}`);
    const sum = blank(); for (const d of out) { sum.seen += d.seen; sum.passed += d.passed; sum.alerts += d.alerts; for (const [r, n] of Object.entries(d.rules)) sum.rules[r] = (sum.rules[r] || 0) + n; }
    // what each rule sets aside now, with the settings as they are now, among roles first seen in the last 7 days: the
    // same count the list behind each number shows; a role with two reasons counts on both, and `distinct` once
    const now = {}; let distinct = 0; { const open = asideOpen(ctxFor()), P = engine.personFor(op); const weekAgo = Date.now() - 7 * 864e5; for (const j of S.jobs) { if (Date.parse(j.firstSeen || 0) < weekAgo) continue; const rs = asideNow(j, engine.judgeNow(op, j, P), open, weekAgo); if (rs.some(x => x !== 'closed' && x !== 'doubt')) distinct++; for (const r of rs) now[r] = (now[r] || 0) + 1; } }
    return json(res, 200, { profile: op.id, days: out, today: said, total: sum, now, distinct, ruleSaid: RULE_SAID, rules: [...RULES, ['keyword', 'Your keywords (Never show)'], ['yours', 'Your rules']], notOpen: NOT_OPEN });
  }
  if (m === 'GET' && p === '/api/fit/foryou') {
    // For you: the fits and close calls for the open profile, in the order of R-4.6-10, a page at a time. With
    // ?rule=<a rule>: instead, the roles first seen in the last 7 days that this rule sets aside now.
    const op = openProfile(); const rule = String(url.searchParams.get('rule') || '');
    const per = Math.min(200, Math.max(1, Math.floor(Number(url.searchParams.get('per')) || 50))); const page = Math.max(1, Math.floor(Number(url.searchParams.get('page')) || 1));
    const followed = followedCos();
    const { all, by, onFile, need, follow, followShow } = forYouList(op, rule);
    const pages = Math.max(1, Math.ceil(all.length / per));
    const P = engine.personFor(op);
    // one banner per profile fact a rule needed and did not have (R-4.5-21), with how many roles it could not check
    const banners = Object.entries(need).sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ fact: k, roles: n, text: `${NEED_SAID[k] || k}: ${n.toLocaleString('en-US')} role${n === 1 ? '' : 's'} could not be checked.` }));
    const sections = [0, 1, 2, 3].map(s => all.filter(x => x.sec === s).length);
    return json(res, 200, { profile: op.id, rule, ruleSaid: rule ? RULE_SAID[rule] || rule : '', total: all.length, onFile, by, sections, banners, country: P.country, page, per, pages,
      hasSkills: (S.settings.profile?.skills || []).length > 0, hasResume: !!S.settings.profile?.resume, followed: S.watch.length,
      jobs: all.slice((page - 1) * per, page * per).map(({ j, r, sec }) => ({ ...slim(j), out: { ...outcomeOut(r), sec }, followed: followed.has(normCo(j.company)) || undefined })),
      // the last section, whole on every page (one entry per company in the window): fits first, then other roles
      follow: rule || !S.watch.length ? undefined : { show: followShow, fits: follow.filter(x => x.fits).length, total: follow.length, jobs: follow.map(({ j, r }) => ({ ...slim(j), out: { ...outcomeOut(r), sec: 4 }, followed: true })) } });
  }
  if (p.startsWith('/api/fit/job/')) {
    if (m !== 'GET') return json(res, 404, { error: 'Not found' }); // (asking an AI about a close call comes with build step 9)
    const id = decodeURIComponent(p.slice(13)); const j = store.byId.get(id); if (!j) return json(res, 404, { error: 'Not found' });
    const op = openProfile(); return json(res, 200, { id: j.id, profile: op.id, ...outcomeOut(engine.judgeNow(op, j)) });
  }
  if (m === 'POST' && p === '/api/test-push') {
    const b = await body(req).catch(() => ({}));
    try { const r = await testPush(S.settings, String(b?.channel || ''), String(b?.name || '').slice(0, 60), loudLevel(b?.level), { phoneUrl: phoneBase() }); return json(res, r.skipped ? 400 : 200, r.skipped ? { error: 'Set an ntfy topic first.' } : r); } catch (e) { return json(res, /topic|address|link/.test(e.message) ? 400 : 502, { error: e.message }); }
  }
  if (m === 'POST' && p === '/api/watch') {
    const b = await body(req); const name = String(b.name || '').trim();
    try {
      const w = await addWatch(String(b.url || '').trim(), name, b.provider && b.board ? { provider: b.provider, board: String(b.board).trim() } : null);
      if (w.already) return json(res, 400, { error: 'That board is already followed.' });
      return json(res, 200, w);
    } catch (e) { return json(res, 400, { error: e.message }); }
  }
  // ---------------------------------------------------------------- your keywords, your rules, Lookout's rules (RULES.md 4.9)
  // Keeping the rules sharp (src/tuning.mjs): the card in Settings, its four steps, and the suggestions' buttons
  if (p === '/api/tuning' || p.startsWith('/api/tuning/')) {
    try {
      if (m === 'GET' && p === '/api/tuning') { if (runner.settings().on) await runner.program(); return json(res, 200, tuning.overview()); }
      if (m === 'POST' && p === '/api/tuning/step') { const b = await body(req); return json(res, 200, tuning.setStep(String(b.step || ''))); }
      if (m === 'POST' && p === '/api/tuning/suggestion') { const b = await body(req); const r = tuning.act({ key: str(b.key, 400), dev: str(b.dev, 40), what: str(b.what, 12) }); await store.save(); return json(res, 200, { ...r, overview: tuning.overview(), person: personNow() }); }
    } catch (e) { return json(res, 400, { error: e.message }); }
    return json(res, 404, { error: 'Not found' });
  }
  if (p === '/api/yours' || p.startsWith('/api/yours/') || p.startsWith('/api/agent-changes')) {
    const op = openProfile();
    try {
      if (m === 'GET' && p === '/api/yours') return json(res, 200, yrs.view(op));
      if (m === 'GET' && p === '/api/yours/hits') { const t = Date.now(); const hits = yrs.hitsMap(op); return json(res, 200, { profile: op.id, hits, ms: Date.now() - t }); }
      if (m === 'POST' && p === '/api/yours/try') return json(res, 200, yrs.tryIt(op, await body(req)));
      if (m === 'POST' && p === '/api/yours') {
        const b = await body(req); let r;
        if (b.what === 'keywords') r = yrs.setWords(op, b.list, b.words);
        else if (b.what === 'rule') r = yrs.saveRule(op, b.rule, 'you');
        else if (b.what === 'deleteRule') r = yrs.deleteRule(op, String(b.id || ''));
        else if (b.what === 'switchRule') r = yrs.switchRule(op, String(b.id || ''), b.on === true);
        else if (b.what === 'order') r = yrs.orderRules(op, b.ids);
        else if (b.what === 'base') r = yrs.switchBase(op, String(b.id || ''), b.on === true);
        else if (b.what === 'number') r = yrs.setNumber(op, String(b.key || ''), b.value);
        else return json(res, 400, { error: 'Unknown change.' });
        await store.save(); return json(res, 200, { ok: true, what: r.what, yours: yrs.view(op), person: personNow() });
      }
      // What your agent changed: newest first, a page at a time, each with an Undo
      if (m === 'GET' && p === '/api/agent-changes') return json(res, 200, agentSet.list({ page: url.searchParams.get('page'), per: url.searchParams.get('per') || 50, from: url.searchParams.get('from') || '' }));
      if (m === 'POST' && p === '/api/agent-changes/undo') { const e = agentSet.undo(String((await body(req)).id || '')); await store.save(); return json(res, 200, { ok: true, undone: e.what, person: personNow() }); }
    } catch (e) { return json(res, 400, { error: e.message }); }
    return json(res, 404, { error: 'Not found' });
  }
  if (m === 'DELETE' && p.startsWith('/api/watch/')) { const id = decodeURIComponent(p.slice(11)); S.watch = S.watch.filter(w => w.id !== id); store.touch(); return json(res, 200, { ok: true }); }
  if (m === 'GET') {
    const file = p === '/' ? 'index.html' : p.slice(1);
    const full = path.join(ROOT, 'public', file);
    if (!full.startsWith(path.join(ROOT, 'public') + path.sep)) return json(res, 403, { error: 'Forbidden' });
    try { const data = await fs.readFile(full); res.writeHead(200, { 'content-type': MIME[path.extname(full)] || 'application/octet-stream', 'cache-control': 'no-cache' }); return res.end(data); }
    catch { return json(res, 404, { error: 'Not found' }); }
  }
  json(res, 404, { error: 'Not found' });
}

// What the window may load and run. Scripts only from Lookout's own files: no inline script and no code from a listing,
// even if one slips past the escaping. Styles may be inline (the window sets sizes and colours that way).
// Outside: only DuckDuckGo, for company logos. The type is the computer's own (no font is downloaded from anywhere).
const CSP = ["default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "font-src 'self'",
  "img-src 'self' data: blob: https://icons.duckduckgo.com", "connect-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"].join('; ');
const server = http.createServer((req, res) => { if (leaving) { res.writeHead(503, { connection: 'close' }); return res.end(); } res.setHeader('content-security-policy', CSP); res.setHeader('x-content-type-options', 'nosniff'); return route(req, res).catch(e => { log('api error', e.message); if (!res.headersSent) json(res, 500, { error: e.message }); }); });
server.listen(PORT, HOST, () => { log(`Lookout running at http://${HOST === '0.0.0.0' ? '127.0.0.1' : HOST}:${PORT}${OFFLINE ? ' (test mode: offline, nothing polled)' : ''}`); tunnelRun.sync(); });
// the person's ngrok never outlives Lookout (src/tunnelrun.mjs): stopped on every exit this process sees, and by its
// go-between (src/tunnelguard.mjs) when this process is ended outright
process.on('exit', () => tunnelRun.killNow());
// Start answering on another address (this computer only <-> this network too) without restarting. Open
// connections are dropped, and the window's own picks itself up again.
function relisten(host) {
  if (host === HOST) return; HOST = host;
  server.close(() => server.listen(PORT, HOST, () => log(host === '0.0.0.0' ? 'now answering other devices on this network too (each needs the link from Settings → Other devices)' : 'now answering on this computer only')));
  server.closeAllConnections?.();
}
// Closing in order, whoever asks for it: a running agent and the tunnel are ended, what changed since the last save is
// written, and the database is closed. Everything else is refused meanwhile, so a Lookout opened again at once does not
// take this one for a running scanner.
let leaving = null;
function leave(why) {
  return (leaving ||= (async () => {
    log(`closing: ${why}`); runner.stopAll(); tunnelRun.killNow();
    for (let i = 0; i < 20 && runner.active(); i++) await new Promise(r => setTimeout(r, 50)); // so the runs just ended are in the record
    await store.close().catch(e => log('closing: not everything could be saved:', e.message)); log('closed'); process.exit(0);
  })());
}
// (SIGHUP and SIGBREAK: the terminal window it was started from is closed)
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) { try { process.on(sig, () => leave(sig)); } catch { } }
