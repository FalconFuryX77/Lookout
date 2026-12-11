// Alert pacing (RULES.md R-4.8-03, R-4.8-04, R-4.8-07, R-4.8-10): keep the phone worth leaving unmuted without losing
// anything. Per channel (a profile's own ntfy topic, or a view's own channel):
//   - new roles are gathered for two minutes, and roles of one unit (company key, title key, cohort) become one push
//     that lists their places;
//   - at most one buzz an hour; the first of the day goes at once; units that arrive inside the hour wait and go
//     together when it is over (one unit alone, two or more as one digest);
//   - at most a set number of buzzes a day (3 unless the person changes it; 0 means no limit), counted from local
//     midnight; units over it wait for a roundup at 19:00 (or, after 19:00, at midnight);
//   - quiet hours (the profile's own channel only, off unless the person sets them, D22) hold units and send one
//     roundup when they end; they never drop anything;
//   - a push at Min or Low makes no sound: it is never counted or held, only grouped;
//   - a roundup is not counted, is never empty, and leaves out only a unit that turned 24 hours old or was taken down,
//     which Recent alerts says;
//   - a unit whose places were all alerted on this channel in the last 30 days is not sent again.
// The queue and the log live in the saved state (S.alertQueue, S.alerts), so a restart loses nothing.
import { routeAlerts, sendUnits, inQuietHours, quietEnd, resolveChannel, LOUD_LEVELS } from './notify.mjs';

export const GATHER_MS = 2 * 60e3;
export const GAP_MS = 60 * 60e3;
export const ROUNDUP_HOUR = 19;
export const DEFAULT_DAILY = 3;
export const LOG_DAYS = 30;
export const REPEAT_DAYS = 30;
export const FRESH_MS = 24 * 36e5;
const DAY = 864e5;
const dayOf = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
/** A push that makes a sound: Default, High or Max. Min and Low are silent (R-4.8-07). */
export const buzzes = u => (u.prio || LOUD_LEVELS.default) >= LOUD_LEVELS.default;
/** The daily number as stored: a whole number from 0 (no limit) to 50; anything else is the default. */
export const dailyLimit = v => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? DEFAULT_DAILY : Math.max(0, Math.min(50, Math.round(Number(v)))));
/** When units held by the daily limit go: 19:00 today, or midnight when it is already past 19:00. */
export function roundupAt(now) {
  const d = new Date(now); const r = new Date(d); r.setHours(ROUNDUP_HOUR, 0, 0, 0);
  if (r.getTime() > now) return r.getTime();
  const m = new Date(d); m.setHours(24, 0, 0, 0); return m.getTime();
}

export class AlertPacer {
  /**
   * state: the saved state (alerts, alertQueue). ownOf(pid): that profile's alert settings now (topic, quiet hours,
   * alertDaily); settings(): the open profile's, for sets that carry none. jobOf(id): the stored role, or null when it was
   * taken down and removed. phoneUrl(): where a phone reaches Lookout, or ''. send: notify.mjs sendUnits (replaced in tests).
   */
  constructor({ state, ownOf = () => null, settings = () => ({}), jobOf = () => null, phoneUrl = () => '', now = Date.now, send = sendUnits, onChange = () => { }, log = () => { }, unitOf = j => j.id }) {
    Object.assign(this, { S: state, ownOf, settings, jobOf, phoneUrl, now, send, onChange, log, unitOf });
    state.alerts ||= []; state.alertQueue ||= { ch: {} }; state.alertQueue.ch ||= {};
    this.seq = 0;
  }
  get Q() { return this.S.alertQueue.ch; }
  row(o) { const r = { id: `a${this.now().toString(36)}${(this.seq++).toString(36)}`, at: new Date(this.now()).toISOString(), ...o }; this.S.alerts.unshift(r); return r; }
  rowsOf(ids) { const s = new Set(ids); return this.S.alerts.filter(r => s.has(r.id)); }
  mark(units, patch) { for (const u of units) for (const r of this.rowsOf(u.logIds || [])) Object.assign(r, typeof patch === 'function' ? patch(u, r) : patch); this.onChange(); }

  /**
   * New alerts from decideAlerts ([{ job, sets }]): logged, folded into units per channel and gathered. A role with no
   * channel to go to is logged as shown in the app only. Returns the units gathered, per channel.
   */
  add(items) {
    const now = this.now(); const { channels, errors } = routeAlerts(this.settings(), items, this.unitOf);
    for (const e of errors) this.log(`alerts: ${e}`);
    const routed = new Set(); for (const c of channels) for (const u of c.units) for (const id of u.jobIds) routed.add(id);
    for (const { job, sets } of items) if (!routed.has(job.id)) this.row({ jobId: job.id, title: job.title, company: job.company, unit: this.unitOf(job), places: job.location ? [job.location] : [], sets: sets.map(s => s.name), reason: [...new Set(sets.map(s => s.why).filter(Boolean))].join(' '), channel: '', ck: '', state: 'app' });
    const out = [];
    for (const c of channels) {
      const q = (this.Q[c.key] ||= { pid: c.pid, channel: c.channel, label: c.dest.label, lastBuzzAt: 0, day: dayOf(now), buzzes: 0, gather: { until: 0, units: [] }, held: [] });
      q.pid = c.pid; q.channel = c.channel; q.label = c.dest.label;
      for (const u of c.units) {
        // R-4.8-04: the same unit and place alerted on this channel in the last 30 days is not news
        const before = this.S.alerts.filter(r => r.ck === c.key && r.unit === u.key && ['sent', 'digest', 'roundup'].includes(r.state) && now - Date.parse(r.at) <= REPEAT_DAYS * DAY);
        const said = new Set(before.flatMap(r => (r.places?.length ? r.places : [''])));
        const fresh = u.places.length ? u.places.filter(p => !said.has(p)) : said.size ? [] : [''];
        const base = { title: u.title, company: u.company, unit: u.key, sets: u.names, reason: u.why, channel: c.dest.label, ck: c.key };
        if (before.length && !fresh.length) { for (const id of u.jobIds) this.row({ ...base, jobId: id, places: u.places, state: 'repeat', before: before[0].at }); continue; }
        u.places = fresh.filter(Boolean);
        u.logIds = u.jobIds.map(id => this.row({ ...base, jobId: id, places: u.places, state: 'gathering' }).id);
        u.coKey = u.key.split('|')[0];
        const g = q.gather.units.find(x => x.key === u.key);
        if (g) { g.jobIds = [...new Set([...g.jobIds, ...u.jobIds])]; g.places = [...new Set([...g.places, ...u.places])]; g.logIds.push(...u.logIds); g.prio = Math.max(g.prio, u.prio); g.digestPrio = Math.max(g.digestPrio, u.digestPrio); }
        else q.gather.units.push(u);
        if (!q.gather.until) q.gather.until = now + GATHER_MS;
        out.push(u);
      }
    }
    this.onChange(); return out;
  }

  /** Units of a channel that can no longer go: taken down, or 24 hours past their posting (R-4.8-02, R-4.8-04). */
  drop(units) {
    const now = this.now(); const keep = [];
    for (const u of units) {
      const jobs = u.jobIds.map(id => this.jobOf(id)).filter(j => j && !j.closedAt);
      if (!jobs.length) { this.mark([u], { state: 'down' }); continue; }
      const t = u.precision === 'minute' && u.postedAt ? Date.parse(u.postedAt) : Date.parse(u.firstSeen || u.at || '');
      if (Number.isFinite(t) && now - t > FRESH_MS) { this.mark([u], { state: 'expired' }); continue; }
      if (jobs.length < u.jobIds.length) { const live = new Set(jobs.map(j => j.id)); u.jobIds = u.jobIds.filter(id => live.has(id)); }
      keep.push(u);
    }
    return keep;
  }
  hold(q, units, why, until) { for (const u of units) { u.heldFor = why; u.releaseAt = until; q.held.push(u); } this.mark(units, { state: 'held', heldFor: why }); }
  async out(q, dest, units, { roundup = false, count = false } = {}) {
    const now = this.now();
    try { await this.send(dest, units, { phoneUrl: this.phoneUrl(), roundup }); }
    catch (e) { this.log(`push failed: ${q.label}: ${e.message}`); for (const u of units) { u.releaseAt = now + 5 * 60e3; u.heldFor ||= 'gap'; q.held.push(u); } this.mark(units, { state: 'held' }); return false; }
    const n = units.length;
    this.mark(units, roundup ? { state: 'roundup', n: n - 1, sentAt: new Date(now).toISOString() } : n > 1 ? { state: 'digest', n: n - 1, sentAt: new Date(now).toISOString() } : { state: 'sent', sentAt: new Date(now).toISOString() });
    if (count) { q.buzzes++; q.lastBuzzAt = now; }
    return true;
  }

  /** Look at every channel: send what is due, hold what must wait. Never throws. */
  async tick() {
    const now = this.now();
    for (const [key, q] of Object.entries(this.Q)) {
      try {
        const own = this.ownOf(q.pid) || this.settings();
        let dest = null; try { dest = resolveChannel(own, q.channel); } catch { }
        if (!dest || `${dest.server}/${dest.topic}` !== key) {
          // the topic was removed or changed: what waited for it is shown in the app only
          const all = [...q.gather.units, ...q.held]; if (all.length) this.mark(all, { state: 'app' });
          delete this.Q[key]; this.onChange(); continue;
        }
        if (q.day !== dayOf(now)) { q.day = dayOf(now); q.buzzes = 0; }
        const quiet = dest.custom ? '' : own.quietHours; const limit = dailyLimit(own.alertDaily);
        const over = () => limit > 0 && q.buzzes >= limit;
        const gapLeft = () => (q.lastBuzzAt && now - q.lastBuzzAt < GAP_MS ? q.lastBuzzAt + GAP_MS : 0);
        // 1. held units that are due
        let due = q.held.filter(u => u.releaseAt <= now); q.held = q.held.filter(u => u.releaseAt > now);
        if (due.length) {
          due = this.drop(due);
          if (inQuietHours(quiet, now)) this.hold(q, due, 'quiet', quietEnd(quiet, now));
          else {
            const round = due.filter(u => u.heldFor === 'quiet' || u.heldFor === 'limit');
            const waiting = due.filter(u => !round.includes(u));
            if (round.length) await this.out(q, dest, [...round, ...waiting], { roundup: true }); // the roundup takes the hour's waiting ones too, uncounted
            else if (waiting.length) {
              if (over()) this.hold(q, waiting, 'limit', roundupAt(now));
              else if (gapLeft()) this.hold(q, waiting, 'gap', gapLeft());
              else await this.out(q, dest, waiting, { count: true });
            }
          }
        }
        // 2. the gather is over
        if (q.gather.until && now >= q.gather.until) {
          let units = this.drop(q.gather.units); q.gather = { until: 0, units: [] };
          const silent = units.filter(u => !buzzes(u)); units = units.filter(buzzes);
          if (silent.length) await this.out(q, dest, silent, { count: false }); // never counted, never held
          if (units.length) {
            if (inQuietHours(quiet, now)) this.hold(q, units, 'quiet', quietEnd(quiet, now));
            else if (over()) this.hold(q, units, 'limit', roundupAt(now));
            else if (gapLeft()) {
              // join anything already waiting for the same hour
              this.hold(q, units, 'gap', gapLeft());
            } else await this.out(q, dest, units, { count: true });
          }
        }
        this.onChange();
      } catch (e) { this.log(`alerts: ${e.message}`); }
    }
  }
  /** Recent alerts: 30 days (R-4.8-10). */
  prune() { const now = this.now(); const n = this.S.alerts.length; this.S.alerts = this.S.alerts.filter(r => now - Date.parse(r.at) <= LOG_DAYS * DAY); if (this.S.alerts.length !== n) this.onChange(); }
  /** When the next thing is due (for a timer), or 0. */
  nextAt() { let t = 0; for (const q of Object.values(this.Q)) for (const x of [q.gather.until, ...q.held.map(u => u.releaseAt)]) if (x && (!t || x < t)) t = x; return t; }
}
