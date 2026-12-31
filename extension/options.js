import { SAVED as FIELDS, GROUPS } from './vocab.js';
import { cleanDetails, followProfile } from './records.js';
import { askedHtml, wireAsked, esc } from './fill-panel.js';
import { allowRow, isAllowed } from './allow.js';
// "Let Lookout fill and send forms by itself" (a stand-in browser API in the tests may have no permissions)
if (chrome.permissions) allowRow(document.querySelector('#allowBox')).catch(() => { }); else document.querySelector('#allowBox').hidden = true;

const $ = s => document.querySelector(s);
const f = document.querySelector('#form'); const msg = t => { document.querySelector('#msg').textContent = t; };
const saved = await chrome.storage.local.get({ port: 4173, key: '' });
f.key.value = saved.key; f.port.value = saved.port;
f.onsubmit = async e => {
  e.preventDefault();
  const key = f.key.value.trim(), port = Number(f.port.value) || 4173;
  await chrome.storage.local.set({ key, port });
  msg('Testing…');
  try {
    const auto = chrome.permissions ? await isAllowed() : null;
    const r = await fetch(`http://127.0.0.1:${port}/api/ext/hello${auto === null ? '' : `?auto=${auto ? 1 : 0}`}`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(8000) });
    const d = await r.json();
    if (d.app !== 'lookout') return msg('Something else is answering on that port.');
    if (!d.paired) return msg('Lookout is running, but that key doesn’t match. Copy it again from Lookout → Settings → Browser extension.');
    // for when Lookout is closed: only what the skills comparison needs, as the panel keeps it (PRIVACY.md says so)
    const p = d.profile; await chrome.storage.local.set({ profile: { label: p.label, name: p.name, skills: p.skills, strength: p.strength, yearsExp: p.yearsExp }, profileAt: Date.now(), ...(d.appearance ? { look: d.appearance } : {}) });
    msg(`Paired with Lookout (${d.profile.label}, ${d.profile.skills.length} skills). You can close this page.`);
    prefill(d.profile);
  } catch { msg(`Lookout isn’t answering on port ${port}. Start it, then try again.`); }
};

// ------------------------------------------------------------------ My details
const form = $('#detailsForm');
form.innerHTML = GROUPS.map(g => {
  const ks = FIELDS.filter(k => k.group === g.id); if (!ks.length) return '';
  return `<h3 class="grp">${esc(g.label)}</h3><div class="pair">${ks.map(k => {
    const id = `d_${k.key}`; const hint = k.hint ? `<span class="hint">${esc(k.hint)}</span>` : '';
    if (k.input === 'yesno') return `<label for="${id}">${esc(k.label)}<select id="${id}" name="${k.key}"><option value="">Not saved</option><option>Yes</option><option>No</option></select></label>`;
    if (k.input === 'textarea') return `<label for="${id}" style="grid-column:1/-1">${esc(k.label)}${hint}<textarea class="field" id="${id}" name="${k.key}" rows="3"></textarea></label>`;
    const type = k.input === 'email' ? 'email' : k.input === 'tel' ? 'tel' : k.input === 'url' ? 'url' : 'text';
    return `<label for="${id}">${esc(k.label)}${hint}<input id="${id}" name="${k.key}" type="${type}"${k.input === 'number' ? ' inputmode="decimal"' : ''} spellcheck="false"></label>`;
  }).join('')}</div>`;
}).join('');

let store = await chrome.storage.local.get({ details: {}, detailsFrom: {}, applications: [], profile: null });
for (const [k, v] of Object.entries(store.details)) if (form.elements[k]) form.elements[k].value = v;
// from Lookout itself when it answers; else from the copy kept for when it is closed
prefill(await (async () => {
  if (!saved.key) return null;
  try { const r = await fetch(`http://127.0.0.1:${saved.port}/api/ext/hello`, { headers: { authorization: `Bearer ${saved.key}` }, signal: AbortSignal.timeout(4000) }); const d = await r.json(); return d.app === 'lookout' && d.paired ? d.profile : null; } catch { return null; }
})() || (store.profile && { name: store.profile.name, skills: store.profile.skills, yearsExp: store.profile.yearsExp }));

async function prefill(profile) {
  const w = profile ? await followProfile(chrome.storage.local, profile) : { values: store.details, added: [], taken: store.detailsFrom };
  store.details = w.values; const used = w.added.map(k => FIELDS.find(x => x.key === k)?.label || k);
  // what Lookout decides is shown here and changed there, so there is one place for it
  for (const k of FIELDS) {
    const el = form.elements[k.key]; const theirs = w.taken[k.key] !== undefined; if (theirs || w.added.includes(k.key) || el.readOnly) el.value = w.values[k.key] || '';
    el.readOnly = theirs; el.closest('label').querySelector('.from-lookout')?.remove();
    if (theirs) el.insertAdjacentHTML('beforebegin', '<span class="hint from-lookout">From Lookout. Change it there: Settings, Profile</span>');
  }
  if (used.length) {
    const n = $('#prefillNote'); n.hidden = false; n.textContent = `Taken from your Lookout profile and saved: ${used.join(', ')}. Change anything below and press Save my details.`;
  }
}

$('#saveDetails').onclick = async () => {
  const raw = Object.fromEntries(FIELDS.map(k => [k.key, form.elements[k.key]?.value || '']));
  const { values, refused } = cleanDetails(raw);
  await chrome.storage.local.set({ details: values, detailsAt: Date.now() }); store.details = values;
  for (const r of refused) if (form.elements[r.key]) form.elements[r.key].value = '';
  $('#prefillNote').hidden = true;
  $('#detailsMsg').textContent = `Saved ${Object.keys(values).length} detail${Object.keys(values).length === 1 ? '' : 's'} on this computer.${refused.length ? ` Not saved: ${refused.map(r => `${FIELDS.find(x => x.key === r.key)?.label || r.key} (${r.why})`).join('; ')}.` : ''}`;
};

// ------------------------------------------------------------------ the applications you filled
function list() {
  const apps = store.applications;
  const box = $('#appList');
  if (!apps.length) { box.innerHTML = '<p class="muted pad" style="margin-top:8px">None yet. They appear here after you click Fill this form on an application.</p>'; return; }
  box.innerHTML = apps.map(a => `<div style="margin-top:10px"><b>${esc(a.title || a.site)}</b>${a.company ? ` <span class="muted">at ${esc(a.company)}</span>` : ''}<div class="muted" style="font-size:.88em">${esc(a.site)}${a.system ? ` · ${esc(a.system)}` : ''} · ${esc(new Date(a.updatedAt).toLocaleString())}${a.lookoutId ? ' · in Lookout' : ''}</div>${askedHtml(a, { del: true })}</div>`).join('');
  for (const a of apps) wireAsked(box, a, { onDelete: async app => {
    store.applications = store.applications.filter(x => x.id !== app.id);
    await chrome.storage.local.set({ applications: store.applications }); list();
  } });
}
list();

$('#removeAll').onclick = async () => {
  if (!confirm('Delete My details and the record of every application from this computer? This cannot be undone.')) return;
  await chrome.storage.local.remove(['details', 'detailsFrom', 'detailsAt', 'applications', 'declined']);
  store = { details: {}, applications: [], profile: null };
  form.reset(); list(); $('#prefillNote').hidden = true;
  $('#removeMsg').textContent = 'Removed. Nothing of My details or your applications is left in this browser.';
};
if (location.hash === '#details' || location.hash === '#apps') document.querySelector(location.hash)?.scrollIntoView();
