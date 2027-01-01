// Persistent state (SQLite in data/lookout.db, or a JSON file where Node.js has no SQLite) + the job
// ingestion path with dedupe.
import fs from 'node:fs/promises';
import path from 'node:path';
import { Deduper, mergeInto, normCompany, cleanCompany, fingerprint, locationsConflict, sameRole, oldNormCompany } from './dedupe.mjs';
import { setCompanyAliases, companyWords, DESCRIPTORS } from '../public/filters.mjs';
import { detectInText } from './ats.mjs';
import { EMPLOYER_SOURCES, isCareers, joinPlaces } from './careers.mjs';
import { bestLink, linkRank } from './root.mjs';
import { readingLanguage, titleSigns } from '../public/languages.mjs';
import { enrich, inferCountry, inferType, relevel, extractSalary, extractPay, extractEmails, cleanSalary, requirementLines, readSkills } from './enrich.mjs';
import { hash, domainOf, canonicalKey, canonicalUrl, honestPrecision } from './util.mjs';
import { deepAttributes, titleRulesOut, CS_RULES, setCompanyLean, classify } from './taxonomy.mjs';
import { normalizeFilters, renameFilters, renamed } from '../public/filters.mjs';
import { openDb, SavedSet } from './db.mjs';
import { openReadings } from './readings.mjs';
import { readPosting } from './posting.mjs';

/**
 * Links of roles set aside as not computing work (R-4.2-12), each with the title and company it had, so a role set
 * aside by a rule that later changes can come back, and the source whose own category settled it, if one did. Works like
 * a Set of links (has, add, delete, size), which is what every caller uses; titles are kept beside. Saved as rows "link", or "link\u0001title\u0001company(\u0001source)".
 */
export class OffScope {
  constructor(rows = []) {
    this.m = new Map(); this.was = new Map(); this.old = new Set(); this.whole = false; // was: link -> its row in the file, for each link changed since the last save; old: rows in the file written another way
    for (const r of rows) { const [u, t = '', c = '', by = ''] = String(r).split('\u0001'); if (u) this.m.set(canonicalKey(u), t || c ? { t, c, ...(by ? { by } : {}) } : null); }
    for (const r of rows) { const u = r.split('\u0001')[0], k = canonicalKey(u); if (this.row(k) !== r) { this.old.add(r); if (this.m.has(k)) this.was.set(k, null); } }
  }
  /** A link's row in the file; null when it is not here. */
  row(u) { const x = this.m.get(u); return x ? `${u}\u0001${x.t.replace(/\u0001/g, ' ')}\u0001${x.c.replace(/\u0001/g, ' ')}${x.by ? `\u0001${x.by}` : ''}` : this.m.has(u) ? u : null; }
  touch(u) { if (!this.was.has(u)) this.was.set(u, this.row(u)); }
  has(u) { return this.m.has(u); }
  add(u, title = '', company = '', by = '') { if (!u) return this; this.touch(u); const had = this.m.get(u); this.m.set(u, title || company ? { t: String(title).slice(0, 200), c: String(company).slice(0, 120), ...(by ? { by } : {}) } : had || null); return this; }
  delete(u) { if (this.m.has(u)) this.touch(u); return this.m.delete(u); }
  clear() { if (this.m.size || this.old.size || this.was.size) this.whole = true; this.m.clear(); this.was.clear(); this.old.clear(); }
  get size() { return this.m.size; }
  [Symbol.iterator]() { return this.m.keys(); }
  /** [link, { t, c } | null] for every link. */
  entries() { return this.m.entries(); }
  /** The links of roles this source's own category settled. */
  settledBy(source) { const out = []; for (const [u, x] of this.m) if (x?.by === source) out.push(u); return out; }
  /** Keep only the newest n links. */
  trim(n) { let over = this.m.size - n; for (const u of this.m.keys()) { if (over-- <= 0) break; this.delete(u); } }
  /** Every row, as it is saved. */
  rows() { return new Set([...this.m.keys()].map(u => this.row(u))); }
  /** What the file needs to be brought up to this (see SavedSet in src/db.mjs), and start noting anew. */
  changes() {
    const del = [], put = []; const whole = this.whole;
    if (whole) put.push(...this.rows());
    else { for (const r of this.old) if (this.row(r.split('\u0001')[0]) !== r) del.push(r); for (const [u, was] of this.was) { const now = this.row(u); if (now === was) continue; if (was) del.push(was); if (now) put.push(now); } }
    this.was.clear(); this.old.clear(); this.whole = false; return { whole, del, put };
  }
}

const USUAL_TIME = /^20\d\d-(?:0[1-9]|1[0-2])-(?:0[1-9]|1\d|2[0-8])T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{3}Z$/;
const MAX_JOBS = 20000;        // everything that is not early-career: newest first
const MAX_EARLY = 20000;       // internships, apprenticeships and entry-level are kept on top of that
export const MAX_AGE_DAYS = 60;
// An internship is kept past that for as long as its employer lists it (R-4.1-22). `listedAt` on it is the last day the
// employer's own list showed it; the word of a list counts for this many days before the newest day any list was read, so
// a computer that was off for a month drops nothing, and a board that is gone or switched off stops counting.
const LISTED_DAYS = 14;
const today = () => new Date().toISOString().slice(0, 10);
const CLOSED_KEEP_DAYS = 60;    // how long a role its employer took down is remembered, so copies of it stay out
/**
 * Is this another field's role? By the rules (R-4.2-12), or, where they are not sure, by the employer's own category for it
 * (`otherWork`: Amazon's "Fulfillment Associate"). The category never speaks against a role the rules call computing.
 */
export const offField = j => j.cs === false || (j.cs === null && !!j.otherWork);
const isEarly = j => j.type === 'Internship' || j.type === 'Apprenticeship' || j.level === 'Intern' || j.level === 'Entry';

/**
 * The internships view every new profile starts with: for the country the person lives in (and remote roles open to anyone),
 * or for everywhere while none is set. It `follows` the country until the person changes the view.
 */
export const homeView = country => ({ name: `${country ? `${country} · s` : 'S'}oftware internships`, filters: { stages: ['Internship'], fields: ['Computing'], ...(country ? { countries: [country, 'Remote (global)'] } : {}), age: '7d' } });
/** Is this view still as Lookout made it for this country? */
export const isHomeView = (v, country) => { const h = homeView(country); return v.name === h.name && JSON.stringify(normalizeFilters(v.filters)) === JSON.stringify(normalizeFilters(h.filters)); };
/** Bring the views that follow the person's country up to it. Did any change? */
export function followCountry(views, country) {
  let moved = false; for (const v of views || []) if (v.follows && !isHomeView(v, country)) { Object.assign(v, homeView(country)); moved = true; }
  return moved;
}
export const DEFAULT_FILTER_SETS = [
  { id: 'fs-intern', ...homeView(''), alert: true, follows: true },
  { id: 'fs-fresh-early', name: 'Fresh software roles, 0–2 yrs', alert: true, filters: { fields: ['Computing'], stages: ['Internship', 'Apprenticeship', 'Entry'], age: '1h' } },
  { id: 'fs-funded', name: 'Just-funded startups', alert: false, filters: { fundedOnly: true, excludeFields: ['Core Engineering'], expMax: 3, age: '7d' } },
];

// What the untouched views of version 1 became, by their ids (saved views are the person's: only those three are replaced).
const FROM_V1 = [{ id: 'fs-india-intern', ...homeView('India'), alert: true }, ...DEFAULT_FILTER_SETS.slice(1)];

export function emptyState() {
  return {
    version: 2,
    jobs: [],               // deduplicated job records
    companies: {},          // normCompany -> { name, domain, website, funding: [...], yc, founders, contacts, ats }
    funding: [],            // funding news items
    filterSets: structuredClone(DEFAULT_FILTER_SETS),
    tracking: {},           // jobId -> { status: saved|applied|contacted|interview|rejected|hidden, note, at }
    watch: [],              // user-added ATS boards { id, name, provider, board }
    settings: { ntfyServer: 'https://ntfy.sh', ntfyTopic: '', ntfyToken: '', desktopNotify: true, quietHours: '', scope: 'computing', profile: { name: '', pitch: '', skills: [], link: '' } },
    profiles: [],           // one entry per person; the open one's views, pipeline and profile live in the fields above
    activeProfile: '',
    sourceStatus: {},       // sourceId -> { ok, at, added, error, ms }
    alerts: [],             // recent alert log
    lastScan: null,
    history: {},            // permanent: per funded company, its rounds and the roles it then posted (src/history.mjs)
  };
}

export class Store {
  constructor(dir) {
    this.dir = dir; this.file = path.join(dir, 'db.json');
    this.state = emptyState(); this.dedupe = new Deduper(); this.byId = new Map();
    this.dirty = false; this.listeners = new Set(); this.gone = new SavedSet();
    this.closed = new Map(); this.closedByUrl = new Map(); this.closedByFp = new Map();
    this.offScope = new OffScope(); // links of roles outside the fields kept, so each poll skips them without re-reading
    this.vocabKey = ''; // the vocabulary the roles were labelled with (server.mjs sets it before load)
    // a role a person's "Also look for" keyword matches is kept even when it is not computing work (src/yourrules.mjs sets these)
    this.wanted = () => false; this.wantedTitle = () => false;
  }
  async load() {
    await fs.mkdir(this.dir, { recursive: true });
    // SQLite when Node.js has it. A db.json from before is read once, written into the database on the first
    // save, and then kept beside it as db.json.migrated, untouched, in case it is ever needed.
    this.db = process.env.LOOKOUT_JSON_STORE ? null : await openDb(this.dir);
    this.migrating = false;
    try {
      let saved;
      if (this.db?.hasData()) { const r = this.db.load(); saved = r.state; this.loadedSets = r.sets; }
      else { saved = JSON.parse(await fs.readFile(this.file, 'utf8')); if (this.db) this.migrating = true; }
      this.state = { ...emptyState(), ...saved, settings: { ...emptyState().settings, ...(saved.settings || {}) } };
      // upgrade untouched v1 default sets to the new defaults
      const OLD = ['India internships', 'Fresh early-career roles (last hour)', 'Recently funded startups'];
      this.state.filterSets = this.state.filterSets.map(fs => OLD.includes(fs.name) ? (structuredClone(FROM_V1.find(d => d.id === fs.id)) || fs) : fs);
    } catch { /* first run */ }
    this.gone = new SavedSet(this.loadedSets?.gone || this.state.gone || [], canonicalKey); if (!this.loadedSets || this.loadedSets.gone.unsaved) this.gone.whole = true; delete this.state.gone; // saved links, written as they are now
    if (this.loadedSets?.offScope) { this.offScope = new OffScope(this.loadedSets.offScope); if (this.loadedSets.offScope.unsaved) this.offScope.whole = true; } // roles in other fields stay skipped after a restart
    this.loadedSets = null;
    for (const t of this.state.closedRoles || []) this.indexClosed(t); delete this.state.closedRoles;
    if (this.state.reenriched !== 4) { // recompute fields whose extractors improved
      for (const j of this.state.jobs) {
        const text = j.description || '';
        if (j.location) j.country = inferCountry(j.location);
        j.salary = cleanSalary(extractSalary(text) || j.salary, j.type);
        j.emails = (j.emails || []).filter(e => extractEmails(e).length);
        j.requirements = requirementLines(text);
      }
      this.state.reenriched = 4; this.dirty = true;
    }
    if (!(this.state.levelRules >= 1)) { // internship + seniority rules were rewritten; reclassify what is stored
      const LISTS = /^(simplify-intern|vansh-intern|sarthzk|internscan)|^gh:.*intern/i;
      for (const j of this.state.jobs) {
        const text = j.description || '';
        const fromList = j.sources.some(s => LISTS.test(s.source));
        const t = inferType(j.title, j.type === 'Internship' ? 'internship' : '', text);
        if (t === 'Internship' || t === 'Apprenticeship') j.type = t;
        else if (j.type === 'Internship' && !fromList) j.type = t;
        Object.assign(j, deepAttributes(j)); relevel(j);
      }
      // The old size cap had thrown away most early-career roles older than a few days. Forget those
      // tombstones (and the "nothing changed" markers) once, so the next scans bring them back.
      this.gone.clear(); this.state.httpValidators = {};
      this.state.levelRules = 1; this.dirty = true;
    }
    if (this.state.dedupeRepair !== 1) {
      // An early version of the matcher ignored cities, so one record could swallow the same title in
      // twenty different towns, and those listings then counted as "already seen" for good. Keep only the
      // links each record's own sources reported; the next scans sort the rest out under today's rules.
      let fixed = 0, freed = 0;
      for (const j of this.state.jobs) {
        const own = new Set([j.url, j.applyUrl, ...j.sources.map(s => s.url)].filter(Boolean).map(canonicalUrl));
        const kept = (j.urls || []).filter(u => own.has(canonicalUrl(u)));
        if (kept.length === (j.urls || []).length) continue;
        freed += j.urls.length - kept.length; fixed++; j.urls = kept;
        const first = j.sources.find(s => s.postedAt); if (first) { j.postedAt = first.postedAt; j.precision = first.precision || j.precision; }
      }
      if (fixed) console.log(`store: released ${freed} listings that had been folded into ${fixed} other records`);
      if (fixed) { this.state.httpValidators = {}; this.repaired = true; } // re-read every board once, even ones that say "nothing changed"
      this.state.dedupeRepair = 1; this.dirty = true;
    }
    if (this.state.rootLinks !== 2) { // Apply should open the most direct link a role has, not a job board's copy of it
      let n = 0;
      for (const j of this.state.jobs) { const best = bestLink(j.urls || [], j.company); if (best && linkRank(best, j.company) > linkRank(j.applyUrl || j.url, j.company)) { j.applyUrl = best; n++; } }
      if (n) console.log(`store: ${n} roles now open the employer's own listing instead of a job board's copy`);
      this.state.rootLinks = 2; this.dirty = true;
    }
    if (this.state.undatedListPurge !== 1) { // undated rows that only came from community lists aren't trustworthy
      const before = this.state.jobs.length;
      this.state.jobs = this.state.jobs.filter(j => j.postedAt || this.state.tracking[j.id] || !j.sources.every(s => s.source.startsWith('gh:')));
      this.state.undatedListPurge = 1; this.dirty = true;
      if (before !== this.state.jobs.length) console.log(`store: purged ${before - this.state.jobs.length} undated community-list rows`);
    }
    if (this.state.backfillMigrated !== 2) { for (const j of this.state.jobs) if (!j.postedAt) j.backfill = true; this.state.backfillMigrated = 2; this.dirty = true; }
    this.cleanCompanyNames();
    this.migrateKinds();
    if (this.state.datePrecision !== 1) { // R-4.1-18: a time of exactly midnight UTC was stored as minute-exact
      let n = 0;
      for (const j of this.state.jobs) {
        const p = honestPrecision(j.postedAt, j.precision); if (p !== j.precision) { j.precision = p; n++; }
        for (const s of j.sources || []) s.precision = honestPrecision(s.postedAt, s.precision);
      }
      if (n) console.log(`store: ${n} roles dated to the day (stamped exactly midnight) are no longer read as exact to the minute`);
      this.state.datePrecision = 1; this.dirty = true;
    }
    for (const j of this.state.jobs) { if (j.backfill === undefined && !j.postedAt && j.sources?.some(s => s.source === 'ats' || s.source.startsWith('gh:'))) j.backfill = true; delete j.category; this.byId.set(j.id, j); this.dedupe.index(j); }
    this.state.settings.scope ||= 'computing';
    if (this.state.skillsRead !== 1) { // R-4.1-01 to R-4.1-07: skills read by section, each with where it was found and how sure
      for (const j of this.state.jobs) { j.skills = readSkills(j); j.requirements = requirementLines(j.description || ''); }
      this.state.skillsRead = 1; this.dirty = true;
    }
    if (this.state.payRules !== 1) { // R-4.1-16: pay read again from the pay part; a pay a source sent stays as it was
      let n = 0;
      for (const j of this.state.jobs) {
        const text = j.description || ''; const old = cleanSalary(extractSalary(text), j.type);
        if (j.salary && j.salary !== old) continue; // the source's own figure, not one read from the text
        const now = cleanSalary(extractPay(text, { company: j.company, intern: j.type === 'Internship' })?.s || '', j.type);
        if (now !== (j.salary || '')) { j.salary = now; n++; }
      }
      if (n) console.log(`store: the pay of ${n} roles was read again, from the pay part of the posting only`);
      this.state.payRules = 1; this.dirty = true;
    }
    if (this.state.languagesRead !== 1) { // R-4.1-25: what is stored of postings in the other languages, read again with their words
      let n = 0, paid = 0;
      // The JavaScript engine makes only so many search patterns fast, the first ones used. Most postings are English, so some
      // of those are read first: otherwise all English ones are read nearly twice as slowly until the next start.
      const some = Math.ceil(this.state.jobs.length / 1200); for (let i = 0; i < this.state.jobs.length; i += some) { const j = { ...this.state.jobs[i] }; if (j.description?.length > 1500 && !readingLanguage(j.description)) { deepAttributes(j); readPosting(j); } }
      for (const j of this.state.jobs) {
        const text = j.description || '', lang = readingLanguage(text);
        // "CA$107,000 – CA$165,000" in the text was kept as "$107,000"
        if (j.salary?.[0] === '$' && /[A-Z]/.test(text[text.indexOf(j.salary) - 1] || '')) { const now = cleanSalary(extractPay(text, { company: j.company, intern: j.type === 'Internship' })?.s || '', j.type); if (now !== j.salary) { j.salary = now; paid++; } }
        if (!lang && !titleSigns(j.title)) continue;
        const was = JSON.stringify([j.type, j.level, j.salary, j.skills?.length]);
        if (j.type === 'Full-time' || !j.type) j.type = inferType(j.title); // by the title's own words
        if (lang) {
          j.skills = readSkills(j); j.requirements = requirementLines(text);
          if (!j.salary) j.salary = cleanSalary(extractPay(text, { company: j.company, intern: j.type === 'Internship' })?.s || '', j.type); // (a pay that is there may be the source's own)
          j.yearsMin = deepAttributes(j).yearsMin; // the level goes by it
        }
        relevel(j); if (JSON.stringify([j.type, j.level, j.salary, j.skills?.length]) !== was) n++;
      }
      if (n) console.log(`store: ${n} roles posted in other languages were read again (sort of job, level, skills, pay)`);
      if (paid) console.log(`store: the pay of ${paid} roles was read again, with the country's letters before the dollar sign`);
      this.state.languagesRead = 1; this.dirty = true;
    }
    if (this.db) this.readings = this.db.beside = await openReadings(this.dir); // what each posting said when it was last read; closed with the database
    this.relabel({ why: 'load' });
    this.readings?.settled(new Set(this.byId.keys()));
    if (this.state.levelRules !== 2) { // R-4.1-10: "Not stated" instead of a guessed "Mid"; "lead" alone is Senior
      let n = 0; for (const j of this.state.jobs) { const was = j.level; relevel(j); if (j.level !== was) n++; }
      if (n) console.log(`store: the level of ${n} roles was read again (a level nothing states is now "not stated", not "Mid")`);
      this.state.levelRules = 2; this.dirty = true;
    }
    if (this.state.settings.scope === 'computing' && this.state.scoped !== 1) { const r = this.applyScope(); if (r) console.log(`store: kept computer-science roles only; ${r} roles in other fields set aside`); }
  }
  /**
   * Label every stored role again (kind, computing yes / no / unsure, and the other facts read from its posting), and
   * when the rules or the vocabulary changed since the last time, apply the scope again: roles that are no longer
   * computing work leave the lists (roles in anyone's pipeline stay), and links set aside earlier whose titles now pass
   * the title rules are released, so the next scan reads them again (R-4.2-12). Says what changed in one log line.
   * Returns { changed, left, back, stays }.
   */
  relabel({ why = 'load', log = console.log } = {}) {
    const st = this.state;
    // the company's other roles, as the title rules read them (R-4.2-10): stored roles and the titles set aside
    setCompanyLean([...st.jobs, ...[...this.offScope.entries()].filter(([, x]) => x?.t).map(([, x]) => ({ title: x.t, company: x.c }))]);
    let changed = 0, across = 0;
    if (why !== 'load') this.readings?.renew();
    for (const j of st.jobs) {
      const was = `${j.specialty}|${j.cs}`; const wasCs = j.cs;
      if (this.readings) this.readings.read(j); else Object.assign(j, deepAttributes(j)); // read again only where something it was read from changed
      if (`${j.specialty}|${j.cs}` !== was && j.specialty !== undefined) changed++;
      if ((wasCs === true) !== (j.cs === true) && wasCs !== undefined) across++;
    }
    const rules = `${CS_RULES}|${this.vocabKey}`;
    const out = { changed, left: 0, back: 0, stays: 0 };
    if (st.labelRules !== rules) {
      if (st.settings.scope === 'computing') {
        out.stays = st.jobs.filter(j => j.cs === false && this.tracked(j.id)).length;
        out.left = this.applyScope();
        // a set-aside link whose title the rules no longer rule out comes back: forgotten, so the next scan reads it
        for (const [u, x] of [...this.offScope.entries()]) if (x?.t && classify({ title: x.t, company: x.c }).cs !== false) { this.offScope.delete(u); this.gone.delete(u); out.back++; }
      }
      const vocabNew = st.labelRules && st.labelRules.split('|')[0] === String(CS_RULES);
      if (st.jobs.length || out.back || out.left) log(`store: roles labelled again (${vocabNew ? 'vocabulary updated' : `rules version ${CS_RULES}`}): ${changed} changed kind or computing answer; ${out.left} no longer computing work left the lists${out.stays ? ` (${out.stays} in a pipeline stay)` : ''}; ${out.back} set-aside ${out.back === 1 ? 'link comes' : 'links come'} back`);
      if (st.jobs.length && across > st.jobs.length * 0.02) log(`store: this moved ${across} of ${st.jobs.length} stored roles (${(100 * across / st.jobs.length).toFixed(1)}%) across the computing line`);
      st.labelRules = rules; st.csRules = CS_RULES; this.dirty = true;
    } else if (changed && why !== 'load') log(`store: roles labelled again: ${changed} changed kind or computing answer`);
    return out;
  }
  /**
   * The field "Software & IT" is "Computing" and "Robotics" is "Robotics & Autonomy" (RULES.md D5): saved views, the
   * fit profiles' fields and kinds, and their last builds, in every profile, are renamed together, once, so no stored
   * value is ever invalid.
   */
  migrateKinds() {
    const st = this.state; if (st.kindsRenamed === 1) return;
    let n = 0;
    const views = list => (Array.isArray(list) ? list : []).forEach(v => { if (!v?.filters) return; const r = renameFilters(v.filters); if (JSON.stringify(r) !== JSON.stringify(v.filters)) { v.filters = r; n++; } });
    const fit = fp => { if (!fp || typeof fp !== 'object') return; for (const o of [fp, fp.auto].filter(Boolean)) for (const k of ['fields', 'roleKinds', 'avoidKinds']) if (Array.isArray(o[k])) { const r = [...new Set(o[k].map(renamed))]; if (r.join() !== o[k].join()) { o[k] = r; n++; } } };
    views(st.filterSets);
    for (const p of st.profiles || []) { views(p.filterSets); fit(p.fit); }
    if (n) console.log(`store: ${n} saved views and fit profiles now say "Computing" for "Software & IT" and "Robotics & Autonomy" for "Robotics"`);
    st.kindsRenamed = 1; this.dirty = true;
  }
  /**
   * Companies stored under a careers board's name ("Smartsheet Job Ads") get their own name ("Smartsheet"), on every
   * load: roles, boards, and the records kept per company (companies, history, reputation), which are moved to the
   * cleaned key, or joined with a record already kept there, so the company is never there twice.
   */
  cleanCompanyNames() {
    const st = this.state; let n = 0;
    for (const j of st.jobs) { const c = cleanCompany(j.company); if (c !== j.company) { j.company = c; n++; } }
    for (const b of Object.values(st.boards || {})) { const c = cleanCompany(b.company); if (c !== b.company) b.company = c; }
    const rekey = (obj, join) => {
      if (!obj || typeof obj !== 'object') return;
      for (const k of Object.keys(obj)) {
        const v = obj[k]; if (v && typeof v === 'object' && v.name) { const c = cleanCompany(v.name); if (c !== v.name) v.name = c; }
        if (cleanCompany(k) === k) continue;
        const nk = normCompany(k); if (!nk || nk === k) continue;
        if (Object.hasOwn(obj, nk)) join(obj[nk], v); else { obj[nk] = v; if (v && typeof v === 'object' && 'key' in v) v.key = nk; }
        delete obj[k]; n++;
      }
    };
    const byUrl = (a = [], b = []) => [...a, ...b.filter(x => !a.some(y => y.url === x.url))];
    rekey(st.companies, (to, from) => { for (const [f, v] of Object.entries(from || {})) { if (f === 'funding') to.funding = byUrl(to.funding, v); else if (to[f] === undefined || to[f] === null || to[f] === '' || (Array.isArray(to[f]) && !to[f].length)) to[f] = v; } });
    rekey(st.history, (to, from) => { to.funding = [...(to.funding || []), ...(from?.funding || [])].sort((a, b) => String(a.at).localeCompare(String(b.at))); to.roles = [...(to.roles || []), ...(from?.roles || [])]; if (from?.boardAt && (!to.boardAt || from.boardAt < to.boardAt)) to.boardAt = from.boardAt; });
    rekey(st.reputation, (to, from) => { if (from?.result && (!to.result || String(from.result.at) > String(to.result.at))) to.result = from.result; if (from?.request && !to.request) to.request = from.request; });
    if (n) { this.dirty = true; console.log(`store: ${n} company names read from careers boards now use the company's own name`); }
    this.rekeyCompanies();
    return n;
  }
  /**
   * The proof that joins a name ending in a descriptor word to the name without it (R-4.3-04 step 2): both are seen on
   * the same careers board, or have the same website domain on file. Found from the stored roles, boards and company
   * records on every load and handed to the one company key (public/filters.mjs). Returns { variantKey: baseKey }.
   */
  learnCompanyAliases() {
    const st = this.state; const info = new Map();
    const at = name => { const w = companyWords(name); const k = w.join(''); if (!k) return null; if (!info.has(k)) info.set(k, { w, boards: new Set(), domains: new Set() }); return info.get(k); };
    const host = u => { try { return new URL(/^https?:/i.test(u) ? u : `https://${u}`).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
    const board = u => { const b = u && detectInText(u); return b ? `${b.provider}:${String(b.board).toLowerCase()}` : ''; };
    for (const j of st.jobs) {
      const r = at(j.company); if (!r) continue;
      for (const u of new Set([j.url, j.applyUrl, ...(j.sources || []).map(s => s.url)].filter(Boolean))) { const b = board(u); if (b) r.boards.add(b); }
      if (j.companyUrl) { const h = host(j.companyUrl); if (h) r.domains.add(h); }
    }
    for (const b of Object.values(st.boards || {})) { const r = b?.company && at(b.company); if (r && b.provider && b.board) r.boards.add(`${b.provider}:${String(b.board).toLowerCase()}`); }
    for (const c of Object.values(st.companies || {})) { const r = c?.name && at(c.name); if (!r) continue; const h = c.domain || (c.website && host(c.website)); if (h) r.domains.add(String(h).replace(/^www\./, '').toLowerCase()); }
    const alias = {};
    for (const [k, r] of info) {
      if (r.w.length < 2 || !DESCRIPTORS.has(r.w[r.w.length - 1])) continue;
      const base = r.w.slice(0, -1).join(''); const b = info.get(base); if (!b || base.length < 2) continue;
      if ([...r.boards].some(x => b.boards.has(x)) || [...r.domains].some(x => b.domains.has(x))) alias[k] = base;
    }
    for (const k of Object.keys(alias)) { let to = alias[k], n = 0; while (alias[to] && n++ < 5) to = alias[to]; alias[k] = to; }
    setCompanyAliases(alias); return alias;
  }
  /**
   * Records kept per company (companies, history, reputation) moved to the one company key (R-4.3-04), from each record's
   * own name (or, for a record with none, a stored role's name under the old key). Two records that now share a key are
   * joined, never dropped. Says what changed in one log line. Returns { moved, joined }.
   */
  rekeyCompanies({ log = console.log } = {}) {
    const st = this.state; this.learnCompanyAliases();
    const nameByOld = new Map(); for (const j of st.jobs) { const o = oldNormCompany(j.company); if (!nameByOld.has(o)) nameByOld.set(o, j.company); }
    let moved = 0, joined = 0; const seen = [];
    const rekey = (obj, join) => {
      if (!obj || typeof obj !== 'object') return;
      for (const k of Object.keys(obj)) {
        const v = obj[k]; const name = (v && typeof v === 'object' && typeof v.name === 'string' && v.name) || nameByOld.get(k) || k;
        const nk = normCompany(name); if (!nk || nk === k) continue;
        if (Object.hasOwn(obj, nk) && obj[nk] !== v) { join(obj[nk], v); joined++; } else { obj[nk] = v; if (v && typeof v === 'object' && 'key' in v) v.key = nk; moved++; }
        if (seen.length < 8) seen.push(`${k} -> ${nk}`);
        delete obj[k];
      }
    };
    const byUrl = (a = [], b = []) => [...a, ...b.filter(x => !a.some(y => y.url === x.url))];
    rekey(st.companies, (to, from) => { for (const [f, v] of Object.entries(from || {})) { if (f === 'funding') to.funding = byUrl(to.funding, v); else if (to[f] === undefined || to[f] === null || to[f] === '' || (Array.isArray(to[f]) && !to[f].length)) to[f] = v; } });
    rekey(st.history, (to, from) => { to.funding = [...(to.funding || []), ...(from?.funding || [])].sort((a, b) => String(a.at).localeCompare(String(b.at))); to.roles = [...(to.roles || []), ...(from?.roles || [])]; if (from?.boardAt && (!to.boardAt || from.boardAt < to.boardAt)) to.boardAt = from.boardAt; });
    rekey(st.reputation, (to, from) => { if (from?.result && (!to.result || String(from.result.at) > String(to.result.at))) to.result = from.result; if (from?.request && !to.request) to.request = from.request; });
    if (moved || joined) { this.dirty = true; log(`store: company records moved to the one company key (R-4.3-04): ${moved} moved, ${joined} joined with a record already there${seen.length ? `; for example ${seen.join(', ')}` : ''}`); }
    return { moved, joined };
  }
  /** Lookout keeps computer-science roles (and their applications) unless every field is chosen. */
  inScope(p) { return this.state.settings.scope === 'all' || !offField(p); }
  /** Remember a link of a role outside the fields kept, so later polls skip it without reading it again. */
  leaveOut(u, j) { this.offScope.add(canonicalUrl(u), j.title, j.company, j.cs === null ? j.sources?.[0]?.source || j.source : ''); }
  /** A stored role that turns out to be another field's leaves the lists, unless it is in a pipeline or wanted. Did it? */
  leavesField(job, more = '') {
    if (this.inScope(job) || this.tracked(job.id) || this.wanted(job)) return false;
    const urls = [...(job.urls || [job.url]), more].filter(Boolean); this.removeJobs([job.id]);
    for (const u of urls) { this.gone.delete(canonicalUrl(u)); this.leaveOut(u, job); } // set aside, not pruned
    return true;
  }
  /** Drop stored roles outside the fields kept. Roles in anyone's pipeline stay. Returns how many went. */
  applyScope() {
    this.state.scoped = this.state.settings.scope === 'computing' ? 1 : 0; this.dirty = true;
    if (this.state.settings.scope !== 'computing') { this.offScope.clear(); return 0; }
    const drop = this.state.jobs.filter(j => offField(j) && !this.tracked(j.id) && !this.wanted(j));
    for (const j of drop) for (const u of j.urls || [j.url]) if (u) this.leaveOut(u, j);
    this.removeJobs(drop.map(j => j.id));
    for (const j of drop) for (const u of j.urls || [j.url]) if (u) this.gone.delete(canonicalUrl(u)); // set aside, not pruned: choosing every field brings them back
    return drop.length;
  }
  // One write at a time: two overlapping saves would fight over the same temp file.
  save() { return (this.saving = (this.saving || Promise.resolve()).catch(() => { }).then(() => this.writeNow())); }
  async writeNow() {
    if (!this.dirty) return; this.dirty = false;
    if (this.db) {
      try { await this.db.save({ ...this.state, closedRoles: [...this.closed.values()] }, { gone: this.gone, offScope: this.offScope }, (id, gone) => this.readings?.changed(id, gone)); } catch (e) { this.dirty = true; throw e; }
      if (this.migrating) { this.migrating = false; try { await fs.rename(this.file, this.file + '.migrated'); console.log('store: moved db.json into lookout.db (the old file is kept as db.json.migrated)'); } catch { } }
      return;
    }
    const tmp = this.file + '.tmp';
    this.state.gone = [...this.gone].slice(-80000); this.state.closedRoles = [...this.closed.values()];
    const body = JSON.stringify(this.state); delete this.state.gone; delete this.state.closedRoles;
    try {
      await fs.writeFile(tmp, body);
      // Windows refuses the swap while anything (antivirus, a backup tool, an indexer) has db.json open; wait and retry.
      for (let i = 0; ; i++) { try { await fs.rename(tmp, this.file); break; } catch (e) { if (i >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e; await new Promise(r => setTimeout(r, 200 * (i + 1))); } }
    } catch (e) { this.dirty = true; throw e; } // keep the changes for the next save instead of dropping them
  }
  touch() { this.dirty = true; }
  /** A consistent copy of everything in one file, for backing up or moving to another computer. */
  async backup(file) { if (this.db) { await this.save(); return (this.saving = this.saving.catch(() => { }).then(() => this.db.backupTo(file))); } // (in turn with the saves: a copy cannot be made in the middle of one)
    this.touch(); await this.save(); await fs.copyFile(this.file, file); return file; }
  /** Bring the kept readings (src/readings.mjs) up to the roles as they are saved, for at most `ms`. Is there more to do? */
  keepReadings(ms) { try { return this.readings?.step(this.byId, ms) || false; } catch (e) { console.log('readings: not kept', e.message); this.readings.close(); this.readings = null; return false; } }
  async close() { this.touch(); await this.save(); this.keepReadings(500); this.db?.close(); }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(type, data) { for (const fn of this.listeners) try { fn(type, data); } catch { } }

  company(name) { const k = normCompany(name); return Object.hasOwn(this.state.companies, k) ? this.state.companies[k] : undefined; } // a company called "Constructor" must not find a built-in
  upsertCompany(name, patch) {
    const key = normCompany(name); if (!key) return null;
    const c = (Object.hasOwn(this.state.companies, key) ? this.state.companies[key] : null) || { name: cleanCompany(name), key, funding: [], founders: [], contacts: null };
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined || v === null || v === '') continue;
      if (k === 'funding') { for (const f of v) if (!c.funding.some(x => x.url === f.url)) c.funding.push(f); }
      else if (k === 'founders') { if (v.length) c.founders = v; }
      else c[k] = v;
    }
    if (!c.domain && c.website) c.domain = domainOf(c.website);
    this.state.companies[key] = c; this.touch(); return c;
  }

  /** Would a role be left out by its title alone, with the fields kept now? */
  skipsTitle(title) { return this.state.settings.scope === 'computing' && titleRulesOut(title) && !this.wantedTitle(title); }

  /**
   * Ingest one normalized posting. Returns { job, isNew } — isNew=false when it merged into
   * an existing record from another (or the same) source.
   */
  ingest(raw, { keep = false } = {}) { // keep: you chose this role yourself, so age and earlier removal do not apply
    if (raw?.company) { const c = cleanCompany(raw.company); if (c !== raw.company) raw = { ...raw, company: c }; } // a careers board's name: the company's own
    // Fast path: same source re-reporting a job we already have (most of every poll).
    const quick = raw.url && this.dedupe.byUrl.get(canonicalUrl(raw.url)), employer = EMPLOYER_SOURCES.has(raw.source);
    if (quick) { const j = this.byId.get(quick); if (j && j.sources.some(s => s.source === raw.source)) {
      if (employer) this.sawListed(j);
      if (isCareers(raw.source)) this.placesSeen(j, raw);
      if (raw.otherWork && j.cs === null) { // stored before its category was read
        if (!j.otherWork) { j.otherWork = raw.otherWork; this.touch(); }
        if (!keep && this.leavesField(j, raw.url)) return { job: null, isNew: false, offScope: true, removedId: j.id };
      }
      const hint = raw.levelHint || raw.level; // sources that state seniority: pick it up for roles stored before we read it
      if (hint && !j.levelHint) { j.levelHint = Array.isArray(hint) ? hint.join(' ') : String(hint); relevel(j); this.touch(); }
      return { job: j, isNew: false };
    } }
    // The employer's own board shows a link it had taken down: it was only hidden for a while (an edit, a pause).
    if (employer && raw.url) { const id = this.closedByUrl.get(canonicalUrl(raw.url)); if (id) { this.unclose(id); this.gone.delete(canonicalUrl(raw.url)); } }
    // Too old to matter, or already pruned once (prevents re-adding the same postings every poll).
    // An internship is let in at any age when its employer's own list shows it now, also one dropped for its age before.
    const old = !!raw.postedAt && Date.now() - Date.parse(raw.postedAt) > MAX_AGE_DAYS * 864e5;
    const stays = old && employer && !!raw.url && (raw.type === 'Internship' || inferType(raw.title, raw.typeHint, raw.description) === 'Internship');
    if (!keep && old && !stays) return { job: null, isNew: false };
    if (!keep && raw.url && this.gone.has(canonicalUrl(raw.url))) { if (!stays || !this.earlyRoom(raw.postedAt)) return { job: null, isNew: false }; this.gone.delete(canonicalUrl(raw.url)); }
    if (!keep && raw.url && this.offScope.has(canonicalUrl(raw.url))) return { job: null, isNew: false, offScope: true };
    // Plainly another profession by its title ("Sales Representative", "Staff Nurse"): skipped without reading the
    // posting, which is most of the work of taking in a new board. Same answer the full check would give.
    if (!keep && raw.url && this.skipsTitle(raw.title) && !this.dedupe.byUrl.has(canonicalUrl(raw.url))) { this.offScope.add(canonicalUrl(raw.url), raw.title, raw.company); return { job: null, isNew: false, offScope: true }; }
    const p = enrich(raw);
    p.precision = honestPrecision(p.postedAt, p.precision || 'unknown');
    // A role its employer took down: another site's copy of it stays out, and the employer posting it again is noted.
    const tomb = !keep && this.closedMatch(p);
    if (tomb && !employer) return { job: null, isNew: false, closed: true };
    if (tomb && !old) p.repostOf = tomb.closedAt; // (one that went up months ago is not that role posted again)
    // Another sighting of a role already kept joins it, whatever this copy says on its own (a list's copy often
    // has only a title, which can be too little to tell its field).
    const existingId = this.dedupe.match(p, id => this.byId.get(id));
    if (existingId) {
      const job = this.byId.get(existingId);
      const before = job.sources.length;
      this.dedupe.unindex(job); mergeInto(job, p); Object.assign(job, deepAttributes(job)); this.dedupe.index(job);
      if (isCareers(p.source)) this.placesSeen(job, p);
      if (employer) this.sawListed(job);
      if (job.sources.length !== before) this.touch();
      // A list's title-only copy looked like computing work; the full posting says otherwise: set it aside now.
      if (p.otherWork) job.otherWork = p.otherWork;
      if (!keep && this.leavesField(job, p.url)) return { job: null, isNew: false, offScope: true, removedId: job.id };
      return { job, isNew: false };
    }
    // Outside the fields kept (another profession): remembered so later polls skip it without reading it again.
    if (!keep && !this.inScope(p) && !this.wanted(p)) { if (raw.url) { this.leaveOut(raw.url, p); if (this.offScope.size > 150000) this.offScope.trim(100000); } return { job: null, isNew: false, offScope: true }; }
    const now = new Date().toISOString();
    const job = {
      id: hash(`${p.source}|${p.url}|${p.title}|${p.company}`),
      title: p.title, company: p.company, companyUrl: p.companyUrl || '', companyMeta: p.companyMeta || null,
      url: p.url, applyUrl: p.applyUrl || '', urls: [p.url, p.applyUrl].filter(Boolean),
      location: p.location, country: p.country, remote: p.remote, ...(p.remoteBy ? { remoteBy: p.remoteBy } : {}),
      type: p.type, level: p.level, levelHint: p.levelHint || '', specialty: p.specialty, field: p.field, cs: p.cs, csWhy: p.csWhy, ...(p.otherWork ? { otherWork: p.otherWork } : {}), yearsMin: p.yearsMin, yearsMax: p.yearsMax, visa: p.visa, workMode: p.workMode, degrees: p.degrees, pay: p.pay, terms: p.terms,
      skills: p.skills, requirements: p.requirements, salary: p.salary, emails: p.emails,
      description: (p.description || '').slice(0, 12000),
      postedAt: p.postedAt || null, precision: p.postedAt ? p.precision : 'unknown', backfill: !!p.backfill, ...(p.repostOf ? { repostOf: p.repostOf } : {}),
      firstSeen: now, lastSeen: now,
      sources: [{ source: p.source, url: p.url, postedAt: p.postedAt, precision: p.precision, seenAt: now }],
    };
    this.state.jobs.unshift(job); this.byId.set(job.id, job); this.dedupe.index(job); if (employer) this.sawListed(job); if (this.early && isEarly(job)) this.early.room--; this.touch();
    return { job, isNew: true };
  }

  /** Would an old internship that was cut before still be kept now? There is room, or it is newer than the oldest early-career
   * role kept (prune notes both). Without this, one cut to make room would come in as new at every read of its board. */
  earlyRoom(postedAt) { return !this.early || this.early.room > 0 || Date.parse(postedAt) > this.early.oldest; }

  /** The employer's own list shows this role today. Kept for internships only: they may then stay past MAX_AGE_DAYS (prune). */
  sawListed(job) { if (job?.type !== 'Internship') return; const d = today(); if (job.listedAt !== d) { job.listedAt = d; this.touch(); } }
  /** The same for links a list showed (a board that answered "nothing new", or whose rows were read by their titles alone). */
  sawLinks(links = []) { for (const u of links) { const id = this.dedupe.byUrl.get(u) || this.dedupe.byUrl.get(canonicalUrl(u)); if (id) this.sawListed(this.byId.get(id)); } }
  /**
   * A board read a page at a time was read to its end, from `since` on: an internship past MAX_AGE_DAYS that this whole read
   * and the one a day before did not show is no longer listed, so its age counts again. `prefix`: how the board's links start.
   */
  notListed(prefix, since) {
    const p = canonicalUrl(prefix), before = new Date(since - 864e5).toISOString().slice(0, 10), old = Date.now() - MAX_AGE_DAYS * 864e5;
    for (const j of this.state.jobs) if (j.listedAt && j.listedAt < before && Date.parse(j.postedAt || j.firstSeen) < old && (j.urls || [j.url]).some(u => u && canonicalUrl(u).startsWith(p))) { delete j.listedAt; this.touch(); }
  }

  /**
   * An employer's careers site showed a stored role again: a place it had not named yet, or its word that a place is a
   * remote one, is taken in. A role first found elsewhere keeps the places it had, unless the site says it is remote.
   */
  placesSeen(job, { source, location = '', remote } = {}) {
    const first = job.sources[0]?.source === source || !job.location, far = remote === true && !job.remote; if (!first && !far) return;
    const at = first ? joinPlaces(job.location, location) : location || job.location; if (at === job.location && !far) return;
    this.dedupe.unindex(job); Object.assign(job, { location: at, country: inferCountry(at) }, remote === true ? { remote: true, remoteBy: 'source' } : {});
    Object.assign(job, deepAttributes(job)); this.dedupe.index(job); this.touch();
  }

  /**
   * The posting's own text arrived for a role Lookout held only a title or a list row for (src/fulltext.mjs, R-4.1-02).
   * The text replaces the stub (the stub's lines, such as a list's "Terms:" or "Sponsorship:", are kept after it), and
   * the role is read again by the same readers as any new posting: skills, requirements, years, level, kind, pay, and
   * the place when the role had none. Like a new sighting (ingest), a role the full posting shows is not computing work
   * leaves the lists unless it is in someone's pipeline. Returns { job, removed }.
   */
  rereadText(job, { text = '', location = '', remote } = {}) {
    if (!job || !this.byId.has(job.id)) return { job: null, removed: false };
    // (a list's own "Category:" label is dropped: with the posting's words there, the list's guess at its field is not evidence)
    const stub = String(job.description || '').split('\n').filter(l => !/^\s*category:/i.test(l)).join('\n').trim(); const body = String(text).trim();
    job.description = (stub && !body.includes(stub) ? `${body}\n\n${stub}` : body).slice(0, 12000);
    if (!String(job.location || '').trim() && location) { job.location = String(location).slice(0, 300); job.country = inferCountry(job.location); }
    const own = job.sources.find(s => isCareers(s.source)); if (own) this.placesSeen(job, { source: own.source, location, remote });
    if (remote === true && !job.remote) { job.remote = true; job.remoteBy = 'source'; } // the employer's own page says so
    job.skills = readSkills(job); job.requirements = requirementLines(job.description);
    job.salary = cleanSalary(job.salary || extractPay(job.description, { company: job.company, intern: job.type === 'Internship' })?.s || '', job.type);
    job.emails = [...new Set([...(job.emails || []), ...extractEmails(job.description)])];
    if (job.type !== 'Internship' && job.type !== 'Apprenticeship') { const t = inferType(job.title, job.levelHint, job.description); if (t === 'Internship' || t === 'Apprenticeship') job.type = t; }
    this.dedupe.unindex(job); Object.assign(job, deepAttributes(job)); relevel(job); this.dedupe.index(job);
    this.touch();
    if (this.leavesField(job)) return { job: null, removed: true };
    return { job, removed: false };
  }
  /** Fold a re-poster's copy into the root record and drop the copy. Its links stay known, so it is not re-added. */
  fold(root, copy, { repost = true } = {}) {
    this.dedupe.unindex(root); this.dedupe.unindex(copy);
    root.urls = [...new Set([...(root.urls || [root.url]), ...(copy.urls || [copy.url])].filter(Boolean))];
    if (repost) { root.reposts ||= []; if (!root.reposts.some(r => r.company === copy.company)) root.reposts.push({ company: copy.company, source: copy.sources[0]?.source || '', url: copy.url }); }
    for (const s of copy.sources) if (!root.sources.some(x => x.source === s.source)) root.sources.push(s);
    if (copy.listedAt > (root.listedAt || '')) root.listedAt = copy.listedAt;
    const t = this.state.tracking; if (t[copy.id] && !t[root.id]) t[root.id] = t[copy.id]; delete t[copy.id];
    this.state.jobs = this.state.jobs.filter(j => j !== copy); this.byId.delete(copy.id);
    this.dedupe.index(root); this.touch();
    return root;
  }
  /** Is this role in anyone's pipeline (or hidden by anyone)? Those are never removed. */
  tracked(id) { return !!(this.state.tracking[id] || (this.state.profiles || []).some(p => p.tracking?.[id])); }
  /** The same for many roles at once: the ids of all of them. */
  trackedIds() { const out = new Set(); for (const t of [this.state.tracking, ...(this.state.profiles || []).map(p => p.tracking)]) for (const id of Object.keys(t || {})) if (t[id]) out.add(id); return out; }

  indexClosed(t) {
    if (!t?.id || Date.now() - Date.parse(t.closedAt) > CLOSED_KEEP_DAYS * 864e5) return;
    this.closed.set(t.id, t);
    for (const u of t.urls || []) this.closedByUrl.set(canonicalUrl(u), t.id);
    const fp = fingerprint(t); const l = this.closedByFp.get(fp) || []; if (!l.includes(t.id)) l.push(t.id); this.closedByFp.set(fp, l);
  }
  unclose(id) {
    const t = this.closed.get(id); if (!t) return; this.closed.delete(id);
    for (const u of t.urls || []) if (this.closedByUrl.get(canonicalUrl(u)) === id) this.closedByUrl.delete(canonicalUrl(u));
    const fp = fingerprint(t); const l = (this.closedByFp.get(fp) || []).filter(x => x !== id); l.length ? this.closedByFp.set(fp, l) : this.closedByFp.delete(fp);
    this.touch();
  }
  /** The remembered closed role this posting is a copy of, if any (same link, or same company, title and place). */
  closedMatch(p) {
    if (!this.closed.size) return null;
    for (const u of [p.url, p.applyUrl]) { const id = u && this.closedByUrl.get(canonicalUrl(u)); if (id) return this.closed.get(id); }
    // the role key plus place (R-4.3-09): company key, title key, cohort, places that do not conflict
    for (const id of this.closedByFp.get(fingerprint(p)) || []) { const t = this.closed.get(id); if (t && sameRole({ ...t, level: '' }, { ...p, level: '' })) return t; }
    return null;
  }
  /**
   * The employer took this role down. Roles in someone's pipeline stay, marked closed; everything else goes,
   * and is remembered for a while so other sites' copies of it are not added back.
   * Returns 'removed', 'marked' or null.
   */
  closeJob(job, by = 'employer') {
    if (!job || job.closedAt) return null;
    const closedAt = new Date().toISOString();
    this.indexClosed({ id: job.id, title: job.title, company: job.company, location: job.location, country: job.country, terms: job.terms, urls: [...new Set([...(job.urls || []), job.url, job.applyUrl].filter(Boolean))], closedAt, by });
    if (this.tracked(job.id)) { job.closedAt = closedAt; job.closedBy = by; this.touch(); return 'marked'; }
    this.removeJobs([job.id]); return 'removed';
  }
  /** A role marked closed is listed by its employer again. */
  reopen(job) { if (!job?.closedAt) return false; delete job.closedAt; delete job.closedBy; this.unclose(job.id); this.touch(); return true; }
  removeJobs(ids) {
    const drop = new Set(ids); if (!drop.size) return;
    for (const id of drop) { const j = this.byId.get(id); if (!j) continue; this.byId.delete(id); this.dedupe.unindex(j); for (const u of j.urls || [j.url]) if (u) this.gone.add(canonicalUrl(u)); }
    this.state.jobs = this.state.jobs.filter(j => !drop.has(j.id)); this.touch();
  }
  prune() {
    for (const [id, t] of this.closed) if (Date.now() - Date.parse(t.closedAt) > CLOSED_KEEP_DAYS * 864e5) this.unclose(id);
    const cutoff = Date.now() - MAX_AGE_DAYS * 86400000;
    const mine = this.trackedIds(), tracked = id => mine.has(id); // saved roles of every profile, open or not
    const lists = this.state.jobs.reduce((d, j) => (j.listedAt > d ? j.listedAt : d), ''), lately = lists && new Date(Date.parse(lists) - LISTED_DAYS * 864e5).toISOString().slice(0, 10);
    // (a time written the usual way is compared as text, which gives the same answer without working it out)
    const since = new Date(cutoff).toISOString(), notOld = t => (USUAL_TIME.test(t) ? t >= since : Date.parse(t) >= cutoff);
    const inTime = j => notOld(j.postedAt || j.firstSeen) || (j.type === 'Internship' && !!j.listedAt && j.listedAt >= lately);
    // Outside the fields kept: a role that only looked like computing work until its full posting arrived.
    const keep = j => tracked(j.id) || (inTime(j) && this.inScope(j));
    let jobs = this.state.jobs.filter(keep);
    jobs.sort((a, b) => (b.postedAt || b.firstSeen).localeCompare(a.postedAt || a.firstSeen));
    // Early-career roles don't compete with the flood of senior postings for space.
    this.early = null; // how many more fit, and when the oldest one kept was posted (earlyRoom)
    if (jobs.length > MAX_JOBS) {
      let rest = 0, early = 0, last = null; jobs = jobs.filter(j => { if (tracked(j.id)) return true; if (!isEarly(j)) return rest++ < MAX_JOBS; if (early >= MAX_EARLY) return false; early++; last = j; return true; });
      if (last) this.early = { room: MAX_EARLY - early, oldest: Date.parse(last.postedAt || last.firstSeen) };
    }
    if (jobs.length !== this.state.jobs.length) {
      const ids = new Set(jobs.map(j => j.id));
      // Set-aside roles from other fields are only skipped (choosing every field brings them back); the rest are pruned.
      for (const j of this.state.jobs) if (!ids.has(j.id)) { this.byId.delete(j.id); this.dedupe.unindex(j); for (const u of j.urls || [j.url]) if (u) { if (!this.inScope(j)) this.leaveOut(u, j); else this.gone.add(canonicalUrl(u)); } }
      if (this.gone.size > 100000) this.gone.trim(80000);
      this.state.jobs = jobs; this.touch();
    }
    this.state.funding = this.state.funding.slice(0, 1500);
    // Recent alerts: 30 days, every row (R-4.8-10; was the last 300)
    this.state.alerts = this.state.alerts.filter(a => Date.now() - Date.parse(a.at) <= 30 * 864e5);
  }
}
