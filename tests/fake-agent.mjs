// A stand-in for Claude Code, for the tests only: Lookout starts it (LOOKOUT_AGENT_PROGRAM, honoured only in test mode)
// exactly as it would start the real program, and it never reaches any AI or the internet. It reads the task on standard
// input, then speaks MCP to Lookout's own connector (mcp/server.mjs, from the --mcp-config file it was given) to call
// get_reputation_brief and save_reputation with a made-up answer, and prints one JSON result line as Claude Code does.
// What it does depends on the company in the task:
//   Lumen Harbor   hangs (and starts a child of its own), for the time limit and Cancel
//   Saffron Stack  reports an error, as a program that cannot sign in would
//   Cinderbyte     reads the brief and ends without saving anything
//   anything else  saves a made-up answer
// A task that asks for "a tuning review" reads every part of get_tuning_brief and saves one review (save_tuning_review).
// LOOKOUT_FAKE_LOG (optional): a file it writes its arguments, the task and its child's process id to.
import fs from 'node:fs';
import { spawn } from 'node:child_process';

const args = process.argv.slice(2);
if (args.includes('--version')) { console.log('9.9.9 (Fake Agent for tests)'); process.exit(0); }
const log = x => { if (process.env.LOOKOUT_FAKE_LOG) fs.appendFileSync(process.env.LOOKOUT_FAKE_LOG, JSON.stringify(x) + '\n'); };
let task = ''; process.stdin.setEncoding('utf8');
for await (const c of process.stdin) task += c;
const company = (/company "([^"]+)"/.exec(task) || [])[1] || '';
log({ args, task, cwd: process.cwd(), pid: process.pid });
const usage = { input_tokens: 12, output_tokens: 345, cache_creation_input_tokens: 4100, cache_read_input_tokens: 9000 };
const result = (r, code = 0) => { process.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', num_turns: 4, total_cost_usd: 0.0123, usage, modelUsage: { 'claude-made-up-model-1': { costUSD: 0.0123 } }, ...r }) + '\n'); process.exit(code); };

// "Make my CV for this role" and "Prepare this application" (src/rolerun.mjs): the role's id is in the task. A role at
// Saffron Stack reports an error; any other is done with the tools the run was given (and one it was not, which the
// connector must refuse: get_contact_details).
const roleTask = /make a one-page CV tailored to|prepare an application for/.test(task) ? (/role_id "([\w-]+)"/.exec(task) || [])[1] : '';
// Filling a form with the extension as its hands (src/formhands.mjs, an "apply" run): the brief, a read, one answer in
// the first empty text field, then Submit when the brief says it may (and "sent"), else "filled".
if (/fill in the employer's application form/.test(task)) {
  const cfg = JSON.parse(fs.readFileSync(args[args.indexOf('--mcp-config') + 1], 'utf8')).mcpServers.lookout;
  const mcp = spawn(cfg.command, cfg.args, { env: { ...process.env, ...cfg.env }, stdio: ['pipe', 'pipe', 'ignore'] });
  let buf = ''; const waiting = new Map(); let id = 0;
  mcp.stdout.setEncoding('utf8');
  mcp.stdout.on('data', c => { buf += c; let i; while ((i = buf.indexOf('\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); waiting.get(m.id)?.(m); } });
  const rpc = (method, params) => new Promise(r => { const n = ++id; waiting.set(n, r); mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n'); });
  const call = async (name, a) => { const r = await rpc('tools/call', { name, arguments: a }); log({ call: name, error: !!r.result?.isError || !!r.error, text: (r.result?.content?.[0]?.text || r.error?.message || '').slice(0, 300) }); return r.result?.structuredContent || {}; };
  await rpc('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'claude-code', title: 'Claude Code', version: '9.9.9' } });
  const listed = await rpc('tools/list', {});
  log({ tools: (listed.result?.tools || []).map(t => t.name) });
  const brief = await call('form_brief', {});
  const read = await call('form_read', {});
  const empty = (read.page?.fields || []).find(f => (f.control === 'text' || f.control === 'textarea') && !f.locked && !String(f.value || '').trim());
  if (empty) await call('form_fill', { answers: [{ id: empty.id, value: 'A made-up answer from the stand-in agent.' }] });
  if (brief.form?.mayPressSubmit) {
    const sub = (read.page?.buttons || []).find(b => b.kind === 'submit');
    const p = sub ? await call('form_press', { id: sub.id }) : {};
    await call('form_finish', p.pressed ? { result: 'sent', reason: 'The page confirmed it.' } : { result: 'needs', reason: 'Submit could not be pressed.' });
  } else await call('form_finish', { result: 'filled' });
  mcp.stdin.end();
  result({ is_error: false, result: 'Finished the form.' });
} else if (roleTask && /Saffron Stack/.test(task)) result({ is_error: true, result: 'API Error: 401 made-up authentication error', total_cost_usd: 0 }, 1);
else if (roleTask) {
  const cfg = JSON.parse(fs.readFileSync(args[args.indexOf('--mcp-config') + 1], 'utf8')).mcpServers.lookout;
  const mcp = spawn(cfg.command, cfg.args, { env: { ...process.env, ...cfg.env }, stdio: ['pipe', 'pipe', 'ignore'] });
  let buf = ''; const waiting = new Map(); let id = 0;
  mcp.stdout.setEncoding('utf8');
  mcp.stdout.on('data', c => { buf += c; let i; while ((i = buf.indexOf('\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); waiting.get(m.id)?.(m); } });
  const rpc = (method, params) => new Promise(r => { const n = ++id; waiting.set(n, r); mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n'); });
  const call = async (name, a) => { const r = await rpc('tools/call', { name, arguments: a }); log({ call: name, error: !!r.result?.isError || !!r.error, text: (r.result?.content?.[0]?.text || r.error?.message || '').slice(0, 160) }); return r.result?.structuredContent || {}; };
  await rpc('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'claude-code', title: 'Claude Code', version: '9.9.9' } });
  const listed = await rpc('tools/list', {});
  log({ tools: (listed.result?.tools || []).map(t => t.name) });
  const forbidden = await rpc('tools/call', { name: 'get_contact_details', arguments: {} });
  log({ forbiddenRefused: !!forbidden.error || !!forbidden.result?.isError });
  const prepare = /prepare an application for/.test(task);
  if (prepare) { await call('get_apply_rules', { role_id: roleTask }); await call('get_role', { role_id: roleTask }); await call('get_profile', {}); await call('save_evaluation', { role_id: roleTask, verdict: 'consider', summary: 'A made-up evaluation.', fit: ['The posting names Python; the profile lists Python.'], pay: 'not stated', listing_real: { verdict: 'cannot tell' } }); }
  const brief = await call('get_cv_brief', { role_id: roleTask });
  const entries = Array.isArray(brief.profile?.entries) ? brief.profile.entries : [];
  const skills = entries.find(e => e.id === 'skills') || entries[0];
  await call('save_cv', { role_id: roleTask, note: 'Made by the stand-in agent for a test.', sections: [{ heading: 'Skills', kind: 'skills', lines: [{ text: String(skills?.text || 'Python').slice(0, 200), from: skills?.id || 'skills' }] }] });
  await call('render_cv_pdf', { role_id: roleTask });
  if (prepare) await call('prepare_application', { role_id: roleTask, reason: 'Ask me first is on.' });
  mcp.stdin.end();
  result({ is_error: false, result: prepare ? 'Prepared; it waits in Approvals.' : 'Made the CV.' });
} else if (/a tuning review/.test(task)) {
  // a tuning review (src/tuning.mjs): every part of the brief, then one answer; with LOOKOUT_FAKE_TUNING=badquote its
  // one change quotes words that are in no posting
  const cfg = JSON.parse(fs.readFileSync(args[args.indexOf('--mcp-config') + 1], 'utf8')).mcpServers.lookout;
  const mcp = spawn(cfg.command, cfg.args, { env: { ...process.env, ...cfg.env }, stdio: ['pipe', 'pipe', 'ignore'] });
  let buf = ''; const waiting = new Map(); let id = 0;
  mcp.stdout.setEncoding('utf8');
  mcp.stdout.on('data', c => { buf += c; let i; while ((i = buf.indexOf('\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); waiting.get(m.id)?.(m); } });
  const rpc = (method, params) => new Promise(r => { const n = ++id; waiting.set(n, r); mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n'); });
  await rpc('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'claude-code', title: 'Claude Code', version: '9.9.9' } });
  const listed = await rpc('tools/list', {});
  log({ tools: (listed.result?.tools || []).map(t => t.name) });
  const roles = []; let b = null; let part = 1;
  do { const r = await rpc('tools/call', { name: 'get_tuning_brief', arguments: { part } }); b = r.result?.structuredContent || {}; roles.push(...(b.roles || [])); part++; } while (b.part < b.parts);
  log({ brief: b.batch, parts: b.parts, roles: roles.length });
  // the commonest word of 4 letters or more that starts a title, proposed as a computing title word, with three roles
  // whose title holds it, each quoting its title
  const firstWord = r => (/^[A-Za-z]{4,}/.exec(r.title || '') || [''])[0].toLowerCase();
  const n = {}; for (const r of roles) if (firstWord(r)) n[firstWord(r)] = (n[firstWord(r)] || 0) + 1;
  const word = Object.entries(n).sort((a, c) => c[1] - a[1])[0]?.[0] || '';
  const ev = roles.filter(r => word && firstWord(r) === word).slice(0, 3).map(r => ({ id: r.id, quote: process.env.LOOKOUT_FAKE_TUNING === 'badquote' ? 'words that are in no posting at all' : r.title }));
  log({ word, evidence: ev.length });
  const saved = await rpc('tools/call', { name: 'save_tuning_review', arguments: { batch: b.batch, roles: roles.map(r => ({ id: r.id, right: true })),
    changes: ev.length ? [{ list: 'computing', op: 'add', word, kind: 'Backend', evidence: ev }] : [] } });
  log({ saved: !saved.result?.isError, text: saved.result?.content?.[0]?.text?.slice(0, 300) });
  mcp.stdin.end();
  result({ is_error: false, result: 'Saved the review.' });
} else if (/Lumen Harbor/.test(company)) {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  log({ child: child.pid });
  setInterval(() => { }, 1000); // until Lookout stops it
} else if (/Saffron Stack/.test(company)) {
  result({ is_error: true, result: 'API Error: 401 made-up authentication error', total_cost_usd: 0 }, 1);
} else {
  const cfg = JSON.parse(fs.readFileSync(args[args.indexOf('--mcp-config') + 1], 'utf8')).mcpServers.lookout;
  const mcp = spawn(cfg.command, cfg.args, { env: { ...process.env, ...cfg.env }, stdio: ['pipe', 'pipe', 'ignore'] });
  let buf = ''; const waiting = new Map(); let id = 0;
  mcp.stdout.setEncoding('utf8');
  mcp.stdout.on('data', c => { buf += c; let i; while ((i = buf.indexOf('\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); waiting.get(m.id)?.(m); } });
  const rpc = (method, params) => new Promise(r => { const n = ++id; waiting.set(n, r); mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n'); });
  await rpc('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'claude-code', title: 'Claude Code', version: '9.9.9' } });
  const listed = await rpc('tools/list', {});
  log({ tools: (listed.result?.tools || []).map(t => t.name) });
  const brief = await rpc('tools/call', { name: 'get_reputation_brief', arguments: { company } });
  log({ brief: !brief.result?.isError, instructions: !!brief.result?.structuredContent?.instructions });
  if (/Cinderbyte/.test(company)) { mcp.stdin.end(); result({ is_error: false, result: 'I could not find anything to save.' }); }
  const day = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
  const saved = await rpc('tools/call', { name: 'save_reputation', arguments: { company,
    good: [{ text: 'A former intern writes that the team reviews code kindly and quickly.', sources: [{ name: 'Example Forum', url: 'https://forum.example/thread/1', date: day(40) }] }],
    bad: [{ text: 'Two applicants say the take-home task took a whole weekend.', sources: [{ name: 'Example Forum', url: 'https://forum.example/thread/2', date: day(90) }, { name: 'Example News', url: 'https://news.example/take-home', date: day(100) }] }],
    pay: [{ quote: 'The stipend was paid on time every month.', source: { name: 'Example Forum', url: 'https://forum.example/thread/3', date: day(200) } }],
    read: [{ name: 'Example Forum', url: 'https://forum.example/thread/1', date: day(40), via: 'search' }] } });
  log({ saved: !saved.result?.isError, text: saved.result?.content?.[0]?.text?.slice(0, 200) });
  mcp.stdin.end();
  result({ is_error: false, result: 'Saved the reputation.' });
}
