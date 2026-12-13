// The panel that opens when you click the Lookout button.
// 1. read the job on the page you are looking at (reader.js, injected only now, only into this tab)
// 2. ask your Lookout to compare it with your profile and check whether it already has the role
// 3. if Lookout is closed, compare skills here, from your profile as of the last time it was connected
import { readJobPage, readProfilePage } from './reader.js';
import { extractSkills, skillInfo } from './lib/skills.mjs';
import { fit } from './lib/filters.mjs';
import { profileSiteOf } from './profiles.js';
import { formPanel } from './fill-panel.js';
import { withProfile } from './records.js';
import { allowRow, isAllowed } from './allow.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ago = t => { const m = Math.round((Date.now() - t) / 6e4); return !Number.isFinite(m) ? '' : m < 60 ? `${Math.max(1, m)} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
// the job part of the panel; on a job page it sits under the "Fill this form" part (fill-panel.js)
const jobBox = () => $('#jobBox') || $('#main');
const say = (html, cls = 'note') => { jobBox().innerHTML = `<div class="${cls}">${html}</div>`; };
const status = (text, kind) => { $('#statusText').textContent = text; $('#status').className = `status ${kind || ''}`; };
$('#opts').onclick = e => { e.preventDefault(); chrome.runtime.openOptionsPage(); };

const settings = await chrome.storage.local.get({ port: 4173, key: '', profile: null });
const base = `http://127.0.0.1:${settings.port}`;
const call = async (path, body) => {
  const r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${settings.key}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000) });
  const d = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(d.error || `Lookout answered ${r.status}`), { status: r.status }); return d;
};

// 1. read the page. A ?tab= address is only used when testing the panel in a normal tab.
const forced = Number(new URLSearchParams(location.search).get('tab'));
const [tab] = forced ? [await chrome.tabs.get(forced)] : await chrome.tabs.query({ active: true, currentWindow: true });
if (!tab || !/^https?:/.test(tab.url || '')) { status('', ''); say('Open a job posting, then click the Lookout button.'); throw new Error('no page'); }
// a profile page (GitHub, Hugging Face, Stack Overflow, Kaggle, ...): offer the skills it shows instead
const site = profileSiteOf(tab.url);
if (site) { await profilePage(site); throw new Error('profile page'); }
// an application form on the page: "Fill this form" goes first; the job comparison follows
$('#main').innerHTML = '<div id="runBox"></div><div id="formBox"></div><div id="agentBox"></div><div id="jobBox"><p class="muted pad">Reading this page…</p></div>';
// an application Lookout is filling or sending on this tab by itself (autoapply.js): its state comes first
await showRun();
async function showRun() {
  const area = chrome.storage.session || chrome.storage.local;
  const run = ((await area.get({ lookoutRuns: {} })).lookoutRuns || {})[tab.id];
  const box = $('#runBox'); if (!run) { box.innerHTML = ''; return; }
  const what = `${esc(run.title || 'This application')}${run.company ? ` at ${esc(run.company)}` : ''}`;
  const head = run.state === 'needs' ? `<b>Lookout needs you here.</b> ${esc(run.reason || '')}` : run.state === 'filled' ? '<b>Filled by Lookout.</b> Check it and press Submit.' : `<b>Lookout is ${run.mode === 'send' ? 'filling and sending' : 'filling'} this application.</b>`;
  box.innerHTML = `<div class="note run-box">${head}<div class="lab">${what} · ${run.mode === 'send' ? 'Apply for me: Lookout presses Submit' : 'Ask me first: you press Submit'}</div>${run.questions?.length && run.kind === 'questions' ? `<ul>${run.questions.map(q => `<li>${esc(q)}</li>`).join('')}</ul>` : ''}<div class="acts"><button id="runOn">Carry on</button><button id="runStop">Stop</button></div><p class="msg" id="runMsg"></p></div>`;
  const ask = async (m, said) => { $('#runMsg').textContent = said; try { await chrome.runtime.sendMessage({ lookout: m, tabId: tab.id }); } catch { } await showRun(); };
  $('#runOn').onclick = () => ask('carryOn', 'Looking at the page again…');
  $('#runStop').onclick = () => ask('stop', 'Stopped.');
}
let page = null, formState = 'none';
// One primary action at a time: on a form, filling it; on a sign-in or check page or a bare form step, the job
// comparison (which would only read the form's text) is left out.
const settle = () => {
  const form = formState === 'form' || formState === 'filled';
  if ((form || formState === 'gate') && page && !page.looksLikeJob) $('#jobBox').hidden = true;
  if (form) $('#save')?.classList.remove('primary');
  agentRow();
};
// "Have my agent fill this" (src/formhands.mjs): on any form page, once paired. The person's agent reads the form,
// answers it from the profile, the CV and any prepared package, and goes through its steps. It stops before Submit unless
// the application came through Apply for me. It needs the permission to act on pages, because the form's next step is a
// new page.
let agentPaired = false;
function agentRow() {
  const box = $('#agentBox'); if (!box) return;
  const form = formState === 'form' || formState === 'filled';
  if (!form || !agentPaired || $('#runBox').innerHTML) { box.innerHTML = ''; return; }
  if (box.querySelector('#agentFill')) return;
  box.innerHTML = '<div class="acts"><button id="agentFill">Have my agent fill this</button></div><p class="msg" id="agentMsg"></p>';
  $('#agentFill').onclick = async e => {
    const msg = t => { $('#agentMsg').textContent = t; };
    e.target.disabled = true;
    if (chrome.permissions && !(await isAllowed())) {
      let ok = false; try { ok = await chrome.permissions.request({ origins: ['https://*/*'] }); } catch { }
      if (!ok) { msg('Your agent needs "Let Lookout fill and send forms by itself" to move through the form\'s pages. Switch it on below, then try again.'); e.target.disabled = false; return; }
    }
    msg('Asking Lookout to start your agent…');
    let r = null; try { r = await chrome.runtime.sendMessage({ lookout: 'agentFill', tabId: tab.id }); } catch (err) { r = { agent: false, why: String(err?.message || err) }; }
    if (r?.agent) msg(r.session?.mayPressSubmit ? 'Your agent is filling this form and sends it (Apply for me). Watch the line at the top of the page.' : 'Your agent is filling this form. It stops before Submit: check it and press Submit yourself.');
    else { msg(r?.why || 'Lookout could not start your agent.'); e.target.disabled = false; }
  };
}
// agent: asked only when Fill this form is clicked: an application approved in Lookout's Approvals for this page
const preparedFor = async () => { try { return (await call(`/api/ext/prepared?url=${encodeURIComponent(tab.url)}`)).prepared || null; } catch { return null; } };
const formCtl = formPanel({ tab, box: $('#formBox'), agent: preparedFor, onState: s => { formState = s; settle(); } });
try { [{ result: page }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readJobPage }); }
catch { say('This page can’t be read. Browser pages and the extension store are off limits to extensions.'); throw new Error('unreadable'); }
settle();
$('#how').textContent = page.how === 'structured' ? 'Read from the page’s job data' : page.how === 'site' ? 'Read from the page' : 'Read from the page text';

// 2. ask Lookout
let hello = null;
const canAsk = !!chrome.permissions; // (a stand-in browser API in the tests may have none)
const auto = canAsk ? await isAllowed() : false;
try { hello = await call(`/api/ext/hello${canAsk ? `?auto=${auto ? 1 : 0}` : ''}`); } catch { /* not running */ }
if (hello?.paired) {
  status(`Connected · ${hello.profile.label}`, 'on');
  agentPaired = true; agentRow();
  // "Let Lookout fill and send forms by itself", at the foot of the panel
  if (canAsk) { $('#main').insertAdjacentHTML('beforeend', '<div id="allowBox"></div>'); allowRow($('#allowBox')).catch(() => { }); }
  // for when Lookout is closed: only what the skills comparison needs (never the contact details hello also carries)
  { const p = hello.profile; chrome.storage.local.set({ profile: { label: p.label, name: p.name, skills: p.skills, strength: p.strength, yearsExp: p.yearsExp }, profileAt: Date.now() }); }
  // My details fills itself from the Lookout profile: every box still empty, never one you typed. Nothing to press.
  { const cur = (await chrome.storage.local.get({ details: {} })).details; const w = withProfile(cur, hello.profile);
    if (w.added.length) { await chrome.storage.local.set({ details: w.values, detailsAt: Date.now() }); await (await formCtl).reload?.(); } }
  if (hello.appearance) chrome.storage.local.set({ look: hello.appearance }); // the app's look (look.js applies it)
  try { render(await call('/api/ext/compare', { page }), true); }
  catch (e) { say(esc(e.message)); }
} else if (hello) {
  status('Not paired', 'off'); chrome.storage.local.remove('look'); // unpaired: the computer's light or dark
  say('<b>Pair the extension with Lookout first.</b><br>In Lookout open Settings → Browser extension, copy the pairing key, and paste it under <a href="#" id="pairNow">Settings</a> here.');
  $('#pairNow').onclick = e => { e.preventDefault(); chrome.runtime.openOptionsPage(); };
} else {
  // 3. Lookout is closed: compare skills here
  status('Lookout is closed', 'off');
  if (!settings.profile) { say('<b>Lookout isn’t running.</b><br>Start Lookout to compare this job with your profile. After the first time, skills can be compared even while it’s closed.'); }
  else {
    const skills = extractSkills(page.description, page.title);
    const ft = fit({ skills }, settings.profile);
    render({ profile: settings.profile, role: { title: page.title, company: page.company, skills: skills.map(s => s.name) }, fit: ft, outcome: null, onFile: null, offline: true }, false);
  }
}

async function profilePage(site) {
  let hello = null; try { hello = await call('/api/ext/hello'); } catch { }
  if (hello?.paired) status(`Connected · ${hello.profile.label}`, 'on'); else status(hello ? 'Not paired' : 'Lookout is closed', 'off');
  $('#how').textContent = `${site.name} profile`;
  if (site.site === 'linkedin') {
    say(`<b>LinkedIn profiles aren’t read.</b><br>To bring yours into Lookout, open your own LinkedIn profile, choose <b>More → Save to PDF</b>, then in Lookout go to Settings → Profile → <b>Import LinkedIn PDF</b>.${hello?.paired ? '<div class="acts"><button id="openSet">Open Lookout settings</button></div>' : ''}`);
    $('#openSet')?.addEventListener('click', () => chrome.tabs.create({ url: `${base}/#settings` }));
    return;
  }
  let pg;
  try { [{ result: pg }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readProfilePage }); }
  catch { say('This page can’t be read.'); return; }
  let r = null;
  if (hello?.paired) { try { r = await call('/api/ext/profile-page', { page: { ...pg, site: site.site, siteName: site.name, user: site.user } }); } catch (e) { say(esc(e.message)); return; } }
  else { // compare here, with the profile from the last time Lookout was connected
    const mine = new Set((settings.profile?.skills || []).map(s => skillInfo(s).canonical.toLowerCase()));
    const found = new Map(); for (const s of [...extractSkills(pg.tags.join('\n'), ''), ...extractSkills(pg.text, pg.title)]) if (skillInfo(s.name).tech) found.set(s.name, true);
    r = { skills: [...found.keys()].map(name => ({ name, have: mine.has(name.toLowerCase()) })), linked: false, offline: true };
  }
  const fresh = r.skills.filter(s => !s.have), have = r.skills.filter(s => s.have);
  $('#main').innerHTML = `
    <h1>${esc(site.name)}: ${esc(pg.name || site.user)}</h1>
    <div class="co">${r.linked ? 'This page is in your Lookout profile' : 'If this is your profile, Lookout can add the skills it shows'}</div>
    ${r.skills.length ? `${fresh.length ? `<div class="lab">Not in your profile yet (click to leave one out)</div><div class="chips">${fresh.map(s => `<button class="sk pick on" data-n="${esc(s.name)}">${esc(s.name)}</button>`).join('')}</div>` : ''}
      ${have.length ? `<div class="lab">Already in your profile</div><div class="chips">${have.map(s => `<span class="sk hit">${esc(s.name)}</span>`).join('')}</div>` : ''}`
      : '<p class="muted" style="margin:12px 0 0">No technical skills found on this page.</p>'}
    ${r.offline ? `<div class="found"><b>${hello ? 'Pair the extension to add these' : 'Start Lookout to add these'}</b><div class="sub">${hello ? 'Open Settings here and paste the pairing key from Lookout.' : 'Skills were compared with your profile from the last time Lookout was running.'}</div></div>`
      : `<div class="acts">${fresh.length ? `<button class="primary" id="addSk">Add ${fresh.length} skill${fresh.length === 1 ? '' : 's'} to my profile</button>` : ''}${!r.linked ? '<button id="addLink">Save this link to my profile</button>' : ''}</div><p class="msg" id="msg"></p>`}`;
  if (r.offline) return;
  const chosen = () => [...document.querySelectorAll('.sk.pick.on')].map(b => b.dataset.n);
  const label = () => { const n = chosen().length; if ($('#addSk')) { $('#addSk').textContent = n ? `Add ${n} skill${n === 1 ? '' : 's'} to my profile` : 'Pick a skill to add'; $('#addSk').disabled = !n; } };
  document.querySelectorAll('.sk.pick').forEach(b => b.onclick = () => { b.classList.toggle('on'); label(); });
  const send = async (skills, saveLink) => { $('#msg').textContent = 'Adding…'; try { const d = await call('/api/ext/profile-add', { url: pg.url, site: site.name, skills, saveLink }); $('#msg').textContent = [d.added ? `Added ${d.added} skill${d.added === 1 ? '' : 's'}.` : '', d.linkSaved ? 'Saved the link; “Scan my links” in Lookout will read it too.' : ''].filter(Boolean).join(' ') || 'Nothing new to add.'; chrome.storage.local.set({ profile: d.profile, profileAt: Date.now() }); } catch (e) { $('#msg').textContent = e.message; } };
  $('#addSk')?.addEventListener('click', e => { e.target.disabled = true; send(chosen(), !r.linked); $('#addLink')?.remove(); });
  $('#addLink')?.addEventListener('click', e => { e.target.remove(); send([], true); });
}

function render(r, online) {
  const { role, fit: ft } = r; const techN = ft.have.length + ft.missing.length;
  // The same words the app shows (public/outcome.mjs, worked out by Lookout): the outcome and its reason, and "You have
  // h of the n skills it names". With Lookout closed, only the skills can be compared here, and no outcome is shown.
  const nice = new Set(ft.nice || []);
  const line = ft.line || (techN < 3 ? `Names few skills: ${ft.have.length} of ${techN}.` : `You have ${ft.have.length} of the ${techN} skills it names.`);
  const co = r.company || null; const fund = co?.funding || null; const link = u => /^https?:\/\//i.test(u || '');
  const o = r.outcome; const tag = o ? { fit: 'Fits your profile', close: o.notSettled ? 'Not settled' : 'Close call', aside: o.outside || 'Set aside', closed: 'Not open' }[o.o] : '';
  const warns = o ? (o.o === 'aside' || o.o === 'closed' ? [o.why, ...(o.also || [])] : o.o === 'close' ? (o.open || []).map(x => x.line) : []).concat(o.cautions || []) : [];
  const facts = [role.type, role.level && role.level !== 'Intern' ? role.level : '', role.workMode && role.workMode !== 'Not stated' ? role.workMode : '', role.yearsMin === 0 && !role.yearsMax ? 'No experience needed' : role.yearsMin ? `${role.yearsMin}${role.yearsMax && role.yearsMax !== role.yearsMin ? `–${role.yearsMax}` : '+'} yrs` : ''].filter(Boolean);
  const chip = (n, c) => `<span class="sk ${c}">${esc(n)}</span>`;
  if (r.onFile?.id) formCtl.then(c => c.setJob({ title: role.title, company: role.company, lookoutId: r.onFile.id })); else formCtl.then(c => c.setJob({ title: role.title, company: role.company }));
  jobBox().innerHTML = `
    <h1>${esc(role.title)}</h1><div class="co">${esc(role.company)}${facts.length ? ` · ${esc(facts.join(' · '))}` : ''}</div>
    ${fund ? `<div class="fact">${link(fund.url) ? `<a href="${esc(fund.url)}" target="_blank" rel="noreferrer">${esc(fund.label)}</a>` : esc(fund.label)}${fund.publisher ? `, reported by ${esc(fund.publisher)}` : ''}${fund.at ? ` ${ago(Date.parse(fund.at))}` : ''}</div>` : ''}
    ${co?.openRoles ? `<div class="fact">Lookout has ${co.openRoles} open role${co.openRoles === 1 ? '' : 's'} at this company${link(co.website) ? ` · <a href="${esc(co.website)}" target="_blank" rel="noreferrer">its site</a>` : ''}</div>` : ''}
    ${tag ? `<div class="big"><span><b>${esc(tag)}</b></span></div>` : ''}
    ${techN ? `<div class="lab">${esc(ft.state === 'unknown' ? line : line.replace(/ Not on your profile:.*$/, ''))}</div>
      <div class="chips">${ft.have.map(n => chip(n, 'hit')).join('')}${ft.missing.map(n => chip(n + (nice.has(n) ? ' (nice to have)' : ''), '')).join('')}</div>${ft.missing.length ? `<div class="lab">Not on your profile: ${esc(ft.missing.map(n => n + (nice.has(n) ? ' (nice to have)' : '')).join(', '))}.</div>` : ''}`
      : `<p class="muted" style="margin:12px 0 0">No skills named on this page${r.profile.skills?.length ? '' : ', and your profile has none yet'}.</p>`}
    ${warns.map(w => `<div class="warn">${esc(w)}</div>`).join('')}
    ${r.offline ? '<div class="found"><b>Lookout is closed.</b><div class="sub">Skills compared with your profile from the last sync. Start Lookout to see whether the role fits your profile (place, experience, who may apply) and whether it already has this role.</div></div>'
      : r.onFile ? `<div class="found"><b>Lookout already has this role${r.onFile.status ? ` · ${esc(r.onFile.status)}` : ''}</b><div class="sub">Seen on ${esc(r.onFile.sources.join(', '))}${r.onFile.postedAt ? ` · posted ${ago(Date.parse(r.onFile.postedAt))}` : ''}${r.onFile.applyKind === 'direct' ? ' · Apply there opens the employer’s own listing' : ''}</div></div>`
      : '<div class="found"><b>New to Lookout</b><div class="sub">Save it to keep it in your pipeline.</div></div>'}
    ${online ? `<div class="acts">${r.onFile?.status ? '' : '<button class="primary" id="save">Save to pipeline</button>'}${r.onFile ? '<button id="open">Open in Lookout</button>' : ''}${r.board ? '<button id="watch">Watch this company</button>' : ''}<button id="prompt">Copy AI prompt</button></div><p class="msg" id="msg"></p><div id="promptBox"></div>` : ''}`;
  settle();
  if (!online) return;
  const msg = t => { $('#msg').textContent = t; };
  $('#save')?.addEventListener('click', async e => {
    e.target.disabled = true; msg('Saving…');
    try { const s = await call('/api/ext/save', { page }); msg(s.isNew ? 'Saved to your pipeline, and added to Lookout.' : 'Saved to your pipeline.'); r.onFile = { id: s.id }; formCtl.then(c => c.setJob({ lookoutId: s.id })); if (!$('#open')) $('.acts').insertAdjacentHTML('beforeend', '<button id="open">Open in Lookout</button>'); $('#open').onclick = () => chrome.tabs.create({ url: `${base}/#job:${s.id}` }); e.target.remove(); }
    catch (err) { msg(err.message); e.target.disabled = false; }
  });
  $('#open')?.addEventListener('click', () => chrome.tabs.create({ url: `${base}/#job:${r.onFile.id}` }));
  // The prompt the app builds for a role, for this page: your Lookout writes it from the page and your profile,
  // by fixed rules, and it is put on the clipboard. It is shown too, so what was copied is never a guess.
  $('#prompt')?.addEventListener('click', async e => {
    e.target.disabled = true; msg('Building the prompt…');
    try {
      const { prompt } = await call('/api/ext/prompt', { page });
      let ok = false; try { await navigator.clipboard.writeText(prompt); ok = true; } catch { }
      msg(ok ? 'AI prompt copied. Paste it into the AI you use.' : 'Copy it from the box below, then paste it into the AI you use.');
      $('#promptBox').innerHTML = '<div class="lab">What was copied. Lookout sent it nowhere, and cannot check what the AI writes back: read the result before you send it.</div><textarea class="prompt" readonly rows="9" spellcheck="false" aria-label="The prompt"></textarea>';
      $('#promptBox textarea').value = prompt; if (!ok) $('#promptBox textarea').select();
    } catch (err) { msg(err.message); }
    e.target.disabled = false;
  });
  $('#watch')?.addEventListener('click', async e => {
    e.target.disabled = true; msg('Checking the careers site…');
    try { const w = await call('/api/ext/watch', { url: page.url, company: role.company }); msg(w.already ? 'Lookout already watches this company.' : 'Watching. Lookout checks this company every minute.'); e.target.remove(); }
    catch (err) { msg(err.message); e.target.disabled = false; }
  });
}
