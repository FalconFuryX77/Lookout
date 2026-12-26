// Storage on disk: one SQLite file, data/lookout.db.
//
// Lookout used to rewrite one JSON file (over 100 MB with 25,000 roles) every 15 seconds. Here each role, board,
// company and day of the niche diary is its own row, the big lists (links of pruned roles, links of roles in
// other fields) are sets of rows, and a save writes only what changed since the last one, inside one
// transaction, so a crash mid-save leaves the previous state whole.
//
// Telling what changed has to be cheap: it runs every 15 seconds over tens of thousands of items. For each item the
// values it had when it was last written are kept side by side (the values themselves, not a copy of them), and compared
// one by one. The two sets note their own changes. The rows are then written a few at a time, inside one transaction,
// so the window and the polls are answered in between.
//
// SQLite comes with Node.js itself (node:sqlite, Node 22.13 and later), so there is still nothing to install.
// SQLite's file format is stable and documented to be readable for decades. Where node:sqlite is missing
// (an older Node.js), openDb returns null and Lookout keeps using the JSON file, so nothing breaks.
import fs from 'node:fs';
import path from 'node:path';

// Kept as one row per item (an array by id, or an object by key). Everything else is one row per top-level key.
// aiCache (answers by question hash) grows with use, so it is rows too. fitVerdicts (AI verdicts on roles, from before
// the rule book) is no longer written: it stays listed only so the rows an older version saved are read and then
// deleted by the next save.
// reputation: one row per company looked up (src/reputation.mjs).
const COLLECTIONS = { jobs: 'array', boards: 'object', companies: 'object', httpValidators: 'object', nicheDays: 'object', history: 'object', fitVerdicts: 'object', aiCache: 'object', reputation: 'object' };
// Sets of strings kept as rows: added and removed one by one.
const SETS = ['gone', 'offScope'];
const SLICE = 12; // ms of writing before anything else that waits gets its turn
const LIST = Symbol('list'), END = Symbol('end');
/** Every value inside v, in order, added to `out`: two that are saved as the same JSON give the same values. */
function deep(out, v) {
  if (v === null || typeof v !== 'object') { out.push(v); return; }
  if (typeof v.toJSON === 'function') { out.push(v.toJSON()); return; }
  if (Array.isArray(v)) { out.push(LIST, v.length); for (const x of v) deep(out, x === undefined ? null : x); return; }
  for (const k of Object.keys(v)) { const x = v[k]; if (x === undefined || typeof x === 'function') continue; out.push(k); deep(out, x); }
  out.push(END);
}
const list = (out, a) => { out.push(a ? a.length : 0); if (a) for (const x of a) out.push(x); };
// What a save compares for each item; anything that changes in a way worth keeping changes one of these.
function values(out, t, x) {
  if (t === 'jobs') {
    out.push(x.title, x.company, x.url, x.applyUrl, x.postedAt, x.precision, x.type, x.level, x.levelHint, x.specialty, x.field, x.cs, x.location, x.country, x.remote, x.salary, x.description,
      x.doubt?.level, x.closedAt, x.closedBy, x.repostOf, (x.reposts || []).length, x.backfill, x.visa, x.workMode, x.yearsMin, x.yearsMax, x.companyUrl, x.listedAt);
    list(out, x.urls); out.push((x.sources || []).length); for (const s of x.sources || []) out.push(s.source); list(out, x.emails); out.push((x.skills || []).length); for (const s of x.skills || []) out.push(s?.name || s);
    list(out, x.requirements); list(out, x.doubt?.reasons); list(out, x.degrees); list(out, x.terms); deep(out, x.pay || null); deep(out, x.middleman || null); deep(out, x.companyMeta || null); deep(out, x.textFetch || null);
  } else if (t === 'boards') {
    out.push(x.provider, x.board, x.company, x.via, x.watched, x.lastPolled, x.polledOnce, x.errors, x.lastError, x.openRoles, x.newCount, x.lastNewAt, x.fundedAt, x.ycRecent, x.lv || 0, (x.listed || []).length, x.missing ? Object.keys(x.missing).length : 0);
    deep(out, x.cursor || null);
  } else if (t === 'httpValidators') out.push(x?.etag || '', x?.lastModified || '');
  else deep(out, x);
}
/** What was last written of one collection: item id -> its values then (the first place holds the number of the save that last saw it). */
class Written {
  constructor() { this.m = new Map(); this.now = 0; this.met = 0; this.tmp = []; }
  /** A save begins. */
  begin() { this.now++; this.met = 0; }
  /** Is this item new, or different from what was last written? From now on it counts as written like this. */
  differs(t, id, x) {
    const a = this.tmp; a.length = 0; a.push(this.now); values(a, t, x); const b = this.m.get(id);
    if (b && b[0] !== this.now) { b[0] = this.now; this.met++; }
    if (b && b.length === a.length) { let i = 1; while (i < a.length && (a[i] === b[i] || (a[i] !== a[i] && b[i] !== b[i]))) i++; if (i === a.length) return false; }
    if (!b) this.met++; this.m.set(id, a.slice()); return true;
  }
  /** The ids written earlier that this save did not meet: they are gone. */
  left() { if (this.met === this.m.size) return []; const out = []; for (const [id, b] of this.m) if (b[0] !== this.now) out.push(id); for (const id of out) this.m.delete(id); return out; }
}

/** A set of texts that is saved as rows and notes what changed since, so a save need not look through all of it. */
export class SavedSet extends Set {
  /** `rows`: what is saved now; `as`: how a text is written today, when that has changed. */
  constructor(rows = [], as = x => x) { super(); this.touched = new Set(); this.whole = false; for (const r of rows) { const k = as(r); super.add(k); if (k !== r) this.touched.add(r).add(k); } }
  add(k) { if (!this.has(k)) { super.add(k); this.touched?.add(k); } return this; }
  delete(k) { const had = super.delete(k); if (had) this.touched.add(k); return had; }
  clear() { super.clear(); this.touched.clear(); this.whole = true; }
  /** Keep only the newest n. */
  trim(n) { let over = this.size - n; for (const k of this) { if (over-- <= 0) break; this.delete(k); } }
  /** What the file needs to be brought up to this set, and start noting anew. */
  changes() { const out = this.whole ? { whole: true, del: [], put: [...this] } : { del: [...this.touched].filter(k => !this.has(k)), put: [...this.touched].filter(k => this.has(k)) }; this.touched.clear(); this.whole = false; return out; }
}

export async function openDb(dir) {
  let DatabaseSync;
  try {
    // Node 22 prints a one-line "experimental" notice for node:sqlite; it is stable enough for a local file.
    const warn = process.emitWarning;
    process.emitWarning = (w, ...a) => (/SQLite/i.test(String(w?.message || w)) ? undefined : warn.call(process, w, ...a));
    try { ({ DatabaseSync } = await import('node:sqlite')); } finally { process.emitWarning = warn; }
  } catch { return null; }
  return new SqliteStore(path.join(dir, 'lookout.db'), DatabaseSync);
}

class SqliteStore {
  constructor(file, DatabaseSync) {
    this.file = file; this.isNew = !fs.existsSync(file);
    this.db = new DatabaseSync(file);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS item (t TEXT NOT NULL, id TEXT NOT NULL, v TEXT NOT NULL, PRIMARY KEY (t, id)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS member (s TEXT NOT NULL, k TEXT NOT NULL, PRIMARY KEY (s, k)) WITHOUT ROWID;`);
    this.written = Object.fromEntries(['kv', ...Object.keys(COLLECTIONS)].map(t => [t, new Written()]));
    this.q = {
      kvGet: this.db.prepare('SELECT k, v FROM kv'), kvPut: this.db.prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v'), kvDel: this.db.prepare('DELETE FROM kv WHERE k = ?'),
      itemGet: this.db.prepare('SELECT t, id, v FROM item'), itemPut: this.db.prepare('INSERT INTO item (t, id, v) VALUES (?, ?, ?) ON CONFLICT(t, id) DO UPDATE SET v = excluded.v'), itemDel: this.db.prepare('DELETE FROM item WHERE t = ? AND id = ?'),
      memGet: this.db.prepare('SELECT s, k FROM member'), memPut: this.db.prepare('INSERT OR IGNORE INTO member (s, k) VALUES (?, ?)'), memDel: this.db.prepare('DELETE FROM member WHERE s = ? AND k = ?'), memAll: this.db.prepare('DELETE FROM member WHERE s = ?'),
      count: this.db.prepare('SELECT COUNT(*) AS n FROM kv'),
    };
  }
  /** Is there anything saved yet? */
  hasData() { return this.q.count.get().n > 0; }
  /** The whole saved state, as the JSON file used to hold it, and the sets ({ gone, offScope }). */
  load() {
    // one row at a time: all rows at once would hold every text twice while they are read
    const state = {};
    for (const { k, v } of this.q.kvGet.iterate()) { state[k] = JSON.parse(v); this.written.kv.differs('kv', k, state[k]); }
    const had = {};
    for (const [t, shape] of Object.entries(COLLECTIONS)) { had[t] = state[t]; state[t] = shape === 'array' ? [] : {}; }
    const rows = {};
    for (const { t, id, v } of this.q.itemGet.iterate()) {
      const shape = COLLECTIONS[t]; if (!shape) continue;
      const x = JSON.parse(v); this.written[t].differs(t, id, x); rows[t] = (rows[t] || 0) + 1;
      if (shape === 'array') state[t].push(x); else state[t][id] = x;
    }
    // Saved by an earlier version as one row: keep it until it is written the new way.
    for (const t of Object.keys(COLLECTIONS)) if (!rows[t] && had[t] !== undefined) { state[t] = had[t]; this.written.kv.m.delete(t); this.dropKv = [...(this.dropKv || []), t]; }
    const sets = Object.fromEntries(SETS.map(s => [s, new Set()]));
    for (const { s, k } of this.q.memGet.iterate()) if (sets[s]) sets[s].add(k);
    for (const s of SETS) { // an earlier version kept these as one row in kv
      if (!sets[s].size && Array.isArray(state[s])) { for (const k of state[s]) sets[s].add(k); sets[s].unsaved = true; }
      if (state[s] !== undefined) { delete state[s]; this.written.kv.m.delete(s); this.dropKv = [...(this.dropKv || []), s]; }
    }
    state.jobs.sort((a, b) => String(b.postedAt || b.firstSeen || '').localeCompare(String(a.postedAt || a.firstSeen || ''))); // newest first
    return { state, sets };
  }
  /**
   * Write what changed since the last save, all of it or (when anything fails) nothing. `sets` maps a set's name to a
   * SavedSet (or anything with its `changes`); `onRole(id, gone)` is told of each role written or removed. Which items
   * there are, and what changed in the sets, is settled at the call; then every item is compared, and written if it
   * changed, with a pause every few milliseconds for whatever else waits. An item that changes meanwhile is written again
   * by the next save. Returns the rows written or removed.
   */
  async save(state, sets = {}, onRole = null) {
    const { kv, ...rest } = this.written; const q = this.q; let n = 0, open = false, at = performance.now(), i = 0; const removed = this.undone || []; this.undone = null;
    const run = (s, ...a) => { if (!open) { this.db.exec('BEGIN'); open = true; } s.run(...a); n++; };
    const pause = async () => { if (++i % 32 || performance.now() - at < SLICE) return; await new Promise(r => setImmediate(r)); at = performance.now(); };
    try {
      const top = Object.entries(state).filter(([k, v]) => !COLLECTIONS[k] && !SETS.includes(k) && v !== undefined);
      const items = Object.entries(rest).map(([t, w]) => [t, w, COLLECTIONS[t] === 'array' ? (state[t] || []).map(x => [x.id, x]) : Object.entries(state[t] || {})]);
      const diffs = SETS.filter(s => sets[s]).map(s => [s, sets[s].changes()]);
      for (const k of this.dropKv || []) removed.push([q.kvDel, k]); this.dropKv = [];
      for (const [s, ...a] of removed) run(s, ...a);
      kv.begin(); for (const [k, v] of top) { if (kv.differs('kv', k, v)) run(q.kvPut, k, JSON.stringify(v)); if (performance.now() - at > SLICE) { i = 31; await pause(); } }
      for (const k of kv.left()) { removed.push([q.kvDel, k]); run(q.kvDel, k); }
      for (const [t, w, list] of items) {
        w.begin();
        for (const [id, x] of list) { if (id && w.differs(t, id, x)) { run(q.itemPut, t, String(id), JSON.stringify(x)); if (t === 'jobs') onRole?.(id, false); } await pause(); }
        for (const id of w.left()) { removed.push([q.itemDel, t, id]); run(q.itemDel, t, id); if (t === 'jobs') onRole?.(id, true); await pause(); }
      }
      for (const [s, c] of diffs) { if (c.whole) run(q.memAll, s); for (const k of c.del) { run(q.memDel, s, k); await pause(); } for (const k of c.put) { run(q.memPut, s, k); await pause(); } }
      if (open) this.db.exec('COMMIT');
      if (n > 2000) this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); // fold a big write into the main file
      return n;
    } catch (e) { // nothing of this save is in the file: the next one writes everything again, and removes what this one was to remove
      try { this.db.exec('ROLLBACK'); } catch { } this.undone = removed;
      for (const w of Object.values(this.written)) for (const b of w.m.values()) b.length = 1; for (const s of SETS) if (sets[s]) sets[s].whole = true; throw e;
    }
  }
  /** A consistent copy of everything, for a backup, while Lookout keeps running. */
  backupTo(file) { try { fs.rmSync(file, { force: true }); } catch { } this.db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`); return file; }
  close() { this.beside?.close(); try { this.db.close(); } catch { } }
}
