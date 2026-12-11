// Reaching Lookout from anywhere, through a tunnel the person runs themselves (Cloudflare Tunnel, ngrok or similar)
// pointed at Lookout's port. Lookout starts and bundles no tunnel: the person pastes the tunnel's public https address
// into Settings, Other devices, and Lookout then accepts that address, uses it for the phone link and for "Open in
// Lookout" on alerts, and protects itself (server.mjs, guard()).
//
// The difficulty: a tunnel client runs on this computer and hands every request over from 127.0.0.1, so to the socket
// every stranger looks like this computer. What tells them apart is what the request itself says: the name it is
// addressed to (the tunnel's, not 127.0.0.1) and the headers a tunnel or proxy adds on the way (forwardedBy below).
import net from 'node:net';
import crypto from 'node:crypto';
import { isPrivateAddress } from './netguard.mjs';

// Headers a tunnel or a proxy adds. Any one of them marks a request as from outside, whatever its Host says.
// (Cloudflare adds cf-connecting-ip, cf-ray, cf-visitor and x-forwarded-for; ngrok adds x-forwarded-for and
// x-forwarded-proto; most proxies add via, forwarded or x-real-ip.)
export const FORWARD_HEADERS = ['forwarded', 'via', 'x-real-ip', 'true-client-ip', 'x-client-ip', 'x-original-host', 'cdn-loop', 'fastly-client-ip', 'x-cluster-client-ip'];
const FORWARD_PREFIXES = ['x-forwarded-', 'cf-', 'ngrok-'];
/** The first header in `headers` (Node's, names in lower case) that a tunnel or proxy adds, or ''. */
export function forwardedBy(headers = {}) {
  for (const h of Object.keys(headers || {})) {
    const k = h.toLowerCase();
    if (FORWARD_HEADERS.includes(k) || FORWARD_PREFIXES.some(p => k.startsWith(p))) return k;
  }
  return '';
}

/**
 * The address a forwarded request came from, for counting wrong keys. Cloudflare's own header first (Cloudflare sets
 * it and drops any copy a visitor sends); then the LAST entry of x-forwarded-for (the one the nearest proxy added: the
 * entries before it are whatever the visitor sent); then x-real-ip and Forwarded. A visitor of a tunnel that is not
 * Cloudflare can still send a cf-connecting-ip of their choosing, which is why there is also a limit for everyone.
 */
export function clientAddress(headers = {}, socketAddress = '') {
  const one = v => String(v || '').trim().replace(/^"|"$/g, '').replace(/^\[|\]$/g, '').slice(0, 64);
  if (headers['cf-connecting-ip']) return one(headers['cf-connecting-ip']);
  const xff = String(headers['x-forwarded-for'] || '').split(',').map(s => s.trim()).filter(Boolean);
  if (xff.length) return one(xff[xff.length - 1]);
  if (headers['x-real-ip']) return one(headers['x-real-ip']);
  const fw = /for=("?\[?)([^";,\]]+)/i.exec(String(headers.forwarded || '')); if (fw) return one(fw[2]);
  return one(socketAddress) || 'unknown';
}

const LOCAL_NAME = h => !h || h === 'localhost' || /\.(localhost|local|internal|lan|home|home\.arpa|corp|intranet|private)$/.test(h);
/**
 * The tunnel address a person typed, cleaned: { url } with only the origin kept (https://name or https://name:port),
 * { url: '' } for an empty field, or { error } in plain words. Only https; no user name or password; never a name or
 * address on this computer or a private network. A port other than 443 is kept only because the person typed it.
 */
export function cleanTunnelUrl(input) {
  let s = String(input ?? '').trim();
  if (!s) return { url: '' };
  if (s.length > 300) return { error: 'That address is too long.' };
  if (/^http:\/\//i.test(s)) return { error: 'Use the https:// address your tunnel gives you. Lookout does not accept http:// here, because the key would travel unprotected.' };
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'https://' + s; // "abc.trycloudflare.com" alone means its https address
  let u; try { u = new URL(s); } catch { return { error: 'That is not a web address.' }; }
  if (u.protocol !== 'https:') return { error: 'Only https:// addresses can be used.' };
  if (u.username || u.password) return { error: 'Leave the user name and password out of the address.' };
  const host = u.hostname.toLowerCase().replace(/\.$/, ''); const bare = host.replace(/^\[|\]$/g, '');
  const here = 'That address is on this computer or a private network. Paste the public https:// address your tunnel gives you.';
  if (net.isIP(bare)) { if (isPrivateAddress(bare)) return { error: here }; }
  else if (LOCAL_NAME(host)) return { error: here };
  else if (!host.includes('.')) return { error: 'Use the full name, such as abc.trycloudflare.com.' };
  return { url: u.origin }; // the path, query and anything after # are dropped
}
/** The name (hostname, lower case, IPv6 in brackets) of a cleaned tunnel address, or ''. */
export const tunnelHostOf = url => { try { return url ? new URL(url).hostname.toLowerCase() : ''; } catch { return ''; } };

/**
 * Wrong keys from outside. After `perAddress` different wrong keys from one address within `addressWindow`, that address
 * is refused for `addressBlock`; after `overall` different wrong keys from anyone within `overallWindow`, every request
 * from outside is refused for `overallBlock`, until the person presses Unlock on this computer. The same wrong key sent
 * again counts once (a phone with an old cookie repeats it on every request, and guessing needs different keys), and
 * keys are kept only as a short hash. In memory only: a restart unlocks.
 */
// manyMisses: outside requests without a valid key in an hour (no key, a wrong one, or refused while blocked) that count
// as "too many attempts". 200, because the person's own phone opened without its link makes about ten such requests a
// visit (the page and its first data requests), so even a dozen confused visits stay well under it, while anything
// scanning or guessing at the address goes past it within minutes.
export const MANY_MISSES = 200;
export function makeLockout({ perAddress = 5, addressWindow = 10 * 60e3, addressBlock = 15 * 60e3, overall = 50, overallWindow = 60 * 60e3, overallBlock = 60 * 60e3, manyMisses = MANY_MISSES, now = () => Date.now(), onChange = () => { } } = {}) {
  let fails = new Map();   // address -> [{ at, h }]
  let blocked = new Map(); // address -> until
  let all = [];            // [{ at, h }] from anyone, for the lock (emptied when it locks)
  let shown = [];          // [{ at, h }] the same, for Settings' count of wrong keys in the last hour (kept through a lock)
  let misses = [];         // times of outside requests without a valid key, last hour
  let lockedUntil = 0, lockedAt = 0;
  const hash = k => crypto.createHash('sha256').update(String(k)).digest('base64url').slice(0, 16);
  const tidy = t => {
    if (fails.size > 5000) for (const [a, l] of fails) if (!l.some(x => t - x.at < addressWindow)) fails.delete(a);
    if (blocked.size > 5000) for (const [a, u] of blocked) if (u <= t) blocked.delete(a);
  };
  return {
    /** null when requests from `address` may go on, else [429, message]. */
    refused(address) {
      const t = now();
      if (lockedUntil > t) return [429, 'Lookout stopped answering from outside for an hour after too many wrong keys. It can be unlocked in Settings, Other devices, on the computer running Lookout.'];
      const u = blocked.get(address); if (u && u > t) return [429, 'Too many wrong keys from here. Wait 15 minutes, then open Lookout with its link again.'];
      if (u) blocked.delete(address);
      return null;
    },
    /** A wrong key from `address`. Returns 'address' or 'everyone' when this one started a block, else ''. */
    fail(address, key) {
      const t = now(); const h = hash(key); tidy(t);
      const mine = (fails.get(address) || []).filter(x => t - x.at < addressWindow);
      if (!mine.some(x => x.h === h)) mine.push({ at: t, h });
      fails.set(address, mine);
      all = all.filter(x => t - x.at < overallWindow);
      if (!all.some(x => x.h === h)) all.push({ at: t, h });
      shown = shown.filter(x => t - x.at < 60 * 60e3); if (!shown.some(x => x.h === h)) shown.push({ at: t, h });
      if (all.length >= overall && lockedUntil <= t) { lockedUntil = t + overallBlock; lockedAt = t; all = []; onChange(); return 'everyone'; }
      if (mine.length >= perAddress) { blocked.set(address, t + addressBlock); fails.delete(address); onChange(); return 'address'; }
      return '';
    },
    /** An outside request without a valid key. Returns 'many' on the one that takes the hour's count past `manyMisses`. */
    miss() {
      const t = now(); misses = misses.filter(x => t - x < 60 * 60e3); misses.push(t);
      if (misses.length > manyMisses * 20) misses = misses.slice(-manyMisses * 20); // a bound on memory; the count is already far past the line
      return misses.length === manyMisses + 1 ? 'many' : '';
    },
    state() {
      const t = now();
      return { locked: lockedUntil > t, since: lockedUntil > t ? new Date(lockedAt).toISOString() : null, until: lockedUntil > t ? new Date(lockedUntil).toISOString() : null,
        addressesBlocked: [...blocked.values()].filter(u => u > t).length,
        wrongThisHour: shown.filter(x => t - x.at < 60 * 60e3).length, // different wrong keys (an old cookie repeated counts once)
        missesThisHour: misses.filter(x => t - x < 60 * 60e3).length };
    },
    unlock() { lockedUntil = 0; lockedAt = 0; fails = new Map(); blocked = new Map(); all = []; shown = []; misses = []; onChange(); },
  };
}

/**
 * Does the tunnel address lead to this Lookout? Lookout asks for its own open /api/ext/hello through the address, with a
 * one-time value in the query; `saw()` returns what this Lookout noticed when that value arrived ({ outside }), or
 * null when it never arrived. 'reachable': it arrived, through the tunnel, and was seen as from outside. 'unsafe': it
 * arrived but looked like this computer itself (the tunnel hides where requests come from, so the key would not be
 * asked for). 'down': anything else, with the reason in `detail`.
 */
export async function checkReach(url, { fetch, nonce, saw, timeoutMs = 8000 }) {
  let r;
  try { r = await fetch(`${url}/api/ext/hello?reach=${encodeURIComponent(nonce)}`, { redirect: 'manual', headers: { accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) }); }
  catch (e) { return { state: 'down', detail: e?.name === 'TimeoutError' || e?.name === 'AbortError' ? `no answer within ${Math.max(1, Math.round(timeoutMs / 1000))} seconds` : 'the address could not be reached' }; }
  try { await r.text(); } catch { }
  const s = saw();
  if (!s) return { state: 'down', detail: r.status >= 300 && r.status < 400 ? 'the address sends visitors somewhere else' : r.ok ? 'something answers there, but not this Lookout' : `the address answered with an error (${r.status})` };
  if (!r.ok) return { state: 'down', detail: `the address answered with an error (${r.status})` };
  if (!s.outside) return { state: 'unsafe', detail: 'the tunnel hides that its visitors come from outside, so Lookout would not ask them for the key' };
  return { state: 'reachable', detail: '' };
}
