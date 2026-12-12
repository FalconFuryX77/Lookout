// A stand-in for ngrok in the tunnel tests (Lookout never starts the real one there). It writes down that it started
// (its process id and its arguments) in FAKE_NGROK_DIR, then acts as the file "mode" in that folder says:
//   run    prints ngrok-like log lines, "started tunnel" among them, and stays running
//   auth   prints ngrok's not-signed-in error and exits
//   inuse  prints ngrok's address-already-online error and exits
//   crash  says it started, then exits with an error a moment later
import fs from 'node:fs';
import path from 'node:path';

const dir = process.env.FAKE_NGROK_DIR || '';
const args = process.argv.slice(2);
let mode = 'run';
try { mode = fs.readFileSync(path.join(dir, 'mode'), 'utf8').trim() || 'run'; } catch { }
try { fs.writeFileSync(path.join(dir, `pid-${process.pid}.json`), JSON.stringify({ pid: process.pid, args, mode, at: Date.now() })); fs.appendFileSync(path.join(dir, 'starts'), `${process.pid} ${mode}\n`); } catch { }
const url = args[args.indexOf('--url') + 1] || '';
const t = () => new Date().toISOString();
const line = s => process.stdout.write(`t=${t()} ${s}\n`);

line('lvl=info msg="no configuration paths supplied"');
line('lvl=info msg="starting web service" obj=web addr=127.0.0.1:4040');
if (mode === 'auth') {
  process.stderr.write('ERROR:  authentication failed: Usage of ngrok requires a verified account and authtoken.\nERROR:  \nERROR:  ERR_NGROK_4018\n');
  process.exit(1);
} else if (mode === 'inuse') {
  line(`lvl=eror msg="failed to start tunnel" err="failed to start tunnel: The endpoint '${url}' is already online. ERR_NGROK_334"`);
  process.exit(1);
} else if (mode === 'crash') {
  line('lvl=info msg="client session established" obj=tunnels.session');
  line(`lvl=info msg="started tunnel" obj=tunnels name=command_line addr=http://localhost:${args[1]} url=${url}`);
  setTimeout(() => { line('lvl=eror msg="session closed, starting reconnect loop" err="read tcp: connection reset by peer"'); process.exit(1); }, 300);
} else {
  line('lvl=info msg="client session established" obj=tunnels.session');
  line(`lvl=info msg="started tunnel" obj=tunnels name=command_line addr=http://localhost:${args[1]} url=${url}`);
  setInterval(() => { }, 60000);
}
