// Keeps Lookout's own requests on the public internet.
//
// Web addresses reach Lookout from job listings, community lists, short links and pasted boards. Without a check,
// one of them could point at this computer or at a device on the home or office network (a router page, a cloud
// machine's metadata address) and Lookout would fetch it. Every request the scanner makes goes through here:
// the address must be http(s), and its host must resolve only to public addresses. Redirects are followed one
// hop at a time and each hop is checked the same way.
//
// The careers sites that are experimental sources are closed here too while their switch is off (`closed`), so nothing
// in Lookout, not even a link that leads there, asks them for anything.
//
// Limit: the name is looked up here and again by the request itself, so a server that changes its answer
// between the two (DNS rebinding) is not caught. Closing that would need Lookout to connect by address itself.
import dns from 'node:dns/promises';
import net from 'node:net';

/** Is this IP address one that is not on the public internet (this computer, a local network, link-local, reserved)? */
export function isPrivateAddress(ip) {
  let a = String(ip || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/%.*$/, '');
  const mapped = a.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/); if (mapped) a = mapped[1];
  if (net.isIPv4(a)) {
    const [x, y] = a.split('.').map(Number);
    return x === 0 || x === 10 || x === 127 || (x === 100 && y >= 64 && y <= 127) || (x === 169 && y === 254) || (x === 172 && y >= 16 && y <= 31)
      || (x === 192 && y === 168) || (x === 192 && y === 0) || (x === 198 && (y === 18 || y === 19)) || x >= 224;
  }
  if (net.isIPv6(a)) {
    if (a === '::' || a === '::1') return true;
    const hex = a.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/); // an IPv4 address written in hex
    if (hex) { const n = (parseInt(hex[1], 16) << 16 | parseInt(hex[2], 16)) >>> 0; return isPrivateAddress([n >>> 24, n >>> 16 & 255, n >>> 8 & 255, n & 255].join('.')); }
    const first = parseInt(a.split(':')[0] || '0', 16);
    return (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80 || (first & 0xff00) === 0xff00 || a.startsWith('64:ff9b:');
  }
  return true; // not an address at all
}

const looked = new Map(); // host -> [ok, until]: a short memory so thousands of board reads do not each wait on a lookup
const refuse = (url, why) => { const e = new Error(`Lookout does not open ${why}`); e.blocked = true; e.url = String(url); return e; };

/** Throws unless `url` is an http(s) address whose host is on the public internet. `lookup` is replaceable for tests. */
export async function assertPublicUrl(url, lookup = h => dns.lookup(h, { all: true })) {
  let u; try { u = new URL(String(url)); } catch { throw refuse(url, 'something that is not a web address.'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw refuse(url, `${u.protocol} addresses.`);
  const host = u.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) throw refuse(url, 'addresses on this computer or network.');
  if (net.isIP(host)) { if (isPrivateAddress(host)) throw refuse(url, 'addresses on this computer or network.'); return; }
  const hit = looked.get(host); if (hit && hit[1] > Date.now()) { if (!hit[0]) throw refuse(url, 'addresses on this computer or network.'); return; }
  let addrs; try { addrs = await lookup(host); } catch { return; } // a name that does not resolve fails in the request itself
  const ok = addrs.length > 0 && addrs.every(x => !isPrivateAddress(x.address));
  looked.set(host, [ok, Date.now() + 5 * 60e3]); if (looked.size > 20000) looked.clear();
  if (!ok) throw refuse(url, 'addresses on this computer or network.');
}

/**
 * Wrap a fetch so every request, and every redirect hop, is checked with assertPublicUrl.
 * A caller that must reach a local server on purpose (your own ntfy server) passes { allowPrivate: true }.
 * `closed(host, { companySite })` may name a site that is not to be asked now, and why; a caller reading a company's own
 * website says so with { companySite: true }, and every redirect hop is then checked as such.
 */
export function guardFetch(realFetch, { lookup, closed = () => '' } = {}) {
  const check = async (url, companySite) => { let h = ''; try { h = new URL(url).hostname; } catch { } const why = h && closed(h, { companySite }); if (why) throw refuse(url, why); await assertPublicUrl(url, lookup); };
  return async function guardedFetch(input, init = {}) {
    const { allowPrivate, companySite = false, ...rest } = init || {};
    if (allowPrivate) return realFetch(input, rest);
    let url = typeof input === 'string' || input instanceof URL ? String(input) : input.url;
    if (rest.redirect === 'manual' || rest.redirect === 'error') { await check(url, companySite); return realFetch(input, rest); }
    let opts = { ...rest, redirect: 'manual' };
    for (let hop = 0; hop < 10; hop++) {
      await check(url, companySite);
      const r = await realFetch(url, opts);
      const loc = r.status >= 300 && r.status < 400 && r.status !== 304 && r.headers.get('location');
      if (!loc) return r;
      try { await r.body?.cancel?.(); } catch { }
      const next = new URL(loc, url).href;
      const method = String(opts.method || 'GET').toUpperCase();
      if (r.status === 303 || ((r.status === 301 || r.status === 302) && method === 'POST')) { const { body, ...o } = opts; opts = { ...o, method: 'GET' }; }
      if (new URL(next).origin !== new URL(url).origin && opts.headers) { // never carry a key to another site
        const h = new Headers(opts.headers); h.delete('authorization'); h.delete('cookie'); opts = { ...opts, headers: h };
      }
      url = next;
    }
    throw new Error('Too many redirects');
  };
}
