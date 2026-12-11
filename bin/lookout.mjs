#!/usr/bin/env node
// lookout: connect a person's own AI agent to the Lookout on this computer, see how it stands, or start Lookout.
//
//   lookout connect [--print] [--remove] [--yes] [--only claude,cursor,gemini,codex] [--contact yes|no] [--port N] [--home DIR]
//   lookout status  [--port N] [--home DIR]
//   lookout start   [--port N]
//
// The package is not published to npm yet, so "npx lookout connect" does not work today: run this file with Node,
// as Lookout shows it in Settings → AI → Connect your agent:  <node> "<this folder>/bin/lookout.mjs" connect
// (<node> is the Node running Lookout: in the Windows download, its own runtime\node.exe).
import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { clients, entryFor, plan, apply, remove, registered, readState, writeState, SERVER_NAME, lookoutCommand } from '../src/connect.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVER = path.join(ROOT, 'mcp', 'server.mjs');
const argv = process.argv.slice(2);
const cmd = argv[0] && !argv[0].startsWith('-') ? argv[0] : 'help';
const flag = n => argv.includes(`--${n}`);
const opt = n => { const i = argv.findIndex(a => a === `--${n}` || a.startsWith(`--${n}=`)); if (i < 0) return null; return argv[i].includes('=') ? argv[i].split('=').slice(1).join('=') : argv[i + 1] ?? ''; };
const PORT = Number(opt('port') || process.env.LOOKOUT_PORT || process.env.PORT || 4173);
const HOME = opt('home') ? path.resolve(opt('home')) : os.homedir();
const ENV = opt('home') ? {} : { CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR, CODEX_HOME: process.env.CODEX_HOME };
const say = (...a) => console.log(...a);
const SELF = lookoutCommand(ROOT, '');   // with the Node running this now: the download's own runtime\node.exe works too

/** A request to the Lookout on this computer, as a program (no browser headers). Resolves { status, data } or null. */
function call(method, p, body) {
  return new Promise(resolve => {
    const s = body ? JSON.stringify(body) : '';
    const req = http.request({ host: '127.0.0.1', port: PORT, method, path: p, timeout: 8000, headers: { host: `127.0.0.1:${PORT}`, ...(body ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(s) } : {}) } }, res => {
      let t = ''; res.setEncoding('utf8'); res.on('data', c => { t += c; }); res.on('end', () => { let d = null; try { d = JSON.parse(t); } catch { } resolve({ status: res.statusCode, data: d }); });
    });
    req.on('timeout', () => req.destroy()); req.on('error', () => resolve(null)); req.end(s || undefined);
  });
}
const running = async () => { const r = await call('GET', '/api/connect'); return r && r.status === 200 ? r.data : null; };
async function ask(q, def) {
  if (!process.stdin.isTTY) return def;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try { const a = (await rl.question(q)).trim().toLowerCase(); return a ? /^y/.test(a) : def; } finally { rl.close(); }
}

async function connect() {
  const list = clients(HOME, ENV);
  const only = opt('only') ? new Set(opt('only').split(',').map(s => s.trim().toLowerCase())) : null;
  if (flag('remove')) {
    const st = readState(HOME); let n = 0;
    for (const c of list) {
      if (only && !only.has(c.id)) continue;
      const r = remove(c, st[c.id] || {});
      if (r.changed) { n++; say(`  ${c.name}: removed Lookout from ${c.file}${r.backup ? ` (backup: ${path.basename(r.backup)})` : ''}${r.note ? `; ${r.note}` : ''}`); delete st[c.id]; }
    }
    writeState(HOME, st);
    say(n ? `Disconnected ${n} agent tool${n === 1 ? '' : 's'}. In Lookout, Settings → AI → Disconnect also makes a new key.` : 'No agent tool had a Lookout entry made by this command.');
    return 0;
  }
  const look = await running();
  let key = '<your agent key>', contact = null;
  const printOnly = flag('print');
  if (!look && !printOnly) { say(`Lookout is not running on this computer (port ${PORT}). Start it first:\n  ${SELF} start\nthen run this again.`); return 1; }
  // contact details for filling forms: on by default (decided 2026-12-11), so nothing is asked; --contact
  // yes|no still sets it, and without it Lookout's own setting is left as it is (the switch in Settings, AI)
  const c = opt('contact');
  if (!printOnly) {
    if (c === 'yes' || c === 'no') contact = c === 'yes';
    const r = await call('POST', '/api/connect/key', contact === null ? {} : { contact });
    if (!r || r.status !== 200 || !r.data?.key) { say(`Lookout did not hand over an agent key (${r?.data?.error || r?.status || 'no answer'}).`); return 1; }
    key = r.data.key; contact = !!r.data.contactDetails;
  } else if (look) { const r = await call('POST', '/api/connect/key', {}); if (r?.data?.key) key = r.data.key; }
  const entry = entryFor({ node: process.execPath, server: SERVER, key, port: PORT });
  const found = list.filter(x => (only ? only.has(x.id) : x.present));
  if (printOnly) {
    say(`The entry Lookout adds (the key goes in the environment, not the command line):\n`);
    say(JSON.stringify({ mcpServers: { [SERVER_NAME]: entry } }, null, 2));
    say('\nFor each tool:');
    for (const x of list) say(`  ${x.name}${x.present ? ' (found)' : ''}: ${x.file}${x.format === 'toml' ? ' (TOML: [mcp_servers.lookout] and [mcp_servers.lookout.env])' : ' ("mcpServers")'}`);
    say('\nNothing was written.');
    return 0;
  }
  if (!found.length) {
    say('No agent tool was found here (Claude Code, Cursor, Gemini CLI or Codex keep their settings in your home folder).');
    say(`Add the server by hand; "${SELF} connect --print" shows the entry, and mcp/README.md shows each tool's way.`);
    return 1;
  }
  const plans = [];
  for (const x of found) { try { plans.push(plan(x, entry)); } catch (e) { say(`  ${x.name}: ${e.message}`); } }
  say('\nLookout will add one MCP server called "lookout" to:');
  for (const p of plans) say(`  ${p.client.name}: ${p.file}${p.replaced ? ' (replacing the Lookout entry already there)' : p.existed ? '' : ' (a new file)'}`);
  say('Every other entry in those files is kept, and each file is copied to a backup first.');
  const go = flag('yes') || await ask('Go ahead? [Y/n] ', true);
  if (!go) { say('Nothing was changed.'); return 0; }
  const st = readState(HOME);
  for (const p of plans) {
    const { backup } = apply(p);
    const prev = st[p.client.id];
    st[p.client.id] = { file: p.file, at: new Date().toISOString(), createdFile: prev?.createdFile ?? !p.existed, createdContainer: prev?.createdContainer ?? !!p.createdContainer, addedNewline: prev?.addedNewline ?? !!p.addedNewline };
    say(`  ${p.client.name}: done${backup ? ` (backup: ${path.basename(backup)})` : ''}`);
  }
  writeState(HOME, st);
  say(`\nContact details for form filling: ${contact ? 'yes. Your agent may use your name, email address, phone number and links to fill application forms; switch it off in Lookout, Settings → AI, if you do not want that.' : 'no. Your agent leaves those fields for you; switch it on in Lookout, Settings → AI.'}`);
  say('Now restart your agent (or reload its MCP servers) and ask it to "check Lookout". Lookout shows it as connected in Settings → AI.');
  say(`To undo: ${SELF} connect --remove`);
  return 0;
}

async function status() {
  const look = await running();
  say(look ? `Lookout is running on 127.0.0.1:${PORT}.` : `Lookout is not running on 127.0.0.1:${PORT}. Start it with: ${SELF} start`);
  let key = null; if (look) { const r = await call('POST', '/api/connect/key', {}); key = r?.data?.key || null; }
  if (look) say(look.connected ? `Agent: connected, ${look.client}, last seen ${new Date(look.lastSeen).toLocaleString()}.` : 'Agent: not connected yet (no agent has used the key).');
  if (look) say(`Contact details for form filling: ${look.contactDetails ? 'allowed' : 'not allowed'}.`);
  for (const c of clients(HOME, ENV)) {
    const r = registered(c);
    say(`  ${c.name}: ${!r ? (c.present ? 'installed, not connected' : 'not found') : r.byHand ? 'has a Lookout entry made by hand' : key && r.key !== key ? 'connected with an old key: run connect again' : 'connected'} (${c.file})`);
  }
  return 0;
}

async function start() {
  if (await running()) { say(`Lookout is already running at http://127.0.0.1:${PORT}`); return 0; }
  const dataDir = process.env.LOOKOUT_DATA || path.join(ROOT, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const out = fs.openSync(path.join(dataDir, 'server.log'), 'a');
  const child = spawn(process.execPath, [path.join(ROOT, 'server.mjs')], { cwd: ROOT, env: { ...process.env, PORT: String(PORT) }, detached: true, stdio: ['ignore', out, out], windowsHide: true });
  child.unref();
  for (let i = 0; i < 60; i++) { await new Promise(r => setTimeout(r, 500)); if (await running()) { say(`Lookout is running at http://127.0.0.1:${PORT}`); return 0; } }
  say(`Lookout did not answer within 30 seconds. Its log: ${path.join(dataDir, 'server.log')}`); return 1;
}

const HELP = `lookout: connect your own AI agent to the Lookout on this computer.

  connect            register Lookout's MCP server with Claude Code, Cursor, Gemini CLI and Codex, as found
      --print        show the entry and where it goes, write nothing
      --remove       take Lookout's entry out again (nothing else is touched)
      --yes          do not ask before writing
      --only LIST    only these: claude, cursor, gemini, codex
      --contact yes|no   set "Let my agent use my contact details to fill forms" (on unless you turned it off)
  status             is Lookout running, is an agent connected, which tools have the entry
  start              start Lookout if it is not running

  --port N           Lookout's port (default 4173)

Run it as: ${SELF} <command>
(Once Lookout is published to npm, "npx lookout connect" will be the short form. It is not published yet.)`;
const run = { connect, status, start }[cmd];
if (!run) { say(HELP); process.exitCode = cmd === 'help' || flag('help') ? 0 : 1; }
else process.exitCode = await run();
