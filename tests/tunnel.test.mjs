// Reaching Lookout from anywhere through the person's own tunnel (src/tunnel.mjs, server.mjs guard()). No real tunnel
// runs here: the tests act as one, sending requests to the test scanner on 127.0.0.1 with the tunnel's Host and the
// headers Cloudflare or ngrok add, exactly as a tunnel client on this computer would hand them over.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeTunnelRunner, tunnelProgramFor, ngrokArgs, findNgrok, whyStopped, REASONS } from '../src/tunnelrun.mjs';
import { recorder, startServer, openBrowser, api, testPort, removeDir } from './lib.mjs';
import { makeData } from './fixture.mjs';
import { cleanTunnelUrl, forwardedBy, clientAddress, makeLockout, checkReach, tunnelHostOf } from '../src/tunnel.mjs';
import { sendAlerts } from '../src/notify.mjs';
import { qrEncode, qrSvg } from '../public/qr.mjs';

const { check, done } = recorder('Reaching Lookout from anywhere (a tunnel, acted out on this computer)');

// ---------------------------------------------------------------- the pieces on their own
{
  const ok = v => cleanTunnelUrl(v).url, bad = v => !!cleanTunnelUrl(v).error;
  check('a tunnel address keeps only its https origin (path, query and # dropped, name in lower case)', ok('https://Quiet-River.trycloudflare.com/some/path?x=1#top') === 'https://quiet-river.trycloudflare.com', ok('https://Quiet-River.trycloudflare.com/some/path?x=1#top'));
  check('a bare name means its https address; a typed port other than 443 is kept, 443 is not written', ok('abc.ngrok-free.app') === 'https://abc.ngrok-free.app' && ok('https://lookout.example.org:8443/x') === 'https://lookout.example.org:8443' && ok('https://lookout.example.org:443') === 'https://lookout.example.org');
  check('an empty field means no tunnel', cleanTunnelUrl('  ').url === '' && !cleanTunnelUrl('').error);
  const refused = ['http://abc.trycloudflare.com', 'ftp://abc.example.com', 'https://user:pw@abc.example.com', 'https://abc.example.com@', 'https://127.0.0.1', 'https://localhost:4173', 'https://192.168.1.20', 'https://10.0.0.5', 'https://[::1]', 'https://[fd00::1]', 'https://169.254.1.1', 'https://printer.local', 'https://box.lan', 'https://app.localhost', 'https://intranet', 'not an address at all', 'https://' + 'a'.repeat(300) + '.com'];
  const let_through = refused.filter(v => !bad(v));
  check('http, credentials, loopback, private and local names, single names and nonsense are refused, each with a reason', !let_through.length, let_through.join(' | '));
  check('a public IP address over https is accepted', ok('https://203.0.113.9') === 'https://203.0.113.9');
  check('the tunnel name is read from the saved address', tunnelHostOf('https://abc.example.com:8443') === 'abc.example.com' && tunnelHostOf('') === '');

  const fw = ['x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'forwarded', 'cf-connecting-ip', 'cf-ray', 'ngrok-trace-id', 'x-real-ip', 'via'];
  check('every forwarding header a tunnel or proxy adds is noticed', fw.every(h => forwardedBy({ host: 'x', [h]: '1' }) === h) && forwardedBy({ host: '127.0.0.1:4173', accept: '*/*', cookie: 'a=b' }) === '', fw.filter(h => forwardedBy({ [h]: '1' }) !== h).join());
  check('the address counted for wrong keys: Cloudflare’s own header, else the LAST x-forwarded-for entry (the one the tunnel added), else x-real-ip, Forwarded, the socket',
    clientAddress({ 'cf-connecting-ip': '203.0.113.5', 'x-forwarded-for': '1.1.1.1' }) === '203.0.113.5' && clientAddress({ 'x-forwarded-for': '6.6.6.6, 198.51.100.4' }) === '198.51.100.4'
    && clientAddress({ 'x-real-ip': '198.51.100.9' }) === '198.51.100.9' && clientAddress({ forwarded: 'for="[2001:db8::1]";proto=https' }) === '2001:db8::1' && clientAddress({}, '127.0.0.1') === '127.0.0.1');

  // the lockout, on a clock the test moves
  let t = 1e12; const L = makeLockout({ now: () => t });
  for (let i = 0; i < 4; i++) L.fail('a', 'wrong-' + i);
  const before5 = L.refused('a'); L.fail('a', 'wrong-4'); const after5 = L.refused('a');
  check('5 different wrong keys from one address within 10 minutes: that address gets 429, others do not', before5 === null && after5?.[0] === 429 && L.refused('b') === null, JSON.stringify(after5));
  t += 14 * 60e3; const at14 = L.refused('a'); t += 2 * 60e3; const at16 = L.refused('a');
  check('...for 15 minutes', at14?.[0] === 429 && at16 === null);
  for (let i = 0; i < 30; i++) L.fail('c', 'same-old-cookie');
  check('the same wrong key sent again and again (a phone with an old cookie) counts once', L.refused('c') === null);
  t += 11 * 60e3; for (let i = 0; i < 4; i++) L.fail('d', 'spread-' + i); t += 11 * 60e3; L.fail('d', 'spread-9');
  check('wrong keys more than 10 minutes apart do not add up for one address', L.refused('d') === null);
  const L2 = makeLockout({ now: () => t }); let started = '';
  for (let i = 0; i < 50; i++) started = L2.fail('addr-' + i, 'guess-' + i) || started;
  check('50 different wrong keys in an hour from anyone: everything from outside gets 429, and the state says locked', started === 'everyone' && L2.refused('fresh')?.[0] === 429 && L2.state().locked === true && !!L2.state().until);
  t += 59 * 60e3; const at59 = L2.refused('fresh'); t += 2 * 60e3;
  check('...for an hour', at59?.[0] === 429 && L2.refused('fresh') === null && L2.state().locked === false);
  for (let i = 0; i < 50; i++) L2.fail('x' + i, 'again-' + i);
  check('the count of wrong keys in the last hour survives the lock (Settings shows it)', L2.state().locked === true && L2.state().wrongThisHour === 50, L2.state().wrongThisHour);
  L2.unlock();
  check('Unlock ends the lock at once', L2.refused('fresh') === null && L2.state().locked === false);
  const L3 = makeLockout({ now: () => t }); const said = [];
  for (let i = 0; i < 205; i++) said.push(L3.miss());
  check('requests without the key: "many" once, on the 201st in an hour (the default line is 200), and counted', said.indexOf('many') === 200 && said.filter(Boolean).length === 1 && L3.state().missesThisHour === 205);
  t += 61 * 60e3; check('...and they leave the count after an hour', L3.state().missesThisHour === 0 && L3.miss() === '');

  // the reach check, with stand-ins for the network
  const res = (status, bodyText = '{}') => ({ status, ok: status >= 200 && status < 300, text: async () => bodyText });
  const r1 = await checkReach('https://t.example', { fetch: async () => res(200, '{"app":"lookout"}'), nonce: 'n', saw: () => ({ outside: true }) });
  const r2 = await checkReach('https://t.example', { fetch: async () => res(200), nonce: 'n', saw: () => ({ outside: false }) });
  const r3 = await checkReach('https://t.example', { fetch: async () => res(200), nonce: 'n', saw: () => null });
  const r4 = await checkReach('https://t.example', { fetch: async () => res(502), nonce: 'n', saw: () => null });
  const r5 = await checkReach('https://t.example', { fetch: async () => { throw new DOMException('The operation timed out.', 'TimeoutError'); }, nonce: 'n', saw: () => null, timeoutMs: 200 });
  let asked = ''; await checkReach('https://t.example', { fetch: async u => { asked = u; return res(200); }, nonce: 'abc', saw: () => null });
  check('the reach check: Reachable only when its own one-time value arrived here as an outside request', r1.state === 'reachable' && asked === 'https://t.example/api/ext/hello?reach=abc');
  check('..."unsafe" when it arrived looking like this computer (the tunnel hides where requests come from)', r2.state === 'unsafe' && /outside/.test(r2.detail));
  check('...Not answering, with the reason, when something else answers, an error comes back, or nothing comes in time', r3.state === 'down' && /not this Lookout/.test(r3.detail) && r4.state === 'down' && /502/.test(r4.detail) && r5.state === 'down' && /no answer within/.test(r5.detail), [r3.detail, r4.detail, r5.detail].join(' | '));

  // the QR code drawn on this computer (it was also read back with OpenCV while it was written; see the report)
  const q = qrEncode('https://quiet-river-lamp-forest.trycloudflare.com/?key=AbCdEfGhIjKlMnOpQrStUvWx');
  const svg = qrSvg('https://a.example/?key=x');
  check('the QR code: a version-5 code (37 modules) for a typical phone link, with finder patterns, and an SVG picture with no outside reference',
    q.size === 37 && q.version === 5 && q.modules[0].slice(0, 7).every(Boolean) && q.modules[1][1] === false && q.modules[2][2] === true && /^<svg[^>]+viewBox/.test(svg) && !/href|<script|<image/.test(svg));

  // "Open in Lookout" in an alert uses whatever address the server passes: with a tunnel, the tunnel's (the server test below checks that it passes it)
  const sent = []; const realFetch = globalThis.fetch;
  globalThis.fetch = async (u, o) => { sent.push(JSON.parse(o.body)); return { ok: true, text: async () => '' }; };
  try {
    const own = { ntfyServer: 'https://ntfy.example', ntfyTopic: 'me-topic', ntfyToken: '', quietHours: '', deviceKey: 'SECRET-DEVICE-KEY-123' };
    await sendAlerts(own, [{ job: { id: 'role/1', company: 'Acme', title: 'Engineer', skills: [], url: 'https://jobs.example/1', applyUrl: '' }, sets: [{ name: 'View', channel: '' }] }], { phoneUrl: 'https://quiet-river.trycloudflare.com' });
  } finally { globalThis.fetch = realFetch; }
  const btn = sent[0]?.actions?.find(a => a.label === 'Open in Lookout');
  check('an alert’s Open in Lookout opens the role at the tunnel address, and carries no key', btn?.url === 'https://quiet-river.trycloudflare.com/#job:role%2F1' && !JSON.stringify(sent).includes('SECRET-DEVICE-KEY') && !/key=/.test(JSON.stringify(sent)), JSON.stringify(btn));
}

// ---------------------------------------------------------------- Lookout starting the person's ngrok (src/tunnelrun.mjs)
// Never the real ngrok: a stand-in (tests/fake-ngrok.mjs) named by LOOKOUT_TUNNEL_PROGRAM, which the scanner in test
// mode is the only program it will start. The stand-in writes its process id and arguments into FDIR, and acts as the
// file FDIR/mode says (run, auth, inuse, crash).
const FAKE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fake-ngrok.mjs');
const FDIR = fs.mkdtempSync(path.join(os.tmpdir(), 'lookout-fake-ngrok-'));
process.env.FAKE_NGROK_DIR = FDIR; process.env.LOOKOUT_TUNNEL_PROGRAM = FAKE; // the scanner started below inherits both
const setMode = m => fs.writeFileSync(path.join(FDIR, 'mode'), m);
const fakes = () => { try { return fs.readdirSync(FDIR).filter(f => /^pid-\d+\.json$/.test(f)).map(f => JSON.parse(fs.readFileSync(path.join(FDIR, f), 'utf8'))).sort((a, b) => a.at - b.at); } catch { return []; } };
const startsOf = () => { try { return fs.readFileSync(path.join(FDIR, 'starts'), 'utf8').split('\n').filter(Boolean); } catch { return []; } };
const clearFakes = () => { for (const f of fs.readdirSync(FDIR)) if (/^pid-|^starts$/.test(f)) { try { fs.unlinkSync(path.join(FDIR, f)); } catch { } } };
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const liveFakes = () => fakes().filter(f => alive(f.pid));
const sleep = ms => new Promise(r => setTimeout(r, ms));
/** Waits until fn() is truthy, for at most `ms`; returns the last value. */
const until = async (fn, ms = 10000) => { const end = Date.now() + ms; let v; while (!(v = await fn()) && Date.now() < end) await sleep(100); return v; };
const killFakes = () => { for (const f of fakes()) if (alive(f.pid)) { try { process.kill(f.pid); } catch { } } };
const NG = 'https://quiet-river-lamp.ngrok-free.app', NG_HOST = 'quiet-river-lamp.ngrok-free.app', NG2 = 'https://misty-harbor-fern.ngrok-free.dev';
try {
  check('Lookout starts ngrok only for an https address on one of ngrok’s own domains, with nothing else in it',
    ['https://a.ngrok-free.dev', 'https://a.ngrok-free.app', 'https://a.ngrok.app', 'https://a.ngrok.dev', 'https://a.ngrok.io', 'https://Quiet-River.NGROK-FREE.APP/'].every(u => tunnelProgramFor(u) === 'ngrok')
    && ['https://quiet.trycloudflare.com', 'http://a.ngrok-free.app', 'https://evilngrok-free.app', 'https://ngrok-free.app', 'https://a.ngrok-free.app.evil.example', 'https://a.ngrok-free.app:8443', 'https://a.ngrok-free.app/x', 'https://u:p@a.ngrok-free.app', 'https://a.ngrok-free.app/?q=1', 'https://-a.ngrok.io', '', 'not an address'].every(u => tunnelProgramFor(u) === ''));
  const a1 = ngrokArgs(4173, 'https://Quiet-River.ngrok-free.app');
  check('ngrok’s command is fixed: http, the port, --url and the address, logs on standard output (an argument list, never a shell line)', JSON.stringify(a1) === JSON.stringify(['http', '4173', '--url', 'https://quiet-river.ngrok-free.app', '--log', 'stdout', '--log-format', 'logfmt']), a1.join(' '));
  const isFile = f => f === FAKE;
  check('in test mode only the stand-in is ever found; without it nothing is (the real ngrok is never looked for)',
    findNgrok({ env: { LOOKOUT_OFFLINE: '1', LOOKOUT_TUNNEL_PROGRAM: FAKE } })?.how === 'node' && findNgrok({ env: { LOOKOUT_OFFLINE: '1' }, where: () => 'C:\\Tools\\ngrok.exe', exists: () => true }) === null
    && findNgrok({ env: { LOOKOUT_OFFLINE: '1', LOOKOUT_TUNNEL_PROGRAM: path.join(FDIR, 'missing.mjs') } }) === null);
  const wg = 'C:\\Users\\someone\\AppData\\Local\\Microsoft\\WinGet\\Links\\ngrok.exe';
  if (process.platform === 'win32') check('on Windows: ngrok.exe from "where ngrok", else WinGet’s link when PATH does not know it yet, else nothing',
    findNgrok({ env: {}, platform: 'win32', where: () => 'C:\\Tools\\ngrok.exe\r\n', exists: f => f === 'C:\\Tools\\ngrok.exe' })?.file === 'C:\\Tools\\ngrok.exe'
    && findNgrok({ env: { LOCALAPPDATA: 'C:\\Users\\someone\\AppData\\Local' }, platform: 'win32', where: () => '', exists: f => f === wg, readdir: () => [] })?.file === wg
    && findNgrok({ env: {}, platform: 'win32', where: () => '', exists: () => false, readdir: () => [] }) === null && !isFile(''));
  const w = s => whyStopped(s);
  check('ngrok’s errors that will not fix themselves are told apart, each with a plain reason: not signed in, address in use, not your address, too many sessions, too old, not installed',
    w('ERROR:  authentication failed: Usage of ngrok requires a verified account and authtoken.\nERROR:  ERR_NGROK_4018').reason === REASONS.auth && w('err="The authtoken you specified does not look like a proper ngrok authtoken. ERR_NGROK_105"').final
    && w('err="The endpoint \'https://x.ngrok-free.app\' is already online. ERR_NGROK_334"').reason === REASONS.inUse && w('ERR_NGROK_320').reason === REASONS.notYours
    && w('ERR_NGROK_108').reason === REASONS.sessions && w('ERROR:  unknown flag: --url').reason === REASONS.tooOld
    && w('lookout-guard: the program could not be started (ENOENT)').reason === REASONS.missing);
  const crash = w('t=1 lvl=eror msg="session closed" err="read tcp: connection reset by peer abcdefghijklmnopqrstuvwxyz0123456789ABCD"');
  check('...anything else is a stop worth trying again, with ngrok’s last error in its own words and nothing that looks like a key', !crash.final && /connection reset by peer/.test(crash.detail) && !/abcdefghijklmnop/.test(crash.detail), JSON.stringify(crash));

  // the runner itself, with the stand-in under the real go-between, and short waits
  let U = NG, ON = true, REACH = 'down'; const logs = [];
  const mk = (over = {}) => makeTunnelRunner({ url: () => U, on: () => ON, port: 4173, reach: async () => REACH, find: () => findNgrok({ env: { LOOKOUT_OFFLINE: '1', LOOKOUT_TUNNEL_PROGRAM: FAKE } }), delays: [150, 300, 600], recheckMs: 60000, log: s => logs.push(s), ...over });

  clearFakes(); REACH = 'reachable'; let R = mk(); R.sync();
  const out = await until(() => R.state().state === 'outside', 10000);
  check('when the address already leads here (the person runs ngrok themselves), Lookout starts no second one and says so', out && !startsOf().length && /outside Lookout/.test(logs.join('\n')), JSON.stringify(R.state()));
  R.killNow(); REACH = 'down';

  clearFakes(); setMode('run'); R = mk(); R.sync();
  const ran = await until(() => R.state().state === 'running', 15000); const f1 = fakes()[0];
  check('switched on with an ngrok address: Lookout starts ngrok with the fixed arguments, and says Running', ran && f1 && JSON.stringify(f1.args) === JSON.stringify(ngrokArgs(4173, NG)) && !!R.state().since, JSON.stringify({ st: R.state(), f1 }));
  R.stop();
  const gone1 = await until(() => f1 && !alive(f1.pid), 10000);
  check('Stop: the program is gone, and it says stopped by you (no new try)', gone1 && R.state().state === 'stopped' && R.state().reason === REASONS.byYou && (await sleep(700), startsOf().length === 1), JSON.stringify(R.state()));
  R.killNow();

  clearFakes(); setMode('crash'); logs.length = 0; const seenStates = []; R = mk({ delays: [1000, 2000, 3000], onChange: () => seenStates.push(R?.state()) }); R.sync();
  const again = await until(() => startsOf().length >= 3, 20000);
  const tries = logs.filter(l => /trying again in/.test(l));
  check('a crash is tried again, with a growing wait (1 second, then 2), and the state says when, with ngrok’s own last error',
    again && /trying again in 1 second$/.test(tries[0] || '') && /trying again in 2 seconds$/.test(tries[1] || '') && seenStates.some(s => s?.state === 'stopped' && /connection reset by peer.*Lookout starts it again in 1 second\./.test(s.reason) && !!s.retryAt), `${startsOf().length} starts; ${tries.join(' | ')}`);
  ON = false; R.sync(); const offState = R.state().state; await sleep(300); const nOff = startsOf().length;
  check('...and switching off stops the tries and leaves nothing running', offState === 'off' && await until(() => !liveFakes().length, 10000) && (await sleep(3500), startsOf().length === nOff), `${offState}, ${nOff} then ${startsOf().length} starts`);
  R.killNow(); ON = true;

  clearFakes(); setMode('auth'); R = mk(); R.sync();
  const authStop = await until(() => R.state().state === 'stopped' && R.state().reason === REASONS.auth, 15000);
  await sleep(1200); // longer than every wait before a new try
  check('not signed in: Lookout stops trying (one start only) and keeps the plain reason', authStop && startsOf().length === 1 && R.state().reason === REASONS.auth, `${startsOf().length} starts, ${JSON.stringify(R.state())}`);
  R.killNow();

  clearFakes(); setMode('run'); R = mk({ find: () => null }); R.sync();
  const miss = await until(() => R.state().state === 'stopped', 10000);
  R.killNow(); R = mk({ find: () => ({ how: 'exe', file: path.join(FDIR, 'no-such-ngrok.exe') }) }); R.sync();
  const miss2 = await until(() => R.state().state === 'stopped', 10000);
  check('ngrok not installed (not found, or a path that is not there): "ngrok is not installed on this computer", no tries', miss && miss2 && R.state().reason === REASONS.missing && /^ngrok is not installed on this computer/.test(REASONS.missing) && !startsOf().length, JSON.stringify(R.state()));
  R.killNow();

  U = 'https://quiet-river-lamp.trycloudflare.com'; R = mk(); R.sync(); await sleep(300);
  check('an address that is not ngrok’s: nothing is started, and the state says Lookout can start ngrok addresses only', R.state().state === 'unsupported' && R.state().supported === false && /ngrok addresses only/.test(R.state().reason) && !startsOf().length, JSON.stringify(R.state()));
  R.killNow();
  check('no stand-in is left running after the runner’s own tests', await until(() => !liveFakes().length, 10000), liveFakes().map(f => f.pid).join());
} catch (e) { check('the runner’s own tests ran without an error', false, e.stack); }

// ---------------------------------------------------------------- the scanner, with requests acted out as a tunnel
const { dir } = await makeData();
const server = await startServer(dir, testPort());
const B = server.url; const PORT = Number(new URL(B).port);
const TUN = 'https://quiet-river-lamp.trycloudflare.com'; const TUN_HOST = 'quiet-river-lamp.trycloudflare.com';
/** A raw request to the scanner on 127.0.0.1 with exactly these headers (node:http, so Host can be anything). */
const raw = (method, p, { headers = {}, body, stream = false } = {}) => new Promise(resolve => {
  const s = body ? JSON.stringify(body) : '';
  const req = http.request({ host: '127.0.0.1', port: PORT, method, path: p, headers: { host: `127.0.0.1:${PORT}`, ...(body ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(s) } : {}), ...headers } }, res => {
    if (stream) { let t = ''; res.once('data', c => { t += c; resolve({ status: res.statusCode, headers: res.headers, text: t }); req.destroy(); }); return; }
    let t = ''; res.on('data', c => { t += c; }); res.on('end', () => { let d = t; try { d = JSON.parse(t); } catch { } resolve({ status: res.statusCode, headers: res.headers, data: d, text: t }); });
  });
  req.on('error', e => resolve({ status: 0, data: e.message })); req.end(s || undefined);
});
// what Cloudflare's tunnel hands over: its name as Host, and its own headers. `ip` is the visitor's address.
const cf = (ip = '203.0.113.5', extra = {}) => ({ host: TUN_HOST, 'cf-connecting-ip': ip, 'x-forwarded-for': ip, 'x-forwarded-proto': 'https', 'cf-ray': '8f00000000000000-LHR', 'cf-visitor': '{"scheme":"https"}', ...extra });
const KEYS = []; // every key the tests saw, to look for them in the log afterwards
const closers = []; // the fake ntfy server and the browser, closed at the end
try {
  // ---- before an address is set
  const early = await raw('GET', '/api/meta', { headers: cf() });
  check('before a tunnel address is saved, a request addressed to it is refused like any unknown name', early.status === 403, early.status);

  // ---- saving it (this computer only)
  const badSave = await api(B, '/api/access/tunnel', { url: 'http://' + TUN_HOST });
  const save = await api(B, '/api/access/tunnel', { url: TUN.toUpperCase().replace('HTTPS', 'https') + '/anything?x=1' });
  const tunnel = save.data.tunnel || {};
  const KEY = (tunnel.link || '').split('key=')[1] || ''; KEYS.push(KEY);
  check('saving: http is refused with a reason; https is cleaned to its origin and the phone link is that address with the key', badSave.status === 400 && /https/.test(badSave.data.error) && save.status === 200 && tunnel.url === TUN && tunnel.link === `${TUN}/?key=${KEY}` && KEY.length >= 20, JSON.stringify(save.data).slice(0, 300));
  check('saving checks the address at once: here (offline, no tunnel) it says Not answering, with the reason', tunnel.state === 'down' && !!tunnel.detail, `${tunnel.state}: ${tunnel.detail}`);
  const acc = (await api(B, '/api/access')).data;
  check('Settings gets the address, its link, its state, the port to point the tunnel at, and whether outside access is locked', acc.tunnel?.url === TUN && acc.port === PORT && acc.outside?.locked === false && !!acc.extKey);

  // ---- no key, wrong key, right key
  const noKeyPage = await raw('GET', '/', { headers: cf('203.0.113.10', { accept: 'text/html' }) });
  const noKeyApi = await raw('GET', '/api/meta', { headers: cf('203.0.113.10') });
  const noKeyJobs = await raw('GET', '/api/jobs', { headers: cf('203.0.113.10') });
  check('through the tunnel without the key: the page, the data and the roles are refused (401)', noKeyPage.status === 401 && noKeyApi.status === 401 && noKeyJobs.status === 401 && !/Quillfeather|Kestrel/.test(noKeyPage.text + noKeyApi.text + noKeyJobs.text), [noKeyPage.status, noKeyApi.status, noKeyJobs.status].join());
  const wrong = await raw('GET', '/?key=not-the-right-key-at-all-x', { headers: cf('203.0.113.11', { accept: 'text/html' }) }); KEYS.push('not-the-right-key-at-all-x');
  check('a wrong key in the link is refused (401) and sets no cookie', wrong.status === 401 && !wrong.headers['set-cookie']);
  const open = await raw('GET', `/?key=${KEY}`, { headers: cf('203.0.113.12', { accept: 'text/html' }) });
  const cookie = String(open.headers['set-cookie'] || '');
  check('the right key: a redirect to / that drops the key from the address', open.status === 302 && open.headers.location === '/' && !String(open.headers.location).includes('key'), `${open.status} ${open.headers.location}`);
  check('...and sets the lk_key cookie Secure, HttpOnly, SameSite=Lax, for 30 days', cookie.startsWith(`lk_key=${KEY};`) && /;\s*Secure/.test(cookie) && /;\s*HttpOnly/.test(cookie) && /SameSite=Lax/.test(cookie) && /Max-Age=2592000/.test(cookie), cookie.replace(KEY, '<key>'));
  const C = { cookie: `lk_key=${KEY}` };
  const meta = await raw('GET', '/api/meta', { headers: cf('203.0.113.12', C) });
  const page = await raw('GET', '/', { headers: cf('203.0.113.12', { ...C, accept: 'text/html' }) });
  check('with the cookie, the page and the data open through the tunnel', meta.status === 200 && !!meta.data.settings && page.status === 200 && /<html/i.test(page.text), meta.status);
  const bearer = await raw('GET', '/api/meta', { headers: cf('203.0.113.12', { authorization: `Bearer ${KEY}` }) });
  check('...and so does the key as a bearer header', bearer.status === 200);
  const stale = await raw('GET', `/?key=${KEY}`, { headers: cf('203.0.113.13', { cookie: 'lk_key=an-old-cookie-from-before-x', accept: 'text/html' }) }); KEYS.push('an-old-cookie-from-before-x');
  check('a phone with an old cookie can still open a new link', stale.status === 302 && String(stale.headers['set-cookie']).startsWith(`lk_key=${KEY};`));
  const ev = await raw('GET', '/api/events', { headers: cf('203.0.113.12', C), stream: true });
  check('live updates stream through a tunnel: event-stream, not buffered, not transformed', ev.status === 200 && /text\/event-stream/.test(ev.headers['content-type']) && ev.headers['x-accel-buffering'] === 'no' && /no-transform/.test(ev.headers['cache-control']) && /retry:/.test(ev.text), JSON.stringify(ev.headers));

  // ---- changes: Lookout's own page at the tunnel address may make them; another site may not
  const someRole = (await api(B, '/api/jobs')).data.jobs[0].id;
  const own = await raw('POST', '/api/track', { headers: cf('203.0.113.12', { ...C, origin: TUN, 'sec-fetch-site': 'same-origin' }), body: { id: someRole, status: 'saved' } });
  const evil = await raw('POST', '/api/track', { headers: cf('203.0.113.12', { ...C, origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }), body: { id: someRole, status: 'applied' } });
  const evilNoOrigin = await raw('POST', '/api/track', { headers: cf('203.0.113.12', { ...C, 'sec-fetch-site': 'cross-site' }), body: { id: someRole, status: 'applied' } });
  check('a change from Lookout’s own page at the tunnel address goes through; from another website it is refused', own.status === 200 && evil.status === 403 && evilNoOrigin.status === 403, [own.status, evil.status, evilNoOrigin.status].join());
  // the reputation look-up and the résumé check have their own "Lookout's own page" test: it knows the tunnel too
  const rep = await raw('POST', '/api/reputation/cancel', { headers: cf('203.0.113.12', { ...C, origin: TUN }), body: { company: 'Kestrel Systems' } });
  check('...including the parts with their own own-page test (company reputation)', rep.status !== 403, rep.status);

  // ---- this computer only: refused from outside even with the key
  const agentKey = (await raw('POST', '/api/connect/key', { body: {} })).data.key; KEYS.push(agentKey);
  const out = (method, p, body, extra = {}) => raw(method, p, { headers: cf('203.0.113.12', { ...C, origin: TUN, ...extra }), body });
  const refusedRoutes = [
    ['GET', '/api/access'], ['POST', '/api/access/lan', { on: true }], ['POST', '/api/access/rotate', { which: 'device' }], ['POST', '/api/access/rotate', { which: 'ext' }],
    ['POST', '/api/access/tunnel', { url: 'https://attacker.example' }], ['POST', '/api/access/tunnel/check', {}], ['POST', '/api/access/unlock', {}],
    ['POST', '/api/agent-runs/settings', { on: true }], ['GET', '/api/backup'], ['POST', '/api/connect/disconnect', {}],
  ];
  const results = [];
  for (const [mth, p, b] of refusedRoutes) results.push([`${mth} ${p}`, (await out(mth, p, b)).status]);
  // the agent's own routes are spoken to without Origin (as the connector does), with the right agent key
  results.push(['POST /api/connect/key', (await raw('POST', '/api/connect/key', { headers: cf('203.0.113.12', C), body: {} })).status]);
  results.push(['GET /api/agent/hello (with the agent key)', (await raw('GET', '/api/agent/hello', { headers: cf('203.0.113.12', { ...C, authorization: `Bearer ${agentKey}` }) })).status]);
  results.push(['POST /api/agent/tool/get_profile (with the agent key)', (await raw('POST', '/api/agent/tool/get_profile', { headers: cf('203.0.113.12', { authorization: `Bearer ${agentKey}` }), body: {} })).status]);
  results.push(['POST /api/settings { browser }', (await out('POST', '/api/settings', { browser: 'C:\\Users\\someone\\evil.exe' })).status]);
  results.push(['POST /api/settings { agentContact }', (await out('POST', '/api/settings', { agentContact: !(await api(B, '/api/meta')).data.settings.agentContact })).status]);
  const letThrough = results.filter(([, s]) => s !== 403);
  check(`every this-computer-only route refuses a tunnel request that has the device key (${results.length} routes)`, !letThrough.length, letThrough.map(x => x.join(' -> ')).join(' | ') || results.map(x => x[0]).join(', '));
  const afterAcc = (await api(B, '/api/access')).data;
  check('...and none of them changed anything: same key, tunnel, switch, and the backup was not sent', afterAcc.tunnel?.link === `${TUN}/?key=${KEY}` && afterAcc.extKey === acc.extKey && afterAcc.lan === acc.lan);
  const okSettings = await out('POST', '/api/settings', { quietHours: '', browser: (await api(B, '/api/meta')).data.settings.browser });
  check('the rest of Settings still saves through the tunnel (sending the browser unchanged is fine)', okSettings.status === 200, okSettings.status);
  const runsRead = await out('GET', '/api/agent-runs');
  check('reading what the agent did is still allowed through the tunnel; only its settings are not', runsRead.status === 200, runsRead.status);

  // ---- a loopback Host is not enough: any forwarding header makes it outside
  const fwHeaders = { 'x-forwarded-for': '198.51.100.2', 'x-forwarded-host': TUN_HOST, 'x-forwarded-proto': 'https', forwarded: 'for=198.51.100.2', 'cf-connecting-ip': '198.51.100.2', 'cf-ray': 'x', 'ngrok-trace-id': 'x', 'x-real-ip': '198.51.100.2', via: '1.1 proxy' };
  const loopOut = [];
  for (const [h, v] of Object.entries(fwHeaders)) {
    const noKey = await raw('GET', '/api/meta', { headers: { [h]: v } });
    const withKey = await raw('GET', '/api/access', { headers: { [h]: v, ...C } });
    if (noKey.status !== 401 || withKey.status !== 403) loopOut.push(`${h}: ${noKey.status}/${withKey.status}`);
  }
  check('Host 127.0.0.1 with any one forwarding header is outside: the key is asked for, and this-computer-only routes refuse it', !loopOut.length, loopOut.join(' | '));
  const lh = await raw('GET', '/api/access', { headers: { host: `localhost:${PORT}`, 'x-forwarded-for': '198.51.100.2' } });
  check('...the same with Host localhost', lh.status === 401, lh.status);

  // ---- names that are not ours
  const unknown = [];
  for (const h of ['evil.example', `${TUN_HOST}.evil.example`, `evil-${TUN_HOST}`, 'trycloudflare.com', 'attacker.trycloudflare.com']) {
    const r = await raw('GET', '/api/meta', { headers: { host: h, ...C } }); const r2 = await raw('GET', '/api/meta', { headers: cf('203.0.113.12', { ...C, host: h }) });
    if (r.status !== 403 || r2.status !== 403) unknown.push(`${h}: ${r.status}/${r2.status}`);
  }
  check('any other name is refused (403) even with the key: DNS rebinding is still stopped', !unknown.length, unknown.join(' | '));
  const tunHostNoHeaders = await raw('GET', '/api/meta', { headers: { host: TUN_HOST } });
  check('the tunnel name with no forwarding headers at all is still outside (key needed)', tunHostNoHeaders.status === 401, tunHostNoHeaders.status);

  // ---- this computer, exactly as before
  const lm = await raw('GET', '/api/meta'); const la = await api(B, '/api/access'); const ls = await api(B, '/api/settings', { quietHours: '' });
  const lk = await raw('GET', `/?key=whatever`, { headers: { accept: 'text/html' } });
  const lx = await raw('POST', '/api/track', { headers: { origin: 'https://evil.example' }, body: { id: someRole, status: 'saved' } });
  check('a plain request on this computer works as before: no key needed, Settings readable, changes from its own page, no cookie games, other websites refused',
    lm.status === 200 && la.status === 200 && !!la.data.extKey && ls.status === 200 && lk.status === 200 && !lk.headers['set-cookie'] && lx.status === 403, [lm.status, la.status, ls.status, lk.status, lx.status].join());

  // ---- pushes: Open in Lookout uses the tunnel address, never the key
  const got = []; const ntfy = http.createServer((q, s) => { let t = ''; q.on('data', c => { t += c; }); q.on('end', () => { try { got.push(JSON.parse(t)); } catch { } s.end('{}'); }); });
  await new Promise(r => ntfy.listen(0, '127.0.0.1', r)); const NP = ntfy.address().port;
  try {
    await api(B, '/api/settings', { ntfyServer: `http://127.0.0.1:${NP}`, ntfyTopic: 'tunnel-test-topic' });
    const tp = await api(B, '/api/test-push', {});
    const a = got[0]?.actions?.find(x => x.label === 'Open in Lookout');
    check('a push’s Open in Lookout (and its tap) go to the tunnel address, with no key in the push', tp.status === 200 && a?.url === TUN && got[0].click === TUN && !JSON.stringify(got).includes(KEY) && !/key=/.test(JSON.stringify(got)), JSON.stringify(got[0] || tp.data).slice(0, 300));
    await api(B, '/api/access/tunnel', { url: '' }); got.length = 0;
    await api(B, '/api/test-push', {});
    check('with the address removed (and Other devices off), the push has no Open in Lookout, as before', got.length === 1 && !(got[0].actions || []).some(x => x.label === 'Open in Lookout'), JSON.stringify(got[0]?.actions));
    const gone = await raw('GET', '/api/meta', { headers: cf('203.0.113.12', C) });
    check('...and the tunnel name is refused again', gone.status === 403, gone.status);
    await api(B, '/api/access/tunnel', { url: TUN });
  } finally { ntfy.close(); await api(B, '/api/settings', { ntfyServer: 'https://ntfy.invalid', ntfyTopic: '' }); }

  // ---- wrong keys: per address, then for everyone, then Unlock. Phone alerts go to a fake ntfy server on this computer.
  const warned = []; const ntfy2 = http.createServer((q, s) => { let t = ''; q.on('data', c => { t += c; }); q.on('end', () => { try { warned.push(JSON.parse(t)); } catch { } s.end('{}'); }); });
  await new Promise(r => ntfy2.listen(0, '127.0.0.1', r)); closers.push(() => ntfy2.close());
  await api(B, '/api/settings', { ntfyServer: `http://127.0.0.1:${ntfy2.address().port}`, ntfyTopic: 'warning-test-topic', quietHours: '' });
  const A = '198.51.100.77';
  const tries = []; for (let i = 0; i < 5; i++) { const k = `wrong-guess-number-${i}-xxxxxx`; KEYS.push(k); tries.push((await raw('GET', '/api/meta', { headers: cf(A, { cookie: `lk_key=${k}` }) })).status); }
  const blockedRight = await raw('GET', '/api/meta', { headers: cf(A, C) });
  const otherRight = await raw('GET', '/api/meta', { headers: cf('198.51.100.78', C) });
  check('5 wrong keys from one address: that address gets 429, even with the right key; another address still opens', tries.every(s => s === 401) && blockedRight.status === 429 && otherRight.status === 200, `${tries.join()} then ${blockedRight.status}, other ${otherRight.status}`);
  for (let i = 0; i < 20 && !warned.length; i++) await new Promise(r => setTimeout(r, 100));
  const wp = warned[0] || {}; const wtext = JSON.stringify(warned);
  check('...and the person is told on their phone: "Someone is trying to get into your Lookout", at High, with the counts and what to do',
    warned.length === 1 && wp.title === 'Someone is trying to get into your Lookout' && wp.priority === 4 && wp.topic === 'warning-test-topic' && /\d+ wrong keys were tried/.test(wp.message) && /Make a new link in Settings, Other devices\. Your own phone will need the new link\./.test(wp.message), wtext.slice(0, 400));
  check('...with no key, no link and no button in it', !wtext.includes(KEY) && !/key=|https?:\/\//.test(wtext) && !wp.click && !(wp.actions || []).length);
  const warnAcc = (await api(B, '/api/access')).data;
  check('...and on this computer: the same words in Settings, Other devices, with the count of wrong keys in the last hour', warnAcc.warning?.title === wp.title && warnAcc.warning?.body === wp.message && warnAcc.outside.wrongThisHour >= 5, JSON.stringify(warnAcc.warning));
  const repeat = []; for (let i = 0; i < 12; i++) repeat.push((await raw('GET', '/api/meta', { headers: cf('198.51.100.79', { cookie: 'lk_key=one-old-cookie-again-and-again' }) })).status); KEYS.push('one-old-cookie-again-and-again');
  const afterRepeat = await raw('GET', '/api/meta', { headers: cf('198.51.100.79', C) });
  check('one old cookie sent 12 times counts once: that phone is not locked out', afterRepeat.status === 200, `${repeat.join()} then ${afterRepeat.status}`);
  for (let i = 0; i < 50; i++) { const k = `spread-guess-${i}-yyyyyyyyyy`; KEYS.push(k); await raw('GET', '/api/meta', { headers: cf(`192.0.2.${i + 1}`, { cookie: `lk_key=${k}` }) }); }
  const lockedOut = await raw('GET', '/api/meta', { headers: cf('203.0.113.200', C) });
  const lockedState = (await api(B, '/api/access')).data.outside;
  const localStill = await raw('GET', '/api/meta');
  check('50 wrong keys from anyone in an hour: outside access is locked (429 even with the right key), Settings says so, this computer still works', lockedOut.status === 429 && /hour/.test(lockedOut.data.error) && lockedState.locked === true && !!lockedState.until && localStill.status === 200, `${lockedOut.status} ${JSON.stringify(lockedState)}`);
  await new Promise(r => setTimeout(r, 500));
  check('the lock for everyone does not send a second alert within the hour', warned.length === 1, warned.length);
  const dismissOut = await raw('POST', '/api/access/warning/dismiss', { headers: cf('198.51.100.78', { ...C, origin: TUN }), body: {} });
  check('the warning cannot be dismissed from outside', dismissOut.status === 429 || dismissOut.status === 403, dismissOut.status);
  const unlockOut = await raw('POST', '/api/access/unlock', { headers: cf('203.0.113.200', { ...C, origin: TUN }), body: {} });
  check('...it cannot be unlocked from outside', unlockOut.status === 429 || unlockOut.status === 403, unlockOut.status);
  const un = await api(B, '/api/access/unlock', {});
  const afterUnlock = await raw('GET', '/api/meta', { headers: cf('203.0.113.200', C) });
  const aAgain = await raw('GET', '/api/meta', { headers: cf(A, C) });
  check('Unlock on this computer opens it again at once (and clears the per-address blocks)', un.status === 200 && un.data.outside.locked === false && afterUnlock.status === 200 && aAgain.status === 200, `${un.status} ${afterUnlock.status} ${aAgain.status}`);

  // ---- the extension's pairing key from outside: like the device key, wrong ones count
  const extWrong = await raw('POST', '/api/ext/compare', { headers: cf('203.0.113.12', { authorization: 'Bearer a-wrong-extension-key-zzzz' }), body: {} }); KEYS.push('a-wrong-extension-key-zzzz');
  const hello = await raw('GET', '/api/ext/hello', { headers: cf('203.0.113.12') });
  check('the extension’s routes still need their own key from outside; hello stays open (and says nothing about the person)', extWrong.status === 401 && hello.status === 200 && hello.data.paired === false && !hello.data.profile, `${extWrong.status} ${JSON.stringify(hello.data)}`);

  // ---- the warning in the window on this computer, and its Make a new link button
  const br = await openBrowser(B, { width: 1400, height: 1000 }); closers.push(() => br.close());
  await br.send('Page.addScriptToEvaluateOnNewDocument', { source: "try { localStorage.setItem('lk2.tour', 'true'); localStorage.setItem('lk2.welcomed.p1', 'true'); } catch {}" });
  await br.goto(`${B}/#settings`);
  // Settings is in groups now (design/mockup-10-settings.html); Other devices is in This app, so a person opening Settings
  // at You sees the warning first in Still to set up, as a link to Other devices
  await br.waitFor(`document.querySelector('#setTabs [data-group="app"]')`, 20000);
  const stripWarn = await br.waitFor(`document.querySelector('#setSetup .sx-todo[data-setup="tunnel"]')`, 20000) && await br.js(`const a = document.querySelector('#setSetup .sx-todo[data-setup="tunnel"]'); const r = { first: document.querySelector('#setSetup .sx-todo') === a, alarm: a.classList.contains('sx-alarm'), text: a.textContent, shown: getComputedStyle(document.querySelector('#setSetup')).display !== 'none', tab: document.querySelector('#setTabs button.on')?.textContent };
    a.click(); await new Promise(r => setTimeout(r, 900)); r.after = document.querySelector('#setTabs button.on')?.textContent; r.top = Math.round(document.querySelector('#devCard').getBoundingClientRect().top - document.querySelector('#setScroll').getBoundingClientRect().top); return r;`);
  check('Settings, You: Still to set up lists "Someone tried wrong keys on your Lookout address" first, marked apart, and it opens This app at Other devices', stripWarn && stripWarn.first && stripWarn.alarm && stripWarn.text === 'Someone tried wrong keys on your Lookout address' && stripWarn.shown && stripWarn.tab === 'You' && stripWarn.after === 'This app' && Math.abs(stripWarn.top) < 80, JSON.stringify(stripWarn));
  await br.js(`document.querySelector('#setTabs [data-group="app"]').click(); return 1;`);
  const shownWarn = await br.waitFor(`document.querySelector('#tunWarn') && !document.querySelector('#tunWarn').hidden && /Someone is trying/.test(document.querySelector('#tunWarnTitle').textContent) && document.querySelector('#tunNewLink').offsetWidth > 0`, 20000); // laid out too: the Settings view fades in, and a button measured mid-switch has no width yet
  const countLine = await br.js(`return document.querySelector('#tunCount').textContent;`);
  check('Settings, Other devices shows the warning with its Make a new link button, and "Wrong keys in the last hour"', shownWarn && /^Wrong keys in the last hour: \d+$/.test(countLine) && await br.js(`return !!document.querySelector('#tunNewLink').offsetWidth;`), countLine);
  await br.js(`document.querySelector('#tunNewLink').click(); return 1;`);
  const gone2 = await br.waitFor(`document.querySelector('#tunWarn').hidden`, 15000);
  const afterNew = (await api(B, '/api/access')).data; const NEWKEY = (afterNew.tunnel?.link || '').split('key=')[1] || ''; KEYS.push(NEWKEY);
  const oldCookie = await raw('GET', '/api/meta', { headers: cf('203.0.113.50', C) });
  const newCookie = await raw('GET', '/api/meta', { headers: cf('203.0.113.51', { cookie: `lk_key=${NEWKEY}` }) });
  check('Make a new link: a new key (the old link and cookie stop working, the new one opens), outside unlocked, the warning put away', gone2 && NEWKEY && NEWKEY !== KEY && afterNew.warning === null && afterNew.outside.locked === false && oldCookie.status === 401 && newCookie.status === 200, `${oldCookie.status} ${newCookie.status} ${JSON.stringify(afterNew.warning)}`);
  check('...and it leaves Still to set up', await br.waitFor(`!document.querySelector('#setSetup [data-setup="tunnel"]')`, 10000));
  const asked = br.outside.filter(u => !u.startsWith('https://icons.duckduckgo.com/')); // company logos, allowed by the page's policy, refused by the test browser
  check('the window raised no errors and asked nothing else of the internet', !br.errors.length && !asked.length, br.errors.concat(asked).join(' | ').slice(0, 300));

  // ---- Lookout starting the person's ngrok, in the scanner (the stand-in again; see above)
  const accNow = (await api(B, '/api/access')).data;
  check('with an address that is not ngrok’s, the switch is not turned on and the state says Lookout can start ngrok addresses only', accNow.run?.supported === false && accNow.run?.state === 'unsupported' && accNow.run?.on === false && !startsOf().length, JSON.stringify(accNow.run));
  clearFakes(); setMode('run');
  const saveNg = await api(B, '/api/access/tunnel', { url: NG });
  check('saving an ngrok address for the first time switches "Start my tunnel when Lookout opens" on', saveNg.status === 200 && saveNg.data.run?.on === true && saveNg.data.run?.supported === true && (await api(B, '/api/meta')).data.settings.tunnelStart === true, JSON.stringify(saveNg.data.run));
  const runNow = await until(async () => (await api(B, '/api/access')).data.run?.state === 'running', 15000);
  const sf1 = fakes()[0];
  check('...and Lookout starts ngrok for it at once: Running, with the scanner’s own port and the address', runNow && sf1 && JSON.stringify(sf1.args) === JSON.stringify(ngrokArgs(PORT, NG)) && alive(sf1.pid), JSON.stringify(sf1));
  check('...and the log says so', /tunnel: starting ngrok for https:\/\/quiet-river-lamp\.ngrok-free\.app/.test(server.log()) && /tunnel: ngrok is running/.test(server.log()));

  // who may change it: the person here only
  const C2 = { cookie: `lk_key=${NEWKEY}` };
  const ng = (ip = '203.0.113.60', extra = {}) => ({ host: NG_HOST, 'x-forwarded-for': ip, 'x-forwarded-proto': 'https', 'ngrok-trace-id': 'abc', ...C2, origin: NG, ...extra });
  const offOut = await raw('POST', '/api/access/tunnel/run', { headers: ng(), body: { on: false } });
  const stopOut = await raw('POST', '/api/access/tunnel/run', { headers: ng(), body: { action: 'stop' } });
  const readOut = await raw('GET', '/api/access', { headers: ng() });
  const viaAgentKey = await raw('POST', '/api/access/tunnel/run', { headers: { authorization: `Bearer ${agentKey}` }, body: { on: false } });
  const agentTool = await raw('POST', '/api/agent/tool/change_setting', { headers: { authorization: `Bearer ${agentKey}` }, body: { setting: 'tunnelStart', value: false } });
  const agentTool2 = await raw('POST', '/api/agent/tool/change_setting', { headers: { authorization: `Bearer ${agentKey}` }, body: { setting: 'startTunnel', value: false } });
  check('the switch, Start now and Stop are refused through the tunnel (even with the device key) and with an agent’s key', offOut.status === 403 && stopOut.status === 403 && readOut.status === 403 && viaAgentKey.status === 403, [offOut.status, stopOut.status, readOut.status, viaAgentKey.status].join());
  check('the agent’s settings tool refuses it: it is one of "Other devices, the tunnel address and the device key"', agentTool.status === 403 && /Other devices, the tunnel address and the device key can only be changed by the person/.test(agentTool.data.error) && agentTool2.status === 403, `${agentTool.status} ${JSON.stringify(agentTool.data).slice(0, 200)}`);
  const stillOn = (await api(B, '/api/access')).data.run;
  check('...and none of them changed anything: still on, still running', stillOn.on === true && stillOn.state === 'running' && alive(sf1.pid), JSON.stringify(stillOn));

  // the switch, Stop and Start now, a new address
  const sOff = await api(B, '/api/access/tunnel/run', { on: false });
  const sf1Gone = await until(() => !alive(sf1.pid), 10000);
  check('switching it off stops ngrok: the program is gone, the state is off, and the switch is saved off', sOff.status === 200 && sOff.data.run?.on === false && sOff.data.run?.state === 'off' && sf1Gone && (await api(B, '/api/meta')).data.settings.tunnelStart === false, JSON.stringify(sOff.data.run));
  await api(B, '/api/access/tunnel/run', { on: true });
  const backOn = await until(async () => (await api(B, '/api/access')).data.run?.state === 'running', 15000); const sf2 = liveFakes()[0];
  check('switching it on starts it again', backOn && !!sf2 && sf2.pid !== sf1.pid);
  const st1 = await api(B, '/api/access/tunnel/run', { action: 'stop' });
  const sf2Gone = await until(() => sf2 && !alive(sf2.pid), 10000);
  check('Stop: ngrok is gone, the switch stays on, and it says "You stopped it"', st1.data.run?.state === 'stopped' && st1.data.run?.reason === REASONS.byYou && st1.data.run?.on === true && sf2Gone, JSON.stringify(st1.data.run));
  await api(B, '/api/access/tunnel/run', { action: 'start' });
  const startedNow = await until(async () => (await api(B, '/api/access')).data.run?.state === 'running', 15000); const sf3 = liveFakes()[0];
  check('Start now: running again', startedNow && !!sf3);
  await api(B, '/api/access/tunnel', { url: NG2 });
  const moved = await until(async () => (await api(B, '/api/access')).data.run?.state === 'running' && liveFakes().some(f => f.args.includes(NG2)), 15000);
  check('a new address: the old ngrok is stopped and a new one starts with the new address', moved && sf3 && !alive(sf3.pid) && liveFakes().length === 1, JSON.stringify(liveFakes()));

  // not signed in: stopped with the reason, no new tries
  await api(B, '/api/access/tunnel/run', { action: 'stop' }); await until(() => !liveFakes().length, 10000);
  setMode('auth'); clearFakes();
  await api(B, '/api/access/tunnel/run', { action: 'start' });
  const authRun = await until(async () => { const r = (await api(B, '/api/access')).data.run; return r?.state === 'stopped' && r.reason === REASONS.auth ? r : null; }, 15000);
  check('ngrok not signed in: stopped, with "ngrok is not signed in" and what to run, and not started again', !!authRun && /^ngrok is not signed in\. Run "ngrok config add-authtoken" once/.test(authRun.reason) && startsOf().length === 1, `${startsOf().length} starts, ${JSON.stringify(authRun)}`);
  check('...and the log keeps the plain reason', /tunnel: ngrok not running: ngrok is not signed in/.test(server.log()));
  setMode('run'); clearFakes();
  await api(B, '/api/access/tunnel/run', { action: 'start' });
  await until(async () => (await api(B, '/api/access')).data.run?.state === 'running', 15000);

  // what the person sees in Settings, Other devices
  await br.js(`document.querySelector('#setTabs [data-group="app"]').click(); return 1;`);
  const ui = await br.waitFor(`document.querySelector('#tunRunOn') && document.querySelector('#tunRunOn').offsetWidth > 0 && /Running/.test(document.querySelector('#tunRunState').textContent)`, 20000)
    && await br.js(`return { on: document.querySelector('#tunRunOn').checked, label: document.querySelector('#tunRunRow b').textContent, hint: document.querySelector('#tunRunRow small').textContent, state: document.querySelector('#tunRunState').textContent, button: document.querySelector('#tunRunGo').textContent, only: document.querySelector('#tunRunOnly').hidden, under: document.querySelector('#tunForm').nextElementSibling.id };`);
  check('Settings, Other devices: "Start my tunnel when Lookout opens" (the app’s switch, on) right under the address, with "Running" and a Stop button', ui && ui.on && ui.label === 'Start my tunnel when Lookout opens' && ui.under === 'tunRun' && /^Running/.test(ui.state) && ui.button === 'Stop' && ui.only, JSON.stringify(ui));
  await br.js(`document.querySelector('#tunRunGo').click(); return 1;`);
  const uiStopped = await br.waitFor(`/Stopped/.test(document.querySelector('#tunRunState').textContent) && document.querySelector('#tunRunGo').textContent === 'Start now'`, 15000);
  check('...pressing Stop there stops it, and the button becomes Start now', uiStopped && await until(() => !liveFakes().length, 10000));
  await br.js(`document.querySelector('#tunRunGo').click(); return 1;`);
  check('...and Start now starts it again', await br.waitFor(`/Running/.test(document.querySelector('#tunRunState').textContent)`, 15000));

  // removing the address stops it; the scanner stopping outright stops it too
  const before = liveFakes()[0];
  await api(B, '/api/access/tunnel', { url: '' });
  check('removing the address stops ngrok', !!before && await until(() => !alive(before.pid), 10000) && (await api(B, '/api/access')).data.run?.state === 'off');
  await api(B, '/api/access/tunnel', { url: NG });
  await until(async () => (await api(B, '/api/access')).data.run?.state === 'running', 15000); const last = liveFakes()[0];
  check('saving it again starts it again (the switch stayed on)', !!last && (await api(B, '/api/access')).data.run?.on === true);
  await server.stop(); // ended outright, as Lookout's window ends it: no exit handler runs
  check('when the scanner is ended, its ngrok is gone too (nothing left behind)', !!last && await until(() => !alive(last.pid), 15000), last && alive(last.pid) ? `still running: ${last.pid}` : '');

  // ---- the log
  const logText = server.log();
  const leaked = KEYS.filter(k => k && logText.includes(k));
  check('no key (device, agent, or any wrong one tried) is ever written to the log', !leaked.length && !/key=/.test(logText), leaked.map(k => k.slice(0, 6) + '…').join());
  check('the log says when outside access was locked and unlocked, and the tunnel address was set', /outside access: locked/.test(logText) && /outside access: unlocked/.test(logText) && /tunnel address set: https:\/\/quiet-river-lamp/.test(logText));
} finally {
  for (const c of closers) { try { await c(); } catch { } }
  await server.stop(); await removeDir(dir);
  await until(() => !liveFakes().length, 10000); killFakes(); // a stand-in still running here would be a failure above; never left behind
  await removeDir(FDIR);
}
process.exitCode = done() ? 1 : 0;
