// Registering Lookout's MCP server (mcp/server.mjs) with the agent tools a person has installed, for `lookout connect`.
//
// Where each tool keeps its per-user servers (each read from its own documentation on 2026-12-10; see mcp/README.md):
//   Claude Code  ~/.claude.json, top-level "mcpServers" (user scope; `claude mcp add --scope user` writes the same)
//   Cursor       ~/.cursor/mcp.json, "mcpServers"
//   Gemini CLI   ~/.gemini/settings.json, "mcpServers"
//   Codex        ~/.codex/config.toml (or $CODEX_HOME/config.toml), [mcp_servers.<name>] with an [mcp_servers.<name>.env] table
// "~" is the home folder: %USERPROFILE% on Windows, $HOME elsewhere.
//
// Each entry runs Node with the absolute path of mcp/server.mjs; the agent key goes in the entry's environment
// variables (LOOKOUT_AGENT_KEY), never on the command line. A file is backed up before it is changed, other entries are
// never touched, and `--remove` takes out only what this added (a record of that is kept in ~/.lookout/connect.json).
import fs from 'node:fs';
import path from 'node:path';

export const SERVER_NAME = 'lookout';
const exists = p => { try { fs.statSync(p); return true; } catch { return false; } };
/** The agent tools Lookout can register with, for a home folder. `env` may carry CLAUDE_CONFIG_DIR / CODEX_HOME. */
export function clients(home, env = {}) {
  const claudeDir = env.CLAUDE_CONFIG_DIR || home; const codexDir = env.CODEX_HOME || path.join(home, '.codex');
  return [
    { id: 'claude', name: 'Claude Code', file: path.join(claudeDir, '.claude.json'), format: 'json', present: exists(path.join(claudeDir, '.claude.json')) || exists(path.join(home, '.claude')), typed: true,
      byHand: 'claude mcp add --scope user --env LOOKOUT_AGENT_KEY=<key> --env LOOKOUT_PORT=<port> lookout -- <node> <mcp/server.mjs>' },
    { id: 'cursor', name: 'Cursor', file: path.join(home, '.cursor', 'mcp.json'), format: 'json', present: exists(path.join(home, '.cursor')), typed: true, byHand: 'Cursor: Settings, MCP, or the file ~/.cursor/mcp.json' },
    { id: 'gemini', name: 'Gemini CLI', file: path.join(home, '.gemini', 'settings.json'), format: 'json', present: exists(path.join(home, '.gemini')), typed: false,
      byHand: 'gemini mcp add -s user -e LOOKOUT_AGENT_KEY=<key> -e LOOKOUT_PORT=<port> lookout <node> <mcp/server.mjs>' },
    { id: 'codex', name: 'Codex', file: path.join(codexDir, 'config.toml'), format: 'toml', present: exists(codexDir), typed: false,
      byHand: 'codex mcp add lookout --env LOOKOUT_AGENT_KEY=<key> --env LOOKOUT_PORT=<port> -- <node> <mcp/server.mjs>' },
  ];
}
/**
 * How to write "run this Node" in a command a person copies: the Node that is running Lookout now (the download's own
 * runtime\node.exe, or the one installed), so a person with only the download can run it. A path with a space is quoted;
 * on Windows it then starts with "& ", which PowerShell (the terminal Windows opens) needs to run a quoted program.
 */
export function nodeCommand(node = process.execPath, platform = process.platform, envPath = process.env.PATH) {
  // the Node a terminal finds by itself is this same one: plain "node" works in every shell
  if (onPath(node, platform, envPath)) return 'node';
  if (!/[\s"'&()]/.test(node)) return node;
  return platform === 'win32' ? `& "${node}"` : `"${node.replace(/"/g, '\\"')}"`;
}
/** Is the first "node" on this PATH the program at `node`? */
function onPath(node, platform, envPath) {
  const win = platform === 'win32'; const same = (a, b) => (win ? a.toLowerCase() === b.toLowerCase() : a === b);
  for (const dir of String(envPath || '').split(win ? ';' : ':').filter(Boolean)) {
    for (const name of win ? ['node.exe', 'node.cmd', 'node.bat'] : ['node']) {
      const p = path.join(dir.replace(/^"|"$/g, ''), name);
      if (exists(p)) { let a = p, b = node; try { a = fs.realpathSync(p); b = fs.realpathSync(node); } catch { } return same(a, b); }
    }
  }
  return false;
}
/** The full command for bin/lookout.mjs with these arguments, as a person runs it. */
export const lookoutCommand = (root, args, node = process.execPath, platform = process.platform) => `${nodeCommand(node, platform)} "${path.join(root, 'bin', 'lookout.mjs')}" ${args}`.trim();
/** The server entry, the same for every tool: Node, the server's absolute path, and the key in the environment. */
export const entryFor = ({ node, server, key, port }) => ({ command: node, args: [server], env: { LOOKOUT_AGENT_KEY: key, LOOKOUT_PORT: String(port) } });

// ---------------------------------------------------------------- JSON files
function readJson(file) {
  if (!exists(file)) return { obj: {}, existed: false, text: '' };
  const text = fs.readFileSync(file, 'utf8');
  if (!text.trim()) return { obj: {}, existed: true, text };
  try { const obj = JSON.parse(text); if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('not an object'); return { obj, existed: true, text }; }
  catch (e) { throw new Error(`${file} is not plain JSON (${e.message}), so Lookout leaves it alone. Add the entry by hand (lookout connect --print shows it).`); }
}
const jsonText = (obj, like) => JSON.stringify(obj, null, /\n\t/.test(like || '') ? '\t' : 2) + ((like || '\n').endsWith('\n') || !like ? '\n' : '');

// ---------------------------------------------------------------- TOML (Codex): only Lookout's own block, between markers
const BEGIN = '# lookout-connect: begin (added by "lookout connect"; remove with "lookout connect --remove")';
const END = '# lookout-connect: end';
const tomlStr = s => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`;
export const tomlBlock = e => [BEGIN, `[mcp_servers.${SERVER_NAME}]`, `command = ${tomlStr(e.command)}`, `args = [${e.args.map(tomlStr).join(', ')}]`, '', `[mcp_servers.${SERVER_NAME}.env]`, ...Object.entries(e.env).map(([k, v]) => `${k} = ${tomlStr(v)}`), END, ''].join('\n');
const ourBlock = text => { const b = text.indexOf(BEGIN); if (b < 0) return null; const e = text.indexOf(END, b); return e < 0 ? null : { b, e: e + END.length + (text[e + END.length] === '\n' ? 1 : 0) }; };
const foreignToml = text => text.split(/\r?\n/).some(l => new RegExp(`^\\s*\\[\\s*mcp_servers\\s*\\.\\s*("?)${SERVER_NAME}\\1\\s*\\]`).test(l)) && !ourBlock(text);

/**
 * What connecting would change for one client: { client, file, before, after, existed, note } without writing.
 * `state` is the record of an earlier connect for this client, if any.
 */
export function plan(client, entry) {
  if (client.format === 'toml') {
    const existed = exists(client.file); const before = existed ? fs.readFileSync(client.file, 'utf8') : '';
    if (foreignToml(before)) throw new Error(`${client.file} already has an [mcp_servers.${SERVER_NAME}] table that "lookout connect" did not write; it is left alone. Edit it by hand.`);
    const at = ourBlock(before); const block = tomlBlock(entry);
    let after, addedNewline = false;
    if (at) after = before.slice(0, at.b) + block + before.slice(at.e);
    else { addedNewline = !!before && !before.endsWith('\n'); after = (before ? (addedNewline ? before + '\n' : before) + '\n' : '') + block; }
    return { client, file: client.file, existed, before, after, addedNewline, replaced: !!at };
  }
  const { obj, existed, text } = readJson(client.file);
  const had = obj.mcpServers && typeof obj.mcpServers === 'object' && !Array.isArray(obj.mcpServers);
  if (obj.mcpServers !== undefined && !had) throw new Error(`${client.file} has an "mcpServers" that is not an object; it is left alone.`);
  const next = structuredClone(obj); next.mcpServers ||= {};
  const replaced = !!next.mcpServers[SERVER_NAME];
  next.mcpServers[SERVER_NAME] = client.typed ? { type: 'stdio', ...entry } : entry;
  return { client, file: client.file, existed, before: text, after: jsonText(next, text), createdContainer: !had, replaced };
}

const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-');
/** Write one plan: back the file up first (if it existed), then write. Returns { backup }. */
export function apply(p) {
  fs.mkdirSync(path.dirname(p.file), { recursive: true });
  let backup = null;
  if (p.existed) { backup = `${p.file}.lookout-backup-${stamp()}`; fs.copyFileSync(p.file, backup); }
  const tmp = `${p.file}.lookout-tmp-${process.pid}`; fs.writeFileSync(tmp, p.after); fs.renameSync(tmp, p.file);
  return { backup };
}

/** Undo: take Lookout's entry out of one client's file, and nothing else. Returns { changed, backup, note }. */
export function remove(client, rec = {}) {
  if (!exists(client.file)) return { changed: false, note: 'no file' };
  const before = fs.readFileSync(client.file, 'utf8');
  let after;
  if (client.format === 'toml') {
    const at = ourBlock(before); if (!at) return { changed: false, note: 'no entry added by lookout connect' };
    let head = before.slice(0, at.b); const tail = before.slice(at.e);
    if (head.endsWith('\n\n') || (head === '\n' && !tail)) head = head.slice(0, -1);     // the blank line connect put before the block
    if (rec.addedNewline && head.endsWith('\n') && !tail) head = head.slice(0, -1);    // and the line end it added to the last line
    after = head + tail;
  } else {
    let obj; try { obj = JSON.parse(before); } catch { return { changed: false, note: 'not plain JSON; left alone' }; }
    if (!obj?.mcpServers?.[SERVER_NAME]) return { changed: false, note: 'no lookout entry' };
    delete obj.mcpServers[SERVER_NAME];
    if (rec.createdContainer && !Object.keys(obj.mcpServers).length) delete obj.mcpServers;
    after = jsonText(obj, before);
  }
  const backup = `${client.file}.lookout-backup-${stamp()}`; fs.copyFileSync(client.file, backup);
  if (rec.createdFile && (client.format === 'toml' ? !after.trim() : after.trim() === '{}')) { fs.rmSync(client.file); return { changed: true, backup, note: 'removed the file connect had created' }; }
  fs.writeFileSync(client.file, after);
  return { changed: true, backup };
}

/** Which clients have a Lookout entry now, and the key in it (for `lookout status`). */
export function registered(client) {
  if (!exists(client.file)) return null;
  const text = fs.readFileSync(client.file, 'utf8');
  if (client.format === 'toml') { const at = ourBlock(text); if (!at) return foreignToml(text) ? { key: null, byHand: true } : null; return { key: (text.slice(at.b, at.e).match(/LOOKOUT_AGENT_KEY\s*=\s*"([^"]*)"/) || [])[1] || null }; }
  try { const e = JSON.parse(text)?.mcpServers?.[SERVER_NAME]; return e ? { key: e.env?.LOOKOUT_AGENT_KEY || null, server: e.args?.[0] || null } : null; } catch { return null; }
}

// ---------------------------------------------------------------- the record of what connect did, for --remove
export const stateFile = home => path.join(home, '.lookout', 'connect.json');
export function readState(home) { try { return JSON.parse(fs.readFileSync(stateFile(home), 'utf8')); } catch { return {}; } }
export function writeState(home, st) { fs.mkdirSync(path.dirname(stateFile(home)), { recursive: true }); fs.writeFileSync(stateFile(home), JSON.stringify(st, null, 2) + '\n'); }
