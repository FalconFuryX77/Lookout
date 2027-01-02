// Lookout's agent connector, the Lookout side: what a person's own AI coding agent (Claude Code, Cursor, Gemini CLI,
// Codex, ...) may read and write, through the MCP server in mcp/server.mjs.
//
// The MCP server holds no data. Each of its tools is one POST to /api/agent/tool/<name> on this computer, with the
// agent key (S.settings.agentKey) as a Bearer token. server.mjs's guard lets those requests in only from this computer,
// only without the headers a web page's request always carries (Origin, Sec-Fetch-*), and only with the key.
//
// What the agent may see: the roles, what Lookout knows about each company (every fact with its source), and the
// person's profile as the fit engine sees it (headline, skills, education, experience, projects, years, degree,
// graduation year, the fit profile and the limits). Not their name, email address, phone number or links: those come
// only from get_contact_details, and only while "Let my agent use my contact details to fill forms" is on
// (S.settings.agentContact: on by default, decided 2026-12-11; the person can turn it off in Settings, AI).
//
// What the agent writes is kept per (profile, role) and labelled with the agent's name and the time: an evaluation, a
// tailored CV (every line checked against the profile by src/cv.mjs), a cover letter, answers to a form's questions,
// and packages put in Approvals. It also records applications (the extension's record shape), moves roles in the
// pipeline and adds notes. Whether it may send an application itself is the person's choice in Settings â†’ Applying.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { checkCv, cvHtml, cvCounts, profileEntries, entryLabel, printCv, resumeParts, CV_SECTIONS } from './cv.mjs';
import { cvStructure, cvPage, CV_FIT, isEarlyCareer, cvContact, headlineFor, letterHtml, letterText, letterOpen } from './cv.mjs';
import { describeLayout } from './cvtemplate.mjs';
import { checkLayout, fillLayout, parseHtml, FIELDS, LABELS } from './cvlayout.mjs';
import { resolvePicks, cleanPicks, checkPicks, migratePicks, scanFor, entryName, MODE_WORDS, INSTRUCTION } from './cvpicks.mjs';
import { cvStem, cleanupPlan, removeFiles } from './cvfiles.mjs';
import { scrub, profileFacts, FIT_FIELDS, readPosting, roleCountries } from './fit.mjs';
import { workPlaces } from './countries.mjs';
import { writeIn, notTheirs } from './writein.mjs';
// the agent's one word on a role it was asked to prepare (RULES.md D17): shown as "Your agent's suggestion", never used
// for ordering, alerts or what counts as a Fit
const SUGGESTIONS = ['apply', 'consider', 'stretch', 'skip'];
import { orderKey, compareKeys, OUTCOME_WORD } from '../public/outcome.mjs';
import { fieldRecord, cleanUrl, jobKey, looksSecret } from '../extension/records.js';
import { KINDS, secretElsewhere } from '../extension/vocab.js';
import { lookoutCommand } from './connect.mjs';

// Apply for me sends only for a role that fits by the rules (RULES.md D1: no match minimum any more)
export const APPLY_DEFAULTS = { applyMode: 'ask', applyDaily: 5, applyFirstN: 0, applyPaused: false };
export const STAGES = ['saved', 'applied', 'contacted', 'interview', 'rejected'];
const STAGE_NAME = { saved: 'Saved', applied: 'Applied', contacted: 'Contacted', interview: 'Interviewing', rejected: 'Closed' };
const KNOWN_CLIENTS = [[/^claude[- ]?code|^claude-cli/i, 'Claude Code'], [/cursor/i, 'Cursor'], [/gemini/i, 'Gemini CLI'], [/codex/i, 'Codex'], [/^claude/i, 'Claude'], [/windsurf/i, 'Windsurf'], [/copilot|vscode|visual studio code/i, 'VS Code'], [/zed/i, 'Zed']];
/** The agent's name as a person knows it: "claude-code" is Claude Code. */
export const clientName = raw => { const s = String(raw || '').trim().slice(0, 60); if (!s) return 'your agent'; for (const [re, n] of KNOWN_CLIENTS) if (re.test(s)) return n; return s; };
const SENSITIVE_LABEL = /pass ?word|passcode|one[- ]?time|\botp\b|verification code|security code|social security|\bssn\b|national (id|insurance)|passport|aadhaar|\bpan\b|card number|\bcvv\b|\bcvc\b|\biban\b|routing|account number|sort code|date of birth|birth ?date|\bgender\b|ethnic|\brace\b|disabilit|veteran|religio|sexual orientation|pronoun/i;
const KIND_KEYS = new Set(KINDS.map(k => k.key));
/** What the person said about work permission, for the questions forms ask, and how to answer from it. */
export function workPermission(p) {
  const w = workPlaces(p);
  return { mayWorkIn: w.work.length ? w.work : 'not stated', needsSponsorshipIn: w.sponsor.length ? w.sponsor : 'not stated',
    howToAnswer: 'Answer for the country the question names, or the role\'s own country when it names none. On mayWorkIn: authorised to work there. On needsSponsorshipIn ("Every other country" means every one not on mayWorkIn): needs sponsorship there, and is not authorised unless it is on mayWorkIn too. On mayWorkIn only: needs no sponsorship. On neither list: not known, so never answer it: leave it to the person.' };
}
// a package Lookout's browser extension holds (src/applysend.mjs): queued for the browser, stopped for the person, or filled
const SENDING = ['sending', 'needs', 'filled'];
/** A host's site: its last two labels (three under a country's co., com., ac. ...); an address as it is. */
const siteOf = h => { const x = String(h || '').toLowerCase().replace(/^www\./, ''); if (/^[\d.]+$|^\[/.test(x)) return x; const p = x.split('.'); if (p.length <= 2) return x; return (/^(co|com|ac|gov|org|net|edu)$/.test(p[p.length - 2]) && p[p.length - 1].length === 2 ? p.slice(-3) : p.slice(-2)).join('.'); };
const HOW_SENT = 'Lookout\'s own browser extension fills and sends prepared applications in the person\'s browser: in Apply for me it sends one Lookout lets through (a role that fits, within the limits, or one the person asked for), and in Ask me first it fills one the person approved and the person presses Submit. If you have no browser, prepare the application with prepare_application and stop: Lookout does the rest.';

export class AgentError extends Error { constructor(message, status = 400) { super(message); this.status = status; } }
const fail = (m, s) => { throw new AgentError(m, s); };
const str = (v, n) => String(v ?? '').replace(/\r/g, '').trim().slice(0, n);
const httpUrl = u => /^https?:\/\/[^\s]+$/i.test(String(u || ''));
const page = (items, a, def = 20) => {
  const per = Math.min(100, Math.max(1, Math.floor(Number(a.per) || def))); const total = items.length; const pages = Math.max(1, Math.ceil(total / per));
  const pg = Math.max(1, Math.floor(Number(a.page) || 1));
  return { total, page: pg, per, pages, more: pg < pages, items: items.slice((pg - 1) * per, pg * per) };
};

/**
 * d: what server.mjs hands over. { S, store, engine, ai, view, fundingInfo, matchesView(job, filters, ctx),
 * forYouItems(op), outcomeOut(r), ctxFor(op), openProfile, allProfiles, fit, effectiveTime, normCompany, srcLabel, linkRank,
 * PORT, ROOT, DATA_DIR, APP_VERSION, log, broadcast, json, body, save, browser: { openBrowser, pickBrowser } }
 */
export function agentApi(d) {
  const { S } = d;
  S.agentWork ||= {}; S.approvals ||= []; S.applications ||= [];
  S.cvPicks ||= {}; // (profile|role) -> what the person took off a tailored CV and who chooses (src/cvpicks.mjs)
  const picksOf = (op, id) => resolvePicks(op.profile || {}, S.cvPicks[`${op.id}|${id}`] || null);
  // picks saved before the profile's entries had ids named each entry by its text: they now name its id (src/cvpicks.mjs)
  for (const [key, v] of Object.entries(S.cvPicks)) {
    const pr = d.allProfiles?.().find(x => x.id === key.split('|')[0])?.profile;
    if (pr && v && ['projects', 'experience', 'education'].some(k => (v.off?.[k] || []).some(t => !/^(projects|experience|education):\d+$/.test(t)))) { S.cvPicks[key] = migratePicks(pr, v); d.store?.touch?.(); }
  }
  // what Lookout's rules read from one entry's line (public/person.mjs), without empty values or contact details
  const entryRead = (f = {}, p = {}) => Object.fromEntries(Object.entries(f).filter(([, v]) => v !== '' && v !== null && v !== undefined && !(Array.isArray(v) && !v.length)).map(([k, v]) => [k, typeof v === 'string' ? scrub(v, p) : v]));
  S.settings.agentKey ||= crypto.randomBytes(18).toString('base64url');
  S.settings.agentContact ??= true; // on unless the person turned it off (decided 2026-12-11); the switch is in Settings, AI
  const touch = () => d.store.touch();
  const seen = () => S.settings.agentSeen || null;
  /** The connected agent, as the fit engine and the window see it: { name, at } once its key has been used. */
  const connected = () => { const s = seen(); return s ? { name: clientName(s.title || s.client), at: s.at } : null; };
  const ownOf = op => ({ ...APPLY_DEFAULTS, ...Object.fromEntries(Object.keys(APPLY_DEFAULTS).filter(k => op.own?.[k] !== undefined).map(k => [k, op.own[k]])) });
  const job = id => { const j = d.store.byId.get(String(id || '')); if (!j) fail(`No role with id "${id}". Use the ids from for_you or search_roles.`, 404); return j; };
  const workKey = (op, id) => `${op.id}|${id}`;
  const workOf = (op, id) => S.agentWork[workKey(op, id)] || null;
  const ensureWork = (op, id) => (S.agentWork[workKey(op, id)] ||= {});
  const byLine = who => ({ by: `agent:${who.client || 'agent'}`, agent: clientName(who.title || who.client), at: new Date().toISOString() });

  // ------------------------------------------------------------- what a role looks like to the agent
  const place = j => j.location || (j.country && j.country !== 'Unknown' ? j.country : '') || 'not stated';
  const experience = j => typeof j.yearsMin === 'number' ? (typeof j.yearsMax === 'number' && j.yearsMax !== j.yearsMin ? `${j.yearsMin}-${j.yearsMax} years` : `${j.yearsMin}+ years`) : 'not stated';
  const OUTCOME_KEY = { fit: 'fit', close: 'close call', aside: 'set aside', closed: 'not open' };
  // the rules that could not run for a role because the profile lacks a fact (the banner lines of For you, per role)
  const NOT_CHECKED = { country: 'Place, the right to work and citizenship or clearance were not checked: the profile names no country lived in.', gradYear: 'The graduation years it asks for were not checked: the profile names no graduation year.', years: 'The years of work it asks for were not checked: the profile gives no years of work.', degree: 'The degree it asks for was not checked: the profile names no degree.', grade: 'The grade it asks for was not checked: the profile gives no grade.' };
  // how the years rule read the role (R-4.5-10, R-4.5-11), in words, so a fit says why its years line up
  const yearsSaid = j => { const pf = j.pf || readPosting(j); if (typeof j.yearsMin !== 'number') return typeof j.yearsMax === 'number' ? `Asks for up to ${j.yearsMax} years.` : 'States no years of experience.';
    return `Asks for ${experience(j)}${pf.yp ? ', only as a preference' : pf.yu ? ', outside its requirement lines' : ''}${pf.yq ? ` (“${pf.yq}”)` : ''}.`; };
  /** A role's outcome for the agent: the word, why, the open facts, and the skills sentence. No verdict and no number. */
  const outcomeFor = (r, j = null) => ({ outcome: OUTCOME_KEY[r.o], says: r.o === 'close' && r.notSettled ? 'Not settled' : OUTCOME_WORD[r.o],
    why: r.o === 'aside' || r.o === 'closed' ? [r.why, ...(r.also || [])] : r.o === 'close' ? r.open.map(x => x.line) : ['No rule of Lookout\'s sets it aside and no fact Lookout checks is open.'],
    cautions: r.cautions?.length ? r.cautions : undefined, outside: r.outside || undefined,
    notChecked: r.need?.length ? r.need.map(n => NOT_CHECKED[n] || n) : undefined,
    experienceRead: j && r.o !== 'closed' ? yearsSaid(j) : undefined,
    // the person's own keywords and rules (RULES.md 4.9): every reason in words, the labels, and what Lookout's own rules said
    yourRules: r.lines?.length ? r.lines : undefined, labels: r.labels?.length ? r.labels.map(l => l.text) : undefined, lookoutAlone: r.base ? { outcome: OUTCOME_KEY[r.base.o], why: r.base.why || undefined } : undefined,
    facts: { skills: { state: r.skills.state, line: r.skills.line, have: r.skills.have, notOnProfile: r.skills.missing, niceToHave: r.skills.nice?.length ? r.skills.nice : undefined }, kind: r.mine ? 'one of the person\'s kinds of work' : undefined, placeFit: r.placeIn === true ? 'yes' : r.placeIn === false ? 'no' : 'not known' } });
  function summary(j, op, r = null) {
    const out = r || d.engine.judgeNow(op, j);
    const tr = S.tracking[j.id];
    return { id: j.id, title: j.title, company: j.company, place: place(j), workMode: j.workMode && j.workMode !== 'Not stated' ? j.workMode : 'not stated', type: j.type || 'not stated', level: j.level || 'not stated', experience: experience(j),
      postedAt: j.postedAt || null, firstSeen: j.firstSeen || null, ...outcomeFor(out, j),
      applyUrl: j.applyUrl || j.url, closed: !!j.closedAt, stage: tr?.status || '' };
  }

  // the language a letter and free answers are written in: only one the person knows (src/writein.mjs)
  const writeInFor = (op, j) => writeIn(j, d.engine.personFor(op), op.profile || {});
  const langRefusal = (op, text) => notTheirs(text, d.engine.personFor(op), op.profile || {});
  // ------------------------------------------------------------- the person, without contact details
  function profileOut(op) {
    const p = op.profile || {}; const facts = profileFacts(p);
    // the profile's own entries and ids (a line's id must not move because a scrubbed copy dropped a line), each shown without contact details
    const entries = profileEntries({ ...p, headline: facts.headline, pitch: scrub(p.pitch || '', p).slice(0, 1500) }, t => scrub(t, p).slice(0, 400));
    const fp = d.engine.ensureFit(op); const P = d.engine.personFor(op);
    return {
      profile: op.id, headline: facts.headline || 'not stated', skills: facts.skills, yearsOfExperience: facts.yearsExp, degree: facts.degree, graduationYear: facts.gradYear, countryLivedIn: str(p.country, 60) || 'not stated', workPermission: workPermission(p),
      education: facts.education, experience: facts.experience, projects: facts.projects,
      entries: entries.map(e => ({ id: e.id, text: e.text, ...(e.facts ? { read: entryRead(e.facts, p) } : {}) })),
      entriesNote: 'Each entry has an id, its text line and, for education, experience and projects, what Lookout\'s rules read from that line (read). Every line of a CV you save with save_cv names the entry it came from ("experience:0", "projects:2", "skills"). Lookout checks each line against it.',
      fitProfile: Object.fromEntries(FIT_FIELDS.map(k => [k, fp[k]])),
      // what Lookout's rules read from the profile, and the person's own limits (RULES.md 4.4, 4.5); no AI judges roles
      howRolesAreChosen: { by: 'Lookout\'s fixed rules: every role is a fit, a close call (one fact is open) or set aside (a stated fact rules it out).',
        factsRead: { countryLivedIn: P.country || 'not stated', mayAlsoWorkIn: P.mayWork, citizenship: P.citizenship.length ? P.citizenship : 'not stated (the country lived in stands in)', languages: P.languages, languagesAssumed: P.langAssumed, yearsOfWork: P.years ?? 'not known', student: P.student, kindsOfWork: P.kinds, kindsRemoved: P.removedKinds, level: fp.level },
        limits: { yearsAbove: P.yearsAbove, hideTitles: P.hideTitles, wantRemote: P.wantRemote, alsoShowOtherCountries: P.abroad, internshipsAnyway: P.internsAnyway, hideUnpaid: P.hideUnpaid } },
      contactDetails: S.settings.agentContact ? 'Available from get_contact_details.' : 'Not available: the person turned off letting the agent use their contact details.',
      note: 'This is the person\'s profile without their name, email address, phone number or links. It is the only source of their details (with get_contact_details): do not ask for their résumé or look for a résumé file (the one they imported comes with get_cv_brief).',
    };
  }

  // ------------------------------------------------------------- applying: the person's mode and limits
  const today = () => new Date().toISOString().slice(0, 10);
  function applyRules(op, roleId) {
    const o = ownOf(op);
    // approved by the person (also those the browser extension is now filling or sending, src/applysend.mjs), or sent
    const approved = S.approvals.filter(a => a.pid === op.id && (a.status === 'approved' || a.status === 'sent' || (a.approvedAt && SENDING.includes(a.status)))).length;
    // sent without the person pressing Submit: by the agent, or by Lookout's browser extension in Apply for me
    const sentToday = S.applications.filter(a => a.pid === op.id && a.submitted && (a.submittedBy === 'agent' || a.submittedBy === 'extension') && String(a.submittedAt || '').slice(0, 10) === today()).length;
    let effective = 'ask', why;
    if (o.applyMode !== 'auto') why = 'The person chose Ask me first: prepare the application with prepare_application and stop. Once the person approves it in Approvals you may fill and send that one (get_apply_rules with its role_id then says so).';
    else if (o.applyPaused) why = 'Apply for me is paused: prepare the application with prepare_application and stop.';
    else if (approved < o.applyFirstN) why = `The first ${o.applyFirstN} applications always go to the person (${approved} so far): prepare it with prepare_application and stop.`;
    else if (sentToday >= o.applyDaily) why = `Today's limit of ${o.applyDaily} applications sent by the agent is reached: prepare it with prepare_application and stop.`;
    else { effective = 'auto'; why = `Apply for me is on: you may fill and send applications for roles that fit the person by Lookout's rules, at most ${o.applyDaily - sentToday} more today. Lookout's browser extension sends a prepared application itself: without a browser of your own, prepare it with prepare_application and stop.`; }
    const out = { mode: o.applyMode === 'auto' ? 'Apply for me' : 'Ask me first', mayApplyNow: effective === 'auto', why,
      // Lookout's own browser extension does the sending now (src/applysend.mjs): an agent without a browser prepares and stops
      howSent: HOW_SENT,
      limits: { outcomeNeeded: 'fit', perDay: o.applyDaily, firstAlwaysToPerson: o.applyFirstN, paused: !!o.applyPaused },
      sentTodayByAgent: sentToday, approvedByPersonSoFar: approved,
      alwaysStop: ['a sign-in or account creation', 'a CAPTCHA or any other bot check', 'a question the profile and saved answers cannot answer', 'anything asking for a password, a one-time code, payment, or a government ID', 'an agreement or consent you would be accepting for the person'],
      alwaysStopHow: 'Call prepare_application with the reason, and stop. Never work around a bot check. Afterwards call record_application with what was asked and entered.',
      contactDetails: S.settings.agentContact ? 'allowed for filling forms' : 'not allowed: the person fills name, email, phone and links themselves' };
    if (roleId) {
      const j = job(roleId); const r = d.engine.judgeNow(op, j);
      // the person's rules may allow or forbid Apply for me for a role; "may not send" always wins, and a role taken down
      // or not a real opening is never sent (RULES.md 4.9)
      const forbid = !!r.apply && !r.apply.may; const allow = !!r.apply?.may && r.o !== 'closed';
      // the person approved this role's package in Approvals: that is their yes for this one application, in any mode
      const yes = S.approvals.find(a => a.pid === op.id && a.jobId === j.id && (a.status === 'approved' || (a.approvedAt && SENDING.includes(a.status))));
      const ok = !!yes || (effective === 'auto' && !j.closedAt && !forbid && (r.o === 'fit' || allow));
      const inBrowser = S.approvals.find(a => a.pid === op.id && a.jobId === j.id && SENDING.includes(a.status));
      out.forRole = { id: j.id, outcome: OUTCOME_KEY[r.o], mayApplyNow: ok,
        approvedByPerson: yes ? yes.approvedAt : undefined, extension: inBrowser ? inBrowser.status : undefined,
        why: yes && inBrowser ? 'The person approved this application in Approvals, and Lookout\'s browser extension is working on it in their browser now. Leave it to the extension unless the person asks you to send it yourself; then stop only at the alwaysStop cases, and call record_application.' : yes ? 'The person approved this application in Approvals: fill and send it now with the prepared CV and answers, whatever the mode or limits say. Stop only at the alwaysStop cases, then call record_application.' : forbid ? `The person's rule “${r.apply.rule}” says Apply for me may not send this role: prepare it with prepare_application and stop, or leave it.` : ok ? (allow && r.o !== 'fit' ? `The person's rule “${r.apply.rule}” lets Apply for me send this role, and it meets the limits for Apply for me.` : 'This role fits the person by Lookout\'s rules and meets the limits for Apply for me.') : r.o === 'closed' ? r.why : r.o === 'aside' ? `Lookout's rules set this role aside: ${r.why} Do not prepare an application for it.` : effective !== 'auto' ? out.why : `It is a close call (${r.open.map(x => x.line).join(' ')}), and Apply for me sends only for a role that fits: prepare it and stop.` };
    }
    return out;
  }

  // ------------------------------------------------------------- the tools
  const T = {};
  T.for_you = (a, op) => {
    // fits and close calls, in For you's order; roles the rules set aside are never candidates (get_role says why)
    const { all, by } = d.forYouItems(op);
    const p = page(all, a);
    return { profile: op.id, total: p.total, fits: by.fit, closeCalls: by.close + by.notSettled, setAsideByRules: by.aside, page: p.page, per: p.per, pages: p.pages, more: p.more,
      roles: p.items.map(({ j, r }) => summary(j, op, r)),
      note: 'A fit: no rule sets it aside and every fact Lookout checks lines up. A close call: one fact is open (named in why); read the role (get_role) before recommending one. "You have h of the n skills it names" counts skills, nothing more; nothing here is a chance of being hired. Roles Lookout\'s rules set aside are left out: do not prepare anything for them.' };
  };
  T.search_roles = (a, op) => {
    const q = str(a.text, 200).toLowerCase(); const plc = str(a.place, 80).toLowerCase(); const co = str(a.company, 120).toLowerCase();
    const mode = str(a.work_mode, 20); const within = Number(a.posted_within_days) || 0;
    if (mode && !['Remote', 'Hybrid', 'On-site'].includes(mode)) fail('work_mode is one of Remote, Hybrid, On-site.');
    const ctx = d.ctxFor(op); const since = within ? Date.now() - within * 864e5 : 0;
    const words = q.split(/\s+/).filter(Boolean);
    const hit = S.jobs.filter(j => {
      if (!a.include_closed && j.closedAt) return false;
      if (!d.matchesView(j, { showDoubtful: !!a.include_doubtful }, ctx)) return false;
      if (co && !String(j.company || '').toLowerCase().includes(co)) return false;
      if (plc && !`${j.location || ''} ${j.country || ''}`.toLowerCase().includes(plc) && !(plc === 'remote' && j.workMode === 'Remote')) return false;
      if (mode && j.workMode !== mode) return false;
      if (since && d.effectiveTime(j) < since) return false;
      if (words.length) { const t = `${j.title} ${j.company} ${(j.skills || []).map(s => s.name || s).join(' ')} ${j.description || ''}`.toLowerCase(); if (!words.every(w => t.includes(w))) return false; }
      return true;
    });
    // in For you's order, outcome first (R-4.6-16): fits, close calls, then set aside with the reason
    const now = Date.now(); const keyed = hit.map(j => { const r = d.engine.judgeNow(op, j); return { j, r, key: orderKey(j, r, now) }; }).sort((x, y) => compareKeys(x.key, y.key));
    const p = page(keyed, a);
    return { total: p.total, page: p.page, per: p.per, pages: p.pages, more: p.more, roles: p.items.map(({ j, r }) => summary(j, op, r)) };
  };
  function companyFacts(name) {
    const c = d.store.company(name); const key = d.normCompany(name);
    const rounds = (c?.funding || []).map(f => ({ stage: f.stage || 'not stated', amount: f.amount || 'not stated', at: f.publishedAt || null, source: f.url || null, reportedBy: f.publisher || null })).sort((x, y) => String(y.at || '').localeCompare(String(x.at || '')));
    const latest = d.fundingInfo(c);
    return { c, key, facts: {
      name: c?.name || name, website: c?.website || null, about: c?.oneLiner || null, industry: c?.industry || null, teamSize: c?.teamSize || null, yc: c?.yc || null, ycPage: c?.ycUrl || null,
      latestFunding: latest ? { what: latest.label, at: latest.at || null, source: latest.url || null, reportedBy: latest.publisher || null } : null,
      fundingRounds: rounds,
      contacts: { emails: (c?.contacts?.emails || []).filter(e => e.confidence === 'published').map(e => ({ email: e.email, role: e.role || '', source: e.source || '', sourcePage: e.url || null })),
        founders: (c?.founders?.length ? c.founders : c?.contacts?.founders || []).map(f => ({ name: f.name, role: f.role || '', sources: (f.sources || []).map(s => ({ label: s.label, page: s.url })), check: f.caution ? 'This name may be a misreading of the page: check it.' : undefined })),
        checkedAt: c?.contacts?.checkedAt || null, note: c?.contacts?.closed ? `${c.contacts.closed} The person can switch it on in Settings, Sources, Experimental sources.` : c?.contacts ? 'Only addresses the company published, each with the page it was read from. Lookout leaves out guessed addresses.' : 'Lookout has not read this company\'s contacts yet.' },
      sourceNote: 'Every fact here comes from the page named beside it. Anything not listed is not known to Lookout.',
    } };
  }
  T.get_role = (a, op) => {
    const j = job(a.role_id); const v = d.view(j); const { facts } = companyFacts(j.company);
    const tr = S.tracking[j.id] || {}; const w = workOf(op, j.id);
    if (!d.store.company(j.company)?.contacts) d.queueContacts(j);
    const extra = (j.emails || []).map(e => ({ email: e, role: 'Hiring', source: 'The job posting', sourcePage: j.applyUrl || j.url }));
    const kind = ['a job board\'s copy (the employer\'s own listing was not found)', 'the link the source gave', 'a listing one click from the employer', 'the employer\'s own listing'][Math.max(0, d.linkRank(j.applyUrl || j.url, j.company))];
    const jr = d.engine.judgeNow(op, j);
    return { ...summary(j, op, jr), writeIn: writeInFor(op, j),
      setAsideByRules: jr.o === 'aside' || jr.o === 'closed' ? `Lookout's rules set this role aside: ${jr.why} Tell the person this reason first and stop. If they then say to go ahead anyway, that choice is theirs and final: do it, and never refuse. Do not pick this role on your own.` : undefined,
      skills: (j.skills || []).map(s => s.name || s), skillsOnProfile: jr.skills.have, skillsNotOnProfile: jr.skills.missing, skillsSay: jr.skills.line, requirements: j.requirements || [], visa: j.visa || 'not stated', salary: j.salary || j.pay || 'not stated in what Lookout read',
      description: j.description || '(Lookout has no text for this posting: open the application link.)',
      applicationLink: j.applyUrl || j.url, applicationLinkIs: kind,
      foundOn: (j.sources || []).map(s => ({ source: s.source === 'ats' ? 'the company\'s careers site' : d.srcLabel(s.source), page: s.url, postedAt: s.postedAt || null, seenAt: s.seenAt || null })),
      otherLinks: (j.urls || []).filter(u => u !== (j.applyUrl || j.url)),
      closed: j.closedAt ? { at: j.closedAt, by: j.closedBy || 'employer' } : null,
      mayNotBeReal: j.doubt ? { level: j.doubt.level, reasons: j.doubt.reasons } : null,
      repostedBy: j.middleman ? { reposter: j.company, employer: j.middleman.employer || 'not found' } : null,
      company: { ...facts, contacts: { ...facts.contacts, emails: [...extra, ...facts.contacts.emails] }, openRolesHere: S.jobs.filter(x => !x.closedAt && d.normCompany(x.company) === d.normCompany(j.company)).length },
      funded: v.funded,
      pipeline: { stage: tr.status ? STAGE_NAME[tr.status] || tr.status : 'not in the pipeline', note: tr.note || '' },
      prepared: w ? { evaluation: !!w.evaluation, cv: !!w.cv, coverLetter: !!w.coverLetter, answers: w.answers?.items?.length || 0 } : null };
  };
  T.get_company = (a, op) => {
    const name = str(a.name, 120); if (!name) fail('Give the company\'s name.');
    const { c, key, facts } = companyFacts(name);
    const roles = S.jobs.filter(x => d.normCompany(x.company) === key && (a.include_closed || !x.closedAt)).sort((x, y) => d.effectiveTime(y) - d.effectiveTime(x));
    if (!c && !roles.length) fail(`Lookout knows nothing about "${name}". Check the spelling, or use search_roles.`, 404);
    const p = page(roles, a);
    return { ...facts, openRoles: { total: p.total, page: p.page, per: p.per, pages: p.pages, more: p.more, roles: p.items.map(j => summary(j, op)) } };
  };
  T.get_profile = (a, op) => profileOut(op);
  T.get_contact_details = (a, op) => {
    if (!S.settings.agentContact) fail('Not allowed: the person has switched off "Let my agent use my contact details to fill forms" (Lookout, Settings, AI, Connect your agent). While it is off, Lookout keeps their name, email address, phone number and links from agents, because a form filled with them goes out in their name. Leave those fields for the person, or ask them to switch it on again.', 403);
    const p = op.profile || {};
    const answers = S.approvals.filter(x => x.pid === op.id && (x.status === 'approved' || x.status === 'sent' || (x.approvedAt && SENDING.includes(x.status)))).flatMap(x => (workOf(op, x.jobId)?.answers?.items || []).filter(i => i.answer).map(i => ({ question: i.question, answer: i.answer, approvedFor: `${x.title} at ${x.company}` })));
    return { name: p.name || 'not stated', email: p.email || 'not stated', phone: p.phone || 'not stated',
      links: { github: p.github || null, linkedin: p.linkedin || null, portfolio: p.portfolio || null, website: p.portfolio || p.github || null, // for a Website box: their own site, else their GitHub
        other: p.otherLinks || [] }, city: p.city || 'not stated', country: p.country || 'not stated',
      // what the person chose to show at the top of their CV (Settings, Profile, "On my CV, show"); the rest above is for forms
      onCv: (c => ({ name: c.name, email: c.email || 'not shown', phone: c.phone || 'not shown', location: c.place || 'not shown', linkedin: c.linkedin || 'not shown', github: c.github || 'not shown', site: c.portfolio || 'not shown' }))(cvContact(p)),
      onCvNote: 'Put on a CV only what onCv shows; "not shown" means the person switched it off or has not given it. Fill application forms from the fields above.',
      savedAnswers: answers, savedAnswersNote: 'Answers the person approved for earlier applications, each with the role it was for. Reuse one only where the question is the same.',
      use: 'Only to fill application forms the person asked you to fill. Never send these anywhere else.' };
  };
  T.save_evaluation = (a, op, who) => {
    const j = job(a.role_id);
    if (!SUGGESTIONS.includes(a.verdict)) fail(`verdict is one of ${SUGGESTIONS.join(', ')}.`);
    const list = (v, n, len) => (Array.isArray(v) ? v : []).map(x => str(x, len)).filter(Boolean).slice(0, n);
    const signs = (Array.isArray(a.company_signs) ? a.company_signs : []).slice(0, 12).map(s => ({ text: str(s?.text, 400), source: str(s?.source_url, 600) }));
    const noSrc = signs.filter(s => s.text && !httpUrl(s.source));
    if (noSrc.length) fail(`Every sign about the company needs the address of the page it came from (source_url): ${noSrc.map(s => `"${s.text.slice(0, 60)}"`).join(', ')}. Leave out what you cannot source.`);
    const real = ['looks real', 'doubtful', 'cannot tell'].includes(a.listing_real?.verdict) ? { verdict: a.listing_real.verdict, why: str(a.listing_real.why, 600) } : fail('listing_real.verdict is one of: looks real, doubtful, cannot tell.');
    const ev = { verdict: a.verdict, summary: str(a.summary, 600), fit: list(a.fit, 8, 400), pay: str(a.pay, 300) || 'not stated', companySigns: signs.filter(s => s.text), redFlags: list(a.red_flags, 8, 400), listingReal: real, ...byLine(who) };
    if (!ev.fit.length) fail('fit: at least one point on how the role fits the profile, quoting the posting or the profile.');
    ensureWork(op, j.id).evaluation = ev; touch(); d.broadcast('work', { id: j.id });
    return { saved: 'evaluation', role: j.id, label: `Written by your agent (${ev.agent}), ${ev.at}. Shown in the role as AI evaluation, marked as something to check.` };
  };
  T.save_cv = async (a, op, who) => {
    const j = job(a.role_id);
    const resume = (await d.cvSource?.get(op.id).catch(() => null))?.text || ''; // the résumé the person imported counts beside the profile
    const r = checkCv({ sections: a.sections }, op.profile || {}, { resume });
    if (r.errors?.length && !r.sections?.length) fail(`Nothing was saved: ${r.errors.join('; ')}.`);
    const st = cvStructure(a, op.profile || {}, r.sections, { resume });
    if (st.reject.length) fail(`Nothing was saved: ${st.reject.join('; ')}.`);
    if (st.problems.length) r.errors = [...(r.errors || []), ...st.problems];
    // what the person chose for this role (Agent decides, Agent assists, You decide)
    const note = str(a.note, 3000); const pk = picksOf(op, j.id);
    const pc = checkPicks(pk, st.sections, note);
    if (pc.reject.length) fail(`Nothing was saved: ${pc.reject.join('; ')}.`);
    // the agent's own layout (src/cvlayout.mjs): checked now against this CV's lines and entries, filled when printed
    let layout = null;
    if (a.layout !== undefined && a.layout !== null && a.layout !== '') {
      const tpl = await d.cvTemplate?.get(op.id).catch(() => null);
      const ids = { lines: new Set(st.sections.flatMap(s => s.lines.map(l => l.id))), entries: new Set(st.sections.flatMap(s => (s.groups || []).map(g => g.id))) };
      const lc = checkLayout(a.layout, { ids, headings: [...st.sections.map(s => s.heading), ...(tpl?.layout?.sections || []).map(s => s.name)] });
      if (lc.errors.length) fail(`Nothing was saved: the layout ${lc.errors.join('; ')}.`);
      const notPlaced = st.sections.flatMap(s => s.lines.filter(l => l.status === 'traced' && !lc.slots.lines.includes(l.id)).map(l => l.id));
      layout = { html: a.layout, placed: lc.slots.lines.length, notPlaced };
    }
    const cv = { sections: st.sections, ...(st.header ? { header: st.header } : {}), ...(layout ? { layout } : {}), ...(note ? { note } : {}), mode: pk.mode, ...byLine(who) }; const n = cvCounts(cv);
    ensureWork(op, j.id).cv = cv; touch(); d.broadcast('work', { id: j.id });
    const flagged = cv.sections.flatMap(s => s.lines.filter(l => l.status === 'flagged').map(l => ({ section: s.heading, text: l.text, why: l.why })));
    return { saved: 'cv', role: j.id, lines: n.lines, traced: n.lines - n.flagged, flagged, problems: r.errors?.length ? r.errors : undefined,
      slots: { lines: cv.sections.flatMap(s => s.lines.map(l => ({ id: l.id, section: s.heading, text: l.text, printed: l.status !== 'flagged' }))), entries: cv.sections.flatMap(s => (s.groups || []).map(g => ({ id: g.id, section: s.heading, title: g.title, parts: ['title', ...['detail', 'dates', 'link'].filter(k => g[k])] }))), fields: FIELDS },
      layout: layout ? `your layout is saved: ${layout.placed} line(s) placed${layout.notPlaced.length ? `; not placed, so not printed: ${layout.notPlaced.join(', ')}` : ''}` : 'Lookout\'s own layout (send layout to lay the CV out yourself)',
      note: flagged.length ? `${flagged.length} line(s) could not be traced to the profile and are marked "Not found on your profile: remove or confirm". They stay out of every PDF until the person confirms them. Do not invent experience; save the CV again without them if they are on neither the profile nor the résumé.` : 'Every line was traced to the profile or the résumé.' };
  };
  T.save_cover_letter = (a, op, who) => {
    const j = job(a.role_id); const text = str(a.text, 6000);
    if (text.length < 40) fail('text is the whole letter (at least a few sentences).');
    const not = langRefusal(op, text); if (not) fail(`Nothing was saved. ${not}`);
    ensureWork(op, j.id).coverLetter = { text, words: text.split(/\s+/).filter(Boolean).length, ...byLine(who) }; touch(); d.broadcast('work', { id: j.id });
    return { saved: 'cover letter', role: j.id, words: text.split(/\s+/).filter(Boolean).length };
  };
  T.save_answers = (a, op, who) => {
    const j = job(a.role_id);
    const items = (Array.isArray(a.answers) ? a.answers : []).slice(0, 60).map(x => ({ question: str(x?.question, 500), answer: str(x?.answer, 4000), source: str(x?.source, 200) })).filter(x => x.question);
    if (!items.length) fail('answers is a list of { question, answer, source }.');
    for (const x of items) { const not = langRefusal(op, x.answer); if (not) fail(`Nothing was saved: the answer to "${x.question.slice(0, 80)}". ${not}`); }
    for (const x of items) { x.needsYou = !x.answer || /not (on|in) (the|your) profile|unknown|ask the person/i.test(x.source); if (!x.source) x.source = x.answer ? 'not said' : 'needs you'; if (looksSecret(x.answer)) { x.answer = ''; x.needsYou = true; x.source = 'left out: it looked like a card, bank or ID number'; } }
    ensureWork(op, j.id).answers = { items, ...byLine(who) }; touch(); d.broadcast('work', { id: j.id });
    return { saved: 'answers', role: j.id, answers: items.length, needPerson: items.filter(x => x.needsYou).length };
  };
  T.prepare_application = (a, op, who) => {
    const j = job(a.role_id); const reason = str(a.reason, 500); if (!reason) fail('reason: one plain sentence saying why this waits for the person (for example "Ask me first is on" or "the form asks for a sign-in").');
    const w = workOf(op, j.id) || {};
    // whether the real form was read (its questions seen): a run Lookout started has no browser, so never; the person's own
    // agent says so (form_seen) when it read the form in a browser of its own; the extension's read later counts too
    // (src/formhands.mjs). Approvals offers Approve only for a form that was read.
    const inRun = S.roleRuns?.[`${op.id}|${j.id}|prepare`]?.status === 'running';
    const was = S.approvals.find(x => x.pid === op.id && x.jobId === j.id && (x.status === 'waiting' || x.status === 'needs'));
    const formRead = was?.formRead?.read ? was.formRead : !inRun && a.form_seen === true ? { read: true, by: `${clientName(who.title || who.client)} (in its own browser)`, at: new Date().toISOString() }
      : { read: false, why: inRun ? 'Prepared by a run Lookout started, which has no browser: nobody has seen the form\'s questions yet.' : str(a.form_not_seen_because, 300) || 'Your agent did not say it read the form\'s questions.' };
    const nA = w.answers?.items?.length || 0;
    const made = [w.cv && 'Tailored CV', w.coverLetter && 'Cover letter', nA && (formRead.read ? `${nA} answer${nA === 1 ? '' : 's'}` : `${nA} answer${nA === 1 ? '' : 's'} to questions the posting lists`), w.evaluation && 'Evaluation'].filter(Boolean);
    const needs = [w.cv && cvCounts(w.cv).flagged ? `${cvCounts(w.cv).flagged} CV line${cvCounts(w.cv).flagged === 1 ? '' : 's'} to check` : '', w.answers?.items?.filter(x => x.needsYou).length ? (n => `${n} answer${n === 1 ? ' needs' : 's need'} you`)(w.answers.items.filter(x => x.needsYou).length) : ''].filter(Boolean);
    // the package for this role still waiting, or one the browser extension stopped at for the person: prepared again, it starts over
    let ap = S.approvals.find(x => x.pid === op.id && x.jobId === j.id && x.status === 'waiting') || S.approvals.find(x => x.pid === op.id && x.jobId === j.id && x.status === 'needs');
    const rec = { formRead, title: j.title, company: j.company, place: place(j), applyUrl: str(a.application_url, 600) && httpUrl(a.application_url) ? str(a.application_url, 600) : j.applyUrl || j.url, reason, made, needs, ...byLine(who) };
    if (ap) { Object.assign(ap, rec); if (ap.status === 'needs') { ap.status = 'waiting'; for (const k of ['hold', 'openedAt', 'approvedAt', 'sendMode', 'lastReportAt']) delete ap[k]; } }
    else { ap = { id: crypto.randomBytes(6).toString('base64url'), pid: op.id, jobId: j.id, status: 'waiting', createdAt: rec.at, ...rec }; S.approvals.unshift(ap); }
    if (S.approvals.length > 500) S.approvals = S.approvals.filter((x, i) => i < 500 || x.status === 'waiting' || SENDING.includes(x.status));
    // the person pressed Apply for me / Prepare this application in the role window: Lookout started this run for them
    // (src/rolerun.mjs). Apply for me then sends it through the browser with no approval (src/applysend.mjs).
    const personAsked = S.roleRuns?.[`${op.id}|${j.id}|prepare`]?.status === 'running';
    const state = d.onPrepared ? d.onPrepared(op, ap, { personAsked }) : ap.status;
    touch(); d.broadcast('approvals', { count: S.approvals.filter(x => x.pid === op.id && x.status === 'waiting').length });
    return { inApprovals: true, id: ap.id, role: j.id, prepared: made, needs, state, formSeen: !!ap.formRead?.read,
      note: state === 'sending' ? 'Lookout\'s browser extension now fills and sends it in the person\'s browser. Stop here for this role.' : 'It waits in Lookout\'s Approvals for the person, with your reason. Stop here for this role.' };
  };
  T.get_apply_rules = (a, op) => applyRules(op, a.role_id || null);
  T.record_application = (a, op, who) => {
    const j = a.role_id ? job(a.role_id) : null;
    const url = str(a.url, 1200); if (!httpUrl(url)) fail('url is the address of the application form.');
    const submitted = a.submitted === true; const by = ['agent', 'person', 'nobody'].includes(a.submitted_by) ? a.submitted_by : submitted ? fail('submitted_by is agent or person when submitted is true.') : 'nobody';
    if (submitted && by === 'nobody') fail('submitted_by is agent or person when submitted is true.');
    if (submitted && by === 'agent') { const r = applyRules(op, j?.id); if (!r.mayApplyNow || (r.forRole && !r.forRole.mayApplyNow)) d.log(`agent: recorded an application it sent outside the person's rules (${r.forRole?.why || r.why})`); }
    const pages = (Array.isArray(a.pages) && a.pages.length ? a.pages : [{ url, fields: a.fields || [] }]).slice(0, 20).map(pg => ({
      url: cleanUrl(str(pg?.url, 1200) || url), at: Date.now(), firstAt: Date.now(),
      fields: (Array.isArray(pg?.fields) ? pg.fields : []).slice(0, 200).map(f => {
        const label = str(f?.label, 200); const kind = KIND_KEYS.has(f?.kind) ? f.kind : 'other';
        const secret = SENSITIVE_LABEL.test(label) || secretElsewhere(label) || looksSecret(f?.value);
        const rec = fieldRecord({ label, kind, required: !!f?.required, filledByLookout: f?.filled_by === 'agent', value: f?.value ?? '', recorded: !secret });
        return { ...rec, by: ['agent', 'person'].includes(f?.filled_by) ? f.filled_by : rec.value ? 'unknown' : 'empty' };
      }) }));
    let site = ''; try { site = new URL(url).hostname.replace(/^www\./, ''); } catch { }
    const app = { id: crypto.randomBytes(6).toString('base64url'), pid: op.id, site, key: jobKey(url), title: j?.title || str(a.title, 200), company: j?.company || str(a.company, 120), lookoutId: j?.id || '', system: str(a.system, 40),
      startedAt: Date.now(), updatedAt: Date.now(), pages, submitted, submittedBy: by, submittedAt: submitted ? new Date().toISOString() : null, note: str(a.note, 1000), stoppedAt: str(a.stopped_because, 300), ...byLine(who) };
    S.applications.unshift(app); if (S.applications.length > 2000) S.applications.length = 2000;
    if (j && submitted) {
      const tr = S.tracking[j.id] || {};
      if (!tr.status || tr.status === 'saved') S.tracking[j.id] = { ...tr, status: 'applied', hidden: false, note: tr.note || '', at: new Date().toISOString() };
      for (const x of S.approvals) if (x.pid === op.id && x.jobId === j.id && x.status !== 'discarded') { x.status = 'sent'; x.sentAt = app.submittedAt; x.sentBy = by; }
    }
    touch(); d.broadcast('approvals', {}); if (j) d.broadcast('work', { id: j.id });
    return { recorded: true, id: app.id, submitted, submittedBy: by, pages: pages.length, fields: pages.reduce((n, pg) => n + pg.fields.length, 0), notRecorded: pages.reduce((n, pg) => n + pg.fields.filter(f => !f.recorded).length, 0),
      pipeline: j && submitted ? 'Moved to Applied (if it was not further along).' : undefined, note: 'Values of passwords, codes, card, bank and ID numbers and personal questions are never kept in the record.' };
  };
  T.set_stage = (a, op, who) => {
    const j = job(a.role_id);
    if (a.stage === undefined && typeof a.hidden !== 'boolean') fail('Give stage, hidden, or both.');
    const prev = S.tracking[j.id] || {};
    const st = a.stage === undefined ? prev.status || '' : a.stage === '' || a.stage === 'none' ? '' : STAGES.includes(a.stage) ? a.stage : fail(`stage is one of ${STAGES.join(', ')} (or none to take it out of the pipeline).`);
    const hidden = typeof a.hidden === 'boolean' ? a.hidden : !!prev.hidden;
    const next = { ...prev, status: st, hidden, note: prev.note || '', at: st === prev.status && prev.at ? prev.at : new Date().toISOString() };
    const before = S.tracking[j.id] ? structuredClone(S.tracking[j.id]) : null;
    if (!next.status && !next.hidden && !next.note) delete S.tracking[j.id]; else S.tracking[j.id] = next;
    touch(); d.broadcast('work', { id: j.id, tracking: true });
    // the pipeline is the person's: what the agent did here is in the record, with an Undo (src/agentsettings.mjs)
    if (d.recordTrack && JSON.stringify(before) !== JSON.stringify(S.tracking[j.id] || null)) d.recordTrack(who, op, j.id, before, S.tracking[j.id] || null, `${j.title} at ${j.company}: ${[st !== (prev.status || '') ? `stage ${st ? STAGE_NAME[st] : 'none'}` : '', hidden !== !!prev.hidden ? (hidden ? 'hidden' : 'shown again') : ''].filter(Boolean).join(', ')}`);
    return { role: j.id, stage: st ? STAGE_NAME[st] : 'not in the pipeline', hidden };
  };
  T.add_note = (a, op, who) => {
    const j = job(a.role_id); const text = str(a.text, 1000); if (!text) fail('text is the note.');
    const prev = S.tracking[j.id] || { status: '', hidden: false, note: '', at: new Date().toISOString() };
    const line = `[${clientName(who.title || who.client)}, ${new Date().toISOString().slice(0, 16).replace('T', ' ')}] ${text}`;
    S.tracking[j.id] = { ...prev, note: `${prev.note ? prev.note + '\n' : ''}${line}`.slice(-2000) };
    touch(); d.broadcast('work', { id: j.id, tracking: true });
    return { role: j.id, note: 'Added to the role\'s notes, marked as written by your agent.' };
  };
  T.render_cv_pdf = async (a, op) => {
    const j = job(a.role_id); const w = workOf(op, j.id);
    if (!w?.cv) fail('There is no saved CV for this role: save one with save_cv first.', 404);
    const p = op.profile || {};
    // the header as the person chose it (Settings, Profile, "On my CV, show"); nothing while the contact switch is off
    const contact = S.settings.agentContact ? cvContact(p) : null;
    const file = await makePdf(op, j, w.cv, contact, 'agent');
    const n = cvCounts(w.cv);
    const subs = (file.fonts || []).filter(f => f.asked && !/^(serif|sans-serif|monospace|cursive|fantasy|system-ui|-apple-system|ui-\w+)$/i.test(f.asked) && f.used.length && !f.used.some(u => u.toLowerCase() === f.asked.toLowerCase()));
    const tplPages = file.tpl?.facts?.page?.pages || null;
    return { path: file.path, pages: file.pages, pictures: file.pictures, linesIncluded: n.lines - (n.flagged), leftOut: n.flagged ? `${n.flagged} line(s) not found on the profile and not confirmed by the person` : 'none',
      contactDetails: contact ? 'included, as the person chose in Settings, Profile, On my CV, show' : 'left out: the person turned off letting the agent use their contact details, so the PDF has no name, email, phone or links. The person can download a full copy from the role in Lookout.',
      layout: file.agentLayout ? 'your own layout' : file.tpl ? `Lookout's layout, following the template's sections, headings, bullets and type (${file.tpl.file}); send a layout with save_cv to match the template itself` : 'Lookout\'s own layout (the person has no CV template)',
      pageCheck: file.agentLayout && tplPages && file.pages > tplPages ? `This CV runs to ${file.pages} pages; the template has ${tplPages}. Shorten it or tighten the layout.` : undefined,
      fontsSubstituted: subs.length ? subs.map(f => `${f.asked} is not installed here: ${f.used.join(', ')} was used`) : undefined,
      notPlaced: file.agentLayout && w.cv.layout.notPlaced?.length ? `lines saved but not placed in your layout (not printed): ${w.cv.layout.notPlaced.join(', ')}` : undefined,
      emptySlots: file.empty?.length ? `slots with nothing to print (taken out): ${file.empty.join(', ')}` : undefined,
      check: file.pictures?.length ? 'Look at the pictures of the result and compare them with the template\'s (get_cv_template) before you finish.' : undefined,
      cutToFitOnePage: file.fit?.dropped?.length ? file.fit.dropped : undefined,
      fitting: file.fit ? (file.fit.dropped?.length ? `spacing tightened, then ${file.fit.dropped.length} line(s) at the end of the longest sections left out to fit one page: save a shorter CV to choose what goes yourself` : file.fit.level ? 'spacing tightened to fit one page' : undefined) : undefined,
      scale: file.scale < 1 ? `shrunk to ${Math.round(file.scale * 100)}% to fit one page` : undefined };
  };
  /** The role's cover letter as a PDF, from the text saved now. Made when asked for; no file is kept. */
  async function makeLetter(op, j) {
    const c = cvContact(op.profile || {}); const html = letterHtml(letterText(workOf(op, j.id).coverLetter.text, c.name), { contact: c, role: j });
    try { return (await printCv(html, { ...d.browser, choice: S.settings.browser === 'none' ? 'auto' : S.settings.browser, layout: true })).pdf; }
    catch (e) { fail(e.message, e.code === 'NOBROWSER' ? 503 : 500); }
  }
  async function makePdf(op, j, cv, contact, who) {
    const dir = path.join(d.DATA_DIR, 'cv'); await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, `${cvStem(j)}${who === 'agent' ? '' : '-full'}.pdf`); // src/cvfiles.mjs deletes them by this name
    const p = op.profile || {}; const tpl = await d.cvTemplate?.get(op.id).catch(() => null) || null;
    const headline = headlineFor(scrub(p.headline || '', p), j); // left off when it names other work than this role's
    let html, empty = [];
    if (cv.layout?.html) {
      // the agent's own layout, its slots filled from the saved lines (traced or confirmed only) and the chosen header
      const ok = l => l.status === 'traced' || l.status === 'confirmed';
      const lines = new Map(cv.sections.flatMap(s => s.lines.filter(ok).map(l => [l.id, l.text])));
      const entries = new Map(cv.sections.flatMap(s => (s.groups || []).map(g => [g.id, g])));
      const c = contact || {};
      const fields = { name: c.name, headline: contact ? headline : '', email: c.email, phone: c.phone, location: c.place, city: c.city, country: c.country, 'link:linkedin': c.linkedin, 'link:github': c.github, 'link:site': c.portfolio };
      const f = fillLayout(parseHtml(cv.layout.html), { lines, entries, fields, title: `${contact?.name || 'CV'} · ${j.company}` });
      html = f.html; empty = f.empty;
    } else html = cvPage(cv, { contact, headline, role: j, early: isEarlyCareer(p), template: tpl?.layout || null });
    let r; try { r = await printCv(html, { ...d.browser, choice: S.settings.browser === 'none' ? 'auto' : S.settings.browser, ...(cv.layout?.html ? { layout: true } : { fit: CV_FIT }), saveTo: file, pictures: who === 'agent' }); }
    catch (e) { fail(e.message, e.code === 'NOBROWSER' ? 503 : 500); }
    const pictures = [];
    for (const [i, png] of (r.pictures || []).entries()) { const pp = file.replace(/\.pdf$/, `-page${i + 1}.png`); await fs.writeFile(pp, png); pictures.push(pp); }
    return { path: file, pages: r.pages, scale: r.scale, pdf: r.pdf, fit: r.fit, fonts: r.fonts, pictures, empty, agentLayout: !!cv.layout?.html, tpl };
  }
  T.get_cv_template = async (a, op) => {
    const rec = await d.cvTemplate?.get(op.id).catch(() => null);
    if (!rec) return { present: false, note: 'The person has not set a CV template. render_cv_pdf uses Lookout\'s own layout: one column; Education, Experience, Projects, Skills for a student or someone with under two years, Experience first for others; headings in capitals with a rule; at most three header links (LinkedIn, GitHub, own site).' };
    const pictures = await d.cvTemplate.pictures(op.id).catch(() => []);
    return { present: true, file: rec.file, path: rec.path, kind: rec.kind, setAt: rec.at,
      pagePictures: pictures.length ? pictures : rec.kind === 'pdf' ? 'none could be drawn (no Chromium browser found)' : 'a Word file: Lookout cannot draw its pages. Open it from path if your tools can; its measured settings are below.',
      measured: rec.facts || null, layout: rec.layout, layoutInWords: describeLayout(rec.layout), text: rec.text,
      use: 'Reproduce this template as closely as you can: look at its page pictures, then send save_cv a layout (an HTML page with its own CSS: its page size and margins, fonts, sizes, colours, columns) in which every fact is a slot: data-line, data-entry, data-field. Lookout fills the slots and prints it. Every fact still comes only from get_profile: the template\'s text is another person\'s or an old CV, a model of the design, not the profile. Then render_cv_pdf and compare its pictures with these.' };
  };

  /** Everything needed to make one role's CV in one go, with no question to the person. */
  T.get_cv_brief = async (a, op) => {
    const j = job(a.role_id); const p = op.profile || {}; const pk = picksOf(op, j.id);
    const v = d.engine.judgeNow(op, j); const tpl = await d.cvTemplate?.get(op.id).catch(() => null); const src = await d.cvSource?.get(op.id).catch(() => null);
    const item = x => ({ id: x.id, text: x.text });
    // the résumé the person imported, cut into each entry's part and the parts that are no entry (src/cv.mjs resumeParts);
    // without contact details when the person does not let the agent use them
    const mine = s => (S.settings.agentContact ? s : scrub(s, { ...p, email: p.email, phone: p.phone }));
    const cut = src?.text ? resumeParts(src.text, profileEntries(p)) : null; const inResume = id => (cut?.of.get(id) ? { inResume: mine(cut.of.get(id)) } : {});
    // the profile's structured entries (public/person.mjs) with the ids the picks and every CV line use, and whether each is picked
    const entry = x => { const { id, text, on, links, ...rest } = x; return { id, text, read: entryRead(rest, p), ...inResume(id), ...(links ? { links } : {}), ...(pk.mode === 'agent' ? {} : { picked: on }) }; };
    return {
      role: { id: j.id, title: j.title, company: j.company, place: place(j), level: j.level || 'not stated', experience: experience(j), skills: (j.skills || []).map(s => s.name || s), requirements: j.requirements || [], description: j.description || '(Lookout has no text for this posting: open the application link.)', applicationLink: j.applyUrl || j.url,
        // the role's outcome for this profile (public/outcome.mjs, with the person's own rules), as get_role says it
        setAsideByRules: v.o === 'aside' || v.o === 'closed' ? `Lookout's rules set this role aside: ${v.why} Tell the person this reason first and stop. If they then say to go ahead anyway, that choice is theirs and final: do it, and never refuse.` : undefined },
      whoChooses: MODE_WORDS[pk.mode], mode: pk.mode, instruction: INSTRUCTION[pk.mode],
      picks: pk.mode === 'agent' ? undefined : { projects: pk.items.projects.filter(x => x.on).map(item), experience: pk.items.experience.filter(x => x.on).map(item), education: pk.items.education.filter(x => x.on).map(item),
        skillsKept: pk.items.skills.filter(s => s.on).map(s => s.name), skillsTakenOff: pk.skillsOff,
        notPicked: { projects: pk.items.projects.filter(x => !x.on).map(item), experience: pk.items.experience.filter(x => !x.on).map(item), education: pk.items.education.filter(x => !x.on).map(item) } },
      profile: profileOut(op),
      entries: { experience: pk.items.experience.map(entry), education: pk.items.education.map(entry), projects: pk.items.projects.map(entry),
        note: 'The profile\'s entries as Lookout\'s rules read them: each id is the one a CV line names in save_cv (from) and the one the picks use; text is the profile\'s own line, read is what was read from it, inResume is this entry\'s part of the résumé the person imported: what was done there, in their own words. A line may use both.' },
      ...(cut?.loose.length ? { onlyInResume: { note: 'Parts of the résumé that are no entry of the profile (a publication, a certification, another project). A line or an entry from one of them names from "resume".', parts: cut.loose.map(x => ({ section: x.heading, text: mine(x.text) })) } } : {}),
      projects: pk.items.projects.map(x => ({ id: x.id, text: x.text, name: x.name, stack: x.stack || 'not stated', links: x.links, fromLinkScan: scanFor(p, x.text, x.links) })),
      linkScan: p.scan ? { at: p.scan.at || null, pagesRead: (p.scan.sites?.pages || []).slice(0, 20).map(s => ({ url: s.url, title: s.title || '' })), notes: p.scan.notes || [] } : 'Lookout has not scanned the person\'s links.',
      header: S.settings.agentContact ? (c => ({ name: c.name, email: c.email || 'not shown', phone: c.phone || 'not shown', location: c.place || 'not shown', linkedin: c.linkedin || 'not shown', github: c.github || 'not shown', site: c.portfolio || 'not shown' }))(cvContact(p)) : 'Not available: the person turned off letting you use their contact details. Lookout leaves the header out of your PDF.',
      template: tpl ? { set: true, file: tpl.file, next: 'Call get_cv_template, then lay the CV out to match it (save_cv with layout).' } : { set: false, note: 'No template: Lookout\'s own layout is used. Send no layout.' },
      sourceResume: src ? { file: src.file, path: src.path, importedAt: src.at, text: mine(src.text), note: 'The résumé the profile was filled from, in the person\'s own words. A CV line may state what it or the profile states about the entry it names, and nothing else.' } : p.resume ? 'No source file saved; re-import to keep one.' : 'No résumé was imported for this profile.',
      howToWork: 'Do the whole job now, in one go, and never ask the person a question. If something you need is missing, leave it out and list it in the note you save with the CV (save_cv note).',
      steps: ['Read the role and the picks above.', ...(tpl ? ['Call get_cv_template and look at its page pictures.'] : []), 'Call save_cv with the sections, every line naming its profile entry (or "resume"), saying what was done there and with what result, and a note: what you emphasised, what you left out and why, and anything missing.', ...(tpl ? ['Call save_cv again with layout, using the slot ids it lists.'] : []), 'Call render_cv_pdf and check the pictures it returns.'] };
  };

  // tools another part of Lookout answers (src/reputation.mjs: reputation_requests, get_reputation_brief, save_reputation)
  for (const [k, fn] of Object.entries(d.tools || {})) T[k] = fn;

  // ------------------------------------------------------------- the window's side
  const workOut = (op, id) => {
    const w = workOf(op, id); if (!w) return null;
    const cv = w.cv ? { ...w.cv, counts: cvCounts(w.cv) } : null;
    return { evaluation: w.evaluation || null, cv, coverLetter: w.coverLetter || null, answers: w.answers || null,
      approval: S.approvals.find(x => x.pid === op.id && x.jobId === id && x.status !== 'discarded') || null };
  };
  function publicApproval(x) {
    const j = d.store.byId.get(x.jobId);
    // once the real form was read and filled: the answers it now holds, from the record of that form (never values of
    // passwords, codes, ID numbers or personal questions, which the record does not keep)
    const rec = x.formRead?.read && x.recordId ? S.applications.find(r => r.id === x.recordId) : null;
    const onForm = rec ? rec.pages.flatMap(p => p.fields).filter(f => f.recorded && f.value).slice(0, 60).map(f => ({ label: f.label, value: String(f.value).slice(0, 300), filled: !!f.filled })) : null;
    return { ...x, formSeen: !!x.formRead?.read, answersOnForm: onForm, domain: j ? d.view(j).domain : '', closed: !!j?.closedAt, missing: !j };
  }

  /** Window routes and agent routes. Resolves true when it answered. */
  async function route(req, res, m, p, url) {
    const op = () => d.openProfile();
    // ---- the agent (the guard in server.mjs has checked the key, the address and the headers)
    if (p === '/api/agent/hello' && m === 'GET') {
      return d.json(res, 200, { app: 'lookout', version: d.APP_VERSION, profile: op().id, contactDetails: !!S.settings.agentContact, applying: applyRules(op()).mode, connected: connected() }), true;
    }
    if (p.startsWith('/api/agent/tool/') && m === 'POST') {
      const name = p.slice(16); if (!Object.hasOwn(T, name)) return d.json(res, 404, { error: `Lookout has no tool "${name}". Update Lookout, or the connector.` }), true;
      let a; try { a = await d.body(req); } catch { return d.json(res, 400, { error: 'The arguments were not JSON.' }), true; }
      const who = seen() || {};
      try { const out = await T[name](a || {}, op(), who); d.store.touch(); return d.json(res, 200, out), true; }
      catch (e) { if (!(e instanceof AgentError)) d.log('agent tool failed', name, e.message); return d.json(res, e.status || 500, { error: e.message }), true; }
    }
    if (p.startsWith('/api/agent/')) return d.json(res, 404, { error: 'Unknown agent request.' }), true;

    // ---- connecting (the command, and the window)
    if (p === '/api/connect' && m === 'GET') {
      const c = connected(); const sn = seen();
      return d.json(res, 200, { command: connectCommand(), intended: 'npx lookout connect', connected: !!c, client: c?.name || null, lastSeen: sn?.at || null, contactDetails: !!S.settings.agentContact, mcpServer: path.join(d.ROOT, 'mcp', 'server.mjs') }), true;
    }
    if (p === '/api/connect/disconnect' && m === 'POST') {
      S.settings.agentKey = crypto.randomBytes(18).toString('base64url'); delete S.settings.agentSeen; touch(); await d.save();
      return d.json(res, 200, { ok: true }), true;
    }
    // the command on this computer (no web page can send these: the guard refused Origin and Sec-Fetch-* headers)
    if (p === '/api/connect/key' && m === 'POST') {
      const b = await d.body(req).catch(() => ({}));
      if (typeof b.contact === 'boolean') S.settings.agentContact = b.contact;
      touch(); await d.save();
      return d.json(res, 200, { key: S.settings.agentKey, port: d.PORT, contactDetails: !!S.settings.agentContact, version: d.APP_VERSION }), true;
    }

    // ---- Approvals and the record of applications (the open profile)
    if (p === '/api/approvals' && m === 'GET') {
      const mine = S.approvals.filter(x => x.pid === op().id);
      const recs = S.applications.filter(x => x.pid === op().id);
      // active: what Lookout's browser extension holds (sending, needs you, filled; src/applysend.mjs); decided: approved
      // before 2026-12-13, sent and discarded
      const done = mine.filter(x => x.status !== 'waiting' && !SENDING.includes(x.status));
      const o = ownOf(op()); const ext = d.extState ? d.extState() : null;
      return d.json(res, 200, { waiting: mine.filter(x => x.status === 'waiting').map(publicApproval), active: mine.filter(x => SENDING.includes(x.status)).map(publicApproval),
        decided: done.slice(0, 200).map(publicApproval), decidedTotal: done.length,
        record: recs.slice(0, Math.min(500, Number(url.searchParams.get('n')) || 100)), recordTotal: recs.length, rules: applyRules(op()), agent: connected(),
        sendsNow: o.applyMode === 'auto' && !o.applyPaused, extension: ext }), true;
    }
    const am = p.match(/^\/api\/approvals\/([\w-]+)$/);
    if (am && m === 'POST') {
      const b = await d.body(req); const x = S.approvals.find(y => y.id === am[1] && y.pid === op().id); if (!x) return d.json(res, 404, { error: 'That package is no longer there.' }), true;
      // Approve: Lookout's browser extension fills it (and in Apply for me sends it); Try again: back in that queue
      // Open the form: a package whose form nobody has read yet (behind a sign-in, or prepared without a browser) is not
      // approved: the form opens in the person's browser, the extension and their agent read and fill the real form, and
      // the person checks it there and presses Submit (src/applysend.mjs openForm, src/formhands.mjs)
      if (b.action === 'open') { if (x.status !== 'waiting') return d.json(res, 409, { error: 'This application is not waiting for you any more.' }), true; if (d.send) d.send().openForm(op(), x); }
      else if (b.action === 'approve') { if (x.status !== 'waiting') return d.json(res, 409, { error: 'This application is not waiting for you any more.' }), true;
        if (!x.formRead?.read) return d.json(res, 409, { error: `Lookout has not seen this form's questions yet${x.formRead?.why ? ` (${x.formRead.why.replace(/[.\s]+$/, '')})` : ''}, so there is nothing real to approve. Open the form instead: your agent reads and fills it in your browser, and you check it and press Submit there.` }), true; if (d.send) d.send().approve(op(), x); else { x.status = 'approved'; x.approvedAt = new Date().toISOString(); } }
      else if (b.action === 'retry') { if (!SENDING.includes(x.status)) return d.json(res, 409, { error: 'Only an application Lookout is filling or that needs you can be tried again.' }), true; d.send?.().retry(op(), x); }
      else if (b.action === 'discard') { if (x.status === 'sent') return d.json(res, 409, { error: 'This application was sent already.' }), true; x.status = 'discarded'; x.discardedAt = new Date().toISOString(); delete x.openedAt; d.send?.().pump(); }
      else if (b.action === 'undo') { x.status = 'waiting'; for (const k of ['approvedAt', 'discardedAt', 'hold', 'openedAt', 'sendMode', 'lastReportAt']) delete x[k]; }
      else return d.json(res, 400, { error: 'Unknown action.' }), true;
      touch(); await d.save(); return d.json(res, 200, publicApproval(x)), true;
    }
    // what goes on a role's tailored CV: who chooses, and what the person took off (src/cvpicks.mjs)
    const pm = p.match(/^\/api\/work\/([^/]+)\/picks$/);
    if (pm && m === 'POST') {
      const id = decodeURIComponent(pm[1]); if (!d.store.byId.get(id)) return d.json(res, 404, { error: 'Not found' }), true;
      const b = await d.body(req).catch(() => ({})); S.cvPicks[`${op().id}|${id}`] = cleanPicks(b); touch(); await d.save();
      return d.json(res, 200, { id, picks: picksOf(op(), id) }), true;
    }
    const wm = p.match(/^\/api\/work\/([^/]+)(\/cv\.pdf|\/cover\.pdf)?$/);
    if (wm) {
      const id = decodeURIComponent(wm[1]); const j = d.store.byId.get(id); if (!j) return d.json(res, 404, { error: 'Not found' }), true;
      if (wm[2] === '/cover.pdf' && m === 'GET') {
        if (!workOf(op(), id)?.coverLetter) return d.json(res, 404, { error: 'No cover letter for this role.' }), true;
        try { const pdf = await makeLetter(op(), j); res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${cvStem(j).replace(/^cv-/, 'cover-letter-')}.pdf"`, 'cache-control': 'no-store' }); res.end(pdf); return true; }
        catch (e) { return d.json(res, e.status || 500, { error: e.message }), true; }
      }
      if (wm[2] && m === 'GET') { // the person's own copy: with their contact details
        const w = workOf(op(), id); if (!w?.cv) return d.json(res, 404, { error: 'No CV for this role.' }), true;
        const pr = op().profile || {};
        try { const f = await makePdf(op(), j, w.cv, cvContact(pr), 'person'); // what the person chose to show on their CV
          res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${path.basename(f.path)}"`, 'cache-control': 'no-store' }); res.end(f.pdf); return true; }
        catch (e) { return d.json(res, e.status || 500, { error: e.message }), true; }
      }
      if (m === 'GET') return d.json(res, 200, { id, work: workOut(op(), id), agent: connected(), picks: picksOf(op(), id) }), true;
      if (m === 'POST') {
        const b = await d.body(req); const w = workOf(op(), id); if (!w) return d.json(res, 404, { error: 'Nothing was prepared for this role.' }), true;
        if (b.cvLine && w.cv) {
          const s = w.cv.sections[b.cvLine.section]; const l = s?.lines[b.cvLine.line]; if (!l) return d.json(res, 400, { error: 'No such line.' }), true;
          if (b.cvLine.action === 'remove') { s.lines.splice(b.cvLine.line, 1); if (!s.lines.length) w.cv.sections.splice(b.cvLine.section, 1); }
          else if (b.cvLine.action === 'confirm') { l.status = 'confirmed'; l.why = `Confirmed by you ${new Date().toISOString().slice(0, 10)}: not found on your profile.`; }
          else return d.json(res, 400, { error: 'Unknown action.' }), true;
        }
        if (typeof b.coverLetter === 'string' && w.coverLetter) { w.coverLetter.text = str(b.coverLetter, 6000); w.coverLetter.words = w.coverLetter.text.split(/\s+/).filter(Boolean).length; w.coverLetter.editedAt = new Date().toISOString(); }
        if (b.answer && w.answers?.items?.[b.answer.index]) { const it = w.answers.items[b.answer.index]; it.answer = str(b.answer.text, 4000); it.source = 'written by you'; it.needsYou = !it.answer; }
        if (b.discard) delete S.agentWork[workKey(op(), id)];
        touch(); await d.save(); return d.json(res, 200, { id, work: workOut(op(), id) }), true;
      }
    }
    return false;
  }
  /** The extension: the approved package for the page it is on (same site, and the role's address if it can tell). */
  function packageFor(pageUrl, op, id = '') {
    let host = ''; try { host = new URL(pageUrl).hostname.replace(/^www\./, ''); } catch { return null; }
    const key = jobKey(pageUrl);
    // approved by the person, or held by Lookout's browser extension (sending, needs you, filled: src/applysend.mjs)
    const cands = S.approvals.filter(x => x.pid === op.id && (x.status === 'approved' || SENDING.includes(x.status))).map(x => { let h = ''; try { h = new URL(x.applyUrl).hostname.replace(/^www\./, ''); } catch { } return { x, h, k: jobKey(x.applyUrl) }; });
    // the extension working on one application names it (?id=): its page may have moved to another host of the same site
    // (boards. to job-boards., a posting to its form)
    const asked = id ? cands.find(c => c.x.id === id && SENDING.includes(c.x.status) && siteOf(c.h) === siteOf(host)) : null;
    const same = cands.filter(c => c.h === host);
    const best = asked || same.find(c => c.k && key && (key.startsWith(c.k) || c.k.startsWith(key))) || (same.length === 1 ? same[0] : null);
    if (!best) return null;
    const w = workOf(op, best.x.jobId) || {}; const x = best.x;
    const pname = String(op.profile?.name || '').replace(/[^\p{L}\p{N} .-]+/gu, '').trim().replace(/\s+/g, '-').slice(0, 60);
    return { id: x.id, jobId: x.jobId, title: x.title, company: x.company, by: x.agent, at: x.at, countries: roleCountries(d.store.byId.get(String(x.jobId))),
      answers: (w.answers?.items || []).filter(i => i.answer && !i.needsYou).map(i => ({ question: i.question, answer: i.answer })), coverLetter: letterText(w.coverLetter?.text, op.profile?.name),
      // what the extension needs to act by itself: whether it may press Submit, and the files it can attach (served to the
      // paired extension only, from this computer: /api/ext/file). A letter with something left to fill in is no file: its
      // box is left for the person.
      state: x.status, submit: x.status === 'sending' && x.sendMode === 'send', mode: x.sendMode === 'send' ? 'send' : 'fill only',
      files: { cv: w.cv ? { url: `/api/ext/file?id=${encodeURIComponent(x.id)}&kind=cv`, name: `${pname || 'CV'}${pname ? '-CV' : ''}.pdf` } : null, coverLetter: letterFile(op, x.jobId) ? { url: `/api/ext/file?id=${encodeURIComponent(x.id)}&kind=cover`, name: letterFile(op, x.jobId) } : null } };
  }
  /** The CV PDF the extension attaches to a form: the person's own copy (their name and contact details at the top, as they
   *  chose in Settings, Profile, On my CV, show), made from the saved CV as it is now, like Download PDF in the role. */
  /** The cover letter's file name for a form, or '' when there is none to attach. */
  function letterFile(op, jobId) {
    const t = letterText(workOf(op, jobId)?.coverLetter?.text, op.profile?.name); if (!t.trim() || letterOpen(t)) return '';
    const name = String(op.profile?.name || '').replace(/[^\p{L}\p{N} .-]+/gu, '').trim().replace(/\s+/g, '-').slice(0, 60); return `${name ? `${name}-` : ''}Cover-Letter.pdf`;
  }
  async function letterPdfFor(op, jobId) { const j = d.store.byId.get(String(jobId)); return j && letterFile(op, jobId) ? makeLetter(op, j) : null; }
  async function cvPdfFor(op, jobId) {
    const j = d.store.byId.get(String(jobId)); const w = workOf(op, jobId); if (!j || !w?.cv) return null;
    return (await makePdf(op, j, w.cv, cvContact(op.profile || {}), 'person')).pdf;
  }
  function connectCommand() {
    // the Node running Lookout now (the download's own runtime\node.exe), so it works with no Node installed
    return lookoutCommand(d.ROOT, `connect${d.PORT !== 4173 ? ` --port ${d.PORT}` : ''}`);
  }
  /** The agent's key was used: remember when, and which client (from the MCP server's headers). */
  function noteSeen(req) {
    const client = str(req.headers['x-lookout-client'], 60); const title = str(req.headers['x-lookout-client-title'], 60);
    const prev = seen(); const now = new Date().toISOString();
    S.settings.agentSeen = { at: now, client: client || prev?.client || '', title: title || (client ? '' : prev?.title || '') };
    if (!prev || Date.parse(now) - Date.parse(prev.at) > 60e3 || prev.client !== S.settings.agentSeen.client) touch();
  }
  /**
   * Delete the rendered CV PDFs (and their page pictures) of finished roles, for profiles that switched on "Delete
   * tailored CVs after a role is finished" (src/cvfiles.mjs says what finished means). The saved CV and the record stay.
   */
  async function cleanupCv(now = Date.now()) {
    const dir = path.join(d.DATA_DIR, 'cv'); const files = await fs.readdir(dir).catch(() => []); if (!files.length) return { files: 0, bytes: 0 };
    const profiles = d.allProfiles().map(p => ({ id: p.id, deleteOn: p.profile?.cvDelete === true, tracking: p.open ? S.tracking : p.entry?.tracking || {} }));
    const work = Object.keys(S.agentWork).filter(k => S.agentWork[k]?.cv).map(k => ({ pid: k.slice(0, k.indexOf('|')), roleId: k.slice(k.indexOf('|') + 1) }));
    // a taken-down role nobody saved leaves Lookout's list at once; its remembered copy (store.closed) still says when it closed
    const roles = new Map([...(d.store.closed || new Map()), ...d.store.byId]);
    const plan = cleanupPlan({ profiles, work, roles, files, now });
    const r = await removeFiles(dir, plan.files);
    if (r.files) d.log(`cv files: removed ${r.files} rendered CV file(s) of ${plan.roles.length} finished role(s), ${Math.round(r.bytes / 1024)} KB freed`);
    return { ...r, roles: plan.roles };
  }
  /**
   * Work for roles Lookout no longer has (and no profile tracks) is dropped; packages and the record stay.
   * A saved CV of a role its employer took down stays while Lookout remembers that role (store.closed), so the
   * clean-up above can still tell whose rendered CV it is.
   */
  function prune(ids, tracked = () => false) {
    let n = 0;
    for (const k of Object.keys(S.agentWork)) { const id = k.slice(k.indexOf('|') + 1); if (!ids.has(id) && !tracked(id) && !S.approvals.some(x => x.jobId === id && x.status === 'waiting') && !(S.agentWork[k]?.cv && d.store?.closed?.has?.(id))) { delete S.agentWork[k]; n++; } }
    if (n) touch(); return n;
  }
  return { route, connected, noteSeen, packageFor, cvPdfFor, letterFile, letterPdfFor, writeInFor, langRefusal, applyRules, prune, cleanupCv, tools: Object.keys(T), APPLY_DEFAULTS };
}
