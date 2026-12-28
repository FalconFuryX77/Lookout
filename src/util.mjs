// Shared helpers: HTTP with conditional caching, HTML/XML text extraction, small utilities.
import { readFileSync } from 'node:fs';
import { hosts } from './hosts.mjs';

/** Lookout's version, from package.json, for the user agent Lookout's own requests carry. */
export const APP_VERSION = (() => { try { return JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version || '0'; } catch { return '0'; } })();
const UA = `Lookout/${APP_VERSION} (personal job-search tracker; links back to sources)`;
// url -> { etag, lastModified, body? }. Validators are saved to disk so a restart can ask
// "anything new?" instead of re-downloading everything; bodies are kept only for small responses.
const httpCache = new Map();
// Bodies are kept so an "unchanged" answer can still be read, but with thousands of boards they must not
// pile up: small ones only, and the oldest are let go past a total budget.
const KEEP_BODY_BYTES = 96 * 1024;
const KEPT_BUDGET = 48 * 1024 * 1024;
let keptBytes = 0;
function remember(url, entry) {
  const old = httpCache.get(url); if (old?.body) keptBytes -= old.body.length;
  httpCache.delete(url); httpCache.set(url, entry); if (entry.body) keptBytes += entry.body.length;
  if (keptBytes > KEPT_BUDGET) for (const v of httpCache.values()) { if (keptBytes <= KEPT_BUDGET * 0.8) break; if (v.body) { keptBytes -= v.body.length; v.body = null; } }
}

export class HttpError extends Error {
  constructor(status, url) { super(`HTTP ${status}`); this.status = status; this.url = url; }
}
/** Thrown when the server says a feed hasn't changed and we didn't keep its body: nothing new to process. */
export class NotModified extends Error {
  constructor(url) { super('not modified'); this.notModified = true; this.url = url; }
}

/**
 * GET a URL as text. Uses ETag / Last-Modified so polling every minute is cheap for
 * sources that support it (GitHub raw, many RSS servers and ATS APIs). Returns { body, changed }.
 */
export async function getText(url, { headers = {}, timeout = 20000, conditional = true, companySite = false } = {}) { // companySite: this reads a company's own website (src/netguard.mjs)
  const cached = conditional ? httpCache.get(url) : null;
  const h = { 'user-agent': UA, 'accept-language': 'en', ...headers };
  if (cached?.etag) h['if-none-match'] = cached.etag;
  if (cached?.lastModified) h['if-modified-since'] = cached.lastModified;
  const host = hostname(url); await hosts.turn(host); // the careers platforms are asked at one pace, and not at all while they rest (src/hosts.mjs)
  let res; try { res = await fetch(url, { headers: h, signal: AbortSignal.timeout(timeout), redirect: 'follow', ...(companySite ? { companySite } : {}) }); } catch (e) { hosts.unanswered(host); throw e; }
  hosts.answered(host, res.status, res.headers?.get?.('retry-after'));
  if (res.status === 304 && cached) { if (cached.body != null) return { body: cached.body, changed: false, url: res.url }; throw new NotModified(url); }
  if (!res.ok) throw new HttpError(res.status, url);
  const body = await res.text();
  if (conditional) {
    const etag = res.headers.get('etag'); const lastModified = res.headers.get('last-modified');
    if (etag || lastModified) remember(url, { etag, lastModified, body: body.length <= KEEP_BODY_BYTES ? body : null });
  }
  return { body, changed: true, url: res.url };
}

export async function getJson(url, opts = {}) {
  const r = await getText(url, { ...opts, headers: { accept: 'application/json', ...(opts.headers || {}) } });
  return { ...r, data: JSON.parse(r.body) };
}

/** Validators only (no bodies), for saving to disk. */
export function exportHttpValidators(max = 40000) {
  return Object.fromEntries([...httpCache].slice(-max).map(([u, v]) => [u, { etag: v.etag || undefined, lastModified: v.lastModified || undefined }]));
}
/** Forget every "anything new since?" marker, so every feed is read again in full. */
export function clearHttpValidators() { httpCache.clear(); keptBytes = 0; }
export function importHttpValidators(obj = {}) {
  for (const [u, v] of Object.entries(obj || {})) if (!httpCache.has(u) && (v?.etag || v?.lastModified)) httpCache.set(u, { etag: v.etag, lastModified: v.lastModified, body: null });
}

const ENT = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', mdash: '—', ndash: '–', hellip: '…', bull: '•' };
export function decodeEntities(s = '') {
  return String(s)
    .replace(/&#x([\da-f]+);/gi, (_, h) => safeCp(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => safeCp(Number(d)))
    .replace(/&([a-z0-9#]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);
}
function safeCp(n) { try { return String.fromCodePoint(n); } catch { return ''; } }

/** HTML -> readable plain text, keeping paragraph / list breaks. */
export function htmlToText(html = '') {
  let s = String(html);
  if (/&lt;\/?(p|div|li|br|ul|h\d)/i.test(s)) s = decodeEntities(s); // double-encoded HTML (common in feeds)
  return decodeEntities(s
    .replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>|<p\b[^>]*>/gi, '\n').replace(/<\/(p|div|h\d|ul|ol|tr)>/gi, '\n').replace(/<li[^>]*>/gi, '\n• ')
    .replace(/<[^>]+>/g, ' '))
    .replace(/[ \t\f\v ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

// --- Minimal RSS / Atom parsing (enough for job + news feeds) ---
export function feedEntries(xml) { return [...xml.matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/gi)].map(m => m[0]); }
export function xmlTag(xml, name) {
  const m = xml.match(new RegExp(`<${name.replace(':', '\\:')}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name.replace(':', '\\:')}>`, 'i'));
  if (!m) return '';
  return m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim();
}
export function xmlText(xml, name) { return htmlToText(xmlTag(xml, name)); }
export function xmlLink(item) {
  const m = item.match(/<link\b[^>]*?href=["']([^"']+)["'][^>]*>/i);
  return decodeEntities(m ? m[1] : xmlTag(item, 'link')).trim();
}

export function toIso(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : Date.parse(v);
  return Number.isFinite(n) ? new Date(n).toISOString() : null;
}
/**
 * "minute" when the source value carries a real time of day, otherwise "date" (R-4.1-18). A time of exactly midnight
 * UTC is a date written as a time (lists stamp their dates that way), never "minutes ago".
 */
export function precisionOf(v) {
  if (v === null || v === undefined || v === '') return 'unknown';
  if (typeof v === 'number') { const ms = v < 1e12 ? v * 1000 : v; return Number.isFinite(ms) && ms % 864e5 === 0 ? 'date' : 'minute'; }
  const s = String(v);
  if (!/\d{1,2}:\d{2}/.test(s)) return 'date';
  return midnightUtc(s) ? 'date' : 'minute';
}
/** Is this time exactly 00:00:00 UTC (written with Z, +00:00, or no zone at all)? */
export function midnightUtc(v) {
  const s = String(v || '');
  const m = s.match(/[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?\s*(Z|[+-]00:?00|UTC|GMT)?\s*$/i);
  if (m && !Number(m[1]) && !Number(m[2]) && !Number(m[3] || 0) && !Number(m[4] || 0)) return true;
  const t = Date.parse(s); return Number.isFinite(t) && /(?:Z|[+-]00:?00)$/i.test(s.trim()) && t % 864e5 === 0;
}
/** A stored time's precision, checked again: "minute" at exactly midnight UTC is a date (R-4.1-18). */
export const honestPrecision = (postedAt, precision) => (precision === 'minute' && postedAt && midnightUtc(postedAt) ? 'date' : precision);

const hostname = url => { try { return new URL(url).hostname.toLowerCase(); } catch { return ''; } };
export function domainOf(url) {
  try { const h = new URL(url).hostname.toLowerCase().replace(/^www\./, ''); return h; } catch { return ''; }
}
// Some employers' own careers sites put a role's words, a language or the search it was found by around its number: the
// number alone names the role, so a link copied from the site and a list's shorter link are one.
const BY_NUMBER = [
  [/^(?:google\.com\/about\/careers\/applications|careers\.google\.com)\/jobs\/results\/(\d{6,})(?!\d)/, 'google.com/about/careers/applications/jobs/results/'],
  [/^apply\.careers\.microsoft\.com\/careers\/job\/(\d{6,})(?!\d)/, 'apply.careers.microsoft.com/careers/job/'],
  [/^(?:amazon\.jobs\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?jobs|atoz\.amazon\/(?:[a-z]{2}-[a-z]{2}\/)?jobs\/job)\/(\d{5,})(?!\d)/, 'atoz.amazon/en-us/jobs/job/'],
  [/^jobs\.apple\.com\/[a-z]{2}-[a-z]{2,4}\/details\/(\d{6,})(?!\d)/, 'jobs.apple.com/en-us/details/'],
];
const byNumber = path => { for (const [re, own] of BY_NUMBER) { const m = path.match(re); if (m) return own + m[1]; } return ''; };
/** A link's key saved by an older Lookout, as canonicalUrl writes it now. */
export const canonicalKey = key => byNumber(key) || key;
export function canonicalUrl(url) {
  try {
    const u = new URL(url);
    const own = byNumber(`${u.hostname.replace(/^www\./, '')}${u.pathname}`.toLowerCase()); if (own) return own;
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|ref$|source$|gh_src$|lever-source|src$|fbclid|gclid)/i.test(k)) u.searchParams.delete(k);
    u.hash = '';
    return `${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}${u.search}`.toLowerCase();
  } catch { return String(url || '').toLowerCase(); }
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));
export function hash(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }

/** Run async tasks with a concurrency cap. */
export async function pool(items, limit, fn) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const idx = i++; try { out[idx] = await fn(items[idx], idx); } catch (e) { out[idx] = { error: e }; } }
  }));
  return out;
}
