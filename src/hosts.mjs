// One pace and one rest per careers platform, for everything in Lookout that asks it.
//
// Two readers ask the same few addresses: the company boards (src/ats.mjs, thousands of boards, each every few minutes)
// and the posting texts (src/fulltext.mjs). When a platform answers "too many requests" (429), that is about this
// computer, not about the board that happened to be asked: every other request to it is refused too, and asking on keeps
// the refusal going. (Seen on 28 December 2026: Greenhouse refused for about two and a half hours while the boards were
// asked all through it; 939 of its 2,432 boards and 283 of Workable's 372 were then taken for broken and read every six
// hours.) So, for the hosts listed here:
//   - requests leave no closer together than the host's gap. How fast is too fast is nowhere written down, so each refusal
//     doubles that gap (up to 16 times), and an hour without one halves it again: the pace settles where it is accepted;
//   - after a 429 nobody asks that host until its rest is over: as long as it says itself (Retry-After), or 2 minutes,
//     doubling with every refusal in a row up to an hour;
//   - then one request goes first. Only when that one is answered do the others follow.
// A request during a rest is not sent: it throws a RestingError at once, which says until when. It says nothing about
// the board or the posting it was for, and the callers count it as "not asked".
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** The shared platforms and the shortest time between two requests to each, in ms. (Recruitee has a host per company.) */
export const PLATFORM_HOSTS = {
  'boards-api.greenhouse.io': 200,  // its 2,400 boards need a little over 4 a second to be read on time; what set off the refusal was the burst after days closed
  'apply.workable.com': 1000,       // refuses far sooner than the others (after about 18 in a row at this pace)
  'api.lever.co': 100, 'api.eu.lever.co': 100, 'api.ashbyhq.com': 100, 'api.smartrecruiters.com': 100,
};
/** How long into a round of board reading a platform may still start boards, in ms (server.mjs, runBoards). */
export const ROUND_FOR = 15e3;
export const FIRST_REST = 2 * 60e3, LONGEST_REST = 60 * 60e3, MOST_SLOW = 16, EASE_AFTER = 60 * 60e3;

export class RestingError extends Error {
  constructor(host, until) { super(`${host} asked Lookout to slow down`); this.resting = until; this.host = host; }
}

/** What a Retry-After header asks for, in ms: a number of seconds, or a date. 0 when it says nothing usable. */
export function retryAfterMs(v, now = Date.now()) {
  const s = String(v ?? '').trim(); if (!s) return 0;
  const ms = /^\d+$/.test(s) ? Number(s) * 1000 : Date.parse(s) - now;
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

export class Hosts {
  constructor({ gaps = PLATFORM_HOSTS, now = Date.now, wait = sleep, log = () => { } } = {}) { Object.assign(this, { gaps, now, wait, log }); this.m = new Map(); }
  of(host) { let h = this.m.get(host); if (!h) this.m.set(host, h = { next: 0, until: 0, refused: 0, trying: 0, slow: 1, refusedAt: 0 }); return h; }
  shared(host) { return Object.hasOwn(this.gaps, host); }
  /** The time between two requests to it now, in ms (0 for a host that is no shared platform). */
  gap(host) { return this.shared(host) ? this.gaps[host] * (this.m.get(host)?.slow || 1) : 0; }
  /** Until when nobody may ask this host (ms), or 0 when it may be asked now. */
  restUntil(host) { const h = this.m.get(host); if (!h) return 0; const t = this.now(); return h.until > t ? h.until : h.refused && h.trying > t ? h.trying : 0; }
  /** Wait for this request's turn. Throws a RestingError when the host is not to be asked now. */
  async turn(host) {
    if (!this.shared(host)) return;
    const h = this.of(host); const rest = this.restUntil(host); if (rest) throw new RestingError(host, rest);
    if (h.refused) { h.trying = this.now() + 30e3; return; } // the one that goes first after a rest; the others wait for its answer
    const t = this.now(), at = Math.max(t, h.next); h.next = at + this.gap(host);
    if (at > t) { await this.wait(at - t); const later = this.restUntil(host); if (later) throw new RestingError(host, later); } // refused while this one waited
  }
  /** What the host answered: its status, and its Retry-After. A 429 starts a rest; once a rest is over, any other answer ends the matter. */
  answered(host, status, retryAfter) {
    if (!this.shared(host)) return; const h = this.of(host), t = this.now();
    if (status !== 429) {
      if (h.until > t) return; h.trying = 0; if (status >= 500) return;
      h.refused = 0; h.until = 0; if (h.slow > 1 && t - h.refusedAt >= EASE_AFTER) { h.slow /= 2; h.refusedAt = t; }
      return;
    }
    if (h.until > t) return; // several were on their way when it began to refuse: that is one refusal
    h.refused++; h.trying = 0; h.slow = Math.min(MOST_SLOW, h.slow * 2); h.refusedAt = t;
    h.until = t + Math.min(LONGEST_REST, Math.max(retryAfterMs(retryAfter, t), FIRST_REST * 2 ** Math.min(10, h.refused - 1)));
    this.log(`${host} asked Lookout to slow down: nothing more is asked of it until ${new Date(h.until).toISOString().slice(11, 16)} UTC`);
  }
  /** The request got no answer at all (no connection, a timeout): that says nothing about a rest. */
  unanswered(host) { const h = this.m.get(host); if (h) h.trying = 0; }
}
/** The one everything in the app shares. */
export const hosts = new Hosts();
