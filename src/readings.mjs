// What was read from each posting, kept between starts: data/readings.db.
//
// Two readers go through every stored posting: deepAttributes (kind of work, years, visa, degree... src/taxonomy.mjs) and
// readPosting (what the fit rules need, src/posting.mjs). Together they take about 2 ms a role, and every start did it
// for every role again, over a minute with 34,000 of them. Here each role's answers are kept with a mark of everything
// they were read from. At a start a role whose mark is the same takes its answers from here; any other role is read.
//
// The answers are never a source of anything: this file can be deleted at any time, and the next start reads every
// posting again. It is thrown away as a whole when the readers' own code, the word lists they use, or the version of
// Node.js changed. It is not in a backup, and a copy moved to another computer makes its own.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { deepAttributes, companyLeaning, vocabWords } from './taxonomy.mjs';
import { readPosting, rememberPosting } from './posting.mjs';
import { skillWords } from '../public/skills.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const sha = s => crypto.hash('sha1', s, 'base64');
/** The files a reader is made of: itself and everything it imports, by following the imports. */
export function readerFiles(start = ['taxonomy.mjs', 'posting.mjs'].map(f => path.join(HERE, f))) {
  const seen = new Set(), todo = [...start];
  while (todo.length) { const f = todo.pop(); if (seen.has(f)) continue; seen.add(f); for (const m of fs.readFileSync(f, 'utf8').matchAll(/^\s*(?:import|export)\b[^;'"]*?from\s*'(\.[^']+)'/gm)) todo.push(path.resolve(path.dirname(f), m[1])); }
  return [...seen].sort();
}
let code = ''; // the readers' code does not change while Lookout runs
/** Changes when a role could be read differently: the readers' code, the word lists in use now, or Node.js itself. */
export function readersKey() {
  code ||= sha([process.versions.v8, process.versions.unicode, ...readerFiles().map(f => fs.readFileSync(f, 'utf8'))].join('\u0001'));
  return sha([code, vocabWords(), skillWords()].join('\u0001'));
}
/**
 * The mark of everything one role's answers are read from. Every field either reader looks at must be here (a test
 * watches which ones they read); what deepAttributes itself fills in (years, visa...) follows from these.
 */
export const READ_FROM = ['title', 'company', 'location', 'country', 'level', 'type', 'salary', 'remote', 'remoteBy', 'skills', 'description'];
export const roleMark = j => sha(`${JSON.stringify([j.title, j.company, j.location, j.country, j.level, j.type, j.salary, j.remote, j.remoteBy, j.skills, companyLeaning(j.company)])}\u0001${j.description || ''}`);

/** Opens data/readings.db; null where it cannot be used (then every start reads every posting, as before). */
export async function openReadings(dir) {
  let DatabaseSync; try { ({ DatabaseSync } = await import('node:sqlite')); } catch { return null; }
  const file = path.join(dir, 'readings.db');
  for (let i = 0; i < 2; i++) {
    try { return new Readings(file, DatabaseSync); } catch { for (const x of ['', '-wal', '-shm']) try { fs.rmSync(file + x, { force: true }); } catch { } } // damaged: made again
  }
  return null;
}

class Readings {
  constructor(file, DatabaseSync) {
    this.file = file; this.key = readersKey();
    this.db = new DatabaseSync(file);
    try {
      this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS about (k TEXT PRIMARY KEY, v TEXT NOT NULL); CREATE TABLE IF NOT EXISTS role (id TEXT PRIMARY KEY, mark TEXT NOT NULL, v TEXT NOT NULL) WITHOUT ROWID;');
      this.q = { put: this.db.prepare('INSERT INTO role (id, mark, v) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET mark = excluded.mark, v = excluded.v'), del: this.db.prepare('DELETE FROM role WHERE id = ?'), about: this.db.prepare('INSERT INTO about (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v') };
      this.kept = new Map(); // id -> what the file holds, while the stored roles are gone through at a start
      if (this.db.prepare("SELECT v FROM about WHERE k = 'readers'").get()?.v === this.key) for (const r of this.db.prepare('SELECT id, mark, v FROM role').iterate()) this.kept.set(r.id, r);
      else this.clear();
    } catch (e) { try { this.db.close(); } catch { } throw e; }
    this.marks = new Map([...this.kept].map(([id, r]) => [id, r.mark])); // id -> the mark of the answers in the file
    this.fresh = new Map(); // id -> { mark, facts }: read at this start, not in the file yet
    this.due = new Set(); // roles to look at again: changed, or not in the file
    this.left = new Set(); // roles that are gone
  }
  clear() { this.db?.exec('DELETE FROM role'); if (this.db) this.q.about.run('readers', this.key); }
  /** Read one role again, or take its answers from the file when nothing they came from changed. Fills in the role. */
  read(j) {
    const mark = roleMark(j); const r = this.kept.get(j.id);
    if (r && r.mark === mark) { try { const { facts, pf } = JSON.parse(r.v); Object.assign(j, facts); rememberPosting(j, pf); return true; } catch { } }
    const facts = deepAttributes(j); Object.assign(j, facts); this.fresh.set(j.id, { mark, facts }); this.due.add(j.id);
    return false;
  }
  /** The stored roles were all gone through: `ids` are those there are. Anything else in the file goes. */
  settled(ids) { this.kept = new Map(); for (const id of this.marks.keys()) if (!ids.has(id)) this.left.add(id); }
  /** The word lists may have changed while Lookout runs, before its roles are labelled again: then no answer here counts. */
  renew() { const key = readersKey(); if (key === this.key) return; this.key = key; this.marks.clear(); this.fresh.clear(); this.left.clear(); this.clear(); }
  /** A stored role changed (or, with `gone`, left). */
  changed(id, gone = false) { if (gone) { this.due.delete(id); this.fresh.delete(id); if (this.marks.has(id)) this.left.add(id); } else { this.left.delete(id); this.due.add(id); } }
  /** Bring the file up to the roles, for at most `ms`. Returns whether there is more to do. */
  step(byId, ms = 12) {
    if (!this.db || (!this.due.size && !this.left.size)) return false;
    const end = performance.now() + ms; const rows = [];
    for (const id of this.due) {
      this.due.delete(id); const j = byId.get(id); if (!j) continue;
      const mark = roleMark(j); const f = this.fresh.get(id); this.fresh.delete(id);
      if (this.marks.get(id) !== mark) {
        // read as the next start would read it: the role as it is stored, with the first reader's answers filled in
        const same = f?.mark === mark && Object.keys(f.facts).every(k => j[k] === f.facts[k]);
        const facts = same ? f.facts : deepAttributes(j); rows.push([id, mark, JSON.stringify({ facts, pf: readPosting(same ? j : { ...j, ...facts }) })]);
      }
      if (performance.now() > end) break;
    }
    this.db.exec('BEGIN');
    try {
      for (const id of this.left) { this.q.del.run(id); this.marks.delete(id); } this.left.clear();
      for (const [id, mark, v] of rows) { this.q.put.run(id, mark, v); this.marks.set(id, mark); }
      this.db.exec('COMMIT');
    } catch (e) { try { this.db.exec('ROLLBACK'); } catch { } for (const [id] of rows) this.marks.delete(id); throw e; }
    return this.due.size > 0;
  }
  close() { try { this.db?.close(); } catch { } this.db = null; }
}
