// "My details" and the record of what each application form asked. Plain functions on plain data, so they can be
// tested without a browser; the panel and the options page keep the results in chrome.storage.local.
import { STORABLE, UNRECORDED, kindLabel } from './vocab.js';

// ------------------------------------------------------------------ My details: what may be saved
const LIMIT = { skills: 2000, otherLink: 1200, location: 200, workCountries: 3000, sponsorCountries: 3000 };
const luhn = digits => { let sum = 0; for (let i = 0; i < digits.length; i++) { let d = Number(digits[digits.length - 1 - i]); if (i % 2) { d *= 2; if (d > 9) d -= 9; } sum += d; } return sum % 10 === 0; };
/** True for a value that looks like a card number, a bank account (IBAN), a US social security number or an Indian
 *  Aadhaar / PAN: those are never saved, whatever box they were typed into. */
export function looksSecret(value) {
  const v = String(value ?? '').trim(); const digits = v.replace(/[\s-]/g, '');
  if (/^\d{13,19}$/.test(digits) && luhn(digits)) return true;                  // a payment card
  if (/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/i.test(v.replace(/\s/g, ''))) return true; // an IBAN
  if (/^\d{3}-\d{2}-\d{4}$/.test(v)) return true;                                  // US SSN
  if (/^\d{4}\s?\d{4}\s?\d{4}$/.test(v)) return true;                              // Aadhaar
  if (/^[A-Z]{5}\d{4}[A-Z]$/.test(v)) return true;                                 // PAN
  return false;
}
/** Keep only the kinds My details may hold, trimmed; say which were refused and why. */
export function cleanDetails(values) {
  const out = {}; const refused = [];
  for (const [k, raw] of Object.entries(values || {})) {
    const v = String(raw ?? '').replace(/\r/g, '').trim();
    if (!STORABLE.includes(k)) { if (v) refused.push({ key: k, why: 'not something Lookout keeps' }); continue; }
    if (!v) continue;
    if (looksSecret(v)) { refused.push({ key: k, why: 'looks like a card, bank or ID number' }); continue; }
    out[k] = v.slice(0, LIMIT[k] || 300);
  }
  return { values: out, refused };
}
/** Details from the Lookout profile (what /api/ext/hello returns once paired: name, skills, years of experience, email,
 *  phone, links, degree, graduation year, the country lived in, the countries they may work in and those where they need
 *  sponsorship, and the headline, education and experience lines), for the boxes of My
 *  details that are still empty. Education and experience are free lines with no fixed shape, so they are not split
 *  into school or employer. */
export function fromProfile(profile) {
  if (!profile) return {};
  const out = {}; const name = String(profile.name || '').trim();
  if (name) { const parts = name.split(/\s+/); if (parts.length >= 2) { out.firstName = parts[0]; out.lastName = parts[parts.length - 1]; if (parts.length > 2) out.fullName = name; } else out.firstName = name; }
  if (Array.isArray(profile.skills) && profile.skills.length) out.skills = profile.skills.join(', ');
  if (Number.isFinite(profile.yearsExp)) out.yearsExp = String(profile.yearsExp);
  for (const k of ['workCountries', 'sponsorCountries']) if (Array.isArray(profile[k]) && profile[k].length) out[k] = profile[k].join(', ');
  for (const k of ['country', 'email', 'phone', 'linkedin', 'github', 'portfolio', 'degree', 'gradYear']) if (profile[k]) out[k] = String(profile[k]);
  if (Array.isArray(profile.otherLinks) && profile.otherLinks[0]) out.otherLink = String(profile.otherLinks[0]);
  return out;
}

/** What the Lookout profile decides: while it has one of these, that is what forms get, and it is changed in Lookout. */
export const FROM_LOOKOUT = ['country', 'workCountries', 'sponsorCountries', 'email', 'phone', 'linkedin', 'github', 'portfolio', 'degree', 'gradYear'];
/** My details brought up to date with the Lookout profile. The kinds in FROM_LOOKOUT follow the profile: changed there,
 *  changed here, and gone here once removed there (`taken` is what was last copied, so a value typed here is never
 *  removed). The rest (name, skills, years of experience, another link) only fill boxes that are still empty. Nothing to
 *  press. Returns the details to keep, the keys set, what is now taken from Lookout, and whether anything changed. */
export function withProfile(details, profile, taken = {}) {
  const cur = details || {}; if (!profile) return { values: cur, added: [], taken, changed: false };
  const from = cleanDetails(fromProfile(profile)).values;
  const added = Object.keys(from).filter(k => !cur[k] || (FROM_LOOKOUT.includes(k) && cur[k] !== from[k]));
  // only a profile that names the kind can say it is empty (the copy kept for when Lookout is closed holds no contact details)
  const gone = FROM_LOOKOUT.filter(k => k in profile && !from[k] && taken[k] && cur[k] === taken[k]);
  const values = { ...cur, ...Object.fromEntries(added.map(k => [k, from[k]])) }; for (const k of gone) delete values[k];
  const now = Object.fromEntries(FROM_LOOKOUT.filter(k => k in profile ? from[k] : taken[k]).map(k => [k, from[k] || taken[k]]));
  return { values, added, taken: now, changed: !!(added.length || gone.length) || JSON.stringify(now) !== JSON.stringify(taken) };
}
/** The same, on what the extension keeps (`local`: get(defaults), set(obj)). */
export async function followProfile(local, profile, at = Date.now()) {
  const st = await local.get({ details: {}, detailsFrom: {} }); const w = withProfile(st.details, profile, st.detailsFrom);
  if (w.changed) await local.set({ details: w.values, detailsFrom: w.taken, detailsAt: at });
  return w;
}

// ------------------------------------------------------------------ the record of what a form asked
const KEEP_PARAMS = /^(gh_jid|jobid|job_id|jid|reqid|req_id|requisitionid|requisition_id|postingid|posting_id|jk|pid)$/i;
/** The page address without what could carry a session or a token: no #fragment, and of the query only a known
 *  job-id parameter with a short, plain value. */
export function cleanUrl(href) {
  try {
    const u = new URL(href); const keep = new URLSearchParams();
    for (const [k, v] of u.searchParams) if (KEEP_PARAMS.test(k) && /^[A-Za-z0-9_-]{1,24}$/.test(v)) keep.set(k, v);
    const q = keep.toString(); return `${u.origin}${u.pathname}${q ? '?' + q : ''}`;
  } catch { return ''; }
}
/** Which job a page belongs to: its address without the steps of the application (…/apply, /step-2, /page/3). */
export function jobKey(href) {
  try {
    const u = new URL(href); let p = u.pathname.replace(/\/+$/, '');
    p = p.replace(/\/(apply|application|applications|candidate|candidates|step|steps|page|review|questions|questionnaire|submit|form|flow|applymanually|autofillwithresume|useMyLastApplication)(?:[/-].*)?$/i, '');
    p = p.replace(/\/(step|page)-?\d+$/i, '');
    const id = [...u.searchParams].find(([k, v]) => KEEP_PARAMS.test(k) && /^[A-Za-z0-9_-]{1,24}$/.test(v));
    return (u.hostname.replace(/^www\./, '') + p + (id ? `?${id[0]}=${id[1]}` : '')).toLowerCase();
  } catch { return ''; }
}
const JOIN_SAME_JOB = 6 * 3600e3, JOIN_SAME_SITE = 20 * 60e3;
/** One field, as the record keeps it. Values of sensitive kinds are never kept. */
export function fieldRecord(f) {
  const sensitive = !f.recorded || UNRECORDED.includes(f.kind) || f.type === 'password';
  return { label: String(f.label || '').slice(0, 200), kind: f.kind || 'other', required: !!f.required, filled: !!f.filledByLookout,
    value: sensitive ? null : (f.value == null ? '' : String(f.value).slice(0, 4000)), recorded: !sensitive };
}
/**
 * Add a page of a form to the record of its application, or update that page if it is already there. Pages of
 * one application are joined: the same site and the same job (address without its steps) within 6 hours, or the
 * same site within 20 minutes when the address changes in a way the rule cannot read.
 * Returns { apps, app } with `apps` a new array (newest first).
 */
export function upsertApplication(apps, page, { now = Date.now(), title = '', company = '', lookoutId = '' } = {}) {
  const url = cleanUrl(page.url); let site = ''; try { site = new URL(page.url).hostname.replace(/^www\./, ''); } catch { }
  const key = jobKey(page.url);
  const list = Array.isArray(apps) ? apps.slice() : [];
  let app = list.find(a => a.site === site && a.key === key && now - a.updatedAt < JOIN_SAME_JOB)
    || list.find(a => a.site === site && now - a.updatedAt < JOIN_SAME_SITE);
  if (!app) { app = { id: `${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`, site, key, title: '', company: '', lookoutId: '', system: '', startedAt: now, updatedAt: now, pages: [] }; list.unshift(app); }
  else { list.splice(list.indexOf(app), 1); app = { ...app, pages: app.pages.slice() }; list.unshift(app); }
  app.updatedAt = now; app.title ||= String(title || page.heading || page.title || '').slice(0, 200); app.company ||= String(company || '').slice(0, 120);
  if (lookoutId) app.lookoutId = String(lookoutId); if (page.system) app.system = page.system;
  const fields = (page.fields || []).filter(f => f.label || f.kind !== 'other').map(fieldRecord);
  const at = app.pages.findIndex(p => p.url === url);
  const entry = { url, at: now, fields };
  if (at >= 0) app.pages[at] = { ...entry, firstAt: app.pages[at].firstAt || app.pages[at].at }; else app.pages.push({ ...entry, firstAt: now });
  return { apps: list, app };
}
/** The record of one application as plain text, for Copy. */
export function appText(app) {
  const d = t => new Date(t).toLocaleString();
  const lines = [`${app.title || 'Application'}${app.company ? ` at ${app.company}` : ''}`, `Site: ${app.site}${app.system ? ` (${app.system})` : ''} · started ${d(app.startedAt)} · last filled ${d(app.updatedAt)}${app.lookoutId ? ` · Lookout job ${app.lookoutId}` : ''}`];
  app.pages.forEach((p, i) => {
    lines.push('', `Page ${i + 1}: ${p.url}`);
    for (const f of p.fields) lines.push(`  ${f.required ? '*' : '-'} ${f.label || kindLabel(f.kind)}${f.required ? ' (required)' : ''}: ${f.recorded ? (f.value ? f.value.replace(/\s+/g, ' ').slice(0, 300) : '(empty)') : '(not recorded)'}${f.filled ? '  [filled by Lookout]' : ''}`);
  });
  return lines.join('\n');
}
/** The record as a file, for Download. */
export const appJson = app => {
  const used = new Set(app.pages.flatMap(p => p.fields.map(f => f.kind)));
  return JSON.stringify({ format: 'lookout-application-record', version: 1, ...app, kindNames: Object.fromEntries([...used].map(k => [k, kindLabel(k)])) }, null, 2);
};

// ------------------------------------------------------------------ "Remember this for next time?"
/** Values you typed into fields Lookout could not fill, whose meaning is clear and which My details does not hold
 *  yet: one offer per kind. */
export function rememberOffers(fields, details = {}, declined = {}) {
  const seen = new Set(); const out = [];
  for (const f of fields || []) {
    if (!STORABLE.includes(f.kind) || f.filledByLookout || !f.recorded || seen.has(f.kind)) continue;
    if (/^(fullName|location)$/.test(f.kind)) continue; // made from other details; offered only through those
    const v = String(f.value ?? '').trim();
    if (!v || v.length > 200 || String(details[f.kind] ?? '').trim() || declined[f.kind] || looksSecret(v)) continue;
    if (f.type === 'checkbox' && f.options?.length <= 1) continue;
    if (f.kind === 'phone' && details.phoneCountryCode && v.startsWith('+')) continue;
    seen.add(f.kind); out.push({ kind: f.kind, label: kindLabel(f.kind), value: v });
  }
  return out;
}
