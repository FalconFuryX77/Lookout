// An application's life after it is prepared: Lookout's browser extension fills the employer's form in the person's own
// browser, and in Apply for me sends it (extension/autoapply.js). The state of each package in Approvals (S.approvals):
//
//   waiting    Ask me first, or outside Apply for me's limits: it waits for the person's Approve
//   sending    queued for the browser; Lookout opens its form (one at a time) and the extension works on it
//   needs      the extension stopped for the person, with a plain reason (sign in, a check, questions it cannot answer,
//              no form, no submit button, the form reported an error, the form did not load)
//   filled     Ask me first after Approve: everything filled, the person presses Submit
//   sent       sent, with when and by whom (the Lookout extension, for you; or the person)
//   discarded  the person said no
// ('approved' is the state packages approved before 2026-12-13 keep: the person's agent may still send those.)
//
// sendMode on a package: 'send' (Apply for me: the extension presses Submit) or 'fill' (it fills and stops).
// Lookout opens a form in the person's default browser when its package enters sending, one form at a time: the next
// opens when the one before is sent, filled or needs the person, or when the browser extension has not reported on it
// for OPEN_LIMIT_MS ("the form did not finish loading").
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { APPLY_DEFAULTS } from './agent.mjs';
import { fieldRecord, cleanUrl, jobKey, looksSecret } from '../extension/records.js';
import { KINDS, secretElsewhere } from '../extension/vocab.js';

export const OPEN_LIMIT_MS = 3 * 60e3;
const QUIET_LIMIT_MS = 12 * 60e3;
export const ACTIVE = ['sending', 'needs', 'filled'];
/** The parts of a form that are always the person's, and what they are told (the extension's page line says the same). */
export const PERSON_PART = {
  signin: 'Sign in on this page, then Lookout carries on by itself.',
  code: 'Enter the code you were sent on this page, then Lookout carries on by itself.',
  check: 'Complete the check on this page, then Lookout carries on by itself.',
};
export const EXT_BY = 'the Lookout extension, for you';
const KIND_KEYS = new Set(KINDS.map(k => k.key));
const SENSITIVE_LABEL = /pass ?word|passcode|one[- ]?time|\botp\b|verification code|security code|social security|\bssn\b|national (id|insurance)|passport|aadhaar|\bpan\b|card number|\bcvv\b|\bcvc\b|\biban\b|routing|account number|sort code|date of birth|birth ?date|\bgender\b|ethnic|\brace\b|disabilit|veteran|religio|sexual orientation|pronoun/i;
const NEEDS_KINDS = ['signin', 'code', 'check', 'questions', 'noform', 'nosubmit', 'error', 'unsure', 'load', 'timeout', 'stopped', 'other'];
const str = (v, n) => String(v ?? '').replace(/\r/g, '').trim().slice(0, n);
const iso = () => new Date().toISOString();
const today = () => new Date().toISOString().slice(0, 10);

/** Open an address in the person's default browser (never a shell: the address is one argument). */
export function systemOpener(url) {
  if (!/^https?:\/\/[^\s"]+$/i.test(String(url || ''))) return false;
  const [cmd, args] = process.platform === 'win32' ? ['rundll32.exe', ['url.dll,FileProtocolHandler', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try { const c = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true }); c.on('error', () => { }); c.unref(); return true; } catch { return false; }
}

/**
 * d: { S, store, log, broadcast, openProfile, applyRules(op, roleId), open(url) -> bool, offline, tell(ap) }
 * tell: the person's phone, when an application starts needing them (once for each thing it needs).
 */
export function applySender(d) {
  const { S } = d; const openLimit = d.openLimitMs || OPEN_LIMIT_MS;
  const ownOf = op => ({ ...APPLY_DEFAULTS, ...Object.fromEntries(Object.keys(APPLY_DEFAULTS).filter(k => op.own?.[k] !== undefined).map(k => [k, op.own[k]])) });
  const touch = () => { d.store.touch(); d.broadcast('approvals', {}); };
  const mine = op => S.approvals.filter(x => x.pid === op.id);
  // told once for each thing it stops at (a code, a sign-in, a question, a form that did not load), and again if it comes
  // back after the form had gone on (a refused code)
  const tellNeeds = ap => { const k = `${ap.sendingAt || ''}|${ap.hold?.kind || ''}`; if (ap.toldFor === k) return; ap.toldFor = k; try { d.tell?.(ap); } catch (e) { d.log('apply: the phone alert failed', e.message); } };
  /** Applications sent today without the person pressing Submit: by their agent, or by the extension in Apply for me. */
  const sentToday = op => S.applications.filter(a => a.pid === op.id && a.submitted && (a.submittedBy === 'agent' || a.submittedBy === 'extension') && String(a.submittedAt || '').slice(0, 10) === today()).length;
  const inFlight = op => mine(op).filter(x => x.sendMode === 'send' && (x.status === 'sending' || x.status === 'needs')).length;
  const approvedSoFar = op => mine(op).filter(x => x.status !== 'discarded' && x.status !== 'waiting' && (x.approvedAt || x.status === 'sent' || x.status === 'approved')).length;
  /** May Apply for me send one more now? { ok, why } (why is a plain sentence for the package's reason). */
  function autoOk(op) {
    const o = ownOf(op);
    if (o.applyMode !== 'auto') return { ok: false, why: 'Ask me first is on.' };
    if (o.applyPaused) return { ok: false, why: 'Apply for me is paused.' };
    const n = approvedSoFar(op);
    if (n < o.applyFirstN) return { ok: false, why: `The first ${o.applyFirstN} applications always come to you (${n} so far).` };
    if (sentToday(op) + inFlight(op) >= o.applyDaily) return { ok: false, why: `Today's limit of ${o.applyDaily} application${o.applyDaily === 1 ? '' : 's'} sent for you is reached.` };
    return { ok: true, why: '' };
  }
  function start(ap, mode) {
    ap.status = 'sending'; ap.sendMode = mode; ap.sendingAt = iso();
    delete ap.hold; delete ap.openedAt; delete ap.lastReportAt; delete ap.filledAt;
  }
  /**
   * A package was just prepared (src/agent.mjs prepare_application). personAsked: the person pressed Apply for me /
   * Prepare this application in the role window. Returns the package's state afterwards.
   */
  function prepared(op, ap, { personAsked = false } = {}) {
    if (ap.status !== 'waiting') return ap.status;
    const a = autoOk(op);
    if (personAsked) {
      if (a.ok) { start(ap, 'send'); ap.askedBy = 'person'; d.log(`apply: ${ap.title} at ${ap.company} goes to your browser to be sent (you asked for it)`); }
      else if (ownOf(op).applyMode === 'auto') ap.reason = a.why;
    } else if (a.ok) {
      // the agent's own initiative: only a role Lookout's rules let Apply for me send (a fit, or a rule of the person's)
      const r = d.applyRules(op, ap.jobId);
      if (r.forRole?.mayApplyNow) { start(ap, 'send'); ap.askedBy = 'agent'; d.log(`apply: ${ap.title} at ${ap.company} goes to your browser to be sent (Apply for me, it fits)`); }
    }
    touch(); pump(); return ap.status;
  }
  /** The person's Approve: in Apply for me (not paused) the extension sends it; in Ask me first it fills and stops. */
  function approve(op, ap) {
    const o = ownOf(op);
    ap.approvedAt = iso(); start(ap, o.applyMode === 'auto' && !o.applyPaused ? 'send' : 'fill');
    touch(); pump(); return ap;
  }
  // Try again: back in the queue as it was (a paused Apply for me or Ask me first is sorted out by pump)
  function retry(op, ap) { if (!ACTIVE.includes(ap.status)) return ap; start(ap, ap.sendMode === 'send' ? 'send' : 'fill'); touch(); pump(); return ap; }
  /**
   * Open the form (Approvals, for a package whose form nobody has read yet): no approval. The form opens in the person's
   * browser; the extension and their agent (src/formhands.mjs) read and fill the real form after any sign-in, and stop
   * before Submit: the person checks the filled form there and presses Submit themselves.
   */
  function openForm(op, ap) { if (ap.status !== 'waiting') return ap; start(ap, 'fill'); ap.openedBy = 'person'; touch(); pump(); return ap; }
  function discard(ap) { ap.status = 'discarded'; ap.discardedAt = iso(); delete ap.openedAt; touch(); pump(); return ap; }

  // ---- the queue: at most one form open at a time
  let pumping = false;
  function pump(now = Date.now()) {
    if (pumping) return; pumping = true;
    try {
      const op = d.openProfile(); if (!op) return;
      const o = ownOf(op); let changed = false;
      for (const ap of mine(op)) {
        // Apply for me switched to Ask me first, or paused: nothing more is sent; it waits for the person
        if (ap.sendMode === 'send' && (ap.status === 'sending' || ap.status === 'needs') && (o.applyMode !== 'auto' || o.applyPaused)) {
          ap.status = 'waiting'; ap.reason = o.applyMode !== 'auto' ? 'Ask me first is on.' : 'Apply for me is paused.'; delete ap.approvedAt; delete ap.openedAt; delete ap.hold; changed = true;
        }
        // opened, and the browser extension has not said a word about it since
        if (ap.status === 'sending' && ap.openedAt && !(ap.lastReportAt && ap.lastReportAt >= ap.openedAt) && now - Date.parse(ap.openedAt) > openLimit) {
          ap.status = 'needs'; ap.hold = { kind: 'load', reason: S.settings.extAuto?.on ? 'The form did not finish loading, or the browser extension did not see it. Open the form and check it.' : 'The form did not finish loading, or the browser extension did not see it: it may not be allowed to act by itself (Lookout, Settings, Browser extension). Open the form and fill it yourself, or allow it and try again.', questions: [], at: iso() };
          changed = true; tellNeeds(ap); d.log(`apply: ${ap.title} at ${ap.company}: the browser extension did not report on the form within ${Math.round(openLimit / 1000)} seconds`);
        }
        // the extension started on it and then went quiet (its own limit is 10 minutes a form)
        if (ap.status === 'sending' && ap.lastReportAt && ap.openedAt && ap.lastReportAt >= ap.openedAt && now - Date.parse(ap.lastReportAt) > QUIET_LIMIT_MS) {
          ap.status = 'needs'; ap.hold = { kind: 'timeout', reason: `The browser extension stopped reporting on this form ${Math.round(QUIET_LIMIT_MS / 60e3)} minutes ago. Open the form and check it.`, questions: [], at: iso() }; changed = true; tellNeeds(ap);
        }
      }
      const open = mine(op).filter(x => x.status === 'sending');
      if (!open.some(x => x.openedAt)) {
        const next = open.sort((a, b) => String(a.sendingAt).localeCompare(String(b.sendingAt)))[0];
        if (next) {
          next.openedAt = iso(); changed = true;
          let host = ''; try { host = new URL(next.applyUrl).hostname; } catch { }
          const ok = d.open(next.applyUrl);
          d.log(`apply: ${d.offline ? 'test mode, not opening' : ok ? 'opened' : 'could not open'} the form for ${next.title} at ${next.company} in your browser (${host})`);
        }
      }
      if (changed) touch();
    } finally { pumping = false; }
  }
  const timer = setInterval(() => { try { pump(); } catch (e) { d.log('apply: the queue failed', e.message); } }, 3000); timer.unref?.();

  /** What the extension acts on: the open profile's applications in sending, needs you or filled. Hosts only matter to it. */
  function list(op) {
    pump();
    return mine(op).filter(x => ACTIVE.includes(x.status)).map(x => { let host = ''; try { host = new URL(x.applyUrl).hostname.replace(/^www\./, ''); } catch { } return { id: x.id, title: x.title, company: x.company, url: x.applyUrl, host, mode: x.sendMode === 'send' ? 'send' : 'fill only', state: x.status, openedAt: x.openedAt || null }; });
  }

  // ---- what the extension reports
  /** The pages of a form as the record keeps them (the extension's shape), with every sensitive value dropped again here. */
  function cleanPages(pages) {
    return (Array.isArray(pages) ? pages : []).slice(0, 20).map(pg => ({
      url: cleanUrl(str(pg?.url, 1200)), at: Date.now(), firstAt: Date.now(),
      fields: (Array.isArray(pg?.fields) ? pg.fields : []).slice(0, 200).map(f => {
        const label = str(f?.label, 200); const kind = KIND_KEYS.has(f?.kind) ? f.kind : 'other';
        const secret = SENSITIVE_LABEL.test(label) || secretElsewhere(label) || looksSecret(f?.value) || f?.recorded === false;
        const rec = fieldRecord({ label, kind, required: !!f?.required, filledByLookout: !!f?.filled, value: f?.value ?? '', recorded: !secret });
        return { ...rec, by: rec.filled ? 'extension' : rec.value ? 'unknown' : 'empty' };
      }).filter(f => f.label || f.kind !== 'other') })).filter(pg => pg.url);
  }
  function recordOf(op, ap, b) {
    let rec = ap.recordId ? S.applications.find(x => x.id === ap.recordId) : null;
    const url = str(b.record?.url, 1200) || ap.applyUrl; let site = ''; try { site = new URL(url).hostname.replace(/^www\./, ''); } catch { }
    if (!rec) {
      rec = { id: crypto.randomBytes(6).toString('base64url'), pid: op.id, site, key: jobKey(url), title: ap.title, company: ap.company, lookoutId: ap.jobId, system: '', startedAt: Date.now(), updatedAt: Date.now(), pages: [], submitted: false, submittedBy: 'nobody', submittedAt: null, note: '', stoppedAt: '', by: 'extension', agent: EXT_BY, at: iso(), approval: ap.id };
      S.applications.unshift(rec); if (S.applications.length > 2000) S.applications.length = 2000; ap.recordId = rec.id;
    }
    for (const pg of cleanPages(b.record?.pages)) { const i = rec.pages.findIndex(p => p.url === pg.url); if (i >= 0) rec.pages[i] = { ...pg, firstAt: rec.pages[i].firstAt || rec.pages[i].at }; else rec.pages.push(pg); }
    if (b.record?.system) rec.system = str(b.record.system, 40);
    rec.updatedAt = Date.now();
    return rec;
  }
  /** POST /api/ext/apply-state: { id, state, reason, kind, questions, record, by }. Returns [status, body]. */
  function report(op, b) {
    const ap = mine(op).find(x => x.id === str(b?.id, 40));
    if (!ap) return [404, { error: 'Lookout has no such application.', stop: true }];
    if (!ACTIVE.includes(ap.status)) return [409, { error: ap.status === 'discarded' ? 'You discarded this application in Lookout.' : ap.status === 'sent' ? 'This application was sent already.' : 'This application waits for you in Lookout.', stop: true, state: ap.status }];
    const state = str(b.state, 20);
    if (!['sending', 'needs', 'filled', 'sent'].includes(state)) return [400, { error: 'state is sending, needs, filled or sent.' }];
    ap.lastReportAt = iso();
    const rec = recordOf(op, ap, b);
    if (state === 'needs') {
      const kind = NEEDS_KINDS.includes(b.kind) ? b.kind : 'other';
      const questions = (Array.isArray(b.questions) ? b.questions : []).map(q => str(q, 200)).filter(q => q && !looksSecret(q)).slice(0, 30);
      ap.status = 'needs'; ap.hold = { kind, reason: str(b.reason, 400) || 'Lookout stopped on this form for you.', questions, at: iso() };
      rec.stoppedAt = ap.hold.reason; tellNeeds(ap);
    } else if (state === 'filled') { ap.status = 'filled'; ap.filledAt = iso(); delete ap.hold; rec.stoppedAt = ''; }
    else if (state === 'sending') { ap.status = 'sending'; delete ap.hold; delete ap.toldFor; ap.openedAt ||= iso(); }
    else if (state === 'sent') {
      const by = ap.sendMode === 'send' && b.by !== 'person' ? 'extension' : 'person';
      ap.status = 'sent'; ap.sentAt = iso(); ap.sentBy = by; delete ap.hold;
      Object.assign(rec, { submitted: true, submittedBy: by, submittedAt: ap.sentAt, stoppedAt: '' });
      const tr = S.tracking[ap.jobId] || {};
      if (d.store.byId.get(ap.jobId) && (!tr.status || tr.status === 'saved')) S.tracking[ap.jobId] = { ...tr, status: 'applied', hidden: false, note: tr.note || '', at: iso() };
      d.log(`apply: ${ap.title} at ${ap.company} was sent (${by === 'extension' ? EXT_BY : 'by you'})`);
      d.broadcast('work', { id: ap.jobId, tracking: true });
    }
    touch(); pump();
    return [200, { ok: true, state: ap.status, mode: ap.sendMode === 'send' ? 'send' : 'fill only' }];
  }
  return { prepared, approve, retry, openForm, discard, pump, list, report, autoOk, sentToday, ownOf, stop: () => clearInterval(timer) };
}
