// Shared test helpers: a scanner on made-up data in test mode (nothing polled, no outside requests), a headless
// browser that refuses every request not addressed to that scanner, and a tiny pass/fail recorder.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findBrowsers } from '../src/browser.mjs';

export const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// LOOKOUT_TEST_PORT_SHIFT: a number added to every port the tests pick (default 0), so two copies of the suite can run
// on one computer at the same time without taking each other's ports.
export const PORT_SHIFT = Number.parseInt(process.env.LOOKOUT_TEST_PORT_SHIFT || '0', 10) || 0;
export const sleep = ms => new Promise(r => setTimeout(r, ms));

/** Pass/fail recorder. `done()` prints the results and returns how many failed. */
export function recorder(title, { stallMs = 0 } = {}) {
  const rows = []; let lastAt = Date.now(); let cleanup = async () => { };
  const check = (name, ok, extra = '') => { lastAt = Date.now(); rows.push({ name, ok: !!ok, extra: extra === undefined || extra === null ? '' : String(extra) }); };
  // a hard time limit per check (stallMs): when no check finishes for that long, the file is stuck somewhere. It
  // records a failure naming the last check that did finish, prints the results, cleans up and exits, instead of
  // hanging until someone stops it.
  if (stallMs > 0) {
    const timer = setInterval(async () => {
      if (Date.now() - lastAt < stallMs) return;
      clearInterval(timer);
      const last = [...rows].reverse().find(r => !r.note);
      rows.push({ name: `no check finished for ${Math.round(stallMs / 60000)} minutes after "${last ? last.name.slice(0, 120) : 'the start'}": the file was stopped`, ok: false, extra: '' });
      done(); try { await Promise.race([cleanup(), sleep(20000)]); } catch { } process.exit(1);
    }, Math.min(10000, stallMs));
    timer.unref?.();
  }
  const note = (name, extra = '') => { rows.push({ name, note: true, extra: String(extra) }); }; // facts worth seeing that pass or fail nothing
  const done = () => {
    console.log(`\n${title}`);
    for (const r of rows) console.log(`  ${r.note ? 'note' : r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.extra ? ' — ' + r.extra : ''}`);
    const failed = rows.filter(r => !r.note && !r.ok).length;
    const n = rows.filter(r => !r.note).length;
    console.log(`  ${n - failed}/${n} passed`);
    return failed;
  };
  return { check, note, done, rows, onStall: fn => { cleanup = fn; } };
}

/** Start the scanner in test mode on `dir`. Returns { url, stop, log }. `env` and `args` (for Node) are added to it. */
export async function startServer(dir, port, { env = {}, args = [] } = {}) {
  const logFile = path.join(dir, 'server.log');
  const out = fs.openSync(logFile, 'w');
  const proc = spawn(process.execPath, [...args, path.join(APP, 'server.mjs')], { cwd: APP, env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', LOOKOUT_DATA: dir, LOOKOUT_OFFLINE: '1', ...env }, stdio: ['ignore', out, out], windowsHide: true });
  const url = `http://127.0.0.1:${port}`;
  let up = false;
  for (let i = 0; i < 120 && !up; i++) { try { up = (await fetch(url + '/api/meta')).ok; } catch { await sleep(500); } if (proc.exitCode !== null) break; }
  if (!up) { proc.kill(); throw new Error(`the scanner did not start; its log:\n${fs.readFileSync(logFile, 'utf8').slice(-2000)}`); }
  const stop = async () => { try { proc.kill(); } catch { } for (let i = 0; i < 20 && proc.exitCode === null && proc.signalCode === null; i++) await sleep(250); try { fs.closeSync(out); } catch { } };
  return { url, proc, log: () => fs.readFileSync(logFile, 'utf8'), stop };
}

/** Delete a test folder, waiting for Windows to let go of files a stopped process held. */
export async function removeDir(dir) { for (let i = 0; i < 10; i++) { try { fs.rmSync(dir, { recursive: true, force: true }); return true; } catch { await sleep(500); } } return false; }

/** A JSON request to the scanner, sent the way the app's own page sends it. */
export async function api(base, p, body, method) {
  // a time limit, so a request the scanner never answers fails the check instead of stopping the file
  const r = await fetch(base + p, { method: method || (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', origin: base }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(90000) });
  const text = await r.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, data, headers: r.headers };
}

/**
 * A headless Chromium browser (Edge or Chrome, whichever is installed) driven over the DevTools protocol.
 * Every request that is not for `allowOrigin` is refused and counted in `outside`.
 */
export async function openBrowser(allowOrigin, { width = 1440, height = 900 } = {}) {
  const list = await findBrowsers();
  const b = list.find(x => x.engine === 'chromium' && x.usable && x.id !== 'opera');
  if (!b) throw new Error('No Chrome or Edge found for the window tests.');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lookout-test-browser-'));
  const port = 9300 + PORT_SHIFT + Math.floor(Math.random() * 400);
  const proc = spawn(b.path, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking', '--disable-component-update', '--disable-sync', `--window-size=${width},${height}`, 'about:blank'], { stdio: 'ignore', windowsHide: true });
  let target;
  for (let i = 0; i < 60 && !target; i++) { try { target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page'); } catch { await sleep(500); } }
  if (!target) { proc.kill(); throw new Error(`${b.name} did not start for the window tests.`); }
  const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; });
  let id = 0; const pend = new Map(); const errors = []; const outside = []; const handlers = [];
  // Every command has a time limit (the UI file once hung for about 40 minutes with the page on For you: a command
  // that never answers, such as Runtime.evaluate while a dialog is open or on a promise that never settles, waited
  // forever). Past the limit it answers { error } and the error is recorded, so the check fails with a message.
  const LIMIT = { 'Runtime.evaluate': 60000 };
  const send = (method, params = {}, ms = LIMIT[method] || 30000) => new Promise(r => {
    // (a closed connection takes what is sent and never answers: say so at once instead of waiting out every command's limit)
    if (ws.readyState !== WebSocket.OPEN) { if (!errors.some(e => /connection to the test browser/.test(e))) errors.push('timeout: the connection to the test browser was lost'); return r({ id: 0, error: { message: 'the browser connection is closed' } }); }
    const i = ++id; const t = setTimeout(() => { if (!pend.has(i)) return; pend.delete(i); const msg = `${method} had no answer after ${ms / 1000} s`; errors.push(`timeout: ${msg}`); r({ id: i, error: { message: msg, timeout: true } }); }, ms);
    pend.set(i, m => { clearTimeout(t); r(m); });
    try { ws.send(JSON.stringify({ id: i, method, params })); } catch (e) { clearTimeout(t); pend.delete(i); r({ id: i, error: { message: `the browser connection is closed (${e.message})` } }); }
  });
  // the browser went away: every waiting command answers at once instead of never
  ws.onclose = () => { for (const [i, f] of [...pend]) { pend.delete(i); f({ id: i, error: { message: 'the browser connection closed' } }); } };
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
    // a dialog the test did not stub (alert, confirm, prompt) blocks the page and every command after it: dismiss it
    // and record it, so the check that caused it fails with what the dialog said
    if (m.method === 'Page.javascriptDialogOpening') { errors.push(`dialog (${m.params.type}) dismissed: ${String(m.params.message || '').slice(0, 160)}`); send('Page.handleJavaScriptDialog', { accept: false }); }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description?.split('\n').slice(0, 2).join(' | ') || m.params.exceptionDetails.text);
    else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('console.error: ' + m.params.args.map(a => a.value || a.description || '').join(' ').slice(0, 200));
    else if (m.method === 'Fetch.requestPaused') {
      const u = m.params.request.url;
      if (u.startsWith(allowOrigin + '/') || u === allowOrigin || u.startsWith('data:') || u.startsWith('blob:')) send('Fetch.continueRequest', { requestId: m.params.requestId });
      else { outside.push(u); send('Fetch.failRequest', { requestId: m.params.requestId, errorReason: 'BlockedByClient' }); }
    }
    for (const h of handlers) h(m);
  };
  await send('Page.enable'); await send('Runtime.enable'); await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  const js = async expr => {
    const r = await send('Runtime.evaluate', { expression: `(async () => { const w = ms => new Promise(r => setTimeout(r, ms)); ${expr} })()`, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.error) return `NO ANSWER: ${r.error.message}`;
    if (r.result?.exceptionDetails) return 'THREW ' + (r.result.exceptionDetails.exception?.description || '').slice(0, 300);
    return r.result?.result?.value;
  };
  const waitFor = async (expr, ms = 30000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await js(`return !!(${expr});`) === true) return true; await sleep(250); } return false; };
  const key = async (k, code) => { for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: k, code: code || `Key${k.toUpperCase()}`, text: type === 'keyDown' && k.length === 1 ? k : undefined }); await sleep(250); };
  const goto = async url => { await send('Page.navigate', { url }); await sleep(500); };
  const close = async () => { // the throwaway browser profile can only be deleted once the browser has let go of it
    try { ws.close(); } catch { } try { proc.kill(); } catch { }
    for (let i = 0; i < 20 && proc.exitCode === null && proc.signalCode === null; i++) await sleep(250);
    for (let i = 0; i < 10; i++) { try { fs.rmSync(profile, { recursive: true, force: true }); break; } catch { await sleep(500); } }
  };
  return { name: b.name, send, js, waitFor, key, goto, close, errors, outside, on: h => handlers.push(h) };
}

/** A free-ish port for a test scanner, moved by LOOKOUT_TEST_PORT_SHIFT (PORT_SHIFT, above). */
export const testPort = () => 4300 + PORT_SHIFT + Math.floor(Math.random() * 600);
