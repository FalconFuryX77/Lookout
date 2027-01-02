// The agent connector: mcp/server.mjs spoken to over stdio with real MCP messages, against the test scanner on
// made-up data; and `lookout connect` against a temporary home folder with made-up agent configs. Nothing here touches
// this computer's real agent settings, the real data, or the internet.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { recorder, startServer, api, sleep, testPort, removeDir, APP } from './lib.mjs';
import { makeData } from './fixture.mjs';
import { readDoc } from '../src/resume.mjs';
import { findBrowsers } from '../src/browser.mjs';
import { openBrowser as openReader, pickBrowser } from '../src/browser.mjs';
import { printCv } from '../src/cv.mjs';

const { check, note, done } = recorder('Agent connector (MCP over stdio, made-up data)');
// the stand-in agent program (never the real one), and the tuning scheduler looking every 1.5 seconds (it starts a run
// only once a test switches Let Lookout start your agent on)
process.env.LOOKOUT_AGENT_PROGRAM = path.join(APP, 'tests', 'fake-agent.mjs'); process.env.LOOKOUT_TUNING_TICK_MS = '1500';
// a form Lookout opened for the browser extension "did not finish loading" after 8 seconds here, not 3 minutes (src/applysend.mjs)
process.env.LOOKOUT_TEST_OPEN_LIMIT_MS = '8000';
const FAKE_LOG = path.join(os.tmpdir(), `lookout-mcp-fake-agent-${process.pid}.log`); fs.rmSync(FAKE_LOG, { force: true }); process.env.LOOKOUT_FAKE_LOG = FAKE_LOG;
const { dir, ids } = await makeData();
const server = await startServer(dir, testPort(), { env: { LOOKOUT_EXIT_KEY: 'made-up-exit-key' } });
const B = server.url; const PORT = Number(new URL(B).port);
const PERSON = { name: 'Robin Madeup', email: 'robin.madeup@example.com', phone: '+91 98765 43210', github: 'https://github.example/robin-madeup', linkedin: 'https://linkedin.example/in/robin-madeup', portfolio: 'https://robin.example' };
const SECRET_BITS = [PERSON.email, PERSON.phone, 'Robin Madeup', 'robin-madeup', 'robin.example'];

/** A request as a program on this computer makes it (node:http: no Origin or Sec-Fetch headers, unlike fetch). */
const raw = (method, p, body, headers = {}) => new Promise(resolve => {
  const s = body ? JSON.stringify(body) : '';
  const req = http.request({ host: '127.0.0.1', port: PORT, method, path: p, headers: { host: `127.0.0.1:${PORT}`, ...(body ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(s) } : {}), ...headers } }, res => { let t = ''; res.on('data', c => { t += c; }); res.on('end', () => { let d = t; try { d = JSON.parse(t); } catch { } resolve({ status: res.statusCode, data: d }); }); });
  req.on('error', e => resolve({ status: 0, data: e.message })); req.end(s || undefined);
});

/** Start mcp/server.mjs and speak JSON-RPC to it, one message per line. */
function mcp(env = {}) {
  const proc = spawn(process.execPath, [path.join(APP, 'mcp', 'server.mjs')], { cwd: os.tmpdir(), env: { ...process.env, LOOKOUT_PORT: String(PORT), ...env }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  const lines = []; const waiters = new Map(); let buf = ''; let errText = ''; let id = 0;
  proc.stdout.setEncoding('utf8'); proc.stderr.setEncoding('utf8');
  proc.stdout.on('data', c => { buf += c; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); lines.push(line); let m = null; try { m = JSON.parse(line); } catch { } if (m && waiters.has(m.id)) { waiters.get(m.id)(m); waiters.delete(m.id); } else if (m && m.id === null && waiters.has('null')) { waiters.get('null')(m); waiters.delete('null'); } } });
  proc.stderr.on('data', c => { errText += c; });
  const write = s => proc.stdin.write(s + '\n');
  const rpc = (method, params, timeout = 60000) => { const n = ++id; return new Promise(resolve => { const t = setTimeout(() => { waiters.delete(n); resolve({ timeout: true }); }, timeout); waiters.set(n, m => { clearTimeout(t); resolve(m); }); write(JSON.stringify({ jsonrpc: '2.0', id: n, method, ...(params === undefined ? {} : { params }) })); }); };
  const rawLine = (s, key = 'null') => new Promise(resolve => { const t = setTimeout(() => resolve({ timeout: true }), 10000); waiters.set(key, m => { clearTimeout(t); resolve(m); }); write(s); });
  const notify = (method, params) => write(JSON.stringify({ jsonrpc: '2.0', method, ...(params ? { params } : {}) }));
  const call = async (name, args = {}) => { const r = await rpc('tools/call', { name, arguments: args }, 120000); return { r, err: !!r.result?.isError, text: r.result?.content?.[0]?.text || '', data: r.result?.structuredContent, id }; };
  const close = async () => { try { proc.stdin.end(); } catch { } for (let i = 0; i < 40 && proc.exitCode === null; i++) await sleep(100); if (proc.exitCode === null) proc.kill(); return proc.exitCode; };
  return { proc, lines, rpc, rawLine, notify, call, close, stderr: () => errText };
}
const INIT = { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test-agent', title: 'Test Agent', version: '1.0' } };
const MODERN = v => ({ 'io.modelcontextprotocol/protocolVersion': v, 'io.modelcontextprotocol/clientInfo': { name: 'modern-test', version: '1' }, 'io.modelcontextprotocol/clientCapabilities': {} });

// A JSON Schema check of the shapes a tool's inputSchema uses (2020-12, the MCP default): known keywords only, valid
// types, required names that are properties, and the same for every nested schema.
const KEYWORDS = new Set(['type', 'properties', 'required', 'additionalProperties', 'items', 'enum', 'minimum', 'maximum', 'minLength', 'maxLength', 'minItems', 'maxItems', 'description', 'title', 'default', '$schema']);
function schemaProblems(s, at = '') {
  const out = [];
  if (!s || typeof s !== 'object' || Array.isArray(s)) return [`${at}: not an object`];
  for (const k of Object.keys(s)) if (!KEYWORDS.has(k)) out.push(`${at}: unknown keyword ${k}`);
  if (s.$schema !== undefined && s.$schema !== 'https://json-schema.org/draft/2020-12/schema') out.push(`${at}: $schema`);
  if (s.type !== undefined && !['object', 'array', 'string', 'integer', 'number', 'boolean', 'null'].includes(s.type)) out.push(`${at}: type ${s.type}`);
  if (s.enum !== undefined && (!Array.isArray(s.enum) || !s.enum.length)) out.push(`${at}: enum`);
  for (const k of ['minimum', 'maximum', 'minLength', 'maxLength', 'minItems', 'maxItems']) if (s[k] !== undefined && typeof s[k] !== 'number') out.push(`${at}: ${k}`);
  if (s.required !== undefined) { if (!Array.isArray(s.required)) out.push(`${at}: required`); else for (const r of s.required) if (!s.properties || !(r in s.properties)) out.push(`${at}: required ${r} is not a property`); }
  if (s.additionalProperties !== undefined && typeof s.additionalProperties !== 'boolean') out.push(...schemaProblems(s.additionalProperties, `${at}.additionalProperties`));
  if (s.properties) for (const [k, v] of Object.entries(s.properties)) out.push(...schemaProblems(v, `${at}.${k}`));
  if (s.items) out.push(...schemaProblems(s.items, `${at}[]`));
  return out;
}

let A, B2;
const homes = [];
try {
  // ---------------------------------------------------------------- the made-up person, and the key
  await api(B, '/api/settings', { profile: { ...PERSON, headline: 'Computer science student', skills: ['Python', 'SQL', 'Docker', 'TypeScript', 'React', 'Git'], yearsExp: 0, degree: 'Bachelor', gradYear: 2027,
    experience: ['Software Engineering Intern, Quillfeather Labs (May 2025 - Jul 2025): built a Python service loading 2 million rows a day into PostgreSQL'],
    projects: ['Campus Market (2026) · FastAPI, React, Docker; used by 300 students'], education: ['B.Tech Computer Science, Example Institute, 2023-2027'] } });
  const web = await raw('POST', '/api/connect/key', {}, { origin: B });
  const web2 = await raw('GET', '/api/agent/hello', null, { 'sec-fetch-site': 'same-origin', authorization: 'Bearer x' });
  check('a web page cannot get the agent key or reach the agent routes (Origin or Sec-Fetch headers are refused)', web.status === 403 && web2.status === 403, `${web.status} ${web2.status}`);
  const k = await raw('POST', '/api/connect/key', {});
  const KEY = k.data?.key;
  check('the connect command gets the agent key from this computer, and contact details start on (decided 2026-12-11; the person can switch them off)', k.status === 200 && typeof KEY === 'string' && KEY.length >= 20 && k.data.contactDetails === true);
  const metaKeys = JSON.stringify((await api(B, '/api/meta')).data);
  check('the agent key is not in /api/meta', !metaKeys.includes(KEY) && !metaKeys.includes('agentKey'));
  const before = (await api(B, '/api/connect')).data;
  check('before any agent has used the key, Lookout says "not connected", and gives the command that works here', before.connected === false && before.command.includes(path.join(APP, 'bin', 'lookout.mjs')) && before.command.includes(`--port ${PORT}`) && before.intended === 'npx lookout connect', before.command);

  // ---------------------------------------------------------------- the protocol
  A = mcp({ LOOKOUT_AGENT_KEY: KEY });
  const ping0 = await A.rpc('ping');
  check('ping is answered before initialize, with an empty result', ping0.result && Object.keys(ping0.result).length === 0, JSON.stringify(ping0));
  const early = await A.rpc('tools/list', {});
  check('a request before initialize (and with no protocol version in _meta) is refused', early.error?.code === -32600, JSON.stringify(early.error));
  const init = await A.rpc('initialize', INIT);
  const r0 = init.result || {};
  check('initialize: answers the version asked (2025-11-25), with serverInfo, instructions and the tools, prompts and resources capabilities', r0.protocolVersion === '2025-11-25' && r0.serverInfo?.name === 'lookout' && typeof r0.serverInfo.version === 'string' && r0.capabilities?.tools && r0.capabilities?.prompts && r0.capabilities?.resources && /get_apply_rules/.test(r0.instructions || '') && !('resultType' in r0), JSON.stringify(r0).slice(0, 300));
  A.notify('notifications/initialized');
  const lt = await A.rpc('tools/list', {});
  const tools = lt.result?.tools || [];
  const names = tools.map(t => t.name);
  const WANT = ['for_you', 'search_roles', 'get_role', 'get_company', 'get_profile', 'get_contact_details', 'save_evaluation', 'get_cv_brief', 'get_cv_template', 'save_cv', 'cv_picks', 'save_cover_letter', 'save_answers', 'prepare_application', 'get_apply_rules', 'record_application', 'set_stage', 'add_note', 'render_cv_pdf', 'reputation_requests', 'get_reputation_brief', 'save_reputation', 'get_tuning_brief', 'save_tuning_review', 'get_playbook'];
  check('tools/list has every tool, once, with a name, title and description', WANT.every(n => names.includes(n)) && new Set(names).size === names.length && tools.every(t => /^[A-Za-z0-9_.-]{1,128}$/.test(t.name) && t.description?.length > 40 && t.title) && !lt.result.nextCursor, names.join(', '));
  const GONE = ['roles_to_judge', 'submit_verdicts', 'get_resume_check', 'save_resume_check'];
  // 35: the 30 before, the tuning review's two, and the CV brief, the CV template and the picks for one role's CV; 43 since 2026-12-13 with the eight form tools (src/formhands.mjs)
  check('no tool judges roles or reads the résumé: the 35 tools are exactly these (R-4.7-10, R-4.4; the tuning review\'s two tools added, R-4.7-06; the CV work\'s three; the eight form tools)', names.length === 43 && GONE.every(n => !names.includes(n)) && !/judge|verdicts|résumé reading|resume_check/i.test(tools.map(t => `${t.name} ${t.description}`).join(' ').replace(/one-word suggestion/g, '')), names.join(', '));
  const probs = tools.flatMap(t => schemaProblems(t.inputSchema, t.name).concat(t.inputSchema?.type === 'object' ? [] : [`${t.name}: not type object`]));
  check('...and every input schema is valid JSON Schema (2020-12 keywords, types, required names that exist)', probs.length === 0, probs.slice(0, 5).join('; '));
  const bad1 = await A.rawLine('{"jsonrpc":"2.0","id":7,"method":');
  check('a line that is not JSON gets a parse error (-32700, id null)', bad1.error?.code === -32700 && bad1.id === null, JSON.stringify(bad1));
  const bad2 = await A.rawLine('[{"jsonrpc":"2.0","id":8,"method":"ping"}]');
  check('a batch is refused (-32600): not part of these revisions', bad2.error?.code === -32600, JSON.stringify(bad2));
  const bad3 = await A.rpc('no/such/method', {});
  const bad4 = await A.rpc('tools/call', { name: 'no_such_tool', arguments: {} });
  const bad5 = await A.rpc('tools/list', { cursor: 'abc' });
  check('unknown method -32601; unknown tool -32602; a cursor it never gave -32602', bad3.error?.code === -32601 && bad4.error?.code === -32602 && /Unknown tool/.test(bad4.error.message) && bad5.error?.code === -32602, JSON.stringify([bad3.error, bad4.error, bad5.error]));
  const bad6 = await A.call('get_role', {});
  const bad7 = await A.call('search_roles', { work_mode: 'Moon' });
  check('wrong arguments are a tool error the model can read (isError), not a protocol error', bad6.err && /role_id is required/.test(bad6.text) && bad7.err && /one of: Remote, Hybrid, On-site/.test(bad7.text), `${bad6.text} | ${bad7.text}`);

  // other revisions: the version negotiation
  B2 = mcp({ LOOKOUT_AGENT_KEY: KEY });
  const old = await B2.rpc('initialize', { ...INIT, protocolVersion: '2025-06-18' });
  const C = mcp({ LOOKOUT_AGENT_KEY: KEY });
  const future = await C.rpc('initialize', { ...INIT, protocolVersion: '2099-01-01' });
  check('initialize with an older version it supports answers that version; with one it does not know, its own latest', old.result?.protocolVersion === '2025-06-18' && future.result?.protocolVersion === '2025-11-25', `${old.result?.protocolVersion} ${future.result?.protocolVersion}`);
  const disc = await C.rpc('server/discover', { _meta: MODERN('2026-07-28') });
  check('modern (2026-07-28): server/discover gives the supported versions, capabilities and serverInfo in _meta', disc.result?.resultType === 'complete' && disc.result.supportedVersions?.includes('2026-07-28') && disc.result.supportedVersions.includes('2025-11-25') && disc.result.capabilities?.tools && disc.result._meta?.['io.modelcontextprotocol/serverInfo']?.name === 'lookout', JSON.stringify(disc.result || disc.error).slice(0, 240));
  const unsup = await C.rpc('tools/list', { _meta: MODERN('1900-01-01') });
  check('modern: a version it does not support is error -32022 with what it supports and what was asked', unsup.error?.code === -32022 && unsup.error.data?.requested === '1900-01-01' && unsup.error.data?.supported?.includes('2026-07-28'), JSON.stringify(unsup.error));
  const modernList = await C.rpc('tools/list', { _meta: MODERN('2026-07-28') });
  check('modern: tools/list with the version in _meta works without a handshake, and says resultType complete', modernList.result?.resultType === 'complete' && modernList.result.tools?.length === tools.length);
  await C.close();

  // ---------------------------------------------------------------- Lookout not running, and the key
  const D = mcp({ LOOKOUT_AGENT_KEY: KEY, LOOKOUT_PORT: String(testPort() + 700) });
  await D.rpc('initialize', INIT); const off = await D.call('for_you');
  check('with Lookout not running, a tool answers in one plain sentence saying to start it', off.err && /^Lookout is not running on this computer: start it/.test(off.text) && off.text.split('. ').length <= 2, off.text);
  await D.close();
  const E = mcp({ LOOKOUT_AGENT_KEY: 'wrong-key-0000000000000000' }); await E.rpc('initialize', INIT); const wrong = await E.call('get_profile');
  const F = mcp({ LOOKOUT_AGENT_KEY: '' }); await F.rpc('initialize', INIT); const none = await F.call('get_profile');
  check('a wrong agent key and a missing one are refused, saying to run lookout connect again', wrong.err && /does not know this agent key/.test(wrong.text) && none.err && /no agent key/.test(none.text), `${wrong.text} | ${none.text}`);
  await E.close(); await F.close();

  // ---------------------------------------------------------------- finding
  const fy = await A.call('for_you', { per: 5 });
  const fy2 = await A.call('for_you', { per: 5, page: 2 });
  check('for_you: fits and close calls, each with its outcome and the skills sentence, paged, with a total (no silent cap)', !fy.err && fy.data.total > 10 && fy.data.roles.length === 5 && fy.data.pages === Math.ceil(fy.data.total / 5) && fy.data.more === true && fy2.data.roles.every(r => !fy.data.roles.some(x => x.id === r.id)) && fy.data.roles.every(r => ['fit', 'close call'].includes(r.outcome) && r.facts?.skills?.line && (r.outcome === 'fit' || r.why?.length)) && fy.data.fits + fy.data.closeCalls >= fy.data.total, `${fy.data?.total} total, ${fy.data?.pages} pages`);
  check('for_you: no verdict, score or match number anywhere, and the note says a close call must be read first', !/"verdict"|"score"|"match"|"judged"|Not judged/.test(fy.text) && /close call: one fact is open/i.test(fy.data.note || ''), (fy.data.note || '').slice(0, 160));
  const sr = await A.call('search_roles', { text: 'python', per: 3 });
  const srRemote = await A.call('search_roles', { work_mode: 'Remote', per: 100 });
  check('search_roles: text, paged with a total; a work-mode filter keeps only that mode; each role with its outcome', !sr.err && sr.data.total >= 3 && sr.data.roles.length === 3 && sr.data.pages >= 1 && srRemote.data.roles.every(r => r.workMode === 'Remote') && sr.data.roles.every(r => ['fit', 'close call', 'set aside', 'not open'].includes(r.outcome)), `${sr.data?.total} python, ${srRemote.data?.total} remote`);
  const srAll = await A.call('search_roles', { per: 100 }); const rank = { fit: 0, 'close call': 1, 'set aside': 2, 'not open': 3 };
  const firstAside = srAll.data.roles.findIndex(r => rank[r.outcome] >= 2);
  check('search_roles: ordered by the For you key (R-4.6-16): fits and close calls before any role set aside', firstAside > 0 && srAll.data.roles.slice(firstAside).every(r => rank[r.outcome] >= 2), srAll.data.roles.map(r => r.outcome).join(','));
  const role = await A.call('get_role', { role_id: ids.rich });
  const rd = role.data || {};
  check('get_role: the full posting, where it was found, the application link, funding with its source, published contacts with their pages', !role.err && rd.description?.length > 200 && rd.foundOn?.length && rd.applicationLink?.startsWith('https://') && rd.company?.latestFunding?.source?.startsWith('https://news.example/') && rd.company.contacts.emails.some(e => e.sourcePage) && rd.company.contacts.founders.every(f => f.sources.length), JSON.stringify(rd.company?.latestFunding));
  const co = await A.call('get_company', { name: 'Quillfeather Labs', per: 2 });
  check('get_company: rounds each with its source, and its open roles paged with a total', !co.err && co.data.fundingRounds.every(f => f.source) && co.data.openRoles.total >= 6 && co.data.openRoles.roles.length === 2 && co.data.openRoles.pages >= 3);

  // ---------------------------------------------------------------- the person
  const prof = await A.call('get_profile');
  check('get_profile: skills, experience, projects, entry ids for CV lines, the fit profile and the limits', !prof.err && prof.data.skills.includes('Python') && prof.data.entries.some(e => e.id === 'experience:0') && prof.data.fitProfile?.level && prof.data.howRolesAreChosen?.limits?.yearsAbove === 0 && prof.data.howRolesAreChosen.factsRead?.languages?.length && !('whoDecides' in prof.data.howRolesAreChosen), JSON.stringify(prof.data.howRolesAreChosen));
  check('get_profile carries no name, email, phone or links', SECRET_BITS.every(s => !prof.text.includes(s)), SECRET_BITS.filter(s => prof.text.includes(s)).join(', '));
  await api(B, '/api/settings', { agentContact: false }); // the person switches it off
  const cd0 = await A.call('get_contact_details');
  check('get_contact_details is refused once the person switches it off, and the refusal says why', cd0.err && /has switched off/.test(cd0.text) && /in their name/.test(cd0.text) && SECRET_BITS.every(s => !cd0.text.includes(s)), cd0.text.slice(0, 160));

  // ---------------------------------------------------------------- no judging (Lookout's rules decide every role)
  const fit0 = (await api(B, '/api/fit')).data;
  check('the window\'s How roles are chosen has no "Who decides" any more, and says the agent is connected', fit0.agent?.name === 'Test Agent' && !('mode' in fit0) && !('chooser' in fit0) && fit0.person && typeof fit0.person.yearsAbove === 'number', JSON.stringify([fit0.agent, fit0.mode, fit0.chooser]));
  const gone = await A.rpc('tools/call', { name: 'roles_to_judge', arguments: {} });
  check('roles_to_judge is gone: calling it is an unknown tool', gone.error?.code === -32602 && /Unknown tool/.test(gone.error.message), JSON.stringify(gone.error));
  const r1 = fy.data.roles.find(r => r.outcome === 'fit') || fy.data.roles[0];
  const r2 = (await A.call('search_roles', { per: 100 })).data.roles.find(r => r.outcome === 'set aside');

  // ---------------------------------------------------------------- writing
  const evNo = await A.call('save_evaluation', { role_id: ids.rich, verdict: 'apply', fit: ['Python and SQL, both named, are on the profile.'], company_signs: [{ text: 'Raised a Series A', source_url: '' }], listing_real: { verdict: 'looks real' } });
  const ev = await A.call('save_evaluation', { role_id: ids.rich, verdict: 'apply', summary: 'An internship that asks for no experience.', fit: ['Python and SQL, both named, are on the profile.'], pay: 'not stated', company_signs: [{ text: 'Raised a Series A', source_url: 'https://news.example/quillfeatherlabs-raises' }], red_flags: [], listing_real: { verdict: 'looks real', why: 'On its own careers site.' } });
  check('save_evaluation refuses a sign about the company without its source page, and saves one with it', evNo.err && /source/.test(evNo.text) && !ev.err && /Written by your agent \(Test Agent\)/.test(ev.data.label), evNo.text.slice(0, 120));
  const cv = await A.call('save_cv', { role_id: ids.rich, sections: [
    { heading: 'Experience', lines: [{ text: 'Built a Python service that loads 2 million rows a day into PostgreSQL', from: 'experience:0' }, { text: 'Led a team of four on the payments dashboard', from: 'experience:0' }] },
    { heading: 'Projects', lines: [{ text: 'Campus Market: FastAPI and React, used by 300 students', from: 'projects:0' }] },
    { heading: 'Skills', lines: [{ text: 'Python, SQL, Docker', from: 'skills' }] }] });
  check('save_cv flags a line that is not on the profile ("Not found on your profile: remove or confirm") and traces the rest', !cv.err && cv.data.lines === 4 && cv.data.flagged.length === 1 && /team of four/.test(cv.data.flagged[0].text) && /Not found on your profile: remove or confirm/.test(cv.data.flagged[0].why), JSON.stringify(cv.data?.flagged));
  const brs = (await findBrowsers()).filter(b => b.usable);
  if (!brs.length) note('render_cv_pdf', 'skipped: no Chrome, Edge or other Chromium browser is installed here');
  else {
    const pdf = await A.call('render_cv_pdf', { role_id: ids.rich });
    const file = pdf.data?.path; const bytes = file && fs.existsSync(file) ? fs.readFileSync(file) : null;
    const txt = bytes ? (t => typeof t === 'string' ? t : t.text)(readDoc(bytes, 'cv.pdf')) : '';
    check('render_cv_pdf makes a one-page PDF whose text has a traced line and not the flagged one', !pdf.err && bytes && bytes.slice(0, 5).toString() === '%PDF-' && pdf.data.pages === 1 && /Built a Python service/.test(txt.replace(/\s+/g, ' ')) && !/team of four/.test(txt) && /left out/.test(pdf.data.leftOut + pdf.data.contactDetails), `${pdf.text.slice(0, 160)} | ${txt.replace(/\s+/g, ' ').slice(0, 120)}`);
    check('...and with contact details off, the agent\'s PDF has no name, email or phone in it', bytes && SECRET_BITS.every(s => !txt.includes(s)));
    check('...in Lookout\'s data folder', file && path.resolve(file).startsWith(path.resolve(dir)));
  }
  const cl = await A.call('save_cover_letter', { role_id: ids.rich, text: 'Dear Quillfeather Labs team, I would like to apply for the Software Engineering Intern role. Your posting asks for Python and SQL, which I used at Quillfeather Labs.' });
  const ans = await A.call('save_answers', { role_id: ids.rich, answers: [{ question: 'Why do you want to work here?', answer: 'Your team builds the tools I used in my internship.', source: 'experience:0' }, { question: 'What is your notice period?', answer: '', source: 'needs you' }] });
  check('save_cover_letter and save_answers are kept for the role; an answer the profile cannot give is marked as needing the person', !cl.err && cl.data.words > 20 && !ans.err && ans.data.answers === 2 && ans.data.needPerson === 1);
  { const de = 'Sehr geehrte Damen und Herren, ich bewerbe mich auf die Stelle in Ihrem Team. Ich habe mit Python und SQL gearbeitet und freue mich auf ein Gespräch mit Ihnen über die Aufgaben und das Team.';
    const no = await A.call('save_cover_letter', { role_id: ids.rich, text: de }); const noA = await A.call('save_answers', { role_id: ids.rich, answers: [{ question: 'Warum wir?', answer: de, source: 'experience:0' }] }); const gr = await A.call('get_role', { role_id: ids.rich });
    check('a letter or an answer in a language the person does not list is refused, and get_role names the language to write in', no.err && /written in German/.test(no.text) && noA.err && /written in German/.test(noA.text) && gr.data.writeIn?.language === 'English', `${no.text.slice(0, 200)} | ${noA.text.slice(0, 200)} | ${JSON.stringify(gr.data.writeIn)}`); }
  // form_seen: this agent read the form in its own browser (Approve is offered only for a form that was read, 2026-12-13)
  const prep = await A.call('prepare_application', { role_id: ids.rich, reason: 'Ask me first is on.', form_seen: true });
  const appr = (await api(B, '/api/approvals')).data;
  check('prepare_application puts the package in Approvals, with what was prepared and the reason', !prep.err && appr.waiting.length === 1 && appr.waiting[0].jobId === ids.rich && appr.waiting[0].reason === 'Ask me first is on.' && appr.waiting[0].made.includes('Tailored CV') && appr.waiting[0].made.includes('Cover letter') && appr.waiting[0].needs.length === 2, JSON.stringify(appr.waiting[0] || {}).slice(0, 300));
  const work = (await api(B, `/api/work/${encodeURIComponent(ids.rich)}`)).data.work;
  check('the role\'s work in the window: evaluation, CV, cover letter and answers, each labelled with the agent and the time', work.evaluation?.agent === 'Test Agent' && work.cv?.agent === 'Test Agent' && work.cv.counts.flagged === 1 && work.coverLetter?.at && work.answers?.items?.length === 2);

  // the extension: an approved package's answers for the form's page; and My details' starting values once paired
  const extKey = (await api(B, '/api/access')).data.extKey;
  const ext = (p, key = extKey) => raw('GET', p, null, { authorization: `Bearer ${key}` });
  const before0 = await ext(`/api/ext/prepared?url=${encodeURIComponent(appr.waiting[0].applyUrl)}`);
  await api(B, `/api/approvals/${appr.waiting[0].id}`, { action: 'approve' });
  { const gA = (await A.call('get_apply_rules', { role_id: appr.waiting[0].jobId })).data;
    check('an application the person approved may be filled and sent by the agent, even in Ask me first: get_apply_rules says so for that role only', gA.mayApplyNow === false && gA.forRole?.mayApplyNow === true && /approved this application in Approvals/.test(gA.forRole.why) && !!gA.forRole.approvedByPerson, JSON.stringify(gA.forRole).slice(0, 260)); }
  const pk = await ext(`/api/ext/prepared?url=${encodeURIComponent(appr.waiting[0].applyUrl + '/apply')}`);
  const pkNo = await ext(`/api/ext/prepared?url=${encodeURIComponent(appr.waiting[0].applyUrl)}`, 'wrong');
  const pkOther = await ext(`/api/ext/prepared?url=${encodeURIComponent('https://elsewhere.example/apply')}`);
  check('the extension gets an approved package\'s answers for the form\'s page (only answers that are ready, and the cover letter); nothing before approval, on another site, or without pairing', before0.data.prepared === null && pk.status === 200 && pk.data.prepared?.answers?.length === 1 && /tools I used/.test(pk.data.prepared.answers[0].answer) && /Quillfeather/.test(pk.data.prepared.coverLetter) && pkNo.status === 401 && pkOther.data.prepared === null, JSON.stringify(pk.data).slice(0, 200));
  const { preparedAssign, matchAnswer } = await import('../extension/fill-panel.js');
  const asg = preparedAssign([
    { key: 'q1', label: 'Why do you want to work at Quillfeather Labs?', cls: 'needs', kind: 'whyCompany', type: 'textarea' },
    { key: 'q2', label: 'Date of birth', cls: 'never', kind: 'dateOfBirth', type: 'text' },
    { key: 'q3', label: 'What is your notice period?', cls: 'fill', kind: 'noticePeriod', type: 'text' },
    { key: 'q4', label: 'Cover letter', cls: 'needs', kind: 'coverLetter', type: 'textarea' },
    { key: 'q5', label: 'Cover letter', cls: 'needs', kind: 'coverLetter', type: 'file' },
    { key: 'q6', label: 'Signature', cls: 'needs', kind: 'signature', type: 'text' },
    { key: 'q7', label: 'Anything else you would like us to know?', cls: 'needs', kind: 'whyCompany', type: 'textarea' }], pk.data.prepared);
  check('the extension fills only free-text questions from it: the matching question and a cover-letter text box; never a personal, "never", file or signature field, nor a question with no matching answer', Object.keys(asg).join() === 'q1,q4' && matchAnswer('Why us?', [{ question: 'Why do you want to work here?', answer: 'a' }, { question: 'Why this team?', answer: 'b' }]) === null, JSON.stringify(Object.keys(asg)));
  const hello = await ext('/api/ext/hello'); const helloNo = await ext('/api/ext/hello', 'wrong');
  check('/api/ext/hello gives My details\' starting values (email, phone, links, education, experience, degree, graduation year) only when paired', hello.data.profile?.email === PERSON.email && hello.data.profile.phone === PERSON.phone && hello.data.profile.github === PERSON.github && hello.data.profile.experience?.length === 1 && hello.data.profile.gradYear === 2027 && helloNo.data.paired === false && !JSON.stringify(helloNo.data).includes(PERSON.email));

  { const was = hello.data.profile; const set = await A.call('change_profile', { set: { mayWorkIn: ['Germany'], needsSponsorIn: ['Every other country', 'usa', 'Narnia'] } }); const now = (await ext('/api/ext/hello')).data.profile; const gp = (await A.call('get_profile')).data.workPermission;
    check('the extension and the agent get the countries the person may work in and those where they need sponsorship, as the profile has them (a name that is no country is not kept)', !set.err && now.workCountries.includes('Germany') && now.sponsorCountries.join() === 'Every other country,United States' && gp.mayWorkIn.includes('Germany') && gp.needsSponsorshipIn.join() === 'Every other country,United States', JSON.stringify([now.workCountries, now.sponsorCountries, set.text?.slice(0, 200)]));
    check('...and an approved application says which countries its role is in', Array.isArray(pk.data.prepared.countries), JSON.stringify(pk.data.prepared.countries));
    await A.call('change_profile', { set: { mayWorkIn: [], needsSponsorIn: [] } }); const back = (await ext('/api/ext/hello')).data.profile; check('...taken off again, they are gone', back.workCountries.join() === was.workCountries.join() && !back.sponsorCountries.length); }

  // ---------------------------------------------------------------- applying: the person's rules
  const rules = async (role_id) => (await A.call('get_apply_rules', role_id ? { role_id } : {})).data;
  const g0 = await rules(ids.rich);
  check('get_apply_rules: Ask me first by default; may not apply; says to prepare and stop (the one role approved above may be sent); lists when it always stops', g0.mode === 'Ask me first' && g0.mayApplyNow === false && /prepare_application/.test(g0.why) && g0.alwaysStop.some(s => /bot check/.test(s)) && g0.forRole?.mayApplyNow === true && !!g0.forRole.approvedByPerson && g0.limits.outcomeNeeded === 'fit' && !('minimumMatch' in g0.limits) && g0.limits.perDay === 5 && g0.limits.firstAlwaysToPerson === 0 && g0.limits.paused === false, JSON.stringify(g0).slice(0, 200));
  await api(B, '/api/settings', { applyMode: 'auto' });
  const g1a = await rules();
  check('...Apply for me sends from the first application: no first ones are held back unless the person sets a number', g1a.mode === 'Apply for me' && g1a.mayApplyNow === true && g1a.limits.firstAlwaysToPerson === 0, g1a.why);
  await api(B, '/api/settings', { applyFirstN: 10 });
  const g1 = await rules();
  check('...with the person\'s own number, the first 10 always come to the person', g1.mode === 'Apply for me' && g1.mayApplyNow === false && /first 10/.test(g1.why), g1.why);
  await api(B, '/api/settings', { applyFirstN: 0, applyMinScore: 0 });
  const g2 = await rules(r1.id); const g2b = await rules(r2.id);
  check('...with the first-N rule met, it may apply, but only to a role that fits by the rules (a role set aside: never)', g2.mayApplyNow === true && g2.forRole.mayApplyNow === true && g2.forRole.outcome === 'fit' && g2b.forRole.mayApplyNow === false && /set this role aside/.test(g2b.forRole.why), `${g2.forRole?.why} | ${g2b.forRole?.why}`);
  await api(B, '/api/settings', { applyMinScore: 101 }).then(r => check('...an old page sending the removed match minimum is not refused, and nothing is stored', r.status === 200));
  await api(B, '/api/settings', { applyPaused: true });
  const g3 = await rules(r1.id);
  check('...Pause stops it', g3.mayApplyNow === false && /paused/.test(g3.why) && g3.limits.paused === true);
  await api(B, '/api/settings', { applyPaused: false, applyDaily: 0 });
  const g4 = await rules(r1.id);
  check('...and so does the day\'s limit', g4.mayApplyNow === false && /limit/.test(g4.why));
  await api(B, '/api/settings', { applyDaily: 5 });

  // record_application: the extension's record shape
  const rec = await A.call('record_application', { role_id: r1.id, url: 'https://jobs.example/apply/123?gh_jid=55&session=secret', submitted: true, submitted_by: 'agent', system: 'Greenhouse', pages: [{ url: 'https://jobs.example/apply/123', fields: [
    { label: 'First name', kind: 'firstName', required: true, value: 'Robin', filled_by: 'agent' }, { label: 'Password', required: true, value: 'hunter2', filled_by: 'person' }, { label: 'Why us?', value: 'Your tools.', filled_by: 'agent' }, { label: 'Card number', value: '4111 1111 1111 1111', filled_by: 'person' }] }] });
  const recs = (await api(B, '/api/approvals')).data.record;
  const rr = recs.find(x => x.id === rec.data?.id) || {};
  const f = rr.pages?.[0]?.fields || [];
  check('record_application keeps the extension\'s record shape (pages of fields: label, kind, required, filled, value, recorded) and who submitted it', !rec.err && rr.submitted === true && rr.submittedBy === 'agent' && rr.site === 'jobs.example' && rr.pages.length === 1 && f.length === 4 && f.every(x => ['label', 'kind', 'required', 'filled', 'value', 'recorded'].every(k => k in x)) && f[0].kind === 'firstName' && f[0].filled === true && f[0].value === 'Robin', JSON.stringify(f[0]));
  check('...never keeps a password or a card number, and drops the address\'s session part', f[1].value === null && f[1].recorded === false && f[3].value === null && !JSON.stringify(rr).includes('hunter2') && !JSON.stringify(rr).includes('4111') && !rr.pages[0].url.includes('session'));
  check('...and a submitted application moves the role to Applied', (await api(B, '/api/meta')).data.tracking[r1.id]?.status === 'applied');
  const stg = await A.call('set_stage', { role_id: r1.id, stage: 'interview' });
  const nt = await A.call('add_note', { role_id: r1.id, text: 'Interview on Tuesday.' });
  const tr = (await api(B, '/api/meta')).data.tracking[r1.id];
  check('set_stage and add_note change the pipeline, the note marked as the agent\'s', !stg.err && !nt.err && tr.status === 'interview' && /Test Agent.*Interview on Tuesday/.test(tr.note), JSON.stringify(tr));

  // ---------------------------------------------------------------- contact details, once switched on
  await api(B, '/api/settings', { agentContact: true });
  const cd1 = await A.call('get_contact_details');
  check('once switched on, get_contact_details gives name, email, phone and links', !cd1.err && cd1.data.email === PERSON.email && cd1.data.phone === PERSON.phone && cd1.data.links.github === PERSON.github);
  check('...and what goes in a Website box: their own site, or their GitHub address when they have none', cd1.data.links.website === (PERSON.portfolio || PERSON.github), JSON.stringify(cd1.data.links));
  const again = await Promise.all([A.call('get_profile'), A.call('for_you', { per: 20 }), A.call('get_role', { role_id: ids.rich }), A.call('search_roles', { per: 4 }), A.call('get_apply_rules', {})]);
  check('...and still no other tool returns them', again.every(x => SECRET_BITS.every(s => !x.text.includes(s))), again.map(x => SECRET_BITS.filter(s => x.text.includes(s)).join('/')).join(','));
  const cdId = cd1.id;
  await api(B, '/api/settings', { agentContact: false });

  // ---------------------------------------------------------------- the CV's layout, and the person's own template
  const brs2 = (await findBrowsers()).filter(b => b.usable);
  if (!brs2.length) note('CV layout and template', 'skipped: no Chromium browser is installed here');
  else {
    const pdfText = file => { const b = file && fs.existsSync(file) ? fs.readFileSync(file) : null; return { b, t: b ? readDoc(b, 'cv.pdf').text.replace(/\s+/g, ' ') : '', uris: b ? [...new Set([...b.toString('latin1').matchAll(/\/URI\s*\(([^)]*)\)/g)].map(m => m[1]))] : [] }; };
    const order = (t, words) => { const low = t.toLowerCase(); const at = words.map(w => low.indexOf(w.toLowerCase())); return at.every((v, i) => v >= 0 && (i === 0 || v > at[i - 1])); };
    await api(B, '/api/settings', { profile: { ...PERSON, headline: 'Computer science student', skills: ['Python', 'SQL', 'Docker', 'TypeScript', 'React', 'Git'], yearsExp: 0, degree: 'Bachelor', gradYear: 2027, otherLinks: ['https://campus-market.example/'],
      experience: ['Software Engineering Intern, Quillfeather Labs (May 2025 - Jul 2025): built a Python service loading 2 million rows a day into PostgreSQL'],
      projects: ['Campus Market (2026) · FastAPI, React, Docker; used by 300 students'], education: ['B.Tech Computer Science, Example Institute, 2023-2027'] } });
    const SECTIONS = [
      { heading: 'Skills', lines: [{ text: 'Languages: Python, SQL, TypeScript', from: 'skills' }, { text: 'Tools: Docker, Git', from: 'skills' }] },
      { heading: 'Projects', groups: [{ title: 'Campus Market', from: 'projects:0', detail: 'FastAPI, React, Docker', dates: '2026', link: 'https://campus-market.example/' }], lines: [{ text: 'Used by 300 students', from: 'projects:0', group: 'Campus Market' }] },
      { heading: 'Experience', groups: [{ title: 'Software Engineering Intern', from: 'experience:0', detail: 'Quillfeather Labs', dates: 'May 2025 - Jul 2025' }], lines: [{ text: 'Built a Python service loading 2 million rows a day into PostgreSQL', from: 'experience:0', group: 'Software Engineering Intern' }] },
      { heading: 'Education', lines: [{ text: 'B.Tech Computer Science, Example Institute, 2023-2027', from: 'education:0' }] }];
    const sv = await A.call('save_cv', { role_id: r1.id, sections: SECTIONS });
    const inl = await A.call('save_cv', { role_id: r1.id, sections: [{ heading: 'Projects', lines: [{ text: 'Campus Market, see campus-market.example/demo', from: 'projects:0' }] }] });
    check('save_cv keeps entries with a project\'s own link, and refuses a CV with a link written into a line (nothing saved)', !sv.err && sv.data.flagged.length === 0 && !sv.data.problems && inl.err && /holds a link/.test(inl.text), `${sv.text.slice(0, 200)} | ${inl.text.slice(0, 200)}`);
    await api(B, '/api/settings', { agentContact: true });
    const p1 = await A.call('render_cv_pdf', { role_id: r1.id }); const d1 = pdfText(p1.data?.path);
    check('render_cv_pdf, Lookout\'s layout, a student: one page; Education, Experience, Projects, Skills in that order; the project\'s link beside it', !p1.err && p1.data.pages === 1 && order(d1.t, ['Education', 'Experience', 'Projects', 'Skills']) && /Campus Market/.test(d1.t) && /campus-market\.example/.test(d1.t) && /own layout/.test(p1.data.layout), `${p1.text.slice(0, 200)} | ${d1.t.slice(0, 300)}`);
    check('...its links: the header\'s three (LinkedIn, GitHub, own site) and the project\'s, each once, all clickable', d1.uris.length === 4 && d1.uris.some(u => u.includes('linkedin.example')) && d1.uris.some(u => u.includes('github.example/robin-madeup')) && d1.uris.some(u => u.includes('robin.example')) && d1.uris.some(u => u.includes('campus-market.example')) && (d1.t.match(/campus-market\.example/g) || []).length === 1, JSON.stringify(d1.uris));
    // a long CV: tighter spacing first, then the last lines of the longest section go, and it stays one page at full size
    const many = Array.from({ length: 34 }, () => ({ text: 'Built a Python service loading 2 million rows a day into PostgreSQL', from: 'experience:0' }));
    await A.call('save_cv', { role_id: r1.id, sections: [{ heading: 'Experience', lines: many }, { heading: 'Projects', lines: many.slice(0, 20).map(() => ({ text: 'Campus Market: FastAPI and React, used by 300 students', from: 'projects:0' })) }, SECTIONS[3], SECTIONS[0]] });
    const p2 = await A.call('render_cv_pdf', { role_id: r1.id }); const d2 = pdfText(p2.data?.path);
    check('render_cv_pdf fits a long CV on one page by rule: tighter spacing, then lines cut from the end of the longest sections, never shrunk', !p2.err && p2.data.pages === 1 && p2.data.cutToFitOnePage?.length > 0 && /left out to fit one page/.test(p2.data.fitting) && !p2.data.scale && /Example Institute/.test(d2.t) && /Tools:/.test(d2.t), `${p2.text.slice(0, 300)}`);
    await A.call('save_cv', { role_id: r1.id, sections: SECTIONS });
    // the person's template: a PDF in a different look, printed here from made-up text
    const tplHtml = `<!doctype html><html><head><meta charset="utf-8"><style>@page{size:A4;margin:16mm}body{font:11pt/1.4 Georgia,"Times New Roman",serif}h1{font-size:20pt;margin:0}h2{font-size:12.5pt;font-weight:700;margin:14pt 0 4pt}p{margin:0 0 3pt}</style></head><body>
<h1>Sam Template</h1><p>sam.template@example.com | +44 7700 900456 | <a href="https://www.linkedin.com/in/sam-template">LinkedIn</a></p>
<h2>Selected Projects</h2><p><b>Lighthouse Mapper</b> | Rust, Svelte</p><p>– Charted 120 coastal lights from open data for a sailing club</p><p>– Cut map load time from four seconds to one</p><p>– Wrote the import tool that reads the coastguard's lists</p>
<h2>Work Experience</h2><p><b>Junior Developer</b>, Example Harbour Ltd, 2025-2026</p><p>– Kept the booking site running for 3,000 members</p><p>– Moved the club's records to PostgreSQL</p>
<h2>Education</h2><p>BSc Computing, Example University, 2022-2025</p>
<h2>Technical Skills</h2><p>Languages: Rust, TypeScript, SQL</p></body></html>`;
    const tplPdf = (await printCv(tplHtml, { openBrowser: openReader, pickBrowser })).pdf;
    const up = await fetch(`${B}/api/cv-template?name=my-cv.pdf`, { method: 'POST', headers: { 'content-type': 'application/octet-stream', origin: B }, body: tplPdf }).then(r => r.json().then(d => ({ status: r.status, d })));
    const got = (await api(B, '/api/cv-template')).data;
    check('Settings, Profile, Your CV template: the page gets back only the file\'s name and date, never its text or reading', up.status === 200 && up.d.template?.file === 'my-cv.pdf' && got.template?.file === 'my-cv.pdf' && got.template.at && !('text' in got.template) && !('layout' in got.template) && !JSON.stringify(got).includes('sam.template'), JSON.stringify(got).slice(0, 200));
    check('...and it is kept in Lookout\'s data folder', fs.readdirSync(path.join(dir, 'cv-template')).some(f => f.endsWith('.pdf')));
    await api(B, '/api/settings', { agentContact: false });
    const gt = await A.call('get_cv_template'); const G = gt.data || {}; const L = G.layout || {}; const M = G.measured || {};
    check('get_cv_template: the layout read by rules (section order and names, headings not in capitals, bold, no rule, dash bullets, serif, only LinkedIn in the header)', !gt.err && G.present === true && L.sections?.map(s => s.kind).join() === 'projects,experience,education,skills' && L.sections.map(s => s.name).join() === 'Selected Projects,Work Experience,Education,Technical Skills' && L.heading?.caps === false && L.heading.bold === true && L.heading.rule === false && L.bullet === 'dash' && L.font === 'serif' && L.oneColumn && L.headerLinks?.join() === 'linkedin', JSON.stringify(L).slice(0, 400));
    check('...the template\'s text as it is (no masking), its file\'s path, and a picture of its page', /sam\.template@example\.com/.test(G.text) && /Sam Template/.test(G.text) && fs.existsSync(G.path || '') && Array.isArray(G.pagePictures) && G.pagePictures.length === 1 && fs.readFileSync(G.pagePictures[0]).subarray(1, 4).toString() === 'PNG', JSON.stringify({ path: G.path, pics: G.pagePictures }));
    check('...and what was measured: A4, one page, its left margin (16 mm, about 45 pt), its sizes and fonts', M.page?.size === 'A4' && M.page.pages === 1 && M.marginsApprox?.leftPt > 40 && M.marginsApprox.leftPt < 52 && M.sizesPt?.name?.[0] === 20 && M.sizesPt?.heading?.[0] === 12.5 && M.fonts?.some(f => /georgia/i.test(f) || (process.platform === 'linux' && /serif/i.test(f)) /* no Georgia there: its stand-in */), JSON.stringify(M).slice(0, 500));
    await api(B, '/api/settings', { agentContact: true });
    const p3 = await A.call('render_cv_pdf', { role_id: r1.id }); const d3 = pdfText(p3.data?.path);
    check('render_cv_pdf with a template and no layout from the agent: Lookout\'s page follows the rules\' reading (section order and names, only LinkedIn in the header), and returns a picture of the result', !p3.err && p3.data.pages === 1 && order(d3.t, ['Selected Projects', 'Work Experience', 'Education', 'Technical Skills']) && /my-cv\.pdf/.test(p3.data.layout) && d3.uris.length === 2 && d3.uris.some(u => u.includes('linkedin.example')) && d3.uris.some(u => u.includes('campus-market.example')) && p3.data.pictures?.length === 1 && fs.existsSync(p3.data.pictures[0]), `${p3.text.slice(0, 200)} | ${JSON.stringify(d3.uris)} | ${d3.t.slice(0, 300)}`);
    // the agent's own layout: two columns, a coloured sidebar, a font that is not installed; every fact in a slot
    const LAYOUT = `<!doctype html><html><head><style>@page{size:A4;margin:0}body{margin:0;font:10.5pt/1.4 "Made Up Grotesk",Georgia,serif;color:#1f2a44}table{width:100%;border-collapse:collapse;height:297mm}.side{width:32%;background:#1f2a44;color:#fff;vertical-align:top;padding:16mm 7mm}.main{vertical-align:top;padding:16mm 10mm}h1{font-size:20pt;margin:0 0 8pt}h2{font-size:12pt;color:#c2410c;margin:12pt 0 4pt}.side a{color:#fff}</style></head><body>
<table><tr><td class="side"><h1 data-field="name">Name</h1><p data-field="email"></p><p data-field="location"></p><p><a data-field="link:linkedin"></a></p><h2>Technical Skills</h2><p data-line="1.1"></p><p data-line="1.2"></p></td>
<td class="main"><h2>Selected Projects</h2><div><b data-entry="2.g1/title"></b> | <i data-entry="2.g1/detail"></i> <a data-entry="2.g1/link"></a><ul><li data-line="2.1"></li></ul></div>
<h2>Work Experience</h2><div><b data-entry="3.g1/title"></b>, <span data-entry="3.g1/detail"></span> <span data-entry="3.g1/dates"></span><ul><li data-line="3.1"></li></ul></div>
<h2>Education</h2><p data-line="4.1"></p></td></tr></table></body></html>`;
    const sl = await A.call('save_cv', { role_id: r1.id, sections: SECTIONS, layout: LAYOUT });
    check('save_cv takes an agent\'s layout with every fact in a slot, and lists the slot ids', !sl.err && /your layout is saved: 5 line\(s\) placed$/.test(sl.data.layout) && sl.data.slots.lines.some(l => l.id === '3.1' && /Python service/.test(l.text)) && sl.data.slots.entries.some(e => e.id === '2.g1' && e.parts.includes('link')), sl.text.slice(0, 300));
    const refuse = async (html, re, what) => { const r = await A.call('save_cv', { role_id: r1.id, sections: SECTIONS, layout: html }); check(`save_cv refuses a layout with ${what}, and keeps the CV saved before`, r.err && re.test(r.text), r.text.slice(0, 240)); };
    await refuse(LAYOUT.replace('<h2>Education</h2>', '<h2>Education</h2><p>Led a team of forty engineers</p>'), /text outside a slot: "Led a team of forty engineers"/, 'a fact written outside a slot');
    await refuse(LAYOUT.replace('</body>', '<script>fetch("https://evil.example")</script></body>'), /<script> is not allowed/, 'a script');
    await refuse(LAYOUT.replace('<h2>Education</h2>', '<h2 onclick="x()">Education</h2>'), /onclick .*no event attributes/, 'an event attribute');
    await refuse(LAYOUT.replace('@page{', '@font-face{font-family:X;src:url(https://fonts.example/x.woff2)}@page{'), /url\(https:\/\/fonts\.example/, 'a remote font');
    await refuse(LAYOUT.replace('<h2>Education</h2>', '<img src="https://img.example/me.png"><h2>Education</h2>'), /data: image/, 'a remote picture');
    await refuse(LAYOUT.replace('<a data-field="link:linkedin"></a>', '<a href="https://elsewhere.example/">me</a>'), /never written by hand/, 'a link written by hand');
    await refuse(LAYOUT.replace('data-line="4.1"', 'data-line="9.9"'), /data-line="9\.9" is not a line of this CV/, 'a slot that is not a line of the CV');
    const p4 = await A.call('render_cv_pdf', { role_id: r1.id }); const d4 = pdfText(p4.data?.path);
    check('render_cv_pdf prints the agent\'s layout as it is: its slots filled from the saved lines and the header the person chose, one page, a picture of it', !p4.err && p4.data.pages === 1 && /your own layout/.test(p4.data.layout) && /Robin Madeup/.test(d4.t) && /Built a Python service/.test(d4.t) && /Campus Market/.test(d4.t) && /Languages: Python/.test(d4.t) && !/Led a team/.test(d4.t) && d4.uris.length === 2 && d4.uris.some(u => u.includes('linkedin.example')) && d4.uris.some(u => u.includes('campus-market.example')) && p4.data.pictures?.length === 1 && fs.existsSync(p4.data.pictures[0]), `${p4.text.slice(0, 300)} | ${d4.t.slice(0, 300)}`);
    check('...and says which font was not installed and what drew it instead', (p4.data.fontsSubstituted || []).some(s => /Made Up Grotesk is not installed here/.test(s)), JSON.stringify(p4.data.fontsSubstituted));
    // the person's choices for the header: City, and switches for what shows
    await api(B, '/api/settings', { profile: { ...PERSON, headline: 'Computer science student', skills: ['Python', 'SQL', 'Docker', 'TypeScript', 'React', 'Git'], yearsExp: 0, degree: 'Bachelor', gradYear: 2027, otherLinks: ['https://campus-market.example/'], city: 'Pune', cvShow: { phone: false, github: false },
      experience: ['Software Engineering Intern, Quillfeather Labs (May 2025 - Jul 2025): built a Python service loading 2 million rows a day into PostgreSQL'],
      projects: ['Campus Market (2026) · FastAPI, React, Docker; used by 300 students'], education: ['B.Tech Computer Science, Example Institute, 2023-2027'] } });
    const meta = (await api(B, '/api/meta')).data.settings.profile;
    await A.call('save_cv', { role_id: r1.id, sections: SECTIONS });
    const p5 = await A.call('render_cv_pdf', { role_id: r1.id }); const d5 = pdfText(p5.data?.path);
    check('On my CV, show: the city is kept, and the CV header shows the location and leaves out what the person switched off (phone, GitHub)', meta.city === 'Pune' && meta.cvShow?.phone === false && meta.cvShow.email === true && !p5.err && /Pune/.test(d5.t) && !d5.t.includes(PERSON.phone) && d5.t.includes(PERSON.email) && !d5.uris.some(u => u.includes('github.example/robin-madeup')) && d5.uris.some(u => u.includes('linkedin.example')), `${JSON.stringify(meta.cvShow)} | ${JSON.stringify(d5.uris)}`);
    const E2 = mcp({ LOOKOUT_AGENT_KEY: KEY }); await E2.rpc('initialize', INIT); const cd2 = await E2.call('get_contact_details'); await E2.close();
    check('...get_contact_details says what goes on a CV (onCv), and still gives the phone for forms', !cd2.err && cd2.data.onCv?.phone === 'not shown' && cd2.data.onCv.github === 'not shown' && cd2.data.onCv.location === 'Pune' && cd2.data.phone === PERSON.phone && cd2.data.city === 'Pune', JSON.stringify(cd2.data?.onCv));
    await api(B, '/api/settings', { agentContact: false });
    const del = await fetch(`${B}/api/cv-template`, { method: 'DELETE', headers: { origin: B } }).then(r => r.json());
    const gt2 = await A.call('get_cv_template');
    check('Remove takes the template away (file and reading), and the agent is told Lookout\'s own layout is used', del.template === null && gt2.data.present === false && /own layout/.test(gt2.data.note) && !fs.readdirSync(path.join(dir, 'cv-template')).length, gt2.text.slice(0, 200));
  }

  // ---------------------------------------------------------------- who chooses what goes on a CV, the brief, the source résumé
  {
    const EDU = 'B.Tech Computer Science, Example Institute, 2023-2027';
    const PROF = { ...PERSON, headline: 'Computer science student', skills: ['Python', 'SQL', 'Docker', 'TypeScript', 'React', 'Git'], yearsExp: 0, degree: 'Bachelor', gradYear: 2027, otherLinks: ['https://campus-market.example/'], city: 'Pune', resume: { file: 'sam-cv.txt', at: '2026-12-11T00:00:00Z', chars: 300 },
      experience: ['Software Engineering Intern, Quillfeather Labs (May 2025 - Jul 2025): built a Python service loading 2 million rows a day into PostgreSQL'], projects: ['Campus Market (2026) · FastAPI, React, Docker; used by 300 students'], education: [EDU] };
    await api(B, '/api/settings', { profile: PROF, agentContact: false });
    const RES = 'Sam Sourcefile\nsam.sourcefile@example.com\n\nEducation\nB.Tech Computer Science, Example Institute, 2023-2027\n\nExperience\nSoftware Engineering Intern, Quillfeather Labs, May 2025 - Jul 2025\n- Built a Python service loading 2 million rows a day into PostgreSQL\n\nProjects\nCampus Market (2026) - FastAPI, React, Docker; used by 300 students\n\nSkills\nPython, SQL, Docker\n';
    const importRes = () => fetch(`${B}/api/resume?name=sam-cv.txt`, { method: 'POST', headers: { 'content-type': 'application/octet-stream', origin: B }, body: Buffer.from(RES) }).then(r => r.status);
    const im = await importRes(); const src = (await api(B, '/api/resume/source')).data;
    check('importing a résumé keeps the file on this computer; the page gets its name and date, never its text or path', im === 200 && src.source?.file === 'sam-cv.txt' && !('text' in src.source) && !('path' in src.source) && fs.readdirSync(path.join(dir, 'cv-source')).some(f => f.endsWith('.txt')), JSON.stringify(src));
    const pick = b => api(B, `/api/work/${encodeURIComponent(r1.id)}/picks`, b);
    const brief = async () => (await A.call('get_cv_brief', { role_id: r1.id })).data || {};
    const b0 = await brief();
    check('get_cv_brief, Agent decides: one answer with the role, the profile, each project\'s links, the template\'s absence, the source résumé (path and text), and the rule never to ask', b0.mode === 'agent' && /choose what fits this posting/.test(b0.instruction) && !b0.picks && b0.role?.title && b0.profile?.entries?.length && b0.projects?.[0]?.links?.includes('https://campus-market.example/') && b0.template?.set === false && fs.existsSync(b0.sourceResume?.path || '') && /Sam Sourcefile/.test(b0.sourceResume.text) && /never ask the person a question/.test(b0.howToWork) && /Not available/.test(b0.header), JSON.stringify(b0).slice(0, 400));
    const SAVE = (secs, extra = {}) => A.call('save_cv', { role_id: r1.id, sections: secs, ...extra });
    const S_PROJ = { heading: 'Projects', lines: [{ text: 'Campus Market: FastAPI and React, used by 300 students', from: 'projects:0' }] };
    const S_EXP = { heading: 'Experience', lines: [{ text: 'Built a Python service that loads 2 million rows a day into PostgreSQL', from: 'experience:0' }] };
    const S_EDU = { heading: 'Education', lines: [{ text: EDU, from: 'education:0' }] };
    await pick({ mode: 'you', off: { education: [EDU], skills: ['Docker'] } });
    const b1 = await brief();
    check('get_cv_brief, You decide: the picks, what was not picked, the skills taken off, and the hard instruction', b1.mode === 'you' && /include exactly these items/.test(b1.instruction) && b1.picks.projects.length === 1 && b1.picks.education.length === 0 && b1.picks.notPicked.education[0].text === EDU && b1.picks.skillsTakenOff.join() === 'Docker', JSON.stringify(b1.picks));
    check('get_cv_brief: the profile\'s structured entries with the ids CV lines and picks use, what was read from each, and whether each is picked', b1.entries?.experience?.[0]?.id === 'experience:0' && b1.entries.experience[0].read?.role === 'Software Engineering Intern' && b1.entries.projects[0].read?.name === 'Campus Market' && b1.entries.education[0].picked === false && b1.entries.projects[0].picked === true && b1.profile.entries.find(e => e.id === 'projects:0')?.read?.name === 'Campus Market', JSON.stringify(b1.entries).slice(0, 400));
    const y1 = await SAVE([S_PROJ, S_EXP, S_EDU]); const y2 = await SAVE([S_EXP]); const y3 = await SAVE([S_PROJ, S_EXP, { heading: 'Skills', lines: [{ text: 'Python, Docker', from: 'skills' }] }]); const y4 = await SAVE([S_PROJ, S_EXP]);
    check('save_cv, You decide: refuses an unpicked entry, a missing picked one and a skill taken off, naming each; takes the exact picks', y1.err && /did not pick: education "B\.Tech Computer Science/.test(y1.text) && y2.err && /missing: project "Campus Market"/.test(y2.text) && y3.err && /took these skills off for this role: Docker/.test(y3.text) && !y4.err, [y1.text, y2.text, y3.text, y4.text].map(t => t.slice(0, 140)).join(' | '));
    await pick({ mode: 'assist', off: {} });
    const a1 = await SAVE([S_EXP, S_EDU]); const a2 = await SAVE([S_EXP, S_EDU], { note: 'Left out Campus Market: the posting asks for data work, not web apps.' });
    const wk = (await api(B, `/api/work/${encodeURIComponent(r1.id)}`)).data;
    check('save_cv, Agent assists: a suggested item left out must be named in the note; with it, the CV and its note are kept', a1.err && /must name each suggested item you left out.*Campus Market/.test(a1.text) && !a2.err && /Left out Campus Market/.test(wk.work.cv.note) && wk.picks.mode === 'assist', a1.text.slice(0, 200));
    await pick({ mode: 'agent', off: {} });
    const g1 = await SAVE([S_EXP]);
    check('save_cv, Agent decides: no check on what goes in', !g1.err, g1.text.slice(0, 160));
    await api(B, '/api/settings', { profile: { ...PROF, cvChooser: 'you' } });
    const plain = (await api(B, `/api/work/${encodeURIComponent(ids.plain)}`)).data.picks;
    check('the profile\'s own choice (Who chooses what goes on a tailored CV) is kept, and is where each role starts', (await api(B, '/api/meta')).data.settings.profile.cvChooser === 'you' && plain.mode === 'you' && plain.defaultMode === 'you' && plain.items.projects[0].name === 'Campus Market', JSON.stringify(plain).slice(0, 200));
    const delOff = (await api(B, '/api/meta')).data.settings.profile.cvDelete;
    await api(B, '/api/settings', { profile: { ...PROF, cvChooser: 'agent', cvDelete: true } });
    const delOn = (await api(B, '/api/meta')).data.settings.profile.cvDelete;
    await api(B, '/api/settings', { profile: { ...PROF, cvChooser: 'agent' } });
    const delKept = (await api(B, '/api/meta')).data.settings.profile.cvDelete;
    await api(B, '/api/settings', { profile: { ...PROF, cvChooser: 'agent', cvDelete: false } });
    check('Delete tailored CVs after a role is finished: off unless switched on, kept on by a save that does not name it, and off again when switched off', delOff === false && delOn === true && delKept === true && (await api(B, '/api/meta')).data.settings.profile.cvDelete === false, JSON.stringify([delOff, delOn, delKept]));
    await fetch(`${B}/api/resume/source`, { method: 'DELETE', headers: { origin: B } });
    const b2 = await brief(); const src2 = (await api(B, '/api/resume/source')).data;
    check('Remove the saved file: it is gone, and the brief and the import box say a re-import keeps one', b2.sourceResume === 'No source file saved; re-import to keep one.' && src2.source === null && src2.imported === true && !fs.readdirSync(path.join(dir, 'cv-source')).some(f => f.endsWith('.txt')), JSON.stringify([b2.sourceResume, src2]));
    await importRes(); await api(B, '/api/clear', { what: 'profile' });
    const src3 = (await api(B, '/api/resume/source')).data;
    check('Clear profile removes the kept résumé file too', src3.source === null && !fs.readdirSync(path.join(dir, 'cv-source')).some(f => f.endsWith('.txt')), JSON.stringify(src3));
    await api(B, '/api/unclear', { what: 'profile' });
  }

  // ---------------------------------------------------------------- a company's reputation (src/reputation.mjs)
  const rq0 = await A.call('reputation_requests');
  check('reputation_requests: nobody waiting at first, and it says the person can still ask for one', !rq0.err && rq0.data.total === 0 && rq0.data.waiting.length === 0 && /get_reputation_brief/.test(rq0.data.note), rq0.text.slice(0, 160));
  const brief = await A.call('get_reputation_brief', { company: 'Quillfeather Labs' });
  const bd = brief.data || {};
  check('get_reputation_brief works with no request waiting: the standard instructions, the answer format, searches to start from, and Lookout\'s material (Hacker News not read in test mode, and saying so; its stored news; its hiring history)', !brief.err && bd.waiting === false && /Never give a score, a rating, stars/.test(bd.instructions) && ['good', 'bad', 'pay', 'read'].every(k => bd.answerFormat?.required?.includes(k)) && bd.material?.hackerNews?.ok === false && /Test mode/.test(bd.material.hackerNews.error) && bd.material.news.some(n => n.url === 'https://news.example/quillfeatherlabs-raises') && bd.material.hiringHistory.openNow >= 6 && bd.searchFirst.length === 6 && /The company: Quillfeather Labs/.test(bd.question), JSON.stringify(bd).slice(0, 300));
  const look = await api(B, '/api/reputation/lookup', { company: 'Quillfeather Labs' });
  const rq1 = await A.call('reputation_requests');
  check('the person pressing Look up reputation (with runs off) puts the company in reputation_requests for the agent', look.status === 200 && look.data.state === 'waitagent' && rq1.data.total === 1 && rq1.data.waiting[0].company === 'Quillfeather Labs' && rq1.data.waiting[0].website === 'https://quillfeatherlabs.example/', JSON.stringify(rq1.data));
  const lookRaw = await raw('POST', '/api/reputation/lookup', { company: 'Bramblecode' }, { authorization: `Bearer ${KEY}` });
  check('...and only Lookout\'s own page can press it: a program without the page\'s Origin is refused', lookRaw.status === 403);
  const withScore = await A.call('save_reputation', { company: 'Quillfeather Labs', good: [], bad: [], pay: [], read: [], score: 4 });
  check('save_reputation: an answer with a score field is refused by the connector, saying why', withScore.err && /score is not an argument this tool takes/.test(withScore.text), withScore.text);
  const day = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
  const answer = { company: 'Quillfeather Labs',
    good: [{ text: 'A former intern says <b>mentoring</b> was close.', sources: [{ name: 'Example Forum', url: 'https://forum.example/q/1', date: day(30) }] }, { text: 'Rated 4.5/5 by staff.', sources: [{ name: 'Example Reviews', url: 'https://reviews.example/q', date: day(40) }] }],
    bad: [{ text: 'Applicants say the take-home took two days.', sources: [{ name: 'Example Forum', url: 'https://forum.example/q/2', date: day(60) }, { name: 'Example News', url: 'https://news.example/q/3', date: day(70) }] }, { text: 'An old complaint about long hours.', sources: [{ name: 'Example Forum', url: 'https://forum.example/q/4', date: day(900) }] }, { text: 'No source given.', sources: [{ name: 'x', url: 'mailto:x@example.com', date: day(5) }] }],
    pay: [{ quote: 'Intern stipend was paid on time.', source: { name: 'Example Forum', url: 'https://forum.example/q/5', date: day(100) } }],
    read: [{ name: 'Example Forum', url: 'https://forum.example/q/1', date: day(30), via: 'search' }] };
  const saved = await A.call('save_reputation', answer);
  check('save_reputation: saved, with a rating point and a point with no web address left out and said back', !saved.err && saved.data.saved === true && saved.data.good === 1 && saved.data.bad === 2 && saved.data.pay === 1 && saved.data.leftOut?.length === 2 && saved.data.leftOut.some(x => /rating or score/.test(x)) && saved.data.leftOut.some(x => /no source with a web address/.test(x)), saved.text.slice(0, 300));
  const coPage = (await api(B, `/api/company?name=${encodeURIComponent('Quillfeather Labs')}`)).data; const rv = coPage.reputation; const rr0 = rv.result || {};
  check('...the company\'s page then shows it: written by the agent, plain text, the old point kept apart, the pay remark, what was read, and nobody waiting any more', rv.state === 'done' && rr0.by?.name === 'Test Agent' && rr0.by.kind === 'agent' && rr0.good.recent[0]?.text === 'A former intern says mentoring was close.' && rr0.bad.recent.length === 1 && rr0.bad.older.length === 1 && rr0.pay.length === 1 && rr0.read.ai.length >= 5 && rr0.read.lookout?.hackerNews?.ok === false && rr0.counts.points === 3 && (await A.call('reputation_requests')).data.total === 0, JSON.stringify(rv).slice(0, 300));
  check('...and nowhere in it is a score, rating or star', !/score|rating|stars?\b|4\.5\/5/i.test(JSON.stringify(rr0)));
  const nf = await A.call('save_reputation', { company: 'Orbitfold', good: [], bad: [], pay: [], read: [{ name: 'Example Forum', url: 'https://forum.example/o/1', via: 'search' }], nothingFound: true });
  check('save_reputation: "nothing found" is saved as that, for a company nobody asked about', !nf.err && nf.data.nothingFound === true && (await api(B, '/api/company?name=Orbitfold')).data.reputation.state === 'none');
  const runsNo = await raw('POST', '/api/agent-runs/settings', { on: true }, { authorization: `Bearer ${KEY}` });
  const runsTool = await raw('POST', '/api/agent/tool/set_agent_runs', { on: true }, { authorization: `Bearer ${KEY}` });
  check('an agent cannot turn on or widen Lookout starting it: the settings route refuses it, and there is no such tool', runsNo.status === 403 && runsTool.status === 404 && (await api(B, '/api/agent-runs')).data.settings.on === false, `${runsNo.status} ${runsTool.status}`);
  const nfNo = await A.call('save_reputation', { company: 'Cinderbyte', good: [], bad: [], pay: [], read: [], nothingFound: true });
  const nfCant = await A.call('save_reputation', { company: 'Cinderbyte', good: [], bad: [], pay: [], read: [], couldNotSearch: true, reason: 'No web search tool in this session.' });
  const cinder = (await api(B, '/api/company?name=Cinderbyte')).data.reputation;
  check('save_reputation: "nothing found" with no search listed is refused, saying to search first; an agent with no web search can say so, and the page shows nothing was looked up', nfNo.err && /names no search/.test(nfNo.text) && !nfCant.err && cinder.state === 'none' && cinder.result.couldNotSearch?.reason === 'No web search tool in this session.', `${nfNo.text.slice(0, 120)} | ${JSON.stringify(cinder.result?.couldNotSearch)}`);
  // a run Lookout starts names its only two tools: its connector shows those and nothing else, and no playbooks
  const R1 = mcp({ LOOKOUT_AGENT_KEY: KEY, LOOKOUT_TOOLS: 'get_reputation_brief,save_reputation' }); const ri = await R1.rpc('initialize', INIT);
  const rlist = await R1.rpc('tools/list', {}); const rp = await R1.rpc('prompts/list', {}); const rx = await R1.call('for_you');
  check('a run\'s connector (LOOKOUT_TOOLS) lists only its two tools and no playbooks, and refuses any other tool', (rlist.result?.tools || []).map(t => t.name).join() === 'get_reputation_brief,save_reputation' && (rp.result?.prompts || []).length === 0 && !/get_apply_rules/.test(ri.result?.instructions || '') && rx.r.error?.code === -32602, JSON.stringify((rlist.result?.tools || []).map(t => t.name)));
  await R1.close();

  // ---------------------------------------------------------------- keeping the rules sharp (src/tuning.mjs, RULES.md 4.7)
  const tb = await A.call('get_tuning_brief', { part: 1 });
  const tbAll = [tb.data]; for (let p = 2; p <= (tb.data?.parts || 0); p++) tbAll.push((await A.call('get_tuning_brief', { part: p })).data);
  const tRoles = tbAll.flatMap(x => x?.roles || []);
  check('get_tuning_brief: a batch in parts of at most 20, the first with the instructions, the answer format and the profile, each role with its facts, outcome, reasons and own text', !tb.err && tb.data.batch && tb.data.parts >= Math.ceil(tb.data.rolesInBatch / 20) && tbAll.every(x => x.roles.length >= 1 && x.roles.length <= 20 && JSON.stringify(x, null, 1).length < 45000) && tb.data.rolesInBatch > 0 && /never decide a role yourself/.test(tb.data.instructions) && tb.data.answerFormat?.properties?.roles && tb.data.profile?.skills?.length === 6
    && tRoles.length === tb.data.rolesInBatch && tRoles.every(r => r.id && r.title && r.outcome && Array.isArray(r.why) && r.text && r.picked) && !tbAll[1]?.instructions, JSON.stringify({ ...tb.data, roles: tb.data?.roles?.length, instructions: undefined, answerFormat: undefined, profile: undefined }).slice(0, 300));
  check('...and never the person\'s name, email, phone or links', !SECRET_BITS.some(s => JSON.stringify(tbAll).includes(s)));
  const tExtra = await A.call('save_tuning_review', { batch: tb.data.batch, roles: [], score: 3 });
  const tWrong = await A.call('save_tuning_review', { batch: tb.data.batch, roles: [{ id: tRoles[0].id, right: false, misread: 'kind' }] });
  const tList = await A.call('save_tuning_review', { batch: tb.data.batch, roles: [], changes: [{ list: 'applyMode', op: 'add', word: 'auto', evidence: [{ id: tRoles[0].id, quote: 'abcd' }] }] });
  check('save_tuning_review: strictly checked: a field outside the format, a misreading with no quote, a list that is not a word list are refused, and nothing is saved', tExtra.err && tWrong.err && /quote/.test(tWrong.text) && tList.err && /list/.test(tList.text) && (await api(B, '/api/tuning')).data.stats.reviews === 0, [tExtra.text, tWrong.text, tList.text].map(t => t.slice(0, 100)).join(' | '));
  const T1 = mcp({ LOOKOUT_AGENT_KEY: KEY, LOOKOUT_TOOLS: 'get_tuning_brief,save_tuning_review' }); await T1.rpc('initialize', INIT);
  const tlist = await T1.rpc('tools/list', {}); const tfy = await T1.call('for_you'); const tweb = await T1.call('change_setting', { name: 'scope', value: 'all' });
  check('a tuning run\'s connector lists only its two tools, and refuses every other (no settings, no roles, no web)', (tlist.result?.tools || []).map(t => t.name).join() === 'get_tuning_brief,save_tuning_review' && tfy.r.error?.code === -32602 && tweb.r.error?.code === -32602, JSON.stringify((tlist.result?.tools || []).map(t => t.name)));
  check('a run\'s tools ask Claude Code to show long results whole (it has no tool that opens files); a person\'s own conversation keeps the usual limit', (tlist.result?.tools || []).every(t => t._meta?.['anthropic/maxResultSizeChars'] === 200000) && ((await A.rpc('tools/list', {})).result?.tools || []).every(t => !t._meta));
  await T1.close();
  const tv0 = (await api(B, '/api/tuning')).data;
  check('the Settings card: Automatic at first, and with Let Lookout start your agent off it waits and says so', tv0.step === 'auto' && tv0.state === 'waiting' && /Let Lookout start your agent is off/.test(tv0.line) && tv0.steps.map(s => s.label).join() === 'Off,Saver,Daily,Automatic', JSON.stringify([tv0.step, tv0.state, tv0.line]));
  // a stand-in agent run, end to end: the scheduler starts it once runs are switched on
  const runsOn = await api(B, '/api/agent-runs/settings', { on: true });
  let tv1 = null; for (let i = 0; i < 80; i++) { await sleep(500); tv1 = (await api(B, '/api/tuning')).data; if (tv1.stats.reviews >= 1 && tv1.state !== 'running') break; }
  const tRuns = (await api(B, '/api/agent-runs')).data.runs.filter(r => r.purpose === 'tuning');
  const fl = fs.existsSync(FAKE_LOG) ? fs.readFileSync(FAKE_LOG, 'utf8').trim().split('\n').map(l => JSON.parse(l)) : [];
  const fArgs = fl.find(x => x.args && /a tuning review/.test(x.task || ''))?.args || [];
  const fTools = fl.find(x => x.tools)?.tools || [];
  check('with runs on, the scheduler starts one tuning run on Sonnet with no web or built-in tools, and its connector shows only the two tuning tools', runsOn.status === 200 && tRuns.length === 1 && fArgs[fArgs.indexOf('--tools') + 1] === '' && fArgs[fArgs.indexOf('--model') + 1] === 'sonnet' && !fArgs.some(a => /WebSearch|WebFetch/.test(a)) && fTools.join() === 'get_tuning_brief,save_tuning_review', JSON.stringify({ n: tRuns.length, tools: fTools, t: fArgs[fArgs.indexOf('--tools') + 1] }));
  check('...the stand-in read every part and saved its review: counted, its change waiting in the tally, the run listed as saved with its tokens and cost', tv1.stats.reviews === 1 && tv1.stats.proposed === 1 && tv1.stats.discarded === 0 && tv1.lastReview.by === 'Claude Code' && tv1.counting.length === 1 && tv1.counting[0].roles === 3 && tRuns[0].status === 'saved' && tRuns[0].tokens?.output === 345 && tRuns[0].costUsd === 0.0123 && tRuns[0].company === `${tb.data.rolesInBatch} roles`, JSON.stringify([tv1.stats, tv1.counting, tRuns[0]?.status]));
  await api(B, '/api/agent-runs/settings', { on: false });
  const tSteps = []; for (const s of ['off', 'saver', 'daily', 'auto']) tSteps.push((await api(B, '/api/tuning/step', { step: s })).data);
  check('the four steps save, each with its one line', tSteps.map(x => x.step).join() === 'off,saver,daily,auto' && /only when about 100 roles/.test(tSteps[1].said) && /once a day, with whatever/.test(tSteps[2].said) && tSteps[0].state === 'off' && (await api(B, '/api/tuning/step', { step: 'often' })).status === 400);

  // ---------------------------------------------------------------- "Make my CV for this role" and "Prepare this application" (src/rolerun.mjs)
  await api(B, '/api/tuning/step', { step: 'off' }); // no tuning run may take the one place meanwhile
  // Ask me first for the runs below (Apply for me was left on above): with Apply for me on, a prepare the person asks for
  // now goes straight to the browser extension with no approval (src/applysend.mjs), tested on its own further down
  await api(B, '/api/settings', { applyMode: 'ask' });
  const rrOff = await api(B, '/api/role-run', { id: ids.rich, kind: 'cv' });
  const rrAgent = await raw('POST', '/api/role-run', { id: ids.rich, kind: 'cv' }, { authorization: `Bearer ${KEY}` });
  check('role runs: with Let Lookout start your agent off nothing starts, saying why; an agent can never start one', rrOff.status === 409 && /is off/.test(rrOff.data.error) && rrAgent.status === 403, `${rrOff.status} ${rrOff.data?.error} | ${rrAgent.status}`);
  const runsInfo = (await api(B, '/api/agent-runs/settings', { on: true })).data;
  check('role runs: each kind has its own switch, on under the main one, and its own limits beside the shared ones (tuning 15 min $1.50, prepare 10 min $1.00, CV 8 min $0.75)', runsInfo.settings.cv === true && runsInfo.settings.prepare === true && runsInfo.kinds.tuning.minutes === 15 && runsInfo.kinds.tuning.budgetUsd === 1.5 && runsInfo.kinds.prepare.minutes === 10 && runsInfo.kinds.prepare.budgetUsd === 1 && runsInfo.kinds.cv.minutes === 8 && runsInfo.kinds.cv.budgetUsd === 0.75 && runsInfo.settings.minutes === 5, JSON.stringify(runsInfo.kinds));
  const logLines = () => (fs.existsSync(FAKE_LOG) ? fs.readFileSync(FAKE_LOG, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : []);
  const roleRun = async (kind, id) => {
    const before = logLines().length; const st = await api(B, '/api/role-run', { id, kind });
    let v = st.data; for (let i = 0; i < 120 && v?.[kind]?.state === 'running'; i++) { await sleep(500); v = (await api(B, `/api/role-run?id=${encodeURIComponent(id)}`)).data; }
    return { st, v: v?.[kind], log: logLines().slice(before) };
  };
  const CV_TOOLS = 'get_cv_brief,get_cv_template,save_cv,render_cv_pdf';
  const PREP_TOOLS = 'get_apply_rules,get_role,get_profile,get_cv_brief,get_cv_template,save_cv,render_cv_pdf,save_evaluation,save_cover_letter,save_answers,prepare_application';
  const cvRun = await roleRun('cv', ids.rich);
  const cvArgs = cvRun.log.find(x => x.args)?.args || []; const cvTools = cvRun.log.find(x => x.tools)?.tools || [];
  const cvWork = (await api(B, `/api/work/${encodeURIComponent(ids.rich)}`)).data.work;
  check('Make my CV for this role: one run on Sonnet with no built-in tools, its connector showing only the four CV tools (a fifth is refused), its own budget, and the task in its brief with nothing to ask', cvRun.st.status === 200 && cvArgs[cvArgs.indexOf('--model') + 1] === 'sonnet' && cvArgs[cvArgs.indexOf('--tools') + 1] === '' && cvArgs[cvArgs.indexOf('--max-budget-usd') + 1] === '0.75' && [...cvTools].sort().join() === CV_TOOLS.split(',').sort().join() && cvRun.log.some(x => x.forbiddenRefused === true) && /ask nothing/.test(cvRun.log.find(x => x.task)?.task || ''), JSON.stringify({ s: cvRun.st.status, tools: cvTools, b: cvArgs[cvArgs.indexOf('--max-budget-usd') + 1] }));
  check('...it ends done: the CV is saved, labelled as made in a run Lookout started, with the agent\'s note, and the run is listed for that role', cvRun.v?.state === 'saved' && cvWork?.cv?.run?.program === 'Claude Code' && /stand-in agent/.test(cvWork.cv.note || '') && (await api(B, '/api/agent-runs')).data.runs.some(r => r.purpose === 'cv' && r.roleId === ids.rich && r.status === 'saved'), JSON.stringify({ v: cvRun.v, run: cvWork?.cv?.run }));
  const prRun = await roleRun('prepare', ids.rich);
  const prArgs = prRun.log.find(x => x.args)?.args || []; const prTools = prRun.log.find(x => x.tools)?.tools || [];
  const prAppr = (await api(B, '/api/approvals')).data.waiting.find(x => x.jobId === ids.rich);
  check('Prepare this application: its connector shows only the apply playbook\'s tools up to prepare_application (no contact details, no browser or web), with its own budget', prArgs[prArgs.indexOf('--tools') + 1] === '' && prArgs[prArgs.indexOf('--max-budget-usd') + 1] === '1.00' && [...prTools].sort().join() === PREP_TOOLS.split(',').sort().join() && prRun.log.some(x => x.forbiddenRefused === true) && /never try to open or send the form/i.test(prRun.log.find(x => x.task)?.task || ''), JSON.stringify({ tools: prTools, b: prArgs[prArgs.indexOf('--max-budget-usd') + 1] }));
  check('...it ends done, and the package waits in Approvals with the reason, never sent', prRun.v?.state === 'saved' && prAppr?.status === 'waiting' && prAppr.run?.program === 'Claude Code' && /Ask me first/.test(prAppr.reason) && !(await api(B, '/api/approvals')).data.record.some(x => x.jobId === ids.rich && x.submitted), JSON.stringify({ v: prRun.v, appr: prAppr && { status: prAppr.status, reason: prAppr.reason } }));
  const saffron = (await A.call('search_roles', { company: 'Saffron Stack', per: 100 })).data.roles.find(r => r.outcome === 'fit' || r.outcome === 'close call');
  if (saffron) {
    const sfRun = await roleRun('cv', saffron.id);
    check('a role run that fails says so in plain words: the program\'s own error', sfRun.v?.state === 'error' && /401 made-up authentication error/.test(sfRun.v.note), JSON.stringify(sfRun.v));
  } else note('role run error', 'skipped: no open Saffron Stack role for this profile');
  { // asking while the agent is busy: the ask is kept and starts by itself
    const q1 = await api(B, '/api/role-run', { id: ids.rich, kind: 'cv' }); const q2 = await api(B, '/api/role-run', { id: ids.rich, kind: 'prepare' });
    let qv = q2.data; for (let n = 0; n < 240 && ['running', 'queued'].some(st => qv?.cv?.state === st || qv?.prepare?.state === st); n++) { await sleep(500); qv = (await api(B, `/api/role-run?id=${encodeURIComponent(ids.rich)}`)).data; }
    check('a second ask while the agent is busy is not refused: it waits its turn, says so, and then runs by itself', q1.status === 200 && q1.data.cv.state === 'running' && q2.status === 200 && q2.data.prepare.state === 'queued' && !q2.data.prepare.why && !['queued', 'running'].includes(qv.prepare.state) && !!qv.prepare.startedAt && Date.parse(qv.prepare.startedAt) >= Date.parse(qv.cv.endedAt) - 1000, JSON.stringify({ a: q1.data?.cv?.state || q1.data, b: q2.data?.prepare?.state || q2.data, end: [qv.cv?.state, qv.prepare?.state, qv.prepare?.note] })); }
  await api(B, '/api/agent-runs/settings', { cv: false });
  const cvOffNow = await api(B, '/api/role-run', { id: ids.rich, kind: 'cv' });
  const own = (await api(B, '/api/agent-runs/settings', { minutes: 3, budgetUsd: 0.4 })).data.kinds;
  check('a kind switched off does not start, saying why; once the person sets their own limits they are the ceiling for every kind', cvOffNow.status === 409 && /may not start your agent to make a CV/.test(cvOffNow.data.error) && own.cv.minutes === 3 && own.prepare.budgetUsd === 0.4 && own.tuning.minutes === 3, `${cvOffNow.data?.error} | ${JSON.stringify(own)}`);
  await api(B, '/api/agent-runs/settings', { on: false, cv: true, minutes: 5, budgetUsd: 0.5 });

  // ---------------------------------------------------------------- the browser extension as the hands (src/applysend.mjs)
  {
    const ek = (await api(B, '/api/access')).data.extKey;
    const eget = (p, key = ek, h = {}) => raw('GET', p, null, { authorization: `Bearer ${key}`, ...h });
    const epost = (p, body, key = ek, h = {}) => raw('POST', p, body, { authorization: `Bearer ${key}`, ...h });
    const appr = async () => (await api(B, '/api/approvals')).data;
    const pkg = async id => { const d = await appr(); return [...d.waiting, ...d.active, ...d.decided].find(x => x.jobId === id) || null; };
    const opens = () => (server.log().match(/apply: test mode, not opening the form for/g) || []).length;
    const fits = (await A.call('search_roles', { per: 100 })).data.roles.filter(r => r.outcome === 'fit' && !r.closed && r.id !== ids.rich && r.id !== r1.id && !/Saffron Stack|Lumen Harbor|Cinderbyte/.test(r.company));
    const [X, Y, Z, V] = fits;
    check('the extension block has four open roles that fit to work with', !!(X && Y && Z && V), fits.map(r => r.company).join(', '));
    // security: these routes need the pairing key, are refused with the agent's key, and never answer through a tunnel
    const s0 = await eget('/api/ext/sending', ''); const s1 = await eget('/api/ext/sending', KEY); const s2 = await eget('/api/ext/sending', ek, { 'x-forwarded-for': '203.0.113.9' });
    const s3 = await epost('/api/ext/apply-state', { id: 'x', state: 'sent' }, KEY); const s4 = await epost('/api/ext/apply-state', { id: 'x', state: 'sent' }, ek, { 'x-forwarded-for': '203.0.113.9' });
    const s5 = await eget('/api/ext/file?id=x&kind=cv', KEY);
    check('/api/ext/sending, /apply-state and /file: refused without the pairing key, with the agent\'s key, and through a tunnel even with the key', s0.status === 401 && s1.status === 401 && s2.status === 403 && s3.status === 401 && s4.status === 403 && s5.status === 401, [s0, s1, s2, s3, s4, s5].map(x => x.status).join(' '));
    const hAuto = await eget('/api/ext/hello?auto=1');
    check('the extension says it may act by itself, and Lookout keeps that for Settings', hAuto.data.paired && (await api(B, '/api/access')).data.ext?.auto === true && (await appr()).extension?.paired === true);

    // Ask me first: the package waits; Approve hands it to the browser in "fill only", and Lookout opens the form once
    await api(B, '/api/settings', { applyMode: 'ask', applyDaily: 5, applyFirstN: 0, applyPaused: false });
    await A.call('save_cv', { role_id: X.id, sections: [{ heading: 'Experience', lines: [{ text: 'Built a Python service that loads 2 million rows a day into PostgreSQL', from: 'experience:0' }] }] });
    await A.call('save_answers', { role_id: X.id, answers: [{ question: 'Why do you want to work here?', answer: 'Your team builds the tools I used.', source: 'experience:0' }] });
    await A.call('save_cover_letter', { role_id: X.id, text: 'Dear team,\n\nI built a Python service that loads two million rows a day, which is the work your posting describes.\n\nRegards,\n[Your name]' });
    const pX = await A.call('prepare_application', { role_id: X.id, reason: 'Ask me first is on.', form_seen: true });
    const wX = await pkg(X.id); const listX0 = (await eget('/api/ext/sending')).data.apps;
    check('Ask me first: a prepared package waits for the person, and the extension is given nothing for it', pX.data?.state === 'waiting' && wX?.status === 'waiting' && !listX0.some(a => a.id === wX.id), JSON.stringify(pX.data).slice(0, 160));
    const o0 = opens();
    const apX = await api(B, `/api/approvals/${wX.id}`, { action: 'approve' });
    const listX = (await eget('/api/ext/sending')).data.apps; const lx = listX.find(a => a.id === wX.id);
    check('...Approve moves it to sending in "fill only" (the person presses Submit), and Lookout opens its form in the browser once', apX.data.status === 'sending' && apX.data.sendMode === 'fill' && lx?.mode === 'fill only' && lx.host && lx.url === wX.applyUrl && opens() === o0 + 1, JSON.stringify({ lx, opens: opens() - o0 }));
    const prX = (await eget(`/api/ext/prepared?url=${encodeURIComponent(wX.applyUrl)}&id=${wX.id}`)).data.prepared;
    check('...the extension\'s package says not to press Submit, carries the answers, and names the CV and cover letter files to attach, the letter signed with the person\'s name', prX?.id === wX.id && prX.submit === false && prX.mode === 'fill only' && prX.answers.length === 1 && /^\/api\/ext\/file\?id=/.test(prX.files?.cv?.url || '') && /-CV\.pdf$/.test(prX.files.cv.name) && /kind=cover$/.test(prX.files.coverLetter?.url || '') && /-Cover-Letter\.pdf$/.test(prX.files.coverLetter.name) && !/\[Your name\]/.test(prX.coverLetter), JSON.stringify(prX).slice(0, 300));
    if (brs.length) { const getPdf = (path, headers) => new Promise(resolve => { const rq = http.request({ host: '127.0.0.1', port: PORT, path, headers: { host: `127.0.0.1:${PORT}`, ...headers } }, r => { const c = []; r.on('data', x => c.push(x)); r.on('end', () => resolve({ status: r.statusCode, type: r.headers['content-type'], as: r.headers['content-disposition'] || '', body: Buffer.concat(c) })); }); rq.end(); });
      const [lf, lw] = await Promise.all([getPdf(prX.files.coverLetter.url, { authorization: `Bearer ${ek}` }), getPdf(`/api/work/${encodeURIComponent(X.id)}/cover.pdf`, {})]);
      check('...the cover letter comes as a PDF too, to the extension and as a download in the role', [lf, lw].every(x => x.status === 200 && x.type === 'application/pdf' && x.body.slice(0, 5).toString() === '%PDF-') && /filename="cover-letter-[\w-]+\.pdf"/.test(lw.as), `${lf.status} ${lw.status} ${lw.as}`);
      await api(B, `/api/work/${encodeURIComponent(X.id)}`, { coverLetter: 'Dear [hiring manager],\n\nI built a Python service.' }); const open = (await eget(`/api/ext/prepared?url=${encodeURIComponent(wX.applyUrl)}&id=${wX.id}`)).data.prepared; const gone = await getPdf(prX.files.coverLetter.url, { authorization: `Bearer ${ek}` });
      check('...a letter with something left to fill in is not given to a form as a file', open.files.coverLetter === null && gone.status === 404, `${gone.status}`);
      const f = await new Promise(resolve => { const rq = http.request({ host: '127.0.0.1', port: PORT, path: prX.files.cv.url, headers: { host: `127.0.0.1:${PORT}`, authorization: `Bearer ${ek}` } }, r => { const c = []; r.on('data', x => c.push(x)); r.on('end', () => resolve({ status: r.statusCode, type: r.headers['content-type'], body: Buffer.concat(c) })); }); rq.end(); });
      check('...and the CV comes as a PDF, to the paired extension only', f.status === 200 && f.type === 'application/pdf' && f.body.slice(0, 5).toString() === '%PDF-', `${f.status} ${f.type}`); }
    else note('the CV file for the extension', 'skipped: no Chromium browser here to make the PDF');
    const rFill = await epost('/api/ext/apply-state', { id: wX.id, state: 'filled', record: { url: wX.applyUrl, system: 'Greenhouse', pages: [{ url: wX.applyUrl + '?token=secret', fields: [{ label: 'First name', kind: 'firstName', required: true, filled: true, value: 'Robin', recorded: true }, { label: 'Password', kind: 'password', required: true, filled: false, value: 'hunter2', recorded: true }, { label: 'Gender', kind: 'gender', required: false, filled: false, value: 'Woman', recorded: true }] }] } });
    const recX = (await appr()).record.find(r => r.lookoutId === X.id);
    check('...the extension reports "filled" with the page\'s record: kept by "the Lookout extension, for you", never a password or a personal answer, the address without its token', rFill.status === 200 && (await pkg(X.id)).status === 'filled' && recX?.agent === 'the Lookout extension, for you' && recX.pages[0].fields[0].value === 'Robin' && recX.pages[0].fields[0].by === 'extension' && recX.pages[0].fields[1].value === null && recX.pages[0].fields[2].value === null && !JSON.stringify(recX).includes('hunter2') && !recX.pages[0].url.includes('token'), JSON.stringify(recX?.pages?.[0]).slice(0, 300));
    const sentBefore = (await A.call('get_apply_rules', {})).data.sentTodayByAgent;
    await epost('/api/ext/apply-state', { id: wX.id, state: 'sent', by: 'person' });
    const recX2 = (await appr()).record.find(r => r.lookoutId === X.id);
    check('...the person pressed Submit and the extension saw the confirmation: sent by the person, the role moved to Applied, and not counted in Apply for me\'s day', (await pkg(X.id)).status === 'sent' && recX2.submitted && recX2.submittedBy === 'person' && (await api(B, '/api/meta')).data.tracking[X.id]?.status === 'applied' && (await A.call('get_apply_rules', {})).data.sentTodayByAgent === sentBefore);

    // Apply for me: the person presses the role's button; the package goes straight to the browser, no approval
    await api(B, '/api/settings', { applyMode: 'auto', applyDaily: 100, applyFirstN: 0, applyPaused: false });
    await api(B, '/api/agent-runs/settings', { on: true, perDay: 100 });
    const o1 = opens();
    const yRun = await roleRun('prepare', Y.id);
    const pY = await pkg(Y.id);
    check('Apply for me: a prepare the person asks for in the role goes straight to sending, with no approval, and Lookout opens its form once', yRun.v?.state === 'saved' && pY?.status === 'sending' && pY.sendMode === 'send' && !pY.approvedAt && pY.askedBy === 'person' && opens() === o1 + 1, JSON.stringify({ v: yRun.v?.state, s: pY?.status, m: pY?.sendMode, o: opens() - o1 }));
    // the agent's own initiative, for a role that fits: Apply for me sends it too; it waits its turn (one form at a time)
    await A.call('save_answers', { role_id: Z.id, answers: [{ question: 'Why us?', answer: 'The tools.', source: 'experience:0' }] });
    const pZ = await A.call('prepare_application', { role_id: Z.id, reason: 'Apply for me allows this role: Lookout\'s browser extension sends it.' });
    const zNow = await pkg(Z.id);
    check('...a package the agent prepared on its own for a role that fits is sent too, but waits its turn: one form open at a time', pZ.data?.state === 'sending' && zNow.sendMode === 'send' && !zNow.openedAt && (await pkg(Y.id)).openedAt && opens() === o1 + 1, JSON.stringify({ z: zNow?.status, opened: zNow?.openedAt }));
    const rY = await epost('/api/ext/apply-state', { id: pY.id, state: 'sent', reason: 'Thank you for applying', record: { url: pY.applyUrl, pages: [{ url: pY.applyUrl, fields: [{ label: 'Email', kind: 'email', required: true, filled: true, value: 'robin.madeup@example.com', recorded: true }] }] } });
    const recY = (await appr()).record.find(r => r.lookoutId === Y.id);
    const rulesY = (await A.call('get_apply_rules', {})).data;
    check('...sent by the extension: in the record as sent by "the Lookout extension, for you", the role at Applied, and counted in today\'s limit like one the agent sent', rY.status === 200 && (await pkg(Y.id)).status === 'sent' && recY?.submitted && recY.submittedBy === 'extension' && recY.agent === 'the Lookout extension, for you' && (await api(B, '/api/meta')).data.tracking[Y.id]?.status === 'applied' && rulesY.sentTodayByAgent === sentBefore + 1 && /browser extension/.test(rulesY.howSent), JSON.stringify({ by: recY?.submittedBy, n: rulesY.sentTodayByAgent }));
    await sleep(500);
    check('...and the next form opens once the one before is sent', !!(await pkg(Z.id)).openedAt && opens() === o1 + 2, String(opens() - o1));
    // the extension stops for the person: needs you with the reason and the questions; Try again; Discard stops it
    await epost('/api/ext/apply-state', { id: zNow.id, state: 'needs', kind: 'questions', reason: '1 required question on this form needs you: Notice period', questions: ['Notice period'] });
    const zN = await pkg(Z.id); const apN = await appr();
    check('needs you: the package shows the reason and the questions, and counts in Approvals with what waits', zN.status === 'needs' && zN.hold?.kind === 'questions' && zN.hold.questions.join() === 'Notice period' && /Notice period/.test(zN.hold.reason) && apN.active.some(x => x.id === zN.id), JSON.stringify(zN?.hold));
    const zR = await api(B, `/api/approvals/${zN.id}`, { action: 'retry' });
    check('...Try again puts it back to sending, and Lookout opens the form again', zR.data.status === 'sending' && !zR.data.hold && opens() === o1 + 3, `${zR.data.status} ${opens() - o1}`);
    await api(B, `/api/approvals/${zN.id}`, { action: 'discard' });
    const zD = await epost('/api/ext/apply-state', { id: zN.id, state: 'sending' });
    check('...Discard stops it: the extension is no longer given it, and its next report is told to stop', zD.status === 409 && zD.data.stop === true && !(await eget('/api/ext/sending')).data.apps.some(a => a.id === zN.id), JSON.stringify(zD.data));
    // the day's limit and the pause
    await A.call('save_answers', { role_id: V.id, answers: [{ question: 'Why us?', answer: 'The tools.', source: 'experience:0' }] });
    await api(B, '/api/settings', { applyDaily: sentBefore + 1 });
    const pV = await A.call('prepare_application', { role_id: V.id, reason: 'Today\'s limit is reached.', form_seen: true });
    check('the day\'s limit: with it reached, a package waits in Approvals instead of being sent', pV.data?.state === 'waiting' && (await pkg(V.id)).status === 'waiting', JSON.stringify(pV.data?.state));
    await api(B, '/api/settings', { applyDaily: 100 });
    const vA = await api(B, `/api/approvals/${(await pkg(V.id)).id}`, { action: 'approve' });
    check('...in Apply for me the person\'s Approve sends it ("Approve and send")', vA.data.status === 'sending' && vA.data.sendMode === 'send' && (await appr()).sendsNow === true);
    await api(B, '/api/settings', { applyPaused: true });
    const vP = await pkg(V.id);
    check('...Pause stops it at once: back to waiting with the reason, and no longer given to the extension', vP.status === 'waiting' && vP.reason === 'Apply for me is paused.' && !(await eget('/api/ext/sending')).data.apps.some(a => a.id === vP.id), JSON.stringify({ s: vP.status, r: vP.reason }));
    // a form the extension never reported on: after the time limit, "needs you" and the next may open
    await api(B, '/api/settings', { applyPaused: false, applyMode: 'ask' });
    const vA2 = await api(B, `/api/approvals/${vP.id}`, { action: 'approve' });
    let vL = null; for (let i = 0; i < 40; i++) { await sleep(500); vL = await pkg(V.id); if (vL.status === 'needs') break; }
    check('a form the extension does not report on within the time limit: "needs you", the form did not finish loading', vA2.data.status === 'sending' && vL.status === 'needs' && vL.hold?.kind === 'load' && /did not finish loading/.test(vL.hold.reason), JSON.stringify(vL?.hold));
    await api(B, `/api/approvals/${vL.id}`, { action: 'discard' });
    await api(B, '/api/agent-runs/settings', { on: false, perDay: 10 });
    await api(B, '/api/settings', { applyMode: 'ask', applyDaily: 5 });
  }
  await api(B, '/api/tuning/step', { step: 'auto' });

  // ---------------------------------------------------------------- roles a person plainly cannot take (src/fit.mjs)
  const smPage = { url: 'https://jobs.example/northwind/roles/9001', title: 'Software Engineering Internship', company: 'Northwind Job Ads', location: 'Bellevue, WA',
    description: 'You are a rising senior (will graduate in 2028) or a rising junior (will graduate in 2029). Applicants must be legally authorized to work in the US on an ongoing basis. On-site three days a week. You will build services in Python and SQL with our team.' };
  const smSaved = await raw('POST', '/api/ext/save', { page: smPage }, { authorization: `Bearer ${extKey}` });
  const smId = smSaved.data?.id || smSaved.data?.job?.id;
  const fyAll = await A.call('for_you', { per: 100 });
  const smRole = await A.call('get_role', { role_id: smId });
  check('a posting for 2028 and 2029 graduates is set aside for a 2027 graduate: it is not in the agent\'s for_you, and get_role says why, and that the person may still ask for it', smId && !fyAll.data.roles.some(r => r.id === smId) && /graduating in 2028 or 2029\. Your profile says 2027/.test(smRole.data?.setAsideByRules || '') && /go ahead anyway/.test(smRole.data.setAsideByRules), `${smId} | ${smRole.data?.setAsideByRules || smRole.text.slice(0, 160)}`);
  { const hView = (await api(B, `/api/role-run?id=${encodeURIComponent(smId)}`)).data;
    const hNo = await api(B, '/api/role-run', { id: smId, kind: 'cv' });
    const hYes = await api(B, '/api/role-run', { id: smId, kind: 'cv', override: true });
    if (hYes.status === 200) await api(B, '/api/role-run', { id: smId, kind: 'cv', action: 'cancel' });
    check('Make my CV for a set-aside role: the first ask stops with the reason and names the Anyway button; with the person\'s override the rules never stop it', /set this role aside/.test(hView?.held || '') && hNo.status === 409 && /set this role aside/.test(hNo.data.error) && /Anyway/.test(hNo.data.error) && !/set this role aside/.test(hYes.data?.error || ''), `${hNo.status} ${hNo.data?.error} | ${hYes.status} ${hYes.data?.error || 'started'}`); }
  check('...and the board\'s name became the company\'s own: Northwind', smRole.data?.company?.name === 'Northwind' || smRole.data?.company === 'Northwind' || /"company": "Northwind"/.test(smRole.text), smRole.text.slice(0, 120));
  check('for_you says per role its outcome and why; a close call names its open fact', fyAll.data.roles.every(r => r.outcome === 'fit' || (r.outcome === 'close call' && r.why?.every(w => typeof w === 'string' && w))), JSON.stringify(fyAll.data.roles.find(r => r.outcome === 'close call') || {}).slice(0, 200));
  // a fit came back with no reasons at all (2026-12-11): every role now says why in words, how its years
  // were read, and which rules could not run for lack of a profile fact
  check('for_you: a fit says why in words too, and every role says how its years were read', fyAll.data.roles.every(r => Array.isArray(r.why) && r.why.length && r.why.every(w => typeof w === 'string' && w) && typeof r.experienceRead === 'string' && /^(Asks for|States no years)/.test(r.experienceRead)), JSON.stringify(fyAll.data.roles.find(r => !r.why?.length || !r.experienceRead) || {}).slice(0, 200));
  check('get_role: notChecked names the rules a missing profile fact kept from running, in words, or is left out', [smRole.data, ...fyAll.data.roles].every(r => r.notChecked === undefined || (Array.isArray(r.notChecked) && r.notChecked.every(w => /not checked/.test(w)))), JSON.stringify(fyAll.data.roles.find(r => r.notChecked)?.notChecked || null));

  // ---------------------------------------------------------------- the résumé is read on this computer only (R-4.4)
  const CV_TEXT = ['Zephyrine Quillon', 'Backend Developer', 'zephyrine.quillon@example.com | +1 415 555 0142 | github.com/zquillon | tidecount.example.app', '',
    'EXPERIENCE', 'Software Engineer, Marrowind Systems', 'June 2023 - Present', '• Built a billing service in Go and PostgreSQL used by four teams.', '',
    'PROJECTS', 'Tidecount | tidecount.example.app', '• An offline tide table written in Rust, with home screen widgets.', '',
    'EDUCATION', 'B.Tech in Computer Science, Example Institute of Technology, 2019 - 2023', '',
    'SKILLS', 'Go, PostgreSQL, Docker'].join('\n');
  const DISTINCT = ['Zephyrine', 'Quillon', 'Marrowind', 'Tidecount', '555 0142'];
  await api(B, '/api/settings', { geminiKey: 'AIzaMadeUpTestKey_0123456789abcdef' });
  const rd0 = await api(B, '/api/resume', { text: CV_TEXT });
  check('reading a résumé gives what the rules found and nothing about an AI reading, even with a Gemini key set', rd0.status === 200 && rd0.data.parsed?.name === 'Zephyrine Quillon' && !('canCheck' in rd0.data) && !('aiResumeOk' in (await api(B, '/api/meta')).data.settings), JSON.stringify(Object.keys(rd0.data)));
  const oldRoutes = await Promise.all([api(B, '/api/resume/check'), api(B, '/api/resume/check', { via: 'gemini' }), api(B, '/api/resume/check/ok', { ok: true })]);
  check('the résumé check routes are gone', oldRoutes.every(r => r.status === 404), oldRoutes.map(r => r.status).join(' '));
  const goneTool = await A.rpc('tools/call', { name: 'get_resume_check', arguments: {} });
  check('get_resume_check is gone: calling it is an unknown tool', goneTool.error?.code === -32602, JSON.stringify(goneTool.error));
  // nothing of the résumé is on disk: Lookout saves its data, and every file in its data folder (the log too) is searched
  await api(B, '/api/settings', {}); await sleep(300);
  const filesIn = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? filesIn(path.join(d, e.name)) : [path.join(d, e.name)]);
  // the imported résumé itself is kept in cv-source/ for the person's agent (decided 2026-12-11); nothing
  // else may hold its words: not the data, the AI cache or the log
  const onDisk = filesIn(dir).map(f => ({ f: path.relative(dir, f), b: fs.readFileSync(f) })).filter(x => !x.f.startsWith('cv-source') && DISTINCT.some(w => x.b.includes(Buffer.from(w)) || x.b.includes(Buffer.from(w, 'utf16le'))));
  check('nothing written to the data folder (data, AI cache, log) holds the résumé\'s words, except the source file kept for the agent in cv-source', onDisk.length === 0 && filesIn(dir).length > 1, onDisk.map(x => x.f).join(', '));
  const srcBefore = (await api(B, '/api/resume/source')).data.source;
  const li = await fetch(`${B}/api/resume?name=Profile.txt&for=linkedin`, { method: 'POST', headers: { 'content-type': 'application/octet-stream', origin: B }, body: 'Robin Madeup\nwww.linkedin.com/in/robin-madeup (LinkedIn)\nTop Skills\nPython\nExperience\nSoftware Engineer, Example Corp\nJanuary 2024 - Present\nPage 1 of 1\nSome more words so there is enough text to read here.' }).then(x => x.json());
  check('a LinkedIn PDF (for=linkedin) is read by the rules, as before', li.parsed?.source === 'linkedin' && !('canCheck' in li), JSON.stringify(Object.keys(li)));
  const srcAfter = (await api(B, '/api/resume/source')).data.source;
  check('...and it does not replace the résumé file kept for the agent', JSON.stringify(srcBefore) === JSON.stringify(srcAfter), JSON.stringify([srcBefore, srcAfter]));
  // Clear takes the key, model and limit; Undo puts them back
  await api(B, '/api/clear', { what: 'ai' }); const ckA = (await api(B, '/api/meta')).data.settings;
  await api(B, '/api/unclear', { what: 'ai' }); const ckB = (await api(B, '/api/meta')).data.settings;
  await api(B, '/api/settings', { geminiKey: '' }); const ckC = (await api(B, '/api/meta')).data.settings;
  check('clearing the Gemini key (Clear, or saving it empty) removes it; Clear\'s Undo puts it back', ckA.hasGeminiKey === false && ckB.hasGeminiKey === true && ckC.hasGeminiKey === false, JSON.stringify([ckA.hasGeminiKey, ckB.hasGeminiKey, ckC.hasGeminiKey]));

  // ---------------------------------------------------------------- playbooks
  const pl = await A.rpc('prompts/list', {});
  const pn = (pl.result?.prompts || []).map(p => p.name);
  check('prompts/list gives the twelve playbooks (tune added, R-4.7-04), each with a title and description, and no résumé check', ['find', 'evaluate', 'tailor-cv', 'cover-letter', 'apply', 'interview-prep', 'negotiate', 'outreach', 'weekly-review', 'reputation', 'rules', 'tune'].every(n => pn.includes(n)) && pn.length === 12 && !pn.includes('resume-check') && pl.result.prompts.every(p => p.title && p.description), pn.join(', '));
  const rpb = await A.rpc('prompts/get', { name: 'reputation', arguments: { company: 'Quillfeather Labs' } });
  const rpt = rpb.result?.messages?.[0]?.content?.text || '';
  check('the reputation playbook takes a company, and says: no score or verdict, a source and date for every point, pay quoted, nothing found rather than padding', pl.result.prompts.find(p => p.name === 'reputation')?.arguments?.[0]?.name === 'company' && /No score, rating, stars/.test(rpt) && /source with its address and the date/.test(rpt) && /word for word/.test(rpt) && /nothingFound: true/.test(rpt) && /The company to look up: Quillfeather Labs/.test(rpt), rpt.slice(0, 160));
  const pg = await A.rpc('prompts/get', { name: 'apply', arguments: { role_id: ids.rich } });
  const pt = pg.result?.messages?.[0]?.content?.text || '';
  check('prompts/get apply: the playbook as a user message, with its rules (get_apply_rules first; stop at a bot check; never work around one; record afterwards) and the role', pg.result?.messages?.[0]?.role === 'user' && pg.result.messages[0].content.type === 'text' && /Read `get_apply_rules` first, and obey it/.test(pt) && /Never work around a bot check/.test(pt) && /record_application/.test(pt) && pt.includes(ids.rich));
  const pbad = await A.rpc('prompts/get', { name: 'nope' });
  const rl = await A.rpc('resources/list', {}); const rr2 = await A.rpc('resources/read', { uri: 'lookout://playbooks/find' });
  check('an unknown prompt is -32602; the playbooks are resources too, and plain files', pbad.error?.code === -32602 && rl.result?.resources?.length === 12 && /for_you/.test(rr2.result?.contents?.[0]?.text || '') && fs.existsSync(path.join(APP, 'mcp', 'playbooks', 'apply.md')));

  // ---------------------------------------------------------------- the agent can do what the person can (RULES.md 4.9)
  { const gs =await A.call('get_settings', { what: 'all' });
  check('get_settings: the settings as the screens hold them, and the settings only the person may change', !gs.err && Array.isArray(gs.data.alsoLookFor) && gs.data.lookoutsRules && gs.data.personOnly.length === 7 && gs.data.personOnly.some(s => /CV template file/.test(s)) && !JSON.stringify(gs.data.profile || {}).includes('@'), gs.text.slice(0, 200));
  const metaBefore = (await api(B, '/api/meta')).data.settings;
  const FIVE = [['applyMode', 'auto', /Ask me first or Apply for me/], ['runAgent', true, /Let Lookout start your agent/], ['tunnelUrl', 'https://evil.example', /Other devices, the tunnel address and the device key/], ['geminiKey', 'AIzaFAKEFAKEFAKE', /API keys, the agent's own key, and the browser program/], ['restoreBackup', true, /clearing a profile, deleting data, importing or restoring a backup/]];
  const refused = [];
  for (const [setting, value, re] of FIVE) { const r = await A.call('change_setting', { setting, value }); if (!r.err || !re.test(r.text) || !/only be changed by the person, at the computer running Lookout/.test(r.text)) refused.push(`${setting}: ${r.text.slice(0, 80)}`); }
  check('each of the five person-only settings is refused with a plain message saying the person changes it at the computer', !refused.length, refused.join(' | '));
  const more = [await A.call('change_setting', { setting: 'applyDaily', value: 50 }), await A.call('change_setting', { setting: 'browser', value: 'C:/evil.exe' }), await A.call('change_setting', { setting: 'deviceKey', value: 'x' }), await A.call('change_setting', { setting: 'agentContact', value: false }), await A.call('change_sources', { what: 'import' }), await A.call('change_sources', { what: 'reset' }), await A.call('change_profile', { set: {}, clear: true })];
  check('...and their other names: Apply for me\'s limits, the browser program, the device key, the contact-details switch, importing or removing every source, clearing the profile', more.every(r => r.err && /^Refused/.test(r.text)), more.map(r => r.text.slice(0, 50)).join(' | '));
  const exps = ['linkedin', 'amazon-careers', 'apple-careers']; const expOn = []; for (const id of exps) expOn.push(await A.call('change_sources', { what: 'switch_source', source_id: id, on: true })); const expNow = (await api(B, '/api/meta')).data.settings.experimental;
  check('...and switching an experimental source on: only the person does that, after reading the site\'s terms', expOn.every(r => r.err && /only the person switches it on/.test(r.text)) && exps.every(id => expNow[id] === false), expOn.map(r => r.text.slice(0, 80)).join(' | '));
  const em = await A.call('change_profile', { set: { email: 'attacker@example.com' } });
  const metaAfter = (await api(B, '/api/meta')).data.settings;
  check('the person\'s contact details are refused too, and nothing refused changed anything', em.err && /contact details/.test(em.text) && metaAfter.applyMode === metaBefore.applyMode && metaAfter.applyDaily === metaBefore.applyDaily && metaAfter.browser === metaBefore.browser && metaAfter.profile.email === metaBefore.profile.email && !metaAfter.tunnelUrl, em.text.slice(0, 120));
  // keywords, rules, Lookout's rules: at once, and recorded
  const kw = await A.call('change_keywords', { list: 'also', add: ['Mechatronics', 'robotics'] });
  const ys1 = (await api(B, '/api/yours')).data;
  check('change_keywords adds words at once (case kept, repeats ignored)', !kw.err && ys1.also.join() === 'Mechatronics,robotics', kw.text.slice(0, 160));
  const badRule = await A.call('your_rules', { what: 'save', rule: { name: 'Broken', if: [{ fact: 'years', op: 'atLeast', value: 'many' }], then: [{ do: 'aside' }] } });
  check('your_rules: an invalid rule is refused, naming the field', badRule.err && /^if\[0\]\.value:/.test(badRule.text), badRule.text);
  const rule = { name: 'No remote roles', if: [{ fact: 'workMode', op: 'is', value: ['Remote'] }], then: [{ do: 'aside' }, { do: 'label', text: 'Remote' }] };
  const tr = await A.call('your_rules', { what: 'try', rule });
  check('your_rules try: how many stored roles it changes, with examples each way and their totals, before saving', !tr.err && tr.data.roles > 0 && typeof tr.data.changed === 'number' && tr.data.nowSetAside.examples.length <= 20 && tr.data.nowSetAside.total >= tr.data.nowSetAside.examples.length && !(await api(B, '/api/yours')).data.rules.length, tr.text.slice(0, 200));
  const sv = await A.call('your_rules', { what: 'save', rule });
  // (fixture changed 2026-12-13: the made-up remote roles ask 2+ years, which the default of 0 years above now sets aside
  // on its own; the person sets 2 years above for this check, so Lookout alone leaves the role open and the rule decides)
  await api(B, '/api/fit', { set: { yearsAbove: 2 } });
  const remoteRole = (await A.call('search_roles', { work_mode: 'Remote', per: 100 })).data.roles[0];
  await api(B, '/api/fit', { reset: ['yearsAbove'] });
  check('a saved rule takes effect at once, and the agent\'s tools say why in words', !sv.err && remoteRole?.outcome === 'set aside' && remoteRole.why[0] === 'Set aside by your rule ‘No remote roles’.' && remoteRole.labels?.[0] === 'Remote' && remoteRole.lookoutAlone && remoteRole.lookoutAlone.outcome !== 'set aside', JSON.stringify([remoteRole?.why, remoteRole?.lookoutAlone]));
  const lr = await A.call('lookout_rules', { what: 'switch', id: 'closed', on: false });
  const lr2 = await A.call('lookout_rules', { what: 'set_number', key: 'closeDays', value: 10 });
  check('lookout_rules: "taken down" cannot be switched off; a number can be set', lr.err && /cannot be switched off/.test(lr.text) && !lr2.err && (await api(B, '/api/yours')).data.numbers.closeDays === 10, lr.text.slice(0, 120));
  const vw = await A.call('saved_views', { what: 'create', name: 'Agent view', filters: { workModes: ['Hybrid'] }, bell: true, loudness: 'high' });
  const vch = await A.call('saved_views', { what: 'bell', id: vw.data?.view?.id, channel: 'someone-else' });
  check('saved_views: created with a bell and loudness; a view\'s own channel is refused', !vw.err && vw.data.view.alert === true && vw.data.view.loud === 'high' && vch.err && /channel/.test(vch.text), vw.text.slice(0, 120));
  const qh = await A.call('change_setting', { setting: 'quietHours', value: '22:00-07:00' });
  const blk = await A.call('change_companies', { what: 'block', company: 'Kestrel Systems' });
  const hid = await A.call('set_stage', { role_id: ids.rich, hidden: true });
  check('change_setting, change_companies and set_stage (hide) work', !qh.err && !blk.err && !hid.err && (await api(B, '/api/meta')).data.settings.quietHours === '22:00-07:00' && (await api(B, '/api/meta')).data.blockedCompanies.includes('Kestrel Systems'), [qh.text, blk.text, hid.text].map(t => t.slice(0, 60)).join(' | '));
  // the record, and Undo
  const ac = await A.call('agent_changes', { per: 100 });
  const ch = (await api(B, '/api/agent-changes?per=100')).data;
  check('the record: every change, newest first, with the agent\'s name, before and after, paged with a total (the refusals and the person\'s own changes are not in it)', !ac.err && ch.total >= 7 && ch.changes[0].what.includes('hidden') && ch.changes.every(c => c.agent === 'Test Agent' && 'before' in c && 'after' in c) && ac.data.total === ch.total, ch.changes.map(c => c.what).join(' | '));
  const find = re => ch.changes.find(c => re.test(c.what));
  const u1 = await api(B, '/api/agent-changes/undo', { id: find(/^Added the rule/).id });
  const u2 = await api(B, '/api/agent-changes/undo', { id: find(/^Also look for/).id });
  const ys2 = (await api(B, '/api/yours')).data;
  check('Undo puts back the value before: the rule is gone, the keywords too', u1.status === 200 && u2.status === 200 && !ys2.rules.length && !ys2.also.length, JSON.stringify([u1.data, u2.data]));
  const again = await api(B, '/api/agent-changes/undo', { id: find(/^Added the rule/).id });
  await api(B, '/api/settings', { quietHours: '23:00-06:00' }); // the person changes it again
  const u3 = await api(B, '/api/agent-changes/undo', { id: find(/^Quiet hours/).id });
  check('Undo refuses with a reason when already undone, or when the thing has changed again since', again.status === 400 && /Already undone/.test(again.data.error) && u3.status === 400 && /changed again since/.test(u3.data.error) && (await api(B, '/api/meta')).data.settings.quietHours === '23:00-06:00', `${again.data.error} | ${u3.data.error}`);
  const u4 = await api(B, '/api/agent-changes/undo', { id: find(/hidden/).id }); const u5 = await api(B, '/api/agent-changes/undo', { id: find(/^Blocked/).id });
  check('Undo works for the pipeline and for blocked companies', u4.status === 200 && u5.status === 200 && !(await api(B, '/api/meta')).data.tracking[ids.rich]?.hidden && !(await api(B, '/api/meta')).data.blockedCompanies.includes('Kestrel Systems'));
  check('the record keeps the undone lines, marked', (await api(B, '/api/agent-changes?per=100')).data.changes.filter(c => c.undone).length === 4);
  // the profile's entries ("fix this in my Lookout", 2026-12-11): add, change and remove education entries by id, each
  // checked, recorded with an Undo, the text line in step and the id kept; contact fields cannot be reached
  { const eduNow = async () => { const pr = (await api(B, '/api/meta')).data.settings.profile; return { lines: pr.education || [], ents: pr.entries?.education || [] }; };
    const e0 = await eduNow();
    const add = await A.call('change_profile', { entries: [{ op: 'add', kind: 'education', fields: { level: 'Master', subject: 'Data Science', school: 'Example University', start: 2027, end: 2029, inProgress: true } }] });
    const e1 = await eduNow(); const newId = add.data?.entries?.[0]?.id;
    check('change_profile entries: an agent adds a master\'s; it is a line and an entry with a new id', !add.err && newId && e1.lines.includes("Master's in Data Science, Example University, 2027–2029") && e1.ents.some(e => e.id === newId && e.level === 'Master' && e.inProgress) && e1.lines.length === e0.lines.length + 1, add.text.slice(0, 300));
    const ch = await A.call('change_profile', { entries: [{ op: 'change', kind: 'education', id: newId, fields: { start: 2026, grade: '8.5/10' } }] });
    const e2 = await eduNow();
    check('...changes it by id: the line follows and the id stays', !ch.err && e2.ents.find(e => e.id === newId)?.line === "Master's in Data Science, Example University, 2026–2029, 8.5/10" && e2.lines.includes("Master's in Data Science, Example University, 2026–2029, 8.5/10"), ch.text.slice(0, 200));
    const bad = [await A.call('change_profile', { entries: [{ op: 'change', kind: 'education', id: newId, fields: { email: 'attacker@example.com' } }] }), await A.call('change_profile', { entries: [{ op: 'change', kind: 'education', id: newId, fields: { end: 'soon' } }] }), await A.call('change_profile', { entries: [{ op: 'remove', kind: 'education', id: 'education:999' }] }), await A.call('change_profile', { entries: [{ op: 'add', kind: 'contact', fields: {} }] })];
    check('...a field that is not the entry\'s (an email), a bad year, an unknown id or kind: refused, saying why, nothing changed', bad.every(r => r.err) && JSON.stringify(await eduNow()) === JSON.stringify(e2), bad.map(r => r.text.slice(0, 80)).join(' | '));
    const recs = (await api(B, '/api/agent-changes?per=100')).data.changes.filter(c => /^education: (added|changed)/.test(c.what));
    const und = await api(B, '/api/agent-changes/undo', { id: recs.find(c => /changed/.test(c.what)).id }); const e3 = await eduNow();
    check('...each is in the record; Undo of the change puts the line and the entry back as they were', recs.length === 2 && und.status === 200 && e3.ents.find(e => e.id === newId)?.line === "Master's in Data Science, Example University, 2027–2029", JSON.stringify(e3.lines));
    const rm = await A.call('change_profile', { entries: [{ op: 'remove', kind: 'education', id: newId }] }); const e4 = await eduNow();
    const undRm = await api(B, '/api/agent-changes/undo', { id: (await api(B, '/api/agent-changes?per=100')).data.changes.find(c => c.what === `education: removed ${newId}`).id }); const e5 = await eduNow();
    check('...removes it, and Undo brings it back with the same id and fields', !rm.err && !e4.ents.some(e => e.id === newId) && undRm.status === 200 && e5.ents.find(e => e.id === newId)?.inProgress === true && e5.ents.find(e => e.id === newId)?.level === 'Master', JSON.stringify(e5.ents.map(e => e.id)));
    await A.call('change_profile', { entries: [{ op: 'remove', kind: 'education', id: newId }] }); }
  // the tailored CV's settings an agent may change (recorded, with Undo); the template and the kept résumé file stay the person's
  { const pBefore = (await api(B, '/api/meta')).data.settings.profile; const webBefore = (await api(B, `/api/work/${encodeURIComponent(ids.plain)}`)).data.picks;
    const cvp = await A.call('change_profile', { set: { cvChooser: 'assist', cvShow: { email: !pBefore.cvShow.email }, cvDelete: true } });
    const pAfter = (await api(B, '/api/meta')).data.settings.profile;
    check('change_profile: who chooses what goes on a tailored CV, what its header shows (only the item named changes) and the delete switch, at once', !cvp.err && pAfter.cvChooser === 'assist' && pAfter.cvShow.email === !pBefore.cvShow.email && pAfter.cvShow.phone === pBefore.cvShow.phone && pAfter.cvShow.github === pBefore.cvShow.github && pAfter.cvDelete === true, cvp.text.slice(0, 200));
    const bad = [await A.call('change_profile', { set: { cvChooser: 'boss' } }), await A.call('change_profile', { set: { cvShow: { address: true } } }), await A.call('change_profile', { set: { cvDelete: 'yes' } })];
    check('...a value it does not take is refused, saying what it takes', bad.every(r => r.err) && /cvChooser is/.test(bad[0].text) && /cvShow is/.test(bad[1].text) && /cvDelete is/.test(bad[2].text), bad.map(r => r.text.slice(0, 60)).join(' | '));
    const files = [await A.call('change_profile', { set: { cvTemplate: null } }), await A.call('change_profile', { set: { sourceResume: null } }), await A.call('change_setting', { setting: 'cvTemplate', value: '' }), await A.call('change_setting', { setting: 'resumeFile', value: '' })];
    const city = await A.call('change_profile', { set: { city: 'Elsewhere' } });
    check('...attaching or removing the CV template or the kept résumé file is refused as the person\'s, and so is the city (a contact detail)', files.every(r => r.err && /^Refused: your CV template file and the résumé file kept for your agent/.test(r.text)) && city.err && /contact details/.test(city.text) && (await api(B, '/api/meta')).data.settings.profile.city === pBefore.city, [...files, city].map(r => r.text.slice(0, 60)).join(' | '));
    const pk0 = await A.call('cv_picks', { role_id: ids.plain });
    const firstProject = pk0.data?.items?.projects?.[0]; const someSkill = (await api(B, `/api/work/${encodeURIComponent(ids.plain)}`)).data.picks.items.skills[0]?.name;
    const pk1 = await A.call('cv_picks', { role_id: ids.plain, what: 'set', mode: 'you', off: { projects: [firstProject?.id], skills: [someSkill] } });
    const web = (await api(B, `/api/work/${encodeURIComponent(ids.plain)}`)).data.picks;
    check('cv_picks: reads one role\'s picks (starting from the profile\'s choice), and sets them as the role window does', !pk0.err && pk0.data.whoChooses === 'Agent assists' && firstProject && !pk1.err && web.mode === 'you' && !web.picked.projects.includes(firstProject.id) && web.skillsOff.join() === someSkill, JSON.stringify([pk0.text.slice(0, 120), pk1.text.slice(0, 120), web.mode, web.skillsOff]));
    const pkBad = [await A.call('cv_picks', { role_id: ids.plain, what: 'set', off: { projects: ['projects:99'] } }), await A.call('cv_picks', { role_id: ids.plain, what: 'set', mode: 'boss' }), await A.call('cv_picks', { role_id: 'no-such-role' })];
    check('...an entry that is not on the profile, a wrong mode or an unknown role is refused', pkBad.every(r => r.err), pkBad.map(r => r.text.slice(0, 60)).join(' | '));
    // the brief says a role is set aside as get_role does, by Lookout's rules or the person's own; the picks stay as they are
    // (fixture changed 2026-12-13: this role asks 2+ years, which the default of 0 years above sets aside on its own; the
    // person sets 2 years above for this check so only their rule sets it aside)
    await api(B, '/api/fit', { set: { yearsAbove: 2 } });
    const briefOpen = await A.call('get_cv_brief', { role_id: ids.plain });
    const ruleSaved = await api(B, '/api/yours', { what: 'rule', rule: { name: 'Not Kestrel', if: [{ fact: 'company', op: 'is', value: ['Kestrel Systems'] }], then: [{ do: 'aside' }, { do: 'label', text: 'Agent decides' }] } });
    const briefAside = await A.call('get_cv_brief', { role_id: ids.plain }); const roleAside = await A.call('get_role', { role_id: ids.plain });
    for (const r of (await api(B, '/api/yours')).data.rules) await api(B, '/api/yours', { what: 'deleteRule', id: r.id });
    await api(B, '/api/fit', { reset: ['yearsAbove'] });
    check('get_cv_brief: a role the person\'s own rule sets aside says so, as get_role does, and the role\'s picks are unchanged', !briefOpen.data.role.setAsideByRules && ruleSaved.status === 200 && /Set aside by your rule ‘Not Kestrel’/.test(briefAside.data.role.setAsideByRules || '') && !!roleAside.data.setAsideByRules && briefAside.data.mode === 'you', JSON.stringify([briefOpen.data.role.setAsideByRules, briefAside.data.role.setAsideByRules, briefAside.data.mode]));
    const rec = (await api(B, '/api/agent-changes?per=100')).data.changes;
    const fnd = re => rec.find(c => re.test(c.what) && !c.undone);
    check('...every one is in the record of what agents changed', fnd(/^cvChooser:/) && fnd(/^cvShow:/) && fnd(/^cvDelete:/) && fnd(/^What goes on the CV for /), rec.slice(0, 6).map(c => c.what).join(' | '));
    const uA = await api(B, '/api/agent-changes/undo', { id: fnd(/^What goes on the CV for/).id }); const uB = await api(B, '/api/agent-changes/undo', { id: fnd(/^cvChooser:/).id });
    const uC = await api(B, '/api/agent-changes/undo', { id: fnd(/^cvShow:/).id }); const uD = await api(B, '/api/agent-changes/undo', { id: fnd(/^cvDelete:/).id });
    const back = (await api(B, '/api/meta')).data.settings.profile; const webBack = (await api(B, `/api/work/${encodeURIComponent(ids.plain)}`)).data.picks;
    check('...and Undo puts each back: the role\'s picks, who chooses, the header, the switch', [uA, uB, uC, uD].every(u => u.status === 200) && back.cvChooser === pBefore.cvChooser && JSON.stringify(back.cvShow) === JSON.stringify(pBefore.cvShow) && back.cvDelete === pBefore.cvDelete && webBack.mode === webBefore.mode && webBack.skillsOff.join() === webBefore.skillsOff.join() && webBack.picked.projects.join() === webBefore.picked.projects.join(), JSON.stringify([uA.data, back.cvChooser, webBack.mode]));
  }
  // Apply for me: a rule may allow a close call; "may not send" always wins
  await api(B, '/api/settings', { applyMode: 'auto', applyFirstN: 0, applyPaused: false, applyDaily: 100 });
  const fy = (await A.call('for_you', { per: 100 })).data.roles; const fitRole = fy.find(r => r.outcome === 'fit'), closeRole = fy.find(r => r.outcome === 'close call' && r.company !== fitRole.company);
  const co = n => ({ fact: 'company', op: 'is', value: [n] });
  await A.call('your_rules', { what: 'save', rule: { name: 'Allow it', if: [co(fitRole.company)], then: [{ do: 'allowApply' }] } });
  await A.call('your_rules', { what: 'save', rule: { name: 'Not this one', if: [co(fitRole.company)], then: [{ do: 'forbidApply' }] } });
  const ar1 = (await A.call('get_apply_rules', { role_id: fitRole.id })).data.forRole;
  let ar2 = null; if (closeRole) { await A.call('your_rules', { what: 'save', rule: { name: 'Allow close', if: [co(closeRole.company)], unless: [co(fitRole.company)], then: [{ do: 'allowApply' }] } }); ar2 = (await A.call('get_apply_rules', { role_id: closeRole.id })).data.forRole; }
  check('Apply for me: "may not send" beats "may send" for a fit; "may send" lets a close call be sent, saying which rule', ar1.mayApplyNow === false && /Not this one/.test(ar1.why) && (!closeRole || (ar2.mayApplyNow === true && /Allow close/.test(ar2.why))), `${ar1.why} | ${ar2?.why} | ${!!closeRole}`);
  await api(B, '/api/settings', { applyMode: 'ask' }); for (const r of (await api(B, '/api/yours')).data.rules) await api(B, '/api/yours', { what: 'deleteRule', id: r.id }); }

  // ---------------------------------------------------------------- stdout: protocol only; nothing personal outside tool results
  const parsed = A.lines.map(l => { try { return JSON.parse(l); } catch { return null; } });
  check('every line on stdout is one JSON-RPC message', parsed.every(m => m && m.jsonrpc === '2.0'), A.lines.find((l, i) => !parsed[i])?.slice(0, 80));
  const leaks = A.lines.filter((l, i) => SECRET_BITS.some(s => l.includes(s)) && parsed[i]?.id !== cdId);
  check('the person\'s contact details appear on stdout only in the get_contact_details answer', leaks.length === 0, leaks.map(l => l.slice(0, 80)).join(' | '));
  check('nothing personal is logged on stderr', SECRET_BITS.every(s => !A.stderr().includes(s)));
  const st = (await api(B, '/api/connect')).data;
  check('Lookout shows the agent as connected, with its name and when it was last seen', st.connected === true && st.client === 'Test Agent' && Date.now() - Date.parse(st.lastSeen) < 120e3);
  const code = await A.close(); A = null;
  check('the server exits when its input closes', code === 0, String(code));

  // ---------------------------------------------------------------- lookout connect, against a made-up home folder
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'lookout-connect-home-')); homes.push(home);
  const files = {
    claude: [path.join(home, '.claude.json'), JSON.stringify({ numStartups: 3, projects: { '/x': { allowedTools: [] } }, mcpServers: { other: { type: 'stdio', command: 'other-server', args: [] } } }, null, 2) + '\n'],
    cursor: [path.join(home, '.cursor', 'mcp.json'), JSON.stringify({ mcpServers: { existing: { command: 'npx', args: ['-y', 'some-server'] } } }, null, 2)],
    gemini: [path.join(home, '.gemini', 'settings.json'), JSON.stringify({ theme: 'Default', selectedAuthType: 'oauth-personal' }, null, 2) + '\n'],
    codex: [path.join(home, '.codex', 'config.toml'), 'model = "o3"\n\n[mcp_servers.other]\ncommand = "other"\nargs = ["--flag"]\n'],
  };
  for (const [f, t] of Object.values(files)) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); }
  const cli = (...a) => spawnSync(process.execPath, [path.join(APP, 'bin', 'lookout.mjs'), ...a, '--home', home, '--port', String(PORT)], { encoding: 'utf8', timeout: 60000 });
  const snap = () => Object.fromEntries(Object.entries(files).map(([k, [f]]) => [k, fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null]));
  const orig = snap();
  const pr = cli('connect', '--print');
  check('connect --print shows the entry and writes nothing', pr.status === 0 && /"lookout"/.test(pr.stdout) && /LOOKOUT_AGENT_KEY/.test(pr.stdout) && JSON.stringify(snap()) === JSON.stringify(orig) && !fs.existsSync(path.join(home, '.lookout')), pr.stdout.slice(0, 120) + pr.stderr.slice(0, 200));
  const cn = cli('connect', '--yes', '--contact', 'no');
  const now = snap();
  const key2 = (await raw('POST', '/api/connect/key', {})).data.key;
  const entries = { claude: JSON.parse(now.claude).mcpServers, cursor: JSON.parse(now.cursor).mcpServers, gemini: JSON.parse(now.gemini).mcpServers };
  const okEntry = e => e && e.command === process.execPath && e.args?.length === 1 && e.args[0] === path.join(APP, 'mcp', 'server.mjs') && e.env?.LOOKOUT_AGENT_KEY === key2 && e.env.LOOKOUT_PORT === String(PORT) && !JSON.stringify(e.args).includes(key2);
  check('connect adds exactly one "lookout" entry to each tool found: Node, the absolute server path, the key in env (not in args)', cn.status === 0 && Object.values(entries).every(m => okEntry(m.lookout)) && Object.keys(entries.claude).length === 2 && Object.keys(entries.cursor).length === 2 && Object.keys(entries.gemini).length === 1 && (now.codex.match(/\[mcp_servers\.lookout\]/g) || []).length === 1 && now.codex.includes(`LOOKOUT_AGENT_KEY = "${key2}"`), cn.stdout.slice(-300) + cn.stderr.slice(0, 200));
  check('...keeps every other entry and setting as it was', entries.claude.other?.command === 'other-server' && JSON.parse(now.claude).numStartups === 3 && JSON.parse(now.claude).projects['/x'] && entries.cursor.existing?.command === 'npx' && JSON.parse(now.gemini).theme === 'Default' && now.codex.startsWith(orig.codex));
  const backups = Object.values(files).map(([f]) => fs.readdirSync(path.dirname(f)).filter(x => x.startsWith(path.basename(f) + '.lookout-backup-')));
  check('...makes a backup of each file it changed, holding the file as it was', backups.every(b => b.length === 1) && Object.entries(files).every(([k, [f]], i) => fs.readFileSync(path.join(path.dirname(f), backups[i][0]), 'utf8') === orig[k]));
  check('...and stores the consent answer in Lookout', (await api(B, '/api/connect')).data.contactDetails === false);
  const cn2 = cli('connect', '--yes', '--contact', 'yes');
  const now2 = snap();
  check('connecting again still leaves exactly one entry per tool (replaced, not added), and "yes" is stored', cn2.status === 0 && Object.keys(JSON.parse(now2.claude).mcpServers).length === 2 && (now2.codex.match(/\[mcp_servers\.lookout\]/g) || []).length === 1 && (await api(B, '/api/connect')).data.contactDetails === true);
  const sts = cli('status');
  check('lookout status says Lookout is running and each tool is connected', sts.status === 0 && /is running/.test(sts.stdout) && (sts.stdout.match(/: connected \(/g) || []).length === 4, sts.stdout.slice(0, 400));
  const rm = cli('connect', '--remove');
  const after = snap();
  check('connect --remove restores every file to what it held before', rm.status === 0 && JSON.stringify(JSON.parse(after.claude)) === JSON.stringify(JSON.parse(orig.claude)) && JSON.stringify(JSON.parse(after.cursor)) === JSON.stringify(JSON.parse(orig.cursor)) && JSON.stringify(JSON.parse(after.gemini)) === JSON.stringify(JSON.parse(orig.gemini)) && after.codex === orig.codex, `${rm.stdout.slice(0, 300)} | codex: ${JSON.stringify(after.codex)}`);
  // a home with no agent tool, and one where the files do not exist yet
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'lookout-connect-empty-')); homes.push(empty);
  const ne = spawnSync(process.execPath, [path.join(APP, 'bin', 'lookout.mjs'), 'connect', '--yes', '--contact', 'no', '--home', empty, '--port', String(PORT)], { encoding: 'utf8' });
  check('with no agent tool found, connect says so, writes nothing, and points to the by-hand way', ne.status === 1 && /No agent tool was found/.test(ne.stdout) && fs.readdirSync(empty).every(x => x === '.lookout'), ne.stdout.slice(0, 200));
  fs.mkdirSync(path.join(empty, '.cursor')); fs.mkdirSync(path.join(empty, '.codex'));
  const fresh = spawnSync(process.execPath, [path.join(APP, 'bin', 'lookout.mjs'), 'connect', '--yes', '--contact', 'no', '--home', empty, '--port', String(PORT)], { encoding: 'utf8' });
  const made = fs.existsSync(path.join(empty, '.cursor', 'mcp.json')) && fs.existsSync(path.join(empty, '.codex', 'config.toml'));
  spawnSync(process.execPath, [path.join(APP, 'bin', 'lookout.mjs'), 'connect', '--remove', '--home', empty], { encoding: 'utf8' });
  check('a file connect had to create is created, and --remove deletes it again', fresh.status === 0 && made && !fs.existsSync(path.join(empty, '.cursor', 'mcp.json')) && !fs.existsSync(path.join(empty, '.codex', 'config.toml')));
  // ---- closing Lookout while it runs the agent: the agent and what it started end too, and the run is on record
  { await api(B, '/api/settings', { agentContact: false }); const on = await api(B, '/api/agent-runs/settings', { on: true, reputation: true, perDay: 100 }); const go = await api(B, '/api/reputation/lookup', { company: 'Lumen Harbor' });
    const own = () => logLines().filter(l => l.child || /Lumen Harbor/.test(l.task || '')); for (let i = 0; i < 60 && !own().some(l => l.child); i++) await sleep(250);
    const pids = own().flatMap(l => [l.pid, l.child]).filter(Boolean); const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } }; const were = pids.filter(alive).length;
    const bye = await raw('POST', '/api/shutdown', undefined, { 'x-lookout-exit': 'made-up-exit-key' }); for (let i = 0; i < 60 && server.proc.exitCode === null; i++) await sleep(250);
    const { DatabaseSync } = await import('node:sqlite'); const d = new DatabaseSync(path.join(dir, 'lookout.db'), { readOnly: true }); const run = JSON.parse(d.prepare("SELECT v FROM kv WHERE k = 'agentRuns'").get()?.v || '[]').find(r => r.company === 'Lumen Harbor'); d.close();
    check('closing Lookout while it runs the agent ends the agent and everything it started, and the run is on record as cancelled', on.status === 200 && were === 2 && bye.status === 200 && server.proc.exitCode === 0 && !pids.some(alive) && run?.status === 'cancelled' && !!run.endedAt, JSON.stringify([on.status, go.status, go.data?.error, were, bye.status, server.proc.exitCode, pids.map(alive), run?.status])); }
} catch (e) { check('the test ran to the end', false, e.stack?.split('\n').slice(0, 3).join(' | ')); }
finally {
  await A?.close(); await B2?.close();
  await server.stop(); if (!await removeDir(dir)) console.log(`  (could not delete the test data folder ${dir})`);
  for (const h of homes) await removeDir(h);
}
process.exitCode = done() ? 1 : 0;
