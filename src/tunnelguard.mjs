// Runs the person's tunnel program (ngrok) for Lookout and makes sure it never outlives Lookout.
// Lookout's window stops the scanner by ending its process outright, so no exit handler in the scanner runs then. This
// small go-between does: the scanner holds the other end of its standard input, and when the scanner is gone, for any
// reason, that input closes and the tunnel program is stopped with everything it started. It also stops it when the
// scanner's process is no longer there, in case the input stays open.
// Arguments: the program, then its arguments. No shell is used. The program's output goes straight to the scanner.
import { spawn, spawnSync } from 'node:child_process';

const [cmd, ...args] = process.argv.slice(2);
const parent = process.ppid;
let child = null, ending = false;

function stopChild() {
  if (!child?.pid || child.exitCode !== null || child.signalCode) return;
  if (process.platform === 'win32') { try { spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 15000 }); } catch { } }
  try { child.kill('SIGKILL'); } catch { }
}
function end(code) { if (ending) return; ending = true; stopChild(); process.exit(code); }

if (!cmd) { process.stderr.write('lookout-guard: no program given\n'); process.exit(2); }
try { child = spawn(cmd, args, { stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true }); }
catch (e) { process.stderr.write(`lookout-guard: the program could not be started (${e.code || e.message})\n`); process.exit(127); }
child.on('error', e => { if (ending) return; ending = true; process.stderr.write(`lookout-guard: the program could not be started (${e.code || e.message})\n`); process.exit(127); });
child.on('exit', (code, signal) => { if (ending) return; ending = true; process.exit(code ?? (signal ? 1 : 0)); });

process.stdin.on('end', () => end(0));
process.stdin.on('close', () => end(0));
process.stdin.on('error', () => end(0));
process.stdin.resume();
for (const s of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP']) { try { process.on(s, () => end(0)); } catch { } }
setInterval(() => { try { process.kill(parent, 0); } catch (e) { if (e.code !== 'EPERM') end(0); } }, 2000);
