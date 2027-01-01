// The "Fill this form" part of the panel. It reads the form on the page you are looking at (autofill.js,
// injected only now, into this tab and its same-origin frames), shows what it found, fills it when you click,
// and keeps the record of what the form asked (records.js) in this browser's extension storage.
import { FORM_VOCAB as VOCAB, kindLabel, kindOf } from './vocab.js';
import { formAgent } from './autofill.js';
import { upsertApplication, rememberOffers, cleanDetails, cleanUrl, appText, appJson } from './records.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ------------------------------------------------------------------ who fills: one button, one decision
/**
 * The filler for this page. Today that is always the rule-based one. When Lookout's agent can be connected, this
 * is the one place that changes: `pickFiller({ agent })` returns an agent filler with the same shape, and the
 * button, the record and the "what needs you" list stay as they are.
 *
 * A filler is { id, label, fill({ tabId, frameIds, values, role }) } (role.countries: where the job is, when known) and resolves to one result per frame, each what
 * formAgent('fill') returns. An agent filler would read the page with formAgent('scan') (labels, kinds, options,
 * required flags), decide answers, and apply them with formAgent('fill', { values, assign: { fieldKey: answer } }),
 * so the same rules about never submitting, never passing a check and never overwriting you hold for it too.
 */
export function pickFiller({ agent = null } = {}) {
  // `agent` is the application the person approved in Lookout's Approvals for this page (written by their own AI agent
  // through Lookout's connector): its prepared answers fill the form's free-text questions. Everything else is the
  // rule-based filler's, and every rule of autofill.js still holds, since the answers go in through formAgent's `assign`.
  if (agent && (agent.answers?.length || agent.coverLetter)) return preparedFiller(agent);
  return rulesFiller;
}
export const rulesFiller = {
  id: 'rules', label: 'Rules',
  async fill({ tabId, frameIds, values, role }) { return run(tabId, 'fill', { values, role }, frameIds); },
};

// ------------------------------------------------------------------ prepared answers, from an application approved in Lookout
const STOPW = new Set('the and for you your are with what why how this that have has will our who about from please tell describe briefly any did does into its can would could should'.split(' '));
const normQ = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const qWords = s => normQ(s).split(' ').filter(w => w.length > 2 && !STOPW.has(w));
/** The prepared answer for a question on the page, or null: the same question, or one sharing most of its words, and
 *  only when exactly one prepared answer fits best. */
export function matchAnswer(label, answers = []) {
  const l = normQ(label); if (!l) return null;
  const exact = answers.filter(a => normQ(a.question) === l); if (exact.length === 1) return exact[0];
  const lw = new Set(qWords(label)); if (lw.size < 2) return null;
  const scored = answers.map(a => { const qw = new Set(qWords(a.question)); const inter = [...lw].filter(w => qw.has(w)).length; return { a, s: qw.size ? inter / Math.max(2, Math.min(lw.size, qw.size)) : 0 }; }).sort((x, y) => y.s - x.s);
  return scored[0] && scored[0].s >= 0.6 && (!scored[1] || scored[1].s < scored[0].s) ? scored[0].a : null;
}
/** Which fields get a prepared answer: only free-text questions ("needs" you), never a signature, never a personal,
 *  agreement or "never" field (those have other classes and are not looked at), and a cover-letter box only if it is a
 *  text box. Returns { fieldKey: answer }. */
export function preparedAssign(fields, prepared) {
  const assign = {};
  for (const f of fields || []) {
    if (f.cls !== 'needs' || f.kind === 'signature') continue;
    if (f.kind === 'coverLetter') { if (prepared.coverLetter && (f.type === 'textarea' || f.type === 'editable')) assign[f.key] = prepared.coverLetter; continue; }
    const a = matchAnswer(f.label, prepared.answers); if (a?.answer) assign[f.key] = a.answer;
  }
  return assign;
}
function preparedFiller(prepared) {
  return { id: 'prepared', label: 'Prepared in Lookout', prepared,
    async fill({ tabId, frameIds, values, role, pages = [] }) {
      const out = [];
      for (const fid of frameIds) { // the answers for each frame's own fields
        const assign = preparedAssign((pages.find(p => p.frameId === fid) || { fields: [] }).fields, prepared);
        out.push(...await run(tabId, 'fill', { values, assign, role }, [fid]));
      }
      return out;
    } };
}

/** formAgent in every frame of the tab it can reach (or the frames given), as [{ frameId, ...result }]. */
async function run(tabId, cmd, extra = {}, frameIds = null) {
  const args = [cmd, { vocab: VOCAB, ...extra }];
  let res;
  try { res = await chrome.scripting.executeScript({ target: frameIds ? { tabId, frameIds } : { tabId, allFrames: true }, func: formAgent, args }); }
  catch (e) { if (frameIds) throw e; res = await chrome.scripting.executeScript({ target: { tabId }, func: formAgent, args }); } // a frame refused: the page alone
  return (res || []).filter(r => r && r.result && !r.result.error).map(r => ({ frameId: r.frameId ?? 0, ...r.result }));
}

// ------------------------------------------------------------------ storage (this computer only)
const store = {
  get: () => chrome.storage.local.get({ details: {}, applications: [], declined: {} }),
  set: o => chrome.storage.local.set(o),
};

// ------------------------------------------------------------------ the panel section
const GATE = {
  signin: '<b>This page is asking you to sign in.</b><br>Do that yourself, then click <b>Fill this form</b> on the application page.',
  code: '<b>This page is asking for a code that was sent to you.</b><br>Enter it yourself, then click <b>Fill this form</b> on the application page.',
  check: '<b>This page is asking you to complete a check.</b><br>Do that, then click <b>Fill this form</b>.',
};
const WHY = {
  file: f => f.kind === 'resume' ? 'attach your résumé here' : f.kind === 'coverLetter' ? 'attach your cover letter here' : 'attach the file it asks for',
  needs: () => 'answer this yourself', missing: () => 'not in My details yet', nochoice: () => 'none of its options matched your saved answer',
  failed: () => 'could not be filled', toolong: () => 'your saved answer is longer than it allows', unknown: () => 'answer this yourself',
  left: () => 'left for you', agreement: () => 'tick it yourself if you agree', never: () => 'never filled by Lookout',
};
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

/**
 * Show the form section in `box`. Resolves to a controller: { state, setJob({ title, company, lookoutId, countries }) }.
 * `agent`: an approved application's prepared answers, or a function that fetches them when Fill this form is clicked.
 */
export async function formPanel({ tab, box, agent = null, onState = () => {} }) {
  const ctl = { state: 'none', job: {}, app: null, setJob, reload: async () => { saved = await store.get(); render(); } };
  let pages = [], last = null; // what the reader found, and the result of the last fill
  try { pages = await run(tab.id, 'scan'); }
  catch { ctl.state = 'unreadable'; box.innerHTML = ''; onState(ctl.state); return ctl; } // the job part of the panel says so already
  let saved = await store.get();
  // an application the person approved in Lookout's Approvals for this page, if there is one: the panel then offers it by name
  let prep = null; try { prep = typeof agent === 'function' ? await agent() : agent; } catch { prep = null; }
  const prepN = () => (prep ? (prep.answers?.filter(a => a.answer).length || 0) + (prep.coverLetter ? 1 : 0) : 0);
  ctl.app = findApp(saved.applications, tab.url);

  // opening the panel on a page you already filled: its values now go into the record, and anything you typed
  // that My details does not have yet can be remembered
  if (ctl.app) await record(pages, false);
  render();
  return ctl;

  function view() {
    const fields = pages.flatMap(p => p.fields.map(f => ({ ...f, frameId: p.frameId })));
    const gates = pages.flatMap(p => p.gates || []);
    const answered = new Set(pages.map(p => cleanUrl(p.url)));
    const unreachable = [...new Map(pages.flatMap(p => p.frames || []).filter(fr => !answered.has(cleanUrl(fr.src))).map(fr => [fr.host, fr])).values()];
    return { fields, gates, unreachable, isForm: pages.some(p => p.isForm), system: pages.find(p => p.system)?.system || '', inFormCheck: pages.some(p => p.inFormCheck) };
  }

  function render(result = last) {
    const v = view(); const s = saved; const hasDetails = Object.keys(s.details || {}).length > 0;
    let html = '';
    if (v.gates.length) {
      ctl.state = 'gate';
      html = `<div class="note fill-gate">${GATE[v.gates.find(g => g.kind === 'check') ? 'check' : v.gates[0].kind] || GATE.check}</div>`;
    } else if (v.isForm || result) {
      ctl.state = result ? 'filled' : 'form';
      const ask = v.fields.filter(f => f.cls === 'fill').length;
      const could = v.fields.filter(f => f.cls === 'fill' && (s.details[f.kind] !== undefined || (f.kind === 'fullName' && s.details.firstName) || (f.kind === 'location' && s.details.city) || (f.kind === 'portfolio' && s.details.github) || (kindOf(f.kind)?.by === 'countries' && (s.details.workCountries || s.details.sponsorCountries)))).length;
      if (result) html += filledHtml(result, v);
      else html += `<div class="found fill-card"><b>Application form · ${plural(v.fields.length, 'question')}</b><div class="sub">${v.system ? `${esc(v.system)} · ` : ''}${hasDetails ? `My details has answers for ${could} of ${ask === v.fields.length ? 'them' : `the ${ask} it can fill`}` : 'Add your details once, then fill forms like this in one click'}</div></div>`;
      if (!result && prepN()) html += `<div class="note fill-prepared"><b>Your agent prepared ${plural(prepN(), 'answer')} for this form</b>${prep.title ? `, for ${esc(prep.title)}${prep.company ? ` at ${esc(prep.company)}` : ''}` : ''}, and you approved it in Lookout. One click puts them in, with your details. You check the form and send it.</div>`;
      if (v.inFormCheck) html += '<div class="warn">This form has a check near the end. Lookout leaves it alone: complete it yourself before you send the form.</div>';
      html += `<div class="acts">${hasDetails || prepN() ? `<button class="${result ? '' : 'primary'}" id="fillNow">${result ? 'Fill again' : prepN() ? 'Fill with what your agent prepared' : 'Fill this form'}</button>` : '<button class="primary" id="addDetails">Add my details</button><button id="fillNow">Fill this form</button>'}${hasDetails ? '<button id="myDetails">My details</button>' : ''}</div><p class="msg" id="fillMsg"></p>`;
      html += offersHtml(v);
      if (ctl.app) html += askedHtml(ctl.app, { open: false, actions: true });
    }
    if (v.unreachable.length) {
      const hosts = v.unreachable.map(u => `<b>${esc(u.host)}</b>`).join(', ');
      html += `<div class="note fill-frame">${v.isForm ? 'Part of this page' : 'The form on this page may be in a part'} from ${hosts}${v.isForm ? ' could not be reached' : ', which the extension cannot reach from here'}. Open it on its own, then click <b>Fill this form</b> there.<div class="acts">${v.unreachable.map((u, i) => `<button class="${!v.isForm && !v.gates.length && i === 0 ? 'primary' : ''}" data-open="${esc(u.src)}">Open ${esc(u.host)}</button>`).join('')}</div></div>`;
      if (ctl.state === 'none') ctl.state = 'frame';
    }
    box.innerHTML = html;
    wire(v);
    onState(ctl.state);
  }

  function filledHtml(result, v) {
    const all = result.fields; const n = all.filter(f => f.status === 'filled').length;
    const yours = all.filter(f => f.status === 'yours').length;
    const open = all.filter(f => f.status !== 'filled' && f.status !== 'yours' && !f.value);
    const need = open.filter(f => f.required && f.cls !== 'left' && f.status !== 'left').concat(open.filter(f => !f.required && (f.status === 'file' || f.status === 'missing' || f.status === 'nochoice' || f.say)));
    const left = open.filter(f => f.status === 'left');
    const optional = open.filter(f => !need.includes(f) && !left.includes(f) && f.status !== 'never');
    const item = f => `<li><a href="#" data-go="${f.frameId}:${esc(f.key)}" data-sig="${esc(f.sig)}">${esc(f.label || kindLabel(f.kind))}</a><span>${esc(f.say || (WHY[f.status] || WHY.needs)(f))}</span></li>`;
    const prep = result.prepared;
    return `<div class="big"><b>Filled ${n} of ${all.length}</b><span>on this page${yours ? ` · ${yours} already had your answer` : ''}</span></div><div class="bar"><i style="width:${all.length ? Math.round(100 * (n + yours) / all.length) : 0}%"></i></div>
      ${prep ? `<div class="note fill-prepared">${prep.n ? `<b>${plural(prep.n, 'answer')} came from the application you approved in Lookout</b>, written by ${esc(prep.by)}. Check them before you send the form.` : `None of this page's questions matched the answers prepared in Lookout${prep.title ? ` for ${esc(prep.title)}` : ''}.`}</div>` : ''}
      ${need.length ? `<div class="lab">Needs you</div><ul class="fill-list">${need.map(item).join('')}</ul>` : '<p class="muted" style="margin:4px 0 0">Nothing required is left empty on this page. Check it, then send it yourself.</p>'}
      ${left.length ? `<div class="lab">Left for you (Lookout never answers these)</div><ul class="fill-list">${left.map(item).join('')}</ul>` : ''}
      ${optional.length ? `<details class="fill-more"><summary>${plural(optional.length, 'optional question')} left empty</summary><ul class="fill-list">${optional.map(item).join('')}</ul></details>` : ''}
      <p class="muted fill-note">Lookout never sends the form or moves to the next page. When you go on to the next page, click Fill this form again.</p>`;
  }

  function offersHtml() {
    const fields = pages.flatMap(p => p.fields);
    const offers = rememberOffers(fields, saved.details, saved.declined);
    if (!offers.length) return '';
    const o = offers[0];
    return `<div class="fill-offer" data-kind="${esc(o.kind)}" data-value="${esc(o.value)}">Remember ‘${esc(o.label)}: ${esc(o.value.length > 60 ? o.value.slice(0, 57) + '…' : o.value)}’ for next time?<span><button id="offerYes">Yes</button><button id="offerNo">No</button></span></div>`;
  }

  function wire(v) {
    const $ = s => box.querySelector(s);
    const msg = t => { const m = $('#fillMsg'); if (m) m.textContent = t; };
    $('#addDetails')?.addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('options.html#details') }));
    $('#myDetails')?.addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('options.html#details') }));
    box.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => chrome.tabs.create({ url: b.dataset.open })));
    box.querySelectorAll('[data-go]').forEach(a => a.addEventListener('click', async e => {
      e.preventDefault(); const [frameId, key] = a.dataset.go.split(':');
      try { await chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds: [Number(frameId)] }, func: formAgent, args: ['focus', { key, sig: a.dataset.sig }] }); } catch { }
    }));
    $('#fillNow')?.addEventListener('click', async e => {
      e.target.disabled = true; msg('Filling…');
      try {
        saved = await store.get();
        const frameIds = [...new Set(pages.filter(p => p.fields.length).map(p => p.frameId))];
        // an application approved in Lookout for this page, if there is one (asked of Lookout only now)
        const prepared = typeof agent === 'function' ? await agent().catch(() => prep) : agent;
        const filler = pickFiller({ agent: prepared });
        const res = await filler.fill({ tabId: tab.id, frameIds: frameIds.length ? frameIds : [0], values: saved.details, role: { countries: prepared?.countries?.length ? prepared.countries : ctl.job.countries || [] }, pages });
        if (res.some(r => r.refused)) { pages = res; render(); return; }
        const used = filler.id === 'prepared' ? preparedAssign(pages.flatMap(p => p.fields), prepared) : {};
        pages = res;
        const fields = res.flatMap(p => p.fields.map(f => ({ ...f, frameId: p.frameId })));
        await record(res, true);
        last = { fields, prepared: filler.id === 'prepared' ? { n: fields.filter(f => f.status === 'filled' && Object.hasOwn(used, f.key)).length, by: prepared.by || 'your agent', title: prepared.title } : null }; render();
      } catch (err) { msg(`The form could not be filled: ${err.message || err}`); e.target.disabled = false; }
    });
    const offer = box.querySelector('.fill-offer');
    if (offer) {
      $('#offerYes').addEventListener('click', async () => { const { values } = cleanDetails({ ...saved.details, [offer.dataset.kind]: offer.dataset.value }); saved.details = values; await store.set({ details: values, detailsAt: Date.now() }); render(); });
      $('#offerNo').addEventListener('click', async () => { saved.declined = { ...saved.declined, [offer.dataset.kind]: true }; await store.set({ declined: saved.declined }); render(); });
    }
    if (ctl.app) wireAsked(box, ctl.app);
  }

  async function record(res, filling) {
    const top = res.find(p => p.top) || res[0]; if (!top) return;
    // one page of the form, all its frames together, under the address of the tab
    const page = { url: tab.url, title: top.title, heading: top.heading, system: res.find(p => p.system)?.system || '', fields: res.flatMap(p => p.fields) };
    if (!filling && !findApp(saved.applications, tab.url)) return;
    const { apps, app } = upsertApplication(saved.applications, page, { title: ctl.job.title, company: ctl.job.company, lookoutId: ctl.job.lookoutId });
    try { await store.set({ applications: apps }); saved.applications = apps; ctl.app = app; }
    catch (e) { const m = box.querySelector('#fillMsg'); if (m) m.textContent = `The record of this form could not be saved: ${e.message || e}`; }
  }

  async function setJob(job) {
    ctl.job = { ...ctl.job, ...Object.fromEntries(Object.entries(job || {}).filter(([, x]) => x)) };
    if (ctl.app && job?.lookoutId && ctl.app.lookoutId !== String(job.lookoutId)) {
      saved = await store.get();
      const apps = saved.applications.map(a => a.id === ctl.app.id ? { ...a, lookoutId: String(job.lookoutId), title: a.title || job.title || '', company: a.company || job.company || '' } : a);
      await store.set({ applications: apps }); ctl.app = apps.find(a => a.id === ctl.app.id);
    }
  }
  function findApp(apps, url) { const u = cleanUrl(url); return (apps || []).find(a => a.pages.some(p => p.url === u)) || null; }
}

// ------------------------------------------------------------------ "What this form asked" (panel and options page)
export function askedHtml(app, { open = false, actions = true, del = false } = {}) {
  const n = app.pages.reduce((s, p) => s + p.fields.length, 0);
  const pages = app.pages.map((p, i) => {
    let path = p.url; try { const u = new URL(p.url); path = u.pathname + u.search; } catch { }
    return `<div class="lab">Page ${i + 1} · ${esc(path.length > 60 ? '…' + path.slice(-58) : path)}</div><ul class="asked-list">${p.fields.map(f => `<li><span>${esc(f.label || kindLabel(f.kind))}${f.required ? ' <i class="req">required</i>' : ''}</span><em>${f.recorded ? (f.value ? esc(f.value.length > 80 ? f.value.slice(0, 77) + '…' : f.value) : '<i>empty</i>') : '<i>not recorded</i>'}${f.filled ? ' <b class="by">Lookout</b>' : ''}</em></li>`).join('')}</ul>`;
  }).join('');
  return `<details class="asked" data-app="${esc(app.id)}"${open ? ' open' : ''}><summary>What this form asked <span>${plural(app.pages.length, 'page')} · ${plural(n, 'question')}</span></summary>${pages}${actions ? `<div class="acts"><button data-copy="${esc(app.id)}">Copy</button><button data-dl="${esc(app.id)}">Download</button>${del ? `<button data-del="${esc(app.id)}">Delete</button>` : ''}</div><p class="msg" data-msg="${esc(app.id)}"></p>` : ''}</details>`;
}
export function wireAsked(root, app, { onDelete = null } = {}) {
  const say = t => { const m = root.querySelector(`[data-msg="${CSS.escape(app.id)}"]`); if (m) m.textContent = t; };
  root.querySelector(`[data-copy="${CSS.escape(app.id)}"]`)?.addEventListener('click', async () => { try { await navigator.clipboard.writeText(appText(app)); say('Copied as plain text.'); } catch { say('Copy did not work here. Use Download instead.'); } });
  root.querySelector(`[data-dl="${CSS.escape(app.id)}"]`)?.addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([appJson(app)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = `lookout-application-${(app.site || 'form').replace(/[^a-z0-9.-]+/gi, '-')}-${new Date(app.startedAt).toISOString().slice(0, 10)}.json`;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
  });
  if (onDelete) root.querySelector(`[data-del="${CSS.escape(app.id)}"]`)?.addEventListener('click', () => onDelete(app));
}
