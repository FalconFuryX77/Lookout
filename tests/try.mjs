// Open the app on made-up data, in test mode (nothing polled, no alerts), to look at a change by hand:
//   node tests/try.mjs        then open http://127.0.0.1:4199
// The data lives in one temporary folder (lookout-try), made afresh each time and deleted when you stop it (Ctrl+C).
import os from 'node:os';
import path from 'node:path';
import { makeData } from './fixture.mjs';
import { startServer, removeDir } from './lib.mjs';

const port = Number(process.env.PORT || 4199);
const { dir } = await makeData(path.join(os.tmpdir(), 'lookout-try')); // same folder every time, so a hard stop leaves at most one behind
const s = await startServer(dir, port);
console.log(`Lookout on made-up data, offline: ${s.url}   (Ctrl+C to stop)`);
const stop = async () => { await s.stop(); await removeDir(dir); process.exit(0); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
setInterval(() => { if (s.proc.exitCode !== null) { console.log('the scanner stopped'); stop(); } }, 2000);
