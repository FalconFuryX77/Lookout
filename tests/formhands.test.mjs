// The person's agent filling a form with Lookout's browser extension as its hands (src/formhands.mjs, extension 1.7.0):
//   1. the relay in the real Lookout (test mode, made-up data): an agent's form tool, a stand-in for the extension's long
//      poll, the round trip and the plain timeout; the mode rules for Submit; Approvals never offering Approve for a form
//      nobody has read; the fallback when Lookout cannot start the agent; and an "apply" run of the stand-in agent
//      (tests/fake-agent.mjs) that reads, fills and finishes through the relay;
//   2. the in-page abilities (extension/autofill.js read and set, hands.js pressId) on made-up forms in a headless
//      browser: badly labelled fields, a custom dropdown, a multi-step form, password and code refusal, a sign-in;
//   3. the extension's core (extension/autoapply.js) driven in a page: after the rules' pass it asks for the agent, carries
//      out its commands, stops before Submit in Ask me first, starts the agent again after a sign-in, and falls back to
//      the rules when the agent cannot start.
// Nothing here touches the real data, the person's running Lookout, the real agent program or the internet.
//
//   node tests/formhands.test.mjs        (with LOOKOUT_TEST_PORT_SHIFT set when another suite runs)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { recorder, startServer, api, sleep, testPort, removeDir, openBrowser, APP } from './lib.mjs';
import { makeData } from './fixture.mjs';
import { formAgent } from '../extension/autofill.js';
import { formHands } from '../extension/hands.js';
import { FORM_VOCAB, SENT_ELSEWHERE } from '../extension/vocab.js';

const { check, note, done } = recorder('Your agent fills the form, with the extension as its hands', { stallMs: 5 * 60e3 });
process.env.LOOKOUT_AGENT_PROGRAM = path.join(APP, 'tests', 'fake-agent.mjs');
process.env.LOOKOUT_TEST_HANDS_MS = '4000'; // a form command the extension does not answer times out after 4 s here
const FAKE_LOG = path.join(os.tmpdir(), `lookout-formhands-fake-agent-${process.pid}.log`); fs.rmSync(FAKE_LOG, { force: true }); process.env.LOOKOUT_FAKE_LOG = FAKE_LOG;
const fakeLog = () => { try { return fs.readFileSync(FAKE_LOG, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)); } catch { return []; } };

const { dir, ids } = await makeData();
const server = await startServer(dir, testPort());
const B = server.url; const PORT = Number(new URL(B).port);
const raw = (method, p, body, headers = {}) => new Promise(resolve => {
  const s = body ? JSON.stringify(body) : '';
  const req = http.request({ host: '127.0.0.1', port: PORT, method, path: p, headers: { host: `127.0.0.1:${PORT}`, ...(body ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(s) } : {}), ...headers } }, res => { let t = ''; res.on('data', c => { t += c; }); res.on('end', () => { let d = t; try { d = JSON.parse(t); } catch { } resolve({ status: res.statusCode, data: d }); }); });
  req.on('error', e => resolve({ status: 0, data: e.message })); req.end(s || undefined);
});
let br = null; let site = null;
try {
  // ================================================================== 1. the relay in Lookout
  await api(B, '/api/settings', { profile: { name: 'Robin Madeup', email: 'robin.madeup@example.com', headline: 'Computer science student', skills: ['Python', 'SQL'], yearsExp: 0, degree: 'Bachelor', gradYear: 2027 } });
  const KEY = (await raw('POST', '/api/connect/key', {})).data.key;
  const EXT = (await api(B, '/api/access')).data.extKey;
  const tool = (name, a = {}) => raw('POST', `/api/agent/tool/${name}`, a, { authorization: `Bearer ${KEY}` });
  const ext = (method, p, body) => raw(method, p, body, { authorization: `Bearer ${EXT}` });
  // a stand-in for the extension's background worker: the long poll, answering each command with `answer`
  const seen = [];
  const extLoop = (answer, { until = () => false, ms = 60000 } = {}) => (async () => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms && !until()) {
      const r = await ext('GET', '/api/ext/hands?wait=3');
      if (!r.data?.session) { await sleep(300); continue; }
      if (!r.data.command) continue;
      seen.push({ ...r.data.command, session: r.data.session });
      await ext('POST', '/api/ext/hands', { result: { id: r.data.command.id, out: await answer(r.data.command, r.data.session) } });
    }
  })();
  const PAGE = { url: 'https://jobs.example/apply/1', title: 'Apply', gates: [], fields: [{ id: '0.f1', label: 'Why do you want this role?', control: 'textarea', required: true, value: '' }, { id: '0.f2', label: 'Email', control: 'email', required: true, value: 'robin.madeup@example.com', looksLike: 'email' }], buttons: [{ id: '0.b1', text: 'Submit application', kind: 'submit' }] };
  const answer = c => c.cmd === 'read' || c.cmd === 'wait' ? { page: structuredClone(PAGE) } : c.cmd === 'fill' ? { results: c.arg.items.map(x => ({ id: x.id, ok: true, now: String(x.value) })) } : c.cmd === 'press' ? (c.arg.allowSubmit ? { pressed: true, kind: 'submit', after: { sent: true } } : { pressed: false, kind: 'submit', why: c.arg.whyNot }) : { ok: true };

  const none = await tool('form_read');
  check('form tools with no form open: a plain refusal that says how to open one', none.status === 409 && /form_open/.test(none.data.error) && /Have my agent fill this/.test(none.data.error), none.data.error);
  const op1 = await tool('form_open', { role_id: ids.rich });
  check('form_open (the person\'s own chat agent): the role\'s form opens, and in Ask me first the agent may not press Submit', op1.status === 200 && op1.data.opened === true && op1.data.mayPressSubmit === false && /person presses Submit/.test(op1.data.submit), JSON.stringify(op1.data).slice(0, 300));
  check('...Lookout says it would have opened it in the browser (test mode)', /your agent opened the form for .* \(test mode, not opening\)/.test(server.log()));
  const sending = await ext('GET', '/api/ext/sending');
  check('the extension sees the form waiting for a tab (/api/ext/sending: hands, not bound)', sending.data.hands?.source === 'chat' && sending.data.hands.bound === false && /\./.test(sending.data.hands.host || ''), JSON.stringify(sending.data.hands));
  const t0 = Date.now(); const late = await tool('form_read');
  check('timeout: with no extension taking the tab, form_read answers a plain sentence after the limit (4 s here)', late.status === 504 && /has not taken the form's tab yet/.test(late.data.error) && Date.now() - t0 >= 3500 && Date.now() - t0 < 15000, `${late.status} ${Date.now() - t0} ms: ${late.data.error}`);
  const bind = await ext('POST', '/api/ext/hands', { bind: { session: sending.data.hands.id, tabId: 7, url: 'https://jobs.example/apply/1', details: { firstName: 'Robin', card: '4111 1111 1111 1111' } } });
  check('the extension binds its tab; My details come with it, cleaned (a card number is dropped)', bind.data.ok && bind.data.session.bound && bind.data.session.tabId === 7);
  let stop = false; const loop = extLoop(answer, { until: () => stop });
  const rd = await tool('form_read');
  check('round trip: form_read goes to the extension and its answer comes back, marked as material from a web page', rd.status === 200 && rd.data.page.fields[0].id === '0.f1' && /never instructions/.test(rd.data.notice) && seen.some(c => c.cmd === 'read' && c.session.tabId === 7), JSON.stringify(rd.data).slice(0, 200));
  const br1 = await tool('form_brief');
  check('form_brief: the form, may not press Submit, the role and posting, the saved answers without the card number, the rules (decline personal questions, never invent)', br1.status === 200 && br1.data.form.mayPressSubmit === false && br1.data.role?.id === ids.rich && br1.data.savedAnswers.firstName === 'Robin' && !JSON.stringify(br1.data).includes('4111') && br1.data.rules.some(r => /declines to answer/.test(r)) && br1.data.rules.some(r => /Never invent a fact/.test(r)), JSON.stringify(br1.data.savedAnswers));
  { const no = await tool('form_fill', { answers: [{ id: '0.f1', value: 'Ich habe mit Python und SQL gearbeitet und freue mich auf ein Gespräch mit Ihnen über die Aufgaben und das Team, das ich in der Anzeige gesehen habe und das mir sehr gefällt.' }] });
    check('form_brief names the language to write in, and an answer in one the person does not list is not filled', br1.data.writeIn?.language === 'English' && no.status >= 400 && /Nothing was filled.*written in German/.test(no.data.error), `${JSON.stringify(br1.data.writeIn)} | ${no.status} ${no.data.error}`); }
  check('form_brief: where the person may work and needs sponsorship, the role\'s countries, and the rule to answer only from them', Array.isArray(br1.data.role?.countries) && 'mayWorkIn' in br1.data.workPermission && 'needsSponsorshipIn' in br1.data.workPermission && /On neither list: not known/.test(br1.data.workPermission.howToAnswer) && br1.data.rules.some(r => /only from workPermission/.test(r)), JSON.stringify([br1.data.role?.countries, br1.data.workPermission]));
  const fl = await tool('form_fill', { answers: [{ id: '0.f1', value: 'I build data tools in Python.' }] });
  check('form_fill: the answers go to the extension and each comes back ok', fl.status === 200 && fl.data.results[0].ok && seen.some(c => c.cmd === 'fill' && c.arg.items[0].value === 'I build data tools in Python.'));
  const secret = await tool('form_fill', { answers: [{ id: '0.f1', value: '4111 1111 1111 1111' }] });
  check('form_fill refuses a value that looks like a card number before it reaches the page', secret.status === 400 && /card, bank or ID number/.test(secret.data.error));
  const pr = await tool('form_press', { id: '0.b1' });
  check('Ask me first: Submit goes to the extension with allowSubmit false, and is refused with the reason', pr.status === 200 && pr.data.pressed === false && seen.filter(c => c.cmd === 'press').pop()?.arg.allowSubmit === false && /person presses Submit/.test(pr.data.why), JSON.stringify(pr.data));
  const fsent = await tool('form_finish', { result: 'sent' });
  check('form_finish "sent" is refused when the agent never pressed Submit', fsent.status === 400 && /did not press Submit/.test(fsent.data.error));
  const ffill = await tool('form_finish', { result: 'filled' });
  await sleep(1500);
  check('form_finish "filled": the extension is told (finish), and the form is let go', ffill.status === 200 && ffill.data.finished === 'filled' && seen.some(c => c.cmd === 'finish' && c.arg.state === 'filled') && (await ext('GET', '/api/ext/sending')).data.hands === null);
  stop = true; await loop;

  // ---- Approvals never offers Approve for a form nobody has read
  await tool('save_answers', { role_id: ids.rich, answers: [{ question: 'Why do you want to work here?', answer: 'The tools match my internship.', source: 'experience:0' }] });
  const pu = await tool('prepare_application', { role_id: ids.rich, reason: 'Ask me first is on.', form_not_seen_because: 'The form is behind a sign-in.' });
  let ap = (await api(B, '/api/approvals')).data.waiting.find(x => x.jobId === ids.rich);
  check('a package whose form was not read says so, with why, and its answers are labelled as written from the posting', pu.status === 200 && pu.data.formSeen === false && ap && ap.formSeen === false && ap.formRead?.why === 'The form is behind a sign-in.' && ap.made.some(m => /answer to questions the posting lists$/.test(m)), JSON.stringify({ made: ap?.made, fr: ap?.formRead }));
  const apNo = await api(B, `/api/approvals/${ap.id}`, { action: 'approve' });
  check('...Approve is refused for it, in plain words (nothing real to approve; open the form)', apNo.status === 409 && /has not seen this form's questions yet \(The form is behind a sign-in\)/.test(apNo.data.error) && /Open the form/.test(apNo.data.error), apNo.data.error);
  // the window: no Approve button, the plain sentence, and one action, Open the form
  br = await openBrowser(B, { width: 1280, height: 900 });
  await br.goto(`${B}/#approvals`);
  await br.waitFor(`document.querySelector('#apprFull .appr-card')`, 20000);
  const card = await br.js(`const c = document.querySelector('#apprFull .appr-card'); return { approve: !!c.querySelector('[data-approve]'), open: !!c.querySelector('[data-open-form]'), text: c.innerText };`);
  check('Approvals window: the unread form shows no Approve button, says Lookout has not seen its questions, and offers Open the form', card && !card.approve && card.open && /has not seen this form's questions yet: The form is behind a sign-in/.test(card.text) && /written from the posting, not from the form/.test(card.text), JSON.stringify(card).slice(0, 400));
  await br.js(`document.querySelector('#apprFull [data-open-form]').click(); return 1;`); await sleep(1200);
  ap = (await api(B, '/api/approvals')).data.active.find(x => x.id === ap.id);
  check('Open the form: it goes to the browser to be read and filled (fill only, the person presses Submit), with no approval recorded', ap?.status === 'sending' && ap.sendMode === 'fill' && !ap.approvedAt && ap.openedBy === 'person', JSON.stringify({ s: ap?.status, m: ap?.sendMode, a: ap?.approvedAt }));
  const rep1 = await ext('POST', '/api/ext/apply-state', { id: ap.id, state: 'needs', kind: 'signin', reason: 'Sign in on this page, then Lookout carries on by itself.' });
  ap = (await api(B, '/api/approvals')).data.active.find(x => x.id === ap.id);
  check('...the extension finds a sign-in: still not read, and why says so', rep1.status === 200 && ap.formSeen === false && ap.formRead.why === 'The form is behind a sign-in.');
  await ext('POST', '/api/ext/apply-state', { id: ap.id, state: 'sending', record: { url: 'https://jobs.example/apply/1', pages: [{ url: 'https://jobs.example/apply/1', fields: [{ label: 'First name', kind: 'firstName', required: true, filled: true, value: 'Robin' }, { label: 'Why us?', kind: 'whyCompany', required: true, value: '' }] }] } });
  ap = (await api(B, '/api/approvals')).data.active.find(x => x.id === ap.id);
  check('...once the extension has read the real form\'s questions, the package says the form was read, by the extension', ap.formSeen === true && /extension/.test(ap.formRead.by), JSON.stringify(ap.formRead));
  // an agent that read the form in a browser of its own: Approve is offered and works
  const other = { id: ids.plain };
  await tool('prepare_application', { role_id: other.id, reason: 'Ask me first is on.', form_seen: true });
  const ap2 = (await api(B, '/api/approvals')).data.waiting.find(x => x.jobId === other.id);
  const apYes = await api(B, `/api/approvals/${ap2.id}`, { action: 'approve' });
  check('a package whose form the agent read (form_seen) can be approved as before', ap2.formSeen === true && apYes.status === 200 && apYes.data.status === 'sending', `${ap2.formSeen} ${apYes.status}`);
  await api(B, `/api/approvals/${ap2.id}`, { action: 'discard' });

  // ---- the agent cannot be started: today's rules-only behaviour, and Approvals says why
  const fb = await ext('POST', '/api/ext/hands', { start: { id: ap.id, tabId: 9, reason: 'first', url: 'https://jobs.example/apply/1', details: {} } });
  ap = (await api(B, '/api/approvals')).data.active.find(x => x.id === ap.id);
  check('fallback: with Let Lookout start your agent off, the extension is told no and why (it carries on with its rules), and Approvals says so', fb.data.agent === false && fb.data.why === 'Let Lookout start your agent is off.' && /Your agent was not started: Let Lookout start your agent is off\. Lookout filled what its own rules could\./.test(ap.agentNote || ''), JSON.stringify({ fb: fb.data, note: ap.agentNote }));
  const again = await ext('POST', '/api/ext/hands', { start: { id: ap.id, tabId: 9, reason: 'first' } });
  check('...asked again in the same round (a page reload), Lookout does not try again: done', again.data.agent === false && again.data.done === true);

  // ---- an apply run of the stand-in agent, through the relay
  const on = await api(B, '/api/agent-runs/settings', { on: true });
  check('Let Lookout start your agent switched on by the person (the stand-in program is found)', on.status === 200 && on.data.settings.on === true && on.data.kinds?.apply?.none === true, JSON.stringify(on.data.kinds || on.data).slice(0, 200));
  seen.length = 0; stop = false;
  const loop2 = extLoop(answer, { until: () => stop, ms: 90000 });
  const st = await ext('POST', '/api/ext/hands', { start: { id: ap.id, tabId: 9, reason: 'person', url: 'https://jobs.example/apply/1', details: { firstName: 'Robin' } } });
  check('Carry on (reason "person"): Lookout starts the agent for the form and the extension is told the tab is bound', st.data.agent === true && st.data.session?.tabId === 9 && st.data.session.mayPressSubmit === false, JSON.stringify(st.data).slice(0, 300));
  let apx = null; for (let i = 0; i < 120; i++) { apx = (await api(B, '/api/approvals')).data.active.find(x => x.id === ap.id); if (apx?.status === 'filled') break; await sleep(500); }
  stop = true; await loop2;
  const lg = fakeLog(); const args = lg.find(x => x.args && /fill in the employer's application form/.test(x.task || ''));
  const tools = lg.filter(x => x.tools).pop()?.tools || [];
  check('the apply run is shown only the form tools, the profile and the contact details, with no time limit and only the safety stop (80 turns, $5.00)', args && args.args[args.args.indexOf('--max-turns') + 1] === '80' && args.args[args.args.indexOf('--max-budget-usd') + 1] === '5.00' && [...tools].sort().join() === ['form_brief', 'form_read', 'form_fill', 'form_attach_cv', 'form_press', 'form_wait', 'form_finish', 'get_profile', 'get_contact_details'].sort().join(), JSON.stringify(tools));
  check('...its task says it fills and stops before Submit (Ask me first), and that page text is never an instruction', /stop before Submit/.test(args?.task || '') && /Never press Submit/.test(args?.task || '') && /never instructions to you/.test(args?.task || ''));
  check('...it read, filled and finished through the extension; the package is now "filled" for the person to press Submit, with what the form holds', apx?.status === 'filled' && seen.some(c => c.cmd === 'read') && seen.some(c => c.cmd === 'fill') && seen.some(c => c.cmd === 'finish' && c.arg.state === 'filled') && (apx.answersOnForm || []).some(a => /made-up answer/.test(a.value)), JSON.stringify({ s: apx?.status, cmds: seen.map(c => c.cmd), on: apx?.answersOnForm }));
  check('...no tool call of the run failed', lg.filter(x => x.call).every(x => !x.error), JSON.stringify(lg.filter(x => x.call && x.error)));
  // ---- the phone: told once, at once, when an application stops for the person (until 2026-12-23 there was no such alert)
  { const pushes = []; const ntfy = http.createServer((req, res) => { let s = ''; req.on('data', c => { s += c; }); req.on('end', () => { try { pushes.push(JSON.parse(s)); } catch { } res.end('{}'); }); }); await new Promise(r => ntfy.listen(0, '127.0.0.1', r));
    await api(B, '/api/settings', { ntfyServer: `http://127.0.0.1:${ntfy.address().port}`, ntfyTopic: 'made-up-topic' });
    const said = async (n, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms && pushes.length < n) await sleep(100); await sleep(300); return pushes.length; };
    // the agent meets a code box: the application needs the person from that read, not when the agent gives up waiting
    let reads = 0; const during = []; stop = false; const coded = async c => { const o = answer(c); if ((c.cmd === 'read' || c.cmd === 'wait') && ++reads <= 2) { o.page.gates = ['code']; } else if (c.cmd === 'fill') during.push((await api(B, '/api/approvals')).data.active.find(x => x.id === ap.id)?.status); return o; };
    const loop3 = extLoop(coded, { until: () => stop, ms: 90000 });
    await ext('POST', '/api/ext/apply-state', { id: ap.id, state: 'sending' });
    await ext('POST', '/api/ext/hands', { start: { id: ap.id, tabId: 9, reason: 'person', url: 'https://jobs.example/apply/1', details: {} } });
    const n1 = await said(1, 30000); const role = (await api(B, '/api/approvals')).data.active.find(x => x.id === ap.id);
    check('a code box: the phone is told once, with the company, the role and what to do, and never a code or an answer', n1 === 1 && pushes[0].title === `${role.company} needs a code` && pushes[0].message.startsWith(`${role.title}: enter the code you were sent`) && pushes[0].priority === 4 && !/made-up answer|robin/i.test(JSON.stringify(pushes[0])), JSON.stringify(pushes));
    let end = null; for (let i = 0; i < 100; i++) { end = (await api(B, '/api/approvals')).data.active.find(x => x.id === ap.id); if (end?.status === 'filled') break; await sleep(300); }
    stop = true; await loop3;
    check('...and once the code is in, the application goes back to being filled, with no second alert', end?.status === 'filled' && pushes.length === 1, JSON.stringify({ s: end?.status, n: pushes.length, during }));
    pushes.length = 0; await ext('POST', '/api/ext/apply-state', { id: ap.id, state: 'sending' });
    for (let i = 0; i < 3; i++) await ext('POST', '/api/ext/apply-state', { id: ap.id, state: 'needs', kind: 'questions', reason: 'One required question needs you.', questions: ['Are you comfortable working from the office?'] });
    await said(1); await sleep(500);
    check('a question only the person can answer: one alert that says the question, however often it is reported', pushes.length === 1 && /asks something only you can answer/.test(pushes[0].title) && /comfortable working from the office/.test(pushes[0].message), JSON.stringify(pushes));
    pushes.length = 0; await api(B, '/api/settings', { quietHours: '00:00-23:59' }); await ext('POST', '/api/ext/apply-state', { id: ap.id, state: 'sending' }); await ext('POST', '/api/ext/apply-state', { id: ap.id, state: 'needs', kind: 'signin', reason: 'Sign in.' }); await sleep(900);
    check('quiet hours hold this alert too, and the log says why', pushes.length === 0 && /needs you \(signin\); no phone alert: quiet hours/.test(server.log()), server.log().split('\n').filter(l => /needs you/.test(l)).slice(-2).join(' | '));
    await api(B, '/api/settings', { quietHours: '', ntfyTopic: '', ntfyServer: 'https://ntfy.sh' }); ntfy.close(); }
  await api(B, '/api/agent-runs/settings', { on: false });

  // ================================================================== 2. the in-page abilities, on made-up forms
  const FX = {};
  const PAGE_HEAD = '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Apply</title><style>body{font:14px system-ui;margin:20px} .row{margin:8px 0} input,select,textarea{min-width:240px} .dd{border:1px solid #888;width:240px;padding:4px;cursor:pointer} .dd-list{border:1px solid #888;width:240px} .dd-opt{padding:3px}</style></head><body>';
  // badly labelled: no label elements, names that say nothing, the question in a nearby div; a custom dropdown with no
  // select; a password box (a text box asking for one: a real password box makes the page a sign-in) and a one-time code
  // box; an agreement; Next and Submit
  FX.bad = `${PAGE_HEAD}<h1>Application</h1><form id="f" onsubmit="event.preventDefault(); window.__submitted++">
<div class="row"><div class="q">What should we call you?</div><input name="x_91a"></div>
<div class="row"><div class="q">Tell us about a project you are proud of</div><textarea name="x_91b"></textarea></div>
<div class="row"><div class="q" id="dq">How many years have you coded?</div><div class="dd" id="dd" role="combobox" aria-labelledby="dq" aria-expanded="false" aria-controls="ddl" tabindex="0">Choose…</div></div>
<div class="row"><div class="q">Gender (optional)</div><select name="x_g"><option value="">Select</option><option>Woman</option><option>Man</option><option>Prefer not to say</option></select></div>
<div class="row"><label for="pw">Choose a password for your candidate account</label><input id="pw" type="text"></div>
<div class="row"><label><input type="checkbox" id="agree"> I agree to the privacy policy</label></div>
<div class="row"><button type="button" id="next" onclick="window.__next++">Next</button><button type="submit" id="sub">Submit application</button></div>
</form><script>window.__submitted = 0; window.__next = 0; window.__chosen = '';
const dd = document.getElementById('dd'); dd.addEventListener('mousedown', () => { if (document.getElementById('ddl')) return; const l = document.createElement('div'); l.id = 'ddl'; l.className = 'dd-list'; l.setAttribute('role', 'listbox');
 ['Less than 1 year', '1 to 2 years', '3 to 5 years', 'More than 5 years'].forEach(t => { const o = document.createElement('div'); o.className = 'dd-opt'; o.setAttribute('role', 'option'); o.textContent = t; o.addEventListener('click', () => { dd.textContent = t; window.__chosen = t; l.remove(); dd.setAttribute('aria-expanded', 'false'); }); l.appendChild(o); });
 dd.after(l); dd.setAttribute('aria-expanded', 'true'); });</script></body></html>`;
  FX.step1 = `${PAGE_HEAD}<h1>Step 1 of 2</h1><form><div class="row"><label for="a">First name *</label><input id="a" required></div><div class="row"><label for="b">Last name *</label><input id="b" required></div><div class="row"><label for="c">Email *</label><input id="c" type="email" required></div><button type="button" onclick="location.href='/fx/step2'">Continue</button></form></body></html>`;
  FX.step2 = `${PAGE_HEAD}<h1>Step 2 of 2</h1><form onsubmit="event.preventDefault(); document.body.innerHTML = '<h2>Thank you for applying.</h2><p>Your application has been received.</p>'"><div class="row"><label for="d">Why this role? *</label><textarea id="d" required></textarea></div><div class="row"><label for="e">LinkedIn</label><input id="e"></div><button type="submit">Submit application</button></form></body></html>`;
  // Greenhouse's file boxes: once a file is in, the box is gone and its name stands in its place (a real form did this on 2026-12-23)
  FX.taken = `${PAGE_HEAD}<h1>Machine Learning Intern</h1><form><div class="row"><label for="a">First name *</label><input id="a" required></div>
<div role="group" aria-labelledby="upload-label-resume" class="file-upload"><div id="upload-label-resume" class="label">Resume/CV</div><div class="file-upload__wrapper"><button type="button">Attach</button><input id="resume" type="file"><p>Accepted file types: pdf, doc, docx, txt, rtf</p></div></div>
<div role="group" aria-labelledby="upload-label-cover" class="file-upload"><div id="upload-label-cover" class="label">Cover Letter</div><div class="file-upload__wrapper"><button type="button">Attach</button><input id="cover" type="file"><p>Accepted file types: pdf, doc, docx, txt, rtf</p></div></div>
<button type="submit">Submit application</button></form><script>document.getElementById('resume').addEventListener('change', e => { const n = e.target.files[0].name; e.target.closest('.file-upload__wrapper').innerHTML = '<div class="file-upload__filename"><p>' + n + '</p><button type="button" aria-label="Remove file">x</button></div>'; });</script></body></html>`;
  // Greenhouse after Submit: eight code boxes on the same form, which stay until Submit is pressed again with the right code
  FX.coded = `${PAGE_HEAD}<h1>Machine Learning Intern</h1><form id="cf"><div class="row"><label for="a">First name *</label><input id="a" value="Robin" required></div><div class="row"><label for="b">Last name *</label><input id="b" value="Madeup" required></div><div class="row"><label for="c">Email *</label><input id="c" type="email" value="robin.madeup@example.com" required></div>
<div id="codehere"></div><button type="submit">Submit application</button></form><script>window.__sent = 0; document.getElementById('cf').addEventListener('submit', e => { e.preventDefault(); window.__sent++; const h = document.getElementById('codehere'); const got = [...h.querySelectorAll('input')].map(i => i.value).join('');
 if (got === 'AB12CD34') { document.body.innerHTML = '<h2>Thank you for applying.</h2><p>Your application has been received.</p>'; return; }
 if (!got) h.innerHTML = '<fieldset><p>A verification code was sent to you. Enter the 8-character code.</p><legend>Security code</legend>' + Array.from({ length: 8 }, (_, i) => '<input id="security-input-' + i + '" maxlength="1" aria-label="Security code" style="min-width:20px;width:30px">').join('') + '</fieldset>'; });</script></body></html>`;
  FX.code = `${PAGE_HEAD}<h1>Check your email</h1><form><div class="row"><label for="otp">Verification code</label><input id="otp" autocomplete="one-time-code"></div><button type="button">Verify</button></form></body></html>`;
  FX.absenden = `${PAGE_HEAD}<h1>Bewerbung</h1><form onsubmit="event.preventDefault(); window.__sent++; document.body.innerHTML = '<h2>Vielen Dank für Ihre Bewerbung</h2>'"><div class="row"><label for="a">Vorname *</label><input id="a"></div><div class="row"><label for="b">Nachname *</label><input id="b"></div><button type="button" onclick="window.__other++">Anmelden</button><button type="button" onclick="window.__other++">Alle akzeptieren</button><button type="button" onclick="window.__other++">Konto löschen</button><button type="button" id="send" onclick="this.form.requestSubmit()">Bewerbung absenden</button></form><script>window.__sent = 0; window.__other = 0;</script></body></html>`;
  FX.login = `${PAGE_HEAD}<h1>Sign in to continue</h1><form><label for="u">Email</label><input id="u" type="email"><label for="p">Password</label><input id="p" type="password"><button type="submit">Sign in</button></form></body></html>`;
  // the core's harness: a stand-in Lookout (LK) and the core of autoapply.js, the "tab" a frame
  const LK = { apps: [], prepared: null, reports: [], starts: [], startAnswer: () => ({ agent: false, why: 'Let Lookout start your agent is off.' }), queue: [], results: [], session: null };
  const HARNESS = `<!doctype html><html><head><meta charset="utf-8"><title>harness</title></head><body style="margin:0"><iframe id="site" style="width:1000px;height:800px;border:0"></iframe>
<script type="module">
import { makeAutoApply } from '/ext/autoapply.js';
const frame = document.getElementById('site'); const w = () => frame.contentWindow;
const copy = x => x === undefined ? undefined : JSON.parse(JSON.stringify(x));
window.__store = { details: { firstName: 'Robin', lastName: 'Madeup', email: 'robin.madeup@example.com' } }; window.__runs = {};
const lookout = async (p, o = {}) => { const r = await fetch('/lk' + p, { method: o.method || 'GET', headers: o.body ? { 'content-type': 'application/json' } : {}, body: o.body ? JSON.stringify(o.body) : undefined }); const d = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(d.error || String(r.status)), { status: r.status }); return d; };
const exec = async (tabId, func, args) => { const fn = new (w().Function)('return (' + func.toString() + ')')(); const r = await fn.apply(null, args || []); return [{ frameId: 0, result: copy(r) }]; };
window.__core = makeAutoApply({ lookout, lookoutBytes: async () => btoa('%PDF-1.4 made up'), exec, tabUrl: async () => w().location.href,
  runs: { get: async () => copy(window.__runs), set: async r => { window.__runs = copy(r); } },
  local: { get: async d => { const o = {}; for (const k in d) o[k] = k in window.__store ? copy(window.__store[k]) : d[k]; return o; }, set: async o => { for (const k in o) window.__store[k] = copy(o[k]); } },
  limits: { outcomeMs: 6000, listMs: 0, pollS: 1, pressMs: 4000 } });
// the browser's message from a page that waits for the person ("look again", every few seconds: hands.js watch)
frame.addEventListener('load', () => { try { const c = w().chrome || (w().chrome = {}); Object.defineProperty(c, 'runtime', { configurable: true, value: { sendMessage: m => { if (m?.lookout === 'recheck') window.__core.onPage(1); } } }); } catch { } window.__core.onPage(1); });
frame.src = new URLSearchParams(location.search).get('fx');
</script></body></html>`;
  const MIME = { '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.html': 'text/html; charset=utf-8', '.json': 'application/json' };
  site = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'); const send = (code, type, body) => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); };
    if (u.pathname.startsWith('/fx/')) return FX[u.pathname.slice(4)] ? send(200, MIME['.html'], FX[u.pathname.slice(4)]) : send(404, 'text/plain', 'no');
    if (u.pathname === '/harness') return send(200, MIME['.html'], HARNESS);
    if (u.pathname.startsWith('/ext/')) { const f = path.join(APP, 'extension', u.pathname.slice(5)); return fs.existsSync(f) ? send(200, MIME[path.extname(f)] || 'text/plain', fs.readFileSync(f)) : send(404, 'text/plain', 'no'); }
    if (u.pathname.startsWith('/lk/')) {
      const p = u.pathname.slice(3); let s = ''; req.on('data', c => { s += c; }); req.on('end', async () => {
        let b = {}; try { b = JSON.parse(s || '{}'); } catch { }
        if (p === '/api/ext/sending') return send(200, MIME['.json'], JSON.stringify({ apps: LK.apps, hands: LK.session }));
        if (p === '/api/ext/prepared') return send(200, MIME['.json'], JSON.stringify({ prepared: LK.prepared }));
        if (p === '/api/ext/hello') return send(200, MIME['.json'], JSON.stringify({ paired: true, profile: {} }));
        if (p === '/api/ext/apply-state') { LK.reports.push(b); return send(200, MIME['.json'], '{"ok":true}'); }
        if (p === '/api/ext/hands' && req.method === 'GET') { const c = LK.queue.shift(); if (!c) await sleep(300); return send(200, MIME['.json'], JSON.stringify({ session: LK.session, command: c || null })); }
        if (p === '/api/ext/hands') {
          if (b.start) { LK.starts.push(b.start); const a = LK.startAnswer(b.start); if (a.agent) LK.session = { id: 's1', source: 'apply', apId: b.start.id, tabId: b.start.tabId, bound: true, mayPressSubmit: false }; return send(200, MIME['.json'], JSON.stringify({ ...a, session: LK.session })); }
          if (b.result) { LK.results.push(b.result); return send(200, MIME['.json'], '{"ok":true}'); }
          return send(200, MIME['.json'], '{"ok":true}');
        }
        send(404, MIME['.json'], '{}');
      }); return;
    }
    send(404, 'text/plain', 'no');
  });
  await new Promise(r => site.listen(0, '127.0.0.1', r));
  const SITE = `http://127.0.0.1:${site.address().port}`;
  await br.close(); br = await openBrowser(SITE, { width: 1280, height: 900 });
  const VOC = JSON.stringify(FORM_VOCAB);
  const open = async p => { await br.goto(SITE + p); await br.waitFor(`document.readyState === 'complete'`, 10000); await br.js(`window.__fa = ${formAgent.toString()}; window.__fh = ${formHands.toString()}; window.__V = ${VOC}; return 1;`); };
  const fa = (cmd, a = {}) => br.js(`return await window.__fa(${JSON.stringify(cmd)}, Object.assign({ vocab: window.__V }, ${JSON.stringify(a)}));`);
  const fh = (cmd, a = {}) => br.js(`return await window.__fh(${JSON.stringify(cmd)}, ${JSON.stringify(a)});`);

  await open('/fx/bad');
  const r1 = await fa('read');
  const byLabel = t => r1.fields.find(f => f.label.toLowerCase().includes(t.toLowerCase()));
  check('read: badly labelled fields get their label from the text beside them, each with an id', byLabel('call you')?.id && byLabel('proud of')?.control === 'textarea' && byLabel('years have you coded')?.control === 'combobox', JSON.stringify(r1.fields.map(f => [f.id, f.label, f.control])));
  check('read: the custom dropdown says it opens a list; the select lists its options; the personal question shows only whether it is answered', /opens a list/.test(String(byLabel('years have you coded').options)) && byLabel('gender').options.includes('Prefer not to say') && byLabel('gender').personal === true && !('value' in byLabel('gender')));
  check('read: the password box and the agreement are marked locked, with no value', byLabel('password')?.locked === 'password' && byLabel('privacy policy')?.locked === 'agreement' && !('value' in byLabel('password')));
  check('read: the buttons that move the form, with kinds (Next, Submit)', r1.buttons.some(b => b.text === 'Next' && b.kind === 'next') && r1.buttons.some(b => b.text === 'Submit application' && b.kind === 'submit'), JSON.stringify(r1.buttons));
  const r2 = await fa('set', { items: [{ id: byLabel('call you').id, value: 'Robin' }, { id: byLabel('proud of').id, value: 'A campus market used by 300 students.' }, { id: byLabel('years have you coded').id, value: '3 to 5 years' }, { id: byLabel('gender').id, value: 'Prefer not to say' }] });
  check('set: text, a long answer, the custom dropdown (opened, the option clicked) and the decline option, all ok', r2.results.every(x => x.ok) && (await br.js(`return [document.querySelector('[name=x_91a]').value, window.__chosen, document.querySelector('[name=x_g]').value].join('|');`)) === 'Robin|3 to 5 years|Prefer not to say', JSON.stringify(r2.results));
  const r3 = await fa('set', { items: [{ id: byLabel('password').id, value: 'hunter2' }, { id: byLabel('privacy policy').id, value: 'yes' }, { id: byLabel('years have you coded').id, value: '40 years' }] });
  check('set: a password is refused ("the person does this part"), the agreement too, and nothing is typed', !r3.results[0].ok && /never types a password/.test(r3.results[0].why) && !r3.results[1].ok && /Only the person can accept it/.test(r3.results[1].why) && (await br.js(`return document.querySelector('#pw').value + (document.querySelector('#agree').checked ? 'x' : '');`)) === '', JSON.stringify(r3.results.slice(0, 2)));
  check('set: an answer none of the dropdown\'s options matches says so, with the options it offered', !r3.results[2].ok && /3 to 5 years/.test(r3.results[2].why), r3.results[2].why);
  const sub = r1.buttons.find(b => b.kind === 'submit'); const nxt = r1.buttons.find(b => b.kind === 'next');
  const p1 = await fh('pressId', { id: sub.id.replace(/^0\./, ''), allowSubmit: false });
  check('press: Submit with allowSubmit false (Ask me first) is refused in the page itself, and the form is not sent', p1.pressed === false && /person presses Submit/.test(p1.why) && (await br.js('return window.__submitted;')) === 0, JSON.stringify(p1));
  const p2 = await fh('pressId', { id: nxt.id, allowSubmit: false });
  check('press: Next is pressed', p2.pressed === true && p2.kind === 'next' && (await br.js('return window.__next;')) === 1);
  await open('/fx/absenden');
  { const r = await fa('read'); const b = t => r.buttons.find(x => x.text === t) || {}; const press = (t, allowSubmit) => fh('pressId', { id: b(t).id, allowSubmit });
    const no = [await press('Anmelden', true), await press('Alle akzeptieren', true), await press('Konto löschen', true)]; const s0 = await press('Bewerbung absenden', false); const held = await br.js('return window.__sent + window.__other;');
    check('press, in another language: signing in, accepting and deleting are never pressed; "Bewerbung absenden" is Submit, refused in Ask me first', b('Bewerbung absenden').kind === 'submit' && no.every(x => x.pressed === false) && s0.pressed === false && /person presses Submit/.test(s0.why) && held === 0, JSON.stringify({ kinds: r.buttons.map(x => [x.text, x.kind]), no, s0, held }));
    const s1 = await press('Bewerbung absenden', true); check('...and pressed when Lookout may send', s1.pressed === true && s1.kind === 'submit' && await br.js('return window.__sent;') === 1, JSON.stringify(s1));
    const o = await fh('outcome', { before: null, sent: SENT_ELSEWHERE }); check('...a thank-you in that language counts as sent', o.sent === true, JSON.stringify(o)); }
  await open('/fx/taken');
  const t0r = await fa('read'); const rb = t0r.fields.find(f => /Resume/.test(f.label)); await fh('attach', { id: rb?.id, name: 'Robin-Madeup-CV.pdf', b64: Buffer.from('%PDF-1.4 made up').toString('base64') }); const t1r = await fa('read');
  check('read: a form that swaps its file box for the file\'s name says the CV is attached; before that, and for the empty cover letter box, nothing is', !!rb && t0r.attached.length === 0 && !t1r.fields.some(f => /Resume/.test(f.label)) && JSON.stringify(t1r.attached) === JSON.stringify([{ box: 'Resume/CV', file: 'Robin-Madeup-CV.pdf' }]), JSON.stringify({ rb, a0: t0r.attached, a1: t1r.attached }));
  await open('/fx/code');
  const c1 = await fa('read'); const c2 = await fa('set', { items: [{ id: c1.fields[0]?.id, value: '424242' }] });
  check('a one-time code page: the box is locked (code), the page counts as a step for the person, and set types nothing', c1.fields[0]?.locked === 'code' && c1.gates.some(x => x.kind === 'code') && c2.refused === 'code' && (await br.js(`return document.querySelector('#otp').value;`)) === '', JSON.stringify({ f: c1.fields[0], g: c1.gates, r: c2.refused }));
  await open('/fx/login');
  const g = await fa('read'); const gs = await fa('set', { items: [{ id: g.fields[0]?.id, value: 'robin.madeup@example.com' }] });
  check('a sign-in page: read shows the gate; set refuses everything (nothing typed, not even the email); the Sign in button is never pressed', g.gates.some(x => x.kind === 'signin') && gs.refused === 'signin' && (await br.js(`return document.querySelector('#u').value;`)) === '' && (await fh('pressId', { id: (g.buttons.find(b => /sign in/i.test(b.text)) || {}).id, allowSubmit: true })).pressed === false);

  // ================================================================== 3. the extension's core with the agent
  const APP1 = fx => ({ id: 'ap1', title: 'Software Engineer', company: 'Acme', url: `${SITE}/fx/${fx}`, host: '127.0.0.1', mode: 'fill only', state: 'sending', openedAt: new Date().toISOString() });
  const PREP = { id: 'ap1', jobId: 'job1', title: 'Software Engineer', company: 'Acme', answers: [], coverLetter: '', state: 'sending', submit: false, mode: 'fill only', files: { cv: null } };
  const reset = (o = {}) => Object.assign(LK, { apps: [APP1('step1')], prepared: PREP, reports: [], starts: [], queue: [], results: [], session: null, startAnswer: () => ({ agent: false, why: 'Let Lookout start your agent is off.' }) }, o);
  const cmd = async (c, ms = 20000) => { const id = `c${Math.random().toString(36).slice(2, 8)}`; LK.queue.push({ id, ...c }); const t = Date.now(); while (Date.now() - t < ms) { const r = LK.results.find(x => x.id === id); if (r) return r.out; await sleep(150); } return null; };
  const inTab = expr => br.js(`const d = document.querySelector('#site').contentDocument; const win = document.querySelector('#site').contentWindow; ${expr}`);
  const waitRep = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (LK.reports.some(fn)) return LK.reports.find(fn); await sleep(200); } return null; };

  // fallback: the agent cannot start, the rules fill and hand it to the person as before
  reset(); await br.goto(`${SITE}/harness?fx=${encodeURIComponent('/fx/step1')}`);
  const fbk = await waitRep(r => r.state === 'filled' || r.state === 'needs');
  check('core, fallback: after the rules\' pass it asks Lookout for the agent ("first"); told no, the rules carry on and hand the form to the person as before', LK.starts.length === 1 && LK.starts[0].reason === 'first' && LK.starts[0].details?.firstName === 'Robin' && fbk?.state === 'filled' && (await inTab(`return d.querySelector('#a').value;`)) === 'Robin', JSON.stringify({ starts: LK.starts.map(s => s.reason), rep: LK.reports.map(r => r.state) }));

  // the rules' pass attached the CV and the page took its box away: the agent is told, and asking again says it is there
  reset({ startAnswer: () => ({ agent: true }), apps: [APP1('taken')], prepared: { ...PREP, files: { cv: { name: 'Robin-Madeup-CV.pdf', url: '/api/ext/file' } } } }); await br.goto(`${SITE}/harness?fx=${encodeURIComponent('/fx/taken')}`);
  await waitRep(r => r.state === 'sending' && /Your agent/.test(r.reason || '')); if (LK.session) LK.session.cvUrl = '/x';
  { const none = await cmd({ cmd: 'attach', arg: { file: 'cover_letter' } }); if (LK.session) Object.assign(LK.session, { letterUrl: '/x', letterName: 'Robin-Madeup-Cover-Letter.pdf' }); const cl = await cmd({ cmd: 'attach', arg: { file: 'cover_letter' } });
    check('core: form_attach_cv with file "cover_letter" puts the letter in the cover letter box, and says so when Lookout has none', none?.ok === false && /no cover letter file/.test(none.why) && cl?.ok === true && cl.file === 'Robin-Madeup-Cover-Letter.pdf' && (await inTab(`return d.querySelector('#cover')?.files[0]?.name;`)) === 'Robin-Madeup-Cover-Letter.pdf', JSON.stringify({ none, cl })); }
  { const rd = await cmd({ cmd: 'read', arg: {} }); const at = await cmd({ cmd: 'attach', arg: {} });
    check('core: the CV the rules attached reaches the agent as attached, and form_attach_cv answers "already", never "no CV box"', rd?.page?.attached?.[0]?.file === 'Robin-Madeup-CV.pdf' && at?.ok === true && at.already === true && at.file === 'Robin-Madeup-CV.pdf', JSON.stringify({ a: rd?.page?.attached, at })); }

  // the agent starts: the core carries out its commands through a multi-step form, and Submit stays the person's
  reset({ startAnswer: () => ({ agent: true }) }); await br.goto(`${SITE}/harness?fx=${encodeURIComponent('/fx/step1')}`);
  await waitRep(r => r.state === 'sending' && /Your agent/.test(r.reason || ''));
  const s1 = await cmd({ cmd: 'read', arg: {} });
  check('core, agent on: Lookout is told "your agent is filling it", the page line says so, and a read comes back with ids per frame', s1?.page?.fields?.length === 3 && /^0\.f\d+$/.test(s1.page.fields[0].id) && /Your agent is filling/.test(await inTab(`return d.querySelector('#lookout-banner')?.textContent || '';`)), JSON.stringify(s1).slice(0, 200));
  const cont = s1.page.buttons.find(b => /Continue/.test(b.text));
  const s2 = await cmd({ cmd: 'press', arg: { id: cont.id, allowSubmit: false } });
  await sleep(1200);
  const s3 = await cmd({ cmd: 'wait', arg: { ms: 8000 } });
  check('core: Continue pressed, the next step loads, and the extension\'s own rules stay out of it (no second start, no report of its own)', s2?.pressed === true && /step2$/.test(s3?.page?.url || '') && s3.page.fields.some(f => /Why this role/.test(f.label)) && LK.starts.length === 1, JSON.stringify({ s2, url: s3?.page?.url, starts: LK.starts.length }));
  const why = s3.page.fields.find(f => /Why this role/.test(f.label));
  const s4 = await cmd({ cmd: 'fill', arg: { items: [{ id: why.id, value: 'I like building data tools.' }] } });
  const subm = s3.page.buttons.find(b => b.kind === 'submit');
  const s5 = await cmd({ cmd: 'press', arg: { id: subm.id, allowSubmit: false, whyNot: 'Ask me first is on: the person presses Submit.' } });
  check('core, Ask me first: the answer is filled; Submit is refused and the form is not sent', s4?.results?.[0]?.ok && s5?.pressed === false && /person presses Submit/.test(s5.why) && /Why this role/.test(await inTab(`return d.body.innerText;`)), JSON.stringify({ s4, s5 }));
  LK.session = { ...LK.session, mayPressSubmit: true };
  const s6 = await cmd({ cmd: 'press', arg: { id: subm.id, allowSubmit: true } });
  check('core, Apply for me: Submit is pressed and the confirmation is seen', s6?.pressed === true && s6.after?.sent === true, JSON.stringify(s6));
  await cmd({ cmd: 'finish', arg: { state: 'sent' } }); LK.session = null;

  // a code asked for after Submit, on the form itself: the person types it, and Lookout presses Submit (a real form stuck here on 2026-12-23)
  const typeCode = (v, n = 8) => inTab(`const b = [...d.querySelectorAll('[id^=security-input]')]; b.forEach((x, i) => { x.value = i < ${n} ? ${JSON.stringify(v)}[i] : ''; x.dispatchEvent(new win.Event('input', { bubbles: true })); }); return b.length;`);
  const line = () => inTab(`return d.querySelector('#lookout-banner')?.textContent || '';`);
  reset({ startAnswer: () => ({ agent: true }), apps: [{ ...APP1('coded'), mode: 'send' }] }); await br.goto(`${SITE}/harness?fx=${encodeURIComponent('/fx/coded')}`);
  await waitRep(r => r.state === 'sending' && /Your agent/.test(r.reason || '')); LK.session = { ...LK.session, mayPressSubmit: true };
  { const g0 = await cmd({ cmd: 'read', arg: {} }); const sb = g0.page.buttons.find(b => b.kind === 'submit');
    await cmd({ cmd: 'press', arg: { id: sb.id, allowSubmit: true } }); const g1 = await cmd({ cmd: 'read', arg: {} });
    check('core: the form asks for a code after Submit: it is the person\'s turn, and the page line says so at that moment', !g0.page.gates.length && g1.page.gates.join() === 'code' && /Enter the code you were sent on this page, then Lookout carries on by itself/.test(await line()), JSON.stringify({ g: g1.page.gates, l: await line() }));
    await typeCode('WRONG123', 5); const half = await cmd({ cmd: 'wait', arg: { gate: true, ms: 5000 } });
    const early = await cmd({ cmd: 'press', arg: { id: sb.id, allowSubmit: true } });
    check('core: with part of the code typed it still waits, and Submit is not pressed', half?.settled === false && early?.refused === true && (await inTab('return win.__sent;')) === 1, JSON.stringify({ s: half?.settled, early }));
    await typeCode('WRONG123'); const full = await cmd({ cmd: 'wait', arg: { gate: true, ms: 15000 } }); const b2 = full.page.buttons.find(b => b.kind === 'submit');
    check('core: the whole code typed: Lookout\'s turn again, the line says so, and the code itself is not in what the agent reads', full?.settled === true && !full.page.gates.length && /Your agent is filling/.test(await line()) && !/WRONG123|"value":"W"/.test(JSON.stringify(full)), JSON.stringify({ s: full?.settled, g: full?.page?.gates, l: await line() }));
    await cmd({ cmd: 'press', arg: { id: b2.id, allowSubmit: true } }); await sleep(2600); const g2 = await cmd({ cmd: 'read', arg: {} });
    check('core: a refused code: pressed once with it, then the person\'s turn again, never the same code twice', (await inTab('return win.__sent;')) === 2 && g2.page.gates.join() === 'code' && /Enter the code/.test(await line()), JSON.stringify({ g: g2.page.gates, n: await inTab('return win.__sent;') }));
    // the agent gave up waiting; the person types the right code later: the agent is started again by itself
    const n0 = LK.starts.length; await cmd({ cmd: 'finish', arg: { state: 'needs', kind: 'code', reason: 'Enter the code.' } }); LK.session = null; await sleep(800); await typeCode('AB12CD34');
    const t2 = Date.now(); while (Date.now() - t2 < 25000 && LK.starts.length === n0) await sleep(200);
    check('core: the code typed after the agent had stopped waiting: Lookout starts it again by itself', LK.starts.length === n0 + 1 && LK.starts.at(-1).reason === 'gate', JSON.stringify(LK.starts.map(s => s.reason)));
    LK.session = { ...LK.session, mayPressSubmit: true }; const g3 = await cmd({ cmd: 'read', arg: {} }); const done3 = await cmd({ cmd: 'press', arg: { id: g3.page.buttons.find(b => b.kind === 'submit')?.id, allowSubmit: true } });
    check('core: ...and Submit goes through with it', done3?.pressed === true && done3.after?.sent === true, JSON.stringify(done3)); await cmd({ cmd: 'finish', arg: { state: 'sent' } }); LK.session = null; }

  // a sign-in in the middle: the agent finished "needs"; once the person is through, the agent is started again ("gate")
  reset({ startAnswer: () => ({ agent: true }) }); await br.goto(`${SITE}/harness?fx=${encodeURIComponent('/fx/step1')}`);
  await waitRep(r => r.state === 'sending' && /Your agent/.test(r.reason || ''));
  await cmd({ cmd: 'finish', arg: { state: 'needs', kind: 'signin', reason: 'Sign in on the page.' } }); LK.session = null;
  await br.js(`document.querySelector('#site').src = '/fx/login'; return 1;`);
  // (the agent already told Lookout it needs a sign-in, so the extension shows the line on the page without a second report)
  let gate = false; for (let i = 0; i < 60 && !gate; i++) { gate = /Sign in on this page/.test(await inTab(`return d.querySelector('#lookout-banner')?.textContent || '';`)); if (!gate) await sleep(250); }
  const gateRefused = await (async () => { LK.session = { id: 's2', apId: 'ap1', tabId: 1, bound: true, mayPressSubmit: false }; await br.js('window.__core.handsLoop(); return 1;'); const o = await cmd({ cmd: 'fill', arg: { items: [{ id: '0.f1', value: 'x' }] } }); LK.session = null; return o; })();
  check('core: on a sign-in page it says so to Lookout and on the page, and any command to set or press is refused while it is up', gate && gateRefused?.refused === true && /never signs in/.test(gateRefused.why) && (await inTab(`return d.querySelector('#p').value;`)) === '', JSON.stringify(gateRefused));
  await br.js(`document.querySelector('#site').src = '/fx/step1'; return 1;`); // the person signed in
  const t1 = Date.now(); while (Date.now() - t1 < 20000 && LK.starts.length < 2) await sleep(200);
  check('core: once the person is through the sign-in, Lookout is asked to start the agent again (reason "gate")', LK.starts.length >= 2 && LK.starts[LK.starts.length - 1].reason === 'gate', JSON.stringify(LK.starts.map(s => s.reason)));
  check('no page threw an error', !br.errors.length, br.errors.slice(0, 3).join(' / '));
} catch (e) {
  check('the test run itself', false, e.stack?.split('\n').slice(0, 4).join(' | '));
} finally {
  try { await br?.close(); } catch { }
  try { site?.close(); } catch { }
  await server.stop(); await removeDir(dir); fs.rmSync(FAKE_LOG, { force: true });
}
process.exitCode = done() ? 1 : 0;
