// Lookout's extension acting by itself: for an application the person asked for in Lookout (src/applysend.mjs), it fills
// the employer's form in the person's own browser and, in Apply for me, presses Submit. This is the core, written against
// a small `env` so the tests can drive it in a page; background.js is the thin wrapper that hands it the browser's APIs.
//
// When a tab finishes loading (and the person allowed it to act by itself), onPage(tabId):
//   1. asks Lookout which applications are in its hands (GET /api/ext/sending). Lookout not running: nothing happens.
//   2. compares the tab's site with those applications' sites. No match: nothing is read, and nothing about the page
//      leaves the browser. A match: the tab's address goes to Lookout (GET /api/ext/prepared) for the prepared package.
//   3. reads the page (autofill.js formAgent 'scan', every frame) and then:
//      a sign-in, a code or a check: says so to Lookout and on the page, waits for the person, and carries on by itself
//        once it is gone (never typing into a password or code box, never touching a check);
//      no form: presses the page's one "Apply" button once, else says it needs the person;
//      a form: fills My details, the prepared answers and the CV file, reads the form again, and stops for the person
//        when a required question is still open; otherwise, Ask me first: "filled", the person presses Submit;
//        Apply for me: checks with Lookout once more, presses the one Submit button (once per page), and watches up to
//        30 seconds for a confirmation, error messages or the next page of the form.
//      With the person's agent (src/formhands.mjs, since 1.7.0): after the rules' first pass Lookout is asked to start the
//        agent; when it does, the agent finishes the form through the commands below (handsLoop) and the steps above
//        only watch for a sign-in or check. When Lookout cannot start it, the steps above go on as before.
//   Every step is reported to Lookout (POST /api/ext/apply-state) with the record of what each page asked and what was
//   entered, in the record shape of records.js, and kept in this browser too, as Fill this form keeps it.
import { formAgent } from './autofill.js';
import { formHands } from './hands.js';
import { FORM_VOCAB as VOCAB, SENT_ELSEWHERE, isCvBox } from './vocab.js';
import { preparedAssign } from './fill-panel.js';
import { upsertApplication, fieldRecord, followProfile, cleanUrl, jobKey } from './records.js';

export const LIMITS = { formMs: 10 * 60e3, waitMs: 365 * 24 * 3600e3, outcomeMs: 30e3, listMs: 15e3, pages: 8, agentMs: 365 * 24 * 3600e3, pollS: 20, pressMs: 15e3 };
export const SAY = {
  signin: 'Sign in on this page, then Lookout carries on by itself.',
  code: 'Enter the code you were sent on this page, then Lookout carries on by itself.',
  check: 'Complete the check on this page, then Lookout carries on by itself.',
  working: 'Lookout is filling this application for you.',
  filled: 'Filled by Lookout. Check it and press Submit.',
  sent: 'Sent by Lookout. The application went through.',
  noform: 'Open the application form on this page. Lookout could not find it.',
  unsure: 'Lookout pressed Submit but could not tell whether it went through. Check the page.',
  agent: 'Your agent is filling this application for you.',
  agentFill: 'Your agent is filling this form. It stops before Submit: you press it.',
  agentFilled: 'Your agent filled this form. Check it and press Submit.',
  agentSent: 'Sent by your agent. The application went through.',
};
const GATE_SAY = {
  signin: 'A sign-in is on the page. Lookout never signs in: the person does, then the agent carries on (call form_wait).',
  code: 'The page asks for a one-time code. Lookout never types codes: the person enters it, then the agent carries on (call form_wait).',
  check: 'A bot check is on the page. Lookout never touches one: the person completes it, then the agent carries on (call form_wait).',
};
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
/** The site of a host: its last two labels (three for a country's second level such as co.uk); an address as it is. */
export const siteOf = h => { const x = String(h || '').toLowerCase().replace(/^www\./, ''); if (/^[\d.]+$|^\[/.test(x)) return x; const p = x.split('.'); if (p.length <= 2) return x; return (/^(co|com|ac|gov|org|net|edu)$/.test(p[p.length - 2]) && p[p.length - 1].length === 2 ? p.slice(-3) : p.slice(-2)).join('.'); };
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
/** The parts of an application's address that name its job: long numbers, ids, a gh_jid. */
const idsOf = u => { try { const x = new URL(u); return [...x.pathname.split('/'), ...[...x.searchParams].filter(([k]) => /jid|job|req|posting/i.test(k)).map(([, v]) => v)].filter(s => /\d{4,}/.test(s) || /^[0-9a-f-]{16,}$/i.test(s)); } catch { return []; } };

/** Which of Lookout's applications a page is, or null. Never a guess between two. */
export function matchApp(apps, url, bound = new Set(), now = Date.now()) {
  const host = hostOf(url); if (!host) return null;
  const same = (apps || []).filter(a => a.state !== 'sent' && siteOf(a.host) === siteOf(host));
  if (!same.length) return null;
  const k = jobKey(url);
  const byKey = same.filter(a => { const ak = jobKey(a.url); return ak && k && (k.startsWith(ak) || ak.startsWith(k)); });
  if (byKey.length === 1) return byKey[0];
  const byId = same.filter(a => idsOf(a.url).some(id => url.includes(id)));
  if (byId.length === 1) return byId[0];
  // the form Lookout opened a moment ago, on this very host, that no other tab is working on (a redirect on the way in)
  const fresh = same.filter(a => a.state === 'sending' && a.host === host && a.openedAt && now - Date.parse(a.openedAt) < 10 * 60e3 && !bound.has(a.id));
  return fresh.length === 1 ? fresh[0] : null;
}

/**
 * env: {
 *   lookout(path, { method, body }) -> JSON (throws; err.status 0 when Lookout is not running)
 *   lookoutBytes(path) -> base64 string
 *   exec(tabId, func, args, frameIds | null) -> [{ frameId, result }]   (chrome.scripting.executeScript)
 *   tabUrl(tabId) -> address
 *   runs: { get() -> { [tabId]: run }, set(runs) }                       (this browser session only)
 *   local: { get(defaults), set(obj) }                                    (chrome.storage.local: My details, records)
 *   now(), sleep(ms), limits?
 * }
 */
export function makeAutoApply(env) {
  const L = { ...LIMITS, ...(env.limits || {}) };
  const now = () => env.now ? env.now() : Date.now();
  const sleep = ms => (env.sleep ? env.sleep(ms) : new Promise(r => setTimeout(r, ms)));
  const busy = new Set(); const again = new Set();
  const cvCache = new Map(); // application id -> { b64, name }
  let listCache = { at: 0, apps: null };

  async function sending(fresh = false) {
    if (!fresh && listCache.apps && now() - listCache.at < L.listMs) return listCache.apps;
    try { const d = await env.lookout('/api/ext/sending?auto=1'); listCache = { at: now(), apps: d.apps || [], hands: d.hands || null }; if (d.hands) handsLoop(); return listCache.apps; }
    catch { listCache = { at: now(), apps: null, hands: null }; return null; } // Lookout is not running, or not paired: do nothing
  }
  const getRuns = async () => (await env.runs.get()) || {};
  async function putRun(tabId, run) { const all = await getRuns(); if (run) all[tabId] = run; else delete all[tabId]; await env.runs.set(all); }
  const run1 = async (tabId, func, args, frameIds = null) => { try { return (await env.exec(tabId, func, args, frameIds)) || []; } catch { return []; } };
  const scan = async tabId => (await run1(tabId, formAgent, ['scan', { vocab: VOCAB }])).map(r => r && r.result && !r.result.error ? { frameId: r.frameId ?? 0, ...r.result } : null).filter(Boolean);
  const hands = async (tabId, frameId, cmd, arg = {}) => (await run1(tabId, formHands, [cmd, arg], [frameId]))[0]?.result || null;
  const banner = (tabId, text, tone = '') => hands(tabId, 0, 'banner', { text, tone });

  /** Tell Lookout, with this page's record; keep the record here too. Returns Lookout's answer ({ stop } when it said no). */
  async function report(tabId, run, state, extra = {}, page = null) {
    const rec = page ? { url: page.url, system: page.system || '', pages: [{ url: page.url, fields: page.fields.map(fieldRecord) }] } : null;
    if (page) {
      try { const st = await env.local.get({ applications: [] }); const { apps } = upsertApplication(st.applications, page, { title: run.title, company: run.company, lookoutId: run.jobId }); await env.local.set({ applications: apps }); } catch { }
    }
    run.state = state; run.reason = extra.reason || ''; run.questions = extra.questions || []; run.at = now();
    try { return await env.lookout('/api/ext/apply-state', { method: 'POST', body: { id: run.id, state, ...extra, ...(rec ? { record: rec } : {}) } }); }
    catch (e) { return e.status === 404 || e.status === 409 ? { stop: true } : { error: true }; }
  }
  const pageOf = (url, pages) => { const top = pages.find(p => p.top) || pages[0] || {}; return { url, title: top.title, heading: top.heading, system: pages.find(p => p.system)?.system || '', fields: pages.flatMap(p => p.fields || []) }; };

  async function details() {
    // asked each time: a link or number changed in Lookout is the one the next form gets
    try { const h = await env.lookout('/api/ext/hello?auto=1'); if (h?.paired) return (await followProfile(env.local, h.profile, now())).values; } catch { }
    return (await env.local.get({ details: {} })).details || {};
  }
  async function fileFor(run, prepared, kind) {
    const f = prepared?.files?.[kind]; const id = `${run.id}|${kind}`; if (!f) return null;
    if (cvCache.has(id)) return cvCache.get(id);
    try { const b64 = await env.lookoutBytes(f.url); const v = b64 ? { b64, name: f.name || 'CV.pdf' } : null; if (v) cvCache.set(id, v); return v; } catch { return null; }
  }

  /** A tab finished loading, or it is time to look again. */
  async function onPage(tabId) {
    if (busy.has(tabId)) { again.add(tabId); return; }
    busy.add(tabId);
    try { let n = 0; do { again.delete(tabId); await step(tabId); } while (again.has(tabId) && ++n < 6); }
    catch (e) { /* a page that went away mid-step: the next load starts again */ void e; }
    finally { busy.delete(tabId); }
  }

  async function step(tabId) {
    const url = await env.tabUrl(tabId); if (!/^https?:\/\//.test(url || '')) return;
    let run = (await getRuns())[tabId] || null;
    const apps = await sending(!!run); if (!apps) return;
    // the person's own agent opened a role's form from a conversation (form_open): this tab on that site is its form
    const hv = listCache.hands;
    if (!run && hv && !hv.bound && hv.source === 'chat' && siteOf(hostOf(url)) === siteOf(hv.host)) { await bindTab(tabId, url, hv); return; }
    let app = null;
    if (run) {
      app = apps.find(a => a.id === run.id);
      // discarded, sent or put back to waiting in Lookout: stop at once
      if (!app) { await putRun(tabId, null); await banner(tabId, ''); await hands(tabId, 0, 'unwatch'); return; }
    } else {
      const bound = new Set(Object.values(await getRuns()).map(r => r.id));
      app = matchApp(apps, url, bound, now()); if (!app) return; // not one of Lookout's: nothing read, nothing sent
      if (app.state === 'filled') return; // filled and handed to the person: only a tab already working on it watches it
      run = { id: app.id, title: app.title, company: app.company, mode: app.mode, startedAt: now(), deadline: now() + L.formMs, waitingSince: 0, clicks: {}, applied: {}, pages: 0, state: 'new' };
      await putRun(tabId, run);
    }
    run.mode = app.mode;
    let prep = null; try { prep = (await env.lookout(`/api/ext/prepared?url=${encodeURIComponent(url)}&id=${encodeURIComponent(run.id)}`)).prepared; } catch { }
    if (!prep || prep.id !== run.id) { await putRun(tabId, null); return; }
    run.jobId = prep.jobId; run.title = prep.title; run.company = prep.company;
    // the person's agent is working on this form now (src/formhands.mjs): the extension only watches for a sign-in or check
    const agentOn = !!(listCache.hands && listCache.hands.apId === run.id && listCache.hands.tabId === tabId);

    // time limits: 10 minutes of work a form, and 30 minutes waiting for the person at a sign-in or check
    if (run.waitingSince && now() - run.waitingSince > L.waitMs) { await report(tabId, run, 'needs', { kind: 'timeout', reason: `Lookout waited ${Math.round(L.waitMs / 60e3)} minutes for you on this page and stopped. Open the form from Lookout and try again.` }); await banner(tabId, ''); await hands(tabId, 0, 'unwatch'); await putRun(tabId, null); return; }
    if (!run.waitingSince && !agentOn && now() > run.deadline) { await report(tabId, run, 'needs', { kind: 'timeout', reason: `Lookout worked on this form for ${Math.round(L.formMs / 60e3)} minutes and stopped. Check the page.` }); await banner(tabId, SAY.unsure, 'warn'); await putRun(tabId, null); return; }

    // a press is waiting for its answer (the page may have moved on)
    if (run.awaiting) return outcome(tabId, run, url);

    const pages = await scan(tabId); if (!pages.length) return;
    const gates = pages.flatMap(p => p.gates || []);
    if (gates.length) {
      const kind = gates.some(g => g.kind === 'check') ? 'check' : gates[0].kind === 'code' ? 'code' : 'signin';
      if (!run.waitingSince) run.waitingSince = now();
      if (run.state !== 'needs' || run.kind !== kind) { run.kind = kind; const r = await report(tabId, run, 'needs', { kind, reason: SAY[kind] }); if (r?.stop) { await putRun(tabId, null); return; } }
      await putRun(tabId, run); await banner(tabId, SAY[kind], 'warn'); await hands(tabId, 0, 'watch', { ms: Math.min(L.waitMs, 24 * 3600e3) });
      return;
    }
    if (run.waitingSince) { run.deadline += now() - run.waitingSince; run.waitingSince = 0; run.kind = ''; await hands(tabId, 0, 'unwatch'); if (run.agentUsed) { run.resumeGate = true; if (run.agent === 'done' || run.agent === 'off') run.agent = ''; } }
    if (agentOn) { if (run.state === 'needs') { await report(tabId, run, 'sending', { reason: SAY.agent }); } await putRun(tabId, run); await banner(tabId, SAY.agent); return; }
    const formPages = pages.filter(p => p.isForm);
    const cu = cleanUrl(url);

    if (!formPages.length) {
      // the person pressed Submit on a form Lookout filled for them, and the page now says it went through
      if (run.state === 'filled' || run.formSeen) {
        const o = await hands(tabId, 0, 'outcome', { before: run.lastBefore || null, sent: SENT_ELSEWHERE });
        if (o?.sent && (!run.lastBefore || o.url !== run.lastBefore.url || o.fields < 2)) { await report(tabId, run, 'sent', { by: 'person' }); await banner(tabId, 'Sent. The application went through.'); await putRun(tabId, null); return; }
        if (run.state === 'filled') return;
      }
      if (!run.applied[cu]) {
        run.applied[cu] = true; await putRun(tabId, run);
        const a = await hands(tabId, 0, 'applyLink');
        if (a?.clicked) { await banner(tabId, SAY.working); await sleep(2500); again.add(tabId); return; }
      }
      if (run.state !== 'needs' || run.kind !== 'noform') { run.kind = 'noform'; const r = await report(tabId, run, 'needs', { kind: 'noform', reason: SAY.noform }); if (r?.stop) { await putRun(tabId, null); return; } }
      await putRun(tabId, run); await banner(tabId, SAY.noform, 'warn');
      return;
    }

    // ---- a form: fill it (My details, the prepared answers, the CV)
    if (run.state === 'filled' && run.filledUrl === cu) return; // filled and handed to the person: Lookout keeps its hands off
    if (run.state !== 'sending') { const r = await report(tabId, run, 'sending'); if (r?.stop) { await putRun(tabId, null); await banner(tabId, ''); return; } }
    run.formSeen = true; await banner(tabId, SAY.working);
    const values = await details();
    for (const p of formPages.concat(pages.filter(x => !x.isForm && x.fields?.length))) {
      const assign = preparedAssign(p.fields, prep);
      await run1(tabId, formAgent, ['fill', { vocab: VOCAB, values, assign, role: { countries: prep.countries || [] } }], [p.frameId]);
    }
    let after = await scan(tabId);
    const boxes = after.flatMap(p => (p.fields || []).map(f => ({ ...f, frameId: p.frameId })));
    // the cover letter goes in its file box, unless the form already has it in a text box
    const typed = boxes.some(f => f.kind === 'coverLetter' && f.type !== 'file' && !f.empty);
    const files = boxes.filter(f => f.type === 'file' && f.empty && (f.kind === 'resume' || (f.kind === 'coverLetter' && !typed)));
    if (files.length) {
      for (const f of files) { const x = await fileFor(run, prep, f.kind === 'resume' ? 'cv' : 'coverLetter'); if (x) await hands(tabId, f.frameId, 'attach', { key: f.key, name: x.name, type: 'application/pdf', b64: x.b64 }); }
      // the reader is run again so the record shows the file, and formAgent's list of fields stays the page's own
      after = await scan(tabId);
    }
    const page = pageOf(url, after);
    const all = after.flatMap(p => p.fields || []);
    // ---- the person's agent does the rest (src/formhands.mjs): the rules above were the fast first pass; the agent reads
    // the form, answers what they could not, goes through every step and, in Apply for me, sends it. When Lookout cannot
    // start the agent (switched off, program missing, daily limit), the rules carry on below as before, and Lookout says why.
    if (run.agent !== 'off') {
      const why = run.carry ? 'person' : run.resumeGate ? 'gate' : 'first';
      const st = await startAgent(tabId, run, why, url);
      run.carry = false; run.resumeGate = false;
      if (st?.agent) {
        run.agent = 'on'; run.agentUsed = true; run.deadline = Math.max(run.deadline, now() + L.agentMs);
        if (st.session) listCache.hands = st.session;
        await report(tabId, run, 'sending', { reason: SAY.agent }, page);
        await putRun(tabId, run); await banner(tabId, SAY.agent); handsLoop(); return;
      }
      if (st?.done) { await putRun(tabId, run); return; } // the agent already finished this form: Lookout keeps its hands off
      run.agent = 'off';
    }
    // what still needs the person: a required question left open (a personal question, an agreement, a file, a
    // question with no prepared answer, a choice none of the saved answers matched)
    const open = all.filter(f => f.required && f.empty && f.cls !== 'never');
    const checkIn = after.some(p => p.inFormCheck) && !(await Promise.all(after.filter(p => p.inFormCheck).map(p => hands(tabId, p.frameId, 'checkDone')))).every(x => x?.done);
    if (open.length || checkIn) {
      const questions = open.map(f => f.label || f.kind).slice(0, 30);
      const reason = checkIn && !open.length ? 'Complete the check at the end of the form, then press Submit yourself, or Carry on in the Lookout extension.'
        : `${plural(open.length, 'required question')} on this form need${open.length === 1 ? 's' : ''} you: ${questions.slice(0, 8).join('; ')}${questions.length > 8 ? '; and more' : ''}${/[.?!:]$/.test(questions.slice(0, 8).join('; ')) && questions.length <= 8 ? '' : '.'}${checkIn ? ' The form also has a check to complete.' : ''}`;
      run.kind = checkIn && !open.length ? 'check' : 'questions';
      const r = await report(tabId, run, 'needs', { kind: run.kind, reason, questions }, page); if (r?.stop) { await putRun(tabId, null); return; }
      await putRun(tabId, run); await banner(tabId, reason, 'warn');
      return;
    }
    if (run.mode !== 'send') {
      run.lastBefore = { url, text: '', errors: [], sig: '', fields: all.length }; run.filledUrl = cu;
      const r = await report(tabId, run, 'filled', { reason: SAY.filled }, page); if (r?.stop) { await putRun(tabId, null); return; }
      await putRun(tabId, run); await banner(tabId, SAY.filled);
      return;
    }
    // ---- Apply for me: press Submit, once a page, after asking Lookout once more (paused or discarded: stop now)
    const fresh = (await sending(true) || []).find(a => a.id === run.id);
    if (!fresh || fresh.mode !== 'send') { if (fresh) { run.mode = fresh.mode; return step(tabId); } await putRun(tabId, null); await banner(tabId, ''); return; }
    const pk = `${cu}#${run.pages}`;
    if (run.clicks[pk] || run.pages >= L.pages) { const r = await report(tabId, run, 'needs', { kind: 'unsure', reason: SAY.unsure }, page); void r; await banner(tabId, SAY.unsure, 'warn'); await putRun(tabId, null); return; }
    const frame = (formPages[0] || after[0]).frameId;
    const sub = await hands(tabId, frame, 'submit', { system: (page.system || '').toLowerCase() });
    if (!sub?.clicked) {
      const reason = `Lookout filled the form but did not press Submit: ${sub?.why || 'no Submit button was found on this form'}. Check it and press Submit yourself.`;
      await report(tabId, run, 'needs', { kind: 'nosubmit', reason }, page); await banner(tabId, reason, 'warn'); await putRun(tabId, run); return;
    }
    run.clicks[pk] = now(); run.awaiting = { at: now(), kind: sub.kind, before: sub.before, frameId: frame, label: sub.label }; run.lastPage = page;
    await putRun(tabId, run);
    await report(tabId, run, 'sending', { reason: `Pressed ${sub.label || 'Submit'}.` }, page);
    return outcome(tabId, run, url);
  }

  /** After a press: up to 30 seconds for a confirmation, error messages, or the next page of the form. */
  async function outcome(tabId, run, url) {
    const aw = run.awaiting;
    while (now() - aw.at < L.outcomeMs) {
      await sleep(800);
      const res = (await run1(tabId, formHands, ['outcome', { before: aw.before, sent: SENT_ELSEWHERE }])).map(r => r?.result).filter(Boolean);
      if (!res.length) continue; // the page is loading
      if (res.some(o => o.sent)) {
        run.awaiting = null; await putRun(tabId, run);
        const r = await report(tabId, run, 'sent', { by: 'extension', reason: res.find(o => o.sent).said || '' }); void r;
        await banner(tabId, SAY.sent); await putRun(tabId, null); return;
      }
      const errors = [...new Set(res.flatMap(o => o.errors || []))];
      if (errors.length) {
        run.awaiting = null;
        const reason = `The form did not go through. It says: ${errors.slice(0, 5).join('; ')}`;
        await report(tabId, run, 'needs', { kind: 'error', reason, questions: errors }, run.lastPage); await banner(tabId, reason, 'warn'); await putRun(tabId, run); return;
      }
      // the next page of the same form (Next, or a form that asks more after Submit): fill that one too
      if (res.some(o => o.changed && o.fields >= 3)) {
        const pages = await scan(tabId);
        if (pages.some(p => p.isForm) || pages.some(p => p.gates?.length)) { run.awaiting = null; run.pages = (run.pages || 0) + 1; await putRun(tabId, run); again.add(tabId); return; }
      }
    }
    run.awaiting = null; await report(tabId, run, 'needs', { kind: 'unsure', reason: SAY.unsure }); await banner(tabId, SAY.unsure, 'warn'); await putRun(tabId, null);
    void url;
  }

  // ================================================================== the person's agent at work (src/formhands.mjs)
  // Lookout queues what the agent asks (read the form, set answers, attach the CV, press a button, wait); the extension
  // picks each command up (GET /api/ext/hands, a long poll of about 20 seconds), carries it out in the bound tab and posts
  // the result back (POST /api/ext/hands). One form at a time. The limits are held here too, not only in the agent's
  // prompt: nothing is set or pressed while a sign-in, code or check is up, and the in-page parts refuse password, code,
  // card, bank and ID boxes, agreements, bot checks, and Submit when the mode does not allow it.
  const hs = { loop: false };
  const savedDetails = async () => { try { return (await details()) || {}; } catch { return {}; } };
  async function startAgent(tabId, run, reason, url) {
    try { return await env.lookout('/api/ext/hands', { method: 'POST', body: { start: { id: run.id, tabId, reason, url, details: await savedDetails() } } }); }
    catch (e) { return { agent: false, why: e.status === 0 || e.status === 404 ? '' : e.message }; }
  }
  async function bindTab(tabId, url, hv) {
    try { const r = await env.lookout('/api/ext/hands', { method: 'POST', body: { bind: { session: hv.id, tabId, url, details: await savedDetails() } } }); if (r?.session) listCache.hands = r.session; }
    catch { return; }
    await banner(tabId, hv.mayPressSubmit ? SAY.agent : SAY.agentFill); handsLoop();
  }
  /** The panel's "Have my agent fill this": bind this tab and ask Lookout to start the agent for it. { agent, why, mode } */
  async function agentFill(tabId) {
    const url = await env.tabUrl(tabId).catch(() => ''); if (!/^https?:\/\//.test(url || '')) return { agent: false, why: 'Open the application form first.' };
    const pages = await scan(tabId); const top = pages.find(p => p.top) || pages[0] || {};
    if (pages.some(p => (p.gates || []).length)) return { agent: false, why: 'This page asks you to sign in or complete a check first. Do that, then press the button again.' };
    let r; try { r = await env.lookout('/api/ext/hands', { method: 'POST', body: { panel: { tabId, url, title: top.title || '', details: await savedDetails() } } }); }
    catch (e) { return { agent: false, why: e.status === 0 ? 'Lookout is not running.' : e.message }; }
    if (r?.agent) { if (r.session) listCache.hands = r.session; await banner(tabId, r.session?.mayPressSubmit ? SAY.agent : SAY.agentFill); handsLoop(); }
    return r || { agent: false, why: 'Lookout did not answer.' };
  }

  /** The tab's form as the agent reads it: every frame, ids made unique with the frame's number ("0.f3"). */
  async function readTab(tabId) {
    const res = await run1(tabId, formAgent, ['read', { vocab: VOCAB }]);
    const frames = res.map(r => r && r.result && !r.result.error && Array.isArray(r.result.fields) ? { frameId: r.frameId ?? 0, ...r.result } : null).filter(Boolean);
    if (!frames.length) return null;
    const top = frames.find(p => p.top) || frames[0];
    const kinds = [...new Set(frames.flatMap(p => (p.gates || []).map(g => g.kind)))];
    const out = { url: top.url, title: top.title, heading: top.heading, system: frames.find(p => p.system)?.system || '',
      gates: kinds, fields: frames.flatMap(p => p.fields.map(f => ({ ...f, id: `${p.frameId}.${f.id}` }))), buttons: frames.flatMap(p => p.buttons.map(b => ({ ...b, id: `${p.frameId}.${b.id}` }))) };
    if (frames.some(p => p.inFormCheck)) { out.inFormCheck = true; out.checkDone = frames.some(p => p.checkDone); }
    const attached = frames.flatMap(p => p.attached || []); if (attached.length) out.attached = attached; // files the form has already taken
    const unreachable = [...new Set(frames.flatMap(p => (p.frames || []).map(f => f.host)).filter(Boolean))]; if (unreachable.length) out.unreachable = unreachable;
    const capped = frames.map(p => p.capped).filter(Boolean); if (capped.length) out.capped = capped.join(' ');
    return out;
  }
  const idParts = id => { const m = /^(\d+)\.([fb]\d+)$/.exec(String(id || '')); return m ? [Number(m[1]), m[2]] : [null, null]; };
  const stillOpen = pg => pg.fields.filter(f => f.required && !f.locked && f.control !== 'file' && !(f.value ?? '').trim() && !f.answered).map(f => ({ id: f.id, label: f.label }));

  /** The page line says whose turn it is: what the person does now while a sign-in, code or check is up, then the agent again. */
  async function gateLine(tabId, pg, s) {
    const k = pg.gates.includes('check') ? 'check' : pg.gates[0] || ''; const was = hs.gate || ''; hs.gate = k;
    if (k !== was) await banner(tabId, k ? SAY[k] : s.mayPressSubmit ? SAY.agent : SAY.agentFill, k ? 'warn' : '');
  }
  /** Carry out one command from the agent in the session's tab. Returns what goes back to the agent. */
  async function command(c, s) {
    const tabId = s?.tabId; if (tabId === null || tabId === undefined) return { error: 'No browser tab is bound to this form yet.' };
    const url = await env.tabUrl(tabId).catch(() => null); if (!url) return { error: 'The form\'s tab was closed.', gone: true };
    const a = c.arg || {};
    if (c.cmd === 'read') { const pg = await readTab(tabId); if (pg) await gateLine(tabId, pg, s); return pg ? { page: pg } : { error: 'The page could not be read: it may still be loading. Call form_wait, then read it again.' }; }
    if (c.cmd === 'wait') {
      const until = now() + Math.max(1000, Math.min(Number(a.ms) || 20000, 120e3)); let prev = '', stable = 0, pg = null;
      while (now() < until) {
        await sleep(1000); pg = await readTab(tabId); if (!pg) { stable = 0; continue; } await gateLine(tabId, pg, s);
        const sig = `${pg.url}|${pg.fields.map(f => f.id).join(',')}|${pg.gates.join(',')}`;
        if (a.gate) { stable = pg.gates.length ? 0 : stable + 1; } else { stable = sig === prev ? stable + 1 : 0; }
        prev = sig; if (stable >= 2) break;
      }
      return pg ? { page: pg, settled: stable >= 2 } : { error: 'The page did not finish loading.' };
    }
    if (c.cmd === 'banner') { await banner(tabId, String(a.text || '').slice(0, 300), a.tone || ''); return { ok: true }; }
    if (c.cmd === 'finish') return finished(tabId, a);
    // everything below changes the page: never while a sign-in, a code or a check is up
    const pg = await readTab(tabId); if (!pg) return { error: 'The page could not be read: it may still be loading. Call form_wait, then try again.' };
    if (pg.gates.length) { const k = pg.gates.includes('check') ? 'check' : pg.gates[0]; return { refused: true, gate: k, why: GATE_SAY[k] || GATE_SAY.check }; }
    if (c.cmd === 'fill') {
      const items = (Array.isArray(a.items) ? a.items : []).slice(0, 80); const byFrame = new Map(); const results = [];
      for (const it of items) { const [fid, lid] = idParts(it?.id); if (fid === null) { results.push({ id: String(it?.id), ok: false, why: 'Not an id from form_read (they look like "0.f12").' }); continue; } if (!byFrame.has(fid)) byFrame.set(fid, []); byFrame.get(fid).push({ id: lid, value: it.value }); }
      for (const [fid, list] of byFrame) {
        const r = (await run1(tabId, formAgent, ['set', { vocab: VOCAB, items: list }], [fid]))[0]?.result;
        if (!r) { results.push(...list.map(x => ({ id: `${fid}.${x.id}`, ok: false, why: 'That part of the page could not be reached.' }))); continue; }
        if (r.refused) return { refused: true, gate: r.refused, why: GATE_SAY[r.refused] || GATE_SAY.check };
        results.push(...(r.results || []).map(x => ({ ...x, id: `${fid}.${x.id}` })));
      }
      const after = await readTab(tabId);
      return { results, filled: results.filter(x => x.ok).length, failed: results.filter(x => !x.ok).length, requiredStillEmpty: after ? stillOpen(after) : undefined, errorsOnPage: after ? after.fields.filter(f => f.error).map(f => ({ id: f.id, label: f.label, error: f.error })) : undefined };
    }
    if (c.cmd === 'attach' && a.file === 'cover_letter') {
      const box = f => f.control === 'file' && f.looksLike === 'coverLetter'; const target = a.id ? pg.fields.find(f => f.id === a.id) : pg.fields.find(f => box(f) && !(f.value || '').trim()) || pg.fields.find(box);
      if (!target || target.control !== 'file') return { ok: false, why: a.id ? 'That is not a file box. Read the form again.' : 'No cover letter file box was found on this page.' };
      let b64 = null; try { b64 = s.letterUrl ? await env.lookoutBytes(s.letterUrl) : null; } catch { b64 = null; }
      if (!b64) return { ok: false, why: 'Lookout has no cover letter file for this form. Leave the file box for the person.' };
      const [fid, lid] = idParts(target.id); const r = await hands(tabId, fid, 'attach', { id: lid, name: s.letterName || 'Cover-Letter.pdf', type: 'application/pdf', b64, replace: !!a.replace });
      return r?.ok ? { ok: true, id: target.id, file: r.name, already: !!r.already } : { ok: false, why: `The file box did not take the file${r?.why ? ` (${r.why})` : ''}.` };
    }
    if (c.cmd === 'attach') {
      let target = a.id ? pg.fields.find(f => f.id === a.id) : pg.fields.find(f => f.control === 'file' && f.looksLike === 'resume' && !(f.value || '').trim()) || pg.fields.find(f => f.control === 'file' && isCvBox(f.label));
      // the page has the CV already and took its file box away (Greenhouse shows the file's name in its place)
      const there = !a.id && !target && (pg.attached || []).find(x => isCvBox(x.box)); if (there) return { ok: true, already: true, file: there.file };
      if (!target || target.control !== 'file') return { ok: false, why: a.id ? 'That is not a file box. Read the form again.' : 'No CV or résumé file box was found on this page.' };
      if (!s.cvUrl) return { ok: false, why: 'Lookout has no CV file for this form. Leave the file box for the person.' };
      let b64 = null; try { b64 = await env.lookoutBytes(s.cvUrl); } catch { b64 = null; }
      if (!b64) return { ok: false, why: 'Lookout could not give the CV file (none was made for this role, or it could not be read). Leave the file box for the person.' };
      const [fid, lid] = idParts(target.id);
      const r = await hands(tabId, fid, 'attach', { id: lid, name: s.cvName || 'CV.pdf', type: s.cvType || 'application/pdf', b64, replace: !!a.replace });
      return r?.ok ? { ok: true, id: target.id, file: r.name, already: !!r.already } : { ok: false, why: `The file box did not take the file${r?.why ? ` (${r.why})` : ''}.` };
    }
    if (c.cmd === 'press') {
      const [fid, lid] = idParts(a.id); if (fid === null) return { pressed: false, why: 'Not a button id from form_read (they look like "0.b4").' };
      const b = pg.buttons.find(x => x.id === a.id); if (!b) return { pressed: false, why: 'That button is not on the page now. Read the form again.' };
      const may = !!(a.allowSubmit && s.mayPressSubmit);
      if (b.kind === 'submit' && may && pg.inFormCheck && !pg.checkDone) return { pressed: false, kind: 'submit', why: 'The form has a bot check that is not completed. Lookout never touches it: finish with result "needs" so the person completes it and presses Submit.' };
      const r = await hands(tabId, fid, 'pressId', { id: lid, allowSubmit: may, whyNot: a.whyNot || '' });
      if (!r?.pressed) return { pressed: false, kind: r?.kind || b.kind, why: r?.why || 'The button could not be pressed.' };
      // what the page said afterwards: a confirmation, error messages, or the next step
      const t0 = now(); let o = null;
      while (now() - t0 < L.pressMs) {
        await sleep(800);
        const res = (await run1(tabId, formHands, ['outcome', { before: r.before, sent: SENT_ELSEWHERE }])).map(x => x?.result).filter(Boolean); if (!res.length) continue;
        o = { sent: res.some(x => x.sent), said: res.find(x => x.sent)?.said || '', errors: [...new Set(res.flatMap(x => x.errors || []))].slice(0, 10), changed: res.some(x => x.changed), url: res[0].url };
        // a new step that loaded: its empty required boxes are not errors of the press (read the new step instead)
        if (r.kind !== 'submit' && o.url !== r.before?.url) o.errors = [];
        if (o.sent || o.errors.length || (o.changed && r.kind !== 'submit')) break;
      }
      return { pressed: true, kind: r.kind, label: r.label, after: o || { note: 'The page did not answer yet: call form_wait, then read it.' } };
    }
    return { error: `Unknown command ${String(c.cmd).slice(0, 30)}.` };
  }
  /** Lookout tells the extension the agent finished: the page line, and this tab's own run, say so. */
  async function finished(tabId, a) {
    const runs = await getRuns(); const run = runs[tabId] || null; const url = await env.tabUrl(tabId).catch(() => '');
    // Lookout could not start the agent after all: the rules carry on as they did before 1.7.0
    if (a.state === 'fallback') { if (run) { run.agent = 'off'; await putRun(tabId, run); setTimeout(() => { onPage(tabId); }, 50); } else await banner(tabId, ''); return { ok: true }; }
    const text = a.state === 'sent' ? SAY.agentSent : a.state === 'filled' ? SAY.agentFilled : String(a.reason || 'Your agent stopped here for you.').slice(0, 300);
    await banner(tabId, text, a.state === 'needs' ? 'warn' : '');
    if (run) {
      run.agent = 'done'; run.state = a.state; run.reason = a.reason || ''; run.questions = a.questions || [];
      if (a.state === 'filled') { const pg = await readTab(tabId); run.filledUrl = cleanUrl(url); run.lastBefore = { url, text: '', errors: [], sig: '', fields: pg ? pg.fields.length : 0 }; run.formSeen = true; }
      if (a.state === 'needs') run.kind = a.kind || 'questions';
      await putRun(tabId, a.state === 'sent' ? null : run);
      // the agent stopped at the person's part (a code, a sign-in, a check): look again until it is done, then carry on
      if (a.state === 'needs' && ['signin', 'code', 'check'].includes(a.kind)) setTimeout(() => { onPage(tabId); }, 50);
    }
    return { ok: true };
  }
  /** The long poll: while Lookout has a form for the agent, pick up its commands, carry them out, post the results. */
  async function handsLoop() {
    if (hs.loop) return; hs.loop = true;
    try {
      let misses = 0;
      while (misses < 3) {
        let r; try { r = await env.lookout(`/api/ext/hands?wait=${L.pollS}`, { timeoutMs: (L.pollS + 10) * 1000 }); }
        catch (e) { if (e.status === 0 || e.status === 401 || e.status === 403 || e.status === 404) break; misses++; await sleep(1500); continue; }
        misses = 0; listCache.hands = r?.session || null;
        env.onHands?.(!!r?.session);
        if (!r?.session) break;
        if (r.command) {
          let out; try { out = await command(r.command, r.session); } catch (e) { out = { error: `The extension could not do it (${String(e?.message || e).slice(0, 160)}).` }; }
          try { await env.lookout('/api/ext/hands', { method: 'POST', body: { result: { id: r.command.id, out } } }); } catch { }
        }
        env.keepAlive?.();
      }
    } finally { hs.loop = false; }
  }

  /** The popup's Stop: the extension lets go of this tab, and Lookout shows the application as needing the person. */
  async function stop(tabId) {
    try { await env.lookout('/api/ext/hands', { method: 'POST', body: { stop: { tabId } } }); } catch { } // the agent stops too
    const run = (await getRuns())[tabId]; if (!run) { await banner(tabId, ''); return true; }
    await report(tabId, run, 'needs', { kind: 'stopped', reason: 'You stopped Lookout on this page.' });
    await putRun(tabId, null); await banner(tabId, ''); await hands(tabId, 0, 'unwatch'); return true;
  }
  /** The popup's Carry on: look at the page again now, as if it had just loaded. */
  async function carryOn(tabId) {
    // with the agent: Carry on starts it again (or lets the one at work go on), as Try again in Approvals does
    const run = (await getRuns())[tabId]; if (run) { run.waitingSince = 0; run.awaiting = null; run.kind = ''; run.state = 'needs'; run.deadline = Math.max(run.deadline, now() + L.formMs / 2); if (run.agent !== 'on' || listCache.hands?.apId !== run.id) { run.agent = ''; run.carry = true; } await putRun(tabId, run); }
    listCache.at = 0; await onPage(tabId); return true;
  }
  const runOf = async tabId => (await getRuns())[tabId] || null;
  const forget = async tabId => { await putRun(tabId, null); const h = listCache.hands; if (h && h.tabId === tabId) { try { await env.lookout('/api/ext/hands', { method: 'POST', body: { stop: { tabId, gone: true } } }); } catch { } } };
  return { onPage, stop, carryOn, runOf, forget, sending, agentFill, handsLoop, command, readTab };
}
