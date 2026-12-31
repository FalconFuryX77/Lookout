// Lookout starts the person's own tunnel (Settings, Other devices, "Start my tunnel when Lookout opens"), so nobody has
// to type a command each time. Only ngrok for now, and only for an address on one of ngrok's own domains: the command is
// fixed (ngrok http <Lookout's port> --url <the saved address>), run without a shell, with ngrok's own saved sign-in.
// Lookout never sees, passes or writes down an ngrok token.
//
// The program runs under a small go-between (src/tunnelguard.mjs) that stops it the moment the scanner is gone, even
// when the scanner is ended outright (Lookout's window does that), so no ngrok is ever left behind.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveCmdShim, commandFor, killTree } from './runagent.mjs';

const GUARD = path.join(path.dirname(fileURLToPath(import.meta.url)), 'tunnelguard.mjs');
export const NGROK_HOSTS = ['ngrok-free.dev', 'ngrok-free.app', 'ngrok.app', 'ngrok.dev', 'ngrok.io'];

/** 'ngrok' when Lookout can start the tunnel for this saved address itself, else ''. */
export function tunnelProgramFor(url) {
  let u; try { u = new URL(String(url || '')); } catch { return ''; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port || (u.pathname && u.pathname !== '/') || u.search || u.hash) return '';
  const h = u.hostname.toLowerCase();
  const base = NGROK_HOSTS.find(b => h.endsWith('.' + b)); if (!base) return '';
  const name = h.slice(0, -(base.length + 1));
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/.test(name) ? 'ngrok' : '';
}
/** ngrok's arguments: always these, with the address rebuilt from its checked parts. */
export const ngrokArgs = (port, url) => ['http', String(Number(port)), '--url', `https://${new URL(url).hostname.toLowerCase()}`, '--log', 'stdout', '--log-format', 'logfmt'];

/** Where ngrok is on this computer: { how: 'exe', file } or { how: 'node', file, node }, or null. */
// A program installed from the Microsoft Store is an "app execution alias" (in WindowsApps): Windows runs it, but
// existsSync says no, so the link itself is looked at too.
const there = p => { if (fs.existsSync(p)) return true; try { fs.lstatSync(p); return true; } catch { return false; } };
export function findNgrok({ env = process.env, platform = process.platform, exists = there, read, where, readdir = d => fs.readdirSync(d) } = {}) {
  // test mode never looks for the real program: only a stand-in named by LOOKOUT_TUNNEL_PROGRAM
  if (env.LOOKOUT_OFFLINE === '1') {
    const t = env.LOOKOUT_TUNNEL_PROGRAM; if (!t || !exists(t)) return null;
    return /\.(?:c|m)?js$/i.test(t) ? { how: 'node', file: t, node: process.execPath, test: true } : { how: 'exe', file: t, test: true };
  }
  const lookup = (cmd, arg) => { try { return spawnSync(cmd, [arg], { encoding: 'utf8', windowsHide: true, timeout: 10000 }).stdout || ''; } catch { return ''; } };
  const lines = (where ? where() : lookup(platform === 'win32' ? 'where.exe' : 'which', 'ngrok')).split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (platform === 'win32') {
    const exe = lines.find(l => /\.exe$/i.test(l) && exists(l)); if (exe) return { how: 'exe', file: exe };
    // installed by WinGet, Scoop or Chocolatey, when Lookout was started before PATH knew about it
    const la = env.LOCALAPPDATA || '';
    const known = [la && path.join(la, 'Microsoft', 'WinGet', 'Links', 'ngrok.exe'), env.USERPROFILE && path.join(env.USERPROFILE, 'scoop', 'shims', 'ngrok.exe'), env.ProgramData && path.join(env.ProgramData, 'chocolatey', 'bin', 'ngrok.exe')].filter(Boolean);
    try { const pk = la && path.join(la, 'Microsoft', 'WinGet', 'Packages'); if (pk) for (const d of readdir(pk)) if (/^ngrok\.ngrok/i.test(d)) known.push(path.join(pk, d, 'ngrok.exe')); } catch { }
    for (const k of known) if (exists(k)) return { how: 'exe', file: k };
    const shims = [...lines.map(l => (/\.[a-z0-9]+$/i.test(path.basename(l)) ? l : `${l}.cmd`)), env.APPDATA ? path.join(env.APPDATA, 'npm', 'ngrok.cmd') : ''].filter(x => /\.cmd$/i.test(x));
    for (const l of [...new Set(shims)]) { const r = resolveCmdShim(l, { read, exists }); if (r) return r; }
    return null;
  }
  const found = [...lines, '/usr/local/bin/ngrok', '/opt/homebrew/bin/ngrok', '/usr/bin/ngrok', '/snap/bin/ngrok'].find(f => exists(f));
  return found ? { how: 'exe', file: found } : null;
}

export const REASONS = {
  missing: 'ngrok is not installed on this computer. Install it from ngrok.com and sign in to it once, then press Start now.',
  auth: 'ngrok is not signed in. Run "ngrok config add-authtoken" once with the token from your ngrok dashboard, then press Start now.',
  inUse: 'This address is already in use by another ngrok, on this computer or another one. Close that one, then press Start now.',
  sessions: 'Your ngrok account already runs as many ngrok programs as it allows. Close the other one, then press Start now.',
  notYours: 'ngrok says this address is not on your account. Check it against Domains in your ngrok dashboard, then save it again.',
  tooOld: 'This ngrok is too old. Run "ngrok update", then press Start now.',
  byYou: 'You stopped it. Press Start now to start it again.',
};
// a long run of letters and digits (a token, should one ever be printed) never reaches the screen or the log
const tidy = s => String(s || '').replace(/[A-Za-z0-9_-]{28,}/g, '…').replace(/\s+/g, ' ').trim().slice(0, 160);
/** The last error ngrok printed, in its own words, without anything that looks like a key. */
function lastError(text) {
  const ls = String(text || '').split(/\r?\n/).filter(l => /lvl=(?:eror|error|crit)|^ERROR:|^lookout-guard:/i.test(l.trim()));
  const l = ls[ls.length - 1] || ''; if (!l) return '';
  const m = /\berr="((?:[^"\\]|\\.)*)"/.exec(l) || /\berr=(\S+)/.exec(l) || /\bmsg="((?:[^"\\]|\\.)*)"/.exec(l);
  return tidy(m ? m[1] : l.replace(/^ERROR:\s*/i, ''));
}
/** Why ngrok stopped: { kind, reason, final, detail }. final: it will not fix itself, so Lookout stops trying. */
export function whyStopped(text = '') {
  const t = String(text || '');
  if (/lookout-guard: the program could not be started/i.test(t)) return { kind: 'missing', reason: REASONS.missing, final: true };
  if (/ERR_NGROK_(?:4018|105|106|107)\b|authentication failed|authtoken/i.test(t)) return { kind: 'auth', reason: REASONS.auth, final: true };
  if (/ERR_NGROK_334\b|is already online|already bound/i.test(t)) return { kind: 'inUse', reason: REASONS.inUse, final: true };
  if (/ERR_NGROK_108\b|simultaneous (?:ngrok )?agent sessions?/i.test(t)) return { kind: 'sessions', reason: REASONS.sessions, final: true };
  if (/ERR_NGROK_(?:313|319|320|15013)\b|reserved for another account|not (?:bound|reserved|found|registered) (?:to|in|on|for|with) your account/i.test(t)) return { kind: 'notYours', reason: REASONS.notYours, final: true };
  if (/ERR_NGROK_12[01]\b|unknown flag: --url|too old|update your agent/i.test(t)) return { kind: 'tooOld', reason: REASONS.tooOld, final: true };
  return { kind: 'crash', reason: '', final: false, detail: lastError(t) };
}
const wait = ms => { const [n, u] = ms < 60e3 ? [Math.max(1, Math.round(ms / 1000)), 'second'] : [Math.round(ms / 60e3), 'minute']; return `${n} ${u}${n === 1 ? '' : 's'}`; };

/**
 * The runner. o: { url: () => the saved address, on: () => the switch, port, reach: async url => 'reachable' | 'unsafe'
 * | 'down', log, onChange, onRunning, find (findNgrok), env, delays (waits before each new try), recheckMs, steadyMs, now }
 */
export function makeTunnelRunner(o) {
  const now = o.now || Date.now; const log = o.log || (() => { }); const changed = o.onChange || (() => { });
  const find = o.find || (() => findNgrok());
  const delays = o.delays || [5e3, 15e3, 60e3, 300e3];
  const recheckMs = o.recheckMs || 5 * 60e3; // while the address runs outside Lookout: looked at again, and taken over if it stops
  const steadyMs = o.steadyMs ?? 2 * 60e3;   // running this long counts as steady: the waits start again from the first
  let cur = null;     // { child, url, out, startedAt, running, stopping }
  let st = { state: 'off', since: null, reason: '', retryAt: null, url: '' };
  let timer = null, tries = 0, seq = 0, pending = '', held = ''; // held: the address a final error or the person's Stop holds back
  const url = () => o.url() || '';
  const supported = () => !!tunnelProgramFor(url());
  const wanted = () => !!o.on() && supported();
  const set = (state, extra = {}) => { st = { state, since: new Date(now()).toISOString(), reason: '', retryAt: null, url: url(), ...extra }; changed(); };
  const clearTimer = () => { if (timer) { clearTimeout(timer); timer = null; } };
  const later = (ms, fn) => { clearTimer(); timer = setTimeout(() => { timer = null; fn(); }, ms); timer.unref?.(); };
  function stopChild(why) {
    const c = cur; cur = null; if (!c) return;
    c.stopping = true; killTree(c.child); log(`tunnel: ngrok stopped (${why})`);
  }
  function hold(u, reason) { held = u; set('stopped', { reason, final: true }); log(`tunnel: ngrok not running: ${reason}`); }

  async function attempt() {
    clearTimer(); const my = ++seq; const u = url(); pending = u;
    set('starting');
    let r = 'down'; try { r = await o.reach(u); } catch { }
    if (my !== seq) return; pending = '';
    if (!supported() || url() !== u) return sync();
    if (r === 'reachable' || r === 'unsafe') {
      set('outside'); log('tunnel: the address already leads here, so Lookout did not start ngrok (it runs outside Lookout)');
      later(recheckMs, () => { if (wanted() && !cur && !held) attempt(); }); return;
    }
    const prog = find(); if (!prog) return hold(u, REASONS.missing);
    const [cmd, args] = commandFor(prog, ngrokArgs(o.port, u));
    // (a group of its own on Mac and Linux, so that killTree ends ngrok too and not only the go-between)
    let child; try { child = spawn(process.execPath, [GUARD, cmd, ...args], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32', cwd: os.tmpdir(), env: o.env || process.env }); }
    catch { return hold(u, REASONS.missing); }
    const c = { child, url: u, out: '', startedAt: now(), running: false, stopping: false }; cur = c;
    log(`tunnel: starting ngrok for ${u}`);
    child.stdin.on('error', () => { }); // kept open: when this process is gone, the go-between notices it closing
    const take = d => {
      c.out = (c.out + d).slice(-16000);
      if (!c.running && !c.stopping && cur === c && /started tunnel/i.test(c.out)) {
        c.running = true; set('running'); log('tunnel: ngrok is running'); try { o.onRunning?.(); } catch { }
      }
    };
    child.stdout.on('data', take); child.stderr.on('data', take);
    let over = false;
    const ended = () => {
      if (over) return; over = true;
      if (c.stopping || cur !== c) return; cur = null;
      const w = whyStopped(c.out);
      if (c.running && now() - c.startedAt >= steadyMs) tries = 0;
      if (w.final) return hold(u, w.reason);
      if (!wanted()) { set('off'); return; } // started with Start now while the switch is off: not started again
      const ms = delays[Math.min(tries, delays.length - 1)]; tries++;
      set('stopped', { reason: `ngrok stopped${w.detail ? ` (${w.detail})` : ''}. Lookout starts it again in ${wait(ms)}.`, retryAt: new Date(now() + ms).toISOString() });
      log(`tunnel: ngrok stopped${w.detail ? ` (${w.detail})` : ''}; trying again in ${wait(ms)}`);
      later(ms, () => { if (wanted() && !cur && !held) attempt(); });
    };
    child.on('error', ended);
    child.on('close', ended);
  }

  /** Bring what runs in line with the switch and the saved address. Called at start, and after either changes. */
  function sync() {
    const u = url();
    if (held && held !== u) held = '';
    if (cur && cur.url !== u) stopChild('the address changed');
    if (!wanted()) {
      clearTimer(); seq++; pending = ''; tries = 0; held = '';
      if (cur) stopChild(!u ? 'the address was removed' : !supported() ? 'the address is not an ngrok one' : 'switched off');
      if (st.state !== 'off' || st.url !== u) set(u && !supported() ? 'unsupported' : 'off');
      return;
    }
    if (cur || held === u || (pending && pending === u) || (timer && st.url === u)) return;
    tries = 0; attempt();
  }
  /** Start now: also after a final error or the person's Stop (they may have fixed it). */
  function start() {
    if (!supported()) return false;
    held = ''; tries = 0; clearTimer();
    if (cur || pending === url()) return true;
    attempt(); return true;
  }
  /** Stop: until Start now, a change of address or switch, or the next time Lookout opens. */
  function stop() {
    clearTimer(); seq++; pending = '';
    stopChild('stopped by the person');
    held = url(); set('stopped', { reason: REASONS.byYou, final: true });
  }
  /** At exit: stop the program at once, nothing else. */
  function killNow() { clearTimer(); seq++; const c = cur; cur = null; if (c) { c.stopping = true; killTree(c.child); } }
  function state() {
    const u = url(); const prog = tunnelProgramFor(u);
    const base = { on: !!o.on(), supported: !!prog, program: prog };
    if (!u) return { ...base, state: 'off', since: null, reason: '', retryAt: null };
    if (!prog) return { ...base, state: 'unsupported', since: null, reason: 'Lookout can start ngrok addresses only. Start any other tunnel program yourself, on this computer.', retryAt: null };
    const s = st.url === u ? st : { state: 'off', since: null, reason: '', retryAt: null };
    return { ...base, state: s.state, since: s.since, reason: s.reason, retryAt: s.retryAt };
  }
  return { sync, start, stop, killNow, state, running: () => !!cur };
}
