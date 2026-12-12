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
//   Every step is reported to Lookout (POST /api/ext/apply-state) with the record of what each page asked and what was
//   entered, in the record shape of records.js, and kept in this browser too, as Fill this form keeps it.
import { formAgent } from './autofill.js';
import { formHands } from './hands.js';
import { KINDS } from './vocab.js';
import { preparedAssign } from './fill-panel.js';
import { upsertApplication, fieldRecord, withProfile, cleanUrl, jobKey } from './records.js';

const VOCAB = { kinds: KINDS };
export const LIMITS = { formMs: 10 * 60e3, waitMs: 30 * 60e3, outcomeMs: 30e3, listMs: 15e3, pages: 8 };
export const SAY = {
  signin: 'Sign in on this page, then Lookout carries on by itself.',
  code: 'Enter the code you were sent on this page, then Lookout carries on by itself.',
  check: 'Complete the check on this page, then Lookout carries on by itself.',
  working: 'Lookout is filling this application for you.',
  filled: 'Filled by Lookout. Check it and press Submit.',
  sent: 'Sent by Lookout. The application went through.',
  noform: 'Open the application form on this page. Lookout could not find it.',
  unsure: 'Lookout pressed Submit but could not tell whether it went through. Check the page.',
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
    try { const d = await env.lookout('/api/ext/sending?auto=1'); listCache = { at: now(), apps: d.apps || [] }; return listCache.apps; }
    catch { listCache = { at: now(), apps: null }; return null; } // Lookout is not running, or not paired: do nothing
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
    const st = await env.local.get({ details: {} }); let values = st.details || {};
    if (!Object.keys(values).length || !values.email) {
      try { const h = await env.lookout('/api/ext/hello?auto=1'); if (h?.paired) { const w = withProfile(values, h.profile); if (w.added.length) { values = w.values; await env.local.set({ details: values, detailsAt: now() }); } } } catch { }
    }
    return values;
  }
  async function cvFor(run, prepared) {
    const f = prepared?.files?.cv; if (!f) return null;
    if (cvCache.has(run.id)) return cvCache.get(run.id);
    try { const b64 = await env.lookoutBytes(f.url); const v = b64 ? { b64, name: f.name || 'CV.pdf' } : null; if (v) cvCache.set(run.id, v); return v; } catch { return null; }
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

    // time limits: 10 minutes of work a form, and 30 minutes waiting for the person at a sign-in or check
    if (run.waitingSince && now() - run.waitingSince > L.waitMs) { await report(tabId, run, 'needs', { kind: 'timeout', reason: `Lookout waited ${Math.round(L.waitMs / 60e3)} minutes for you on this page and stopped. Open the form from Lookout and try again.` }); await banner(tabId, ''); await hands(tabId, 0, 'unwatch'); await putRun(tabId, null); return; }
    if (!run.waitingSince && now() > run.deadline) { await report(tabId, run, 'needs', { kind: 'timeout', reason: `Lookout worked on this form for ${Math.round(L.formMs / 60e3)} minutes and stopped. Check the page.` }); await banner(tabId, SAY.unsure, 'warn'); await putRun(tabId, null); return; }

    // a press is waiting for its answer (the page may have moved on)
    if (run.awaiting) return outcome(tabId, run, url);

    const pages = await scan(tabId); if (!pages.length) return;
    const gates = pages.flatMap(p => p.gates || []);
    if (gates.length) {
      const kind = gates.some(g => g.kind === 'check') ? 'check' : gates[0].kind === 'code' ? 'code' : 'signin';
      if (!run.waitingSince) run.waitingSince = now();
      if (run.state !== 'needs' || run.kind !== kind) { run.kind = kind; const r = await report(tabId, run, 'needs', { kind, reason: SAY[kind] }); if (r?.stop) { await putRun(tabId, null); return; } }
      await putRun(tabId, run); await banner(tabId, SAY[kind], 'warn'); await hands(tabId, 0, 'watch', { ms: L.waitMs });
      return;
    }
    if (run.waitingSince) { run.deadline += now() - run.waitingSince; run.waitingSince = 0; run.kind = ''; await hands(tabId, 0, 'unwatch'); }
    const formPages = pages.filter(p => p.isForm);
    const cu = cleanUrl(url);

    if (!formPages.length) {
      // the person pressed Submit on a form Lookout filled for them, and the page now says it went through
      if (run.state === 'filled' || run.formSeen) {
        const o = await hands(tabId, 0, 'outcome', { before: run.lastBefore || null });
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
      await run1(tabId, formAgent, ['fill', { vocab: VOCAB, values, assign }], [p.frameId]);
    }
    let after = await scan(tabId);
    const files = after.flatMap(p => (p.fields || []).filter(f => f.type === 'file' && f.kind === 'resume' && f.empty).map(f => ({ ...f, frameId: p.frameId })));
    if (files.length) {
      const cv = await cvFor(run, prep);
      if (cv) for (const f of files) await hands(tabId, f.frameId, 'attach', { key: f.key, name: cv.name, type: 'application/pdf', b64: cv.b64 });
      // the reader is run again so the record shows the file, and formAgent's list of fields stays the page's own
      after = await scan(tabId);
    }
    const page = pageOf(url, after);
    const all = after.flatMap(p => p.fields || []);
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
      const res = (await run1(tabId, formHands, ['outcome', { before: aw.before }])).map(r => r?.result).filter(Boolean);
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

  /** The popup's Stop: the extension lets go of this tab, and Lookout shows the application as needing the person. */
  async function stop(tabId) {
    const run = (await getRuns())[tabId]; if (!run) return false;
    await report(tabId, run, 'needs', { kind: 'stopped', reason: 'You stopped Lookout on this page.' });
    await putRun(tabId, null); await banner(tabId, ''); await hands(tabId, 0, 'unwatch'); return true;
  }
  /** The popup's Carry on: look at the page again now, as if it had just loaded. */
  async function carryOn(tabId) {
    const run = (await getRuns())[tabId]; if (run) { run.waitingSince = 0; run.awaiting = null; run.kind = ''; run.state = 'needs'; run.deadline = Math.max(run.deadline, now() + L.formMs / 2); await putRun(tabId, run); }
    listCache.at = 0; await onPage(tabId); return true;
  }
  const runOf = async tabId => (await getRuns())[tabId] || null;
  const forget = async tabId => { await putRun(tabId, null); };
  return { onPage, stop, carryOn, runOf, forget, sending };
}
